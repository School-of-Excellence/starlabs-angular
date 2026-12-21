import { ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import {
  Firestore, collection, collectionSnapshots, doc, getDoc, getDocsFromServer, query, serverTimestamp, where, writeBatch,
} from '@angular/fire/firestore';
import { Subscription } from 'rxjs';
import { WorkshopAccessService } from '../../workshop-access/workshop-access.service';
import {
  DirectoryPerson, EnrollCandidate, EnrollWho, candidateInitials, chunk, mergeCandidates, searchCandidates, withoutEnrolled,
} from './enroll-candidates';

/** What the dashboard hands the dialog. Only `workshopId` is required. */
export interface EnrollDialogData {
  workshopId: string;
  workshopTitle?: string;
  /**
   * The still-new users (new_user_data without movedtoexist), once the dashboard's one-time read has settled; null when
   * that read failed. Without it the dialog offers existing participants only, as before.
   */
  newUsers?: Promise<Record<string, any> | null>;
}

/** What the dialog closes with after a save: how many were enrolled, and how many were already enrolled. */
export interface EnrollDialogResult { enrolled: number; skipped: number; }

const ENROLLED = 'workshop participant enrolled';

/**
 * Enroll participants (operator 2026-12-01). Hook prefix: enr.
 *
 * WHY it opens fast: the old dialog read the whole `profile_data` collection (and cached every full document) before it
 * showed anything, then drew every person as a mat-option. Now the list comes from the participant directory that the
 * access pickers already share (three short strings per person, kept for the session and cached for 10 minutes) plus
 * the new users the dashboard has already read, and only the first PAGE matches are drawn.
 *
 * WHY there are no duplicates: Enroll is disabled while a save is out and the dialog cannot be closed meanwhile; just
 * before writing, each chosen person is checked on the server and anyone already enrolled is skipped (one enrolment per
 * workshop); each person's two documents are written in one batch, so a failure never leaves half an enrolment. The
 * documents themselves are unchanged from the old dialog.
 */
@Component({
  selector: 'app-enroll',
  imports: [CommonModule, FormsModule],
  templateUrl: './enroll.component.html',
  styleUrls: ['./enroll.component.css'],
})
export class EnrollComponent implements OnInit, OnDestroy {
  private firestore = inject(Firestore);
  private access = inject(WorkshopAccessService);
  private cdr = inject(ChangeDetectorRef);
  private dialogRef = inject<MatDialogRef<EnrollComponent, EnrollDialogResult>>(MatDialogRef);
  data = inject<EnrollDialogData>(MAT_DIALOG_DATA);

  /** Rows drawn at a time; the search finds the rest. */
  static readonly PAGE = 100;

  /** null while the participant directory is being read. */
  directory: DirectoryPerson[] | null = null;
  directoryFailed = false;
  newUsers: Record<string, any> | null = null;
  newUsersState: 'loading' | 'ready' | 'none' = 'loading';
  /** null until the first enrolled snapshot: until then nobody can be offered (they might be enrolled already). */
  private enrolledIds: Set<string> | null = null;
  loadError = '';

  /** Both sources merged and sorted: rebuilt only when the directory or the new users change, not on every snapshot. */
  private merged: EnrollCandidate[] = [];
  private mergedFor: { directory: unknown; newUsers: unknown } | null = null;
  private candidates: EnrollCandidate[] = [];
  search = '';
  who: EnrollWho = 'all';
  limit = EnrollComponent.PAGE;
  shown: EnrollCandidate[] = [];
  total = 0;

  /** Picked people, in the order they were picked. */
  selected = new Map<string, EnrollCandidate>();
  saving = false;
  /** A save that has been out for a while: say so, but keep waiting (a retry now could enroll twice). */
  slow = false;
  error = '';
  private slowTimer: ReturnType<typeof setTimeout> | null = null;
  private sub: Subscription | null = null;
  private destroyed = false;

  ngOnInit(): void {
    const id = this.data?.workshopId;
    if (!id) { this.loadError = 'No workshop was given.'; return; }
    const ref = doc(this.firestore, 'workshopconfiguration', id);
    // Live, so someone enrolled elsewhere while the dialog is open drops out of the list (and out of the selection).
    this.sub = collectionSnapshots(query(collection(this.firestore, ENROLLED), where('workshopref', '==', ref))).subscribe({
      next: snaps => {
        this.enrolledIds = new Set(snaps.map(s => s.data()?.['profileid']).filter((p: unknown): p is string => typeof p === 'string' && !!p));
        this.rebuild();
      },
      error: err => {
        console.error('Enroll dialog: could not read who is enrolled:', err);
        this.loadError = 'Could not check who is already enrolled. Close this and try again.';
        this.cdr.markForCheck();
      },
    });
    this.access.getParticipantDirectory().then(people => {
      if (this.destroyed) return;
      this.directory = people || [];
      // getParticipantDirectory answers [] when its read failed; a real directory is never empty.
      this.directoryFailed = !this.directory.length;
      this.rebuild();
    });
    if (this.data.newUsers) {
      this.data.newUsers.then(nu => {
        if (this.destroyed) return;
        this.newUsers = nu || null;
        this.newUsersState = nu ? 'ready' : 'none';
        this.rebuild();
      }, () => { this.newUsersState = 'none'; this.rebuild(); });
    } else {
      this.newUsersState = 'none';
    }
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.sub?.unsubscribe();
    if (this.slowTimer) clearTimeout(this.slowTimer);
  }

  /** The list can be shown once we know who is enrolled and at least one source has landed. */
  get ready(): boolean {
    return !!this.enrolledIds && (this.directory !== null || this.newUsersState !== 'loading');
  }

  get selectedList(): EnrollCandidate[] { return [...this.selected.values()]; }

  private rebuild(): void {
    if (!this.enrolledIds) { this.cdr.markForCheck(); return; }
    if (!this.mergedFor || this.mergedFor.directory !== this.directory || this.mergedFor.newUsers !== this.newUsers) {
      this.merged = mergeCandidates(this.directory, this.newUsers);
      this.mergedFor = { directory: this.directory, newUsers: this.newUsers };
    }
    this.candidates = withoutEnrolled(this.merged, this.enrolledIds);
    // Someone picked here but enrolled meanwhile (elsewhere) is no longer offered: drop them from the selection too.
    if (!this.saving) for (const id of [...this.selected.keys()]) if (this.enrolledIds.has(id)) this.selected.delete(id);
    this.refresh();
  }

  private refresh(): void {
    const r = searchCandidates(this.candidates, this.search, this.who, this.limit);
    this.shown = r.shown;
    this.total = r.total;
    this.cdr.markForCheck();
  }

  onSearch(): void { this.limit = EnrollComponent.PAGE; this.refresh(); }
  clearSearch(): void { this.search = ''; this.onSearch(); }
  setWho(w: EnrollWho): void { this.who = w; this.limit = EnrollComponent.PAGE; this.refresh(); }
  showMore(): void { this.limit += EnrollComponent.PAGE; this.refresh(); }

  toggle(c: EnrollCandidate): void {
    if (this.saving) return;
    if (this.selected.has(c.id)) this.selected.delete(c.id); else this.selected.set(c.id, c);
    this.error = '';
  }
  unselect(c: EnrollCandidate): void { if (!this.saving) this.selected.delete(c.id); }
  clearSelection(): void { if (!this.saving) this.selected.clear(); }

  initials(c: EnrollCandidate): string { return candidateInitials(c); }
  trackById(_: number, c: EnrollCandidate): string { return c.id; }

  /** Nobody left to enroll at all (not just for this search or filter). */
  get nobodyLeft(): boolean {
    // Not when a source failed: an empty list then means "could not load", never "everyone is enrolled" (review 2026-12-01).
    return this.ready && !this.candidates.length && this.directory !== null && !this.directoryFailed
      && this.newUsersState !== 'loading' && !(this.newUsersState === 'none' && !!this.data.newUsers);
  }

  async enroll(): Promise<void> {
    if (this.saving || !this.selected.size || !this.data?.workshopId) return;
    this.saving = true;
    this.error = '';
    this.dialogRef.disableClose = true;
    this.slowTimer = setTimeout(() => { this.slow = true; this.cdr.markForCheck(); }, 10_000);
    const workshopref = doc(this.firestore, 'workshopconfiguration', this.data.workshopId);
    const ids = [...this.selected.keys()];
    let enrolled = 0;
    let skipped = 0;
    try {
      const [wsSnap, already] = await Promise.all([getDoc(workshopref), this.alreadyEnrolled(ids, workshopref)]);
      const ws: any = wsSnap.data() || {};
      for (const id of ids) if (already.has(id)) { this.selected.delete(id); skipped++; }
      // 2 writes a person; a batch takes 500.
      for (const part of chunk(ids.filter(id => !already.has(id)), 200)) {
        const batch = writeBatch(this.firestore);
        for (const profileid of part) {
          const participantWorkshopRef = doc(collection(this.firestore, 'participant workshop'));
          const enrolledRef = doc(collection(this.firestore, ENROLLED));
          batch.set(enrolledRef, {
            profileid,
            status: 'enrolled',
            workshopref,
            enrollmentdate: serverTimestamp(),
            workshopStartedAt: serverTimestamp(),
            participantworkshopref: participantWorkshopRef,
          });
          batch.set(participantWorkshopRef, {
            created: serverTimestamp(),
            docref: participantWorkshopRef,
            profileid,
            workshopparticipantenrolledRef: enrolledRef,
            workshopref,
            detailpage: ws['detailpage'] || null,
            challenges: ws['challenges'] || null,
          });
        }
        await batch.commit();
        part.forEach(id => this.selected.delete(id));
        enrolled += part.length;
      }
      this.finishSave();
      this.dialogRef.close({ enrolled, skipped });
    } catch (err) {
      console.error('Enrollment failed:', err);
      this.finishSave();
      this.error = enrolled
        ? `${enrolled} ${enrolled === 1 ? 'person was' : 'people were'} enrolled. The others could not be saved. Check the connection and try again.`
        : 'Could not enroll. Nothing was saved. Check the connection and try again.';
      this.cdr.markForCheck();
    }
  }

  /** The chosen people who already have an enrolled doc for this workshop — read from the server, not the cache. */
  private async alreadyEnrolled(ids: string[], workshopref: any): Promise<Set<string>> {
    const col = collection(this.firestore, ENROLLED);
    // One small query a person (two equality filters need no composite index).
    const snaps = await Promise.all(ids.map(id =>
      getDocsFromServer(query(col, where('workshopref', '==', workshopref), where('profileid', '==', id)))));
    const out = new Set<string>();
    snaps.forEach((s, i) => { if (!s.empty) out.add(ids[i]); });
    return out;
  }

  private finishSave(): void {
    if (this.slowTimer) { clearTimeout(this.slowTimer); this.slowTimer = null; }
    this.slow = false;
    this.saving = false;
    this.dialogRef.disableClose = false;
  }

  cancel(): void {
    if (this.saving) return;
    this.dialogRef.close();
  }
}
