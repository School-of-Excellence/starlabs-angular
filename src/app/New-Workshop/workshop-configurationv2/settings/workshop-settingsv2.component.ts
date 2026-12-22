import { Component, Input, OnInit, OnDestroy, AfterViewInit, HostListener, NgZone, ElementRef, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, FormArray, FormControl, AbstractControl, Validators, ReactiveFormsModule, FormsModule } from '@angular/forms';
import { Firestore, doc, updateDoc, collection, collectionSnapshots, getDocs, query, where, orderBy, getDoc, setDoc, deleteField, FieldPath } from '@angular/fire/firestore';
import { Storage, ref, uploadBytes, getDownloadURL } from '@angular/fire/storage';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { CdkDragDrop, DragDropModule, moveItemInArray } from '@angular/cdk/drag-drop';
import { NgxEditorModule, Editor, Toolbar } from 'ngx-editor';
import { WC2_TOOLBAR_FULL, resetToParagraph, focusedEditor } from '../wc2-editor';
import { FIELD_HINTS } from '../wc2-help';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { AuthguardService } from '../../../authguard.service';
import { WorkshopCategoryComponent } from '../../workshop-category/workshop-category.component';
import { WorkshopAccessService, WorkshopPerson } from '../../workshop-access/workshop-access.service';
import {
  EMPTY_ADMIN_LISTS,
  GRANTABLE_ACCESS_KEYS,
  OPEN_DASHBOARD_KEYS,
  WorkshopAccessGrants,
  accessLabel,
  WorkshopAccessKey,
  WorkshopAdminLists,
  readGrants,
} from '../../workshop-access/workshop-access.model';
import { AutoCommunicationComponent } from './auto-communication/auto-communication.component';
import { EMPTY_QNA, QNA_FIELD, QnaSettings, buildQnaSettings, qnaFingerprint, readQnaSettings } from './qna-settings';
import {
  MAIL_SOURCES,
  MAIL_TEMPLATES_COLLECTION,
  WORKSHOP_SETTINGS_COLLECTION,
  MailEmailData,
  MailSource,
  MailTemplateOption,
  buildEmailData,
  emptyStaticCount,
  mailFingerprint,
  readEmailData,
  reservedVariables,
  storedMailFingerprint,
  templateFromDoc,
  unsetCount,
} from './mail-template-map';

/** The three lists that live in one shared document and apply to every workshop. */
type AdminListKey = keyof WorkshopAdminLists;

type SaveState = 'idle' | 'dirty' | 'blocked' | 'saving' | 'saved' | 'error';

interface SectionDef { id: string; title: string; group: 'General' | 'Access' | 'Communication' | 'Dashboard'; controls: string[]; }

/**
 * Workshop Configuration v2 — Settings tab.
 *
 * Writes the SAME 53 root-level fields of `workshopconfiguration/{id}` as the legacy
 * `saveSettings` (same keys, same defaults, same transforms), reads them with the same
 * `patchSettingsData` defaults, and keeps the legacy form mechanics (evergreen children
 * enabled/disabled with the toggle, daily arrays sized to Workshop days, profile picker
 * buckets, category-in-use guard, cohorts max 2). Only the chrome follows the approved
 * mockups (settings-page-ui.html, settings-states.html).
 */
@Component({
  selector: 'app-workshop-settingsv2',
  imports: [CommonModule, ReactiveFormsModule, FormsModule, DragDropModule, MatSnackBarModule, NgxEditorModule, AutoCommunicationComponent],
  templateUrl: './workshop-settingsv2.component.html',
  styleUrl: './workshop-settingsv2.component.css'
})
export class WorkshopSettingsv2Component implements OnInit, AfterViewInit, OnDestroy {
  /** One-line hint under a field, keyed by its stored name (never displayed). */
  h(key: string): string { return FIELD_HINTS[key] || ''; }

  @Input() workshopId: string | null = null;
  @Input() documentsize = '';
  @Input() docPercent = 0;

  private _data: any = null;
  @Input() set workshopData(v: any) {
    this._data = v;
    if (v && !this.hasInitializedForm) {
      this.patchSettingsData(v);
      this.lastSaved = v;
      this.hasInitializedForm = true;
      setTimeout(() => this.onScroll());
    }
    if (v) this.ensureMailLoaded();
    if (v) this.autoCommWorkshop = { id: this.workshopId, data: v };
  }
  get workshopData(): any { return this._data; }
  private _isNew = false;
  /** No document yet: defaults are the form; the first save creates the document. */
  @Input() set isNew(v: boolean) {
    this._isNew = !!v;
    if (this._isNew && !this.hasInitializedForm) { this.hasInitializedForm = true; this.lastSaved = null; }
  }
  get isNew(): boolean { return this._isNew; }

  // ───────────────────────── form ─────────────────────────
  settingsForm!: FormGroup;
  hasInitializedForm = false;
  private isSaving = false;
  private lastSaved: any = null;
  saving = false;
  saveError = false;
  justSaved = false;
  private savedTimer: any = null;

  // ───────────────────────── reference data (as legacy) ─────────────────────────
  journeyData: any[] = [];
  tierData: any[] = [];
  chatgroupslist: any[] = [];
  bigCohorts: any[] = [];
  workshopCategories: any[] = [];
  workshopCategoriesMap: Record<string, string> = {};
  names: { id: string, name: string }[] = [];
  newNames: { id: string, name: string }[] = [];
  profileNameMap: Record<string, string> = {};
  newProfileNameMap: Record<string, string> = {};
  private newIdSet = new Set<string>();
  regularSelections: Record<string, string[]> = {};
  newSelections: Record<string, string[]> = {};
  readonly managedProfilePaths = ['testusers', 'facilitatorprofiles', 'referallowedusers.referallowedusers', 'evergreenaccessto.selected'];
  private previousValue: string[] = [];
  private previousValueCohorts: string[] = [];
  private dailyCommunicationBuffer: string[] = [];
  private dailyCommunicationBuffer2: string[] = [];

  readonly customerStatuses = ['non active', 'active', 'discontinued', 'none', 'banned', 'late'];
  readonly financialStatuses = ['fully paid', 'regular', 'discontinued', 'locked', 'defaulted', 'banned', 'late'];
  readonly activityChannels = ['workshop-logs', 'workshop-subscriber-activity'];
  readonly cpwelcomeFields = [
    { key: 'abovediagnosticsheading', label: 'Above Diagnostics · heading', placeholder: 'Enter heading to show for abovediagnostics .', hint: 'Shown to Above Diagnostics participants when they enrolled' },
    { key: 'abovediagnosticsdescription', label: 'Above Diagnostics · description', placeholder: 'Enter Description to show for abovediagnostics .', hint: 'Shown to Above Diagnostics participants when they enrolled' },
    { key: 'facilitatorheading', label: 'Facilitators · heading', placeholder: 'Enter heading to show for Facilitators .', hint: 'Shown to Facilitators participants when they enrolled' },
    { key: 'facilitatordescription', label: 'Facilitators · description', placeholder: 'Enter Description to show for Facilitators .', hint: 'Shown to Facilitators participants when they enrolled' },
  ];
  cpwelcomeeditors: { [key: string]: Editor } = {};
  toolbarFull: Toolbar = WC2_TOOLBAR_FULL;

  // ───────────────────────── sections / rail ─────────────────────────
  sections: SectionDef[] = [
    { id: 'mode', title: 'Mode & visibility', group: 'General', controls: ['testmode', 'testusers', 'active', 'webactive', 'eiflixmobileactive', 'homescreenwidget', 'qanda', 'enableshare', 'enablesharemessage', 'breakdown', 'triggerFunction'] },
    { id: 'audience', title: 'Audience', group: 'Access', controls: ['activeparticipants', 'newusersonly', 'journeybased', 'selectedjourneys', 'tierbased', 'selectedtiers', 'facilitator', 'facilitatorprofiles'] },
    { id: 'category', title: 'Category based', group: 'Access', controls: ['categorybased', 'categoriesforthisworkshop', 'cohortcategoriesforthisworkshop', 'cohortsforthisworkshop', 'categorythumbnail', 'categoryVideo', 'cpwelcomemessage'] },
    { id: 'evergreen', title: 'Evergreen workshop', group: 'Access', controls: ['evergreenWorkshop', 'evergreenWorkshopMeta', 'referralworkshop', 'refercount', 'referralcodestartswith', 'referralmessage', 'referraldialogmessage', 'payment', 'paymentmap', 'referallowedusers', 'evergreenaccessto'] },
    { id: 'logs', title: 'Logs & chat', group: 'Communication', controls: ['workshopactivitychannel', 'selectedgroup'] },
    { id: 'mail', title: 'Mail template', group: 'Communication', controls: ['mailTemplate'] },
    // No form controls: this section saves itself (workshopsettings/{id}.autocommunication).
    { id: 'autocomm', title: 'Auto communication', group: 'Communication', controls: [] },
    { id: 'messages', title: 'Messages', group: 'Communication', controls: ['enrollwattimessage', 'enrolledcongrats', 'enrollmentnotallowedmessage', 'enrollmentnotallowedmessagenew'] },
    { id: 'hero', title: 'Hero', group: 'Communication', controls: ['hero', 'heromobile', 'heroeiflixmobile', 'heroHeading', 'heroDescription', 'heroshowtype', 'heroImage', 'heroImageMobile', 'heroVideo', 'heroAccent'] },
    // No form controls: this section saves itself, into its own documents.
    { id: 'access', title: 'Dashboard Access', group: 'Dashboard', controls: [] },
  ];
  readonly groups: SectionDef['group'][] = ['General', 'Access', 'Communication', 'Dashboard'];
  // Dashboard Access starts closed: opening it reads the whole participant
  // directory, and most visits to Settings never touch it.
  collapsed = new Set<string>(['access']);
  activeSection = 'mode';

