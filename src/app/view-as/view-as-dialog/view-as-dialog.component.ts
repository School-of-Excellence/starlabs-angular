import { Component, ElementRef, HostListener, NgZone, OnDestroy, OnInit, ViewChild, inject } from '@angular/core';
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
import { environment } from '../../../environments/environment';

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
 * Hosted browser viewer per Firebase project: the release web build of breakthroughs-flutter
 * lib/main_viewer_web.dart, built with THAT project's Firebase config (the sign-in pass only works there).
 */
export const VIEWER_SITES: Record<string, string> = {
  'starlabs-test': 'https://starlabs-test-viewas.web.app',
  'fir-sample-aae4a': 'https://breakthroughs-viewas.web.app',
};

/**
 * Written into the build by the deploy workflows (absent in local builds):
 * - viewasViewerUrl: this build's own viewer. A branch channel gets the Flutter viewer channel with the same
 *   branch name (branch-channels.yml); development / production get the live viewer site (deploy_19.yml).
 * - viewasFallbackUrl: the live viewer site, used when this branch's viewer channel has no app in it
 *   (a STARLABS branch with no Flutter branch of the same name). Decided 2026-12-15.
 */
const BUILD_VIEWER = environment as { viewasViewerUrl?: string; viewasFallbackUrl?: string };

/**
 * Where the browser viewer is served. Local dev: a release build served on localhost:5310
 * (`flutter build web --release -t lib/main_viewer_web.dart`, then a static server). Hosted: the URL the deploy
 * workflow wrote into the build, else [VIEWER_SITES].
 * Null when this project has no viewer site: the dialog then offers only the QR code and link.
 */
export function viewerUrl(projectId: string | undefined): string | null {
  if (location.hostname === 'localhost') return 'http://localhost:5310';
  if (BUILD_VIEWER.viewasViewerUrl) return BUILD_VIEWER.viewasViewerUrl;
  return (projectId && VIEWER_SITES[projectId]) || null;
}

/** The live viewer site to fall back to when [viewerUrl] doesn't answer (null on localhost). */
export function fallbackViewerUrl(projectId: string | undefined): string | null {
  if (location.hostname === 'localhost') return null;
  return BUILD_VIEWER.viewasFallbackUrl || (projectId && VIEWER_SITES[projectId]) || null;
}

/** How long the app may take to open before the dialog says it is slow (a cold sign-in alone takes about 10 s). */
export const VIEWER_SLOW_MS = 30000;

/**
 * Is there an app on this viewer site? An empty channel answers 404 for the app's icon. Loaded as an image
 * because a page cannot read another site's status code.
 */
export function siteHasApp(base: string): Promise<boolean> {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve(true);
    img.onerror = () => resolve(false);
    img.src = `${base}/icons/Icon-192.png?v=${Date.now()}`;
  });
}

type ViewerState = 'off' | 'loading' | 'live' | 'error' | 'ended';

/**
 * Phones the app is shown as: screen size in CSS px (like the real devices) and platform. The platform is sent to
 * the viewer, which switches Flutter to it, so the app uses its iOS or Android look (dialogs, pickers, page
 * transitions, scrolling, fonts) the way it does on that phone.
 */
export type ViewerPlatform = 'android' | 'ios';
export interface ViewerDevice { id: string; label: string; w: number; h: number; platform: ViewerPlatform; }
export const VIEWER_DEVICES: ViewerDevice[] = [
  { id: 'android', label: 'Android', w: 360, h: 780, platform: 'android' },
  { id: 'iphone', label: 'iPhone', w: 390, h: 844, platform: 'ios' },
  { id: 'large', label: 'iPhone Max', w: 430, h: 932, platform: 'ios' },
];
/** Phone body around the screen: bezel on each side, status bar above the app, home bar below it. */
const BEZEL = 12, STATUS_BAR = 34, HOME_BAR = 22;
/** Dialog chrome above/below the phone (title, toolbar, actions, padding) when fitting it to the window. */
const DIALOG_CHROME = 244;

