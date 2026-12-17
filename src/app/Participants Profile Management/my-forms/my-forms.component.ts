import { BreakpointObserver } from '@angular/cdk/layout';
import { CommonModule } from '@angular/common';
import { Component, DestroyRef, OnDestroy, OnInit, ViewChild, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Auth } from '@angular/fire/auth';
import { collection, doc, getCountFromServer, getDoc, getDocsFromServer, getFirestore, limit, onSnapshot, orderBy, Query, query, QueryConstraint, QueryDocumentSnapshot, startAfter, where } from '@angular/fire/firestore';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DATE_LOCALE, provideNativeDateAdapter } from '@angular/material/core';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTableModule } from '@angular/material/table';
import { debounceTime, distinctUntilChanged, map } from 'rxjs';
import { AuthguardService } from '../../authguard.service';
import { MyFormsConfig, myFormsConfigRef } from '../my-forms-config/my-forms-config';
import { FormOverlayViewComponent } from '../form-overlay-view/form-overlay-view.component';

/**
 * /my-forms — every form the LOGGED-IN profile has filled (`formsByClient`), newest first.
 * An admin chooses which forms are listed here in /my-forms-config. A change there shows here at once.
 * One page is read from Firestore at a time, when it is opened; pages already read are kept.
 * View opens the same dialog as /view-participants-form (`app-form-overlay-view`).
 */
@Component({
  selector: 'app-my-forms',
  imports: [
    CommonModule,
    ReactiveFormsModule,
    MatButtonModule,
    MatDatepickerModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatPaginatorModule,
    MatProgressBarModule,
    MatTableModule,
    FormOverlayViewComponent
  ],
  providers: [
    provideNativeDateAdapter(),
    { provide: MAT_DATE_LOCALE, useValue: 'en-GB' } // day first
  ],
  templateUrl: './my-forms.component.html',
  styleUrl: './my-forms.component.css'
})
export class MyFormsComponent implements OnInit, OnDestroy {
  private auth = inject(Auth);
  private authguard = inject(AuthguardService);
  private breakpoints = inject(BreakpointObserver);
  private destroyRef = inject(DestroyRef);
  private firestore = getFirestore();
  private firestoreForms = getFirestore('firestore-forms');

  @ViewChild('formOverlay') formOverlay: FormOverlayViewComponent;

  readonly displayedColumns = ['formname', 'date', 'actions'];
  readonly pageSizes = [10, 25, 50];
  readonly today = new Date();

  searchCtrl = new FormControl('', { nonNullable: true });
  range = new FormGroup({
    start: new FormControl<Date | null>(null),
    end: new FormControl<Date | null>(null)
  });

  rows: any[] = [];
  total = 0;
  pageIndex = 0;
  pageSize = 10;

  loading = true;
  errorMessage = '';

  mapProfile: Record<string, string> = {};
  mapQueue: Record<string, string> = {};
  mapWorkshop: Record<string, string> = {};

  private profileId = '';
  // Templates an admin lets participants see, in groups of 30 (the most Firestore takes in one `in`).
  // null = all forms; no groups = none.
  private formGroups: string[][] | null = [];
  // The setting in use; '' until it first arrives.
  private configKey = '';
  private stopConfig: (() => void) | null = null;
  private search = '';
  private appliedRange = '';
  // Only the latest load may touch the screen, so a slow older answer cannot replace a newer one.
  private loadId = 0;
  // Pages read so far, in order. Each one's last document is where the next page starts.
  private pages: { rows: any[], last: QueryDocumentSnapshot }[] = [];
  // Every form in the date range. Read only for a search, and kept until the dates change.
  private allForms: Promise<any[]> | null = null;

  get filtered(): boolean {
    return !!(this.searchCtrl.value.trim() || this.range.value.start || this.range.value.end);
  }

  get isPhone(): boolean {
    return this.breakpoints.isMatched('(max-width: 640px)');
  }