  // ───────────────────────── UI state ─────────────────────────
  openPopover: string | null = null;
  popSearch = '';
  popTab: 'regular' | 'new' = 'regular';
  selectedDay = 0;
  uploading: Record<string, boolean> = {};

  private destroy$ = new Subject<void>();

  constructor(
    private fb: FormBuilder,
    private firestore: Firestore,
    private storage: Storage,
    private dialog: MatDialog,
    private snackBar: MatSnackBar,
    private guard: AuthguardService,
    private accessService: WorkshopAccessService,
    private zone: NgZone,
    private host: ElementRef<HTMLElement>,
  ) {
    this.initializeForm();
    this.wireFormRules();   // before the first workshopData patch, as legacy subscribes before load
  }

  // ═══════════════════════════ lifecycle ═══════════════════════════
  ngOnInit(): void {
    this.cpwelcomeFields.forEach(f => { this.cpwelcomeeditors[f.key] = new Editor(); });
    this.loadReferenceData();
    // Warm the people list in the background so Dashboard Access opens ready.
    // It is cached for ten minutes, so this normally costs nothing at all.
    this.accessService.getParticipantDirectory().catch(() => { });
    this.ensureMailLoaded();
    this.settingsForm.valueChanges.pipe(takeUntil(this.destroy$)).subscribe(() => {
      if (this.justSaved && this.settingsForm.dirty) this.justSaved = false;
      if (this.saveError && this.settingsForm.dirty) this.saveError = false;
    });
  }

  /** Toolbar 'Normal' button: turn the current block back into a paragraph. */
  toNormal(): void { resetToParagraph(focusedEditor(this.cpwelcomeeditors)); }

  ngOnDestroy(): void {
    this.scrollEl?.removeEventListener('scroll', this.onScroll);
    if (this.jumpTimer) clearTimeout(this.jumpTimer);
    this.destroy$.next();
    this.destroy$.complete();
    Object.values(this.cpwelcomeeditors).forEach(e => e?.destroy());
    if (this.savedTimer) clearTimeout(this.savedTimer);
    if (this.mailSavedTimer) clearTimeout(this.mailSavedTimer);
    this.mailDestroyed = true;
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (!this.openPopover) return;
    if (!(event.target as HTMLElement).closest('[data-pop]')) this.closePopover();
  }
  @HostListener('document:keydown.escape')
  onEscape(): void { this.closePopover(); }

  // scroll spy on the shell's scroll container
  private scrollEl: HTMLElement | Window | null = null;
  private scrollTicking = false;
  /** Set while a rail click is scrolling, so the scroll-spy does not fight the choice. */
  private jumpingTo = '';
  private jumpTimer: any = null;
  private readonly onScroll = () => {
    if (this.scrollTicking || this.host.nativeElement.hidden) return;
    this.scrollTicking = true;
    requestAnimationFrame(() => {
      this.scrollTicking = false;
      const containerTop = this.scrollEl instanceof HTMLElement ? this.scrollEl.getBoundingClientRect().top : 0;
      const threshold = containerTop + 72;
      let current = this.sections[0].id;
      for (const s of this.sections) {
        const el = document.getElementById('st-' + s.id);
        if (el && el.getBoundingClientRect().top <= threshold) current = s.id;
      }
      if (this.jumpingTo) return;   // a rail click owns the highlight until its scroll settles
      if (current !== this.activeSection) this.zone.run(() => { this.activeSection = current; });
    });
  };
  ngAfterViewInit(): void {
    let el: HTMLElement | null = this.host.nativeElement.parentElement;
    while (el && el !== document.body) {
      const oy = getComputedStyle(el).overflowY;
      if (oy === 'auto' || oy === 'scroll') break;
      el = el.parentElement;
    }
    this.scrollEl = el && el !== document.body ? el : window;
    this.zone.runOutsideAngular(() => this.scrollEl!.addEventListener('scroll', this.onScroll, { passive: true }));
  }
  refreshSpy(): void { this.onScroll(); }

