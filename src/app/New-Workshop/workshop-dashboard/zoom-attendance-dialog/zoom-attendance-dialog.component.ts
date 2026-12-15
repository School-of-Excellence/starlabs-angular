import { ChangeDetectorRef, Component, ElementRef, NgZone, OnInit, ViewChild, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { Firestore, FieldPath, deleteField, doc, getDoc, runTransaction, serverTimestamp } from '@angular/fire/firestore';
import { Storage, UploadTask, deleteObject, getDownloadURL, ref, uploadBytesResumable } from '@angular/fire/storage';
import {
  AttendancePerson, MatchCounts, RowMatch, SETTINGS_DOC_SAFE_BYTES, SHEET_MAX_BYTES, SavedAttendance, SheetRow,
  attendanceToSave, firestoreSizeEstimate, matchCounts, matchRows, readSavedAttendance, sheetExtension, sheetRows,
  sheetStoragePath,
} from './zoom-attendance';

/** What the dashboard hands the dialog. */
export interface ZoomAttendanceDialogData {
  workshopId: string;
  /** The zoom call's challengeid: the key its attendance is saved under. */
  callKey: string;
  callTitle: string;
  /** The enrolled people, once the dashboard has every name and email; null when they could not be read. */
  people: Promise<AttendancePerson[] | null>;
  /** This zoom call's saved upload, if there is one: the dialog opens on it. */
  saved: SavedAttendance | null;
  /**
   * Upload, replace and delete (operator 2026-12-15: the shared clear list only). Without it the dialog only shows a
   * saved upload; the dashboard does not open it for a zoom call with nothing saved.
   */
  canManage: boolean;
  /** Who is uploading (their profile id), stored with the upload. */
  uploadedBy: string | null;
  /** Name and email for a profile id the dashboard holds; '' when it does not (the dialog then reads the person). */
  personOf: (profileid: string) => { name: string; email: string };
}

/**
 * The dialog closes with the zoom call's saved entry when it has one, and whether THIS dialog saved it (false when it
 * only showed it, or someone else's upload got there first); with entry null and deleted set when this dialog deleted
 * it; else nothing (nothing changed).
 */
export type ZoomAttendanceDialogResult =
  { entry: SavedAttendance | null; savedNow: boolean; deleted?: boolean } | undefined;

type Stage = 'loading' | 'failed' | 'choose' | 'reading' | 'results' | 'saving' | 'saved' | 'deleting';
type RowFilter = 'all' | 'below' | 'full';

const SETTINGS = 'workshopsettings';
/** Not-saved choices in a row's picker. */
const NOT_PICKED = '';
const NOT_HERE = '-';

/** Someone else's upload, replacement or delete got there first; `saved` is what the zoom call has now. */
class AlreadySaved extends Error {
  constructor(readonly saved: SavedAttendance | null) { super('already saved'); }
}
class TooBig extends Error { constructor() { super('settings doc too big'); } }

/** At most this many people are read by id for the saved view (people the dashboard does not hold). */
const LOOKUP_MAX = 300;

/**
 * Zoom attendance (operator 2026-12-15). Hook prefix: zat.
 *
 * Upload a sheet (A = Name, B = Email) of who attended one zoom call; each row is matched to the workshop's ENROLLED
 * people (zoom-attendance.ts has the rules); rows below 100% are saved only when the admin picks a person. Upload stores
 * the sheet in Storage first, then — in one transaction — writes `zoomattendance.<callKey>` on workshopsettings/{id},
 * refusing if that zoom call already has an upload (operator: no second upload). Only that key is written, so the
 * workshop's dashboard access, mail template and Q & A settings stay as they are. If the transaction refuses or fails,
 * the just-stored sheet is deleted again. A transaction retried after its commit DID land (the reply was lost) finds its
 * own entry — same sheet path — and counts as saved, not as someone else's upload. The Storage upload can be cancelled.
 *
 * Who (operator 2026-12-15): everyone who can open the dashboard sees a saved upload; only `canManage` (the shared clear
 * list) uploads, REPLACES and DELETES. Replace and delete only act on the entry this dialog showed — same sheet path —
 * so they never overwrite or remove an upload someone else made meanwhile; the old sheet leaves Storage afterwards.
 */
@Component({
  selector: 'app-zoom-attendance-dialog',
  imports: [CommonModule],
  templateUrl: './zoom-attendance-dialog.component.html',
  styleUrls: ['./zoom-attendance-dialog.component.css'],
})
export class ZoomAttendanceDialogComponent implements OnInit {
  private firestore = inject(Firestore);
  private storage = inject(Storage);
  private cdr = inject(ChangeDetectorRef);
  private zone = inject(NgZone);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  private dialogRef = inject<MatDialogRef<ZoomAttendanceDialogComponent, ZoomAttendanceDialogResult>>(MatDialogRef);
  data = inject<ZoomAttendanceDialogData>(MAT_DIALOG_DATA);

  @ViewChild('fileInput') fileInput?: ElementRef<HTMLInputElement>;

  readonly NOT_PICKED = NOT_PICKED;
  readonly NOT_HERE = NOT_HERE;
  readonly accept = '.xlsx,.xls,.csv';

  stage: Stage = 'loading';
  people: AttendancePerson[] = [];
  /** Everyone enrolled, by name, for each row's "everyone" list (labels worked out once: the list repeats per row). */
  everyone: { id: string; label: string }[] = [];
  file: File | null = null;
  matches: RowMatch[] = [];
  counts: MatchCounts = { total: 0, full: 0, partial: 0, none: 0 };
  /** Row index → the picked profile id ('' = not picked, '-' = not in this workshop). Rows below 100% only. */
  picks = new Map<number, string>();
  filter: RowFilter = 'below';
  /** Index of every row the current filter shows. */
  shownRows: number[] = [];
  toSave: string[] = [];
  error = '';
  saved: SavedAttendance | null = null;
  /** Set when someone else's upload, replacement or delete got there first: what happened to this dialog's own. */
  otherNote = '';
  /** Set when this dialog's upload saved the entry. */
  private savedNow = false;
  /** Set when this dialog deleted the entry. */
  private deleted = false;
  /** The saved entry being replaced, while choosing and matching its new sheet; else null. */
  replacing: SavedAttendance | null = null;
  /** The delete question is showing. */
  confirmDelete = false;
  /** The people list: Replace needs it, the saved view does not wait for it. */
  peopleState: 'loading' | 'ready' | 'failed' = 'loading';
  /** The Storage upload in flight (it can be cancelled), else null. */
  uploadTask: UploadTask | null = null;
  /** Name and email read by id for people the dashboard does not hold (the uploader, someone unenrolled since). */
  private looked = new Map<string, { name: string; email: string }>();

  ngOnInit(): void {
    this.dialogRef.disableClose = false;
    if (this.data.saved) {
      this.saved = this.data.saved;
      this.stage = 'saved';
    }
    // The saved view never waits for the people list; it wants it for names (and Replace for matching).
    this.data.people.then(people => this.zone.run(() => {
      this.peopleState = people ? 'ready' : 'failed';
      this.people = people || [];
      this.everyone = [...this.people].sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email))
        .map(p => ({ id: p.profileid, label: this.label(p) }));
      if (this.stage === 'loading') this.stage = people ? 'choose' : 'failed';
      if (this.saved) void this.lookUpMissing();
      this.cdr.markForCheck();
    })).catch(() => this.zone.run(() => {
      this.peopleState = 'failed';
      if (this.stage === 'loading') this.stage = 'failed';
      if (this.saved) void this.lookUpMissing();
      this.cdr.markForCheck();
    }));
  }

  // ───── replace and delete (the shared clear list only) ─────

  /** Choose a new sheet for this zoom call; nothing changes until it is uploaded. */
  startReplace(): void {
    if (!this.data.canManage || this.stage !== 'saved' || !this.saved || this.peopleState !== 'ready') return;
    this.replacing = this.saved;
    this.confirmDelete = false;
    this.otherNote = '';
    this.error = '';
    this.file = null;
    this.stage = 'choose';
    this.focusSoon('[data-testid="zat-choose"]');
  }

  /** Back to the saved attendance, keeping it as it is. */
  private stopReplace(): void {
    this.replacing = null;
    this.file = null;
    this.matches = [];
    this.error = '';
    this.stage = 'saved';
    this.focusSoon('[data-testid="zat-replace"]');
  }

  askDelete(): void {
    if (!this.data.canManage || this.stage !== 'saved' || !this.saved) return;
    this.error = '';
    this.confirmDelete = true;
    this.focusSoon('[data-testid="zat-delete-keep"]');
  }

  keepSaved(): void {
    this.confirmDelete = false;
    this.focusSoon('[data-testid="zat-delete"]');
  }

  /** Remove this zoom call's attendance — only the entry this dialog shows — then its sheet from Storage. */
  async deleteSaved(): Promise<void> {
    const target = this.saved;
    if (!this.data.canManage || this.stage !== 'saved' || !target) return;
    const settingsRef = doc(this.firestore, SETTINGS, this.data.workshopId);
    this.stage = 'deleting';
    this.error = '';
    this.dialogRef.disableClose = true;
    this.cdr.markForCheck();
    try {
      await runTransaction(this.firestore, async tx => {
        const snap = await tx.get(settingsRef);
        const existing = snap.exists() ? (snap.data() as any)?.zoomattendance?.[this.data.callKey] : null;
        if (!existing) return;   // already gone: nothing left to delete
        if (existing.sheetpath !== target.sheetpath) throw new AlreadySaved(readSavedAttendance(existing));
        tx.update(settingsRef, new FieldPath('zoomattendance', this.data.callKey), deleteField());
      });
      // Not awaited: the attendance is already gone; a sheet left behind is harmless.
      if (target.sheetpath) {
        void deleteObject(ref(this.storage, target.sheetpath))
          .catch(e => console.warn('Zoom attendance: could not remove the deleted sheet', e));
      }
      this.saved = null;
      this.deleted = true;
      this.dialogRef.disableClose = false;
      // Straight to the dialog: close() refuses while the stage is still 'deleting'.
      this.dialogRef.close({ entry: null, savedNow: false, deleted: true });
      return;
    } catch (err) {
      this.confirmDelete = false;
      if (err instanceof AlreadySaved) {
        this.saved = err.saved;
        this.otherNote = "Someone else changed this zoom call's attendance first, so nothing was deleted.";
        void this.lookUpMissing();
      } else {
        const code = String((err as any)?.code || '');
        this.error = code === 'permission-denied'
          ? "You don't have permission to delete this attendance."
          : 'Could not delete. Check the connection and try again.';
        console.warn('Zoom attendance: delete failed', err);
      }
      this.stage = 'saved';
    } finally {
      this.dialogRef.disableClose = false;
      this.cdr.markForCheck();
    }
  }

  /** Footer Cancel / Back: while replacing, back to the saved attendance; else close. */
  cancel(): void {
    if (this.replacing && (this.stage === 'choose' || this.stage === 'results')) { this.stopReplace(); return; }
    this.close();
  }

  get enrolledCount(): number { return this.people.length; }

  chooseFile(): void {
    if (this.stage === 'saving') return;
    this.fileInput?.nativeElement.click();
  }

  async onFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] || null;
    input.value = '';   // choosing the same file again still fires (change)
    // Only while choosing or looking at results: never while loading, reading, saving or once saved.
    if (!file || (this.stage !== 'choose' && this.stage !== 'results')) return;
    this.error = '';
    if (!sheetExtension(file.name)) { this.error = 'Choose an Excel (.xlsx, .xls) or .csv file.'; return; }
    if (file.size > SHEET_MAX_BYTES) { this.error = 'That file is bigger than 5 MB.'; return; }
    const before = this.stage;
    this.stage = 'reading';
    this.cdr.markForCheck();
    try {
      const rows = await this.readRows(file);
      if (!rows.length) {
        this.error = 'No names or emails found. Put Name in column A and Email in column B.';
        this.stage = before === 'results' ? 'results' : 'choose';
        return;
      }
      this.file = file;
      this.matches = matchRows(rows, this.people);
      this.counts = matchCounts(this.matches);
      this.picks = new Map();
      this.matches.forEach((m, i) => { if (m.score < 100) this.picks.set(i, NOT_PICKED); });
      this.filter = this.counts.partial + this.counts.none > 0 ? 'below' : 'all';
      this.refresh();
      this.stage = 'results';
      this.focusSoon('.zat-pick, .zat-foot .zat-btn--primary');
    } catch (err) {
      console.warn('Zoom attendance: could not read the sheet', err);
      this.error = 'Could not read that file. Save it as .xlsx or .csv and try again.';
      this.stage = before === 'results' ? 'results' : 'choose';
    } finally {
      this.cdr.markForCheck();
    }
  }

  /** Columns A and B of the first sheet, as rows of cells. */
  private async readRows(file: File): Promise<SheetRow[]> {
    const XLSX = await import('xlsx');
    const buf = await file.arrayBuffer();
    // A .csv is decoded here: SheetJS reads CSV bytes as Latin-1, which garbles UTF-8 names (José → JosÃ©). Not valid
    // UTF-8 (an old Excel "CSV" in Windows-1252) → SheetJS's own reading, which suits that.
    let text: string | null = null;
    if (sheetExtension(file.name) === '.csv') {
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { text = null; }
    }
    const wb = text !== null ? XLSX.read(text, { type: 'string' }) : XLSX.read(new Uint8Array(buf), { type: 'array' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    if (!ws || !ws['!ref']) return [];
    // The last row with something in A or B. Excel's own "used range" can reach row 1,048,576 after stray formatting,
    // and every row up to it would be read.
    let last = -1;
    for (const key of Object.keys(ws)) {
      if (key[0] === '!') continue;
      const at = XLSX.utils.decode_cell(key);
      const v = (ws as any)[key]?.v;
      if (at.c <= 1 && at.r > last && v !== undefined && v !== null && String(v).trim() !== '') last = at.r;
    }
    if (last < 0) return [];
    // Pinned to A:B from row 1, so a sheet whose data starts elsewhere never shifts Name/Email into the wrong column.
    const range = XLSX.utils.decode_range(ws['!ref']);
    range.s.c = 0; range.e.c = 1; range.s.r = 0; range.e.r = last;
    const raw: unknown[][] = XLSX.utils.sheet_to_json(ws, { header: 1, range, blankrows: true, defval: '', raw: false });
    return sheetRows(raw);
  }

  setFilter(f: RowFilter): void { this.filter = f; this.refresh(); }

  onPick(i: number, value: string): void { this.picks.set(i, value); this.refresh(); }

  pickOf(i: number): string { return this.picks.get(i) ?? NOT_PICKED; }

  private refresh(): void {
    this.shownRows = this.matches.map((_, i) => i).filter(i => {
      const full = this.matches[i].score === 100;
      return this.filter === 'all' || (this.filter === 'full' ? full : !full);
    });
    this.toSave = attendanceToSave(this.matches, this.picks, this.people);
  }

  pctClass(score: number): string {
    return score === 100 ? 'zat-pct--full' : score > 0 ? 'zat-pct--mid' : 'zat-pct--none';
  }

  whyOf(m: RowMatch): string {
    if (m.score === 100) return m.via === 'email' ? 'email' : 'name';
    if (m.conflict) return 'email and name differ';
    if (!m.suggestions.length) return 'no match';
    const close = m.suggestions.filter(s => s.score >= m.score - 5).length;
    const via = m.via === 'email' ? 'email' : 'name';
    return close > 1 ? `${via} · ${close} close` : via;
  }

  label(p: AttendancePerson): string { return [p.name, p.email].filter(Boolean).join(' · ') || p.profileid; }

  trackRow = (_: number, i: number) => i;
  trackOpt = (_: number, o: { id: string }) => o.id;

  /** A picked person who is also a suggestion is shown selected in Suggested, not twice. */
  isSuggested(i: number, id: string): boolean {
    return this.matches[i]?.suggestions.some(s => s.person.profileid === id) ?? false;
  }

  async upload(): Promise<void> {
    if (!this.data.canManage || this.stage !== 'results' || !this.file || !this.toSave.length) return;
    const file = this.file;
    const replacing = this.replacing;
    const ids = [...this.toSave];
    const path = sheetStoragePath(this.data.workshopId, this.data.callKey, file.name, Date.now());
    const fileRef = ref(this.storage, path);
    const settingsRef = doc(this.firestore, SETTINGS, this.data.workshopId);
    this.stage = 'saving';
    this.error = '';
    this.dialogRef.disableClose = true;
    this.cdr.markForCheck();
    let stored = false;
    try {
      const task = uploadBytesResumable(fileRef, file, { contentType: file.type || undefined });
      this.uploadTask = task;
      this.cdr.markForCheck();
      await task;
      this.uploadTask = null;
      stored = true;
      this.cdr.markForCheck();
      const url = await getDownloadURL(fileRef);
      const entry = {
        profileids: ids, zoomsheet: url, sheetpath: path, filename: file.name, rows: this.matches.length,
        uploadedat: serverTimestamp(), uploadedby: this.data.uploadedBy || '',
      };
      await runTransaction(this.firestore, async tx => {
        const snap = await tx.get(settingsRef);
        const data = snap.exists() ? (snap.data() as any) : null;
        const existing = data?.zoomattendance?.[this.data.callKey];
        // This upload's own entry: an earlier attempt of this transaction committed and only its reply was lost.
        if (existing && existing.sheetpath === path) return;
        // A new upload needs an empty slot; a replacement, the entry it replaces (or none, if that was deleted meanwhile).
        if (existing && (!replacing || existing.sheetpath !== replacing.sheetpath)) {
          throw new AlreadySaved(readSavedAttendance(existing));
        }
        const room = firestoreSizeEstimate(data) - (existing ? firestoreSizeEstimate(existing) : 0);
        if (room + firestoreSizeEstimate(entry) + 64 > SETTINGS_DOC_SAFE_BYTES) throw new TooBig();
        // Only this zoom call's key (and the doc's own workshop id): every other field is left as it is.
        tx.set(settingsRef, { workshopid: this.data.workshopId, zoomattendance: { [this.data.callKey]: entry } },
          { mergeFields: ['workshopid', new FieldPath('zoomattendance', this.data.callKey)] });
      });
      this.saved = {
        profileids: ids, zoomsheet: url, sheetpath: path, filename: file.name, rows: this.matches.length,
        uploadedat: new Date(), uploadedby: this.data.uploadedBy || '',
      };
      this.savedNow = true;
      this.replacing = null;
      this.stage = 'saved';
      // The replaced sheet leaves Storage (not awaited: the new attendance is saved; a sheet left behind is harmless).
      if (replacing?.sheetpath && replacing.sheetpath !== path) {
        void deleteObject(ref(this.storage, replacing.sheetpath))
          .catch(e => console.warn('Zoom attendance: could not remove the replaced sheet', e));
      }
      void this.lookUpMissing();
      this.focusSoon('.zat-foot .zat-btn');
    } catch (err) {
      this.uploadTask = null;
      // Not awaited: a slow delete must not keep the dialog stuck on "Uploading…".
      if (stored) void deleteObject(fileRef).catch(e => console.warn('Zoom attendance: could not remove the unsaved sheet', e));
      const code = String((err as any)?.code || '');
      if (err instanceof AlreadySaved) {
        this.saved = err.saved;
        this.otherNote = replacing
          ? "Someone else changed this zoom call's attendance first, so your sheet was not saved."
          : "Someone else uploaded this zoom call's sheet first, so yours was not saved.";
        this.replacing = null;
        this.stage = err.saved ? 'saved' : 'results';
        if (!err.saved) this.error = 'This zoom call already has an upload.';
        else { void this.lookUpMissing(); this.focusSoon('.zat-foot .zat-btn'); }
      } else {
        this.stage = 'results';
        if (code === 'storage/canceled') this.error = 'Upload cancelled. Nothing was saved.';
        else if (err instanceof TooBig) this.error = "This workshop's saved settings are too full to add this attendance. Ask the tech team.";
        else if (code === 'permission-denied' || code === 'storage/unauthorized') this.error = "You don't have permission to upload this sheet.";
        else this.error = 'Could not upload. Check the connection and try again.';
        if (code !== 'storage/canceled') console.warn('Zoom attendance: upload failed', err);
      }
    } finally {
      this.dialogRef.disableClose = false;
      this.cdr.markForCheck();
    }
  }

  /** Stop the Storage upload (only possible before the save itself starts). */
  cancelUpload(): void { this.uploadTask?.cancel(); }

  /** Focus the first match once the view has it (a stage change removes the button that had focus). */
  private focusSoon(selector: string): void {
    setTimeout(() => (this.host.nativeElement.querySelector(selector) as HTMLElement | null)?.focus(), 0);
  }

  /** Read name and email by id for the saved people and the uploader the dashboard does not hold. */
  private async lookUpMissing(): Promise<void> {
    const saved = this.saved;
    if (!saved) return;
    const known = new Set(this.people.map(p => p.profileid));
    const ids = [...new Set([...saved.profileids, saved.uploadedby])]
      .filter(id => id && !known.has(id) && !this.looked.has(id) && !this.data.personOf(id).name && !this.data.personOf(id).email)
      .slice(0, LOOKUP_MAX);
    if (!ids.length) return;
    await Promise.all(ids.map(async id => {
      for (const col of ['participant metadata', 'new_user_data']) {
        try {
          const snap = await getDoc(doc(this.firestore, col, id));
          const d: any = snap.exists() ? snap.data() : null;
          if (d && (d.name || d.email)) { this.looked.set(id, { name: String(d.name || ''), email: String(d.email || '') }); return; }
        } catch { /* a name is nice to have: the id still shows */ }
      }
    }));
    this.zone.run(() => this.cdr.markForCheck());
  }

  // ───── the saved view ─────

  private byIdOf: AttendancePerson[] | null = null;
  private byId = new Map<string, AttendancePerson>();
  private personFor(id: string): { name: string; email: string } {
    if (this.byIdOf !== this.people) { this.byIdOf = this.people; this.byId = new Map(this.people.map(x => [x.profileid, x])); }
    const p = this.byId.get(id);
    if (p) return { name: p.name, email: p.email };
    const fromDash = this.data.personOf(id);
    return fromDash.name || fromDash.email ? fromDash : this.looked.get(id) || { name: '', email: '' };
  }

  get savedPeople(): { profileid: string; name: string; email: string }[] {
    return (this.saved?.profileids || []).map(id => ({ profileid: id, ...this.personFor(id) }));
  }

  get uploaderLabel(): string {
    const id = this.saved?.uploadedby;
    if (!id) return '';
    const p = this.personFor(id);
    return p.email || p.name || '';
  }

  /**
   * Cancel / close: during the Storage upload it cancels the upload; during the save or a delete it does nothing.
   * Closing mid-replace keeps the saved attendance as it is.
   */
  close(): void {
    if (this.stage === 'saving') { this.cancelUpload(); return; }
    if (this.stage === 'deleting') return;
    if (this.saved) this.dialogRef.close({ entry: this.saved, savedNow: this.savedNow });
    else if (this.deleted) this.dialogRef.close({ entry: null, savedNow: false, deleted: true });
    else this.dialogRef.close(undefined);
  }
}