  ngOnInit() {
    this.searchCtrl.valueChanges.pipe(
      debounceTime(300),
      map(text => text.trim().toLowerCase()),
      distinctUntilChanged(),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(() => this.applyFilters());

    this.reload();
  }

  ngOnDestroy() {
    this.stopConfig?.();
  }

  /** Runs after typing stops, when the calendar closes and on Clear. Does nothing if nothing changed. */
  applyFilters() {
    const search = this.searchCtrl.value.trim().toLowerCase();
    const range = `${this.range.value.start?.getTime() ?? ''}-${this.range.value.end?.getTime() ?? ''}`;
    if (search === this.search && range === this.appliedRange) return;
    this.search = search;
    if (range !== this.appliedRange) {
      this.appliedRange = range;
      this.pages = [];
      this.allForms = null;
    }
    this.load(0, true);
  }

  clearFilters() {
    this.range.reset();
    this.searchCtrl.setValue('', { emitEvent: false });
    this.applyFilters();
  }

  /**
   * First load, and Try again: listens to the admin's setting. The forms load when it arrives, and again from page 1
   * each time it changes; search and dates stay as they are.
   */
  reload() {
    this.stopConfig?.();
    this.loading = true;
    this.errorMessage = '';
    this.configKey = '';
    this.stopConfig = onSnapshot(myFormsConfigRef(this.firestore), { includeMetadataChanges: true }, snap => {
      // Offline, a document never read looks like a missing one. That is not "no forms allowed".
      const { fromCache } = snap.metadata;
      if (fromCache && !snap.exists()) {
        if (!this.configKey) this.fail('setting could not be read (offline)');
        return;
      }
      const config = snap.data() as MyFormsConfig | undefined;
      const ids = config?.formids ?? [];
      const key = JSON.stringify(config?.showall ? 'all' : ids);
      if (key === this.configKey) return;
      this.configKey = key;
      this.formGroups = config?.showall
        ? null
        : Array.from({ length: Math.ceil(ids.length / 30) }, (_, i) => ids.slice(i * 30, i * 30 + 30));
      this.pages = [];
      this.allForms = null;
      this.load(0, true);
    }, err => this.fail(err));
  }

  onPage(event: PageEvent) {
    const sizeChanged = event.pageSize !== this.pageSize;
    if (sizeChanged) {
      this.pageSize = event.pageSize;
      this.pages = [];
    }
    // Follow the paginator straight away, so a failed read and Try again still bring it back to page 1.
    this.pageIndex = event.pageIndex;
    this.load(sizeChanged ? 0 : event.pageIndex, false);
  }

  private async load(index: number, withTotal: boolean) {
    if (!this.configKey) return; // the setting's arrival starts the first load
    const id = ++this.loadId;
    this.loading = true;
    this.errorMessage = '';
    try {
      if (!this.profileId) await this.findProfile();
      if (!this.profileId) {
        this.errorMessage = 'No profile is linked to this login.';
        return;
      }
      const [rows, total] = this.search
        ? await this.searchPage(index)
        : await Promise.all([this.readPage(index), withTotal ? this.readTotal() : this.total]);
      if (id !== this.loadId) return;
      this.rows = rows;
      this.total = total;
      this.pageIndex = index;
    } catch (err) {
      if (id !== this.loadId) return;
      this.fail(err);
    } finally {
      if (id === this.loadId) this.loading = false;
    }
  }

  private fail(reason: unknown) {
    console.error('My forms load failed:', reason);
    this.errorMessage = 'Could not load your forms. Please try again.';
    this.loading = false;
  }

  private async findProfile() {
    const profile: any = await this.authguard.username(this.auth.currentUser.uid);
    this.profileId = profile['profileid'] ?? '';
    this.mapProfile = { [this.profileId]: profile['name'] };
  }

  // The paginator only steps one page at a time, so the page before `index` has always been read.
  private async readPage(index: number): Promise<any[]> {
    const pages = this.pages; // a filter change swaps the array, so a late answer lands in the old one
    if (!pages[index]) {
      const previous = pages[index - 1];
      const docs = (await this.read(...(previous ? [startAfter(previous.last)] : []), limit(this.pageSize)))
        .slice(0, this.pageSize);
      pages[index] = { rows: docs.map(d => this.toRow(d)), last: docs[docs.length - 1] };
    }
    return pages[index].rows;
  }

  // Firestore cannot look for text inside a name, so a search reads this person's forms in the date range once
  // and matches here. Searching only the open page would miss the rest.
  private async searchPage(index: number): Promise<[any[], number]> {
    const search = this.search;
    const start = index * this.pageSize;
    const end = start + this.pageSize;
    this.allForms ??= this.read().then(docs => docs.map(d => this.toRow(d)));
    const matches = (await this.allForms).filter(row => (row.formname ?? '').toLowerCase().includes(search));
    return [matches.slice(start, end), matches.length];
  }

  private async readTotal(): Promise<number> {
    const counts = await Promise.all(this.myForms().map(forms => getCountFromServer(forms)));
    return counts.reduce((sum, count) => sum + count.data().count, 0);
  }

  // FromServer: offline, plain getDocs answers with an empty page instead of failing.
  // Several groups are merged in Firestore's own order (date, then id, newest first), so the last document of a page
  // is the right place to continue from in every group.
  private async read(...page: QueryConstraint[]): Promise<QueryDocumentSnapshot[]> {
    const snaps = await Promise.all(this.myForms().map(forms => getDocsFromServer(query(forms, ...page))));
    if (snaps.length === 1) return snaps[0].docs;
    const key = (d: QueryDocumentSnapshot) => `${d.data()['date'].valueOf()} ${d.id}`;
    return snaps.flatMap(snap => snap.docs).sort((a, b) => key(a) < key(b) ? 1 : -1);
  }

  private toRow(d: QueryDocumentSnapshot): any {
    return { ...d.data() as any, docid: d.id };
  }

  // One query for all forms, or one per group of allowed templates.
  // Needs two formsByClient indexes on the firestore-forms database: profileid + date (desc), and
  // formid + profileid + date (desc).
  private myForms(): Query[] {
    const { start, end } = this.range.value;
    const forms = (...allowed: QueryConstraint[]) => query(
      collection(this.firestoreForms, 'formsByClient'),
      where('profileid', '==', this.profileId),
      ...allowed,
      ...(start ? [where('date', '>=', start)] : []),
      // Up to the start of the next day, so the whole end day counts.
      ...(end ? [where('date', '<', new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1))] : []),
      orderBy('date', 'desc')
    );
    return this.formGroups ? this.formGroups.map(ids => forms(where('formid', 'in', ids))) : [forms()];
  }