  // ═══════════════════════════ form model (ported verbatim) ═══════════════════════════
  private initializeForm(): void {
    this.settingsForm = this.fb.group({
      active: [false],
      webactive: [false],
      eiflixmobileactive: [false],
      homescreenwidget: [false],
      qanda: [false],
      breakdown: [false],
      enableshare: [false],
      enablesharemessage: [''],
      triggerFunction: [false],
      activeparticipants: [false],
      evergreenWorkshop: [false],
      evergreenWorkshopMeta: this.fb.group({
        workshopDays: [{ value: null, disabled: true }, [Validators.min(1)]],
        lastChallengeMessage: [{ value: '', disabled: true }],
        dailyCommunication: this.fb.array([this.fb.control({ value: '', disabled: true })]),
        dailyCommunication2: this.fb.array([this.fb.control({ value: '', disabled: true })])
      }),
      referralworkshop: [false],
      refercount: [null],
      referralcodestartswith: ['', [Validators.pattern(/^[A-Z]*$/)]],
      referralmessage: [''],
      referraldialogmessage: [''],
      enrollmentnotallowedmessage: [''],
      enrollmentnotallowedmessagenew: [''],
      payment: [false],
      paymentmap: this.fb.group({
        amount: [null], amountstriked: [null], api: [''], id: [''], paymentfor: [''], customerstatus: [[]], financialstatus: [[]], hint: ['']
      }),
      referallowedusers: this.fb.group({ all: [false], referallowedusers: [[] as string[]], newuserreferallowed: [false] }),
      evergreenaccessto: this.fb.group({ all: [false], new: [false], selected: [[] as string[]] }),
      cpwelcomemessage: this.fb.group({ abovediagnosticsdescription: [''], abovediagnosticsheading: [''], facilitatordescription: [''], facilitatorheading: [''] }),
      newusersonly: [false],
      journeybased: [false],
      tierbased: [false],
      categorybased: [false],
      testmode: [false],
      facilitator: [false],
      hero: [false],
      heromobile: [false],
      heroeiflixmobile: [false],
      heroHeading: [''],
      heroDescription: [''],
      heroshowtype: [''],
      heroImage: [''],
      heroImageMobile: [''],
      heroVideo: [''],
      heroAccent: ['', [Validators.pattern(/^#[0-9A-Fa-f]{6}$/)]],
      testusers: [[]],
      facilitatorprofiles: [[]],
      selectedgroup: [''],
      enrollwattimessage: [''],
      enrolledcongrats: [''],
      loginlogchannel: ['workshop-logs'],
      workshopactivitychannel: ['workshop-logs'],
      selectedjourneys: [[]],
      selectedtiers: [[]],
      categoriesforthisworkshop: [[]],
      cohortcategoriesforthisworkshop: [[]],
      cohortsforthisworkshop: [[]],
      categorythumbnail: [''],
      categoryVideo: [''],
      mailTemplate: this.fb.group({ subject: [''], description: [''], liveCallText: [''] })
    });
  }

  /** Legacy ngOnInit subscriptions: category-in-use revert, evergreen enable/disable, days → arrays. */
  private wireFormRules(): void {
    this.settingsForm.get('categoriesforthisworkshop')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((newValue: string[]) => {
      if (this.previousValue && this.previousValue.length > 0) {
        const removedIds = this.previousValue.filter(id => !newValue?.includes(id));
        for (const categoryId of removedIds) {
          if (this.isCategoryUsed(categoryId)) {
            this.settingsForm.get('categoriesforthisworkshop')?.setValue(this.previousValue, { emitEvent: false });
            this.snackBar.open('This category is already used in one or more challenges. Cannot remove.', 'Close', { duration: 3000, panelClass: 'sx-snack' });
            return;
          }
        }
      }
      this.previousValue = [...(newValue || [])];
    });
    this.previousValue = [...(this.settingsForm.get('categoriesforthisworkshop')?.value || [])];

    this.settingsForm.get('evergreenWorkshop')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe(value => {
      const meta = this.settingsForm.get('evergreenWorkshopMeta') as FormGroup;
      if (value) {
        meta.get('workshopDays')?.enable();
        meta.get('workshopDays')?.setValidators([Validators.required, Validators.min(1)]);
        meta.get('lastChallengeMessage')?.enable();
        this.getDailyCommunicationArray().controls.forEach(c => c.enable());
        this.getDailyCommunication2Array().controls.forEach(c => c.enable());
      } else {
        meta.get('workshopDays')?.disable();
        meta.get('workshopDays')?.clearValidators();
        meta.get('lastChallengeMessage')?.disable();
        this.getDailyCommunicationArray().controls.forEach(c => c.disable());
        this.getDailyCommunication2Array().controls.forEach(c => c.disable());
      }
      meta.get('workshopDays')?.updateValueAndValidity();
      meta.get('lastChallengeMessage')?.updateValueAndValidity();
    });
    this.settingsForm.get('evergreenWorkshopMeta.workshopDays')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((days: number) => {
      this.syncDailyCommunicationArray(days);
      if (this.selectedDay >= this.getDailyCommunicationArray().length) this.selectedDay = Math.max(0, this.getDailyCommunicationArray().length - 1);
    });
    this.settingsForm.get('cohortcategoriesforthisworkshop')?.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((newValue: string[]) => {
      if (this.previousValueCohorts && this.previousValueCohorts.length > 0) {
        const removedIds = this.previousValueCohorts.filter(id => !newValue?.includes(id));
        for (const categoryId of removedIds) {
          if (this.isCategoryUsed(categoryId)) {
            this.settingsForm.get('cohortcategoriesforthisworkshop')?.setValue(this.previousValueCohorts, { emitEvent: false });
            this.snackBar.open('This category is already used in one or more challenges. Cannot remove.', 'Close', { duration: 3000, panelClass: 'sx-snack' });
            return;
          }
        }
      }
      this.previousValueCohorts = [...(newValue || [])];
    });
    this.previousValueCohorts = [...(this.settingsForm.get('cohortcategoriesforthisworkshop')?.value || [])];
  }

  syncDailyCommunicationArray(days: number): void {
    if (!days || days < 1) return;
    const isEnabled = this.settingsForm.get('evergreenWorkshop')?.value;
    this.syncOneDailyArray(this.getDailyCommunicationArray(), this.dailyCommunicationBuffer, days, isEnabled);
    this.syncOneDailyArray(this.getDailyCommunication2Array(), this.dailyCommunicationBuffer2, days, isEnabled);
  }
  private syncOneDailyArray(arr: FormArray, buffer: string[], days: number, isEnabled: boolean): void {
    arr.controls.forEach((ctrl, i) => { buffer[i] = ctrl.value || buffer[i] || ''; });
    while (arr.length > days) arr.removeAt(arr.length - 1);
    while (arr.length < days) {
      const index = arr.length;
      arr.push(this.fb.control({ value: buffer[index] || '', disabled: !isEnabled }));
    }
  }
  getDailyCommunicationArray(): FormArray { return this.settingsForm.get('evergreenWorkshopMeta.dailyCommunication') as FormArray; }
  getDailyCommunication2Array(): FormArray { return this.settingsForm.get('evergreenWorkshopMeta.dailyCommunication2') as FormArray; }

  patchSettingsData(data: any): void {
    if (!data || typeof data !== 'object') return;
    this.settingsForm.patchValue({
      active: data['active'] || false,
      webactive: data['webactive'] || false,
      eiflixmobileactive: data['eiflixmobileactive'] || false,
      homescreenwidget: data['homescreenwidget'] || false,
      qanda: data['qanda'] || false,
      breakdown: data['breakdown'] || false,
      enableshare: data['enableshare'] || false,
      enablesharemessage: data['enablesharemessage'] || '',
      triggerFunction: data['triggerFunction'] || false,
      activeparticipants: data['activeparticipants'] || false,
      evergreenWorkshop: data['evergreenWorkshop'] || false,
      evergreenWorkshopMeta: {
        workshopDays: data['evergreenWorkshopMeta']?.workshopDays ?? null,
        lastChallengeMessage: data['evergreenWorkshopMeta']?.lastChallengeMessage ?? '',
      },
      referralworkshop: data['referralworkshop'] || false,
      refercount: data['refercount'] ?? null,
      referralcodestartswith: data['referralcodestartswith'] ?? '',
      referralmessage: data['referralmessage'] ?? '',
      referraldialogmessage: data['referraldialogmessage'] ?? '',
      enrollmentnotallowedmessage: data['enrollmentnotallowedmessage'] ?? '',
      enrollmentnotallowedmessagenew: data['enrollmentnotallowedmessagenew'] ?? '',
      payment: data['payment'] || false,
      paymentmap: {
        amount: data['paymentmap']?.amount ?? null,
        amountstriked: data['paymentmap']?.amountstriked ?? null,
        api: data['paymentmap']?.api ?? '',
        id: data['paymentmap']?.id ?? '',
        paymentfor: data['paymentmap']?.paymentfor ?? '',
        customerstatus: Array.isArray(data['paymentmap']?.customerstatus) ? data['paymentmap'].customerstatus : [],
        financialstatus: Array.isArray(data['paymentmap']?.financialstatus) ? data['paymentmap'].financialstatus : [],
        hint: data['paymentmap']?.hint ?? '',
      },
      referallowedusers: {
        all: data['referallowedusers']?.all || false,
        referallowedusers: data['referallowedusers']?.referallowedusers || [],
        newuserreferallowed: data['referallowedusers']?.newuserreferallowed || false,
      },
      evergreenaccessto: {
        all: data['evergreenaccessto']?.all || false,
        new: data['evergreenaccessto']?.new || false,
        selected: data['evergreenaccessto']?.selected || [],
      },
      cpwelcomemessage: {
        abovediagnosticsdescription: data['cpwelcomemessage']?.abovediagnosticsdescription ?? '',
        abovediagnosticsheading: data['cpwelcomemessage']?.abovediagnosticsheading ?? '',
        facilitatordescription: data['cpwelcomemessage']?.facilitatordescription ?? '',
        facilitatorheading: data['cpwelcomemessage']?.facilitatorheading ?? '',
      },
      newusersonly: data['newusersonly'] || false,
      journeybased: data['journeybased'] || false,
      tierbased: data['tierbased'] || false,
      categorybased: data['categorybased'] || false,
      testmode: data['testmode'] || false,
      facilitator: data['facilitator'] || false,
      testusers: data['testusers'] || [],
      facilitatorprofiles: data['facilitatorprofiles'] || [],
      selectedgroup: data['selectedgroup'] || null,
      enrollwattimessage: data['enrollwattimessage'] || null,
      enrolledcongrats: data['enrolledcongrats'] ?? '',
      loginlogchannel: data['loginlogchannel'] || 'workshop-logs',
      workshopactivitychannel: data['workshopactivitychannel'] || 'workshop-logs',
      mailTemplate: data['mailTemplate'] || null,
      selectedjourneys: data['selectedjourneys'] || [],
      selectedtiers: data['selectedtiers'] || [],
      categoriesforthisworkshop: data['categoriesforthisworkshop'] || [],
      cohortcategoriesforthisworkshop: data['cohortcategoriesforthisworkshop'] || [],
      cohortsforthisworkshop: data['cohortsforthisworkshop'] || [],
      categorythumbnail: data['categorythumbnail'] || '',
      categoryVideo: data['categoryVideo'] || '',
      hero: data['hero'] || false,
      heromobile: data['heromobile'] || false,
      heroeiflixmobile: data['heroeiflixmobile'] || false,
      heroHeading: data['heroHeading'] || '',
      heroDescription: data['heroDescription'] || '',
      heroshowtype: data['heroshowtype'] || '',
      heroImage: data['heroImage'] || '',
      heroImageMobile: data['heroImageMobile'] || '',
      heroVideo: data['heroVideo'] || '',
      heroAccent: data['heroAccent'] || '',
    });

    // ngx-editor normalises what it displays and echoes it back into the control; keep the
    // raw saved HTML in the model so an untouched field is written back byte-for-byte.
    this.cpwelcomeFields.forEach(f => this.settingsForm.get('cpwelcomemessage.' + f.key)?.setValue(data['cpwelcomemessage']?.[f.key] ?? '', { emitModelToViewChange: false, emitEvent: false }));

    const isEvergreenEnabled = !!data['evergreenWorkshop'];
    const workshopDays = data['evergreenWorkshopMeta']?.workshopDays || 0;
    const savedComms: string[] = data['evergreenWorkshopMeta']?.dailyCommunication || [];
    const savedComms2: string[] = data['evergreenWorkshopMeta']?.dailyCommunication2 || [];
    this.dailyCommunicationBuffer = [...savedComms];
    this.dailyCommunicationBuffer2 = [...savedComms2];
    const dailyArray = this.getDailyCommunicationArray();
    const dailyArray2 = this.getDailyCommunication2Array();
    dailyArray.clear();
    dailyArray2.clear();
    for (let i = 0; i < workshopDays; i++) {
      dailyArray.push(this.fb.control({ value: savedComms[i] || '', disabled: !isEvergreenEnabled }));
      dailyArray2.push(this.fb.control({ value: savedComms2[i] || '', disabled: !isEvergreenEnabled }));
    }
    if (isEvergreenEnabled) {
      const meta = this.settingsForm.get('evergreenWorkshopMeta') as FormGroup;
      meta.get('workshopDays')?.enable();
      meta.get('lastChallengeMessage')?.enable();
      dailyArray.controls.forEach(c => c.enable());
      dailyArray2.controls.forEach(c => c.enable());
    }
    this.managedProfilePaths.forEach(p => this.syncSplit(p));
    this.previousValue = [...(this.settingsForm.get('categoriesforthisworkshop')?.value || [])];
    this.previousValueCohorts = [...(this.settingsForm.get('cohortcategoriesforthisworkshop')?.value || [])];
    this.selectedDay = 0;
    this.settingsForm.markAsPristine();
    this.settingsForm.markAsUntouched();
  }

  /** The legacy updateDoc payload — 53 root fields, same defaults and transforms. */
  private buildPayload(): any {
    const g = (k: string) => this.settingsForm.get(k)?.value;
    return {
      active: g('active') || false,
      webactive: g('webactive') || false,
      eiflixmobileactive: g('eiflixmobileactive') || false,
      homescreenwidget: g('homescreenwidget') || false,
      qanda: g('qanda') || false,
      breakdown: g('breakdown') || false,
      enableshare: g('enableshare') || false,
      enablesharemessage: g('enablesharemessage') || '',
      triggerFunction: g('triggerFunction') || false,
      activeparticipants: g('activeparticipants') || false,
      evergreenWorkshop: g('evergreenWorkshop') || false,
      evergreenWorkshopMeta: g('evergreenWorkshopMeta') ?? null,
      referralworkshop: g('referralworkshop') || false,
      refercount: g('refercount') ?? null,
      referralcodestartswith: g('referralcodestartswith') || '',
      referralmessage: g('referralmessage') || '',
      referraldialogmessage: g('referraldialogmessage') || '',
      enrollmentnotallowedmessage: g('enrollmentnotallowedmessage') || '',
      enrollmentnotallowedmessagenew: g('enrollmentnotallowedmessagenew') || '',
      payment: g('payment') || false,
      paymentmap: g('paymentmap') ?? null,
      referallowedusers: g('referallowedusers') ?? null,
      evergreenaccessto: g('evergreenaccessto') ?? null,
      cpwelcomemessage: g('cpwelcomemessage') ?? null,
      newusersonly: g('newusersonly') || false,
      journeybased: g('journeybased') || false,
      tierbased: g('tierbased') || false,
      categorybased: g('categorybased') || false,
      testmode: g('testmode') || false,
      facilitator: g('facilitator') || false,
      facilitatorprofiles: g('facilitatorprofiles') || [],
      selectedgroup: g('selectedgroup') || null,
      loginlogchannel: g('loginlogchannel') || null,
      enrollwattimessage: g('enrollwattimessage') || null,
      enrolledcongrats: g('enrolledcongrats') || '',
      workshopactivitychannel: g('workshopactivitychannel') || null,
      mailTemplate: g('mailTemplate') || null,
      testusers: g('testusers') || [],
      selectedjourneys: g('selectedjourneys') || [],
      selectedtiers: g('selectedtiers') || [],
      categoriesforthisworkshop: g('categoriesforthisworkshop') || [],
      cohortcategoriesforthisworkshop: g('cohortcategoriesforthisworkshop') || [],
      cohortsforthisworkshop: g('cohortsforthisworkshop') || [],
      categorythumbnail: g('categorythumbnail') || '',
      categoryVideo: g('categoryVideo') || '',
      hero: g('hero') || false,
      heromobile: g('heromobile') || false,
      heroeiflixmobile: g('heroeiflixmobile') || false,
      heroHeading: g('heroHeading') || '',
      heroDescription: g('heroDescription') || '',
      heroshowtype: g('heroshowtype') || '',
      heroImage: g('heroImage') || '',
      heroImageMobile: g('heroImageMobile') || '',
      heroVideo: g('heroVideo') || '',
      heroAccent: (g('heroAccent') || '').trim().toUpperCase(),
    };
  }

  // ═══════════════════════════ auto communication ═══════════════════════════
  @ViewChild(AutoCommunicationComponent) autoComm?: AutoCommunicationComponent;
  /** Whether it is on, as saved. */
  autoCommOn = false;
  autoCommWorkshop: { id: string | null; data: any } = { id: null, data: null };

  // ═══════════════════════════ save / discard ═══════════════════════════
  hasUnsavedChanges(): boolean { return !!this.settingsForm && this.settingsForm.dirty; }
  get editedSectionsText(): string { return this.sections.filter(s => this.isSectionDirty(s)).map(s => s.title).join(' · '); }
  isSectionDirty(s: SectionDef): boolean { return s.controls.some(k => !!this.settingsForm.get(k)?.dirty); }

  get saveState(): SaveState {
    if (this.saving) return 'saving';
    if (this.saveError) return 'error';
    if (this.isNew && this.hasUnsavedChanges()) return 'blocked';   // only the Enrollment save creates the document
    if (this.hasUnsavedChanges()) return 'dirty';
    if (this.justSaved) return 'saved';
    return 'idle';
  }
  /** The only reason Settings ever blocks: the workshop document does not exist yet. */
  get blockedReason(): string { return 'Save the Enrollment page first — it creates the workshop'; }
  /** Warnings only — the legacy never blocked a save. */
  get saveWarning(): string {
    const w: string[] = [];
    if (this.v('evergreenWorkshop') && !(this.settingsForm.get('evergreenWorkshopMeta.workshopDays')?.value >= 1)) w.push('Workshop days is empty');
    if (this.settingsForm.get('heroAccent')?.invalid) w.push('Hero accent colour is not a six-digit hex');
    if (this.settingsForm.get('referralcodestartswith')?.invalid) w.push('Referral code prefix has non-letters');
    return w.join(' · ');
  }

  async saveSettings(): Promise<void> {
    if (!this.workshopId || !this.hasInitializedForm || this.isNew) return;
    this.saving = true;
    this.isSaving = true;
    this.saveError = false;
    try {
      const payload = this.buildPayload();
      const docRef = doc(this.firestore, `workshopconfiguration/${this.workshopId}`);
      await updateDoc(docRef, payload);
      this.lastSaved = payload;
      this.settingsForm.markAsPristine();
      this.justSaved = true;
      if (this.savedTimer) clearTimeout(this.savedTimer);
      this.savedTimer = setTimeout(() => { this.justSaved = false; }, 4000);
    } catch (error) {
      console.error('Error saving settings:', error);
      this.saveError = true;
    } finally {
      this.isSaving = false;
      this.saving = false;
    }
  }

  discardChanges(): void {
    if (this.saving) return;
    this.patchSettingsData(this.lastSaved || this._data || {});
    this.saveError = false;
    this.justSaved = false;
  }

  // ═══════════════════════════ reference data (ported) ═══════════════════════════
  private loadReferenceData(): void {
    Promise.all([this.guard.getProfileMap(), this.guard.getProfileMapNewUser()]).then(([e, f]: any[]) => {
      const mapProfile = e?.map || {};
      const mapProfileNew = f?.map || {};
      this.names = Object.keys(mapProfile).map(key => ({ id: key, name: mapProfile[key] })).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
      this.newNames = Object.keys(mapProfileNew).map(key => ({ id: key, name: mapProfileNew[key] })).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
      this.profileNameMap = this.names.reduce((acc: any, n) => { acc[n.id] = n.name; return acc; }, {});
      this.newProfileNameMap = this.newNames.reduce((acc: any, n) => { acc[n.id] = n.name; return acc; }, {});
      this.newIdSet = new Set(this.newNames.map(n => n.id));
      this.managedProfilePaths.forEach(p => this.syncSplit(p));
    }).catch(err => console.error('Error loading profile maps:', err));

    collectionSnapshots(collection(this.firestore, 'journey')).pipe(takeUntil(this.destroy$)).subscribe(snaps => {
      this.journeyData = snaps.map(d => ({ id: d.id, ...(d.data() as any) }));
    });
    collectionSnapshots(collection(this.firestore, 'tier')).pipe(takeUntil(this.destroy$)).subscribe(snaps => {
      this.tierData = snaps.map(d => ({ id: d.id, ...(d.data() as any) }));
    });
    getDocs(query(collection(this.firestore, 'supportchat'), where('type', '==', 'group'))).then(snap => {
      const groups = snap.docs.map(d => ({ id: d.id, ...(d.data() as any) }));
      this.chatgroupslist = groups.sort((a: any, b: any) => {
        const aTime = a.created_on?.seconds || a.created_on || 0;
        const bTime = b.created_on?.seconds || b.created_on || 0;
        return bTime - aTime;
      });
    }).catch(err => console.error('Error loading chat groups:', err));
    this.getbigCohorts();
    this.getWorkshopCategories();
  }
  async getbigCohorts(): Promise<void> {
    try {
      const snap = await getDocs(query(collection(this.firestore, 'big cohorts'), orderBy('createddate', 'desc')));
      this.bigCohorts = snap.docs.map(d => ({ id: d.id, ...(d.data() as any) }));
    } catch (error) { console.error('Error fetching cohorts:', error); }
  }
  async getWorkshopCategories(): Promise<void> {
    if (!this.workshopId) return;
    try {
      const snap = await getDocs(query(collection(this.firestore, 'workshopcategory'), where('workshopid', '==', this.workshopId)));
      this.workshopCategories = snap.docs.map(d => ({ id: d.id, ...(d.data() as any) }));
      this.workshopCategoriesMap = this.workshopCategories.reduce((acc: any, cat) => { acc[cat.id] = cat.name; return acc; }, {});
    } catch (error) { console.error('Error fetching categories:', error); }
  }

  // ═══════════════════════════ generic helpers ═══════════════════════════
  v(key: string): any { return this.settingsForm.get(key)?.value; }
  ctrl(key: string): FormControl { return this.settingsForm.get(key) as FormControl; }
  toggleField(key: string): void {
    const c = this.settingsForm.get(key); if (!c) return;
    this.closePopover();
    c.setValue(!c.value); c.markAsDirty();   // legacy onToggleChange: setValue only
  }
  setField(key: string, value: any): void {
    const c = this.settingsForm.get(key); if (!c) return;
    c.setValue(value); c.markAsDirty();
    this.closePopover();
  }
  toggleInArray(key: string, id: string): void {
    const c = this.settingsForm.get(key); if (!c) return;
    const cur: any[] = c.value || [];
    c.setValue(cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id]); c.markAsDirty();
  }
  inArray(key: string, id: string): boolean { return (this.settingsForm.get(key)?.value || []).includes(id); }
  countOn(keys: string[]): number { return keys.filter(k => !!this.v(k)).length; }
  filtered<T>(list: T[], labelOf: (x: T) => string): T[] {
    const q = this.popSearch.trim().toLowerCase();
    return q ? list.filter(x => (labelOf(x) || '').toLowerCase().includes(q)) : list;
  }
  togglePopover(id: string, tab: 'regular' | 'new' = 'regular'): void {
    if (this.openPopover === id) { this.closePopover(); return; }
    this.openPopover = id; this.popSearch = ''; this.popTab = tab;
  }
  closePopover(): void { this.openPopover = null; this.popSearch = ''; }
  isCollapsed(id: string): boolean { return this.collapsed.has(id); }
  toggleSection(id: string): void {
    this.collapsed.has(id) ? this.collapsed.delete(id) : this.collapsed.add(id);
    if (id === 'access' && !this.collapsed.has(id)) this.ensureAccessLoaded();
  }
  collapseAll(): void { this.sections.forEach(s => this.collapsed.add(s.id)); }
  expandAll(): void { this.collapsed.clear(); this.ensureAccessLoaded(); }
  sectionsIn(group: string): SectionDef[] { return this.sections.filter(s => s.group === group); }
  jumpTo(id: string): void {
    this.collapsed.delete(id);
    if (id === 'access') this.ensureAccessLoaded();
    this.activeSection = id;
    // Expanding a collapsed section changes the height of everything below it, so a
    // scroll measured in this same tick lands in the wrong place — the reason a rail
    // click used to need a second try. Scroll once the section has rendered.
    this.jumpingTo = id;
    if (this.jumpTimer) clearTimeout(this.jumpTimer);
    setTimeout(() => {
      document.getElementById('st-' + id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      this.jumpTimer = setTimeout(() => { this.jumpingTo = ''; this.jumpTimer = null; }, 800);
    });
  }
  railHint(id: string): string {
    switch (id) {
      case 'mode': return `${this.countOn(['testmode', 'active', 'webactive', 'eiflixmobileactive', 'homescreenwidget', 'qanda', 'enableshare', 'breakdown', 'triggerFunction'])} on`;
      case 'audience': return `${this.countOn(['activeparticipants', 'newusersonly', 'journeybased', 'tierbased', 'facilitator'])} on`;
      case 'category': return this.v('categorybased') ? 'On' : 'Off';
      case 'evergreen': return this.v('evergreenWorkshop') ? 'On' : 'Off';
      case 'autocomm': return this.autoCommOn ? 'On' : 'Off';
      case 'access': return this.accessSummary;
      case 'hero': {
        const a: string[] = [];
        if (this.v('hero')) a.push('Web');
        if (this.v('heromobile')) a.push('Mobile');
        if (this.v('heroeiflixmobile')) a.push('EiFlix');
        return a.join(' · ') || 'Off';
      }
      default: return '';
    }
  }
  railHasContent(id: string): boolean {
    if (id === 'access') return this.accessAnyone;
    // The enrolment email is the chosen template (2026-12-10); the old subject/description no longer count.
    if (id === 'mail') return !!this.mailTemplateId;
    if (id === 'autocomm') return this.autoCommOn;
    const s = this.sections.find(x => x.id === id)!;
    return s.controls.some(k => { const val = this.v(k); return Array.isArray(val) ? val.length > 0 : typeof val === 'object' && val ? Object.values(val).some(x => Array.isArray(x) ? x.length : !!x) : !!val; });
  }

  // ═══════════════════════════ people picker (legacy buckets) ═══════════════════════════
  nameFor(id: string): string { return this.profileNameMap[id] || this.newProfileNameMap[id] || id; }
  isNewUser(id: string): boolean { return this.newIdSet.has(id); }
  private syncSplit(path: string): void {
    const all: string[] = this.settingsForm.get(path)?.value || [];
    this.newSelections[path] = all.filter(id => this.newIdSet.has(id));
    this.regularSelections[path] = all.filter(id => !this.newIdSet.has(id));
  }
  onProfileSelectChange(path: string, isNew: boolean, selected: string[]): void {
    if (isNew) this.newSelections[path] = selected || []; else this.regularSelections[path] = selected || [];
    const combined = [...(this.regularSelections[path] || []), ...(this.newSelections[path] || [])];
    this.settingsForm.get(path)?.setValue(Array.from(new Set(combined)));
    this.settingsForm.get(path)?.markAsDirty();
  }
  togglePerson(path: string, id: string, isNew: boolean): void {
    this.syncSplit(path);
    const bucket = isNew ? (this.newSelections[path] || []) : (this.regularSelections[path] || []);
    const next = bucket.includes(id) ? bucket.filter(x => x !== id) : [...bucket, id];
    const dir = isNew ? this.newNames : this.names;   // legacy mat-select emitted the bucket in option order
    next.sort((a, b) => dir.findIndex(n => n.id === a) - dir.findIndex(n => n.id === b));
    this.onProfileSelectChange(path, isNew, next);
  }
  removeProfileId(path: string, id: string): void {
    const all: string[] = this.settingsForm.get(path)?.value || [];
    this.settingsForm.get(path)?.setValue(all.filter(x => x !== id));
    this.settingsForm.get(path)?.markAsDirty();
    this.syncSplit(path);
  }
  get filteredNames(): { id: string, name: string }[] { return this.filtered(this.names, n => n.name); }
  get filteredNewNames(): { id: string, name: string }[] { return this.filtered(this.newNames, n => n.name); }
  peopleCount(path: string): number { return (this.settingsForm.get(path)?.value || []).length; }

  // ═══════════════════════════ journeys / tiers / chat / cohorts ═══════════════════════════
  journeyName(id: string): string { return this.journeyData.find(j => j.id === id)?.journey || id; }
  tierName(id: string): string { return this.tierData.find(t => t.id === id)?.tier || id; }
  groupName(id: string): string { return this.chatgroupslist.find(g => g.id === id)?.group_name || ''; }
  cohortLabel(c: any): string { return `${c.name} - (${c.participantidlist?.length || 0} Participants)`; }
  cohortLabelById(id: string): string { const c = this.bigCohorts.find(x => x.id === id); return c ? this.cohortLabel(c) : id; }
  cohortNameById(id: string): string { return this.bigCohorts.find(x => x.id === id)?.name || id; }
  get filteredJourneys(): any[] { return this.filtered(this.journeyData, j => j.journey); }
  get filteredTiers(): any[] { return this.filtered(this.tierData, t => t.tier); }
  get filteredGroups(): any[] { return this.filtered(this.chatgroupslist, g => g.group_name); }
  get filteredCohorts(): any[] { return this.filtered(this.bigCohorts, c => c.name); }
  isCohortDisabled(cohortId: string): boolean {
    const selected: string[] = this.v('cohortsforthisworkshop') || [];
    return selected.length >= 2 && !selected.includes(cohortId);
  }
  toggleCohort(id: string): void {
    if (!this.inArray('cohortsforthisworkshop', id) && this.isCohortDisabled(id)) return;   // max 2, as legacy
    this.toggleInArray('cohortsforthisworkshop', id);
  }

  // ═══════════════════════════ categories (ported guard, dialog, order) ═══════════════════════════
  catName(id: string): string { return this.workshopCategoriesMap[id] ?? ''; }
  catLabel(c: any): string { return `${c.name} (${c.description})`; }
  isCategoryUsed(categoryId: string): boolean {
    return !!this._data?.challenges?.some((challenge: any) => challenge.workshopcategory?.includes(categoryId));
  }
  usedBySets(categoryId: string): string {
    const sets: number[] = [];
    (this._data?.challenges || []).forEach((c: any, i: number) => { if (c.workshopcategory?.includes(categoryId)) sets.push(i + 1); });
    return sets.map(n => `Set ${n}`).join(' · ');
  }
  get filteredCategories(): any[] { return this.filtered(this.workshopCategories, c => this.catLabel(c)); }
  toggleWorkshopCategory(id: string): void {
    if (this.inArray('categoriesforthisworkshop', id)) { this.removecategoriesforthisworkshop(id); return; }
    this.toggleInArray('categoriesforthisworkshop', id);   // appends → keeps the saved drag order
  }
  removecategoriesforthisworkshop(categoryId: string): void {
    if (this.isCategoryUsed(categoryId)) {
      this.snackBar.open('This category is already used in one or more challenges. Cannot remove.', 'Close', { duration: 3000, panelClass: 'sx-snack' });
      return;
    }
    const c = this.settingsForm.get('categoriesforthisworkshop'); const cur: string[] = c?.value || [];
    c?.setValue(cur.filter(id => id !== categoryId)); c?.markAsDirty();
  }
  removeCohortcategoriesforthisworkshop(categoryId: string): void {
    if (this.isCategoryUsed(categoryId)) {
      this.snackBar.open('This category is already used in one or more challenges. Cannot remove.', 'Close', { duration: 3000, panelClass: 'sx-snack' });
      return;
    }
    const c = this.settingsForm.get('cohortcategoriesforthisworkshop'); const cur: string[] = c?.value || [];
    c?.setValue(cur.filter(id => id !== categoryId)); c?.markAsDirty();
  }
  dropCategory(event: CdkDragDrop<string[]>): void {
    if (event.previousIndex === event.currentIndex) return;
    const currentOrder: string[] = [...(this.v('categoriesforthisworkshop') || [])];
    moveItemInArray(currentOrder, event.previousIndex, event.currentIndex);
    const c = this.settingsForm.get('categoriesforthisworkshop'); c?.setValue(currentOrder); c?.markAsDirty();
  }
  createCategory(): void {
    const dialogRef = this.dialog.open(WorkshopCategoryComponent, { width: '400px', data: { mode: 'create', workshopid: this.workshopId } });
    dialogRef.afterClosed().subscribe(() => this.getWorkshopCategories());
  }
  editCategory(category: any): void {
    const dialogRef = this.dialog.open(WorkshopCategoryComponent, { width: '400px', data: { mode: 'edit', category } });
    dialogRef.afterClosed().subscribe(() => this.getWorkshopCategories());
  }

  // ═══════════════════════════ evergreen days ═══════════════════════════
  get dayCount(): number { return this.getDailyCommunicationArray().length; }
  /** Bind by instance: FormControlName never re-attaches when its name changes. */
  dayCtrl(arr: FormArray, i: number): FormControl { return arr.at(i) as FormControl; }
  get dayIndexes(): number[] { return Array.from({ length: this.dayCount }, (_, i) => i); }
  dayHasContent(i: number): boolean {
    return !!(this.getDailyCommunicationArray().at(i)?.value || this.getDailyCommunication2Array().at(i)?.value);
  }
  get daysLabel(): string { const n = this.dayCount; return n ? `${n} ${n === 1 ? 'day' : 'days'}` : 'no days'; }

  // ═══════════════════════════ referral / hero accent (ported) ═══════════════════════════
  onReferralCodeInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    const cleaned = (input.value || '').toUpperCase().replace(/[^A-Z]/g, '');
    if (input.value !== cleaned) input.value = cleaned;
    this.settingsForm.get('referralcodestartswith')?.setValue(cleaned);
    this.settingsForm.get('referralcodestartswith')?.markAsDirty();
  }
  onReferralMessageInput(event: Event): void {
    const input = event.target as HTMLTextAreaElement;
    const cleaned = (input.value || '').replace(/[\r\n]+/g, ' ');
    if (input.value !== cleaned) input.value = cleaned;
    this.settingsForm.get('referralmessage')?.setValue(cleaned);
    this.settingsForm.get('referralmessage')?.markAsDirty();
  }
  get heroAccentSwatch(): string {
    const val = (this.v('heroAccent') || '').trim();
    return /^#[0-9A-Fa-f]{6}$/.test(val) ? val : '#FFFFFF';
  }
  onHeroAccentSwatch(event: Event): void {
    const value = (event.target as HTMLInputElement).value || '';
    this.settingsForm.patchValue({ heroAccent: value.toUpperCase() });
    this.settingsForm.get('heroAccent')?.markAsDirty();
  }

  // ═══════════════════════════ uploads (ported paths & messages) ═══════════════════════════
  pickFile(kind: 'heroImage' | 'heroImageMobile' | 'heroVideo' | 'categorythumbnail' | 'categoryVideo'): void {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = kind === 'heroVideo' || kind === 'categoryVideo' ? 'video/*' : 'image/*';
    input.onchange = () => { const file = input.files?.[0]; if (file) this.uploadFile(kind, file); };
    input.click();
  }
  onDrop(kind: 'heroImage' | 'heroImageMobile' | 'heroVideo', event: DragEvent): void {
    event.preventDefault();
    const file = event.dataTransfer?.files?.[0];
    if (file) this.uploadFile(kind, file);
  }
  onDragOver(event: DragEvent): void { event.preventDefault(); }
  private async uploadFile(kind: 'heroImage' | 'heroImageMobile' | 'heroVideo' | 'categorythumbnail' | 'categoryVideo', file: File): Promise<void> {
    const isHero = kind.startsWith('hero');
    const path = kind === 'categorythumbnail' ? `workshop/thumbnail/${file.name}`
      : kind === 'categoryVideo' ? `workshop/video/${file.name}`
      : `workshops/${this.workshopId}/hero_${Date.now()}`;
    this.uploading[kind] = true;
    try {
      const fileRef = ref(this.storage, path);
      await uploadBytes(fileRef, file);
      const url = await getDownloadURL(fileRef);
      this.zone.run(() => {
        this.settingsForm.get(kind)?.setValue(url);
        this.settingsForm.get(kind)?.markAsDirty();
        if (kind === 'categorythumbnail') this.snackBar.open('Thumbnail uploaded successfully!', 'Close', { duration: 2000, panelClass: 'sx-snack' });
        if (kind === 'categoryVideo') this.snackBar.open('Video uploaded successfully!', 'Close', { duration: 2000, panelClass: 'sx-snack' });
      });
    } catch (error) {
      console.error(isHero ? (kind === 'heroVideo' ? 'Video upload failed:' : 'Image upload failed:') : 'Error uploading:', error);
      const msg = kind === 'heroVideo' ? 'Video upload failed' : isHero ? 'Image upload failed'
        : kind === 'categorythumbnail' ? 'Error uploading thumbnail. Please try again.' : 'Error uploading video. Please try again.';
      this.zone.run(() => this.snackBar.open(msg, 'Close', { duration: 2000, panelClass: 'sx-snack' }));
    } finally {
      this.zone.run(() => { this.uploading[kind] = false; });
    }
  }
  removeHeroAsset(field: 'heroImage' | 'heroImageMobile' | 'heroVideo'): void {
    this.settingsForm.get(field)?.setValue('');   // config only; the Storage file stays, as legacy
    this.settingsForm.get(field)?.markAsDirty();
  }

  // ═══════════════════════════ Dashboard Access ═══════════════════════════
  // Two independent things are edited here.
  //  · Three lists that are shared by EVERY workshop (full dashboard access,
  //    workshop editing, the new users screen). They live in one document; the
  //    section says so on screen, because they are edited from inside a single
  //    workshop but are not about that workshop.
  //  · What each person may do on THIS workshop's dashboard. Stored beside the
  //    workshop under the workshop's own id, so one workshop has exactly one.
  // The section saves itself — it writes different documents from the rest of
  // Settings, and it must stay usable on a workshop that has not been saved yet.
  /** Only the actions that change something are ticked (2026-12-02); reading and export are open to everyone. */
  readonly accessKeys = GRANTABLE_ACCESS_KEYS;
  /** "Export, Participant progress, …" — what everyone who opens a dashboard gets without a tick. */
  readonly accessOpenLabels = OPEN_DASHBOARD_KEYS.map(k => accessLabel(k)).join(', ');
  readonly accessListDefs: { key: AdminListKey; title: string; hint: string }[] = [
    { key: 'dashboardAdmins', title: 'Full dashboard access', hint: 'Everything on every workshop dashboard except Clear. People here are not given actions one by one.' },
    { key: 'editAccess', title: 'Workshop editing', hint: 'Create, edit and duplicate a workshop, and change its Active, Web Active and Completed switches.' },
    { key: 'newUsersAccess', title: 'New users screen', hint: 'Open the new users screen from the workshops list.' },
  ];
  accessLoading = false;
  accessLoaded = false;
  accessSaving = false;
  accessJustSaved = false;
  accessError = '';
  accessDirty = false;
  adminLists: WorkshopAdminLists = { ...EMPTY_ADMIN_LISTS };
  /** People with something ticked, plus anyone just added and not ticked yet. */
  accessRows: string[] = [];
  accessGrants: WorkshopAccessGrants = {};
  accessPeople: WorkshopPerson[] = [];
  private accessNameMap: Record<string, string> = {};
  private accessSavedTimer: any = null;
  /** Long lists are cut off in the popover — searching is faster than scrolling. */
  private readonly accessPickerLimit = 200;

  /** Read the two access documents and the directory, once, when first opened. */
  async ensureAccessLoaded(): Promise<void> {
    if (this.accessLoaded || this.accessLoading) return;
    this.accessLoading = true;
    try {
      // One read of this workshop's settings document gives both its grants and its Q&A. A failed
      // read fails the section (and so blocks Save) rather than showing empty values a save would store.
      const [people, lists, settingsDoc] = await Promise.all([
        this.accessService.getParticipantDirectory(),
        this.accessService.refreshAdminLists(),
        this.workshopId
          ? getDoc(doc(this.firestore, WORKSHOP_SETTINGS_COLLECTION, this.workshopId)).then(s => (s.exists() ? s.data() : null))
          : Promise.resolve(null),
      ]);
      const grants = readGrants(settingsDoc);
      const qna = readQnaSettings(settingsDoc);
      this.zone.run(() => {
        this.qna = qna;
        this.qnaSavedPrint = qnaFingerprint(qna);
        this.accessPeople = people;
        this.accessNameMap = people.reduce((acc: Record<string, string>, p) => { acc[p.id] = p.name; return acc; }, {});
        this.adminLists = { dashboardAdmins: [...lists.dashboardAdmins], editAccess: [...lists.editAccess], newUsersAccess: [...lists.newUsersAccess], clearWorkshop: [...lists.clearWorkshop] };
        this.accessGrants = Object.keys(grants).reduce((acc: WorkshopAccessGrants, id) => { acc[id] = [...grants[id]]; return acc; }, {});
        this.accessRows = Object.keys(this.accessGrants).sort((a, b) => this.accessNameFor(a).localeCompare(this.accessNameFor(b)));
        this.accessDirty = false;
        this.accessLoaded = true;
      });
    } catch (err) {
      console.error('Could not load dashboard access:', err);
      this.zone.run(() => { this.accessError = 'Could not load access. Reopen this section to try again.'; });
    } finally {
      this.zone.run(() => { this.accessLoading = false; });
    }
  }

  accessNameFor(id: string): string { return this.accessNameMap[id] || this.profileNameMap[id] || id; }
  accessEmailFor(id: string): string { return this.accessPeople.find(p => p.id === id)?.email || ''; }

  /**
   * The picker list, filtered by the search box and capped.
   *
   * Memoised: the template reads this inside *ngFor AND for an empty check, in three pickers
   * at once, and every read is a scan of the whole participant directory. Without the cache
   * that is six full scans on every change-detection pass while a popover is open. The key
   * covers everything the result depends on.
   */
  private pickerCache = new Map<string, WorkshopPerson[]>();
  accessPickerList(excludeAdmins: boolean): WorkshopPerson[] {
    const q = this.popSearch.trim().toLowerCase();
    const key = `${excludeAdmins ? 1 : 0}|${this.accessPeople.length}|${this.adminLists.dashboardAdmins.join(',')}|${q}`;
    const hit = this.pickerCache.get(key);
    if (hit) return hit;
    const admins = new Set(this.adminLists.dashboardAdmins);
    const out: WorkshopPerson[] = [];
    for (const p of this.accessPeople) {
      if (excludeAdmins && admins.has(p.id)) continue;
      if (q && !(p.name.toLowerCase().includes(q) || p.email.toLowerCase().includes(q))) continue;
      out.push(p);
      if (out.length >= this.accessPickerLimit) break;
    }
    // One entry per (list, search) pair; typing drops the old ones rather than growing forever.
    if (this.pickerCache.size > 24) this.pickerCache.clear();
    this.pickerCache.set(key, out);
    return out;
  }
  get accessPickerTruncated(): boolean {
    return this.accessPickerList(false).length >= this.accessPickerLimit;
  }

  // ── the three shared lists ──
  adminList(key: AdminListKey): string[] { return this.adminLists[key] || []; }
  inAdminList(key: AdminListKey, id: string): boolean { return this.adminList(key).includes(id); }
  toggleAdminList(key: AdminListKey, id: string): void {
    const cur = this.adminList(key);
    this.adminLists = { ...this.adminLists, [key]: cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id] };
    // Someone with access to everything is no longer given actions one by one.
    if (key === 'dashboardAdmins' && this.adminLists.dashboardAdmins.includes(id)) this.removeAccessPerson(id);
    this.markAccessDirty();
  }
  removeFromAdminList(key: AdminListKey, id: string): void {
    this.adminLists = { ...this.adminLists, [key]: this.adminList(key).filter(x => x !== id) };
    this.markAccessDirty();
  }

  // ── this workshop's people ──
  /** Admins are filtered out: they already have everything. */
  get accessRowsShown(): string[] {
    const admins = new Set(this.adminLists.dashboardAdmins);
    return this.accessRows.filter(id => !admins.has(id));
  }
  addAccessPerson(id: string): void {
    if (!id || this.accessRows.includes(id)) return;
    this.accessRows = [...this.accessRows, id];
    if (!this.accessGrants[id]) this.accessGrants = { ...this.accessGrants, [id]: [] };
    this.markAccessDirty();
  }
  removeAccessPerson(id: string): void {
    this.accessRows = this.accessRows.filter(x => x !== id);
    const next = { ...this.accessGrants };
    delete next[id];
    this.accessGrants = next;
    this.markAccessDirty();
  }
  hasGrant(id: string, key: WorkshopAccessKey): boolean { return (this.accessGrants[id] || []).includes(key); }
  toggleGrant(id: string, key: WorkshopAccessKey): void {
    const cur = this.accessGrants[id] || [];
    this.accessGrants = { ...this.accessGrants, [id]: cur.includes(key) ? cur.filter(k => k !== key) : [...cur, key] };
    this.markAccessDirty();
  }
  grantAll(id: string): void {
    this.accessGrants = { ...this.accessGrants, [id]: this.accessKeys.map(k => k.key) };
    this.markAccessDirty();
  }
  grantNone(id: string): void {
    this.accessGrants = { ...this.accessGrants, [id]: [] };
    this.markAccessDirty();
  }
  grantCount(id: string): number { return (this.accessGrants[id] || []).length; }

  // ── Q&A for this workshop ──
  // Stored as `q&a` in workshopsettings/{workshop id} (see qna-settings.ts) and saved by Save Access,
  // but only when it changed, so saving access alone never creates the map on a workshop.
  qna: QnaSettings = { ...EMPTY_QNA, admin: [] };
  private qnaSavedPrint = qnaFingerprint(EMPTY_QNA);
  get qnaDirty(): boolean { return qnaFingerprint(this.qna) !== this.qnaSavedPrint; }
  setQnaText(key: 'title' | 'admintext', value: string): void {
    this.qna = { ...this.qna, [key]: value ?? '' };
    this.markAccessDirty();
  }
  inQnaAdmins(id: string): boolean { return this.qna.admin.includes(id); }
  toggleQnaAdmin(id: string): void {
    const cur = this.qna.admin;
    this.qna = { ...this.qna, admin: cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id] };
    this.markAccessDirty();
  }
  removeQnaAdmin(id: string): void {
    this.qna = { ...this.qna, admin: this.qna.admin.filter(x => x !== id) };
    this.markAccessDirty();
  }
  toggleQnaFlag(key: 'enablesplit' | 'enablevideotime' | 'samequestion' | 'allowlike'): void {
    this.qna = { ...this.qna, [key]: !this.qna[key] };
    this.markAccessDirty();
  }

