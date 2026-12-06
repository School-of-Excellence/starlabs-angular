import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Firestore, collection, getDocs } from '@angular/fire/firestore';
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
export class ViewAsDialogComponent implements OnInit {
  private firestore = inject(Firestore);

  loading = true;
  loadError = '';
  people: ViewAsPerson[] = [];
  search = '';

  picked: ViewAsPerson | null = null;
  link = '';
  qr = '';
  copied = false;

  async ngOnInit(): Promise<void> {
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
    this.qr = await QRCode.toDataURL(this.link, { margin: 1, width: 240, errorCorrectionLevel: 'M' });
  }

  back(): void {
    this.picked = null;
    this.qr = '';
    this.link = '';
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
