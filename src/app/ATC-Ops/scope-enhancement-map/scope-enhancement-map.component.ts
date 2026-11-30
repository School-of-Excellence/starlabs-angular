import { CommonModule } from '@angular/common';
import { Component, OnInit, ViewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Auth } from '@angular/fire/auth';
import {
  collection, doc, Firestore, getDoc, getDocs, query, serverTimestamp, setDoc, where, writeBatch,
} from '@angular/fire/firestore';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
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
  Actor, AuthorList, BATCH_LIMIT, BUILD_RULES, CLASS_LABEL, CLASSES, CLASSIFY_DOC, COLLECTION, docToRow,
  EMPTY_FILTER, EpisodeClass, EpisodeRow, episodeMetadata, filterRows, isoDay, ParsedImport, parseAuthorList,
  RowFilter, tileCounts, Tiles, titleCase, toMs, transcriptFields,
} from './scope-enhancement-map';
import { FormsViewDialog, FormsViewData } from './forms-view.dialog';
import { SeTranscriptDialog, SeTranscriptData } from './se-transcript.dialog';
import { AuthorSetupDialog } from './author-setup.dialog';
import { EpisodeImportDialog } from './episode-import.dialog';

/**
 * Scope Enhancement ↔ required-author ATC map.
 *
 * Reads ONE precomputed collection, firestore-atc/atc_se_transcript — one doc per ATC episode
 * (written once by the Import button from the reference project's episodes_export.json) — and
 * lets the operator paste the episode's Scope Enhancement transcript into the SAME doc.
 *
 * Load = 1 classify read + 1 query. Writes happen only on explicit operator actions: import,
 * transcript save, one-time author-list setup.
 *
 * Plan: specs/plans/2026-11-26-scope-enhancement-atc-transcript-map.md (§11)
 */
@Component({
  selector: 'app-scope-enhancement-map',
  standalone: true,
  imports: [
    CommonModule, FormsModule,
    MatTableModule, MatPaginatorModule, MatSortModule,
    MatFormFieldModule, MatInputModule, MatButtonModule, MatIconModule, MatSelectModule,
    MatDialogModule, MatProgressSpinnerModule, MatTooltipModule, MatSnackBarModule,
  ],
  templateUrl: './scope-enhancement-map.component.html',
  styleUrl: './scope-enhancement-map.component.css',
})
export class ScopeEnhancementMapComponent implements OnInit {
  @ViewChild(MatPaginator) set paginatorRef(p: MatPaginator) { if (p) this.dataSource.paginator = p; }
  @ViewChild(MatSort) set sortRef(s: MatSort) { if (s) this.dataSource.sort = s; }

  readonly CLASS_LABEL = CLASS_LABEL;
  readonly classOptions = CLASSES;
  readonly rules = BUILD_RULES;
  readonly isoDay = isoDay;
  readonly titleCase = titleCase;

  // authors
  authors: AuthorList | null = null;
  authorsLoading = true;
  authorsError: string | null = null;
  authorsMissing = false;
  showAuthorIds = false;

  // episodes
  loading = false;
  loaded = false;
  loadError: string | null = null;
  importing = false;
  importProgress = 0;
  importTotal = 0;

  rows: EpisodeRow[] = [];
  tiles: Tiles = tileCounts([]);
  filter: RowFilter = { ...EMPTY_FILTER };
  dataSource = new MatTableDataSource<EpisodeRow>([]);
  displayedColumns = ['participant', 'specialist', 'prescription', 'queue', 'forms', 'transcript', 'action'];
  queueOptions: Array<{ id: string; name: string }> = [];

