import { Component, EventEmitter, Input, Output, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Firestore, collection, doc, getDocs, query, where, writeBatch } from '@angular/fire/firestore';

interface StageRow {
  docid: string;
  stagename: string;
  description: string;
  stagetype: 'form' | 'videoask';
  referenceid: string;
  videoaskids: string[];
  participants: number;
  usedBy: string[];
  savedName: string;
  isNew: boolean;
  original: string;
}

@Component({
  selector: 'app-evprep-stage-config',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './evprep-stage-config.component.html',
  styleUrls: ['./evprep-stage-config.component.css'],
})
export class EvprepStageConfigComponent implements OnInit {
  /** Each pipeline has its own stage list. Stage docs saved before pipelines existed count as Pipeline 1. */
  // @Input() pipeline: 1 | 2 = 1;
  @Output() closed = new EventEmitter<void>();
  @Output() saved = new EventEmitter<void>();

  rows: StageRow[] = [];
  forms: { id: string; label: string }[] = [];
  videoAsks: { id: string; label: string }[] = [];
  loading = true;
  loadError = '';
  saving = false;
  saveError = '';

  private removedIds: string[] = [];
  private variations: any[] = [];
  private activePreps: any[] = [];

  constructor(private firestore: Firestore) {}

  // stageid may be a string or an array; always work with an array
  private stageIds(v: any): string[] {
    const s = v?.stageid;
    return Array.isArray(s) ? s : s ? [s] : [];
  }

  async ngOnInit(): Promise<void> {
    try {
      const [stageSnap, formSnap, videoAskSnap, prepSnap, variationSnap] = await Promise.all([
        getDocs(collection(this.firestore, 'evolution prep stages')),
        getDocs(collection(this.firestore, 'delivery forms')),
        getDocs(collection(this.firestore, 'arenavideoask')),
        getDocs(query(collection(this.firestore, 'evolution prep'), where('status', 'in', ['initiated', 'ongoing']))),
        getDocs(collection(this.firestore, 'evolution prep variation')),
      ]);

      this.forms = formSnap.docs
        .map(d => ({ id: d.id, label: String(d.data()['formname'] ?? d.id) }))
        .sort((a, b) => a.label.localeCompare(b.label));
      this.videoAsks = videoAskSnap.docs
        .map(d => ({ id: d.id, label: String(d.data()['title'] ?? d.id) }))
        .sort((a, b) => a.label.localeCompare(b.label));
      this.variations = variationSnap.docs.map(d => ({ id: d.id, ...d.data() }));
      this.activePreps = prepSnap.docs.map(d => ({ id: d.id, ...d.data() }));

      this.rows = stageSnap.docs
        .map(d => d.data())
        .sort((a, b) => String(a['stagename'] ?? '').localeCompare(String(b['stagename'] ?? '')))
        .map(s => ({
          docid: s['docid'],
          stagename: s['stagename'] ?? '',
          description: s['description'] ?? '',
          stagetype: s['stagetype'] === 'videoask' ? 'videoask' : 'form',
          referenceid: s['reference']?.id ?? '',
          videoaskids: s['stagetype'] === 'videoask' ? (s['references'] ?? [s['reference']]).filter(Boolean).map((r: any) => r.id) : [],
          participants: this.activePreps.filter(p => p.currentstage === s['stagename']).length,
          usedBy: this.variations.filter(v => this.stageIds(v).includes(s['docid'])).map(v => v.variationname),
          savedName: s['stagename'] ?? '',
          isNew: false,
          original: '',
        }));
      this.rows.forEach(r => (r.original = this.snapshot(r)));
    } catch (e: any) {
      console.error('Stage config load failed', e);
      this.loadError = e?.code === 'permission-denied'
        ? 'You do not have access to the stage data.'
        : 'Could not load the stages. Try again.';
    }
    this.loading = false;
  }

  get canSave(): boolean {
    return !this.saving && this.rows.every(r => !this.problem(r));
  }

  get lockedCount(): number {
    return this.rows.filter(r => r.participants > 0).length;
  }

  options(row: StageRow): { id: string; label: string }[] {
    return row.stagetype === 'form' ? this.forms : this.videoAsks;
  }

  private snapshot(row: StageRow): string {
    return JSON.stringify([row.stagename.trim(), row.description.trim(), row.stagetype, row.referenceid, row.videoaskids]);
  }

  private changed(row: StageRow): boolean {
    return row.isNew || this.snapshot(row) !== row.original;
  }

