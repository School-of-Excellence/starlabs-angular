import { Component, Input, OnInit, inject } from '@angular/core';
import { collection, deleteDoc, doc, Firestore, getDocs, query, setDoc, where } from '@angular/fire/firestore';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';

@Component({
  selector: 'app-evolution-prep-variation',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatSelectModule,
  ],
  templateUrl: './evolutionprep-variation.component.html',
  styleUrl: './evolutionprep-variation.component.css',
})
export class EvolutionPrepVariationComponent implements OnInit {
  private firestore = inject(Firestore);
  private fb = inject(FormBuilder);

  @Input() pipeline: 1 | 2 | null = null;

  variations: any[] = [];
  stageList: any[] = [];
  loading = true;
  loadError = '';

  editorOpen = false;
  editingId: string | null = null;
  saving = false;
  errors: string[] = [];
  deleteTarget: any = null;

  editor = this.fb.nonNullable.group({ variationname: '', stageid: [[] as string[]] });

  ngOnInit(): void {
    this.loadAll();
  }

  async loadAll() {
    this.loading = true;
    this.loadError = '';
    try {
      const [v, s] = await Promise.all([
        getDocs(collection(this.firestore, 'evolution prep variation')),
        getDocs(collection(this.firestore, 'evolution prep stages')),
      ]);
      this.variations = v.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .filter((r: any) => !this.pipeline || (r.pipeline === 2 ? 2 : 1) === this.pipeline)
        .sort((a: any, b: any) => String(a.variationname ?? '').localeCompare(String(b.variationname ?? '')));
      this.stageList = s.docs
        .map(d => d.data())
        .sort((a, b) => String(a['stagename'] ?? '').localeCompare(String(b['stagename'] ?? '')));
    } catch (error) {
      console.error(error);
      this.loadError = 'Could not load variations. Try again.';
    }
    this.loading = false;
  }

  stageName(id: string) {
    return this.stageList.find((s) => s['docid'] === id)?.['stagename'] ?? '';
  }

  openNew() {
    this.editingId = null;
    this.errors = [];
    this.editor.reset({ variationname: '', stageid: [] });
    this.editorOpen = true;
  }

  openEdit(row: any) {
    this.editingId = row.id;
    this.errors = [];
    this.editor.reset({ variationname: row.variationname, stageid: row.stageid ?? [] });
    this.editorOpen = true;
  }

  async save() {
    const name = this.editor.value.variationname?.trim() ?? '';
    const stageid = this.editor.value.stageid ?? [];

    this.errors = [];
    if (!name) {
      this.errors.push('Enter a variation name.');
    }
    if (stageid.length === 0) {
      this.errors.push('Pick at least one stage.');
    }
    if (this.errors.length > 0) {
      return;
    }

    this.saving = true;
    try {
      const ref = this.editingId ? doc(this.firestore, 'evolution prep variation', this.editingId)
        : doc(collection(this.firestore, 'evolution prep variation'));
      const old: any = this.variations.find(r => r.id === this.editingId);
      const pipeline = this.pipeline ?? (old?.pipeline === 2 ? 2 : 1);
      await setDoc(ref, { variationid: ref.id, variationname: name, stageid, pipeline });
      this.editorOpen = false;
      await this.loadAll();
    } catch (error) {
      console.error(error);
      this.errors = ['Could not save. Try again.'];
    }
    this.saving = false;
  }

  async confirmDelete() {
    try {
      await deleteDoc(doc(this.firestore, 'evolution prep variation', this.deleteTarget.id));
      this.deleteTarget = null;
      await this.loadAll();
    } catch (error) {
      console.error(error);
    }
  }
}