  private actor: Actor | null = null;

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
        case 'forms': return r.cls;
        case 'transcript': return r.hasTranscript ? r.chars : -1;
        default: return '';
      }
    };
  }

  async ngOnInit(): Promise<void> {
    await this.loadAuthors();
    await this.load();
  }

  // ── authors ────────────────────────────────────────────────────────────────────────────────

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

  /** One-time setup of classify/requiredatcauthors from the reference requiredauthorlist.json. */
  openAuthorSetup(): void {
    this.dialog.open(AuthorSetupDialog, { width: '560px', autoFocus: false })
      .afterClosed().subscribe(async (list: AuthorList | undefined) => {
        if (!list?.authors.length) return;
        try {
          await setDoc(doc(this.firestore, CLASSIFY_DOC.collection, CLASSIFY_DOC.id), {
            authors: list.authors.map((a) => ({ id: a.id, name: a.name })),
            updatedat: serverTimestamp(),
            updatedby: await this.getActor(),
          });
          this.snackbar.open(`Saved ${list.authors.length} required authors`, 'Close', { duration: 3000 });
          await this.loadAuthors();
          this.rebuildRows();
        } catch (e: any) {
          console.error('author setup failed', e);
          this.snackbar.open(`Save failed: ${e?.message ?? e}`, 'Close', { duration: 6000 });
        }
      });
  }

  // ── load (1 query) ─────────────────────────────────────────────────────────────────────────

  private docs: Array<{ id: string; data: any }> = [];

  async load(): Promise<void> {
    if (this.loading) return;
    this.loading = true;
    this.loadError = null;
    try {
      const snap = await getDocs(collection(this.atcSvc.atcDb, COLLECTION));
      this.docs = snap.docs.map((d) => ({ id: d.id, data: d.data() }));
      this.rebuildRows();
      this.loaded = true;
    } catch (e: any) {
      console.error('load failed', e);
      this.loadError = e?.message ?? String(e);
    } finally {
      this.loading = false;
    }
  }

  /** Docs → rows (re-run when the author list changes, so specialist names follow classify). */
  private rebuildRows(): void {
    this.rows = this.docs
      .map((d) => docToRow(d.id, d.data, this.authors))
      .filter((r): r is EpisodeRow => !!r)
      .sort((a, b) => a.rxStart - b.rxStart);
    const qs = new Map<string, string>();
    this.rows.forEach((r) => r.queueId && qs.set(r.queueId, r.queueName));
    this.queueOptions = [...qs].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
    this.applyView();
  }

  // ── import (one-time, from episodes_export.json) ───────────────────────────────────────────

  openImport(): void {
    this.dialog.open(EpisodeImportDialog, { width: '620px', autoFocus: false, data: { existing: this.rows.length } })
      .afterClosed().subscribe((parsed: ParsedImport | undefined) => { if (parsed?.ok) void this.runImport(parsed); });
  }

  /**
   * Upsert every episode's METADATA in batches (setDoc merge). The metadata never contains a
   * transcript field, so re-importing cannot overwrite a transcript already pasted.
   */
  private async runImport(parsed: ParsedImport): Promise<void> {
    this.importing = true;
    this.importProgress = 0;
    this.importTotal = parsed.episodes.length;
    try {
      for (let i = 0; i < parsed.episodes.length; i += BATCH_LIMIT) {
        const batch = writeBatch(this.atcSvc.atcDb);
        for (const e of parsed.episodes.slice(i, i + BATCH_LIMIT)) {
          batch.set(doc(this.atcSvc.atcDb, COLLECTION, e.anchorAtcId), episodeMetadata(e, serverTimestamp()), { merge: true });
        }
        await batch.commit();
        this.importProgress = Math.min(i + BATCH_LIMIT, parsed.episodes.length);
      }
      this.snackbar.open(`Imported ${parsed.episodes.length} episodes`, 'Close', { duration: 4000 });
      await this.load();
    } catch (e: any) {
      console.error('import failed', e);
      this.snackbar.open(`Import failed after ${this.importProgress} episodes: ${e?.message ?? e}`, 'Close', { duration: 8000 });
    } finally {
      this.importing = false;
    }
  }

  // ── view ───────────────────────────────────────────────────────────────────────────────────

  applyView(): void {
    this.tiles = tileCounts(this.rows);
    this.dataSource.data = filterRows(this.rows, this.filter);
    this.dataSource.paginator?.firstPage();
  }

  clearFilters(): void { this.filter = { ...EMPTY_FILTER }; this.applyView(); }
  focusClass(cls: EpisodeClass): void { this.filter = { ...EMPTY_FILTER, cls }; this.applyView(); }
  focusTranscript(t: 'yes' | 'no'): void { this.filter = { ...EMPTY_FILTER, transcript: t }; this.applyView(); }

  prescriptionLabel(r: EpisodeRow): string {
    return isoDay(r.rxStart) === isoDay(r.rxEnd) ? isoDay(r.rxStart) : `${isoDay(r.rxStart)} → ${isoDay(r.rxEnd)}`;
  }

  kChars(n: number): string { return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n); }

  // ── dialogs ────────────────────────────────────────────────────────────────────────────────

  /** Reads only this episode's 1–3 form docs, on click. */
  viewForms(r: EpisodeRow): void {
    const data: FormsViewData = {
      row: r,
      loadForm: async (docId) => {
        const s = await getDoc(doc(this.atcSvc.formsDb, 'formsByClient', docId));
        if (!s.exists()) return null;
        const d: any = s.data();
        return { formname: String(d.formname ?? d.formid ?? docId), date: toMs(d.date), formarray: Array.isArray(d.formarray) ? d.formarray : [] };
      },
    };
    this.dialog.open(FormsViewDialog, { data, width: '760px', maxHeight: '90vh', autoFocus: false });
  }

  openTranscript(r: EpisodeRow): void {
    const data: SeTranscriptData = {
      row: r,
      load: async () => {
        const s = await getDoc(doc(this.atcSvc.atcDb, COLLECTION, r.key));
        const d: any = s.exists() ? s.data() : null;
        if (!d?.transcript_text) return null;
        return {
          text: String(d.transcript_text), chars: Number(d.chars ?? 0),
          savedAt: toMs(d.savedat), updatedAt: toMs(d.updatedat),
          updatedBy: d.updatedby?.name ?? d.updatedby?.pid ?? null,
        };
      },
      save: (text) => this.saveTranscript(r, text),
    };
    this.dialog.open(SeTranscriptDialog, { data, width: '760px', maxHeight: '90vh', autoFocus: false });
  }

  /** Merge the transcript into the episode's own doc, then update the row in place. */
  private async saveTranscript(r: EpisodeRow, text: string): Promise<void> {
    const fields = transcriptFields(text, await this.getActor(), serverTimestamp(), !r.hasTranscript);
    await setDoc(doc(this.atcSvc.atcDb, COLLECTION, r.key), fields, { merge: true });
    const d = this.docs.find((x) => x.id === r.key);
    if (d) d.data = { ...d.data, ...fields, updatedat: Date.now() };
    this.rebuildRows();
    this.snackbar.open(`Transcript saved for ${r.participantName || r.profileid}`, 'Close', { duration: 3000 });
  }

  private async getActor(): Promise<Actor> {
    if (this.actor) return this.actor;
    let uid: string | null = null, pid: string | null = null, name: string | null = null;
    try {
      // the guard's uid is set late on a page refresh — fall back to the Auth handle
      uid = (await this.guard.getuid()) ?? this.auth.currentUser?.uid ?? null;
      if (uid) {
        const s = await getDocs(query(collection(this.firestore, 'profile_data'),
          where('user_ref', '==', doc(this.firestore, 'user_data', uid))));
        pid = s.docs[0]?.id ?? null;
        name = (s.docs[0]?.data() as any)?.name ?? null;
      }
    } catch (e) { console.error('actor lookup failed', e); }
    this.actor = { uid, pid, name };
    return this.actor;
  }
}
