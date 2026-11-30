import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  collection, doc, Firestore, getDoc, getDocs, query, serverTimestamp, setDoc, where,
} from '@angular/fire/firestore';
import { Auth } from '@angular/fire/auth';
import { MatButtonModule } from '@angular/material/button';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatNativeDateModule } from '@angular/material/core';
import { MatPaginator, MatPaginatorModule } from '@angular/material/paginator';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatSort, MatSortModule } from '@angular/material/sort';
import { MatTableDataSource, MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';

import { AuthguardService } from '../../authguard.service';
import { AtcFirebaseService } from '../atc-firebase.service';
import {
  Actor, AuthorList, buildProfileEpisodes, chunk, CLASS_LABEL, CLASSIFY_DOC, DEFAULT_END_DATE,
  DEFAULT_GAP_DAYS, EMPTY_FILTER, EpisodeClass, EpisodeRow, endExclusive, filterRows, FormGroup,
  GAP_DAY_OPTIONS, groupForms, isoDay, MATCH_WINDOW_DAYS, MatchedEpisode, parseAuthorList,
  REQUIRED_FORM_LIST, RowFilter, SKIP_LABEL, tileCounts, Tiles, toAtcRec, toEpisodeRow, toFormRec,
  toMs, TRANSCRIPT_COLLECTION, TranscriptInfo, transcriptPayload, authorIds,
} from './scope-enhancement-map';
import { FormsViewDialog, FormsViewData } from './forms-view.dialog';
import { SkippedListDialog } from './skipped-list.dialog';
import { SeTranscriptDialog, SeTranscriptData } from './se-transcript.dialog';
import { AuthorSetupDialog } from './author-setup.dialog';

/**
 * Scope Enhancement ↔ required-author ATC map.
 *
 * For every EPISODE of ATCs written by a required author (classify/requiredatcauthors) up to
 * an end date: which forms put the participant in scope, and is a Scope Enhancement transcript
 * mapped to it (firestore-atc/atc_se_transcript)? The operator pastes a missing one.
 *
 * All matching rules live in ./scope-enhancement-map.ts (pure). This class only fetches and
 * orchestrates. Fetches happen ONCE per Load; the end date and the episode gap are applied
 * client-side, so changing either re-runs the pipeline without re-reading Firestore (only
 * newly-needed names / transcripts are fetched).
 *
 * Read-only on every collection except two writes the operator triggers explicitly:
 * the transcript (atc_se_transcript) and the one-time author-list setup (classify).
 *
 * Plan: specs/plans/2026-11-26-scope-enhancement-atc-transcript-map.md
 */

/** Minimal ATC fields kept after the fetch, so the end date / gap can change without a re-read. */
interface AtcRaw { id: string; data: Record<string, unknown>; }

@Component({
  selector: 'app-scope-enhancement-map',
  standalone: true,
  imports: [
    CommonModule, FormsModule,
    MatTableModule, MatPaginatorModule, MatSortModule,
    MatFormFieldModule, MatInputModule, MatButtonModule, MatIconModule, MatSelectModule,
    MatDialogModule, MatProgressSpinnerModule, MatTooltipModule, MatSnackBarModule,
    MatDatepickerModule, MatNativeDateModule,
  ],
  templateUrl: './scope-enhancement-map.component.html',
  styleUrl: './scope-enhancement-map.component.css',
})
export class ScopeEnhancementMapComponent implements OnInit, OnDestroy {
  @ViewChild(MatPaginator) set paginatorRef(p: MatPaginator) { if (p) this.dataSource.paginator = p; }
  @ViewChild(MatSort) set sortRef(s: MatSort) { if (s) this.dataSource.sort = s; }

  readonly CLASS_LABEL = CLASS_LABEL;
  readonly gapOptions = GAP_DAY_OPTIONS;
  readonly matchWindowDays = MATCH_WINDOW_DAYS;
  readonly classOptions: EpisodeClass[] = ['first_cycle', 'second_cycle', 'standalone_preatc'];
  readonly isoDay = isoDay;

  // ── settings ──
  endDate: Date = this.parseDay(DEFAULT_END_DATE);
  gapDays = DEFAULT_GAP_DAYS;

  // ── authors ──
  authors: AuthorList | null = null;
  authorsLoading = true;
  authorsError: string | null = null;
  authorsMissing = false;
  showAuthorIds = false;

  // ── load state ──
  loading = false;
  loaded = false;
  phase = '';
  progress = 0;
  progressTotal = 0;
  loadError: string | null = null;

  // ── fetched data (one Load) ──
  private formGroups = new Map<string, FormGroup[]>();
  private atcsByPid = new Map<string, AtcRaw[]>();
  private profileNames = new Map<string, string>();
  private queueNames = new Map<string, string>();
  /** atcid → transcript doc, for every atcid already looked up. */
  private transcriptByAtc = new Map<string, TranscriptInfo & { atcids: string[] }>();
  private transcriptChecked = new Set<string>();
  private matchedByPid = new Map<string, MatchedEpisode[]>();

  // ── view ──
  rows: EpisodeRow[] = [];
  skipped: EpisodeRow[] = [];
  tiles: Tiles = tileCounts([], 0);
  filter: RowFilter = { ...EMPTY_FILTER };
  dataSource = new MatTableDataSource<EpisodeRow>([]);
  displayedColumns = ['participant', 'specialist', 'prescription', 'queue', 'forms', 'transcript', 'action'];
  queueOptions: Array<{ id: string; name: string }> = [];

  private actor: Actor | null = null;
  private destroyed = false;
  private loadSeq = 0;

  constructor(
    private firestore: Firestore,
    private atcSvc: AtcFirebaseService,
    private guard: AuthguardService,
    private auth: Auth,
    private dialog: MatDialog,
    private snackbar: MatSnackBar,
  ) {
    this.dataSource.sortingDataAccessor = (r, col) => {
      switch (col) {
        case 'participant': return r.participantName.toLowerCase();
        case 'specialist': return r.specialistNames.join(', ').toLowerCase();
        case 'prescription': return r.rxStart;
        case 'queue': return r.queueName.toLowerCase();
        case 'forms': return r.cls ?? '';
        case 'transcript': return r.transcript ? r.transcript.chars : -1;
        default: return '';
      }
    };
  }

  ngOnInit(): void { void this.loadAuthors(); }
  ngOnDestroy(): void { this.destroyed = true; }

  // ── authors (classify/requiredatcauthors) ──────────────────────────────────────────────────

  async loadAuthors(): Promise<void> {
    this.authorsLoading = true;
    this.authorsError = null;
    this.authorsMissing = false;
    try {
      const snap = await getDoc(doc(this.firestore, CLASSIFY_DOC.collection, CLASSIFY_DOC.id));
      const list = parseAuthorList(snap.exists() ? snap.data() : null);
      this.authors = list.authors.length ? list : null;
      this.authorsMissing = !list.authors.length;
    } catch (e: any) {
      console.error('loadAuthors failed', e);
      this.authorsError = e?.message ?? 'Failed to load the required author list';
    } finally {
      this.authorsLoading = false;
    }
  }

  /**
   * One-time setup when classify/requiredatcauthors does not exist yet: the operator pastes
   * the reference requiredauthorlist.json ({ name: id }) and it is saved as
   * { authors: [{ id, name }] }. Done through the operator's own app session — the
   * reference project's service account is read-only, and the JSON must never be committed.
   */
  openAuthorSetup(): void {
    const ref = this.dialog.open(AuthorSetupDialog, { width: '560px', autoFocus: false });
    ref.afterClosed().subscribe(async (list: AuthorList | undefined) => {
      if (!list?.authors.length) return;
      try {
        await setDoc(doc(this.firestore, CLASSIFY_DOC.collection, CLASSIFY_DOC.id), {
          authors: list.authors.map((a) => ({ id: a.id, name: a.name })),
          updatedat: serverTimestamp(),
          updatedby: await this.getActor(),
        });
        this.snackbar.open(`Saved ${list.authors.length} required authors`, 'Close', { duration: 3000 });
        await this.loadAuthors();
      } catch (e: any) {
        console.error('author setup failed', e);
        this.snackbar.open(`Save failed: ${e?.message ?? e}`, 'Close', { duration: 6000 });
      }
    });
  }

  // ── load ───────────────────────────────────────────────────────────────────────────────────

  async load(): Promise<void> {
    if (!this.authors || this.loading) return;
    const seq = ++this.loadSeq;
    this.loading = true;
    this.loaded = false;
    this.loadError = null;
    this.formGroups.clear();
    this.atcsByPid.clear();
    this.transcriptByAtc.clear();
    this.transcriptChecked.clear();
    this.rows = []; this.skipped = [];
    this.applyView();

    try {
      // ① forms — one query; no orderBy, so no composite index is needed (sorted in groupForms)
      this.phase = 'Reading forms';
      const fsnap = await getDocs(query(
        collection(this.atcSvc.formsDb, 'formsByClient'),
        where('formid', 'in', REQUIRED_FORM_LIST),
      ));
      const forms = fsnap.docs.map((d) => toFormRec(d.id, d.data())).filter((f): f is NonNullable<typeof f> => !!f);
      this.formGroups = groupForms(forms);
      if (seq !== this.loadSeq) return;

      // ② ATCs — one equality query per form-profile, bounded pool
      const pids = [...this.formGroups.keys()];
      this.phase = 'Reading ATCs';
      this.progress = 0;
      this.progressTotal = pids.length;
      let cursor = 0;
      const worker = async () => {
        while (cursor < pids.length && !this.destroyed && seq === this.loadSeq) {
          const pid = pids[cursor++];
          try {
            const snap = await getDocs(query(collection(this.atcSvc.atcDb, 'atc_alpha'), where('profileid', '==', pid)));
            this.atcsByPid.set(pid, snap.docs.map((d) => {
              const a: any = d.data();
              // keep only what the filters need — the full doc carries the whole ATC body
              return { id: d.id, data: {
                profileid: a.profileid, isdelete: a.isdelete, status: a.status, product: a.product,
                author: authorIds(a.author), prescription_date: toMs(a.prescription_date),
              } };
            }));
          } catch (e) {
            console.error(`atc_alpha read failed for ${pid}`, e);
            this.atcsByPid.set(pid, []);
          }
          if (++this.progress % 100 === 0) this.recompute(false);
        }
      };
      await Promise.all(Array.from({ length: 12 }, worker));
      if (seq !== this.loadSeq) return;

      // ③ names, queues, transcripts for the episodes that came out
      this.recompute(false);
      this.phase = 'Reading names & transcripts';
      await this.enrich();
      if (seq !== this.loadSeq) return;
      this.recompute(true);
      this.loaded = true;
    } catch (e: any) {
      console.error('load failed', e);
      this.loadError = e?.message ?? String(e);
    } finally {
      if (seq === this.loadSeq) { this.loading = false; this.phase = ''; }
    }
  }

  /** End date / gap changed — re-run the pipeline on the data already fetched. */
  async onSettingsChange(): Promise<void> {
    if (!this.loaded || this.loading || !this.endDate) return;   // a cleared date input is null
    this.recompute(false);
    this.loading = true;
    this.phase = 'Reading names & transcripts';
    try { await this.enrich(); } finally { this.loading = false; this.phase = ''; }
    this.recompute(true);
  }

  /** Pure pipeline over the fetched data → rows / skipped / tiles. */
  private recompute(final: boolean): void {
    if (!this.authors || !this.endDate) return;
    const endExcl = endExclusive(this.endDate);
    this.matchedByPid.clear();
    const rows: EpisodeRow[] = [], skipped: EpisodeRow[] = [];
    this.atcsByPid.forEach((raws, pid) => {
      const atcs = raws.map((r) => toAtcRec(r.id, r.data, this.authors!.ids, endExcl)).filter((a): a is NonNullable<typeof a> => !!a);
      if (!atcs.length) return;
      const matched = buildProfileEpisodes(atcs, this.formGroups.get(pid) ?? [], this.gapDays);
      this.matchedByPid.set(pid, matched);
      for (const m of matched) {
        const row = toEpisodeRow(m, this.authors!, (p) => this.profileNames.get(p) ?? '', (q) => this.queueNames.get(q) ?? q);
        row.transcript = this.transcriptFor(row.atcIds);
        (m.cls ? rows : skipped).push(row);
      }
    });
    rows.sort((a, b) => a.rxStart - b.rxStart);
    this.rows = rows;
    this.skipped = skipped;
    const qs = new Map<string, string>();
    rows.forEach((r) => r.queueId && qs.set(r.queueId, r.queueName));
    this.queueOptions = [...qs].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
    if (final || !this.loaded) this.applyView();
  }

  private transcriptFor(atcIds: string[]): TranscriptInfo | null {
    for (const id of atcIds) {
      const t = this.transcriptByAtc.get(id);
      if (t) return { docId: t.docId, chars: t.chars, updatedAt: t.updatedAt };
    }
    return null;
  }

  /** Fetch whatever names / queue names / transcript lookups the current rows still need. */
  private async enrich(): Promise<void> {
    const all = [...this.rows, ...this.skipped];
    const pids = [...new Set(all.map((r) => r.profileid))].filter((p) => !this.profileNames.has(p));
    const qids = [...new Set(all.map((r) => r.queueId).filter(Boolean))].filter((q) => !this.queueNames.has(q));
    const atcIds = [...new Set(this.rows.flatMap((r) => r.atcIds))].filter((id) => !this.transcriptChecked.has(id));

    const pool = async <T>(items: T[], fn: (x: T) => Promise<void>, size = 12) => {
      let i = 0;
      await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
        while (i < items.length && !this.destroyed) await fn(items[i++]);
      }));
    };

    await Promise.all([
      pool(pids, async (pid) => {
        try {
          const s = await getDoc(doc(this.firestore, 'profile_data', pid));
          const p: any = s.exists() ? s.data() : {};
          const name = String(p.name || [p.firstname, p.lastname].filter(Boolean).join(' ') || '').replace(/\s+/g, ' ').trim();
          this.profileNames.set(pid, name);
        } catch { this.profileNames.set(pid, ''); }
      }),
      pool(qids, async (qid) => {
        try {
          const s = await getDoc(doc(this.firestore, 'queue generation', qid));
          this.queueNames.set(qid, s.exists() ? String((s.data() as any)?.queuename ?? qid) : qid);
        } catch { this.queueNames.set(qid, qid); }
      }),
      pool(chunk(atcIds), async (ids) => {
        try {
          const snap = await getDocs(query(collection(this.atcSvc.atcDb, TRANSCRIPT_COLLECTION), where('atcids', 'array-contains-any', ids)));
          snap.docs.forEach((d) => this.indexTranscript(d.id, d.data()));
          ids.forEach((id) => this.transcriptChecked.add(id));
        } catch (e) { console.error('transcript lookup failed', e); }
      }, 6),
    ]);
  }

  private indexTranscript(docId: string, d: any): void {
    const atcids: string[] = Array.isArray(d?.atcids) ? d.atcids : [];
    const info = { docId, chars: Number(d?.chars ?? String(d?.transcript_text ?? '').length), updatedAt: toMs(d?.updatedat), atcids };
    atcids.forEach((id) => this.transcriptByAtc.set(id, info));
  }

  // ── view ───────────────────────────────────────────────────────────────────────────────────

  applyView(): void {
    this.tiles = tileCounts(this.rows, this.skipped.length);
    this.dataSource.data = filterRows(this.rows, this.filter);
    this.dataSource.paginator?.firstPage();
  }

  clearFilters(): void { this.filter = { ...EMPTY_FILTER }; this.applyView(); }

  focusClass(cls: EpisodeClass | ''): void { this.filter = { ...EMPTY_FILTER, cls }; this.applyView(); }
  focusTranscript(t: '' | 'yes' | 'no'): void { this.filter = { ...EMPTY_FILTER, transcript: t }; this.applyView(); }

  get progressPct(): number { return this.progressTotal ? Math.round((this.progress / this.progressTotal) * 100) : 0; }
  get endDateLabel(): string { return this.endDate ? isoDay(endExclusive(this.endDate) - 1) : '—'; }

  prescriptionLabel(r: EpisodeRow): string {
    return r.rxStart === r.rxEnd || isoDay(r.rxStart) === isoDay(r.rxEnd)
      ? isoDay(r.rxStart) : `${isoDay(r.rxStart)} → ${isoDay(r.rxEnd)}`;
  }

  kChars(n: number): string { return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n); }

  // ── dialogs ────────────────────────────────────────────────────────────────────────────────

  viewForms(r: EpisodeRow): void {
    const data: FormsViewData = {
      row: r,
      authors: this.authors!,
      groups: this.formGroups.get(r.profileid) ?? [],
      matched: this.matchedByPid.get(r.profileid) ?? [],
      queueName: (q) => this.queueNames.get(q) ?? q,
      loadFormArray: async (docId) => {
        const s = await getDoc(doc(this.atcSvc.formsDb, 'formsByClient', docId));
        return s.exists() ? ((s.data() as any)?.formarray ?? []) : [];
      },
    };
    this.dialog.open(FormsViewDialog, { data, width: '760px', maxHeight: '90vh', autoFocus: false });
  }

  viewSkipped(): void {
    this.dialog.open(SkippedListDialog, {
      data: { rows: this.skipped, skipLabel: SKIP_LABEL, viewForms: (r: EpisodeRow) => this.viewForms(r) },
      width: '900px', maxHeight: '90vh', autoFocus: false,
    });
  }

  openTranscript(r: EpisodeRow): void {
    const data: SeTranscriptData = {
      row: r,
      load: async () => {
        if (!r.transcript) return null;
        const s = await getDoc(doc(this.atcSvc.atcDb, TRANSCRIPT_COLLECTION, r.transcript.docId));
        if (!s.exists()) return null;
        const d: any = s.data();
        return {
          text: String(d.transcript_text ?? ''), chars: Number(d.chars ?? 0),
          savedAt: toMs(d.savedat), updatedAt: toMs(d.updatedat),
          updatedBy: d.updatedby?.pid ?? d.updatedby?.uid ?? null,
          atcids: Array.isArray(d.atcids) ? d.atcids : [],
        };
      },
      save: (text, existingAtcIds) => this.saveTranscript(r, text, existingAtcIds),
    };
    this.dialog.open(SeTranscriptDialog, { data, width: '760px', maxHeight: '90vh', autoFocus: false });
  }

  /**
   * Write the episode's transcript. A row whose transcript already exists writes back to THAT
   * doc (its anchor may differ if the gap setting changed since it was saved) and unions the
   * atcids, so an earlier grouping's ATC ids still find it.
   */
  private async saveTranscript(r: EpisodeRow, text: string, existingAtcIds: string[]): Promise<void> {
    const isNew = !r.transcript;
    const docId = r.transcript?.docId ?? r.key;
    const payload = transcriptPayload(r, text, this.gapDays, await this.getActor(), serverTimestamp(), isNew);
    payload['atcids'] = [...new Set([...existingAtcIds, ...r.atcIds])];
    await setDoc(doc(this.atcSvc.atcDb, TRANSCRIPT_COLLECTION, docId), payload, { merge: true });
    this.indexTranscript(docId, { ...payload, updatedat: Date.now() });
    this.recompute(true);
    this.snackbar.open(`Transcript saved for ${r.participantName || r.profileid}`, 'Close', { duration: 3000 });
  }

  private async getActor(): Promise<Actor> {
    if (this.actor) return this.actor;
    let uid: string | null = null, pid: string | null = null;
    try {
      // the guard's uid is set late on a page refresh — fall back to the Auth handle
      uid = (await this.guard.getuid()) ?? this.auth.currentUser?.uid ?? null;
      if (uid) {
        const s = await getDocs(query(collection(this.firestore, 'profile_data'),
          where('user_ref', '==', doc(this.firestore, 'user_data', uid))));
        pid = s.docs[0]?.id ?? null;
      }
    } catch (e) { console.error('actor lookup failed', e); }
    this.actor = { uid, pid };
    return this.actor;
  }

  private parseDay(s: string): Date {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
}
