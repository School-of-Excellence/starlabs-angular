import { Component, OnInit, OnDestroy, ViewChild, ElementRef, ChangeDetectorRef, NgZone, inject, ViewEncapsulation } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { CommonModule } from '@angular/common';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatTableModule, MatTableDataSource } from '@angular/material/table';
import { MatPaginatorModule, MatPaginator } from '@angular/material/paginator';
import { MatSortModule, MatSort } from '@angular/material/sort';
import { MatChipsModule } from '@angular/material/chips';
import { MatListModule } from '@angular/material/list';
import { MatTooltipModule } from '@angular/material/tooltip';
import { NgApexchartsModule } from 'ng-apexcharts';
import { MatDialogModule } from '@angular/material/dialog';
import { RouterModule } from '@angular/router';
import {
  Firestore, collection, doc, query, where,
  updateDoc, setDoc, Timestamp, Unsubscribe,
  getDoc, getDocs, getDocsFromServer, onSnapshot, getFirestore, documentId,
  arrayUnion, arrayRemove, writeBatch,
} from '@angular/fire/firestore';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { watsonFirestore, saleWindow, purchaseLabels, formatRupees, buildSaleBuyers, isZeroRupees } from '../watson-purchases';
// The Sale Achieved dialog COMPONENT is loaded lazily (openSaleAchieved); only its source type and the pure
// new_user_data id helper (the dialog's "EiFlix New User" chip) are imported here.
import { eiflixNewUserIds, type SaleAchievedSource } from './sale-achieved-dialog/sale-achieved';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { AuthguardService } from '../../authguard.service';
import { MatDialog } from '@angular/material/dialog';
import { debounceTime, firstValueFrom, Subject, takeUntil } from 'rxjs';
import * as XLSX from 'xlsx';
import { MatMenuModule, MatMenuTrigger } from '@angular/material/menu';
import { MatRadioModule } from '@angular/material/radio';
import { FormsModule } from '@angular/forms';
import { environment } from '../../../environments/environment.development';
import { HttpClient } from '@angular/common/http';
import { SnackbarService } from '../../shared/snackbar.service';
import { WorkshopAccessService } from '../workshop-access/workshop-access.service';
import { NO_ACCESS, WorkshopAccess, WorkshopAccessKey } from '../workshop-access/workshop-access.model';
import { MatSelectModule } from '@angular/material/select';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { CommunicationSendersService } from './communication/communication-senders.service';
import { readNewUserData, readParticipantMetaByProfileIds } from './workshop-dashboard.new-user-data';
import { SavedAttendance, attendancePeople, readZoomAttendance, zoomCallKey } from './zoom-attendance-dialog/zoom-attendance';
import type { ZoomAttendanceDialogData, ZoomAttendanceDialogResult } from './zoom-attendance-dialog/zoom-attendance-dialog.component';
import {
  NO_JOURNEY, NO_TAG, TableFilterOptions, TablePeopleFilter, TableRowLookups, applyTableFilters, progressDocSizes,
  tableChallengeOptions, tableFilterOptions, tableFiltersActive,
} from './workshop-dashboard.table-filters';
import { videoAskHlsUrl } from '../../shared/videoask-hls-url';
// Pure rules — extracted 2026-09-10; see workshop-dashboard.engine.ts for what moved and why.
// The same engine backs workshop-dashboardv2.component.ts: the rules were byte-identical in both.
import {
  CategoryContext,
  accessBasedProgress, areChallengesEqual, averageProgress, bucketByProgress,
  calculateParticipantProgress, canReviewAssignment, challengeCategoryNames, challengeDisplayStatus,
  challengeStatusBuckets, completionRatePct, createCsvContent, evergreenDayDistribution,
  evergreenWorkshopDays, filterTableParticipants, filteredProgressListForChallenge, formatDate, formatDateTime,
  groupProgressStat, hasAccessToChallenge, headlineMetrics, isChallengeVisibleForCategory,
  moveButtonText, moveButtonTooltip, neverStartedIds, normalizeSubChallengeStatus, oldResultTooltip,
  completedSubChallengeFrom,
  personMenuNoDataNote,
  overallProgressLabel, participantTypeClass, participantTypeLabel,
  filterParticipantsByName, filterParticipantsByText, panelEntryFill, retryRead, missingProfileIds, newUserDocsById,
  SegmentTag, segmentTagList, personTagIds, tagTogglePlan, applyTagToggle, zoomRecordingWatchers,
} from './workshop-dashboard.engine';
// At a glance additions (2026-11-17): timeline, Completed, Joined recently, Needs attention, Top tags.
import {
  GlanceJoined, GlanceTimeline, GlanceTopTag,
  emptyGlanceJoined, joinedRecently, needsAttention, tagIdSetKey, topTags, workshopTimeline,
} from './workshop-dashboard.glance';
// Top tags → From affiliate (2026-12-18): enrolled people whose new_user_data doc names an affiliate.
import {
  AffiliateLine, GlanceAffiliate, affiliateEnrolled, affiliateLine, affiliateOwnerIds, emptyGlanceAffiliate,
} from './workshop-dashboard.glance';
// New Sign-ups (2026-11-21): new_user_data people created inside the registration-start → completion window.
import {
  NewSignup, SignupWindow, isSignupWindowSet, newSignups, signupWindow, signupWindowLabel,
} from './workshop-dashboard.glance';

@Component({
  selector: 'app-workshop-dashboard',
  standalone: true,
  // "Heritage Ledger" redesign (2026-11-17): the template no longer uses mat-button, mat-spinner,
  // mat-progress-bar, mat-expansion-panel, mat-form-field or matInput, so those modules are gone.
  imports: [
    CommonModule, MatCardModule, MatIconModule, MatCheckboxModule,
    MatTableModule,
    MatPaginatorModule, MatSortModule, MatChipsModule, MatSnackBarModule,
    MatListModule, MatTooltipModule, MatDialogModule,
    RouterModule, MatMenuModule, MatRadioModule, FormsModule, MatSelectModule,
    MatDatepickerModule, NgApexchartsModule
  ],
  templateUrl: './workshop-dashboard.component.html',
  styleUrls: ['./workshop-dashboard.component.css'],
  // Unencapsulated so the design system also reaches the CDK overlay (mat-menu / mat-select panels,
  // matTooltip) and Material internals. Every selector in the sheet is scoped by a wdx- class.
  encapsulation: ViewEncapsulation.None
})
export class WorkshopDashboardComponent implements OnInit, OnDestroy {
  @ViewChild(MatPaginator, { static: false }) paginator!: MatPaginator;
  @ViewChild(MatSort, { static: false }) sort!: MatSort;
  @ViewChild('participantDataSection', { static: false }) participantDataSection!: ElementRef;

  showParticipantPanel = false;
  selectedParticipants: any[] = [];
  selectedStatusInfo: any = null;

  // Challenge Progress Overview redesign — presentation-only expansion state
  // (replaces mat-expansion-panel's internal state; no data involved).
  expandedChallenges = new Set<number>();

  toggleChallengePanel(index: number): void {
    if (this.expandedChallenges.has(index)) this.expandedChallenges.delete(index);
    else this.expandedChallenges.add(index);
  }

  isChallengeExpanded(index: number): boolean {
    return this.expandedChallenges.has(index);
  }

  // All Assignments / All Forms / All VideoAsk redesign — presentation-only
  // expansion state (replaces mat-expansion-panel internals; no data involved).
  expandedArchiveGroups = new Set<string>();

  toggleArchiveGroup(key: string): void {
    // The three archive sections are granted separately; the key says which one.
    if (key.startsWith('assign-') && !this.can('allassignments')) return;
    if (key.startsWith('form-') && !this.can('allforms')) return;
    if (key.startsWith('va-') && !this.can('allvideoask')) return;
    if (this.expandedArchiveGroups.has(key)) this.expandedArchiveGroups.delete(key);
    else this.expandedArchiveGroups.add(key);
  }

  /**
   * All Assignments: a text submission is clamped to three lines; clicking its card opens THAT card only
   * to show the complete text. Keyed by assignment position + profile so no two cards share state.
   */
  expandedAssignmentTexts = new Set<string>();
  assignmentTextKey(assignmentIndex: number, participant: any): string { return `assign-${assignmentIndex}:${participant?.profileid}`; }
  isAssignmentTextExpanded(assignmentIndex: number, participant: any): boolean { return this.expandedAssignmentTexts.has(this.assignmentTextKey(assignmentIndex, participant)); }
  toggleAssignmentText(assignmentIndex: number, participant: any): void {
    const key = this.assignmentTextKey(assignmentIndex, participant);
    if (this.expandedAssignmentTexts.has(key)) this.expandedAssignmentTexts.delete(key);
    else this.expandedAssignmentTexts.add(key);
  }
  /** A typed answer: shown inline, so the card expands instead of opening a viewer. */
  isTextSubmission(participant: any): boolean {
    return participant?.assignmentType === 'question' && participant?.submissionformat === 'text' && !!participant?.result;
  }
  /** One click handler for a participant card: text answers expand in place, files/forms open their viewer. */
  onAssignmentCardClick(assignment: any, assignmentIndex: number, participant: any): void {
    if (!this.can('allassignments')) return;
    if (this.isTextSubmission(participant)) { this.toggleAssignmentText(assignmentIndex, participant); return; }
    if (participant?.hasResult) this.viewParticipantAssignment(assignment, participant);
  }

  isArchiveGroupExpanded(key: string): boolean {
    return this.expandedArchiveGroups.has(key);
  }

  // Evergreen-only referral metrics (workshopreferral collection)
  shareClickedProfileIds: string[] = [];
  shareClaimedProfileIds: string[] = [];
  // profileid -> name for referral sharers (resolved from profile_data,
  // since sharers are not necessarily enrolled and so aren't in mapProfile)
  shareProfileNames: { [id: string]: string } = {};
  // claimed sharer profileid -> their referralcode (used to find who enrolled via that code)
  shareClaimedReferralByProfile: { [id: string]: string } = {};

  // Evergreen + paid only: purchasers (workshoppaymentlog collection).
  purchaseProfileIds: string[] = [];
  purchaseProfileNames: { [id: string]: string } = {};

  // Evergreen day-journey distribution (only when evergreenWorkshop === true).
  // Each participant's "day" = floor((now - enrollmentdate) / 24h) + 1, exact to the second.
  evergreenDayDistribution: { day: number; count: number; profileIds: string[] }[] = [];
  evergreenCompletedBucket: { day: number; count: number; profileIds: string[]; completed: boolean } =
    { day: -1, count: 0, profileIds: [], completed: true };
  // Past-workshop participants with >= 1 evergreenaccessto.extendworkshop entry
  // live here instead of Completed. activeCount = users whose latest
  // extenduntill is still in the future.
  evergreenExtendedBucket: { count: number; profileIds: string[]; activeCount: number } =
    { count: 0, profileIds: [], activeCount: 0 };
  evergreenDayTotal = 0;

  // Completed-panel extension UI (evergreen only).
  extendTargetProfileId: string | null = null;
  extendDate: Date | null = null;
  extendSaving = false;
  // Getter, not a field: a dashboard left open past midnight must not allow
  // picking an already-past day.
  get extendMinDate(): Date {
    return new Date();
  }

  selectedParticipantData: any = null;
  participantWorkshopData: any = null;
  loadingParticipantWorkshop = false;
  participantWorkshopError: string | null = null;

  displayChallenges: any[] = [];
  workshopTitle = '';
  workshopDescription = '';
  workshopType = '';
  workshopStartDateFormatted = '';
  workshopEndDateFormatted = '';
  /** Registration window ("Opt-in", operator 2026-11-23), shown in the header beside the workshop dates. */
  optinStartFormatted = '';
  optinEndFormatted = '';

  workshopId: string | null = null;
  workshopData: any = null;
  enrolledParticipants: any[] = [];
  participantProgressList: any[] = [];
  challengeStatistics: any[] = [];
  objectKeys = Object.keys;
  dataSource = new MatTableDataSource<any>([]);
  // Total, Status and Assignment are parked, not dropped: their cell definitions are still in
  // the template (commented out beside their column ids) because they are wanted again later.
  // To bring one back, uncomment it here AND uncomment its <ng-container matColumnDef> block —
  // mat-table throws if a displayed id has no cell definition.
  displayedColumns: string[] = [
    'participantId', 'email', 'type', 'currentChallenge', 'progress', 'completed',
    'action'
    // 'total', 'status', 'assignment'
  ];

  selectedJourneyFilters: string[] = [];
  /** Customer status filter for the Exist Users Enrolled panel (participant metadata). */
  selectedCustomerStatusFilters: string[] = [];
  selectedTierFilters: string[] = [];
  selectedCategoryFilters: string[] = [];
  selectedEnrollmentStatusFilters: string[] = [];
  selectedNotStartedTypeFilters: string[] = [];
  metrics = new Map<string, string[]>([
    ['totalEnrolled', []],
    ['totalStarted', []],
    ['notStarted', []],
    ['activeParticipants', []],
    ['completedParticipants', []],
    // At a glance additions — filled by recomputeGlance(); onMetricClick's default branch opens them.
    ['joinedRecently', []],
    ['startedStuck', []],
    ['inactiveRecently', []],
    // Top tags → From affiliate (2026-12-18), filled by recomputeGlance once new_user_data has landed.
    ['fromAffiliate', []],
  ]);
  /** Side panel New / Exist filter: New = isNewUserProfile (moved-to-exist people count as Exist). */
  filterOption: 'all' | 'new' | 'exist' = 'all';
  /** Side-panel name search. Narrows the list in the panel only — never the progress table. */
  sideSearch = '';
  cohortTypeFilter: 'all' | 'facilitator' | 'cohort' = 'all';
  filteredParticipants: any[] = [];
  loggedinProfile: string = null;

  // ───────── who may do what on this dashboard ─────────
  // Nobody has anything until the access documents say so; this starts closed
  // and is replaced once they are read.
  access: WorkshopAccess = NO_ACCESS;
  /** False until the access documents have been read — the screen waits rather than flashing. */
  accessResolved = false;

  can(key: WorkshopAccessKey): boolean { return this.access.can(key); }
  get canClear(): boolean { return this.can('clear'); }
  /**
   * Manage tag in the side-panel person menu (operator 2026-11-19): only the shared clear list. Not can('clear'):
   * this workshop's own Clear tick does not give it.
   */
  get canManageTags(): boolean { return this.access.inClearList(); }
  get canEnroll(): boolean { return this.can('enroll'); }
  /** The forms sheet needs both: the right to export, and the right to see the forms. */
  get canExportForms(): boolean { return this.can('export') && this.can('allforms'); }
  /** The assignments sheet, likewise: the right to export, and the right to see the assignments. */
  get canExportAssignments(): boolean { return this.can('export') && this.can('allassignments'); }
  /**
   * Move next and Review disappear with the right to open a participant.
   *
   * The result is cached by identity: mat-table treats a new array as a column change and
   * rebuilds every row, and this getter is read on every change-detection pass. The `type`
   * column is spliced into displayedColumns at runtime, so the cache is keyed on the source
   * array's identity and length rather than computed once.
   */
  private columnsCache: { src: string[]; len: number; allowed: boolean; out: string[] } | null = null;
  get visibleColumns(): string[] {
    // The Move next (and parked Review) column is only for people who may move someone on (2026-12-02).
    const allowed = this.can('movenext');
    const src = this.displayedColumns;
    const c = this.columnsCache;
    if (c && c.src === src && c.len === src.length && c.allowed === allowed) return c.out;
    const out = allowed ? src : src.filter(x => x !== 'action' && x !== 'assignment');
    this.columnsCache = { src, len: src.length, allowed, out };
    return out;
  }
  /** Shown in the header so someone without full access can see why buttons are missing. */
  get accessNotice(): string { return this.access.isPartial ? 'Limited access' : ''; }

  mapProfile: any = {};
  mapProfileNew: any = {};
  /**
   * new_user_data — a large, growing collection read ONCE — decides who is New and who is Existing, and holds
   * the still-new users' names and contact details. The dashboard does NOT wait for it (2026-11-18, load time):
   * everything else paints from its own reads, and only what it decides waits for it — the three People cards
   * (Existing Participants, New Users, New Users Not Enrolled: a quiet loading bar, disabled), the chat-group
   * card and Sale Achieved, and the side panel's New / Exist options (disabled). 'failed' = the read threw after
   * its retries, or was still out after 60s: those three cards say "—" and stay disabled — unless a read that
   * was out lands late, which turns it 'ready' after all (acceptLateNewUserData).
   */
  newUserDataState: 'loading' | 'ready' | 'failed' = 'loading';
  /**
   * Settles once new_user_data has been read (or the read failed) AND the dashboard has caught up with it
   * (onNewUserDataSettled). User actions that read new users' names or contact details — the exports, the
   * email / WhatsApp / notification senders, the dialogs handed the profile maps — await it first. Never rejects.
   */
  private newUserDataReady: Promise<void> = Promise.resolve();
  /** The latest participant metadata the enrolled snapshot read, so the overlay can be rebuilt when new_user_data lands. */
  private participantMetaDocdata: Record<string, any> | null = null;
  /**
   * Enrolled snapshots seen (enrolledGen); the newest one whose metadata read has been applied (enrolledGenApplied);
   * the newest one whose read has finished, applied, dropped or failed (enrolledGenDone) (2026-11-19). The handler
   * awaits that read, so two snapshots close together can finish out of order. appliedEnrolledIds is the enrolled
   * list the applied read was for: with participantMetaDocdata, a consistent pair for the late-enrollee lookup.
   */
  private enrolledGen = 0;
  private enrolledGenApplied = 0;
  private enrolledGenDone = 0;
  private appliedEnrolledIds: string[] = [];
  /**
   * Late enrollees looked up in new_user_data on their own (fillMissingNewUsers, 2026-11-19). Asked = out now or
   * done, never read again (an id not found is an orphan enrolment); pending = out now.
   */
  private lateNewUserAsked = new Set<string>();
  private lateNewUserPending = new Set<string>();
  loading = true;
  error: string | null = null;
  isMovingParticipant: string | null = null;

  subscriberCodes: string[] = [];
  selectedSubscriberCode: string[] = [];
  showReferredOnly: boolean = false;
  allSelected = false;

  unsubscribes: Unsubscribe[] = [];
  private destroyed = false;
  private destroy$ = new Subject<void>();
  private recalculateSubject$ = new Subject<void>();
  journeyData: any[] = [];

  statusDisplayMap = new Map<string, string>([
    ['existUsersEnrolled', 'Existing Participants'],
    ['platform', 'Enrolled via'],
    ['notInChatGroup', 'Not in Chat Group'],
    ['newSignups', 'New Sign-ups'],
    ['completed', 'Completed'], ['inreview', 'In Review'], ['rework', 'Rework Required'],
    ['readyformobile', 'Ready for Mobile'], ['inprogress', 'In Progress'], ['notstarted', 'Not Started'],
    ['enrolled', 'All Enrolled'], ['activeParticipants', 'Active Participants'],
    ['totalEnrolled', 'Total Enrolled'], ['totalStarted', 'Total Started'], ['notStarted', 'Not Started'],
    ['notstartedcurrent', 'Ready to Start'],
    // Zoom attendance: "N attended" on an expanded zoom call opens its people (2026-12-15)
    ['zoomAttended', 'Attended'],
    // At a glance additions (panel titles for the new cards)
    ['completedParticipants', 'Completed'],
    ['joinedRecently', 'Joined in the last 7 days'],
    ['startedStuck', 'Started but stuck'],
    ['inactiveRecently', 'Inactive for 3+ days'],
    ['fromAffiliate', 'From affiliate']
  ]);

  /** Sub-challenge chips: Completed / Not Started always, Ready to Start when anyone is ready; the
   *  review-flow ones only when someone is in them. In Progress is a challenge-level idea (a step is
   *  done or not), so it is not shown on a step (operator, 2026-09-21). */
  readonly subStatusChipOrder = ['completed', 'inreview', 'rework', 'readyformobile', 'notstartedcurrent', 'notstarted'];
  readonly subStatusChipAlways = new Set(['completed', 'notstarted']);

  statusIconMap = new Map([
    ['completed', 'check_circle'], ['inreview', 'visibility'], ['rework', 'refresh'],
    ['readyformobile', 'phone_android'], ['inprogress', 'schedule'], ['notstarted', 'pause'],
    ['enrolled', 'group'], ['activeParticipants', 'trending_up'], ['totalEnrolled', 'group']
  ]);

  JourneyMap = {};
  tierMap = {};
  assignmentsList: any[] = [];
  selectedAssignment: any = null;
  assignmentParticipants: any[] = [];
  private isCalculating = false;
  private pendingRecalculation = false;
  private participantDataCache = new Map<string, any>();
  private participantWorkshopMap = new Map<string, any>();
  challengeForms: any[] = [];
  videoAskList: any[] = [];
  isExportingForms = false;
  isExportingAssignments = false;
  // cp workshop
  categoryWiseEnrolled: { categoryId: string; categoryName: string; count: number; profileIds: string[] }[] = [];
  categoryNamesMap: Map<string, string> = new Map();
  loadingCategories = false;
  selectedCategoryFilter: string = 'all';
  tableTypeFilter: string = 'all';
  tableStatusFilter: string = 'all';
  cohortParticipantCount: number = 0;
  cohortParticipantProfileIds: string[] = [];
  participantCohortMap: Map<string, boolean> = new Map();
  participantWorkshopCategoryMap: Map<string, string> = new Map();
  facilitatorProfileIds: string[] = [];
  facilitatorCount: number = 0;
  categoryBasedMetrics: {
    overallAvgProgress: number;
    overallCompletionRate: number;
    categoryProgress: { categoryId: string; categoryName: string; avgProgress: number; completionRate: number; completedCount: number; totalCount: number }[];
    cohortAvgProgress: number;
    cohortCompletionRate: number;
    cohortCompletedCount: number;
    facilitatorAvgProgress: number;
    facilitatorCompletionRate: number;
    facilitatorCompletedCount: number;
    totalActive: number;
    totalActiveProfileIds: string[];
    totalCompleted: number;
    totalCompletedProfileIds: string[];
    totalNotStarted: number;
    totalNotStartedProfileIds: string[];
  } = {
      overallAvgProgress: 0,
      overallCompletionRate: 0,
      categoryProgress: [],
      cohortAvgProgress: 0,
      cohortCompletionRate: 0,
      cohortCompletedCount: 0,
      facilitatorAvgProgress: 0,
      facilitatorCompletionRate: 0,
      facilitatorCompletedCount: 0,
      totalActive: 0,
      totalActiveProfileIds: [],
      totalCompleted: 0,
      totalCompletedProfileIds: [],
      totalNotStarted: 0,
      totalNotStartedProfileIds: []
    };
  firestoreDefault = getFirestore()
  /** Email / WhatsApp / Notification send paths, shared with the Engagement dashboard v2. */
  private senders = inject(CommunicationSendersService);
  firestoreForms = getFirestore('firestore-forms')

  constructor(
    private route: ActivatedRoute,
    public router: Router,
    private guard: AuthguardService,
    public dialog: MatDialog,
    private cdr: ChangeDetectorRef,
    private ngZone: NgZone,
    private http: HttpClient,
    private snackbarService: SnackbarService,
    private accessService: WorkshopAccessService,
  ) {
    this.newUserDataReady = this.initializeProfileData();
    this.initializeJourneyData();
    this.setupRecalculationDebounce();
  }

  /**
   * participant metadata for these profileids (the enrolled list). For the FIRST read (the one the page waits on):
   * Firestore Lite — parallel requests off the Listen channel (workshop-dashboard.new-user-data.ts) — retried on a
   * dropped connection; should it still fail, the full-SDK read below, as before (2026-12-01, load time). Later reads:
   * the full SDK. Same `{docdata, map, list}` either way.
   */
  async getParticipantMetaMapForIds(profileIds: string[]) {
    // Lite only for the read the first paint waits on. Later enrolled snapshots (a tag edit, an enrolment) read through
    // the main connection, which the progress download no longer fills by then — and a Lite request cut off by leaving
    // the page logs an SDK console error that the hub's console guard treats as fatal.
    if (this.metaFirstDone) return this.getParticipantMetaMapForIdsSdk(profileIds);
    try {
      const docdata = await retryRead(() => readParticipantMetaByProfileIds(this.firestoreDefault.app, profileIds), {
        delaysMs: [1000, 3000], timeoutMs: 45_000,
      });
      const map: Record<string, any> = {};
      const list: any[] = [];
      for (const id of Object.keys(docdata)) {
        map[id] = docdata[id]?.['name'];
        list.push({ name: docdata[id]?.['name'], id });
      }
      return { docdata, map, list };
    } catch (err) {
      console.warn('Participant details: the parallel read failed, reading through the main connection instead:', err);
      return this.getParticipantMetaMapForIdsSdk(profileIds);
    }
  }

  private async getParticipantMetaMapForIdsSdk(profileIds: string[]) {
    var docdata = {};
    var map = {};
    var list = [];
    const BATCH_SIZE = 30;
    const batches: Promise<any>[] = [];
    for (let i = 0; i < profileIds.length; i += BATCH_SIZE) {
      const batchIds = profileIds.slice(i, i + BATCH_SIZE);
      const q = query(
        collection(this.firestoreDefault, 'participant metadata'),
        where('profileid', 'in', batchIds)
      );
      batches.push(getDocs(q));
    }

    const results = await Promise.all(batches);

    for (const snap of results) {
      for (const doc of snap.docs) {
        docdata[doc.id] = doc.data();
        map[doc.id] = doc.data()['name'];
        list.push({ name: doc.data()['name'], id: doc.id });
      }
    }

    return { docdata, map, list };
  }

  /**
   * The new_user_data read is one request with no retry or timeout of its own (Firestore Lite). A dropped
   * connection is retried twice (after 1s, then 3s); a read still out after 60s counts as failed — the three
   * People cards say "—" instead of loading for good, and the actions waiting on it go ahead. A read that was
   * already out and lands after that still fills the dashboard in (acceptLateNewUserData).
   */
  private static readonly NEW_USER_DATA_RETRY_DELAYS_MS = [1000, 3000];
  private static readonly NEW_USER_DATA_TIMEOUT_MS = 60_000;

  // new_user_data is loaded once (not live) — a large, growing collection, read as its own request (see
  // workshop-dashboard.new-user-data.ts). Nothing waits for it: when it lands (or fails) the dashboard catches
  // up (onNewUserDataSettled), and only then does newUserDataReady settle. Never throws.
  private async initializeProfileData(): Promise<void> {
    try {
      this.mapProfileNew = await retryRead(() => readNewUserData(this.firestoreDefault.app), {
        delaysMs: WorkshopDashboardComponent.NEW_USER_DATA_RETRY_DELAYS_MS,
        timeoutMs: WorkshopDashboardComponent.NEW_USER_DATA_TIMEOUT_MS,
        // Only after this read has settled as failed and the dashboard has caught up with that.
        onLate: data => { this.newUserDataReady.then(() => this.acceptLateNewUserData(data)); },
      });
      this.newUserDataState = 'ready';
    } catch (err) {
      console.error('Error fetching new_user_data:', err);
      this.newUserDataState = 'failed';
    }
    if (!this.destroyed) this.onNewUserDataSettled();
  }

  /** A read that timed out but landed afterwards: the cards and panels it decides fill in, as on time. */
  private acceptLateNewUserData(data: Record<string, any>): void {
    if (this.destroyed || this.newUserDataState !== 'failed') return;
    this.mapProfileNew = data;
    this.newUserDataState = 'ready';
    this.onNewUserDataSettled();
  }

  /**
   * new_user_data has landed (or the read failed). Rebuild the profile overlay from the latest participant
   * metadata, fill in what an open side panel could not know, and re-derive every figure — so the People cards
   * show their numbers and enable, and New badges and new users' names appear everywhere (progress table,
   * Participant Data, panels, the lists behind the exports). Before the enrolled snapshot has read the metadata
   * there is nothing to rebuild: that snapshot builds the overlay itself. Also run when fillMissingNewUsers has
   * found late enrollees (2026-11-19).
   */
  private onNewUserDataSettled(): void {
    this.ngZone.run(() => {
      if (this.participantMetaDocdata) {
        this.mapProfile = { ...this.participantMetaDocdata, ...this.newUserOverlay() };
        // Enrolled after the one-time read (2026-11-19). Before recomputeNotInChat, so the ids it starts looking
        // up are left out of Not in Chat Group meanwhile. Never awaited; only acts once the read is 'ready'.
        void this.fillMissingNewUsers();
        this.refreshOpenPanelPeople();
        this.recomputeNotInChat();
        this.recomputeDerivedState();
      }
      // New Sign-ups reads only new_user_data and the workshop doc, so it never waits for the metadata.
      this.recomputeSignups();
      this.cdr.markForCheck();
    });
  }

  /**
   * The late-enrollee lookup (fillMissingNewUsers): a dropped connection is retried twice (after 1s, then 3s) and
   * the lookup gives up after 20s, so those people are not left out of Not in Chat Group for long (2026-11-19 review).
   */
  private static readonly LATE_NEW_USER_RETRY_DELAYS_MS = [1000, 3000];
  private static readonly LATE_NEW_USER_TIMEOUT_MS = 20_000;

  /**
   * new_user_data is read once, so someone who signs up and enrolls while the dashboard is open is in neither
   * profile map: "Unknown", counted as Existing, and "No login yet" in Not in Chat Group until a refresh
   * (2026-11-19). Reads just those ids, then catches up as when the whole read landed. Only once that read is
   * 'ready' (first paint never waits on this). The ids come from the enrolled list the latest applied metadata
   * read was for, never a newer list whose read is still out (its new ids are missing from that metadata anyway;
   * that handler calls this when it lands). Never awaited, never throws: on error (offline included) the ids are
   * listed as before and asked again by the next call.
   */
  private async fillMissingNewUsers(): Promise<void> {
    if (this.destroyed || this.newUserDataState !== 'ready' || !this.participantMetaDocdata) return;
    const ids = missingProfileIds(this.appliedEnrolledIds,
      this.participantMetaDocdata, this.mapProfileNew, this.lateNewUserAsked);
    if (!ids.length) return;
    ids.forEach(id => { this.lateNewUserAsked.add(id); this.lateNewUserPending.add(id); });
    let found: Record<string, any>;
    try {
      found = await retryRead(() => this.readNewUsersByIds(ids), {
        delaysMs: WorkshopDashboardComponent.LATE_NEW_USER_RETRY_DELAYS_MS,
        timeoutMs: WorkshopDashboardComponent.LATE_NEW_USER_TIMEOUT_MS,
      });
    } catch (err) {
      console.error('Could not look up late enrollees in new_user_data:', err);
      ids.forEach(id => { this.lateNewUserAsked.delete(id); this.lateNewUserPending.delete(id); });
      if (!this.destroyed) this.ngZone.run(() => { this.recomputeNotInChat(); this.cdr.markForCheck(); });
      return;
    }
    ids.forEach(id => this.lateNewUserPending.delete(id));
    if (this.destroyed) return;
    if (Object.keys(found).length) {
      // A new object: the dialogs handed the old map keep a consistent one.
      this.mapProfileNew = { ...this.mapProfileNew, ...found };
      this.onNewUserDataSettled();
      // Sale Achieved takes new users' emails from the overlay, and the enrolled handler ran it before these
      // people were known. A no-op unless the set of emails changed (2026-11-19 review).
      void this.loadSaleAchieved();
    } else {
      // Orphan enrolments only: listed again, as before.
      this.ngZone.run(() => { this.recomputeNotInChat(); this.cdr.markForCheck(); });
    }
  }