  private markAccessDirty(): void {
    this.accessDirty = true;
    this.accessJustSaved = false;
    this.accessError = '';
  }

  /** Somebody has more than the open actions: on the full list, or picked under This workshop. */
  get accessAnyone(): boolean {
    return this.adminLists.dashboardAdmins.length > 0 || this.accessRowsShown.length > 0;
  }
  get accessSummary(): string {
    if (!this.accessLoaded) return '';
    if (!this.accessAnyone) return 'Nobody picked';
    const n = this.accessRowsShown.length;
    return `${this.adminLists.dashboardAdmins.length} full · ${n} ${n === 1 ? 'person' : 'people'}`;
  }

  async saveDashboardAccess(): Promise<void> {
    if (this.accessSaving || !this.accessLoaded) return;
    this.accessSaving = true;
    this.accessError = '';
    try {
      const savedBy = await this.accessService.currentProfileId();
      await this.accessService.saveAdminLists(this.adminLists);
      if (this.workshopId) await this.accessService.saveWorkshopGrants(this.workshopId, this.accessGrants, savedBy);
      if (this.workshopId && this.qnaDirty) {
        const qna = buildQnaSettings(this.qna);
        // mergeFields: `q&a` is replaced whole and the rest of the document (access, mail) is left as it is.
        // A FieldPath names it, because the field name contains `&`.
        await setDoc(
          doc(this.firestore, WORKSHOP_SETTINGS_COLLECTION, this.workshopId),
          { workshopid: this.workshopId, [QNA_FIELD]: qna },
          { mergeFields: ['workshopid', new FieldPath(QNA_FIELD)] },
        );
        this.zone.run(() => {
          this.qna = { ...qna, admin: [...qna.admin] };
          this.qnaSavedPrint = qnaFingerprint(qna);
        });
      }
      this.zone.run(() => {
        this.accessDirty = false;
        this.accessJustSaved = true;
        if (this.accessSavedTimer) clearTimeout(this.accessSavedTimer);
        this.accessSavedTimer = setTimeout(() => { this.accessJustSaved = false; }, 4000);
        this.snackBar.open('Dashboard access saved', 'Close', { duration: 2000, panelClass: 'sx-snack' });
      });
    } catch (err) {
      console.error('Error saving dashboard access:', err);
      this.zone.run(() => { this.accessError = 'Could not save access. Please try again.'; });
    } finally {
      this.zone.run(() => { this.accessSaving = false; });
    }
  }

