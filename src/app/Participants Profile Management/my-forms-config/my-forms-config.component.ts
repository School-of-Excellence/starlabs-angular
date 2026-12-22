import { CommonModule } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { Auth } from '@angular/fire/auth';
import { collection, doc, getDoc, getDocFromServer, getDocsFromServer, getFirestore, serverTimestamp, setDoc } from '@angular/fire/firestore';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatRadioModule } from '@angular/material/radio';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatSnackBar } from '@angular/material/snack-bar';
import { AuthguardService } from '../../authguard.service';
import { MyFormsConfig, myFormsConfigRef } from './my-forms-config';

interface FormTemplate { id: string; name: string; }

/** /my-forms-config — an admin chooses what participants see in /my-forms: all forms, or only the ticked templates. */
@Component({
  selector: 'app-my-forms-config',
  imports: [
    CommonModule,
    FormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    MatRadioModule,
    MatSlideToggleModule
  ],
  templateUrl: './my-forms-config.component.html',
  styleUrl: './my-forms-config.component.css'
})
export class MyFormsConfigComponent implements OnInit {
  private auth = inject(Auth);
  private authguard = inject(AuthguardService);
  private snackBar = inject(MatSnackBar);
  private firestore = getFirestore();

  templates: FormTemplate[] = [];
  visible: FormTemplate[] = [];

  showAll = false;
  selected = new Set<string>();
  search = '';
  selectedOnly = false;

  loading = true;
  saving = false;
  errorMessage = '';
  neverSaved = false;
  lastSaved: { by: string, on: Date | null } | null = null;

  // What is stored now, to tell whether there is anything to save.
  private saved = '';

  get dirty(): boolean {
    return !this.loading && this.snapshot() !== this.saved;
  }

  ngOnInit() {
    this.load();
  }

  async load() {
    this.loading = true;
    this.errorMessage = '';
    try {
      const [templates, config] = await Promise.all([
        getDocsFromServer(collection(this.firestore, 'delivery forms')),
        getDocFromServer(myFormsConfigRef(this.firestore))
      ]);
      // Deleted templates are left out here, not in the query: most templates have no `delete` field, and Firestore's
      // != would drop those too. One that was switched on before it was deleted goes with the next save.
      this.templates = templates.docs
        .filter(d => d.data()['delete'] !== true)
        .map(d => ({ id: d.id, name: d.data()['formname'] || 'Untitled form' }))
        .sort((a, b) => a.name.localeCompare(b.name));

      const data = config.data() as MyFormsConfig | undefined;
      const known = new Set(this.templates.map(t => t.id));
      this.neverSaved = !data;
      this.showAll = data?.showall ?? false;
      this.selected = new Set((data?.formids ?? []).filter(id => known.has(id)));
      this.saved = this.snapshot();
      this.applyFilter();
      this.lastSaved = data
        ? { by: await this.profileName(data.lastupdatedby), on: data.lastupdatedon?.toDate?.() ?? null }
        : null;
    } catch (err) {
      console.error('My forms config load failed:', err);
      this.errorMessage = 'Could not load the forms. Please try again.';
    } finally {
      this.loading = false;
    }
  }

  applyFilter() {
    const search = this.search.trim().toLowerCase();
    this.visible = this.templates.filter(t =>
      (!this.selectedOnly || this.selected.has(t.id)) && t.name.toLowerCase().includes(search));
  }

  // The list is not refiltered here: with "Selected only" on, a form just switched off stays in reach.
  toggle(template: FormTemplate, on: boolean) {
    if (on) this.selected.add(template.id);
    else this.selected.delete(template.id);
  }

  async save() {
    this.saving = true;
    const saving = this.snapshot();
    try {
      const profile: any = await this.authguard.username(this.auth.currentUser.uid);
      await setDoc(myFormsConfigRef(this.firestore), {
        showall: this.showAll,
        formids: [...this.selected],
        lastupdatedby: profile['profileid'] ?? '',
        lastupdatedon: serverTimestamp()
      });
      this.saved = saving;
      this.neverSaved = false;
      this.lastSaved = { by: profile['name'] ?? '', on: new Date() };
      this.snackBar.open('Saved. My Forms now shows this to participants.', 'Close', { duration: 4000 });
    } catch (err) {
      console.error('My forms config save failed:', err);
      this.snackBar.open('Not saved. Please try again.', 'Close', { duration: 6000 });
    } finally {
      this.saving = false;
    }
  }

  private snapshot(): string {
    return JSON.stringify([this.showAll, [...this.selected].sort()]);
  }

  private async profileName(profileId: string | undefined): Promise<string> {
    if (!profileId) return '';
    try {
      return (await getDoc(doc(this.firestore, 'profile_data', profileId))).data()?.['name'] ?? '';
    } catch {
      return '';
    }
  }
}
