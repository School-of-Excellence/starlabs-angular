import { Component, Input, OnInit, OnDestroy, AfterViewInit, HostListener, NgZone, ElementRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { FormBuilder, FormGroup, FormArray, FormControl, AbstractControl, Validators, ReactiveFormsModule, FormsModule } from '@angular/forms';
import { Firestore, doc, getDoc, updateDoc, collection, collectionSnapshots, getDocs, query, where, orderBy, Timestamp } from '@angular/fire/firestore';
import { Storage, ref, uploadBytes, getDownloadURL } from '@angular/fire/storage';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatTimepickerModule } from '@angular/material/timepicker';
import { DateAdapter } from '@angular/material/core';
import { CdkDragDrop, DragDropModule } from '@angular/cdk/drag-drop';
import { NgxEditorModule, Editor, Toolbar } from 'ngx-editor';
import { WC2_TOOLBAR_FULL, resetToParagraph, focusedEditor } from '../wc2-editor';
import { FIELD_HINTS } from '../wc2-help';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { EnrollmentDateAdapter, WC2_MONTHS as MONTHS } from '../wc2-date-adapter';
import { UpdateDeliveryComponent } from '../../../Product Designer/delivery-set/update-delivery/update-delivery.component';
import { QuizComponent } from '../../quiz/quiz.component';
import { UploadEpisodeDialogComponent } from '../../../content/episodes-dashboard/upload-episode-dialog/upload-episode-dialog.component';
import { MailTemplateOption, MAIL_TEMPLATES_COLLECTION, templateFromDoc, reservedVariables } from '../settings/mail-template-map';

type SaveState = 'idle' | 'dirty' | 'saving' | 'blocked' | 'saved' | 'error';

/** An approved WATI template a zoom call popup can send: its name, category and variables, in order. */
export interface WatiTemplateOption { name: string; category: string; params: string[]; }

interface ConfirmDialog {
  title: string;
  body: string;
  bodyStrong?: string;
  bodyTail?: string;
  confirmLabel: string;
  cancelLabel: string;
  danger: boolean;
  resolve: (ok: boolean) => void;
}

/**
 * Workshop Configuration v2 — Challenges tab.
 *
 * Reads/writes the SAME `workshopconfiguration/{id}.challenges` array as the legacy editor.
 * Form groups (set + activity), patch, save, type-change clearing, evolution-mapping rules,
 * drag reorder and the Workshop-Active freeze are ported from the legacy component; only the
 * chrome and UX follow the approved mockups (challenges-page-ui.html, challenges-activity-types.html).
 */
@Component({
  selector: 'app-workshop-challengesv2',
  imports: [CommonModule, ReactiveFormsModule, FormsModule, DragDropModule, MatDatepickerModule, MatTimepickerModule, MatSnackBarModule, NgxEditorModule],
  providers: [{ provide: DateAdapter, useClass: EnrollmentDateAdapter }],
  templateUrl: './workshop-challengesv2.component.html',
  styleUrl: './workshop-challengesv2.component.css'
})
export class WorkshopChallengesv2Component implements OnInit, AfterViewInit, OnDestroy {
  /** One-line hint under a field, keyed by its stored name (never displayed). */
  h(key: string): string { return FIELD_HINTS[key] || ''; }

  @Input() workshopId: string | null = null;
  @Input() iconData: any[] = [];
  @Input() thumbnailData: any[] = [];
  @Input() documentsize = '';
  @Input() docPercent = 0;

  private _data: any = null;
  @Input() set workshopData(v: any) {
    this._data = v;
    if (v && !this.hasInitializedForm) {
      this.patchChallengeData(v);
      this.lastSavedChallenges = Array.isArray(v.challenges) ? v.challenges : [];
      this.hasInitializedForm = true;
      setTimeout(() => this.onScroll());
    }
  }
  get workshopData(): any { return this._data; }
  private _isNew = false;
  /** No document yet: the empty curriculum is the form; the first save creates the document. */
  @Input() set isNew(v: boolean) {
    this._isNew = !!v;
    if (this._isNew && !this.hasInitializedForm) { this.hasInitializedForm = true; this.lastSavedChallenges = []; }
  }
  get isNew(): boolean { return this._isNew; }

  // ───────────────────────── form ─────────────────────────
  challengesPageForm!: FormGroup;
  hasInitializedForm = false;
  private isSaving = false;
  private lastSavedChallenges: any[] = [];
  saving = false;
  saveError = false;
  justSaved = false;
  private savedTimer: any = null;

  // ───────────────────────── reference data (as legacy) ─────────────────────────
  videocontent: any[] = [];
  audiocontent: any[] = [];
  deliveryforms: any[] = [];
  videoAsk: any[] = [];
  quiz: any[] = [];
  refTitleMap: Record<string, string> = {};
  workshopCategoriesMap: Record<string, string> = {};
  private iconNameByUrl: Record<string, string> = {};

  readonly challengetype = ['video', 'audio', 'form', 'videoask', 'quiz', 'assignment', 'resource', 'offer', 'note', 'evolutionmapping'];
  readonly typeLabels: Record<string, string> = {
    video: 'Video', audio: 'Audio', form: 'Form', videoask: 'VideoAsk', quiz: 'Quiz', assignment: 'Assignment',
    resource: 'Resource', offer: 'Offer', note: 'Note', evolutionmapping: 'Evolution mapping', zoomcall: 'Zoom call'
  };
  readonly uploadTypes = ['pdf', 'doc', 'image', 'video', 'audio', 'any'];

  // evolution mapping trackers (as legacy)
  evolutionMappingCount = 0;
  selectedEvolutionTypes: { [key: string]: string } = {};
  evolutionMappingActivities: string[] = [];

  // zoom call / video popup, offer "Enable send message": the approved WATI templates, loaded once when one needs them
  watiTemplates: WatiTemplateOption[] = [];
  watiLoad: 'idle' | 'loading' | 'done' | 'error' = 'idle';
  /** Per owner (ownerKey: a set or an activity): the last value typed for each WATI variable, kept while the editor is open. */
  private watiValueMemory: Record<string, Record<string, string>> = {};
  // …and the active, Postmark-approved email templates (`email templates`), the same list as Settings → Mail template
  emailTemplates: MailTemplateOption[] = [];
  emailLoad: 'idle' | 'loading' | 'done' | 'error' = 'idle';
  /** Per owner (ownerKey): the last value typed for each email variable, kept while the editor is open. */
  private emailValueMemory: Record<string, Record<string, string>> = {};
  /**
   * Test ids of the shared WhatsApp / email blocks (#msgChannels), per owner. Whole literals: the e2e hook
   * scanner reads literal strings only. The popup keeps the ids it had before the blocks were shared.
   */
  readonly channelTestIds = {
    video: {
      watiTemplate: 'wc1-video-popup-watitemplate', watiRetry: 'wc1-video-popup-wati-retry', watiPick: 'wc1-video-popup-wati-pick',
      watiClear: 'wc1-video-popup-wati-clear', watiValue: 'wc1-video-popup-wati-value', watiRemove: 'wc1-video-popup-wati-remove',
      emailTemplate: 'wc1-video-popup-emailtemplate', emailRetry: 'wc1-video-popup-email-retry', emailPick: 'wc1-video-popup-email-pick',
      emailClear: 'wc1-video-popup-email-clear', emailValue: 'wc1-video-popup-email-value', emailRemove: 'wc1-video-popup-email-remove',
    },
    popup: {
      watiTemplate: 'wc1-popup-watitemplate', watiRetry: 'wc1-popup-wati-retry', watiPick: 'wc1-popup-wati-pick',
      watiClear: 'wc1-popup-wati-clear', watiValue: 'wc1-popup-wati-value', watiRemove: 'wc1-popup-wati-remove',
      emailTemplate: 'wc1-popup-emailtemplate', emailRetry: 'wc1-popup-email-retry', emailPick: 'wc1-popup-email-pick',
      emailClear: 'wc1-popup-email-clear', emailValue: 'wc1-popup-email-value', emailRemove: 'wc1-popup-email-remove',
    },
    offer: {
      watiTemplate: 'wc1-offer-watitemplate', watiRetry: 'wc1-offer-wati-retry', watiPick: 'wc1-offer-wati-pick',
      watiClear: 'wc1-offer-wati-clear', watiValue: 'wc1-offer-wati-value', watiRemove: 'wc1-offer-wati-remove',
      emailTemplate: 'wc1-offer-emailtemplate', emailRetry: 'wc1-offer-email-retry', emailPick: 'wc1-offer-email-pick',
      emailClear: 'wc1-offer-email-clear', emailValue: 'wc1-offer-email-value', emailRemove: 'wc1-offer-email-remove',
    },
  };

  // rich text (keyed by activity challengeid so reorder/insert never re-indexes)
  editors: { [key: string]: Editor } = {};
  toolbarFull: Toolbar = WC2_TOOLBAR_FULL;

  // ───────────────────────── UI state ─────────────────────────
  openSets = new Set<string>();
  openActs = new Set<string>();
  activeSetId = '';
  openPopover: string | null = null;
  popSearch = '';
  confirmDialog: ConfirmDialog | null = null;

  private destroy$ = new Subject<void>();

  constructor(
    private fb: FormBuilder,
    private firestore: Firestore,
    private storage: Storage,
    private dialog: MatDialog,
    private snackBar: MatSnackBar,
    private router: Router,
    private zone: NgZone,
    private host: ElementRef<HTMLElement>,
  ) {
    this.challengesPageForm = this.fb.group({ challenges: this.fb.array([]) });
  }

  // ═══════════════════════════ lifecycle ═══════════════════════════
  ngOnInit(): void {
    this.loadContent();
    this.getForms();
    this.getVideoAsk();
    this.getQuiz();
    this.getWorkshopCategories();
    this.challengesPageForm.valueChanges.pipe(takeUntil(this.destroy$)).subscribe(() => {
      if (this.justSaved && this.challengesPageForm.dirty) this.justSaved = false;
      if (this.saveError && this.challengesPageForm.dirty) this.saveError = false;
    });
  }

  /** Toolbar 'Normal' button: turn the current block back into a paragraph. */
  toNormal(): void { resetToParagraph(focusedEditor(this.editors)); }