  // ═══════════════════════════ Mail template · email template ═══════════════════════════
  // Which approved email template this workshop sends, and what fills each of its
  // variables. Stored as `mail` in workshopsettings/{workshop id} (see mail-template-map.ts).
  // Like Dashboard Access it saves itself: it writes a different document from the
  // Save Settings bar, which only ever writes workshopconfiguration.
  readonly mailSources = MAIL_SOURCES;
  /** Active, approved templates, read the first time the picker opens. */
  mailTemplates: MailTemplateOption[] = [];
  mailTemplatesLoading = false;
  mailTemplatesLoaded = false;
  mailTemplatesError = '';
  /** The stored choice, read once with the page. */
  mailLoading = false;
  mailLoaded = false;
  mailLoadError = '';
  /** Chosen template id ('' = none). Kept apart from the details: a saved template may have been deleted. */
  mailTemplateId = '';
  mailTemplate: MailTemplateOption | null = null;
  mailTemplateMissing = false;
  /** The saved template could not be read (as opposed to: it no longer exists). */
  mailTemplateUnreadable = false;
  mailData: MailEmailData = {};
  mailSaving = false;
  mailJustSaved = false;
  mailSaveError = '';
  /** What is stored, every key included (storedMailFingerprint). Unsaved = the screen differs from it. */
  private mailSavedPrint = '';
  /** What the screen showed on arrival. Differs from mailSavedPrint when the stored map has drifted. */
  private mailLoadPrint = '';
  private mailSavedTimer: any = null;
  private mailLoadStarted = false;
  private mailDestroyed = false;

