import { CommonModule } from '@angular/common';
import { Component, ElementRef, OnDestroy, OnInit, TemplateRef, ViewChild, signal , HostListener} from '@angular/core';
import { arrayUnion, collection, collectionData, doc, Firestore, getDoc, getDocs, orderBy, query, serverTimestamp, setDoc, Timestamp, where, writeBatch } from '@angular/fire/firestore';
import { MatButtonModule, MatIconButton } from '@angular/material/button';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule, MatSelectTrigger } from '@angular/material/select';
import { DomSanitizer } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { forkJoin, Subject, Subscription, debounceTime, distinctUntilChanged, takeUntil } from 'rxjs';
import { AuthguardService } from '../../authguard.service';
import { ParticipantsAnalyticsComponent } from '../../Participants Profile Management/participants-analytics/participants-analytics.component';
import { WatiService } from '../../wati.service';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NgxMatSelectSearchModule } from 'ngx-mat-select-search';
import { MatDialog } from '@angular/material/dialog';
import { AbstractControl, FormArray, FormBuilder, FormControl, FormGroup, FormsModule, ReactiveFormsModule, ValidatorFn, Validators } from '@angular/forms';

// email config

import { COMMA, ENTER } from '@angular/cdk/keycodes';
import { getStorage, ref, uploadBytes, getDownloadURL } from '@angular/fire/storage';
import { MatChipInputEvent, MatChipsModule } from '@angular/material/chips';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import * as XLSX from 'xlsx';
// The same filter engine the communicationPlannerSchedule Cloud Function runs (@starlabs/audience-engine),
// so the preview count here is the list a scheduled send would go to right now.
import { getContacts } from '../../Participant Intelligence/audience-engine';
import { webDb } from '../../Participant Intelligence/audience-web-db';

const FAVOURITES_KEY = 'wati_favourite_templates';

// calender day
export interface CalendarDay {
  date: Date;
  isCurrentMonth: boolean;
  isToday: boolean
}

// Interface for email log entry
interface EmailLog {
  docid: string;
  emailarchiveid: string;
  email: string;
  profileid?: string;
  msgstatus: string; // sent, delivery, open, click, bounce, subscriptionchange, failed
  timestamp?: any;
  metadata?: any;
}

// Interface for participant with all statuses
export interface Participant {
  email: string;
  profileid?: string;
  name?: string;
  statuses: {
    sent: boolean;
    delivery: boolean;
    open: boolean;
    click: boolean;
    bounce: boolean;
    subscriptionchange: boolean;
    failed: boolean;
    notSent: boolean;
  };
  statusTimestamps: {
    sent?: any;
    delivery?: any;
    open?: any;
    click?: any;
    bounce?: any;
    subscriptionchange?: any;
    failed?: any;
  };
  lastActivity?: any;
}

// Interface for status counts
interface StatusCounts {
  sent: number;
  delivery: number;
  open: number;
  click: number;
  bounce: number;
  subscriptionchange: number;
  failed: number;
  notSent: number;
  total: number;
}

// email config
export type VariableSource = 'static' | 'analytics' | 'sheet';

/** UI-only state per row: never saved, never in the form */
export interface RecipientUi { search: FormControl<string>; filtered: string[]; open: boolean; }
export interface EmailTempHelperType {
  fromSearch: FormControl<string>;
  cc: RecipientUi; bcc: RecipientUi;
  hasSavedVariables: boolean;
  uploadedFile: File | null;
  sheetVariables: string[];                 // Excel header row
  excelData: any[]; listedEmails: any[]; validEmails: any[]; invalidEmails: any[];
  sheetValidationError: string;
  isUploadingAttachment: boolean;
  device : 'desktop' | 'mobile';
}

// wati template config

export interface WatiTemplateHelperType {
  savedPresets: { name: string; params: TemplateParam[] }[];
  selectedPresetName: string;
  showPresetSaveInput: boolean;
  presetName: FormControl<string>; 
}

export type ParamFillType = 'static' | 'metadata' | 'excel';

export interface TemplateParam {
  name: string;
  fillType: ParamFillType;
  staticValue?: string;
  metadataField?: string;
  excelColumn?: string;
}


@Component({
  selector: 'app-communication-grid-planner',
  imports: [
    CommonModule,
    MatIconModule,
    ReactiveFormsModule,
    MatFormFieldModule,
    MatInputModule,
    MatDatepickerModule,
    MatSelectModule,
    MatButtonModule,
    FormsModule,
    ParticipantsAnalyticsComponent,
    NgxMatSelectSearchModule,
    MatChipsModule,
    MatTooltipModule,
    MatProgressSpinnerModule,
    MatIconButton,
    MatSelectTrigger
  ],
  templateUrl: './communication-grid-planner.component.html',
  styleUrl: './communication-grid-planner.component.css'
})

export class CommunicationGridPlannerComponent implements OnInit, OnDestroy {

  @ViewChild('commnunicationGridPlanner', { static: false }) commnunicationGridPlanner !: ElementRef;
  @ViewChild('communicationDialog') communicationDialog!: TemplateRef<any>;

  private destroy$ = new Subject<void>();

  activeTab: 'calendar' | 'library' = 'calendar';
  displayedMonth: Date = new Date();
  calendarDays = []
  months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  loggedInProfile = null;
  localStorageKey = 'communicationform';
  today : Date = new Date();

  // communication planner
  dateBasedMap = {};
  communicationPlanner = [];
  eventBasedGroupMap = {};
  selectedCommunication = null;
  openedCommunications = [];
  communicationSearch = '';
  selectedParticipant = [];
  participantSearch = '';

  // profile data
  mapProfile = {};

  // archive 
  emailArchieve = {};
  watiArchieve = {};
  appNotitication = {};

  // archive log for current month
  currentMonthEmail = [];
  currentMonthWati = [];
  currentMonthAppNotification = [];

  // email template
  emailTemplates = [];
  emailTemplateMap = {};

  // app notification template
  appNotificationTemplate = [];
  appNotificationTemplateMap = {};

  // wati template
  serverUrls: any[] = [];
  watiTemplates = [];
  filteredTemplates = [];
  displayTemplates = [];
  favouriteIds: Set<string> = new Set<string>();
  favouriteTemplates: any[] = [];
  searchTemplate = '';
  iswatiSearching = false;
  isWatiTemplateAvailable = true;
  watiTemplateMap = {};
  readonly DISPLAY_LIMIT = 50;
  hasMoreTemplates = false;
  watiTemplateLoading = false;

  private searchSubject = new Subject<string>();

  // events data
  eventList = [];
  eventMap = {};
  selectedEvent = null;
  upcomingEvents = [];
  eventSearch = '';

  loadingStatus = {
    communicationPlanner: true,
    emailArchieve: true,
    watiArchieve: true,
    appNotitication: true
  }

  subscriptions: { [key: string]: Subscription } = {}

  // wati pop
  selectedRecord = signal<any>(null);
  showParticipantsPopup = signal<boolean>(false);
  filteredHeldParticipants: any[] = [];
  participantSearchText = '';
  filteredWatiParticipants = [];
  allWatiParticipants: any = []

  // communication form
  communicationForm: FormArray<FormGroup> = new FormArray<FormGroup>([]);
  communicationFormMode: 'add' | 'edit' | null = null;

  // communicationLog = {};
  communicationEmailLog = {};
  communicationwatilLog = {};
  communicationAppNotificationLog = {};

  // Unified Participants Popup Properties
  showParticipantsModal = false;
  selectedArchiveForPopup: any = null;
  allParticipants: Participant[] = [];
  filteredParticipants: Participant[] = [];
  participantSearchFilter = '';
  heldParticipants: any[] = [];
  selectedStatusFilters: string[] = ['all']; // 'all', 'sent', 'delivery', 'open', 'click', 'bounce', 'subscriptionchange', 'failed', 'notSent'
  participantStatusCounts: StatusCounts = {
    sent: 0,
    delivery: 0,
    open: 0,
    click: 0,
    bounce: 0,
    subscriptionchange: 0,
    failed: 0,
    notSent: 0,
    total: 0
  };

  // side panel
  expandedCommunication = null;

  // email config 

  emailTempHelperMap: { [rowDocid: string]: EmailTempHelperType } = {};
  fromEmails: string[] = ['starlabs@excellenceinstallation.com', 'support@intl.soexcellence.com'];
  allProfileEmails: string[] = [];
  metaDataFields = ['name', 'phonenumber', 'email'];
  recipientKinds: ('cc' | 'bcc')[] = ['cc', 'bcc'];
  readonly separatorKeysCodes = [ENTER, COMMA] as const;

  watiTempHelperMap: { [rowDocid: string]: WatiTemplateHelperType } = {};
  private readonly PARAM_PRESETS_KEY = 'wati_param_presets';
  private watiSheetUploading = new Set<AbstractControl>();
  private watiSheetErrors = new Map<AbstractControl, string>();

  watiCategories: { id: string; name: string }[] = [];

  communicationFormTab : 'email' | 'wati'| 'app' = 'email';

  savedFiltersList = [];

  hours = [];
  minutes = [];

  // libary
  libraryStatusFilter: 'all' | 'scheduled' | 'sending' | 'sent' | 'draft' | 'missed' | 'failed' = 'all';
  readonly libraryStatusFilters = [
    { key: 'all', label: 'All' },
    { key: 'scheduled', label: 'Scheduled' },
    { key: 'sending', label: 'Sending' },
    { key: 'sent', label: 'Sent' },
    { key: 'draft', label: 'Draft' },
    { key: 'missed', label: 'Missed' },
    { key: 'failed', label: 'Failed' },
  ];
  private commTabMap: { [docid: string]: 'email' | 'wati' | 'app' } = {};
  private readonly SCHEDULE_GRACE_MS = 15 * 60 * 1000; 

  // APP Notification
  appOptions = ['all', 'breakthroughsapp', 'eiflixapp', 'solarvoiceapp'];

  workshopTitle = '';

  constructor(
    private firestore: Firestore,
    private from: FormBuilder,
    private sanitizer: DomSanitizer,
    private router: Router,
    private authService: AuthguardService,
    private watiService: WatiService,
    private snackBar: MatSnackBar,
    private dialog : MatDialog,
  ) {
    this.today.setHours(0,0,0,0)
    this.buildCalendar();
    this.authService.getRoles().then((data) => this.loggedInProfile = data);
    this.searchSubject.pipe(debounceTime(300), distinctUntilChanged(), takeUntil(this.destroy$))
      .subscribe(t => { this.searchTemplate = t; this.applyFiltersAndLimit(); this.iswatiSearching = false; });

    this.hours = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'));
    this.minutes = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0'));
  }

  ngOnInit(): void {
    this.initializeProfileData();
    this.fetchCommunicationPlanner();
    // this.subscribeCommunicationToCurrentMonth();
    this.fetchEmailArchieve();
    this.fetchWatiArchieve();
    this.fetchAppNotification();
    this.fetchEvents();
    this.fetchEmailTemplates();
    this.fetchWatiTemplates();
    // this.fetchAppNotificationTemplates();
    this.loadTemplatesFromAllServers();

    // email config 
    this.fetchFromEmails();

    // whatsapp
    this.loadWatiCategories();
    this.fetchSavedFilters();

    // workshoptitle
    this.loadWorkshopTitle();
  }

  ngOnDestroy(): void {
    Object.keys(this.subscriptions).forEach((key) => {
      if (this.subscriptions[key]?.unsubscribe) { this.subscriptions[key]?.unsubscribe() }
    });
    this.destroy$.next(); this.destroy$.complete();
  }

  // function to initialize participants profiles
  private initializeProfileData(): void {
    this.authService.getProfileMap().then((data) => {
      this.mapProfile = data.docdata;
      const emails: string[] = [];
      Object.values(data.docdata).forEach(p => {
        if (p['email'] && !emails.includes(p['email'])) emails.push(p['email']);
      });
      this.allProfileEmails = [...emails]
    });
  }

  // function to handle tab switch
  onActiveTabChange(tab) {
    if (tab !== this.activeTab) { this.activeTab = tab };
    this.selectedCommunication = null;
    this.openedCommunications = [];
    this.clearForm();
  }

  // is all load
  isAllLoaded() {
    return Object.values(this.loadingStatus).some((val) => val)
  }

  // function to select previous month
  prevMonth() {
    this.displayedMonth = new Date(
      this.displayedMonth.getFullYear(),
      this.displayedMonth.getMonth() - 1,
      1
    );
    this.buildCalendar();
    this.fetchCommunicationPlanner();
    this.fetchEmailArchieve();
    this.fetchWatiArchieve();
    this.fetchAppNotification()
  }

  // function to select next month
  nextMonth() {
    this.displayedMonth = new Date(
      this.displayedMonth.getFullYear(),
      this.displayedMonth.getMonth() + 1,
      1
    );
    this.buildCalendar();
    this.fetchCommunicationPlanner();
    this.fetchEmailArchieve();
    this.fetchWatiArchieve();
    this.fetchAppNotification()
  }

  // function to build calender view
  buildCalendar() {
    const year = this.displayedMonth.getFullYear();
    const month = this.displayedMonth.getMonth();

    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);

    let offset = firstDay.getDay() - 1;
    if (offset < 0) offset = 6;

    const days: CalendarDay[] = [];

    for (let i = offset - 1; i >= 0; i--) {
      days.push(this.makeDay(new Date(year, month, -i), false));
    }

    for (let d = 1; d <= lastDay.getDate(); d++) {
      days.push(this.makeDay(new Date(year, month, d), true));
    }

    let next = 1;
    while (days.length % 7 !== 0) {
      days.push(this.makeDay(new Date(year, month + 1, next++), false));
    }