  ngOnDestroy(): void {
    this.scrollEl?.removeEventListener('scroll', this.onScroll);
    this.destroy$.next();
    this.destroy$.complete();
    Object.values(this.editors).forEach(e => e?.destroy());
    if (this.savedTimer) clearTimeout(this.savedTimer);
    if (this.jumpTimer) clearTimeout(this.jumpTimer);
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (!this.openPopover) return;
    if (!(event.target as HTMLElement).closest('[data-pop]')) this.closePopover();
  }
  @HostListener('document:keydown.escape')
  onEscape(): void { this.closePopover(); }

  // scroll spy on the shell's scroll container (mat-drawer-content)
  private scrollEl: HTMLElement | Window | null = null;
  private scrollTicking = false;
  /** Set while a Curriculum click is scrolling, so the scroll-spy does not fight the choice. */
  private jumpingTo = '';
  private jumpTimer: any = null;
  private readonly onScroll = () => {
    if (this.scrollTicking || this.host.nativeElement.hidden) return;
    this.scrollTicking = true;
    requestAnimationFrame(() => {
      this.scrollTicking = false;
      const containerTop = this.scrollEl instanceof HTMLElement ? this.scrollEl.getBoundingClientRect().top : 0;
      const threshold = containerTop + 72;
      let current = '';
      for (const set of this.challengesArray.controls) {
        const id = set.get('challengeid')?.value;
        const el = document.getElementById('set-' + id);
        if (el && el.getBoundingClientRect().top <= threshold) current = id;
        if (!current) current = id;
      }
      // A smooth scroll started by a Curriculum click fires this handler all the way
      // down. Recomputing from mid-flight positions would drag the highlight back off
      // the set the operator just picked, so leave it alone until the scroll settles.
      if (this.jumpingTo) return;
      if (current !== this.activeSetId) this.zone.run(() => { this.activeSetId = current; });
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

  // ═══════════════════════════ reference data (ported) ═══════════════════════════
  private loadContent(): void {
    getDocs(collection(this.firestore, 'episodes')).then(snap => {
      this.videocontent = snap.docs.map(e => {
        const element: any = e.data();
        element['ref'] = e.ref;
        this.refTitleMap[element['ref'].path] = element['title'];
        return element;
      });
    });
    getDocs(collection(this.firestore, 'solar voice audios')).then(snap => {
      this.audiocontent = snap.docs.map(e => {
        const element: any = e.data();
        element['ref'] = e.ref;
        this.refTitleMap[element['ref'].path] = element['name'];
        return element;
      });
    });
  }
  getForms(): void {
    const deliveryforms = query(collection(this.firestore, 'delivery forms'), where('formfor', '==', 'workshop'), orderBy('formname'));
    getDocs(deliveryforms).then(snap => {
      this.deliveryforms = snap.docs.map(e => {
        const element: any = e.data();
        element['ref'] = e.ref;
        this.refTitleMap[element['ref'].path] = element['formname'];
        return element;
      });
    });
  }
  getVideoAsk(): void {
    collectionSnapshots(collection(this.firestore, 'arenavideoask')).pipe(takeUntil(this.destroy$)).subscribe(snap => {
      this.videoAsk = snap.map(e => {
        const element: any = e.data();
        element['ref'] = e.ref;
        this.refTitleMap[element['ref'].path] = element['title'];
        return element;
      }).filter(e => e['title'] !== undefined);
    });
  }
  getQuiz(): void {
    collectionSnapshots(collection(this.firestore, 'quiz')).pipe(takeUntil(this.destroy$)).subscribe(snap => {
      this.quiz = snap.map(e => {
        const element: any = e.data();
        element['ref'] = e.ref;
        this.refTitleMap[element['ref'].path] = element['question'];
        return element;
      });
    });
  }
  async getWorkshopCategories(): Promise<void> {
    if (!this.workshopId) return;
    try {
      const q = query(collection(this.firestore, 'workshopcategory'), where('workshopid', '==', this.workshopId));
      const snap = await getDocs(q);
      this.workshopCategoriesMap = snap.docs.reduce((acc: any, d) => { acc[d.id] = (d.data() as any).name; return acc; }, {});
    } catch (error) {
      console.error('Error fetching categories:', error);
    }
  }
  /** Saved "Selected Categories" (Settings → Access → Category based) — the only source, as legacy. */
  get uniqueWorkshopCategories(): string[] {
    const cats: string[] = this._data?.['categoriesforthisworkshop'] || [];
    return Array.from(new Set(cats));
  }
  catName(id: string): string { return this.workshopCategoriesMap[id] || id; }
  get isActive(): boolean { return !!this._data?.['active']; }

  // ═══════════════════════════ form model (ported) ═══════════════════════════
  get challengesArray(): FormArray { return this.challengesPageForm.get('challenges') as FormArray; }
  getChallengeArray(curriculumGroup: AbstractControl): FormArray { return curriculumGroup.get('challenges') as FormArray; }
  generateId(): string { return Math.random().toString(36).substring(2, 10) + Date.now().toString(36); }

  addCurriculum(): void {
    const curriculumGroup = this.fb.group({
      type: ['challenge', Validators.required],   // v2: segmented control has no empty state → new sets start as Activity
      challengeid: [this.generateId()],
      zoomlink: [''],
      status: [undefined],
      hidezoom: [null],
      completedzoomurl: [''],
      zoomvideoref: [null],
      headicon: [''],
      heading: [''],
      subheading: [''],
      workshopcategory: [[]],
      facilitator: [[]],
      facilitatoronly: [null],
      description: [''],
      duedate: [''],
      duetime: [''],
      startdate: [''],
      starttime: [''],
      startlivecall: [''],
      showpopup: [false],
      showpopupat: [null],
      popup: this.popupGroup(),
      challenges: this.fb.array([])
    });
    this.challengesArray.push(curriculumGroup);
    curriculumGroup.markAsDirty();   // bubbles to the array/form and names the new set in the save bar
    const id = curriculumGroup.get('challengeid')?.value;
    this.openSets.add(id);
    this.activeSetId = id;
    setTimeout(() => document.getElementById('set-' + id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  }

  private newActivityGroup(): FormGroup {
    return this.fb.group({
      challengeid: [this.generateId()],
      name: [''],
      description: [''],
      type: [''],
      startdate: [''],
      starttime: [''],
      contentref: [null],
      quizref: [[]],
      thumbnail: [''],
      assignmenttype: [''],
      reviewassignemnt: [null],
      previewvideo: [null],
      uploadedresource: [''],
      uploadedresourcetitle: [''],
      uploadedfilename: [''],
      submissionformat: [''],
      assignmenttopic: [''],
      rewardhead: [''],
      rewarddescription: [''],
      evolutionmappingtitle: [''],
      evolutionmappingdescription: [''],
      finalevolution: [null],
      finalevolutiontype: [''],
      rewardlink: [''],
      buttonname: [''],
      notehead: [''],
      notedescription: [''],
      notedescriptionrich: [''],
      assignmentdescriptionrich: [''],
      assignmentdescription: [''],
      uploadtype: [''],
      zoomlinkchallenge: [''],
      meetdate: [''],
      finalbeforeafter: [false],
      allowedit: [false],
      sendmessage: [false],
      offermessage: this.channelGroup(),
      showpopup: [false],
      showpopupat: [null],
      popup: this.popupGroup()
    });
  }

  addSubChallenge(curriculumGroup: AbstractControl, afterIndex?: number): void {
    const challengeArray = this.getChallengeArray(curriculumGroup);
    const insertIndex = (afterIndex === undefined || afterIndex === null) ? challengeArray.length : afterIndex + 1;
    const challengeGroup = this.newActivityGroup();
    if (insertIndex >= challengeArray.length) challengeArray.push(challengeGroup);
    else challengeArray.insert(insertIndex, challengeGroup);
    challengeArray.markAsDirty();
    this.rebuildActivityIds();
    const newId = challengeGroup.get('challengeid')?.value;
    this.openActs.add(newId);
    this.openSets.add(curriculumGroup.get('challengeid')?.value);
    this.closePopover();
    setTimeout(() => {
      const el = document.querySelector(`[data-activity-id="${newId}"]`) as HTMLElement | null;
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 100);
  }

  removeCurriculum(index: number): void {
    const set = this.challengesArray.at(index);
    const count = this.getChallengeArray(set).length;
    const isZoom = set.get('type')?.value === 'zoomcall';
    this.confirm({
      title: `Delete "${this.setTitle(set, index)}"?`,
      body: isZoom ? 'This Zoom call is removed from the curriculum when you save. Participants who already started it lose access.' : 'This set and its ',
      bodyStrong: isZoom ? undefined : (count === 1 ? '1 activity' : `${count} activities`),
      bodyTail: isZoom ? undefined : ' are removed from the curriculum when you save. Participants who already started it lose access.',
      confirmLabel: 'Delete set', cancelLabel: 'Keep', danger: true,
    }).then(ok => {
      if (!ok) return;
      this.getChallengeArray(set).controls.forEach(a => this.destroyEditors(a));
      this.openSets.delete(set.get('challengeid')?.value);
      this.challengesArray.removeAt(index);
      this.challengesArray.markAsDirty();
      this.rebuildActivityIds();
    });
  }

  removeSubChallenge(curriculumGroup: AbstractControl, index: number): void {
    const challengeArray = this.getChallengeArray(curriculumGroup);
    const act = challengeArray.at(index);
    this.confirm({
      title: `Delete "${act.get('name')?.value || 'Activity ' + (index + 1)}"?`,
      body: 'This activity is removed from the set when you save.',
      confirmLabel: 'Delete activity', cancelLabel: 'Keep', danger: true,
    }).then(ok => {
      if (!ok) return;
      this.destroyEditors(act);
      this.openActs.delete(act.get('challengeid')?.value);
      challengeArray.removeAt(index);
      challengeArray.markAsDirty();
      this.rebuildActivityIds();
    });
  }

  /** Recompute the evolution trackers from the form (legacy rebuildActivityIds + a count resync). */
  private rebuildActivityIds(): void {
    const newSelectedTypes: any = {};
    const newEvolutionMappingActivities: string[] = [];
    this.challengesArray.controls.forEach((curriculumGroup, challengeIndex) => {
      this.getChallengeArray(curriculumGroup).controls.forEach((subChallenge, activityIndex) => {
        const newActivityId = this.generateActivityId(challengeIndex, activityIndex);
        if (subChallenge.get('finalevolution')?.value) {
          newEvolutionMappingActivities.push(newActivityId);
          const evolutionType = subChallenge.get('finalevolutiontype')?.value;
          if (evolutionType) newSelectedTypes[newActivityId] = evolutionType;
        }
      });
    });
    this.selectedEvolutionTypes = newSelectedTypes;
    this.evolutionMappingActivities = newEvolutionMappingActivities;
    this.evolutionMappingCount = newEvolutionMappingActivities.length;
  }

  removeQuizFromSelection(subChallengeGroup: AbstractControl, index: number): void {
    const quizrefArray = [...(subChallengeGroup.get('quizref')?.value || [])];
    quizrefArray.splice(index, 1);
    subChallengeGroup.get('quizref')?.setValue(quizrefArray);
    subChallengeGroup.get('quizref')?.markAsDirty();
  }

  /** Legacy onTypeChange: nulls every type-specific field. */
  private onTypeChange(challengeGroup: AbstractControl): void {
    ['contentref', 'thumbnail', 'zoomlinkchallenge', 'meetdate', 'assignmenttype', 'reviewassignemnt', 'previewvideo',
      'uploadedresource', 'uploadedresourcetitle', 'uploadedfilename', 'rewardhead', 'rewarddescription',
      'evolutionmappingtitle', 'evolutionmappingdescription', 'finalevolution', 'finalevolutiontype', 'rewardlink',
      'notehead', 'notedescription', 'assignmenttopic', 'assignmentdescription', 'submissionformat', 'uploadtype']
      .forEach(k => challengeGroup.get(k)?.setValue(null));
    challengeGroup.get('quizref')?.setValue([]);
    challengeGroup.get('allowedit')?.setValue(false);   // boolean, so false rather than null
    challengeGroup.get('sendmessage')?.setValue(false);
    challengeGroup.get('buttonname')?.setValue('');   // always a string
    challengeGroup.get('showpopup')?.setValue(false);
    challengeGroup.get('showpopupat')?.setValue(null);
    this.clearMessages(challengeGroup);   // a FormGroup can't take null: emptied by hand
    this.rebuildActivityIds();   // keeps the evolution counter honest after a mapped VideoAsk changes type
  }

  private patchChallengeData(data: any): void {
    const challengesArray = this.challengesArray;
    Object.values(this.editors).forEach(e => e?.destroy());
    this.editors = {};
    challengesArray.clear();
    this.watiValueMemory = {};   // a reload / Discard starts from what is stored
    this.emailValueMemory = {};
    this.evolutionMappingCount = 0;
    this.selectedEvolutionTypes = {};
    this.evolutionMappingActivities = [];
    if (!data?.challenges) { this.challengesPageForm.markAsPristine(); return; }

    (data.challenges as any[]).forEach((challenge: any, challengeIndex: number) => {
      const curriculumGroup = this.fb.group({
        type: [challenge.type || ''],
        challengeid: [challenge['challengeid'] || this.generateId()],
        zoomlink: [challenge.zoomlink || ''],
        completedzoomurl: [challenge.completedzoomurl || ''],
        zoomvideoref: [challenge.zoomvideoref || null],
        status: [challenge.status || undefined],
        hidezoom: [challenge.hidezoom ?? false],
        startlivecall: [challenge.startlivecall || ''],
        headicon: [challenge.headicon || ''],
        heading: [challenge.heading || ''],
        subheading: [challenge.subheading || ''],
        workshopcategory: [challenge.workshopcategory || []],
        facilitator: [challenge.facilitator || []],
        facilitatoronly: [challenge.facilitatoronly ?? false],
        description: [challenge.description || ''],
        duedate: [this.convertTimestamp(challenge.duedate)],
        duetime: [this.convertTimestamp(challenge.duetime)],
        startdate: [this.convertTimestamp(challenge.startdate) || ''],
        starttime: [this.convertTimestamp(challenge.starttime) || ''],
        showpopup: [challenge.showpopup === true],
        showpopupat: [this.popupSeconds(challenge.showpopupat)],
        popup: this.popupGroup(challenge.popup),
        challenges: this.fb.array([]),
      });
      const subChallengeArray = curriculumGroup.get('challenges') as FormArray;
      (challenge.challenges || []).forEach((c: any, activityIndex: number) => {
        if (c.finalevolution) {
          const activityId = this.generateActivityId(challengeIndex, activityIndex);
          this.evolutionMappingCount++;
          this.evolutionMappingActivities.push(activityId);
          if (c.finalevolutiontype) this.selectedEvolutionTypes[activityId] = c.finalevolutiontype;
        }
        subChallengeArray.push(this.fb.group({
          name: [c.name || ''],
          challengeid: [c['challengeid'] || this.generateId()],
          description: [c.description || ''],
          type: [c.type || ''],
          contentref: [c.contentref || ''],
          quizref: [c.quizref || []],
          thumbnail: [c.thumbnail || ''],
          assignmenttype: [c.assignmenttype || ''],
          reviewassignemnt: [c.reviewassignemnt || null],
          previewvideo: [c.previewvideo || null],
          uploadedresource: [c.uploadedresource || ''],
          uploadedresourcetitle: [c.uploadedresourcetitle || ''],
          uploadedfilename: [c.uploadedfilename || ''],
          submissionformat: [c.submissionformat || ''],
          assignmenttopic: [c.assignmenttopic || ''],
          rewardhead: [c.rewardhead || ''],
          rewarddescription: [c.rewarddescription || ''],
          evolutionmappingtitle: [c.evolutionmappingtitle || ''],
          evolutionmappingdescription: [c.evolutionmappingdescription || ''],
          finalevolution: [c.finalevolution || null],
          finalevolutiontype: [c.finalevolutiontype || ''],
          rewardlink: [c.rewardlink || ''],
          buttonname: [c.buttonname || ''],
          notehead: [c.notehead || ''],
          notedescription: [c.notedescription || ''],
          notedescriptionrich: [c.notedescriptionrich || ''],
          assignmentdescriptionrich: [c.assignmentdescriptionrich || ''],
          assignmentdescription: [c.assignmentdescription || ''],
          uploadtype: [c.uploadtype || ''],
          zoomlinkchallenge: [c.zoomlinkchallenge || ''],
          meetdate: [this.convertTimestamp(c.meetdate) || ''],
          finalbeforeafter: [c.finalbeforeafter || false],
          allowedit: [c.allowedit === true],
          // offer "Enable send message"; `claimed` is the server's mark on the participant's copy, never a field here
          sendmessage: [c.sendmessage === true],
          offermessage: this.channelGroup(c.offermessage),
          // video popup: the zoom call popup's three keys
          showpopup: [c.showpopup === true],
          showpopupat: [this.popupSeconds(c.showpopupat)],
          popup: this.popupGroup(c.popup)
        }));
      });
      challengesArray.push(curriculumGroup);
    });
    if (!this.activeSetId || !challengesArray.controls.some(s => this.setId(s) === this.activeSetId)) {
      this.activeSetId = challengesArray.length ? this.setId(challengesArray.at(0)) : '';
    }
    // a popup or an offer message with a template: line its variables up with the template's (now, or once loaded)
    const owners = this.channelOwners();
    if (owners.some(o => this.channelOn(o) || this.chosenWati(o))) {
      if (this.watiLoad === 'done') this.syncAllWatiRows(); else this.ensureWatiTemplates();
    }
    if (owners.some(o => this.channelOn(o) || this.chosenEmail(o))) {
      if (this.emailLoad === 'done') this.syncAllEmailRows(); else this.ensureEmailTemplates();
    }
    this.challengesPageForm.markAsPristine();
    this.challengesPageForm.markAsUntouched();
  }

  private convertTimestamp(value: any): Date | null {
    if (!value) return null;
    if (value instanceof Timestamp) return value.toDate();
    if (typeof value === 'string' || typeof value === 'number') return new Date(value);
    if (typeof value?.toDate === 'function') return value.toDate();
    return value;
  }

  // ─────────── popup (showpopup / showpopupat / popup): a zoom call's recording, or a video activity ───────────
  /** The `popup` map as a form group: its texts, then the WhatsApp / email channel (channelControls). */
  private popupGroup(popup?: any): FormGroup {
    const p = popup && typeof popup === 'object' ? popup : {};
    return this.fb.group({
      title: [p.title ?? ''],
      description: [p.description ?? ''],
      buttonname: [p.buttonname ?? ''],
      link: [p.link ?? ''],
      ...this.channelControls(p),
    });
  }
  /** An offer activity's `offermessage` map as a form group: the WhatsApp / email channel only. */
  private channelGroup(message?: any): FormGroup {
    return this.fb.group(this.channelControls(message));
  }
  /**
   * The WhatsApp / email channel a `popup` and an offer's `offermessage` share: `watimessage` (WATI
   * slot → value) and `emailmessage` (email template variable → value) become editable rows.
   * `emailtemplate` is the `email templates` doc id.
   */
  private channelControls(message?: any): Record<string, any> {
    const p = message && typeof message === 'object' ? message : {};
    const map = (m: any) => m && typeof m === 'object' && !Array.isArray(m) ? m : {};
    const wm = map(p.watimessage);
    const em = map(p.emailmessage);
    return {
      watitemplate: [p.watitemplate ?? ''],
      watimessage: this.fb.array(Object.keys(wm).map(k => this.varRow(k, wm[k]))),
      emailtemplate: [p.emailtemplate ?? ''],
      emailmessage: this.fb.array(Object.keys(em).map(k => this.varRow(k, em[k]))),
    };
  }
  private varRow(key = '', value: any = ''): FormGroup {
    return this.fb.group({ key: [key], value: [value == null ? '' : String(value)] });
  }
  /** Seconds into the recording / video, or null when not a usable number. */
  private popupSeconds(v: any): number | null {
    const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
    return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null;
  }

  // ── the channel's owner: a zoom call set or a video activity (its `popup`), or an offer activity (its `offermessage`) ──
  /** The owner's channel group. Every activity form has both groups, so its type decides; a set has only `popup`. */
  private channel(owner: AbstractControl): AbstractControl | null {
    return owner.get(owner.get('type')?.value === 'video' ? 'popup' : 'offermessage') ?? owner.get('popup');
  }
  /** Popover and remembered-values key: a set's challengeid; an activity's is prefixed so the two never share. */
  ownerKey(owner: AbstractControl): string {
    return owner.get('offermessage') ? 'act:' + this.actId(owner) : this.setId(owner);
  }
  /** The chosen WATI template's name, or ''. */
  chosenWati(owner: AbstractControl): string { return String(this.channel(owner)?.get('watitemplate')?.value ?? ''); }
  /** The chosen email template's doc id, or ''. */
  chosenEmail(owner: AbstractControl): string { return String(this.channel(owner)?.get('emailtemplate')?.value ?? ''); }
  watiRows(owner: AbstractControl): FormArray { return (this.channel(owner)?.get('watimessage') ?? null) as FormArray; }
  emailRows(owner: AbstractControl): FormArray { return (this.channel(owner)?.get('emailmessage') ?? null) as FormArray; }
  /** For [formControl] in the shared blocks (formControlName can't reach the form from #msgChannels). */
  ctl(c: AbstractControl | null): FormControl { return c as FormControl; }
  /** Show popup (set or video) or Enable send message (offer) is on. */
  private channelOn(owner: AbstractControl): boolean {
    return owner.get('showpopup')?.value === true || owner.get('sendmessage')?.value === true;
  }
  /** Every owner: all sets, and the video and offer activities in them. */
  private channelOwners(): AbstractControl[] {
    const out: AbstractControl[] = [];
    this.challengesArray.controls.forEach(set => {
      out.push(set);
      this.getChallengeArray(set)?.controls.forEach(a => { if (['video', 'offer'].includes(a.get('type')?.value)) out.push(a); });
    });
    return out;
  }

  /** Show popup toggle; turning it on loads the templates for the pickers. */
  togglePopup(owner: AbstractControl): void {
    this.toggleBool(owner.get('showpopup'));
    if (owner.get('showpopup')?.value === true) { this.ensureWatiTemplates(); this.ensureEmailTemplates(); }
  }
  /** An offer's "Enable send message" toggle; turning it on loads the templates for the pickers, as Show popup does. */
  toggleSendMessage(act: AbstractControl): void {
    this.toggleBool(act.get('sendmessage'));
    if (act.get('sendmessage')?.value === true) { this.ensureWatiTemplates(); this.ensureEmailTemplates(); }
  }
  /** Type change: empties the activity's `popup` and `offermessage` and forgets the values typed for them. */
  private clearMessages(act: AbstractControl): void {
    ['title', 'description', 'buttonname', 'link'].forEach(k => act.get('popup')?.get(k)?.setValue(''));
    [act.get('popup'), act.get('offermessage')].forEach(m => {
      m?.get('watitemplate')?.setValue('');
      m?.get('emailtemplate')?.setValue('');
      (m?.get('watimessage') as FormArray)?.clear();
      (m?.get('emailmessage') as FormArray)?.clear();
    });
    delete this.watiValueMemory[this.ownerKey(act)];
    delete this.emailValueMemory[this.ownerKey(act)];
  }

  /**
   * Loads the approved templates once — from the same WATI account, with the same key, as the
   * `claimWorkshopCallPopup` function that sends them (`classify/eventwati`). A failed load is tried
   * again the next time the picker opens. The key is used for the request only: never kept or logged.
   */
  ensureWatiTemplates(): void {
    if (this.watiLoad === 'loading' || this.watiLoad === 'done') return;
    this.watiLoad = 'loading';
    this.fetchWatiTemplates()
      .then(raw => {
        this.watiTemplates = WorkshopChallengesv2Component.approvedWatiTemplates(raw);
        this.watiLoad = 'done';
        this.syncAllWatiRows();
      })
      .catch(e => {
        console.error('WATI templates could not be loaded:', e?.message || e);
        this.watiLoad = 'error';
      });
  }

  private async fetchWatiTemplates(): Promise<any[]> {
    const snap = await getDoc(doc(this.firestore, 'classify', 'eventwati'));
    const data: any = snap.data() || {};
    const apikey = String(data['apikey'] ?? '').trim();
    const serverid = String(data['serverid'] ?? '').trim();
    if (!apikey || !serverid) throw new Error('classify/eventwati has no apikey/serverid');
    const url = `https://live-mt-server.wati.io/${encodeURIComponent(serverid)}/api/v1/getMessageTemplates`;
    return WorkshopChallengesv2Component.watiTemplatePages(url, apikey);
  }

  /** Every page of WATI's template list (200 a page, at most 25 pages). */
  static async watiTemplatePages(url: string, apikey: string, get: typeof fetch = (input, init) => fetch(input, init)): Promise<any[]> {
    const pageSize = 200;
    const all: any[] = [];
    let firstOfLastPage: any;
    for (let page = 1; page <= 25; page++) {
      const res = await get(`${url}?pageSize=${pageSize}&pageNumber=${page}`, { headers: { Authorization: `Bearer ${apikey}`, accept: '*/*' } });
      if (!res.ok) throw new Error(`WATI getMessageTemplates answered ${res.status}`);
      const body: any = await res.json();
      const items: any[] = Array.isArray(body?.messageTemplates) ? body.messageTemplates : [];
      const first = items[0]?.id ?? items[0]?.elementName;
      if (page > 1 && first !== undefined && first === firstOfLastPage) break;   // paging ignored: same page again
      firstOfLastPage = first;
      all.push(...items);
      const total = Number(body?.link?.total);
      if (items.length < pageSize || (Number.isFinite(total) && total > 0 && all.length >= total)) break;
    }
    return all;
  }

  /** WATI's template list → the approved ones, one per name (the newest), newest first. */
  static approvedWatiTemplates(raw: any[]): WatiTemplateOption[] {
    const time = (v: any): number => typeof v === 'number' ? v : (Date.parse(String(v ?? '')) || 0);
    const newest = new Map<string, { option: WatiTemplateOption; at: number }>();
    for (const t of Array.isArray(raw) ? raw : []) {
      const name = String(t?.elementName ?? '').trim();
      if (!name || String(t?.status ?? '').toLowerCase() !== 'approved') continue;
      const at = time(t?.lastModified);
      const seen = newest.get(name);
      if (seen && seen.at >= at) continue;
      newest.set(name, { option: { name, category: String(t?.category ?? ''), params: WorkshopChallengesv2Component.watiTemplateParams(t) }, at });
    }
    return [...newest.values()].sort((a, b) => b.at - a.at).map(x => x.option);
  }

  /**
   * A template's variables, in the order they appear: `{{…}}` in the header, the body and the
   * buttons, then any other name in WATI's `customParams`.
   */
  static watiTemplateParams(t: any): string[] {
    const out: string[] = [];
    const add = (n: any) => { const k = String(n ?? '').trim(); if (k && !out.includes(k)) out.push(k); };
    const scan = (text: any) => {
      const re = /\{\{\s*(\w+)\s*\}\}/g;
      const s = typeof text === 'string' ? text : (text == null ? '' : JSON.stringify(text));
      let m: RegExpExecArray | null;
      while ((m = re.exec(s)) !== null) add(m[1]);
    };
    scan(t?.header?.headerOriginal ?? t?.header?.text);
    scan(t?.bodyOriginal ?? t?.body);
    scan(t?.buttons);
    (Array.isArray(t?.customParams) ? t.customParams : []).forEach((p: any) => add(p?.paramName));
    return out;
  }

  watiTemplateOf(owner: AbstractControl): WatiTemplateOption | undefined {
    const name = this.chosenWati(owner);
    return name ? this.watiTemplates.find(t => t.name === name) : undefined;
  }
  /** The saved template is not among the approved ones (renamed, deleted, not approved yet). */
  watiTemplateMissing(owner: AbstractControl): boolean {
    return this.watiLoad === 'done' && !!this.chosenWati(owner) && !this.watiTemplateOf(owner);
  }
  /** Show popup is on but "Popup at" is empty or negative: the app would never show it. */
  popupAtMissing(set: AbstractControl): boolean {
    return set.get('showpopup')?.value === true && this.popupSeconds(set.get('showpopupat')?.value) === null;
  }
  /**
   * Why this popup (a zoom call set's or a video activity's) would not work, or '' — only while Show
   * popup is on: no "Popup at" second, or its WhatsApp / email would not send (channelProblem).
   */
  popupProblem(owner: AbstractControl): string {
    // the section is hidden for every other type, and the function ignores them
    if (!['zoomcall', 'video'].includes(owner.get('type')?.value) || owner.get('showpopup')?.value !== true) return '';
    if (this.popupAtMissing(owner)) return '"Popup at" is empty';
    return this.channelProblem(owner);
  }
  /**
   * Why the owner's WhatsApp / email would not send, or '': a variable of a chosen template with no
   * value (WATI rejects the send; the email is filled the same way). An email template whose variable
   * list was never recorded can't be filled, and a variable named `__x__` can't be stored in Firestore.
   * Not judged while the templates are not loaded.
   */
  private channelProblem(owner: AbstractControl): string {
    const t = this.watiTemplateOf(owner);
    const waBlank = t ? this.blankVar(this.watiRows(owner), t.params) : '';
    if (waBlank) return `WATI variable "${waBlank}" has no value`;
    const e = this.emailTemplateOf(owner);
    if (!e) return '';
    if (!e.variablesRecorded) return 'Email template\'s variables were not recorded';
    const reserved = reservedVariables(e.variables)[0];
    if (reserved) return `Email variable "${reserved}" can't be stored (names that begin and end with __ are reserved)`;
    const emBlank = this.blankVar(this.emailRows(owner), e.variables);
    return emBlank ? `Email variable "${emBlank}" has no value` : '';
  }
  /** An offer with "Enable send message" on and no template on either channel: it would send nothing. */
  noTemplateChosen(owner: AbstractControl): boolean {
    return owner.get('type')?.value === 'offer' && owner.get('sendmessage')?.value === true
      && !this.chosenWati(owner).trim() && !this.chosenEmail(owner).trim();
  }
  /**
   * Why this offer's message would not send, or '' — only while "Enable send message" is on: no
   * template on either channel (checked on the stored names, so also while the lists can't load),
   * or the popup's variable checks.
   */
  offerMessageProblem(act: AbstractControl): string {
    if (act.get('type')?.value !== 'offer' || act.get('sendmessage')?.value !== true) return '';
    if (this.noTemplateChosen(act)) return 'No WATI or email template chosen';
    return this.channelProblem(act);
  }
  /** What flags the activity (header dot): a video's popup problem or an offer's message problem, or ''. */
  activityProblem(act: AbstractControl): string { return this.popupProblem(act) || this.offerMessageProblem(act); }
  /** The set's first activity with a problem, as "activity 2 popup: …", or ''. A zoom call set shows no activities. */
  private activityProblemIn(set: AbstractControl): string {
    if (set.get('type')?.value === 'zoomcall') return '';
    const acts = this.getChallengeArray(set)?.controls ?? [];
    for (let j = 0; j < acts.length; j++) {
      const problem = this.activityProblem(acts[j]);
      if (problem) return `activity ${j + 1} ${acts[j].get('type')?.value === 'video' ? 'popup' : 'message'}: ${problem}`;
    }
    return '';
  }
  /** What flags the set (rail + header dot): its popup's problem, else its first activity's, or ''. */
  setProblem(set: AbstractControl): string {
    const p = this.popupProblem(set);
    if (p) return 'Popup: ' + p;
    const a = this.activityProblemIn(set);
    return a && a[0].toUpperCase() + a.slice(1);
  }
  /** The first of [names] with no value in [rows], or ''. */
  private blankVar(rows: FormArray | null, names: string[]): string {
    const value = new Map<string, string>();
    rows?.controls.forEach(r => value.set(String(r.get('key')?.value ?? '').trim(), String(r.get('value')?.value ?? '')));
    return names.find(p => !(value.get(p) ?? '').trim()) ?? '';
  }
  /** The first set whose popup (or one of whose activities' popup / message) would not work, for the save bar. */
  get popupBlockedReason(): string {
    const sets = this.challengesArray.controls;
    for (let i = 0; i < sets.length; i++) {
      const p = this.popupProblem(sets[i]);
      if (p) return `Set ${i + 1} popup: ${p}`;
      const a = this.activityProblemIn(sets[i]);
      if (a) return `Set ${i + 1} ${a}`;
    }
    return '';
  }
  /** A saved variable the chosen template does not have. */
  isOtherWatiVar(owner: AbstractControl, key: string): boolean {
    const t = this.watiTemplateOf(owner);
    return !!t && !t.params.includes(key);
  }
  get filteredWatiTemplates(): WatiTemplateOption[] { return this.filtered(this.watiTemplates, t => `${t.name} ${t.category}`); }
  watiCategory(c: string): string { return c ? c.charAt(0).toUpperCase() + c.slice(1).toLowerCase() : ''; }

  openWatiPicker(owner: AbstractControl): void {
    this.togglePopover('wati:' + this.ownerKey(owner));
    if (this.openPopover) this.ensureWatiTemplates();
  }
  retryWatiTemplates(): void {
    if (this.watiLoad === 'error') this.watiLoad = 'idle';
    this.ensureWatiTemplates();
  }
  /** A row of the picker: picks [t], or unticks it when it is the one already picked. */
  toggleWatiTemplate(owner: AbstractControl, t: WatiTemplateOption): void {
    this.pickWatiTemplate(owner, t.name === this.chosenWati(owner) ? null : t);
  }
  /** Picks [t] (or clears it): the rows become exactly its variables, keeping values already typed. */
  pickWatiTemplate(owner: AbstractControl, t: WatiTemplateOption | null): void {
    const c = this.channel(owner)?.get('watitemplate');
    c?.setValue(t ? t.name : '');
    c?.markAsDirty();
    this.syncWatiRows(owner, t ? t.params : [], false);
    this.watiRows(owner)?.markAsDirty();
    this.closePopover();
  }

  /** After the templates load (or a re-patch): each popup's / offer's rows follow its template; nothing is marked edited. */
  private syncAllWatiRows(): void {
    this.channelOwners().forEach(owner => {
      const t = this.watiTemplateOf(owner);
      if (t) this.syncWatiRows(owner, t.params, true);
    });
  }

  private syncWatiRows(owner: AbstractControl, params: string[], keepOthers: boolean): void {
    this.syncVarRows(this.watiRows(owner), params, keepOthers, this.watiValueMemory[this.ownerKey(owner)] ??= Object.create(null));
  }

  /**
   * The rows become [params], in order, with the values already typed for those names. Rows for
   * other names stay at the end (shown as not in the template) only when [keepOthers].
   */
  private syncVarRows(rows: FormArray | null, params: string[], keepOthers: boolean, memory: Record<string, string>): void {
    if (!rows) return;
    const current = rows.controls.map(r => ({ key: String(r.get('key')?.value ?? '').trim(), value: String(r.get('value')?.value ?? '') }));
    const typed = new Map<string, string>();
    current.forEach(r => { if (r.key && !typed.has(r.key)) typed.set(r.key, r.value); });
    // Values typed for this set stay remembered across template picks: unticking a template and
    // picking it (or another with the same variable) again brings them back. Only for a pick
    // (!keepOthers) — a load or Discard shows exactly what is stored.
    typed.forEach((v, k) => { if (v.trim() !== '') memory[k] = v; });
    const next = params.map(p => ({ key: p, value: typed.get(p) || (keepOthers ? '' : memory[p] || '') }));
    if (keepOthers) {
      current.forEach(r => { if (r.key && !next.some(n => n.key === r.key)) next.push(r); });
    }
    const same = next.length === current.length && next.every((n, i) => n.key === current[i].key && n.value === current[i].value);
    if (same) return;
    rows.clear();
    next.forEach(n => rows.push(this.varRow(n.key, n.value)));
  }

  removeWatiRow(owner: AbstractControl, k: number): void {
    const rows = this.watiRows(owner);
    rows.removeAt(k);
    rows.markAsDirty();
  }

  // ── the popup's email: an active, Postmark-approved `email templates` doc, filled like WhatsApp ──
  /**
   * Loads the templates once: the active ones Postmark approved, by name — the list Settings → Mail
   * template offers. `claimWorkshopCallPopup` sends only such a template. A failed load is tried again
   * the next time the picker opens.
   */
  ensureEmailTemplates(): void {
    if (this.emailLoad === 'loading' || this.emailLoad === 'done') return;
    this.emailLoad = 'loading';
    this.fetchEmailTemplates()
      .then(list => {
        this.emailTemplates = list;
        this.emailLoad = 'done';
        this.syncAllEmailRows();
      })
      .catch(e => {
        console.error('Email templates could not be loaded:', e?.message || e);
        this.emailLoad = 'error';
      });
  }

  private async fetchEmailTemplates(): Promise<MailTemplateOption[]> {
    const snap = await getDocs(query(collection(this.firestore, MAIL_TEMPLATES_COLLECTION), where('active', '==', true)));
    return WorkshopChallengesv2Component.approvedEmailTemplates(snap.docs.map(d => ({ id: d.id, data: d.data() })));
  }

  /**
   * `email templates` docs → the ones that can be sent as they stand, by name: active and Postmark-approved
   * (as Settings → Mail template lists them) AND not edited since — `templatevalidated` true, `templatestatus`
   * not 'rejected', the StarLabs email composer's rule. `claimWorkshopCallPopup` checks the same.
   */
  static approvedEmailTemplates(docs: { id: string; data: any }[]): MailTemplateOption[] {
    return (Array.isArray(docs) ? docs : [])
      .filter(d => d?.data?.templatevalidated === true && d.data.templatestatus !== 'rejected')
      .map(d => templateFromDoc(d.id, d.data))
      .filter(t => t.active && t.approved)
      .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  }

  emailTemplateOf(owner: AbstractControl): MailTemplateOption | undefined {
    const id = this.chosenEmail(owner);
    return id ? this.emailTemplates.find(t => t.id === id) : undefined;
  }
  /** What the picker shows for the chosen template: its name, or the stored id until it is known. */
  emailTemplateName(owner: AbstractControl): string {
    return this.emailTemplateOf(owner)?.name || this.chosenEmail(owner);
  }
  /** The saved template is not among the active, approved ones (deleted, turned off, not approved). */
  emailTemplateMissing(owner: AbstractControl): boolean {
    return this.emailLoad === 'done' && !!this.chosenEmail(owner) && !this.emailTemplateOf(owner);
  }
  /** A saved variable the chosen email template does not have. */
  isOtherEmailVar(owner: AbstractControl, key: string): boolean {
    const t = this.emailTemplateOf(owner);
    return !!t && !t.variables.includes(key);
  }
  get filteredEmailTemplates(): MailTemplateOption[] { return this.filtered(this.emailTemplates, t => t.name); }
  /** The picker row's second column, as Settings → Mail template words it. */
  emailVarCount(t: MailTemplateOption): string {
    if (!t.variablesRecorded) return 'Variables not recorded';
    return `${t.variables.length} ${t.variables.length === 1 ? 'variable' : 'variables'}`;
  }

  openEmailPicker(owner: AbstractControl): void {
    this.togglePopover('mail:' + this.ownerKey(owner));
    if (this.openPopover) this.ensureEmailTemplates();
  }
  retryEmailTemplates(): void {
    if (this.emailLoad === 'error') this.emailLoad = 'idle';
    this.ensureEmailTemplates();
  }
  /** A row of the picker: picks [t], or unticks it when it is the one already picked. */
  toggleEmailTemplate(owner: AbstractControl, t: MailTemplateOption): void {
    this.pickEmailTemplate(owner, t.id === this.chosenEmail(owner) ? null : t);
  }
  /** Picks [t] (or clears it): the rows become exactly its variables, keeping values already typed. */
  pickEmailTemplate(owner: AbstractControl, t: MailTemplateOption | null): void {
    const c = this.channel(owner)?.get('emailtemplate');
    c?.setValue(t ? t.id : '');
    c?.markAsDirty();
    this.syncEmailRows(owner, t ? t.variables : [], false);
    this.emailRows(owner)?.markAsDirty();
    this.closePopover();
  }
  /** After the templates load (or a re-patch): each popup's / offer's rows follow its template; nothing is marked edited. */
  private syncAllEmailRows(): void {
    this.channelOwners().forEach(owner => {
      const t = this.emailTemplateOf(owner);
      if (t) this.syncEmailRows(owner, t.variables, true);
    });
  }
  private syncEmailRows(owner: AbstractControl, variables: string[], keepOthers: boolean): void {
    this.syncVarRows(this.emailRows(owner), variables, keepOthers, this.emailValueMemory[this.ownerKey(owner)] ??= Object.create(null));
  }
  removeEmailRow(owner: AbstractControl, k: number): void {
    const rows = this.emailRows(owner);
    rows.removeAt(k);
    rows.markAsDirty();
  }
  /** 3690 → "1:01:30", to match the recording's own clock. */
  popupClock(v: any): string {
    const s = this.popupSeconds(v);
    if (s === null) return '';
    const t = Math.floor(s), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = t % 60;
    const mm = h ? String(m).padStart(2, '0') : String(m);
    return `${h ? h + ':' : ''}${mm}:${String(sec).padStart(2, '0')}`;
  }
  /**
   * Back to the stored shape: `watimessage` / `emailmessage` rows → maps. Rows with no variable
   * name or no value are left out (no empty variable is sent). A set or video that never used the popup
   * gets none of the three keys, so saving a curriculum does not add empty popups to every set.
   */
  private popupForSave(set: any): any {
    const { showpopup, showpopupat, popup, ...rest } = set;
    const p = popup || {};
    const watimessage = this.varMap(p.watimessage);
    const emailmessage = this.varMap(p.emailmessage);
    const texts = {
      title: String(p.title ?? ''),
      description: String(p.description ?? ''),
      buttonname: String(p.buttonname ?? ''),
      link: String(p.link ?? '').trim(),
      watitemplate: String(p.watitemplate ?? '').trim(),
      emailtemplate: String(p.emailtemplate ?? '').trim(),
    };
    const at = this.popupSeconds(showpopupat);
    const used = showpopup === true || at !== null || Object.values(texts).some(v => v !== '')
      || Object.keys(watimessage).length > 0 || Object.keys(emailmessage).length > 0;
    if (!used) return rest;
    const out: any = { ...rest, showpopup: showpopup === true, popup: { ...texts, watimessage, emailmessage } };
    if (at !== null) out.showpopupat = at;
    return out;
  }
  /** An activity's popup, as the zoom call's: only a video that uses it keeps the three keys, any other type gets none. */
  private videoPopupForSave(act: any): any {
    if (act.type === 'video') return this.popupForSave(act);
    const { showpopup, showpopupat, popup, ...rest } = act;
    return rest;
  }
  /**
   * `watimessage` / `emailmessage` rows → a map; rows with no variable name or no value are left out. A
   * `__x__` name is reserved by Firestore (the whole save would be refused), so it is never written.
   */
  private varMap(rows: any): Record<string, string> {
    const out: Record<string, string> = {};
    (Array.isArray(rows) ? rows : []).forEach((r: any) => {
      const k = String(r?.key ?? '').trim();
      const v = String(r?.value ?? '');
      if (k && v.trim() !== '' && !/^__.*__$/.test(k)) out[k] = v;
    });
    return out;
  }
  /**
   * An activity back to the stored shape: `buttonname` (always a string) only on an offer, and `sendmessage` +
   * `offermessage` only on an offer that uses them
   * (toggle on, a template, or a value), so saving does not add empty messages to every activity; off keeps
   * the data with `sendmessage: false`. Any other type gets none of the three. `claimed` (once per person) is the
   * server's mark on the participant's own copy: it is never a form field, so it is never written here.
   */
  private offerMessageForSave(act: any): any {
    const { sendmessage, offermessage, buttonname, ...rest } = act;
    if (rest.type !== 'offer') return rest;
    const offer = { ...rest, buttonname: String(buttonname ?? '') };
    const m = offermessage || {};
    const watimessage = this.varMap(m.watimessage);
    const emailmessage = this.varMap(m.emailmessage);
    const watitemplate = String(m.watitemplate ?? '').trim();
    const emailtemplate = String(m.emailtemplate ?? '').trim();
    const used = sendmessage === true || watitemplate !== '' || emailtemplate !== ''
      || Object.keys(watimessage).length > 0 || Object.keys(emailmessage).length > 0;
    if (!used) return offer;
    return { ...offer, sendmessage: sendmessage === true, offermessage: { watitemplate, watimessage, emailtemplate, emailmessage } };
  }
  /** The curriculum exactly as Save writes it. */
  challengesForSave(): any[] {
    return this.challengesPageForm.value.challenges.map((challenge: any) => {
      const cleaned = this.popupForSave({ ...challenge });
      if (!cleaned.status) delete cleaned.status;
      if (Array.isArray(cleaned.challenges)) cleaned.challenges = cleaned.challenges.map((a: any) => this.videoPopupForSave(this.offerMessageForSave(a)));
      return cleaned;
    });
  }

  // ═══════════════════════════ save / discard (ported) ═══════════════════════════
  hasUnsavedChanges(): boolean { return !!this.challengesPageForm && this.challengesPageForm.dirty; }

  get editedSetsText(): string {
    const named = this.challengesArray.controls.map((s, i) => s.dirty ? `Set ${i + 1}` : '').filter(Boolean);
    if (named.length) return named.join(' · ');
    return this.challengesArray.dirty ? 'Curriculum (sets added, removed or reordered)' : '';
  }

  /** Why Save is disabled when the form is invalid (only pickers can make it so today). */
  get blockedReason(): string {
    if (this.isNew) return 'Save the Enrollment page first — it creates the workshop';
    const dt = ['startdate', 'starttime', 'duedate', 'duetime'];
    if (this.challengesArray.controls.some(s => dt.some(k => s.get(k)?.invalid))) return 'A date or time is invalid';
    if (this.challengesArray.controls.some(s => s.get('type')?.invalid)) return 'A set has no type';
    if (this.popupBlockedReason) return this.popupBlockedReason;
    return 'The curriculum has an invalid field';
  }

  /** Parent calls this when the tab becomes visible so the rail highlights a set immediately. */
  refreshSpy(): void { this.onScroll(); }

  /** Activities without a type — shown as a warning (the legacy had no rule; saving stays possible). */
  get untypedWarning(): string {
    const noType: number[] = [], untypedActs: number[] = [];
    this.challengesArray.controls.forEach((s, i) => {
      if (!s.get('type')?.value) noType.push(i + 1);
      else if (s.get('type')?.value !== 'zoomcall' && this.getChallengeArray(s).controls.some(a => !a.get('type')?.value)) untypedActs.push(i + 1);
    });
    const parts: string[] = [];
    if (noType.length) parts.push(noType.length === 1 ? `Set ${noType[0]} has no type.` : `Sets ${noType.join(', ')} have no type.`);
    if (untypedActs.length) parts.push(untypedActs.length === 1 ? `Set ${untypedActs[0]} has an activity with no type.` : `Sets ${untypedActs.join(', ')} have activities with no type.`);
    return parts.join(' ');
  }
  setHasUntyped(set: AbstractControl): boolean {
    if (!set.get('type')?.value) return true;
    return set.get('type')?.value !== 'zoomcall' && this.getChallengeArray(set).controls.some(a => !a.get('type')?.value);
  }

  get saveState(): SaveState {
    if (this.saving) return 'saving';
    if (this.saveError) return 'error';
    if (this.challengesPageForm.invalid) return 'blocked';
    if (this.popupBlockedReason) return 'blocked';   // a popup that would never show / never send
    if (this.isNew && this.hasUnsavedChanges()) return 'blocked';   // only the Enrollment save creates the document
    if (this.hasUnsavedChanges()) return 'dirty';
    if (this.justSaved) return 'saved';
    return 'idle';
  }

  async saveChallengesPage(): Promise<void> {
    if (!this.workshopId || !this.hasInitializedForm || this.isNew) return;
    if (this.challengesPageForm.invalid || this.popupBlockedReason) return;
    this.saving = true;
    this.isSaving = true;
    this.saveError = false;
    try {
      const challengesData = this.challengesForSave();
      const docRef = doc(this.firestore, `workshopconfiguration/${this.workshopId}`);
      await updateDoc(docRef, { challenges: challengesData });
      this.lastSavedChallenges = challengesData;
      this.challengesPageForm.markAsPristine();
      this.justSaved = true;
      if (this.savedTimer) clearTimeout(this.savedTimer);
      this.savedTimer = setTimeout(() => { this.justSaved = false; }, 4000);
    } catch (error) {
      console.error('Error saving challenges:', error);
      this.saveError = true;
    } finally {
      this.isSaving = false;
      this.saving = false;
    }
  }

  discardChanges(): void {
    if (this.saving) return;   // never revert from a stale snapshot while a write is pending
    const keepOpen = new Set(this.openSets);
    this.patchChallengeData({ challenges: this.lastSavedChallenges });
    this.openSets = keepOpen;
    this.openActs.clear();
    this.saveError = false;
    this.justSaved = false;
  }

  // ═══════════════════════════ evolution mapping (ported) ═══════════════════════════
  generateActivityId(challengeIndex: number, activityIndex: number): string { return `challenge_${challengeIndex}_activity_${activityIndex}`; }
  getAvailableEvolutionTypes(challengeIndex: number, activityIndex: number): string[] {
    const activityId = this.generateActivityId(challengeIndex, activityIndex);
    const currentSelection = this.selectedEvolutionTypes[activityId];
    const usedTypes = Object.values(this.selectedEvolutionTypes);
    return ['before', 'after'].filter(type => type === currentSelection || !usedTypes.includes(type));
  }
  canEnableEvolutionMapping(challengeIndex: number, activityIndex: number): boolean {
    const activityId = this.generateActivityId(challengeIndex, activityIndex);
    return this.evolutionMappingCount < 2 || this.evolutionMappingActivities.includes(activityId);
  }
  toggleFinalEvolution(challengeIndex: number, activityIndex: number, sub: AbstractControl): void {
    const next = !sub.get('finalevolution')?.value;
    if (next && !this.canEnableEvolutionMapping(challengeIndex, activityIndex)) return;
    sub.get('finalevolution')?.setValue(next);
    sub.get('finalevolution')?.markAsDirty();
    this.onEvolutionMappingToggle({ checked: next }, challengeIndex, activityIndex, sub as FormGroup);
  }
  onEvolutionMappingToggle(event: any, challengeIndex: number, activityIndex: number, subChallengeGroup: FormGroup): void {
    const activityId = this.generateActivityId(challengeIndex, activityIndex);
    if (event.checked) {
      if (this.evolutionMappingCount >= 2) {
        subChallengeGroup.get('finalevolution')?.setValue(false);
        this.snackBar.open('Only 2 activities can have Final Evolution Mapping enabled', 'Close', { duration: 3000, panelClass: 'sx-snack' });
        return;
      }
      this.evolutionMappingCount++;
      this.evolutionMappingActivities.push(activityId);
      const availableTypes = this.getAvailableEvolutionTypes(challengeIndex, activityIndex);
      if (availableTypes.length > 0) {
        subChallengeGroup.get('finalevolutiontype')?.setValue(availableTypes[0]);
        this.selectedEvolutionTypes[activityId] = availableTypes[0];
      }
    } else {
      this.evolutionMappingCount--;
      this.evolutionMappingActivities = this.evolutionMappingActivities.filter(id => id !== activityId);
      delete this.selectedEvolutionTypes[activityId];
      subChallengeGroup.get('finalevolutiontype')?.setValue('');
    }
  }
  setEvolutionType(selectedType: string, challengeIndex: number, activityIndex: number, sub: AbstractControl): void {
    if (!this.getAvailableEvolutionTypes(challengeIndex, activityIndex).includes(selectedType)) return;
    sub.get('finalevolutiontype')?.setValue(selectedType);
    sub.get('finalevolutiontype')?.markAsDirty();
    const activityId = this.generateActivityId(challengeIndex, activityIndex);
    if (selectedType) this.selectedEvolutionTypes[activityId] = selectedType;
    else delete this.selectedEvolutionTypes[activityId];
    this.closePopover();
  }
  canEnableFinalBeforeAfter(): boolean {
    const selectedTypes = Object.values(this.selectedEvolutionTypes);
    return selectedTypes.includes('before') && selectedTypes.includes('after');
  }
  toggleFinalBeforeAfter(sub: AbstractControl): void {
    const next = !sub.get('finalbeforeafter')?.value;
    if (next && !this.canEnableFinalBeforeAfter()) {
      this.snackBar.open('Both "before" and "after" types must be selected in VideoAsk activities first', 'Close', { duration: 3000, panelClass: 'sx-snack' });
      return;
    }
    sub.get('finalbeforeafter')?.setValue(next);
    sub.get('finalbeforeafter')?.markAsDirty();
  }
  get evolutionSlots(): { before: boolean, after: boolean } {
    const used = Object.values(this.selectedEvolutionTypes);
    return { before: used.includes('before'), after: used.includes('after') };
  }
  freeEvolutionSlotText(): string {
    const s = this.evolutionSlots;
    if (s.before && s.after) return 'Both slots are used.';
    if (!s.before && !s.after) return 'Both "before" and "after" are still free.';
    return `"${s.before ? 'After' : 'Before'}" is still free.`;
  }

  // ═══════════════════════════ set & activity editing ═══════════════════════════
  setSetType(set: AbstractControl, type: 'challenge' | 'zoomcall'): void {
    if (set.get('type')?.value === type) return;
    set.get('type')?.setValue(type); set.get('type')?.markAsDirty();   // legacy never clears the other side's fields
  }
  toggleBool(control: AbstractControl | null): void {
    if (!control) return;
    control.setValue(!control.value); control.markAsDirty();
  }
  setCompleted(set: AbstractControl, on: boolean): void {
    set.get('status')?.setValue(on ? 'completed' : null); set.get('status')?.markAsDirty();
  }
  isCategorySelected(set: AbstractControl, id: string): boolean { return (set.get('workshopcategory')?.value || []).includes(id); }
  toggleCategory(set: AbstractControl, id: string): void {
    const c = set.get('workshopcategory'); const cur: string[] = c?.value || [];
    c?.setValue(cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id]); c?.markAsDirty();
  }

  /** Activity type change: confirm before clearing when any type field holds a value (legacy cleared silently). */
  async changeActivityType(sub: AbstractControl, type: string): Promise<void> {
    if (sub.get('type')?.value === type) { this.closePopover(); return; }
    this.closePopover();
    const hadTypeData = ['contentref', 'thumbnail', 'assignmenttype', 'reviewassignemnt', 'previewvideo', 'uploadedresource',
      'uploadedresourcetitle', 'rewardhead', 'rewarddescription', 'rewardlink', 'buttonname', 'evolutionmappingtitle', 'evolutionmappingdescription',
      'finalevolution', 'notehead', 'notedescription', 'assignmenttopic', 'assignmentdescription', 'submissionformat', 'uploadtype',
      'zoomlinkchallenge', 'meetdate', 'allowedit', 'sendmessage', 'offermessage.watitemplate', 'offermessage.watimessage',
      'offermessage.emailtemplate', 'offermessage.emailmessage', 'showpopup', 'popup.title', 'popup.description',
      'popup.buttonname', 'popup.link', 'popup.watitemplate', 'popup.watimessage', 'popup.emailtemplate', 'popup.emailmessage'].some(k => { const v = sub.get(k)?.value; return Array.isArray(v) ? v.length > 0 : !!v; })
      || (sub.get('quizref')?.value || []).length > 0 || this.popupSeconds(sub.get('showpopupat')?.value) !== null;
    if (hadTypeData) {
      const ok = await this.confirm({
        title: `Change type to ${this.typeLabels[type]}?`,
        body: `This clears the ${this.typeLabels[sub.get('type')?.value] || 'current'} fields of "${sub.get('name')?.value || 'this activity'}". Name and description are kept.`,
        confirmLabel: 'Change type', cancelLabel: 'Keep', danger: false,
      });
      if (!ok) return;
    }
    sub.get('type')?.setValue(type); sub.get('type')?.markAsDirty();
    this.onTypeChange(sub);
  }

  setAssignmentType(sub: AbstractControl, t: 'form' | 'question'): void {
    if (sub.get('assignmenttype')?.value === t) return;
    sub.get('assignmenttype')?.setValue(t); sub.get('assignmenttype')?.markAsDirty();
    // Allow edit belongs to Question only; a Form assignment never carries it as true.
    if (t !== 'question') sub.get('allowedit')?.setValue(false);
  }
  setSubmissionFormat(sub: AbstractControl, f: 'upload' | 'text'): void {
    if (sub.get('submissionformat')?.value === f) return;
    sub.get('submissionformat')?.setValue(f); sub.get('submissionformat')?.markAsDirty();
  }

  // refs
  compareFn(a: any, b: any): boolean { return a && b ? a.id === b.id : false; }
  compareRefs(a: any, b: any): boolean { if (!a || !b) return a === b; return a.path === b.path; }
  sameRef(a: any, b: any): boolean {
    if (!a || !b) return a === b;
    if (a.path && b.path) return a.path === b.path;
    return this.compareFn(a, b);
  }
  refLabel(r: any): string { return r?.path ? (this.refTitleMap[r.path] || r.id || 'Untitled') : ''; }
  pickRef(control: AbstractControl | null, value: any): void {
    if (!control) return;
    control.setValue(value); control.markAsDirty();
    this.closePopover();
  }
  isQuizSelected(sub: AbstractControl, r: any): boolean { return (sub.get('quizref')?.value || []).some((q: any) => this.sameRef(q, r)); }
  toggleQuiz(sub: AbstractControl, r: any): void {
    const cur: any[] = [...(sub.get('quizref')?.value || [])];
    const i = cur.findIndex(q => this.sameRef(q, r));
    if (i >= 0) cur.splice(i, 1); else cur.push(r);
    sub.get('quizref')?.setValue(cur); sub.get('quizref')?.markAsDirty();
  }
  filtered(list: any[], labelOf: (x: any) => string): any[] {
    const q = this.popSearch.trim().toLowerCase();
    return q ? list.filter(x => (labelOf(x) || '').toLowerCase().includes(q)) : list;
  }
  get filteredEpisodes(): any[] { return this.filtered(this.videocontent, x => this.refLabel(x.ref)); }
  get filteredAudios(): any[] { return this.filtered(this.audiocontent, x => this.refLabel(x.ref)); }
  get filteredForms(): any[] { return this.filtered(this.deliveryforms, x => this.refLabel(x.ref)); }
  get filteredVideoAsk(): any[] { return this.filtered(this.videoAsk, x => this.refLabel(x.ref)); }
  get filteredQuiz(): any[] { return this.filtered(this.quiz, x => this.refLabel(x.ref)); }
  get filteredIcons(): any[] { return this.filtered(this.iconData, x => x.description); }
  get filteredThumbs(): any[] { return this.filtered(this.thumbnailData, x => x.description); }
  get filteredCategories(): string[] { return this.filtered(this.uniqueWorkshopCategories, id => this.catName(id)); }
  iconName(url: string): string {
    if (!url) return '';
    if (!Object.keys(this.iconNameByUrl).length || !this.iconNameByUrl[url]) {
      this.iconData.forEach(i => { this.iconNameByUrl[i.imageUrl] = i.description || ''; });
    }
    return this.iconNameByUrl[url] || 'Icon';
  }
  thumbName(url: string): string { return this.thumbnailData.find(t => t.imageUrl === url)?.description || (url ? 'Thumbnail' : ''); }

  // popovers
  togglePopover(id: string): void { if (this.openPopover === id) this.closePopover(); else { this.openPopover = id; this.popSearch = ''; } }
  closePopover(): void { this.openPopover = null; this.popSearch = ''; }

  // expand / collapse
  setId(set: AbstractControl): string { return set.get('challengeid')?.value; }
  actId(act: AbstractControl): string { return act.get('challengeid')?.value; }
  isSetOpen(set: AbstractControl): boolean { return this.openSets.has(this.setId(set)); }
  toggleSet(set: AbstractControl): void { const id = this.setId(set); this.openSets.has(id) ? this.openSets.delete(id) : this.openSets.add(id); }
  isActOpen(act: AbstractControl): boolean { return this.openActs.has(this.actId(act)); }
  toggleAct(act: AbstractControl): void { const id = this.actId(act); this.openActs.has(id) ? this.openActs.delete(id) : this.openActs.add(id); }
  jumpToSet(set: AbstractControl): void {
    const id = this.setId(set);
    this.openSets.add(id);
    this.activeSetId = id;
    // Clicking a rail item usually EXPANDS a collapsed set, which changes the height
    // of everything below it. Scrolling in this same tick measures the pre-expansion
    // layout and lands somewhere else — which is why it used to take two clicks, the
    // second one working only because the set was already open. Wait for the expanded
    // content to render, then scroll.
    this.jumpingTo = id;
    if (this.jumpTimer) clearTimeout(this.jumpTimer);
    setTimeout(() => {
      document.getElementById('set-' + id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      // Release the spy once the smooth scroll has had time to settle.
      this.jumpTimer = setTimeout(() => { this.jumpingTo = ''; this.jumpTimer = null; }, 800);
    });
  }
  // Track by control identity: patchChallengeData rebuilds the groups, so their views (and every
  // formControlName binding inside) must be recreated; drag reorder moves the same instances.
  trackBySet = (_: number, set: AbstractControl) => set;
  trackByAct = (_: number, act: AbstractControl) => act;

  // drag & drop (ported; frozen while Active)
  dropChallengeOuter(event: CdkDragDrop<any>): void {
    if (this.isActive || event.previousIndex === event.currentIndex) return;
    const moved = this.challengesArray.at(event.previousIndex);
    this.challengesArray.removeAt(event.previousIndex);
    this.challengesArray.insert(event.currentIndex, moved);
    this.challengesArray.markAsDirty();
    this.rebuildActivityIds();
  }
  dropChallenge(curriculum: AbstractControl, event: CdkDragDrop<any>): void {
    if (this.isActive || event.previousIndex === event.currentIndex) return;
    const formArray = this.getChallengeArray(curriculum);
    const movingControl = formArray.at(event.previousIndex);
    formArray.removeAt(event.previousIndex);
    formArray.insert(event.currentIndex, movingControl);
    formArray.markAsDirty();
    this.rebuildActivityIds();
  }

  // ═══════════════════════════ display helpers ═══════════════════════════
  getChallengeTypeDisplay(type: string): string { return ({ challenge: 'Activity', zoomcall: 'Zoom Call' } as any)[type] || type; }
  typeLabel(type: string): string { return this.typeLabels[type] || type || 'Choose type'; }
  typeClass(type: string): string {
    const map: Record<string, string> = { video: 'b-video', audio: 'b-audio', form: 'b-form', videoask: 'b-videoask', quiz: 'b-quiz',
      assignment: 'b-assignment', resource: 'b-resource', offer: 'b-offer', note: 'b-note', evolutionmapping: 'b-evolution', zoomcall: 'b-zoom' };
    return map[type] || 'b-resource';
  }
  setTitle(set: AbstractControl, i: number): string { return set.get('heading')?.value || `Set ${i + 1}`; }
  fmtDate(d: any): string {
    const date = d instanceof Date ? d : this.convertTimestamp(d);
    return date ? `${String(date.getDate()).padStart(2, '0')} ${MONTHS[date.getMonth()]} ${date.getFullYear()}` : '';
  }
  fmtTime(d: any): string {
    const date = d instanceof Date ? d : this.convertTimestamp(d);
    return date ? `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}` : '';
  }
  fmtDateTime(d: any, t: any): string {
    const date = this.fmtDate(d);
    if (!date) return '';
    const time = this.fmtTime(t);
    return time ? `${date} ${time}` : date;
  }
  weekday(d: any): string {
    const date = d instanceof Date ? d : this.convertTimestamp(d);
    return date ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][date.getDay()] : '';
  }
  setMeta(set: AbstractControl): string[] {
    const parts: string[] = [];
    if (set.get('type')?.value === 'zoomcall') {
      const when = this.fmtDateTime(set.get('duedate')?.value, set.get('duetime')?.value);
      if (when) parts.push(`${this.weekday(set.get('duedate')?.value)} ${when}`);
      parts.push(set.get('status')?.value === 'completed' ? 'Completed' : 'Not completed');
      if (set.get('zoomvideoref')?.value || set.get('completedzoomurl')?.value) parts.push('Recording linked');
      return parts;
    }
    const acts = this.getChallengeArray(set).controls;
    parts.push(`${acts.length} ${acts.length === 1 ? 'activity' : 'activities'}`);
    const when = this.fmtDateTime(set.get('startdate')?.value, set.get('starttime')?.value);
    if (when) parts.push(`Unlocks ${when}`);
    const cats: string[] = set.get('workshopcategory')?.value || [];
    if (cats.length) parts.push(cats.map(c => this.catName(c)).join(', '));
    else if (acts.length) parts.push(Array.from(new Set(acts.map(a => this.typeLabel(a.get('type')?.value)).filter(x => x !== 'Choose type'))).slice(0, 4).join(' · '));
    return parts;
  }
  actMeta(act: AbstractControl): string {
    const t = act.get('type')?.value;
    const ref = act.get('contentref')?.value;
    switch (t) {
      case 'video': return [act.get('previewvideo')?.value ? 'Preview on' : 'Preview off', this.refLabel(ref)].filter(Boolean).join(' · ');
      case 'audio': return ['Solar Voice', this.refLabel(ref)].filter(Boolean).join(' · ');
      case 'form': return this.refLabel(ref);
      case 'videoask': return this.refLabel(ref);
      case 'quiz': { const n = (act.get('quizref')?.value || []).length; return n ? `${n} ${n === 1 ? 'quiz' : 'quizzes'}` : ''; }
      case 'assignment': return act.get('assignmenttype')?.value === 'form' ? ['Form', this.refLabel(ref)].filter(Boolean).join(' · ') : (act.get('assignmenttype')?.value === 'question' ? 'Question' : '');
      case 'resource': return act.get('uploadedresourcetitle')?.value || act.get('uploadedfilename')?.value || '';
      case 'offer': return act.get('rewardhead')?.value || '';
      case 'note': return act.get('notehead')?.value || '';
      case 'evolutionmapping': return act.get('evolutionmappingtitle')?.value || '';
      case 'zoomcall': return act.get('zoomlinkchallenge')?.value || '';
      default: return '';
    }
  }
  get totals(): { sets: number, activities: number, calls: number } {
    let activities = 0, calls = 0;
    this.challengesArray.controls.forEach(s => {
      if (s.get('type')?.value === 'zoomcall') calls++;
      else if (s.get('type')?.value === 'challenge') activities += this.getChallengeArray(s).length;
    });
    return { sets: this.challengesArray.length, activities, calls };
  }

  // ═══════════════════════════ rich text ═══════════════════════════
  getEditor(act: AbstractControl, field: 'notedescriptionrich' | 'assignmentdescriptionrich'): Editor {
    const key = `${this.actId(act)}_${field}`;
    if (!this.editors[key]) this.editors[key] = new Editor();
    return this.editors[key];
  }
  private destroyEditors(act: AbstractControl): void {
    ['notedescriptionrich', 'assignmentdescriptionrich'].forEach(f => {
      const key = `${this.actId(act)}_${f}`;
      this.editors[key]?.destroy(); delete this.editors[key];
    });
  }

  // ═══════════════════════════ uploads & launchers (ported) ═══════════════════════════
  uploadResource(subChallengeGroup: AbstractControl): void {
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = '*/*';
    fileInput.onchange = async (event) => {
      const file = (event.target as HTMLInputElement).files?.[0];
      if (!file) return;
      const fileRef = ref(this.storage, `workshop/resource/${file.name}`);
      try {
        await uploadBytes(fileRef, file);
        const downloadURL = await getDownloadURL(fileRef);
        this.zone.run(() => {
          subChallengeGroup.get('uploadedresource')?.setValue(downloadURL);
          subChallengeGroup.get('uploadedfilename')?.setValue(file.name);
          subChallengeGroup.get('uploadedresource')?.markAsDirty();
          this.snackBar.open('Uploaded successfully!', 'Close', { duration: 2000, panelClass: 'sx-snack' });
        });
      } catch (error) {
        console.error('Error uploading:', error);
        this.snackBar.open('Error uploading. Please try again.', 'Close', { duration: 2000, panelClass: 'sx-snack' });
      }
    };
    fileInput.click();
  }
  openResourceLink(url: string): void { if (url) window.open(url, '_blank'); }

  open(type: 'form' | 'videoask' | 'quiz'): void {
    if (type === 'form') {
      const dialogRef = this.dialog.open(UpdateDeliveryComponent, {
        data: null, disableClose: true, maxWidth: '100%', maxHeight: '100%', height: '90%', width: '90%', panelClass: 'full-screen-modal',
      });
      dialogRef.afterClosed().subscribe(() => this.getForms());
    } else if (type === 'videoask') {
      const url = this.router.serializeUrl(this.router.createUrlTree(['/createarenavideoasktemplate']));
      window.open(url, '_blank');
    } else if (type === 'quiz') {
      this.dialog.open(QuizComponent, { data: null, disableClose: true, height: '90vh', width: '90vw', maxWidth: '1200px', maxHeight: '800px' });
      // quiz list is a live snapshot — no reload needed
    }
  }
  openUploadDialog(): void {
    const dialogRef = this.dialog.open(UploadEpisodeDialogComponent, {
      width: '95vw', maxWidth: '1400px', height: '90vh', panelClass: 'upload-episode-dialog-panel',
    });
    dialogRef.afterClosed().subscribe(() => this.loadContent());   // v2: a freshly uploaded episode appears in the Recording list
  }

  // ═══════════════════════════ confirm dialog ═══════════════════════════
  private confirm(opts: Omit<ConfirmDialog, 'resolve'>): Promise<boolean> {
    return new Promise<boolean>(resolve => { this.confirmDialog = { ...opts, resolve }; });
  }
  answerConfirm(ok: boolean): void {
    const d = this.confirmDialog;
    this.confirmDialog = null;
    d?.resolve(ok);
  }
}