  /**
   * Read what is stored for this workshop. Called with the page; runs once per component
   * instance (the parent reads the workshop id once, from the route snapshot).
   */
  async ensureMailLoaded(): Promise<void> {
    if (this.mailLoadStarted || !this.workshopId) return;
    this.mailLoadStarted = true;
    this.mailLoading = true;
    this.mailLoadError = '';
    const workshopId = this.workshopId;
    try {
      const snap = await getDoc(doc(this.firestore, WORKSHOP_SETTINGS_COLLECTION, workshopId));
      const mail: any = snap.exists() ? (snap.data() as any)?.mail : null;
      const templateId = typeof mail?.templateid === 'string' ? mail.templateid.trim() : '';
      let template: MailTemplateOption | null = null;
      let missing = false;
      let unreadable = false;
      if (templateId) {
        // Its own try: a template that cannot be read must not lock the section. The screen
        // then offers another template, or Remove, like it does for a deleted one.
        try {
          const t = await getDoc(doc(this.firestore, MAIL_TEMPLATES_COLLECTION, templateId));
          if (t.exists()) template = templateFromDoc(t.id, t.data());
          else missing = true;
        } catch (err) {
          console.warn('Could not read the saved email template:', err);
          missing = true;
          unreadable = true;
        }
      }
      if (this.mailDestroyed) return;
      const variables = template?.variables || [];
      const data = readEmailData(mail?.emailData, variables);
      const shown = mailFingerprint(templateId, variables, data);
      this.zone.run(() => {
        this.mailTemplateId = templateId;
        this.mailTemplate = template;
        this.mailTemplateMissing = missing;
        this.mailTemplateUnreadable = unreadable;
        this.mailData = data;
        this.mailLoadPrint = shown;
        // With the template at hand, compare against the map as stored, so entries the template no
        // longer has (or an older shape) show as unsaved and Save can write it clean. Without it
        // there is nothing to compare the stored keys with.
        this.mailSavedPrint = template ? storedMailFingerprint(templateId, mail?.emailData) : shown;
        this.mailLoaded = true;
      });
    } catch (err) {
      console.error('Could not read the email template settings:', err);
      this.mailLoadStarted = false;   // Try again may run it once more
      if (!this.mailDestroyed) this.zone.run(() => { this.mailLoadError = 'Could not read the saved email template.'; });
    } finally {
      if (!this.mailDestroyed) this.zone.run(() => { this.mailLoading = false; });
    }
  }

