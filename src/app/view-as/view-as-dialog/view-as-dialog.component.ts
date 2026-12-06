import { Component, ElementRef, NgZone, OnDestroy, OnInit, ViewChild, inject } from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { FirebaseApp } from '@angular/fire/app';
import { Firestore, collection, getDocs } from '@angular/fire/firestore';
import { getFunctions, httpsCallable } from '@angular/fire/functions';
import QRCode from 'qrcode';

/** One person who can be viewed: a profile_data doc. Viewing needs an app login (user_ref). */
export interface ViewAsPerson {
  profileid: string;
  name: string;
  email: string;
  hasLogin: boolean;
}

/** The link the app opens in viewer mode (Flutter: home.dart `viewas` deep link → ViewAsStart). */
export function viewAsLink(profileid: string): string {
  return `https://breakthroughs.app/viewas/${encodeURIComponent(profileid)}`;
}

/** Name or email contains every word typed, any case. */
export function matchesSearch(p: ViewAsPerson, search: string): boolean {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const hay = `${p.name} ${p.email}`.toLowerCase();
  return words.every(w => hay.includes(w));
}

const MAX_SHOWN = 50;

/**
 * Where the browser viewer (Flutter web build of lib/main_viewer_web.dart) is served. Local dev: the
 * `flutter run -d web-server --web-port 5310` server. Hosted: the starlabs-test viewer site.
 */
export function viewerUrl(): string {
  return location.hostname === 'localhost' ? 'http://localhost:5310' : 'https://starlabs-test-viewas.web.app';
}

type ViewerState = 'off' | 'loading' | 'live' | 'error' | 'ended';

/**
 * Segment Board → "View as" (admin only, starlabs-test only for now). Pick any participant; the dialog shows a
 * QR code and link that open the installed Breakthroughs app as that participant, read-only. The app asks the
 * viewAsToken Cloud Function for the sign-in (it checks the admin role again), and the Firestore/Storage rules
 * refuse every write made in that session. Reads only here: nothing is written or logged.
 */
@Component({
  selector: 'app-view-as-dialog',
  standalone: true,
  imports: [CommonModule, FormsModule, MatButtonModule, MatDialogModule, MatFormFieldModule, MatIconModule, MatInputModule, MatProgressSpinnerModule],
  templateUrl: './view-as-dialog.component.html',
  styleUrl: './view-as-dialog.component.css',
})
export class ViewAsDialogComponent implements OnInit, OnDestroy {
  private firestore = inject(Firestore);
  private app = inject(FirebaseApp);
  private sanitizer = inject(DomSanitizer);
  private zone = inject(NgZone);
  private getToken = httpsCallable<{ profileid: string }, { token: string; uid: string; profileid: string; name: string }>(
    getFunctions(this.app, 'us-central1'), 'viewAsToken');

  @ViewChild('viewer') viewerFrame?: ElementRef<HTMLIFrameElement>;
  /** The browser viewer panel: a phone-sized frame running the real app read-only. */
  viewerState: ViewerState = 'off';
  viewerError = '';
  viewerSrc: SafeResourceUrl | null = null;
  private viewerOrigin = new URL(viewerUrl()).origin;
  private tokenSent = false;

  loading = true;
  loadError = '';
  people: ViewAsPerson[] = [];
  search = '';

  picked: ViewAsPerson | null = null;
  link = '';
  qr = '';
  copied = false;

  async ngOnInit(): Promise<void> {
    window.addEventListener('message', this.onViewerMessage);
    try {
      // every app profile (all participants, not only the ones in a segment)
      const snap = await getDocs(collection(this.firestore, 'profile_data'));
      this.people = snap.docs
        .map(d => {
          const x = d.data() as Record<string, any>;
          const name = String(x['name'] || [x['firstname'], x['lastname']].filter(Boolean).join(' ') || x['email'] || d.id).trim();
          return { profileid: d.id, name, email: String(x['email'] ?? '').trim(), hasLogin: !!x['user_ref'] };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
    } catch (err) {
      this.loadError = `Could not load participants: ${(err as Error)?.message ?? err}`;
    } finally {
      this.loading = false;
    }
  }

  get matches(): ViewAsPerson[] {
    return this.people.filter(p => matchesSearch(p, this.search));
  }

  get shown(): ViewAsPerson[] {
    return this.matches.slice(0, MAX_SHOWN);
  }

  async pick(p: ViewAsPerson): Promise<void> {
    if (!p.hasLogin) return;
    this.picked = p;
    this.link = viewAsLink(p.profileid);
    this.copied = false;
    this.qr = '';
    this.openViewer();
    this.qr = await QRCode.toDataURL(this.link, { margin: 1, width: 240, errorCorrectionLevel: 'M' });
  }

  back(): void {
    this.closeViewer();
    this.picked = null;
    this.qr = '';
    this.link = '';
  }

  ngOnDestroy(): void {
    window.removeEventListener('message', this.onViewerMessage);
  }

  /** (Re)loads the frame; it says "viewas-ready" when it can take the token. */
  openViewer(): void {
    this.tokenSent = false;
    this.viewerError = '';
    this.viewerState = 'loading';
    // a fresh URL each time, so "Open again" always starts a new page (the sign-in is only in its memory)
    this.viewerSrc = this.sanitizer.bypassSecurityTrustResourceUrl(`${viewerUrl()}/?v=${Date.now()}`);
  }

  closeViewer(): void {
    this.viewerSrc = null;   // removing the frame ends the session: nothing of it is stored
    this.viewerState = 'off';
  }

  /** Messages from the viewer frame only (checked by origin and window). */
  private onViewerMessage = (e: MessageEvent) => {
    const frame = this.viewerFrame?.nativeElement?.contentWindow;
    if (!frame || e.source !== frame || e.origin !== this.viewerOrigin || !e.data?.type) return;
    this.zone.run(() => {
      switch (e.data.type) {
        case 'viewas-ready': this.sendToken(frame); break;
        case 'viewas-started': this.viewerState = 'live'; break;
        case 'viewas-error': this.viewerState = 'error'; this.viewerError = String(e.data.message ?? 'The app could not open.'); break;
        case 'viewas-exit': this.viewerState = 'ended'; break;
      }
    });
  };

  /**
   * Asks viewAsToken (it checks this admin's role again) for a read-only sign-in for the picked person and
   * hands it to the frame by postMessage, addressed to the viewer's origin only. Never put in a URL.
   */
  private async sendToken(frame: Window): Promise<void> {
    if (this.tokenSent || !this.picked) return;
    this.tokenSent = true;
    try {
      const { data } = await this.getToken({ profileid: this.picked.profileid });
      frame.postMessage({ type: 'viewas-token', token: data.token, profileid: data.profileid, name: data.name || this.picked.name }, this.viewerOrigin);
    } catch (err) {
      this.viewerState = 'error';
      this.viewerError = (err as Error)?.message || 'View as was refused.';
    }
  }

  async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.link);
      this.copied = true;
      setTimeout(() => (this.copied = false), 2000);
    } catch {
      this.copied = false;
    }
  }

  initials(name: string): string {
    return name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join('');
  }
}