  /**
   * new_user_data docs for these ids, each with its `id` (as readNewUserData). Full SDK, never Lite: hub
   * WNU-03/04 hold every Lite read of new_user_data to prove first paint does not wait for it (2026-11-19).
   * From the server only: offline, getDocs would answer from the empty cache and these people would be taken
   * for orphan enrolments for good; getDocsFromServer fails instead, so they are asked again (2026-11-19 review).
   */
  private async readNewUsersByIds(ids: string[]): Promise<Record<string, any>> {
    const BATCH = 30;
    const reads: Promise<any>[] = [];
    for (let i = 0; i < ids.length; i += BATCH) {
      reads.push(getDocsFromServer(query(collection(this.firestoreDefault, 'new_user_data'),
        where(documentId(), 'in', ids.slice(i, i + BATCH)))));
    }
    return newUserDocsById(await Promise.all(reads));
  }

  /**
   * A side panel opened before new_user_data landed lists new users as 'Unknown', without their contact details
   * (which the search, the exports and the senders read). Patch its entries in place — the rows, the filters,
   * the search and the sort all stay — then re-apply the filters (New / Exist reads new_user_data too).
   */
  private refreshOpenPanelPeople(): void {
    if (!this.showParticipantPanel || !Array.isArray(this.selectedParticipants)) return;
    for (const p of this.selectedParticipants) {
      const id = p?.profileid;
      if (!id) continue;
      const fill = panelEntryFill(p, this.mapProfile[id], this.mapProfileNew[id]);
      if (fill) Object.assign(p, fill);
      // Share Claimed: the "Referred:" names of the people who enrolled with this sharer's code.
      if (Array.isArray(p.referredIds)) {
        p.referredNames = p.referredIds.map((rid: string) => this.mapProfile[rid]?.name || this.shareProfileNames[rid] || 'Unknown');
      }
    }
    this.applyFilterSide();
  }

  private initializeJourneyData() {
    const journeyRef = collection(this.firestoreDefault, 'journey');
    getDocs(journeyRef).then(snap => {
      snap.docs.forEach(e => {
        const element = e.data();
        element['id'] = e.id;
        this.JourneyMap[element['id']] = element['journey'];
      });
    });
    const tierRef = collection(this.firestoreDefault, 'tier');
    getDocs(tierRef).then(snaptier => {
      snaptier.docs.forEach(e => {
        const element = e.data();
        element['id'] = e.id;
        this.tierMap[element['id']] = element['tier'];
      });
    });
  }

  private setupRecalculationDebounce() {
    this.recalculateSubject$
      .pipe(debounceTime(300), takeUntil(this.destroy$))
      .subscribe(() => { this.performRecalculation(); });
  }

  async ngOnInit() {
    this.loadT0 = performance.now();
    this.filteredParticipants = this.selectedParticipants;
    // The signed-in profile id comes from accessService (below), which reads the roles once and keeps them — this
    // used to read them a second time, in series, before anything else could start (2026-12-01, load time).
    this.workshopId = this.route.snapshot.paramMap.get('id');
    if (!this.workshopId) {
      this.workshopId = this.route.snapshot.queryParamMap.get('workshopId');
    }

    if (this.workshopId) {
      // Resolve permissions before the first render of the header, so the
      // action buttons never flash into view and then disappear.
      try {
        this.access = await this.accessService.accessFor(this.workshopId);
      } catch (error) {
        console.error('Error loading dashboard access:', error);
      }
      try {
        this.loggedinProfile = await this.accessService.currentProfileId();
      } catch (error) {
        console.error('Error loading profile:', error);
      }
      this.loadMark('access');
      this.accessResolved = true;
      console.log('load dashboard....');
      this.loadWorkshopDashboard();
      void this.loadZoomAttendance();
      this.loadSubscriberCodes();
      this.startGlanceClock();
    }
  }

  ngAfterViewInit() {
    this.dataSource.paginator = this.paginator;
    this.dataSource.sort = this.sort;
    this.setupFilterPredicate();
    this.setupSortingAccessor();
  }

  /**
   * Column ids don't match the row property names (progress vs
   * progressPercentage, completed vs completedChallenges), and category-based
   * workshops display derived values — so sorting needs its own accessor.
   */
  private setupSortingAccessor() {
    this.dataSource.sortingDataAccessor = (data: any, sortHeaderId: string) => {
      switch (sortHeaderId) {
        case 'participantId':
          return (this.mapProfile[data.profileid]?.['name'] || '').toLowerCase();
        case 'progress':
          return this.effectiveProgress(data);
        case 'completed':
          return this.effectiveCompleted(data);
        case 'status': {
          // Not Started (0) < Active (1) < Completed (2)
          const pct = this.effectiveProgress(data);
          return pct === 100 ? 2 : pct > 0 ? 1 : 0;
        }
        default:
          return data[sortHeaderId];
      }
    };
  }

  /** Progress % as shown in the table (access-based for category workshops). */
  private effectiveProgress(participant: any): number {
    return this.workshopData?.categorybased === true
      ? this.calculateAccessBasedProgress(participant).progressPercentage
      : (participant.progressPercentage ?? 0);
  }

  /** Completed count as shown in the table (access-based for category workshops). */
  private effectiveCompleted(participant: any): number {
    return this.workshopData?.categorybased === true
      ? this.calculateAccessBasedProgress(participant).completedChallenges
      : (participant.completedChallenges ?? 0);
  }

  private setupFilterPredicate() {
    // Every searchable term goes through this: a missing or non-string field must become an empty
    // haystack, never an exception. See the note on the sub-challenge name below for why a throw in
    // here is worse than it looks.
    const str = (v: any): string => (v === null || v === undefined) ? '' : String(v).toLowerCase();

    this.dataSource.filterPredicate = (data: any, filter: string) => {
      const searchStr = filter.toLowerCase();
      const participantName = str(this.mapProfile[data.profileid]?.['name']);
      // Email is a table column, so it is searchable too — people look up a row by address.
      const participantEmail = str(this.mapProfile[data.profileid]?.['email']);

      let currentChallengeName = '';
      if (this.workshopData?.challenges?.[data.currentChallengeIndex]) {
        const challenge = this.workshopData.challenges[data.currentChallengeIndex];
        if (challenge.type === 'challenge' && challenge.challenges?.[data.currentSubChallengeIndex]) {
          // A sub-challenge is not guaranteed to carry `name` — some are stored with `heading`
          // instead. Dereferencing it bare threw inside the predicate, and a throw here does not
          // just lose one field: MatTableDataSource aborts the whole filter pass, so the table
          // silently stops responding to the search box. Hence str() on every term below.
          currentChallengeName = str(challenge.challenges[data.currentSubChallengeIndex].name);
        } else if (challenge.type === 'zoomcall') {
          currentChallengeName = `${challenge.heading}: ${challenge.subheading}`.toLowerCase();
        }
      }

      const status = data.progressPercentage === 100 ? 'completed' :
        data.progressPercentage > 0 ? 'active' : 'not started';
      const statusStr = status.toLowerCase();

      return participantName.includes(searchStr) ||
        participantEmail.includes(searchStr) ||
        currentChallengeName.includes(searchStr) ||
        statusStr.includes(searchStr) ||
        str(data.profileid).includes(searchStr) ||
        str(data.completedChallenges).includes(searchStr) ||
        str(data.totalChallenges).includes(searchStr) ||
        str(data.progressPercentage).includes(searchStr);
    };
  }

  ngOnDestroy() {
    if (this.glanceClock) { clearInterval(this.glanceClock); this.glanceClock = null; }
    if (this.supportChatUnsub) { this.supportChatUnsub(); this.supportChatUnsub = null; }
    this.destroyed = true;
    this.clearSelectedParticipant();
    // Tear down every live Firestore listener (workshop config, enrolled,
    // participant workshop, and referral for evergreen). Guarded so one bad
    // unsubscribe can't leave the rest attached.
    this.unsubscribes.forEach(unsubscribe => {
      try { unsubscribe(); } catch (e) { console.error('unsubscribe failed', e); }
    });
    this.unsubscribes = [];
    this.destroy$.next();
    this.destroy$.complete();
    this.participantDataCache.clear();
    this.participantWorkshopMap.clear();
  }

  updateDataSource(data: any[]) {
    this.ngZone.run(() => {
      this.dataSource.data = data;
      if (this.paginator) {
        this.dataSource.paginator = this.paginator;
        this.paginator.firstPage();
      }
      // The table renders behind loading gates, so the MatSort ViewChild can
      // appear after ngAfterViewInit — re-attach whenever data lands.
      if (this.sort && this.dataSource.sort !== this.sort) {
        this.dataSource.sort = this.sort;
      }
      this.cdr.detectChanges();
    });
  }

  async loadWorkshopDashboard() {
    try {
      this.loading = true;
      this.error = null;
      // Retry after a failed progress read: wait for (and show the wait for) the new listener's first snapshot.
      if (this.progressState === 'failed') this.progressState = 'loading';
      this.setupWorkshopSnapshot();
    } catch (error) {
      console.error('Error loading workshop dashboard:', error);
      this.error = 'Failed to load workshop dashboard data';
      this.loading = false;
    }
  }

  async setupWorkshopSnapshot() {
    if (!this.workshopId) return;

    let enrolledSnapshotInitialized = false;
    let referralSnapshotInitialized = false;
    let paymentSnapshotInitialized = false;

    const workshopRef = doc(this.firestoreDefault, 'workshopconfiguration', this.workshopId);
    const unsubscribe = onSnapshot(workshopRef, (docSnap) => {
      if (this.destroyed) return;
      if (docSnap.exists()) {
        this.workshopData = { ...docSnap.data(), docid: docSnap.id };
        this.watchSupportChat(this.workshopData['selectedgroup']);
        this.updateWorkshopDisplayData();
        // New Sign-ups: the window follows this live doc, so marking the workshop completed moves its end at once.
        this.recomputeSignups();
        this.triggerRecalculation();

        if (this.workshopData.categorybased === true) {
          this.loadCategoryNames();
        }

        if (this.workshopData.evergreenWorkshop === true && !referralSnapshotInitialized) {
          referralSnapshotInitialized = true;
          this.setupWorkshopReferralSnapshot();
        }

        // Purchasers list: evergreen + paid workshops only.
        if (this.workshopData.evergreenWorkshop === true && this.workshopData.payment === true
            && !paymentSnapshotInitialized) {
          paymentSnapshotInitialized = true;
          this.setupWorkshopPaymentSnapshot();
        }

        if (!enrolledSnapshotInitialized) {
          enrolledSnapshotInitialized = true;
          this.loadMark('workshop');
          // The enrolled list first, on its own: registered together, its small snapshot came back behind the large
          // participant workshop download. Progress starts from the first enrolled snapshot (2026-12-01, load time).
          this.setupEnrolledParticipantsSnapshot();
        }
      } else {
        this.error = 'Workshop not found';
        this.loading = false;
      }
    }, (error) => {
      this.error = `Error loading workshop: ${error.message}`;
      this.loading = false;
    });

    this.unsubscribes.push(unsubscribe);
  }

  // Evergreen only: live counts of share referrals for this workshop.
  // Share Clicked = docs with no/0 `claimed`; Share Claimed = docs with `claimed > 0`.
  setupWorkshopReferralSnapshot() {
    if (!this.workshopId) return;
    const workshopRef = doc(this.firestoreDefault, 'workshopconfiguration', this.workshopId);
    const referralQuery = query(
      collection(this.firestoreDefault, 'workshopreferral'),
      where('workshopref', '==', workshopRef)
    );
    const unsubscribe = onSnapshot(referralQuery, async (snap) => {
      const clicked: string[] = [];
      const claimed: string[] = [];
      const referralByProfile: { [id: string]: string } = {};
      snap.forEach(d => {
        const data: any = d.data();
        if (!data?.profileid) return;
        const claimedCount = Number(data?.claimed) || 0; // missing/0 => 0
        if (claimedCount > 0) {
          claimed.push(data.profileid);
          if (data?.referralcode) referralByProfile[data.profileid] = data.referralcode;
        } else {
          clicked.push(data.profileid);
        }
      });
      this.shareClickedProfileIds = clicked;
      this.shareClaimedProfileIds = claimed;
      this.shareClaimedReferralByProfile = referralByProfile;
      // Referral sharers may not be enrolled, so resolve their names from profile_data.
      const names = await this.getProfileNameMapForIds([...clicked, ...claimed]);
      if (this.destroyed) return; // component torn down while awaiting
      this.shareProfileNames = names;
    }, (err) => console.error('workshopreferral snapshot error', err));

    this.unsubscribes.push(unsubscribe);
  }

  // Evergreen + paid only: live list of purchasers for this workshop.
  // workshoppaymentlog docs where workshopref == this workshop; each has `profileid`.
  setupWorkshopPaymentSnapshot() {
    if (!this.workshopId) return;
    const workshopRef = doc(this.firestoreDefault, 'workshopconfiguration', this.workshopId);
    const paymentQuery = query(
      collection(this.firestoreDefault, 'workshoppaymentlog'),
      where('workshopref', '==', workshopRef)
    );
    const unsubscribe = onSnapshot(paymentQuery, async (snap) => {
      const seen = new Set<string>();
      const ids: string[] = [];
      snap.forEach(d => {
        const data: any = d.data();
        const pid = data?.profileid;
        if (pid && !seen.has(pid)) {
          seen.add(pid);
          ids.push(pid);
        }
      });
      this.purchaseProfileIds = ids;
      // Purchasers may not be enrolled, so resolve names from profile_data.
      const names = await this.getProfileNameMapForIds(ids);
      if (this.destroyed) return; // component torn down while awaiting
      this.purchaseProfileNames = names;
    }, (err) => console.error('workshoppaymentlog snapshot error', err));

    this.unsubscribes.push(unsubscribe);
  }

  /** profileid -> the tag names on their enrolled doc. Shown as chips on Total Enrolled, Existing Participants and New Users cards. */
  enrolledTagNames: Record<string, string[]> = {};
  /** Total Enrolled panel's Tag filter: the tag names carried by people in the panel, A→Z. */
  enrolledTagOptions: string[] = [];
  /** Ticked tag names; a person matches when they carry any of them. */
  selectedTagFilters: string[] = [];
  /** The panels with a Tag filter: everyone in them is enrolled, so each has an enrolled doc to read tags from. */
  private static readonly TAG_FILTER_PANELS = ['totalEnrolled', 'existUsersEnrolled', 'totalNewUsers'];

  get showTagFilter(): boolean {
    return WorkshopDashboardComponent.TAG_FILTER_PANELS.includes(this.selectedStatusInfo?.status);
  }

  /** First enrolled doc per person, the same one buildParticipantEntry reads. */
  private firstEnrolledDocs(): Map<string, any> {
    const docs = new Map<string, any>();
    for (const e of this.enrolledParticipants || []) {
      if (e?.profileid && !docs.has(e.profileid)) docs.set(e.profileid, e);
    }
    return docs;
  }

  /** An enrolled doc's tag ids as names, in stored order. A tag id with no newusertags doc is left out. */
  private tagNamesOf(enrolledDoc: any, names: Map<string, string>): string[] {
    return (Array.isArray(enrolledDoc?.tags) ? enrolledDoc.tags : [])
      .map((id: string) => names.get(id)).filter((n: string | undefined): n is string => !!n);
  }

  /** Participant Data header: the tag names on the opened person's enrolled doc (operator 2026-11-13). */
  selectedParticipantTags: string[] = [];

  private async loadSelectedParticipantTags(enrolledDoc: any): Promise<void> {
    this.selectedParticipantTags = [];
    const names = await this.loadTagNames(Array.isArray(enrolledDoc?.tags) ? enrolledDoc.tags : []);
    // Someone else may have been opened while the names were read.
    if (this.selectedParticipantData?.profileid !== enrolledDoc?.profileid) return;
    this.selectedParticipantTags = this.tagNamesOf(enrolledDoc, names);
  }

  /** Read the tag names for everyone enrolled, when a Tag-filter panel (Total, Exist Users, New Users Enrolled) opens. */
  private async loadEnrolledTagNames(): Promise<void> {
    const inPanel = new Set((this.selectedParticipants || []).map((p: any) => p?.profileid));
    const docs = this.firstEnrolledDocs();
    const names = await this.loadTagNames([...docs.values()].flatMap(e => e?.tags || []));
    const out: Record<string, string[]> = {};
    const options = new Set<string>();
    for (const [pid, e] of docs) {
      const n = this.tagNamesOf(e, names);
      if (!n.length) continue;
      out[pid] = n;
      if (inPanel.has(pid)) n.forEach(t => options.add(t));
    }
    this.enrolledTagNames = out;
    this.enrolledTagOptions = [...options].sort((a, b) => a.localeCompare(b));
  }

  toggleTagFilter(tag: string) {
    const idx = this.selectedTagFilters.indexOf(tag);
    if (idx >= 0) { this.selectedTagFilters.splice(idx, 1); } else { this.selectedTagFilters.push(tag); }
    this.applyFilterSide();
  }

  clearTagFilters() {
    this.selectedTagFilters = [];
    this.applyFilterSide();
  }

  /** newusertags id -> name, read only for the ids asked for; ids already read are kept for the session. */
  private tagNameCache = new Map<string, string>();
  private async loadTagNames(ids: string[]): Promise<Map<string, string>> {
    const missing = [...new Set(ids)].filter(id => typeof id === 'string' && id && !this.tagNameCache.has(id));
    const BATCH_SIZE = 30; // Firestore 'in' query limit
    try {
      const snaps = await Promise.all(Array.from({ length: Math.ceil(missing.length / BATCH_SIZE) }, (_, i) =>
        getDocs(query(collection(this.firestoreDefault, 'newusertags'),
          where(documentId(), 'in', missing.slice(i * BATCH_SIZE, (i + 1) * BATCH_SIZE))))));
      for (const snap of snaps) {
        for (const d of snap.docs) this.tagNameCache.set(d.id, (d.data()?.['name'] ?? '').toString().trim());
      }
      // A tag doc that no longer exists is remembered as blank so it is not asked for again.
      for (const id of missing) if (!this.tagNameCache.has(id)) this.tagNameCache.set(id, '');
    } catch (err) {
      // The export still downloads; the Tags column is just empty for what could not be read.
      console.error('Could not read tag names:', err);
    }
    return this.tagNameCache;
  }

  // Batched profileid -> name lookup from the full profile_data directory.
  async getProfileNameMapForIds(profileIds: string[]): Promise<{ [id: string]: string }> {
    const nameMap: { [id: string]: string } = {};
    const uniqueIds = [...new Set(profileIds)].filter(Boolean);
    if (uniqueIds.length === 0) return nameMap;
    const BATCH_SIZE = 30; // Firestore 'in' query limit
    const batches: Promise<any>[] = [];
    for (let i = 0; i < uniqueIds.length; i += BATCH_SIZE) {
      const batchIds = uniqueIds.slice(i, i + BATCH_SIZE);
      const q = query(
        collection(this.firestoreDefault, 'profile_data'),
        where(documentId(), 'in', batchIds)
      );
      batches.push(getDocs(q));
    }
    const results = await Promise.all(batches);
    for (const snap of results) {
      for (const d of snap.docs) {
        nameMap[d.id] = d.data()?.['name'] || 'Unknown';
      }
    }
    return nameMap;
  }

  async loadSubscriberCodes(): Promise<void> {
    try {
      const ref = doc(this.firestoreDefault, 'static meta data', 'Subscriber Code');
      const snap = await getDoc(ref);
      if (snap.exists()) {
        const data = snap.data();
       this.subscriberCodes = Array.isArray(data?.['codes'])? [...data['codes']].reverse(): [];
      }
    } catch (error) {
      console.error('Error:'+ error);
    }
  }

  onCodeSelectionChange(event: any) {
    const selectedValues = event.value;
    const isAllSelected =
      selectedValues.includes('ALL');
    if (isAllSelected) {
      if (this.selectedSubscriberCode.length === this.subscriberCodes.length + 1) {
        this.selectedSubscriberCode = [];
      } else {
        this.selectedSubscriberCode = [
          'ALL',
          ...this.subscriberCodes
        ];

      }
    } else {
      this.selectedSubscriberCode =
        selectedValues.filter(
          (x: string) => x !== 'ALL'
        );

    }
    this.applyFilterSide();
  }

  // ============ Email / WhatsApp / Notification ============
  // The three send paths live in CommunicationSendersService, shared with the Engagement dashboard v2
  // (operator 2026-11-03). These keep the dashboard's access check and its side-panel default list.

  /**
   * Email — the side panel's button; `recipients` lets the Communication dialog reuse it. The three senders read
   * contact details from each entry's metadata, which new users get from new_user_data: wait for it first, so a
   * panel opened before it landed sends to its new users too (their entries are filled in when it lands).
   */
  async sendEmailToSelectedParicipant(recipients?: any[]) {
    if (!this.can('sendcommunication')) return;
    await this.newUserDataReady;
    if (this.destroyed) return;
    return this.senders.email(recipients ?? this.filteredParticipants);
  }

  /**
   * Opens the mail composer and sends to `recipients` — or, when none are given, to
   * the side panel's current list, exactly as before. The Communication dialog
   * passes its own list so it reuses this path unchanged.
   */
  async sendMail(recipients?: any[]) {
    const list = recipients ?? this.filteredParticipants;
    const { SendmessagesComponent } = await import('./sendmessages/sendmessages.component');
    const ref = this.dialog.open(SendmessagesComponent, {
      width: '1000px',
      maxWidth: '95vw',
      maxHeight: '90vh',
      data: { type: 'mail' }
    });

    ref.afterClosed().subscribe(async (result) => {
      await this.handleDialogResult(result, list);
    });
  }

  /** WhatsApp — same contract as sendMail(recipients?). */
  async sendWatti(recipients?: any[]) {
    if (!this.can('sendcommunication')) return;
    await this.newUserDataReady;   // see sendEmailToSelectedParicipant
    if (this.destroyed) return;
    return this.senders.whatsapp(recipients ?? this.filteredParticipants);
  }

  private getCloudFunctionUrl(functionName: string): string {
    const projectId = environment.firebase.projectId;
    const projectUrlMap: Record<string, string> = {
      'test-environment-841c3': `https://us-central1-test-environment-841c3.cloudfunctions.net/${functionName}`,
      'starlabs-test': `https://us-central1-starlabs-test.cloudfunctions.net/${functionName}`,
      'fir-sample-aae4a': `https://us-central1-fir-sample-aae4a.cloudfunctions.net/${functionName}`,
      'launch-your-legacy-development': `https://us-central1-fir-sample-aae4a.cloudfunctions.net/${functionName}`,
    };
    return projectUrlMap[projectId] || '';
  }

  private async handleDialogResult(result: any, list: any[] = this.filteredParticipants) {
    if (result?.action === 'sent') {
      if (result.type === 'mail') {
        const { subject, message } = result;
        const recipients = list
          .filter(participant => {
            const metadata = participant['metadata'];
            return metadata && metadata['email'] && metadata['name'];
          })
          .map(participant => {
            const metadata = participant['metadata'];
            return { profileid: participant['profileid'], email: metadata['email'], name: metadata['name'] };
          });

        if (recipients.length === 0) {
          this.snackbarService.show('No valid recipients found');
          return;
        }

        const bulkPayload = { type: 'mail', subject, message, recipients };
        const url = this.getCloudFunctionUrl('workshopprogressmessage');

        try {
          const response = await firstValueFrom(this.http.post(url, bulkPayload, { responseType: 'json' }));
          const res = response as any;
          const successfulSends = res.successCount || 0;
          const failedSends = res.failureCount || 0;
          const totalParticipants = recipients.length;

          let snackBarMessage = '';
          if (successfulSends === totalParticipants) {
            snackBarMessage = `Message successfully sent to all ${totalParticipants} participants!`;
          } else if (successfulSends > 0) {
            snackBarMessage = `Sent to ${successfulSends} participants. Failed to send to ${failedSends}.`;
          } else {
            snackBarMessage = `Failed to send message to all participants.`;
          }
          this.snackbarService.show(snackBarMessage);
        } catch (error) {
          console.error('Failed to send bulk emails:', error);
          this.snackbarService.show('Failed to send bulk emails');
        }

      } else if (result.type === 'whatsapp') {
        const { templateName, customParams } = result;
        const participants = list
          .filter(participant => {
            const metadata = participant['metadata'];
            return metadata && metadata['phonenumber'] && metadata['name'];
          })
          .map(participant => {
            const metadata = participant['metadata'];
            const name = metadata['name'];
            let cc = metadata['countryCode'] || metadata['countrycode'] || '';
            cc = cc.trim();
            if (cc && !cc.startsWith('+')) cc = '+' + cc;
            let phone = metadata['phonenumber']?.toString().trim() || '';
            phone = phone.replace(/^\+/, '');
            const fullPhoneNumber = cc ? `${cc}${phone}` : phone;
            const processedParams = customParams.map((param: any) => ({
              name: param.name,
              value: param.value.replace(/\{\{name\}\}/g, name)
            }));
            return { profileid: participant['profileid'], phonenumber: fullPhoneNumber, name, customParams: processedParams };
          });

        if (participants.length === 0) {
          this.snackbarService.show('No valid participants found');
          return;
        }

        const bulkPayload = { type: 'whatsapp', templateName, participants };
        const url = this.getCloudFunctionUrl('workshopprogressmessage');

        try {
          const response = await firstValueFrom(this.http.post(url, bulkPayload, { responseType: 'json' }));
          const res = response as any;
          const successfulSends = res.successCount || 0;
          const failedSends = res.failureCount || 0;
          const totalParticipants = participants.length;
          const broadcastName = res.broadcastName || ' ';
          let snackBarMessage = '';
          if (successfulSends === totalParticipants) {
            snackBarMessage = `WhatsApp broadcast "${broadcastName}" sent successfully to all ${totalParticipants} participants!`;
          } else if (successfulSends > 0) {
            snackBarMessage = `Broadcast "${broadcastName}": Sent to ${successfulSends} participants. Failed: ${failedSends}.`;
          } else {
            snackBarMessage = `Failed to send WhatsApp message to all participants.`;
          }
          this.snackbarService.show(snackBarMessage);
        } catch (error) {
          console.error('Failed to send bulk WhatsApp:', error);
          this.snackbarService.show('Failed to send bulk WhatsApp messages');
        }
      }
    } else if (result?.action === 'closed') {
      console.log('closed');
    }
  }

  /** In-app notification — same contract as sendMail(recipients?). */
  async sendNotificationinBreakthrough(recipients?: any[]) {
    if (!this.can('sendcommunication')) return;
    await this.newUserDataReady;   // see sendEmailToSelectedParicipant
    if (this.destroyed) return;
    return this.senders.notification(recipients ?? this.filteredParticipants);
  }

  updateWorkshopDisplayData() {
    if (!this.workshopData) return;
    this.workshopTitle = this.workshopData.detailpage?.title || '';
    this.workshopDescription = this.workshopData.detailpage?.shortdescription || '';
    this.workshopType = this.workshopData.categorybased === true ? 'CP Workshop' : 'Workshop';
    this.workshopStartDateFormatted = this.formatDate(this.workshopData.detailpage?.workshopStartDate);
    this.workshopEndDateFormatted = this.formatDate(this.workshopData.detailpage?.workshopEndDate);
    this.optinStartFormatted = this.formatDate(this.workshopData.detailpage?.registrationStartDate);
    this.optinEndFormatted = this.formatDate(this.workshopData.detailpage?.registrationEndDate);
    if (this.workshopData.categorybased === true) {
      if (!this.displayedColumns.includes('type')) {
        // Email belongs immediately after the name, so Type goes in after Email rather than
        // after Participant. Falls back to Participant if Email is ever taken out.
        const anchor = this.displayedColumns.indexOf('email') > -1 ? 'email' : 'participantId';
        const idx = this.displayedColumns.indexOf(anchor);
        this.displayedColumns.splice(idx + 1, 0, 'type');
      }
    } else {
      const typeIdx = this.displayedColumns.indexOf('type');
      if (typeIdx > -1) this.displayedColumns.splice(typeIdx, 1);
    }
  }