  /** `again`: read them once more; the loaded list stays until the new one is here. After a failed read, every call tries again. */
  async ensureMailTemplatesLoaded(again = false): Promise<void> {
    if (this.mailTemplatesLoading || (this.mailTemplatesLoaded && !again && !this.mailTemplatesError)) return;
    this.mailTemplatesLoading = true;
    this.mailTemplatesError = '';
    try {
      const snap = await getDocs(query(collection(this.firestore, MAIL_TEMPLATES_COLLECTION), where('active', '==', true)));
      const list = snap.docs
        .map(d => templateFromDoc(d.id, d.data()))
        .filter(t => t.approved)
        .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
      if (this.mailDestroyed) return;
      this.zone.run(() => { this.mailTemplates = list; this.mailTemplatesLoaded = true; });
    } catch (err) {
      console.error('Could not read the email templates:', err);
      if (!this.mailDestroyed) this.zone.run(() => { this.mailTemplatesError = 'Could not load the templates.'; });
    } finally {
      if (!this.mailDestroyed) this.zone.run(() => { this.mailTemplatesLoading = false; });
    }
  }

  openMailTemplatePicker(): void {
    this.togglePopover('mailtemplate');
    if (this.openPopover === 'mailtemplate') this.ensureMailTemplatesLoaded();
  }