  problem(row: StageRow): string {
    if (!this.changed(row)) return '';
    const name = row.stagename.trim().toLowerCase();
    if (!name) return 'Give this stage a name.';
    if (this.rows.some(r => r !== row && r.stagename.trim().toLowerCase() === name)) return 'Another stage already has this name.';
    if (row.stagetype === 'videoask') {
      const ids = row.videoaskids.filter(Boolean);
      if (!ids.length) return 'Pick a VideoAsk for this stage.';
      if (ids.length < row.videoaskids.length) return 'Pick a VideoAsk in every box, or remove the empty one.';
      if (new Set(ids).size < ids.length) return 'The same VideoAsk is picked twice.';
      const used = this.rows.some(r => r !== row && r.stagetype === 'videoask' && r.videoaskids.some(id => ids.includes(id)));
      return used ? 'A VideoAsk here is already used by another stage.' : '';
    }
    if (!row.referenceid) return 'Pick a form for this stage.';
    const taken = this.rows.some(r => r !== row && r.stagetype === 'form' && r.referenceid === row.referenceid);
    return taken ? 'This activity is already used by another stage.' : '';
  }

  usedByText(row: StageRow): string {
    return row.usedBy.length ? 'Used by: ' + row.usedBy.join(', ') : 'Not used by any variation yet';
  }

  lockText(row: StageRow): string {
    const verb = row.participants === 1 ? 'participant is' : 'participants are';
    return `${row.participants} ${verb} in this stage. Move them out to change or delete its activity.`;
  }

  addStage(): void {
    this.rows.push({
      docid: doc(collection(this.firestore, 'evolution prep stages')).id,
      stagename: '',
      description: '',
      stagetype: 'form',
      referenceid: '',
      videoaskids: [],
      participants: 0,
      usedBy: [],
      savedName: '',
      isNew: true,
      original: '',
    });
  }

  setType(row: StageRow, type: 'form' | 'videoask'): void {
    if (row.participants > 0 || row.stagetype === type) return;
    row.stagetype = type;
    row.referenceid = '';
    row.videoaskids = type === 'videoask' ? [''] : [];
  }

  onReference(row: StageRow, referenceid: string): void {
    row.referenceid = referenceid;
    if (!row.stagename.trim()) {
      row.stagename = this.options(row).find(o => o.id === referenceid)?.label ?? '';
    }
  }

  onVideoAsk(row: StageRow, index: number, id: string): void {
    row.videoaskids[index] = id;
    if (!row.stagename.trim()) row.stagename = this.videoAsks.find(v => v.id === id)?.label ?? '';
  }

  byIndex(index: number): number { return index; }

  remove(index: number): void {
    const row = this.rows[index];
    if (row.participants > 0) return;
    if (!row.isNew) this.removedIds.push(row.docid);
    this.rows.splice(index, 1);
  }

  async save(): Promise<void> {
    if (!this.canSave) return;
    this.saving = true;
    this.saveError = '';
    try {
      const batch = writeBatch(this.firestore);

      this.rows.forEach(row => {
        if (!this.changed(row)) return;
        const name = row.stagename.trim();
        const refs = row.stagetype === 'form' ? [doc(this.firestore, 'delivery forms', row.referenceid)] : row.videoaskids.map(id => doc(this.firestore, 'arenavideoask', id));
        batch.set(doc(this.firestore, 'evolution prep stages', row.docid), {
          docid: row.docid,
          stagename: name,
          stagetype: row.stagetype,
          reference: refs[0],
          ...(row.stagetype === 'videoask' ? { references: refs } : {}),
          description: row.description.trim(),
        });

        if (!row.isNew && row.savedName !== name) {
          this.activePreps
            .filter(p => p.currentstage === row.savedName)
            .forEach(p => batch.update(doc(this.firestore, 'evolution prep', p.id), { currentstage: name }));
        }
      });

      this.removedIds.forEach(id => {
        batch.delete(doc(this.firestore, 'evolution prep stages', id));
        this.variations
          .filter(v => this.stageIds(v).includes(id))
          .forEach(v => {
            const remaining = this.stageIds(v).filter(s => !this.removedIds.includes(s));
            batch.update(doc(this.firestore, 'evolution prep variation', v.id), {
              stageid: Array.isArray(v.stageid) ? remaining : (remaining[0] ?? ''),
            });
          });
      });

      await batch.commit();
      this.saved.emit();
    } catch (e: any) {
      console.error('Stage config save failed', e);
      this.saveError = e?.code === 'permission-denied'
        ? 'You do not have permission to save stages.'
        : 'The stages could not be saved. Try again.';
      this.saving = false;
    }
  }
}