  updateParticipantDisplayData() {
    if (!this.participantWorkshopData || !this.selectedParticipantData) {
      this.displayChallenges = [];
      return;
    }

    const progressData = this.selectedParticipantData.progressData;

    this.displayChallenges = this.participantWorkshopData.challenges?.map((challenge: any, challengeIndex: number) => {
      const workshopChallenge = this.workshopData?.challenges?.[challengeIndex];
      const isCurrentChallenge = progressData?.currentChallengeIndex === challengeIndex;

      const challengeStatus = this.calculateChallengeDisplayStatus(challenge, challengeIndex);

      const displayChallenge = {
        challengeIndex,
        challengeName: workshopChallenge ? `${workshopChallenge.heading}: ${workshopChallenge.subheading}` : 'Unknown Challenge',
        challengeType: (challenge.type || '').charAt(0).toUpperCase() + (challenge.type || '').slice(1),
        statusClass: challengeStatus,
        statusDisplayName: this.statusDisplayMap.get(challengeStatus) || 'Unknown Status',
        isCurrentChallenge,
        challengeMetadata: {
          started: challenge.started ? this.formatDate(challenge.started) : null,
          completed: challenge.completed ? this.formatDate(challenge.completed) : null,
          manualCompletion: challenge.manualcompletion || false
        },
        subChallenges: []
      };

      if (challenge.type === 'challenge' && challenge.challenges) {
        displayChallenge.subChallenges = challenge.challenges.map((subChallenge: any, subIndex: number) => {
          const isCurrentSubChallenge = isCurrentChallenge && progressData?.currentSubChallengeIndex === subIndex;
          const subStatus = this.normalizeStatus(subChallenge.status);
          let oldResults = [];
          if (subChallenge.oldresult && subChallenge.oldresult.length > 0) {
            if (subChallenge.type === 'assignment' && subChallenge.assignmenttype === 'question') {
              oldResults = subChallenge.oldresult.map((oldItem: any, index: number) => ({
                index, result: oldItem.result,
                date: oldItem.date ? this.formatDate(oldItem.date) : null,
                notes: oldItem.notes || [], isQuestionAssignment: true
              }));
            } else {
              oldResults = subChallenge.oldresult.map((oldItem: any, index: number) => ({
                index, result: oldItem.result,
                date: oldItem.date ? this.formatDate(oldItem.date) : null,
                notes: oldItem.notes || [], isQuestionAssignment: false
              }));
            }
          }

          let quizResultsCount = 0;
          if (subChallenge.type === 'quiz' && subChallenge.status === 'completed') {
            if (subChallenge.quizResults && Array.isArray(subChallenge.quizResults)) {
              quizResultsCount = subChallenge.quizResults.length;
            } else if (subChallenge.result) {
              quizResultsCount = 1;
            }
          }

          return {
            subChallengeIndex: subIndex,
            subChallengeName: subChallenge.name || 'Unknown Sub-Challenge',
            subChallengeType: (subChallenge.type || '').charAt(0).toUpperCase() + (subChallenge.type || '').slice(1),
            platformName: this.platformNameOf(subChallenge),
            statusClass: subStatus,
            statusDisplayName: this.statusDisplayMap.get(subStatus) || 'Unknown Status',
            isCurrentSubChallenge,
            startedDate: subChallenge.started ? this.formatDate(subChallenge.started) : '',
            completedDate: subChallenge.completed ? this.formatDateTime(subChallenge.completed) : '',
            canViewForm: subChallenge.type === 'form' && subChallenge.status === 'completed' && subChallenge.result,
            canViewQuiz: subChallenge.type === 'quiz' && subChallenge.status === 'completed' && (subChallenge.quizResults || subChallenge.result),
            quizResultsCount,
            canViewVA: subChallenge.type === 'videoask' && subChallenge.status === 'completed' && subChallenge.result,
            canViewAssignmentForm: subChallenge.type === 'assignment' && subChallenge.assignmenttype === 'form' && (subChallenge.status === 'completed' || subChallenge.status === 'inreview' || subChallenge.status === 'rework') && subChallenge.result,
            canViewAssignmentQuestion: subChallenge.type === 'assignment' && subChallenge.assignmenttype === 'question' && (subChallenge.status === 'completed' || subChallenge.status === 'inreview' || subChallenge.status === 'rework') && subChallenge.assignmentresult,
            canViewAssignmentQuestionText: subChallenge.type === 'assignment' && subChallenge.assignmenttype === 'question' && (subChallenge.status === 'completed' || subChallenge.status === 'inreview' || subChallenge.status === 'rework') && subChallenge.result && subChallenge.submissionformat === 'text',
            hasOldResults: subChallenge.oldresult && subChallenge.oldresult.length > 0,
            oldResults,
            hasAssignmentData: subChallenge.type === 'assignment' && (subChallenge.reviewassignemnt || subChallenge.result || subChallenge.assignmentresult),
            hasCompletionNotes: subChallenge.status === 'completed' && subChallenge.completionNotes && subChallenge.completionNotes.length > 0,
            completionNotes: subChallenge.completionNotes || [],
            metadata: {
              reviewRequired: subChallenge.reviewassignemnt || false,
              hasResult: !!(subChallenge.result || subChallenge.assignmentresult || subChallenge.quizResults),
              originalData: subChallenge
            }
          };
        });
      }

      return displayChallenge;
    }) || [];

    if (this.workshopData?.categorybased === true && this.selectedParticipantData) {
      this.displayChallenges = this.displayChallenges.filter(
        (dc: any) => this.doesParticipantHaveAccessToChallenge(this.selectedParticipantData.profileid, dc.challengeIndex)
      );
    }
  }

  async setupEnrolledParticipantsSnapshot() {
    if (!this.workshopId) return;

    const workshopRef = doc(this.firestoreDefault, 'workshopconfiguration', this.workshopId);
    const enrolledQuery = query(
      collection(this.firestoreDefault, 'workshop participant enrolled'),
      where('workshopref', '==', workshopRef)
    );

    const unsubscribe = onSnapshot(enrolledQuery, async (querySnap) => {
      const gen = ++this.enrolledGen;
      this.enrolledParticipants = querySnap.docs.map(d => {
        const data = d.data();
        return {
          profileid: data['profileid'],
          participantworkshopref: data['participantworkshopref'],
          enrollmentdate: data['enrollmentdate'],
          tags: Array.isArray(data['tags']) ? data['tags'] : [],
          workshopStartedAt: data['workshopStartedAt'],
          status: data['status'],
          workshopcategory: data['workshopcategory'] || null,
          referralcode: data['referralcode'] || null,
          id: d.id
        };
      });
      this.enrolledDelivered = true;
      // New Sign-ups counts enrolled people only: a new enrolment (or a removed one) changes it.
      this.recomputeSignups();

      if (!this.progressStarted) {
        this.progressStarted = true;
        this.loadMark('enrolled');
        // Progress downloads while the participant details are read (in parallel, off this channel).
        this.setupParticipantWorkshopSnapshot();
      }
      const enrolledProfileIds = this.enrolledParticipants.map(p => p.profileid);
      // NOT new_user_data (2026-11-18): the dashboard paints without it. Until it lands the overlay is empty and
      // the three People cards wait; onNewUserDataSettled then rebuilds the map from the docdata kept here.
      await this.loadEnrolledMeta(gen, enrolledProfileIds);
    }, (error) => {
      this.error = `Error loading participants: ${error.message}`;
      this.loading = false;
    });

    this.unsubscribes.push(unsubscribe);
  }

  /**
   * The enrolled snapshot's participant metadata read, then applyEnrolledMeta. A failed read is logged (it used to
   * reject unhandled) and counts as finished, so Not in Chat Group stops waiting on it: the people it was to
   * identify are listed as before, and the next enrolled snapshot reads again (2026-11-19 review).
   */
  private async loadEnrolledMeta(gen: number, enrolledIds: string[]): Promise<void> {
    let docdata: Record<string, any>;
    try {
      docdata = (await this.getParticipantMetaMapForIds(enrolledIds)).docdata;
    } catch (err) {
      console.error('Error reading participant metadata for the enrolled list:', err);
      if (this.destroyed) return;
      this.enrolledGenDone = Math.max(this.enrolledGenDone, gen);
      this.recomputeNotInChat();
      // The page used to stay on "Loading workshop dashboard..." until the next enrolled snapshot (2026-12-01).
      if (!this.metaFirstDone) {
        this.metaFirstDone = true;
        this.recomputeDerivedState();
        this.snackbarService.show('Could not load the participant details. Reload the page to try again.', 'Close', 6000);
      }
      // Also after Retry (loading set again while the details were already in once).
      this.finishLoadingIfReady();
      this.cdr.markForCheck();
      return;
    }
    if (this.destroyed) return; // component torn down while awaiting
    this.applyEnrolledMeta(gen, enrolledIds, docdata);
  }

  /**
   * What an enrolled snapshot does once its participant metadata has landed. Returns false, doing nothing, when a
   * newer snapshot's read landed first (2026-11-19): this older id list would put late enrollees back to "Unknown",
   * and the newer one has done all of this. An older read that lands first still applies, so first paint never
   * waits for a later snapshot.
   */
  private applyEnrolledMeta(gen: number, enrolledIds: string[], docdata: Record<string, any>): boolean {
    this.enrolledGenDone = Math.max(this.enrolledGenDone, gen);
    if (gen < this.enrolledGenApplied) return false;
    this.enrolledGenApplied = gen;
    this.appliedEnrolledIds = enrolledIds;
    this.participantMetaDocdata = docdata;
    // Overlay only the still-new users: a moved-to-existing person keeps their
    // `participant metadata` (which carries activejourney / customerstatus).
    this.mapProfile = { ...docdata, ...this.newUserOverlay() };
    // Enrolled after the one-time new_user_data read (2026-11-19). Before recomputeNotInChat, so the ids it
    // starts looking up are left out of Not in Chat Group meanwhile. Never awaited: this goes on.
    void this.fillMissingNewUsers();
    this.recomputeNotInChat();
    void this.loadSaleAchieved();
    // Participant progress lives in its own snapshot (setupParticipantWorkshopSnapshot);
    // here we just re-derive from the current (live) participantWorkshopMap.
    this.recomputeDerivedState();

    if (!this.metaFirstDone) { this.metaFirstDone = true; this.loadMark('details'); }
    this.finishLoadingIfReady();
    return true;
  }

  // ───────── first paint (2026-12-01, load time) ─────────
  /**
   * The page appears once the participant details are in (applyEnrolledMeta, or its failure) — about 6s on a
   * 1,175-person workshop, where the progress download took ~20s more (measured 2026-12-01). Everything that needs the
   * progress docs waits on `progressState` instead (operator: "Both"): its figures show the loading bar, its cards are
   * disabled and their click handlers refuse (progressPending), its lists say "Loading progress…" — never a false 0.
   */
  private metaFirstDone = false;
  /** The first participant workshop snapshot: 'failed' = the listener errored (figures say "—"). */
  progressState: 'loading' | 'ready' | 'failed' = 'loading';
  private progressStarted = false;
  private loadT0 = 0;
  private loadMarks: Record<string, number> = {};

  private loadMark(step: string): void {
    const marks = (this.loadMarks ??= {});
    if (marks[step] === undefined) marks[step] = Math.round(performance.now() - (this.loadT0 || 0));
  }

  private finishLoadingIfReady(): void {
    if (!this.loading || !this.metaFirstDone) return;
    this.loading = false;
    this.loadMark('painted');
    this.logLoadTimes();
    this.cdr.detectChanges();
  }

  /** The progress docs' first snapshot (or the listener's failure): the progress parts of the page fill in. */
  private onProgressFirst(state: 'ready' | 'failed'): void {
    if (this.progressState !== 'loading') return;
    // Rebuild what recalculateStatistics derives from progress (challenge counts, assignments / forms / VideoAsk) NOW,
    // not after the 300ms recalculation debounce — else the sections would flash zeros as the wait lifts (review).
    if (state === 'ready' && this.workshopData) this.recalculateStatistics();
    this.progressState = state;
    this.loadMark('progress');
    this.logLoadTimes();
    this.refreshOpenPanelProgress();
    this.refreshTable();
    this.cdr.markForCheck();
  }

  /**
   * A side panel opened while progress was loading built its entries without the cohort / category the progress docs
   * carry, and filtered on an empty category map. Patch those fields in place (the rest of each entry stays) and
   * re-apply the filters (review 2026-12-01).
   */
  private refreshOpenPanelProgress(): void {
    if (!this.showParticipantPanel || !Array.isArray(this.selectedParticipants)) return;
    for (const p of this.selectedParticipants) {
      if (!p?.profileid || !('isCohort' in p)) continue;   // only entries buildParticipantEntry made carry these
      const fresh = this.buildParticipantEntry(p.profileid);
      p.isCohort = fresh.isCohort;
      p.categoryId = fresh.categoryId;
      p.categoryName = fresh.categoryName;
    }
    this.applyFilterSide();
  }

  /** Progress is still loading: say so and refuse (the cards are disabled too; this covers every other way in). */
  private progressPending(): boolean {
    if (this.progressState === 'ready') return false;
    // 'failed' refuses too (review): a list built from no progress would be wrong, and Extend could write a second time.
    this.snackbarService.show(this.progressState === 'failed'
      ? 'Progress could not be loaded. Reload the page to try again.'
      : 'Progress is still loading. Try again in a moment.', 'Close', 3000);
    return true;
  }

  /** Sizes of the progress docs, measured once on the first snapshot (2026-12-01): which part of the download is what. */
  private progressSizeNote = '';
  private progressSizePending = false;
  /** One line in the browser console once the page and its progress are in (timings and sizes only, no data). */
  private loadTimesLogged = false;
  private logLoadTimes(): void {
    const m = this.loadMarks || {};
    if (this.loadTimesLogged || this.progressSizePending || m['painted'] === undefined || m['progress'] === undefined) return;
    this.loadTimesLogged = true;
    const t = (ms?: number) => (ms === undefined ? '—' : `${(ms / 1000).toFixed(1)}s`);
    console.info(`[workshop dashboard] shown after ${t(m['painted'])} · progress in after ${t(m['progress'])}`
      + ` · access ${t(m['access'])} · workshop ${t(m['workshop'])} · enrolled ${t(m['enrolled'])}`
      + ` (${this.enrolledParticipants?.length ?? 0}) · details ${t(m['details'])}`
      + ` · progress docs ${this.participantWorkshopMap?.size ?? 0}`
      + (this.progressSizeNote ? ` · ${this.progressSizeNote}` : ''));
  }

  // Live listener for participant progress (the 'participant workshop' collection).
  // Replaces the old one-time fetch + manual refresh button: any progress change
  // now re-derives the whole dashboard automatically.
  setupParticipantWorkshopSnapshot() {
    if (!this.workshopId) return;

    const workshopRef = doc(this.firestoreDefault, 'workshopconfiguration', this.workshopId);
    const pwQuery = query(
      collection(this.firestoreDefault, 'participant workshop'),
      where('workshopref', '==', workshopRef)
    );

    const unsubscribe = onSnapshot(pwQuery, (pwSnap) => {
      if (this.destroyed) return;
      this.participantWorkshopMap.clear();
      pwSnap.docs.forEach(d => {
        const data = d.data();
        const profileid: string = data['profileid'];
        if (profileid) {
          this.participantWorkshopMap.set(profileid, { id: d.id, ...data });
        }
      });
      this.recomputeDerivedState();
      const first = this.progressState === 'loading';
      if (first) this.progressSizePending = true;
      this.onProgressFirst('ready');
      // Measured after the reveal, on a 40-doc sample (review: converting all docs again delayed it); then the one line.
      if (first) setTimeout(() => {
        this.progressSizeNote = progressDocSizes(pwSnap.docs.slice(0, 40).map(d => d.data()), pwSnap.size);
        this.progressSizePending = false;
        this.logLoadTimes();
      });
    }, (err) => {
      console.error('Error listening to participant workshop collection:', err);
      if (this.progressState === 'loading') {
        this.snackbarService.show('Could not load participant progress. Reload the page to try again.', 'Close', 6000);
      }
      this.onProgressFirst('failed');
      // The listener is dead after an error: the next first enrolled snapshot (Retry) starts a new one.
      this.progressStarted = false;
    });

    this.unsubscribes.push(unsubscribe);
  }

  // Re-derives all dashboard state from the current live snapshots
  // (enrolledParticipants + participantWorkshopMap + mapProfile). Shared by the
  // enrolled-participants and participant-workshop snapshots so both stay in sync,
  // for evergreen, category-based, and plain workshops alike.
  private recomputeDerivedState() {
    this.computePlatformStats();
    if (this.workshopData?.categorybased === true) {
      this.participantCohortMap.clear();
      this.participantWorkshopCategoryMap.clear();
      for (const p of this.enrolledParticipants) {
        const pwData = this.participantWorkshopMap.get(p.profileid);
        if (pwData) {
          this.participantCohortMap.set(p.profileid, pwData['cohortparticipant'] === true);
          if (pwData['workshopcategory']) {
            this.participantWorkshopCategoryMap.set(p.profileid, pwData['workshopcategory']);
          }
        }
      }
      this.updateCohortCount();
    }

    this.rebuildProgressFromMap();
    this.updateMetrics();

    // Keep an open participant-detail panel live when its underlying data changes.
    if (this.selectedParticipantData) {
      const pid = this.selectedParticipantData.profileid;
      const pwData = this.participantWorkshopMap.get(pid) || null;
      if (pwData) {
        this.participantWorkshopData = pwData;
        this.updateParticipantDisplayData();
      }
    }

    this.triggerRecalculation();
  }

  private rebuildProgressFromMap(): void {
    this.participantProgressList = [];
    this.participantDataCache.clear();

    for (const p of this.enrolledParticipants) {
      if (p.status !== 'enrolled') continue;

      const pwData = this.participantWorkshopMap.get(p.profileid);
      if (!pwData) continue;

      const challenges = pwData['challenges'] || [];
      const progress = this.calculateParticipantProgress(p.profileid, challenges);
      this.participantDataCache.set(p.profileid, { progress, challenges });
      this.participantProgressList.push(progress);
    }
  }

  updateCohortCount() {
    this.cohortParticipantProfileIds = this.enrolledParticipants
      .filter(p => this.participantCohortMap.get(p.profileid) === true)
      .map(p => p.profileid);
    this.cohortParticipantCount = this.cohortParticipantProfileIds.length;
  }

  onParticipantClick(participant: any) {
    if (!this.can('participantprogress')) return;
    const enrolledParticipant = this.enrolledParticipants.find(
      ep => ep.profileid === participant.profileid
    );

    if (enrolledParticipant) {
      this.selectedParticipantData = {
        ...enrolledParticipant,
        progressData: participant
      };
      void this.loadSelectedParticipantTags(enrolledParticipant);
      this.loadParticipantWorkshopDataFromCache(participant.profileid);
      setTimeout(() => { this.scrollToParticipantData(); }, 500);
    }
  }

  /**
   * Side-panel person menu (operator 2026-11-17). A person has data here when they have a row in the
   * Participant Progress table: the same row object the table hands to onParticipantClick (the table's
   * filters only narrow participantProgressList, they never copy rows).
   */
  private personTableRow(p: any): any | undefined {
    const id = p?.profileid;
    return id ? this.participantProgressList.find(r => r.profileid === id) : undefined;
  }

  personHasData(p: any): boolean { return !!this.personTableRow(p); }

  /** Why a disabled "View participant data" has nothing to open: not enrolled, not started, or no progress yet. */
  personNoDataNote(p: any): string {
    if (this.progressState === 'loading') return 'Progress is still loading…';
    if (this.progressState === 'failed') return 'Progress could not be loaded';
    const id = p?.profileid;
    return personMenuNoDataNote(id ? this.enrolledParticipants.find(e => e?.profileid === id) : undefined);
  }

  /** True while the person menu is open (a tag change puts focus back into it only while it is). */
  personMenuOpen = false;
  /**
   * The name that opened the person menu, and whose it is (2026-11-19 review). Material does not close a menu when
   * its trigger is destroyed: the person menu just vanishes (menuClosed never fires, so personMenuOpen stays true)
   * and an open Manage tag submenu is left floating. So when that person leaves the panel's list,
   * closePersonMenuIfGone closes the chain first.
   */
  private personMenuTrigger: MatMenuTrigger | null = null;
  private personMenuPid: string | null = null;

  onPersonMenuOpened(trigger?: MatMenuTrigger, p?: any): void {
    this.personMenuOpen = true;
    this.personMenuTrigger = trigger ?? null;
    this.personMenuPid = p?.profileid ?? null;
    // Manage tag: start reading the tag list now, so it is there by the time its submenu opens.
    this.loadSegmentTags();
  }

  onPersonMenuClosed(): void {
    this.personMenuOpen = false;
    this.personMenuTrigger = null;
    this.personMenuPid = null;
  }

  /**
   * Runs whenever the panel's list is rebuilt (applyFilterSide): the person menu is closed — its submenu with it,
   * as that listens for the person menu's close — while its row is still on the page, if the person is no longer
   * listed. For example: their tag was just removed under a ticked Tag filter, or they were added to the chat group.
   * Someone still listed keeps the menu open (trackPanelPerson keeps their row).
   */
  private closePersonMenuIfGone(): void {
    const trigger = this.personMenuTrigger;
    if (!trigger?.menuOpen) return;
    const pid = this.personMenuPid;
    if (pid && (this.filteredParticipants || []).some((x: any) => x?.profileid === pid)) return;
    trigger.closeMenu();
  }

  /** The panel rows are tracked by person, so a rebuilt entry for the same person keeps its row (and menu). */
  trackPanelPerson(i: number, p: any): any { return p?.profileid ?? i; }

  // ───────── Manage tag (operator 2026-11-19; specs/plans/2026-11-19-dashboard-person-manage-tag.md) ─────────
  // Only for the shared clear list (canManageTags). Lists the segment tags (the same list New Users offers) and
  // adds or removes one on the person's enrolled doc for this workshop — its tags field and nothing else.

  /** The segment tags, A→Z. Read once per visit, on the first person-menu open; never on the first-paint path. */
  segmentTags: SegmentTag[] = [];
  /** idle = not asked yet; a failed read is asked again the next time a person menu or the submenu opens. */
  segmentTagsState: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
  /** profileid + tag id while that change is being written: the item is disabled and shows a spinner. */
  private personTagBusy = new Set<string>();

  private loadSegmentTags(): void {
    if (!this.canManageTags || this.segmentTagsState === 'loading' || this.segmentTagsState === 'ready') return;
    this.segmentTagsState = 'loading';
    // From the server only (2026-11-19 review): offline, getDocs would answer from the cache, which holds just the
    // tags loadTagNames read by id — a partial list kept as 'ready' for the rest of the visit. getDocsFromServer
    // fails instead, so the state goes to 'failed' and the next menu or submenu open asks again.
    getDocsFromServer(query(collection(this.firestoreDefault, 'newusertags'), where('type', '==', 'newusersegments')))
      .then(snap => {
        if (this.destroyed) return;
        const rows = snap.docs.map(d => ({ id: d.id, name: d.data()?.['name'] }));
        // The names also serve the chips, Top tags and the export (they read tagNameCache).
        for (const r of rows) this.tagNameCache.set(r.id, (r.name ?? '').toString().trim());
        this.segmentTags = segmentTagList(rows);
        this.segmentTagsState = 'ready';
      })
      .catch(err => {
        console.error('Could not read the tag list:', err);
        if (!this.destroyed) this.segmentTagsState = 'failed';
      })
      .finally(() => { if (!this.destroyed) this.cdr.markForCheck(); });
  }

  /** The Manage tag submenu opened: retry a failed read without making the user close the person menu. */
  onPersonTagMenuOpened(): void { this.loadSegmentTags(); }

  /** The line in the submenu while there is no list to show. '' = the list is showing. */
  get segmentTagsNote(): string {
    if (this.segmentTagsState === 'failed') return "Couldn't load tags";
    if (this.segmentTagsState === 'ready') return this.segmentTags.length ? '' : 'No tags yet';
    return 'Loading tags…';
  }

  trackSegmentTag(_i: number, t: SegmentTag): string { return t.id; }

  /** Manage tag writes to an enrolled doc, so it is open only for someone enrolled in this workshop. */
  personIsEnrolled(p: any): boolean {
    const id = p?.profileid;
    return !!id && (this.enrolledParticipants || []).some(e => e?.profileid === id);
  }

  /** The person's tag ids, cached per enrolled snapshot (a new array each time) — the template asks per tag. */
  private personTagCache: { src: any[]; pid: string; set: Set<string> } | null = null;
  private personTagSet(pid: string): Set<string> {
    const c = this.personTagCache;
    if (c && c.src === this.enrolledParticipants && c.pid === pid) return c.set;
    const set = personTagIds(this.enrolledParticipants, pid);
    this.personTagCache = { src: this.enrolledParticipants, pid, set };
    return set;
  }

  /** The ✓: the live enrolled snapshot, so it follows a change as soon as it is made (and if it fails, back). */
  personHasTag(p: any, tagId: string): boolean { return !!p?.profileid && this.personTagSet(p.profileid).has(tagId); }

  private personTagKey(pid: string, tagId: string): string { return `${pid}/${tagId}`; }   // '/' cannot occur in a doc id
  isPersonTagBusy(p: any, tagId: string): boolean {
    return !!p?.profileid && this.personTagBusy.has(this.personTagKey(p.profileid, tagId));
  }

  /**
   * Choose a tag: added when the person does not carry it, removed when they do (tagTogglePlan), on their enrolled
   * doc(s) for this workshop in one batch — only the tags field. The click does not reach the menu panel, so the
   * submenu stays open and several tags can be set in a row. A second click while it saves is ignored.
   */
  async togglePersonTag(event: Event, p: any, tag: SegmentTag): Promise<void> {
    event.stopPropagation();
    const pid = p?.profileid;
    if (!this.canManageTags || !pid || !tag?.id) return;
    const key = this.personTagKey(pid, tag.id);
    if (this.personTagBusy.has(key)) return;
    const plan = tagTogglePlan(this.enrolledParticipants, pid, tag.id);
    if (!plan) return;
    // Disabling the focused item drops keyboard focus to the page; it is put back once the item is enabled again.
    const item = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
    const hadFocus = !!item && document.activeElement === item;
    this.personTagBusy.add(key);
    try {
      const batch = writeBatch(this.firestoreDefault);
      const change = plan.add ? arrayUnion(tag.id) : arrayRemove(tag.id);
      for (const id of plan.docIds) batch.update(doc(this.firestoreDefault, 'workshop participant enrolled', id), { tags: change });
      await batch.commit();
      if (!this.destroyed) this.patchPersonTagChips(pid, tag.id, plan.add);
    } catch (err) {
      console.error('Could not update the tag:', err);
      if (!this.destroyed) this.snackbarService.show('Could not update the tag');
    } finally {
      this.personTagBusy.delete(key);
      if (!this.destroyed) {
        this.cdr.detectChanges();
        // Not into a menu that has just closed (its person left the panel: closePersonMenuIfGone).
        if (hadFocus && this.personMenuOpen && item?.isConnected &&
          (!document.activeElement || document.activeElement === document.body)) {
          item.focus();
        }
      }
    }
  }

  /**
   * After a tag change: the side panel and Participant Data are click-time snapshots, so the chips they show for
   * this person are brought in line here (the live enrolled snapshot already moves the ✓ and Top tags). The chips
   * read the person's first enrolled doc, as when the panel opened, with the change applied.
   */
  private patchPersonTagChips(pid: string, tagId: string, add: boolean): void {
    const names = this.tagNamesOf({ tags: applyTagToggle(this.firstEnrolledDocs().get(pid)?.tags, tagId, add) }, this.tagNameCache);
    if (this.selectedParticipantData?.profileid === pid) this.selectedParticipantTags = names;
    if (!this.showParticipantPanel || !this.showTagFilter) return;
    if (!(this.selectedParticipants || []).some((x: any) => x?.profileid === pid)) return;
    const next = { ...this.enrolledTagNames };
    if (names.length) next[pid] = names; else delete next[pid];
    this.enrolledTagNames = next;
    // The panel's Tag filter offers the tags its people carry; a ticked one stays so it can be unticked.
    const inPanel = new Set((this.selectedParticipants || []).map((x: any) => x?.profileid));
    const options = new Set<string>(this.selectedTagFilters);
    for (const id of Object.keys(next)) if (inPanel.has(id)) next[id].forEach(t => options.add(t));
    this.enrolledTagOptions = [...options].sort((a, b) => a.localeCompare(b));
    if (this.selectedTagFilters.length) this.applyFilterSide();
  }

  /**
   * Close the side panel as its close button does, then open this person's Participant Data like a row click.
   * The menu hands focus back to the name, which the closing panel then hides; move it to the Participant Data
   * heading once the row click's scroll has started (500 ms), so keyboard and screen-reader users land there.
   */
  viewPersonData(p: any) {
    const row = this.personTableRow(p);
    if (!row) return;
    this.closeParticipantPanel();
    this.onParticipantClick(row);
    setTimeout(() => {
      if (this.destroyed) return;
      (document.querySelector('#participantDataCard .wdx-pd-focus') as HTMLElement | null)?.focus({ preventScroll: true });
    }, 550);
  }

  private loadParticipantWorkshopDataFromCache(profileId: string) {
    this.loadingParticipantWorkshop = true;
    this.participantWorkshopError = null;
    this.participantWorkshopData = null;

    const pwData = this.participantWorkshopMap.get(profileId);
    if (pwData) {
      this.participantWorkshopData = pwData;
      this.loadingParticipantWorkshop = false;
      this.updateParticipantDisplayData();
    } else {
      this.participantWorkshopError = 'Participant workshop data not found';
      this.loadingParticipantWorkshop = false;
    }
  }