  get filteredMailTemplates(): MailTemplateOption[] {
    const q = this.popSearch.trim().toLowerCase();
    return q ? this.mailTemplates.filter(t => t.name.toLowerCase().includes(q)) : this.mailTemplates;
  }

  get mailVariables(): string[] { return this.mailTemplate?.variables || []; }

  get mailTemplateLabel(): string {
    if (this.mailTemplate) return this.mailTemplate.name;
    if (this.mailTemplateUnreadable) return 'Saved template (could not be read)';
    if (this.mailTemplateMissing) return 'Deleted template';
    return 'Choose a template…';
  }

  /** Why the saved template would not be offered today, if it would not. */
  get mailTemplateWarning(): string {
    if (this.mailTemplateUnreadable) return 'Could not read the saved template. Choose another, or remove it.';
    if (this.mailTemplateMissing) return 'The saved template has been deleted. Choose another, or remove it.';
    const t = this.mailTemplate;
    if (!t) return '';
    if (!t.active && !t.approved) return 'This template is no longer active or approved.';
    if (!t.active) return 'This template is no longer active.';
    if (!t.approved) return 'This template is no longer approved.';
    return '';
  }

  pickMailTemplate(t: MailTemplateOption): void {
    if (t.id !== this.mailTemplateId) {
      // Keep what was already chosen for any variable the new template shares.
      const next: MailEmailData = {};
      for (const v of t.variables) if (this.mailData[v]) next[v] = { ...this.mailData[v] };
      this.mailTemplateId = t.id;
      this.mailTemplate = t;
      this.mailTemplateMissing = false;
      this.mailTemplateUnreadable = false;
      this.mailData = next;
      this.markMailChanged();
    }
    this.closePopover();
  }

  removeMailTemplate(): void {
    this.mailTemplateId = '';
    this.mailTemplate = null;
    this.mailTemplateMissing = false;
    this.mailTemplateUnreadable = false;
    this.mailData = {};
    this.markMailChanged();
  }

  mailSourceOf(variable: string): MailSource | null { return this.mailData[variable]?.type || null; }
  mailSourceLabel(variable: string): string {
    const type = this.mailSourceOf(variable);
    return type ? (this.mailSources.find(s => s.key === type)?.label || type) : 'Choose…';
  }
  mailSourceHint(variable: string): string {
    const type = this.mailSourceOf(variable);
    return type ? (this.mailSources.find(s => s.key === type)?.hint || '') : '';
  }
  mailStaticText(variable: string): string { return this.mailData[variable]?.value ?? ''; }
  /** How the variable is written in the template body. */
  mailToken(variable: string): string { return '{{' + variable + '}}'; }

  setMailSource(variable: string, type: MailSource): void {
    const cur = this.mailData[variable];
    const next = type === 'static'
      ? { type, value: cur?.type === 'static' ? (cur.value ?? '') : '' }
      : { type };
    this.mailData = { ...this.mailData, [variable]: next };
    this.markMailChanged();
    this.closePopover();
  }

  setMailStatic(variable: string, text: string): void {
    this.mailData = { ...this.mailData, [variable]: { type: 'static', value: text ?? '' } };
    this.markMailChanged();
  }

  get mailUnset(): number { return unsetCount(this.mailVariables, this.mailData); }
  get mailEmptyStatic(): number { return emptyStaticCount(this.mailVariables, this.mailData); }
  /** Variables that are ready to send: chosen, and a Static value only once it has text. */
  get mailSetCount(): number { return this.mailVariables.length - this.mailUnset - this.mailEmptyStatic; }

  private get mailPrint(): string { return mailFingerprint(this.mailTemplateId, this.mailVariables, this.mailData); }

  get mailDirty(): boolean { return this.mailLoaded && this.mailPrint !== this.mailSavedPrint; }

  /** Untouched since arrival, yet saving would change what is stored: the stored map has drifted. */
  get mailOutOfDate(): boolean {
    return this.mailDirty && this.mailLoadPrint !== this.mailSavedPrint && this.mailPrint === this.mailLoadPrint;
  }

  /**
   * Show what stops Save while editing, and also for a saved choice that is incomplete
   * (say the template gained a variable since), so it is not left looking finished.
   */
  get mailShowBlocker(): boolean { return !!this.mailBlocker && (this.mailDirty || !!this.mailTemplate); }

  /** What still stops Save, in words; '' when nothing does. */
  get mailBlocker(): string {
    if (this.isNew || !this.workshopId) return this.blockedReason;
    if (!this.mailTemplateId) return '';
    if (!this.mailTemplate) return 'Choose another template, or remove it.';
    if (!this.mailTemplate.variablesRecorded) return "This template's variables were not recorded";
    const reserved = reservedVariables(this.mailVariables);
    if (reserved.length) {
      return `${reserved.map(v => this.mailToken(v)).join(', ')} cannot be stored: names that begin and end with __ are reserved. Rename ${reserved.length === 1 ? 'it' : 'them'} in the template`;
    }
    const n = this.mailUnset;
    if (n) return `Choose a value for ${n} ${n === 1 ? 'variable' : 'variables'}`;
    const s = this.mailEmptyStatic;
    if (s) return `Type the text for ${s} static ${s === 1 ? 'value' : 'values'}`;
    return '';
  }

  get mailCanSave(): boolean { return this.mailDirty && !this.mailSaving && !this.mailBlocker; }

  private markMailChanged(): void {
    this.mailJustSaved = false;
    this.mailSaveError = '';
  }

  async saveMailTemplate(): Promise<void> {
    if (!this.mailCanSave || !this.workshopId) return;
    const workshopId = this.workshopId;
    const templateId = this.mailTemplateId;
    const variables = [...this.mailVariables];
    const emailData = buildEmailData(variables, this.mailData);
    this.mailSaving = true;
    this.mailSaveError = '';
    try {
      // mergeFields: `mail` is replaced whole, so variables the template no longer has drop
      // out, and Dashboard Access in the same document is left exactly as it is.
      await setDoc(
        doc(this.firestore, WORKSHOP_SETTINGS_COLLECTION, workshopId),
        { workshopid: workshopId, mail: templateId ? { templateid: templateId, emailData } : deleteField() },
        { mergeFields: ['workshopid', 'mail'] },
      );
      this.zone.run(() => {
        this.mailSavedPrint = this.mailLoadPrint = mailFingerprint(templateId, variables, emailData);
        this.mailJustSaved = true;
        if (this.mailSavedTimer) clearTimeout(this.mailSavedTimer);
        this.mailSavedTimer = setTimeout(() => { this.mailJustSaved = false; }, 4000);
        this.snackBar.open(templateId ? 'Email template saved' : 'Email template removed', 'Close', { duration: 2000, panelClass: 'sx-snack' });
      });
    } catch (err) {
      console.error('Error saving the email template:', err);
      this.zone.run(() => { this.mailSaveError = 'Could not save the email template. Please try again.'; });
    } finally {
      this.zone.run(() => { this.mailSaving = false; });
    }
  }
}