/**
 * Segment Board → "View as" (admin only, test and production). Pick any participant; the dialog shows a
 * QR code and link that open the installed Breakthroughs app as that participant, and the same app in the
 * browser. The app asks the viewAsToken Cloud Function for the sign-in (it checks the admin role again).
 * Full access: changes made in that session are saved to the participant's account. (The earlier read-only
 * version is described in breakthroughs-flutter docs/view-as-read-only-journal.md.) This dialog only reads.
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
  /** The browser viewer panel: a phone-sized frame running the real app as the participant. */
  viewerState: ViewerState = 'off';
  /** True when the session ended because its 1 hour was up (the app ends it by itself), not by Exit. */
  viewerExpired = false;
  viewerError = '';
  viewerSrc: SafeResourceUrl | null = null;
  /** This project's browser viewer (null: none hosted yet, so only the QR code and link are offered). */
  private readonly branchBase = viewerUrl(this.app.options.projectId);
  private readonly fallbackBase = fallbackViewerUrl(this.app.options.projectId);
  readonly hasViewer = this.branchBase !== null;
  private viewerOrigin = '';
  /** Counts frame loads, so a late answer about an earlier one is ignored. */
  private viewerRun = 0;
  private tokenSent = false;
  /** True when this branch has no app build and the live viewer is shown instead. */
  usingFallback = false;
  /** True when the app is still opening after [VIEWER_SLOW_MS]. */
  viewerSlow = false;
  private slowTimer: ReturnType<typeof setTimeout> | null = null;

  devices = VIEWER_DEVICES;
  device: ViewerDevice = VIEWER_DEVICES[1];
  /** true = scale the phone down to fit the window; false = real size (the dialog scrolls). */
  fit = true;
  scale = 1;
  clock = '';
  private clockTimer?: ReturnType<typeof setInterval>;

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
    this.tickClock();
    this.clockTimer = setInterval(() => this.tickClock(), 20_000);
    this.updateScale();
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
    if (this.clockTimer) clearInterval(this.clockTimer);
    this.clearSlowTimer();
    this.viewerRun++;
  }

  /** Outer size of the phone body at real scale. */
  get bodyW(): number { return this.device.w + BEZEL * 2; }
  get bodyH(): number { return this.device.h + STATUS_BAR + HOME_BAR + BEZEL * 2; }

  @HostListener('window:resize')
  updateScale(): void {
    const room = window.innerHeight * 0.96 - DIALOG_CHROME;
    this.scale = this.fit ? Math.max(0.45, Math.min(1, room / this.bodyH)) : 1;
  }

  setDevice(d: ViewerDevice): void {
    if (d.id === this.device.id) return;
    const platformChanged = d.platform !== this.device.platform;
    this.device = d;
    this.updateScale();   // the app re-lays itself out at the new width; no reload needed
    // Android ⇄ iPhone: the running app switches its look in place (same screen, same session)
    const frame = this.viewerFrame?.nativeElement?.contentWindow;
    if (platformChanged && frame && this.viewerState === 'live') {
      frame.postMessage({ type: 'viewas-platform', platform: d.platform }, this.viewerOrigin);
    }
  }

  toggleFit(): void {
    this.fit = !this.fit;
    this.updateScale();
  }

  private tickClock(): void {
    this.clock = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?[AP]M$/i, '');
  }

  /** Which app the fallback viewer is: the development app on starlabs-test, the released app on production. */
  get fallbackLabel(): string {
    return this.app.options.projectId === 'fir-sample-aae4a' ? 'released' : 'development';
  }

  get statusLabel(): string {
    switch (this.viewerState) {
      case 'loading': return 'Opening…';
      case 'live': return 'Live · changes are saved';
      case 'error': return 'Could not open';
      case 'ended': return 'Ended';
      default: return '';
    }
  }

  /**
   * (Re)loads the frame; it says "viewas-ready" when it can take the token. Always starts with this branch's
   * own viewer, so "Try again" and "Reload" never stay on the fallback.
   */
  openViewer(): void {
    if (!this.branchBase) return;
    this.usingFallback = false;
    this.startViewer(this.branchBase);
    void this.checkBranchHasApp();
  }

  private startViewer(base: string): void {
    this.viewerOrigin = new URL(base).origin;
    this.viewerRun++;
    this.tokenSent = false;
    this.viewerError = '';
    this.viewerState = 'loading';
    this.viewerSlow = false;
    this.viewerExpired = false;
    // a fresh URL each time, so "Open again" always starts a new page (the sign-in is only in its memory)
    this.viewerSrc = this.sanitizer.bypassSecurityTrustResourceUrl(`${base}/?v=${Date.now()}`);
    this.startSlowTimer();
  }

  closeViewer(): void {
    this.clearSlowTimer();
    this.viewerRun++;
    this.viewerSrc = null;   // removing the frame ends the session: nothing of it is stored
    this.viewerState = 'off';
  }

  /**
   * This branch's viewer channel is empty when the Flutter repo has no branch with the same name. Only then does
   * the dialog switch to the live viewer (the development app on test, the released app on prod) and say so. An
   * app that is just slow to start is never taken for a missing one: see [startSlowTimer].
   */
  private async checkBranchHasApp(): Promise<void> {
    const { branchBase, fallbackBase } = this;
    if (!branchBase || !fallbackBase || fallbackBase === branchBase) return;
    const run = this.viewerRun;
    if (await siteHasApp(branchBase)) return;
    // the live viewer answering shows it is the branch's app that is missing, not the network
    if (!(await siteHasApp(fallbackBase))) return;
    this.zone.run(() => {
      if (run !== this.viewerRun || this.viewerState !== 'loading' || this.tokenSent) return;
      this.usingFallback = true;
      this.startViewer(fallbackBase);
    });
  }

  /** Still opening after [VIEWER_SLOW_MS]: say so and offer "Try again". The app may still open by itself. */
  private startSlowTimer(): void {
    this.clearSlowTimer();
    this.slowTimer = setTimeout(() => this.zone.run(() => {
      this.slowTimer = null;
      if (this.viewerState === 'loading') this.viewerSlow = true;
    }), VIEWER_SLOW_MS);
  }

  private clearSlowTimer(): void {
    if (this.slowTimer) clearTimeout(this.slowTimer);
    this.slowTimer = null;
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
        case 'viewas-exit': this.viewerState = 'ended'; this.viewerExpired = e.data.reason === 'expired'; break;
      }
    });
  };

  /**
   * Asks viewAsToken (it checks this admin's role again) for a sign-in as the picked person and
   * hands it to the frame by postMessage, addressed to the viewer's origin only. Never put in a URL.
   */
  private async sendToken(frame: Window): Promise<void> {
    if (this.tokenSent || !this.picked) return;
    this.tokenSent = true;
    const run = this.viewerRun;
    try {
      const { data } = await this.getToken({ profileid: this.picked.profileid });
      if (run !== this.viewerRun) return;   // started again meanwhile: that load asks for its own token
      frame.postMessage({
        type: 'viewas-token', token: data.token, profileid: data.profileid, name: data.name || this.picked.name,
        platform: this.device.platform,
      }, this.viewerOrigin);
    } catch (err) {
      if (run !== this.viewerRun) return;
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