  scrollToParticipantData(): void {
    // The redesigned section carries the id (the old .participant-data-card
    // class went away with the mat-card markup).
    const element = document.querySelector('#participantDataCard');
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'start', inline: 'nearest' });
    }
  }

  getParticipantProgress(profileId: string): number {
    const participant = this.participantProgressList.find(p => p.profileid === profileId);
    return participant ? Math.round(participant.progressPercentage) : 0;
  }

  clearSelectedParticipant() {
    this.selectedParticipantData = null;
    this.participantWorkshopData = null;
    this.displayChallenges = [];
    this.loadingParticipantWorkshop = false;
    this.participantWorkshopError = null;
  }

  private triggerRecalculation() {
    if (this.isCalculating) {
      this.pendingRecalculation = true;
      return;
    }
    this.recalculateSubject$.next();
  }

  private performRecalculation() {
    if (this.isCalculating) {
      this.pendingRecalculation = true;
      return;
    }

    this.isCalculating = true;
    requestAnimationFrame(() => {
      try {
        this.recalculateStatistics();
        this.refreshTable();
        this.isCalculating = false;
        if (this.pendingRecalculation) {
          this.pendingRecalculation = false;
          this.triggerRecalculation();
        }
      } catch (error) {
        console.error('Error during recalculation:', error);
        this.isCalculating = false;
      }
    });
  }

  /** Cache first, then delegate: the progress + cursor rules are pure — see workshop-dashboard.engine.ts.
   *  areChallengesEqual is the cache key (statuses only); everything else is the engine's. */
  calculateParticipantProgress(profileId: string, challenges: any[]) {
    const cached = this.participantDataCache.get(profileId);
    if (cached && areChallengesEqual(cached.challenges, challenges)) {
      return cached.progress;
    }
    return calculateParticipantProgress(profileId, challenges, this.workshopData?.challenges || []);
  }

  updateMetrics() {
    // The five headline lists are a rule — see workshop-dashboard.engine.ts (headlineMetrics).
    const headline = headlineMetrics(this.enrolledParticipants, this.participantProgressList);
    Object.keys(headline).forEach(k => this.metrics.set(k, headline[k]));

    if (this.workshopData?.categorybased === true) {
      this.updateCategoryWiseEnrolled();
      this.updateCohortCount();
      const facilitatorProfiles: string[] = this.workshopData?.facilitatorprofiles || [];
      const enrolledProfileIds = this.enrolledParticipants.map(p => p.profileid);
      this.facilitatorProfileIds = facilitatorProfiles.filter(id => enrolledProfileIds.includes(id));
      this.facilitatorCount = this.facilitatorProfileIds.length;
      this.updateCategoryBasedMetrics();
    }

    if (this.workshopData?.evergreenWorkshop === true) {
      this.computeEvergreenDayDistribution();
    }

    this.recomputeGlance();
  }

  // ───────── At a glance additions (2026-11-17) ─────────
  // Stored fields, not template getters: recomputed here, with every live snapshot (recomputeDerivedState)
  // and every debounced recalculation (workshop doc changes), never per change-detection pass.
  // The rules are pure — see workshop-dashboard.glance.ts. Read-only: nothing here writes.
  /** The strip on top of the sheet; null hides it. */
  glanceTimeline: GlanceTimeline | null = null;
  /** The Completion Rate list as a number (metrics 'completedParticipants'). */
  glanceCompleted = 0;
  glanceJoined: GlanceJoined = emptyGlanceJoined();
  glanceStuck = 0;
  glanceInactive = 0;
  glanceTopTags: GlanceTopTag[] = [];
  /** The From affiliate row under the tags (n = 0 hides it). Empty until new_user_data has landed. */
  glanceAffiliate: GlanceAffiliate = emptyGlanceAffiliate();
  /** False until the tag names for the enrolled docs have been read once (no empty-state flash before). */
  glanceTagsReady = false;
  /** The tag-id set the names were last read for: a new read only when it changes, never per snapshot tick. */
  private glanceTagKey: string | null = null;
  /** A read for a new tag-id set is in flight: the rows keep their previous values until it lands. */
  private glanceTagPending = false;
  /** The enrolled snapshot has delivered at least once (before that the empty list means "not loaded", not "nobody"). */
  private enrolledDelivered = false;
  /** Re-runs the date rules as time passes (the timeline day, the 7-day windows, the 3-day cutoff). */
  private glanceClock: any = null;

  /**
   * The glance rules read the clock only when data arrives; a quiet dashboard left open would freeze on
   * yesterday. Every 5 minutes, outside Angular's zone until it has something to do. Browser only.
   */
  private startGlanceClock(): void {
    if (this.glanceClock || typeof window === 'undefined') return;
    this.ngZone.runOutsideAngular(() => {
      this.glanceClock = setInterval(() => {
        if (this.destroyed) return;
        this.ngZone.run(() => this.recomputeGlance());
      }, 5 * 60 * 1000);
    });
  }

  /** ngFor keys: a live tick re-creates the row objects, not the rows (focus and clicks survive updates). */
  trackGlanceTag(_i: number, t: GlanceTopTag): string { return t.name; }
  trackGlanceBar(i: number): number { return i; }

  private recomputeGlance(): void {
    const now = Date.now();
    this.glanceTimeline = workshopTimeline({
      evergreen: this.workshopData?.evergreenWorkshop === true,
      evergreenDays: this.evergreenWorkshopDays,
      start: this.workshopData?.detailpage?.workshopStartDate,
      end: this.workshopData?.detailpage?.workshopEndDate,
    }, now);

    this.glanceCompleted = this.metrics.get('completedParticipants')?.length || 0;

    this.glanceJoined = joinedRecently(this.enrolledParticipants, now);
    this.metrics.set('joinedRecently', this.glanceJoined.profileIds);

    // Progress exactly as the progress table shows it (access-based on category workshops).
    const progressByPerson = new Map<string, number>();
    for (const p of this.participantProgressList) {
      if (p?.profileid && !progressByPerson.has(p.profileid)) progressByPerson.set(p.profileid, this.effectiveProgress(p));
    }
    const attention = needsAttention(this.enrolledParticipants, progressByPerson, this.participantWorkshopMap, now);
    this.metrics.set('startedStuck', attention.stuck);
    this.metrics.set('inactiveRecently', attention.inactive);
    this.glanceStuck = attention.stuck.length;
    this.glanceInactive = attention.inactive.length;

    // Top tags: the names come from the existing loader + cache; read only when the set of tag ids changes.
    // Not before the enrolled docs have arrived: an empty set then would mark the names "ready" for nobody.
    if (!this.enrolledDelivered) return;
    const { ids, key } = tagIdSetKey([...this.firstEnrolledDocs().values()]);
    if (key !== this.glanceTagKey) {
      this.glanceTagKey = key;
      this.glanceTagPending = true;
      void this.loadTagNames(ids).then(() => {
        if (this.destroyed || this.glanceTagKey !== key) return;   // a newer set is being read
        this.glanceTagPending = false;
        this.glanceTagsReady = true;
        this.computeTopTags();
      });
    }
    // Counts move with every snapshot even when the id set does not; this reads the cache only. While a new
    // set is being read the cache is incomplete, so the rows keep their previous values until it lands.
    if (!this.glanceTagPending) this.computeTopTags();
  }

  private computeTopTags(): void {
    if (!this.glanceTagsReady) { this.glanceTopTags = []; this.computeAffiliateRow(); return; }
    const perPerson = [...this.firstEnrolledDocs().values()].map(e => this.tagNamesOf(e, this.tagNameCache));
    this.glanceTopTags = topTags(perPerson, this.totalEnrolled);
    this.computeAffiliateRow();
  }

  /**
   * From affiliate (2026-12-18): the enrolled people whose new_user_data doc names an affiliate. Reads the
   * new_user_data map already in memory (no read of its own); empty until that read is 'ready'.
   */
  private computeAffiliateRow(): void {
    const ready = this.newUserDataState === 'ready';
    this.glanceAffiliate = ready
      ? affiliateEnrolled(this.firstEnrolledDocs().keys(), this.mapProfileNew, this.totalEnrolled, this.glanceTopTags[0]?.n || 0)
      : emptyGlanceAffiliate();
    this.metrics.set('fromAffiliate', this.glanceAffiliate.profileIds);
    this.refreshAffiliateLines();
  }

  /** From affiliate panel (2026-12-18): profileid → who they signed up through. Rebuilt with the row and when names land. */
  affiliateLines: Record<string, AffiliateLine> = {};
  /** Affiliates' names from `participant metadata`, read when the panel opens (never before). */
  private affiliateNames: Record<string, string> = {};
  /** Affiliate ids already asked for (out now or done); a failed read takes its ids out so the next open asks again. */
  private affiliateNamesAsked = new Set<string>();

  private refreshAffiliateLines(): void {
    const out: Record<string, AffiliateLine> = {};
    const nameOf = (id: string) => this.affiliateNames[id] || this.mapProfile?.[id]?.name || this.mapProfileNew?.[id]?.name;
    for (const pid of this.metrics.get('fromAffiliate') || []) {
      const line = affiliateLine(this.mapProfileNew?.[pid], nameOf);
      if (line) out[pid] = line;
    }
    this.affiliateLines = out;
  }

  /**
   * The affiliates' names for the open From affiliate panel: one read of `participant metadata` for the ids not yet
   * asked (Lite, in parallel batches, as the dashboard's own metadata read). Until it lands the line shows the saved
   * email or code. Never throws.
   */
  private async loadAffiliateNames(): Promise<void> {
    const docs = (this.metrics.get('fromAffiliate') || []).map(pid => this.mapProfileNew?.[pid]);
    const ids = affiliateOwnerIds(docs).filter(id => !this.affiliateNamesAsked.has(id));
    if (!ids.length) return;
    ids.forEach(id => this.affiliateNamesAsked.add(id));
    let found: Record<string, any>;
    try {
      found = await readParticipantMetaByProfileIds(this.firestoreDefault.app, ids);
    } catch (err) {
      ids.forEach(id => this.affiliateNamesAsked.delete(id));
      console.error('Could not read the affiliates\' names:', err);
      return;
    }
    if (this.destroyed) return;
    const next = { ...this.affiliateNames };
    for (const [docId, d] of Object.entries(found)) {
      const name = (d?.name ?? '').toString().trim();
      if (name) next[(d?.profileid || docId).toString()] = name;
    }
    this.ngZone.run(() => {
      this.affiliateNames = next;
      this.refreshAffiliateLines();
      this.cdr.markForCheck();
    });
  }

  /**
   * Top tags row: Total Enrolled with only this tag ticked in its Tag filter. The tick is applied after
   * the panel's own tag-name load has finished, so the options, the tick and the filtered list agree.
   */
  async onTopTagClick(tag: string): Promise<void> {
    this.onMetricClick('totalEnrolled');
    // Display only: the panel header takes the Top tags card's colour (panelTone); the status stays 'totalEnrolled'.
    if (this.selectedStatusInfo?.status === 'totalEnrolled') this.selectedStatusInfo = { ...this.selectedStatusInfo, from: 'topTags' };
    const load = this.enrolledTagLoad;
    await load;
    // Another panel (or another tag) was opened while the names were read.
    if (this.enrolledTagLoad !== load || !this.showParticipantPanel || this.selectedStatusInfo?.status !== 'totalEnrolled') return;
    this.selectedTagFilters = [tag];
    this.applyFilterSide();
  }

  // Buckets enrolled participants by their current workshop day, based on enrollmentdate.
  // day = floor((now - enrollmentdate) / 24h) + 1 (exact to the second). Days beyond
  // workshopDays fall into the "Completed" bucket.
  // Buckets enrolled participants by their current workshop day, based on enrollmentdate.
  // day = floor((now - enrollmentdate) / 24h) + 1 (exact to the second). Days beyond
  // workshopDays fall into the "Completed" bucket. Rule: workshop-dashboard.engine.ts.
  computeEvergreenDayDistribution() {
    const days = this.evergreenWorkshopDays;
    if (this.workshopData?.evergreenWorkshop !== true || days <= 0) {
      this.evergreenDayDistribution = [];
      this.evergreenCompletedBucket = { day: -1, count: 0, profileIds: [], completed: true };
      this.evergreenExtendedBucket = { count: 0, profileIds: [], activeCount: 0 };
      this.evergreenDayTotal = 0;
      return;
    }

    const DAY_MS = 24 * 60 * 60 * 1000;
    const now = Date.now();

    const buckets: { day: number; count: number; profileIds: string[] }[] = [];
    for (let i = 1; i <= days; i++) buckets.push({ day: i, count: 0, profileIds: [] });
    const completed = { day: -1, count: 0, profileIds: [] as string[], completed: true };
    const extended = { count: 0, profileIds: [] as string[], activeCount: 0 };
    let total = 0;

    for (const p of this.enrolledParticipants) {
      const enrolledMs = this.toMillis(p.enrollmentdate);
      if (enrolledMs == null) continue;
      total++;
      let day = Math.floor((now - enrolledMs) / DAY_MS) + 1;
      if (day < 1) day = 1; // guard against clock skew / future-dated enrollment
      if (day > days) {
        // Anyone with at least one workshop extension moves to Extended.
        const entries = this.getExtendEntries(p.profileid);
        if (entries.length > 0) {
          extended.count++;
          extended.profileIds.push(p.profileid);
          const until = this.toMillis(entries[entries.length - 1]?.extenduntill);
          if (until != null && until >= now) extended.activeCount++;
        } else {
          completed.count++;
          completed.profileIds.push(p.profileid);
        }
      } else {
        const b = buckets[day - 1];
        b.count++;
        b.profileIds.push(p.profileid);
      }
    }

    this.evergreenDayDistribution = buckets;
    this.evergreenCompletedBucket = completed;
    this.evergreenExtendedBucket = extended;
    this.evergreenDayTotal = total;
  }

  // evergreenaccessto.extendworkshop entries from the live participant
  // workshop doc ([{extenduntill, created}, ...]).
  private getExtendEntries(profileid: string): any[] {
    const pw = this.participantWorkshopMap.get(profileid);
    const arr = pw?.['evergreenaccessto']?.['extendworkshop'];
    return Array.isArray(arr) ? arr : [];
  }

  private toMillis(ts: any): number | null {
    if (!ts) return null;
    if (typeof ts.toMillis === 'function') return ts.toMillis();
    if (typeof ts.toDate === 'function') return ts.toDate().getTime();
    if (typeof ts.seconds === 'number') return ts.seconds * 1000;
    if (ts instanceof Date) return ts.getTime();
    const d = new Date(ts);
    return isNaN(d.getTime()) ? null : d.getTime();
  }

  async loadCategoryNames() {
    const categoryIds: string[] = this.workshopData?.categoriesforthisworkshop || [];
    if (categoryIds.length === 0) return;

    this.loadingCategories = true;
    try {
      const promises = categoryIds.map(async (catId: string) => {
        const catDoc = await getDoc(doc(this.firestoreDefault, 'workshopcategory', catId));
        if (catDoc.exists()) {
          this.categoryNamesMap.set(catId, catDoc.data()['name'] || 'Unknown');
        }
      });
      await Promise.all(promises);
      this.updateCategoryWiseEnrolled();
    } catch (err) {
      console.error('Error loading category names:', err);
    } finally {
      this.loadingCategories = false;
    }
  }

  updateCategoryWiseEnrolled() {
    const categoryIds: string[] = this.workshopData?.categoriesforthisworkshop || [];
    if (categoryIds.length === 0) { this.categoryWiseEnrolled = []; return; }

    this.categoryWiseEnrolled = categoryIds.map(catId => {
      const matchingParticipants = this.enrolledParticipants
        .filter(p => p.workshopcategory === catId)
        .map(p => p.profileid);
      return {
        categoryId: catId,
        categoryName: this.categoryNamesMap.get(catId) || 'Unknown',
        count: matchingParticipants.length,
        profileIds: matchingParticipants
      };
    });
  }

  onCategoryClick(category: any) {
    this.selectedParticipants = category.profileIds.map(id => this.buildParticipantEntry(id));
    this.selectedStatusInfo = {
      status: 'categoryEnrolled',
      challengeName: category.categoryName,
      subChallengeName: `${category.categoryName} Enrolled`,
      count: category.profileIds.length
    };
    this.showParticipantPanel = true;
    this.filterOption = 'all';
    this.sideSearch = '';
    this.applyFilterSide();
  }

  recalculateStatistics() {
    if (!this.workshopData) return;
    this.updateMetrics();
    this.challengeStatistics = [];

    this.workshopData.challenges?.forEach((challenge: any, challengeIndex: number) => {
      const progressList = this.getFilteredParticipantProgressList(challengeIndex);

      const challengeStats = {
        challengeIndex,
        challengeName: `${challenge.heading}: ${challenge.subheading}`,
        participantsByStatus: new Map(),
        subChallengeStats: [],
        workshopcategory: challenge.workshopcategory || []
      };

      if (challenge.type === 'challenge' && challenge.challenges) {
        this.calculateChallengeStats(challenge, challengeIndex, challengeStats, progressList);
      } else if (challenge.type === 'zoomcall') {
        this.calculateZoomCallStats(challenge, challengeIndex, challengeStats, progressList);
      }

      this.challengeStatistics.push(challengeStats);
    });

    this.prepareAssignmentsList();
    this.loadChallengeForms();
    this.loadVideoAsks();
  }

  /** Per-status participant lists behind every clickable count — see workshop-dashboard.engine.ts
   *  (challengeStatusBuckets): the four buckets are exclusive and add up to the participant total. */
  calculateChallengeStats(challenge: any, challengeIndex: number, challengeStats: any, progressList?: any[]) {
    const participants = progressList || this.participantProgressList;
    const buckets = challengeStatusBuckets(participants, challenge, challengeIndex, this.workshopData?.challenges || []);
    challengeStats.subChallengeStats.push(...buckets.subChallengeStats);
    challengeStats.participantsByStatus = buckets.participantsByStatus;
  }

  // A zoom call has no per-person status. Once a recording is attached (`zoomvideoref`, operator 2026-12-08) it has
  // one: who watched the recording (engine zoomRecordingWatchers) — listed under 'completed', so the row gets a
  // Completed chip that opens the side panel like the other rows. No recording → no statistics, as before.
  calculateZoomCallStats(challenge: any, challengeIndex: number, challengeStats: any, progressList?: any[]) {
    if (!challenge?.zoomvideoref) return;
    const participants = progressList || this.participantProgressList;
    challengeStats.zoomRecording = true;
    challengeStats.participantsByStatus = new Map<string, string[]>([
      ['completed', zoomRecordingWatchers(participants, challenge, challengeIndex)],
    ]);
  }

  /** A zoom row's Completed chip (recording watched): the people behind it in the side panel. */
  onZoomRecordingClick(challengeIndex: number, count: number) {
    if (this.progressPending()) return;
    const challengeStats = this.challengeStatistics[challengeIndex];
    this.showParticipantList(challengeStats?.participantsByStatus.get('completed') || [], {
      status: 'completed', challengeIndex, subChallengeIndex: -1,
      challengeName: challengeStats?.challengeName || 'Unknown Challenge',
      subChallengeName: 'Recording watched', count
    });
  }

  /**
   * Whether this profile still counts as a NEW user.
   *
   * `new_user_data` keeps the document after a person is migrated to a full
   * profile and marks it `movedtoexist: true`. Those people are existing users:
   * their live details (journey, customer status) are in `participant metadata`,
   * and the stale new_user_data doc must not be used for them.
   */
  isNewUserProfile(profileId: string): boolean {
    const nu = this.mapProfileNew[profileId];
    return !!nu && nu['movedtoexist'] !== true;
  }

  /** Only the still-new entries, for overlaying onto the metadata map. */
  private newUserOverlay(): { [id: string]: any } {
    const out: { [id: string]: any } = {};
    for (const id of Object.keys(this.mapProfileNew)) {
      if (this.isNewUserProfile(id)) out[id] = this.mapProfileNew[id];
    }
    return out;
  }

  get totalNewUsersEnrolled(): number {
    const enrolledProfileIds = this.enrolledParticipants.map(p => p.profileid);
    return Object.keys(this.mapProfileNew)
      .filter(profileId => this.isNewUserProfile(profileId) && enrolledProfileIds.includes(profileId)).length;
  }

  get totalNewUsersNotEnrolled(): number {
    const enrolledProfileIds = this.enrolledParticipants.map(p => p.profileid);
    return Object.keys(this.mapProfileNew)
      .filter(profileId => this.isNewUserProfile(profileId) && !enrolledProfileIds.includes(profileId)).length;
  }

  /** Enrolled people who are NOT new users — including anyone moved to existing. */
  get totalExistUsersEnrolled(): number {
    return this.enrolledParticipants.filter(p => !this.isNewUserProfile(p.profileid)).length;
  }

  // ───────── New Sign-ups (2026-11-21; specs/plans/2026-11-21-dashboard-new-signups.md) ─────────
  // Everyone in new_user_data created between the registration start date and the moment the workshop was marked
  // completed (else the workshop end date), both ends included — people moved to existing too — and, since
  // 2026-11-26, ENROLLED IN THIS WORKSHOP only. A filter over the new_user_data map and the enrolled snapshot the
  // dashboard already holds: no read of its own, nothing on the first
  // paint path. Stored fields, recomputed when the workshop doc or that map changes (recomputeSignups), never per
  // change-detection pass. Rules: workshop-dashboard.glance.ts.
  signupWin: SignupWindow = { missing: 'start' };
  /** The window as the panel's subtitle prints it, or why there is none. */
  signupWindowText = signupWindowLabel({ missing: 'start' });
  /** The same words for the narrow card, with each date kept on one line (no-break spaces inside the dates). */
  signupCardWindowText = signupWindowLabel({ missing: 'start' }, true);
  /** The people the card counts, newest sign-up first. Empty until new_user_data is ready. */
  signupPeople: NewSignup[] = [];
  /** What signupPeople was last built from: the map, the window, the enrolled list, and whether both were ready. */
  private signupSrc: { map: any; win: string; enrolled: any; ready: boolean } | null = null;

  /** The quiet loading bar in place of the number: only while new_user_data loads and there is a window to count in
   *  (with no usable dates the card says "—" straight away — there is nothing to wait for). */
  get signupsLoading(): boolean {
    return (this.newUserDataState === 'loading' || (this.newUserDataState === 'ready' && !this.enrolledDelivered))
      && isSignupWindowSet(this.signupWin);
  }
  /** Disabled while new_user_data or the enrolled list loads, after the new_user_data read failed, and when the
   *  dates make no window. */
  get signupsDisabled(): boolean {
    return this.newUserDataState !== 'ready' || !this.enrolledDelivered || !isSignupWindowSet(this.signupWin);
  }
  /** The number; '—' when there is nothing to count in (no window, or the read failed). */
  get signupsCountText(): string {
    return this.signupsDisabled ? '—' : String(this.signupPeople.length);
  }
  /** The line under the number: why the dates make no window; else that the read failed; else the window. */
  get signupsSubText(): string {
    if (isSignupWindowSet(this.signupWin) && this.newUserDataState === 'failed') return 'Sign-ups are unavailable right now';
    return this.signupCardWindowText;
  }

  /**
   * Re-derives the window from the live workshop doc and, when the window or the new_user_data map has changed, the
   * people in it. An open New Sign-ups panel follows: its subtitle always, its list when the people changed — the
   * search and the New / Exist pick stay.
   */
  private recomputeSignups(): void {
    const dp = this.workshopData?.detailpage || {};
    const win = signupWindow(dp['registrationStartDate'], this.workshopData?.['workshopcompletedat'], dp['workshopEndDate']);
    this.signupWin = win;
    this.signupWindowText = signupWindowLabel(win);
    this.signupCardWindowText = signupWindowLabel(win, true);
    const ready = this.newUserDataState === 'ready' && this.enrolledDelivered;
    const winKey = isSignupWindowSet(win) ? `${win.start}-${win.end}` : '';
    const enrolled = this.enrolledParticipants;
    const src = this.signupSrc;
    const changed = !src || src.map !== this.mapProfileNew || src.win !== winKey || src.enrolled !== enrolled || src.ready !== ready;
    if (changed) {
      this.signupSrc = { map: this.mapProfileNew, win: winKey, enrolled, ready };
      const enrolledIds = new Set<string>((enrolled || []).map(p => p?.profileid).filter((id: any) => typeof id === 'string' && !!id));
      this.signupPeople = ready ? newSignups(this.mapProfileNew, win, enrolledIds) : [];
    }
    if (!this.showParticipantPanel || this.selectedStatusInfo?.status !== 'newSignups') return;
    if (changed) this.selectedParticipants = this.signupPanelEntries();
    this.selectedStatusInfo = {
      ...this.selectedStatusInfo,
      subChallengeName: this.signupWindowText,
      count: this.selectedParticipants.length,
    };
    if (changed) this.applyFilterSide();
  }

  /**
   * The New Sign-ups panel's entries, in the card's order (newest sign-up first). Name and contact details come from
   * the person's new_user_data doc (metadata, which the search, the export and the senders read), moved to existing
   * or not. The panel row adds the contact line, the sign-up moment and, for people moved to existing, a chip.
   */
  private signupPanelEntries(): any[] {
    const str = (v: any) => (v === null || v === undefined ? '' : String(v).trim());
    return this.signupPeople.map(s => {
      const d = s.doc || {};
      // A no-break space keeps "+91 9820000006" whole when the contact line wraps on a phone.
      const phone = str(d['phonenumber']) ? [str(d['countryCode']), str(d['phonenumber'])].filter(Boolean).join('\u00a0') : '';
      return {
        profileid: s.id,
        name: str(d['name']) || 'Unknown',
        metadata: d,
        signupMoved: s.moved,
        signupLabel: formatDateTime(new Date(s.created)),
        signupContact: [str(d['email']), phone].filter(Boolean).join(' · '),
      };
    });
  }

  /** Customer statuses actually present among the enrolled existing users. */
  get customerStatusOptions(): string[] {
    const seen = new Set<string>();
    for (const p of this.enrolledParticipants) {
      if (this.isNewUserProfile(p.profileid)) continue;
      const cs = (this.mapProfile[p.profileid]?.customerstatus || '').toString().trim();
      if (cs) seen.add(cs);
    }
    return Array.from(seen).sort();
  }

  /** Journeys actually held by the enrolled existing users. */
  get existJourneyOptions(): string[] {
    const seen = new Set<string>();
    for (const p of this.enrolledParticipants) {
      if (this.isNewUserProfile(p.profileid)) continue;
      const j = (this.mapProfile[p.profileid]?.activejourney || '').toString().trim();
      if (j) seen.add(j);
    }
    return Array.from(seen).sort((a, b) => (this.JourneyMap[a] || a).localeCompare(this.JourneyMap[b] || b));
  }

  toggleCustomerStatusFilter(status: string) {
    const i = this.selectedCustomerStatusFilters.indexOf(status);
    if (i >= 0) { this.selectedCustomerStatusFilters.splice(i, 1); } else { this.selectedCustomerStatusFilters.push(status); }
    this.applyFilterSide();
  }
  clearCustomerStatusFilters() {
    this.selectedCustomerStatusFilters = [];
    this.applyFilterSide();
  }

  get totalEnrolled() { return this.metrics.get('totalEnrolled')?.length || 0; }
  get totalStarted() { return this.metrics.get('totalStarted')?.length || 0; }
  get notStarted() { return this.metrics.get('notStarted')?.length || 0; }
  get activeParticipants() { return this.metrics.get('activeParticipants')?.length || 0; }
  get shareClicked() { return this.shareClickedProfileIds.length; }
  get shareClaimed() { return this.shareClaimedProfileIds.length; }
  get purchase() { return this.purchaseProfileIds.length; }
  get evergreenWorkshopDays(): number { return evergreenWorkshopDays(this.workshopData?.evergreenWorkshopMeta); }
  get completionRate() {
    return completionRatePct(this.metrics.get('completedParticipants')?.length || 0, this.totalEnrolled);
  }
  get averageProgress() { return averageProgress(this.participantProgressList); }

  /**
   * The table's rows: the engine's category rules (category / type / status of category-based workshops — see
   * workshop-dashboard.engine.ts), then the extra filters (workshop-dashboard.table-filters.ts). The search box
   * narrows further, inside the table's data source.
   */
  getFilteredTableParticipants(): any[] {
    const base = filterTableParticipants(this.participantProgressList, {
      selectedCategoryFilter: this.selectedCategoryFilter,
      tableTypeFilter: this.tableTypeFilter,
      tableStatusFilter: this.tableStatusFilter
    }, this.categoryContext());
    return applyTableFilters(base, this.tableExtraFilters(), this.tableLookups());
  }

  // ───────── Participant Progress Details: more filters (operator 2026-12-01) ─────────
  /** New / Existing follows isNewUserProfile, so it waits for new_user_data (disabled until then, as the side panel). */
  tablePeopleFilter: TablePeopleFilter = 'all';
  tableJourneyFilters: string[] = [];
  /** The current challenge's index as a string, or 'all'. */
  tableChallengeFilter = 'all';
  tableCustomerStatusFilters: string[] = [];
  tableTagFilters: string[] = [];
  readonly NO_JOURNEY = NO_JOURNEY;
  readonly NO_TAG = NO_TAG;
  /** What each filter offers — values someone in the table has. Rebuilt with the table (refreshTable). */
  tableOptions: TableFilterOptions = { journeys: [], hasNoJourney: false, customerStatuses: [], tags: [], hasNoTag: false };
  tableChallengeChoices: { value: string; label: string }[] = [];
  /**
   * Tag names for the table: read the first time the Tag filter opens (a small read of only the tags in use). After that
   * the names come from the LIVE enrolled docs on every refresh (review 2026-12-01), and tags added later are read as
   * they appear. 'failed' = some tag ids could not be read (loadTagNames leaves them out of tagNameCache — a tag doc
   * that is simply gone is cached as ''), so the dropdown says so and the next open reads again.
   */
  tableTagsState: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
  private tableTagNames: Record<string, string[]> = {};
  private tableTagsLoading = false;
  /** Someone in this workshop has a tag on their enrolled doc: only then is the Tag filter offered. */
  get tableHasTags(): boolean { return this.enrolledParticipants.some(e => Array.isArray(e?.tags) && e.tags.length > 0); }

  private tableExtraFilters() {
    return {
      // Until new_user_data has landed nobody is known to be New: the split would be wrong, so it waits.
      people: this.newUserDataState === 'ready' ? this.tablePeopleFilter : 'all' as TablePeopleFilter,
      journeys: this.tableJourneyFilters,
      // Category-based workshops: the engine applies their own (access-based) status above.
      status: this.workshopData?.categorybased === true ? 'all' : this.tableStatusFilter,
      challenge: this.tableChallengeFilter,
      customerStatuses: this.tableCustomerStatusFilters,
      tags: this.tableTagsState === 'ready' || this.tableTagsState === 'failed' ? this.tableTagFilters : [],
    };
  }

  private tableLookups(): TableRowLookups {
    const s = (v: any) => (v === null || v === undefined ? '' : String(v).trim());
    return {
      isNew: id => this.isNewUserProfile(id),
      journeyOf: id => s(this.mapProfile[id]?.['activejourney']),
      customerStatusOf: id => s(this.mapProfile[id]?.['customerstatus']),
      tagsOf: id => this.tableTagNames[id] || [],
      progressOf: row => this.effectiveProgress(row),
    };
  }

  /** Any of the table's filters is set (the category ones too): the count says "of", and Clear shows. */
  get tableFiltersOn(): boolean {
    return tableFiltersActive(this.tableExtraFilters()) > 0
      || (this.workshopData?.categorybased === true && (this.tableTypeFilter !== 'all' || this.tableStatusFilter !== 'all'));
  }

  /** Rebuild the table's rows and its filters' choices. */
  refreshTable(): void {
    this.rebuildTableTagNames();
    this.tableOptions = tableFilterOptions(this.participantProgressList, this.tableLookups(), id => this.JourneyMap[id] || '');
    this.tableChallengeChoices = tableChallengeOptions(this.workshopData?.challenges);
    // A choice that no one in the table has any more is dropped, so the filter cannot hide everyone for good.
    this.tableJourneyFilters = this.tableJourneyFilters.filter(j =>
      j === NO_JOURNEY ? this.tableOptions.hasNoJourney : this.tableOptions.journeys.includes(j));
    this.tableCustomerStatusFilters = this.tableCustomerStatusFilters.filter(c => this.tableOptions.customerStatuses.includes(c));
    if (this.tableTagsState === 'ready') {
      // Only once every name is known: while a read is out or has failed, a picked tag may just be unnamed for now.
      this.tableTagFilters = this.tableTagFilters.filter(t =>
        t === NO_TAG ? this.tableOptions.hasNoTag : this.tableOptions.tags.includes(t));
    }
    if (this.tableChallengeFilter !== 'all' && !this.tableChallengeChoices.some(c => c.value === this.tableChallengeFilter)) {
      this.tableChallengeFilter = 'all';
    }
    this.updateDataSource(this.getFilteredTableParticipants());
  }

  onTableTypeFilterChange() { this.refreshTable(); }
  onTableStatusFilterChange() { this.refreshTable(); }
  onTableFilterChange() { this.refreshTable(); }

  /** The Tag filter opened: read the tag names the first time, and again after a failed read. */
  async onTableTagsOpened(open: boolean): Promise<void> {
    if (!open || this.tableTagsLoading || this.tableTagsState === 'ready') return;
    this.tableTagsState = 'loading';
    await this.loadTableTagNames();
  }

  /** profileid -> tag names, from the live enrolled docs and the names read so far. Tags added since are read once. */
  private rebuildTableTagNames(): void {
    if (this.tableTagsState === 'idle') { this.tableTagNames = {}; return; }
    const out: Record<string, string[]> = {};
    let unknown = false;
    for (const [pid, e] of this.firstEnrolledDocs()) {
      for (const id of Array.isArray(e?.tags) ? e.tags : []) {
        if (typeof id === 'string' && id && !this.tagNameCache.has(id)) unknown = true;
      }
      const n = this.tagNamesOf(e, this.tagNameCache);
      if (n.length) out[pid] = n;
    }
    this.tableTagNames = out;
    // A tag added on this screen (or elsewhere) since the last read: read it. Never while a read is out, and not after
    // a failure (the next open of the filter retries), so this cannot loop.
    if (unknown && this.tableTagsState === 'ready' && !this.tableTagsLoading) void this.loadTableTagNames();
  }

  private async loadTableTagNames(): Promise<void> {
    this.tableTagsLoading = true;
    const ids = [...this.firstEnrolledDocs().values()].flatMap(e => (Array.isArray(e?.tags) ? e.tags : []));
    await this.loadTagNames(ids);
    this.tableTagsLoading = false;
    if (this.destroyed) return;
    const unresolved = ids.some(id => typeof id === 'string' && id && !this.tagNameCache.has(id));
    this.tableTagsState = unresolved ? 'failed' : 'ready';
    this.refreshTable();
  }

  clearTableFilters() {
    this.tableTypeFilter = 'all';
    this.tableStatusFilter = 'all';
    this.tablePeopleFilter = 'all';
    this.tableJourneyFilters = [];
    this.tableChallengeFilter = 'all';
    this.tableCustomerStatusFilters = [];
    this.tableTagFilters = [];
    this.refreshTable();
  }

  /** Panels whose membership new_user_data decides: their cards stay disabled until it has landed. */
  /** Panels built from the progress docs: refused until the first progress snapshot is in (progressPending). */
  private static readonly PROGRESS_PANELS = ['activeParticipants', 'completedParticipants', 'startedStuck', 'inactiveRecently'];
  private static readonly NEW_USER_DATA_PANELS = ['existUsersEnrolled', 'totalNewUsers', 'totalNewUsersNotEnrolled', 'notInChatGroup', 'newSignups', 'fromAffiliate'];

  onMetricClick(metricType: string) {
    // Lists built from the progress docs: never before they are in (the panel is a click-time snapshot).
    if (WorkshopDashboardComponent.PROGRESS_PANELS.includes(metricType) && this.progressPending()) return;
    // The card is disabled until new_user_data has landed; never build these lists without it.
    if (WorkshopDashboardComponent.NEW_USER_DATA_PANELS.includes(metricType) && this.newUserDataState !== 'ready') return;
    // New Sign-ups is also disabled while the dates make no window.
    if (metricType === 'newSignups' && !isSignupWindowSet(this.signupWin)) return;
    // Every panel opens without an enrollment-date range or ticked tags (operator 2026-11-16).
    this.enrolledFrom = '';
    this.enrolledTo = '';
    this.selectedTagFilters = [];
    this.enrolledTagOptions = [];   // the previous panel's options must not show while this one's load
    if (metricType === 'existUsersEnrolled') {
      // Everyone enrolled who is not a new user — people moved out of new_user_data
      // belong here, which is why the check goes through isNewUserProfile().
      const existing = this.enrolledParticipants
        .filter(p => !this.isNewUserProfile(p.profileid))
        .map(p => this.buildParticipantEntry(p.profileid));
      this.selectedParticipants = existing;
      this.selectedStatusInfo = {
        status: 'existUsersEnrolled',
        challengeName: 'All Participants',
        subChallengeName: 'Existing Participants',
        count: existing.length
      };
      this.showParticipantPanel = true;
      this.filterOption = 'all';
      this.sideSearch = '';
      this.selectedJourneyFilters = [];
      this.selectedCustomerStatusFilters = [];
      this.selectedEnrollmentStatusFilters = [];
      this.selectedTierFilters = [];
      this.selectedCategoryFilters = [];
      this.selectedNotStartedTypeFilters = [];
      this.applyFilterSide();

    } else if (metricType === 'newSignups') {
      // New Sign-ups (2026-11-21): the people the card counts, newest sign-up first, moved to existing included.
      const list = this.signupPanelEntries();
      this.selectedParticipants = list;
      this.selectedStatusInfo = {
        status: 'newSignups',
        challengeName: 'New Sign-ups',
        subChallengeName: this.signupWindowText,
        count: list.length
      };
      this.showParticipantPanel = true;
      this.filterOption = 'all';
      this.sideSearch = '';
      this.selectedJourneyFilters = [];
      this.selectedCustomerStatusFilters = [];
      this.selectedEnrollmentStatusFilters = [];
      this.selectedTierFilters = [];
      this.selectedCategoryFilters = [];
      this.selectedNotStartedTypeFilters = [];
      this.applyFilterSide();

    } else if (metricType === 'notInChatGroup') {
      const list = this.notInChatParticipants;
      this.selectedParticipants = list;
      this.selectedStatusInfo = {
        status: 'notInChatGroup',
        challengeName: 'Chat Group',
        subChallengeName: 'Enrolled but not in the group',
        count: list.length
      };
      this.showParticipantPanel = true;
      this.filterOption = 'all';
      this.sideSearch = '';
      this.selectedJourneyFilters = [];
      this.selectedCustomerStatusFilters = [];
      this.selectedEnrollmentStatusFilters = [];
      this.selectedTierFilters = [];
      this.selectedCategoryFilters = [];
      this.selectedNotStartedTypeFilters = [];
      this.applyFilterSide();

    } else if (metricType === 'totalNewUsers') {
      // One row per person, like the card (totalNewUsersEnrolled counts people): a person enrolled twice on
      // this workshop is listed once (2026-11-18).
      const newUserParticipants = [...this.firstEnrolledDocs().values()]
        .filter(p => this.isNewUserProfile(p.profileid))
        .map(p => ({
          profileid: p.profileid,
          name: this.mapProfileNew[p.profileid]?.name || 'Unknown',
          metadata: this.mapProfileNew[p.profileid]
        }));
      this.selectedParticipants = newUserParticipants;
      this.selectedStatusInfo = {
        status: 'totalNewUsers',
        // Panel heading matches the card: "All Participants - New Users" (operator 2026-11-17; was "New Users - New Users Enrolled").
        challengeName: 'All Participants',
        subChallengeName: 'New Users',
        count: newUserParticipants.length
      };
      this.showParticipantPanel = true;
      // ✅ Reset new user filters on open
      this.selectedSubscriberCode = [];
      this.showReferredOnly = false;
      this.filterOption = 'all';
      this.sideSearch = '';
      this.applyFilterSide();

    } else if (metricType === 'totalNewUsersNotEnrolled') {
      const enrolledProfileIds = this.enrolledParticipants.map(p => p.profileid);
      const notEnrolledNewUsers = Object.keys(this.mapProfileNew)
        .filter(profileId => this.isNewUserProfile(profileId) && !enrolledProfileIds.includes(profileId))
        .map(profileId => ({
          profileid: profileId,
          name: this.mapProfileNew[profileId]?.name || 'Unknown',
          metadata: this.mapProfileNew[profileId]
        }));
      this.selectedParticipants = notEnrolledNewUsers;
      this.selectedStatusInfo = {
        status: 'totalNewUsersNotEnrolled',
        challengeName: 'Not Enrolled',
        subChallengeName: 'New Users Not Enrolled',
        count: notEnrolledNewUsers.length
      };
      this.showParticipantPanel = true;
      // ✅ Reset new user filters on open
      this.selectedSubscriberCode = [];
      this.showReferredOnly = false;
      this.filterOption = 'all';
      this.sideSearch = '';
      this.applyFilterSide();

    } else if (metricType === 'shareClicked' || metricType === 'shareClaimed') {
      const isClaimed = metricType === 'shareClaimed';
      const ids = isClaimed ? this.shareClaimedProfileIds : this.shareClickedProfileIds;
      this.selectedParticipants = ids.map(id => {
        const entry: any = {
          profileid: id,
          name: this.shareProfileNames[id] || this.mapProfile[id]?.name || 'Unknown',
          metadata: this.mapProfile[id]
        };
        // For Share Claimed: show (display-only) who enrolled using this sharer's referral code.
        // These referred profileids are intentionally NOT added as participant entries, so they
        // are excluded from WhatsApp / notification / mail recipients (which use filteredParticipants).
        if (isClaimed) {
          const code = (this.shareClaimedReferralByProfile[id] || '').trim();
          if (code) {
            const seen = new Set<string>();
            const referredNames: string[] = [];
            const referredIds: string[] = [];
            for (const p of this.enrolledParticipants) {
              const pCode = (p.referralcode || '').trim();
              if (pCode && pCode === code && p.profileid && p.profileid !== id && !seen.has(p.profileid)) {
                seen.add(p.profileid);
                referredIds.push(p.profileid);
                referredNames.push(this.mapProfile[p.profileid]?.name || this.shareProfileNames[p.profileid] || 'Unknown');
              }
            }
            // The ids let refreshOpenPanelPeople() name new users once new_user_data lands.
            if (referredNames.length) { entry.referredNames = referredNames; entry.referredIds = referredIds; }
          }
        }
        return entry;
      });
      this.selectedStatusInfo = {
        status: metricType,
        challengeName: 'Share',
        subChallengeName: metricType === 'shareClicked' ? 'Share Clicked' : 'Share Claimed',
        count: this.selectedParticipants.length
      };
      this.showParticipantPanel = true;
      this.filterOption = 'all';
      this.sideSearch = '';
      this.applyFilterSide();

    } else if (metricType === 'purchase') {
      this.selectedParticipants = this.purchaseProfileIds.map(id => ({
        profileid: id,
        name: this.purchaseProfileNames[id] || this.mapProfile[id]?.name || 'Unknown',
        metadata: this.mapProfile[id]
      }));
      this.selectedStatusInfo = {
        status: metricType,
        challengeName: 'Purchase',
        subChallengeName: 'Purchase',
        count: this.selectedParticipants.length
      };
      this.showParticipantPanel = true;
      this.filterOption = 'all';
      this.sideSearch = '';
      this.applyFilterSide();
    } else {
      const participantIds = this.metrics.get(metricType);
      this.selectedParticipants = participantIds.map(id => this.buildParticipantEntry(id));
      this.selectedStatusInfo = {
        status: metricType, challengeName: 'All Participants',
        subChallengeName: this.statusDisplayMap.get(metricType) || metricType,
        count: participantIds.length
      };
      this.showParticipantPanel = true;
      this.filterOption = 'all';
      this.sideSearch = '';
      this.selectedJourneyFilters = [];
      this.selectedEnrollmentStatusFilters = [];
      this.selectedTierFilters = [];
      this.selectedCategoryFilters = [];
      this.selectedNotStartedTypeFilters = [];
      this.selectedTagFilters = [];
      // Total Enrolled opens with the most recent enrollments first (operator 2026-11-13).
      this.sideSort = metricType === 'totalEnrolled' ? 'enrolledNew' : '';
      this.applyFilterSide();
    }
    // Total / Exist Users / New Users Enrolled: read the tag names for the Tag filter (and the Total / Exist Users Enrolled cards).
    // Kept so a Top tags click can tick its tag once this load has finished (onTopTagClick).
    if (WorkshopDashboardComponent.TAG_FILTER_PANELS.includes(metricType)) this.enrolledTagLoad = this.loadEnrolledTagNames();
    // From affiliate: who each person came through; the names are read now, the email or code shows meanwhile.
    if (metricType === 'fromAffiliate') { this.refreshAffiliateLines(); void this.loadAffiliateNames(); }
  }
  /** The latest Tag-filter panel's tag-name load (see onMetricClick / onTopTagClick). */
  private enrolledTagLoad: Promise<void> | null = null;

  // Opens the shared side panel with the participants currently in the given evergreen day bucket.
  onDayClick(bucket: { day: number; count: number; profileIds: string[]; completed?: boolean }) {
    if (!bucket || bucket.count === 0) return;
    // Completed vs Extended is read from the progress docs: an early Completed list could offer Extend twice.
    if (bucket.completed && this.progressPending()) return;
    const label = bucket.completed ? 'Completed' : `Day ${bucket.day}`;
    this.selectedParticipants = bucket.profileIds.map(id => this.buildParticipantEntry(id));
    this.selectedStatusInfo = {
      status: label,
      challengeName: label,
      subChallengeName: bucket.completed
        ? `Past day ${this.evergreenWorkshopDays} of ${this.evergreenWorkshopDays}`
        : `Day ${bucket.day} of ${this.evergreenWorkshopDays}`,
      count: bucket.count,
      // Completed rows swap the profile link for the extend-date picker.
      evergreenCompleted: !!bucket.completed
    };
    this.extendTargetProfileId = null;
    this.extendDate = null;
    this.showParticipantPanel = true;
    this.filterOption = 'all';
    this.sideSearch = '';
    this.selectedJourneyFilters = [];
    this.selectedEnrollmentStatusFilters = [];
    this.selectedTierFilters = [];
    this.selectedCategoryFilters = [];
    this.selectedNotStartedTypeFilters = [];
    this.applyFilterSide();
  }

  // ---- evergreen workshop extension (Completed panel) ----
  toggleExtendTarget(profileid: string): void {
    if (!this.can('extend')) return;
    this.extendTargetProfileId = this.extendTargetProfileId === profileid ? null : profileid;
    this.extendDate = null;
  }

  // Appends {extenduntill, created} to evergreenaccessto.extendworkshop on the
  // participant workshop doc — a NEW array index per extension. extenduntill is
  // pinned to 11:59 pm of the chosen day; created is now. The live participant
  // workshop snapshot then moves the user from Completed to Extended.
  async confirmExtend(participant: any): Promise<void> {
    if (!this.can('extend')) return;
    if (this.progressPending()) return;   // the extension history lives on the progress doc
    if (!this.extendDate || this.extendSaving) return;
    const enrolled = this.enrolledParticipants.find(e => e.profileid === participant.profileid);
    const ref = enrolled?.participantworkshopref;
    if (!ref) {
      this.snackbarService.show('No participant workshop document found for this user');
      return;
    }

    this.extendSaving = true;
    try {
      const d = this.extendDate;
      const until = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 0, 0);
      await updateDoc(ref, {
        'evergreenaccessto.extendworkshop': arrayUnion({
          extenduntill: Timestamp.fromDate(until),
          created: Timestamp.now()
        })
      });

      // The snapshot listener re-buckets; update the open panel list optimistically.
      this.selectedParticipants = this.selectedParticipants.filter(p => p.profileid !== participant.profileid);
      if (this.selectedStatusInfo) {
        this.selectedStatusInfo.count = Math.max(0, (this.selectedStatusInfo.count || 1) - 1);
      }
      this.applyFilterSide();
      this.extendTargetProfileId = null;
      this.extendDate = null;
      this.snackbarService.show(`Extended ${participant.name} until ${until.toLocaleDateString()}`);
    } catch (err) {
      console.error('Error extending workshop access:', err);
      this.snackbarService.show('Error extending. Please try again.');
    } finally {
      this.extendSaving = false;
    }
  }

  // Extended node -> premium timeline dialog of every extended user.
  async openExtendedTimeline(): Promise<void> {
    if (this.progressPending()) return;
    await this.newUserDataReady;   // new users are named from new_user_data
    if (this.destroyed) return;
    const users = this.evergreenExtendedBucket.profileIds.map(id => {
      const enrolled = this.enrolledParticipants.find(e => e.profileid === id);
      const entries = this.getExtendEntries(id)
        .map(e => ({
          created: this.toMillis(e?.created),
          extenduntill: this.toMillis(e?.extenduntill)
        }))
        .filter(e => e.created != null || e.extenduntill != null)
        .sort((a, b) => (a.created || 0) - (b.created || 0));
      return {
        profileid: id,
        name: this.mapProfile[id]?.name || 'Unknown',
        participantworkshopref: enrolled?.participantworkshopref || null,
        entries
      };
    })
    // Most recently extended user first.
    .sort((a, b) => {
      const lastA = a.entries.length ? (a.entries[a.entries.length - 1].created || 0) : 0;
      const lastB = b.entries.length ? (b.entries[b.entries.length - 1].created || 0) : 0;
      return lastB - lastA;
    });

    const { ExtendedTimelineComponent } = await import('./extended-timeline/extended-timeline.component');
    this.dialog.open(ExtendedTimelineComponent, {
      width: '860px',
      maxWidth: '95vw',
      maxHeight: '90vh',
      autoFocus: false,
      data: { workshopTitle: this.workshopTitle, users }
    });
  }

  onChallengeMainStatusClick(status: string, challengeIndex: number, count: number) {
    if (this.progressPending()) return;
    const challengeStats = this.challengeStatistics[challengeIndex];
    const participantIds = challengeStats?.participantsByStatus.get(status) || [];
    this.showParticipantList(participantIds, {
      status, challengeIndex, subChallengeIndex: -1,
      challengeName: challengeStats?.challengeName || 'Unknown Challenge',
      subChallengeName: 'Main Challenge Status', count
    });
  }

  onStatusClick(status: string, challengeIndex: number, subChallengeIndex: number, count: number) {
    if (this.progressPending()) return;
    const challengeStats = this.challengeStatistics[challengeIndex];
    const subStats = challengeStats?.subChallengeStats[subChallengeIndex];
    const participantIds = subStats?.participantsByStatus.get(status) || [];
    this.showParticipantList(participantIds, {
      status, challengeIndex, subChallengeIndex,
      challengeName: challengeStats?.challengeName || 'Unknown Challenge',
      subChallengeName: subStats?.subChallengeName || 'Unknown Sub-Challenge', count
    });
  }

  showParticipantList(participantIds: string[], statusInfo: any) {
    this.selectedParticipants = participantIds.map(id => this.buildParticipantEntry(id));
    this.selectedStatusInfo = statusInfo;
    this.showParticipantPanel = true;
    this.filterOption = 'all';
    this.sideSearch = '';
    this.applyFilterSide();
  }

  closeParticipantPanel() {
    this.showParticipantPanel = false;
    this.selectedParticipants = [];
    // The panel slides out for 0.3s after this: keep its header colour (panelTone) so it does not flash blue.
    this.lastPanelTone = this.panelTone;
    this.selectedStatusInfo = null;
  }

  /** Side-panel header colour (2026-11-19, colour option A): the At a glance card that opened the panel, as one of
   *  the --gl-* tokens on .wdx-root. Display only. */
  private static readonly PANEL_TONES = new Map<string, string>([
    ['totalEnrolled', 'var(--gl-enrolled)'],
    ['totalStarted', 'var(--gl-started)'], ['notStarted', 'var(--gl-notstarted)'],
    ['activeParticipants', 'var(--gl-active)'], ['active', 'var(--gl-active)'],
    ['completedParticipants', 'var(--gl-completed)'], ['completed', 'var(--gl-completed)'],
    ['existUsersEnrolled', 'var(--gl-existing)'], ['totalNewUsers', 'var(--gl-new)'],
    ['totalNewUsersNotEnrolled', 'var(--gl-notenrolled)'], ['notInChatGroup', 'var(--gl-chat)'],
    ['newSignups', 'var(--gl-signups)'],
    ['joinedRecently', 'var(--gl-joined)'], ['startedStuck', 'var(--gl-stuck)'], ['inactiveRecently', 'var(--gl-inactive)'],
    ['fromAffiliate', 'var(--gl-tags)'],
    ['categoryEnrolled', 'var(--gl-cat)'], ['categoryCompleted', 'var(--gl-cat)'],
    ['cohortParticipants', 'var(--gl-coh)'], ['cohortCompleted', 'var(--gl-coh)'],
    ['facilitatorOnly', 'var(--gl-fac)'], ['facilitatorCompleted', 'var(--gl-fac)'],
    ['shareClicked', 'var(--gl-share)'], ['shareClaimed', 'var(--gl-claim)'], ['purchase', 'var(--gl-purchase)']
  ]);
  /** The closing panel's colour, kept while it slides out (closeParticipantPanel). */
  private lastPanelTone = 'var(--gl-enrolled)';
  /** Blue for every other entry point. A Challenge Progress chip can reuse a status above ('completed'), but it
   *  always carries its challenge index, so it stays blue. A Top tags row opens Total Enrolled's list but takes the
   *  Top tags card's teal (from: 'topTags', set by onTopTagClick). */
  get panelTone(): string {
    const info = this.selectedStatusInfo;
    if (!info) return this.lastPanelTone;
    if (info.challengeIndex != null) return 'var(--gl-enrolled)';
    if (info.from === 'topTags') return 'var(--gl-tags)';
    return WorkshopDashboardComponent.PANEL_TONES.get(info.status) || 'var(--gl-enrolled)';
  }

  private communicationOpening = false;
  /**
   * Communication — reach anyone, enrolled here or not.
   *
   * The dashboard only loads metadata for enrolled profiles (the collection is
   * large); this dialog loads everyone on demand. It hands its recipients back to
   * the SAME three senders the side panel uses, so the composers, chunking and
   * progress flow are shared rather than duplicated.
   */
  async openCommunicationDialog() {
    if (!this.can('sendcommunication')) return;
    if (this.communicationOpening || !this.workshopId) return;
    this.communicationOpening = true;
    try {
      const { CommunicationDialogComponent } = await import('./communication/communication-dialog.component');
      const ref = this.dialog.open(CommunicationDialogComponent, {
        width: '1180px', maxWidth: '96vw', maxHeight: '92vh',
        autoFocus: false, panelClass: 'wdash-comm-dialog',
        data: {
          workshopId: this.workshopId,
          workshopTitle: this.workshopTitle,
          workshopRef: doc(this.firestoreDefault, 'workshopconfiguration', this.workshopId),
          send: {
            email: (r: any[]) => this.sendEmailToSelectedParicipant(r),
            whatsapp: (r: any[]) => this.sendWatti(r),
            notification: (r: any[]) => this.sendNotificationinBreakthrough(r),
          },
        },
      });
      ref.afterClosed().subscribe(() => { this.communicationOpening = false; });
    } catch (e) {
      console.error('Could not open the communication dialog:', e);
      this.communicationOpening = false;
    }
  }

  async openQADialog() {
    if (!this.can('qanda')) return;
    const { QuestionandanswerComponent } = await import('./questionandanswer/questionandanswer.component');
    this.dialog.open(QuestionandanswerComponent, {
      width: '100vw', height: '100vh', maxWidth: '100vw', maxHeight: '100vh',
      data: { workshopId: this.workshopId, workshopTitle: this.workshopTitle },
      disableClose: false, panelClass: 'fullscreen-dialog',
      hasBackdrop: true, backdropClass: 'fullscreen-backdrop'
    });
  }

  /**
   * Enrollment diagnostics — explains, gate by gate, why one profile can or
   * cannot enroll in THIS workshop. Ports the EiFlix Flutter web enroll gates
   * so support can answer "why can't this user enroll?" without the user's
   * browser console.
   */
  async openDiagnoseDialog() {
    if (!this.can('diagnose')) return;
    const { EnrollDiagnosticsComponent } = await import('./enroll-diagnostics/enroll-diagnostics.component');
    this.dialog.open(EnrollDiagnosticsComponent, {
      data: { workshopId: this.workshopId, workshopTitle: this.workshopTitle },
      width: '900px', maxWidth: '96vw', maxHeight: '92vh', autoFocus: false,
    });
  }

  async openClearDialog() {
    if (!this.canClear) return;
    // The dialog names everyone from the profile map it is handed; new users are in it once new_user_data lands.
    await this.newUserDataReady;
    if (this.destroyed) return;
    const { ClearWorkshopComponent } = await import('./clear-workshop/clear-workshop.component');
    this.dialog.open(ClearWorkshopComponent, {
      data: { participants: this.enrolledParticipants, mapProfile: this.mapProfile },
      width: '90vw', height: '90vh', maxWidth: '100vw', maxHeight: '100vh'
    });
  }

  // async openNewUserDialog() {
  //   const { NewusersComponent } = await import('../newusers/newusers.component');
  //   this.dialog.open(NewusersComponent, {
  //     data: { mapProfile: this.mapProfileNew, mapProfileold: this.mapProfile },
  //     width: '90vw', height: '90vh', maxWidth: '100vw', maxHeight: '100vh'
  //   });
  // }

  async reviewAssignment(participant: any) {
    if (!this.can('movenext')) return;
    try {
      const enrolledParticipant = this.enrolledParticipants.find(ep => ep.profileid === participant.profileid);
      if (!enrolledParticipant) return;

      const currentChallenge = participant.challenges[participant.currentChallengeIndex];
      const currentSubChallenge = currentChallenge?.challenges?.[participant.currentSubChallengeIndex];

      if (currentSubChallenge?.type === 'assignment') {
        const assignmentData = {
          profileid: participant.profileid,
          workshopref: enrolledParticipant.participantworkshopref.path,
          challengeIndex: participant.currentChallengeIndex,
          subChallengeIndex: participant.currentSubChallengeIndex,
          ...currentSubChallenge
        };
        if (currentSubChallenge['assignmenttype'] === 'form') {
          this.handleFormAssignment(assignmentData);
        } else if (currentSubChallenge['assignmenttype'] === 'question') {
          this.openAssignmentDialog(assignmentData);
        }
      }
    } catch (err) {
      console.error('Error in reviewAssignment:', err);
    }
  }

  handleFormAssignment(assignmentData: any) {
    const resultRef: any = assignmentData.result;
    if (resultRef) {
      const formData = {
        formid: assignmentData.reviewid,
        docid: resultRef.id,
        profileid: assignmentData.profileid,
        workshopref: assignmentData.workshopref,
        challengeIndex: assignmentData.challengeIndex,
        subChallengeIndex: assignmentData.subChallengeIndex,
        reviewid: assignmentData.reviewid
      };
      this.onFormPreview(formData);
    }
  }

  async openAssignmentDialog(assignmentLog: any) {
    const { AssignmentDialogComponent } = await import('../assignment-dialog/assignment-dialog.component');
    this.dialog.open(AssignmentDialogComponent, {
      width: '90vw', maxWidth: '1200px', maxHeight: '90vh',
      data: assignmentLog, disableClose: true
    });
  }

  onFormPreview(form: any) {
    const path = doc(this.firestoreForms, 'formsByClient', form['docid']).path;
    const queryParams: any = {
      id: form.formid, type: 'form', patchdata: path,
      profileid: form.profileid, workshopref: form.workshopref,
      challengeIndex: form.challengeIndex, subChallengeIndex: form.subChallengeIndex,
      reviewid: form.reviewid
    };
    if (form.isOldResult) {
      queryParams.isOldResult = form.isOldResult;
      queryParams.oldResultIndex = form.oldResultIndex;
      queryParams.oldResultNotes = JSON.stringify(form.oldResultNotes || []);
    }
    if (form.isCompletedAssignment) {
      queryParams.isCompletedAssignment = form.isCompletedAssignment;
      queryParams.completionNotes = form.completionNotes;
    }
    const url = this.router.createUrlTree(['/formtemplateworkshop'], { queryParams });
    window.open(url.toString(), '_blank');
  }

  viewOldForm(displaySubChallenge: any, challengeIndex: number, subChallengeIndex: number, oldResultIndex: number): void {
    try {
      if (!this.selectedParticipantData || !displaySubChallenge.hasOldResults) return;
      const oldResult = displaySubChallenge.oldResults[oldResultIndex];
      const subChallenge = displaySubChallenge.metadata.originalData;
      const contentref = subChallenge.contentref;
      const formData = {
        formid: contentref.id, docid: oldResult.result.id,
        profileid: this.selectedParticipantData.profileid,
        workshopref: this.selectedParticipantData.participantworkshopref.path,
        challengeIndex, subChallengeIndex,
        reviewid: subChallenge.reviewid || subChallenge.formid,
        readonly: true, isOldResult: true, oldResultIndex,
        oldResultNotes: oldResult.notes || []
      };
      this.onFormPreview(formData);
    } catch (error) {
      console.error('Error opening old form view:', error);
      this.error = 'Failed to open old form view. Please try again.';
    }
  }

  viewOldQuestionAssignment(displaySubChallenge: any, challengeIndex: number, subChallengeIndex: number, oldResultIndex: number): void {
    try {
      if (!this.selectedParticipantData || !displaySubChallenge.hasOldResults) return;
      const oldResult = displaySubChallenge.oldResults[oldResultIndex];
      const subChallenge = displaySubChallenge.metadata.originalData;
      const assignmentData = {
        profileid: this.selectedParticipantData.profileid,
        workshopref: this.selectedParticipantData.participantworkshopref.path,
        challengeIndex, subChallengeIndex,
        assignmentresult: oldResult.result, uploadtype: subChallenge.uploadtype,
        isOldResult: true, oldResultIndex, oldResultNotes: oldResult.notes || [],
        oldResultDate: oldResult.date, assignmenttype: 'question', type: 'assignment',
        name: subChallenge.name, description: subChallenge.description
      };
      this.openAssignmentDialog(assignmentData);
    } catch (error) {
      console.error('Error opening old question assignment view:', error);
      this.error = 'Failed to open old question assignment view. Please try again.';
    }
  }

  handleOldResultClick(displaySubChallenge: any, challengeIndex: number, subChallengeIndex: number, oldResultIndex: number, oldResult: any): void {
    if (oldResult.isQuestionAssignment) {
      this.viewOldQuestionAssignment(displaySubChallenge, challengeIndex, subChallengeIndex, oldResultIndex);
    } else {
      this.viewOldForm(displaySubChallenge, challengeIndex, subChallengeIndex, oldResultIndex);
    }
  }

  getOldResultTooltip(oldResult: any): string { return oldResultTooltip(oldResult); }

  viewQuestionAssignment(displaySubChallenge: any, challengeIndex: number, subChallengeIndex: number): void {
    try {
      if (!this.selectedParticipantData || !displaySubChallenge.canViewAssignmentQuestion) return;
      const subChallenge = displaySubChallenge.metadata.originalData;
      const assignmentData = {
        profileid: this.selectedParticipantData.profileid,
        workshopref: this.selectedParticipantData.participantworkshopref.path,
        challengeIndex, subChallengeIndex, status: subChallenge['status'],
        ...subChallenge
      };
      this.openAssignmentDialog(assignmentData);
    } catch (error) {
      console.error('Error opening question assignment view:', error);
      this.error = 'Failed to open question assignment view. Please try again.';
    }
  }

  viewForm(displaySubChallenge: any, challengeIndex: number, subChallengeIndex: number): void {
    try {
      if (!this.selectedParticipantData || !displaySubChallenge.metadata.hasResult) return;
      const subChallenge = displaySubChallenge.metadata.originalData;
      if (subChallenge.type !== 'form' && subChallenge.assignmenttype !== 'form') return;
      const resultRef = subChallenge.result;
      const contentref = subChallenge.contentref;
      const getStatus = subChallenge.status;
      const reviewid = getStatus === 'rework' ? null : subChallenge.reviewid || subChallenge.formid;
      const formData = {
        formid: contentref.id, docid: resultRef.id,
        profileid: this.selectedParticipantData.profileid,
        workshopref: this.selectedParticipantData.participantworkshopref.path,
        challengeIndex, subChallengeIndex, reviewid, readonly: true
      };
      if (getStatus === 'completed' && displaySubChallenge.hasCompletionNotes) {
        formData['isCompletedAssignment'] = true;
        formData['completionNotes'] = JSON.stringify(displaySubChallenge.completionNotes);
      }
      this.onFormPreview(formData);
    } catch (error) {
      console.error('Error opening form view:', error);
      this.error = 'Failed to open form view. Please try again.';
    }
  }

  async viewVideoAsk(displaySubChallenge: any, challengeIndex: number, subChallengeIndex: number): Promise<void> {
    try {
      if (!this.selectedParticipantData || !displaySubChallenge.canViewVA) return;
      const subChallenge = displaySubChallenge.metadata.originalData;
      const resultRef = subChallenge.result;
      if (!resultRef) { this.error = 'VideoAsk result not found'; return; }
      const docSnap = await getDoc(resultRef);
      if (!docSnap.exists()) { this.error = 'VideoAsk data not found'; return; }
      // Signed-URL migration (M-5): play only the Publitio 480p file, never fileurl.
      const videoUrl = videoAskHlsUrl(docSnap.data());
      if (!videoUrl) { this.error = 'VideoAsk video not converted yet'; return; }
      window.open(videoUrl, '_blank');
    } catch (error) {
      console.error('Error opening VideoAsk:', error);
      this.error = 'Failed to open VideoAsk. Please try again.';
    }
  }

  async viewQuiz(displaySubChallenge: any, challengeIndex: number, subChallengeIndex: number): Promise<void> {
    try {
      if (!this.selectedParticipantData || !displaySubChallenge.canViewQuiz) return;
      const subChallenge = displaySubChallenge.metadata.originalData;
      const resultRefs = subChallenge.quizResults;
      if (!resultRefs || !Array.isArray(resultRefs) || resultRefs.length === 0) {
        this.error = 'Quiz results not found'; return;
      }
      const quizResults = await Promise.all(
        resultRefs.map(async (resultRef: any) => {
          const docSnap = await getDoc(resultRef);
          return docSnap.exists() ? { id: docSnap.id, data: docSnap.data(), ref: resultRef } : null;
        })
      );
      const validQuizResults = quizResults.filter(r => r !== null);
      if (validQuizResults.length === 0) { this.error = 'Quiz data not found'; return; }
      await this.newUserDataReady;   // a new user's name comes from new_user_data
      const pid = this.selectedParticipantData?.profileid;
      const participantName = this.mapProfile[pid]?.['name'] || this.mapProfileNew[pid]?.['name'] || 'Unknown';
      const { QuizDialogComponent } = await import('./quizbyclients/quizbyclients-dialog.component');
      this.dialog.open(QuizDialogComponent, {
        width: '90vw', maxWidth: '900px', maxHeight: '90vh',
        data: { quizResults: validQuizResults, participantName, challengeIndex, subChallengeIndex },
        disableClose: false, panelClass: 'quiz-dialog-panel'
      });
    } catch (error) {
      console.error('Error opening Quiz:', error);
      this.error = 'Failed to open Quiz. Please try again.';
    }
  }

  async moveParticipantToNext(participant: any) {
    if (!this.can('movenext')) return;
    if (participant.progressPercentage === 100) return;
    try {
      this.isMovingParticipant = participant.profileid;
      const enrolledParticipant = this.enrolledParticipants.find(ep => ep.profileid === participant.profileid);
      if (!enrolledParticipant) throw new Error('Enrolled participant record not found');

      let challenges = [...participant.challenges];
      const now = Timestamp.now();

      while (challenges.length <= participant.currentChallengeIndex) challenges.push({});

      const currentChallenge = { ...challenges[participant.currentChallengeIndex] };
      const workshopChallenge = this.workshopData?.challenges?.[participant.currentChallengeIndex];
      // A workshop whose Challenges tab was never saved has no `challenges` (2026-12-10): nothing to move to.
      if (!workshopChallenge) return;

      if (workshopChallenge.type === 'zoomcall') {
        console.log(`Skipping zoomcall challenge for participant ${participant.profileid}`);
        return;
      } else if (workshopChallenge.type === 'challenge') {
        this.updateChallengeProgress(currentChallenge, participant, workshopChallenge, now);
      }

      challenges[participant.currentChallengeIndex] = currentChallenge;
      await updateDoc(enrolledParticipant.participantworkshopref, { challenges });
      const pwData = this.participantWorkshopMap.get(participant.profileid);
      if (pwData) {
        pwData['challenges'] = challenges;
        this.participantWorkshopMap.set(participant.profileid, pwData);
      }
      const progress = this.calculateParticipantProgress(participant.profileid, challenges);
      this.participantDataCache.set(participant.profileid, { progress, challenges });
      const idx = this.participantProgressList.findIndex(p => p.profileid === participant.profileid);
      if (idx >= 0) this.participantProgressList[idx] = progress;
      this.triggerRecalculation();

      if (this.selectedParticipantData?.profileid === participant.profileid) {
        this.participantWorkshopData = pwData;
        this.updateParticipantDisplayData();
      }
    } catch (error) {
      console.error('Error moving participant to next challenge:', error);
      this.error = `Failed to move participant: ${error}`;
    } finally {
      this.isMovingParticipant = null;
    }
  }

  getButtonText(participant: any): string {
    return moveButtonText(participant, this.workshopData?.challenges?.[participant.currentChallengeIndex]);
  }

  getButtonTooltip(participant: any): string {
    return moveButtonTooltip(participant, this.workshopData?.challenges?.[participant.currentChallengeIndex]);
  }

  updateChallengeProgress(currentChallenge: any, participant: any, workshopChallenge: any, now: any) {
    if (!currentChallenge.challenges) currentChallenge.challenges = [];
    let subChallenges = [...currentChallenge.challenges];
    while (subChallenges.length <= participant.currentSubChallengeIndex) subChallenges.push({});

    const workshopSubChallenge = workshopChallenge.challenges![participant.currentSubChallengeIndex];
    // Keeps the person's `claimed: true` (offer "Enable send message"), or their next tap re-sends — see the engine.
    subChallenges[participant.currentSubChallengeIndex] =
      completedSubChallengeFrom(workshopSubChallenge, subChallenges[participant.currentSubChallengeIndex], now);
    currentChallenge.challenges = subChallenges;

    const totalSubChallenges = workshopChallenge.challenges!.length;
    const completedSubChallenges = subChallenges.filter(sc => sc.status === 'completed').length;
    if (completedSubChallenges === totalSubChallenges) {
      Object.assign(currentChallenge, {
        ...workshopChallenge, challenges: subChallenges,
        status: 'completed', completed: now, manualcompletion: true
      });
    }
  }

  canReviewAssignment(participant: any): boolean { return canReviewAssignment(participant); }

  applyFilter(event: Event) {
    const filterValue = (event.target as HTMLInputElement).value;
    this.dataSource.filter = filterValue.trim().toLowerCase();
  }

  applyFilterSide() {
    let base = this.selectedParticipants;

    // New / Exist (operator 2026-11-12): a still-new user from new_user_data is New; everyone else —
    // including people marked movedtoexist — is an existing user from participant metadata.
    // Only once new_user_data has landed: until then (or after a failed read) nobody is known to be New, so
    // the split would show New empty and everyone under Exist. The two options are disabled meanwhile
    // (2026-11-18 review); this guard keeps the list whole should a pick get through anyway.
    const split = this.newUserDataState === 'ready' ? this.filterOption : 'all';
    if (split === 'new') {
      base = base.filter(p => this.isNewUserProfile(p.profileid));
    } else if (split === 'exist') {
      base = base.filter(p => !this.isNewUserProfile(p.profileid));
    }

    // Exist Users Enrolled carries its own journey + customer-status filters. They are
    // not gated on categorybased: this card exists on every workshop, so gating them
    // would hide the filters almost everywhere.
    if (this.selectedStatusInfo?.status === 'existUsersEnrolled' && this.selectedJourneyFilters.length > 0) {
      base = base.filter(p => {
        const activeJourney: string = this.mapProfile[p.profileid]?.activejourney || '';
        return this.selectedJourneyFilters.includes(activeJourney);
      });
    }

    if (this.selectedStatusInfo?.status === 'existUsersEnrolled' && this.selectedCustomerStatusFilters.length > 0) {
      base = base.filter(p => {
        const cs: string = (this.mapProfile[p.profileid]?.customerstatus || '').toString().trim();
        return this.selectedCustomerStatusFilters.includes(cs);
      });
    }

    if (this.workshopData?.categorybased === true &&
      this.selectedStatusInfo?.status === 'totalEnrolled' &&
      this.selectedJourneyFilters.length > 0) {
      base = base.filter(p => {
        const activeJourney: string = this.mapProfile[p.profileid]?.activejourney || '';
        return this.selectedJourneyFilters.includes(activeJourney);
      });
    }

    if (this.workshopData?.categorybased === true &&
      this.workshopData?.tierbased === true &&
      this.selectedStatusInfo?.status === 'totalEnrolled' &&
      this.selectedTierFilters.length > 0) {
      base = base.filter(p => {
        const profileTiers: string[] = this.mapProfile[p.profileid]?.tier || [];
        return this.selectedTierFilters.some(t => profileTiers.includes(t));
      });
    }

    if (this.workshopData?.categorybased === true &&
      this.selectedStatusInfo?.status === 'totalEnrolled' &&
      this.selectedCategoryFilters.length > 0) {
      base = base.filter(p => {
        // The enrolled doc's category when the progress doc has none (or has not landed yet), as Not Started does.
        const participantCat = this.participantWorkshopCategoryMap.get(p.profileid)
          || this.enrolledParticipants.find(e => e.profileid === p.profileid)?.workshopcategory || null;
        return participantCat ? this.selectedCategoryFilters.includes(participantCat) : false;
      });
    }


    if (this.selectedStatusInfo?.status === 'totalEnrolled' &&
      this.selectedEnrollmentStatusFilters.length > 0) {
      base = base.filter(p => {
        const ep = this.enrolledParticipants.find(e => e.profileid === p.profileid);
        return ep ? this.selectedEnrollmentStatusFilters.includes(ep.status) : false;
      });
    }

    if (this.selectedStatusInfo?.status === 'cohortParticipants') {
      const facilitatorSet = new Set(this.facilitatorProfileIds);
      if (this.cohortTypeFilter === 'facilitator') {
        base = base.filter(p => facilitatorSet.has(p.profileid));
      } else if (this.cohortTypeFilter === 'cohort') {
        base = base.filter(p => !facilitatorSet.has(p.profileid));
      }
    }

    if (this.workshopData?.categorybased === true &&
      this.selectedStatusInfo?.status === 'notStarted') {
      const startedProfileIds = new Set(this.participantProgressList.map(p => p.profileid));
      if (this.selectedNotStartedTypeFilters.length > 0) {
        base = base.filter(p => {
          const isEnrolledNotStarted = !startedProfileIds.has(p.profileid);
          const isEnrolledZeroProgress = startedProfileIds.has(p.profileid);
          if (this.selectedNotStartedTypeFilters.includes('enrollednotstarted') && isEnrolledNotStarted) return true;
          if (this.selectedNotStartedTypeFilters.includes('enrolled_zero_progress') && isEnrolledZeroProgress) return true;
          return false;
        });
      }
      if (this.selectedCategoryFilters.length > 0) {
        base = base.filter(p => {
          const catFromDoc = this.participantWorkshopCategoryMap.get(p.profileid);
          if (catFromDoc) return this.selectedCategoryFilters.includes(catFromDoc);
          const enrolledRecord = this.enrolledParticipants.find(e => e.profileid === p.profileid);
          const catFromEnrolled = enrolledRecord?.workshopcategory || null;
          return catFromEnrolled ? this.selectedCategoryFilters.includes(catFromEnrolled) : false;
        });
      }
    }

    if (
      (this.selectedStatusInfo?.status === 'totalNewUsers' ||
        this.selectedStatusInfo?.status === 'totalNewUsersNotEnrolled') &&
      this.selectedSubscriberCode.length > 0
    ) {
      const enrolledProfileIds = new Set(this.enrolledParticipants.map(p => p.profileid));
      const isEnrolledView = this.selectedStatusInfo?.status === 'totalNewUsers';
      base = Object.entries(this.mapProfileNew)
        .filter(([profileId, p]: any) => {
          if (!this.isNewUserProfile(profileId)) return false;   // moved to existing — not a new user
          if (!this.selectedSubscriberCode.includes(p?.refferedby)) return false;
          if (p?.subscriber !== true) return false;
          const isEnrolled = enrolledProfileIds.has(profileId);
          return isEnrolledView ? isEnrolled : !isEnrolled;
        })
        .map(([profileId, p]: any) => ({
          profileid: profileId,
          name: p?.name || 'Unknown',
          created: p?.created || null,
          metadata: p
        }));

    }

    if (
      (this.selectedStatusInfo?.status === 'totalNewUsers' ||
        this.selectedStatusInfo?.status === 'totalNewUsersNotEnrolled') &&
      this.showReferredOnly
    ) {
      const enrolledProfileIds = new Set(this.enrolledParticipants.map(p => p.profileid));
      const isEnrolledView = this.selectedStatusInfo?.status === 'totalNewUsers';
      base = Object.entries(this.mapProfileNew)
        .filter(([profileId, p]: any) => {
          if (!this.isNewUserProfile(profileId)) return false;   // moved to existing — not a new user
          if (!p?.refferedby) return false;
          if (p?.subscriber === true) return false;
          const isEnrolled = enrolledProfileIds.has(profileId);
          return isEnrolledView ? isEnrolled : !isEnrolled;
        })
        .map(([profileId, p]: any) => ({
          profileid: profileId,
          name: p?.name || 'Unknown',
          created: p?.created || null,
          metadata: p
        }));
    }
    // Tag filter (Total Enrolled 2026-11-12; Exist Users / New Users Enrolled 2026-11-16): keep people whose
    // enrolled doc carries any ticked tag. After the new-user filters above, which rebuild the list.
    if (this.showTagFilter && this.selectedTagFilters.length > 0) {
      base = base.filter(p => (this.enrolledTagNames[p.profileid] || []).some(t => this.selectedTagFilters.includes(t)));
    }
    // Enrollment-date range (operator 2026-11-16). After the new-user filters above, which rebuild the list.
    if (this.showEnrolledRange) {
      base = this.filterByEnrollmentDate(base);
    }
    // Applied last, over whatever the other side filters left.
    // Name or email (operator 2026-12-01).
    this.filteredParticipants = filterParticipantsByText(base, this.sideSearch, p => [this.sideNameFor(p), this.sideEmailOf(p)]);
    // Total Enrolled: the chosen sort, over whatever the filters and search left (operator 2026-11-13).
    if (this.selectedStatusInfo?.status === 'totalEnrolled' && this.sideSort) {
      this.filteredParticipants = this.sortEnrolledPanel(this.filteredParticipants, this.sideSort);
    }
    // Before the next render removes the row of the person whose menu is open (2026-11-19 review).
    this.closePersonMenuIfGone();
  }

  /**
   * Enrollment-date range on Total Enrolled, Exist Users Enrolled and New Users Enrolled (operator 2026-11-16).
   * 'yyyy-mm-dd' or ''; either end alone is fine. Both ends are whole local days. Cleared whenever a panel opens.
   */
  enrolledFrom = '';
  enrolledTo = '';
  private static readonly ENROLLED_RANGE_PANELS = ['totalEnrolled', 'existUsersEnrolled', 'totalNewUsers'];

  get showEnrolledRange(): boolean {
    return WorkshopDashboardComponent.ENROLLED_RANGE_PANELS.includes(this.selectedStatusInfo?.status);
  }

  clearEnrolledRange(): void {
    this.enrolledFrom = '';
    this.enrolledTo = '';
    this.applyFilterSide();
  }

  /** Start or end of a local 'yyyy-mm-dd' day in ms, or NaN when the value is empty or not a date. */
  private dayEdgeMs(v: string, edge: 'start' | 'end'): number {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || '');
    if (!m) return NaN;
    const d = edge === 'start'
      ? new Date(+m[1], +m[2] - 1, +m[3], 0, 0, 0, 0)
      : new Date(+m[1], +m[2] - 1, +m[3], 23, 59, 59, 999);
    return d.getTime();
  }

  /**
   * Keeps people whose enrollment date (first enrolled doc, as the cards and export use) falls in the range.
   * With a range set, people without a date are left out. Ends typed the wrong way round mean the same window.
   */
  private filterByEnrollmentDate(list: any[]): any[] {
    let from = this.enrolledFrom, to = this.enrolledTo;
    if (from && to && from > to) [from, to] = [to, from];
    const lo = this.dayEdgeMs(from, 'start');
    const hi = this.dayEdgeMs(to, 'end');
    if (Number.isNaN(lo) && Number.isNaN(hi)) return list;
    const docs = this.firstEnrolledDocs();
    return list.filter(p => {
      const t = this.enrolledMillis(docs.get(p?.profileid)?.enrollmentdate);
      if (Number.isNaN(t)) return false;
      return (Number.isNaN(lo) || t >= lo) && (Number.isNaN(hi) || t <= hi);
    });
  }

  /** Total Enrolled panel sort; '' keeps the list in its unsorted order. Each time the panel opens it starts on
   *  'enrolledNew' (most recent enrollment first). */
  sideSort: '' | 'enrolledNew' | 'enrolledOld' | 'nameAZ' | 'nameZA' = '';

  /** Picking the active sort again turns it off, so the menu needs no extra "none" row. */
  setSideSort(by: 'enrolledNew' | 'enrolledOld' | 'nameAZ' | 'nameZA'): void {
    this.sideSort = this.sideSort === by ? '' : by;
    this.applyFilterSide();
  }

  /** A stored enrollment date as epoch ms, or NaN when there is none or it can't be read. */
  private enrolledMillis(v: any): number {
    if (v == null || v === '') return NaN;
    if (typeof v?.toMillis === 'function') return v.toMillis();
    if (typeof v?.toDate === 'function') return v.toDate().getTime();
    if (v instanceof Date) return v.getTime();
    if (typeof v?.seconds === 'number') return v.seconds * 1000;
    const n = typeof v === 'number' ? v : Date.parse(v);
    return Number.isFinite(n) ? n : NaN;
  }

  /**
   * Enrollment date reads each person's first enrolled doc (the one the card and export use). People without
   * a date, or without a name, go last whichever way the list is sorted. Ties keep the usual order.
   */
  private sortEnrolledPanel(list: any[], by: 'enrolledNew' | 'enrolledOld' | 'nameAZ' | 'nameZA'): any[] {
    const docs = this.firstEnrolledDocs();
    const rows = list.map((p, i) => ({
      p, i,
      when: this.enrolledMillis(docs.get(p?.profileid)?.enrollmentdate),
      name: (this.sideNameFor(p) || '').toString().trim(),
    }));
    const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });
    rows.sort((a, b) => {
      if (by === 'enrolledNew' || by === 'enrolledOld') {
        const am = Number.isNaN(a.when), bm = Number.isNaN(b.when);
        if (am !== bm) return am ? 1 : -1;
        if (!am && a.when !== b.when) return by === 'enrolledNew' ? b.when - a.when : a.when - b.when;
      } else {
        const am = !a.name || a.name === 'Unknown', bm = !b.name || b.name === 'Unknown';
        if (am !== bm) return am ? 1 : -1;
        const c = byName(a.name, b.name);
        if (c !== 0) return by === 'nameAZ' ? c : -c;
      }
      return a.i - b.i;
    });
    return rows.map(r => r.p);
  }

  /**
   * The email a side-panel row shows (operator 2026-12-01): the dashboard's own record of the person first (participant
   * metadata, or new_user_data for a still-new user), then the entry's own details, then new_user_data.
   */
  sideEmailOf(p: any): string {
    const v = this.mapProfile[p?.profileid]?.['email'] || p?.metadata?.email || this.mapProfileNew[p?.profileid]?.['email'] || '';
    return typeof v === 'string' ? v.trim() : '';
  }

  /** The name a side-panel row shows: its own, else whichever directory knows the profile. */
  private sideNameFor(p: any): string {
    return p?.name
      || this.mapProfile[p?.profileid]?.['name']
      || this.mapProfileNew[p?.profileid]?.['name']
      || '';
  }

  toggleJourneyFilter(journey: string) {
    const idx = this.selectedJourneyFilters.indexOf(journey);
    if (idx >= 0) { this.selectedJourneyFilters.splice(idx, 1); } else { this.selectedJourneyFilters.push(journey); }
    this.applyFilterSide();
  }

  clearJourneyFilters() {
    this.selectedJourneyFilters = [];
    this.selectedCustomerStatusFilters = [];
    this.applyFilterSide();
  }

  toggleTierFilter(tier: string) {
    const idx = this.selectedTierFilters.indexOf(tier);
    if (idx >= 0) { this.selectedTierFilters.splice(idx, 1); } else { this.selectedTierFilters.push(tier); }
    this.applyFilterSide();
  }

  clearTierFilters() {
    this.selectedTierFilters = [];
    this.applyFilterSide();
  }

  toggleEnrollmentStatusFilter(status: string) {
    const idx = this.selectedEnrollmentStatusFilters.indexOf(status);
    if (idx >= 0) { this.selectedEnrollmentStatusFilters.splice(idx, 1); } else { this.selectedEnrollmentStatusFilters.push(status); }
    this.applyFilterSide();
  }

  clearEnrollmentStatusFilters() {
    this.selectedEnrollmentStatusFilters = [];
    this.applyFilterSide();
  }

  toggleNotStartedTypeFilter(type: string) {
    const idx = this.selectedNotStartedTypeFilters.indexOf(type);
    if (idx >= 0) { this.selectedNotStartedTypeFilters.splice(idx, 1); } else { this.selectedNotStartedTypeFilters.push(type); }
    this.applyFilterSide();
  }

  clearNotStartedTypeFilters() {
    this.selectedNotStartedTypeFilters = [];
    this.applyFilterSide();
  }

  toggleCategoryFilter(categoryId: string) {
    const idx = this.selectedCategoryFilters.indexOf(categoryId);
    if (idx >= 0) { this.selectedCategoryFilters.splice(idx, 1); } else { this.selectedCategoryFilters.push(categoryId); }
    this.applyFilterSide();
  }

  clearCategoryFilters() {
    this.selectedCategoryFilters = [];
    this.applyFilterSide();
  }

  onCategoryFilterChange() {
    this.recalculateStatistics();
    this.refreshTable();
    if (this.selectedParticipantData) this.updateParticipantDisplayData();
  }



  /** Which participants a challenge's statistics are computed over — see workshop-dashboard.engine.ts. */
  getFilteredParticipantProgressList(challengeIndex?: number): any[] {
    return filteredProgressListForChallenge(
      this.participantProgressList, challengeIndex, this.selectedCategoryFilter, this.categoryContext()
    );
  }

  getChallengeCategoryNames(challengeIndex: number): string {
    return challengeCategoryNames(
      this.workshopData?.challenges?.[challengeIndex]?.workshopcategory || [],
      (id: string) => this.categoryNamesMap.get(id)
    );
  }

  isChallengeVisibleForCategory(challengeIndex: number): boolean {
    return isChallengeVisibleForCategory(challengeIndex, this.selectedCategoryFilter, this.categoryContext());
  }

  onCohortClick() {
    if (this.progressPending()) return;   // the cohort flag is on the progress docs
    this.selectedParticipants = this.cohortParticipantProfileIds.map(id => ({
      profileid: id, name: this.mapProfile[id]?.name || 'Unknown', metadata: this.mapProfile[id]
    }));
    this.selectedStatusInfo = {
      status: 'cohortParticipants', challengeName: 'Above Diagnostics',
      subChallengeName: 'Cohort Participants', count: this.cohortParticipantProfileIds.length
    };
    this.showParticipantPanel = true;
    this.filterOption = 'all';
    this.sideSearch = '';
    this.cohortTypeFilter = 'all';
    this.applyFilterSide();
  }

  onFacilitatorClick() {
    this.selectedParticipants = this.facilitatorProfileIds.map(id => ({
      profileid: id, name: this.mapProfile[id]?.name || 'Unknown', metadata: this.mapProfile[id]
    }));
    this.selectedStatusInfo = {
      status: 'facilitatorOnly', challengeName: 'Facilitator Only',
      subChallengeName: 'Facilitator Participants', count: this.facilitatorProfileIds.length
    };
    this.showParticipantPanel = true;
    this.filterOption = 'all';
    this.sideSearch = '';
    this.applyFilterSide();
  }

  /** Everything the category-based access rules need, gathered once per call. */
  private categoryContext(): CategoryContext {
    return {
      categoryBased: this.workshopData?.categorybased === true,
      facilitatorProfiles: this.workshopData?.facilitatorprofiles || [],
      workshopChallenges: this.workshopData?.challenges || [],
      isCohort: (id: string) => this.participantCohortMap.get(id) === true,
      categoryOf: (id: string) => this.participantWorkshopCategoryMap.get(id)
    };
  }

  getParticipantTypeLabel(profileid: string): string {
    return participantTypeLabel(profileid, this.categoryContext(), (id: string) => this.categoryNamesMap.get(id));
  }

  getParticipantTypeClass(profileid: string): string {
    return participantTypeClass(profileid, this.categoryContext());
  }

  doesParticipantHaveAccessToChallenge(profileid: string, challengeIndex: number): boolean {
    return hasAccessToChallenge(profileid, challengeIndex, this.categoryContext());
  }

  /** Progress over only the challenges this participant can see — see workshop-dashboard.engine.ts. */
  calculateAccessBasedProgress(participant: any): { completedChallenges: number; totalChallenges: number; progressPercentage: number } {
    return accessBasedProgress(participant, this.categoryContext());
  }

  getAccessBasedProgressForProfile(profileid: string): number {
    const participant = this.participantProgressList.find(p => p.profileid === profileid);
    if (!participant) return 0;
    return Math.round(this.calculateAccessBasedProgress(participant).progressPercentage);
  }

  updateCategoryBasedMetrics() {
    if (this.workshopData?.categorybased !== true) return;

    const ctx = this.categoryContext();
    const categoryIds: string[] = this.workshopData?.categoriesforthisworkshop || [];
    const getProgress = (p: any) => accessBasedProgress(p, ctx).progressPercentage;

    // Bucketing and the averages are rules — see workshop-dashboard.engine.ts.
    const overall = bucketByProgress(this.participantProgressList, getProgress);
    const totalNotStartedIds = [
      ...overall.notStartedIds,
      ...neverStartedIds(this.enrolledParticipants, this.participantProgressList)
    ];

    const totalParticipants = this.participantProgressList.length;
    this.categoryBasedMetrics.overallAvgProgress = totalParticipants > 0 ? overall.totalProgress / totalParticipants : 0;
    this.categoryBasedMetrics.overallCompletionRate = completionRatePct(overall.completedCount, totalParticipants);
    this.categoryBasedMetrics.totalActive = overall.activeIds.length;
    this.categoryBasedMetrics.totalActiveProfileIds = overall.activeIds;
    this.categoryBasedMetrics.totalCompleted = overall.completedIds.length;
    this.categoryBasedMetrics.totalCompletedProfileIds = overall.completedIds;
    this.categoryBasedMetrics.totalNotStarted = totalNotStartedIds.length;
    this.categoryBasedMetrics.totalNotStartedProfileIds = totalNotStartedIds;

    this.categoryBasedMetrics.categoryProgress = categoryIds.map(catId => {
      const catParticipants = this.participantProgressList.filter(p => ctx.categoryOf(p.profileid) === catId);
      const stat = groupProgressStat(catParticipants, getProgress);
      return {
        categoryId: catId, categoryName: this.categoryNamesMap.get(catId) || 'Unknown',
        avgProgress: stat.avgProgress, completionRate: stat.completionRate,
        completedCount: stat.completedCount, totalCount: stat.totalCount
      };
    });

    const cohort = groupProgressStat(this.participantProgressList.filter(p => ctx.isCohort(p.profileid)), getProgress);
    this.categoryBasedMetrics.cohortAvgProgress = cohort.avgProgress;
    this.categoryBasedMetrics.cohortCompletionRate = cohort.completionRate;
    this.categoryBasedMetrics.cohortCompletedCount = cohort.completedCount;

    const fac = groupProgressStat(this.participantProgressList.filter(p => ctx.facilitatorProfiles.includes(p.profileid)), getProgress);
    this.categoryBasedMetrics.facilitatorAvgProgress = fac.avgProgress;
    this.categoryBasedMetrics.facilitatorCompletionRate = fac.completionRate;
    this.categoryBasedMetrics.facilitatorCompletedCount = fac.completedCount;
  }

  onCategoryBasedMetricClick(type: string, categoryId?: string) {
    if (this.progressPending()) return;
    let profileIds: string[] = [];
    let label = '';

    switch (type) {
      case 'active': profileIds = this.categoryBasedMetrics.totalActiveProfileIds; label = 'Active Participants'; break;
      case 'completed': profileIds = this.categoryBasedMetrics.totalCompletedProfileIds; label = 'Completed Participants'; break;
      case 'notStarted': profileIds = this.categoryBasedMetrics.totalNotStartedProfileIds; label = 'Not Started Participants'; break;
      case 'cohortCompleted':
        profileIds = this.participantProgressList
          .filter(p => this.participantCohortMap.get(p.profileid) === true && this.calculateAccessBasedProgress(p).progressPercentage === 100)
          .map(p => p.profileid);
        label = 'Above Diagnostics — Completed'; break;
      case 'facilitatorCompleted':
        const facProfiles: string[] = this.workshopData?.facilitatorprofiles || [];
        profileIds = this.participantProgressList
          .filter(p => facProfiles.includes(p.profileid) && this.calculateAccessBasedProgress(p).progressPercentage === 100)
          .map(p => p.profileid);
        label = 'Facilitator — Completed'; break;
      case 'categoryCompleted':
        if (categoryId) {
          profileIds = this.participantProgressList
            .filter(p => this.participantWorkshopCategoryMap.get(p.profileid) === categoryId && this.calculateAccessBasedProgress(p).progressPercentage === 100)
            .map(p => p.profileid);
          label = (this.categoryNamesMap.get(categoryId) || 'Category') + ' — Completed';
        }
        break;
    }

    this.selectedParticipants = profileIds.map(id => ({
      profileid: id, name: this.mapProfile[id]?.name || 'Unknown', metadata: this.mapProfile[id]
    }));
    this.selectedStatusInfo = { status: type, challengeName: label, subChallengeName: label, count: profileIds.length };
    this.showParticipantPanel = true;
    this.filterOption = 'all';
    this.sideSearch = '';
    this.selectedCategoryFilters = [];
    this.selectedNotStartedTypeFilters = [];
    this.applyFilterSide();
  }

  private buildParticipantEntry(id: string): any {
    const facilitatorProfiles: string[] = this.workshopData?.facilitatorprofiles || [];
    const catFromDoc = this.participantWorkshopCategoryMap.get(id);
    const catFromEnrolled = this.enrolledParticipants.find(e => e.profileid === id)?.workshopcategory || null;
    const categoryId = catFromDoc || catFromEnrolled || null;
    return {
      // Moved-to-existing people without a participant metadata doc yet are only in new_user_data.
      profileid: id, name: this.mapProfile[id]?.name || this.mapProfileNew[id]?.name || 'Unknown', metadata: this.mapProfile[id],
      isFacilitator: facilitatorProfiles.includes(id),
      isCohort: this.participantCohortMap.get(id) === true,
      categoryId,
      categoryName: categoryId ? (this.categoryNamesMap.get(categoryId) || '—') : '—'
    };
  }

  /**
   * Display name for a stored platform value. The web app stamps "Eiflixweb", the mobile app
   * "eiflixapp"; older rows carry nothing and were all web. Anything else is shown as stored.
   */
  platformLabel(raw: any): string {
    const v = raw === null || raw === undefined ? '' : String(raw).trim();
    if (!v) return 'EiFlix Web';
    switch (v.toLowerCase().replace(/[^a-z0-9]/g, '')) {
      case 'eiflixweb': return 'EiFlix Web';
      case 'eiflixapp': return 'EiFlix App';
      default: return v;
    }
  }

  /** Where the participant did this step. */
  platformNameOf(subChallenge: any): string { return this.platformLabel(subChallenge?.platform_name); }

  /** Where the selected participant enrolled from — the platform stored on their progress document itself. */
  get enrollmentPlatform(): string { return this.platformLabel(this.participantWorkshopData?.['platform_name']); }

  // ── Platform usage (dashboard chart) — recomputed with the live progress snapshot ──
  /** Participants by the platform on their progress document. */
  platformEnrollRows: { label: string; count: number; pct: number }[] = [];
  /** Steps touched (any status) by the platform stamped on the step, split completed / in progress. */
  platformStepRows: { label: string; completed: number; inProgress: number }[] = [];
  platformTotalParticipants = 0;
  platformTotalSteps = 0;
  readonly platformColors = ['#2557C7', '#2E9E5B', '#E0A93E', '#7B5CC9', '#D96A5B', '#4E8FDB'];
  platDonutSeries: number[] = [];
  platDonutLabels: string[] = [];
  platDonutChart: any = {
    type: 'donut', height: 240, fontFamily: 'inherit', toolbar: { show: false }, animations: { enabled: false },
    // A slice click opens the same side panel as the legend rows. ApexCharts fires this outside
    // Angular's zone, hence ngZone.run.
    events: { dataPointSelection: (_e: any, _ctx: any, cfg: any) => this.ngZone.run(() => this.onPlatformClick(this.platDonutLabels[cfg?.dataPointIndex])) },
  };
  platDonutLegend: any = { show: false };
  platDonutDataLabels: any = { enabled: false };
  platDonutPlot: any = { pie: { donut: { size: '68%', labels: { show: true, name: { show: true, fontSize: '12px', color: '#8B92A6' }, value: { show: true, fontSize: '22px', fontWeight: 700, color: '#1B2130' }, total: { show: true, label: 'Participants', fontSize: '12px', color: '#8B92A6' } } } } };
  platDonutStroke: any = { width: 2, colors: ['#fff'] };
  platDonutTooltip: any = { y: { formatter: (v: number) => `${v} participant${v === 1 ? '' : 's'}` } };
  platBarSeries: any[] = [];
  platBarChart: any = { type: 'bar', height: 240, stacked: true, fontFamily: 'inherit', toolbar: { show: false }, animations: { enabled: false } };
  platBarXaxis: any = { categories: [], labels: { style: { colors: '#8B92A6', fontSize: '11px' } } };
  platBarYaxis: any = { labels: { style: { colors: '#525A6E', fontSize: '12px', fontWeight: 600 } } };
  platBarPlot: any = { bar: { horizontal: true, barHeight: '46%', borderRadius: 4 } };
  platBarColors = ['#2E9E5B', '#E0A93E'];
  platBarLegend: any = { position: 'top', horizontalAlign: 'left', markers: { size: 6 }, fontSize: '12px' };
  platBarDataLabels: any = { enabled: true, style: { fontSize: '11px', fontWeight: 600 } };
  platBarGrid: any = { borderColor: '#E2E5EE', strokeDashArray: 4, xaxis: { lines: { show: true } }, yaxis: { lines: { show: false } } };
  platBarTooltip: any = { y: { formatter: (v: number) => `${v} step${v === 1 ? '' : 's'}` } };

  // ───────────────────────── Support-chat group membership ─────────────────────────
  // `workshopconfiguration.selectedgroup` names a `supportchat` document whose `members` array holds
  // Firebase Auth uids. The card lists enrolled people whose uid is missing from that array.
  supportChatGroupId = '';
  /** null until the group document has been read once. */
  supportChatMembers: Set<string> | null = null;
  private supportChatUnsub: Unsubscribe | null = null;
  notInChatParticipants: any[] = [];

  // ==================== Sale Achieved (liveworkshop only, operator 2026-10-14) ====================
  // Enrolled people who bought anything in Watson `ParticipantPurchases` between the registration start
  // and ONE MONTH after the workshop end. Watson is READ-ONLY here — reads only, never a write.
  saleAchievedParticipants: any[] = [];
  /** 'unavailable' = this build has no Watson config (the emulator build, deliberately). */
  saleStatus: 'idle' | 'loading' | 'ready' | 'unavailable' = 'idle';
  saleTotalLabel = '';
  saleWindowLabel = '';
  private saleToken = 0;
  /** Inputs of the last started lookup — a re-fire of the live enrolled listener with the same people and
   *  dates must NOT restart it (it used to, and the card sat on '…' while each run was thrown away). */
  private saleKey = '';
  /** The window's ends as 'yyyy-mm-dd' — the dialog's date pickers' min / max. */
  saleMin = '';
  saleMax = '';
  /** True from the card's click until the dialog has opened (a double click opens one dialog). */
  private saleDialogOpening = false;
  private newUserIdsMemo: { map: any; ids: ReadonlySet<string> } | null = null;

  /**
   * Every profileid with a new_user_data doc, moved to existing or not — the Sale Achieved dialog's "EiFlix New User"
   * chip (operator 2026-11-23). From the map readNewUserData already loaded (no read); empty until it lands. Rebuilt
   * only when that map is replaced, so the dialog's memo sees one Set per load. Not isNewUserProfile: the dashboard's
   * own New rules leave moved-to-existing people out and stay as they are.
   */
  get newUserDataIds(): ReadonlySet<string> {
    const map = this.mapProfileNew;
    if (this.newUserIdsMemo?.map !== map) this.newUserIdsMemo = { map, ids: eiflixNewUserIds(map) };
    return this.newUserIdsMemo!.ids;
  }

  /**
   * The card opens the full-screen Sale Achieved dialog (operator 2026-11-23; plan:
   * specs/plans/2026-11-23-sale-achieved-dialog.md) — the side panel no longer has a Sale Achieved mode.
   * The dialog reads NOTHING itself: it gets a LIVE source, getters over the state loadSaleAchieved keeps, so a
   * dialog opened while the lookup is still running shows its loading state and fills in when the lookup lands.
   * Escape and its close button close it; focus goes back to the card.
   */
  async openSaleAchieved(card?: HTMLElement | null): Promise<void> {
    if (this.saleDialogOpening) return;
    this.saleDialogOpening = true;
    try {
      const { SaleAchievedDialogComponent } = await import('./sale-achieved-dialog/sale-achieved-dialog.component');
      if (this.destroyed) return;
      const self = this;
      const source: SaleAchievedSource = {
        get status() { return self.saleStatus; },
        get buyers() { return self.saleAchievedParticipants; },
        get windowLabel() { return self.saleWindowLabel; },
        get min() { return self.saleMin; },
        get max() { return self.saleMax; },
        get workshopTitle() { return self.workshopData?.detailpage?.title || self.workshopTitle || ''; },
        get canExport() { return self.can('export'); },
        get newUserIds() { return self.newUserDataIds; },
        download: (rows, fileName) => this.downloadCSV(this.createCSVContent(rows), fileName),
      };
      const ref = this.dialog.open(SaleAchievedDialogComponent, {
        width: '100vw', height: '100vh', maxWidth: '100vw', maxHeight: '100vh',
        panelClass: 'wsad-panel', ariaLabelledBy: 'wsad-heading',
        autoFocus: 'first-tabbable', restoreFocus: true,
        data: { source },
      });
      // restoreFocus returns focus to whatever had it; a click does not focus a button in every browser (Safari).
      ref.afterClosed().subscribe(() => { if (card?.isConnected) card.focus(); });
    } catch (e) {
      console.error('Could not open the Sale Achieved dialog:', e);
    } finally {
      this.saleDialogOpening = false;
    }
  }

  get isLiveWorkshop(): boolean { return this.workshopData?.workshoptype === 'liveworkshop'; }
  /** The card's highlighted figure: the rupee total. '…' while loading, '—' without Watson. */
  get saleAmountValue(): string {
    if (this.saleStatus === 'loading' || this.saleStatus === 'idle') return '…';
    if (this.saleStatus === 'unavailable') return '—';
    return this.saleTotalLabel || formatRupees(0);
  }
  /** The smaller line under it: how many enrolled people bought (only once the lookup has answered). */
  get saleCountLabel(): string {
    if (this.saleStatus !== 'ready') return '';
    const n = this.saleAchievedParticipants.length;
    return `${n} ${n === 1 ? 'user' : 'users'}`;
  }

  async loadSaleAchieved(): Promise<void> {
    if (!this.isLiveWorkshop) { ++this.saleToken; this.saleKey = ''; this.saleStatus = 'idle'; this.saleAchievedParticipants = []; return; }
    const dp = this.workshopData?.detailpage || {};
    const win = saleWindow(dp['registrationStartDate'], dp['workshopEndDate']);
    this.saleWindowLabel = win
      ? `Bought ${formatDate(win.start)} – ${formatDate(win.end)}`
      : 'Registration start or workshop end date is not set';
    const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    this.saleMin = win ? ymd(win.start) : '';
    this.saleMax = win ? ymd(win.end) : '';
    const db = watsonFirestore();
    if (!db) { ++this.saleToken; this.saleStatus = 'unavailable'; this.saleAchievedParticipants = []; this.saleTotalLabel = ''; return; }
    if (!win) { ++this.saleToken; this.saleStatus = 'ready'; this.saleAchievedParticipants = []; this.saleTotalLabel = ''; return; }

    // New users' emails come from new_user_data (the overlay in mapProfile): wait for it, so the figure never
    // leaves them out. The card shows '…' meanwhile, and '—' if that read failed (2026-11-18).
    await this.newUserDataReady;
    if (this.destroyed) return;
    if (this.newUserDataState === 'failed') {
      ++this.saleToken; this.saleKey = ''; this.saleStatus = 'unavailable'; this.saleAchievedParticipants = []; this.saleTotalLabel = '';
      return;
    }

    // Enrolled people with an email. Watson stores emails lower-cased; ask for the stored spelling too.
    const ids = [...new Set(this.enrolledParticipants.map(p => p.profileid).filter(Boolean))];
    const emailOf = new Map<string, string>();
    ids.forEach(id => { const e = String(this.mapProfile[id]?.email ?? '').trim(); if (e) emailOf.set(id, e); });
    const asked = [...new Set([...emailOf.values()].flatMap(e => [e, e.toLowerCase()]))];
    // When each person enrolled in this workshop: a purchase before that day is not this workshop's sale
    // (operator 2026-11-23). One enrolment doc per person per workshop.
    const enrolledOf = new Map<string, number>();
    this.enrolledParticipants.forEach(p => {
      const ms = this.toMillis(p?.enrollmentdate);
      if (p?.profileid && ms !== null && Number.isFinite(ms)) enrolledOf.set(p.profileid, ms);
    });
    // Same people + same window (+ same enrolment dates) as the run already started (or finished)? Keep it.
    const key = [...asked].sort().join('|') + '#' + win.start.getTime() + '-' + win.end.getTime()
      + '#' + [...enrolledOf].map(([id, ms]) => id + ':' + ms).sort().join('|');
    if (key === this.saleKey && (this.saleStatus === 'loading' || this.saleStatus === 'ready')) return;
    this.saleKey = key;
    const token = ++this.saleToken;
    this.saleStatus = 'loading';
    const chunks = <T>(a: T[]) => Array.from({ length: Math.ceil(a.length / 30) }, (_, i) => a.slice(i * 30, i * 30 + 30));
    try {
      // 1) Participants by email (READ) — every batch of 30 at once, not one after another.
      const participantDocs: { id: string; data: any }[] = [];
      const pSnaps = await Promise.all(chunks(asked).map(part =>
        getDocs(query(collection(db, 'Participants'), where('email', 'in', part)))));
      pSnaps.forEach(snap => snap.forEach((d: any) => participantDocs.push({ id: d.id, data: d.data() || {} })));
      if (token !== this.saleToken || this.destroyed) return;
      // 2) ParticipantPurchases for those participant ids (READ) — also all batches at once.
      const allPids = [...new Set(participantDocs.map(d => String(d.data['id'] ?? d.id)))];
      const purchaseDocs: any[] = [];
      const bSnaps = await Promise.all(chunks(allPids).map(part =>
        getDocs(query(collection(db, 'ParticipantPurchases'), where('participantid', 'in', part)))));
      bSnaps.forEach(snap => snap.forEach((d: any) => purchaseDocs.push(d.data() || {})));
      if (token !== this.saleToken || this.destroyed) return;
      // 3) Match and window (pure — see buildSaleBuyers).
      // A buyer whose purchases in the window total ₹0 is not a sale (operator 2026-11-23): left out of the card's
      // count, the dialog's list and its buyer count.
      const matched = buildSaleBuyers(emailOf, participantDocs, purchaseDocs, win, enrolledOf).filter(m => !isZeroRupees(m.total));
      const grand = matched.reduce((a, m) => a + m.total, 0);
      const buyers = matched.map(m => ({
        ...this.buildParticipantEntry(m.profileid),
        salePurchases: m.rows.map(purchaseLabels),
        saleTotal: m.total,
        saleTotalLabel: formatRupees(m.total),
        // Latest purchase in the window — the "Recent purchase" sort key.
        saleLastDate: Math.max(...m.rows.map(r => r.date ? r.date.getTime() : 0)),
        // Their first sale EVER (from every purchase read above, not only the window's) — the dialog splits the
        // window's purchases into New Sales / Funnel Sales / Upgrades by it (operator 2026-11-23). No extra read.
        saleFirstPaidMs: m.firstPaidMs
      }));
      this.saleAchievedParticipants = buyers;
      this.saleTotalLabel = buyers.length ? formatRupees(grand) : '';
      this.saleStatus = 'ready';
    } catch (err) {
      console.error('Sale Achieved: Watson lookup failed', err);
      if (token !== this.saleToken || this.destroyed) return;
      this.saleKey = '';   // let the next trigger retry
      this.saleAchievedParticipants = [];
      this.saleTotalLabel = '';
      this.saleStatus = 'ready';
    }
    // An open Sale Achieved dialog reads this state live (openSaleAchieved) — nothing to push to it.
  }

  chatAddBusy = new Set<string>();
  chatAddAllBusy = false;

  /** The card only exists for a workshop with a group, and only while someone is missing from it. */
  get showNotInChatCard(): boolean { return !!this.supportChatGroupId && this.notInChatParticipants.length > 0; }
  get totalNotInChatGroup(): number { return this.notInChatParticipants.length; }
  /** How many of the people shown in the panel can actually be added (have a login uid). */
  get chatAddableCount(): number { return this.filteredParticipants.filter(p => !!(p.uid || this.uidOf(p.profileid))).length; }

  /** The id segment of a /user_data/{uid} reference, whether stored as a reference or a path string. */
  private refId(ref: any): string {
    if (!ref) return '';
    if (typeof ref === 'string') return ref.split('/').filter(Boolean).pop() || '';
    return typeof ref.id === 'string' ? ref.id : '';
  }

  /**
   * profile_data.user_ref ids for existing users whose participant metadata carries no login reference,
   * fetched on demand (batched) and cached: '' means "looked, none there".
   */
  private profileUserRefs = new Map<string, string>();
  private profileUserRefsPending = new Set<string>();

  /**
   * Firebase Auth uid for an enrolled profile. A still-new user carries it on new_user_data.uid. An
   * existing user's participant metadata points at their user_data document (firebaseuserref, or the
   * older user_ref spelling); when metadata has neither, profile_data.user_ref — the reference set at
   * sign-up — is the fallback (fetched by resolveProfileUserRefs).
   */
  uidOf(profileid: string): string {
    if (this.isNewUserProfile(profileid)) {
      const v = this.mapProfileNew[profileid]?.['uid'];
      return v === null || v === undefined ? '' : String(v).trim();
    }
    const m = this.mapProfile[profileid];
    return this.refId(m?.['firebaseuserref']) || this.refId(m?.['user_ref']) || this.profileUserRefs.get(profileid) || '';
  }

  /** Looks up profile_data.user_ref for existing users still without a uid, then recomputes the list. */
  private async resolveProfileUserRefs(profileIds: string[]): Promise<void> {
    const todo = profileIds.filter(id => !this.profileUserRefs.has(id) && !this.profileUserRefsPending.has(id));
    if (!todo.length) return;
    todo.forEach(id => this.profileUserRefsPending.add(id));
    try {
      const BATCH = 30;
      const reads: Promise<any>[] = [];
      for (let i = 0; i < todo.length; i += BATCH) {
        const ids = todo.slice(i, i + BATCH);
        reads.push(getDocs(query(collection(this.firestoreDefault, 'profile_data'), where('profileid', 'in', ids))));
      }
      const found = new Map<string, string>();
      for (const snap of await Promise.all(reads)) {
        snap.docs.forEach((d: any) => {
          const data = d.data() || {};
          const pid = String(data['profileid'] || d.id);
          const uid = this.refId(data['user_ref']) || this.refId(data['firebaseuserref']);
          if (uid) found.set(pid, uid);
        });
      }
      todo.forEach(id => this.profileUserRefs.set(id, found.get(id) || ''));
    } catch (e) {
      console.error('Could not read profile_data user references:', e);
      todo.forEach(id => this.profileUserRefs.set(id, ''));
    } finally {
      todo.forEach(id => this.profileUserRefsPending.delete(id));
    }
    if (!this.destroyed) this.recomputeNotInChat();
  }

  /** Follow the workshop's group document live, so the card and panel drop people as they are added. */
  private watchSupportChat(groupId: any): void {
    const id = groupId === null || groupId === undefined ? '' : String(groupId).trim();
    if (id === this.supportChatGroupId && (id === '' || this.supportChatUnsub)) return;
    if (this.supportChatUnsub) { this.supportChatUnsub(); this.supportChatUnsub = null; }
    this.supportChatGroupId = id;
    this.supportChatMembers = null;
    this.recomputeNotInChat();
    if (!id) return;
    this.supportChatUnsub = onSnapshot(doc(this.firestoreDefault, 'supportchat', id), (snap) => {
      if (this.destroyed) return;
      const raw = snap.exists() ? snap.data()?.['members'] : [];
      this.supportChatMembers = new Set((Array.isArray(raw) ? raw : []).map((u: any) => String(u)));
      this.recomputeNotInChat();
    }, (err) => {
      console.error('Error listening to the support chat group:', err);
      this.supportChatMembers = new Set();
      this.recomputeNotInChat();
    });
  }

  /**
   * Enrolled people (existing and new) whose uid is not in the group — or who have no uid to add. A still-new
   * user's uid is on new_user_data, so nothing is listed (and the card stays hidden) until it has landed; if
   * that read fails the card stays hidden rather than counting every new user as missing (2026-11-18).
   */
  recomputeNotInChat(): void {
    const members = this.supportChatMembers;
    if (!this.supportChatGroupId || !members || this.newUserDataState !== 'ready') { this.notInChatParticipants = []; }
    else {
      // Enrolled in a snapshot whose participant metadata read is still out (2026-11-19 review): nobody can tell
      // yet who they are. Left out until that read (then the late-enrollee lookup) has landed, rather than flashing
      // as "Unknown · No login yet" when the group changes meanwhile. Ids already looked up stay listed.
      const unread = this.enrolledGenDone < this.enrolledGen
        ? new Set(missingProfileIds(this.enrolledParticipants.map(p => p.profileid),
          this.participantMetaDocdata, this.mapProfileNew, this.lateNewUserAsked))
        : null;
      this.notInChatParticipants = this.enrolledParticipants
        .map(p => p.profileid)
        .filter(id => !unread || !unread.has(id === null || id === undefined ? '' : String(id).trim()))
        // Late enrollees still being looked up in new_user_data (2026-11-19): left out for that moment, not
        // listed as "Unknown · No login yet" and not sent to the profile_data lookup below.
        .filter(id => !this.lateNewUserPending.has(id))
        .filter(id => { const uid = this.uidOf(id); return !uid || !members.has(uid); })
        .map(id => ({ ...this.buildParticipantEntry(id), uid: this.uidOf(id) }));
      // Existing users still without a uid: try profile_data.user_ref once, then recompute.
      const unresolved = this.notInChatParticipants
        .filter(p => !p.uid && !this.isNewUserProfile(p.profileid))
        .map(p => p.profileid);
      if (unresolved.length) void this.resolveProfileUserRefs(unresolved);
    }
    // Keep an open panel in step with the live group document.
    if (this.selectedStatusInfo?.status === 'notInChatGroup') {
      this.selectedParticipants = this.notInChatParticipants;
      this.selectedStatusInfo = { ...this.selectedStatusInfo, count: this.notInChatParticipants.length };
      this.applyFilterSide();
    }
  }

  /** Adds one person's uid to the group's members array. The listener then removes them from the list. */
  async addToChatGroup(participant: any): Promise<void> {
    const uid = participant?.uid || this.uidOf(participant?.profileid);
    if (!this.supportChatGroupId || !uid || this.chatAddBusy.has(participant.profileid)) return;
    this.chatAddBusy.add(participant.profileid);
    try {
      await updateDoc(doc(this.firestoreDefault, 'supportchat', this.supportChatGroupId), { members: arrayUnion(uid) });
      this.snackbarService.show(`${participant.name || 'Participant'} added to the chat group`);
    } catch (e) {
      console.error('Could not add to the chat group:', e);
      this.snackbarService.show('Could not add to the chat group');
    } finally {
      this.chatAddBusy.delete(participant.profileid);
    }
  }

  /** Adds everyone currently shown in the panel who has a uid, in one write. */
  async addAllToChatGroup(): Promise<void> {
    const uids = Array.from(new Set(
      this.filteredParticipants.map(p => p.uid || this.uidOf(p.profileid)).filter((u: string) => !!u),
    ));
    if (!this.supportChatGroupId || !uids.length || this.chatAddAllBusy) return;
    this.chatAddAllBusy = true;
    try {
      await updateDoc(doc(this.firestoreDefault, 'supportchat', this.supportChatGroupId), { members: arrayUnion(...uids) });
      const skipped = this.filteredParticipants.length - uids.length;
      this.snackbarService.show(`${uids.length} added to the chat group${skipped ? ` · ${skipped} skipped (no login yet)` : ''}`);
    } catch (e) {
      console.error('Could not add to the chat group:', e);
      this.snackbarService.show('Could not add to the chat group');
    } finally {
      this.chatAddAllBusy = false;
    }
  }

  /**
   * Enrolled via <platform> → the side panel, exactly as a metric card opens it. The list is built
   * from the progress documents, the same source the donut counts, so the panel count always equals
   * the slice.
   */
  onPlatformClick(label: string): void {
    if (!label) return;
    const ids: string[] = [];
    for (const [profileid, pw] of this.participantWorkshopMap) {
      if (this.platformLabel(pw?.['platform_name']) === label) ids.push(profileid);
    }
    const list = ids.map(id => this.buildParticipantEntry(id));
    this.selectedParticipants = list;
    this.selectedStatusInfo = { status: 'platform', challengeName: 'Enrolled via', subChallengeName: label, count: list.length };
    this.showParticipantPanel = true;
    this.filterOption = 'all';
    this.sideSearch = '';
    this.selectedJourneyFilters = [];
    this.selectedCustomerStatusFilters = [];
    this.selectedEnrollmentStatusFilters = [];
    this.selectedTierFilters = [];
    this.selectedCategoryFilters = [];
    this.selectedNotStartedTypeFilters = [];
    this.applyFilterSide();
  }

  /**
   * Reads both levels of `platform_name` across every progress document of this workshop: the
   * document's own field (how the participant enrolled) and each sub-challenge's (where the step was
   * done). A step only counts once it has a status — untouched steps have no platform yet.
   */
  private computePlatformStats(): void {
    const enroll = new Map<string, number>();
    const steps = new Map<string, { completed: number; inProgress: number }>();
    let totalSteps = 0;
    for (const pw of this.participantWorkshopMap.values()) {
      const p = this.platformLabel(pw?.['platform_name']);
      enroll.set(p, (enroll.get(p) || 0) + 1);
      for (const ch of (pw?.['challenges'] || [])) {
        for (const sub of (ch?.['challenges'] || [])) {
          const status = this.normalizeStatus(sub?.['status']);
          if (!sub?.['status']) continue;
          const sp = this.platformLabel(sub?.['platform_name']);
          const row = steps.get(sp) || { completed: 0, inProgress: 0 };
          if (status === 'completed') row.completed++; else row.inProgress++;
          steps.set(sp, row); totalSteps++;
        }
      }
    }
    this.platformTotalParticipants = this.participantWorkshopMap.size;
    this.platformTotalSteps = totalSteps;
    this.platformEnrollRows = Array.from(enroll, ([label, count]) => ({
      label, count, pct: this.platformTotalParticipants ? Math.round((count / this.platformTotalParticipants) * 100) : 0,
    })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
    this.platformStepRows = Array.from(steps, ([label, r]) => ({ label, ...r }))
      .sort((a, b) => (b.completed + b.inProgress) - (a.completed + a.inProgress) || a.label.localeCompare(b.label));

    this.platDonutSeries = this.platformEnrollRows.map(r => r.count);
    this.platDonutLabels = this.platformEnrollRows.map(r => r.label);
    this.platBarXaxis = { ...this.platBarXaxis, categories: this.platformStepRows.map(r => r.label) };
    this.platBarSeries = [
      { name: 'Completed', data: this.platformStepRows.map(r => r.completed) },
      { name: 'In progress', data: this.platformStepRows.map(r => r.inProgress) },
    ];
  }

  normalizeStatus(status: string | undefined): string { return normalizeSubChallengeStatus(status); }

  calculateChallengeDisplayStatus(challenge: any, challengeIndex: number): string {
    return challengeDisplayStatus(challenge, this.workshopData?.challenges?.[challengeIndex]);
  }

  async exportParticipantsToCSV() {
    if (!this.can('export')) return;
    if (this.progressPending()) return;   // would export everyone as "Not Started", 0%
    const confirmDownload = window.confirm("Are you sure you want to export participants as CSV?");
    if (!confirmDownload) return;
    await this.newUserDataReady;   // new users are named from new_user_data
    if (this.destroyed) return;
    const csvData = this.prepareCSVData();
    const csvContent = this.createCSVContent(csvData);
    this.downloadCSV(
      csvContent,
      `workshop-participants-${this.workshopData?.detailpage?.title || 'workshop'}-${new Date().toISOString().split('T')[0]}.csv`
    );
  }

  private prepareCSVData(): any[] {
    const csvData: any[] = [];
    const workshopTitle = this.workshopData?.detailpage?.title || 'Unknown Workshop';
    this.enrolledParticipants.forEach(enrolledParticipant => {
      const participantProgress = this.participantProgressList.find(p => p.profileid === enrolledParticipant.profileid);
      // `?.`: a person with no profile in the map (a moved person without participant metadata) used to throw here.
      const participantName = this.mapProfile[enrolledParticipant.profileid]?.['name']
        || this.mapProfileNew[enrolledParticipant.profileid]?.['name'] || 'Unknown';
      let currentChallengeName = 'Not Started';
      let currentChallengeType = '';
      let challengeNumber = '';
      if (participantProgress) {
        const currentChallenge = this.workshopData?.challenges?.[participantProgress.currentChallengeIndex];
        if (currentChallenge) {
          if (currentChallenge.type === 'challenge' && currentChallenge.challenges?.[participantProgress.currentSubChallengeIndex]) {
            const subChallenge = currentChallenge.challenges[participantProgress.currentSubChallengeIndex];
            currentChallengeName = subChallenge.name;
            currentChallengeType = subChallenge.type;
            challengeNumber = `${participantProgress.currentChallengeIndex + 1}.${participantProgress.currentSubChallengeIndex + 1}`;
          } else if (currentChallenge.type === 'zoomcall') {
            currentChallengeName = `${currentChallenge.heading}: ${currentChallenge.subheading}`;
            currentChallengeType = 'zoomcall';
            challengeNumber = `${participantProgress.currentChallengeIndex + 1}`;
          }
        }
      }
      const enrollmentDate = enrolledParticipant.enrollmentdate ? this.formatDate(enrolledParticipant.enrollmentdate) : 'N/A';
      const workshopStartedDate = enrolledParticipant.workshopStartedAt ? this.formatDate(enrolledParticipant.workshopStartedAt) : 'Not Started';
      const overallStatus = overallProgressLabel(participantProgress?.progressPercentage);
      csvData.push({
        'Participant Name': participantName, 'Workshop Title': workshopTitle,
        'Enrollment Status': enrolledParticipant.status, 'Overall Progress Status': overallStatus,
        'Enrollment Date': enrollmentDate, 'Workshop Started Date': workshopStartedDate,
        'Challenge Number': challengeNumber, 'Current Challenge': currentChallengeName,
        'Current Challenge Type': currentChallengeType,
        'Completed Challenges': participantProgress ? participantProgress.completedChallenges : 0,
        'Total Challenges': participantProgress ? participantProgress.totalChallenges : 0,
        'Progress Percentage': participantProgress ? Math.round(participantProgress.progressPercentage) + '%' : '0%',
        'Workshop Start Date': this.workshopStartDateFormatted, 'Workshop End Date': this.workshopEndDateFormatted
      });
    });
    return csvData;
  }

  private createCSVContent(data: any[]): string { return createCsvContent(data); }

  private downloadCSV(csvContent: string, filename: string) {
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', filename);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  hasAssignmentData(displayChallenge: any): boolean {
    return displayChallenge.subChallenges.some((subChallenge: any) =>
      subChallenge.canViewAssignmentForm ||
      subChallenge.canViewAssignmentQuestion ||
      subChallenge.canViewAssignmentQuestionText ||
      subChallenge.hasOldResults
    );
  }

  hasAnyAssignmentData(): boolean {
    return this.displayChallenges.some(challenge => this.hasAssignmentData(challenge));
  }

  prepareAssignmentsList() {
    if (!this.participantProgressList || this.participantProgressList.length === 0) {
      this.assignmentsList = []; return;
    }
    const assignmentsMap = new Map<string, any>();
    this.participantProgressList.forEach(participant => {
      if (!participant.challenges || !Array.isArray(participant.challenges)) return;
      participant.challenges.forEach((challenge: any, challengeIndex: number) => {
        if (!challenge.challenges || !Array.isArray(challenge.challenges)) return;
        challenge.challenges.forEach((subChallenge: any, subChallengeIndex: number) => {
          if (subChallenge.type === 'assignment' &&
            (subChallenge.status === 'completed' || subChallenge.status === 'inreview' || subChallenge.status === 'rework')) {
            const assignmentKey = `${challengeIndex}-${subChallengeIndex}`;
            if (!assignmentsMap.has(assignmentKey)) {
              assignmentsMap.set(assignmentKey, {
                challengeIndex, subChallengeIndex,
                challengeName: `${challenge.heading || 'Challenge'}: ${challenge.subheading || ''}`,
                assignmentName: subChallenge.name || 'Untitled Assignment',
                assignmentType: subChallenge.assignmenttype || 'Unknown',
                description: subChallenge.description || '', participants: []
              });
            }
            assignmentsMap.get(assignmentKey)!.participants.push({
              profileid: participant.profileid,
              name: this.mapProfile[participant.profileid]?.['name'] || 'Unknown',
              status: subChallenge.status,
              completedDate: subChallenge.completed ? this.formatDate(subChallenge.completed) : null,
              assignmentType: subChallenge.assignmenttype,
              hasResult: !!(subChallenge.result || subChallenge.assignmentresult),
              result: subChallenge.result, assignmentresult: subChallenge.assignmentresult,
              reviewid: subChallenge.reviewid, contentref: subChallenge.contentref,
              uploadtype: subChallenge.uploadtype, submissionformat: subChallenge.submissionformat,
              oldResults: subChallenge.oldresult || [], completionNotes: subChallenge.completionNotes || [],
              enrolledParticipant: this.enrolledParticipants.find(ep => ep.profileid === participant.profileid)
            });
          }
        });
      });
    });
    this.assignmentsList = Array.from(assignmentsMap.values());
  }

  viewParticipantAssignment(assignment: any, participant: any) {
    const challengeIndex = assignment.challengeIndex;
    const subChallengeIndex = assignment.subChallengeIndex;
    if (participant.assignmentType === 'form') {
      const formData = {
        formid: participant.contentref.id, docid: participant.result.id,
        profileid: participant.profileid,
        workshopref: participant.enrolledParticipant.participantworkshopref.path,
        challengeIndex, subChallengeIndex, reviewid: participant.reviewid, readonly: true
      };
      if (participant.status === 'completed' && participant.completionNotes.length > 0) {
        formData['isCompletedAssignment'] = true;
        formData['completionNotes'] = JSON.stringify(participant.completionNotes);
      }
      this.onFormPreview(formData);
    } else if (participant.assignmentType === 'question' && participant.submissionformat === 'upload') {
      this.openAssignmentDialog({
        profileid: participant.profileid,
        workshopref: participant.enrolledParticipant.participantworkshopref.path,
        challengeIndex, subChallengeIndex,
        assignmentresult: participant.assignmentresult, uploadtype: participant.uploadtype,
        status: participant.status, assignmenttype: 'question', type: 'assignment',
        name: assignment.assignmentName, description: assignment.description
      });
    } else {
      return null;
    }
  }

  async exportParticipants() {
    if (!this.can('export')) return;
    if (!this.filteredParticipants || this.filteredParticipants.length === 0) {
      alert("No participants selected to export."); return;
    }
    const confirmDownload = window.confirm("Are you sure you want to export participants as CSV?");
    if (!confirmDownload) return;
    // New users' names and contact details come from new_user_data; an open panel's entries are filled in when it lands.
    await this.newUserDataReady;
    if (this.destroyed) return;
    // Total Enrolled also exports each person's enrollment date and time, then their tag names
    // (operator 2026-11-12), last so the existing columns keep their positions. First enrolled doc per
    // person, as buildParticipantEntry reads it.
    const withEnrolledOn = this.selectedStatusInfo?.status === 'totalEnrolled';
    let enrolledDoc = new Map<string, any>();
    let tagNames = new Map<string, string>();
    if (withEnrolledOn) {
      enrolledDoc = this.firstEnrolledDocs();
      const tagIds = this.filteredParticipants.flatMap((p: any) => enrolledDoc.get(p?.profileid)?.tags || []);
      tagNames = await this.loadTagNames(tagIds);
    }
    const csvData = this.filteredParticipants.map((p: any) => {
      // Some panels attach only participant metadata; a new user who lives only in new_user_data had
      // none and the export threw on `.email` (operator 2026-10-20). Fall back to either directory.
      const m = p?.['metadata'] || this.mapProfile?.[p?.profileid] || this.mapProfileNew?.[p?.profileid] || {};
      const row: any = {
        'Participant Name': (p.name && p.name !== 'Unknown') ? p.name : (m['name'] || p.name || 'N/A'),
        'Email': m['email'] || '',
        'Phone': m['phonenumber'] || '',
        'Active Journey': this.JourneyMap[m['activejourney']] || '',
        'Last Journey': this.JourneyMap[m['lastcompletedjourney']] || '',
        'Subscription End': this.formatDate(m['subscriptionend']) || '',
      };
      if (withEnrolledOn) {
        const e = enrolledDoc.get(p?.profileid);
        row['Enrollment Date'] = this.formatDateTime(e?.enrollmentdate) || '';
        row['Tags'] = this.tagNamesOf(e, tagNames).join(', ');
      }
      return row;
    });
    const csvContent = this.createCSVContent(csvData);
    const fileName = `workshop-participants-${this.workshopData?.detailpage?.title || 'workshop'}-${new Date().toISOString().split('T')[0]}.csv`;
    this.downloadCSV(csvContent, fileName);
  }

  // async manualenroll() {
  //   const { EnrollComponent } = await import('./enroll/enroll.component');
  //   const dialogRef = this.dialog.open(EnrollComponent, {
  //     width: '400px',
  //     data: { workshopId: this.workshopId, profiledata: this.mapProfile }
  //   });
  //   dialogRef.afterClosed().subscribe(result => { });
  // }
  /**
   * Enroll (operator 2026-12-01). One dialog at a time: a second click while the chunk loads or the dialog is open
   * does nothing (two dialogs could each enroll the same person). The dialog lists existing participants from the
   * shared participant directory plus the new users this dashboard has already read; it never waits for new_user_data
   * — those arrive in the open dialog when the read settles.
   */
  private enrollDialogOpen = false;
  private enrollChunk: Promise<typeof import('./enroll/enroll.component')> | null = null;

  private loadEnrollChunk(): Promise<typeof import('./enroll/enroll.component')> {
    if (!this.enrollChunk) {
      this.enrollChunk = import('./enroll/enroll.component').catch(err => { this.enrollChunk = null; throw err; });
    }
    return this.enrollChunk;
  }

  /** Hover / focus on Enroll: fetch the dialog's code and start the directory read, so the click opens on data. */
  warmEnroll(): void {
    if (!this.canEnroll) return;
    this.loadEnrollChunk().catch(() => { });
    this.accessService.getParticipantDirectory().catch(() => { });
  }

  async manualenroll() {
    if (!this.canEnroll || this.enrollDialogOpen || !this.workshopId) return;
    this.enrollDialogOpen = true;
    try {
      const { EnrollComponent } = await this.loadEnrollChunk();
      const newUsers = this.newUserDataReady.then(() => this.newUserDataState === 'ready' ? this.newUserOverlay() : null);
      const dialogRef = this.dialog.open(EnrollComponent, {
        width: '620px', maxWidth: '94vw', maxHeight: '90vh',
        panelClass: 'enr-panel', ariaLabelledBy: 'enr-heading', restoreFocus: true,
        data: { workshopId: this.workshopId, workshopTitle: this.workshopData?.detailpage?.title || '', newUsers },
      });
      dialogRef.afterClosed().subscribe(result => {
        this.enrollDialogOpen = false;
        if (!result) return;
        const parts: string[] = [];
        if (result.enrolled) parts.push(`${result.enrolled} ${result.enrolled === 1 ? 'person' : 'people'} enrolled.`);
        if (result.skipped) parts.push(`${result.skipped} ${result.skipped === 1 ? 'was' : 'were'} already enrolled, so skipped.`);
        if (parts.length) this.snackbarService.show(parts.join(' '), 'Close', 4000);
      });
    } catch (err) {
      console.error('Could not open the Enroll dialog:', err);
      this.enrollDialogOpen = false;
      this.snackbarService.show('Could not open Enroll. Check the connection and try again.', 'Close', 4000);
    }
  }

  // ───────── Zoom attendance (operator 2026-12-15) ─────────
  // An expanded zoom call in the Challenge Progress Overview offers an attendance sheet upload (zoom-attendance-dialog).
  // Saved per zoom call in workshopsettings/{workshopId}.zoomattendance.<challengeid>.
  // Who (operator 2026-12-15): EVERYONE who can open the dashboard sees who attended; only the shared clear list
  // (static meta data/Workshop Admin.clearworkshop — the people with the Clear button) uploads, replaces and deletes.

  /** Saved attendance by zoom call key. 'loading' until the settings doc has been read once. */
  zoomAttendance: Record<string, SavedAttendance> = {};
  zoomAttendanceState: 'loading' | 'ready' | 'failed' = 'loading';
  private zoomDialogOpen = false;

  /** This workshop's saved zoom attendance, from its settings doc. Read once, and again whenever the dialog closes. */
  async loadZoomAttendance(): Promise<void> {
    if (!this.workshopId) return;
    try {
      const snap = await getDoc(doc(this.firestoreDefault, 'workshopsettings', this.workshopId));
      this.zoomAttendance = readZoomAttendance(snap.exists() ? snap.data() : null);
      this.zoomAttendanceState = 'ready';
    } catch (err) {
      console.warn('Could not read the zoom attendance for this workshop:', err);
      this.zoomAttendanceState = 'failed';
    }
    this.cdr.markForCheck();
  }

  /** The key zoom call i's attendance is saved under (its challengeid), or null. */
  zoomCallKeyAt(i: number): string | null {
    return zoomCallKey(this.workshopData?.challenges?.[i]);
  }

  zoomAttendanceAt(i: number): SavedAttendance | null {
    const key = this.zoomCallKeyAt(i);
    return key ? this.zoomAttendance[key] || null : null;
  }

  /** Every name and email the sheet is matched against is in: the enrolled people's metadata and new_user_data. */
  get zoomPeopleReady(): boolean {
    return this.newUserDataState === 'ready' && this.enrolledDelivered && !!this.participantMetaDocdata;
  }

  /** Upload, replace and delete a zoom call's attendance: only the shared clear list (operator 2026-12-15). */
  get canManageZoomAttendance(): boolean { return this.access.inClearList(); }

  /**
   * A saved upload can always be viewed; a new one needs the clear list, the call's key, the saved state read, and every
   * person in.
   * Not disabled while its own dialog is open (openZoomAttendance refuses a second one): the dialog hands focus back to
   * this button when it closes, and a disabled button cannot take it.
   */
  zoomAttendanceDisabled(i: number): boolean {
    if (this.zoomAttendanceAt(i)) return false;
    if (!this.canManageZoomAttendance) return true;
    return !this.zoomCallKeyAt(i) || this.zoomAttendanceState !== 'ready' || !this.zoomPeopleReady;
  }

  /**
   * "N attended" → the side panel with the people who attended this zoom call, like a status chip's list (operator
   * 2026-12-15). Open to everyone who sees the count; waits for the people's names, as the upload does.
   */
  onZoomAttendedClick(i: number): void {
    const saved = this.zoomAttendanceAt(i);
    if (!saved || !this.zoomPeopleReady) return;
    this.showParticipantList([...new Set(saved.profileids)], {
      status: 'zoomAttended', challengeIndex: i, subChallengeIndex: -1,
      challengeName: this.challengeStatistics[i]?.challengeName || 'Zoom call',
      subChallengeName: 'Zoom attendance', count: saved.profileids.length,
    });
  }

  /** The button: everyone once something is saved; before that, only the people who can upload. */
  zoomAttendanceButtonShown(i: number): boolean {
    return !!this.zoomAttendanceAt(i) || this.canManageZoomAttendance;
  }

  /** The line next to the button while nothing is saved. */
  zoomAttendanceNote(i: number): string {
    if (this.zoomAttendanceState === 'loading') return 'Checking for an upload…';
    if (this.zoomAttendanceState === 'failed') return 'Could not check for an upload. Reload to try again.';
    if (!this.canManageZoomAttendance) return 'Not uploaded yet';
    if (!this.zoomCallKeyAt(i)) return "Save this workshop's Challenges once, then upload.";
    if (this.newUserDataState === 'failed' || (this.metaFirstDone && !this.participantMetaDocdata)) {
      return 'People could not be loaded. Reload to upload.';
    }
    if (!this.zoomPeopleReady) return 'Loading people…';
    return 'Not uploaded yet';
  }

  async openZoomAttendance(i: number): Promise<void> {
    const key = this.zoomCallKeyAt(i);
    if (!key || !this.workshopId || this.zoomDialogOpen || this.zoomAttendanceDisabled(i)) return;
    const saved = this.zoomAttendanceAt(i);
    if (!saved && !this.canManageZoomAttendance) return;
    this.zoomDialogOpen = true;
    try {
      const { ZoomAttendanceDialogComponent } = await import('./zoom-attendance-dialog/zoom-attendance-dialog.component');
      const challenge = this.workshopData?.challenges?.[i];
      // Every enrolment row of this workshop (Started, Not started, …): the same people as All Enrolled.
      const people = this.newUserDataReady.then(() => this.newUserDataState === 'ready'
        ? attendancePeople(this.enrolledParticipants.map(p => p.profileid), this.mapProfile, this.mapProfileNew)
        : null);
      const data: ZoomAttendanceDialogData = {
        workshopId: this.workshopId,
        callKey: key,
        callTitle: [challenge?.heading, challenge?.subheading].filter(Boolean).join(': ') || 'Zoom call',
        people,
        saved,
        canManage: this.canManageZoomAttendance,
        uploadedBy: this.loggedinProfile || null,
        personOf: id => {
          const m = this.mapProfile[id] || this.mapProfileNew[id] || {};
          return { name: m['name'] || '', email: m['email'] || '' };
        },
      };
      const dialogRef = this.dialog.open<InstanceType<typeof ZoomAttendanceDialogComponent>, ZoomAttendanceDialogData, ZoomAttendanceDialogResult>(ZoomAttendanceDialogComponent, {
        width: '760px', maxWidth: '94vw', maxHeight: '90vh',
        panelClass: 'zat-panel', ariaLabelledBy: 'zat-heading', restoreFocus: true, data,
      });
      dialogRef.afterClosed().subscribe(result => {
        this.zoomDialogOpen = false;
        if (result) {
          if (result.entry) {
            this.zoomAttendance = { ...this.zoomAttendance, [key]: result.entry };
          } else {
            const { [key]: _gone, ...rest } = this.zoomAttendance;
            this.zoomAttendance = rest;
          }
          // Only for this admin's own upload or delete — not when someone else's got there first.
          if (result.savedNow && result.entry) {
            const n = result.entry.profileids.length;
            this.snackbarService.show(`${n} ${n === 1 ? 'person' : 'people'} saved as attended.`, 'Close', 4000);
          } else if (result.deleted && !result.entry) {
            this.snackbarService.show('Zoom attendance deleted.', 'Close', 4000);
          }
        }
        // Also picks up an upload the dialog was closed on without its result (Esc, backdrop).
        void this.loadZoomAttendance();
      });
    } catch (err) {
      console.error('Could not open Zoom attendance:', err);
      this.zoomDialogOpen = false;
      this.snackbarService.show('Could not open Zoom attendance. Check the connection and try again.', 'Close', 4000);
    }
  }

  loadChallengeForms(): void {
    if (!this.participantProgressList || this.participantProgressList.length === 0) {
      this.challengeForms = []; return;
    }
    const formsMap = new Map<string, any>();
    this.participantProgressList.forEach(participant => {
      if (!participant.challenges || !Array.isArray(participant.challenges)) return;
      participant.challenges.forEach((challenge: any, challengeIdx: number) => {
        if (!challenge.challenges || !Array.isArray(challenge.challenges)) return;
        challenge.challenges.forEach((subchallenge: any, subIdx: number) => {
          if (subchallenge.type === 'form' && subchallenge.status === 'completed') {
            const formKey = `${challengeIdx}-${subIdx}`;
            if (!formsMap.has(formKey)) {
              formsMap.set(formKey, {
                title: subchallenge.name || subchallenge.title || 'Untitled Form',
                formlink: subchallenge.formlink || null,
                challengeTitle: challenge.heading || challenge.title || 'Challenge',
                subChallengeIndex: subIdx, challengeIndex: challengeIdx, participants: []
              });
            }
            formsMap.get(formKey)!.participants.push({
              name: this.mapProfile[participant.profileid]?.['name'] || 'Unknown',
              profileid: participant.profileid,
              profilePictureUrl: this.mapProfile[participant.profileid]?.['profilepic'] || null,
              status: subchallenge.status, submittedDate: subchallenge.completed || null,
              formSubmitted: subchallenge.status === 'completed'
            });
          }
        });
      });
    });
    this.challengeForms = Array.from(formsMap.values());
  }

  openChallengeFormReview(form: any, participant: any): void {
    if (!this.can('allforms')) return;
    const enrolledParticipant = this.enrolledParticipants.find(ep => ep.profileid === participant.profileid);
    if (!enrolledParticipant) { console.error('Enrolled participant not found'); return; }
    const participantProgress = this.participantProgressList.find(p => p.profileid === participant.profileid);
    const challenge = participantProgress?.challenges?.[form.challengeIndex];
    const subChallenge = challenge?.challenges?.[form.subChallengeIndex];
    if (!subChallenge || !subChallenge.result) { alert('This participant has not submitted the form yet.'); return; }
    const formData = {
      formid: subChallenge.contentref.id, docid: subChallenge.result.id,
      profileid: participant.profileid,
      workshopref: enrolledParticipant.participantworkshopref.path,
      challengeIndex: form.challengeIndex, subChallengeIndex: form.subChallengeIndex,
      reviewid: subChallenge.reviewid, readonly: true
    };
    if (subChallenge.status === 'completed' && subChallenge.completionNotes && subChallenge.completionNotes.length > 0) {
      formData['isCompletedAssignment'] = true;
      formData['completionNotes'] = JSON.stringify(subChallenge.completionNotes);
    }
    this.onFormPreview(formData);
  }
  formatDate(timestamp: any): string { return formatDate(timestamp); }
  formatDateTime(timestamp: any): string { return formatDateTime(timestamp); }
  loadVideoAsks(): void {
    if (!this.participantProgressList || this.participantProgressList.length === 0) {
      this.videoAskList = []; return;
    }
    const vaMap = new Map<string, any>();
    this.participantProgressList.forEach(participant => {
      if (!participant.challenges || !Array.isArray(participant.challenges)) return;
      participant.challenges.forEach((challenge: any, challengeIdx: number) => {
        if (!challenge.challenges || !Array.isArray(challenge.challenges)) return;
        challenge.challenges.forEach((subchallenge: any, subIdx: number) => {
          if (subchallenge.type === 'videoask' && subchallenge.status === 'completed' && subchallenge.result) {
            const vaKey = `${challengeIdx}-${subIdx}`;
            if (!vaMap.has(vaKey)) {
              vaMap.set(vaKey, {
                title: subchallenge.name || subchallenge.title || 'Untitled VideoAsk',
                challengeTitle: challenge.heading || challenge.title || 'Challenge',
                subChallengeIndex: subIdx, challengeIndex: challengeIdx,
                participants: []
              });
            }
            vaMap.get(vaKey)!.participants.push({
              name: this.mapProfile[participant.profileid]?.['name'] || 'Unknown',
              profileid: participant.profileid,
              submittedDate: subchallenge.completed || null,
              vaPlaying: false, vaLoading: false, vaUrl: null
            });
          }
        });
      });
    });
    this.videoAskList = Array.from(vaMap.values());
  }

  /**
   * Plays the participant's VideoAsk inline, replacing that participant's own
   * card with the player (never forces full screen — that stays behind the
   * player's native control).
   */
  async playVideoAsk(va: any, participant: any): Promise<void> {
    if (!this.can('allvideoask')) return;
    if (participant.vaLoading || participant.vaPlaying) return;
    participant.vaLoading = true;
    try {
      const participantProgress = this.participantProgressList.find(p => p.profileid === participant.profileid);
      const subChallenge = participantProgress?.challenges?.[va.challengeIndex]?.challenges?.[va.subChallengeIndex];
      const resultRef = subChallenge?.result;
      if (!resultRef) { alert('VideoAsk result not found for this participant.'); return; }
      const docSnap = await getDoc(resultRef);
      if (!docSnap.exists()) { alert('VideoAsk data not found.'); return; }
      // Signed-URL migration (M-5): play only the Publitio 480p file, never fileurl.
      const videoUrl = videoAskHlsUrl(docSnap.data());
      if (!videoUrl) { alert('VideoAsk video not converted yet.'); return; }
      participant.vaUrl = videoUrl;
      participant.vaPlaying = true;
    } catch (error) {
      console.error('Error loading VideoAsk video:', error);
      alert('Failed to load the video. Please try again.');
    } finally {
      participant.vaLoading = false;
    }
  }

  stopVideoAsk(participant: any): void {
    participant.vaPlaying = false;
    participant.vaUrl = null;
  }

  /**
   * Exports every form's submissions to one Excel workbook — a sheet per form,
   * rows of Name | Question | Answer. The submission docs in formsByClient carry
   * both fieldname and value, so no template fetch is needed, and every doc is
   * fetched in parallel (the old serial per-participant awaits made this crawl).
   */
  async exportFormsToExcel(): Promise<void> {
    if (!this.canExportForms) return;
    if (this.isExportingForms) return;
    if (!this.challengeForms || this.challengeForms.length === 0) {
      alert('No forms to export.'); return;
    }
    if (!window.confirm('Export all form submissions as an Excel file?')) return;

    this.isExportingForms = true;
    try {
      // New users are named from new_user_data (see the name lookup below).
      await this.newUserDataReady;
      const formatAnswer = (raw: any): string =>
        raw === null || raw === undefined ? ''
          : Array.isArray(raw) ? raw.map(v => typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v)).join(', ')
          : typeof raw === 'object' ? JSON.stringify(raw)
          : String(raw);

      // All submission docs of all forms are fetched concurrently.
      const formResults = await Promise.all(this.challengeForms.map(async (form: any) => {
        const entries = (form.participants as any[])
          .map(participant => {
            const subChallenge = this.participantProgressList
              .find(p => p.profileid === participant.profileid)
              ?.challenges?.[form.challengeIndex]?.challenges?.[form.subChallengeIndex];
            // The current profile map, not the name the list was built with: the list may predate new_user_data.
            return subChallenge?.result?.id
              ? { name: this.mapProfile[participant.profileid]?.['name'] || participant.name, docid: subChallenge.result.id }
              : null;
          })
          .filter(Boolean) as { name: string; docid: string }[];
        if (entries.length === 0) return { title: form.title, rows: [] };

        const snaps = await Promise.all(
          entries.map(e => getDoc(doc(this.firestoreForms, 'formsByClient', e.docid)))
        );

        // Header row = Name + the shared question list; one row per participant
        // with their name in column A and answers under each question.
        const questions: string[] = [];
        const submissions: { name: string; byQuestion: Map<string, string>; ordered: string[] }[] = [];
        snaps.forEach((snap, i) => {
          if (!snap.exists()) return;
          const byQuestion = new Map<string, string>();
          const ordered: string[] = [];
          ((snap.data() as any)['formarray'] || []).forEach((field: any) => {
            if (['label', 'video', 'audio'].includes(field.type)) return;
            const question = field.fieldname || '';
            const answer = formatAnswer(field.value);
            if (question && questions.indexOf(question) === -1 && submissions.length === 0) questions.push(question);
            byQuestion.set(question, answer);
            ordered.push(answer);
          });
          submissions.push({ name: entries[i].name, byQuestion, ordered });
        });
        if (submissions.length === 0 || questions.length === 0) return { title: form.title, aoa: [] as string[][] };

        const aoa: string[][] = [['Name', ...questions]];
        submissions.forEach(s => {
          aoa.push([
            s.name,
            ...questions.map((question, qi) => s.byQuestion.get(question) ?? s.ordered[qi] ?? '')
          ]);
        });
        return { title: form.title, aoa };
      }));

      const wb = XLSX.utils.book_new();
      const usedNames = new Set<string>();
      let sheetsAdded = 0;
      for (const result of formResults) {
        if (result.aoa.length === 0) continue;
        const ws = XLSX.utils.aoa_to_sheet(result.aoa);
        ws['!cols'] = [{ wch: 25 }, ...result.aoa[0].slice(1).map(() => ({ wch: 40 }))];
        const sheetName = (result.title || 'Form').replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 28) || 'Form';
        let unique = sheetName;
        let suffix = 2;
        while (usedNames.has(unique)) unique = `${sheetName} ${suffix++}`.slice(0, 31);
        usedNames.add(unique);
        XLSX.utils.book_append_sheet(wb, ws, unique);
        sheetsAdded++;
      }

      if (sheetsAdded === 0) {
        alert('No form submissions found to export.'); return;
      }
      const fileName = `workshop-forms-${this.workshopTitle || 'workshop'}-${new Date().toISOString().split('T')[0]}.xlsx`;
      XLSX.writeFile(wb, fileName);
    } catch (error) {
      console.error('Error exporting forms:', error);
      alert('Failed to export forms. Please try again.');
    } finally {
      this.isExportingForms = false;
    }
  }

  /**
   * All Assignments → Excel (operator 2026-11-26), the counterpart of exportFormsToExcel: one sheet per assignment,
   * one row per participant who handed it in (the same people the section lists). Columns: Name, Email, Status,
   * Completed on, Answer (a typed answer), Files (how many were uploaded), Previous submissions, Completion notes.
   * A form-type assignment also gets one column per question, read from its submission like the forms sheet.
   */
  async exportAssignmentsToExcel(): Promise<void> {
    if (!this.canExportAssignments) return;
    if (this.isExportingAssignments) return;
    if (!this.assignmentsList || this.assignmentsList.length === 0) {
      alert('No assignments to export.'); return;
    }
    if (!window.confirm('Export all assignment submissions as an Excel file?')) return;

    this.isExportingAssignments = true;
    try {
      // New users are named from new_user_data, as in the forms sheet.
      await this.newUserDataReady;
      const formatAnswer = (raw: any): string =>
        raw === null || raw === undefined ? ''
          : Array.isArray(raw) ? raw.map(v => typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v)).join(', ')
          : typeof raw === 'object' ? JSON.stringify(raw)
          : String(raw);
      const statusLabel = (st: string): string =>
        st === 'completed' ? 'Completed' : st === 'inreview' ? 'In review' : st === 'rework' ? 'Rework' : (st || '');

      const sheets = await Promise.all(this.assignmentsList.map(async (assignment: any) => {
        const people = (assignment.participants as any[]) || [];
        if (people.length === 0) return { title: assignment.assignmentName, aoa: [] as string[][] };

        // Form-type assignments: read each submission once, in parallel, and collect the questions in order.
        const formAnswers = new Map<string, Map<string, string>>();
        const questions: string[] = [];
        const isForm = people.some(p => p.assignmentType === 'form');
        if (isForm) {
          await Promise.all(people.map(async p => {
            const id = p.assignmentType === 'form' ? p.result?.id : null;
            if (!id) return;
            const snap = await getDoc(doc(this.firestoreForms, 'formsByClient', id));
            if (!snap.exists()) return;
            const answers = new Map<string, string>();
            ((snap.data() as any)['formarray'] || []).forEach((field: any) => {
              if (['label', 'video', 'audio'].includes(field.type)) return;
              const question = field.fieldname || '';
              if (!question) return;
              answers.set(question, formatAnswer(field.value));
            });
            formAnswers.set(p.profileid, answers);
          }));
          // Question order: as they appear, participant by participant in list order.
          people.forEach(p => formAnswers.get(p.profileid)?.forEach((_, q) => { if (!questions.includes(q)) questions.push(q); }));
        }

        const header = ['Name', 'Email', 'Status', 'Completed on', 'Answer', 'Files', 'Previous submissions', 'Completion notes', ...questions];
        const aoa: string[][] = [header];
        people.forEach(p => {
          const typed = p.assignmentType === 'question' && p.submissionformat === 'text' && typeof p.result === 'string' ? p.result : '';
          const files = Array.isArray(p.assignmentresult) ? p.assignmentresult.length : 0;
          const answers = formAnswers.get(p.profileid);
          aoa.push([
            // The current profile map, not the name the list was built with: the list may predate new_user_data.
            this.mapProfile[p.profileid]?.['name'] || p.name || '',
            this.mapProfile[p.profileid]?.['email'] || '',
            statusLabel(p.status),
            p.completedDate || '',
            typed,
            files ? String(files) : '',
            (p.oldResults?.length || 0) ? String(p.oldResults.length) : '',
            (p.completionNotes?.length || 0) ? String(p.completionNotes.length) : '',
            ...questions.map(q => answers?.get(q) ?? ''),
          ]);
        });
        return { title: assignment.assignmentName, aoa };
      }));

      const wb = XLSX.utils.book_new();
      const usedNames = new Set<string>();
      let sheetsAdded = 0;
      for (const sheet of sheets) {
        if (sheet.aoa.length <= 1) continue;
        const ws = XLSX.utils.aoa_to_sheet(sheet.aoa);
        ws['!cols'] = sheet.aoa[0].map((_, i) => ({ wch: i === 0 ? 25 : i === 1 ? 30 : i < 4 ? 14 : i === 4 ? 50 : i < 8 ? 12 : 40 }));
        const sheetName = (sheet.title || 'Assignment').replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 28) || 'Assignment';
        let unique = sheetName;
        let suffix = 2;
        while (usedNames.has(unique)) unique = `${sheetName} ${suffix++}`.slice(0, 31);
        usedNames.add(unique);
        XLSX.utils.book_append_sheet(wb, ws, unique);
        sheetsAdded++;
      }

      if (sheetsAdded === 0) {
        alert('No assignment submissions found to export.'); return;
      }
      const fileName = `workshop-assignments-${this.workshopTitle || 'workshop'}-${new Date().toISOString().split('T')[0]}.xlsx`;
      XLSX.writeFile(wb, fileName);
    } catch (error) {
      console.error('Error exporting assignments:', error);
      alert('Failed to export assignments. Please try again.');
    } finally {
      this.isExportingAssignments = false;
    }
  }
}