  async viewForm(row: any) {
    await this.loadNames(row);
    this.formOverlay.mapProfile = this.mapProfile;
    this.formOverlay.mapQueue = this.mapQueue;
    this.formOverlay.mapWorkshop = this.mapWorkshop;
    this.formOverlay.viewFormOverlay(row);
  }

  // The dialog prints the queue and workshop names; the table does not, so they are read on View, once each.
  private async loadNames(row: any) {
    const queueId = row.queueref?.id;
    const workshopId = row.workshopref?.id;
    await Promise.all([
      queueId && !(queueId in this.mapQueue) && this.readDoc('queue generation', queueId)
        .then(queue => this.mapQueue[queueId] = queue?.['queuename'] ?? ''),
      workshopId && !(workshopId in this.mapWorkshop) && this.readWorkshopTitle(workshopId)
        .then(title => this.mapWorkshop[workshopId] = title)
    ]);
  }

  // A workshop id belongs to one of two collections (new and old workshops).
  private async readWorkshopTitle(id: string): Promise<string> {
    return (await this.readDoc('workshopconfiguration', id))?.['detailpage']?.['title']
      ?? (await this.readDoc('eiflix workshop', id))?.['title'] ?? '';
  }

  // A name that cannot be read is left blank rather than blocking the form.
  private async readDoc(collectionName: string, id: string): Promise<any> {
    try {
      return (await getDoc(doc(this.firestore, collectionName, id))).data();
    } catch (err) {
      console.warn(`My forms: ${collectionName}/${id} could not be read`, err);
      return undefined;
    }
  }
}