    this.calendarDays = days;
  }

  // function to build calender days cell
  makeDay(date: Date, isCurrentMonth: boolean): CalendarDay {
    return {
      date,
      isCurrentMonth,
      isToday: this.isSameDay(date, new Date()),
    };
  }

  // function to compare two dates
  isSameDay(a: Date, b: Date): boolean {
    return a.getDate() === b.getDate() &&
      a.getMonth() === b.getMonth() &&
      a.getFullYear() === b.getFullYear();
  }

  // function to check is current date
  checkIsToday(date: any) {
    const d = this.toDate(date);
    if (d) {
      return this.isSameDay(new Date(), d);
    }
    return null
  }

  // check is current month
  isCurrentMonth() {
    const currentMonth = new Date();
    const selectedMonth = new Date(this.displayedMonth);

    return currentMonth.getMonth() === selectedMonth.getMonth() &&
      currentMonth.getFullYear() === selectedMonth.getFullYear();
  }

  // get communicatoins planned for day
  getCommunicationForDay(date: Date) {
    const key = date.toLocaleDateString();
    if (Object.hasOwn(this.dateBasedMap, key)) {
      return this.dateBasedMap[key];
    }
    return []
  }

  // get email communicatoins planned for day
  getEmailForDay(date: Date) {
    const key = date.toLocaleDateString();
    if (Object.hasOwn(this.emailArchieve, key)) {
      return this.emailArchieve[key];
    }
    return []
  }

  // get wati communicatoins planned for day
  getWatiForDay(date: Date) {
    const key = date.toLocaleDateString();
    if (Object.hasOwn(this.watiArchieve, key)) {
      return this.watiArchieve[key];
    }
    return []
  }

  // get app notification communicatoins planned for day
  getAppNotificationForDay(date: Date) {
    const key = date.toLocaleDateString();
    if (Object.hasOwn(this.appNotitication, key)) {
      return this.appNotitication[key];
    }
    return []
  }

  // ==================== COMMUNICATION FROM ====================

  openCommunicationPopUp(){
    this.dialog.open(this.communicationDialog, {
      panelClass: 'comm-dialog-panel',
      width : '90vw',
      autoFocus: false
    });
  }

  // function to open form
  openCommunicationForm() {
    this.communicationFormMode = 'add';
    this.addCommunicationFrom();
    this.openCommunicationPopUp();
  }

  // function to add new communication to form
  addCommunicationFrom(date = new Date()) {
    this.communicationForm.push(
      this.from.group({
        docid: [doc(collection(this.firestore, 'communication planner')).id],
        title: ['', { validators: [Validators.required], update: "change" }],
        date: [date, { validators: [Validators.required], update: "change" }],
        eventref: [null, { validators: [Validators.required], update: "change" }],
        type: 'event',
        emailtemplate: [null],
        watitemplate: [null],
        apptemplate: [null],
        savedfilter : [null , { validators: [Validators.required], update: "change" }],

        emailsearch : '',
        eventsearch : '',

        isScheduled : [false],
        scheduleDate : [null],
        scheduleHour : [null],
        scheduleMinute : [null],
        schedulePeriod : [null]

      })
    );
  }

  // function remove added communication from formarray
  removeCommunicationForm(index) {
    const docid = this.communicationForm.at(index)?.value?.docid;
    if (this.communicationForm.controls.length === 1) { this.clearForm(); return; }
    delete this.emailTempHelperMap[docid];                      
    this.communicationForm.removeAt(index);
  }

  // validate communication form
  validateFrom() {
    return this.communicationForm.controls.every((from) => {
      if (!from.valid) {
        console.log(from.value)
      }
      return from.valid
    });
  }

 isValidCommunicationDate(form : FormGroup){
    const { isScheduled, scheduleDate, date } = form.value;
    if (!isScheduled || !scheduleDate || !date) return true;
    return this.isSameDay(date, scheduleDate);
  }

  // save communication form
  async saveCommunicationFrom() {
    if (this.validateFrom()) {
      try {
        const batch = writeBatch(this.firestore);
        for( let form of this.communicationForm.controls) {
          if (!this.isScheduleValid(form)) {
            alert('Schedule is invalid');
            return
          }

          if (form.value.isScheduled && !form.value.savedfilter) {
            alert(`Select a saved filter for "${form.value.title}"`);
            return;
          }

          if (!this.isValidCommunicationDate(form)) {
            alert('schedule date and communication date need to be same');
            return
          }

          const values = form.value;
          const email = await this.buildEmailTemplatePayload(form);
          const wati = await this.buildWatiTemplatePayload(form);
          
          // console.log(email);
          // console.log('wati data model : ' , wati)

          const docref = values?.docid ? doc(collection(this.firestore, 'communication planner'), values?.docid) : doc(collection(this.firestore, 'communication planner'));
          const eventRef = doc(collection(this.firestore, 'event collection'), values.eventref);
          let lastupated = null
          if (this.communicationFormMode === 'add') {
            lastupated = [
              {
                updatedby: this.loggedInProfile['profile_ref']?.id,
                date: Timestamp.fromDate(new Date())
              }
            ];
          } else {
            lastupated = arrayUnion(
              {
                updatedby: this.loggedInProfile['profile_ref']?.id,
                date: Timestamp.fromDate(new Date())
              }
            )
          }
          // const emailTemplate = this.getSelectedEmail(values.emailtemplate);
          // const emailTemplateObject = values.emailtemplate ? { docid: values.emailtemplate, templatealias: emailTemplate?.templatealias, postmarktemplateid: emailTemplate.postmarktemplateid } : null
          
          // const appNotificationObject = { docid : values.apptemplate }
          const scheduledAt = this.getScheduledDateTime(form);
          const scheduledDateISO = scheduledAt?.toISOString();

          const communicationDoc = {
            docid: docref.id,
            title: values?.title ?? '',
            date: values?.date ? Timestamp.fromDate(values.date) : null,
            eventref: eventRef,
            emailtemplate: email ?? null,
            watitemplate: wati ?? null,
            apptemplate: null,
            lastupated: lastupated,
            type: values?.type ?? null,
            
            scheduled : values?.isScheduled ?? null,
            scheduledAt : scheduledAt ?? null,
            scheduledDateISO : scheduledDateISO ?? null,

            savedfilter : values?.savedfilter ?? null
          }

          if (communicationDoc?.scheduled) {
            communicationDoc['status'] = 'scheduled';
          }

          if (this.communicationFormMode === 'add') {
            communicationDoc['created'] = Timestamp.fromDate(new Date());
            batch.set(docref, communicationDoc, { merge: true });
          } else {
            batch.update(docref, communicationDoc);
          }
          console.log(communicationDoc)
        }
        await batch.commit();
        this.clearForm();
        console.log('Successfully saved communication')
        alert('Successfully saved communication');
      } catch (error) {
        console.log('error in saved communication : ', error)
      }
    } else {
      alert('Fill all the values')
    }
  }

  // to edit communication
  onCommunicationEditClick(communication: any) {
    if (!communication?.docid || this.communicationFormMode !== null) {
      return
    }

    if ((communication?.scheduled && communication?.scheduledAt) || communication?.status === 'send') {
      const date = this.toDate(communication?.scheduledAt);
      const now = new Date();
      if (date < now) {
        alert(`You Can't Edit This Communication`);
        return
      }
    }

    const form = this.from.group({
        docid: [communication?.docid],
        title: [communication?.title ?? '', { validators: [Validators.required], update: "change" }],
        date: [this.toDate(communication?.date), { validators: [Validators.required], update: "change" }],
        eventref: [communication?.eventref?.id ?? null, { validators: [Validators.required], update: "change" }],
        type: [communication?.type ?? null],
        emailtemplate: communication?.emailtemplate ?  this.buildEmailTemplateGroup(communication?.emailtemplate) : [null],
        watitemplate: communication?.watitemplate ? this.buildWatiTemplateGroup(communication?.watitemplate) : [null],
        apptemplate: [communication?.apptemplate ?? null],
        savedfilter : [communication?.savedfilter ?? null ],

        // search 
        emailsearch : '',
        eventsearch : '',

        isScheduled : [communication?.scheduled ?? false],
        scheduleDate : [null],
        scheduleHour : [null],
        scheduleMinute : [null],
        schedulePeriod : [null]
    });

    this.setScheduledDateTime(form , communication?.scheduledAt);
    console.log('email data model : ' , communication?.emailtemplate?.datamodel)
    if (communication?.emailtemplate?.datamodel) {
      const { variables } = this.parseDataModel(communication?.emailtemplate?.datamodel)
      this.syncVariables(form , variables);
    }

    this.communicationForm.push(form);
    this.communicationFormMode = 'edit';
    this.openCommunicationPopUp();
    // this.commnunicationGridPlanner.nativeElement.scrollTo({
    //   top: 0,
    //   behavior: 'smooth'
    // })
  }
  
  // to handel day cell click
  onCommunicationAddClick(date: Date) {
    this.communicationForm.push(
      this.from.group({
        docid: [doc(collection(this.firestore, 'communication planner')).id],
        title: ['', { validators: [Validators.required], update: "change" }],
        date: [date instanceof Date ? date : null, { validators: [Validators.required], update: "change" }],
        eventref: [this.selectedEvent ? this.selectedEvent : null, { validators: [Validators.required], update: "change" }],
        type: 'event',
        emailtemplate: [null],
        watitemplate: [null],
        apptemplate: [null],
        savedfilter : [null],

        // search
        emailsearch : '',
        eventsearch : '',

        isScheduled : [false],
        scheduleDate : [null],
        scheduleHour : [null],
        scheduleMinute : [null],
        schedulePeriod : [null]
      })
    );
    this.communicationFormMode = 'add';
    this.openCommunicationPopUp();
  }

  onCommunicationDuplicate(communication : any) {
    if ([null , undefined ,''].includes(communication)) {
      alert('please select the communication to duplicate');
      return
    }
    const form = this.from.group({
        docid: [doc(collection(this.firestore, 'communication planner')).id],
        title: [communication?.title ?? '', { validators: [Validators.required], update: "change" }],
        date: [this.toDate(communication?.date) , { validators: [Validators.required], update: "change" }],
        eventref: [communication?.eventref?.id ?? null, { validators: [Validators.required], update: "change" }],
        type: [communication?.type ?? null],
        emailtemplate: communication?.emailtemplate ?  this.buildEmailTemplateGroup(communication?.emailtemplate) : [null],
        watitemplate: communication?.watitemplate ? this.buildWatiTemplateGroup(communication?.watitemplate) : [null],
        apptemplate: [communication.apptemplate ?? null],
        savedfilter : [communication.savedfilter ?? null],

        // search
        emailsearch : '',
        eventsearch : '',

        isScheduled : [false],
        scheduleDate : [null],
        scheduleHour : [null],
        scheduleMinute : [null],
        schedulePeriod : [null]
    })
    if (communication.emailtemplate?.datamodel) {
      this.syncVariables(form, this.parseDataModel(communication.emailtemplate.datamodel).variables);
    }
    this.communicationForm.push(form);
    this.communicationFormMode = 'add';
    this.openCommunicationPopUp();
  }

  showAddButtonInDateCell(date : Date){
    return this.today <= date;
  }

  dateFilter = (date: Date | null): boolean => {
    if (!date) {
      return false;
    }

    return this.today <= date;
  };

  // function to clear form
  clearForm() {
    this.dialog.closeAll()
    this.communicationForm.clear();
    this.communicationFormMode = null;
    this.emailTempHelperMap = {};
    this.communicationFormTab = 'email';
  }

  getFilteredEmailTemplates(emailSearch = ''){
    const search = emailSearch?.trim().toLocaleLowerCase() ?? '';
    if (search.length > 0) {
      return this.emailTemplates.filter((template) => {
        const name = template?.templatename?.trim()?.toLocaleLowerCase() ?? '';

        return name.includes(search);
      });
    }
    return [...this.emailTemplates]; 
  }


  // ==================== DATA LOAD AND FILTERS ====================

  // load communication planner
  fetchCommunicationPlanner() {
    this.loadingStatus.communicationPlanner = true;
    let { start, end } = this.getCurrentMonthDateRange();

    const q = query(collection(this.firestore, 'communication planner'), where('date', '>=', Timestamp.fromDate(start)), where('date', '<=', Timestamp.fromDate(end)), orderBy('date', 'desc'));

    if (this.subscriptions['communicationPlanner']?.unsubscribe) {
      this.subscriptions['communicationPlanner']?.unsubscribe();
    };

    this.subscriptions['communicationPlanner'] = collectionData(q).subscribe((communicationSnapShot) => {
      const dateBasedMap = {};
      const eventBasedGroupMap = {};
      this.communicationPlanner = communicationSnapShot;
      communicationSnapShot.forEach((communication) => {
        if (!this.applyFilter(communication)) { return }
        
        // Communication table
        const communicationDate: Date = communication['date']?.toDate() ?? 'Unknown';
        const key = communicationDate.toLocaleDateString();
        if (Object.hasOwn(dateBasedMap, key)) {
          dateBasedMap[key].push(communication);
        } else {
          dateBasedMap[key] = [communication];
        }

        // library event based
        const eventId = communication['eventref']?.id ?? 'Unknown';
        if (Object.hasOwn(eventBasedGroupMap, eventId)) {
          eventBasedGroupMap[eventId].push(communication);
        } else {
          eventBasedGroupMap[eventId] = [communication];
        }

      });
      this.dateBasedMap = dateBasedMap;
      this.eventBasedGroupMap = eventBasedGroupMap;
      this.loadingStatus.communicationPlanner = false;
    });
  }

  // function to apply filter
  applyFilter(communication) {
    const search = this.communicationSearch?.trim()?.toLowerCase();
    if (this.selectedEvent !== null) {
      const eventId = communication?.eventref?.id ?? null;
      if (this.selectedEvent !== eventId) {
        return false;
      }
    }

    if (search.length > 0) {
      const communicationTitle = communication?.title?.toLowerCase() ?? '';
      const emailTemplate = this.emailTemplateMap[communication?.emailtemplate?.docid ?? '']?.templatename?.toLowerCase() ?? '';
      const watiTemplate = this.watiTemplateMap[communication?.watitemplate?.templateid ?? '']?.templatename?.toLowerCase() ?? '';
      const appNotification = this.appNotificationTemplateMap[communication?.apptemplate?.docid ?? '']?.title?.toLowerCase() ?? '';

      if (!(communicationTitle.includes(search) || emailTemplate.includes(search) || watiTemplate.includes(search) || appNotification.includes(search))) {
        return false
      }
    }

    if (this.selectedParticipant?.length > 0) {
      const participants : Set<string> = new Set();
      let hasParticipant = false;
      const email = this.communicationEmailLog[communication?.docid ?? ''] ?? [];
      const wati = this.communicationwatilLog[communication?.docid ?? ''] ?? [];

      for (const archieve of email) {
        const pidList = archieve?.profileid ?? [];
        for (const pid of pidList) {
          participants.add(pid);
        }
      }

      for (const archieve of wati) {
        const pidList = archieve?.profileid ?? [];
        for (const pid of pidList) {
          participants.add(pid);
        }
      }

      // console.log(participants)
      for (const pid of this.selectedParticipant) {
        if (participants.has(pid)) {
          hasParticipant = true;
          break
        }
      }

      if (!hasParticipant) {
        return false
      }

    }

    return true
  }

  // function to filter communication
  filterCommunications() {
    const dateBasedMap = {};
    const eventBasedGroupMap = {};
    this.communicationPlanner.forEach((communication) => {

      if (!this.applyFilter(communication)) {
        return
      }

      // Communication table
      const communicationDate: Date = communication['date']?.toDate() ?? 'Unknown';
      const key = communicationDate.toLocaleDateString();
      if (Object.hasOwn(dateBasedMap, key)) {
        dateBasedMap[key].push(communication);
      } else {
        dateBasedMap[key] = [communication];
      }

      // library event based
      const eventId = communication['eventref']?.id ?? 'Unknown';
      if (Object.hasOwn(eventBasedGroupMap, eventId)) {
        eventBasedGroupMap[eventId].push(communication);
      } else {
        eventBasedGroupMap[eventId] = [communication];
      }

    });

    this.eventBasedGroupMap = eventBasedGroupMap;
    this.dateBasedMap = dateBasedMap;
  }

  // function to load archive data for current month
  subscribeCommunicationToCurrentMonth() {
    const { start, end } = this.getCurrentMonthDateRange();

    const emailQuery = query(collection(this.firestore, 'email archive'), where('date', '>=', Timestamp.fromDate(start)), where('date', '<=', Timestamp.fromDate(end)))
    const watiQuery = query(collection(this.firestore, 'wati archive'), where('date', '>=', Timestamp.fromDate(start)), where('date', '<=', Timestamp.fromDate(end)))
    const appNotificationQuery = query(collection(this.firestore, 'notificationrecord'), where('date', '>=', Timestamp.fromDate(start)), where('date', '<=', Timestamp.fromDate(end)))

    this.subscriptions['email archive'] = collectionData(emailQuery).subscribe((email) => {
      this.currentMonthEmail = [...email];
      this.fetchEmailArchieve();
    });
    this.subscriptions['wati archive'] = collectionData(watiQuery).subscribe((wati) => {
      this.currentMonthWati = [...wati];
      this.fetchWatiArchieve();
    });
    this.subscriptions['notificationrecord'] = collectionData(appNotificationQuery).subscribe((app) => {
      this.currentMonthAppNotification = [...app];
      this.fetchAppNotification();
    });
  }

  // fetch events
  async fetchEvents() {
    const eventsList = [];
    const eventMap = {};
    const upcomingEvents = [];
    const today = new Date();
    const q = query(collection(this.firestore, 'event collection'));
    const eventsSnap = await getDocs(q);

    eventsSnap.docs.forEach((doc) => {
      const event = doc.data();
      const eventStartDate = this.toDate(event['start_date']);
      event['docid'] = doc.id;
      eventMap[doc.id] = event;
      eventsList.push(event);

      if (today < eventStartDate) {
        upcomingEvents.push(event)
      }
    });

    this.eventList = eventsList;
    this.eventMap = eventMap;
    this.upcomingEvents = upcomingEvents;
  }


  // fetch email archive data
  async fetchEmailArchieve() {
    this.loadingStatus.emailArchieve = true;
    const { start, end } = this.getCurrentMonthDateRange();
    const emailQuery = query(collection(this.firestore, 'email archive'), where('date', '>=', Timestamp.fromDate(start)), where('date', '<=', Timestamp.fromDate(end)))
    
    if (this.subscriptions['email archive']) {
      this.subscriptions['email archive'].unsubscribe();
    }

    if (this.isCurrentMonth()) {
      this.subscriptions['email archive'] = collectionData(emailQuery).subscribe((email) => {
        this.processEmailArchieve(email);
        this.loadingStatus.emailArchieve = false;
      });
    } else {
      const emailSnap = await getDocs(emailQuery);
      const emails = emailSnap.docs.map((doc) => doc.data());
      this.processEmailArchieve(emails)
      this.loadingStatus.emailArchieve = false;
    }
  }

  processEmailArchieve(emails){
    const communicationEmailLog = {};
    const emailArchieve = {}

    for (const email of emails) {
      const date = email['date']?.toDate();
      const key = date?.toLocaleDateString() ?? 'Unknown';
      const communicationDocid = email['communicationplannerid'] ?? null;

      if (Object.hasOwn(emailArchieve, key)) {
        emailArchieve[key].push(email);
      } else {
        emailArchieve[key] = [email];
      }

      if (communicationDocid) {
        communicationEmailLog[communicationDocid] = communicationEmailLog[communicationDocid] ?? [];
        communicationEmailLog[communicationDocid].push(email);
      }
    }

    this.emailArchieve = emailArchieve;
    this.communicationEmailLog = communicationEmailLog;
  }

  // fetch wati archieve data
  async fetchWatiArchieve() {
    this.loadingStatus.watiArchieve = true;
    const { start, end } = this.getCurrentMonthDateRange();
    const watiQuery = query(collection(this.firestore, 'wati archive'), where('date', '>=', Timestamp.fromDate(start)), where('date', '<=', Timestamp.fromDate(end)))

    if (this.subscriptions['wati archive']) {
      this.subscriptions['wati archive']?.unsubscribe();
    }

    if (this.isCurrentMonth()) {
      this.subscriptions['wati archive'] = collectionData(watiQuery).subscribe((wati) => {
        this.processWatiArchieve(wati);
        this.loadingStatus.watiArchieve = false;
      });
    } else {
      const watiSnap = await getDocs(watiQuery);
      const wati = watiSnap.docs.map((doc) => doc.data());
      this.processWatiArchieve(wati)
      this.loadingStatus.watiArchieve = false;
    }

  }

  processWatiArchieve(watiList){
    const watiArchieve = {};
    const communicationwatilLog = {};

    for (const wati of watiList) {
      const date = wati['date']?.toDate();
      const key = date?.toLocaleDateString() ?? 'Unknown';
      const communicationDocid = wati['communicationplannerid'] ?? null;

      if (Object.hasOwn(watiArchieve, key)) {
        watiArchieve[key].push(wati);
      } else {
        watiArchieve[key] = [wati];
      }

      if (communicationDocid) {
        communicationwatilLog[communicationDocid] = communicationwatilLog[communicationDocid] ?? [];
        communicationwatilLog[communicationDocid].push(wati);
      }
    }

    this.watiArchieve = watiArchieve;
    this.communicationwatilLog = communicationwatilLog;
  }

  // fetch app archive data
  async fetchAppNotification() {
    this.loadingStatus.appNotitication = true;
    const { start, end } = this.getCurrentMonthDateRange();
    const appNotificationQuery = query(collection(this.firestore, 'notificationrecord'), where('date', '>=', Timestamp.fromDate(start)), where('date', '<=', Timestamp.fromDate(end)))

    if (this.subscriptions['notificationrecord']) {
      this.subscriptions['notificationrecord'].unsubscribe();
    }

    if (this.isCurrentMonth()) {
      this.subscriptions['notificationrecord'] = collectionData(appNotificationQuery).subscribe((app) => {
        this.processAppNotification(app);
        this.loadingStatus.appNotitication = false;
      });
    } else {
      const appNotificationSnap = await getDocs(appNotificationQuery);
      const appNotificationArray = appNotificationSnap.docs.map((doc) => doc.data());
      this.processAppNotification(appNotificationArray);
      this.loadingStatus.appNotitication = false;
    }
  }

  processAppNotification(appNotificationArray) {
    const appNotitication = {};
    const communicationAppNotificationLog = {};

    for (const app of appNotificationArray) {
      const date = app['date']?.toDate();
      const key = date?.toLocaleDateString() ?? 'Unknown';
      const communicationDocid = app['communicationplannerid'] ?? null;

      if (Object.hasOwn(appNotitication, key)) {
        appNotitication[key].push(key);
      } else {
        appNotitication[key] = [app];
      }
      if (communicationDocid) {
        communicationAppNotificationLog[communicationDocid] = communicationAppNotificationLog[communicationDocid] ?? [];
        communicationAppNotificationLog[communicationDocid].push(app);
      }
    }

    this.appNotitication = appNotitication;
    this.communicationAppNotificationLog = communicationAppNotificationLog;
  }

  // fetch email templates
  async fetchEmailTemplates() {
    const q = query(
      collection(this.firestore, 'email templates'),
      where('postmarkstatus', '==', 'approved'),
      where('templatevalidated', '==', true),
      where('templatestatus', '!=', 'rejected'),
      where('type', '==', 'email'),
    );
    const emailTemplates = [];
    const emailTemplateMap = {}

    const templatesSnap = await getDocs(q);

    templatesSnap.docs.forEach((templateDoc) => {
      const template = templateDoc.data();
      emailTemplateMap[templateDoc.id] = template;
      emailTemplates.push(template);
    });

    this.emailTemplates = emailTemplates;
    this.emailTemplateMap = emailTemplateMap;
  }

  // fetch email logs
  async fetchEmailLogs(emailArchieveId: string) {
    const logsQuery = query(
      collection(this.firestore, 'email logs'),
      where('emailarchiveid', '==', emailArchieveId)
    );

    const snapshot = await getDocs(logsQuery);

    return snapshot.docs.map((doc) => ({ ...doc.data(), docid: doc.id } as EmailLog))
  }

  // fetch wati templates
  async fetchWatiTemplates() {
    const q = query(collection(this.firestore, 'wati templates'));
    const watiTemplateMap = {}
    const templatesSnap = await getDocs(q);
    templatesSnap.docs.forEach((templateDoc) => {
      const template = templateDoc.data();
      watiTemplateMap[template['templateid']] = template;
    });
    this.watiTemplateMap = watiTemplateMap;
  }

  async fetchAppNotificationTemplates() {
    const q = query(collection(this.firestore, 'savednotifications'));
    const appNotificationTemplate = [];
    const appNotificationTemplateMap = {}
    const templatesSnap = await getDocs(q);
    templatesSnap.docs.forEach((templateDoc) => {
      const template = templateDoc.data();
      template['docid'] = templateDoc.id;
      appNotificationTemplate.push(template);
      appNotificationTemplateMap[templateDoc.id] = template;
    });
    this.appNotificationTemplate = appNotificationTemplate;
    this.appNotificationTemplateMap = appNotificationTemplateMap;
  }

  // load wati templates from all server
  async loadTemplatesFromAllServers() {
    this.watiTemplateLoading = true;
    let watiData: Record<string, any> = {};
    const watiDoc = await getDoc(doc(this.firestore, 'classify', 'wati'));
    if (watiDoc.exists()) {
      watiData = watiDoc.data();
      this.serverUrls = Object.keys(watiData);
      this.authService.openSnackBar(`Fetching ${this.serverUrls.length} - Servers Templates`, 'OK', 600);
    } else { this.authService.openSnackBar('No Wati Server Found', 'OK', 600); this.watiTemplateLoading = false; return; }

    forkJoin(this.serverUrls.map(sid => this.watiService.getTemplates(sid, watiData))).subscribe({
      next: (responses: any[][]) => {
        this.watiTemplates = [];
        responses.forEach((templates, idx) => {
          const sid = this.serverUrls[idx], cfg = watiData[sid];
          templates.filter(t => t.status?.toLowerCase() === 'approved').forEach(t => {
            t.serverid = sid; t.servername = cfg.watiname; t.serverurl = cfg.endpoint;
            this.watiTemplates.push(t);
          });
        });
        this.watiTemplates.sort((a, b) => b['lastModified'] - a['lastModified']);
        this.applyFiltersAndLimit();
        this.watiTemplateLoading = false;
      },
      error: () => { this.snackBar.open('Error loading templates', 'Close', { duration: 3000 }); this.watiTemplateLoading = false; }
    });
  }

  applyFiltersAndLimit() {
    let filtered = [...this.watiTemplates];

    if (this.searchTemplate.trim()) {
      const s = this.searchTemplate.toLowerCase();
      filtered = filtered.filter(t =>
        t.elementName?.toLowerCase().includes(s) ||
        t.category?.toLowerCase().includes(s) ||
        t.servername?.toLowerCase().includes(s) ||
        t.bodyOriginal?.toLowerCase().includes(s));
    }

    this.filteredTemplates = filtered;
    this.hasMoreTemplates = filtered.length > this.DISPLAY_LIMIT;
    this.displayTemplates = filtered.slice(0, this.DISPLAY_LIMIT);
  }

  onSearchTemplate() { this.iswatiSearching = true; this.searchSubject.next(this.searchTemplate); }
  filterTemplates() { this.applyFiltersAndLimit(); }
  loadMoreTemplates() {
    const n = this.displayTemplates.length;
    this.displayTemplates = [...this.displayTemplates, ...this.filteredTemplates.slice(n, n + this.DISPLAY_LIMIT)];
    this.hasMoreTemplates = this.displayTemplates.length < this.filteredTemplates.length;
  }

  private persistFavourites() {
    localStorage.setItem(FAVOURITES_KEY, JSON.stringify(this.favouriteTemplates));
    this.favouriteIds = new Set(this.favouriteTemplates.map((t: any) => this.favouriteKey(t)));
  }

  private favouriteKey(t: any): string { return `${t.elementName}__${t.serverid ?? t.servername ?? ''}`; }
  isFavourite(t: any): boolean { return this.favouriteIds.has(this.favouriteKey(t)); }

  toggleFavourite(event: Event, t: any) {
    event.stopPropagation();
    const key = this.favouriteKey(t);
    if (this.favouriteIds.has(key)) {
      if (!confirm('Remove from Favourites?')) return;
      this.favouriteTemplates = this.favouriteTemplates.filter(f => this.favouriteKey(f) !== key);
      this.snackBar.open('Removed from favourites', 'Close', { duration: 2000 });
    } else {
      this.favouriteTemplates = [t, ...this.favouriteTemplates];
      this.snackBar.open('Added to favourites ★', 'Close', { duration: 2000 });
    }
    this.persistFavourites();
  }

  getTemplatesCountInfo(): string {
    if (this.watiTemplateLoading) return 'Loading…';
    if (this.iswatiSearching) return 'Searching…';
    return `Showing ${this.displayTemplates.length} of ${this.filteredTemplates.length} templates`;
  }

  async onWatiTemplateChange(form : FormGroup , event: any) {
    this.isWatiTemplateAvailable = false;
    try {

      const watiSelectedTemplate = this.displayTemplates.find((t)=>t.id === event.value);
      const template = this.watiTemplateMap[event.value] ?? null
      const watiTemp = this.buildWatiTemplateGroup({ excelFile: this.watiSheet(form) });
      if (template) {
        this.isWatiTemplateAvailable = true;
        const params = [];
        const body: string = watiSelectedTemplate?.bodyOriginal ?? watiSelectedTemplate['textbody'] ?? watiSelectedTemplate['htmlbody'] ?? '';
        if (watiSelectedTemplate['customParams']) {
          watiSelectedTemplate['customParams'].forEach((e: any) => params.push(e['paramName']))
        }
        
        watiTemp?.patchValue({
          docid: template['docid'] ?? null,
          templateid: template['templateid'] ?? null,
          // the WATI template NAME: sendWatiBroadCast sends `wati archive.watitemplateid` as template_name.
          // `wati templates` docs carry it as templatename (no watitemplateid), so fall back like wati-input does.
          watitemplateid: template['watitemplateid'] || watiSelectedTemplate?.['elementName'] || template['templatename'] || null,
          params : params,
        });
        
        form.setControl('watitemplate' , watiTemp);
        this.initParamConfig(form , this.parseTemplateParams(body || '') , watiSelectedTemplate['header']?.['headerOriginal'] ?? '');
      } else {
        this.isWatiTemplateAvailable = false;
        watiTemp.patchValue({ docid: null, templateid: '', watitemplateid: '' });
        watiTemp.setControl('templateParams', this.from.array([]));
        alert('Wati template is not available');
        return
      }
    } catch (e) { console.error(e); this.isWatiTemplateAvailable = false; alert('Wati template is not available') }
  }

  getFormattedPreviewHtml(selectedWatiTemplate): string {
    if (!selectedWatiTemplate?.['htmlbody']) return '';
    let body: string = selectedWatiTemplate['htmlbody'];
    body = body.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    body = body.replace(/\*([^*\n]+)\*/g, '<strong>$1</strong>').replace(/_([^_\n]+)_/g, '<em>$1</em>').replace(/\n/g, '<br>');
    return body;
  }

  // wati metrics
  getSentCount(record: any): number {
    return record.sent?.length || 0;
  }

  getPendingCount(record: any): number {
    const sent = record.sent?.length || 0;
    const failed = record.failed?.length || 0;
    const total = record.numbers?.length || 0;
    return Math.max(0, total - sent - failed);
  }

  getFailedCount(record: any): number {
    return record.failed?.length || 0;
  }

  openBroadcast(selected) {
    console.log(selected);
    let url = `https://live-${selected['serverid']}.wati.io/17187/history/`;
    window.open(url, '_blank')
  }

  // wati log popup
  openParticipantsPopupWati(record: any) {
    this.selectedRecord.set(record);
    this.initializeParticipants(record);
    this.showParticipantsPopup.set(true);
  }

  closeParticipantsPopup() {
    this.showParticipantsPopup.set(false);
    this.selectedRecord.set(null);
    this.participantSearchText = '';
    this.filteredWatiParticipants = [];
    this.allWatiParticipants = [];
    this.heldParticipants = [];
    this.filteredHeldParticipants = [];
  }

  filterParticipants() {
    this.filterHeldParticipants();
    if (!this.participantSearchText.trim()) {
      this.filteredWatiParticipants = [...this.allWatiParticipants];
      return;
    }

    const searchTerm = this.participantSearchText.toLowerCase();
    this.filteredWatiParticipants = this.allWatiParticipants.filter(participant =>
      participant.name.toLowerCase().includes(searchTerm) ||
      participant?.phone.includes(searchTerm)
    );
  }

  initializeParticipants(record: any) {
    const numbers = record.numbers || [];
    const numberMap = record.numbermap || {};

    this.allWatiParticipants = numbers.map((phone: string) => ({
      phone,
      name: numberMap[phone] || 'Unknown'
    }));

    this.filteredWatiParticipants = [...this.allWatiParticipants];

    // Profiles excluded by the delivery-hold filter. They are not in `numbers`, so
    // they cannot appear in the list above — hence a separate section, not a badge.
    const held: string[] = record.communicationhold || [];
    this.heldParticipants = held.map((pid: string) => ({
      profileid: pid,
      name: this.mapProfile[pid]?.['name'] || 'Unknown',
      email: this.mapProfile[pid]?.['email'] || '',
      phone: this.mapProfile[pid]?.['number'] || ''
    }));
    this.filteredHeldParticipants = [...this.heldParticipants];
  }

  private filterHeldParticipants() {
    const term = this.participantSearchText.toLowerCase().trim();
    this.filteredHeldParticipants = term
      ? this.heldParticipants.filter(p =>
        p.name.toLowerCase().includes(term) ||
        p.email.toLowerCase().includes(term) ||
        p.phone.includes(term))
      : [...this.heldParticipants];
  }

  getParticipantWatiStatus(phone: string): string {
    const record = this.selectedRecord();
    if (!record) return 'pending';

    if (record.sent?.includes(phone.toString())) return 'sent';
    if (record.failed?.includes(phone.toString())) return 'failed';
    return 'pending';
  }

  // to handel sending communication
  onSendCommunication(communication) {
    const selectedComm = communication?.docid
    if (selectedComm === this.selectedCommunication?.docid) {
      this.refresPage();
      this.selectedCommunication = null;
    } else {
      this.selectedCommunication = communication;
      setTimeout(() => this.commnunicationGridPlanner.nativeElement.scrollTo({
        top: 0,
        behavior: 'smooth'
      }), 1000)
    }
  }

  // event based communication group
  getEventGroupKeys() {
    const eventId = Object.keys(this.eventBasedGroupMap);

    eventId.sort((a, b) => {
      if (a === 'unknown') return 1;
      if (b === 'unknown') return -1;

      const dateA = this.toDate(this.eventMap[a]?.end_date);
      const dateB = this.toDate(this.eventMap[b]?.end_date);

      if (!dateA && !dateB) return 0;
      if (!dateA) return 1;
      if (!dateB) return -1;

      return new Date(dateB).getTime() - new Date(dateA).getTime();
    });
    return eventId
  }

  // event communications
  getEventCommunications(eventId: string) {
    if (![null, undefined, ''].includes(eventId)) {
      return this.eventBasedGroupMap[eventId] ?? [];
    }
    return [];
  }

  // get current data range
  getCurrentMonthDateRange() {
    const start = new Date(this.displayedMonth);
    const end = new Date(this.displayedMonth);

    start.setDate(1)
    start.setHours(0, 0, 0, 0);

    end.setMonth(end.getMonth() + 1);
    end.setDate(0);
    end.setHours(23, 59, 59, 999);

    return {
      start, end
    }
  };

  // get selected email
  getSelectedEmail(templateId) {
    if ([null, undefined, ''].includes(templateId)) { return null }
    return this.emailTemplateMap[templateId];
  }

  // navigate to create email template
  navigateToCreateEmail() {
    this.dialog.closeAll()
    this.router.navigateByUrl('/email-templates')
  }

  getDaysOffset(dateA: Date | null, dateB: Date | null) {
    if (!dateA || !dateB) { return null }
    const DateAtime = dateA?.getTime() ?? 0;
    const DateBtime = dateB?.getTime() ?? 0;
    const offset = DateBtime - DateAtime;
    const days = offset / (1000 * 60 * 60 * 24);
    return Math.floor(days)
  }

  getDaysFormat(date: any, eventStartDate: any) {
    const dateA = this.toDate(date);
    const dateB = this.toDate(eventStartDate);

    if (!dateA || !dateB) {
      return 'N/A'
    }
    const offset = Math.floor(this.getDaysOffset(dateA, dateB));
    if (offset > 0) {
      return `${offset} days before`
    } else if (offset < 0) {
      return `${Math.abs(offset)} days after`
    } else {
      return `Event Day`
    }
  }

  // emailTempHelper helpers

  sanitizeHTML(html: string) { return this.sanitizer.bypassSecurityTrustHtml(html); }

  toDate(value: any): Date | null {
    if (!value) return null;
    if (value instanceof Date) return value;
    if (typeof value?.toDate === 'function') return value.toDate();
    const date = new Date(value);
    return isNaN(date.getTime()) ? null : date;
  }

  onEventChipClick(eventId: string) {
    if (this.selectedEvent == eventId) {
      this.selectedEvent = null;
    } else {
      this.selectedEvent = eventId;
    }
    this.filterCommunications()
  }

  toggleCommunications(docid) {
    if (!docid) { return }
    if (this.openedCommunications.includes(docid)) {
      this.openedCommunications = this.openedCommunications.filter((id) => id !== docid);
    } else {
      this.openedCommunications.push(docid);
    }
  }

  onCummunicationClick(comm) {
    this.expandedCommunication = null;
    this.onActiveTabChange('library');
    this.toggleCommunications(comm?.docid);
    setTimeout(() => this.scrollToCommunication(comm?.docid))
  }

  scrollToCommunication(commId: string): void {
    const element = document.getElementById(commId);
    if (!element) {
      console.warn(`Element with ID ${commId} not found.`);
      return;
    }
    const container = this.commnunicationGridPlanner.nativeElement;
    if (container) {
      const containerRect = container.getBoundingClientRect();
      const elementRect = element.getBoundingClientRect();
      const scrollTop =
        container.scrollTop +
        (elementRect.top - containerRect.top);
      container.scrollTo({
        top: scrollTop - 130,
        behavior: 'smooth'
      });
    }
  }

  // ==================== UNIFIED PARTICIPANTS POPUP ====================

  async openParticipantsPopup(record: any, initialStatusFilter: string = 'all') {
    this.selectedArchiveForPopup = record;
    this.selectedStatusFilters = [initialStatusFilter];
    this.participantSearchFilter = '';

    record['logs'] = await this.fetchEmailLogs(record?.docid);
    console.log(record)
    // Build participants list from logs and archive data
    this.buildParticipantsList(record);

    // Apply initial filter
    this.filterParticipantsInPopup();

    this.showParticipantsModal = true;
  }

  private buildParticipantsList(record: any): void {
    this.allParticipants = [];
    const logs: EmailLog[] = record.logs || [];
    const rawRecipients = record.emailid || [];
    const allRecipients: string[] = (Array.isArray(rawRecipients) ? rawRecipients : [rawRecipients])
      .filter((r: any): r is string => typeof r === 'string' && r.trim() !== '');
    // Create a map to track each participant's statuses
    const participantMap = new Map<string, Participant>();

    // Initialize all recipients
    allRecipients.forEach((emailOrProfileId: string) => {
      const email = emailOrProfileId.trim().toLowerCase();
      const profileId = record.emailmap?.[emailOrProfileId] || null;
      const profile = profileId ? this.mapProfile[profileId] : this.findProfileByEmail(email);

      participantMap.set(email, {
        email: emailOrProfileId,
        profileid: profileId || profile?.id,
        name: profile?.name || 'Unknown',
        statuses: {
          sent: false,
          delivery: false,
          open: false,
          click: false,
          bounce: false,
          subscriptionchange: false,
          failed: false,
          notSent: true // Initially true, will be set to false if sent
        },
        statusTimestamps: {},
        lastActivity: null
      });
    });

    // Process logs to update statuses
    logs.forEach(log => {
      const email = log.email?.toLowerCase();
      if (!email) return;

      let participant = participantMap.get(email);

      // If participant doesn't exist (email from log not in original recipients), add them
      if (!participant) {
        const profile = this.findProfileByEmail(email);
        participant = {
          email: log.email,
          profileid: log.profileid || profile?.id,
          name: profile?.name || 'Unknown',
          statuses: {
            sent: false,
            delivery: false,
            open: false,
            click: false,
            bounce: false,
            subscriptionchange: false,
            failed: false,
            notSent: true
          },
          statusTimestamps: {},
          lastActivity: null
        };
        participantMap.set(email, participant);
      }

      // Update status based on log
      const status = log.msgstatus?.toLowerCase();
      switch (status) {
        case 'sent':
          participant.statuses.sent = true;
          participant.statuses.notSent = false;
          participant.statusTimestamps.sent = log.timestamp;
          break;
        case 'delivery':
        case 'delivered':
          participant.statuses.delivery = true;
          participant.statusTimestamps.delivery = log.timestamp;
          break;
        case 'open':
        case 'opened':
          participant.statuses.open = true;
          participant.statusTimestamps.open = log.timestamp;
          break;
        case 'click':
        case 'clicked':
          participant.statuses.click = true;
          participant.statusTimestamps.click = log.timestamp;
          break;
        case 'bounce':
        case 'bounced':
          participant.statuses.bounce = true;
          participant.statusTimestamps.bounce = log.timestamp;
          break;
        case 'subscriptionchange':
        case 'unsubscribe':
        case 'unsubscribed':
          participant.statuses.subscriptionchange = true;
          participant.statusTimestamps.subscriptionchange = log.timestamp;
          break;
        case 'failed':
        case 'error':
          participant.statuses.failed = true;
          participant.statusTimestamps.failed = log.timestamp;
          break;
      }

      // Update last activity
      if (log.timestamp) {
        if (!participant.lastActivity || log.timestamp > participant.lastActivity) {
          participant.lastActivity = log.timestamp;
        }
      }
    });

    this.allParticipants = Array.from(participantMap.values());

    // Profiles excluded by the delivery-hold filter. They are not in `emailid`, so they
    // cannot appear in the list above — hence a separate section, not a badge.
    const held: string[] = record.communicationhold || [];
    this.heldParticipants = held.map((pid: string) => ({
      profileid: pid,
      name: this.mapProfile[pid]?.['name'] || 'Unknown',
      email: this.mapProfile[pid]?.['email'] || ''
    }));

    // Calculate status counts
    this.calculateParticipantStatusCounts();
  }

  private findProfileByEmail(email: string): any {
    const emailLower = email.toLowerCase();
    for (const profileId of Object.keys(this.mapProfile)) {
      const profile = this.mapProfile[profileId];
      if (profile.email?.toLowerCase() === emailLower) {
        return { ...profile, id: profileId };
      }
    }
    return null;
  }

  private calculateParticipantStatusCounts(): void {
    this.participantStatusCounts = {
      sent: 0,
      delivery: 0,
      open: 0,
      click: 0,
      bounce: 0,
      subscriptionchange: 0,
      failed: 0,
      notSent: 0,
      total: this.allParticipants.length
    };

    this.allParticipants.forEach(p => {
      if (p.statuses.sent) this.participantStatusCounts.sent++;
      if (p.statuses.delivery) this.participantStatusCounts.delivery++;
      if (p.statuses.open) this.participantStatusCounts.open++;
      if (p.statuses.click) this.participantStatusCounts.click++;
      if (p.statuses.bounce) this.participantStatusCounts.bounce++;
      if (p.statuses.subscriptionchange) this.participantStatusCounts.subscriptionchange++;
      if (p.statuses.failed) this.participantStatusCounts.failed++;
      if (p.statuses.notSent) this.participantStatusCounts.notSent++;
    });
  }

  toggleStatusFilter(statusValue: string): void {
    if (statusValue === 'all') {
      this.selectedStatusFilters = ['all'];
    } else {
      // Remove 'all' if selecting specific status
      const allIndex = this.selectedStatusFilters.indexOf('all');
      if (allIndex > -1) {
        this.selectedStatusFilters.splice(allIndex, 1);
      }

      const index = this.selectedStatusFilters.indexOf(statusValue);
      if (index > -1) {
        this.selectedStatusFilters.splice(index, 1);
        // If no filters selected, default to 'all'
        if (this.selectedStatusFilters.length === 0) {
          this.selectedStatusFilters = ['all'];
        }
      } else {
        this.selectedStatusFilters.push(statusValue);
      }
    }

    this.filterParticipantsInPopup();
  }

  isStatusFilterActive(statusValue: string): boolean {
    return this.selectedStatusFilters.includes(statusValue);
  }

  filterParticipantsInPopup(): void {
    let filtered = [...this.allParticipants];

    // Apply status filters
    if (!this.selectedStatusFilters.includes('all')) {
      filtered = filtered.filter(participant => {
        return this.selectedStatusFilters.some(status => {
          switch (status) {
            case 'sent': return participant.statuses.sent;
            case 'delivery': return participant.statuses.delivery;
            case 'open': return participant.statuses.open;
            case 'click': return participant.statuses.click;
            case 'bounce': return participant.statuses.bounce;
            case 'subscriptionchange': return participant.statuses.subscriptionchange;
            case 'failed': return participant.statuses.failed;
            case 'notSent': return participant.statuses.notSent;
            default: return true;
          }
        });
      });
    }

    // Apply search filter
    if (this.participantSearchFilter.trim()) {
      const searchLower = this.participantSearchFilter.toLowerCase();
      filtered = filtered.filter(participant =>
        participant.email.toLowerCase().includes(searchLower) ||
        participant.name?.toLowerCase().includes(searchLower) ||
        participant.profileid?.toLowerCase().includes(searchLower)
      );
    }

    this.filteredParticipants = filtered;
  }

  onParticipantSearchChange(): void {
    this.filterParticipantsInPopup();
  }

  closeParticipantsModal(): void {
    this.showParticipantsModal = false;
    this.selectedArchiveForPopup = null;
    this.allParticipants = [];
    this.heldParticipants = [];
    this.filteredParticipants = [];
    this.participantSearchFilter = '';
    this.selectedStatusFilters = ['all'];
  }

  getParticipantStatusBadges(participant: Participant): string[] {
    const badges: string[] = [];
    if (participant.statuses.sent) badges.push('sent');
    if (participant.statuses.delivery) badges.push('delivery');
    if (participant.statuses.open) badges.push('open');
    if (participant.statuses.click) badges.push('click');
    if (participant.statuses.bounce) badges.push('bounce');
    if (participant.statuses.subscriptionchange) badges.push('subscriptionchange');
    if (participant.statuses.failed) badges.push('failed');
    if (participant.statuses.notSent) badges.push('notSent');
    return badges;
  }

  getStatusIcon(status: string): string {
    const icons: { [key: string]: string } = {
      sent: 'send',
      delivery: 'check_circle',
      open: 'visibility',
      click: 'mouse',
      bounce: 'error_outline',
      subscriptionchange: 'unsubscribe',
      failed: 'cancel',
      notSent: 'block'
    };
    return icons[status] || 'help';
  }

  getStatusLabel(status: string): string {
    const labels: { [key: string]: string } = {
      sent: 'Sent',
      delivery: 'Delivered',
      open: 'Opened',
      click: 'Clicked',
      bounce: 'Bounced',
      subscriptionchange: 'Unsubscribed',
      failed: 'Failed',
      notSent: 'Not Sent'
    };
    return labels[status] || status;
  }

  getFilteredEvents(eventSearch = ''){
    const search = eventSearch?.trim().toLocaleLowerCase();
    if (search.length > 0) {
      return this.eventList.filter((event) => {
        const eventName = event?.name?.trim()?.toLocaleLowerCase() ?? '';

        return eventName.includes(search);
      });
    } 
    return [...this.eventList]; 
  }

  refresPage() {
    this.fetchEmailArchieve();
    this.fetchWatiArchieve();
    this.fetchAppNotification();
  }

  getFilteredParticipants(){
    const participants = Object.values(this.mapProfile);
    const search = this.participantSearch?.trim()?.toLocaleLowerCase();
    if (search?.length > 0) {
      return participants.filter((p : any)=>{
        const name = p?.name?.trim()?.toLocaleLowerCase() ?? '';
        return name?.includes(search);
      });
    }
    return participants
  }

  // SIDE PANEL

  openCommunicationDaySidePanel(date : Date){
    const communications = this.getCommunicationForDay(date);
    let email = 0;
    let wati = 0;
    let notification = 0;
    
    for (const comm of communications) {
      const emailCount = ( this.communicationEmailLog[comm?.docid ?? ''] ?? [] ).length;
      const watiCount = ( this.communicationwatilLog[comm?.docid ?? ''] ?? [] ).length;
      email += emailCount;
      wati += watiCount;
    }
    
    
    const expandedCommunication = {
      date : new Date(date),
      communications : [...communications],
      communicationSearch : '',
      email , wati , notification
    };

    this.expandedCommunication = expandedCommunication;
  }

  closeCommunicationDaySidePanel(){
    this.expandedCommunication = null;
  }

  getCommunicationsForSidePanel(){
    if (this.expandedCommunication) {
      const communications = this.expandedCommunication?.communications;
      const search = this.expandedCommunication?.communicationSearch?.trim().toLocaleLowerCase() ?? '';
      const eventBasedMap = {};

      for (const communication of communications) {
        const eventId = communication?.eventref?.id ?? 'Unknown';
        const eventName = this.eventMap[eventId]?.name?.trim().toLocaleLowerCase() ?? '' ;
        const communicationName = communication?.title?.trim().toLocaleLowerCase() ?? '';

        if (eventId && (search?.length === 0 || eventName.includes(search) || communicationName.includes(search)) ) {
          if (Object.hasOwn(eventBasedMap, eventId)) {
            eventBasedMap[eventId].push(communication);
          } else {
            eventBasedMap[eventId] = [communication];
          }
        };

      };
      return eventBasedMap
    }
    return {}
  }

  onPreSidePanelClick(){
    if (this.expandedCommunication) {
      const currentDate = new Date(this.expandedCommunication?.date);
      currentDate.setDate(currentDate.getDate() - 1);
      this.openCommunicationDaySidePanel(currentDate);
    }
  }

  onNextSidePanelClick(){
    if (this.expandedCommunication) {
      const currentDate = new Date(this.expandedCommunication?.date);
      currentDate.setDate(currentDate.getDate() + 1);
      this.openCommunicationDaySidePanel(currentDate);
    }
  }

  showPreSidePanel(){
    if (this.expandedCommunication) {
      const currentDate = new Date(this.expandedCommunication?.date);
      return currentDate.getDate() !== 1;
    }
    return true
  }

  showNextSidePanel(){
    if (this.expandedCommunication) {
      const currentDate = new Date(this.expandedCommunication?.date);
      const lastDate = new Date(currentDate);
      lastDate.setDate(1);
      lastDate.setMonth(lastDate.getMonth() + 1);
      lastDate.setDate(0);
      return currentDate.getDate() !== lastDate.getDate();
    }
    return true
  }


  // =================================== email variable config ===================================

  // function to check whether a variable is configured
  private isConfigured(c: any, sheetOk: boolean): boolean {
    switch (c?.source) {
      case 'static':
        return (c.staticValues ?? []).length > 0;
      case 'analytics':
        return c.isMulti
          ? Array.isArray(c.analyticsKey) && c.analyticsKey.length > 0
          : typeof c.analyticsKey === 'string' && c.analyticsKey.trim().length > 0;
      case 'sheet':
        return sheetOk;
      default:
        return false;
    }
  }

  // validator to check all variables are configured
  private variablesValidator: ValidatorFn = (g: AbstractControl) => {
    const vars = g.get('variableconfig') as FormGroup;
    const sheetOk = !!g.get('issheetvalid')?.value;
    const bad = Object.values(vars?.controls ?? {}).some(c => !this.isConfigured(c.value, sheetOk));
    return bad ? { variablesIncomplete: true } : null;
  };

  // function to build emailtemplate form group
  private buildEmailTemplateGroup(saved?: any): FormGroup {
    const split = (s: any) => Array.isArray(s) ? s : (s || '').split(',').map((e: string) => e.trim()).filter(Boolean);
    return this.from.group({
      docid: [saved?.docid ?? null],
      templatealias: [saved?.templatealias ?? ''],
      postmarktemplateid: [saved?.postmarktemplateid ?? ''],
      from: [saved?.from || this.fromEmails[0] || ''],
      cc: [split(saved?.cc)],
      bcc: [split(saved?.bcc)],
      variableconfig: this.from.group({}),
      fileuploader: [saved?.fileuploader ?? ''],        // uploaded sheet url only
      emailattachments: [saved?.emailattachments ?? []],
      issheetvalid: [!!saved?.fileuploader],            // form only helper, never saved
    }, { validators: [this.variablesValidator] });
  }

  // function to build variable form group
  private buildVariableGroup(isMulti: boolean, saved?: any): FormGroup {
    return this.from.group({
      source: [saved?.source ?? 'static'],
      staticValues: [saved?.staticValues ?? []],
      analyticsKey: [saved?.analyticsKey ?? (isMulti ? [] : '')],
      isMulti: [isMulti],
    });
  }

  // function to get last row of the form
  private lastRow(): FormGroup {
    return this.communicationForm.at(this.communicationForm.length - 1) as FormGroup;
  }

  // form accessors
  emailTemplateForm(form: FormGroup): FormGroup {
    return form.get('emailtemplate') as FormGroup;
  }

  varsGroup(form: FormGroup): FormGroup {
    return form.get('emailtemplate.variableconfig') as FormGroup;
  }

  // [] not get(), variable names may contain "."
  varGroup(form: FormGroup, v: string): FormGroup {
    return this.varsGroup(form)?.controls[v] as FormGroup;
  }

  varNames(form: FormGroup): string[] {
    return Object.keys(this.varsGroup(form)?.controls ?? {});
  }

  templateId(form: FormGroup): string | null {
    return form.get('emailtemplate.docid')?.value ?? null;
  }

  templateHtml(form: FormGroup): string {
    return this.emailTemplateMap[this.templateId(form) ?? '']?.htmlbody || '';
  }

  // function to get ui helper state of a row
  getEmailTempFormHelper(form: FormGroup): EmailTempHelperType {
    const id = form.value?.docid;
    if (!this.emailTempHelperMap[id]) {
      const recp = (): RecipientUi => ({
        search: new FormControl('', { nonNullable: true }),
        filtered: [...this.allProfileEmails],
        open: false
      });
      this.emailTempHelperMap[id] = {
        fromSearch: new FormControl('', { nonNullable: true }),
        cc: recp(),
        bcc: recp(),
        hasSavedVariables: false,
        uploadedFile: null,
        sheetVariables: [],
        excelData: [],
        listedEmails: [],
        validEmails: [],
        invalidEmails: [],
        sheetValidationError: '',
        isUploadingAttachment: false,
        device: 'desktop'
      };
    }
    return this.emailTempHelperMap[id];
  }

  // ==================== TEMPLATE SELECT ====================

  // function to handle email template change
  onEmailTemplateChange(form: FormGroup, event: any): void {
    const id: string | null = event?.value ?? null;
    const tpl = id ? this.emailTemplateMap[id] : null;

    if (!(form.get('emailtemplate') instanceof FormGroup)) {
      form.setControl('emailtemplate', this.buildEmailTemplateGroup());
    }
    const et = this.emailTemplateForm(form);

    this.removeUploadedFile(form);

    et.patchValue({
      docid: id,
      templatealias: tpl?.templatealias ?? '',
      postmarktemplateid: tpl?.postmarktemplateid ?? '',
      emailattachments: tpl?.attachments ? [...tpl.attachments] : [],
      issheetvalid: false,
    });

    if (!et.get('from')?.value) {
      et.get('from')?.setValue(this.fromEmails[0] ?? '');
    }

    this.syncVariables(form, null);
    this.getEmailTempFormHelper(form).hasSavedVariables = !!id && !!localStorage.getItem(this.storageKey(form));
    this.loadSavedVariables(form);
  }

  // function to hydrate saved email config on edit
  private hydrateEmailConfig(form: FormGroup, communication: any): void {
    const saved = communication?.emailtemplate;
    const tpl = saved?.docid ? this.emailTemplateMap[saved.docid] : null;
    if (!tpl) { return }

    if (saved.datamodel) {
      this.syncVariables(form, saved.datamodel);
    } else {
      this.emailTemplateForm(form).patchValue({ emailattachments: tpl.attachments ? [...tpl.attachments] : [] });
      this.syncVariables(form, null);
      this.loadSavedVariables(form);
    }
  }

  // function to rebuild variable groups from the selected template {{variables}}
  private syncVariables(form: FormGroup, savedVars: any): void {
    const html = this.templateHtml(form);
    const hash = this.getHashPrefixedVariables(html);
    const vars = this.from.group({});

    this.extractVariables(html).forEach(v => {
      vars.addControl(v, this.buildVariableGroup(hash.has(v), savedVars?.[v]));
    });
    this.emailTemplateForm(form)?.setControl('variableconfig', vars);
  }

  // ==================== SENDER ====================

  // function to fetch sender emails
  async fetchFromEmails() {
    const snap = await getDoc(doc(this.firestore, 'classify', 'postmarkserver'));
    const list = snap.exists() ? snap.data()?.['senderemails'] : null;
    if (Array.isArray(list) && list.length) {
      this.fromEmails = list;
    }
  }

  // function to filter sender emails
  getFromEmails(emailTempHelper: EmailTempHelperType): string[] {
    const q = emailTempHelper.fromSearch.value?.trim();
    return q ? this.fromEmails.filter(e => e.includes(q)) : this.fromEmails;
  }

  // ==================== CC / BCC ====================
  // chips live in the form, search + dropdown live in emailTempHelper

  @HostListener('document:click')
  closeCcBccDropdowns(): void {
    Object.values(this.emailTempHelperMap).forEach(u => {
      u.cc.open = false;
      u.bcc.open = false;
    });
  }

  onRecipientFocus(form: FormGroup, kind: 'cc' | 'bcc', event: Event): void {
    event.stopPropagation();
    this.closeCcBccDropdowns();
    this.getEmailTempFormHelper(form)[kind].open = true;
    this.onRecipientSearch(form, kind);
  }

  onRecipientSearch(form: FormGroup, kind: 'cc' | 'bcc'): void {
    const r = this.getEmailTempFormHelper(form)[kind];
    const chips: string[] = this.emailTemplateForm(form).get(kind)!.value;
    const q = r.search.value?.toLowerCase().trim();

    r.filtered = (q ? this.allProfileEmails.filter(e => e.toLowerCase().includes(q)) : [...this.allProfileEmails])
      .filter(e => !chips.includes(e));
  }

  addRecipient(form: FormGroup, kind: 'cc' | 'bcc', email: string, event?: Event): void {
    if (event) { event.stopPropagation() }
    const c = this.emailTemplateForm(form).get(kind)!;
    if (!email || c.value.includes(email)) { return }

    c.setValue([...c.value, email]);
    const r = this.getEmailTempFormHelper(form)[kind];
    r.search.setValue('');
    r.open = false;
    this.onRecipientSearch(form, kind);
  }

  removeRecipient(form: FormGroup, kind: 'cc' | 'bcc', email: string): void {
    const c = this.emailTemplateForm(form).get(kind)!;
    c.setValue(c.value.filter((e: string) => e !== email));
    this.onRecipientSearch(form, kind);
  }

  // ==================== VARIABLES ====================

  // function to extract variables from template
  extractVariables(template: string): string[] {
    if (!template) { return [] }

    const matches = template.match(/{{(.*?)}}/g) || [];
    const vars = matches.map(m => {
      let v = m.replace(/{{|}}/g, '').trim();
      if (v === '.' || v.startsWith('/')) { return null }
      if (v.startsWith('#')) { v = v.substring(1).trim() }
      return v;
    }).filter(v => v !== null && v !== '') as string[];

    return [...new Set(vars)];
  }

  // function to get variables with # prefix (multi value)
  private getHashPrefixedVariables(template: string): Set<string> {
    const regex = /{{#([^}]+)}}/g;
    const set = new Set<string>();
    let m;
    while ((m = regex.exec(template)) !== null) {
      set.add(m[1].trim());
    }
    return set;
  }

  isVariableConfigured(form: FormGroup, v: string): boolean {
    return this.isConfigured(this.varGroup(form, v)?.value, !!this.emailTemplateForm(form).value.issheetvalid);
  }

  configuredCount(form: FormGroup): number {
    return this.varNames(form).filter(v => this.isVariableConfigured(form, v)).length;
  }

  setVariableSource(form: FormGroup, v: string, source: VariableSource): void {
    this.varGroup(form, v).patchValue({ source });
    if (source === 'sheet' && this.getEmailTempFormHelper(form).uploadedFile) {
      this.validateSheetStructure(form);
    }
  }

  addStaticValue(form: FormGroup, v: string, event: MatChipInputEvent): void {
    const value = (event.value || '').trim();
    const c = this.varGroup(form, v).get('staticValues')!;

    // new array so the validator re-runs
    if (value) { c.setValue([...c.value, value]) }
    event.chipInput!.clear();
  }

  removeStaticValue(form: FormGroup, v: string, index: number): void {
    const c = this.varGroup(form, v).get('staticValues')!;
    c.setValue(c.value.filter((_: any, i: number) => i !== index));
  }

  // ==================== VARIABLES LOCAL STORAGE ====================
  // same key + field names as email-input

  private storageKey(form: FormGroup): string {
    return `email_var_config_${this.templateId(form)}`;
  }

  saveVariablesToLocal(form: FormGroup): void {
    if (!this.templateId(form)) { return }
    try {
      localStorage.setItem(this.storageKey(form), JSON.stringify(this.varsGroup(form).getRawValue()));
      this.getEmailTempFormHelper(form).hasSavedVariables = true;
      this.snackBar.open('Variable values saved locally', 'Close', { duration: 2000 });
    } catch {
      this.snackBar.open('Failed to save variables', 'Close', { duration: 3000 });
    }
  }

  loadSavedVariables(form: FormGroup): void {
    const emailTempHelper = this.getEmailTempFormHelper(form);
    if (!this.templateId(form)) {
      emailTempHelper.hasSavedVariables = false;
      return;
    }
    try {
      const stored = localStorage.getItem(this.storageKey(form));
      if (!stored) {
        emailTempHelper.hasSavedVariables = false;
        return;
      }
      const saved = JSON.parse(stored);
      emailTempHelper.hasSavedVariables = true;
      const hash = this.getHashPrefixedVariables(this.templateHtml(form));

      this.varNames(form).forEach(v => {
        if (saved[v]) {
          this.varGroup(form, v).patchValue({ ...saved[v], isMulti: hash.has(v) });
        }
      });
    } catch {
      emailTempHelper.hasSavedVariables = false;
    }
  }

  deleteSavedVariables(form: FormGroup): void {
    if (!confirm('Delete saved variable values for this template?')) { return }
    localStorage.removeItem(this.storageKey(form));
    this.getEmailTempFormHelper(form).hasSavedVariables = false;
    this.syncVariables(form, null);
  }

  // ==================== SHEET ====================
  // form keeps only the url + validity helper

  onFileSelected(form: FormGroup, event: any): void {
    const file: File = event.target.files[0];
    const emailTempHelper = this.getEmailTempFormHelper(form);

    if (file && (file.name.endsWith('.xlsx') || file.name.endsWith('.xls'))) {
      emailTempHelper.uploadedFile = file;
      emailTempHelper.sheetValidationError = '';
      this.emailTemplateForm(form).patchValue({ fileuploader: '', issheetvalid: false });

      const reader = new FileReader();
      reader.onload = (e: any) => {
        try {
          const wb = XLSX.read(new Uint8Array(e.target.result), { type: 'array' });
          emailTempHelper.excelData = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 });
          this.validateSheetStructure(form);
        } catch {
          this.snackBar.open('Error processing Excel file', 'Close', { duration: 3000 });
        }
      };
      reader.readAsArrayBuffer(file);
    } else {
      this.snackBar.open('Please select a valid Excel file (.xlsx or .xls)', 'Close', { duration: 3000 });
    }
  }

  // function to validate uploaded sheet
  private validateSheetStructure(form: FormGroup): void {
    const emailTempHelper = this.getEmailTempFormHelper(form);
    const t = this.emailTemplateForm(form);

    emailTempHelper.sheetValidationError = '';
    t.patchValue({ issheetvalid: false });

    if (emailTempHelper.excelData.length < 2) {
      emailTempHelper.sheetValidationError = 'Sheet must have at least a header row and one data row';
      return;
    }

    const headers = emailTempHelper.excelData[0];
    emailTempHelper.sheetVariables = headers.map((h: any) => h?.toString().trim()).filter((h: any) => h);

    console.log(emailTempHelper.sheetVariables);
    const missing = this.varNames(form)
      .filter(v => this.varGroup(form, v).value.source === 'sheet')
      .filter(v => !emailTempHelper.sheetVariables.some(h => h.includes(v) || v.includes(h)));

    if (missing.length) {
      emailTempHelper.sheetValidationError = `Missing columns for: ${missing.join(', ')}`;
      return;
    }

    const idx = headers.findIndex((h: any) => h?.toString().toLowerCase().includes('email'));
    emailTempHelper.listedEmails = idx === -1 ? [] : emailTempHelper.excelData.slice(1).map(r => r[idx]).filter(Boolean);

    if (!emailTempHelper.listedEmails.length) {
      emailTempHelper.sheetValidationError = 'No "email" column found in sheet.';
      return;
    }

    // plan time: format check only. participant count / match is checked when sending
    emailTempHelper.validEmails = emailTempHelper.listedEmails.filter(e => this.isValidEmailFormat(String(e)));
    emailTempHelper.invalidEmails = emailTempHelper.listedEmails.filter(e => !this.isValidEmailFormat(String(e)));
    emailTempHelper.sheetValidationError = emailTempHelper.invalidEmails.length ? `${emailTempHelper.invalidEmails.length} invalid emails` : '';
    t.patchValue({ issheetvalid: emailTempHelper.invalidEmails.length === 0 });
  }

  private isValidEmailFormat(email: string): boolean {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  }

  removeUploadedFile(form: FormGroup): void {
    const emailTempHelper = this.getEmailTempFormHelper(form);
    emailTempHelper.uploadedFile = null;
    emailTempHelper.sheetVariables = [];
    emailTempHelper.excelData = [];
    emailTempHelper.listedEmails = [];
    emailTempHelper.validEmails = [];
    emailTempHelper.invalidEmails = [];
    emailTempHelper.sheetValidationError = '';
    this.emailTemplateForm(form).patchValue({ fileuploader: '', issheetvalid: false });
  }

  private async uploadSheet(form: FormGroup): Promise<void> {
    const file = this.getEmailTempFormHelper(form).uploadedFile;
    if (!file) { return }
    const snap = await uploadBytes(ref(getStorage(), `email-uploads/${Date.now()}_${file.name}`), file);
    this.emailTemplateForm(form).patchValue({ fileuploader: await getDownloadURL(snap.ref) });
  }

  // display only: the picked file name, or parsed from the saved url on edit
  getSheetFileName(form: FormGroup, emailTempHelper: EmailTempHelperType): string {
    if (emailTempHelper.uploadedFile) { return emailTempHelper.uploadedFile.name }
    const url: string = this.emailTemplateForm(form).value.fileuploader || '';
    try {
      const path = decodeURIComponent(url.split('/o/')[1]?.split('?')[0] ?? '');
      return path.split('/').pop()!.replace(/^\d+_/, '') || 'Uploaded sheet';
    } catch {
      return 'Uploaded sheet';
    }
  }

  // ==================== ATTACHMENTS ====================
  // stored in emailtemplate.emailattachments

  onAttachmentSelected(form: FormGroup, event: any): void {
    const files: FileList = event.target.files;
    if (!files?.length) { return }
    const current: any[] = this.emailTemplateForm(form).value.emailattachments;

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      if (file.size > 10 * 1024 * 1024) {
        this.snackBar.open(`"${file.name}" exceeds 10MB limit`, 'Close', { duration: 3000 });
        continue;
      }
      if (current.some(a => a.name === file.name)) {
        this.snackBar.open(`"${file.name}" is already attached`, 'Close', { duration: 3000 });
        continue;
      }
      this.uploadAttachment(form, file);
    }
    event.target.value = '';
  }

  private async uploadAttachment(form: FormGroup, file: File): Promise<void> {
    const emailTempHelper = this.getEmailTempFormHelper(form);
    emailTempHelper.isUploadingAttachment = true;
    try {
      const ts = Date.now();
      const snap = await uploadBytes(ref(getStorage(), `email-attachments/${ts}_${file.name}`), file);
      const url = await getDownloadURL(snap.ref);
      const c = this.emailTemplateForm(form).get('emailattachments')!;
      c.setValue([...c.value, {
        name: file.name,
        url,
        size: file.size,
        type: file.type || this.getMimeFromExtension(file.name),
        uploadedAt: ts,
        isNew: true
      }]);
    } catch {
      this.snackBar.open(`Failed to upload "${file.name}"`, 'Close', { duration: 3000 });
    } finally {
      emailTempHelper.isUploadingAttachment = false;
    }
  }

  removeAttachment(form: FormGroup, index: number): void {
    const c = this.emailTemplateForm(form).get('emailattachments')!;
    const att = c.value[index];
    if (confirm(`${att.isNew ? 'Remove' : 'Remove template attachment'} "${att.name}"?`)) {
      c.setValue(c.value.filter((_: any, i: number) => i !== index));
    }
  }

  private getMimeFromExtension(fileName: string): string {
    const ext = fileName.split('.').pop()?.toLowerCase() || '';
    const map: Record<string, string> = {
      pdf: 'application/pdf',
      xls: 'application/vnd.ms-excel',
      xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      doc: 'application/msword',
      docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      ppt: 'application/vnd.ms-powerpoint',
      pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      csv: 'text/csv',
      txt: 'text/plain',
      zip: 'application/zip',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      png: 'image/png',
      gif: 'image/gif',
      webp: 'image/webp',
    };
    return map[ext] || 'application/octet-stream';
  }

  getAttachmentIcon(type: string): string {
    if (!type) { return 'attach_file' }
    if (type.includes('pdf')) { return 'picture_as_pdf' }
    if (type.includes('sheet') || type.includes('excel') || type.includes('csv')) { return 'table_chart' }
    if (type.includes('word') || type.includes('document')) { return 'description' }
    if (type.includes('presentation') || type.includes('powerpoint')) { return 'slideshow' }
    if (type.includes('image')) { return 'image' }
    if (type.includes('zip') || type.includes('rar')) { return 'folder_zip' }
    if (type.includes('text')) { return 'text_snippet' }
    return 'attach_file';
  }

  getAttachmentColor(type: string): string {
    if (!type) { return '#757575' }
    if (type.includes('pdf')) { return '#e53935' }
    if (type.includes('sheet') || type.includes('excel') || type.includes('csv')) { return '#43a047' }
    if (type.includes('word') || type.includes('document')) { return '#1e88e5' }
    if (type.includes('presentation') || type.includes('powerpoint')) { return '#fb8c00' }
    if (type.includes('image')) { return '#8e24aa' }
    if (type.includes('zip') || type.includes('rar')) { return '#6d4c41' }
    return '#757575';
  }

  formatFileSize(bytes: number): string {
    if (!bytes) { return '0 B' }
    const i = Math.floor(Math.log(bytes) / Math.log(1024));
    return parseFloat((bytes / Math.pow(1024, i)).toFixed(1)) + ' ' + ['B', 'KB', 'MB', 'GB'][i];
  }

  // ==================== PREVIEW ====================

  getEmailPreviewHtml(group: FormGroup) {
    const id = this.emailTemplateForm(group).value['docid'] ?? null;
    if (!id) { return '' }
    return this.emailTemplateMap[id]?.['htmlbody'] ?? '';
  }

  // ==================== SAVE PAYLOAD ====================

  private buildDataModel(variables: any, fileUrl: string): any {
    const dm: any = {};

    Object.entries(variables).forEach(([name, c]: [string, any]) => {
      if (c.source === 'static') {
        dm[name] = c.isMulti ? c.staticValues : (c.staticValues[0] || '');
      } else if (c.source === 'analytics') {
        dm[name] = c.analyticsKey;
      } else if (c.source === 'sheet') {
        dm[name] = { fromSheet: true };
      }
    });

    dm['_sheetFileUrl'] = fileUrl;
    dm['_variableConfigs'] = Object.fromEntries(
      Object.entries(variables).map(([k, v]: [string, any]) => [k, v.source])
    );
    return dm;
  }

  private parseDataModel(dm: any): { variables: any; fileUrl: string } {
    const configs: Record<string, string> = dm?._variableConfigs ?? {};
    const fileUrl: string = dm?._sheetFileUrl ?? '';
    const variables: any = {};

    Object.entries(dm ?? {}).forEach(([name, value]: [string, any]) => {
      if (name === '_sheetFileUrl' || name === '_variableConfigs') return;

      // _variableConfigs is the source of truth; infer only if it's missing
      const source =
        configs[name] ??
        (value?.fromSheet ? 'sheet'
          : Array.isArray(value) ? 'static'
          : 'static');

      if (source === 'static') {
        const isMulti = Array.isArray(value);
        variables[name] = {
          source: 'static',
          isMulti,
          staticValues: isMulti ? value : (value !== '' && value != null ? [value] : [])
        };
      } else if (source === 'analytics') {
        variables[name] = {
          source: 'analytics',
          analyticsKey: value
        };
      } else if (source === 'sheet') {
        variables[name] = {
          source: 'sheet'
        };
      }
    });

    return { variables, fileUrl };
  }

  private async buildEmailTemplatePayload(form: FormGroup): Promise<any> {
    if (!this.templateId(form)) { return null }

    const needsSheet = this.varNames(form).some(v => this.varGroup(form, v).value.source === 'sheet');
    if (needsSheet && this.getEmailTempFormHelper(form).uploadedFile && !this.emailTemplateForm(form).value.fileuploader) {
      await this.uploadSheet(form);
    }

    const saved = { ...this.emailTemplateForm(form).getRawValue() };
    const variableconfig = saved.variableconfig

    console.log('email variables : ' , variableconfig)
    
    delete saved.issheetvalid;  
    delete saved.variableconfig
    saved['cc'] = (saved['cc'] ?? [])?.join(', ') ?? '';
    saved['bcc'] = (saved['bcc'] ?? [])?.join(', ') ?? '';

    return JSON.parse(JSON.stringify({
      ...saved,
      datamodel: this.buildDataModel(variableconfig, saved.fileuploader),
      postmarkattachments: saved.emailattachments.map((a: any) => ({
        Name: a.name,
        ContentType: a.type || 'application/octet-stream',
        ContentUrl: a.url,
        ContentSize: a.size || 0
      })),
    }));
  }

  // ===================== whatsup config ======================

  buildWatiTemplateGroup(saved : any = {}){
    // const split = (s: any) => Array.isArray(s) ? s : (s || '').split(',').map((e: string) => e.trim()).filter(Boolean);
    return this.from.group({
      docid: [saved?.docid ?? null],
      templateid: [saved?.templateid ?? ''],
      watitemplateid: [saved?.watitemplateid ?? ''],
      templateParams: this.from.array((saved?.parameterConfig ?? []).map((p: any) => this.buildWatiParamGroup(p))),
      watiCategory: [saved?.watiCategory ?? null ,{ validators: [Validators.required], update: "change" }],
      workshopTitle: [saved?.workshopTitle ?? null],  
      params : [saved?.params ?? []]  ,
      excelFile : [saved?.excelFile ?? null]

    } , {validators: [this.watiParamsValidator]});
  }

  private buildWatiParamGroup(p: any): FormGroup {
    return this.from.group({
      name: [p.name],
      fillType: [p.fillType ?? 'static'],
      staticValue: [p.staticValue ?? ''],
      metadataField: [p.metadataField ?? ''],
      excelColumn: [p.excelColumn ?? ''],
    });
  }

  getWatiTemplateGroup(form : FormGroup){
    return form.get('watitemplate') as FormGroup;
  }

  getSelectedWatiTemplateId(form : FormGroup) : string{
    return form.get('watitemplate.templateid')?.value as string ?? '';
  }

  watiParams(form: FormGroup): FormArray { 
    return form.get('watitemplate.templateParams') as FormArray ; 
  }

  watiParamGroups(form: FormGroup): FormGroup[] { 
    return (this.watiParams(form)?.controls ?? []) as FormGroup[]; 
  }

  getWatiTemplateHelperObject(form : FormGroup){
    const id = this.getSelectedWatiTemplateId(form) ?? null;
    if (!this.watiTempHelperMap[id]) {
      this.watiTempHelperMap[id] = {
        savedPresets: [], selectedPresetName: '', showPresetSaveInput: false,
        presetName: new FormControl('', { nonNullable: true }),
      };
      this.loadWatiPresetsForTemplate(form);
    }
    return this.watiTempHelperMap[id];
  }

  private parseTemplateParams(body: string): string[] {
    const regex = /\{\{(\w+)\}\}/g;
    const names: string[] = [];
    let m: RegExpExecArray | null;
    while ((m = regex.exec(body)) !== null) { if (!names.includes(m[1])) names.push(m[1]); }
    return names;
  }

  private initParamConfig(form : FormGroup , paramNames: string[] , headerBody : '') {
    const headerParams = this.parseTemplateParams(headerBody);
    const allParams = [...new Set([...headerParams, ...paramNames])];

    const existing: any[] = this.watiParams(form)?.getRawValue() ?? [];        // keep values of same-named params
    const array = this.from.array(allParams.map(name => this.buildWatiParamGroup(
      existing.find(p => p.name === name) ?? {
        name, fillType: 'static', staticValue: name === 'workshoptitle' ? this.workshopTitle : '', metadataField: '', excelColumn: '' // need check for workshop
      })));
    this.getWatiTemplateGroup(form).setControl('templateParams', array);       // setControl, not setValue
    this.loadWatiPresetsForTemplate(form);
  }

  private getWatiPresetStorageKey(form : FormGroup): string { 
    const template = this.watiTemplateMap[this.getSelectedWatiTemplateId(form)] ?? null;
    return `${this.PARAM_PRESETS_KEY}__${template?.['elementName'] || ''}__${template?.['serverid'] || ''}`; 
  }

  loadWatiPresetsForTemplate(form : FormGroup) {
    const helper = this.getWatiTemplateHelperObject(form);
    const template = this.watiTemplateMap[this.getSelectedWatiTemplateId(form)];
    if (helper) {
      if (!template?.['elementName']) return;
      try { 
        const raw = localStorage.getItem(this.getWatiPresetStorageKey(form)); 
        if (raw) helper['savedPresets'] = JSON.parse(raw); 
      } 
      catch { helper['savedPresets'] = []; }
    }
  }

  private watiParamsValidator: ValidatorFn = (g: AbstractControl) => {
    if (!g.get('docid')?.value) return null;
    if (!g.get('watiCategory')?.value) return { watiCategoryRequired: true };

    const headers: string[] = g.get('excelFile')?.value?.headers ?? [];
    const params: any[] = (g.get('templateParams') as FormArray)?.value ?? [];
    const bad = params.some(p =>
      p.fillType === 'metadata' ? !p.metadataField
      : p.fillType === 'excel' ? !headers.includes(p.excelColumn)
      : !String(p.staticValue ?? '').trim());
    return bad ? { watiParamsIncomplete: true } : null;
  };

  isWatiTemplateListed(templateId: string): boolean { return this.displayTemplates.some(t => t.id === templateId); }

  setParamFillType(param: FormGroup, type: ParamFillType): void { param.patchValue({ fillType: type }); }

  isWatiParamConfigured(p: FormGroup): boolean {
    const v = p.value;
    return v.fillType === 'metadata' ? !!v.metadataField : v.fillType === 'excel' ? !!v.excelColumn : !!String(v.staticValue ?? '').trim();
  }
  watiConfiguredCount(form: FormGroup): number { return this.watiParamGroups(form).filter(p => this.isWatiParamConfigured(p)).length; }

  saveWatiPreset(form: FormGroup): void {
    const watihelper = this.getWatiTemplateHelperObject(form);
    const name = watihelper.presetName.value.trim();

    if (!name) { this.snackBar.open('Enter a preset name', 'Close', { duration: 2000 }); return; }

    watihelper.savedPresets = [{ name, params: this.watiParams(form).getRawValue() }, ...watihelper.savedPresets.filter(p => p.name !== name)];
    localStorage.setItem(this.getWatiPresetStorageKey(form), JSON.stringify(watihelper.savedPresets));
    
    this.snackBar.open(`Preset "${name}" saved`, 'Close', { duration: 2000 });
    watihelper.presetName.setValue(''); watihelper.showPresetSaveInput = false;
  }

  applyWatiPreset(form: FormGroup, preset: { name: string; params: TemplateParam[] }): void {
    for (const saved of preset.params) {
      this.watiParamGroups(form).find(g => g.value.name === saved.name)?.patchValue({
        fillType: saved.fillType, staticValue: saved.staticValue || '',
        metadataField: saved.metadataField || '', excelColumn: saved.excelColumn || '',
      });
    }
    this.getWatiTemplateHelperObject(form).selectedPresetName = preset.name;
    this.snackBar.open(`Preset "${preset.name}" applied`, 'Close', { duration: 2000 });
  }

  deleteWatiPreset(form: FormGroup, event: Event, preset: { name: string }): void {
    event.stopPropagation();
    const watihelper = this.getWatiTemplateHelperObject(form);
    watihelper.savedPresets = watihelper.savedPresets.filter(p => p.name !== preset.name);
    localStorage.setItem(this.getWatiPresetStorageKey(form), JSON.stringify(watihelper.savedPresets));
    if (watihelper.selectedPresetName === preset.name) watihelper.selectedPresetName = '';
    this.snackBar.open('Preset deleted', 'Close', { duration: 2000 });
  }

  getWatiPreviewHtml(form: FormGroup): string {
    const tpl = this.watiTemplateMap[this.getSelectedWatiTemplateId(form)];
    let body: string = tpl?.['htmlbody'] ?? tpl?.['textbody'] ?? '';
    if (!body) return '';
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    body = esc(body);
    (this.watiParams(form)?.value ?? []).forEach((p: any) => {
      const raw = `{{${p.name}}}`;
      let cls = 'chip-static', disp = esc(p.staticValue || raw);
      if (p.fillType === 'metadata') { cls = 'chip-metadata'; disp = p.metadataField ? `[${esc(p.metadataField)}]` : raw; }
      else if (p.fillType === 'excel') { cls = 'chip-excel'; disp = p.excelColumn ? `[${esc(p.excelColumn)}]` : raw; }
      body = body.split(raw).join(`<span class="${cls}">${disp}</span>`);
    });
    return body.replace(/\*([^*\n]+)\*/g, '<strong>$1</strong>').replace(/_([^_\n]+)_/g, '<em>$1</em>').replace(/\n/g, '<br>');
  }

  buildWatiTemplatePayload(form: FormGroup): any {
    if (!this.getSelectedWatiTemplateId(form)) { return null }
    const raw = this.getWatiTemplateGroup(form).getRawValue();
    if (!raw.docid) return null;
    return {
      docid: raw.docid, templateid: raw.templateid,
      // a communication saved before the template-name fix has null here: fill it from the template on save
      watitemplateid: raw.watitemplateid || this.watiTemplateMap[raw.templateid]?.['templatename'] || null,
      watiCategory: raw.watiCategory ?? null, workshopTitle: raw.workshopTitle ?? null,
      parameterConfig: this.buildParamConfigForSave(raw.templateParams),
      paramFillMode: this.getDominantFillMode(raw.templateParams),
      params : raw?.params ?? [],
      excelFile: raw.excelFile ?? null,
    };
  }

  hydrateWatiTemplate(form: FormGroup, communication: any): void {
    const saved = communication?.watitemplate;
    if (!saved?.templateid || saved.templateParams) return;
    const body = this.watiTemplateMap[saved.templateid]?.['htmlbody'] ?? '';
    this.initParamConfig(form, this.parseTemplateParams(body), '');
  }

  async loadWatiCategories() {
    try {
      const snap = await getDoc(doc(this.firestore, 'classify', 'waticategories'));
      this.watiCategories = snap.exists() ? (snap.data()?.['categories'] || []) : [];
    } catch (e) { console.error('Error loading wati categories', e); }
  }

  private buildParamConfigForSave(templateParams : TemplateParam[]): TemplateParam[] {
      return templateParams.map(p => ({
        name: p.name, fillType: p.fillType,
        staticValue: p.fillType === 'static' ? (p.staticValue || '') : null,
        metadataField: p.fillType === 'metadata' ? (p.metadataField || '') : null,
        excelColumn: p.fillType === 'excel' ? (p.excelColumn || '') : null,
      }));
  }

  private getDominantFillMode(templateParams : TemplateParam[]): ParamFillType {
      if (!templateParams.length) return 'static';
      const counts = { static: 0, metadata: 0, excel: 0 };
      templateParams.forEach(p => counts[p.fillType]++);
      return (Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0]) as ParamFillType;
  }


  watiSheet(form: AbstractControl): any {
    return form.get('watitemplate.excelFile')?.value ?? null;
  }

  hasWatiSheetParam(form: any): boolean {
    return this.watiParamGroups(form).some(p => p.value.fillType === 'excel');
  }

  isWatiSheetUploading(form: AbstractControl): boolean {
    return this.watiSheetUploading.has(form);
  }

  watiSheetError(form: AbstractControl): string {
    return this.watiSheetErrors.get(form) ?? '';
  }

  async onWatiSheetSelected(form: any, event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;

    this.watiSheetErrors.delete(form);
    if (!/\.(xlsx|xls)$/i.test(file.name)) {
      this.watiSheetErrors.set(form, 'Please select an .xlsx or .xls file.');
      return;
    }

    this.watiSheetUploading.add(form);
    try {
      const wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array' });
      const rows = XLSX.utils.sheet_to_json<any[]>(wb.Sheets[wb.SheetNames[0]], { header: 1 });
      const cells: string[] = Array.from(rows[0] ?? [], (h: any) => h?.toString().trim() ?? '');
      const phoneIdx = cells.findIndex(h =>
        ['phone', 'number', 'mobile', 'contact'].some(k => h.toLowerCase().includes(k)));

      if (phoneIdx === -1) {
        this.watiSheetErrors.set(form, 'Phone column not found in the sheet.');
        return;
      }
      const totalNumbers = rows.slice(1).filter(r => r[phoneIdx]).length;
      if (!totalNumbers) {
        this.watiSheetErrors.set(form, 'No phone numbers found.');
        return;
      }

      const snap = await uploadBytes(ref(getStorage(), `wati-uploads/${Date.now()}_${file.name}`), file);
      this.setWatiSheet(form, {
        originalName: file.name,
        downloadUrl: await getDownloadURL(snap.ref),
        headers: cells.filter(h => h),
        totalNumbers,
        uploadedAt: serverTimestamp()
      });
    } catch (e) {
      console.error(e);
      this.watiSheetErrors.set(form, 'Could not upload the sheet. Try again.');
    } finally {
      this.watiSheetUploading.delete(form);
    }
  }

  removeWatiSheet(form: any) {
    this.watiSheetErrors.delete(form);
    this.setWatiSheet(form, null);
  }

  private setWatiSheet(form: any, sheet: any) {
    form.get('watitemplate.excelFile')?.setValue(sheet);

    // drop mappings to columns that are no longer in the sheet
    this.watiParamGroups(form).forEach(p => {
      const column = p.get('excelColumn');
      if (column?.value && !sheet?.headers.includes(column.value)) column.setValue('');
    });
  }

  downloadWatiSample(form: any) {
    const headers = ['phone', ...this.watiParamGroups(form).map(p => p.value.name), 'name'];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([headers]), 'Recipients');
    XLSX.writeFile(wb, 'whatsapp_recipients_sample.xlsx');
  }

  async loadWorkshopTitle() {
    try {
      const snap = await getDocs(collection(this.firestore, 'workshopconfiguration'));
      if (!snap.empty) {
        const data = snap.docs[0].data();
        this.workshopTitle = data?.['detailpage']?.['title'] ?? '';
      }
    } catch (e) {
      console.error('Error loading workshop title', e);
    }
  }

  // fetch saved filters

  async fetchSavedFilters(){
    const q = query(collection(this.firestore , 'searchquery') , where('communication' , '==' , true));
    const savedFilterSnap = await getDocs(q);
    // soft-deleted filters stay in Firestore (Participant Intelligence hides them); never offer one as an audience
    this.savedFiltersList = savedFilterSnap.docs.map((r)=>r.data()).filter((f: any) => f?.isdeleted !== true);
  }

  // ── audience preview: who a saved filter selects right now ─────────────────────────────────────
  // Runs the shared audience engine in the browser (getContacts = the call the Cloud Function makes at
  // send time, delivery hold included). On demand only: it reads all of participant metadata.
  audiencePreview: Record<string, { loading: boolean; count: number | null; error: string | null; at: Date | null }> = {};

  async previewAudience(savedFilterId: string | null) {
    if (!savedFilterId) return;
    this.audiencePreview[savedFilterId] = { loading: true, count: null, error: null, at: null };
    try {
      const contacts = await getContacts(webDb(this.firestore), savedFilterId);
      this.audiencePreview[savedFilterId] = { loading: false, count: contacts.length, error: null, at: new Date() };
    } catch (e: any) {
      console.error('audience preview failed', e);
      this.audiencePreview[savedFilterId] = { loading: false, count: null, error: e?.message ?? 'Could not count this filter', at: null };
    }
  }

  
  // ══════════════════════════════════════════════════════════════════════
  // SCHEDULE
  // ══════════════════════════════════════════════════════════════════════
  showSchedule(form : FormGroup){
    return (this.emailTemplateForm(form).value !== null && this.emailTemplateForm(form).valid )|| this.getWatiTemplateGroup(form).value !== null && this.getWatiTemplateGroup(form).valid 
  }
  
  onScheduleToggle(form : FormGroup) {
    let scheduleDate = null;
    let scheduleHour = '';
    let scheduleMinute = '';
    let schedulePeriod = '';

    const isScheduled = !form.value['isScheduled'];

    console.log(isScheduled)
    if (isScheduled) {
      const def = new Date(Date.now() + 3600000);
      scheduleDate = def;
      let h = def.getHours();
      schedulePeriod = h >= 12 ? 'PM' : 'AM';
      if (h === 0) h = 12; else if (h > 12) h -= 12;
      scheduleHour = String(h).padStart(2, '0');
      const rm = Math.ceil(def.getMinutes() / 5) * 5;
      scheduleMinute = String(rm >= 60 ? 0 : rm).padStart(2, '0');
    } else { 
      scheduleDate = null; 
      scheduleHour = ''; 
      scheduleMinute = ''; 
      schedulePeriod = '';
    }

    form.patchValue({
      scheduleDate , 
      scheduleHour , 
      scheduleMinute, 
      schedulePeriod,
      isScheduled
    })
  }

  getScheduledDateTime(form : FormGroup): Date | null {
    const {
      scheduleDate , 
      scheduleHour , 
      scheduleMinute, 
      schedulePeriod,
      isScheduled
    } = form.value;

    if (!scheduleDate || !scheduleHour || !scheduleMinute) return null;
    const d = new Date(scheduleDate);
    let h = parseInt(scheduleHour, 10);
    if (schedulePeriod === 'AM' && h === 12) h = 0;
    else if (schedulePeriod === 'PM' && h !== 12) h += 12;
    d.setHours(h, parseInt(scheduleMinute, 10), 0, 0);
    return d;
  }

  setScheduledDateTime(form: FormGroup, date: Date | null): void {
    if (!date) {
      form.patchValue({
        scheduleDate: null,
        scheduleHour: null,
        scheduleMinute: null,
        schedulePeriod: 'AM',
        isScheduled: false
      });
      return;
    }

    const d = this.toDate(date);
    const hours24 = d.getHours();

    const period = hours24 >= 12 ? 'PM' : 'AM';
    let hour12 = hours24 % 12;
    if (hour12 === 0) hour12 = 12;

    form.patchValue({
      scheduleDate: new Date(d.getFullYear(), d.getMonth(), d.getDate()),
      scheduleHour: String(hour12).padStart(2, '0'),
      scheduleMinute: String(d.getMinutes()).padStart(2, '0'),
      schedulePeriod: period,
      isScheduled: true
    });
  }

  isScheduleValid(form : FormGroup): boolean {
    const {
      isScheduled,
      savedfilter
    } = form.value;
    if (!isScheduled) return true;
    const dt = this.getScheduledDateTime(form);
    return dt !== null && dt > new Date();
  }

  getSchedulePreviewText(form : FormGroup): string {
    const dt = this.getScheduledDateTime(form);
    if (!dt) return '';
    return dt.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });
  }

  dateFilterSchudle = (d: Date | null): boolean => {
    if (!d) return false;
    const today = new Date(); today.setHours(0, 0, 0, 0);
    return d >= today;
  };

  setQuickDate(option: 'today' | 'tomorrow' | 'nextWeek' , form : FormGroup) {
    const d = new Date();
    let scheduleDate = null;
    if (option === 'tomorrow') d.setDate(d.getDate() + 1);
    else if (option === 'nextWeek') d.setDate(d.getDate() + 7);
    scheduleDate = new Date(d.getFullYear(), d.getMonth(), d.getDate());

    form.patchValue({scheduleDate});
  }

  isQuickDate(option: 'today' | 'tomorrow' | 'nextWeek' , form : FormGroup): boolean {
    const {
      scheduleDate , 
    } = form.value;
    if (!scheduleDate) return false;
    const d = new Date();
    if (option === 'tomorrow') d.setDate(d.getDate() + 1);
    else if (option === 'nextWeek') d.setDate(d.getDate() + 7);
    return scheduleDate.getFullYear() === d.getFullYear() && scheduleDate.getMonth() === d.getMonth() && scheduleDate.getDate() === d.getDate();
  }

  // ─── Logs and status ───────────────────────────────────────────────────

  private getDispatchedLogs(comm: any): any[] {
    const id = comm?.docid ?? '';
    return [
      ...(this.communicationEmailLog[id] ?? []),
      ...(this.communicationwatilLog[id] ?? []),
      ...(this.communicationAppNotificationLog[id] ?? []),
    ];
  }

  /** What happened to one communication: the scheduler's fields on the doc + totals from its email / WhatsApp archives. */
  getCommAnalytics(comm: any) {
    const id = comm?.docid ?? '';
    const emails: any[] = this.communicationEmailLog[id] ?? [];
    const watis: any[] = this.communicationwatilLog[id] ?? [];
    const total = (list: any[], pick: (a: any) => number) => list.reduce((n, a) => n + (pick(a) || 0), 0);
    return {
      people: comm?.resolvedcount ?? null,
      startedAt: this.toDate(comm?.claimedAt),
      sentAt: this.toDate(comm?.sentAt),
      failedAt: this.toDate(comm?.failedAt),
      missedAt: this.toDate(comm?.missedAt),
      emailRuns: emails.length,
      emailSent: total(emails, (a) => (a?.sent ?? []).length),
      emailFailed: total(emails, (a) => (a?.failed ?? []).length),
      watiRuns: watis.length,
      watiSent: total(watis, (a) => a?.totalSent ?? (a?.sent ?? []).length),
      watiFailed: total(watis, (a) => a?.totalFailed ?? (a?.failed ?? []).length),
    };
  }

  getCommLogCount(comm: any): number {
    const id = comm?.docid ?? '';
    return (this.communicationEmailLog[id] ?? []).length
      + (this.communicationwatilLog[id] ?? []).length
      + (this.communicationAppNotificationLog[id] ?? []).length;
  }

  getCommScheduleDate(comm: any): Date | null {
    return comm?.scheduled ? this.toDate(comm?.scheduledAt) : null;
  }

  getCommLastSent(comm: any): Date | null {
    const times = this.getDispatchedLogs(comm).map(a => this.toDate(a?.date)?.getTime() ?? 0).filter(t => t > 0);
    return times.length ? new Date(Math.max(...times)) : null;
  }

  // communicationPlannerSchedule writes the outcome on the doc (2026-12-23): 'sending' while it runs, 'failed' with
  // `error`, 'missed' when more than 2 hours late. A 'scheduled' item up to 2 hours overdue is still sent by the next run.
  private readonly PLANNER_CATCH_UP_MS = 2 * 60 * 60 * 1000;

  getCommStatus(comm: any): 'scheduled' | 'sending' | 'sent' | 'draft' | 'missed' | 'failed' {
    if (comm?.status === 'send') return 'sent';   // the scheduler's own "sent" (before its archives load or the grace below ends)
    if (comm?.status === 'sending') return 'sending';
    if (comm?.status === 'failed') return 'failed';
    if (comm?.status === 'missed') return 'missed';
    const when = this.getCommScheduleDate(comm);
    if (comm?.status === 'scheduled' && when && Date.now() - when.getTime() < this.PLANNER_CATCH_UP_MS) return 'scheduled';
    if (when && when.getTime() + this.SCHEDULE_GRACE_MS > Date.now()) return 'scheduled';
    if (this.getDispatchedLogs(comm).length > 0) return 'sent';
    if (when) return 'missed';
    return 'draft';
  }

  getCommStatusLabel(status: string): string {
    return ({ scheduled: 'Scheduled', sending: 'Sending', sent: 'Sent', draft: 'Draft', missed: 'Missed', failed: 'Failed' } as any)[status] ?? status;
  }

  getSavedFilterLabel(docid: string | null): string | null {
    if (!docid) return null;
    return this.savedFiltersList.find(f => f?.docid === docid)?.label ?? null;
  }


  setLibraryStatusFilter(key: any) {
    this.libraryStatusFilter = key;
  }

  getLibraryCommunications(eventId: string): any[] {
    const list = this.getEventCommunications(eventId);
    return this.libraryStatusFilter === 'all' ? list : list.filter(c => this.getCommStatus(c) === this.libraryStatusFilter);
  }

  getLibraryEventKeys(): string[] {
    return this.getEventGroupKeys().filter(id => this.getLibraryCommunications(id).length > 0);
  }

  getLibraryStatusCount(key: string): number {
    const all: any[] = Object.values(this.eventBasedGroupMap).flat() as any[];
    return key === 'all' ? all.length : all.filter(c => this.getCommStatus(c) === key).length;
  }

  getEventStatusCount(eventId: string, status: string): number {
    return this.getEventCommunications(eventId).filter(c => this.getCommStatus(c) === status).length;
  }

  getCommTab(comm: any): 'email' | 'wati' | 'app' {
    const picked = this.commTabMap[comm?.docid];
    const available = { email: !!comm?.emailtemplate, wati: !!comm?.watitemplate, app: !!comm?.apptemplate };
    if (picked && available[picked]) return picked;
    return available.email ? 'email' : available.wati ? 'wati' : 'app';
  }

  setCommTab(comm: any, tab: 'email' | 'wati' | 'app') {
    this.commTabMap[comm?.docid] = tab;
  }
  
}
