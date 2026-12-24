import { ChangeDetectorRef, Component, HostListener, ViewChild, TemplateRef, OnInit, OnDestroy, runInInjectionContext, Injector, NgZone } from '@angular/core'; // getFireStore
import { lightAppointments, lightEnrolments, lightParticipants } from './participant-light-read';
import { videoAskHlsUrl } from '../../shared/videoask-hls-url';
import { FormBuilder, FormControl, FormGroup, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { CommonModule, DatePipe } from '@angular/common';
import { MatTabsModule } from '@angular/material/tabs';
import { Firestore, collection, collectionData, query, where, updateDoc, doc, getDocs, orderBy, Timestamp, getDoc, serverTimestamp, arrayUnion, writeBatch, getFirestore, documentId, setDoc } from '@angular/fire/firestore';
import { getAuth } from '@angular/fire/auth';
import { Observable, Subscription, combineLatest, firstValueFrom } from 'rxjs';
import { OnboardingRemarkComponent } from '../onboarding-remark/onboarding-remark.component';
import { MatDialogModule } from '@angular/material/dialog';
import { MatDialog } from '@angular/material/dialog';
import { AuthguardService } from '../../authguard.service';
import { ProfilePictureComponent } from '../../ProfilePicture/profile-picture/profile-picture.component';
import { MatIconModule } from '@angular/material/icon';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { MatButtonModule } from '@angular/material/button';
import { MatTooltipModule } from '@angular/material/tooltip';
import { NgxMatSelectSearchModule } from 'ngx-mat-select-search';
import { Router } from '@angular/router';
import * as XLSX from 'xlsx';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatNativeDateModule } from '@angular/material/core';
import { MatInputModule } from '@angular/material/input';
import { limit } from '@angular/fire/firestore';  // add 'limit' to the existing firestore import
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatTableModule } from '@angular/material/table';
import { MatExpansionModule } from '@angular/material/expansion';
// Pure business rules — thresholds, bands, date maths, funnel arithmetic and label rules — live in a
// dependency-free sibling engine so they can be unit-tested without this component's Firestore stack.
// Extracted 2026-09-10; see delivery-dashboard.engine.ts for what moved and why.
import {
    appointmentStatusClass,
    averageDaysBetween,
    avgTimePct,
    classifyCohorts,
    conversionRatePct,
    dateFromField,
    daysDifferenceLabel,
    daysSince,
    escalationLevel,
    filterDisplayText,
    financialLabel,
    isDateInCurrentMonth,
    isDateInNextMonth,
    isDateInRange,
    isPaymentEligible,
    isSubscriptionEnded,
    loadingProgressPct,
    pageNumbers,
    pctOfMax,
    priorityLabel,
    productDotClass,
    productMonogram,
    relativeUpdatedLabel,
    sparkMax,
    stageColorClass,
    stuckIssueType,
    toDateOrNull,
    utilTone,
    velocityWeekLabel,
    waitingDaysSince,
    waitingPeriodFor,
    weekMondayIso,
} from './delivery-dashboard.engine';
import { FormOverlayViewComponent } from '../../Participants Profile Management/form-overlay-view/form-overlay-view.component';
import { ScheduleDialogComponent } from '../schedule-dialog/schedule-dialog.component';
import { SpecialistAppointmentSlotsComponent } from '../specialist-appointment-slot/specialist-appointment-slot.component';

interface TableHeader {
    key: string;
    label: string;
    width?: string;
    type?: 'text' | 'date' | 'currency' | 'number' | 'status' | 'custom' | 'mapped';
    format?: string;
    mapKey?: string;
    mapValue?: string;
    mapData?: { [key: string]: any };
    substringStart?: number;
    substringEnd?: number;
}

interface TabTableConfig {
    headers: TableHeader[];
    dataKey: string;
}

interface CompletionMonth {
    label: string;
    badge: string;
}

interface CompletionSummary {
    totalCompleted: number;
    avgStartToDone: number;
    avgInitToStart: number;
    productsActive: number;
}

interface CompletionTrend {
    type: 'up' | 'down' | 'neutral';
    text: string;
}

interface CompletionProduct {
    name: string;
    subName: string;
    icon: string;
    color: string;
    iconBg: string;
    completed: number;
    bonusCompletions: number;
    purchasedCompletions: number;
    activeSubUsers: number;
    // noSubUsers: number;
    avgInitToStart: number;
    avgStartToDone: number;
    eligiblePct: number;
    trendLabel?: string;
    trendDirection?: 'up' | 'down' | 'neutral';
}

interface SlotOverview {
    totalSlots: number;
    booked: number;
    available: number;
    bookingRate: number;
}

interface SlotByProduct {
    name: string;
    booked: number;
    total: number;
    pct: number;
    color: string;
}

interface SpecialistRow {
    name: string;
    eisId: string;
    role: string;
    appointmentTypeName: string;
    appointmentTypeId: string;
    productId: string;
    productClass: string;
    appointmentsGiven: number;
    booked: number;
    availableSlots: number;
    utilizationPct: number;
    utilizationNote?: string;
    utilizationNoteColor?: string;
}

interface VelocityRow {
    week: string;
    product_id: string;
    completions: number;
}

interface FunnelRow {
    product_id: string;
    stage: 'initiated' | 'awaiting' | 'started' | 'ongoing' | 'completed';
    count: number;
}

interface UtilizationRow {
    specialist_id: string;
    profile_ref: string;
    week: string;
    booked: number;
    available: number;
    utilization: number;
}

@Component({
    selector: 'app-delivery-dashboard-clone2',
    imports: [
        CommonModule,
        FormsModule,
        MatTabsModule,
        ReactiveFormsModule,
        MatDialogModule,
        MatIconModule,
        MatTooltipModule,
        NgxMatSelectSearchModule,
        MatFormFieldModule,
        MatSelectModule,
        MatButtonModule,
        MatDatepickerModule,
        MatNativeDateModule,
        MatInputModule,
        MatSlideToggleModule,
        ProfilePictureComponent,
        FormOverlayViewComponent,
        SpecialistAppointmentSlotsComponent,
        MatTableModule,
        MatExpansionModule
    ],
    providers: [DatePipe],
    templateUrl: './delivery-dashboard-clone2.component.html',
    styleUrl: './delivery-dashboard-clone2.component.css'
})


export class DeliveryDashboardClone2Component {
    @ViewChild('tabGroup') tabGroup: any;
    @ViewChild('formOverlay') formOverlay: FormOverlayViewComponent;

    filterForm: FormGroup;
    firestoreForms = getFirestore('firestore-forms');

    // Outer mat-tab-group selectedIndex (Overview=0, Analytics=1, Participants=2)
    outerTabIndex: number = 0;
    private uniqueTicketId = 0;

    // Stages chip loading state (5-8s data fetch needs visible feedback)
    stagesLoading: boolean = false;

    // Only super role can book appointment
    superRole: boolean = false;

    // Boolean declarations
    isLoading = true;
    subscriptions: any = {};
    Math = Math;
    isFilterButtonClick = false;

    activeFilter: 'none' | 'readyForInitiation' | 'clearedMoreThan7Days' | 'clearedMoreThan30Days' | 'initiatedToday' | 'welcomeCall' | 'clarityCall' | 'diagnostics' | 'implementation' | 'midReviewDiagnostics' | 'implementationPhase2' | 'finalReview' | 'completed' | 'needsValidation' | 'todayActivity' | 'last7DaysActivity' | 'last30DaysActivity' | 'thisMonthActivity' = 'none';
    selectedProduct: string = 'All Products Overview';
    selectedMonth: Date = new Date();
    displayMonth: string = '';

    //Array declarations
    journeyList = [];
    productList: any[] = [];
    coachesList = [];

    searchText: string = '';
    filteredData: any[] = [];
    fileredStatsData: any[] = [];
    rawProductData = [];

    hideTimeout: any;
    popupData: any = null;

    // Pagination properties
    currentPage = 1;
    itemsPerPage = 10;
    totalPages = 1;
    itemsPerPageOptions = [5, 10, 20, 50, 100];
    currentTabIndex: number = 0;
    paginatedData: any[] = [];

    currentDate = new Date();
    startDate;
    endDate;
    monthyear;

    groupedByProduct = {};
    selectedProductId: string | null = null;
    groupedAll: { [key: string]: any[] } = {};
    groupedFiltered: { [key: string]: any[] } = {};
    /** Eligible + (no status OR initiated) — the Stages board's Total Eligible source. */
    groupedStagePool: { [key: string]: any[] } = {};
    groupedThisMonth: { [key: string]: any[] } = {};
    groupedNextMonth: { [key: string]: any[] } = {};
    modalType: 'all' | 'filtered' | 'thismonth' | 'nextmonth' | 'bonus' | 'addons' | 'purchased' | 'noteligible' | 'nonactive' = 'all';
    stageModalType: string = '';
    groupedScheduled: any = {};
    groupedAwaiting: { [key: string]: any[] } = {};
    groupedByProfileAll: { [profileId: string]: any[] } = {};
    groupedByStageProfileAll: any = {};
    groupedByProfileFiltered: { [profileId: string]: any[] } = {};
    bonusPackageIds: Set<{ id: string; package: string }> = new Set();
    addonsPackageIds: Set<{ id: string; package: string }> = new Set();
    groupedBonus: { [key: string]: any[] } = {};
    groupedAddons: { [key: string]: any[] } = {};
    groupedPurchased: { [key: string]: any[] } = {};
    groupedNotEligible: { [key: string]: any[] } = {};
    /** Not started, but another product is running (operator 2026-12-22: its own "Parallel product" column under Ongoing). */
    groupedParallel: { [key: string]: any[] } = {};
    groupedNonActive: { [key: string]: any[] } = {};
    avgInitToStart: { [key: string]: number } = {};
    avgStartToComplete: { [key: string]: number } = {};
    avgModalOpen = false;
    avgModalProductId: string | null = null;
    avgModalType: 'initToStart' | 'startToComplete' = 'initToStart';
    avgModalDetails: any[] = [];
    // Declarations
    funnelData: { [productId: string]: { awaiting: any[], initiated: any[], initiatedNow?: any[], started: any[], ongoing: any[], completed: any[] } } = {};
    funnelModalOpen = false;
    funnelModalProductId: string | null = null;
    funnelModalType: string = '';
    funnelModalProfiles: { [profileId: string]: any[] } = {};
    notEligible: any = [];
    stageModalOpen = false;

    // weekly report declarations
    weeklyReportCardId = '';
    weeklyReportRows: any[] = [];
    weeklyReportLoading = false;

    weeklyReportParticipants: any[] = [];
    weeklyStatusFilter = 'all';
    weeklyInitiatedRange = new FormGroup({
        start: new FormControl<Date | null>(null),
        end: new FormControl<Date | null>(null),
    });
    weeklyAppointmentRange = new FormGroup({
        start: new FormControl<Date | null>(null),
        end: new FormControl<Date | null>(null),
    });
    weeklyColumns = [
        { key: 'sno', label: 'S.NO', perParticipant: true },
        { key: 'name', label: 'PARTICIPANT NAME', perParticipant: true },
        { key: 'diagnosticsSpecialist', label: 'DIAGNOSTICS SPECIALIST', perParticipant: true },
        { key: 'implementationSpecialist', label: 'IMPLEMENTATION SPECIALIST', perParticipant: true },
        { key: 'initiatedLabel', label: 'INITIATION DATE', perParticipant: true },
        { key: 'appointmentDate', label: 'APPOINTMENT DATE & TIME', perParticipant: false },
        { key: 'ongoingDays', label: 'ONGOING DAYS', perParticipant: false },
        { key: 'stage', label: 'STAGE', perParticipant: false },
        { key: 'status', label: 'STATUS', perParticipant: false },
    ];
    weeklyColumnKeys = this.weeklyColumns.map(col => col.key);
    private readonly weeklyStatusLabels: { [key: string]: string } = { booked: 'Booked', completed: 'Completed', cancelled: 'Cancelled' };
    private eisRoleTypeMap: { [roleId: string]: 'diagnostics' | 'implementation' } = {};

    // Hidden products (by name)
    hiddenProductNames: Set<string> = new Set([
        'CTD Review',
        'CTD Live Event',
        'SMP Live',
        'SMP Master Class',
        'CTD Master Class',
        'B!G Accelerator March 2025',
        'CPM Modules',
        'Post uP! Review',
        'High Performance Delivered',
        'HPC Implementation',
        'Pattern Interrupt Diagnostics And Implementation',
        'A&H Vitality Booster',
        'Complimentary Review',
        'Covid Support',
        'Test-Glimpse',
        'Breakthrough Extreme Diagnostics & Implementation',
        'Evolution Prep',
        'A&H Custom Motherhood Excellence Solution for Wife',
        'Test new'
    ]);

    // Specialist section collapsed-by-default UX state (Option A redesign)
    specialistCollapsed = true;

    // Merged product groups: display name -> product names
    mergedGroups: { [groupName: string]: string[] } = {
        'CTD Diagnostics & Implementation': [
            'CTD Diagnostics (Appointment)',
            'CTD Diagnostics & Implementation (Appointment)',
            'CTD Platinum',
            'CTD Diagnostics And Implementation'
        ],
        'EI Custom Solutions': [
            'EI Solution',
            'EI Custom Solutions',
            'EI Solution for Wife',
            'EI Solution for Husband',
            'EI for Entrepreneurs',
            'EI for Academy Growth',
        ],
        'Critical Support Diagnostics and Implementation': [
            'Critical Support Diagnostics And Implementation',
            'Critical Support Implementation',
        ],
        'SMP Diagnostics & Implementation': [
            'SMP Diagnostics & Implementation',
            'SMP Diagnostic & Implementation (Appointment)',
        ]
    };

    stageTabFilter: { [key: string]: 'all' | 'scheduled' | 'waiting' } = {};

    showHiddenProducts = false;

    // Resolved: group name -> product IDs
    mergedGroupIds: { [groupName: string]: Set<string> } = {};
    productIdToGroup: { [productId: string]: string } = {};
    hiddenProductIds: Set<string> = new Set();

    // Date filter — default to Last 30 days per sanity-check feedback
    // (this-month was masking pipeline counts when run early in a calendar month)
    selectedTimeFilter: string = '30days';
    dateRangeStart: Date | null = (() => {
        const n = new Date();
        const today = new Date(n.getFullYear(), n.getMonth(), n.getDate());
        return new Date(today.getTime() - 30 * 24 * 60 * 60 * 1000);
    })();
    dateRangeEnd: Date | null = new Date();
    range = new FormGroup({
        start: new FormControl<Date | null>(null),
        end: new FormControl<Date | null>(null),
    });

    // Store unfiltered data for re-filtering
    allMatchedProductsRaw: any[] = [];
    /** Every completed record (all cycles, any customer status incl. discontinued) — feeds Delivered only. */
    completedRecordsRaw: any[] = [];
    /** Every loaded record, unfiltered (cancelled / shifted / discontinued too) — read by "Why not here?" only. */
    everyProductRecordRaw: any[] = [];
    /** Latest record per participant+product, as used by the overview (set in applyDateFilter). */
    private latestRecordKeys = new Set<string>();
    /** Loaded records per participant (set in applyDateFilter) — read by ongoingParallelFor. */
    private recordsByProfile = new Map<string, any[]>();
    /** Stuck candidates' appointment facts (from getRecentAppointmentDetails), keyed by participantproductid. */
    private stuckFacts = new Map<string, { days: number | null; hasFuture: boolean; basis: string; lastDate: Date | null }>();

    showHiddenCompletionProducts: boolean = false;

    private allFetchedAppointments: any[] = [];
    journeyFlowLoading: boolean = false;
    appointmentsAccessible: boolean = true;
    journeyMonthPicker = new FormControl<Date>(new Date());

    originalData = {
        allParticipants: { data: [], count: 0 },
        awaitingInitiation: { data: [], count: 0 },
        readyForInitiation: { data: [], count: 0 },
        paymentNotCleared: { data: [], count: 0 },
        currentJourneyInitiated: { data: [], count: 0 },
        productOngoing: { data: [], count: 0 },
        stuckCases: { data: [], count: 0 },
        todayActivity: { data: [], count: 0 },
        last7DaysActivity: { data: [], count: 0 },
        last30DaysActivity: { data: [], count: 0 },
        thisMonthActivity: { data: [], count: 0 },

        welcomeCall: { data: [], count: 0 },
        clarityCall: { data: [], count: 0 },
        diagnostics: { data: [], count: 0 },
        implementation: { data: [], count: 0 },
        midReviewDiagnostics: { data: [], count: 0 },
        implementationPhase2: { data: [], count: 0 },
        finalReview: { data: [], count: 0 },
        completed: { data: [], count: 0 },
        needsValidation: { data: [], count: 0 },

        clearedMoreThan30Days: { data: [], count: 0 },
        clearedMoreThan7Days: { data: [], count: 0 },
        initiatedToday: { data: [], count: 0 },

    };

    productsSubscription: Subscription;
    searchName: string = '';
    filteredOriginalData: any = {};
    showSearchBar = false;
    showTable = false;
    expandedSections: string[] = [];
    filteredCardsMap: { [key: number]: any[] } = {};
    productParticipantData = [];
    selectedProductLabel: string = "";

    appointmentMap = new Map();
    allAppointments = [];
    typeNameMap = new Map();
    appointmentTypes$: any;
    appointmentTypes: any[] = [];
    mappedAppointmentTypes: any[] = [];

    selectedFlowProduct = "";
    mapProductGroupId: any = [];
    stages: any = [];
    tableData: any[] = [];
    filteredParticipantData: any = {};
    selectedProductType: string = '';
    selectedColumns: string[] = [];

    // filteredBookedAppointments: any[] = [];
    // The specialist's booked appointments across ALL appointment types — used to
    // resolve who/what occupies a slot (incl. "unavailable" slots that are blocked
    // because the specialist is booked for a different appointment type).
    // specialistBookedAll: any[] = [];
    // expandedSpecialist: string | null = null;
    // minDate: Date = new Date();

    private appointmentsSubscription: Subscription | null = null;
    private participantsProductDataSubscription: Subscription;
    private formsSubscription: Subscription;
    private ticketRequestSubscription: Subscription;

    columns = {
        "eiStarterPack": [
            "Total Eligible",
            "Past Month",
            "This Month",
            "Next Month",
            "Onboarding",
            "Pre-Process",
            "Diagnostics",
            "Implementation",
            "Report",
            "Celebration Call"
        ],

        "ctdAppointment": [
            "Total Eligible",
            "Aspiration Form",
            "ATC Understanding Validation",
            "My Evolution Wishlist",
            "Impact Valuation Activity",
            "Pre Video Ask",
            "Diagnostics",
            "Implementation 1",
            "Implementation 2",
            "Review",
            "Post Video Ask",
            "Completion"
        ],

        "criticalSupport": [
            "Total Eligible",
            "Request",
            "Pre-Process Form",
            "Diagnostics",
            "Implementation",
            "Review",
            "Post-Process Form",
            "Completion"
        ],

        "eiCustomSolutions": [
            "Total Eligible",
            "This Month",
            "Next Month",
            "Onboarding",
            "Diagnostics",
            "Implementation",
            "Review",
            "Celebration Call"
        ]
    };

    products = [
        { label: 'WiSH', value: 'WiSH' },
        { label: 'A&H Light', value: 'A&H Light' },
        { label: 'EI Solution', value: 'EI Custom Solutions' },
        { label: 'EI Starter Pack', value: 'EI Starter Pack' },
        {
            label: 'Critical Support',
            value: 'Critical Support Diagnostics and Implementation'
        },
        // Exact product (not the merged "CTD Diagnostics & Implementation" card) — operator 2026-11-18: appointment product only.
        { label: 'CTD D&I (Appointment)', value: 'CTD Diagnostics & Implementation (Appointment)' }
    ];

    stagesConfig: any = {
        'Critical Support': [
            'Pre-Process',
            'Diagnostics',
            'Implementation',
            'Review',
            'Post-Process Form',
        ],
        'EI Starter Pack': [
            'Welcome Call',
            'Diagnostics',
            'Implementation',
            'Post Session Check-in',
            'Celebration Call'
        ],
        'CTD D&I (Appointment)': [
            'Aspiration Form', 'ATC Understanding Validation', 'My Evolution Wishlist', 'Impact Valuation Activity',
            'Diagnostics', 'Implementation 1', 'Implementation 2', 'Review'
        ]
    };

    searchedParticipantHeaders: string[] = [
        'Name',
        'Email',
        'Initiated',
        'Welcome Call',
        'Clarity Call',
        'Diagnostics',
        'Implementation',
        'Mid Review - Diagnostics',
        'Implementation Phase 2',
        'Final Review',
        'Completed',
        'Needs Validation'
    ];

    categoryColumnMap: { [category: string]: string } = {
        initiatedToday: 'initiated',
        welcomeCall: 'welcomeCall',
        clarityCall: 'clarityCall',
        diagnostics: 'diagnostics',
        implementation: 'implementation',
        midReviewDiagnostics: 'midReviewDiagnostics',
        implementationPhase2: 'implementationPhase2',
        finalReview: 'finalReview',
        completed: 'completed',
        needsValidation: 'needsValidation'
    };
    // Abishek Vimal M*
    awaitingPendingCount = 0;
    initiatedClearedCount = 0;
    initiatedPendingCount = 0;
    totalParticipants = 0;
    inProcessCount = 0;
    completedCount = 0;

    mapMetaData: any = {};
    mapjourneyname: any = {};
    mapProductName: any = {};
    modeMap: any = {};
    mapProduct: any = {};
    journeyProductMap: any = {};
    mapprofile: any = {};
    private loadingStates = {
        journeyData: false,
        metadata: false,
        appointments: false,
        journeyProduct: false,
        modes: false
    };

    // specialistLoading = false;
    // specialistLoadProgress = '';   // e.g. "12 / 53"
    // specialistSlotsInitialized = false;
    // specialistDisplayMonth = '';
    // specialistStartDate: Date | null = null;
    // specialistEndDate: Date | null = null;
    // specialistRange = new FormGroup({
    //     start: new FormControl<Date | null>(null),
    //     end: new FormControl<Date | null>(null),
    // });
    // specialistSequences: any[] = [];
    // specialistRolesMap: { [id: string]: string[] } = {};
    // specialistEISMap: { [id: string]: { [role: string]: string[] } } = {};
    // specialistAllSlots: any[] = [];
    // slotOverview: SlotOverview = { totalSlots: 0, booked: 0, available: 0, bookingRate: 0 };
    // slotsByProduct: SlotByProduct[] = [];
    // specialistData: SpecialistRow[] = [];

    currentMonth: number = new Date().getMonth();
    currentYear: number = new Date().getFullYear();

    addonsPackageLookup: Record<string, string> = {};
    bonusPackageLookup: Record<string, string> = {};

    sortDirection: { [key: number]: 'asc' | 'desc' } = {};
    ticketRequest: any[] = [];
    ticketSubscription: any;
    selectedFilter: string = 'recent';
    selectedStageFilter: string = '';
    selectedStatus: string = 'all';
    allFunnelModalProfiles: any = {};
    selectedStage = '';

    openAppointmentModal = false;
    participantLoading = false;

    // selectedSpecialistSlots: any;
    // availableDates: any[] = [];
    // selectedDate: string = '';
    // selectedEisProfile: string = '';
    // selectedEISId = null;
    // selectedAppointmentTypeId = null;
    // selectedActivity: string | null = null;
    // selectedView: string = 'booked';

    // profileList = [];
    mapProfile = {};
    // selectedUser: string = null
    // filteredProfile = ""
    // slotSelected = false;
    // selectedSlotData: any;
    // loggedInPID: any;

    // Profiles that actually have a ready appointment deliverable for the
    // selected activity — used to pre-filter the booking profile picker.
    // eligibleProfileIds = new Set<string>();
    // eligibleProfilesLoading = false;

    initiateProductOptions: any = {};
    deliveryTypes: string[] = [];
    participantData: any;
    minimumPayment: number | null = null;
    tentativeStartDate: Date | null = null;
    selectedDeliveryType: string = '';
    // mergedSeatSlots: any[] = [];

    upConfirmedMap: any = {};
    upConfirmedModalOpen = false;
    selectedUPConfirmedParticipants: any[] = [];
    selectedUPConfirmedProduct = '';
    approvedDFUParticipants: any[] = [];
    dfuProductIds: string[] = [];
    dfuProducts: any[] = [];

    // View form overlay
    mapProfileNew: any = {};
    mapQueue: any = {};
    workshopList: any[] = [];
    mapWorkshop: any = {};
    mapWorkshopNew: any = {};
    events: any[] = [];
    selectedEvent: any = null;
    productTableFilterControl = new FormControl<string[]>([]); 
    stageAppointmentTypeMap: { [key: string]: string } = {};
    customerStatusFilterControl = new FormControl<string[]>([]);
    financialStatusFilterControl = new FormControl<string[]>([]);
    parallelFilterControl = new FormControl<string>('all'); 
    filtersApplied = false;
    
    private readonly stagePopulationSource: { [product: string]: { [stageKey: string]: string } } = {
        eiStarterPack: {
            onboarding: 'totalEligible',
            diagnostics: 'onBoarding',
            implementation: 'diagnostics',
            'celebration call': 'implementation'
        },
        eiCustomSolutions: {
            onboarding: 'totalEligible',
            diagnostics: 'onBoarding',
            implementation: 'diagnostics',
            review: 'implementation',
            'celebration call': 'review'
        },
        criticalSupport: {
            diagnostics: 'preprocess',
            implementation: 'diagnostics',
            review: 'implementation'
        },
        ctdAppointment: {
            // Impact Valuation OR Pre Video Ask: enrolments from before the VideoAsks were added (25 Nov) never
            // reach Pre Video Ask, so Diagnostics' Waiting list keeps them too.
            diagnostics: 'readyForDiagnostics',
            'implementation 1': 'diagnostics',
            'implementation 2': 'implementation1',
            review: 'implementation2'
        }
    };

    stageExportModalOpen = false;
    exportFieldOptions: { key: string; label: string; selected: boolean }[] = [
        { key: 'sno', label: 'S.No', selected: true },
        { key: 'name', label: 'Participant Name', selected: true },
        { key: 'diagnosticsSpecialist', label: 'Diagnostics Specialist', selected: true },
        { key: 'implementationSpecialist', label: 'Implementation Specialist', selected: true },
        { key: 'initiationDate', label: 'Initiation Date', selected: true },
        { key: 'currentStage', label: 'Current Stage', selected: true },
        { key: 'currentStageStatus', label: 'Current Stage Status', selected: true },
        { key: 'scheduledDateOrDelay', label: 'Scheduled Date / Delayed Days', selected: true },
    ];

    private readonly terminalStageKey: { [productType: string]: string } = {
        eiStarterPack: 'celebration call',
        eiCustomSolutions: 'celebration call',
        criticalSupport: 'completion'
    };

    productData: any = {
        eiStarterPack: {
            totalEligible: [], pastMonth: [], thisMonth: [], nextMonth: [], onBoarding: [], preprocess: [], diagnostics: [],
            implementation: [], reports: [], celebrationCall: []
        },
        eiCustomSolutions: {
            totalEligible: [], thisMonth: [], nextMonth: [], onBoarding: [], diagnostics: [], implementation: [],
            review: [], celebrationCall: []
        },
        criticalSupport: {
            totalEligible: [], request: [], preprocess: [], diagnostics: [],
            implementation: [], review: [], postForm: [], completion: []
        },
        ctdAppointment: {
            totalEligible: [], aspiration: [], atcValidation: [], thirdForm: [], impactValuation: [], preVideoAsk: [], readyForDiagnostics: [], diagnostics: [], implementation1: [], implementation2: [], review: [], postVideoAsk: [], completion: []
        }
    };

    stageData: any = {
        diagnostics: {
            all: [],
            today: [],
            tomorrow: [],
            overdue: []
        },
        implementation: {
            all: [],
            today: [],
            tomorrow: [],
            overdue: []
        },
        review: {
            all: [],
            today: [],
            tomorrow: [],
            overdue: []
        },
        celebrationCall: {
            all: [],
            today: [],
            tomorrow: [],
            overdue: []
        }
    };

    constructor(
        private firestore: Firestore,
        private cdr: ChangeDetectorRef,
        private dialog: MatDialog,
        private guard: AuthguardService,
        private router: Router,
        private fb: FormBuilder,
        private injector: Injector,
        private datepipe: DatePipe,
        private ngZone: NgZone,
    ) {
        this.filterForm = this.fb.group({
            search: [''],
            journey: [[]],
            product: [[]]
        });

        this.filterForm.get('product')!.valueChanges.subscribe(() => {
            this.onProductMultiFilterChange();
        });

    }

    get productFilterControl(): FormControl {
        return this.filterForm.get('product') as FormControl;
    }

    private shortenProductName(rawName: string): string {
        if (!rawName) return '';
        const norm = rawName.toLowerCase().trim();
        const matched = (this.products || []).find((p: any) =>
            (p?.value || '').toLowerCase().trim() === norm ||
            (p?.label || '').toLowerCase().trim() === norm
        );
        return matched?.label || rawName;
    }

    cardLabelForProductId(productId: string): string {
        const groups = this.mergedGroupIds || {};
        for (const groupName of Object.keys(groups)) {
            const ids = groups[groupName];
            if (ids && (ids instanceof Set ? ids.has(productId) : (ids as any)[productId] !== undefined)) {
                return groupName;
            }
        }
        return this.shortenProductName(this.mapProductName?.[productId] || '');
    }

    // ----- Memoization for hot getters (clear via invalidateMemos()) -------
    private _memo = new Map<string, any>();
    private invalidateMemos(): void { this._memo.clear(); }
    private memoGet<T>(key: string, compute: () => T): T {
        if (!this._memo.has(key)) this._memo.set(key, compute());
        return this._memo.get(key);
    }

    trackByCardId = (_: number, id: string) => id;

    get availableCardLabels(): string[] {
        return this.memoGet('acl', () => {
            const labels = new Set<string>();
            for (const item of this.allMatchedProductsRaw || []) {
                const pid = item?.productref?.id;
                if (!pid) continue;
                const label = this.cardLabelForProductId(pid);
                if (label) labels.add(label);
            }
            return Array.from(labels).sort();
        });
    }

    get allProductsSelected(): boolean {
        const sel = (this.productFilterControl?.value as string[]) || [];
        const all = this.availableCardLabels;
        // Compared by name, not by count: the default selection is set before any product has loaded.
        return all.length > 0 && all.every(label => sel.includes(label));
    }

    get productFilterActive(): boolean {
        const sel = (this.productFilterControl?.value as string[]) || [];
        return sel.length > 0 && !this.allProductsSelected;
    }

    get productSelectTrigger(): string {
        const sel = (this.productFilterControl?.value as string[]) || [];
        const all = this.availableCardLabels;
        if (sel.length === 0 || this.allProductsSelected) return 'All products';
        if (sel.length === 1) return sel[0];
        if (this.isDefaultProductFilter) return 'DFU products (' + sel.length + ')';
        return `${sel.length} products selected`;
    }

    // ===== Default products (2026-12-16): the dashboard opens on the pre-configured DFU products only =====
    // Pre-configured = the `products` list of this screen (WiSH, A&H Light, EI Solution, EI Starter Pack, Critical
    // Support, CTD D&I). To change what opens by default, change that list.
    defaultProductLabels: string[] = [];

    private resolveDefaultProductLabels(): string[] {
        // A list saved from "Edit DFU products" wins (operator 2026-12-22); names no longer on any card are dropped.
        if (this.dfuConfigSaved?.length) {
            const known = new Set((this.rawProductData as any[]).map(p => this.cardLabelForProductId(p?.id)).filter(Boolean));
            const saved = this.dfuConfigSaved.filter(l => known.has(l));
            if (saved.length) return [...new Set(saved)].sort();
        }
        return this.standardDfuLabels();
    }

    /** The standard DFU list: DFU-type products that are in this screen's `products` list. */
    private standardDfuLabels(): string[] {
        const norm = (s: any) => (s || '').toString().toLowerCase().trim();
        const labels = new Set<string>();
        for (const p of this.rawProductData as any[]) {
            if (norm(p?.type) !== 'dfu') continue;
            const label = this.cardLabelForProductId(p?.id);
            if (label && this.products.some(c => this.matchesConfigured(c, p?.product) || this.matchesConfigured(c, label))) labels.add(label);
        }
        return [...labels].sort();
    }

    /** Does this product or card name mean the configured product? "WiSH" also stands for "WiSH Diagnostics And Implementation". */
    private matchesConfigured(c: { label: string; value: string }, name: string): boolean {
        const norm = (s: any) => (s || '').toString().toLowerCase().trim();
        const n = norm(name);
        return [norm(c.value), norm(c.label)].some(w => n === w || n.startsWith(w + ' diagnostic'));
    }

    get isDefaultProductFilter(): boolean {
        const sel = (this.productFilterControl?.value as string[]) || [];
        return this.defaultProductLabels.length > 0 && sel.length === this.defaultProductLabels.length
            && this.defaultProductLabels.every(l => sel.includes(l));
    }

    // ===== Configurable DFU products (operator 2026-12-22) =====
    // One shared document, so everyone opens on the same set: `delivery dashboard config/dfu products`
    // { products: card names[], updated, updatedby }. Empty or missing = the standard list.
    dfuConfigSaved: string[] | null = null;
    dfuConfigOpen = false;
    dfuConfigDraft = new Set<string>();
    dfuConfigSaving = false;
    dfuConfigError = '';

    private async loadDfuConfig(): Promise<void> {
        try {
            const snap = await getDoc(doc(this.firestore, 'delivery dashboard config', 'dfu products'));
            const list = snap.exists() ? snap.data()?.['products'] : null;
            this.dfuConfigSaved = Array.isArray(list) && list.length ? list.map((x: any) => String(x)) : null;
        } catch (err) {
            console.error('DFU products setting failed to load:', err);
            this.dfuConfigSaved = null;
        }
    }

    /** Every card a DFU product belongs to, plus anything already chosen. */
    get dfuConfigOptions(): string[] {
        const norm = (s: any) => (s || '').toString().toLowerCase().trim();
        const labels = new Set<string>(this.defaultProductLabels);
        for (const p of this.rawProductData as any[]) {
            if (norm(p?.type) !== 'dfu') continue;
            const label = this.cardLabelForProductId(p?.id);
            if (label) labels.add(label);
        }
        return [...labels].sort();
    }

    openDfuConfig(): void {
        this.dfuConfigDraft = new Set(this.defaultProductLabels);
        this.dfuConfigError = '';
        this.dfuConfigOpen = true;
    }

    toggleDfuDraft(label: string, on: boolean): void {
        if (on) this.dfuConfigDraft.add(label); else this.dfuConfigDraft.delete(label);
    }

    /** Save for everyone; an empty list means "use the standard list". The dashboard switches to the new set. */
    async saveDfuConfig(useStandard = false): Promise<void> {
        const products = useStandard ? [] : [...this.dfuConfigDraft].sort();
        this.dfuConfigSaving = true;
        this.dfuConfigError = '';
        try {
            await runInInjectionContext(this.injector, () => setDoc(doc(this.firestore, 'delivery dashboard config', 'dfu products'), {
                products, updated: serverTimestamp(), updatedby: getAuth().currentUser?.uid || '',
            }));
            this.dfuConfigSaved = products.length ? products : null;
            this.defaultProductLabels = this.resolveDefaultProductLabels();
            this.productFilterControl.setValue([...this.defaultProductLabels]);
            this.dfuConfigOpen = false;
        } catch (err) {
            console.error('DFU products setting failed to save:', err);
            this.dfuConfigError = 'Could not save. Check your connection and try again.';
        } finally {
            this.dfuConfigSaving = false;
            this.cdr.markForCheck();
        }
    }

    /** "DFU products" card: back to the products the dashboard opens with. */
    v3PickDefaultProducts(): void {
        this.productFilterControl.setValue([...this.defaultProductLabels]);
        this.v3ScrollToTabs();
    }

    /**
     * Is this Stages product inside the product filter? The filter holds card names, which can be the short name
     * ("Critical Support"), the full one ("WiSH Diagnostics And Implementation") or a group ("EI Custom Solutions").
     */
    stageProductShown(stageLabel: string): boolean {
        if (!this.productFilterActive) return true;
        const conf = this.products.find(p => p.label === stageLabel) || { label: stageLabel, value: stageLabel };
        return ((this.productFilterControl.value as string[]) || []).some(card => this.matchesConfigured(conf, card)
            || (this.mergedGroups[card] || []).some((name: string) => this.matchesConfigured(conf, name)));
    }

    toggleAllProducts(checked: boolean) {
        this.productFilterControl?.setValue(checked ? [...this.availableCardLabels] : []);
    }

    getStageTab(col: string): 'all' | 'scheduled' | 'waiting' {
        return this.stageTabFilter[col] || 'all';
    }

    setStageTab(col: string, tab: 'all' | 'scheduled' | 'waiting') {
        this.stageTabFilter[col] = tab;
    }

    get activeFilterSummary(): string {
        const parts: string[] = [];
        const sel = (this.productFilterControl?.value as string[]) || [];
        const all = this.availableCardLabels;
        if (sel.length > 0 && sel.length < all.length) {
            parts.push(sel.length === 1 ? sel[0] : `${sel.length} products`);
        }
        const tf = this.selectedTimeFilter;
        const tfLabel: Record<string, string> = {
            today: 'Today', '7days': '7 days', '30days': '30 days',
            thismonth: 'This month', custom: 'Custom range'
        };
        if (tf && tf !== 'all' && tfLabel[tf]) parts.push(tfLabel[tf]);
        return parts.join(' · ');
    }

    itemPassesProductFilter(item: any): boolean {
        if (!this.productFilterActive) return true;
        const pid = item?.productref?.id;
        if (!pid) return false;
        const label = this.cardLabelForProductId(pid);
        if (!label) return false;
        return ((this.productFilterControl.value as string[]) || []).includes(label);
    }

    openStageExportModal(): void {
        if (!this.selectedProductLabel) {
            alert('Please select a product to export stage data.');
            return;
        }
        this.stageExportModalOpen = true;
    }

    closeStageExportModal(): void {
        this.stageExportModalOpen = false;
    }

    toggleExportField(key: string): void {
        const field = this.exportFieldOptions.find(f => f.key === key);
        if (field) field.selected = !field.selected;
    }

    exportStageData(format: 'excel' | 'jpg'): void {
        const selectedFields = this.exportFieldOptions.filter(f => f.selected);
        if (selectedFields.length === 0) {
            alert('Please select at least one field to export.');
            return;
        }

        const rows = this.buildStageExportRows();
        if (rows.length === 0) {
            alert('No stage data available to export.');
            return;
        }

        const filename = `${this.selectedProductLabel}_Stages_Export_${new Date().toISOString().split('T')[0]}`;

        if (format === 'excel') {
            const excelRows = rows.map(row => {
                const excelRow: any = {};
                selectedFields.forEach(f => excelRow[f.label] = row[f.key]);
                return excelRow;
            });
            this.downloadExcel(excelRows, filename);
        } else {
            const headers = selectedFields.map(f => f.label);
            const jpgRows = rows.map(row => selectedFields.map(f => row[f.key]));
            this.renderTableToCanvas(headers, jpgRows, filename);
        }

        this.closeStageExportModal();
    }

    private buildStageExportRows(): any[] {
        const rows: any[] = [];
        let serial = 1;

        for (const col of this.selectedColumns) {
            const stageKey = col.toLowerCase().trim();
            const stage = this.stageData[stageKey];
            if (!stage) continue; // non-stage columns (Total Eligible, months) have no stageData entry

            const scheduledCards = stage.all || [];
            const completedCards = this.getStageCompletedCards(stageKey);
            const waitingCards = this.getNotScheduledCards(stageKey, false);

            for (const app of scheduledCards) {
                const profileId = this.getStageModalProfileId(app);
                if (!profileId) continue;
                const scheduledDate = app.starttime ? this.formatDateTime(app.starttime) : 'N/A';
                rows.push(this.buildExportRow(serial++, profileId, col, 'Scheduled', scheduledDate));
            }

            for (const card of completedCards) {
                const profileId = this.getStageModalProfileId(card) || card.profileid || card.clientid;
                if (!profileId) continue;
                const completedDate = card.endtime
                    ? this.formatDateTime(card.endtime)
                    : (card.statusdate?.completed ? this.formatDate(card.statusdate.completed) : 'N/A');
                rows.push(this.buildExportRow(serial++, profileId, col, 'Completed', completedDate));
            }

            for (const card of waitingCards) {
                const profileId = card.profileid || card.clientid;
                if (!profileId) continue;
                const delayInfo = this.showDelayDate(card) || 'N/A';
                rows.push(this.buildExportRow(serial++, profileId, col, 'Waiting', delayInfo));
            }
        }

        return rows;
    }

    private buildExportRow(serial: number, profileId: string, stage: string, statusLabel: string, dateOrDelay: string): any {
        const meta = this.mapMetaData[profileId] || {};
        const initiationSource = meta['initiatedtime'] || meta['onboardedtime'];
        const initiationDate = initiationSource ? this.formatDate(initiationSource) : 'N/A';

        return {
            sno: serial,
            name: meta['name'] || profileId,
            diagnosticsSpecialist: this.getSpecialistNameForStage(profileId, 'diagnostics'),
            implementationSpecialist: this.getSpecialistNameForStage(profileId, 'implementation'),
            initiationDate,
            currentStage: stage,
            currentStageStatus: statusLabel,
            scheduledDateOrDelay: dateOrDelay
        };
    }

    private getSpecialistNameForStage(profileId: string, stageKey: string): string {
        const appointmentTypeName = this.stageAppointmentTypeMap[stageKey];
        if (!appointmentTypeName) return 'N/A';

        const match = this.allAppointments.find((app: any) =>
            this.ctdStageType(app.appointmentTypeName) === appointmentTypeName &&
            this.getStageModalProfileId(app) === profileId
        );
        if (!match?.hosts?.length) return 'N/A';

        const hostRef = match.hosts[0];
        const hostId = (hostRef?.path || hostRef || '').toString().split('/').pop();
        return this.mapMetaData[hostId]?.['name'] || this.mapprofile[hostId] || 'N/A';
    }

    private renderTableToCanvas(headers: string[], rows: any[][], filename: string): void {
        const cellPadding = 10;
        const rowHeight = 32;
        const fontSize = 13;

        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d')!;
        ctx.font = `${fontSize}px Arial`;

        const colWidths = headers.map((header, colIndex) => {
            const cellTexts = [header, ...rows.map(row => String(row[colIndex] ?? ''))];
            const widest = Math.max(...cellTexts.map(text => ctx.measureText(text).width));
            return widest + cellPadding * 2;
        });

        const tableWidth = colWidths.reduce((sum, w) => sum + w, 0);
        const tableHeight = rowHeight * (rows.length + 1);
        canvas.width = tableWidth;
        canvas.height = tableHeight;

        ctx.font = `bold ${fontSize}px Arial`;
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#eef0fb';
        ctx.fillRect(0, 0, tableWidth, rowHeight);
        ctx.fillStyle = '#1f2937';
        let x = 0;
        headers.forEach((header, i) => {
            ctx.fillText(header, x + cellPadding, rowHeight / 2);
            x += colWidths[i];
        });

        ctx.font = `${fontSize}px Arial`;
        rows.forEach((row, rowIndex) => {
            const y = rowHeight * (rowIndex + 1);
            ctx.fillStyle = rowIndex % 2 === 0 ? '#ffffff' : '#f9fafb';
            ctx.fillRect(0, y, tableWidth, rowHeight);
            ctx.fillStyle = '#111827';
            x = 0;
            row.forEach((cell, colIndex) => {
                ctx.fillText(String(cell ?? ''), x + cellPadding, y + rowHeight / 2);
                x += colWidths[colIndex];
            });
        });

        ctx.strokeStyle = '#e5e7eb';
        for (let i = 0; i <= rows.length + 1; i++) {
            const y = i * rowHeight;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(tableWidth, y);
            ctx.stroke();
        }
        x = 0;
        colWidths.forEach(w => {
            x += w;
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, tableHeight);
            ctx.stroke();
        });

        const link = document.createElement('a');
        link.download = `${filename}.jpg`;
        link.href = canvas.toDataURL('image/jpeg', 0.95);
        link.click();
    }

    private resolveProductLabel(picked: string): string | null {
        // Direct match (e.g., 'EI Starter Pack' is both card label and mapProductGroupId key)
        if (this.mapProductGroupId?.[picked]) return picked;
        // Indirect match: the multi-select shows the full product NAME from Firestore
        // (e.g., 'Critical Support Diagnostics and Implementation') but
        // mapProductGroupId is keyed by the short label (e.g., 'Critical Support').
        const norm = (picked || '').toLowerCase().trim();
        const found = (this.products || []).find((p: any) =>
            (p?.value || '').toLowerCase().trim() === norm ||
            (p?.label || '').toLowerCase().trim() === norm
        );
        if (found && this.mapProductGroupId?.[found.label]) return found.label;
        return null;
    }

    private getCardIdForProduct(product: string): string {
        const matchedProduct = this.products.find(p => p.label === product);
        const groupName = matchedProduct?.value;
        const isMergedGroup = !!(groupName && this.mergedGroupIds[groupName]?.size);

        if (isMergedGroup) {
            return 'group:' + groupName;
        }
        return this.mapProductGroupId[product];
    }

    async onProductMultiFilterChange() {
        const selectedProductIds: string[] = this.productFilterControl.value ?? [];
        if (!this.allMatchedProductsRaw || this.allMatchedProductsRaw.length === 0) return;
        // Filter changed → flush memoized getters (visibleCardIds, allProductIdsFromRaw, etc.)
        this.invalidateMemos();
        const sel = (this.productFilterControl.value as string[]) || [];
        // Keep the Stages product the user is looking at while it is still inside the filter.
        let known: string | null = this.selectedProductLabel && this.stageProductShown(this.selectedProductLabel)
            ? this.selectedProductLabel : null;
        if (!known && this.productFilterActive && sel.length >= 1 && !this.isDefaultProductFilter) {
            for (const label of sel) {
                const resolved = this.resolveProductLabel(label);
                if (resolved) { known = resolved; break; }
            }
        }
        if (known) {
            this.selectedProductLabel = known;
        } else {
            this.clearStats();
        }
        // applyDateFilter rebuilds gated data and (when label is set) re-runs selectProduct
        this.currentSelectedLabels = this.productFilterControl.value as string[] || [];
        await this.applyDateFilter();
        // Weekly Report: its product left the filter → move to the first one that is still in it.
        if (this.weeklyReportCardId && !this.visibleCardIds.includes(this.weeklyReportCardId)) {
            this.weeklyReportCardId = this.visibleCardIds[0] || '';
            if (this.weeklyReportCardId) this.v3OnWeeklyProduct(); else this.weeklyReportRows = [];
        }
    }

    async ngOnInit() {
        this.startLastUpdatedTimer();
        this.setCurrentMonth();
        this.initializeMonthFilter();
        try {
            // Everything that does not depend on something else is asked for at once (2026-12-21): one after another, a slow
            // connection paid its delay for every single read before the first number appeared.
            const people = this.readParticipants();
            people.catch(() => { });   // handled where it is awaited; this only stops an "unhandled" warning before then
            const [roles, usersSnap, journeySnap, productsSnap, bonusPackageSnap, addonsPackageSnap, appointmentTypesSnap] = await Promise.all([
                this.guard.getRoles(),
                runInInjectionContext(this.injector, () =>
                    getDocs(query(collection(this.firestore, 'users_roles'), where('ahmember', '==', true)))
                ),
                runInInjectionContext(this.injector, () =>
                    getDocs(collection(this.firestore, 'journey'))
                ),
                runInInjectionContext(this.injector, () =>
                    getDocs(collection(this.firestore, 'products'))
                ),
                runInInjectionContext(this.injector, () =>
                    getDocs(query(collection(this.firestore, 'package'), where('package', '==', 'Bonus')))
                ),
                runInInjectionContext(this.injector, () =>
                    getDocs(query(collection(this.firestore, 'package'), where('package', '==', 'Addons')))
                ),
                runInInjectionContext(this.injector, () =>
                    getDocs(collection(this.firestore, 'appointmenttype'))
                ),
            ]);
            this.superRole = roles?.admin || roles?.scheduler || roles?.ah || false;

            this.bonusPackageIds = new Set(
                bonusPackageSnap.docs.map(d => ({
                    id: d.id,
                    package: (d.data() as any)?.package || ''
                }))
            );

            this.addonsPackageIds = new Set(
                addonsPackageSnap.docs.map(d => ({
                    id: d.id,
                    package: (d.data() as any)?.package || ''
                }))
            );

            this.bonusPackageIds.forEach((p: any) => {
                this.bonusPackageLookup[p.id] = p.package;
            });

            this.addonsPackageIds.forEach((p: any) => {
                this.addonsPackageLookup[p.id] = p.package;
            });

            // Process journey 
            for (const doc of journeySnap.docs) {
                const data = doc.data();
                this.mapjourneyname[data['id']] = data['journey'];
                if (data['journey']) this.journeyList.push(data['journey']);
            }

            // Process products
            for (const doc of productsSnap.docs) {
                const data = doc.data();
                this.rawProductData.push({ ...data, id: data['id'] || doc.id });
                this.mapProductName[doc.id] = data['product'] || 'Unknown Product';
                if (data['product']) this.productList.push(data['product']);
            }

            this.resolveProductGroups();
            await this.loadDfuConfig();
            this.defaultProductLabels = this.resolveDefaultProductLabels();
            // Before any enrolment is loaded, so the first numbers on screen are already the default products'.
            if (this.defaultProductLabels.length) {
                this.productFilterControl.setValue([...this.defaultProductLabels], { emitEvent: false });
            }

            // Subscribe to date range changes
            this.range.valueChanges.subscribe((val) => {
                if (val.start && val.end) {
                    this.selectedTimeFilter = 'custom';
                    this.dateRangeStart = val.start;
                    this.dateRangeEnd = val.end;
                    this.applyDateFilter();
                }
            });

            this.mappedAppointmentTypes = appointmentTypesSnap.docs.map(d => ({
                id: d.id,
                appointmenttype: d.data()['appointmenttype']
            }));

            // Filter only required Products from the Productlist
            this.mapProductGroupId = this.rawProductData
                .filter(item =>
                    this.products.some(
                        p => p.value.toLowerCase().trim() === item?.product?.toLowerCase().trim()
                    )
                )
                .reduce((acc, item) => {
                    const matchedProduct = this.products.find(
                        p => p.value.toLowerCase().trim() === item.product?.toLowerCase().trim()
                    );

                    if (matchedProduct) {
                        acc[matchedProduct.label] = item.id;
                    }

                    return acc;
                }, {} as Record<string, string>);

            // Load metadata + dependent data; ends once the first numbers are worked out.
            await this.loadParticipantMetadata(people);

            // Upcoming events fill one card of their own: nothing else waits for them.
            this.getAllEvents()
                .catch(err => console.error('Upcoming events failed to load:', err))
                .finally(() => this.cdr.markForCheck());

            // Process users (depends on mapprofile from metadata)
            this.coachesList = usersSnap.docs
                .map((e) => e.data())
                .sort((a: any, b: any) => {
                    const nameA = (this.mapprofile[a['profile_ref']?.id] || '').toLowerCase();
                    const nameB = (this.mapprofile[b['profile_ref']?.id] || '').toLowerCase();
                    return nameA.localeCompare(nameB);
                });

            this.checkAllDataLoaded();

            // Specialist Appointment Slots section is always visible (no longer
            // collapsible) — initialise the date range and load its base data.
            // if (!this.specialistSlotsInitialized) {
            //     this.specialistSlotsInitialized = true;
            //     this.initSpecialistDateRange();
            //     this.loadSpecialistBaseData();
            // }

            // this.specialistRange.valueChanges.subscribe((val) => {
            //   if (val.start && val.end) {
            //     this.specialistStartDate = val.start;
            //     this.specialistEndDate = val.end;
            //     this.updateSpecialistDisplayMonth();
            //     if (this.specialistSlotsInitialized) {
            //       this.fetchSpecialistSlotsAndCompute();
            //     }
            //   }
            // });
        } catch (error) {
            console.error('Error loading dashboard data:', error);
            this.isLoading = false;
        }
    }

    ngOnDestroy() {
        // Unsubscribe from all subscriptions
        this.participantsProductDataSubscription?.unsubscribe();
        this.appointmentsSubscription?.unsubscribe();
        this.formsSubscription?.unsubscribe();
        this.ticketRequestSubscription?.unsubscribe();
        // Clear the "last updated" timer
        if (this._lastUpdatedTimer) {
            clearInterval(this._lastUpdatedTimer);
            this._lastUpdatedTimer = null;
        }
    }

    onFilterClick(filter: string) {
        this.selectedTimeFilter = filter;
        this.range.reset();

        const now = new Date();
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

        switch (filter) {
            case 'today':
                this.dateRangeStart = today;
                this.dateRangeEnd = now;
                break;
            case '7days':
                this.dateRangeStart = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000);
                this.dateRangeEnd = now;
                break;
            case '30days':
                this.dateRangeStart = new Date(today.getTime() - 30 * 24 * 60 * 60 * 1000);
                this.dateRangeEnd = now;
                break;
            case 'thismonth':
                this.dateRangeStart = new Date(now.getFullYear(), now.getMonth(), 1);
                this.dateRangeEnd = now;
                break;
            case 'all':
                this.dateRangeStart = null;
                this.dateRangeEnd = null;
                break;
        }

        this.applyDateFilter();
    }

    excludedModes = new Set([
        'installation event mode',
        'event mode',
        'integration mode',
    ]);

    /**
     * Ongoing parallel products (operator 2026-11-25) — blocks Eligible and Awaiting Initiation:
     *  • any other product in the participant's metadata `activeproduct` (covers non-delivery products such as
     *    Expanding Horizon Consultation), except Winning Heart / Winning Heart - Vantage Point;
     *  • another cycle of the same product (same card) with status "initiated", "started" or "ongoing".
     * Returns the names joined, or '' when there is none. Ready to Start keeps its own getParallelProduct.
     */
    ongoingParallelFor(profileId: string, productId: string): string {
        const meta = this.mapMetaData?.[profileId] || {};
        const card = this.cardLabelForProductId(productId);
        const names = new Set<string>();
        for (const id of new Set<string>(meta['activeproduct'] || [])) {
            if (!id || id === productId) continue;
            const name = (this.mapProductName?.[id] || this.mapProduct?.[id] || '').toString().trim();
            if (!name || /^winning heart/i.test(name)) continue;
            if (this.cardLabelForProductId(id) === card) continue; // same card: judged by its records below
            names.add(name);
        }
        // Initiated / started count too (operator 2026-12-24): that person is in Pre-process, not Yet to start.
        const sameRunning = (this.recordsByProfile.get(profileId) || []).find(r =>
            this.V3_ACTIVE_STATUSES.includes(this.v3StatusOf(r))
            && this.cardLabelForProductId(r?.productref?.id) === card);
        if (sameRunning) names.add(`${card} (another cycle ${this.v3StatusOf(sameRunning)})`);
        return Array.from(names).join(', ');
    }

    /**
     * Financial status Locked or Defaulted (any case) — such participants are Not Eligible in the Product Overview
     * (operator 2026-12-03; they used to count as Eligible). Funnel steps and Stages are unchanged.
     */
    isFinanceLockedOrDefaulted(profileId: string): boolean {
        const fin = (this.mapMetaData?.[profileId]?.['financialstatus'] || '').toString().toLowerCase().trim();
        return fin === 'locked' || fin === 'defaulted';
    }

    /**
     * The eligibility rule as a checklist (2026-12-16). The Product pipeline splits Eligible / Not eligible on exactly
     * these checks, so the reasons in the Not eligible table can never disagree with the count.
     * withText = false skips the money formatting when only the verdict is needed (thousands of records).
     */
    eligibilityChecks(item: any, withText = true): V3Check[] {
        const profileId = item?.profileid;
        const meta = this.mapMetaData?.[profileId] || {};
        const mode = (meta['participantmode'] || '').toString().trim();
        const paid = parseInt(meta['pp_totalpaid'] ?? '0') || 0;
        const balance = (parseInt(meta['pp_totalpurchasevalue'] ?? '0') || 0) - paid;
        const minPayment = parseInt(item?.['minimumpayment']) || 0;
        const payOk = balance <= 0 || paid >= minPayment;
        const parallel = this.ongoingParallelFor(profileId, item?.productref?.id);
        const rs = (n: number) => '₹' + n.toLocaleString('en-IN');
        const payText = () => balance <= 0 ? 'Nothing owed'
            : payOk ? `${rs(paid)} paid, needs ${rs(minPayment)}` : `${rs(minPayment - paid)} more needed (paid ${rs(paid)} of ${rs(minPayment)})`;
        return [
            { label: 'Participant mode', ok: !this.excludedModes.has(mode.toLowerCase()), detail: mode || 'Not set' },
            { label: 'Minimum payment', ok: payOk, detail: withText ? payText() : '' },
            { label: 'Financial status', ok: !this.isFinanceLockedOrDefaulted(profileId), detail: (meta['financialstatus'] || '').toString().trim() || 'Not set' },
            { label: 'No other product running', ok: !parallel, detail: parallel || 'None' },
        ];
    }

    /** "Why not eligible" cell: every criterion with ✓ / ✗. `t` is the same checklist as text, for the Excel export. */
    private v3WhyCell(item: any): V3Cell {
        const checks = this.eligibilityChecks(item);
        return { t: checks.map(c => `${c.ok ? '✓' : '✗'} ${c.label}: ${c.detail}`).join('; '), checks };
    }

    /** Cycle number of each record (1 = first) within its participant+product, ordered by its earliest status date. */
    private cycleOrdinalMap(records: any[]): Map<string, number> {
        const byKey = new Map<string, Map<string, any>>();
        for (const r of records) {
            const pid = r?.productref?.id;
            if (!pid || !r?.profileid) continue;
            const key = `${r.profileid}__${pid}`;
            if (!byKey.has(key)) byKey.set(key, new Map());
            byKey.get(key)!.set(r.id || r.docid, r);
        }
        const firstDate = (r: any): number => {
            const times = ['initiated', 'started', 'ongoing', 'completed']
                .map(s => this.getDateFromFieldPublic(r?.statusdate?.[s])?.getTime())
                .filter((t): t is number => !!t);
            return times.length ? Math.min(...times) : Number.POSITIVE_INFINITY;
        };
        const out = new Map<string, number>();
        for (const group of byKey.values()) {
            Array.from(group.values())
                .sort((a, b) => firstDate(a) - firstDate(b))
                .forEach((r, i) => out.set(r.id || r.docid, i + 1));
        }
        return out;
    }

    async applyDateFilter() {
        this.invalidateMemos();
        try {
            const groupedAll = {};
            const groupedFiltered = {};
            const groupedThisMonth = {};
            const groupedNextMonth = {};
            const groupedBonus = {};
            const groupedAddons = {}
            const groupedPurchased = {};
            const groupedNotEligible = {};
            const groupedParallel = {};
            const groupedNonActive = {};
            const funnelData = {};
            const avgInitToStart = {};
            const avgStartToComplete = {};

            // First: ongoingParallelFor reads it for both the funnel and the not-started pool.
            this.recordsByProfile = new Map();
            for (const r of this.allMatchedProductsRaw) {
                if (!r?.profileid) continue;
                if (!this.recordsByProfile.has(r.profileid)) this.recordsByProfile.set(r.profileid, []);
                this.recordsByProfile.get(r.profileid)!.push(r);
            }

            const cycleCountMap = new Map<string, number>();
            for (const item of this.allMatchedProductsRaw) {
                const productId = item?.productref?.id;
                const profileId = item?.profileid;
                if (!productId || !profileId) continue;
                const key = `${profileId}__${productId}`;
                cycleCountMap.set(key, (cycleCountMap.get(key) || 0) + 1);
            }

            const latestItemMap = new Map<string, any>();
            for (const item of this.allMatchedProductsRaw) {
                const productId = item?.productref?.id;
                const profileId = item?.profileid;
                if (!productId || !profileId) continue;

                const key = `${profileId}__${productId}`;
                const existing = latestItemMap.get(key);

                if (!existing) {
                    latestItemMap.set(key, item);
                    continue;
                }

                const getLatestProduct = (item: any): number => {
                    if (!item) return 0;
                    const status = ['initiated', 'ongoing', 'completed'];
                    let latest = 0;
                    for (const s of status) {
                        const date = this.getDateFromFieldPublic(item[s]);
                        if (date && date.getTime() > latest) {
                            latest = date.getTime();
                        }
                    }
                    return latest;
                };

                // An open cycle (no status / initiated / ongoing) beats a completed one (operator 2026-11-23).
                // A new cycle that hasn't started has no initiated / ongoing / completed date, so on dates alone
                // the old completed cycle always won and the participant never reached Ready to Start
                // (WiSH: Praveena Dorathi, Sherry Sethi). Earlier completed cycles still count in Delivered.
                const isOpen = (r: any) => (r?.status || '').toString().toLowerCase().trim() !== 'completed';
                if (isOpen(item) !== isOpen(existing)) {
                    if (isOpen(item)) latestItemMap.set(key, item);
                    continue;
                }
                if (getLatestProduct(item?.statusdate) > getLatestProduct(existing?.statusdate)) {
                    latestItemMap.set(key, item);
                }
            }
            const latestItems = Array.from(latestItemMap.values());
            this.latestRecordKeys = new Set(latestItems.map((i: any) => i?.id || i?.docid));
            const groupedStagePool = {};

            for (const item of latestItems) {
                const productId = item?.productref?.id;
                if (!productId) continue;
                if (!this.itemPassesProductFilter(item)) continue;

                const status = (item?.status || '').toString().toLowerCase().trim() || null;
                const profileId = item?.profileid;
                const key = `${profileId}__${productId}`;
                const cycle = cycleCountMap.get(key) || 1;
                const mode = this.mapMetaData?.[profileId]?.['participantmode']?.toLowerCase().trim();
                const totalPaid = parseInt(this.mapMetaData?.[profileId]?.['pp_totalpaid'] ?? '0') || 0;
                const totalPurchaseValue = parseInt(this.mapMetaData?.[profileId]?.['pp_totalpurchasevalue'] ?? '0') || 0;
                const totalBalance = totalPurchaseValue - totalPaid;
                const minPayment = parseInt(item?.['minimumpayment']) || 0;
                const isEligible = !this.excludedModes.has(mode) && (totalBalance <= 0 || totalPaid >= minPayment);
                const statusdate = item?.statusdate || {};
                const tentativestart = item?.tentativestart || null;
                const packageId = item?.packageref?.id;

                // Stages board pool: eligible, no status OR initiated (Onboarding's Waiting list needs initiated).
                if (isEligible && (!status || status === 'initiated')) {
                    (groupedStagePool[productId] ||= []).push(item);
                }

                if (!funnelData[productId]) {
                    funnelData[productId] = { awaiting: [], initiated: [], initiatedNow: [], started: [], ongoing: [], completed: [] };
                }


                // Delivered is built below from completedRecordsRaw (every cycle, discontinued included).

                if (isEligible) {
                    const isYetToStart = !status && this.isReadyToStart(item) && !this.ongoingParallelFor(profileId, productId);
                    if (isYetToStart) {
                        funnelData[productId].awaiting.push({ ...item, cycle });
                    } else if (status === 'initiated') {
                        const d = this.getDateFromFieldPublic(statusdate['initiated']);
                        if (this.isDateInRange(d)) {
                            funnelData[productId].initiated.push({ ...item, cycle });
                        }
                    } else if (status === 'ongoing') {
                        const d = this.getDateFromFieldPublic(statusdate['ongoing']);
                        if (this.isDateInRange(d)) {
                            funnelData[productId].started.push({ ...item, cycle });
                        }
                    }
                }
            }

            // In delivery = EVERY enrolment being delivered now, not only the participant's latest record: a second
            // cycle (not started, or with no dates) used to win the latest-record pick and hide the one in delivery.
            for (const item of this.allMatchedProductsRaw) {
                const productId = item?.productref?.id;
                if (!productId || !item?.profileid || !this.v3IsInDelivery(item) || !this.itemPassesProductFilter(item)) continue;
                funnelData[productId] ||= { awaiting: [], initiated: [], initiatedNow: [], started: [], ongoing: [], completed: [] };
                funnelData[productId].ongoing.push({ ...item, cycle: cycleCountMap.get(`${item.profileid}__${productId}`) || 1 });
            }
            // Same for initiated (operator 2026-12-24): `initiated` above keeps only those initiated inside the period,
            // so anyone initiated earlier was in no stage at all. Pre-process / D&I / Snooze read this one instead.
            for (const item of this.allMatchedProductsRaw) {
                const productId = item?.productref?.id;
                if (!productId || !item?.profileid || this.v3StatusOf(item) !== 'initiated' || !this.itemPassesProductFilter(item)) continue;
                funnelData[productId] ||= { awaiting: [], initiated: [], initiatedNow: [], started: [], ongoing: [], completed: [] };
                funnelData[productId].initiatedNow.push({ ...item, cycle: cycleCountMap.get(`${item.profileid}__${productId}`) || 1 });
            }
            // Overview "not started" pool (Overall / Eligible / Not Eligible / Purchased / Bonus / Add-on / This & Next
            // Month), operator 2026-11-25: one per participant per product when ANY cycle has no status — a new cycle
            // counts even while another cycle of the same product is ongoing (WiSH: Karpagambigai, Sanjeev, Sriram…).
            // Eligible also needs NO ongoing parallel product (another active product, or another cycle of the same
            // product ongoing). Everything else in the pool is Not Eligible, so Overall = Eligible + Not Eligible.
            const notStartedByKey = new Map<string, any>();
            for (const r of this.allMatchedProductsRaw) {
                const pid = r?.productref?.id;
                if (!pid || !r?.profileid) continue;
                if ((r?.status || '').toString().trim()) continue;
                const key = `${r.profileid}__${pid}`;
                // Prefer the record the dashboard already treats as current, else the first no-status one.
                if (!notStartedByKey.has(key) || this.latestRecordKeys.has(r.id || r.docid)) notStartedByKey.set(key, r);
            }
            for (const item of notStartedByKey.values()) {
                const productId = item.productref.id;
                if (!this.itemPassesProductFilter(item)) continue;
                const profileId = item.profileid;
                const isEligible = this.eligibilityChecks(item, false).every(check => check.ok);
                const tentativestart = item?.tentativestart || null;
                const packageId = item?.packageref?.id;

                (groupedAll[productId] ||= []).push(item);

                // Another product running: shown under Ongoing · Parallel product, not Not eligible.
                if (this.ongoingParallelFor(profileId, productId)) {
                    (groupedParallel[productId] ||= []).push(item);
                    continue;
                }

                if (isEligible) {
                    (groupedFiltered[productId] ||= []).push(item);

                    const today = new Date();
                    const endDate =
                        item['subscriptionend']?.toDate?.() ||
                        new Date(item['subscriptionend']);

                    if (endDate < today) {
                        (groupedNonActive[productId] ||= []).push(item);
                    }

                    if (tentativestart?.toDate) {
                        const d = tentativestart.toDate();
                        if (this.isDateInCurrentMonth(d)) {
                            (groupedThisMonth[productId] ||= []).push(item);
                        } else if (this.isDateInNextMonth(d)) {
                            (groupedNextMonth[productId] ||= []).push(item);
                        }
                    }

                    // Eligible = Purchased + Bonus + Add-on (disjoint, by package).
                    if (packageId && this.bonusPackageLookup[packageId]) {
                        (groupedBonus[productId] ||= []).push(item);
                    } else if (packageId && this.addonsPackageLookup[packageId]) {
                        (groupedAddons[productId] ||= []).push(item);
                    } else {
                        (groupedPurchased[productId] ||= []).push(item);
                    }
                } else {
                    (groupedNotEligible[productId] ||= []).push(item);
                }
            }

            // Delivered (operator 2026-11-19): EVERY completed record completed inside the period — earlier
            // cycles of a participant who has since started a new one, and discontinued customers, both count.
            // Cancelled / shifted records never reach completedRecordsRaw (status must be "completed").
            const cycleOrdinal = this.cycleOrdinalMap(this.completedRecordsRaw.concat(this.allMatchedProductsRaw));
            for (const item of this.completedRecordsRaw) {
                const productId = item?.productref?.id;
                if (!productId || !item?.profileid) continue;
                if (!this.itemPassesProductFilter(item)) continue;
                const completedDate = this.getDateFromFieldPublic(item?.statusdate?.['completed']);
                // An undated completion can't be placed in a period, so it counts only under All time
                // (operator 2026-12-22: it was showing under Last 30 days).
                if (!completedDate && this.dateRangeStart) continue;
                if (!this.isDateInRange(completedDate)) continue;
                if (!funnelData[productId]) {
                    funnelData[productId] = { awaiting: [], initiated: [], initiatedNow: [], started: [], ongoing: [], completed: [] };
                }
                funnelData[productId].completed.push({ ...item, cycle: cycleOrdinal.get(item.id || item.docid) || 1 });
            }

            // assign
            this.groupedStagePool = groupedStagePool;
            this.groupedAll = groupedAll;
            this.groupedFiltered = groupedFiltered;
            this.groupedThisMonth = groupedThisMonth;
            this.groupedNextMonth = groupedNextMonth;
            this.groupedBonus = groupedBonus;
            this.groupedAddons = groupedAddons;
            this.groupedPurchased = groupedPurchased;
            this.groupedNotEligible = groupedNotEligible;
            this.groupedParallel = groupedParallel;
            this.groupedNonActive = groupedNonActive;
            this.funnelData = funnelData;

            this.currentSelectedLabels = this.productFilterControl.value as string[] || [];
            this.populateActionableCohorts(this.currentSelectedLabels);
        } catch (err) {
            console.log("error apply date filter", err);
        }

        this.refreshSelectedProduct();

        this.populateActionableCohorts(this.productFilterControl.value as string[]);
    }

    getConversionRate(cardId: string): number {
        const funnel = this.getCardFunnel(cardId);
        return conversionRatePct(funnel.completed.length, this.getCardGroupedFiltered(cardId).length);
    }

    // ===== Stages loading (operator 2026-12-01: "click a product → stuck, then it loads again by itself") =====
    // The first pick started the appointments + forms feeds without waiting, built an empty-ish board, then every
    // feed emission re-ran selectProduct, which CLEARED the board before rebuilding it. Now: the first pick shows the
    // skeleton until both feeds have answered (max 20 s) and builds once; feed updates go through
    // refreshSelectedProduct(), which coalesces bursts and rebuilds in place without blanking the cards.
    private stageFeedsStarted = false;
    private formsFeedLoaded = false;
    private stageInitialLoad = false;
    private ticketFeedStarted = false;
    private selectRunId = 0;
    private stageRefreshTimer: any = null;

    /** Feed / filter updates call this instead of selectProduct: debounced, keeps the current cards on screen. */
    refreshSelectedProduct(): void {
        if (!this.selectedProductLabel || this.stageInitialLoad) return;
        clearTimeout(this.stageRefreshTimer);
        this.stageRefreshTimer = setTimeout(() => {
            if (this.selectedProductLabel) this.selectProduct(this.selectedProductLabel, true);
        }, 300);
    }

    private waitUntil(cond: () => boolean, maxMs: number): Promise<void> {
        return new Promise(resolve => {
            const t0 = Date.now();
            const tick = () => (cond() || Date.now() - t0 > maxMs) ? resolve() : setTimeout(tick, 150);
            tick();
        });
    }

    async selectProduct(product: string, refresh = false) {
        const runId = ++this.selectRunId;
        const switching = product !== this.selectedProductLabel;
        // A background refresh of the same product keeps the current cards until the rebuilt ones are ready.
        if (refresh && !switching) {
            return this.buildSelectedProduct(product, runId);
        }
        this.participantLoading = true;
        // Clear previous product's data immediately so stale cards don't show while loading
        this.productData = {
            eiStarterPack: { totalEligible: [], pastMonth: [], thisMonth: [], nextMonth: [], onBoarding: [], preprocess: [], diagnostics: [], implementation: [], reports: [], celebrationCall: [] },
            eiCustomSolutions: { totalEligible: [], thisMonth: [], nextMonth: [], onBoarding: [], diagnostics: [], implementation: [], review: [], celebrationCall: [] },
            criticalSupport: { totalEligible: [], request: [], preprocess: [], diagnostics: [], implementation: [], review: [], postForm: [], completion: [] },
            ctdAppointment: { totalEligible: [], aspiration: [], atcValidation: [], thirdForm: [], impactValuation: [], preVideoAsk: [], readyForDiagnostics: [], diagnostics: [], implementation1: [], implementation2: [], review: [], postVideoAsk: [], completion: [] }
        };
        const productId = this.getCardIdForProduct(product);
        this.selectedProductLabel = product;
        this.stages = this.stagesConfig[product] || [];

        this.ensureStageForms().finally(() => this.formsFeedLoaded = true);
        const feedsReady = () => !!this.loadingStates.appointments && this.formsFeedLoaded;
        if (!this.stageFeedsStarted) {
            this.stageFeedsStarted = true;
            this.stageInitialLoad = true;
            try {
                await this.filterAppointmentsByType('all', null);
            } catch (err) {
                console.error('Stages: this month\'s appointments failed to load', err);   // forms and history still build
            }
        }
        // Every pick (also a second click while the first still waits) holds the skeleton until both feeds answered.
        if (!feedsReady()) {
            this.stagesLoading = true;
            this.cdr.detectChanges();
            await this.waitUntil(feedsReady, 20000);
        }
        this.stageInitialLoad = false;
        // Show the skeleton, not an empty board, while this product's board is built (CTD also reads VideoAsk data).
        this.stagesLoading = true;
        this.cdr.detectChanges();
        if (product === 'Critical Support' && !this.ticketFeedStarted) {
            this.ticketFeedStarted = true;
            await this.fetchTicketRiseParticipants();
        }
        if (runId !== this.selectRunId) return; // a newer pick took over while we waited
        await this.buildSelectedProduct(product, runId);
    }

    /** Builds the Stages board for the selected product from the data already loaded. */
    private async buildSelectedProduct(product: string, runId: number): Promise<void> {
        const productId = this.getCardIdForProduct(product);
        await Promise.all([
            this.ensureStageForms(),
            this.ensureStageSessions((this.getCardFunnel(productId)?.ongoing || []).map((r: any) => this.v3Ppid(r))),
        ]);
        if (runId !== this.selectRunId) return; // another product was picked meanwhile
        if (product === 'EI Starter Pack') {
            this.selectedColumns = this.columns.eiStarterPack;
            await this.filterProductData('eiStarterPack', product, productId);
            await this.filterStageData('eiStarterPack');
        } else if (product === 'EI Solution') {
            await this.loadEiSequences(productId);
            if (runId !== this.selectRunId) return;
            this.selectedColumns = this.eiSequence ? this.eiBoard().map(b => b.col) : this.columns.eiCustomSolutions;
            await this.filterProductData('eiCustomSolutions', product, productId);
            await this.filterStageData('eiCustomSolutions');
        } else if (product === 'Critical Support') {
            this.selectedColumns = this.columns.criticalSupport;
            await this.filterProductData('criticalSupport', product, productId);
            await this.filterStageData('criticalSupport');
        } else if (product === 'CTD D&I (Appointment)') {
            this.selectedColumns = this.ctdColumns();
            await this.loadCtdVideoAsk(productId);
            await this.loadCtdVideoAskStatus(productId);   // before the build: placement reads the delivery sequence
            await this.filterProductData('ctdAppointment', product, productId);
            this.computeCtdReadyForDiagnostics();
            await this.filterStageData('ctdAppointment');
        }
        if (runId !== this.selectRunId) return;
        this.participantLoading = false;
        this.stagesLoading = false;
        this.cdr.detectChanges();
    }

    async filterAppointmentsByType(mode: string, appointmentTypeId: string): Promise<void> {
        this.journeyFlowLoading = true;
        this.cdr.detectChanges();

        return new Promise((resolve, reject) => {
            try {
                this.appointmentsSubscription?.unsubscribe();
                this.appointmentsSubscription = new Subscription();

                const monthStart = new Date(
                    this.selectedMonth.getFullYear(),
                    this.selectedMonth.getMonth(),
                    1
                );
                monthStart.setHours(0, 0, 0, 0);

                const monthEnd = new Date(
                    this.selectedMonth.getFullYear(),
                    this.selectedMonth.getMonth() + 1,
                    0
                );
                monthEnd.setHours(23, 59, 59, 999);

                const startTimestamp = Timestamp.fromDate(monthStart);
                const endTimestamp = Timestamp.fromDate(monthEnd);

                let q: any;
                if (mode === 'all') {
                    q = query(
                        collection(this.firestore, "appointments"),
                        where("cancelled", "==", false),
                        where("starttime", ">=", startTimestamp),
                        where("starttime", "<=", endTimestamp)
                    );
                } else if (mode === 'custom') {
                    q = query(
                        collection(this.firestore, "appointments"),
                        where("cancelled", "==", false),
                        where("starttime", ">=", startTimestamp),
                        where("starttime", "<=", endTimestamp),
                        where(
                            "appointment",
                            "==",
                            doc(this.firestore, `/appointmenttype/${appointmentTypeId}`)
                        )
                    );
                }

                const sub = collectionData(q, { idField: 'id' })
                    .subscribe({
                        next: async (appointmentsSnap: any[]) => {
                            let updatedAppointments = [...appointmentsSnap];
                            await Promise.all(
                                updatedAppointments.map(async (appointment: any) => {
                                    appointment.appointmentTypeName = await this.resolveAppointmentType(appointment);
                                })
                            );

                            const enrolmentById = new Map<any, any>();
                            for (const p of this.allMatchedProductsRaw) if (!enrolmentById.has(p.docid)) enrolmentById.set(p.docid, p);
                            updatedAppointments = updatedAppointments.map((app: any) => {
                                const matchedProduct = enrolmentById.get(app.participantproductid);
                                return {
                                    ...matchedProduct,
                                    ...app
                                };
                            });

                            const hasChanges = this.allAppointments !== updatedAppointments;
                            if (hasChanges) {
                                // Keep the submitted forms (formsByClient) alongside: replacing the list with
                                // appointments only dropped every form stage until the forms feed fired again.
                                this.loadedAppointments = updatedAppointments;
                                this.allAppointments = [...updatedAppointments, ...this.loadedForms];

                                this.refreshSelectedProduct();
                                this.cdr.detectChanges();
                            }
                            this.loadingStates.appointments = true;
                            this.journeyFlowLoading = false;
                            resolve();
                        },
                        error: (err) => {
                            const denied = err?.code === 'permission-denied' ||
                                /permission|insufficient/i.test(err?.message || '');
                            if (denied) {
                                console.warn("Appointments not accessible for this role; degrading gracefully.", err);
                                this.appointmentsAccessible = false;
                                this.loadedAppointments = [];
                                this.allAppointments = [...this.loadedForms];
                            } else {
                                console.error("Error loading appointments:", err);
                            }
                            this.loadingStates.appointments = true;
                            this.journeyFlowLoading = false;
                            this.cdr.detectChanges();
                            resolve();
                        }
                    });
                this.appointmentsSubscription.add(sub);
            } catch (error) {
                console.error("Error loading appointments:", error);
                this.loadingStates.appointments = true;
                this.journeyFlowLoading = false;
                this.cdr.detectChanges();
                reject(error);
            }
        });
    }

    async filterProductData(productType: string, product: string, productId: string) {
        let productData: any = {
            eiStarterPack: {
                totalEligible: [], pastMonth: [], thisMonth: [], nextMonth: [], onBoarding: [], preprocess: [], diagnostics: [],
                implementation: [], reports: [], celebrationCall: []
            },
            eiCustomSolutions: {
                totalEligible: [], thisMonth: [], nextMonth: [], onBoarding: [], diagnostics: [], implementation: [],
                review: [], celebrationCall: []
            },
            criticalSupport: {
                totalEligible: [], request: this.ticketRequest.length ? this.ticketRequest : [],
                preprocess: [], diagnostics: [], implementation: [], review: [], postForm: [], completion: []
            },
            ctdAppointment: {
                totalEligible: [], aspiration: [], atcValidation: [], thirdForm: [], impactValuation: [], preVideoAsk: [], readyForDiagnostics: [], diagnostics: [], implementation1: [], implementation2: [], review: [], postVideoAsk: [], completion: []
            }
        };

        this.selectedProductType = productType;
        const allAppointments = this.allAppointments;
        try {
            // Stage pool, not the overview's Eligible: it still holds initiated products.
            const productItemsAll = this.getCardProductIds(productId).flatMap((pid) => this.groupedStagePool[pid] || []);

            const totalEligible = productItemsAll.filter(data => {
                const status = (data?.status || '').toString().toLowerCase().trim();
                const mode = (this.mapMetaData?.[data?.profileid]?.['participantmode'] || '')
                    .toString().toLowerCase().trim();
                const modeAllowed = !this.excludedModes.has(mode); 
                return modeAllowed && (!status || status === 'initiated')
                    && (productType !== 'eiCustomSolutions' || this.inEiSequence(data));
            });

            if (this.selectedProductType === 'criticalSupport') {
                productData.criticalSupport.totalEligible = [...totalEligible];
            }
            else if (this.selectedProductType === 'eiStarterPack') {
                productData.eiStarterPack.totalEligible.push(...totalEligible);
            }
            else if (this.selectedProductType === 'eiCustomSolutions') {
                productData.eiCustomSolutions.totalEligible.push(...totalEligible);
            }
            else if (this.selectedProductType === 'ctdAppointment') {
                productData.ctdAppointment.totalEligible.push(...totalEligible.filter(i => this.inCtdCycle(i)));
            }

            // Past / This / Next Month columns: not-started products by the tentative start set in journey
            // planning (participantsproduct.tentativestart), by calendar month from today. A view of Total Eligible,
            // not a move out of it — they stay there too, so Onboarding's Waiting pool is unchanged.
            const monthBuckets = productData[this.selectedProductType];
            if (this.selectedProductType === 'eiStarterPack' || this.selectedProductType === 'eiCustomSolutions') {
                for (const item of totalEligible) {
                    const bucket = this.tentativeStartMonthBucket(item?.tentativestart);
                    if (bucket && monthBuckets[bucket]) monthBuckets[bucket].push(item);
                }
            }

            // Total Eligible
            const ongoingData = this.getCardFunnel(productId)?.ongoing || [];

            for (let data of ongoingData) {
                if (productType === 'ctdAppointment' && !this.inCtdCycle(data)) continue;
                if (productType === 'eiCustomSolutions' && !this.inEiSequence(data)) continue;
                const appointments = this.stageSessionsOf(this.v3Ppid(data));

                const attendedAppointments = appointments.filter(app => app.attended === true || app.status === 'submitted');
                let mergedData = {
                    ...data,
                    enrolmentid: this.v3Ppid(data),   // spreading the session over the record replaces docid
                    allappointments: appointments
                };

                if (productType === 'eiCustomSolutions' && this.eiSequence) {
                    // Furthest done step of the enrolment's own delivery sequence, like CTD (2026-12-16).
                    const step = this.eiFurthestStep(attendedAppointments, data);
                    const board = productData.eiCustomSolutions;
                    (board[step?.key || 'totalEligible'] ||= []).push({ ...mergedData, ...(step?.app || {}), enrolmentid: mergedData.enrolmentid });
                    continue;
                }

                if (attendedAppointments.length === 0) {
                    if (this.selectedProductType === 'criticalSupport') {
                        productData.criticalSupport.totalEligible.push(mergedData);
                    } else if (this.selectedProductType === 'eiStarterPack') {
                        productData.eiStarterPack.totalEligible.push(mergedData);
                    } else if (this.selectedProductType === 'eiCustomSolutions') {
                        productData.eiCustomSolutions.totalEligible.push(mergedData);
                    } else if (this.selectedProductType === 'ctdAppointment') {
                        // No form / appointment yet, but a VideoAsk may already be answered.
                        const step = this.ctdFurthestStep([], this.ctdVaProgress(data));
                        (step ? productData.ctdAppointment[step.key] : productData.ctdAppointment.totalEligible).push({ ...mergedData, enrolmentid: data.docid });
                    }
                }
                else if (attendedAppointments.length > 0) {
                    // ========================= EI CUSTOM SOLUTIONS =========================
                    if (this.selectedProductType === 'eiCustomSolutions') {
                        const reviewAppointment = attendedAppointments.find(app =>
                            app.appointmentTypeName?.toLowerCase() === `ei review`
                        );
                        const implementationAppointment = attendedAppointments.find(app =>
                            app.appointmentTypeName?.toLowerCase() === `ei implementation`
                        );
                        const diagnosticsAppointment = attendedAppointments.find(app =>
                            app.appointmentTypeName?.toLowerCase() === `ei diagnostics`
                        );
                        const onboardedAppointment = attendedAppointments.find(app =>
                            app.appointmentTypeName?.toLowerCase() === `ei welcome call`
                        );

                        if (reviewAppointment) {
                            productData.eiCustomSolutions.review.push({
                                ...mergedData,
                                ...reviewAppointment
                            });
                        } else if (implementationAppointment) {
                            productData.eiCustomSolutions.implementation.push({
                                ...mergedData,
                                ...implementationAppointment
                            });
                        } else if (diagnosticsAppointment) {
                            productData.eiCustomSolutions.diagnostics.push({
                                ...mergedData,
                                ...diagnosticsAppointment
                            });
                        } else if (onboardedAppointment) {
                            productData.eiCustomSolutions.onBoarding.push({
                                ...mergedData,
                                ...onboardedAppointment
                            });
                        } else {
                            productData.eiCustomSolutions.totalEligible.push(mergedData);   // attended only a type that has no column here: keep them on the board
                        }
                    }
                    // ========================= EI STARTER PACK =========================
                    else if (this.selectedProductType === 'eiStarterPack') {
                        const reportAppointment = attendedAppointments.find(app =>
                            app.formname?.toLowerCase() === `${product.toLowerCase()} post session check-in`
                        );
                        const implementationAppointment = attendedAppointments.find(app =>
                            app.appointmentTypeName?.toLowerCase() === `${product.toLowerCase()} implementation`
                        );
                        const diagnosticsAppointment = attendedAppointments.find(app =>
                            app.appointmentTypeName?.toLowerCase() === `${product.toLowerCase()} diagnostics`
                        );
                        const welcomeCallAppointment = attendedAppointments.find(app =>
                            app.appointmentTypeName?.toLowerCase() === `${product.toLowerCase()} welcome call`
                        );

                        if (reportAppointment) {
                            productData.eiStarterPack.reports.push({
                                ...mergedData,
                                ...reportAppointment
                            });
                        } else if (implementationAppointment) {
                            productData.eiStarterPack.implementation.push({
                                ...mergedData,
                                ...(implementationAppointment)
                            });
                        } else if (diagnosticsAppointment) {
                            productData.eiStarterPack.diagnostics.push({
                                ...mergedData,
                                ...(diagnosticsAppointment)
                            });
                        } else if (welcomeCallAppointment) {
                            productData.eiStarterPack.onBoarding.push({ 
                                ...mergedData,
                                 ...welcomeCallAppointment
                                 });
                        } else {
                            productData.eiStarterPack.totalEligible.push(mergedData);   // attended only a type that has no column here: keep them on the board
                        }
                    }
                    // ========================= CRITICAL SUPPORT =========================
                    else if (this.selectedProductType === 'criticalSupport') {
                        const postprocessAppointment = attendedAppointments.find(app =>
                            app.formname?.toLowerCase() === 'critical support post form'
                        );
                        const reviewAppointment = attendedAppointments.find(app =>
                            ['critical support review', 'critical support mid review'].includes(app.appointmentTypeName?.toLowerCase())
                        );
                        const implementationAppointment = attendedAppointments.find(app =>
                            app.appointmentTypeName?.toLowerCase() === 'critical support implementation'
                        );
                        const diagnosticsAppointment = attendedAppointments.find(app =>
                            app.appointmentTypeName?.toLowerCase() === 'critical support diagnostics'
                        );
                        const preprocessAppointment = attendedAppointments.find(app =>
                            app.formname?.toLowerCase() === 'critical support pre form'
                        );


                        if (postprocessAppointment) {
                            productData.criticalSupport.postForm.push({
                                ...mergedData,
                                ...postprocessAppointment
                            });
                        } else if (reviewAppointment) {
                            productData.criticalSupport.review.push({
                                ...mergedData,
                                ...reviewAppointment
                            });
                        } else if (implementationAppointment) {
                            productData.criticalSupport.implementation.push({
                                ...mergedData,
                                ...implementationAppointment
                            });
                        } else if (diagnosticsAppointment) {
                            productData.criticalSupport.diagnostics.push({
                                ...mergedData,
                                ...diagnosticsAppointment
                            });
                        } else if (preprocessAppointment) {
                            productData.criticalSupport.preprocess.push({
                                ...mergedData,
                                ...preprocessAppointment
                            });
                        } else {
                            productData.criticalSupport.totalEligible.push(mergedData);   // attended only a type that has no column here: keep them on the board
                        }
                    }
                    // ========================= CTD D&I (APPOINTMENT) =========================
                    // Furthest done step wins, in the cycle's delivery order: 4 forms (submitted), then
                    // Diagnostics, Implementation ×2, Review (attended). Alias types fold in via ctdStageType.
                    else if (this.selectedProductType === 'ctdAppointment') {
                        const step = this.ctdFurthestStep(attendedAppointments, this.ctdVaProgress(data));
                        const target = step ? productData.ctdAppointment[step.key] : productData.ctdAppointment.totalEligible;
                        // The form / appointment spread overwrites docid with ITS id — keep the enrolment's (enrolmentid),
                        // which the VideoAsk status and Diagnostics Waiting look up (operator 2026-12-01, Nitish Nischal).
                        target.push(step?.app ? { ...mergedData, ...step.app, enrolmentid: data.docid } : { ...mergedData, enrolmentid: data.docid });
                    }
                }
            }

            // ========================= COMPLETED DATA =========================
            const completedData = this.getCardFunnel(productId)?.completed || [];

            for (let data of completedData) {
                let appointments = Array.from(allAppointments.values() || [])
                    .filter((app: any) => app.participantproductid === data.docid);
                data = {
                    ...data,
                    allappointments: appointments
                };

                if (productType === 'eiStarterPack') {
                    productData.eiStarterPack.celebrationCall.push(data);
                } else if (productType === 'criticalSupport') {
                    productData.criticalSupport.completion.push(data);
                } else if (productType === 'eiCustomSolutions') {
                    if (this.inEiSequence(data)) productData.eiCustomSolutions.celebrationCall.push(data);
                } else if (productType === 'ctdAppointment') {
                    if (this.inCtdCycle(data)) productData.ctdAppointment.completion.push(data);
                }
            }
            if (productType === 'ctdAppointment') {
                productData.ctdAppointment.readyForDiagnostics = [
                    ...productData.ctdAppointment.impactValuation, ...productData.ctdAppointment.preVideoAsk];
            }
            if (productType === 'eiCustomSolutions') this.eiReady = this.buildEiReady(productData.eiCustomSolutions);
            this.productData[productType] = productData[productType];   // only this product's board
            this.updateFilteredCards();
        } catch (err) {
            console.log("error filtering data", err);
        }
    }

    handleMonthCategory(itemMonth: number, itemYear: number, data: any, allappointments: any, productData: any, productType: string) {
        let mergedData: any;
        if (allappointments !== null && allappointments?.length > 0) {
            mergedData = { ...data, allappointments: allappointments }
        } else {
            mergedData = data;
        }

        if (itemMonth === this.currentMonth && itemYear === this.currentYear) {
            productData[productType].thisMonth.push(mergedData);
        } else if (
            (itemMonth === this.currentMonth - 1 && itemYear === this.currentYear) ||
            (this.currentMonth === 0 && itemMonth === 11 && itemYear === this.currentYear - 1)
        ) {
            productData[productType].pastMonth.push(mergedData);
        } else if (
            (itemMonth === this.currentMonth + 1 && itemYear === this.currentYear) ||
            (this.currentMonth === 11 && itemMonth === 0 && itemYear === this.currentYear + 1)
        ) {
            productData[productType].nextMonth.push(mergedData);
        } else productData[productType].totalEligible.push(mergedData);
    }

    async fetchTicketRiseParticipants() {
        this.ticketRequestSubscription?.unsubscribe();
        this.ticketRequestSubscription = new Subscription();

        const ticketQuery = query(
            collection(this.firestore, 'clientissue'),
            where('category', '==', 'Critical Support'),
            where('status.status', '==', 'Open')
        );

        const sub = collectionData(ticketQuery, {
            idField: 'id'
        }).subscribe({
            next: (participantTickets: any) => {
                this.ticketRequest = participantTickets;
                this.refreshSelectedProduct();
            },
            error: (err: any) => console.error('Critical Support tickets failed to load:', err),
        });
        this.ticketRequestSubscription.add(sub);
    }

    /** The two halves of allAppointments, kept apart so either live feed can refresh without losing the other. */
    private loadedAppointments: any[] = [];
    private loadedForms: any[] = [];

    /** Submitted / pending forms per chunk of enrolments; loadedForms is all of them together. */
    private formsByChunk: any[][] = [];
    private formsRequested = new Set<string>();

    /**
     * Live forms of every enrolment now initiated or in delivery (the only ones a stage column places by form).
     * Safe to call often: only enrolments not asked for yet are queried, so someone who goes into delivery later,
     * or a product picked before the enrolments arrived, still gets their forms. One failing query costs only its
     * own people — it used to take every form on the board with it. Resolves when the new queries have answered.
     */
    private async ensureStageForms(): Promise<void> {
        const ids = [...new Set((this.allMatchedProductsRaw || [])
            .filter((r: any) => this.v3IsInDelivery(r) || this.v3StatusOf(r) === 'initiated')
            .map((r: any) => this.v3Ppid(r)))]
            .filter(id => id && !this.formsRequested.has(id));
        if (!ids.length) return;
        this.formsSubscription ??= new Subscription();
        const answers: Promise<void>[] = [];
        for (let i = 0; i < ids.length; i += 30) {
            const chunk = ids.slice(i, i + 30);
            chunk.forEach(id => this.formsRequested.add(id));
            const at = this.formsByChunk.push([]) - 1;
            answers.push(new Promise<void>(resolve => {
                const feed = runInInjectionContext(this.injector, () => collectionData(query(
                    collection(this.firestoreForms, 'formsByClient'),
                    where('participantproductid', 'in', chunk)
                ), { idField: 'id' }));
                this.formsSubscription.add(feed.subscribe({
                    next: (docs: any[]) => {
                        this.formsByChunk[at] = docs.map(d => this.asStageForm(d));
                        this.loadedForms = this.formsByChunk.flat();
                        this.allAppointments = [...this.loadedAppointments, ...this.loadedForms];
                        resolve();
                        this.refreshSelectedProduct();   // ignored while the first load is still holding the skeleton
                    },
                    error: (err: any) => { console.error('Forms feed (formsByClient) failed:', err); resolve(); },
                }));
            }));
        }
        await Promise.race([Promise.all(answers), new Promise(done => setTimeout(done, 20000))]);
    }

    private asStageForm(data: any): any {
        return { ...data, formDocId: data?.docid, status: data?.date ? 'submitted' : 'pending', appointmentstart: data?.date || null };
    }

    /** All sessions of these enrolments, whatever the month, into the shared v3 appointment cache. */
    private async ensureStageSessions(ids: string[]): Promise<void> {
        const missing = ids.filter(id => id && !this.v3ApptDone.has(id));
        if (!missing.length) return;
        try {
            const got = await this.fetchAppointments(missing);
            for (const id of missing) {
                this.v3Appts.set(id, got.get(id) || []);
                this.v3ApptDone.add(id);
            }
            this.v3ApptVersion++;
            this.v3RefreshLists();
        } catch (err) {
            // Roles without access to appointments: the board falls back to what the month feed gave.
            console.warn('Stages: session history not available', err);
        }
    }

    /**
     * One enrolment's sessions (newest first, cancelled ones left out) plus its forms. The board's own feed holds this
     * calendar month only, so a person whose last session was last month used to drop back to Total Eligible.
     */
    private stageSessionsOf(ppid: string): any[] {
        const byId = new Map<string, any>();
        for (const a of this.v3Appts.get(ppid) || []) byId.set(a['id'], a);
        for (const a of this.loadedAppointments) if (a?.participantproductid === ppid) byId.set(a['id'], a);   // live copy wins
        const at = (a: any) => this.toDateOrNull(a?.['starttime'])?.getTime() ?? 0;
        const sessions = [...byId.values()].filter(a => a['cancelled'] !== true)
            .map(a => ({ ...a, appointmentTypeName: a['appointmentTypeName'] || this.resolveAppointmentType(a) }))
            .sort((a, b) => at(b) - at(a));
        return [...sessions, ...this.loadedForms.filter(f => f?.participantproductid === ppid)];
    }

    /** Status text of a stage card. A Request card is a support ticket, whose status is an object ({ status, date }). */
    /** Status tag on a Stages card: an initiated person shows their phase (Pre-process), an empty status shows No status. */
    stageCardTag(c: any): string {
        const st = this.stageCardStatus(c);
        const id = c?.participantproductid || c?.docid || c?.id;
        const rec = st ? c : (this.recordsByProfile.get(c?.profileid || c?.clientid) || []).find(r => this.v3Ppid(r) === id);
        if (this.v3StatusOf(rec) === 'initiated') return this.v3PhaseLabel({ ...rec, docid: id });
        return st || this.stageCardStatus(rec) || 'No status';
    }

    stageCardStatus(c: any): string {
        const st = c?.status;
        return st && typeof st === 'object' ? 'Ticket ' + (st.status || 'open').toString().toLowerCase() : (st || '').toString();
    }

    /** People whose furthest step is this column, minus those already shown above as Scheduled in it. */
    stageReachedCards(col: string, i: number): any[] {
        const key = col.toLowerCase().trim();
        const shown = new Set((this.stageData?.[key]?.all || []).map((a: any) => this.getStageModalProfileId(a)));
        return (this.filteredCardsMap[i] || []).filter((c: any) => !shown.has(c?.profileid || c?.clientid));
    }

    getAppointmentsByStage(stage: string, appointments: any[]) {
        if (!appointments?.length) return [];

        return appointments.filter(app => {
            let typeName = '';
            if (app?.appointmentTypeName) {
                typeName = app.appointmentTypeName;
            } else if (app?.formname === 'Critical Support Pre Form') {
                typeName = 'Pre-Process';
            } else if (app?.formname === 'Critical Support Post Form') {
                typeName = 'Post-Process Form';
            } else if (app?.formname === 'EI Starter Pack Post Session Check-in') {
                typeName = 'Post Session Check-in';
            }
            return typeName.toLowerCase().includes(stage.toLowerCase());
        });
    }

    getAppointmentDisplay(appointment: any) {
        if (!appointment) return null;
        if (appointment?.date) {
            return {
                label: 'Submitted:',
                start: this.formatDateTime(appointment.date),
                end: null
            };
        }

        return {
            label: 'Start:',
            start: appointment?.appointmentstart
                ? this.formatDateTime(appointment.appointmentstart)
                : null,
            end: appointment?.appointmentend
                ? this.formatDateTime(appointment.appointmentend)
                : null
        };
    }

    getStyleStatusClass(app: any): string {
        return appointmentStatusClass(app);
    }

    getFullStageName(c: any, stage: string) {
        const productName = this.mapProductName?.[c?.productref?.id] || '';
        return `${productName} ${stage}`;
    }

    resolveAppointmentType(appointment: any) {
        // If it's from forms
        if (appointment?.formid) {
            if (appointment?.formname === 'Critical Support Pre Form') return 'Pre-Process';
            else if (appointment?.formname === 'Critical Support Post Form') return 'Post-Process Form';
            else if (appointment?.formname === 'Post Session Check-in') return 'Post Session Check-in';
        }
        // Normal appointment flow
        const id = appointment?.appointment?.id;
        const match = this.mappedAppointmentTypes.find(x => x.id === id);

        return match?.appointmenttype;
    }

    async filterStageData(product: string) {
        let stageConfig = [];
        this.stageAppointmentTypeMap = {}; // NEW — reset before repopulating

        if (product === 'criticalSupport') {
            stageConfig = [
                { key: 'diagnostics', appointmentType: 'Critical Support Diagnostics' },
                { key: 'implementation', appointmentType: 'Critical Support Implementation' },
                { key: 'review', appointmentType: 'Critical Support Review' }
            ];
        } else if (product === 'eiStarterPack') {
            stageConfig = [
                { key: 'onboarding', appointmentType: 'EI Starter Pack Welcome Call' },
                { key: 'diagnostics', appointmentType: 'EI Starter Pack Diagnostics' },
                { key: 'implementation', appointmentType: 'EI Starter Pack Implementation' },
                { key: 'celebration call', appointmentType: 'EI Starter Pack Celebration Call' }
            ];
        } else if (product === 'eiCustomSolutions' && this.eiSequence) {
            this.buildEiStageData();
            return;
        } else if (product === 'eiCustomSolutions') {
            stageConfig = [
                { key: 'onboarding', appointmentType: 'EI Welcome Call' },
                { key: 'diagnostics', appointmentType: 'EI Diagnostics' },
                { key: 'implementation', appointmentType: 'EI Implementation' },
                { key: 'review', appointmentType: 'EI Review' },
                { key: 'celebration call', appointmentType: 'EI Celebration Call' }
            ];
        } else if (product === 'ctdAppointment') {
            this.buildCtdStageData();
            return;
        }

        stageConfig.forEach(stage => {
            this.stageData[stage.key] = this.filterAppointmentsForStage(stage.appointmentType);
            this.stageAppointmentTypeMap[stage.key] = stage.appointmentType; 
        });
    }

    /** Stages search box: does this participant's name contain the typed text? Empty box matches everyone. */
    private matchesStageSearch(profileId: string): boolean {
        const q = (this.searchText || '').toLowerCase().trim();
        if (!q) return true;
        return (this.mapMetaData?.[profileId]?.name || '').toLowerCase().includes(q);
    }

    /** Scheduled appointments of a stage column, narrowed by the Stages search box. */
    getStageScheduledCards(stageKey: string): any[] {
        return (this.stageData?.[stageKey]?.all || []).filter((app: any) => this.matchesStageSearch(this.getStageModalProfileId(app)));
    }

    getNotScheduledCards(stageKey: string, applySearch = true): any[] {
        const cards = this.getNotScheduledCardsAll(stageKey);
        return applySearch ? cards.filter((c: any) => this.matchesStageSearch(c?.profileid || c?.clientid)) : cards;
    }

    private getNotScheduledCardsAll(stageKey: string): any[] {
        const productType = this.selectedProductType;
        const populationSourceKey = this.stagePopulationSource[productType]?.[stageKey];
        const appointmentTypeName = this.stageAppointmentTypeMap[stageKey];

        // EI Solution on a delivery sequence: whoever finished the step before this column.
        const eiPool = productType === 'eiCustomSolutions' && this.eiSequence && stageKey !== 'onboarding' ? (this.eiReady[stageKey] || []) : null;
        if ((!populationSourceKey && !eiPool) || !appointmentTypeName) return [];

        let populationPool = eiPool || this.productData?.[productType]?.[populationSourceKey] || [];

        if (stageKey === 'onboarding') {
            return populationPool.filter((card: any) => {
                const status = (card?.status || '').toString().toLowerCase().trim();
                const isNotInitiated = !status;
                const isNotScheduled = !card?.productonboarding && !card?.productonboardingscheduled;
                return isNotInitiated && isNotScheduled;
            });
        }

        // CTD: booked = a scheduled (not attended, not cancelled) appointment in this very column. The generic
        // "any appointment of the type" test would hide everyone waiting for their 2nd Implementation.
        const bookedProfileIds = productType === 'ctdAppointment' || eiPool
            ? new Set<string>((this.stageData?.[stageKey]?.all || []).map((a: any) => this.getStageModalProfileId(a)).filter(Boolean))
            : this.getBookedProfileIdsForAppointmentType(appointmentTypeName);
        const now = Date.now();
        return populationPool.filter((card: any) => {
            const profileId = card?.profileid || card?.clientid;
            // Booked for a later month: not on this month's board, but not waiting to be booked either.
            const bookedLater = !!card?.enrolmentid && (card.allappointments || []).some((a: any) => !a?.formid && !a?.attended
                && this.ctdStageType(a?.appointmentTypeName) === appointmentTypeName && (this.toDateOrNull(a?.starttime)?.getTime() ?? 0) > now);
            const alreadyHasAppointment = profileId ? bookedProfileIds.has(profileId) : false;
            return !alreadyHasAppointment && !bookedLater;
        });
    }

    getScheduledOnboardingCards(): any[] {
        const productType = this.selectedProductType;
        const populationSourceKey = this.stagePopulationSource[productType]?.['onboarding'];
        if (!populationSourceKey) return [];

        const populationPool = this.productData?.[productType]?.[populationSourceKey] || [];
        return populationPool
            .filter((card: any) => !!card?.productonboarding || !!card?.productonboardingscheduled)
            .filter((card: any) => this.matchesStageSearch(card?.profileid || card?.clientid))
            .map((card: any) => {
                const hostRef = card?.productonboardedby?.[0];
                const hostId = (hostRef?.id || hostRef?.path?.split('/')?.pop()) ?? null;
                return {
                    ...card,
                    scheduledSlot: card.productonboardingscheduled,
                    hostName: hostId ? (this.mapprofile[hostId] || this.mapMetaData[hostId]?.['name'] || 'Unassigned') : 'Unassigned',
                };
            });
    }

    getStageCompletedCards(stageKey: string): any[] {
        const productType = this.selectedProductType;
        const appointmentCompleted = this.stageData?.[stageKey]?.completed || [];

        // On a delivery sequence the completed EI products have their own Completion column.
        const isTerminalStage = this.terminalStageKey[productType] === stageKey && !(productType === 'eiCustomSolutions' && this.eiSequence);
        if (!isTerminalStage) {
            return appointmentCompleted;
        }

        const productCompletedKey = productType === 'criticalSupport' ? 'completion' : 'celebrationCall';
        const productCompleted = this.productData?.[productType]?.[productCompletedKey] || [];

        const seen = new Set<string>();
        const merged: any[] = [];

        for (const c of productCompleted) {
            const pid = c?.profileid || c?.clientid;
            if (pid) {
                if (seen.has(pid)) continue;
                seen.add(pid);
            }
            merged.push(c);
        }
        for (const a of appointmentCompleted) {
            const pid = a?.profileid || a?.clientid || a?.bookedby?.id;
            if (pid) {
                if (seen.has(pid)) continue;
                seen.add(pid);
            }
            merged.push(a);
        }
        return merged;
    }

    private getBookedProfileIdsForAppointmentType(appointmentTypeName: string): Set<string> {
        const bookedProfileIds = new Set<string>();
        for (const appointment of this.allAppointments) {
            const isMatchingType = this.ctdStageType(appointment.appointmentTypeName) === appointmentTypeName;
            if (!isMatchingType) continue;
            const profileId = appointment.profileid || appointment.clientid || appointment.bookedby?.id;
            if (profileId) bookedProfileIds.add(profileId);
        }
        return bookedProfileIds;
    }

    /**
     * CTD has two extra appointment types that belong to an existing stage. Fold them in so
     * "CTD Implementation Appointment" counts as Implementation and "CTD Review/Validation" as Review.
     * Every other type name passes through unchanged, so other products are not affected.
     */
    private static readonly CTD_STAGE_ALIASES: Record<string, string> = {
        'CTD Implementation Appointment': 'CTD Implementation',
        'CTD Review/Validation': 'CTD Review',
    };
    ctdStageType(appointmentTypeName: string): string {
        return DeliveryDashboardClone2Component.CTD_STAGE_ALIASES[appointmentTypeName] ?? appointmentTypeName;
    }

    // ===== CTD D&I (Appointment): two delivery versions (operator 2026-11-19) =====
    // 1st Cycle:  CTD Aspiration Form → ATC Understanding Validation → My Evolution Wishlist → CTD – Impact Valuation
    //             Activity (forms) → CTD Diagnostics → CTD Implementation → CTD Implementation → CTD Review (appointments)
    // Next Cycle: same, with My Pocket ATC as the third form.
    // The version comes from the enrolment's participantsproduct.deliverytype ("1st Cycle"; empty counts as 1st Cycle).
    ctdCycle: 'first' | 'next' = 'first';

    setCtdCycle(cycle: 'first' | 'next'): void {
        if (this.ctdCycle === cycle) return;
        this.ctdCycle = cycle;
        this.stageTabFilter = {};
        if (this.selectedProductLabel === 'CTD D&I (Appointment)') this.selectProduct(this.selectedProductLabel);
    }

    /** Is this enrolment on the CTD version the toggle shows? */
    inCtdCycle(item: any): boolean {
        const t = (item?.deliverytype || '').toString().toLowerCase().trim();
        const isFirst = !t || t.includes('1st') || t.includes('first');
        return this.ctdCycle === 'first' ? isFirst : !isFirst;
    }

    private ctdThirdFormName(): string {
        return this.ctdCycle === 'first' ? 'My Evolution Wishlist' : 'My Pocket ATC';
    }

    ctdColumns(): string[] {
        return ['Total Eligible', 'Aspiration Form', 'ATC Understanding Validation', this.ctdThirdFormName(),
            'Impact Valuation Activity', 'Pre Video Ask', 'Diagnostics', 'Implementation 1', 'Implementation 2', 'Review',
            'Post Video Ask', 'Completion'];
    }

    /** Form names compared without case, spacing or dash style ("CTD – Impact…" = "CTD - Impact…"). */
    private normFormName(name: any): string {
        return (name || '').toString().toLowerCase().replace(/[\u2010-\u2015-]/g, '-').replace(/\s+/g, ' ').trim();
    }

    private ctdFormSteps(): { key: string; form: string }[] {
        return [
            { key: 'aspiration', form: 'CTD Aspiration Form' },
            { key: 'atcValidation', form: 'ATC Understanding Validation' },
            { key: 'thirdForm', form: this.ctdThirdFormName() },
            { key: 'impactValuation', form: 'CTD – Impact Valuation Activity' },
        ];
    }

    // ===== CTD VideoAsk steps (operator 2026-11-27) =====
    // The CTD D&I (Appointment) delivery sequence (productToDeliverySequence) gained arenavideoask steps on 25 Nov:
    // 3 before the first appointment ("CTD Pre video ask 01–03") and 4 after the last ("CTD Post video ask 01–04").
    // Which VideoAsk is Pre / Post is read from the sequence, so swapping a VideoAsk needs no code change.
    // Answers live in participantvideoask (videoaskid + participantproductid; older answers only carry profileid).
    private ctdVideoAskIds: { pre: Set<string>; post: Set<string> } | null = null;
    /** Pre / Post VideoAsks in delivery-sequence order, with their arenavideoask titles — drawn on the cards. */
    ctdVideoAskMeta: { pre: { id: string; title: string }[]; post: { id: string; title: string }[] } = { pre: [], post: [] };
    /** participantproductid → videoaskId → delivery status of that step (participantdeliverysequence). */
    private ctdVideoAskStatus = new Map<string, Map<string, string>>();
    /** participantproductid → videoaskIds recorded in the app but never uploaded (placeholder answer, no videoaskid). */
    private ctdVideoAskPending = new Map<string, Set<string>>();
    private ctdVaRowsCache = new Map<string, { title: string; done: boolean; pending: boolean; status: string }[]>();
    private ctdVideoAnswers = new Map<string, { pre: Set<string>; post: Set<string> }>();

    private async loadCtdVideoAsk(productId: string): Promise<void> {
        // No CTD product card (or a merged 'group:' id) → no single products doc to read the sequence from.
        if (!productId || productId.startsWith('group:')) return;
        try {
            if (!this.ctdVideoAskIds) {
                const pre = new Set<string>();
                const post = new Set<string>();
                const preOrder: string[] = [];
                const postOrder: string[] = [];
                const snap = await runInInjectionContext(this.injector, () => getDocs(query(
                    collection(this.firestore, 'productToDeliverySequence'),
                    where('product', '==', doc(this.firestore, 'products', productId)))));
                for (const d of snap.docs) {
                    for (const opt of (d.data()['deliveryoptions'] || [])) {
                        const paths: string[] = (opt?.deliverysequence || []).map((x: any) => (x?.activity?.path || '').toString());
                        const isAppt = (p: string) => p.startsWith('appointmenttype/');
                        const first = paths.findIndex(isAppt);
                        if (first < 0) continue; // e.g. the "Test" option — no appointments, no Pre / Post split
                        let last = first;
                        paths.forEach((p, i) => { if (isAppt(p)) last = i; });
                        paths.forEach((p, i) => {
                            if (!p.startsWith('arenavideoask/')) return;
                            const id = p.split('/')[1];
                            if (i < first) { if (!pre.has(id)) preOrder.push(id); pre.add(id); }
                            else if (i > last) { if (!post.has(id)) postOrder.push(id); post.add(id); }
                        });
                    }
                }
                // Cache only a real result, so a failed or empty read is retried next time.
                if (pre.size || post.size) this.ctdVideoAskIds = { pre, post };
                else return;
                const titleOf = async (id: string) => {
                    const v = await runInInjectionContext(this.injector, () => getDoc(doc(this.firestore, 'arenavideoask', id)));
                    return ((v.data() as any)?.['title'] || '').toString().trim();
                };
                const withTitles = (ids: string[]) => Promise.all(ids.map(async id => ({ id, title: await titleOf(id).catch(() => '') })));
                this.ctdVideoAskMeta = { pre: await withTitles(preOrder), post: await withTitles(postOrder) };
            }
            if (!this.ctdVideoAskIds) return;
            const { pre, post } = this.ctdVideoAskIds;
            const ids = [...pre, ...post];
            const answers = new Map<string, { pre: Set<string>; post: Set<string> }>();
            for (let i = 0; i < ids.length; i += 30) {
                const snap = await runInInjectionContext(this.injector, () => getDocs(query(
                    collection(this.firestore, 'participantvideoask'),
                    where('videoaskid', 'in', ids.slice(i, i + 30)))));
                for (const d of snap.docs) {
                    const a: any = d.data();
                    // By enrolment; an answer without participantproductid falls back to the participant.
                    const key = a['participantproductid'] || (a['profileid'] ? 'p:' + a['profileid'] : '');
                    if (!key) continue;
                    if (!answers.has(key)) answers.set(key, { pre: new Set(), post: new Set() });
                    answers.get(key)![pre.has(a['videoaskid']) ? 'pre' : 'post'].add(a['videoaskid']);
                }
            }
            this.ctdVideoAnswers = answers;
        } catch (err) {
            console.error('CTD VideoAsk load failed:', err);
        }
    }

    /**
     * Delivery status of each VideoAsk step for the cards in the Pre / Post Video Ask columns (operator 2026-12-01).
     * participantdeliverysequence/<profile>.products[participantproductid].delivery[] holds {sequenceref, status};
     * sequenceref → deliverables/<id>, whose deliveryref is the arenavideoask step. Read only for those cards.
     */
    private async loadCtdVideoAskStatus(productId: string): Promise<void> {
        // Every ongoing CTD enrolment (both cycles): where a card sits now depends on its delivery sequence
        // (operator 2026-12-05, Prakash Reddy: Post VideoAsk "ready" but shown nowhere).
        const cards = (this.allMatchedProductsRaw || []).filter((r: any) =>
            r?.productref?.id === productId && (r?.status || '').toString().toLowerCase().trim() === 'ongoing');
        const docids = Array.from(new Set(cards.map((c: any) => c?.docid).filter(Boolean))) as string[];
        this.ctdVaRowsCache.clear();
        if (!docids.length) { this.ctdVideoAskStatus = new Map(); return; }
        try {
            const { status, pending } = await this.fetchVideoAskSteps(cards, docids);
            this.ctdVideoAskPending = pending;
            this.ctdVideoAskStatus = status;
            this.ctdVaRowsCache.clear();
        } catch (err) {
            console.error('CTD VideoAsk delivery status load failed:', err);
        }
    }

    /** Delivery status, and recorded-but-never-uploaded VideoAsks, of these enrolments (shared by CTD and EI Solution). */
    private async fetchVideoAskSteps(cards: any[], docids: string[]): Promise<{ status: Map<string, Map<string, string>>; pending: Map<string, Set<string>> }> {
        const vaOfDeliverable = new Map<string, string>();
        const pending = new Map<string, Set<string>>();
        await Promise.all(this.chunksOf(docids).map(async chunk => {
            const snap = await runInInjectionContext(this.injector, () => getDocs(query(
                collection(this.firestore, 'deliverables'),
                where('participantproductid', 'in', chunk))));
            for (const d of snap.docs) {
                const path = ((d.data() as any)?.['deliveryref']?.path || '').toString();
                if (path.startsWith('arenavideoask/')) vaOfDeliverable.set(d.id, path.split('/')[1]);
            }
            // The app (breakthroughs-flutter arenaVideoAsk.dart) marks the step completed and writes a placeholder
            // participantvideoask {participantproductid, deliverableid, productref} BEFORE the background upload
            // fills in videoaskid / file. A placeholder with no videoaskid = recorded on the phone, never uploaded.
            const answers = await runInInjectionContext(this.injector, () => getDocs(query(
                collection(this.firestore, 'participantvideoask'),
                where('participantproductid', 'in', chunk))));
            for (const d of answers.docs) {
                const a: any = d.data();
                if (a['videoaskid']) continue;
                const va = vaOfDeliverable.get(a['deliverableid']);
                if (!va || !a['participantproductid']) continue;
                if (!pending.has(a['participantproductid'])) pending.set(a['participantproductid'], new Set());
                pending.get(a['participantproductid'])!.add(va);
            }
        }));
        const out = new Map<string, Map<string, string>>();
        const profiles = Array.from(new Set(cards.map((c: any) => c?.profileid).filter(Boolean))) as string[];
        await Promise.all(profiles.map(async pid => {
            const seq = await runInInjectionContext(this.injector, () => getDoc(doc(this.firestore, 'participantdeliverysequence', pid)));
            for (const prod of ((seq.data() as any)?.['products'] || [])) {
                if (!docids.includes(prod?.participantproductid)) continue;
                const steps = new Map<string, string>();
                for (const step of (prod?.delivery || [])) {
                    const va = vaOfDeliverable.get(step?.sequenceref?.id);
                    if (va) steps.set(va, (step?.status || '').toString().trim() || 'not started');
                }
                out.set(prod.participantproductid, steps);
            }
        }));
        return { status: out, pending };
    }

    /**
     * Diagnostics' Waiting list, from each enrolment's own delivery sequence (operator 2026-12-01, Nitish Nischal):
     *  • Impact Valuation card → only if its sequence has NO Pre VideoAsk step (enrolled before 25 Nov);
     *  • Pre Video Ask card → only once EVERY Pre VideoAsk step in its sequence is "completed".
     */
    private computeCtdReadyForDiagnostics(): void {
        const ctd = this.productData?.ctdAppointment;
        if (!ctd) return;
        const out = this.ctdVideoAskStatus;
        const preIds = Array.from(this.ctdVideoAskIds?.pre || []);
        const preSteps = (c: any) => preIds.filter(id => out.get(this.ctdEnrolmentId(c))?.has(id));
        ctd.readyForDiagnostics = [
            ...(ctd.impactValuation || []).filter((c: any) => preSteps(c).length === 0),
            ...(ctd.preVideoAsk || []).filter((c: any) => {
                const ids = preSteps(c);
                return ids.length > 0 && ids.every(id => out.get(this.ctdEnrolmentId(c))!.get(id) === 'completed');
            }),
        ];
        this.cdr.detectChanges();
    }

    /**
     * VideoAsks this enrolment has REACHED: answered, or its delivery-sequence step is ready / ongoing / completed.
     * Drives which column a CTD card sits in (the card's ticks still show answers only). Operator 2026-12-05: the
     * sequence turns Post VideoAsk 01 "ready" once Review is done — that participant belongs in Post Video Ask.
     */
    private ctdVaProgress(item: any): { pre: Set<string>; post: Set<string> } {
        const answered = this.ctdVideoAnswersFor(item);
        const steps = this.ctdVideoAskStatus.get(this.ctdEnrolmentId(item));
        const reached = (id: string) => ['ready', 'ongoing', 'completed'].includes((steps?.get(id) || '').toLowerCase());
        return {
            pre: new Set([...answered.pre, ...Array.from(this.ctdVideoAskIds?.pre || []).filter(reached)]),
            post: new Set([...answered.post, ...Array.from(this.ctdVideoAskIds?.post || []).filter(reached)]),
        };
    }

    /**
     * Mouse wheel over the Stages board outside a card list (column headers, gaps) scrolls the board sideways, so a
     * plain mouse can move across the 12 columns. Inside a card list the wheel keeps scrolling that list.
     */
    onBoardWheel(event: WheelEvent): void {
        const board = event.currentTarget as HTMLElement | null;
        if (!board || (event.target as HTMLElement)?.closest?.('.col-body')) return;
        if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return; // trackpad sideways swipe: browser handles it
        if (board.scrollWidth <= board.clientWidth) return;
        board.scrollLeft += event.deltaY;
        event.preventDefault();
    }

    /** Two-letter initials for the Stages card avatar (no profile_data read per card). */
    stageInitials(name: any): string {
        const parts = (name || '').toString().replace(/\(.*?\)/g, ' ').trim().split(/\s+/).filter(Boolean);
        if (!parts.length) return '?';
        return ((parts[0][0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : (parts[0][1] || ''))).toUpperCase();
    }

    /** The CTD enrolment (participantsproduct docid) behind a card — docid may be a merged form's / appointment's id. */
    private ctdEnrolmentId(card: any): string {
        return card?.enrolmentid || card?.docid;
    }

    /** 'pre' / 'post' for the CTD VideoAsk columns, else null. */
    ctdVideoAskKind(col: string): string | null {
        if (this.selectedProductType === 'eiCustomSolutions') {
            return this.eiSequence?.steps.find(s => s.kind === 'va' && s.col === col)?.key || null;
        }
        if (this.selectedProductType !== 'ctdAppointment') return null;
        const k = (col || '').toLowerCase().trim();
        return k === 'pre video ask' ? 'pre' : k === 'post video ask' ? 'post' : null;
    }

    /** One row per VideoAsk of the column, in sequence order: answered (tick) + its delivery status. Cached per card. */
    ctdVideoAskRows(card: any, kind: string): { title: string; done: boolean; pending: boolean; status: string }[] {
        const enrolment = this.ctdEnrolmentId(card);
        const key = `${enrolment}|${kind}`;
        const hit = this.ctdVaRowsCache.get(key);
        if (hit) return hit;
        const isEi = this.selectedProductType === 'eiCustomSolutions';
        const answered = isEi ? this.eiAnswersFor(card) : this.ctdVideoAnswersFor(card)[kind as 'pre' | 'post'];
        const status = (isEi ? this.eiVideoStatus : this.ctdVideoAskStatus).get(enrolment);
        const notUploaded = (isEi ? this.eiVideoPending : this.ctdVideoAskPending).get(enrolment);
        const rows = this.videoAsksOf(kind).map((v, i) => ({
            title: v.title || `${isEi ? '' : kind === 'pre' ? 'Pre ' : 'Post '}video ask - ${String(i + 1).padStart(2, '0')}`,
            done: answered.has(v.id),
            pending: !answered.has(v.id) && !!notUploaded?.has(v.id),
            status: status?.get(v.id) || 'not in sequence',
        }));
        this.ctdVaRowsCache.set(key, rows);
        return rows;
    }

    /** The VideoAsks a column stands for, in sequence order. */
    videoAsksOf(kind: string): { id: string; title: string }[] {
        if (this.selectedProductType === 'eiCustomSolutions') return this.eiSequence?.steps.find(s => s.key === kind)?.videos || [];
        return this.ctdVideoAskMeta[kind as 'pre' | 'post'] || [];
    }

    ctdVideoAskDoneCount(card: any, kind: string): number {
        return this.ctdVideoAskRows(card, kind).filter(r => r.done).length;
    }

    ctdVideoAskPendingCount(card: any, kind: string): number {
        return this.ctdVideoAskRows(card, kind).filter(r => r.pending).length;
    }

    /** VideoAsks this enrolment has answered (its own, plus the participant's answers that carry no enrolment). */
    private ctdVideoAnswersFor(item: any): { pre: Set<string>; post: Set<string> } {
        const own = this.ctdVideoAnswers.get(item?.enrolmentid || item?.docid);
        const loose = this.ctdVideoAnswers.get('p:' + item?.profileid);
        return {
            pre: new Set([...(own?.pre || []), ...(loose?.pre || [])]),
            post: new Set([...(own?.post || []), ...(loose?.post || [])]),
        };
    }

    /**
     * Furthest step an enrolment has done (submitted form / attended appointment / answered VideoAsk), or null.
     * Order (operator 2026-11-27): forms → Pre Video Ask → Diagnostics → Implementation ×2 → Review → Post Video Ask.
     * A VideoAsk step counts as reached once ANY of its VideoAsks is answered.
     */
    private ctdFurthestStep(done: any[], va?: { pre: Set<string>; post: Set<string> }): { key: string; app: any } | null {
        if (va?.post.size) return { key: 'postVideoAsk', app: null };
        const ofType = (type: string) => done.filter(a => this.ctdStageType(a?.appointmentTypeName) === type);
        const review = ofType('CTD Review');
        if (review.length) return { key: 'review', app: review[0] };
        const impl = ofType('CTD Implementation');
        if (impl.length >= 2) return { key: 'implementation2', app: impl[1] };
        if (impl.length === 1) return { key: 'implementation1', app: impl[0] };
        const diag = ofType('CTD Diagnostics');
        if (diag.length) return { key: 'diagnostics', app: diag[0] };
        if (va?.pre.size) return { key: 'preVideoAsk', app: null };
        const steps = this.ctdFormSteps();
        for (let i = steps.length - 1; i >= 0; i--) {
            const want = this.normFormName(steps[i].form);
            const form = done.find(a => a?.formname && this.normFormName(a.formname) === want);
            if (form) return { key: steps[i].key, app: form };
        }
        return null;
    }

    /**
     * Stage columns for CTD: only this product's enrolments on the selected cycle (CTD appointment types are shared
     * with the CTD queue, Platinum and Diagnostics (Appointment) products). Implementation is split per enrolment by
     * start time: the 1st CTD Implementation loaded this month → Implementation 1, later ones → Implementation 2.
     */
    private buildCtdStageData(): void {
        const productId = this.getCardIdForProduct('CTD D&I (Appointment)');
        const ids = new Set((this.allMatchedProductsRaw || [])
            .filter((i: any) => i?.productref?.id === productId && this.inCtdCycle(i))
            .map((i: any) => i.docid));
        const apps = (this.allAppointments || []).filter((a: any) =>
            ids.has(a?.participantproductid) && !a?.formname && /^CTD /.test(this.ctdStageType(a?.appointmentTypeName) || ''));
        const ofType = (type: string) => apps.filter((a: any) => this.ctdStageType(a.appointmentTypeName) === type);

        const impl1: any[] = [];
        const impl2: any[] = [];
        const byEnrolment = new Map<string, any[]>();
        for (const a of ofType('CTD Implementation')) {
            const list = byEnrolment.get(a.participantproductid) || [];
            list.push(a);
            byEnrolment.set(a.participantproductid, list);
        }
        const ms = (a: any) => this.toDateOrNull(a?.starttime)?.getTime() ?? 0;
        for (const list of byEnrolment.values()) {
            list.sort((x, y) => ms(x) - ms(y)).forEach((a, i) => (i === 0 ? impl1 : impl2).push(a));
        }

        this.stageData['diagnostics'] = this.bucketStageAppointments(ofType('CTD Diagnostics'));
        this.stageData['implementation 1'] = this.bucketStageAppointments(impl1);
        this.stageData['implementation 2'] = this.bucketStageAppointments(impl2);
        this.stageData['review'] = this.bucketStageAppointments(ofType('CTD Review'));
        this.stageAppointmentTypeMap['diagnostics'] = 'CTD Diagnostics';
        this.stageAppointmentTypeMap['implementation 1'] = 'CTD Implementation';
        this.stageAppointmentTypeMap['implementation 2'] = 'CTD Implementation';
        this.stageAppointmentTypeMap['review'] = 'CTD Review';
    }

    // ===== EI Solution: its delivery sequences, read from productToDeliverySequence (2026-12-16) =====
    // Same idea as CTD's two cycles, but nothing is hard-coded: each delivery option of the EI products that contains an
    // appointment is one sequence, and its steps (forms, VideoAsks, appointments) become the board's columns in order.
    // An enrolment follows the option named in participantsproduct.deliverytype; when that is empty or unknown, the
    // first option of its product. With no sequence set up, the board keeps its earlier fixed columns.
    eiSequences: EiSequence[] = [];
    private eiSequenceKey = '';
    private eiVideoAnswers = new Map<string, Set<string>>();
    private eiVideoStatus = new Map<string, Map<string, string>>();
    private eiVideoPending = new Map<string, Set<string>>();
    /** Stage column → enrolments that finished the step before it (its Waiting pool). */
    private eiReady: Record<string, any[]> = {};

    get eiSequence(): EiSequence | null {
        return this.eiSequences.find(s => s.key === this.eiSequenceKey) || this.eiSequences[0] || null;
    }

    setEiSequence(key: string): void {
        if (this.eiSequence?.key === key) return;
        this.eiSequenceKey = key;
        this.stageTabFilter = {};
        if (this.selectedProductLabel === 'EI Solution') this.selectProduct('EI Solution');
    }

    /** Is this enrolment on the sequence the toggle shows? */
    inEiSequence(item: any): boolean {
        if (this.eiSequences.length < 2) return true;
        const pid = item?.productref?.id || '';
        const type = this.normFormName(item?.deliverytype);
        // The versions are EI Custom Solutions' options; EI Solution people follow them by their delivery type too
        // (operator 2026-12-22). Match: the exact option of this product → an option of that name on any product →
        // the same version number ("version 2" = "version 2(video ask)") → a sub-version of it ("version 2" → "2.1").
        const optType = (o: string) => o.split('|')[1] || '';
        const num = this.eiVersionNo(type);
        const byNum = (test: (n: string) => boolean) =>
            this.eiSequences.find(s => [...s.options].some(o => test(this.eiVersionNo(optType(o)))));
        const own = this.eiSequences.find(s => s.options.has(pid + '|' + type))
            || (type ? this.eiSequences.find(s => [...s.options].some(o => optType(o) === type)) : undefined)
            || (num ? byNum(n => n === num) || byNum(n => n.startsWith(num + '.')) : undefined)
            || this.eiSequences.find(s => s.firstOf.has(pid)) || this.eiSequences[0];
        return own === this.eiSequence;
    }

    /** "Version 2(Video Ask)", "version 2" → "2"; "Version 2.1" → "2.1". */
    private eiVersionNo(type: string): string {
        return ((type || '').match(/version\s*(\d+(?:\.\d+)*)/i) || [])[1] || '';
    }

    /** Button text from the option's own name: "version 2(video ask)" → "Version 2 (VideoAsk)", "Version 2.1" kept. */
    private eiVersionLabel(name: string, index: number, hasVideoAsk: boolean): string {
        const num = this.eiVersionNo(name);
        if (!num) return 'Version ' + (index + 1) + (hasVideoAsk ? ' (VideoAsk)' : '');
        const rest = name.replace(/version\s*\d+(?:\.\d+)*/i, '').replace(/[()\[\]]/g, ' ').replace(/^[\s\-–:·]+|[\s\-–:·]+$/g, '')
            .replace(/video\s*ask/ig, 'VideoAsk').replace(/\s+/g, ' ').trim();
        const tidy = rest.replace(/\b[a-z]/g, c => c.toUpperCase());
        return 'Version ' + num + (tidy ? ' (' + tidy + ')' : hasVideoAsk ? ' (VideoAsk)' : '');
    }

    /** The board's columns left to right, with the productData list behind each. */
    eiBoard(): { col: string; key: string }[] {
        const steps = (this.eiSequence?.steps || []).filter(s => s.key !== 'onBoarding').map(s => ({ col: s.col, key: s.key }));
        return [{ col: 'Total Eligible', key: 'totalEligible' }, { col: 'This Month', key: 'thisMonth' },
            { col: 'Next Month', key: 'nextMonth' }, { col: 'Onboarding', key: 'onBoarding' },
            ...steps, { col: 'Completion', key: 'celebrationCall' }];
    }

    private async loadEiSequences(cardId: string): Promise<void> {
        const productIds = this.getCardProductIds(cardId).filter(id => id && !id.startsWith('group:'));
        if (!productIds.length) return;
        try {
            // EI Solution takes its versions from "EI Custom Solutions" — every version and sub-version set in its
            // Product Delivery, each a button (operator 2026-12-22). No EI Custom Solutions set up: "EI Solution"'s own,
            // else every product on the card. People not on a version follow Version 1 (operator 2026-12-18).
            if (!this.eiSequences.length) {
                const named = (re: RegExp) => productIds.filter(id => re.test((this.mapProductName?.[id] || '').toString().trim()));
                let seqs: EiSequence[] = [];
                for (const ids of [named(/^ei custom solutions?$/i), named(/^ei solutions?$/i)]) {
                    if (!ids.length) continue;
                    seqs = await this.readEiSequences(ids, true);
                    if (seqs.length) break;
                }
                this.eiSequences = seqs.length ? seqs : await this.readEiSequences(productIds);
            }
            const videoIds = [...new Set(this.eiSequences.flatMap(s => s.steps.flatMap(x => (x.videos || []).map(v => v.id))))];
            this.ctdVaRowsCache.clear();
            if (!videoIds.length) return;
            const answers = new Map<string, Set<string>>();
            for (let i = 0; i < videoIds.length; i += 30) {
                const snap = await runInInjectionContext(this.injector, () => getDocs(query(
                    collection(this.firestore, 'participantvideoask'), where('videoaskid', 'in', videoIds.slice(i, i + 30)))));
                for (const d of snap.docs) {
                    const a: any = d.data();
                    const key = a['participantproductid'] || (a['profileid'] ? 'p:' + a['profileid'] : '');
                    if (!key) continue;
                    if (!answers.has(key)) answers.set(key, new Set());
                    answers.get(key)!.add(a['videoaskid']);
                }
            }
            this.eiVideoAnswers = answers;
            const cards = this.getCardFunnel(cardId)?.ongoing || [];
            const ids = [...new Set(cards.map((c: any) => this.v3Ppid(c)).filter(Boolean))] as string[];
            if (ids.length) {
                const got = await this.fetchVideoAskSteps(cards, ids);
                this.eiVideoStatus = got.status;
                this.eiVideoPending = got.pending;
            }
            this.ctdVaRowsCache.clear();
        } catch (err) {
            console.error('EI Solution delivery sequences failed to load:', err);
        }
    }

    private async readEiSequences(productIds: string[], versions = false): Promise<EiSequence[]> {
        const snap = await runInInjectionContext(this.injector, () => getDocs(query(
            collection(this.firestore, 'productToDeliverySequence'),
            where('product', 'in', productIds.slice(0, 30).map(id => doc(this.firestore, 'products', id))))));
        const names = new Map<string, Promise<string>>();
        const read = (path: string, field: string) => {
            if (!names.has(path)) {
                names.set(path, runInInjectionContext(this.injector, () => getDoc(doc(this.firestore, path)))
                    .then(d => ((d.data() as any)?.[field] || '').toString().trim()).catch(() => ''));
            }
            return names.get(path)!;
        };
        const out = new Map<string, EiSequence>();
        // In the configured product order, so the main EI product's sequences come first.
        const docs = [...snap.docs].sort((a, b) => productIds.indexOf(a.data()['product']?.id) - productIds.indexOf(b.data()['product']?.id));
        for (const d of docs) {
            const pid = d.data()['product']?.id;
            let first = true;
            for (const opt of (d.data()['deliveryoptions'] || [])) {
                const paths: string[] = (opt?.deliverysequence || []).map((x: any) => (x?.activity?.path || x?.activity || '').toString());
                if (!paths.some(p => p.startsWith('appointmenttype/'))) continue;   // a test option, not a delivery
                // Two products that share the same steps under the same name are one sequence.
                const label = (opt?.deliverytype || '').toString().trim() || 'Standard';
                const key = this.normFormName(label) + '|' + paths.join('>');
                if (!out.has(key)) out.set(key, { key, label, steps: await this.eiStepsOf(paths, read), options: new Set(), firstOf: new Set() });
                const seq = out.get(key)!;
                seq.options.add(pid + '|' + this.normFormName(opt?.deliverytype));
                if (first) seq.firstOf.add(pid);
                first = false;
            }
        }
        const seqs = [...out.values()];
        if (versions) {
            // One product: every option is a button, in the order set in Product Delivery, sub-versions included.
            // Named "Version …" → that name; otherwise Version 1, Version 2, … by position.
            seqs.forEach((s, i) => {
                s.tip = 'Delivery option "' + s.label + '"';
                s.label = this.eiVersionLabel(s.label, i, s.steps.some(x => x.kind === 'va'));
            });
            // Two options that read the same ("Version 2" twice with different steps): keep them apart.
            seqs.forEach(s => {
                const same = seqs.filter(x => x.label === s.label);
                if (same.length > 1) same.forEach((x, k) => { if (k) x.label += ' · ' + (k + 1); });
            });
            return seqs;
        }
        // Same name, different steps: say which product each belongs to.
        const uses = (label: string) => seqs.filter(s => s.key.startsWith(this.normFormName(label) + '|')).length;
        const repeated = seqs.filter(s => uses(s.label) > 1);
        repeated.forEach(s => s.label += ' · ' + this.v3ProdNameOf([...s.options][0].split('|')[0]));
        return seqs;
    }

    /** Steps of one sequence. VideoAsks next to each other share a column; a repeated appointment or form is numbered. */
    private async eiStepsOf(paths: string[], read: (path: string, field: string) => Promise<string>): Promise<EiStep[]> {
        const isAppt = (p: string) => p.startsWith('appointmenttype/');
        const firstAppt = paths.findIndex(isAppt);
        const lastAppt = paths.map(isAppt).lastIndexOf(true);
        const steps: EiStep[] = [];
        for (let i = 0; i < paths.length; i++) {
            const p = paths[i];
            const id = p.split('/')[1];
            const key = 's' + i;
            if (isAppt(p)) {
                const type = (this.mappedAppointmentTypes.find(x => x.id === id)?.appointmenttype || '').toString().trim();
                if (!type) continue;
                if (/welcome call|onboarding/i.test(type)) {
                    if (!steps.some(s => s.key === 'onBoarding')) steps.push({ key: 'onBoarding', col: 'Onboarding', kind: 'appt', type, nth: 1 });
                    continue;
                }
                steps.push({ key, col: type.replace(/^EI (Custom )?(Solutions? )?/i, ''), kind: 'appt', type, nth: 1 });
            } else if (p.startsWith('delivery forms/')) {
                const form = await read(p, 'formname');
                if (form) steps.push({ key, col: form, kind: 'form', form, formId: id, nth: 1 });
            } else if (p.startsWith('arenavideoask/')) {
                const video = { id, title: await read(p, 'title') };
                const last = steps[steps.length - 1];
                if (last?.kind === 'va' && paths[i - 1]?.startsWith('arenavideoask/')) { last.videos!.push(video); continue; }
                steps.push({ key, col: i < firstAppt ? 'Pre Video Ask' : i > lastAppt ? 'Post Video Ask' : 'Video Ask', kind: 'va', videos: [video], nth: 1 });
            }
        }
        // Columns follow the sequence exactly: a version with no Celebration Call has no such column (operator 2026-12-18).
        // Implementation, Implementation → Implementation 1, Implementation 2.
        const total = new Map<string, number>();
        const seen = new Map<string, number>();
        steps.forEach(s => total.set(s.col, (total.get(s.col) || 0) + 1));
        for (const s of steps) {
            const base = s.col;
            s.nth = (seen.get(base) || 0) + 1;
            seen.set(base, s.nth);
            if (total.get(base)! > 1) s.col = `${base} ${s.nth}`;
        }
        return steps;
    }

    private eiAnswersFor(item: any): Set<string> {
        return new Set([...(this.eiVideoAnswers.get(this.ctdEnrolmentId(item)) || []), ...(this.eiVideoAnswers.get('p:' + item?.profileid) || [])]);
    }

    /** Furthest step done: attended appointment, submitted form, or a VideoAsk that is answered / ready / ongoing / completed. */
    private eiFurthestStep(done: any[], enrolment: any): { key: string; app: any } | null {
        const same = (a: any, b: any) => this.normFormName(a) === this.normFormName(b);
        const answered = this.eiAnswersFor({ enrolmentid: this.v3Ppid(enrolment), profileid: enrolment?.profileid });
        const status = this.eiVideoStatus.get(this.v3Ppid(enrolment));
        const steps = this.eiSequence!.steps;
        const at = (a: any) => this.toDateOrNull(a?.starttime || a?.date)?.getTime() ?? 0;
        for (let i = steps.length - 1; i >= 0; i--) {
            const s = steps[i];
            if (s.kind === 'va') {
                const reached = s.videos!.some(v => answered.has(v.id)
                    || ['ready', 'ongoing', 'completed'].includes((status?.get(v.id) || '').toLowerCase()));
                if (reached) return { key: s.key, app: null };
                continue;
            }
            const hits = (s.kind === 'appt' ? done.filter(a => !a?.formname && same(a?.appointmentTypeName, s.type))
                : done.filter(a => a?.formname && (a.formid === s.formId || same(a.formname, s.form)))).sort((a, b) => at(a) - at(b));
            if (hits.length >= s.nth) return { key: s.key, app: hits[s.nth - 1] };
        }
        // The welcome call is not a step of every sequence, but it still means onboarded.
        const welcome = done.find(a => same(a?.appointmentTypeName, 'EI Welcome Call'));
        return welcome ? { key: 'onBoarding', app: welcome } : null;
    }

    /**
     * Who waits for each appointment column: everyone standing on the step before it. Standing on VideoAsks counts only
     * once all of them are completed, and people whose own sequence has none of those VideoAsks are taken from the step
     * before (enrolled before the VideoAsks were added) — the CTD rule.
     */
    private buildEiReady(board: any): Record<string, any[]> {
        const out: Record<string, any[]> = {};
        const steps = this.eiSequence?.steps || [];
        const status = (c: any, id: string) => this.eiVideoStatus.get(this.ctdEnrolmentId(c))?.get(id);
        steps.forEach((s, i) => {
            if (s.kind !== 'appt' || s.key === 'onBoarding') return;
            const pool: any[] = [];
            const skipped: EiStep[] = [];
            const hasNone = (c: any) => skipped.every(v => v.videos!.every(x => !status(c, x.id)));
            let j = i - 1;
            for (; j >= 0; j--) {
                const prev = steps[j];
                const cards: any[] = (board[prev.key] || []).filter(hasNone);
                if (prev.kind !== 'va') { pool.push(...cards); break; }
                pool.push(...cards.filter(c => {
                    const own = prev.videos!.filter(x => status(c, x.id));
                    const answered = this.eiAnswersFor(c);
                    return own.length ? own.every(x => status(c, x.id) === 'completed') : prev.videos!.every(x => answered.has(x.id));
                }));
                skipped.push(prev);
            }
            if (j < 0) pool.push(...(board.onBoarding || []).filter(hasNone));
            out[s.col.toLowerCase().trim()] = pool;
        });
        return out;
    }

    /** Appointment columns: this month's sessions of the enrolments on the sequence; the nth session goes to the nth column. */
    private buildEiStageData(): void {
        const productIds = new Set(this.getCardProductIds(this.getCardIdForProduct('EI Solution')));
        const ids = new Set((this.allMatchedProductsRaw || [])
            .filter((r: any) => productIds.has(r?.productref?.id) && this.inEiSequence(r)).map((r: any) => this.v3Ppid(r)));
        const at = (a: any) => this.toDateOrNull(a?.starttime)?.getTime() ?? 0;
        const same = (a: any, b: any) => this.normFormName(a) === this.normFormName(b);
        const histories = new Map<string, any[]>();
        const history = (ppid: string) => {
            if (!histories.has(ppid)) histories.set(ppid, this.stageSessionsOf(ppid).filter(a => !a?.formname).sort((a, b) => at(a) - at(b)));
            return histories.get(ppid)!;
        };
        const steps = this.eiSequence!.steps.filter(s => s.kind === 'appt');
        if (!steps.some(s => s.key === 'onBoarding')) steps.unshift({ key: 'onBoarding', col: 'Onboarding', kind: 'appt', type: 'EI Welcome Call', nth: 1 });
        const stageData: any = {};
        for (const s of steps) {
            const columns = steps.filter(x => same(x.type, s.type)).length;
            const mine = this.loadedAppointments.filter((a: any) => {
                if (!ids.has(a?.participantproductid) || !same(a?.appointmentTypeName, s.type)) return false;
                const n = history(a.participantproductid).filter(x => same(x?.appointmentTypeName, s.type)).findIndex(x => x.id === a.id) + 1;
                return Math.min(Math.max(n, 1), columns) === s.nth;   // more sessions than columns: the last one holds them
            });
            const key = s.col.toLowerCase().trim();
            stageData[key] = this.bucketStageAppointments(mine);
            this.stageAppointmentTypeMap[key] = s.type!;
        }
        this.stageData = stageData;
    }

    private eiColTip(col: string): string {
        const seq = this.eiSequence!;
        const s = seq.steps.find(x => x.col === col);
        const who = `"ongoing" EI Solution products on the "${seq.label}" sequence`;
        if (col === 'Total Eligible') return `Total Eligible — EI Solution products on the "${seq.label}" sequence not started yet, plus ${who} with no step done yet. One per product.`;
        if (col === 'Completion') return `Completion — EI Solution products on the "${seq.label}" sequence completed within the selected period. One per product.`;
        if (!s) return '';
        if (s.kind === 'va') return `${col} — ${who} whose furthest step is these VideoAsks: one is answered, or is ready / ongoing / completed in the participant's delivery sequence. Each card shows which are answered.`;
        if (s.kind === 'form') return `${col} — ${who} whose furthest step is this submitted form. One per product.`;
        return `${col} — ${who} whose furthest step is attended ${s.type}${s.nth > 1 ? ' no. ' + s.nth : ''}. One per product. The cards below follow the All / Scheduled / Waiting tab.`;
    }

    getStageModalProfileId(app: any): string {
        return app?.bookedby?.id || app?.profileid || app?.clientid || '';
    }

    stageModalBadgeClass(stageFilter: string): string {
        const isPositiveState = stageFilter === 'Scheduled' || stageFilter === 'Completed';
        return isPositiveState ? 'scheduled' : 'not-scheduled';
    }

    getAppointmentHistory(app: any): any[] {
        if (app?.allappointments?.length) return app.allappointments;

        const profileId = this.getStageModalProfileId(app);
        if (!profileId) return [];

        return this.allAppointments.filter((a: any) => {
            const matchesProfile = a.profileid === profileId || a.clientid === profileId || a.bookedby?.id === profileId;
            return matchesProfile && !!a.appointmentTypeName;
        });
    }

    toggleStageCardExpand(app: any): void {
        app._expanded = !app._expanded;
    }

    filterAppointmentsForStage(appointmentTypeName: string) {
        const {
            startOfToday,
            startOfTomorrow,
            endOfTomorrow
        } = this.getTodayAndTomorrowRange();

        const appointmentsForType = this.allAppointments
            .filter(app => this.ctdStageType(app.appointmentTypeName) === appointmentTypeName);
        return this.bucketStageAppointments(appointmentsForType);
    }

    /** Split one stage's appointments into scheduled (with today / tomorrow / overdue), completed and cancelled. */
    private bucketStageAppointments(appointmentsForType: any[]) {
        const {
            startOfToday,
            startOfTomorrow,
            endOfTomorrow
        } = this.getTodayAndTomorrowRange();

        const scheduledAppointments = appointmentsForType
            .filter(app => app.attended === false && !app.cancelled);

        const completedAppointments = appointmentsForType
            .filter(app => app.attended === true || app.status === 'submitted');

        const cancelledAppointments = appointmentsForType
            .filter(app => app.cancelled === true);

        return {
            all: scheduledAppointments,
            today: scheduledAppointments.filter(app => {
                const appointmentDate = app?.endtime?.toDate();
                return (
                    appointmentDate >= startOfToday &&
                    appointmentDate < startOfTomorrow
                );
            }),
            tomorrow: scheduledAppointments.filter(app => {
                const appointmentDate = app?.endtime?.toDate();
                return (
                    appointmentDate >= startOfTomorrow &&
                    appointmentDate <= endOfTomorrow
                );
            }),
            overdue: scheduledAppointments.filter(app => {
                const appointmentDate = app?.endtime?.toDate();
                return appointmentDate < startOfToday;
            }),
            completed: completedAppointments,
            cancelled: cancelledAppointments
        };
    }

    getPackageName(packageref: string): string | undefined {
        const id = packageref?.split('/').pop();
        return Array.from(this.addonsPackageIds)
            .find((p: any) => p.id === id)?.package;
    }

    updateFilteredCards() {
        const search = this.searchText?.toLowerCase().trim() || '';
        let sources: any = {};
        // Drop indexes left over from a product with more columns (filteredCardsMap is reused across products).
        Object.keys(this.filteredCardsMap).forEach(k => delete this.filteredCardsMap[k as any]);
        if (this.selectedProductType === 'eiStarterPack') {
            sources = {
                // Index = position in columns.eiStarterPack. The three month columns used to be skipped,
                // shifting every later column by three (Next Month showed Diagnostics, etc.).
                0: this.productData.eiStarterPack.totalEligible || [],
                1: this.productData.eiStarterPack.pastMonth || [],
                2: this.productData.eiStarterPack.thisMonth || [],
                3: this.productData.eiStarterPack.nextMonth || [],
                4: this.productData.eiStarterPack.onBoarding || [],
                5: this.productData.eiStarterPack.preprocess || [],
                6: this.productData.eiStarterPack.diagnostics || [],
                7: this.productData.eiStarterPack.implementation || [],
                8: this.productData.eiStarterPack.reports || [],
                9: this.productData.eiStarterPack.celebrationCall || []
            };
        }
        else if (this.selectedProductType === 'eiCustomSolutions' && this.eiSequence) {
            this.eiBoard().forEach((b, i) => sources[i] = this.productData.eiCustomSolutions[b.key] || []);
        }
        else if (this.selectedProductType === 'eiCustomSolutions') {
            sources = {
                // Index = position in columns.eiCustomSolutions.
                0: this.productData.eiCustomSolutions.totalEligible || [],
                1: this.productData.eiCustomSolutions.thisMonth || [],
                2: this.productData.eiCustomSolutions.nextMonth || [],
                3: this.productData.eiCustomSolutions.onBoarding || [],
                4: this.productData.eiCustomSolutions.diagnostics || [],
                5: this.productData.eiCustomSolutions.implementation || [],
                6: this.productData.eiCustomSolutions.review || [],
                7: this.productData.eiCustomSolutions.celebrationCall || []
            };
        }
        else if (this.selectedProductType === 'criticalSupport') {
            sources = {
                0: this.productData.criticalSupport.totalEligible || [],
                1: this.productData.criticalSupport.request || [],
                2: this.productData.criticalSupport.preprocess || [],
                3: this.productData.criticalSupport.diagnostics || [],
                4: this.productData.criticalSupport.implementation || [],
                5: this.productData.criticalSupport.review || [],
                6: this.productData.criticalSupport.postForm || [],
                7: this.productData.criticalSupport.completion || []
            };
        }
        else if (this.selectedProductType === 'ctdAppointment') {
            sources = {
                // Index = position in ctdColumns().
                0: this.productData.ctdAppointment.totalEligible || [],
                1: this.productData.ctdAppointment.aspiration || [],
                2: this.productData.ctdAppointment.atcValidation || [],
                3: this.productData.ctdAppointment.thirdForm || [],
                4: this.productData.ctdAppointment.impactValuation || [],
                5: this.productData.ctdAppointment.preVideoAsk || [],
                6: this.productData.ctdAppointment.diagnostics || [],
                7: this.productData.ctdAppointment.implementation1 || [],
                8: this.productData.ctdAppointment.implementation2 || [],
                9: this.productData.ctdAppointment.review || [],
                10: this.productData.ctdAppointment.postVideoAsk || [],
                11: this.productData.ctdAppointment.completion || []
            };
        }

        Object.keys(sources).forEach((key: any) => {
            const data = sources[key];
            const newData = !search
                ? data
                : data.filter(c =>
                    this.mapMetaData[c.profileid || c.clientid]?.name
                        ?.toLowerCase()
                        .includes(search)
                );

            if (!this.filteredCardsMap[key]) {
                this.filteredCardsMap[key] = [];
            }
            this.updateArrayInPlace(this.filteredCardsMap[key], newData);
        });
    }

    async getAllEvents() {
        const today = new Date();
        today.setHours(0, 0, 0, 0);

        const allEventsSnap = await getDocs(
            query(
                collection(this.firestore, 'event collection'),
                where(
                    'start_date',
                    '>=',
                    Timestamp.fromDate(today)
                )
            )
        );

        this.events = allEventsSnap.docs
            .map(doc => ({
                id: doc.id,
                ...doc.data()
            }))
            .sort((a: any, b: any) => a.start_date.seconds - b.start_date.seconds);

        if (this.events.length) {
            this.selectedEvent = this.events[0];
            await this.getApprovedDFUParticipants(this.selectedEvent.id);
        }
    }

    onEventChange(selectedEvent: any) {
        if (selectedEvent?.id) {
            this.selectedEvent = selectedEvent;
            this.getApprovedDFUParticipants(selectedEvent.id);
        }
    }

    async getApprovedDFUParticipants(eventId: string) {
        try {
            const eventRef = doc(
                this.firestore,
                `event collection/${eventId}`
            );

            const dfuProductSet = new Set(this.dfuProductIds);

            const approvedRequestsSnap = await getDocs(
                query(
                    collection(this.firestore, 'event participation request'),
                    where('eventref', '==', eventRef),
                    where('status', '==', 'approved')
                )
            );

            const filteredParticipants: any[] = [];
            approvedRequestsSnap.forEach((requestDoc) => {
                const requestData: any = requestDoc.data();
                const participantMeta =
                    this.mapMetaData?.[requestData.profileid];

                if (!participantMeta) {
                    return;
                }

                const activeProducts =
                    participantMeta.activeproduct || [];
                const matchedDFUProducts = activeProducts.filter(
                    (productId: string) =>
                        dfuProductSet.has(productId)
                );
                if (matchedDFUProducts.length > 0) {
                    filteredParticipants.push({
                        requestId: requestDoc.id,
                        ...requestData,
                        participantMeta,
                        matchedDFUProducts
                    });
                }
            });
            this.approvedDFUParticipants = filteredParticipants;

            // Product-wise grouping
            this.upConfirmedMap = {};
            this.approvedDFUParticipants.forEach(
                (participant: any) => {
                    participant.matchedDFUProducts.forEach(
                        (productId: string) => {
                            if (!this.upConfirmedMap[productId]) {
                                this.upConfirmedMap[productId] = [];
                            }
                            this.upConfirmedMap[productId].push(
                                participant
                            );
                        }
                    );
                }
            );

        } catch (error) {
            console.error(
                'Error fetching approved DFU participants:',
                error
            );

            this.approvedDFUParticipants = [];
            this.upConfirmedMap = {};
        }
    }

    getUPConfirmedCount(productId: string): number {
        return this.upConfirmedMap?.[productId]?.length || 0;
    }

    openUPConfirmedModal(productId: string) {

        this.selectedUPConfirmedProduct =
            this.mapProductName?.[productId] ||
            this.mapProduct?.[productId] ||
            productId;

        this.selectedUPConfirmedParticipants =
            this.upConfirmedMap?.[productId] || [];

        this.upConfirmedModalOpen = true;
    }

    closeUPConfirmedModal() {
        this.upConfirmedModalOpen = false;
        this.selectedUPConfirmedParticipants = [];
    }

    /** Live enrolments. Resolves when the first numbers are on screen (or after 30 s, so the page never hangs on it). */
    async fetchDFUProductData(peopleReady: Promise<void> = Promise.resolve()) {
        const dfuProducts = this.rawProductData.filter((e) => e['type']?.toLowerCase() == 'dfu');
        this.dfuProducts = dfuProducts;
        this.rawProductData.forEach((product: any) => {
            this.mapProduct[product.id] = product.product;
        });
        const dfuProductIds = Array.from(new Set(dfuProducts.map((p) => p['id'])));
        this.dfuProductIds = dfuProductIds;
        const rejectedStatuses = new Set(['cancelled', 'shifted']);
        const custStatus = (pid: string) => (this.mapMetaData[pid]?.['customerstatus'] || '').toString().toLowerCase().trim();
        let activeProfileIds = new Set<string>();   // filled once the participants are here
        // In delivery (2026-12-16): someone being delivered now is never dropped because their customer status is
        // blank / "none" / "late". Only discontinued and banned customers stay out.
        const isInDelivery = (data: any) => this.v3IsInDelivery(data)
            && !!this.mapMetaData[data['profileid']] && !['discontinued', 'banned'].includes(custStatus(data['profileid']));

        const productChunks = [];
        for (let i = 0; i < dfuProductIds.length; i += 30) {
            productChunks.push(dfuProductIds.slice(i, i + 30));
        }

        const snapshots: any[] = [];
        let latestRun = 0;
        let firstDone: () => void = () => { };
        const firstNumbers = new Promise<void>(resolve => firstDone = resolve);
        if (!productChunks.length) firstDone();
        this.participantsProductDataSubscription?.unsubscribe();
        this.participantsProductDataSubscription = new Subscription();
        const rebuild = async () => {
            // Work the numbers out once every product batch has answered, not once per batch.
            if (snapshots.filter(Boolean).length < productChunks.length) return;
            const run = ++latestRun;
            try { await peopleReady; } catch { return; }   // the caller reports it
            if (run !== latestRun) return;   // newer enrolments arrived meanwhile
            if (!activeProfileIds.size) {
                activeProfileIds = new Set(Object.keys(this.mapMetaData).filter((pid) => ['active', 'non active'].includes(custStatus(pid))));
            }
            const productMap = new Map<string, any>();
            const completedMap = new Map<string, any>();
            const everyRecord: any[] = [];
            for (const snap of snapshots) {
                if (!snap) continue;
                for (const data of snap) {
                    everyRecord.push(data);
                    if (
                        (activeProfileIds.has(data['profileid']) || isInDelivery(data)) &&
                        !rejectedStatuses.has((data['status'] || '').toString().toLowerCase().trim())
                    ) {
                        productMap.set(data.id, data);
                    }
                    // Delivered (operator 2026-11-19): every completed cycle counts, including
                    // discontinued customers. Kept apart so it feeds Delivered only.
                    if (
                        this.mapMetaData[data['profileid']] &&
                        (data['status'] || '').toString().toLowerCase().trim() === 'completed'
                    ) {
                        completedMap.set(data.id, data);
                    }
                }
            }
            this.allMatchedProductsRaw = Array.from(productMap.values());
            this.completedRecordsRaw = Array.from(completedMap.values());
            this.everyProductRecordRaw = everyRecord;
            // Journey onboarding date is only a FALLBACK for DAYS WAITING: needed just for
            // not-yet-initiated products that have no product onboarding call booked.
            await this.loadJourneyProductMapFor(
                this.allMatchedProductsRaw
                    .filter((i: any) => !(i?.['status'] || '').toString().trim() && !i?.['productonboardingscheduled'])
                    .map((i: any) => i?.['profileid'])
            );
            await this.applyDateFilter(); // ends with refreshSelectedProduct()
            firstDone();
        };
        const startLiveFeed = () => productChunks.forEach((chunk, index) => {
            const q = query(
                collection(this.firestore, 'participantsproduct'),
                where(
                    'productref',
                    'in',
                    chunk.map((id) => doc(this.firestore, 'products', id))
                )
            );
            const sub = collectionData(q, { idField: 'id' }).subscribe({
                next: (snapshot: any[]) => { snapshots[index] = snapshot; rebuild(); },
                error: (err: any) => {
                    console.error('Enrolments feed (participantsproduct) failed:', err);
                    snapshots[index] ??= [];
                    rebuild();
                },
            });
            this.participantsProductDataSubscription.add(sub);
        });
        // The first numbers come from one plain read; the live feed starts once they are on screen, because on a slow
        // computer the SDK needs many seconds just to set that feed up (2026-12-21). It then keeps the page current.
        const feeds = this.participantsProductDataSubscription;
        const goLive = () => { if (!feeds.closed) runInInjectionContext(this.injector, startLiveFeed); };
        Promise.all(productChunks.map(chunk => lightEnrolments(this.firestore, chunk))).then(lists => {
            lists.forEach((list, i) => snapshots[i] = list);
            rebuild().finally(() => setTimeout(goLive, 4000));
        }).catch(err => {
            console.warn('Enrolments: light read failed, waiting for the live feed instead (slower).', err);
            goLive();
        });
        await Promise.race([firstNumbers, peopleReady.then(() => new Promise<void>(done => setTimeout(done, 30000)))]);
    };

    // async onSpecialistExpandToggle() {
    //     this.specialistCollapsed = !this.specialistCollapsed;
    //     if (!this.specialistCollapsed && !this.specialistSlotsInitialized) {
    //         this.initSpecialistDateRange();
    //         await this.loadSpecialistBaseData();
    //     }
    // }

    // initSpecialistDateRange() {
    //     const today = new Date();
    //     today.setHours(0, 0, 0, 0);

    //     const nextWeek = new Date(today);
    //     nextWeek.setDate(today.getDate() + 7);

    //     this.specialistStartDate = today;
    //     this.specialistEndDate = nextWeek;

    //     this.specialistRange.setValue({
    //         start: today,
    //         end: nextWeek,
    //     });
    //     this.updateSpecialistDisplayMonth();
    // }

    // Native <input type="date"> emits a 'yyyy-MM-dd' string; parse to a
    // local Date and delegate to the existing range logic.
    // onSpecialistStartInput(event: Event) {
    //     const value = (event.target as HTMLInputElement)?.value;
    //     if (!value) return;
    //     const parsed = new Date(`${value}T00:00:00`);
    //     if (isNaN(parsed.getTime())) return;
    //     this.onSpecialistDateChange(parsed);
    // }

    // // WHEN USER CHANGES START DATE
    // async onSpecialistDateChange(selectedDate: Date) {
    //     this.specialistLoading = true;
    //     if (!selectedDate) return;

    //     const start = new Date(selectedDate);
    //     start.setHours(0, 0, 0, 0);

    //     const end = new Date(start);
    //     end.setDate(start.getDate() + 7);

    //     this.specialistStartDate = start;
    //     this.specialistEndDate = end;

    //     this.specialistRange.patchValue({
    //         start,
    //         end,
    //     });

    //     this.updateSpecialistDisplayMonth();
    //     await this.fetchSpecialistSlotsAndCompute(this.selectedAppointmentTypeId);
    // }

    // updateSpecialistDisplayMonth() {
    //     const start = this.specialistStartDate;
    //     const end = this.specialistEndDate;

    //     if (!start || !end) return;

    //     this.specialistDisplayMonth =
    //         `${start.toLocaleDateString('en-GB', {
    //             day: '2-digit',
    //             month: 'short',
    //             year: 'numeric'
    //         })} - ${end.toLocaleDateString('en-GB', {
    //             day: '2-digit',
    //             month: 'short',
    //             year: 'numeric'
    //         })}`;
    // }

    // async loadSpecialistBaseData() {
    //     this.specialistLoading = true;
    //     this.cdr.detectChanges();
    //     this.specialistAllSlots = [];
    //     this.specialistData = [];
    //     this.filteredBookedAppointments = [];
    //     this.availableDates = [];

    //     try {
    //         const productsSnap = await runInInjectionContext(this.injector, () =>
    //             getDocs(query(
    //                 collection(this.firestore, 'products'),
    //                 where('mode', '==', 'Priority Mode'),
    //             ))
    //         );

    //         const deliveryPromises = productsSnap.docs.map((productDoc) =>
    //             runInInjectionContext(this.injector, () =>
    //                 getDocs(query(
    //                     collection(this.firestore, 'productToDeliverySequence'),
    //                     where('product', '==', productDoc.ref)
    //                 ))
    //             ).then((snapshot) => ({ productDoc, snapshot }))
    //         );

    //         const allDeliveryResults = await Promise.all(deliveryPromises);

    //         const activityFetchList: { productDoc: any; productName: string; activityRef: any }[] = [];

    //         for (const { productDoc, snapshot } of allDeliveryResults) {
    //             const productName = productDoc.data()['product'];

    //             for (const deliveryDoc of snapshot.docs) {
    //                 const deliveryOptions = deliveryDoc.data()['deliveryoptions'];
    //                 if (!Array.isArray(deliveryOptions) || deliveryOptions.length === 0) continue;

    //                 for (const option of deliveryOptions) {
    //                     const deliverySequence = option?.deliverysequence;
    //                     if (!Array.isArray(deliverySequence)) continue;

    //                     for (const sequenceItem of deliverySequence) {
    //                         if (sequenceItem.activity) {
    //                             activityFetchList.push({
    //                                 productDoc,
    //                                 productName,
    //                                 activityRef: sequenceItem.activity,
    //                             });
    //                         }
    //                     }
    //                 }
    //             }
    //         }

    //         const activityResults: { productDoc: any; productName: string; activityRef: any; snap: any }[] = [];
    //         const actBatchSize = 15;

    //         for (let i = 0; i < activityFetchList.length; i += actBatchSize) {
    //             const batch = activityFetchList.slice(i, i + actBatchSize);
    //             const batchResults = await Promise.all(
    //                 batch.map((item) =>
    //                     runInInjectionContext(this.injector, () =>
    //                         getDoc(item.activityRef)
    //                     ).then((snap) => ({ ...item, snap }))
    //                 )
    //             );
    //             activityResults.push(...batchResults);
    //         }

    //         const seenTypeIds = new Map<string, any>();
    //         this.specialistSequences = [];

    //         for (const { productDoc, productName, snap: activitySnap } of activityResults) {
    //             if (!activitySnap.exists()) continue;

    //             const activityData = activitySnap.data();
    //             const appointmentTypeId = activityData['id'];
    //             const appointmentTypeName = activityData['appointmenttype'];

    //             if (!appointmentTypeId || !appointmentTypeName) continue;

    //             if (seenTypeIds.has(appointmentTypeId)) {
    //                 seenTypeIds.get(appointmentTypeId).productIds.add(productDoc.id);
    //             } else {
    //                 const entry = {
    //                     productId: productDoc.id,
    //                     productIds: new Set<string>([productDoc.id]),
    //                     productName,
    //                     appointmentType: appointmentTypeName,
    //                     appointmentTypeId,
    //                 };
    //                 seenTypeIds.set(appointmentTypeId, entry);
    //                 this.specialistSequences.push(entry);
    //             }
    //         }

    //         this.specialistSequences.sort((a: any, b: any) =>
    //             (a.appointmentType || '').localeCompare(b.appointmentType || '')
    //         );

    //         this.specialistLoading = false;
    //     } catch (error) {
    //         console.error('Error loading specialist base data:', error);
    //         this.specialistLoading = false;
    //         this.cdr.detectChanges();
    //     }
    // }

    // get filteredSpecialistSequences(): any[] {
    //     const selected = (this.productFilterControl?.value as string[]) || [];
    //     if (!selected.length || this.allProductsSelected) return this.specialistSequences;

    //     const selectedProductIds = new Set<string>();

    //     for (const label of selected) {
    //         const cardId = [...this.visibleCardIds, ...this.hiddenCardIds]
    //             .find(id => this.getCardName(id) === label);

    //         if (cardId) {
    //             for (const pid of this.getCardProductIds(cardId)) {
    //                 selectedProductIds.add(pid);
    //             }
    //         }
    //     }

    //     if (selectedProductIds.size === 0) return this.specialistSequences;

    //     return this.specialistSequences.filter(seq => {
    //         for (const pid of seq.productIds) {
    //             if (selectedProductIds.has(pid)) return true;
    //         }
    //         return false;
    //     });
    // }

    // async fetchSpecialistSlotsAndCompute(appointmentTypeId: string) {
    //     if (!this.specialistStartDate || !this.specialistEndDate) return;

    //     const filteredSequences = appointmentTypeId
    //         ? this.specialistSequences.filter(
    //             (seq: any) => seq.appointmentTypeId === this.selectedAppointmentTypeId
    //         )
    //         : this.specialistSequences;
    //     const total = filteredSequences.length;

    //     this.specialistLoading = true;
    //     this.cdr.detectChanges();
    //     try {
    //         const rangeStart = new Date(this.specialistStartDate);
    //         rangeStart.setHours(0, 0, 0, 0);

    //         const rangeEnd = new Date(this.specialistEndDate);
    //         rangeEnd.setHours(23, 59, 59, 999);

    //         const results: any[] = [];

    //         for (let i = 0; i < filteredSequences.length; i++) {
    //             const seq = filteredSequences[i];
    //             const typeId = seq.appointmentTypeId;
    //             const roles = this.specialistRolesMap[typeId] || [];
    //             const eisMap = this.specialistEISMap[typeId] || {};
    //             const matchedSlots: any[] = [];

    //             for (const role of roles) {
    //                 const eisProfiles = eisMap[role] || [];
    //                 for (const eisProfile of eisProfiles) {
    //                     const snapshot = await runInInjectionContext(this.injector, () =>
    //                         getDocs(query(
    //                             collection(this.firestore, 'availability'),
    //                             where('profileref', '==', doc(this.firestore, eisProfile)),
    //                             where(
    //                                 'appointments',
    //                                 'array-contains',
    //                                 doc(this.firestore, 'appointmenttype/' + typeId)
    //                             ),
    //                             where('starttime', '>=', rangeStart),
    //                             where('starttime', '<=', rangeEnd)
    //                         ))
    //                     );

    //                     snapshot.forEach((slotDoc) => {
    //                         const slotArray = slotDoc.data()[typeId];
    //                         if (!Array.isArray(slotArray)) return;

    //                         for (let a = 0; a < slotArray.length; a++) {
    //                             const slot = slotArray[a];
    //                             const slotStart =
    //                                 slot.slotstart?.toDate?.()
    //                                 || (slot.slotstart ? new Date(slot.slotstart) : null);
    //                             if (
    //                                 !slotStart
    //                                 || slotStart < rangeStart
    //                                 || slotStart > rangeEnd
    //                             ) continue;

    //                             matchedSlots.push({
    //                                 slotStart: slot.slotstart,
    //                                 slotEnd: slot.slotend,
    //                                 booked: slot.booked || false,
    //                                 available: slot.available || false,
    //                                 eisprofile: eisProfile,
    //                                 // Identifiers needed to write the appointment's
    //                                 // `slotdata` and to flip the slot to booked.
    //                                 docid: slotDoc.id,
    //                                 index: a,
    //                                 appointmentrole: role,
    //                             });
    //                         }
    //                     });
    //                 }
    //             }

    //             results.push({
    //                 appointmentTypeId: typeId,
    //                 appointmentTypeName: seq.appointmentType,
    //                 productName: seq.productName,
    //                 productId: seq.productId,
    //                 slots: matchedSlots,
    //             });

    //             // progress update
    //             if ((i + 1) % 5 === 0 || i === total - 1) {
    //                 this.specialistLoadProgress = `${i + 1} / ${total}`;
    //                 this.cdr.detectChanges();
    //             }
    //         }

    //         this.specialistAllSlots = results;
    //         this.specialistLoadProgress = '';
    //         const totalSlotsFetched = results.reduce((sum, r) => sum + r.slots.length, 0);
    //         this.computeSpecialistDisplayData();
    //     } catch (error) {
    //         console.error('Error fetching specialist slots:', error);
    //     } finally {
    //         this.specialistLoading = false;
    //         this.cdr.detectChanges();
    //     }
    // }

    // computeSpecialistDisplayData() {
    //     let totalSlots = 0;
    //     let totalBooked = 0;
    //     let totalAvailable = 0;

    //     const productMap = new Map<string, { name: string; booked: number; total: number }>();
    //     const specialistMap = new Map<string, {
    //         productId: string;
    //         productNames: Set<string>;
    //         appointmentTypeName: string;
    //         appointmentTypeId: string;
    //         totalSlots: number;
    //         booked: number;
    //         available: number;
    //     }>();

    //     const productColors = [
    //         '#3b82f6', '#8b5cf6', '#14b8a6', '#f59e0b', '#ef4444',
    //         '#6366f1', '#10b981', '#0891b2', '#be123c', '#7c3aed'
    //     ];

    //     for (const appointmentSlot of this.specialistAllSlots) {
    //         const productName = appointmentSlot.productName || 'Unknown';
    //         const productId = appointmentSlot.productId;
    //         const appointmentTypeName = appointmentSlot.appointmentTypeName;
    //         const appointmentTypeId = appointmentSlot.appointmentTypeId;

    //         if (!productMap.has(productId)) {
    //             productMap.set(productId, { name: productName, booked: 0, total: 0 });
    //         }
    //         const productEntry = productMap.get(productId)!;
    //         for (const slot of appointmentSlot.slots) {
    //             totalSlots++;
    //             productEntry.total++;

    //             const eisId = (slot.eisprofile || '').split('/').pop() || 'unknown';

    //             if (!specialistMap.has(eisId)) {
    //                 specialistMap.set(eisId, {
    //                     productId: '',
    //                     productNames: new Set(),
    //                     appointmentTypeName: '',
    //                     appointmentTypeId: '',
    //                     totalSlots: 0,
    //                     booked: 0,
    //                     available: 0,
    //                 });
    //             }
    //             const specialistEntry = specialistMap.get(eisId)!;
    //             specialistEntry.productId = productId;
    //             specialistEntry.appointmentTypeName = appointmentTypeName;
    //             specialistEntry.appointmentTypeId = appointmentTypeId;
    //             specialistEntry.productNames.add(productName);
    //             specialistEntry.totalSlots++;

    //             if (slot.booked) {
    //                 totalBooked++;
    //                 productEntry.booked++;
    //                 specialistEntry.booked++;
    //             } else if (slot.available) {
    //                 totalAvailable++;
    //                 specialistEntry.available++;
    //             }
    //         }
    //     }

    //     this.slotOverview = {
    //         totalSlots,
    //         booked: totalBooked,
    //         available: totalAvailable,
    //         bookingRate: totalSlots > 0 ? Math.round((totalBooked / totalSlots) * 100) : 0,
    //     };

    //     let colorIndex = 0;
    //     this.slotsByProduct = [];

    //     for (const [, entry] of productMap) {
    //         if (entry.total > 0) {
    //             this.slotsByProduct.push({
    //                 name: entry.name,
    //                 booked: entry.booked,
    //                 total: entry.total,
    //                 pct: Math.round((entry.booked / entry.total) * 100),
    //                 color: productColors[colorIndex % productColors.length],
    //             });
    //             colorIndex++;
    //         }
    //     }
    //     this.slotsByProduct.sort((a, b) => b.total - a.total);

    //     const productClassList = ['upi', 'wig', 'ftm', 'pto', 'ei', 'cs'];
    //     this.specialistData = [];
    //     for (const [eisId, entry] of specialistMap) {
    //         if (entry.totalSlots === 0) continue;

    //         const name = this.mapprofile[eisId] || this.mapMetaData[eisId]?.['name'] || eisId;
    //         const utilizationPct = Math.round((entry.booked / entry.totalSlots) * 100);

    //         let utilizationNote = '';
    //         let utilizationNoteColor = '';
    //         if (entry.available > 0 && utilizationPct < 60) {
    //             utilizationNote = 'needs bookings';
    //             utilizationNoteColor = '#f59e0b';
    //         } else if (entry.available > 0) {
    //             utilizationNote = `${entry.available} open`;
    //             utilizationNoteColor = '#10b981';
    //         }

    //         this.specialistData.push({
    //             name,
    //             eisId,
    //             role: 'Specialist',
    //             appointmentTypeName: entry.appointmentTypeName,
    //             appointmentTypeId: entry.appointmentTypeId,
    //             productId: entry.productId,
    //             productClass: productClassList[this.specialistData.length % productClassList.length],
    //             appointmentsGiven: entry.totalSlots,
    //             booked: entry.booked,
    //             availableSlots: entry.available,
    //             utilizationPct,
    //             utilizationNote: utilizationNote || undefined,
    //             utilizationNoteColor: utilizationNoteColor || undefined,
    //         });
    //     }
    //     this.specialistData.sort((a, b) => b.appointmentsGiven - a.appointmentsGiven);
    // }

    // async onActivityChange(appointmentTypeId: string) {
    //     this.selectedAppointmentTypeId = appointmentTypeId;
    //     if (!appointmentTypeId) return;

    //     const rolesSnap = await runInInjectionContext(this.injector, () =>
    //         getDocs(query(
    //             collection(this.firestore, 'AppointmentType-To-Roles'),
    //             where(
    //                 'assigned_appttype_ref',
    //                 '==',
    //                 doc(this.firestore, `appointmenttype/${this.selectedAppointmentTypeId}`)
    //             ),
    //             limit(1)
    //         ))
    //     );

    //     const roles: string[] = [];
    //     rolesSnap.forEach((roleDoc) => {
    //         const requiredRoles = roleDoc.data()['required_role'] ?? [];
    //         const additionalRoles = roleDoc.data()['additional_role'] ?? [];
    //         [...requiredRoles, ...additionalRoles].forEach((role: any) => {
    //             if (role?.path) roles.push(role.path);
    //         });
    //     });
    //     this.specialistRolesMap[this.selectedAppointmentTypeId] = roles;

    //     const eisMap: { [role: string]: string[] } = {};
    //     await Promise.all(
    //         roles.map(async (rolePath) => {
    //             const eisSnap = await runInInjectionContext(this.injector, () =>
    //                 getDocs(query(
    //                     collection(this.firestore, 'Roles-To-EIS'),
    //                     where(
    //                         'assigned_role_ref',
    //                         '==',
    //                         doc(this.firestore, rolePath)
    //                     )
    //                 ))
    //             );
    //             const eisRefs: string[] = [];
    //             eisSnap.forEach((eisDoc) => {
    //                 const assignedEis = eisDoc.data()['assigned_eis'] ?? [];
    //                 assignedEis.forEach((eis: any) => {
    //                     eisRefs.push(eis.path);
    //                 });
    //             });
    //             eisMap[rolePath] = eisRefs;
    //         })
    //     );
    //     this.specialistEISMap[this.selectedAppointmentTypeId] = eisMap;
    //     await this.fetchSpecialistSlotsAndCompute(this.selectedAppointmentTypeId);
    // }

    // async openSpecialistSlots(eisId: string) {
    //     if (this.expandedSpecialist === eisId) {
    //         this.expandedSpecialist = null;
    //         this.filteredBookedAppointments = [];
    //         return;
    //     }
    //     this.selectedEISId = eisId;
    //     this.filteredBookedAppointments = [];
    //     this.specialistBookedAll = [];
    //     this.expandedSpecialist = eisId;

    //     // Load ALL appointments for the month (cancelled==false + starttime range —
    //     // an index that already exists). We deliberately DON'T use the 'custom'
    //     // mode here: adding `appointment ==` needs a separate composite index that
    //     // isn't provisioned. Filtering by type/host client-side avoids that and
    //     // also lets us label cross-type "busy" slots.
    //     await this.filterAppointmentsByType('all', null);
    //     // Appointment hosts are stored as profile_data/<eisId> refs, so the host
    //     // path's last segment IS the specialist's eisId (NOT mapMetaData[eisId].profileid).
    //     const hostIsThisSpecialist = (appointment: any) =>
    //         appointment?.hosts?.some((host: any) => {
    //             const hostPath = host?.path || host?.id || host || '';
    //             return String(hostPath).split('/').pop() === eisId;
    //         });

    //     // All of this specialist's active bookings, regardless of appointment type
    //     // (drives the "who/what occupies this slot" labels in the seat map).
    //     this.specialistBookedAll = this.allAppointments.filter(
    //         (appointment: any) => hostIsThisSpecialist(appointment) && !appointment?.attended
    //     );

    //     // Bookings for the currently selected appointment type only (booked-list).
    //     this.filteredBookedAppointments = this.specialistBookedAll.filter(
    //         (appointment: any) =>
    //             appointment?.appointment?.id === this.selectedAppointmentTypeId
    //     );

    //     this.mergedSeatSlots = this.computeMergedSeatSlots();
    // }

    // Extract the booked participant id from an appointment's stored reference.
    // private getBookedParticipantId(appointment: any): string | null {
    //     return (
    //         appointment?.bookedby?.id ||
    //         appointment?.bookedby?.path?.split('/')?.pop() || null
    //     );
    // }

    // getSpecialistAvailability(eisProfile: string) {
    //     this.selectedEisProfile = eisProfile;
    //     this.generateWeekDates();

    //     // Auto-select the first day that actually has slots (skip empty days).
    //     const firstWithSlots =
    //         this.availableDates.find((d: any) => d.hasSlots) || this.availableDates[0];
    //     if (firstWithSlots) {
    //         this.onDateSelect(firstWithSlots);
    //     }
    // }

    // setSpecialistView(view: string) {
    //     this.selectedView = view;
    //     if (
    //         view === 'available' &&
    //         this.availableDates.length > 0
    //     ) {
    //         this.onDateSelect(this.availableDates[0]);
    //     }
    // }

    // All slots (booked + available) for the selected specialist on a given day.
    // private getSlotsForDate(dateStr: string): any[] {
    //     const appointmentData = this.specialistAllSlots.find(
    //         (item: any) => item.appointmentTypeId === this.selectedAppointmentTypeId
    //     );
    //     if (!appointmentData) return [];
    //     return (appointmentData.slots || []).filter(
    //         (slot: any) =>
    //             slot?.eisprofile?.split('/').pop() === this.selectedEisProfile &&
    //             slot.slotStart?.toDate?.().toDateString() === dateStr
    //     );
    // }

    // onDateSelect(date: any) {
    //     this.selectedDate = date.fullDate.toDateString();

    //     const raw = this.getSlotsForDate(this.selectedDate)
    //         .sort((a: any, b: any) =>
    //             (a.slotStart?.toDate?.()?.getTime() || 0) - (b.slotStart?.toDate?.()?.getTime() || 0)
    //         );

    //     // Deduplicate: same time + same booked/available state = duplicate
    //     const seen = new Set<string>();
    //     this.selectedSpecialistSlots = raw.filter((slot: any) => {
    //         const key = `${slot.slotStart?.toDate?.()?.getTime()}_${slot.booked}_${slot.available}`;
    //         if (seen.has(key)) return false;
    //         seen.add(key);
    //         return true;
    //     });

    //     this.mergedSeatSlots = this.computeMergedSeatSlots();
    // }

    // // Slot counts for the currently selected day (drive the seat-map summary).
    // get selectedDayAvailableCount(): number {
    //     return (this.selectedSpecialistSlots || []).filter((s: any) => s.available && !s.booked).length;
    // }
    // get selectedDayBookedCount(): number {
    //     return (this.selectedSpecialistSlots || []).filter((s: any) => s.booked).length;
    // }
    // get selectedDayUnavailableCount(): number {
    //     return (this.selectedSpecialistSlots || []).filter((s: any) => !s.available && !s.booked).length;
    // }

    // Find the appointment occupying a slot's time for this specialist — works for
    // both "booked" slots (this appointment type) and "unavailable" slots (the
    // specialist is busy with a DIFFERENT appointment type that overlaps).
    // getSlotBookingInfo(slot: any): { name: string; type: string } | null {
    //     const start: Date | null = slot?.slotStart?.toDate?.() ?? null;
    //     const end: Date | null = slot?.slotEnd?.toDate?.() ?? null;
    //     if (!start) return null;

    //     const match = (this.specialistBookedAll || []).find((a: any) => {
    //         const aStart: Date | null = a?.starttime?.toDate?.() ?? null;
    //         const aEnd: Date | null = a?.endtime?.toDate?.() ?? null;
    //         if (!aStart) return false;
    //         // Prefer a true time-overlap test; fall back to same-minute start.
    //         if (aEnd && end) return aStart < end && aEnd > start;
    //         return Math.floor(aStart.getTime() / 60000) === Math.floor(start.getTime() / 60000);
    //     });
    //     if (!match) return null;

    //     return {
    //         name: this.resolveBookedParticipantName(match),
    //         type: this.resolveAppointmentType(match) || '',
    //     };
    // }

    // // Merges consecutive booked slots for the same participant into one card.
    // private getAppointmentTypeId(appointment: any): string | null {
    //     return (
    //         appointment?.appointment?.id ||
    //         appointment?.appointment?.path?.split('/')?.pop() ||
    //         null
    //     );
    // }

    // private computeMergedSeatSlots(): any[] {
    //     const slots = [...(this.selectedSpecialistSlots || [])];
    //     const result: any[] = [];

    //     const findAppointmentForSlot = (s: any) => {
    //         const start: Date | null = s?.slotStart?.toDate?.() ?? null;
    //         const end: Date | null = s?.slotEnd?.toDate?.() ?? null;

    //         if (!start) return null;

    //         return (this.specialistBookedAll || []).find((a: any) => {
    //             const aStart: Date | null = a?.starttime?.toDate?.() ?? null;
    //             const aEnd: Date | null = a?.endtime?.toDate?.() ?? null;

    //             if (!aStart) return false;
    //             if (aEnd && end) {
    //                 return aStart < end && aEnd > start;
    //             }
    //             return (
    //                 Math.floor(aStart.getTime() / 60000) ===
    //                 Math.floor(start.getTime() / 60000)
    //             );
    //         });
    //     };

    //     const participantIds: (string | null)[] = slots.map((s: any) => {
    //         if (s.available && !s.booked) return null;
    //         const match = findAppointmentForSlot(s);
    //         return this.getBookedParticipantId(match);
    //     });

    //     const appointmentTypeIds: (string | null)[] = slots.map((s: any) => {
    //         if (s.available && !s.booked) return null;
    //         const match = findAppointmentForSlot(s);
    //         return this.getAppointmentTypeId(match);
    //     });

    //     const isOccupied = (s: any) => s.booked || (!s.available && !s.booked);

    //     let i = 0;

    //     while (i < slots.length) {
    //         const slot = slots[i];

    //         if (!isOccupied(slot)) {
    //             result.push({
    //                 ...slot,
    //                 _merged: false,
    //                 _mergedEnd: slot.slotEnd
    //             });

    //             i++;
    //             continue;
    //         }

    //         const participantId = participantIds[i];
    //         const appointmentTypeId = appointmentTypeIds[i];

    //         if (!participantId) {
    //             result.push({
    //                 ...slot,
    //                 _merged: false,
    //                 _mergedEnd: slot.slotEnd
    //             });

    //             i++;
    //             continue;
    //         }

    //         let j = i + 1;

    //         while (
    //             j < slots.length &&
    //             isOccupied(slots[j]) &&
    //             participantIds[j] === participantId &&
    //             appointmentTypeIds[j] === appointmentTypeId
    //         ) {
    //             j++;
    //         }

    //         if (j > i + 1) {
    //             result.push({
    //                 ...slot,
    //                 _merged: true,
    //                 _mergedEnd:
    //                     slots[j - 1]?.slotEnd ??
    //                     slots[j - 1]?.slotStart,
    //                 _mergeCount: j - i
    //             });
    //         } else {
    //             result.push({
    //                 ...slot,
    //                 _merged: false,
    //                 _mergedEnd: slot.slotEnd
    //             });
    //         }
    //         i = j;
    //     }
    //     return result;
    // }

    // Resolve the participant a booking belongs to. Real appointment docs store
    // the client in `bookedby` (a profile_data ref → has `.id`/`.path`); our
    // optimistic local appointments use `profileid`. Handle both + a name map.
    // private resolveBookedParticipantName(appointment: any): string {
    //     const participantId = this.getBookedParticipantId(appointment);
    //     if (!participantId) return 'Booked';
    //     // Resolve the display name straight from loaded metadata.
    //     return (
    //         this.mapMetaData[participantId]?.name ||
    //         this.mapprofile[participantId] ||
    //         'Booked'
    //     );
    // }

    // // Convenience: just the participant name for a booked slot (used in tooltips).
    // getBookedProfileName(slot: any): string {
    //     return this.getSlotBookingInfo(slot)?.name || '';
    // }

    // // Booked client appointments for the currently selected day.
    // get bookedForSelectedDate(): any[] {
    //     if (!this.selectedDate) return [];
    //     return (this.filteredBookedAppointments || []).filter(
    //         (a: any) => a?.starttime?.toDate?.().toDateString() === this.selectedDate
    //     );
    // }

    // generateWeekDates() {
    //     this.availableDates = [];
    //     const currentDate = new Date(this.specialistStartDate);
    //     while (currentDate <= this.specialistEndDate) {
    //         const dateStr = new Date(currentDate).toDateString();
    //         const slots = this.getSlotsForDate(dateStr);
    //         const availableCount = slots.filter((s: any) => s.available && !s.booked).length;
    //         this.availableDates.push({
    //             fullDate: new Date(currentDate),
    //             date: currentDate.getDate(),
    //             day: currentDate
    //                 .toLocaleDateString('en-US', {
    //                     weekday: 'short',
    //                 })
    //                 .toUpperCase(),
    //             hasSlots: slots.length > 0,
    //             slotCount: slots.length,
    //             availableCount,
    //         });
    //         currentDate.setDate(currentDate.getDate() + 1);
    //     }
    // }

    get visibleCardIds(): string[] {
        return this.memoGet('vci', () => {
            const allProductIds = this.allProductIdsFromRaw;
            const seen = new Set<string>();
            const result: string[] = [];

            for (const groupName of Object.keys(this.mergedGroupIds)) {
                const groupPids = this.mergedGroupIds[groupName];
                const hasData = [...groupPids].some((pid) => allProductIds.has(pid));
                if (hasData) {
                    result.push('group:' + groupName);
                    for (const pid of groupPids) seen.add(pid);
                }
            }

            for (const pid of allProductIds) {
                if (seen.has(pid)) continue;
                if (this.hiddenProductIds.has(pid)) continue;
                result.push(pid);
            }

            return result.sort((a, b) => this.getCardGroupedAll(b).length - this.getCardGroupedAll(a).length);
        });
    }

    get hiddenCardIds(): string[] {
        return this.memoGet('hci', () => {
            const allProductIds = this.allProductIdsFromRaw;
            return [...allProductIds]
                .filter((pid) => this.hiddenProductIds.has(pid))
                .sort((a, b) => this.getCardGroupedAll(b).length - this.getCardGroupedAll(a).length);
        });
    }

    // ===== Option A redesign: top-of-page KPIs derived from existing data =====
    get kpiActivePipeline(): number {
        return this.memoGet('kpiAP', () =>
            this.visibleCardIds.reduce(
                (sum, id) => sum + this.getCardGroupedFiltered(id).length, 0
            )
        );
    }
    /**
     * In-delivery headcount.
     *
     * Spans visible AND hidden products. Hiding a product is a Products-table display
     * preference, not a filter on people: populateActionableCohorts (Awaiting / Ready /
     * Stuck / Not-consuming) never consults hiddenProductIds, and getCompletionSummary
     * already sums both lists. Iterating visibleCardIds alone made this the one funnel
     * number computed over a smaller population than the ones beside it, so a participant
     * in a hidden product could be counted as Stuck but not as In delivery.
     *
     * Product-filter scoping is unaffected: both visibleCardIds and hiddenCardIds are
     * built from allProductIdsFromRaw, which applies itemPassesProductFilter.
     */
    get kpiOngoingTotal(): number {
        return this.memoGet('kpiOG', () =>
            [...this.visibleCardIds, ...this.hiddenCardIds].reduce(
                (sum, id) => sum + (this.getCardFunnel(id)?.ongoing?.length || 0), 0
            )
        );
    }
    getCardOngoing(cardId: string): number {
        return this.getCardFunnel(cardId)?.ongoing?.length || 0;
    }
    get kpiReadyToInitiate(): number {
        return this.originalData?.['readyForInitiation']?.count || 0;
    }
    get kpiStuck(): number {
        return this.originalData?.['stuckCases']?.count || 0;
    }
    get kpiAwaitingTotal(): number {
        return this.originalData?.['awaitingInitiation']?.count || 0;
    }
    get kpiInitiatedNotConsuming(): number {
        return this.originalData?.['currentJourneyInitiated']?.count || 0;
    }
    get kpiCompletedTotal(): number {
        return this.getCompletionSummary().totalCompleted;
    }
    get kpiAvgComplete(): number {
        return this.getCompletionSummary().avgStartToDone;
    }

    /**
     * Is there actually an average to show?
     *
     * avgStartToDone falls back to 0 when nothing completed (see getCompletionSummary), and "0d"
     * reads as "completes same-day" rather than "no completions to measure". Same fake-zero the
     * DAYS WAITING fix removed; the tile says "Not recorded" instead.
     */
    get hasAvgCompleteData(): boolean {
        return this.getCompletionSummary().totalCompleted > 0;
    }
    // get hasSpecialistData(): boolean {
    //     return (this.slotOverview?.totalSlots || 0) > 0;
    // }

    // ===== Ported design getters (delivery-dashboard hero focuses on ongoing) =====
    // (kpiOngoingTotal already exists above; ongoingByCard delegates to getCardOngoing)
    ongoingByCard(cardId: string): number {
        return this.getCardOngoing(cardId);
    }
    get ongoingMaxAcrossProducts(): number {
        return Math.max(1, ...this.visibleCardIds.map(id => this.getCardOngoing(id)));
    }
    ongoingPctOfMax(cardId: string): number {
        return pctOfMax(this.getCardOngoing(cardId), this.ongoingMaxAcrossProducts);
    }
    // Stage column → color modifier class (Stages kanban) — rule in delivery-dashboard.engine.ts
    stageColorClass(stage: string): string {
        return stageColorClass(stage);
    }
    // Dot color class for product rows (cycles through 5-color set by index)
    productDotClass(idx: number): string {
        return productDotClass(idx);
    }
    // Participants tab count (sum across the 3 sub-cohorts)
    get participantsTotalCount(): number {
        return (this.originalData?.['awaitingInitiation']?.count || 0)
            + (this.originalData?.['currentJourneyInitiated']?.count || 0)
            + (this.originalData?.['stuckCases']?.count || 0);
    }

    // ===== Funnel / attention flags → Participants tab =====
    // v3: one Participants list with status chips replaces the four cohort sub-tabs,
    // so a flag now opens that list on the matching chip.
    navToAttention(target: 'stuck' | 'awaiting' | 'ready' | 'idle') {
        this.v3OpenParticipants(target);
    }

    // Human-readable active sub-tab name for the Export button label
    get participantsActiveTabName(): string {
        switch (this.currentTabIndex) {
            case 0: return 'Yet to Start';
            case 1: return 'Idle';
            case 2: return 'Stuck';
            default: return '';
        }
    }

    // Bulk Initiate Ready — confirmation gate (Batch B)
    // bulkInitiateReady() {
    //     const readyCount = this.kpiReadyToInitiate;
    //     if (readyCount === 0) {
    //         alert('No participants are currently in the Ready state to initiate.');
    //         return;
    //     }
    //     const ok = confirm(
    //         `Bulk-initiate ${readyCount} participant${readyCount === 1 ? '' : 's'}?\n\n` +
    //         `This will trigger the initiation flow for everyone currently in the Ready state. ` +
    //         `This action cannot be undone in one click.`
    //     );
    //     if (!ok) return;
    //     // Surface intent — actual bulk logic is not yet implemented in the backend.
    //     alert(`Bulk-initiate triggered for ${readyCount} participant${readyCount === 1 ? '' : 's'}. ` +
    //         `Backend wiring is pending — this is a UX-confirmed stub.`);
    // }

    // First-letter monogram for a product (replaces emoji icons in Completion History).
    // 1 word → first 2 letters; 2 words → 2 initials; 3+ words → 3 initials.
    // Avoids collisions when several products share a common prefix
    // (e.g., "EI Solution" vs "EI Starter Pack" both starting with "EI").
    productMonogram(name: string): string {
        return productMonogram(name);
    }

    /**
     * Spoken form of a product's stage mix, for the bar's title and aria-label.
     *
     * The bar carries no text of its own, so without this the split is only available
     * to someone who can see and hover five coloured segments. Order matches the legend
     * and the segment order, which came across from the deleted
     * "Delivery Pipeline by Product" panel.
     */
    stageMixLabel(cardId: string): string {
        const f = this.getCardFunnel(cardId);
        const parts: Array<[string, number]> = [
            ['Yet to Start', f?.awaiting?.length || 0],
            ['Init', f?.initiated?.length || 0],
            ['Started', f?.started?.length || 0],
            ['Ongoing', f?.ongoing?.length || 0],
            ['Done', f?.completed?.length || 0],
        ];
        const total = parts.reduce((sum, [, n]) => sum + n, 0);
        if (total === 0) return 'No participants in the pipeline yet';
        return parts.map(([k, n]) => k + ' ' + n).join(', ') + ' (total ' + total + ')';
    }

    // Per-product pipeline total, also the stage-mix bar's "is there anything here" test
    getCardPipelineTotal(cardId: string): number {
        const f = this.getCardFunnel(cardId);
        return (f?.initiated?.length || 0)
            + (f?.awaiting?.length || 0)
            + (f?.started?.length || 0)
            + (f?.ongoing?.length || 0)
            + (f?.completed?.length || 0);
    }


    // Avg-time gauge benchmark
    avgTimeTarget = 30;
    get avgTimePct(): number {
        return avgTimePct(this.kpiAvgComplete || 0, this.avgTimeTarget);
    }

    // ===== v4 layout: product strip, funnel caption, delivery-speed gauge ==========
    //
    // The strip is a one-click VIEW of productFilterControl, not a second filter.
    // Multi-select stays in the Products dropdown; both render from the same control,
    // so they cannot disagree. Scoping itself still rides on itemPassesProductFilter
    // (via allProductIdsFromRaw) and populateActionableCohorts' label check - no third
    // mechanism is introduced here.

    /**
     * The multi-select label for a card id.
     *
     * Mirrors cardLabelForProductId, which is what availableCardLabels is built from and
     * what populateActionableCohorts matches on, so a chip click resolves a product the
     * same way every other part of the board does.
     */
    private cardFilterLabel(cardId: string): string {
        if (cardId.startsWith('group:')) return cardId.slice('group:'.length);
        return this.cardLabelForProductId(cardId);
    }

    /** True when the filter is narrowed to exactly this one product. */
    isStripSelected(cardId: string): boolean {
        if (!this.productFilterActive) return false;
        const sel = (this.productFilterControl?.value as string[]) || [];
        return sel.length === 1 && sel[0] === this.cardFilterLabel(cardId);
    }

    /** True when nothing is narrowed - the "All products" chip is the active one. */
    get isStripAllSelected(): boolean {
        return !this.productFilterActive;
    }

    /** Strip click -> write the product filter, then run the normal change path. */
    async selectProductFromStrip(cardId: string | null): Promise<void> {
        const next = cardId === null
            ? [...this.availableCardLabels]
            : [this.cardFilterLabel(cardId)].filter(Boolean);
        this.productFilterControl?.setValue(next);
        await this.onProductMultiFilterChange();
    }

    /**
     * Delivery-speed gauge: a 0-90 day scale with the target marked inside it, rather
     * than a bar where 100% IS the target. A 45-day average against a 30-day target reads
     * as "past the mark, with road left", not as an uninterpretable 150%.
     */
    readonly avgGaugeMaxDays = 90;
    get avgGaugePct(): number {
        const v = this.kpiAvgComplete || 0;
        return Math.max(0, Math.min(100, Math.round((v / this.avgGaugeMaxDays) * 100)));
    }
    get avgTargetMarkPct(): number {
        return Math.round((this.avgTimeTarget / this.avgGaugeMaxDays) * 100);
    }

    /** Scope captions - say out loud what the numbers below are counting. */
    get speedScopeLabel(): string {
        if (!this.productFilterActive) return 'Across all products';
        const sel = (this.productFilterControl?.value as string[]) || [];
        return sel.length === 1 ? 'Scoped to ' + sel[0] : 'Scoped to ' + sel.length + ' products';
    }
    get funnelScopeCaption(): string {
        if (this.productFilterActive) {
            const sel = (this.productFilterControl?.value as string[]) || [];
            const who = sel.length === 1 ? sel[0] + ' participants' : 'these participants';
            return 'Where ' + who + ' currently sit, from payment through to delivered.';
        }
        return 'Where everyone currently sits, from payment through to delivered - across '
            + this.visibleCardIds.length + ' active products.';
    }

    // Live "last updated" stamp — stored string so Angular's double-check pass sees the same value.
    // Updated every 5 s outside the Angular zone to avoid NG0100.
    lastUpdated = new Date();
    lastUpdatedRelative = 'just now';
    private _lastUpdatedTimer: ReturnType<typeof setInterval> | null = null;

    private computeLastUpdatedRelative(): string {
        return relativeUpdatedLabel(Math.floor((Date.now() - this.lastUpdated.getTime()) / 1000));
    }

    private startLastUpdatedTimer() {
        if (this._lastUpdatedTimer) return;
        this.ngZone.runOutsideAngular(() => {
            this._lastUpdatedTimer = setInterval(() => {
                const next = this.computeLastUpdatedRelative();
                if (next !== this.lastUpdatedRelative) {
                    this.ngZone.run(() => {
                        this.lastUpdatedRelative = next;
                        this.cdr.markForCheck();
                    });
                }
            }, 5000);
        });
    }

    get allProductIdsFromRaw(): Set<string> {
        return this.memoGet('apidsR', () => {
            const ids = new Set<string>();
            for (const item of this.allMatchedProductsRaw) {
                if (!this.itemPassesProductFilter(item)) continue;
                const pid = item['productref']?.id;
                if (pid) ids.add(pid);
            }
            return ids;
        });
    }

    getCardProductIds(cardId: string): string[] {
        if (cardId.startsWith('group:')) {
            const groupName = cardId.replace('group:', '');
            const mergedIds = [...(this.mergedGroupIds[groupName] || [])];
            return mergedIds;
        }
        return [cardId];
    }

    getCardName(cardId: string): string {
        if (cardId.startsWith('group:')) {
            return cardId.replace('group:', '');
        }
        return this.shortenProductName(this.mapProductName[cardId] || '') || 'Unknown';
    }

    getCardSubNames(cardId: string): string[] {
        if (cardId.startsWith('group:')) {
            const groupName = cardId.replace('group:', '');
            return (this.mergedGroups[groupName] || []);
        }
        return [];
    }

    getCardGroupedAll(cardId: string): any[] {
        return this.getCardProductIds(cardId).flatMap((pid) => this.groupedAll[pid] || []);
    }

    getCardGroupedFiltered(cardId: string): any[] {
        return this.getCardProductIds(cardId).flatMap((pid) => this.groupedFiltered[pid] || []);
    };

    getCardGroupedAddons(cardId: string): any[] {
        return this.getCardProductIds(cardId).flatMap((pid) => this.groupedAddons[pid] || []);
    };

    getCardGroupedThisMonth(cardId: string): any[] {
        return this.getCardProductIds(cardId).flatMap((pid) => this.groupedThisMonth[pid] || []);
    }

    getCardGroupedNextMonth(cardId: string): any[] {
        return this.getCardProductIds(cardId).flatMap((pid) => this.groupedNextMonth[pid] || []);
    }

    getCardGroupedBonus(cardId: string): any[] {
        return this.getCardProductIds(cardId).flatMap((pid) => this.groupedBonus[pid] || []);
    }

    getCardGroupedPurchased(cardId: string): any[] {
        return this.getCardProductIds(cardId).flatMap((pid) => this.groupedPurchased[pid] || []);
    }

    getCardGroupedNotEligible(cardId: string): any[] {
        return this.getCardProductIds(cardId).flatMap((pid) => this.groupedNotEligible[pid] || []);
    };

    getCardGroupedParallel(cardId: string): any[] {
        return this.getCardProductIds(cardId).flatMap((pid) => this.groupedParallel[pid] || []);
    }

    /** People approved for the selected event who hold one of this card's products (one per person). */
    getCardEventConfirmed(cardId: string): any[] {
        const seen = new Set<string>();
        const out: any[] = [];
        for (const pid of this.getCardProductIds(cardId)) {
            for (const p of this.upConfirmedMap?.[pid] || []) {
                const key = p?.requestId || p?.profileid;
                if (seen.has(key)) continue;
                seen.add(key); out.push(p);
            }
        }
        return out;
    }

    v3OpenEventConfirmed(cardId: string): void {
        this.selectedUPConfirmedProduct = this.getCardName(cardId);
        this.selectedUPConfirmedParticipants = this.getCardEventConfirmed(cardId);
        this.upConfirmedModalOpen = true;
    }

    getCardGroupedNonActive(cardId: string): any[] {
        return this.getCardProductIds(cardId).flatMap((pid) => this.groupedNonActive[pid] || []);
    };

    getCardFunnel(cardId: string): any {
        const pids = this.getCardProductIds(cardId);
        return {
            initiated: pids.flatMap((pid) => this.funnelData[pid]?.initiated || []),
            initiatedNow: pids.flatMap((pid) => this.funnelData[pid]?.initiatedNow || []),
            awaiting: pids.flatMap((pid) => this.funnelData[pid]?.awaiting || []),
            started: pids.flatMap((pid) => this.funnelData[pid]?.started || []),
            ongoing: pids.flatMap((pid) => this.funnelData[pid]?.ongoing || []),
            completed: pids.flatMap((pid) => this.funnelData[pid]?.completed || []),
        };
    }

    getCardAvgInitToStart(cardId: string): number {
        return averageDaysBetween(this.v3SpeedSpans(cardId, 'initToStart'));
    }

    getCardAvgStartToComplete(cardId: string): number {
        return averageDaysBetween(this.v3SpeedSpans(cardId, 'startToComplete'));
    }

    getCardActiveSub(cardId: string): number {
        return this.getCardProductIds(cardId).reduce((sum, pid) => sum + this.getActiveSub(pid), 0);
    }

    getCardNonActiveSub(cardId: string): number {
        return this.getCardProductIds(cardId).reduce((sum, pid) => sum + this.getNonActiveSub(pid), 0);
    }

    openCardModal(cardId: string, type: 'all' | 'filtered' | 'thismonth' | 'nextmonth' | 'bonus' | 'addons' | 'purchased' | 'noteligible' | 'nonactive') {
        this.selectedProductId = cardId;
        this.modalType = type;
        this.selectedStatus = 'all';

        let source;
        switch (type) {
            case 'all': source = this.getCardGroupedAll(cardId); break;
            case 'filtered': source = this.getCardGroupedFiltered(cardId); break;
            case 'thismonth': source = this.getCardGroupedThisMonth(cardId); break;
            case 'nextmonth': source = this.getCardGroupedNextMonth(cardId); break;
            case 'bonus': source = this.getCardGroupedBonus(cardId); break;
            case 'addons': source = this.getCardGroupedAddons(cardId); break;
            case 'purchased': source = this.getCardGroupedPurchased(cardId); break;
            case 'noteligible': source = this.getCardGroupedNotEligible(cardId); break;
            case 'nonactive': source = this.getCardGroupedNonActive(cardId); break;
        }

        const grouped = {};
        for (const doc of source || []) {
            const pid = doc['profileid'];
            (grouped[pid] ||= []).push(doc);
        }
        this.allFunnelModalProfiles = grouped;
        this.groupedByProfileAll = { ...grouped };
        return this.groupedByProfileAll;
    }

    filterCardProfiles() {
        if (this.selectedStatus === 'all') {
            this.groupedByProfileAll = { ...this.allFunnelModalProfiles };
            return;
        }

        const filtered: any = {};

        Object.keys(this.allFunnelModalProfiles).forEach(profileId => {
            const matchedProfiles = this.allFunnelModalProfiles[profileId].filter(
                (item: any) => (item.status || '') === this.selectedStatus
            );

            if (matchedProfiles.length > 0) {
                filtered[profileId] = matchedProfiles;
            }
        });

        this.groupedByProfileAll = filtered;
    }

    openCardFunnelModal(cardId: string, type: string, event: Event) {
        event.stopPropagation();
        this.v3ModalTitle = '';
        this.funnelModalProductId = cardId;
        this.funnelModalType = type;
        this.funnelModalOpen = true;

        const funnel = this.getCardFunnel(cardId);
        const source = funnel[type] || [];
        const grouped = {};
        for (const doc of source) {
            const pid = doc['profileid'];
            (grouped[pid] ||= []).push(doc);
        }
        this.funnelModalProfiles = grouped;
    }

    openCardAvgModal(cardId: string, type: 'initToStart' | 'startToComplete', event: Event) {
        event.stopPropagation();
        this.avgModalProductId = cardId;
        this.avgModalType = type;
        this.avgModalOpen = true;

        const details = [];
        // Same spans as the pipeline's How fast: initiated → first booking, first booking → completed.
        for (const { r: item, from, to } of this.v3SpeedSpans(cardId, type)) {
            if (!from || !to) continue;
            details.push({
                name: this.mapMetaData[item['profileid']]?.['name'] || item['profileid'],
                productName: this.mapProductName[item['productref']?.id] || 'Unknown',
                fromDate: from,
                toDate: to,
                days: Math.round((to.getTime() - from.getTime()) / 86400000 * 10) / 10
            });
        }

        this.avgModalDetails = details.sort((a, b) => b.days - a.days);
    }

    toggleHiddenProducts() {
        this.showHiddenProducts = !this.showHiddenProducts;
    }

    resolveProductGroups() {
        const nameToId: { [name: string]: string } = {};
        for (const pid of Object.keys(this.mapProductName)) {
            nameToId[this.mapProductName[pid]] = pid;
        }

        this.hiddenProductIds = new Set();
        for (const name of this.hiddenProductNames) {
            const id = nameToId[name];
            if (id) this.hiddenProductIds.add(id);
        }

        this.mergedGroupIds = {};
        this.productIdToGroup = {};
        for (const groupName of Object.keys(this.mergedGroups)) {
            const ids = new Set<string>();
            for (const name of this.mergedGroups[groupName]) {
                const id = nameToId[name];
                if (id) {
                    ids.add(id);
                    this.productIdToGroup[id] = groupName;
                }
            }
            this.mergedGroupIds[groupName] = ids;
        }
    }

    getDateFromFieldPublic(field: any): Date | null {
        return dateFromField(field);
    }

    isDateInCurrentMonth(date: Date): boolean {
        return isDateInCurrentMonth(date);
    }

    isDateInNextMonth(date: Date): boolean {
        return isDateInNextMonth(date);
    }

    /** Which month column a tentative start lands in, by calendar month from today; null when outside all three. */
    private tentativeStartMonthBucket(ts: any): 'pastMonth' | 'thisMonth' | 'nextMonth' | null {
        const d = this.toDateOrNull(ts);
        if (!d) return null;
        const now = new Date();
        const diff = (d.getFullYear() - now.getFullYear()) * 12 + (d.getMonth() - now.getMonth());
        return diff === -1 ? 'pastMonth' : diff === 0 ? 'thisMonth' : diff === 1 ? 'nextMonth' : null;
    }

    isDateInRange(date: Date | null): boolean {
        return isDateInRange(date, this.dateRangeStart, this.dateRangeEnd);
    }

    openFunnelModal(productId: string, type: string, event: Event) {
        event.stopPropagation();

        this.funnelModalProductId = productId;
        this.funnelModalType = type;
        this.funnelModalOpen = true;
        this.selectedStatus = 'all';

        const source = this.funnelData[productId]?.[type] || [];
        const grouped: any = {};

        for (const doc of source) {
            const pid = doc.profileid;
            (grouped[pid] ||= []).push(doc);
        }

        this.allFunnelModalProfiles = grouped;
        this.funnelModalProfiles = { ...grouped };
    }

    closeFunnelModal() {
        this.funnelModalOpen = false;
        this.funnelModalProductId = null;
        this.funnelModalProfiles = {};
    }

    get productIds(): string[] {
        return Object.keys(this.groupedAll);
    }

    getActiveSub(productId: string): number {
        const today = new Date();
        return this.groupedFiltered[productId]?.filter((doc) => {
            const endDate = doc['subscriptionend']?.toDate?.() || new Date(doc['subscriptionend']);
            return endDate >= today;
        }).length || 0;
    }

    getNonActiveSub(productId: string): number {
        const today = new Date();
        return this.groupedFiltered[productId]?.filter((doc) => {
            const endDate = doc['subscriptionend']?.toDate?.() || new Date(doc['subscriptionend']);
            return endDate < today;
        }).length || 0;
    }

    get profileIds(): string[] {
        return Object.keys(this.currentGroupedByProfile);
    }

    get funnelProfileIds(): string[] {
        return Object.keys(this.funnelModalProfiles);
    }

    openModal(productId: string, type: 'all' | 'filtered' | 'bonus' | 'purchased' | 'noteligible') {
        this.selectedProductId = productId;
        this.modalType = type;

        let source;
        switch (type) {
            case 'all': source = this.groupedAll[productId]; break;
            case 'filtered': source = this.groupedFiltered[productId]; break;
            case 'bonus': source = this.groupedBonus[productId]; break;
            case 'purchased': source = this.groupedPurchased[productId]; break;
            case 'noteligible': source = this.groupedNotEligible[productId]; break;
        }

        const grouped = {};
        for (const doc of source || []) {
            const pid = doc['profileid'];
            (grouped[pid] ||= []).push(doc);
        }

        this.groupedByProfileAll = grouped;
    }

    openStageModal(selectedStage: string, stageFilter: string, participantData: any) {
        this.openAppointmentModal = true;
        this.selectedStage = selectedStage;
        this.selectedFilter = 'all';
        this.selectedStageFilter = stageFilter;
        this.groupedByStageProfileAll = participantData;
    }

    getAppointmentTypeIdForStage(): string | null {
        const stageKey = this.selectedStage?.toLowerCase();
        const appointmentTypeName = this.stageAppointmentTypeMap[stageKey];
        const match = this.mappedAppointmentTypes.find(t => t.appointmenttype === appointmentTypeName);
        return match?.id || null;
    }

    private resolveAppointmentTypeId(stageKey: string): string | null {
        const appointmentTypeName = this.stageAppointmentTypeMap[stageKey.toLowerCase().trim()];
        const match = this.mappedAppointmentTypes.find(t => t.appointmenttype === appointmentTypeName);
        return match?.id || null;
    }

    openBookAppointmentForCard(card: any, stageKey: string) {
        if (!this.superRole) return;
        const isOnboarding = stageKey?.toLowerCase().trim() === 'onboarding';

        if (isOnboarding) {
            this.openOnboardingScheduleDialog(card);
            return;
        }

        // const profileId = card?.profileid;
        // const appointmentTypeId = this.resolveAppointmentTypeId(stageKey);
        // const appointmentTypeName = this.stageAppointmentTypeMap[stageKey.toLowerCase().trim()];
        // const profileId = card?.profileid;
        // const appointmentTypeId = this.resolveAppointmentTypeId(stageKey);
        // const appointmentTypeName = this.stageAppointmentTypeMap[stageKey.toLowerCase().trim()];

        // if (!profileId || !appointmentTypeId) {
        //     alert('Unable to resolve appointment type for booking.');
        //     return;
        // }
        // if (!profileId || !appointmentTypeId) {
        //     alert('Unable to resolve appointment type for booking.');
        //     return;
        // }

        // const dialogRef = this.dialog.open(BookAppointmentDialogComponent, {
        //     data: {
        //         profileId,
        //         profileName: this.mapMetaData[profileId]?.['name'] || profileId,
        //         appointmentTypeId,
        //         appointmentTypeName
        //     },
        //     width: '640px',
        //     autoFocus: false,
        //     panelClass: 'custom-dialog-container'
        // });

        // dialogRef.afterClosed().subscribe((booked: boolean) => {
        //     if (!booked) return;
        //     this.closeStageModal();
        //     if (this.selectedProductLabel) this.selectProduct(this.selectedProductLabel);
        // });
        // dialogRef.afterClosed().subscribe((booked: boolean) => {
        //     if (!booked) return;
        //     this.closeStageModal();
        //     if (this.selectedProductLabel) this.selectProduct(this.selectedProductLabel);
        // });
    }

    getOnboardingWaitingGroups(): { overdue: any[]; upcoming: any[]; noDate: any[] } {
        const cards = this.getNotScheduledCards('onboarding');
        const today = new Date();
        const overdue: any[] = [];
        const upcoming: any[] = [];
        const noDate: any[] = [];

        for (const card of cards) {
            const tentativeStart = card?.tentativestart;
            if (!tentativeStart) {
                noDate.push(card);
                continue;
            }

            const startDate = tentativeStart?.toDate ? tentativeStart.toDate() : new Date(tentativeStart);
            const isOverdue = startDate < today;

            if (isOverdue) {
                overdue.push(card);
            } else {
                upcoming.push(card);
            }
        }

        return { overdue, upcoming, noDate };
    }

    isBonusPackage(item: any): boolean {
        const packageId = item?.packageref?.id;
        return !!(packageId && this.bonusPackageLookup[packageId]);
    }

    private openOnboardingScheduleDialog(card: any) {
        const profileId = card?.profileid;
        if (!profileId || !card?.docid) {
            alert('Unable to resolve participant/product for this card.');
            return;
        }

        const dfuOnboardingType = this.mappedAppointmentTypes.find(
            t => t.appointmenttype === 'DFU Onboarding'
        );
        if (!dfuOnboardingType) {
            alert('"DFU Onboarding" appointment type is not configured.');
            return;
        }

        card['isReschedule'] = !!card['onboardingscheduled'];
        card['appointmentid'] = card['onboardingappointmentid'] ?? null;
        card['mapProfile'] = this.mapprofile;
        card['mapJourney'] = this.mapjourneyname;
        card['calltype'] = 'productonboarding';
        card['appointmentTypeId'] = dfuOnboardingType.id;
        card['appointmentTypeName'] = 'DFU Onboarding';
        card['productid'] = card.productref?.id ?? null;
        card['participantsproductid'] = card.docid;  

        const dialogRef = this.dialog.open(ScheduleDialogComponent, {
            data: card,
            autoFocus: false,
            disableClose: true,
            panelClass: 'custom-dialog-container',
            maxHeight: '90vh'
        });
    }

    onFilterChange(selectedFilter: string) {
        this.selectedFilter = selectedFilter;
        const stageKey = this.selectedStage?.toLowerCase();
        const stage = this.stageData?.[stageKey];

        if (!stage) {
            this.groupedByStageProfileAll = [];
            return;
        }
        // Scheduled
        if (this.selectedStageFilter === 'Scheduled') {
            const data = stage[selectedFilter] || stage.all || [];

            this.groupedByStageProfileAll = this.selectedProductId
                ? data.filter(
                    (item: any) => item.productId === this.selectedProductId
                )
                : data;
        }
    }

    async initiateProduct(pid: string) {
        this.initiateProductOptions[pid] = true;

        if (this.initiateProductOptions) {
            this.participantData = this.currentGroupedByProfile[pid];
            const product = this.participantData[0];
            const productId = product?.productref?.id;
            await this.getDeliveryTypes(productId);

            // Patch the form like the participant-purchase screen does:
            // pre-fill Minimum Payment from the product's existing value or,
            // failing that, the product's configured minimum required amount.
            this.tentativeStartDate = product?.tentativestart?.toDate
                ? product.tentativestart.toDate()
                : (product?.tentativestart ?? null);
            this.selectedDeliveryType = product?.deliverytype ?? '';
            this.minimumPayment =
                product?.minimumpayment ??
                (await this.getProductMinimumRequiredAmount(productId)) ??
                null;
            this.cdr.detectChanges();
        }
    }

    // Reads a product's configured minimum required amount (the same source
    // the participant-purchase screen uses to seed Minimum Payment).
    private async getProductMinimumRequiredAmount(productId: string): Promise<number | null> {
        if (!productId) return null;
        try {
            const snap = await runInInjectionContext(this.injector, () =>
                getDoc(doc(this.firestore, 'products', productId))
            );
            const amt = (snap.data() as any)?.minimumrequiredamount;
            return amt != null ? amt : null;
        } catch (err) {
            console.error('getProductMinimumRequiredAmount failed:', err);
            return null;
        }
    }

    async getDeliveryTypes(productId: string) {
        try {
            const snapshot = await runInInjectionContext(this.injector, () =>
                getDocs(collection(this.firestore, 'productToDeliverySequence'))
            );
            const deliveryType: string[] = [];
            snapshot.forEach((doc) => {
                const data: any = doc.data();
                // Match product, then collect its delivery options.
                if (data.product?.id === productId) {
                    const types = (data.deliveryoptions || []).map(
                        (item: any) => item.deliverytype
                    );
                    deliveryType.push(...types);
                }
            });
            // Assign ONCE after the loop (the old code reset it to [] every pass).
            this.deliveryTypes = deliveryType;
        } catch (error) {
            console.log(error);
        }
    }

    async updateParticipantProductStatus(docid: string, profileid: string) {
        // Guard: Minimum Payment and Delivery Option are mandatory (matches the
        // participant-purchase initiate flow).
        const missing: string[] = [];
        if (this.minimumPayment == null || (this.minimumPayment as any) === '') {
            missing.push('Minimum Payment');
        }
        if (!this.selectedDeliveryType) {
            missing.push('Delivery Option');
        }
        if (missing.length) {
            alert(`Please fill the required field(s): ${missing.join(', ')}.`);
            return;
        }

        const participantsProductRef = collection(this.firestore, 'participantsproduct');
        const q = query(
            participantsProductRef,
            where('docid', '==', docid),
            where('profileid', '==', profileid)
        );
        const querySnapshot = await getDocs(q);

        if (!querySnapshot.empty) {
            const updatePromises = querySnapshot.docs.map((docSnap) =>
                updateDoc(docSnap.ref, {
                    status: 'initiated',
                    minimumpayment: this.minimumPayment,
                    tentativestart: this.tentativeStartDate,
                    deliverytype: this.selectedDeliveryType,
                    // Dot path, NOT `statusdate: { initiated: ... }`. updateDoc REPLACES a map
                    // value, so the object form silently destroyed statusdate.started / .ongoing /
                    // .completed — the very fields this dashboard reads to compute lastActivity.
                    // Re-initiating a mid-flow participant wiped their history and dropped them out
                    // of Stuck Cases. Matches queue-planning-review.component.ts:5606 and
                    // product-funnel.component.ts:1031, which both already use this form.
                    'statusdate.initiated': serverTimestamp()
                })
            );
            await Promise.all(updatePromises);

            // Mirror the participant-purchase flow: after marking the product
            // initiated, (re)build the participant's delivery sequence doc. We
            // fetch ALL of the profile's products (not just this one) so the
            // existing sequence isn't truncated/corrupted.
            try {
                await this.syncDeliverySequence(profileid);
            } catch (err) {
                console.error('updateDeliverySequence failed:', err);
            }

            this.initiateProductOptions[profileid] = false;

            // Optimistically reflect the new status in the open dialog so the
            // item flips to "Initiated" immediately (no refresh needed). The
            // doc objects are shared across participantData / groupedByProfileAll
            // / allFunnelModalProfiles, so mutating them updates every view.
            this.applyInitiatedStatusLocally(docid, profileid);

            alert('Product has been initiated. The participant can now proceed with their journey.');
        } else {
            console.log('No matching document found');
        }
    }

    // Mutates the in-memory dialog data so a just-initiated product shows the
    // new status without waiting for a page refresh/re-fetch.
    private applyInitiatedStatusLocally(docid: string, profileid: string) {
        const stamp = (item: any) => {
            if (!item) return;
            item.status = 'initiated';
            item.minimumpayment = this.minimumPayment;
            item.tentativestart = this.tentativeStartDate;
            item.deliverytype = this.selectedDeliveryType;
        };

        const matches = (item: any) =>
            item && (item.docid === docid || item.participantproductid === docid);

        // Update every collection that may hold this product's row.
        const buckets = [
            this.groupedByProfileAll?.[profileid],
            this.allFunnelModalProfiles?.[profileid],
            this.participantData,
        ];
        buckets.forEach((arr: any) => {
            if (Array.isArray(arr)) arr.filter(matches).forEach(stamp);
        });

        // Re-apply the active status filter so a now-"initiated" row drops out
        // of a "Not Initiated" view (or appears under "Initiated").
        this.filterCardProfiles();
        this.cdr.detectChanges();
    }

    // Build the full ordered product list for a profile and hand it to the
    // shared guard, which upserts participantdeliverysequence/<profileid>
    // (preserving any existing per-product `delivery` arrays).
    private async syncDeliverySequence(profileid: string) {
        const snap = await runInInjectionContext(this.injector, () =>
            getDocs(query(
                collection(this.firestore, 'participantsproduct'),
                where('profileid', '==', profileid)
            ))
        );
        const products = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as any) }))
            .sort((a, b) => (a.sequenceorder ?? 0) - (b.sequenceorder ?? 0))
            .map((p) => ({
                docid: p.docid ?? p.id,
                participantproductid: p.docid ?? p.id,
                // The guard expects productref as a product-id string.
                productref: p.productref?.id ?? p.productref,
            }))
            .filter((p) => !!p.productref);

        if (!products.length) return;
        await this.guard.updateDeliverySequence(profileid, products);
    }

    get currentGroupedByProfile() {
        return this.groupedByProfileAll;
    }

    closeModal() {
        this.selectedProductId = null;
        this.groupedByProfileAll = {};
        this.groupedByProfileFiltered = {};
    }

    openAvgModal(productId: string, type: 'initToStart' | 'startToComplete', event: Event) {
        event.stopPropagation();
        this.avgModalProductId = productId;
        this.avgModalType = type;
        this.avgModalOpen = true;

        const items = this.allMatchedProductsRaw.filter((i) => i['productref']?.id === productId);
        const details = [];

        for (const item of items) {
            const profileId = item['profileid'];
            const mode = this.mapMetaData[profileId]?.['participantmode']?.toLowerCase();
            const totalPaid = parseInt(this.mapMetaData[profileId]?.['pp_totalpaid']);
            const minPayment = parseInt(item['minimumpayment']);
            if (this.excludedModes.has(mode?.toLowerCase().trim()) || totalPaid <= minPayment) continue;

            const statusdate = item['statusdate'];
            if (!statusdate) continue;

            const initiatedDate = this.getDateFromFieldPublic(statusdate['initiated']);
            const ongoingDate = this.getDateFromFieldPublic(statusdate['ongoing']);
            const completedDate = this.getDateFromFieldPublic(statusdate['completed']);

            if (type === 'initToStart' && initiatedDate && ongoingDate && this.isDateInRange(ongoingDate)) {
                const days = Math.abs(ongoingDate.getTime() - initiatedDate.getTime()) / (1000 * 60 * 60 * 24);
                details.push({
                    name: this.mapMetaData[profileId]?.['name'] || profileId,
                    fromDate: initiatedDate,
                    toDate: ongoingDate,
                    days: Math.round(days * 10) / 10
                });
            }

            if (type === 'startToComplete' && ongoingDate && completedDate && this.isDateInRange(completedDate)) {
                const days = Math.abs(completedDate.getTime() - ongoingDate.getTime()) / (1000 * 60 * 60 * 24);
                details.push({
                    name: this.mapMetaData[profileId]?.['name'] || profileId,
                    fromDate: ongoingDate,
                    toDate: completedDate,
                    days: Math.round(days * 10) / 10
                });
            }
        }

        this.avgModalDetails = details.sort((a, b) => b.days - a.days);
    }

    closeAvgModal() {
        this.avgModalOpen = false;
        this.avgModalProductId = null;
        this.avgModalDetails = [];
    }

    get avgModalTotal(): number {
        return this.avgModalDetails.reduce((sum, d) => sum + d.days, 0);
    }

    get avgModalAvg(): number {
        return this.avgModalDetails.length > 0
            ? Math.round((this.avgModalTotal / this.avgModalDetails.length) * 10) / 10
            : 0;
    }

    tabTableConfigs: { [key: string]: TabTableConfig } = {
        allParticipants: {
            headers: [
                { key: 'priority', label: 'PRIORITY', width: '5%' },
                { key: 'profileid', label: 'NAME', width: '12%', type: 'mapped', mapData: this.mapMetaData, mapValue: 'name' },
                { key: 'profileid', label: 'MOBILE', width: '8%', type: 'mapped', mapData: this.mapMetaData, mapValue: 'phonenumber' },
                { key: 'status', label: 'STATUS', width: '14%', type: 'text' },
                { key: 'journey', label: 'JOURNEY', width: '10%', type: 'text' },
                { key: 'product', label: 'PRODUCT', width: '12%', type: 'text' },
                { key: 'parallelproduct', label: 'PARALLEL PRODUCT', width: '12%', type: 'text' },
                { key: 'subscriptionstart', label: 'SUBSCRIPTION START', width: '10%', type: 'date', format: 'MMM dd, yyyy' },
                { key: 'subscriptionend', label: 'SUBSCRIPTION END', width: '10%', type: 'date', format: 'MMM dd, yyyy' },
            ],
            dataKey: 'allParticipants'
        },
        awaitingInitiation: {
            headers: [
                { key: 'priority', label: 'PRIORITY', width: '5%' },
                { key: 'profileid', label: 'NAME', width: '10%', type: 'mapped', mapData: this.mapMetaData, mapValue: 'name' },
                { key: 'profileid', label: 'MOBILE', width: '5%', type: 'mapped', mapData: this.mapMetaData, mapValue: 'phonenumber' },
                { key: 'journey', label: 'JOURNEY', width: '10%', type: 'text' },
                { key: 'parallelproduct', label: 'PARALLEL PRODUCT', width: '10%', type: 'text' },
                { key: 'onboardedtime', label: 'ONBOARDED', width: '10%', type: 'date', format: 'MMM dd, yyyy' },
                { key: 'waitingperiod', label: 'DAYS WAITING', width: '10%', type: 'number' },
                { key: 'financialdata', label: 'PAYMENT STATUS', width: '10%' },
                { key: 'lastpaymentdate', label: 'LASTPAYMENT', width: '10%', type: 'date', format: 'MMM dd, yyyy' },
                { key: 'subscriptionstart', label: 'SUBSCRIPTION START', width: '10%', type: 'date', format: 'MMM dd, yyyy' },
                { key: 'subscriptionend', label: 'SUBSCRIPTION END', width: '10%', type: 'date', format: 'MMM dd, yyyy' },
                { key: 'bottleneck', label: 'BOTTLENECK', width: '10%' },
            ],
            dataKey: 'awaitingInitiation'
        },
        initiatedPending: {
            headers: [
                { key: 'priority', label: 'STATUS', width: '15%' },
                { key: 'profileid', label: 'NAME', width: '15%', type: 'mapped', mapData: this.mapMetaData, mapValue: 'name' },
                { key: 'journey', label: 'JOURNEY', width: '12%', type: 'text' },
                { key: 'parallelproduct', label: 'PARALLEL PRODUCT', width: '10%', type: 'text' },
                { key: 'product', label: 'PRODUCT', width: '12%', type: 'text' },
                { key: 'profileid', label: 'MOBILE', width: '15%', type: 'mapped', mapData: this.mapMetaData, mapValue: 'phonenumber' },
                { key: 'initiatedtime', label: 'INITIATED DATE', width: '15%', type: 'date', format: 'MMM dd, yyyy' },
                { key: 'waitingperiod', label: 'DAYS WAITING', width: '10%', type: 'number' },
                { key: 'subscriptionstart', label: 'SUBSCRIPTION START', width: '10%', type: 'date', format: 'MMM dd, yyyy' },
                { key: 'subscriptionend', label: 'SUBSCRIPTION END', width: '10%', type: 'date', format: 'MMM dd, yyyy' },
                { key: 'generalnotes', label: 'NOTES', width: '10%' },
                { key: 'addnotes', label: '+', width: '5%', substringStart: 0, substringEnd: 50 }
            ],
            dataKey: 'currentJourneyInitiated'
        },
        stuckCases: {
            headers: [
                { key: 'escalationlevel', label: 'ESCALATION LEVEL', width: '10%', type: 'text' },
                { key: 'profileid', label: 'NAME', width: '10%', type: 'mapped', mapData: this.mapMetaData, mapValue: 'name' },
                { key: 'activejourney', label: 'JOURNEY', width: '12%', type: 'text' },
                { key: 'parallelproduct', label: 'PARALLEL PRODUCT', width: '10%', type: 'text' },
                { key: 'product', label: 'PRODUCT', width: '12%', type: 'text' },
                { key: 'appointment', label: 'APPOINTMENT', width: '12%', type: 'text' },
                { key: 'appointmentstatus', label: 'APPOINTMENT STATUS', type: 'text', width: '130px' },
                { key: 'issuetype', label: 'ISSUE TYPE', width: '10%', type: 'text' },
                { key: 'date', label: 'LAST BOOKED APPT', width: '10%', type: 'date', format: 'MMM dd, yyyy' },
                { key: 'stuckdays', label: 'DAYS STUCK', width: '10%', type: 'number' },
                { key: 'subscriptionstart', label: 'SUBSCRIPTION START', width: '10%', type: 'date', format: 'MMM dd, yyyy' },
                { key: 'subscriptionend', label: 'SUBSCRIPTION END', width: '10%', type: 'date', format: 'MMM dd, yyyy' },
                { key: 'lastaction', label: 'LAST ACTION', width: '10%', type: 'text' },
                { key: 'assignedto', label: 'ASSIGNED TO', width: '13%', type: 'text' },
                { key: 'generalnotes', label: 'RESOLUTION', width: '10%' },
                { key: 'addnotes', label: '+', width: '5%', substringStart: 0, substringEnd: 50 }
            ],
            dataKey: 'stuckCases'
        },
        readyToStart: {
            headers: [
                { key: 'priority', label: 'PRIORITY', width: '5%' },
                { key: 'profileid', label: 'NAME', width: '10%', type: 'mapped', mapData: this.mapMetaData, mapValue: 'name' },
                { key: 'profileid', label: 'MOBILE', width: '5%', type: 'mapped', mapData: this.mapMetaData, mapValue: 'phonenumber' },
                { key: 'journey', label: 'JOURNEY', width: '10%', type: 'text' },
                { key: 'parallelproduct', label: 'PARALLEL PRODUCT', width: '10%', type: 'text' },
                { key: 'onboardedtime', label: 'ONBOARDED', width: '10%', type: 'date', format: 'MMM dd, yyyy' },
                { key: 'waitingperiod', label: 'DAYS WAITING', width: '10%', type: 'number' },
                { key: 'financialdata', label: 'PAYMENT STATUS', width: '10%' },
                { key: 'lastpaymentdate', label: 'LASTPAYMENT', width: '10%', type: 'date', format: 'MMM dd, yyyy' },
                { key: 'subscriptionstart', label: 'SUBSCRIPTION START', width: '10%', type: 'date', format: 'MMM dd, yyyy' },
                { key: 'subscriptionend', label: 'SUBSCRIPTION END', width: '10%', type: 'date', format: 'MMM dd, yyyy' },
                { key: 'bottleneck', label: 'BOTTLENECK', width: '10%' },
                { key: 'action', label: 'ACTION REQUIRED', width: '20%' }
            ],
            dataKey: 'readyForInitiation'
        },
        todayActivityHeaders: {
            headers: [
                { key: 'name', label: 'Name', type: 'text', width: '150px' },
                { key: 'journey', label: 'JOURNEY', width: '10%', type: 'text' },
                { key: 'product', label: 'PRODUCT', type: 'text', width: '120px' },
                { key: 'productstatus', label: 'PRODUCT STATUS', type: 'text', width: '120px' },
                { key: 'appointment', label: 'APPOINTMENT', type: 'text', width: '150px' },
                { key: 'appointmentstatus', label: 'APPOINTMENT STATUS', type: 'text', width: '130px' },
                { key: 'assignedto', label: 'ASSIGNED TO', type: 'text', width: '120px' }
            ],
            dataKey: 'todayActivity'
        },
        last7DaysActivityHeaders: {
            headers: [
                { key: 'name', label: 'NAME', type: 'text', width: '150px' },
                { key: 'journey', label: 'JOURNEY', width: '10%', type: 'text' },
                { key: 'product', label: 'PRODUCT', type: 'text', width: '120px' },
                { key: 'productstatus', label: 'PRODUCT STATUS', type: 'text', width: '120px' },
                { key: 'appointment', label: 'APPOINTMENT', type: 'text', width: '150px' },
                { key: 'appointmentstatus', label: 'APPOINTMENT STATUS', type: 'text', width: '130px' },
                { key: 'date', label: 'Date', type: 'date', format: 'MMM d, yyyy', width: '120px' },
                { key: 'waitingperiod', label: 'WAITING PERIOD', type: 'text', width: '100px' },
                { key: 'assignedto', label: 'ASSIGNED TO', type: 'text', width: '120px' }
            ],
            dataKey: 'last7DaysActivity'
        },
        last30DaysActivityHeaders: {
            headers: [
                { key: 'name', label: 'NAME', type: 'text', width: '150px' },
                { key: 'journey', label: 'JOURNEY', width: '10%', type: 'text' },
                { key: 'product', label: 'PRODUCT', type: 'text', width: '120px' },
                { key: 'productstatus', label: 'PRODUCT STATUS', type: 'text', width: '120px' },
                { key: 'appointment', label: 'APPOINTMENT', type: 'text', width: '150px' },
                { key: 'appointmentstatus', label: 'APPOINTMENT STATUS', type: 'text', width: '130px' },
                { key: 'date', label: 'Date', type: 'date', format: 'MMM d, yyyy', width: '120px' },
                { key: 'waitingperiod', label: 'WAITING PERIOD', type: 'text', width: '100px' },
                { key: 'assignedto', label: 'ASSIGNED TO', type: 'text', width: '120px' }
            ],
            dataKey: 'last30DaysActivity'
        },
        thisMonthActivityHeaders: {
            headers: [
                { key: 'name', label: 'NAME', type: 'text', width: '150px' },
                { key: 'journey', label: 'JOURNEY', width: '10%', type: 'text' },
                { key: 'product', label: 'PRODUCT', type: 'text', width: '120px' },
                { key: 'productstatus', label: 'PRODUCT STATUS', type: 'text', width: '120px' },
                { key: 'appointment', label: 'APPOINTMENT', type: 'text', width: '150px' },
                { key: 'appointmentstatus', label: 'APPOINTMENT STATUS', type: 'text', width: '130px' },
                { key: 'date', label: 'Date', type: 'date', format: 'MMM d, yyyy', width: '120px' },
                { key: 'waitingperiod', label: 'WAITING PERIOD', type: 'text', width: '100px' },
                { key: 'assignedto', label: 'ASSIGNED TO', type: 'text', width: '120px' }
            ],
            dataKey: 'thisMonthActivity'
        }
    };

    /** Every participant, only the fields this page uses; whole documents if that read is refused. */
    private async readParticipants(): Promise<any[]> {
        try {
            return await lightParticipants(this.firestore);
        } catch (err) {
            console.warn('Participants: light read failed, reading whole documents instead (slower).', err);
            const snap = await runInInjectionContext(this.injector, () =>
                getDocs(query(collection(this.firestore, 'participant metadata'), orderBy('name', 'asc'))));
            return snap.docs.map(d => d.data());
        }
    }

    /** Participants and their enrolments download side by side; the numbers are worked out once both are here. */
    async loadParticipantMetadata(people: Promise<any[]> = this.readParticipants()) {
        const ready = people.then(list => {
            const tempModeMap = {};
            for (const metaData of list) {
                if (!metaData['name'] || !metaData['profileid']) continue;

                if (metaData['participantmode'] != null) {
                    tempModeMap[metaData['participantmode']] = (tempModeMap[metaData['participantmode']] || 0) + 1;
                }

                this.mapprofile[metaData['profileid']] = metaData['name'];
                this.mapMetaData[metaData['profileid']] = metaData;
            }
            this.modeMap = tempModeMap;
            this.loadingStates.metadata = true;
        });
        await Promise.all([ready, this.fetchDFUProductData(ready)]);
    }

    applyProductFilter() {
        const productKeywordsMap: any = {
            "WISH": ["WiSH"],
            "A&H LIGHT": ["A&H Light"],
            "EI Solution": ["EI Solution", "EI Celebration", "EI Implementation", "EI Diagnostics", "EI Review"],
            "EI Starter Pack": ["EI Starter Pack"],
            "Critical Support": ["Critical Support Implementation and Diagnostics"]
        };

        let filteredLatestAppointments = this.allFetchedAppointments;
        if (this.selectedProduct !== "All Products Overview") {
            const selectedKeywords = productKeywordsMap[this.selectedProduct] || [];
            filteredLatestAppointments = this.allFetchedAppointments.filter(appointment => {
                const appointmentTypeName = appointment["appointmentTypeName"] || "";
                return selectedKeywords.some(keyword => appointmentTypeName.includes(keyword));
            });
        }

        const stuckCasesArray = [];

        filteredLatestAppointments.forEach(latestAppointment => {
            const appointmentEnd = latestAppointment["endtime"] || latestAppointment["starttime"];
            const appointmentEndDate = appointmentEnd?.toDate ? appointmentEnd.toDate() : appointmentEnd;
            const daysSinceAppointment = this.calculateWaitingPeriod(appointmentEndDate);

            const participantId = latestAppointment["bookedby"]?.id;
            let assignedToName = 'Unassigned';
            if (latestAppointment["hosts"] && latestAppointment["hosts"].length > 0) {
                const roleRef = latestAppointment["hosts"][0];
                if (roleRef?.id) {
                    assignedToName = this.mapprofile[roleRef.id] || roleRef.id;
                }
            }

            const productId = latestAppointment["productid"];
            const actualProductName = this.mapProductName[productId] || 'N/A';
            latestAppointment["waitingperiod"] = this.calculateWaitingPeriod(appointmentEndDate);
            latestAppointment["profileid"] = participantId;
            latestAppointment["appointmentstatus"] = latestAppointment["attended"] ? 'Completed' : 'Scheduled';
            latestAppointment["appointment"] = latestAppointment["appointmentTypeName"] || 'N/A';
            latestAppointment["product"] = actualProductName;
            latestAppointment["date"] = appointmentEnd;
            latestAppointment["assignedto"] = assignedToName;
            const journeyId = this.mapMetaData[participantId]?.['activejourney'];
            latestAppointment["activejourney"] = this.mapjourneyname[journeyId] || 'N/A';
            latestAppointment["escalationlevel"] = daysSinceAppointment > 30 ? 'HIGH' : daysSinceAppointment > 15 ? 'MEDIUM' : 'LOW';
            latestAppointment["issuetype"] = daysSinceAppointment > 15 ? 'Stuck in Phase' : 'In Progress';
            latestAppointment["lastaction"] = latestAppointment.previousAppointment?.appointmentTypeName || 'N/A';
            latestAppointment["resolution"] = daysSinceAppointment > 15 ? 'Pending' : 'N/A';

            if (daysSinceAppointment > 15) {
                stuckCasesArray.push(latestAppointment);
            }
        });

        const categorizedData = {
            welcomeCall: [],
            clarityCall: [],
            diagnostics: [],
            implementation: [],
            midReviewDiagnostics: [],
            implementationPhase2: [],
            finalReview: [],
            completed: [],
            needsValidation: []
        };

        filteredLatestAppointments.forEach(appointmentData => {
            const category = appointmentData["category"];
            if (category && categorizedData[category]) {
                categorizedData[category].push(appointmentData);
            }
        });

        Object.keys(categorizedData).forEach(key => {
            this.originalData[key].data = categorizedData[key];
            this.originalData[key].count = categorizedData[key].length;
        });

        this.originalData['stuckCases'].data = stuckCasesArray;
        this.originalData['stuckCases'].count = stuckCasesArray.length;

        this.totalParticipants =
            (this.originalData['currentJourneyInitiated']?.count || 0) +
            (this.originalData['welcomeCall']?.count || 0) +
            (this.originalData['clarityCall']?.count || 0) +
            (this.originalData['diagnostics']?.count || 0) +
            (this.originalData['implementation']?.count || 0) +
            (this.originalData['midReviewDiagnostics']?.count || 0) +
            (this.originalData['implementationPhase2']?.count || 0) +
            (this.originalData['finalReview']?.count || 0) +
            (this.originalData['completed']?.count || 0) +
            (this.originalData['needsValidation']?.count || 0);

        this.completedCount = this.originalData['completed']?.count || 0;
        this.inProcessCount = this.totalParticipants - this.completedCount;
        this.cdr.detectChanges();
    }

    showAllAppointmentDetails(c: any) {
        const status = c?.status;
        const productName = this.mapProductName?.[c?.productref?.id];

        const isCompletedorSubmitted =
            status === 'completed' || status === 'submitted';
        const isOngoingWithValidAppointment =
            status === 'ongoing' &&
            (
                c?.appointmentTypeName === `${productName} Welcome Call` ||
                c?.appointmentTypeName === `${productName} Diagnostics` ||
                c?.appointmentTypeName === `${productName} Implementation`
            );

        return isCompletedorSubmitted || isOngoingWithValidAppointment;
    }

    showActiveStage(c: any) {
        const { status, appointmentTypeName, tentativestart } = c;

        if (status?.status == 'Open') return 'Ticket Raised: ';
        if ((status === null || status === 'initiated') && tentativestart) return 'Tentative Start: '
        else if (status === 'completed') return 'Completed: ';
        else if (status === 'submitted') return 'Form Submitted: ';
        else if (appointmentTypeName === 'Critical Support Diagnostics') return 'Diagnostics: ';
        else if (appointmentTypeName === 'Critical Support Implementation') return 'Implementation: ';
        else if (appointmentTypeName === 'Critical Support Review') return 'Review: ';
        else return '';
    }

    showParticipantActiveDate(c: any): string {
        const { status, date, statusdate, appointmentTypeName, appointmentend, appointmentstart, tentativestart, starttime, attended, endtime } = c;
        const validAppointments = [
            `Critical Support Diagnostics`,
            `Critical Support Implementation`,
            `Critical Support Review`
        ];

        if (status?.status === 'Open') return this.formatDate(status.date);
        if (status === null || status === 'initiated') return this.formatDate(tentativestart);
        else if (status === 'submitted') return this.formatDateTime(date);
        else if (statusdate?.completed) return this.formatDateTime(statusdate?.completed);
        else if (status === 'ongoing' &&
            !attended && appointmentstart &&
            starttime &&
            validAppointments.includes(appointmentTypeName)) {
            return this.formatDateTime(starttime);
        }
        else if (status === 'ongoing' &&
            attended && appointmentend &&
            endtime &&
            validAppointments.includes(appointmentTypeName)) {
            return this.formatDateTime(endtime);
        }
        else return '';
    }

    getDaysDifference(targetDate: any): string {
        return daysDifferenceLabel(targetDate);
    }

    showDelayDate(c: any): string {
        const { status, tentativestart, attended, appointmentend, date } = c;

        if (status?.status === 'Open' && status.date) {
            return this.getDaysDifference(status.date);
        }

        if ((status === null || status === 'initiated') && tentativestart) {
            return this.getDaysDifference(tentativestart);
        } else if (
            status === 'ongoing' &&
            attended &&
            appointmentend
        ) {
            return this.getDaysDifference(appointmentend);
        } else if (status === 'submitted') {
            return this.getDaysDifference(date);
        }

        return '';
    }

    getAppointmentDate(stage: string, c: any, appointment: any) {
        const { attended, starttime, endtime } = appointment;

        if (stage === 'Post Session Check-in') return this.formatDateTime(c?.date);
        else if (attended && endtime) return this.formatDateTime(endtime);
        else return this.formatDateTime(starttime);
    }

    getAppointmentStatus(stage: string, appointment: any) {
        const { attended } = appointment;

        if (stage === 'Pre-Process' || stage === 'Post-Process Form' || stage === 'EI Starter Pack Post Session Check-in') return 'Submitted';
        else if (attended) return 'Completed';
        else if (!attended) return 'Scheduled';
        else return 'Cancelled';
    }

    searchParticipant(event: any) {
        this.searchText = event.target.value;
        this.updateFilteredCards();
    }

    async loadModes() {
        const now = new Date();
        const currentMonthStart = new Date(now.getFullYear(), now.getMonth(), 1);
        currentMonthStart.setHours(0, 0, 0, 0);

        const currentMonthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0);
        currentMonthEnd.setHours(23, 59, 59, 999);

        currentMonthStart.setTime(currentMonthStart.getTime() + (5 * 60 + 30) * 60 * 1000);
        currentMonthEnd.setTime(currentMonthEnd.getTime() + (5 * 60 + 30) * 60 * 1000);

        let startdate = Timestamp.fromDate(currentMonthStart).toDate();
        let enddate = Timestamp.fromDate(currentMonthEnd).toDate();
        const todayString = new Date().toDateString();

        const productsRef = query(
            collection(this.firestore, "participantsproduct"),
            where("statusdate.initiated", "<=", enddate)
        );

        this.productsSubscription = collectionData(productsRef, { idField: 'id' })
            .subscribe((products: any[]) => {
                this.products = products;
            });

        let tempArray1: any[] = [];
        let tempArray2: any[] = [];

        if (this.products.length !== 0) {
            this.products.forEach((productdata) => {
                if (productdata['status'] === 'initiated' && productdata["deliverymode"] === "Priority Mode") {
                    const statusDateInitiated = productdata['statusdate']?.['initiated'];
                    productdata['initiatedtime'] = statusDateInitiated;

                    const initiatedDate = statusDateInitiated.toDate();
                    initiatedDate.setHours(0, 0, 0, 0);

                    if (initiatedDate.toDateString() === todayString) {
                        tempArray1.push(productdata);
                    }

                    productdata['waitingperiod'] = this.calculateWaitingPeriod(statusDateInitiated.toDate());

                    const journeyId = this.mapMetaData[productdata['profileid']]?.['activejourney'];
                    const journeyname = this.mapjourneyname[journeyId] || 'N/A';
                    productdata['journey'] = journeyname;

                    tempArray2.push(productdata);
                }
            });

            this.originalData['initiatedToday'].data = tempArray1;
            this.originalData['initiatedToday'].count = tempArray1.length;

            this.originalData['currentJourneyInitiated'].data = tempArray2;
            this.originalData['currentJourneyInitiated'].count = tempArray2.length;
        } else {
            this.originalData['initiatedToday'].data = [];
            this.originalData['initiatedToday'].count = 0;

            this.originalData['currentJourneyInitiated'].data = [];
            this.originalData['currentJourneyInitiated'].count = 0;
        }

        this.loadingStates.modes = true;
        this.checkAllDataLoaded();
    }

    loadJourneyProductData() {
        try {
            this.subscriptions['journeyproductActiveCheck'] = collectionData(
                query(collection(this.firestore, "participantjourneyproduct"),
                    where("onboarded", "==", true))
            ).subscribe(async (onboardedParticipants) => {
                if (onboardedParticipants.length != 0) {
                    let tempArray1 = [];
                    let tempArray2 = [];
                    let tempArray3 = [];
                    let readyForInitiationArray = [];
                    let paymentNotClearedArray = [];
                    let awaitingPendingCount = 0;
                    const today = new Date();
                    today.setHours(0, 0, 0, 0);
                    const productQueryPromises = [];
                    const participantsToProcess = [];

                    for (let i = 0; i < onboardedParticipants.length; i++) {
                        const participant = onboardedParticipants[i];
                        const profileId = participant['profileid'];
                        const activeProduct = this.mapMetaData[profileId]?.['activeproduct'];
                        const consumedProduct = this.mapMetaData[profileId]?.['consumedproducts'];
                        const journeyStatus = participant['journeystatus'];

                        if ((journeyStatus === 'initiated' || journeyStatus === 'ongoing') &&
                            (!activeProduct || activeProduct.length === 0) &&
                            (!consumedProduct || consumedProduct.length === 0)) {

                            participantsToProcess.push(participant);
                            productQueryPromises.push(
                                getDocs(
                                    query(collection(this.firestore, "participantsproduct"),
                                        where("profileid", "==", profileId))
                                )
                            );
                        }
                    }
                    const productQueryResults = await Promise.all(productQueryPromises);
                    for (let i = 0; i < participantsToProcess.length; i++) {
                        const participant = participantsToProcess[i];
                        const profileId = participant['profileid'];
                        const productQuery = productQueryResults[i];

                        const onboardedDate = participant['onboardedtime']?.toDate();
                        participant['waitingperiod'] = this.calculateWaitingPeriod(onboardedDate);
                        const totalpaid = this.mapMetaData[profileId]?.['pp_totalpaid'] || '0' || 0;
                        const paymentdate = this.mapMetaData[profileId]?.['lastpaymentdate'];
                        participant['lastpaymentdate'] = paymentdate;
                        let hasAtLeastOneCleared = false;

                        for (let j = 0; j < productQuery.docs.length; j++) {
                            const productData = productQuery.docs[j].data();
                            let minimumpayment = productData['minimumpayment'] || 0;

                            if (!minimumpayment) {
                                const productId = productData['productref']?.id;
                                const productSnap = this.rawProductData.find((p: any) => p.id === productId);
                                minimumpayment = productSnap?.['minimumrequiredamount'] || 0;
                            }

                             if (minimumpayment <= totalpaid) {
                                hasAtLeastOneCleared = true;
                                break;
                            }
                        }

                        participant['financialdata'] = hasAtLeastOneCleared ? 'Cleared' : 'Pending';
                        if (participant['financialdata'] === 'Cleared') {
                            readyForInitiationArray.push(participant);
                            if (paymentdate) {
                                const lastPaymentDate = paymentdate.toDate();
                                lastPaymentDate.setHours(0, 0, 0, 0);
                                const daysDifference = Math.floor((today.getTime() - lastPaymentDate.getTime()) / (1000 * 3600 * 24));

                                if (daysDifference > 30) {
                                    tempArray1.push(participant);
                                } else if (daysDifference > 7) {
                                    tempArray2.push(participant);
                                }
                            }
                        } else {
                            awaitingPendingCount++;
                            paymentNotClearedArray.push(participant);
                        }
                        const journeyId = this.mapMetaData[participant['profileid']]?.['activejourney'];
                        const journeyname = this.mapjourneyname[journeyId] || 'N/A';
                        participant['journey'] = journeyname;
                        tempArray3.push(participant);
                    }

                    this.originalData['clearedMoreThan30Days'].data = tempArray1;
                    this.originalData['clearedMoreThan30Days'].count = tempArray1.length;
                    this.originalData['clearedMoreThan7Days'].data = tempArray2;
                    this.originalData['clearedMoreThan7Days'].count = tempArray2.length;
                    this.originalData['awaitingInitiation'].data = tempArray3;
                    this.originalData['awaitingInitiation'].count = tempArray3.length;
                    this.originalData['readyForInitiation'].data = readyForInitiationArray;
                    this.originalData['readyForInitiation'].count = readyForInitiationArray.length;
                    this.awaitingPendingCount = awaitingPendingCount;
                    this.loadingStates.journeyProduct = true;
                    this.checkAllDataLoaded();
                    this.cdr.detectChanges();
                } else {
                    this.loadingStates.journeyProduct = true;
                    this.checkAllDataLoaded();
                }
            });
        } catch (error) {
            console.error('Error loading journey product data:', error);
            this.loadingStates.journeyProduct = true;
            this.checkAllDataLoaded();
        }
    }

    processActivityByDateRange(startDate: Date, endDate: Date, dataKey: string) {
        startDate.setHours(0, 0, 0, 0);
        endDate.setHours(23, 59, 59, 999);

        const activityData = [];
        const processedParticipants = new Set();
        this.originalData['currentJourneyInitiated'].data.forEach(productdata => {
            const initiatedTime = productdata['initiatedtime']?.toDate ? productdata['initiatedtime'].toDate() : productdata['initiatedtime'];

            if (initiatedTime && initiatedTime >= startDate && initiatedTime <= endDate) {
                const profileId = productdata['profileid'];
                processedParticipants.add(profileId);
                const productName = this.mapProductName[productdata['productref']?.id] || 'N/A';

                activityData.push({
                    profileid: profileId,
                    name: this.mapMetaData[profileId]?.name || 'N/A',
                    journey: productdata['journey'],
                    product: productName,
                    productstatus: 'Initiated',
                    appointment: 'N/A',
                    appointmentstatus: 'N/A',
                    date: productdata['initiatedtime'],
                    waitingperiod: productdata['waitingperiod'],
                    assignedto: 'N/A'
                });
            }
        });

        this.originalData['awaitingInitiation'].data.forEach(participant => {
            const onboardedTime = participant['onboardedtime']?.toDate ? participant['onboardedtime'].toDate() : participant['onboardedtime'];

            if (onboardedTime && onboardedTime >= startDate && onboardedTime <= endDate) {
                const profileId = participant['profileid'];

                if (!processedParticipants.has(profileId)) {
                    processedParticipants.add(profileId);

                    activityData.push({
                        profileid: profileId,
                        name: this.mapMetaData[profileId]?.name || 'N/A',
                        journey: participant['journey'] || 'N/A',
                        product: 'N/A',
                        productstatus: 'Yet to Start',
                        appointment: 'N/A',
                        appointmentstatus: 'N/A',
                        date: participant['onboardedtime'],
                        waitingperiod: participant['waitingperiod'],
                        assignedto: 'N/A'
                    });
                }
            }
        });

        const allAppointmentCategories = ['welcomeCall', 'clarityCall', 'diagnostics', 'implementation',
            'midReviewDiagnostics', 'implementationPhase2', 'finalReview', 'completed', 'needsValidation'];
        allAppointmentCategories.forEach(category => {
            this.originalData[category].data.forEach(appointmentData => {
                const startTime = appointmentData["starttime"];
                const endTime = appointmentData["endtime"];

                if (startTime || endTime) {
                    const appointmentDateObj = startTime?.toDate ? startTime.toDate() : endTime?.toDate ? endTime.toDate() : null;

                    if (appointmentDateObj && appointmentDateObj >= startDate && appointmentDateObj <= endDate) {
                        const participantId = appointmentData["bookedby"]?.id;
                        const productId = appointmentData["productid"];
                        const actualProductName = this.mapProductName[productId] || 'N/A';

                        const existingIndex = activityData.findIndex(item => item.profileid === participantId);

                        if (existingIndex !== -1) {
                            activityData[existingIndex].product = actualProductName;
                            activityData[existingIndex].appointment = appointmentData["appointmentTypeName"] || 'Scheduled';
                            activityData[existingIndex].appointmentstatus = appointmentData["attended"] ? 'Completed' : 'Scheduled';
                            activityData[existingIndex].assignedto = appointmentData["assignedto"] || 'Unassigned';
                        } else if (!processedParticipants.has(participantId)) {
                            processedParticipants.add(participantId);
                            activityData.push({
                                profileid: participantId,
                                name: this.mapMetaData[participantId]?.name || 'N/A',
                                journey: appointmentData["activejourney"],
                                product: actualProductName,
                                productstatus: 'Ongoing',
                                appointment: appointmentData["appointmentTypeName"] || 'Scheduled',
                                appointmentstatus: appointmentData["attended"] ? 'Completed' : 'Scheduled',
                                date: startTime || endTime,
                                waitingperiod: appointmentData["waitingperiod"],
                                assignedto: appointmentData["assignedto"] || 'Unassigned'
                            });
                        }
                    }
                }
            });
        });

        this.originalData[dataKey].data = activityData;
        this.originalData[dataKey].count = activityData.length;
    }

    processTodayActivity() {
        const today = new Date();
        const endOfToday = new Date();
        this.processActivityByDateRange(today, endOfToday, 'todayActivity');
    }

    processLast7DaysActivity() {
        const today = new Date();
        const sevenDaysAgo = new Date();
        sevenDaysAgo.setDate(today.getDate() - 7);
        this.processActivityByDateRange(sevenDaysAgo, today, 'last7DaysActivity');
    }

    processLast30DaysActivity() {
        const today = new Date();
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(today.getDate() - 30);
        this.processActivityByDateRange(thirtyDaysAgo, today, 'last30DaysActivity');
    }

    processThisMonthActivity() {
        const now = new Date();
        const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
        const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0);
        this.processActivityByDateRange(monthStart, monthEnd, 'thisMonthActivity');
    }

    initializeMonthFilter() {
        this.selectedMonth = new Date();
        this.updateDisplayMonth();
    }

    updateDisplayMonth() {
        const monthNames = ['January', 'February', 'March', 'April', 'May', 'June',
            'July', 'August', 'September', 'October', 'November', 'December'];
        this.displayMonth = `${monthNames[this.selectedMonth.getMonth()]} ${this.selectedMonth.getFullYear()}`;
    }

    goToPreviousMonth() {
        this.selectedMonth = new Date(
            this.selectedMonth.getFullYear(),
            this.selectedMonth.getMonth() - 1,
            1
        );
        this.updateDisplayMonth();
        this.applyMonthFilter();
    }

    goToNextMonth() {
        this.selectedMonth = new Date(
            this.selectedMonth.getFullYear(),
            this.selectedMonth.getMonth() + 1,
            1
        );
        this.updateDisplayMonth();
        this.applyMonthFilter();
    }

    applyMonthFilter() {
        this.startDate = new Date(
            this.selectedMonth.getFullYear(),
            this.selectedMonth.getMonth(),
            1
        );
        this.endDate = new Date(
            this.selectedMonth.getFullYear(),
            this.selectedMonth.getMonth() + 1,
            0
        );

        this.monthyear = `${this.selectedMonth.getFullYear()}-${String(this.selectedMonth.getMonth() + 1).padStart(2, '0')}`;
        this.fetchData();
    }

    fetchData() {
        this.ngOnDestroy();
        this.isLoading = false
        this.loadingStates = {
            journeyData: true,
            metadata: false,
            journeyProduct: false,
            appointments: false,
            modes: false
        }
        this.loadParticipantMetadata();
    }

    getLoadingProgress(): number {
        const loaded = Object.values(this.loadingStates).filter(state => state === true).length;
        const total = Object.keys(this.loadingStates).length;
        return loadingProgressPct(loaded, total);
    }

    getLoadedCount(): number {
        return Object.values(this.loadingStates).filter(state => state === true).length;
    }

    calculateWaitingPeriod(onboardedtime: Date): number {
        return waitingDaysSince(onboardedtime);
    }

    // A wait of null/undefined means "we have no onboarding date", which is NOT
    // the same as "waited zero days". The table shows an em dash for the former.
    isKnownWait(value: any): boolean {
        return value !== null && value !== undefined && !isNaN(Number(value));
    }

    getWaitingPeriod(participant: any): number {
        return waitingPeriodFor({
            waitingperiod: participant.waitingperiod,
            initiatedtime: participant.initiatedtime?.toDate?.() ?? null,
        });
    }

    checkAllDataLoaded() {
        this.isLoading = false;
    }

    getPriorityLabel(waitingPeriod: number): string {
        return priorityLabel(waitingPeriod);
    }

    setCurrentMonth() {
        const now = new Date();
        this.startDate = new Date(now.getFullYear(), now.getMonth(), 1);
        this.endDate = new Date(now.getFullYear(), now.getMonth() + 1, 0);
        this.monthyear = new Date().getFullYear() + "-" + String(new Date().getMonth() + 1).padStart(2, '0');
    }

    getCurrentTabHeaders(): TableHeader[] {
        if (this.activeFilter === 'todayActivity') {
            return this.tabTableConfigs['todayActivityHeaders']?.headers || [];
        }
        if (this.activeFilter === 'last7DaysActivity') {
            return this.tabTableConfigs['last7DaysActivityHeaders']?.headers || [];
        }
        if (this.activeFilter === 'last30DaysActivity') {
            return this.tabTableConfigs['last30DaysActivityHeaders']?.headers || [];
        }
        if (this.activeFilter === 'thisMonthActivity') {
            return this.tabTableConfigs['thisMonthActivityHeaders']?.headers || [];
        }
        const tabKeys = ['allParticipants','awaitingInitiation', 'initiatedPending', 'stuckCases'];
        const currentTabKey = tabKeys[this.currentTabIndex || 0];
        return this.tabTableConfigs[currentTabKey]?.headers || [];
    }

    getCurrentTabData(): any[] {
        const tabKeys = ['allParticipants','awaitingInitiation', 'initiatedPending', 'stuckCases'];
        const currentTabKey = tabKeys[this.currentTabIndex || 0];
        const dataKey = this.tabTableConfigs[currentTabKey]?.dataKey;

        if (this.activeFilter === 'todayActivity') {
            return this.originalData['todayActivity']?.data || [];
        }
        if (this.activeFilter === 'last7DaysActivity') {
            return this.originalData['last7DaysActivity']?.data || [];
        }
        if (this.activeFilter === 'last30DaysActivity') {
            return this.originalData['last30DaysActivity']?.data || [];
        }
        if (this.activeFilter === 'thisMonthActivity') {
            return this.originalData['thisMonthActivity']?.data || [];
        }

        if (currentTabKey === 'awaitingInitiation') {
            if (this.activeFilter === 'readyForInitiation') {
                return this.originalData['readyForInitiation']?.data || [];
            } else if (this.activeFilter === 'clearedMoreThan7Days') {
                return this.originalData['clearedMoreThan7Days']?.data || [];
            } else if (this.activeFilter === 'clearedMoreThan30Days') {
                return this.originalData['clearedMoreThan30Days']?.data || [];
            }
        }

        if (currentTabKey === 'initiatedPending' && this.activeFilter === 'initiatedToday') {
            return this.originalData['initiatedToday']?.data || [];
        }

        if (currentTabKey === 'stuckCases') {
            const appointmentFilters = ['welcomeCall', 'clarityCall', 'diagnostics', 'implementation', 'midReviewDiagnostics', 'finalReview', 'implementationPhase2', 'completed'];
            if (appointmentFilters.includes(this.activeFilter)) {
                return this.originalData[this.activeFilter]?.data || [];
            }
        }

        const allData = this.originalData[dataKey]?.data || [];
        return allData;
    }

    calculatePagination() {
        const allData = this.getCurrentTabData();
        this.totalPages = Math.ceil(allData.length / this.itemsPerPage);
        if (this.currentPage > this.totalPages && this.totalPages > 0) {
            this.currentPage = this.totalPages;
        }

        const startIndex = (this.currentPage - 1) * this.itemsPerPage;
        const endIndex = startIndex + this.itemsPerPage;
        this.paginatedData = allData.slice(startIndex, endIndex);
        this.cdr.detectChanges();
    }

    updatePaginatedData(): void {
        if (this.filtersApplied) { 
            this.updatePaginatedDataWithSearch(); 
        } else {
            const allData = this.getCurrentTabData();
            this.totalPages = Math.ceil(allData.length / this.itemsPerPage);

            const startIndex = (this.currentPage - 1) * this.itemsPerPage;
            const endIndex = startIndex + this.itemsPerPage;
            this.paginatedData = allData.slice(startIndex, endIndex);
        }
    }

    filterBySearch(): void {
        this.filterTableData();
    }

    filterTableData(): void {
        const allData = this.getCurrentTabDataBeforeFilter();
        const searchTerm = this.filterForm.value.search?.toLowerCase().trim() || '';
        const selectedJourneys = this.filterForm.value.journey || [];
        const selectedProducts = this.productTableFilterControl.value || [];
        const selectedCustomerStatus = this.customerStatusFilterControl.value || [];
        const selectedFinancial = this.financialStatusFilterControl.value || [];
        const parallelMode = this.parallelFilterControl.value;

        this.filtersApplied = !!searchTerm || selectedJourneys.length > 0 || selectedProducts.length > 0 || selectedCustomerStatus.length > 0 || selectedFinancial.length > 0 || parallelMode !== 'all';

        if (!this.filtersApplied) {
            this.filteredData = allData;
        } else {
            this.filteredData = allData.filter(participant => {
                const meta = this.mapMetaData[participant['profileid']] || {};

                if (searchTerm && !(meta['name'] || '').toLowerCase().includes(searchTerm)) return false;

                if (selectedJourneys.length > 0) {
                    const journeyname = this.mapjourneyname[meta['activejourney']] || participant['journey'] || participant['activejourney'] || '';
                    if (!selectedJourneys.includes(journeyname)) return false;
                }

                if (selectedProducts.length > 0) {
                    const productName = participant['product'] || '';
                    if (!selectedProducts.some(prod => productName.includes(prod))) return false;
                }

                if (selectedCustomerStatus.length > 0 && !selectedCustomerStatus.includes((meta['customerstatus'] || '').toString().toLowerCase().trim())) 
                    return false;

                if (selectedFinancial.length > 0 && !selectedFinancial.includes((meta['financialstatus'] || '').toString().toLowerCase().trim())) 
                    return false;

                if (parallelMode === 'has' && !participant['parallelproduct']) return false;
                if (parallelMode === 'none' && participant['parallelproduct']) return false;

                return true;
            });
        }

        this.currentPage = 1;
        this.totalPages = Math.ceil(this.filteredData.length / this.itemsPerPage);
        this.updatePaginatedDataWithSearch();
    }

    getCurrentTabDataBeforeFilter(): any[] {
        const tabKeys = ['allParticipants', 'awaitingInitiation', 'initiatedPending', 'stuckCases'];
        const currentTabKey = tabKeys[this.currentTabIndex || 0];
        const dataKey = this.tabTableConfigs[currentTabKey]?.dataKey;

        if (this.activeFilter === 'todayActivity') {
            return this.originalData['todayActivity']?.data || [];
        }
        if (this.activeFilter === 'last7DaysActivity') {
            return this.originalData['last7DaysActivity']?.data || [];
        }
        if (this.activeFilter === 'last30DaysActivity') {
            return this.originalData['last30DaysActivity']?.data || [];
        }
        if (this.activeFilter === 'thisMonthActivity') {
            return this.originalData['thisMonthActivity']?.data || [];
        }

        if (currentTabKey === 'awaitingInitiation') {
            if (this.activeFilter === 'readyForInitiation') {
                return this.originalData['readyForInitiation']?.data || [];
            } else if (this.activeFilter === 'clearedMoreThan7Days') {
                return this.originalData['clearedMoreThan7Days']?.data || [];
            } else if (this.activeFilter === 'clearedMoreThan30Days') {
                return this.originalData['clearedMoreThan30Days']?.data || [];
            }
        }

        if (currentTabKey === 'initiatedPending' && this.activeFilter === 'initiatedToday') {
            return this.originalData['initiatedToday']?.data || [];
        }

        if (currentTabKey === 'stuckCases') {
            const appointmentFilters = ['welcomeCall', 'clarityCall', 'diagnostics', 'implementation', 'midReviewDiagnostics', 'finalReview', 'implementationPhase2', 'completed'];
            if (appointmentFilters.includes(this.activeFilter)) {
                return this.originalData[this.activeFilter]?.data || [];
            }
        }

        return this.originalData[dataKey]?.data || [];
    }

    refreshFilter(): void {
        // save product selection before reset
        const savedProductLabels = this.productFilterControl.value as string[] || [];
        // reset only search and journey, NOT product
        this.filterForm.patchValue({
            search: '',
            journey: [],
        });
        this.searchText = '';
        this.filteredData = [];
        this.currentPage = 1;
        this.productTableFilterControl.setValue([]); 
        // reset all filters
        this.customerStatusFilterControl.setValue([]);
        this.financialStatusFilterControl.setValue([]);
        this.parallelFilterControl.setValue('all');
        this.filtersApplied = false;

        // restore product selection
        this.currentSelectedLabels = savedProductLabels;
        this.populateActionableCohorts(this.currentSelectedLabels);
    }

    updatePaginatedDataWithSearch(): void {
        const dataToDisplay = this.filtersApplied ? this.filteredData : this.getCurrentTabData();
        this.totalPages = Math.ceil(dataToDisplay.length / this.itemsPerPage);

        const startIndex = (this.currentPage - 1) * this.itemsPerPage;
        const endIndex = startIndex + this.itemsPerPage;
        this.paginatedData = dataToDisplay.slice(startIndex, endIndex);
    }

    clearSearch(): void {
        this.refreshFilter();
    }

    getUniqueJourneysForCurrentTab(): string[] {
        const currentData = this.getCurrentTabDataBeforeFilter();
        const journeys = new Set<string>();

        currentData.forEach(participant => {
            const journeyId = this.mapMetaData[participant['profileid']]?.['activejourney'];
            const journeyname = this.mapjourneyname[journeyId] || participant['journey'] || participant['activejourney'];

            if (journeyname && journeyname !== 'N/A') {
                journeys.add(journeyname);
            }
        });

        return Array.from(journeys).sort();
    }

    getUniqueProductsForCurrentTab(): string[] {
        const currentData = this.getCurrentTabDataBeforeFilter();
        const products = new Set<string>();

        currentData.forEach(participant => {
            const productName = participant['product'];
            if (productName && productName !== 'N/A') {
                products.add(productName);
            }
        });

        return Array.from(products).sort();
    }

    viewNotes(element, key) {
        element['viewnotes'] = true;
        element['mapProfile'] = this.mapprofile;
        element['allnotes'] = [];

        if (element[key]) {
            if (typeof element[key] === 'string') {
                element['allnotes'].push({
                    note: element[key],
                    updatedby: element['profileid'],
                    updated: element['updated'] || null
                })
            } else if (Array.isArray(element[key])) {
                element['allnotes'] = element[key]
            }
        }

        if (element['addnotes']) {
            delete element['addnotes']
        }

        if (element['markonboard']) {
            delete element['markonboard'];
        }

        if (![null, undefined, ''].includes(element['journeyref'])) {
            element['journeyname'] = this.mapjourneyname[element['journeyref'].id]?.['journey'] || '';
        }

        if (![null, undefined, ''].includes(element['activejourney'])) {
            element['journeyname'] = element['activejourney']
        }

        this.dialog.open(OnboardingRemarkComponent, {
            data: element,
            autoFocus: false,
            width: '600px',
            maxHeight: '80vh',
            panelClass: 'custom-dialog-container'
        });
    }

    addNotes(element) {
        element['addnotes'] = true;
        element['mapProfile'] = this.mapprofile;
        element['mapJourney'] = this.mapjourneyname;

        if (element['viewnotes']) {
            delete element['viewnotes']
        }
        if (![null, undefined, ''].includes(element['journeyref'])) {
            element['journeyname'] = this.mapjourneyname[element['journeyref'].id]?.['journey'] || '';
        }
        if (![null, undefined, ''].includes(element['activejourney'])) {
            element['journeyname'] = element['activejourney']
        }
        var dialogRef = this.dialog.open(OnboardingRemarkComponent, {
            data: element,
            autoFocus: false,
            panelClass: 'custom-dialog-container'
        });

        dialogRef.afterClosed().toPromise().then(async generalnotes => {
            if ([null, undefined, ''].includes(generalnotes)) return;
            await this.saveParticipantNote(element, generalnotes);
        })
    }

    // ===== Participant notes (operator 2026-12-03: Stuck notes vanished on reopen) =====
    // The dialog result used to be pushed onto the in-memory row only ("Note Added Temporarily") and every rebuild
    // started rows with generalnotes: [], so notes never survived. They now live where the team's other dashboards
    // already keep them — participant metadata.generalnotes (append-only, arrayUnion; cloud functions only merge into
    // this doc) — and every Participants-tab row reads them back from there.

    /** The participant's saved notes (participant metadata.generalnotes), oldest first. */
    private participantNotes(profileId: string): any[] {
        const notes = this.mapMetaData?.[profileId]?.['generalnotes'];
        return Array.isArray(notes) ? [...notes] : [];
    }

    private async saveParticipantNote(element: any, note: any): Promise<void> {
        const profileId = element?.profileid || element?.clientid;
        if (!profileId) {
            this.guard.openSnackBar("Couldn't save the note: participant not found", 'OK');
            return;
        }
        const entry = {
            ...note,
            source: 'Delivery Dashboard',
            // Tab-specific rows carry no status (only the All tab adds one) — derive it from the row's own fields.
            section: element?.status || element?.bottleneck
                || (element?.issuetype ? 'Stuck' : element?.initiatedtime ? 'Initiated – Not Consuming' : ''),
            product: element?.product || '',
        };
        try {
            await runInInjectionContext(this.injector, () => updateDoc(
                doc(this.firestore, 'participant metadata', profileId),
                { generalnotes: arrayUnion(entry) }));
            const meta = this.mapMetaData[profileId] || (this.mapMetaData[profileId] = {});
            meta['generalnotes'] = [...(Array.isArray(meta['generalnotes']) ? meta['generalnotes'] : []), entry];
            // Every row of this participant (any tab) shows it straight away.
            for (const key of Object.keys(this.originalData || {})) {
                for (const row of (this.originalData[key]?.data || [])) {
                    if (row?.profileid === profileId) row['generalnotes'] = [...meta['generalnotes']];
                }
            }
            element['generalnotes'] = [...meta['generalnotes']];
            this.guard.openSnackBar('Note saved', 'OK');
            this.cdr.detectChanges();
        } catch (err) {
            console.error('Saving participant note failed:', err);
            this.guard.openSnackBar("Couldn't save the note — please try again", 'OK');
        }
    }

    hidePopupWithDelay() {
        this.hideTimeout = setTimeout(() => {
            this.popupData = null;
        }, 200);
    }

    clearHideTimeout() {
        if (this.hideTimeout) {
            clearTimeout(this.hideTimeout);
        }
    }

    showPopup(row: any, event: MouseEvent, container: HTMLElement) {
        if (this.hideTimeout) {
            clearTimeout(this.hideTimeout);
        }
        const popupWidth = 300;
        const popupHeight = 200;
        const offset = 10;

        const viewportWidth = window.innerWidth;
        const viewportHeight = window.innerHeight;

        let top = event.clientY + offset;
        let left = event.clientX + offset;

        if (left + popupWidth > viewportWidth) {
            left = event.clientX - popupWidth - offset;
        }

        if (top + popupHeight > viewportHeight) {
            top = viewportHeight - popupHeight - offset;
        }

        if (left < 0) {
            left = offset;
        }

        if (top < 0) {
            top = offset;
        }

        row['position'] = {
            top,
            left
        }
        this.popupData = row;
        const targetElement = event.target as HTMLElement;
        const rect = targetElement.getBoundingClientRect();
    }

    exportTableData() {
        const tabKeys = ['allParticipants', 'awaitingInitiation', 'initiatedPending', 'stuckCases'];
        const currentTabKey = tabKeys[this.currentTabIndex || 0];
        const currentConfig = this.tabTableConfigs[currentTabKey];

        if (!currentConfig) {
            console.error('No configuration found for current tab');
            return;
        }
        const dataToExport = this.filtersApplied ? this.filteredData : this.getCurrentTabData();
        const columns = currentConfig.headers;
        const exportColumns = columns.filter(col =>
            col.key !== 'checkbox' &&
            col.key !== 'action' &&
            col.key !== 'addnotes'
        );

        const headers = exportColumns.map(col => col.label);
        const worksheetData = [headers];
        dataToExport.forEach((participant: any) => {
            const rowData = exportColumns.map(col => {
                return this.formatCellValueForExport(participant, col);
            });
            worksheetData.push(rowData);
        });

        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.aoa_to_sheet(worksheetData);

        const maxWidths: number[] = [];
        worksheetData.forEach(row => {
            row.forEach((cell, colIndex) => {
                const cellLength = cell ? String(cell).length : 10;
                maxWidths[colIndex] = Math.max(maxWidths[colIndex] || 10, cellLength);
            });
        });

        ws['!cols'] = maxWidths.map(width => ({
            wch: Math.min(width + 2, 50)
        }));

        const range = XLSX.utils.decode_range(ws['!ref'] || 'A1');
        for (let C = range.s.c; C <= range.e.c; ++C) {
            const address = XLSX.utils.encode_col(C) + '1';
            if (!ws[address]) continue;

            ws[address].s = {
                font: { bold: true },
                fill: { fgColor: { rgb: "E7E8F0" } },
                alignment: { horizontal: "center", vertical: "center" }
            };
        }

        const tabNames = ['All_Participants', 'Awaiting_Initiation', 'Initiated_Pending', 'Stuck_Cases'];
        const sheetName = tabNames[this.currentTabIndex || 0];
        XLSX.utils.book_append_sheet(wb, ws, sheetName);

        const filterSuffix = this.isFilterActive() ? `_${this.activeFilter}` : '';
        const fileName = `${sheetName}${filterSuffix}_${new Date().toISOString().split('T')[0]}.xlsx`;

        XLSX.writeFile(wb, fileName);
    }

    // Get the names of other active products for a participant, excluding the current product
    private getParallelProduct(profileId: string, productId: string): string {
        const meta = this.mapMetaData[profileId] || {};
        return Array.from(new Set<string>(meta['activeproduct'] || []))
            .filter(id => id !== productId)
            .map(id => this.mapProductName[id])
            .filter(Boolean)
            .join(', ');
    }

    // Check if the participant is ready to start based on their status,other ongoing products and financial eligibility
    private isReadyToStart(item: any): boolean {
        const meta = this.mapMetaData[item.profileid] || {};
        const isActive = (meta['customerstatus'] || '').toString().toLowerCase().trim() === 'active';
        const financialStatus = (meta['financialstatus'] || '').toString().toLowerCase().trim();
        const isFinanceEligible = ['regular', 'fully paid'].includes(financialStatus);
        const hasParallelProduct = this.getParallelProduct(item.profileid, item.productref?.id);
        return isActive && isFinanceEligible && !hasParallelProduct;
    }

    private formatCellValueForExport(participant: any, header: TableHeader): any {
        const value = participant[header.key];

        if (header.key === 'priority') {
            return this.getPriorityLabel(this.getWaitingPeriod(participant));
        }

        if (header.type === 'mapped' && header.mapValue) {
            return this.mapMetaData[value]?.[header.mapValue] || 'N/A';
        }

        if (header.type === 'date' && value) {
            const date = value.toDate ? value.toDate() : value;
            const datePipe = new DatePipe('en-US');
            return datePipe.transform(date, header.format || 'MMM dd, yyyy') || 'N/A';
        }

        if (header.key === 'waitingperiod') {
            return (value === null || value === undefined) ? '\u2014' : `${value} DAYS`;
        }

        if (header.key === 'actualstuckdays') {
            return `${value || 0} DAYS`;
        }

        if (header.key === 'generalnotes') {
            if (participant[header.key] && participant[header.key].length > 0) {
                return participant[header.key][participant[header.key].length - 1].note || 'N/A';
            }
            return 'N/A';
        }

        if (header.key === 'financialdata') {
            return value === 'Cleared' ? 'ELIGIBLE' : 'NOT CLEARED';
        }

        if (header.key === 'bottleneck') {
            return participant['financialdata'] === 'Cleared' ? 'Ready for Initiation' : 'Payment Follow-up';
        }

        if (header.type === 'text') {
            return value || 'N/A';
        }

        return value || 'N/A';
    }

    getCurrentTabDataLength(): number {
        if (this.filtersApplied) { 
            return this.filteredData.length; 
        }
        return this.getCurrentTabData().length;
    }

    goToPage(page: number) {
        if (page < 1 || page > this.totalPages) return;
        this.currentPage = page;
        this.updatePaginatedData();
    }

    nextPage() {
        if (this.currentPage < this.totalPages) {
            this.currentPage++;
            this.updatePaginatedData();
        }
    }

    previousPage() {
        if (this.currentPage > 1) {
            this.currentPage--;
            this.updatePaginatedData();
        }
    }

    firstPage() {
        this.currentPage = 1;
        this.updatePaginatedData();
    }

    lastPage() {
        this.currentPage = this.totalPages;
        this.updatePaginatedData();
    }

    changeItemsPerPage(newSize: number) {
        this.itemsPerPage = newSize;
        this.currentPage = 1;
        this.updatePaginatedData();
    }

    getPageNumbers(): number[] {
        return pageNumbers(this.currentPage, this.totalPages, 5);
    }

    onItemsPerPageChange() {
        this.currentPage = 1;
        this.calculatePagination();
    }

    private currentSelectedLabels: string[] = [];

    onTabChange(event: any) {
        this.currentTabIndex = event.index;
        this.currentPage = 1;
        this.itemsPerPage = 10;
        const savedProductLabels = this.productFilterControl.value as string[] || [];

        this.filterForm.patchValue({ search: '', journey: [] });
        this.productTableFilterControl.setValue([]);
        this.customerStatusFilterControl.setValue([]);
        this.financialStatusFilterControl.setValue([]);
        this.parallelFilterControl.setValue('all');
        this.filtersApplied = false;
        this.searchText = '';
        this.filteredData = [];

        if (!this.isFilterButtonClick) this.activeFilter = 'none';
        this.isFilterButtonClick = false;

        this.currentSelectedLabels = savedProductLabels;
        this.populateActionableCohorts(this.currentSelectedLabels);
    }

    onBulkInitiateClick() {
        this.isFilterButtonClick = true;
        this.activeFilter = 'readyForInitiation';
        this.currentPage = 1;
        this.currentTabIndex = 0;
        if (this.tabGroup) {
            this.tabGroup.selectedIndex = 0;
        }
        this.updatePaginatedData();
        this.scrollToTable();
    }

    onShow7DaysStuckClick() {
        this.isFilterButtonClick = true;
        this.activeFilter = 'clearedMoreThan7Days';
        this.currentPage = 1;
        this.currentTabIndex = 0;
        if (this.tabGroup) {
            this.tabGroup.selectedIndex = 0;
        }
        this.updatePaginatedData();
        this.scrollToTable();
    }

    on30DaysStuckClick() {
        this.isFilterButtonClick = true;
        this.activeFilter = 'clearedMoreThan30Days';
        this.currentPage = 1;
        this.currentTabIndex = 0;
        if (this.tabGroup) {
            this.tabGroup.selectedIndex = 0;
        }
        this.updatePaginatedData();
        this.scrollToTable();
    }

    onInitiatedTodayClick() {
        this.isFilterButtonClick = true;
        this.activeFilter = 'initiatedToday';
        this.currentPage = 1;
        this.currentTabIndex = 1;
        if (this.tabGroup) {
            this.tabGroup.selectedIndex = 1;
        }
        this.updatePaginatedData();
        this.scrollToTable();
    }

    clearActiveFilter() {
        this.activeFilter = 'none';
        this.selectedTimeFilter = '';
        this.currentPage = 1;
        this.updatePaginatedData();
    }

    onTodayFilterClick() {
        this.isFilterButtonClick = true;
        this.selectedTimeFilter = 'today';
        this.activeFilter = 'todayActivity';
        this.currentPage = 1;
        this.updatePaginatedData();
        this.scrollToTable();
    }

    on7DaysFilterClick() {
        this.isFilterButtonClick = true;
        this.selectedTimeFilter = '7days';
        this.activeFilter = 'last7DaysActivity';
        this.currentPage = 1;
        this.updatePaginatedData();
        this.scrollToTable();
    }

    on30DaysFilterClick() {
        this.isFilterButtonClick = true;
        this.selectedTimeFilter = '30days';
        this.activeFilter = 'last30DaysActivity';
        this.currentPage = 1;
        this.updatePaginatedData();
        this.scrollToTable();
    }

    onThisMonthFilterClick() {
        this.isFilterButtonClick = true;
        this.selectedTimeFilter = 'thismonth';
        this.activeFilter = 'thisMonthActivity';
        this.currentPage = 1;
        this.updatePaginatedData();
        this.scrollToTable();
    }

    getFilterDisplayText(): string {
        return filterDisplayText(this.activeFilter);
    }

    getActiveFilterCount(): number {
        if (this.activeFilter === 'none') return 0;
        return this.originalData[this.activeFilter]?.count || 0;
    }

    isFilterActive(): boolean {
        return this.activeFilter !== 'none';
    }

    onKanbanColumnClick(filterType: string) {
        this.isFilterButtonClick = true;

        if (filterType === 'currentJourneyInitiated') {
            this.activeFilter = 'none';
            this.currentPage = 1;
            this.currentTabIndex = 1;
            if (this.tabGroup) {
                this.tabGroup.selectedIndex = 1;
            }
        } else {
            this.activeFilter = filterType as any;
            this.currentPage = 1;
            this.currentTabIndex = 2;
            if (this.tabGroup) {
                this.tabGroup.selectedIndex = 2;
            }
        }

        this.updatePaginatedData();
        this.scrollToTable();
    }

    private scrollToTable() {
        setTimeout(() => {
            const tableElement = document.querySelector('.participant-management-container');
            if (tableElement) {
                tableElement.scrollIntoView({
                    behavior: 'smooth',
                    block: 'start'
                });
                setTimeout(() => {
                    window.scrollBy({ top: -80, behavior: 'smooth' });
                }, 300);
            }
        }, 100);
    }

    onProductFilterChange(event: any) {
        this.selectedProduct = event.target.value;
        this.applyProductFilter();
    }

    onJourneyMonthChange(event: any) {
        const selectedDate = event.value;
        if (!selectedDate) return;
        this.selectedMonth = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1);
        this.updateDisplayMonth();
        this.filterAppointmentsByType('all', null);
    }

    onJourneyMonthSelected(event: Date, picker: any) {
        this.selectedMonth = new Date(event.getFullYear(), event.getMonth(), 1);
        this.journeyMonthPicker.setValue(this.selectedMonth);
        this.updateDisplayMonth();
        picker.close();
        this.filterAppointmentsByType('all', null);
    }

    getCompletionSummary(): CompletionSummary {
        const allCards = [...this.visibleCardIds, ...this.hiddenCardIds];
        let totalCompleted = 0;
        let initToStartTotal = 0, initToStartCount = 0;
        let startToDoneTotal = 0, startToDoneCount = 0;
        const activeProducts = new Set<string>();

        for (const cardId of allCards) {
            const funnel = this.getCardFunnel(cardId);
            const completedCount = funnel.completed.length;
            totalCompleted += completedCount;

            if (completedCount > 0) {
                activeProducts.add(cardId);
            }

            for (const item of funnel.started) {
                const sd = item['statusdate'];
                if (!sd) continue;
                const init = this.getDateFromFieldPublic(sd['initiated']);
                const ongoing = this.getDateFromFieldPublic(sd['ongoing']);
                if (init && ongoing) {
                    initToStartTotal += Math.abs(ongoing.getTime() - init.getTime()) / (1000 * 60 * 60 * 24);
                    initToStartCount++;
                }
            }

            for (const item of funnel.completed) {
                const sd = item['statusdate'];
                if (!sd) continue;
                const ongoing = this.getDateFromFieldPublic(sd['ongoing']);
                const completed = this.getDateFromFieldPublic(sd['completed']);
                if (ongoing && completed) {
                    startToDoneTotal += Math.abs(completed.getTime() - ongoing.getTime()) / (1000 * 60 * 60 * 24);
                    startToDoneCount++;
                }
            }
        }

        return {
            totalCompleted,
            avgStartToDone: startToDoneCount > 0 ? Math.round(startToDoneTotal / startToDoneCount) : 0,
            avgInitToStart: initToStartCount > 0 ? Math.round(initToStartTotal / initToStartCount) : 0,
            productsActive: activeProducts.size
        };
    }

    getCompletionProducts(): CompletionProduct[] {
        const colors = ['#3b82f6', '#8b5cf6', '#10b981', '#f59e0b', '#14b8a6', '#6366f1', '#ef4444', '#0891b2', '#be123c', '#7c3aed'];
        // Monogram fallback: per-card monogram is computed from the product name (see productMonogram)
        // Keep this stub for shape compatibility with downstream `product.icon` consumers.
        const icons = ['', '', '', '', '', '', '', '', '', ''];
        const iconBgs = ['#eff6ff', '#f5f3ff', '#ecfdf5', '#fffbeb', '#f0fdfa', '#eef2ff', '#fef2f2', '#e0f2fe', '#fce7f3', '#ede9fe'];

        const buildProduct = (cardId: string, ci: number): CompletionProduct => {
            const funnel = this.getCardFunnel(cardId);
            const completedItems = funnel.completed;
            const completedCount = completedItems.length;
            const eligible = this.getCardGroupedFiltered(cardId).length;

            let bonusCompletions = 0;
            let purchasedCompletions = 0;
            for (const item of completedItems) {
                const packageId = item['packageref']?.id;
                if (packageId && this.bonusPackageLookup[packageId]) {
                    bonusCompletions++;
                } else {
                    purchasedCompletions++;
                }
            }

            let initToStartSum = 0, initToStartCnt = 0;
            let startToDoneSum = 0, startToDoneCnt = 0;

            for (const item of funnel.started) {
                const sd = item['statusdate'];
                if (!sd) continue;
                const init = this.getDateFromFieldPublic(sd['initiated']);
                const ongoing = this.getDateFromFieldPublic(sd['ongoing']);
                if (init && ongoing) {
                    initToStartSum += Math.abs(ongoing.getTime() - init.getTime()) / (1000 * 60 * 60 * 24);
                    initToStartCnt++;
                }
            }

            for (const item of completedItems) {
                const sd = item['statusdate'];
                if (!sd) continue;
                const ongoing = this.getDateFromFieldPublic(sd['ongoing']);
                const completed = this.getDateFromFieldPublic(sd['completed']);
                if (ongoing && completed) {
                    startToDoneSum += Math.abs(completed.getTime() - ongoing.getTime()) / (1000 * 60 * 60 * 24);
                    startToDoneCnt++;
                }
            }

            const idx = ci % colors.length;
            return {
                name: this.getCardName(cardId),
                subName: cardId.startsWith('group:') ? this.getCardSubNames(cardId).slice(0, 2).join(', ') : '',
                icon: icons[idx],
                color: colors[idx],
                iconBg: iconBgs[idx],
                completed: completedCount,
                bonusCompletions,
                purchasedCompletions,
                activeSubUsers: this.getCardActiveSub(cardId),
                // noSubUsers: this.groupedNonActive[cardId].length,
                avgInitToStart: initToStartCnt > 0 ? Math.round(initToStartSum / initToStartCnt) : 0,
                avgStartToDone: startToDoneCnt > 0 ? Math.round(startToDoneSum / startToDoneCnt) : 0,
                eligiblePct: eligible > 0 ? Math.round((completedCount / eligible) * 100) : 0,
            };
        };

        let colorIdx = 0;
        const visibleProducts: CompletionProduct[] = [];
        for (const cardId of this.visibleCardIds) {
            visibleProducts.push(buildProduct(cardId, colorIdx++));
        }
        visibleProducts.sort((a, b) => b.completed - a.completed);

        const hiddenProducts: CompletionProduct[] = [];
        for (const cardId of this.hiddenCardIds) {
            hiddenProducts.push(buildProduct(cardId, colorIdx++));
        }
        hiddenProducts.sort((a, b) => b.completed - a.completed);

        return [...visibleProducts, ...hiddenProducts];
    }

    isParticipantEligible(pid, item) {
        const mode = (this.mapMetaData[pid]?.['participantmode'] || '').trim().toLowerCase();
        return isPaymentEligible({
            totalPaid: this.mapMetaData?.[pid]?.['pp_totalpaid'],
            totalPurchaseValue: this.mapMetaData?.[pid]?.['pp_totalpurchasevalue'],
            minimumPayment: item?.['minimumpayment'],
            participantMode: mode,
        }, this.excludedModes);
    }

    isSubscriptionEnded(item: any): boolean {
        return isSubscriptionEnded(item?.['subscriptionend']);
    }

    exportProfileModal(): void {
        const rows: any[] = [];
        let index = 1;

        for (const pid of this.profileIds) {
            const items = this.currentGroupedByProfile[pid] || [];
            for (const item of items) {

                const isEligible = this.isParticipantEligible(pid, item);

                const row: any = {
                    '#': index,
                    'DocID': item.id || item['docid'] || '',
                    'ProfileID': pid,
                    'Participant': this.mapMetaData[pid]?.['name'] || pid,
                    'Product': this.mapProductName[item['productref']?.id] || 'Unknown',
                    'Status': item['status'] || 'N/A'
                };

                if (!isEligible) {
                    row['Mode'] = this.mapMetaData[pid]?.['participantmode'] || '';
                    if ((((item?.['minimumpayment'] || 0) - (this.mapMetaData[pid]?.['pp_totalpaid'] || 0))) >= 0) {
                        row['Minimum Payment'] = this.formatPrice(item?.['minimumpayment'] || '');
                        row['Total Payable'] = this.formatPrice(this.mapMetaData[pid]?.['pp_totalpaid'] || '');
                        row['Remaining Payment'] = this.formatPrice(((item?.['minimumpayment'] || 0) - (this.mapMetaData[pid]?.['pp_totalpaid'] || 0)));
                    }
                }

                const today = new Date();
                const endDate =
                    item['subscriptionend']?.toDate?.() ||
                    (item['subscriptionend']
                        ? new Date(item['subscriptionend'])
                        : null);

                if (endDate && endDate < today) {
                    row['Subscription End Date'] = endDate;
                }

                rows.push(row);
            }
            index++;
        }

        this.downloadExcel(rows, `${this.getCardName(this.selectedProductId!)}_${this.modalType}`);
    }

    exportFunnelModal(): void {
        const rows: any[] = [];
        let index = 1;

        for (const pid of this.funnelProfileIds) {
            const items = this.funnelModalProfiles[pid] || [];
            for (const item of items) {
                rows.push({
                    '#': index,
                    'DocID': item.id || item['docid'] || '',
                    'ProfileID': pid,
                    'Participant': this.mapMetaData[pid]?.['name'] || pid,
                    'Product': this.mapProductName[item['productref']?.id] || 'Unknown',
                    'Initiated': item['statusdate']?.['initiated'] ? this.getDateFromFieldPublic(item['statusdate']['initiated']) : '',
                    'Ongoing': item['statusdate']?.['ongoing'] ? this.getDateFromFieldPublic(item['statusdate']['ongoing']) : '',
                    'Completed': item['statusdate']?.['completed'] ? this.getDateFromFieldPublic(item['statusdate']['completed']) : '',
                    'Product Cycle': item['cycle'] || 'N/A'
                });
            }
            index++;
        }

        this.downloadExcel(rows, `${this.getCardName(this.funnelModalProductId!)}_${this.funnelModalType}`);
    }

    exportUPConfirmedParticipants(): void {

        const rows: any[] = [];

        this.selectedUPConfirmedParticipants.forEach((p: any, index: number) => {

            rows.push({
                '#': index + 1,
                'Profile ID': p.profileid,
                'Participant': this.mapMetaData[p.profileid]?.['name'] || '',
                'Product(s)': p.matchedDFUProducts
                    ?.map((productId: string) => this.mapProductName[productId] || productId)
                    .join(', '),
                'uP! Event': 'Approved'
            });

        });

        this.downloadExcel(
            rows,
            `${this.selectedUPConfirmedProduct}_UP_Confirmed`
        );
    }

    getCompletionProductsVisible(): CompletionProduct[] {
        let colorIdx = 0;
        const products: CompletionProduct[] = [];
        for (const cardId of this.visibleCardIds) {
            products.push(this.buildCompletionProduct(cardId, colorIdx++));
        }
        products.sort((a, b) => b.completed - a.completed);
        return products;
    }

    getCompletionProductsHidden(): CompletionProduct[] {
        let colorIdx = this.visibleCardIds.length;
        const products: CompletionProduct[] = [];
        for (const cardId of this.hiddenCardIds) {
            products.push(this.buildCompletionProduct(cardId, colorIdx++));
        }
        products.sort((a, b) => b.completed - a.completed);
        return products;
    }

    private buildCompletionProduct(cardId: string, ci: number): CompletionProduct {
        const colors = ['#3b82f6', '#8b5cf6', '#10b981', '#f59e0b', '#14b8a6', '#6366f1', '#ef4444', '#0891b2', '#be123c', '#7c3aed'];
        // Monogram fallback: per-card monogram is computed from the product name (see productMonogram)
        // Keep this stub for shape compatibility with downstream `product.icon` consumers.
        const icons = ['', '', '', '', '', '', '', '', '', ''];
        const iconBgs = ['#eff6ff', '#f5f3ff', '#ecfdf5', '#fffbeb', '#f0fdfa', '#eef2ff', '#fef2f2', '#e0f2fe', '#fce7f3', '#ede9fe'];

        const funnel = this.getCardFunnel(cardId);
        const completedItems = funnel.completed;
        const completedCount = completedItems.length;
        const eligible = this.getCardGroupedFiltered(cardId).length;

        let bonusCompletions = 0;
        let purchasedCompletions = 0;
        for (const item of completedItems) {
            const packageId = item['packageref']?.id;
            if (packageId && this.bonusPackageLookup[packageId]) {
                bonusCompletions++;
            } else {
                purchasedCompletions++;
            }
        }

        let initToStartSum = 0, initToStartCnt = 0;
        let startToDoneSum = 0, startToDoneCnt = 0;

        for (const item of funnel.started) {
            const sd = item['statusdate'];
            if (!sd) continue;
            const init = this.getDateFromFieldPublic(sd['initiated']);
            const ongoing = this.getDateFromFieldPublic(sd['ongoing']);
            if (init && ongoing) {
                initToStartSum += Math.abs(ongoing.getTime() - init.getTime()) / (1000 * 60 * 60 * 24);
                initToStartCnt++;
            }
        }

        for (const item of completedItems) {
            const sd = item['statusdate'];
            if (!sd) continue;
            const ongoing = this.getDateFromFieldPublic(sd['ongoing']);
            const completed = this.getDateFromFieldPublic(sd['completed']);
            if (ongoing && completed) {
                startToDoneSum += Math.abs(completed.getTime() - ongoing.getTime()) / (1000 * 60 * 60 * 24);
                startToDoneCnt++;
            }
        }

        const idx = ci % colors.length;
        return {
            name: this.getCardName(cardId),
            subName: cardId.startsWith('group:') ? this.getCardSubNames(cardId).slice(0, 2).join(', ') : '',
            icon: icons[idx],
            color: colors[idx],
            iconBg: iconBgs[idx],
            completed: completedCount,
            bonusCompletions,
            purchasedCompletions,
            activeSubUsers: this.getCardActiveSub(cardId),
            // noSubUsers: this.groupedNonActive[cardId].length,
            avgInitToStart: initToStartCnt > 0 ? Math.round(initToStartSum / initToStartCnt) : 0,
            avgStartToDone: startToDoneCnt > 0 ? Math.round(startToDoneSum / startToDoneCnt) : 0,
            eligiblePct: eligible > 0 ? Math.round((completedCount / eligible) * 100) : 0,
        };
    }

    private downloadExcel(data: any[], filename: string): void {
        if (!data.length) return;

        const ws: XLSX.WorkSheet = XLSX.utils.json_to_sheet(data);
        const wb: XLSX.WorkBook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
        XLSX.writeFile(wb, `${filename.replace(/\s+/g, '_')}.xlsx`);
    }

    getTodayAndTomorrowRange() {
        const now = new Date();

        // Start of today
        const startOfToday = new Date(now);
        startOfToday.setHours(0, 0, 0, 0);

        // End of today
        const endOfToday = new Date(now);
        endOfToday.setHours(23, 59, 59, 999);

        // Start of tomorrow
        const startOfTomorrow = new Date(now);
        startOfTomorrow.setDate(startOfTomorrow.getDate() + 1);
        startOfTomorrow.setHours(0, 0, 0, 0);

        // End of tomorrow
        const endOfTomorrow = new Date(now);
        endOfTomorrow.setDate(endOfTomorrow.getDate() + 1);
        endOfTomorrow.setHours(23, 59, 59, 999);

        return {
            startOfToday,
            startOfTomorrow,
            endOfTomorrow
        };
    };

    // Sort Participant Data in Stage
    sortColumn(columnIndex: number): void {
        const currentDirection = this.sortDirection[columnIndex];
        const newDirection = currentDirection === 'asc' ? 'desc' : 'asc';

        this.sortDirection[columnIndex] = newDirection;

        const cards = [...(this.filteredCardsMap[columnIndex] || [])];

        cards.sort((a: any, b: any) => {
            const dateA = this.getSortDate(a, columnIndex);
            const dateB = this.getSortDate(b, columnIndex);

            if (!dateA && !dateB) return 0;
            if (!dateA) return 1;
            if (!dateB) return -1;

            return newDirection === 'asc'
                ? dateA.getTime() - dateB.getTime()
                : dateB.getTime() - dateA.getTime();
        });

        this.filteredCardsMap[columnIndex] = cards;
    }

    private getSortDate(card: any, columnIndex: number): Date | null {
        switch (columnIndex) {
            case 0: // Total Eligible
                return card?.tentativestart ? new Date(card.tentativestart.seconds * 1000) : null;
            case 1: // Request
                return card?.status?.date ? new Date(card.status.date.seconds * 1000) : null;
            case 2: // Completion
                return card?.date ? new Date(card.date.seconds * 1000) : null;
            case 3: // Diagnostics
            case 4: // Implementation
            case 6: // Review
                return card?.endtime ? new Date(card.endtime.seconds * 1000) : null;
            default:
                const displayDate = this.showParticipantActiveDate(card);
                return displayDate ? new Date(displayDate) : null;
        }
    }

    updateArrayInPlace(target: any[], source: any[]) {
        target.length = 0;
        target.push(...source);
    }

    trackByCard(item: any): string {
        return item.docid || item.profileid;
    }

    toggleTableView() {
        this.showTable = !this.showTable;
    }

    formatDateTime(timestamp: any): string {
        const date = timestamp?.toDate?.();
        return date
            ? new Intl.DateTimeFormat('en-GB', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
                hour12: true
            }).format(date)
            : '';
    }

    formatDate(timestamp: any): string {
        const date = timestamp?.toDate?.();
        return date
            ? new Intl.DateTimeFormat('en-GB', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
            }).format(date)
            : '';
    }

    toggleExpand(c: any, index: number) {
        c._expanded = !c._expanded;

        if (c._expanded) {
            setTimeout(() => {
                const el = document.getElementById('section-' + index);
                el?.scrollIntoView({
                    behavior: 'smooth',
                    block: 'end'
                });
            }, 0);
        }
    }

    formatPrice(price: any): string {
        return new Intl.NumberFormat('en-IN').format(price);
    }

    clearStats() {
        this.participantLoading = false;
        this.selectedProductLabel = "";
        this.filteredCardsMap = {};
        this.productData = {};
        this.selectedProductType = '';
        // this.ticketRequest = [];
        this.stageData = {}
    }

    resetStats() {
        this.productData = {
            totalEligible: [],
            pastMonth: [],
            thisMonth: [],
            nextMonth: [],
            onBoarded: [],
            upcomingDIAppointments: [],
            reports: [],
            celebrationCall: []
        };
    }

    closeStageModal() {
        this.openAppointmentModal = false;
        this.groupedByStageProfileAll = {};
        this.selectedFilter = 'all';
        this.selectedStageFilter = '';
    }

    // async goToBooking(selectedSlot: any) {
    //     this.selectedUser = null;
    //     this.filteredProfile = "";
    //     this.selectedSlotData = selectedSlot;

    //     // Open the picker IMMEDIATELY (with its loading state) so the click feels
    //     // responsive — profile map + eligible profiles then stream in.
    //     this.slotSelected = true;
    //     this.eligibleProfilesLoading = true;
    //     this.cdr.detectChanges();

    //     // Load which profiles are eligible to book this activity (Option A).
    //     this.loadEligibleProfiles(this.selectedAppointmentTypeId);

    //     this.guard.getProfileMap().then(data => {
    //         this.profileList = data.list;
    //         this.mapProfile = data.map;
    //         this.cdr.detectChanges();
    //     });

    //     const roles = await this.guard.getRoles();
    //     this.loggedInPID = roles.profile_ref.id;
    // }

    // // Human-readable label for the slot currently being booked (shown in the
    // // picker header so the user knows exactly which slot they're filling).
    // get selectedSlotLabel(): string {
    //     const slot = this.selectedSlotData;
    //     if (!slot) return '';
    //     const start = slot?.slotStart?.toDate?.();
    //     const end = slot?.slotEnd?.toDate?.();
    //     if (!start) return '';
    //     const fmt = (d: Date) =>
    //         d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    //     const eisId = (slot?.eisprofile || '').split('/').pop();
    //     const who = this.mapprofile[eisId] || this.mapMetaData[eisId]?.['name'] || '';
    //     const day = start.toLocaleDateString([], { day: '2-digit', month: 'short' });
    //     const time = end ? `${fmt(start)} – ${fmt(end)}` : fmt(start);
    //     return who ? `${day} · ${time} · ${who}` : `${day} · ${time}`;
    // }

    // Fetch the set of profiles that have a ready appointment deliverable for
    // the given activity, so the picker only offers bookable profiles.
    // async loadEligibleProfiles(appointmentTypeId: string) {
    //     this.eligibleProfileIds = new Set<string>();
    //     if (!appointmentTypeId) return;
    //     this.eligibleProfilesLoading = true;
    //     this.cdr.detectChanges();
    //     try {
    //         const snap = await runInInjectionContext(this.injector, () =>
    //             getDocs(query(
    //                 collection(this.firestore, 'deliverables'),
    //                 where('deliveryref', '==', doc(this.firestore, 'appointmenttype/' + appointmentTypeId)),
    //                 where('type', '==', 'appointment'),
    //                 where('status', '==', 'ready'),
    //             ))
    //         );
    //         snap.forEach((d) => {
    //             const pid = d.data()['profileid'];
    //             if (pid) this.eligibleProfileIds.add(pid);
    //         });
    //     } catch (e) {
    //         console.error('Error loading eligible profiles:', e);
    //     } finally {
    //         this.eligibleProfilesLoading = false;
    //         this.cdr.detectChanges();
    //     }
    // }

    // returnClient() {
    //     const search = (this.filteredProfile || '').toLowerCase();
    //     return this.profileList.filter(
    //         (e: any) =>
    //             this.eligibleProfileIds.has(e.id) &&
    //             (e.name || '').toLowerCase().includes(search)
    //     );
    // }

    // // Pick a profile from the custom searchable list and start the booking.
    // selectProfileForBooking(user: any) {
    //     this.selectedUser = user.id;
    //     this.onProfileSelect(user.id);
    // }

    // async directBookAppointment(appointmentTypeId: string, profileId: string) {
    //     const injector = this.injector;
    //     try {
    //         const selectedSlotData = this.selectedSlotData;
    //         await runInInjectionContext(injector, async () => {

    //             const deliverableCollection = collection(this.firestore, "deliverables");
    //             const deliverableQuery = query(
    //                 deliverableCollection,
    //                 where("profileid", "==", profileId),
    //                 where("type", "==", "appointment"),
    //                 where("deliveryref", "==", doc(this.firestore, "appointmenttype/" + appointmentTypeId))
    //             );

    //             const deliverableDocs = await getDocs(deliverableQuery);
    //             if (deliverableDocs.empty) {
    //                 alert("No matching deliverable found for this appointment type.");
    //                 return;
    //             }

    //             // ---- Item 4: honor the customer's per-role specialist mapping.
    //             // book-appointment only offers EIS that are assigned to THIS
    //             // customer (customer_eismapping.eisroles[role]); DDC fetches the
    //             // whole role pool, so verify the chosen specialist is allowed for
    //             // this customer before booking.
    //             const chosenRole: string = selectedSlotData?.appointmentrole;
    //             const chosenEis: string = selectedSlotData?.eisprofile;
    //             if (chosenRole && chosenEis) {
    //                 const custMapSnap = await getDoc(
    //                     doc(this.firestore, "customer_eismapping/" + profileId)
    //                 );
    //                 if (custMapSnap.exists()) {
    //                     const eisroles = custMapSnap.data()?.["eisroles"] || {};
    //                     const assigned = (eisroles[chosenRole] || [])
    //                         .map((e: any) => e?.path || e)
    //                         .filter(Boolean);
    //                     // Only enforce when the customer has an explicit mapping
    //                     // for this role; otherwise fall back to the global pool.
    //                     if (assigned.length > 0 && !assigned.includes(chosenEis)) {
    //                         alert("The selected specialist is not assigned to this customer for this appointment role.");
    //                         return;
    //                     }
    //                 }
    //             }

    //             const deliverableMap: { [path: string]: any } = {};
    //             deliverableDocs.docs.forEach(d => {
    //                 deliverableMap[d.ref.path] = d;
    //             });

    //             const deliverySequenceDoc = doc(this.firestore, "participantdeliverysequence/" + profileId);
    //             const participantDelivery = await getDoc(deliverySequenceDoc);
    //             if (!participantDelivery.exists()) {
    //                 alert("No Delivery Sequence Found");
    //                 return;
    //             }

    //             const products = participantDelivery.data()["products"];
    //             let matchedProduct: any = null;
    //             let matchedDelivery: any = null;
    //             let deliverablePath: string = null;

    //             for (const product of products) {
    //                 if (!product.delivery) continue;
    //                 for (const delivery of product.delivery) {
    //                     if (
    //                         delivery.type === "appointment" &&
    //                         (delivery.status === "ready" || delivery.status == null) &&
    //                         deliverableMap[delivery.sequenceref?.path] !== undefined
    //                     ) {
    //                         matchedProduct = product;
    //                         matchedDelivery = delivery;
    //                         deliverablePath = delivery.sequenceref.path;
    //                         break;
    //                     }
    //                 }
    //                 if (matchedProduct) break;
    //             }

    //             if (!matchedProduct || !matchedDelivery || !deliverablePath) {
    //                 alert("No matching delivery sequence entry found.");
    //                 return;
    //             }

    //             // Get appointment roles
    //             const apptRoleCollection = collection(this.firestore, "AppointmentType-To-Roles");
    //             const apptRoleQuery = query(
    //                 apptRoleCollection,
    //                 where("assigned_appttype_ref", "==", doc(this.firestore, "appointmenttype/" + appointmentTypeId)),
    //                 limit(1)
    //             );

    //             let appointmentRoles: string[] = [];
    //             const rolesDocs = await getDocs(apptRoleQuery);
    //             rolesDocs.forEach(d => {
    //                 (d.data()["required_role"] ?? []).forEach((r: any) => appointmentRoles.push(r.path));
    //                 (d.data()["additional_role"] ?? []).forEach((r: any) => appointmentRoles.push(r.path));
    //             });

    //             if (appointmentRoles.length === 0) {
    //                 alert("No roles configured for this appointment type.");
    //                 return;
    //             }

    //             const slotStart: Date = selectedSlotData.slotStart;
    //             const slotEnd: Date = selectedSlotData.slotEnd;
    //             const eisprofile: string = selectedSlotData.eisprofile;

    //             const docdata: { id: string, index: number }[] = selectedSlotData.docdata ?? [
    //                 { id: selectedSlotData.docid, index: selectedSlotData.index ?? 0 }
    //             ];

    //             // Map the chosen host to the role its slot actually fills (fall
    //             // back to the first required role if the slot didn't carry one).
    //             const slotRole: string = selectedSlotData.appointmentrole || appointmentRoles[0];
    //             const hostRole: { [key: string]: any[] } = {};
    //             hostRole[slotRole] = [doc(this.firestore, eisprofile)];

    //             const availabilityDocRef = doc(this.firestore, "availability/" + docdata[0].id);
    //             const availabilitySnap = await getDoc(availabilityDocRef);
    //             const availabilityData: any = availabilitySnap.data() || {};

    //             // ---- Item 2: flip the chosen slot to booked and mark any
    //             // overlapping slots (across appointment types) unavailable, so
    //             // the availability doc reflects the booking (mirrors book-appointment).
    //             const toDate = (v: any): Date | null =>
    //                 v?.toDate?.() ?? (v ? new Date(v) : null);
    //             const targetStart = toDate(slotStart);
    //             const targetEnd = toDate(slotEnd);
    //             const apptTypeRefs: any[] = availabilityData["appointments"] ?? [];
    //             for (const apptRef of apptTypeRefs) {
    //                 const apptId = apptRef?.id;
    //                 if (!apptId) continue;
    //                 const computedSlots = availabilityData[apptId];
    //                 if (!Array.isArray(computedSlots)) continue;
    //                 for (let k = 0; k < computedSlots.length; k++) {
    //                     const se = computedSlots[k];
    //                     const sStart = toDate(se.slotstart);
    //                     const sEnd = toDate(se.slotend);
    //                     if (!sStart || !sEnd || !targetStart || !targetEnd) continue;
    //                     const overlaps =
    //                         (sStart >= targetStart && sStart < targetEnd) ||
    //                         (sEnd > targetStart && sEnd < targetEnd) ||
    //                         (targetStart >= sStart && targetStart < sEnd);
    //                     if (!overlaps) continue;
    //                     if (!se.booked) se.available = false;
    //                     if (apptId === appointmentTypeId && k === docdata[0].index) {
    //                         se.booked = true;
    //                     }
    //                 }
    //             }

    //             const requiredRoles = appointmentRoles.map(r => doc(this.firestore, r));
    //             const hostRefs = [doc(this.firestore, eisprofile)];
    //             const docid = doc(collection(this.firestore, "appointments")).id;
    //             const appointmentDocRef = doc(this.firestore, "appointments/" + docid);
    //             const appointmentData = {
    //                 docid,
    //                 starttime: slotStart,
    //                 endtime: slotEnd,
    //                 appointment: doc(this.firestore, "appointmenttype/" + appointmentTypeId),
    //                 appointmentrole: requiredRoles,
    //                 bookedby: doc(this.firestore, "profile_data/" + profileId),
    //                 hosts: hostRefs,
    //                 hostRole,
    //                 slotdata: docdata,
    //                 attended: false,
    //                 cancelled: false,
    //                 created: serverTimestamp(),
    //                 loggedid: this.loggedInPID,
    //                 productid: matchedProduct.productref.id
    //             };

    //             const batch = writeBatch(this.firestore);

    //             batch.update(availabilityDocRef, availabilityData);
    //             batch.set(appointmentDocRef, appointmentData);
    //             await batch.commit();

    //             const updatedProducts = products.map((p: any) => {
    //                 if (p.participantproductid !== matchedProduct.participantproductid) return p;
    //                 const updatedDelivery = (p.delivery ?? []).map((d: any) => {
    //                     if (d.sequenceref?.path === deliverablePath) {
    //                         return { ...d, status: "ongoing" };
    //                     }
    //                     return d;
    //                 });
    //                 return { ...p, delivery: updatedDelivery };
    //             });

    //             const sequenceDocRef = doc(this.firestore, "participantdeliverysequence/" + profileId);
    //             await updateDoc(sequenceDocRef, { products: updatedProducts });

    //             const deliverableDocRef = doc(this.firestore, deliverablePath);
    //             await updateDoc(deliverableDocRef, {
    //                 fileref: arrayUnion(doc(this.firestore, appointmentDocRef.path)),
    //                 status: "ongoing"
    //             });

    //             const participantProductDocRef = doc(this.firestore, "participantsproduct/" + matchedProduct.participantproductid);
    //             await updateDoc(participantProductDocRef, { status: "ongoing" });

    //             alert("Appointment Booked Successfully!");

    //             // ---- Reflect the booking immediately + clear the booking state.
    //             // Optimistically lock the chosen slot so it shows as booked.
    //             const wasAvailable = !!selectedSlotData?.available && !selectedSlotData?.booked;
    //             if (selectedSlotData) {
    //                 selectedSlotData.booked = true;
    //                 selectedSlotData.available = false;
    //             }
    //             // Keep the aggregate counts (header "BOOKED / OPEN" badge + day
    //             // pill) in sync with the slot we just flipped, without a re-fetch.
    //             if (wasAvailable) {
    //                 const slotEisId = (selectedSlotData?.eisprofile || '').split('/').pop();
    //                 const spec = (this.specialistData || []).find((s: any) => s.eisId === slotEisId);
    //                 if (spec) {
    //                     spec.booked = (spec.booked || 0) + 1;
    //                     spec.availableSlots = Math.max(0, (spec.availableSlots || 0) - 1);
    //                     spec.utilizationPct = spec.appointmentsGiven
    //                         ? Math.round((spec.booked / spec.appointmentsGiven) * 100)
    //                         : 0;
    //                     if (spec.availableSlots > 0 && spec.utilizationPct < 60) {
    //                         spec.utilizationNote = 'needs bookings';
    //                         spec.utilizationNoteColor = '#f59e0b';
    //                     } else if (spec.availableSlots > 0) {
    //                         spec.utilizationNote = `${spec.availableSlots} open`;
    //                         spec.utilizationNoteColor = '#10b981';
    //                     } else {
    //                         spec.utilizationNote = '';
    //                     }
    //                 }
    //                 // Decrement the "N OPEN" count on the matching day pill.
    //                 const slotDay = selectedSlotData?.slotStart?.toDate?.()?.toDateString?.();
    //                 const dayEntry = (this.availableDates || []).find(
    //                     (d: any) => d.fullDate?.toDateString?.() === slotDay
    //                 );
    //                 if (dayEntry && dayEntry.availableCount > 0) {
    //                     dayEntry.availableCount--;
    //                 }
    //             }
    //             // Add the new appointment locally so the slot/booked-list show the
    //             // profile name without needing a full re-fetch.
    //             const newAppt = {
    //                 starttime: slotStart,
    //                 endtime: slotEnd,
    //                 profileid: profileId,
    //                 appointment: { id: appointmentTypeId },
    //             };
    //             this.filteredBookedAppointments = [
    //                 ...(this.filteredBookedAppointments || []),
    //                 newAppt,
    //             ];
    //             this.specialistBookedAll = [
    //                 ...(this.specialistBookedAll || []),
    //                 newAppt,
    //             ];
    //             // Clear the picker / selection state.
    //             this.slotSelected = false;
    //             this.selectedUser = null;
    //             this.filteredProfile = "";
    //             this.selectedSlotData = null;
    //             this.cdr.detectChanges();
    //         });

    //     } catch (err) {
    //         console.error("directBookAppointment error:", err);
    //         alert("Error booking appointment. Please try again.");
    //     }
    // }

    // async onProfileSelect(selectedprofile: string) {
    //     const confirmed = confirm('Are you sure you want to book this appointment?');
    //     if (confirmed) {
    //         await this.directBookAppointment(
    //             this.selectedAppointmentTypeId,
    //             selectedprofile
    //         );
    //     }
    // }

    // ===== Analytics tab =================================================

    analyticsLoading = false;
    analyticsLoaded = false;
    analyticsError: string | null = null;
    analyticsVelocity: VelocityRow[] = [];
    analyticsFunnel: FunnelRow[] = [];
    analyticsUtilization: UtilizationRow[] = [];

    onOuterTabChange(event: any) {
        const label = event?.tab?.textLabel || '';
        if (label === 'Weekly Report') this.v3EnsureWeekly();
        if (label === 'Specialist load') this.v3EnsureAppointments();
        if (label === 'Analytics') {
            // Always reload — analytics are computed in-memory so this is instant.
            // This ensures the charts reflect the current product-filter selection.
            this.analyticsLoaded = false;
            this.loadAnalytics();
        }
    }

    async loadAnalytics(): Promise<void> {
        if (this.analyticsLoading) return;
        this.analyticsLoading = true;
        this.analyticsError = null;
        try {
            // Use visibleCardIds (same product set as Overview) so analytics always matches.
            const visibleProductNames = this.visibleCardIds.map(id => this.getCardName(id));

            // 1. Load velocity — this is fast (in-memory compute).
            //    Don't await specialist here: that chain is 5 collections deep and can be slow.
            //    We load it independently so the section appears immediately.
            const velocity = await this.completionVelocity({ weeks: 12, productIds: visibleProductNames });
            this.analyticsVelocity = velocity;
            // funnelChart reads directly from funnelData — no separate load needed.
            this.analyticsLoaded = true;
        } catch (e: any) {
            this.analyticsError = e?.message || 'Failed to load analytics';
            console.warn('Analytics load failed', e);
        } finally {
            this.analyticsLoading = false;
            this.cdr.detectChanges();
        }

        // 2. Specialist slot load — disabled until fetchSpecialistSlotsAndCompute is optimised.
        // if (!this.specialistSlotsInitialized) {
        //     this.initSpecialistDateRange();
        //     this.loadSpecialistBaseData();
        // }
    }

    // ---- Velocity chart view-model ----------------------------------------

    get velocityChart(): {
        weeks: string[];
        yMax: number;
        lines: { product: string; pathD: string; points: { x: number; y: number; count: number }[]; color: string }[];
        width: number;
        height: number;
        pad: { l: number; r: number; t: number; b: number };
    } {
        const rows = this.analyticsVelocity;
        const w = 720, h = 234;
        const pad = { l: 36, r: 14, t: 26, b: 26 };
        if (rows.length === 0) {
            return { weeks: [], yMax: 1, lines: [], width: w, height: h, pad };
        }
        const weeks = Array.from(new Set(rows.map(r => r.week))).sort();
        const products = Array.from(new Set(rows.map(r => r.product_id))).sort();
        const palette = ['#2563eb', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#0891b2'];
        const yMax = Math.max(1, ...rows.map(r => r.completions));
        const plotW = w - pad.l - pad.r;
        const plotH = h - pad.t - pad.b;
        const xStep = weeks.length > 1 ? plotW / (weeks.length - 1) : 0;
        const xAt = (i: number) => pad.l + i * xStep;
        const yAt = (v: number) => pad.t + (plotH - (v / yMax) * plotH);
        const lines = products.map((p, idx) => {
            const points = weeks.map((wk, i) => {
                const row = rows.find(r => r.week === wk && r.product_id === p);
                const c = row?.completions || 0;
                return { x: xAt(i), y: yAt(c), count: c };
            });
            const pathD = points
                .map((pt, i) => (i === 0 ? `M${pt.x},${pt.y}` : `L${pt.x},${pt.y}`))
                .join(' ');
            return { product: p, pathD, points, color: palette[idx % palette.length] };
        });
        return { weeks, yMax, lines, width: w, height: h, pad };
    }

    // ---- Funnel view-model -----------------------------------------------

    get funnelChart(): {
        products: { product: string; stages: { stage: string; label: string; count: number; pct: number; color: string }[]; total: number }[];
    } {
        // Uses the same funnelData as the Overview (time-filtered + product-filtered via visibleCardIds)
        // so Analytics and Overview always agree on numbers.
        const stageKeys = ['initiated', 'awaiting', 'started', 'ongoing', 'completed'] as const;
        const stageLabels: Record<string, string> = { initiated: 'Initiated', awaiting: 'Awaiting', started: 'Started', ongoing: 'Ongoing', completed: 'Completed' };
        const stageColors: Record<string, string> = { initiated: '#a78bfa', awaiting: '#fb923c', started: '#60a5fa', ongoing: '#818cf8', completed: '#34d399' };

        return {
            products: this.visibleCardIds.map(cardId => {
                const funnel = this.getCardFunnel(cardId);
                const stages = stageKeys.map(s => ({
                    stage: s,
                    label: stageLabels[s],
                    count: (funnel[s] as any[])?.length || 0,
                    pct: 0,
                    color: stageColors[s],
                }));
                const total = stages.reduce((sum, s) => sum + s.count, 0) || 1;
                stages.forEach(s => s.pct = Math.round((s.count / total) * 100));
                return { product: this.getCardName(cardId), stages, total };
            })
        };
    }

    // ---- Specialist utilization view-model -------------------------------

    get utilizationChart(): {
        specialists: { specialist_id: string; profile_ref: string; weeks: { week: string; util: number; booked: number; available: number }[]; avgUtil: number }[];
    } {
        const bySpec = new Map<string, UtilizationRow[]>();
        for (const r of this.analyticsUtilization) {
            const arr = bySpec.get(r.specialist_id) || [];
            arr.push(r);
            bySpec.set(r.specialist_id, arr);
        }
        const specs: any[] = [];
        bySpec.forEach((rows, id) => {
            const sorted = rows.slice().sort((a, b) => a.week.localeCompare(b.week));
            const avgUtil = sorted.length
                ? sorted.reduce((s, r) => s + r.utilization, 0) / sorted.length
                : 0;
            specs.push({
                specialist_id: id,
                profile_ref: sorted[0]?.profile_ref || id,
                weeks: sorted.map(r => ({
                    week: r.week,
                    util: r.utilization,
                    booked: r.booked,
                    available: r.available,
                })),
                avgUtil,
            });
        });
        specs.sort((a, b) => b.avgUtil - a.avgUtil);
        return { specialists: specs };
    }

    velocityWeekLabel(week: string): string {
        // Compact label: "May 18" — rule in delivery-dashboard.engine.ts
        return velocityWeekLabel(week);
    }

    utilTone(util: number): string {
        return utilTone(util);
    }

    // ===== Analytics — real Firestore data =================================

    /** Convert any Firestore Timestamp / Date / epoch to a JS Date, or null. */
    private tsToDate(ts: any): Date | null {
        return toDateOrNull(ts);
    }

    /** Return the ISO date string (YYYY-MM-DD) for the Monday of the given date's week. */
    private weekMonday(d: Date): string {
        return weekMondayIso(d);
    }

    /**
     * Completion Velocity — counts participants whose `statusdate.completed`
     * timestamp falls within each of the last `weeks` calendar weeks,
     * grouped by product name.
     */
    async completionVelocity(opts: { weeks: number; productIds?: string[] | null } = { weeks: 12 }): Promise<VelocityRow[]> {
        const { weeks, productIds } = opts;
        const today = new Date();
        const cutoffMs = today.getTime() - weeks * 7 * 24 * 60 * 60 * 1000;

        // Build optional name filter (product label or product name)
        const filterNames = new Set<string>(
            (productIds ?? []).map(id => id.toLowerCase().trim()).filter(Boolean)
        );

        const map = new Map<string, number>(); // "week|productName" → completion count

        for (const item of this.allMatchedProductsRaw) {
            if ((item?.status || '').toString().toLowerCase().trim() !== 'completed') continue;

            const completedDate = this.tsToDate(item?.statusdate?.completed);
            if (!completedDate || completedDate.getTime() < cutoffMs) continue;

            const productName = this.mapProductName?.[item?.productref?.id] || '';
            if (!productName) continue;
            if (filterNames.size > 0 && !filterNames.has(productName.toLowerCase().trim())) continue;

            const key = `${this.weekMonday(completedDate)}|${productName}`;
            map.set(key, (map.get(key) || 0) + 1);
        }

        const rows: VelocityRow[] = [];
        for (const [key, completions] of map) {
            const sep = key.indexOf('|');
            rows.push({ week: key.slice(0, sep), product_id: key.slice(sep + 1), completions });
        }
        return rows.sort((a, b) => a.week.localeCompare(b.week));
    }

    /**
     * Funnel Drop-off — for each product, shows how many participants are
     * currently at each pipeline stage (cumulative: each tier includes all
     * participants at that stage AND every stage beyond it).
     *
     * Stage mapping (from `status` field on participantsproduct):
     *   null / unknown → 'initiated'
     *   'initiated' | 'awaiting' | 'started' | 'ongoing' | 'completed' → direct
     */
    async funnelDropoff(opts: { fromDate?: string; productIds?: string[] | null } = {}): Promise<FunnelRow[]> {
        const { productIds } = opts;
        const stageOrder: FunnelRow['stage'][] = ['initiated', 'awaiting', 'started', 'ongoing', 'completed'];
        const excludedStatuses = new Set(['rejected', 'cancelled', 'inactive', 'shifted']);

        const filterNames = new Set<string>(
            (productIds ?? []).map(id => id.toLowerCase().trim()).filter(Boolean)
        );

        // Count participants by current status, per product
        const productStageCounts = new Map<string, Map<string, number>>();

        for (const item of this.allMatchedProductsRaw) {
            const rawStatus = (item?.status || '').toString().toLowerCase().trim();
            if (!rawStatus || excludedStatuses.has(rawStatus)) continue;

            const productName = this.mapProductName?.[item?.productref?.id] || '';
            if (!productName) continue;
            if (filterNames.size > 0 && !filterNames.has(productName.toLowerCase().trim())) continue;

            const stage: FunnelRow['stage'] = (stageOrder as string[]).includes(rawStatus)
                ? rawStatus as FunnelRow['stage']
                : 'initiated';

            if (!productStageCounts.has(productName)) {
                productStageCounts.set(productName, new Map());
            }
            const sm = productStageCounts.get(productName)!;
            sm.set(stage, (sm.get(stage) || 0) + 1);
        }

        // Non-cumulative: each stage shows only participants currently at that exact stage.
        // This lets the stacked bar chart show WHERE people are right now (stage distribution).
        const rows: FunnelRow[] = [];
        for (const [productName, stageCounts] of productStageCounts) {
            for (let i = 0; i < stageOrder.length; i++) {
                rows.push({ product_id: productName, stage: stageOrder[i], count: stageCounts.get(stageOrder[i]) || 0 });
            }
        }
        return rows;
    }

    /**
     * Specialist Utilization — for each specialist (taken from `hosts[0]` on
     * participantsproduct), counts how many participants they were actively
     * supporting during each of the last `weeks` calendar weeks.
     *
     * "Active during week W" = participant's `statusdate.ongoing` (or `.started`
     * or `.initiated`) is before week-end, AND `statusdate.completed` is either
     * absent or after week-start.
     *
     * `booked`       = active participant count for the week (+ any appointments)
     * `available`    = assumed capacity (20) − booked
     * `utilization`  = booked / 20, capped at 1
     */
    async specialistUtilization(opts: { weeks: number } = { weeks: 8 }): Promise<UtilizationRow[]> {
        const { weeks } = opts;
        const CAPACITY = 20;

        const today = new Date();
        const monday = new Date(today);
        monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
        monday.setHours(0, 0, 0, 0);

        // --- Build specialist → participant list ---
        const specMap = new Map<string, { name: string; participants: any[] }>();

        for (const item of this.allMatchedProductsRaw) {
            const rawHost = item?.hosts?.[0];
            if (!rawHost) continue;

            const hostId: string = typeof rawHost === 'string'
                ? (rawHost.split('/').pop() || rawHost)
                : ((rawHost?.path || '').split('/').pop() || rawHost?.id || '');
            if (!hostId) continue;

            if (!specMap.has(hostId)) {
                const name = this.mapMetaData?.[hostId]?.['name'] || hostId;
                specMap.set(hostId, { name, participants: [] });
            }
            specMap.get(hostId)!.participants.push(item);
        }

        // --- Build appointment count: "week|hostId" → count ---
        // Link appointments to specialists via participantproductid → docid/id → hosts[0]
        const docToHost = new Map<string, string>();
        for (const [hostId, data] of specMap) {
            for (const item of data.participants) {
                const docid = item?.docid || item?.id || '';
                if (docid) docToHost.set(docid, hostId);
            }
        }

        const apptMap = new Map<string, number>(); // "week|hostId" → appointment count
        for (const appt of (this.allAppointments as any[])) {
            const ppid: string = appt?.participantproductid || appt?.productid || '';
            const hostId = docToHost.get(ppid);
            if (!hostId) continue;
            const startDate = this.tsToDate(appt?.starttime || appt?.appointmentstart);
            if (!startDate) continue;
            const key = `${this.weekMonday(startDate)}|${hostId}`;
            apptMap.set(key, (apptMap.get(key) || 0) + 1);
        }

        // --- Build rows ---
        const rows: UtilizationRow[] = [];

        for (const [hostId, data] of specMap) {
            for (let w = weeks - 1; w >= 0; w--) {
                const weekStart = new Date(monday);
                weekStart.setDate(monday.getDate() - w * 7);
                const weekEnd = new Date(weekStart);
                weekEnd.setDate(weekStart.getDate() + 7);
                const weekStr = weekStart.toISOString().slice(0, 10);

                let active = 0;
                for (const item of data.participants) {
                    const sd = item?.statusdate || {};
                    const ongoingDate = this.tsToDate(sd['ongoing'] || sd['started'] || sd['initiated']);
                    if (!ongoingDate) {
                        if (w === 0) active++; // no timestamp → assume currently active
                        continue;
                    }
                    const completedDate = this.tsToDate(sd['completed']);
                    if (ongoingDate <= weekEnd && (!completedDate || completedDate >= weekStart)) {
                        active++;
                    }
                }

                const apptCount = apptMap.get(`${weekStr}|${hostId}`) || 0;
                const booked = Math.max(active, apptCount);
                const available = Math.max(0, CAPACITY - booked);
                const utilization = Math.round(Math.min(1, booked / CAPACITY) * 1000) / 1000;

                rows.push({ specialist_id: hostId, profile_ref: data.name, week: weekStr, booked, available, utilization });
            }
        }

        return rows;
    }

    // ===== Actionable cohorts (populates the Participants tab from stage data) =====
    //
    // The original populator was appointment-driven (line 2787 area), so it returned
    // empty whenever appointments couldn't be read (permission denial) or whenever a
    // participant had never had an appointment. This stage-based populator walks
    // participantsproduct directly (the data the Stages section already uses) and
    // categorizes every actionable participant into one of three buckets, mapped to
    // the PM table's column shape.

    /**
     * Hover text explaining the rule behind each count (operator 2026-11-18). One source for the funnel,
     * the Needs-attention flags, the Participants tabs and the Products Overview stages, so they never
     * disagree. Keep in step with populateActionableCohorts / the card funnel / getRecentAppointmentDetails.
     */
    readonly logicTip = {
        awaiting: "Yet to Start — products not initiated yet (a cycle with no status).\n• Participant mode is not Installation Event / Event / Integration.\n• No ongoing parallel product: no other active product (Winning Heart ignored) and no other cycle of the same product ongoing.\n• One row per participant. Days waiting count from the product onboarding call, else the onboarding of their ongoing journey.",
        ready: 'Ready to Start — products not initiated yet where the participant is Active, finance is Regular or Fully paid, has no parallel product, and has paid at least the product minimum (or owes nothing). One row per participant.',
        inDelivery: 'In delivery — every product with status "ongoing" (delivery has started), across all products including hidden ones. Not limited by the date filter.',
        delivered: "Delivered — every product cycle completed in the selected period, across all products.\n• Any record with status \"completed\" whose completion date falls in the period — earlier cycles count too, even if the participant has since started a new cycle.\n• Discontinued customers' completed products are included.\n• Cancelled or shifted records are never counted.\n• Date filter: USED. No completion date: the latest cycle is always counted; earlier cycles and discontinued customers only under \"All time\".\n• One per cycle — a participant who completed two cycles in the period counts twice.",
        needsAttention: "Needs attention — Stuck (ongoing, more than 7 days since the last booked appointment, nothing booked ahead) and Not consuming (initiated 7+ days, not ongoing). Separate lists, not a slice of In delivery.",
        stuck: "Stuck — in delivery but nothing is happening.\n• Status \"ongoing\" and product mode Priority Mode.\n• More than 7 days since the last BOOKED appointment, attended or not (cancelled ones ignored). No booked appointment yet: since delivery went ongoing.\n• No appointment booked ahead.\n• Date filter: NOT used — counted from today. Longest stuck first.",
        idle: 'Initiated – Not Consuming — status "initiated" for 7 days or more without moving to ongoing.',
        yetToStart: "Yet to Start — ready to be initiated now.\n• Latest record has no status yet.\n• Participant eligible: mode is not Installation Event / Event / Integration, and the minimum is paid (or nothing is owed).\n• Also: customer status Active, finance Regular or Fully paid, and no other active product.\n• Date filter: NOT used — always today's state.\n• Same people as Ready to Start, counted per product.\n• \"Latest record\" = the participant's current cycle of that product: an open cycle (no status, initiated or ongoing) wins over a completed one; otherwise the most recent by initiated / ongoing / completed date.",
        init: "Init — initiated but delivery not started.\n• Latest record status is \"initiated\".\n• Participant eligible (mode allowed, minimum paid).\n• Date filter: USED — the initiated date must fall in the selected period. \"All time\" counts every initiated product.\n• A record with no initiated date is always counted, whatever the period.",
        started: "Started — delivery began in the selected period.\n• Latest record status is \"ongoing\".\n• Participant eligible (mode allowed, minimum paid).\n• Date filter: USED — the date it went ongoing must fall in the selected period.\n• A record with no ongoing date is always counted, whatever the period.\n• A part of Ongoing.",
        ongoing: "Ongoing — everything currently in delivery.\n• Latest record status is \"ongoing\", eligible or not.\n• Date filter: NOT used — counted whenever delivery started.",
        done: "Done — product cycles completed in the selected period.\n• Any record with status \"completed\" — earlier cycles count too, even if a newer cycle is open.\n• Discontinued customers included; eligible or not.\n• Date filter: USED — the completion date must fall in the selected period.\n• No completion date: the latest cycle is always counted; earlier cycles and discontinued customers only under \"All time\".\n• One per cycle.",
        bonus: "Bonus — Eligible products (no status yet) given on a package named \"Bonus\".\n• Eligible = Purchased + Bonus + Add-on.\n• Date filter: NOT used.",
        addons: "Add-on — Eligible products (no status yet) taken on a package named \"Addons\".\n• Eligible = Purchased + Bonus + Add-on.\n• Date filter: NOT used.",
        purchased: "Purchased — Eligible products (no status yet) bought on a regular package (not \"Bonus\" and not \"Addons\").\n• Eligible = Purchased + Bonus + Add-on.\n• Date filter: NOT used.",
        notEligible: "Not Eligible — products in Overall that cannot be started yet:\n• participant mode is Installation Event, Event or Integration, OR\n• less than the product minimum is paid while money is still owed, OR\n• financial status is Locked or Defaulted.\n• People with another product running are under Ongoing · Parallel product instead.\n• Date filter: NOT used.",
        total: "Overall — every product with a cycle not initiated yet, eligible or not.\n• Counted when ANY cycle of the product has no status — a new cycle counts even while another cycle of the same product is ongoing.\n• One per participant per product.\n• Overall = Eligible + Not Eligible + Parallel product.\n• Never loaded: cancelled or shifted records, and customers who are not Active / Non active (e.g. discontinued).\n• Date filter: NOT used.",
        eligible: "Eligible — products not initiated yet that can be started.\n• A cycle of the product has no status.\n• Participant mode is not Installation Event / Event / Integration.\n• Minimum payment is paid, or nothing is owed.\n• Financial status is not Locked or Defaulted.\n• No ongoing parallel product: no other active product (Winning Heart ignored) and no other cycle of the same product ongoing.\n• Date filter: NOT used — always today's state.\n• Eligible = Purchased + Bonus + Add-on. One per participant per product.",
    };

    /**
     * Hover text for the Stages board (operator 2026-11-19), written like logicTip: who is counted, by which
     * status / field, over which window, one row per what. Appointments on this board are only those starting
     * in the current calendar month (filterAppointmentsByType('all') on selectedMonth — no month picker here).
     * Keep in step with filterProductData / filterStageData / filterAppointmentsForStage / getNotScheduledCards.
     */
    private readonly stageColTips: Record<string, Record<string, string>> = {
        eiStarterPack: {
            'past month': 'Past Month — EI Starter Pack products not started yet (no status, or "initiated"; eligible) whose tentative start set in journey planning falls in last calendar month. They stay in Total Eligible too. One per product.',
            'this month': 'This Month — EI Starter Pack products not started yet (no status, or "initiated"; eligible) whose tentative start set in journey planning falls in this calendar month. They stay in Total Eligible too. One per product.',
            'next month': 'Next Month — EI Starter Pack products not started yet (no status, or "initiated"; eligible) whose tentative start set in journey planning falls in next calendar month. They stay in Total Eligible too. One per product.',
        },
        eiCustomSolutions: {
            'this month': 'This Month — EI Solution products not started yet (no status, or "initiated"; eligible) whose tentative start set in journey planning falls in this calendar month. They stay in Total Eligible too. One per product.',
            'next month': 'Next Month — EI Solution products not started yet (no status, or "initiated"; eligible) whose tentative start set in journey planning falls in next calendar month. They stay in Total Eligible too. One per product.',
        },
        ctdAppointment: {
            "total eligible": "Total Eligible — CTD D&I (Appointment) products on the selected cycle with no status or status \"initiated\" (participant mode not installation event / event / integration; minimum paid or nothing owed), plus \"ongoing\" products with no submitted CTD form, no answered CTD VideoAsk and no attended CTD appointment. One per product.",
            "aspiration form": "Aspiration Form — \"ongoing\" products on the selected cycle whose furthest step is a submitted CTD Aspiration Form. One per product.",
            "atc understanding validation": "ATC Understanding Validation — \"ongoing\" products on the selected cycle whose furthest step is a submitted ATC Understanding Validation form. One per product.",
            "my evolution wishlist": "My Evolution Wishlist (1st Cycle) — \"ongoing\" 1st Cycle products whose furthest step is a submitted My Evolution Wishlist form. One per product.",
            "my pocket atc": "My Pocket ATC (Next Cycle) — \"ongoing\" Next Cycle products whose furthest step is a submitted My Pocket ATC form. One per product.",
            "impact valuation activity": "Impact Valuation Activity — \"ongoing\" products on the selected cycle whose furthest step is a submitted CTD – Impact Valuation Activity form. One per product.",
            "pre video ask": "Pre Video Ask — \"ongoing\" products on the selected cycle that have reached the CTD Pre VideoAsks (the VideoAsks before CTD Diagnostics) and attended no CTD appointment yet. Reached = a Pre VideoAsk step is ready / ongoing / completed in the participant's delivery sequence, or one is answered. Each card shows which VideoAsks are answered (✓), not uploaded (⚠) and their delivery status. One per product.",
            "diagnostics": "Diagnostics — \"ongoing\" products on the selected cycle whose furthest step is an attended CTD Diagnostics appointment. One per product. The cards below follow the All / Scheduled / Waiting tab.",
            "implementation 1": "Implementation 1 — \"ongoing\" products on the selected cycle with one attended CTD Implementation (or CTD Implementation Appointment) and no Review. One per product. The cards below follow the All / Scheduled / Waiting tab.",
            "implementation 2": "Implementation 2 — \"ongoing\" products on the selected cycle with two or more attended CTD Implementation appointments and no Review. One per product. The cards below follow the All / Scheduled / Waiting tab.",
            "review": "Review — \"ongoing\" products on the selected cycle with an attended CTD Review (or CTD Review/Validation) appointment and no CTD Post VideoAsk answered yet. One per product. The cards below follow the All / Scheduled / Waiting tab.",
            "post video ask": "Post Video Ask — \"ongoing\" products on the selected cycle that have reached the CTD Post VideoAsks (the VideoAsks after CTD Review): a Post VideoAsk step is ready / ongoing / completed in the participant's delivery sequence (it turns ready once Review is done), or one is answered. Each card shows which VideoAsks are answered (✓), not uploaded (⚠) and their delivery status. One per product.",
            "completion": "Completion — CTD D&I (Appointment) products on the selected cycle with status \"completed\", completed within the selected period. One per product.",
        },
    };

    /** Who sits in the column a stage's Waiting list is drawn from (CTD only; other products show the column name). */
    private readonly stagePoolRule: Record<string, Record<string, string>> = {
        ctdAppointment: {
            impactValuation: 'Impact Valuation Activity (furthest step: CTD – Impact Valuation Activity form submitted)',
            readyForDiagnostics: 'Impact Valuation Activity with no Pre VideoAsk in its delivery sequence (enrolled before the VideoAsks), or Pre Video Ask with every Pre VideoAsk step completed',
            diagnostics: 'Diagnostics (furthest step: CTD Diagnostics attended)',
            implementation1: 'Implementation 1 (one CTD Implementation attended)',
            implementation2: 'Implementation 2 (two CTD Implementations attended)',
        },
    };

    private readonly stagePoolLabel: Record<string, string> = {
        totalEligible: 'Total Eligible', onBoarding: 'Onboarding', preprocess: 'Pre-Process',
        diagnostics: 'Diagnostics', implementation: 'Implementation', review: 'Review',
    };

    stageColTip(col: string): string {
        return (this.selectedProductType === 'eiCustomSolutions' && this.eiSequence && this.eiColTip(col))
            || this.stageColTips[this.selectedProductType]?.[col.toLowerCase().trim()] || '';
    }

    stageStatTip(col: string, kind: 'completed' | 'cancelled' | 'all' | 'scheduled' | 'waiting'): string {
        const key = col.toLowerCase().trim();
        const product = this.selectedProductType;
        const type = this.stageAppointmentTypeMap[key] || col;
        const isOnboarding = key === 'onboarding';
        const isCtd = product === 'ctdAppointment';
        const typeText = isCtd && key.startsWith('implementation') ? 'CTD Implementation / CTD Implementation Appointment'
            : isCtd && key === 'review' ? 'CTD Review / CTD Review/Validation' : type;
        switch (kind) {
            case 'completed':
                return `Completed — ${typeText} appointments starting this calendar month marked attended (or form submitted). One per appointment.`
                    + (this.terminalStageKey[product] === key && !(product === 'eiCustomSolutions' && this.eiSequence) ? ' On this last stage, products with status "completed" are added too, once per participant.' : '');
            case 'cancelled':
                return `Cancelled — ${typeText} appointments starting this calendar month marked cancelled. This board loads only non-cancelled appointments, so it stays 0.`;
            case 'all':
                return isOnboarding
                    ? 'All — Scheduled + Waiting: every not-started product, onboarding call booked or not.'
                    : `All — Scheduled + Waiting + Reached: everyone due for ${typeText} this calendar month, booked or not, plus the people whose furthest step is this stage.`;
            case 'scheduled':
                return isOnboarding
                    ? 'Scheduled — products with no status yet whose product onboarding call is booked or done. One per product.'
                    : `Scheduled — ${typeText} appointments starting this calendar month, not attended and not cancelled; past-due ones stay here until marked attended. One per appointment.`;
            case 'waiting': {
                if (isOnboarding) return 'Waiting — products with no status yet and no product onboarding call booked. One per product.';
                if (product === 'eiCustomSolutions' && this.eiSequence) {
                    return `Waiting — products that finished the step before this one in the "${this.eiSequence.label}" sequence (all its VideoAsks completed) with no ${type} appointment booked. One per product.`;
                }
                const pool = this.stagePopulationSource[product]?.[key];
                const from = (pool && this.stagePoolRule[product]?.[pool]) || (pool ? (this.stagePoolLabel[pool] || pool) : 'the previous column');
                return `Waiting — products in ${from} with no ${typeText} appointment booked this calendar month. One per product.`;
            }
        }
    }

    // ===== Search inside every mat-select (ngx-mat-select-search, operator 2026-11-18) =====
    /** Text typed into each select's search box, keyed by select. */
    optSearch: Record<string, string> = {};
    /** Options whose visible label contains the typed text (case-insensitive); all of them when the box is empty. */
    filterOpts<T>(list: T[] | null | undefined, key: string, label: (x: T) => string = (x: any) => String(x ?? '')): T[] {
        const q = (this.optSearch[key] || '').trim().toLowerCase();
        const arr = list || [];
        return q ? arr.filter(x => (label(x) || '').toLowerCase().includes(q)) : arr;
    }
    /** Same test for a fixed (non-ngFor) option. */
    optMatch(key: string, label: string): boolean {
        const q = (this.optSearch[key] || '').trim().toLowerCase();
        return !q || label.toLowerCase().includes(q);
    }
    readonly eventOptLabel = (e: any): string => e?.name ?? '';
    readonly cardOptLabel = (cardId: string): string => this.getCardName(cardId);

    private readonly IDLE_DAYS = 7;
    private readonly STUCK_DAYS = 7;   // operator 2026-11-19: was 15
    /** Public copy for the v3 template. */
    readonly V3_STUCK_DAYS = 7;
    private stuckCasesCache: any[] = [];
    private stuckKey = '';

    // Returns null (not 0) when there is no usable timestamp, so the table can show
    // "-" instead of a fake "0 DAYS" that reads as "onboarded today".
    private daysSinceTs(ts: any): number | null {
        const d = this.toDateOrNull(ts);
        if (!d) return null;
        return Math.max(0, Math.floor((Date.now() - d.getTime()) / (24 * 60 * 60 * 1000)));
    }

    private toDateOrNull(ts: any): Date | null {
        if (!ts) return null;
        const d = ts?.toDate ? ts.toDate() : (ts instanceof Date ? ts : new Date(ts));
        return d && !isNaN(d.getTime()) ? d : null;
    }

    private tsMillis(ts: any): number {
        const d = this.toDateOrNull(ts);
        return d ? d.getTime() : Number.POSITIVE_INFINITY;
    }

    // DAYS WAITING (Awaiting / Ready) counts from the PRODUCT onboarding call
    // (participantsproduct.productonboardingscheduled). Only when no product call is booked does it
    // fall back to the JOURNEY onboarding call (participantjourneyproduct.onboardedtime) — and then only
    // the participant's ONGOING journey (journeystatus == 'ongoing'), matched to the row's journey.
    // Fetched for those fallback profiles only, chunks of 30, cached per profile for the session.
    // journeyProductMap: { [profileid]: ongoing participantjourneyproduct docs[] }
    private journeyProductFetched = new Set<string>();

    private async loadJourneyProductMapFor(profileIds: string[]): Promise<void> {
        const missing = Array.from(new Set(profileIds))
            .filter((pid) => !!pid && !this.journeyProductFetched.has(pid));
        if (missing.length === 0) return;

        const chunks: string[][] = [];
        for (let i = 0; i < missing.length; i += 30) chunks.push(missing.slice(i, i + 30));

        const snaps = await Promise.all(
            chunks.map((chunk) =>
                runInInjectionContext(this.injector, () =>
                    getDocs(query(
                        collection(this.firestore, 'participantjourneyproduct'),
                        where('profileid', 'in', chunk),
                        where('journeystatus', '==', 'ongoing')
                    ))
                )
            )
        );

        for (const snap of snaps) {
            for (const d of snap.docs) {
                const data: any = d.data();
                const pid = data?.['profileid'];
                if (!pid) continue;
                (this.journeyProductMap[pid] ??= []).push(data);
            }
        }
        for (const pid of missing) this.journeyProductFetched.add(pid);
    }

    /** Journey onboarding time of the participant's ONGOING journey that matches `journeyId`.
     *  Without a journey id on the row, use the ongoing journey only when there is exactly one. */
    private journeyOnboardedTime(profileId: string, journeyId: string | null | undefined): any {
        const docs: any[] = this.journeyProductMap?.[profileId] || [];
        const match = journeyId
            ? docs.find((d) => d?.['journeyref']?.id === journeyId)
            : (docs.length === 1 ? docs[0] : null);
        return match?.['onboardedtime'] || null;
    }

    // Awaiting / Ready rows are participant-level decisions (the row carries no product
    // column and the bulk actions act on a person), so one profile must yield one row.
    // Keep the earliest-onboarded row: the longest wait is the one worth surfacing.
    private dedupeByParticipant(rows: any[]): any[] {
        const byProfile = new Map<string, any>();
        for (const row of rows) {
            const pid = row?.profileid;
            if (!pid) continue;
            const kept = byProfile.get(pid);
            if (!kept || this.tsMillis(row['onboardedtime']) < this.tsMillis(kept['onboardedtime'])) {
                byProfile.set(pid, row);
            }
        }
        return Array.from(byProfile.values());
    }

    populateActionableCohorts(selectedLabels: string[] = []): void {
        const awaiting: any[] = [];
        const idle: any[] = [];
        const stuck: any[] = [];

        for (const item of this.allMatchedProductsRaw || []) {

            // replace itemPassesProductFilter with direct label check
            if (selectedLabels.length > 0) {
                const pid = item?.productref?.id;
                if (!pid) continue;
                const label = this.cardLabelForProductId(pid);
                if (!label || !selectedLabels.includes(label)) continue;
            }

            const profileId = item?.profileid;
            if (!profileId) continue;
            const meta = this.mapMetaData?.[profileId] || {};
            const parallelProduct = this.getParallelProduct(item.profileid, item.productref?.id);
            const status = (item?.status || '').toString().toLowerCase().trim();

            const mode = (meta['participantmode'] || '').toString().toLowerCase().trim();
            const totalPaid = parseInt(meta['pp_totalpaid'] ?? '0') || 0;
            const totalPurchaseValue = parseInt(meta['pp_totalpurchasevalue'] ?? '0') || 0;
            const totalBalance = totalPurchaseValue - totalPaid;
            const minPayment = parseInt(item?.['minimumpayment']) || 0;
            const isEligible = !this.excludedModes.has(mode);
            const isClearedPayment = (!this.excludedModes.has(mode)) && (totalBalance <= 0 || totalPaid >= minPayment);
            const financialdata = isClearedPayment ? 'Cleared' : 'Not Scheduled';

            const productId = item?.productref?.id;
            const productName = this.shortenProductName(this.mapProductName?.[productId] || '');
            const journeyId = item?.journeyref?.id || meta['activejourney'];
            const journeyName = this.mapjourneyname?.[journeyId] || 'N/A';

            const sd = item?.statusdate || {};
            // product onboarding call first, then the ongoing journey's onboarding call (row's journey)
            const onboarded = item?.productonboardingscheduled
                || this.journeyOnboardedTime(profileId, item?.journeyref?.id || meta['activejourney'])
                || sd['initiated'] || null;
            const initiated = sd['initiated'] || null;
            const lastActivity = sd['ongoing'] || sd['started'] || sd['initiated'] || onboarded;
            const lastPayment = meta['lastpaymentdate'] || meta['lastpayment'] || null;

            const daysSinceOnboarded = this.daysSinceTs(onboarded);
            const daysSinceInitiated = this.daysSinceTs(initiated);
            const daysSinceActivity = this.daysSinceTs(lastActivity);

            // payment not confirmed — not yet initiated. Operator 2026-11-25: not while another product is ongoing
            // (incl. another cycle of the same product) — see ongoingParallelFor.
            if (!status && isEligible && !this.ongoingParallelFor(profileId, productId)) {
                awaiting.push({
                    profileid: profileId,
                    journey: journeyName,
                    parallelproduct: parallelProduct, 
                    product: productName || 'N/A', 
                    onboardedtime: onboarded,
                    waitingperiod: daysSinceOnboarded,
                    financialdata,
                    lastpaymentdate: lastPayment,
                    bottleneck: 'Awaiting for Initiation',
                    generalnotes: this.participantNotes(profileId),
                    subscriptionstart: item?.subscriptionstart || null,   
                    subscriptionend: item?.subscriptionend || null,  
                });
                continue;
            }

            if (status === 'initiated' && daysSinceInitiated >= this.IDLE_DAYS) {
                idle.push({
                    profileid: profileId,
                    journey: journeyName,
                    parallelproduct: parallelProduct, 
                    product: productName || 'N/A',
                    initiatedtime: initiated,
                    participantproductid: item?.docid || null,   // without it the list could not look the specialist up
                    waitingperiod: daysSinceInitiated,
                    generalnotes: this.participantNotes(profileId),
                    subscriptionstart: item?.subscriptionstart || null,   
                    subscriptionend: item?.subscriptionend || null,  
                });
            }

            // Development's cohort split (readyForInitiation vs awaiting) supersedes the engine's
            // classifyCohorts, so the stuck predicate is inlined here to match. escalationLevel() and
            // stuckIssueType() below still delegate — those two rules are unchanged on both sides.
            // Stuck rule from mahalakshmi-development delivery-dashboard-new (operator, 2026-11-12):
            // candidates are IN DELIVERY = status 'ongoing' AND product mode 'priority mode'. Membership is
            // decided in getRecentAppointmentDetails (last attended appointment, no future booking).
            const productMode = (item?.mode || '').toString().toLowerCase().trim();
            if (status === 'ongoing' && productMode === 'priority mode') {
                const days = daysSinceActivity;
                const escalation = escalationLevel(days);
                stuck.push({
                    profileid: profileId,
                    activejourney: journeyName,
                    parallelproduct: parallelProduct, 
                    product: productName || 'N/A',
                    // The three appointment columns below were hardcoded 'N/A' / a status date.
                    // getRecentAppointmentDetails() overwrites them from the participant's most
                    // recent ATTENDED appointment; these are the values shown when there is none.
                    appointment: 'No booked appointment',
                    appointmentstatus: '—',
                    issuetype: status === 'ongoing' ? 'Stuck mid-flow' : 'Initiated · stalled',
                    date: null,
                    assignedto: 'Unassigned',
                    // waitingperiod stays the status-derived figure, unchanged, and is the
                    // fallback basis for DAYS STUCK when no attendance is on record.
                    waitingperiod: days,
                    stuckdays: days,
                    stuckdaysbasis: 'status',
                    lastaction: status,
                    escalationlevel: escalation,
                    generalnotes: this.participantNotes(profileId),
                    participantproductid: item?.docid || null,
                    recentappointmentdate: null,
                    actualstuckdays: null,
                    ongoingdate: sd['ongoing'] || sd['started'] || null,
                    initiatedtime: initiated,
                    hasfutureappointment: false,
                    subscriptionstart: item?.subscriptionstart || null,
                    subscriptionend: item?.subscriptionend || null, 
                });
            }
        }

        const yetToStart: any[] = [];
        for (const cardId of this.visibleCardIds) {
            yetToStart.push(...this.getCardFunnel(cardId).awaiting);
        }

        const readyToStart = yetToStart.map(item => {
        const meta = this.mapMetaData[item.profileid] || {};
        // product onboarding call first, then the ongoing journey's onboarding call (row's journey)
        const onboarded = item.productonboardingscheduled
            || this.journeyOnboardedTime(item.profileid, item.journeyref?.id || meta['activejourney'])
            || null;
        return {
            profileid: item.profileid,
            journey: this.mapjourneyname[item.journeyref?.id || meta['activejourney']] || 'N/A',
            product: this.shortenProductName(this.mapProductName[item.productref?.id] || '') || 'N/A',
            parallelproduct: '',
            onboardedtime: onboarded,
            waitingperiod: this.daysSinceTs(onboarded),
            financialdata: 'Cleared',
            lastpaymentdate: meta['lastpaymentdate'] || null,
            bottleneck: 'Ready for Initiation',
            generalnotes: this.participantNotes(item.profileid),
            participantproductid: item.docid || null,
            subscriptionstart: item?.subscriptionstart || null,
            subscriptionend: item?.subscriptionend || null,
        };
    });

        // One row per participant on the person-level tabs (Joshua 00b0fce8): a participant
        // holding N products used to produce N identical rows.
        const awaitingUnique = this.dedupeByParticipant(awaiting);
        const readyUnique = this.dedupeByParticipant(readyToStart);

        this.originalData['awaitingInitiation'].data = awaitingUnique;
        this.originalData['awaitingInitiation'].count = awaitingUnique.length;
        this.originalData['readyForInitiation'].data = readyUnique;
        this.originalData['readyForInitiation'].count = readyUnique.length;
        this.originalData['currentJourneyInitiated'].data = idle;
        this.originalData['currentJourneyInitiated'].count = idle.length;
        const participantChangeKey = stuck.map(item => item.participantproductid).sort().join(',');
        const stuckUnchanged = participantChangeKey === this.stuckKey;

        if (stuckUnchanged) {
            this.originalData['stuckCases'].data = this.stuckCasesCache;
            this.originalData['stuckCases'].count = this.stuckCasesCache.length;
        } else {
            this.stuckKey = participantChangeKey;
            this.getRecentAppointmentDetails(stuck);
        }

        const awaitingRows = this.originalData['awaitingInitiation'].data.map(p => ({ ...p, status: 'Yet to Start' }));
        const idleRows = this.originalData['currentJourneyInitiated'].data.map(p => ({ ...p, status: 'Initiated – Not Consuming' }));
        const stuckRows = this.originalData['stuckCases'].data.map(p => ({ ...p, journey: p.activejourney, status: 'Stuck' }));
        const allRows = [...awaitingRows, ...idleRows, ...stuckRows];

        this.originalData['allParticipants'].data = allRows;
        this.originalData['allParticipants'].count = allRows.length;
        this.currentPage = 1;
        this.calculatePagination();
        // v3: specialist / session / hours figures need these enrolments' appointments.
        this.v3EnsureAppointments();
    }

    /**
     * Stuck Cases: who is stuck, and the appointment columns.
     *
     * WHO (rule from mahalakshmi-development delivery-dashboard-new, operator 2026-11-12): candidates are
     * IN DELIVERY (status 'ongoing' + product mode 'priority mode', chosen in populateActionableCohorts);
     * stuck = more than STUCK_DAYS (7) since the last BOOKED appointment, attended or not (none → since statusdate.ongoing)
     * AND no future appointment booked. Longest stuck first.
     *
     * COLUMNS (joshua-development 0bb85765, operator 2026-11-18): APPOINTMENT / APPOINTMENT STATUS /
     * APPOINTMENT DATE / ASSIGNED TO come from that most recent attended appointment instead of 'N/A' and a
     * status date; DAYS STUCK says which basis it used (data-basis + '*' when it fell back to the ongoing date).
     * A failed lookup is shown as a banner, not disguised as "no appointment".
     */
    stuckAppointmentsError: string | null = null;

    private async getRecentAppointmentDetails(stuckItems: any[]): Promise<void> {
        const requestId = ++this.uniqueTicketId;
        this.stuckAppointmentsError = null;

        const participantProductIds = Array.from(new Set(stuckItems.map(item => item.participantproductid).filter(Boolean)));
        if (participantProductIds.length === 0) {
            this.stuckCasesCache = [];
            this.originalData['stuckCases'].data = [];
            this.originalData['stuckCases'].count = 0;
            this.populateActionableCohorts(this.currentSelectedLabels);
            return;
        }

        // Read ALL appointments of the candidate products:
        //   cancelled → ignored · start <= now → keep the latest BOOKED one (attended or not; operator
        //   2026-11-19, was latest attended) · start > now → future booking
        const lastAttendedMap = new Map<string, { end: Date; appt: any }>();
        const hasFutureMap = new Map<string, boolean>();
        const now = Date.now();

        const { rows, failed } = await this.readAppointments(participantProductIds as string[]);
        if (failed.length) this.stuckAppointmentsError = 'Last appointment data is unavailable right now.';
        for (const [ppId, list] of rows) {
            for (const a of list) {
                if (a['cancelled'] === true) continue;
                const start = this.toDateOrNull(a['starttime']) || this.toDateOrNull(a['appointmentstart']);
                if (!start) continue;
                if (start.getTime() > now) {
                    hasFutureMap.set(ppId, true);
                } else {
                    const kept = lastAttendedMap.get(ppId);
                    if (!kept || start.getTime() > kept.end.getTime()) lastAttendedMap.set(ppId, { end: start, appt: a });
                }
            }
        }

        // A newer refresh started while we were awaiting — its results win.
        const isStaleRequest = requestId !== this.uniqueTicketId;
        if (isStaleRequest) return;

        for (const item of stuckItems) {
            const last = lastAttendedMap.get(item.participantproductid) || null;
            // No booked appointment yet → count from when delivery went ongoing.
            const lastActivity = last?.end || this.toDateOrNull(item.ongoingdate);
            item.recentappointmentdate = last?.end || null;
            item.actualstuckdays = lastActivity ? this.daysSinceTs(lastActivity) : null;
            item.stuckdays = item.actualstuckdays;
            item.stuckdaysbasis = last ? 'appointment' : 'status';
            item.hasfutureappointment = hasFutureMap.get(item.participantproductid) === true;
            this.stuckFacts.set(item.participantproductid, {
                days: item.actualstuckdays, hasFuture: item.hasfutureappointment,
                basis: item.stuckdaysbasis, lastDate: last?.end || null,
            });
            if (last) {
                const appt = last.appt;
                item.date = appt['starttime'] ?? last.end;
                item.appointment = this.resolveAppointmentType(appt) || 'Appointment';
                item.appointmentstatus = appt['attended'] === true ? 'Attended' : 'Not attended';
                // Wired but usually inert: the coach is most likely in the appointment's `hosts`
                // array rather than a flat `assignedto` field (Joshua's note, 0bb85765).
                item.assignedto = appt['assignedto'] || item.assignedto || 'Unassigned';
            }
        }

        // Stuck = more than STUCK_DAYS (7) since the last booked appointment AND nothing booked ahead; longest first.
        this.stuckCasesCache = stuckItems
            .filter(item => item.actualstuckdays !== null && item.actualstuckdays > this.STUCK_DAYS && !item.hasfutureappointment)
            .sort((x, y) => (y.actualstuckdays ?? 0) - (x.actualstuckdays ?? 0));
        this.originalData['stuckCases'].data = this.stuckCasesCache;
        this.originalData['stuckCases'].count = this.stuckCasesCache.length;

        this.populateActionableCohorts(this.currentSelectedLabels);
        this.cdr.detectChanges();
    }

    private async loadEisRoles(): Promise<void> {
        const alreadyLoaded = Object.keys(this.eisRoleTypeMap).length > 0;
        if (alreadyLoaded) return;

        const snap = await runInInjectionContext(this.injector, () =>
            getDocs(collection(this.firestore, 'eisroles'))
        );
        for (const roleDoc of snap.docs) {
            const roleName = (roleDoc.data()['role'] || '').toLowerCase();
            if (roleName.includes('implementation')) this.eisRoleTypeMap[roleDoc.id] = 'implementation';
            else if (roleName.includes('diagnostics')) this.eisRoleTypeMap[roleDoc.id] = 'diagnostics';
        }
    }

    async loadWeeklyReport() {
        if (!this.weeklyReportCardId) return;
        this.weeklyReportLoading = true;
        try {
            await this.loadEisRoles();

            const productIds = new Set(this.getCardProductIds(this.weeklyReportCardId));
            const participantProducts = this.allMatchedProductsRaw.filter(item =>
                productIds.has(item?.productref?.id) && item?.statusdate?.initiated
            );
            const docIds = participantProducts.map(item => item.docid);
            // v3: reuse appointments the dashboard already loaded; fetch only the rest, and keep them for next time.
            const missing = docIds.filter(id => id && !this.v3ApptDone.has(id));
            if (missing.length) {
                const fetched = await this.fetchAppointments(missing);
                for (const id of missing) {
                    this.v3Appts.set(id, fetched.get(id) || []);
                    this.v3ApptDone.add(id);
                    this.v3ApptRequested.add(id);
                }
                this.v3ApptVersion++;
                this.v3RefreshLists();
            }
            const appointmentsByProduct = new Map<string, any[]>(docIds.map(id => [id, this.v3Appts.get(id) || []] as [string, any[]]));

            this.weeklyReportParticipants = participantProducts.map(item => this.weeklyParticipants(item, appointmentsByProduct));
            this.applyWeeklyFilters();
        } finally {
            this.weeklyReportLoading = false;
        }
    }

    private chunksOf<T>(list: T[], size = 30): T[][] {
        const out: T[][] = [];
        for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
        return out;
    }

    /** Enrolments whose appointments are being read, or were read in the last 30 s. */
    private apptReads = new Map<string, Promise<any[]>>();

    /**
     * Appointments (cancelled ones included) of these enrolments, all batches at once. Stuck Cases and the v3 figures
     * ask for the same people at the same moment when the dashboard opens: the second one shares the first one's read.
     * A failed batch costs only its own people, who are listed in `failed`.
     */
    private async readAppointments(ids: string[]): Promise<{ rows: Map<string, any[]>; failed: string[] }> {
        for (const chunk of this.chunksOf(ids.filter(id => !this.apptReads.has(id)))) {
            const read = lightAppointments(this.firestore, chunk).catch(() =>
                runInInjectionContext(this.injector, () => getDocs(query(
                    collection(this.firestore, 'appointments'), where('participantproductid', 'in', chunk)
                ))).then(snap => snap.docs.map(d => ({ ...d.data(), id: d.id })))
            ).then((list: any[]) => {
                const byId = new Map<string, any[]>(chunk.map(id => [id, []]));
                for (const a of list) byId.get(a['participantproductid'])?.push(a);
                return byId;
            });
            const forget = () => chunk.forEach(id => this.apptReads.delete(id));
            read.then(() => setTimeout(forget, 30000), forget);
            for (const id of chunk) {
                const own = read.then(byId => byId.get(id) || []);
                own.catch(() => { });
                this.apptReads.set(id, own);
            }
        }
        const rows = new Map<string, any[]>();
        const failed: string[] = [];
        await Promise.all(ids.map(async id => {
            // Copies: callers add their own fields to a row.
            try { rows.set(id, (await this.apptReads.get(id)!).map(a => ({ ...a }))); }
            catch (err) {
                if (!failed.length) console.error('Appointment lookup failed', err);
                failed.push(id);
            }
        }));
        return { rows, failed };
    }

    private async fetchAppointments(docIds: string[]): Promise<Map<string, any[]>> {
        const requests = [];
        for (let i = 0; i < docIds.length; i += 30) {
            const chunk = docIds.slice(i, i + 30);
            requests.push(runInInjectionContext(this.injector, () =>
                getDocs(query(
                    collection(this.firestore, 'appointments'),
                    // Cancelled appointments included (operator 2026-11-19) — shown with status Cancelled.
                    where('participantproductid', 'in', chunk)
                ))
            ));
        }
        const snaps = await Promise.all(requests);
        const appointments = snaps.flatMap(snap => snap.docs.map(d => ({ ...d.data(), id: d.id })));

        const appointmentsByProduct = new Map<string, any[]>();
        for (const appointment of appointments) {
            const productDocId = appointment['participantproductid'];
            if (!appointmentsByProduct.has(productDocId)) appointmentsByProduct.set(productDocId, []);
            appointmentsByProduct.get(productDocId).push(appointment);
        }
        return appointmentsByProduct;
    }

    private weeklyParticipants(item: any, appointmentsByProduct: Map<string, any[]>) {
        const appointments = (appointmentsByProduct.get(item.docid) || [])
            .filter(a => a['starttime']?.toMillis)
            .sort((a, b) => a['starttime'].toMillis() - b['starttime'].toMillis());

        return {
            name: this.mapMetaData[item.profileid]?.['name'] || item.profileid,
            // Specialists from kept (non-cancelled) appointments only.
            diagnosticsSpecialist: this.getSpecialistNames(appointments.filter(a => a['cancelled'] !== true), 'diagnostics'),
            implementationSpecialist: this.getSpecialistNames(appointments.filter(a => a['cancelled'] !== true), 'implementation'),
            initiatedDate: this.getDateFromFieldPublic(item.statusdate.initiated),
            initiatedLabel: this.formatDate(item.statusdate.initiated),
            appointments: appointments.map(a => this.buildWeeklyAppointment(a, this.getDateFromFieldPublic(item.statusdate.initiated))),
        };
    }

    private buildWeeklyAppointment(appointment: any, initiated: Date | null) {
        let statusKey = 'booked';
        if (appointment['cancelled'] === true) statusKey = 'cancelled';
        else if (appointment['attended']) statusKey = 'completed';

        // Ongoing Days (operator 2026-11-23): calendar days from the Initiation Date to the appointment date.
        const start: Date = appointment['starttime'].toDate();
        const dayOnly = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
        const ongoingDays = initiated ? Math.round((dayOnly(start) - dayOnly(initiated)) / 86400000) : '-';

        // v3: the specialist and role of THIS session (implementation first, else diagnostics).
        const implIds = this.v3HostIds(appointment, 'implementation');
        const diagIds = this.v3HostIds(appointment, 'diagnostics');
        const hostIds = implIds.length ? implIds : (diagIds.length ? diagIds : this.v3HostIds(appointment, 'any'));
        const apptRole = implIds.length ? 'Implementation' : (diagIds.length ? 'Diagnostics' : '');

        return {
            start,
            appointmentDate: this.formatDateTime(appointment['starttime']),
            ongoingDays,
            stage: this.resolveAppointmentType(appointment) || '-',
            statusKey,
            status: this.weeklyStatusLabels[statusKey],
            apptSpecialist: [...new Set(hostIds)].map(id => this.v3PersonName(id)).join(', '),
            apptRole,
        };
    }

    applyWeeklyFilters() {
        const appointmentFiltersOn = this.isRangeSet(this.weeklyAppointmentRange) || this.weeklyStatusFilter !== 'all';
        const rows: any[] = [];
        let sno = 0;

        for (const participant of this.weeklyReportParticipants) {
            const initiatedMatches = this.isWithinRange(participant.initiatedDate, this.weeklyInitiatedRange);
            if (!initiatedMatches) continue;

            const appointments = participant.appointments.filter((a: any) => {
                const inRange = this.isWithinRange(a.start, this.weeklyAppointmentRange);
                const statusMatches = this.weeklyStatusFilter === 'all' || this.weeklyStatusFilter === a.statusKey;
                return inRange && statusMatches;
            });
            const noMatchingAppointments = appointmentFiltersOn && appointments.length === 0;
            if (noMatchingAppointments) continue;

            sno++;
            rows.push(...this.toTableRows(participant, appointments, sno));
        }
        this.weeklyReportRows = rows;
    }

    clearWeeklyFilters() {
        this.weeklyInitiatedRange.reset();
        this.weeklyAppointmentRange.reset();
        this.weeklyStatusFilter = 'all';
        this.applyWeeklyFilters();
    }

    exportWeeklyReport() {
        const rows = this.weeklyReportRows.map(row => ({
            'S.No': row.sno,
            'Participant Name': row.name,
            'Diagnostics Specialist': row.diagnosticsSpecialist,
            'Implementation Specialist': row.implementationSpecialist,
            'Initiation Date': row.initiatedLabel,
            'Appointment Date & Time': row.appointmentDate,
            'Ongoing Days': row.ongoingDays,
            'Stage': row.stage,
            'Status': row.status,
        }));
        this.downloadExcel(rows, `${this.getCardName(this.weeklyReportCardId)}_Weekly_Report`);
    }

    // helper functions
    private toTableRows(participant: any, appointments: any[], sno: number): any[] {
        if (appointments.length === 0) {
            return [{ ...participant, sno, isFirst: true, appointmentDate: '-', ongoingDays: '-', stage: '-', status: '-' }];
        }
        return appointments.map((appointment, index) => ({
            ...participant, ...appointment, sno, isFirst: index === 0
        }));
    }

    private isRangeSet(range: FormGroup): boolean {
        const { start, end } = range.value;
        return !!start && !!end;
    }

    private isWithinRange(date: Date | null, range: FormGroup): boolean {
        if (!this.isRangeSet(range)) return true;
        if (!date) return false;

        const { start, end } = range.value;
        const endOfDay = new Date(end);
        endOfDay.setHours(23, 59, 59, 999);
        return date >= start && date <= endOfDay;
    }

    private getSpecialistNames(appointments: any[], type: 'diagnostics' | 'implementation'): string {
        const names = new Set<string>();

        for (const appointment of appointments) {
            const roles = Object.entries<any[]>(appointment['hostRole'] || {});
            const hostIdsOf = (roleType: string) => roles
                .filter(([rolePath]) => this.eisRoleTypeMap[rolePath.split('/').pop()] === roleType)
                .flatMap(([, hosts]) => hosts.map(host => host.id));

            const implementationIds = hostIdsOf('implementation');
            const hostIds = type === 'implementation' ? implementationIds : hostIdsOf('diagnostics').filter(id => !implementationIds.includes(id));

            hostIds.forEach(id => names.add(this.mapprofile[id] || id));
        }

        return Array.from(names).join(', ') || '-';
    }

    openParticipant(profileId: string) {
        this.router.navigate(['/profilesummary', profileId]);
    }

    // ===== Participant submissions (operator 2026-12-03): click a Stages card → that enrolment's forms + VideoAsks =====
    submissionsOpen = false;
    submissionsLoading = false;
    submissions: {
        name: string; product: string; status: string; enrolment: string;
        forms: any[];
        videos: { title: string; when: Date | null; url: string | null; notUploaded: boolean; processing: boolean;
            questionType: string; questionUrl: string | null; videoaskId: string }[];
    } | null = null;
    /** arenavideoask template per id (title, questiontype, questionurl) — cached for the session. */
    private vaTemplateCache = new Map<string, any>();
    /** The VideoAsk open in the viewer (question next to the recorded answer). */
    videoAskView: any = null;

    async openSubmissions(card: any): Promise<void> {
        // Cards in form / appointment columns carry the merged item's docid; the enrolment is kept separately.
        const enrolment: string = card?.enrolmentid || card?.participantproductid || card?.docid;
        if (!enrolment) return;
        const rec = (this.allMatchedProductsRaw || []).find((r: any) => r?.docid === enrolment)
            || (this.everyProductRecordRaw || []).find((r: any) => r?.docid === enrolment);
        const profileId = card?.profileid || card?.clientid || rec?.profileid || this.getStageModalProfileId(card);
        const productId = rec?.productref?.id;
        const ms = (v: any) => this.toDateOrNull(v)?.getTime() ?? 0;
        const forms = (this.loadedForms || [])
            .filter((f: any) => f?.participantproductid === enrolment)
            .map((f: any) => ({ ...f, profileid: f?.profileid || profileId }))
            .sort((a: any, b: any) => ms(a?.date) - ms(b?.date));
        this.submissions = {
            name: this.mapMetaData?.[profileId]?.['name'] || profileId || 'Participant',
            product: (productId && (this.mapProductName?.[productId] || this.mapProduct?.[productId])) || this.selectedProductLabel,
            status: (rec?.status || 'no status').toString(),
            enrolment,
            forms,
            videos: [],
        };
        this.submissionsOpen = true;
        this.submissionsLoading = true;
        this.cdr.detectChanges();
        if (!this.formsRequested.has(enrolment)) {
            // Completed / not-started enrolments are not in the live forms feed: read theirs now.
            try {
                const own = await runInInjectionContext(this.injector, () => getDocs(query(
                    collection(this.firestoreForms, 'formsByClient'), where('participantproductid', '==', enrolment))));
                if (this.submissions?.enrolment === enrolment) {
                    this.submissions.forms = own.docs
                        .map(d => { const f: any = this.asStageForm({ ...d.data(), id: d.id }); return { ...f, profileid: f.profileid || profileId }; })
                        .sort((a: any, b: any) => ms(a?.date) - ms(b?.date));
                }
            } catch (err) {
                console.error('Participant forms load failed:', err);
            }
        }
        try {
            const snap = await runInInjectionContext(this.injector, () => getDocs(query(
                collection(this.firestore, 'participantvideoask'),
                where('participantproductid', '==', enrolment))));
            const rows: any[] = snap.docs.map(d => ({ id: d.id, ...(d.data() as any) }));
            // Title per VideoAsk: known CTD titles first, else the arenavideoask doc. A placeholder (recorded in the
            // app, never uploaded) has no videoaskid — find its VideoAsk through the deliverable it points at.
            const templateOf = async (id: string) => {
                if (!this.vaTemplateCache.has(id)) {
                    const v = await runInInjectionContext(this.injector, () => getDoc(doc(this.firestore, 'arenavideoask', id)));
                    this.vaTemplateCache.set(id, (v.data() as any) || {});
                }
                return this.vaTemplateCache.get(id);
            };
            const videos = await Promise.all(rows.map(async r => {
                let vaId: string = r['videoaskid'] || '';
                if (!vaId && r['deliverableid']) {
                    const dl = await runInInjectionContext(this.injector, () => getDoc(doc(this.firestore, 'deliverables', r['deliverableid'])));
                    const path = ((dl.data() as any)?.['deliveryref']?.path || '').toString();
                    if (path.startsWith('arenavideoask/')) vaId = path.split('/')[1];
                }
                const url = r['videoaskid'] ? videoAskHlsUrl(r) : null;
                const tpl = vaId ? await templateOf(vaId).catch(() => ({})) : {};
                return {
                    title: (tpl?.['title'] || 'VideoAsk').toString(),
                    questionType: (tpl?.['questiontype'] || '').toString(),
                    questionUrl: tpl?.['questionurl'] || null,
                    videoaskId: vaId,
                    when: this.toDateOrNull(r['uploaded']) || this.toDateOrNull(r['created']),
                    url,
                    notUploaded: !r['videoaskid'],
                    processing: !!r['videoaskid'] && !url,
                };
            }));
            if (this.submissions?.enrolment === enrolment) {
                this.submissions.videos = videos.sort((a, b) => a.title.localeCompare(b.title));
            }
        } catch (err) {
            console.error('Participant VideoAsks load failed:', err);
        }
        this.submissionsLoading = false;
        this.cdr.detectChanges();
    }

    /** Opens a submitted form in the shared form viewer, which looks the name up in mapProfile (empty here). */
    viewSubmissionForm(form: any): void {
        this.formOverlay.mapProfile = { ...(this.mapProfile || {}), ...(this.mapprofile || {}) };
        this.formOverlay.mapProfileNew = this.mapProfileNew;
        this.formOverlay.mapQueue = this.mapQueue;
        this.formOverlay.mapWorkshop = this.mapWorkshop;
        this.formOverlay.mapWorkshopNew = this.mapWorkshopNew;
        this.formOverlay.viewFormOverlay(form);
    }

    /** Same format as formatDateTime (used for the forms), for a plain Date. */
    formatWhen(d: Date): string {
        return this.formatDateTime({ toDate: () => d });
    }

    closeSubmissions(): void {
        this.submissionsOpen = false;
        this.submissions = null;
        this.videoAskView = null;
    }

    openVideoAskView(v: any): void {
        this.videoAskView = { ...v, participant: this.submissions?.name || '' };
    }

    closeVideoAskView(): void {
        this.videoAskView = null;
    }

    openFormOverlay(row: any) {
        this.formOverlay.mapProfile = this.mapProfile;
        this.formOverlay.mapProfileNew = this.mapProfileNew;
        this.formOverlay.mapQueue = this.mapQueue;
        this.formOverlay.mapWorkshop = this.mapWorkshop;
        this.formOverlay.mapWorkshopNew = this.mapWorkshopNew;
        this.formOverlay.viewFormOverlay(row);
    }

    // ─────────────────────────── "Why not here?" (operator 2026-11-19) ───────────────────────────
    // Membership (✓ / ✗) is read from the SAME lists the dashboard counts (grouped*, funnelData, the
    // Needs-attention cohorts), so the dialog cannot disagree with the screen. The reason text re-checks the
    // rule each list applies — keep it in step with applyDateFilter, populateActionableCohorts,
    // getRecentAppointmentDetails and isReadyToStart.
    whyOpen = false;
    whyQuery = '';
    // Multi-select filters (operator 2026-11-19): an empty selection means "all".
    whySection: string[] = [];   // section keys
    whyProduct: string[] = [];   // product ids
    whyStatus: string[] = [];    // product statuses (e.g. "ongoing", "no status")
    whyProfileId: string | null = null;
    whyMatchList: { id: string; name: string; status: string }[] = [];
    whyResults: { pid: string; product: string; card: string; status: string; summary: string; inNow: string[];
        rows: { key: string; label: string; isIn: boolean; reason: string }[] }[] = [];
    readonly whySections = [
        // Same sections as the v3 screen (operator 2026-12-22): the old Init / Started funnel columns are gone, and
        // Pre-process, D&I, Snooze mode, No status and Care Queue are new.
        { key: 'overall', label: 'Product pipeline · Total' },
        { key: 'eligible', label: 'Product pipeline · Eligible' },
        { key: 'notEligible', label: 'Product pipeline · Not eligible' },
        { key: 'parallel', label: 'Product pipeline · Ongoing · Parallel product' },
        { key: 'purchased', label: 'Product pipeline · Purchased' },
        { key: 'bonus', label: 'Product pipeline · Bonus' },
        { key: 'addons', label: 'Product pipeline · Add-on' },
        { key: 'yetToStart', label: 'Product pipeline · Yet to start' },
        { key: 'preProcess', label: 'Product pipeline · Pre-process' },
        { key: 'dni', label: 'Product pipeline · D&I' },
        { key: 'snooze', label: 'Product pipeline · Snooze mode' },
        { key: 'delivered', label: 'Product pipeline · Completed / Delivered' },
        { key: 'awaiting', label: 'Funnel · Yet to start' },
        { key: 'ready', label: 'Funnel · Ready to start' },
        { key: 'ongoing', label: 'Funnel · In delivery' },
        { key: 'stuck', label: 'Needs attention · Stuck' },
        { key: 'idle', label: 'Needs attention · Not consuming' },
        { key: 'noStatus', label: 'Needs attention · No status' },
        { key: 'care', label: 'Needs attention · Care Queue' },
    ];

    openWhyDialog() {
        this.whyOpen = true;
        this.whyQuery = '';
        this.whyProfileId = null;
        this.whyMatchList = [];
        this.whyResults = [];
    }

    closeWhyDialog() {
        this.whyOpen = false;
    }

    onWhyQuery() {
        this.whyProfileId = null;
        this.whyResults = [];
        // Names are stored with stray double spaces ("Karan  Sawhney") — collapse them on both sides.
        const squash = (v: string) => v.toLowerCase().replace(/\s+/g, ' ').trim();
        const q = squash(this.whyQuery);
        const out: { id: string; name: string; status: string }[] = [];
        if (q.length >= 2) {
            for (const [id, meta] of Object.entries<any>(this.mapMetaData)) {
                const name = (meta?.['name'] || '').toString();
                if (!squash(name).includes(q)) continue;
                out.push({ id, name, status: (meta?.['customerstatus'] || 'no status').toString() });
                if (out.length >= 10) break;
            }
        }
        this.whyMatchList = out;
    }

    pickWhy(match: { id: string; name: string }) {
        this.whyProfileId = match.id;
        this.whyQuery = match.name;
        this.whyMatchList = [];
        this.whyProduct = [];
        this.whyStatus = [];
        this.runWhy();
    }

    get whyFilteredResults() {
        return this.whyResults.filter(r =>
            (!this.whyProduct.length || this.whyProduct.includes(r.pid)) &&
            (!this.whyStatus.length || this.whyStatus.includes(r.status)));
    }

    /** Status filter options: the statuses this participant's products actually have. */
    get whyStatusOptions(): string[] {
        return Array.from(new Set(this.whyResults.map(r => r.status)));
    }

    /** Panel header badge: one section chosen → ✓ In / ✗ Not in; several → "In k of n selected"; none → all sections. */
    whyHeaderBadge(result: { rows: any[]; inNow: string[] }): { text: string; isIn: boolean } {
        const rows = this.whyRowsFor(result);
        const inCount = rows.filter(r => r.isIn).length;
        if (this.whySection.length === 1) {
            return { text: inCount ? '✓ In' : '✗ Not in', isIn: inCount > 0 };
        }
        const of = this.whySection.length ? `${rows.length} selected` : `${rows.length} sections`;
        return { text: `In ${inCount} of ${of}`, isIn: inCount > 0 };
    }

    /** Short trigger text for a multi-select: "All", the single label, or "<first> +N". */
    whyTriggerText(selected: string[], labelOf: (v: string) => string, all: string): string {
        if (!selected.length) return all;
        const first = labelOf(selected[0]);
        return selected.length === 1 ? first : `${first} +${selected.length - 1}`;
    }

    whySectionLabel = (key: string) => this.whySections.find(x => x.key === key)?.label || key;
    whyProductLabel = (pid: string) => this.whyResults.find(r => r.pid === pid)?.product || pid;
    whyStatusLabel = (st: string) => st.replace(/\b\w/g, c => c.toUpperCase());

    runWhy() {
        const id = this.whyProfileId;
        if (!id) { this.whyResults = []; return; }
        const meta = this.mapMetaData[id] || {};
        const productIds = Array.from(new Set(
            this.everyProductRecordRaw
                .filter(r => r?.profileid === id)
                .map(r => r?.productref?.id)
                .filter((pid: string) => !!pid && !!this.cardLabelForProductId(pid))
        )) as string[];
        this.whyResults = productIds.map(pid => this.explainWhy(id, pid, meta));
    }

    whyRowsFor(result: { rows: any[] }) {
        return !this.whySection.length ? result.rows : result.rows.filter(r => this.whySection.includes(r.key));
    }

    private whyPeriodLabel(): string {
        if (!this.dateRangeStart) return 'All time';
        const f = (d: Date | null) => d ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '…';
        return `the selected period (${f(this.dateRangeStart)} – ${f(this.dateRangeEnd)})`;
    }

    private explainWhy(id: string, pid: string, meta: any) {
        const product = this.mapProductName?.[pid] || this.mapProduct?.[pid] || pid;
        const card = this.cardLabelForProductId(pid) || '';
        const st = (r: any) => (r?.status || '').toString().toLowerCase().trim();
        const mine = (r: any) => r?.profileid === id && r?.productref?.id === pid;
        const has = (list: any[] | undefined) => (list || []).some(mine);
        const fmt = (ts: any) => {
            const d = this.toDateOrNull(ts);
            return d ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'no date';
        };

        const every = this.everyProductRecordRaw.filter(mine);
        const loaded = this.allMatchedProductsRaw.filter(mine);
        const latest = loaded.find(r => this.latestRecordKeys.has(r?.id || r?.docid)) || null;
        const s = st(latest);
        const cust = (meta['customerstatus'] || '').toString().toLowerCase().trim();
        const mode = (meta['participantmode'] || '').toString().toLowerCase().trim();
        const paid = parseInt(meta['pp_totalpaid'] ?? '0') || 0;
        const value = parseInt(meta['pp_totalpurchasevalue'] ?? '0') || 0;
        const balance = value - paid;
        const minPay = parseInt(latest?.['minimumpayment']) || 0;
        const modeOk = !this.excludedModes.has(mode);
        const payOk = balance <= 0 || paid >= minPay;
        const eligible = modeOk && payOk;
        const period = this.whyPeriodLabel();
        const filterHidden = !this.itemPassesProductFilter({ productref: { id: pid } });
        const statusTxt = s ? `"${s}"` : 'no status';
        const statuses = Array.from(new Set(every.map(r => st(r) || 'no status'))).map(x => `"${x}"`).join(', ');

        // Why nothing of this product is loaded at all (applies to every section except Delivered).
        let gate = '';
        if (filterHidden) {
            gate = `The Products filter at the top hides ${card}.`;
        } else if (!loaded.length) {
            gate = !['active', 'non active'].includes(cust)
                ? `Customer status is "${meta['customerstatus'] || 'not set'}" — only Active / Non active customers are loaded here.`
                : `Every record of this product is ${statuses} — cancelled and shifted records are never loaded.`;
        }
        const latestNote = loaded.length > 1 ? ` (latest of ${loaded.length} cycles — older cycles don't count here)` : '';
        const modeTxt = `Participant mode is "${meta['participantmode']}" — Installation Event / Event / Integration are excluded.`;
        const payTxt = `Paid ₹${paid.toLocaleString('en-IN')} against a ₹${minPay.toLocaleString('en-IN')} minimum while ₹${balance.toLocaleString('en-IN')} is still owed.`;
        // The rule passes but the list hasn't got them: the dashboard is still loading (or just refreshed).
        const PASS = 'The rule passes, but the list doesn\'t have them yet — the dashboard may still be loading. Reopen in a moment.';
        const notStarted = () => gate || (s ? `Latest record is ${statusTxt}${latestNote} — only products with no status are counted here.` : PASS);
        const eligibility = () => !modeOk ? modeTxt : !payOk ? payTxt : PASS;

        // Overview pool (Overall / Eligible / Not Eligible / Purchased / Bonus / Add-on), operator 2026-11-25: any
        // cycle with no status counts, even while another cycle is ongoing; Eligible also needs no ongoing parallel.
        const ns = loaded.find(r => !st(r) && this.latestRecordKeys.has(r?.id || r?.docid)) || loaded.find(r => !st(r)) || null;
        const parallel = this.ongoingParallelFor(id, pid);
        const parallelTxt = `Ongoing parallel product: ${parallel} — excluded from Eligible and Yet to Start.`;
        const ovMinPay = parseInt(ns?.['minimumpayment']) || 0;
        const ovPayOk = balance <= 0 || paid >= ovMinPay;
        const finBlocked = this.isFinanceLockedOrDefaulted(id);
        const finTxt = `Financial status is "${meta['financialstatus']}" — Locked / Defaulted participants are Not Eligible.`;
        const ovEligible = modeOk && ovPayOk && !parallel && !finBlocked;
        const ovPayTxt = `Paid ₹${paid.toLocaleString('en-IN')} against a ₹${ovMinPay.toLocaleString('en-IN')} minimum while ₹${balance.toLocaleString('en-IN')} is still owed.`;
        const ovNotStarted = () => gate || (ns ? PASS : `No cycle of this product is still to start (records: ${statuses}) — only products with a cycle that has no status are counted here.`);
        const ovEligibility = () => !modeOk ? modeTxt : !ovPayOk ? ovPayTxt : finBlocked ? finTxt : parallel ? parallelTxt : PASS;

        const readiness = () => {
            if (gate || s) return notStarted();
            if (!eligible) return eligibility();
            const fails: string[] = [];
            if (cust !== 'active') fails.push(`customer status is "${meta['customerstatus'] || 'not set'}" (needs Active)`);
            const fin = (meta['financialstatus'] || '').toString().toLowerCase().trim();
            if (!['regular', 'fully paid'].includes(fin)) fails.push(`finance status is "${meta['financialstatus'] || 'not set'}" (needs Regular or Fully paid)`);
            const parallel = this.getParallelProduct(id, pid);
            if (parallel) fails.push(`has another active product: ${parallel}`);
            return fails.length ? `Not ready — ${fails.join('; ')}.` : PASS;
        };

        const pkg = ns?.packageref?.id;
        const pkgKind = pkg && this.bonusPackageLookup[pkg] ? 'Bonus' : pkg && this.addonsPackageLookup[pkg] ? 'Add-on' : 'Purchased';
        const pkgReason = (want: string) => (gate || !ns) ? ovNotStarted() : !ovEligible ? ovEligibility()
            : pkgKind === want ? PASS
            : `Package is ${pkgKind === 'Purchased' ? 'a regular one' : `"${pkgKind}"`} — counted in ${pkgKind}, not ${want}.`;

        const funnel: any = this.funnelData?.[pid] || {};
        const deliveredReason = () => {
            if (filterHidden) return gate;
            const done = this.completedRecordsRaw.filter(mine);
            if (!done.length) return `No completed cycle of this product — its records are ${statuses || 'none'}.`;
            const inPeriod = done.some(r => {
                const d = this.getDateFromFieldPublic(r?.statusdate?.['completed']);
                return d ? this.isDateInRange(d) : !this.dateRangeStart;
            });
            if (inPeriod) return PASS;
            if (done.every(r => !this.getDateFromFieldPublic(r?.statusdate?.['completed'])))
                return 'Completed, but no completion date is recorded — counted only under All time.';
            return `Completed on ${done.map(r => fmt(r?.statusdate?.['completed'])).join(', ')} — outside ${period}.`;
        };

        const noStatusLoaded = loaded.filter(r => !st(r));
        const awaitingIn = (this.originalData?.['awaitingInitiation']?.data || []).some((r: any) => r?.profileid === id)
            && noStatusLoaded.length > 0 && modeOk && !parallel && !filterHidden;
        const awaitingReason = () => gate
            || (!noStatusLoaded.length ? `No record of this product is without a status (records: ${statuses}).` : !modeOk ? modeTxt : parallel ? parallelTxt : PASS);

        const ongoingLoaded = loaded.filter(r => st(r) === 'ongoing');
        const stuckIn = !filterHidden && this.stuckCasesCache.some((r: any) => ongoingLoaded.some(o => o?.docid === r?.participantproductid));
        const stuckReason = () => {
            if (gate) return gate;
            if (!ongoingLoaded.length) return `No "ongoing" record (latest is ${statusTxt}) — Stuck only checks products in delivery.`;
            const priority = ongoingLoaded.filter(r => (r?.mode || '').toString().toLowerCase().trim() === 'priority mode');
            if (!priority.length) return `Product mode is "${ongoingLoaded[0]?.mode || 'not set'}" — Stuck only checks Priority Mode.`;
            const f = this.stuckFacts.get(priority[0]?.docid);
            if (!f) return 'Appointment check has not finished yet — reopen in a moment.';
            if (f.hasFuture) return 'Has an appointment booked ahead.';
            if ((f.days ?? 0) > this.STUCK_DAYS) return PASS;
            const since = f.lastDate ? `the last booked appointment (${fmt(f.lastDate)})` : 'delivery went ongoing (no booked appointment yet)';
            return `Only ${f.days ?? 0} day${f.days === 1 ? '' : 's'} since ${since} — Stuck needs more than ${this.STUCK_DAYS}.`;
        };

        const initiatedLoaded = loaded.filter(r => st(r) === 'initiated');
        const idleIn = !filterHidden
            && (this.originalData?.['currentJourneyInitiated']?.data || []).some((r: any) => r?.profileid === id)
            && initiatedLoaded.some(r => (this.daysSinceTs(r?.statusdate?.['initiated']) ?? -1) >= this.IDLE_DAYS);
        const idleReason = () => {
            if (gate) return gate;
            if (!initiatedLoaded.length) return `No "initiated" record (latest is ${statusTxt}).`;
            const d = this.daysSinceTs(initiatedLoaded[0]?.statusdate?.['initiated']);
            if (d !== null && d >= this.IDLE_DAYS) return PASS;
            return d === null ? 'Initiated with no initiated date recorded.' : `Initiated ${d} day${d === 1 ? '' : 's'} ago — needs ${this.IDLE_DAYS} or more.`;
        };

        const readyIn = has(funnel.awaiting)
            && (this.originalData?.['readyForInitiation']?.data || []).some((r: any) => r?.profileid === id);

        // ----- v3 delivery phases: Snooze mode → D&I → Pre-process → Initiated (first match wins) -----
        const PHASE = this.V3_PHASE_LABEL;
        const active = (r: any) => ['initiated', 'started', 'ongoing'].includes(st(r));
        const phaseRec = [...(funnel.initiatedNow || []), ...(funnel.ongoing || [])].find(mine) || loaded.find(active) || null;
        const phaseIn = (p: V3Phase) => !filterHidden && this.v3PhaseOf(funnel, p).some(mine);
        const apptWhen = (a: any) => fmt(a?.['starttime'] || a?.['created']);
        const phaseReason = (want: V3Phase) => {
            if (gate) return gate;
            const r = phaseRec;
            if (!r) return `Latest record is ${statusTxt}${latestNote} — ${PHASE[want]} needs "initiated", "started" or "ongoing".`;
            const got = this.v3Phase(r);
            if (got === want) return PASS;
            if (want === 'snooze') return `Product mode is "${r?.mode || 'not set'}" — Snooze mode needs Snooze Mode.`;
            if (got === 'snooze') return `Product mode is Snooze Mode — counted in Snooze mode, which is checked first.`;
            const ppid = this.v3Ppid(r);
            if (!this.v3ApptDone.has(ppid)) return 'Sessions are still loading — reopen in a moment.';
            const appts = this.v3Appts.get(ppid) || [];
            const live = appts.filter(a => a['cancelled'] !== true);
            if (want === 'dni') {
                if (!appts.length) return 'No session booked or attended yet — D&I needs one from Diagnostics on.';
                if (!live.length) return `All ${appts.length} session${appts.length === 1 ? ' is' : 's are'} cancelled — D&I needs one that is not cancelled.`;
                const names = Array.from(new Set(live.map(a => this.v3ApptTypeName(a) || 'untyped'))).join(', ');
                return `Only welcome / onboarding calls so far (${names}) — D&I needs a session from Diagnostics on.`;
            }
            if (got === 'dni') {
                const a = live.find(x => !this.v3IsWelcome(this.v3ApptTypeName(x)));
                return `Has a session from Diagnostics on (${this.v3ApptTypeName(a) || 'untyped'}, ${apptWhen(a)}) — counted in D&I.`;
            }
            // want 'yet', got 'pre'
            return `Status is "${st(r)}" with nothing from Diagnostics on — counted in Pre-process, not Yet to start.`;
        };
        const yetIn = has(funnel.awaiting) || phaseIn('yet');
        const yetReason = () => phaseRec ? phaseReason('yet') : !gate && !s && parallel ? parallelTxt : readiness();

        // In delivery: every enrolment with status "ongoing" (not only the latest cycle).
        const ongoingReason = () => gate
            || (ongoingLoaded.length ? PASS : `No record of this product is "ongoing" (records: ${statuses}) — In delivery needs "ongoing".`);

        // No status: eligible (no status yet) but not passing the stricter Ready to start rule.
        const noStatusIn = !filterHidden && this.v3NoStatusRecords.some(mine);
        const noStatusReason = () => !gate && phaseRec ? `Status is "${st(phaseRec)}" — counted in ${this.v3PhaseLabel(phaseRec)}.`
            : (gate || !ns) ? ovNotStarted()
            : !ovEligible ? `Not eligible — ${ovEligibility()}`
            : has(funnel.awaiting) ? 'Passes the Ready to start rule — counted in Yet to start, not No status.'
            : PASS;

        // Care Queue: initiated, in delivery, or eligible and not started, with the subscription ending in the next 90 days.
        const careIn = !filterHidden && this.v3CareQueue.some(mine);
        const careReason = () => {
            if (gate) return gate;
            const pool = [...loaded.filter(active), ...(ns && ovEligible ? [ns] : [])];
            if (!pool.length) return `Not initiated, in delivery, or eligible and not started (records: ${statuses}) — Care Queue checks only those.`;
            const ends = pool.map(r => this.v3SubEnd(r)).filter((d): d is Date => !!d);
            if (!ends.length) return 'No subscription end date on the record.';
            const end = new Date(Math.max(...ends.map(d => d.getTime())));
            const today = new Date(); today.setHours(0, 0, 0, 0);
            const days = Math.ceil((end.getTime() - today.getTime()) / 86400000);
            if (days < 0) return `Subscription ended on ${fmt(end)} — Care Queue needs an end date from today on.`;
            if (days > this.V3_CARE_DAYS) return `Subscription ends on ${fmt(end)}, ${days} days away — Care Queue needs ${this.V3_CARE_DAYS} or fewer.`;
            return PASS;
        };

        const rows = ([
            ['overall', has(this.groupedAll[pid]), ovNotStarted],
            ['eligible', has(this.groupedFiltered[pid]), () => (gate || !ns) ? ovNotStarted() : ovEligibility()],
            ['notEligible', has(this.groupedNotEligible[pid]), () => (gate || !ns) ? ovNotStarted() : parallel ? `Another product is running (${parallel}) — counted in Ongoing · Parallel product.` : ovEligible ? 'Participant is eligible — counted in Eligible.' : PASS],
            ['parallel', has(this.groupedParallel[pid]), () => (gate || !ns) ? ovNotStarted() : !parallel ? 'No other product is running.' : PASS],
            ['purchased', has(this.groupedPurchased[pid]), () => pkgReason('Purchased')],
            ['bonus', has(this.groupedBonus[pid]), () => pkgReason('Bonus')],
            ['addons', has(this.groupedAddons[pid]), () => pkgReason('Add-on')],
            ['yetToStart', yetIn, yetReason],
            ['preProcess', phaseIn('pre'), () => phaseReason('pre')],
            ['dni', phaseIn('dni'), () => phaseReason('dni')],
            ['snooze', phaseIn('snooze'), () => phaseReason('snooze')],
            ['delivered', has(funnel.completed), deliveredReason],
            ['awaiting', awaitingIn, awaitingReason],
            ['ready', readyIn, readiness],
            ['ongoing', has(funnel.ongoing), ongoingReason],
            ['stuck', stuckIn, stuckReason],
            ['idle', idleIn, idleReason],
            ['noStatus', noStatusIn, noStatusReason],
            ['care', careIn, careReason],
        ] as [string, boolean, () => string][]).map(([key, isIn, why]) => ({
            key,
            label: this.whySections.find(x => x.key === key)?.label || key,
            isIn,
            reason: isIn ? 'In this section.' : why(),
        }));

        // Product status shown on the panel: the latest record the dashboard uses; when nothing of this product
        // is loaded (cancelled / shifted / discontinued), the most recent record of any status.
        const recency = (r: any) => Math.max(0, ...['initiated', 'started', 'ongoing', 'completed']
            .map(k => this.getDateFromFieldPublic(r?.statusdate?.[k])?.getTime() || 0));
        const shown = latest || [...every].sort((a, b) => recency(b) - recency(a))[0];
        const status = st(shown) || 'no status';

        const summary = [
            `Customer: ${meta['customerstatus'] || 'not set'}`,
            `Mode: ${meta['participantmode'] || 'not set'}`,
            `Latest record: ${loaded.length ? statusTxt : 'not loaded'}`,
            `${every.length} record${every.length === 1 ? '' : 's'} (${statuses || 'none'})`,
        ].join(' · ');

        return { pid, product, card, status, summary, inNow: rows.filter(r => r.isIn).map(r => r.label), rows };
    }

    // =====================================================================================
    // v3 DESIGN (delivery-dashboard-clone2 only)
    //
    // Everything below feeds the v3 layout. It reads the same data the screen already
    // loads (funnelData, grouped* pools, originalData cohorts) plus ONE extra read:
    // the `appointments` of the in-delivery / initiated / completed enrolments in scope,
    // which gives the specialist, first session, next/last session and hours used.
    // =====================================================================================

    /** Outer tab indices after the v3 tab set: Overview · Participants · Weekly Report · Specialist load. */
    readonly V3_TAB = { overview: 0, participants: 1, weekly: 2, specialists: 3 } as const;

    /** Show a tab and load what it needs (replaces mat-tab-group's selectedTabChange). */
    v3SelectTab(index: number) {
        this.outerTabIndex = index;
        if (index === this.V3_TAB.weekly) this.v3EnsureWeekly();
        if (index === this.V3_TAB.specialists) this.v3EnsureAppointments();
    }

    /** Appointments per enrolment (participantproductid), cancelled ones included. */
    private v3Appts = new Map<string, any[]>();
    private v3ApptRequested = new Set<string>();
    /** Enrolments whose appointments are fully loaded into v3Appts. */
    private v3ApptDone = new Set<string>();
    private v3ApptRunning = false;
    private v3ApptRerun = false;
    v3ApptVersion = 0;
    v3ApptLoading = false;
    v3ApptError: string | null = null;

    /** trackBy for the v3 lists, so a refresh reuses existing DOM rows instead of rebuilding them. */
    v3TrackRow = (_: number, r: any) => (r.ppid || r.key || r.name) + '|' + (r.status || '');
    v3TrackKey = (_: number, x: any) => x.key ?? x.id ?? x.label ?? x.name;
    v3TrackAppt = (i: number, a: any) => (a.name || '') + '|' + (a.start?.getTime?.() ?? i) + '|' + (a.statusKey || '');

    /** Small identity-keyed cache: recomputes when any dependency object/number changes. */
    private v3Cache = new Map<string, { deps: any[]; value: any }>();
    private v3Memo<T>(key: string, deps: any[], compute: () => T): T {
        const hit = this.v3Cache.get(key);
        if (hit && hit.deps.length === deps.length && hit.deps.every((d, i) => d === deps[i])) return hit.value;
        const value = compute();
        this.v3Cache.set(key, { deps, value });
        return value;
    }
    /** Dependencies shared by most v3 figures. */
    private get v3Deps(): any[] {
        return [this.funnelData, this.groupedAll, this.allMatchedProductsRaw, this.v3ApptVersion, this.v3SeqVersion,
            this.originalData['stuckCases'].data, this.originalData['awaitingInitiation'].data,
            this.originalData['currentJourneyInitiated'].data, this.productFilterControl?.value,
            this.showHiddenProducts, this.upConfirmedMap];
    }

    private v3Ppid(r: any): string { return r?.docid || r?.id || ''; }
    private readonly V3_ACTIVE_STATUSES = ['initiated', 'started', 'ongoing'];
    private v3StatusOf(r: any): string { return (r?.status || '').toString().toLowerCase().trim(); }
    /** Being delivered now: status "ongoing" (D&I) or "started" (Pre-process). */
    private v3IsInDelivery(r: any): boolean { return ['ongoing', 'started'].includes(this.v3StatusOf(r)); }
    /**
     * Pre-process = status "started" only. It used to be "went ongoing inside the chosen period", which put every
     * ongoing participant under Pre-process on All time. No enrolment has that status today, so it reads 0.
     */
    private v3IsPre(r: any): boolean { return this.v3Phase(r) === 'pre'; }
    /** Initiated + in delivery enrolments of one product in one phase. */
    private v3PhaseOf(f: any, phase: V3Phase): any[] {
        return [...(f?.initiatedNow || []), ...(f?.ongoing || [])].filter((r: any) => this.v3Phase(r) === phase);
    }
    private v3PreOf(f: any): any[] { return this.v3PhaseOf(f, 'pre'); }
    private v3DniOf(f: any): any[] { return this.v3PhaseOf(f, 'dni'); }
    /** Yet to start = no status yet, eligible and ready. Initiated people are Pre-process. */
    private v3YetOf(f: any): any[] { return f?.awaiting || []; }

    // ===== Delivery phases (operator 2026-12-18) ================================================================
    // For enrolments that are initiated, started or ongoing, first match wins:
    //   Snooze mode  participantsproduct.mode is Snooze Mode (the old Paused column).
    //   D&I          any activity from Diagnostics on: an appointment booked or attended, not cancelled, that is not a
    //                welcome / onboarding call. An appointment with no type also counts.
    //   Pre-process  the rest (operator 2026-12-22).
    private v3SeqPre = new Map<string, { key: string; pre: boolean }[]>();
    private v3SeqVersion = 0;
    private v3SeqLoading = false;

    private async v3LoadSequences(): Promise<void> {
        if (this.v3SeqLoading || this.v3SeqVersion) return;
        this.v3SeqLoading = true;
        try {
            const snap = await runInInjectionContext(this.injector, () => getDocs(collection(this.firestore, 'productToDeliverySequence')));
            const types = this.v3ApptTypeById();
            const out = new Map<string, { key: string; pre: boolean }[]>();
            for (const d of snap.docs) {
                const pid = d.data()['product']?.id;
                if (!pid) continue;
                const list = out.get(pid) || [];
                for (const opt of (d.data()['deliveryoptions'] || [])) {
                    const paths: string[] = (opt?.deliverysequence || []).map((x: any) => (x?.activity?.path || x?.activity || '').toString());
                    const name = (p: string) => p.startsWith('appointmenttype/') ? types.get(p.split('/')[1]) || '' : '';
                    const appts = paths.map((p, i) => ({ p, i })).filter(x => x.p.startsWith('appointmenttype/') && !this.v3IsWelcome(name(x.p)));
                    if (!appts.length) continue;   // a test option, not a delivery
                    const diag = (appts.find(x => /diagnos/i.test(name(x.p))) || appts[0]).i;
                    const pre = paths.slice(0, diag).some(p => p.startsWith('delivery forms/') || p.startsWith('arenavideoask/'));
                    list.push({ key: this.normFormName(opt?.deliverytype), pre });
                }
                out.set(pid, list);
            }
            this.v3SeqPre = out;
        } catch (err) {
            console.error('v3: delivery sequences failed to load', err);
        } finally {
            this.v3SeqLoading = false;
            this.v3SeqVersion++;
            this.v3RefreshLists();
            this.cdr.markForCheck();
        }
    }
    private v3ApptTypeById(): Map<string, string> {
        return this.v3Memo('apptTypes', [this.mappedAppointmentTypes], () =>
            new Map((this.mappedAppointmentTypes || []).map((t: any) => [t.id, (t.appointmenttype || '').toString().trim()])));
    }
    private v3ApptTypeName(a: any): string {
        const ref = a?.['appointment'];
        const id = ref?.id || (ref?.path || '').toString().split('/').pop() || '';
        return this.v3ApptTypeById().get(id) || (a?.appointmentTypeName || '').toString();
    }
    private v3IsWelcome(type: string): boolean { return /welcome|onboarding|orientation/i.test(type || ''); }
    private v3SeqHasPre(r: any): boolean {
        const list = this.v3SeqPre.get(r?.productref?.id);
        if (!list?.length) return false;
        const key = this.normFormName(r?.deliverytype);
        const num = this.eiVersionNo(key);
        return (list.find(o => o.key === key) || (num ? list.find(o => this.eiVersionNo(o.key) === num) : undefined) || list[0]).pre;
    }
    v3Phase(r: any): V3Phase | null {
        const st = this.v3StatusOf(r);
        if (!['initiated', 'started', 'ongoing'].includes(st)) return null;
        if (/snooze/i.test((r?.mode || '').toString())) return 'snooze';
        if ((this.v3Appts.get(this.v3Ppid(r)) || []).some(a => a['cancelled'] !== true && !this.v3IsWelcome(this.v3ApptTypeName(a)))) return 'dni';
        // Initiated / started / ongoing with nothing from Diagnostics on is Pre-process (operator 2026-12-22: the
        // initiated count belongs under Pre-process only, not Yet to start). 'yet' is no longer produced.
        return 'pre';
    }
    readonly V3_PHASE_LABEL: Record<V3Phase, string> = { snooze: 'Snooze mode', dni: 'D&I', pre: 'Pre-process', yet: 'Yet to start' };
    v3PhaseLabel(r: any): string { const p = this.v3Phase(r); return p ? this.V3_PHASE_LABEL[p] : ''; }

    /** First appointment booked: the earliest `created` (when the booking was made) of the enrolment's appointments. */
    private v3FirstBooked(r: any): Date | null {
        let first: Date | null = null;
        for (const a of this.v3Appts.get(this.v3Ppid(r)) || []) {
            const c = this.toDateOrNull(a?.['created']);
            if (c && (!first || c < first)) first = c;
        }
        return first;
    }
    /**
     * How fast (operator 2026-12-18). Initiate → start: product initiated → first appointment booked.
     * Start → done: first appointment booked → product completed. Spans that run backwards are left out.
     */
    private v3SpeedSpans(cardId: string, type: 'initToStart' | 'startToComplete'): { r: any; from: Date | null; to: Date | null }[] {
        const f = this.getCardFunnel(cardId);
        const recs = type === 'initToStart' ? [...(f.initiated || []), ...(f.ongoing || []), ...(f.completed || [])] : (f.completed || []);
        return recs.map((r: any) => type === 'initToStart'
            ? { r, from: this.getDateFromFieldPublic(r?.statusdate?.initiated), to: this.v3FirstBooked(r) }
            : { r, from: this.v3FirstBooked(r), to: this.getDateFromFieldPublic(r?.statusdate?.completed) })
            .filter(s => !(s.from && s.to && s.to < s.from));
    }
    /**
     * When delivery began. Booking from the Stages board sets status "ongoing" without writing statusdate.ongoing,
     * so those enrolments had no date: use their first attended session instead.
     */
    private v3OngoingDate(r: any): any {
        return r?.statusdate?.ongoing || r?.statusdate?.started || this.v3Facts(this.v3Ppid(r)).first || null;
    }
    private v3Days(a: Date | null, b: Date | null): number | null {
        if (!a || !b) return null;
        return Math.round((b.getTime() - a.getTime()) / 86400000);
    }
    private v3Avg(values: number[]): number | null {
        if (!values.length) return null;
        return Math.round((values.reduce((s, v) => s + v, 0) / values.length) * 10) / 10;
    }
    private v3SubEnd(r: any): Date | null { return this.toDateOrNull(r?.['subscriptionend']); }

    /** Every card the funnel counts (visible + hidden), as the funnel numbers do. */
    get v3AllCardIds(): string[] { return [...this.visibleCardIds, ...this.hiddenCardIds]; }

    /** Latest record per participant+product that passes the product filter. */
    private get v3LiveRecords(): any[] {
        return this.v3Memo('live', [this.allMatchedProductsRaw, this.funnelData, this.productFilterControl?.value], () =>
            (this.allMatchedProductsRaw || []).filter(r =>
                (this.latestRecordKeys.has(r?.id || r?.docid) || this.v3IsInDelivery(r)) && this.itemPassesProductFilter(r)));
    }

    // ----- appointments loader -----------------------------------------------------------

    /** Enrolments whose appointments the v3 figures need: in delivery, initiated, completed in period. */
    private v3ApptTargets(): string[] {
        const ids = new Set<string>();
        for (const r of this.v3LiveRecords) {
            const st = (r?.status || '').toString().toLowerCase().trim();
            if (st === 'ongoing' || st === 'started' || st === 'initiated') ids.add(this.v3Ppid(r));
        }
        for (const id of this.v3AllCardIds) {
            for (const r of this.getCardFunnel(id).completed) ids.add(this.v3Ppid(r));
        }
        ids.delete('');
        return [...ids];
    }

    /** Fetch appointments for any target enrolment not fetched yet. Safe to call often. */
    async v3EnsureAppointments(): Promise<void> {
        this.v3LoadSequences();
        if (this.v3ApptRunning) { this.v3ApptRerun = true; return; }
        const missing = this.v3ApptTargets().filter(id => !this.v3ApptRequested.has(id));
        if (!missing.length) return;
        this.v3ApptRunning = true;
        this.v3ApptLoading = true;
        this.v3ApptError = null;
        this.v3LoadAvailability();
        try {
            const roles = this.loadEisRoles();
            missing.forEach(id => this.v3ApptRequested.add(id));
            // Replace (not append) each enrolment's list, so a parallel Weekly Report fetch can't double it.
            const { rows, failed } = await this.readAppointments(missing);
            await roles;
            for (const [id, list] of rows) { this.v3Appts.set(id, list); this.v3ApptDone.add(id); }
            if (failed.length) {
                this.v3ApptError = 'Some appointment data could not be loaded, so specialist, session and hours figures may be incomplete.';
                failed.forEach(id => this.v3ApptRequested.delete(id));
            }
        } finally {
            this.v3ApptRunning = false;
            this.v3ApptLoading = false;
            this.v3ApptVersion++;
            this.v3RefreshLists();
            this.cdr.markForCheck();
        }
        if (this.v3ApptRerun) { this.v3ApptRerun = false; this.v3EnsureAppointments(); }
    }

    // ----- per-enrolment session facts ----------------------------------------------------

    private v3HostIds(a: any, type: 'implementation' | 'diagnostics' | 'any'): string[] {
        const idOf = (h: any) => (h?.id || (h?.path || h || '').toString().split('/').pop() || '').toString();
        const roles = Object.entries<any[]>(a?.['hostRole'] || {});
        if (type === 'any') {
            const all = roles.flatMap(([, hosts]) => (hosts || []).map(idOf));
            return all.length ? all : (a?.['hosts'] || []).map(idOf);
        }
        return roles
            .filter(([rolePath]) => this.eisRoleTypeMap[rolePath.split('/').pop() || ''] === type)
            .flatMap(([, hosts]) => (hosts || []).map(idOf));
    }
    v3PersonName(id: string): string {
        return this.mapprofile?.[id] || this.mapMetaData?.[id]?.['name'] || id;
    }
    /** Session length in hours; 1 h when the appointment has no end time. */
    private v3Hours(a: any): number {
        const s = this.toDateOrNull(a?.['starttime']);
        const e = this.toDateOrNull(a?.['endtime']);
        if (!s) return 0;
        if (!e || e <= s) return 1;
        return (e.getTime() - s.getTime()) / 3600000;
    }

    /** first attended session, last booked (past) session, next booked session, hours used, specialists. */
    v3Facts(ppid: string): { first: Date | null; last: Date | null; next: Date | null; hours: number; specialistIds: string[] } {
        const all = this.v3Memo('facts', [this.v3ApptVersion], () => new Map<string, any>());
        if (all.has(ppid)) return all.get(ppid);
        const now = Date.now();
        let first: Date | null = null, last: Date | null = null, next: Date | null = null, hours = 0;
        // Specialist = whoever is on the MOST RECENT session (booked ahead counts), not everyone who ever held one:
        // the latest session with an Implementation host, else the latest session with any host.
        let impl: { at: number; ids: string[] } | null = null, any: { at: number; ids: string[] } | null = null;
        for (const a of this.v3Appts.get(ppid) || []) {
            if (a['cancelled'] === true) continue;
            const s = this.toDateOrNull(a['starttime']);
            if (!s) continue;
            const implIds = this.v3HostIds(a, 'implementation').filter(Boolean), anyIds = this.v3HostIds(a, 'any').filter(Boolean);
            if (implIds.length && (!impl || s.getTime() > impl.at)) impl = { at: s.getTime(), ids: implIds };
            if (anyIds.length && (!any || s.getTime() > any.at)) any = { at: s.getTime(), ids: anyIds };
            if (s.getTime() > now) { if (!next || s < next) next = s; continue; }
            if (!last || s > last) last = s;
            if (a['attended']) {
                hours += this.v3Hours(a);
                if (!first || s < first) first = s;
            }
        }
        const facts = { first, last, next, hours: Math.round(hours * 10) / 10, specialistIds: [...new Set((impl || any)?.ids || [])] };
        all.set(ppid, facts);
        return facts;
    }
    v3SpecialistLabel(ppid: string): string {
        const ids = this.v3Facts(ppid).specialistIds;
        return ids.length ? ids.map(id => this.v3PersonName(id)).join(', ') : '';
    }

    // ----- funnel ---------------------------------------------------------------------------

    get v3StartedTotal(): number { return this.v3Memo('v3StartedTotal', this.v3Deps, () => this.v3StartedTotalCalc()); }
    // The In delivery card splits In delivery itself, so only "ongoing" enrolments count here (initiated people
    // are Pre-process in the pipeline but are not In delivery yet).
    private v3StartedTotalCalc(): number {
        return this.v3AllCardIds.reduce((s, id) => s + this.v3PhaseOf({ ongoing: this.getCardFunnel(id).ongoing }, 'pre').length, 0);
    }
    get v3DnITotal(): number {
        return this.v3Memo('v3DnITotal', this.v3Deps, () => this.v3AllCardIds.reduce((s, id) => s + this.v3PhaseOf({ ongoing: this.getCardFunnel(id).ongoing }, 'dni').length, 0));
    }

    // ----- needs attention -------------------------------------------------------------------

    /**
     * Stuck people with no specialist on any of their (non-cancelled) appointments. A stuck row with no
     * enrolment id has no known specialist either, so it counts here too — the same rule the Stuck list's
     * "Not assigned" filter uses, so this flag and that filtered list always show the same number.
     */
    get v3StuckNotAssigned(): any[] {
        return this.v3Memo('stuckNA', this.v3Deps, () =>
            (this.originalData['stuckCases'].data || []).filter((s: any) =>
                !s.participantproductid || !this.v3Facts(s.participantproductid).specialistIds.length));
    }

    /**
     * Enrolments whose status is none this screen knows (not empty, initiated, started, ongoing or completed): they
     * match no stage, so they are listed under No status (operator 2026-12-24).
     */
    private v3UnmatchedOf(cardId: string): any[] {
        const by = this.v3Memo('unmatched', this.v3Deps, () => {
            const m = new Map<string, any[]>();
            for (const r of this.allMatchedProductsRaw || []) {
                const pid = r?.productref?.id;
                const st = this.v3StatusOf(r);
                if (!pid || !r?.profileid || !st || st === 'completed' || this.V3_ACTIVE_STATUSES.includes(st)) continue;
                if (!this.itemPassesProductFilter(r)) continue;
                if (!m.has(pid)) m.set(pid, []);
                m.get(pid)!.push(r);
            }
            return m;
        });
        return this.getCardProductIds(cardId).flatMap(pid => by.get(pid) || []);
    }

    /** No status: eligible but not Ready to start (so not in Yet to start), plus anyone who matches no stage. */
    get v3NoStatusRecords(): any[] {
        return this.v3Memo('noStatus', this.v3Deps, () => {
            const out: any[] = [];
            for (const id of this.v3AllCardIds) {
                const awaiting = new Set(this.getCardFunnel(id).awaiting.map((r: any) => this.v3Ppid(r)));
                for (const r of this.getCardGroupedFiltered(id)) if (!awaiting.has(this.v3Ppid(r))) out.push(r);
                out.push(...this.v3UnmatchedOf(id));
            }
            return out;
        });
    }

    readonly V3_CARE_DAYS = 90;
    private v3EndsWithin(r: any, days: number): boolean {
        const end = this.v3SubEnd(r);
        if (!end) return false;
        const now = new Date(); now.setHours(0, 0, 0, 0);
        const limit = new Date(now); limit.setDate(limit.getDate() + days);
        return end >= now && end <= limit;
    }
    /** Active enrolments (initiated / in delivery / eligible not started) on one card. */
    private v3ActiveRecordsForCard(cardId: string): any[] {
        const pids = new Set(this.getCardProductIds(cardId));
        const live = this.v3LiveRecords.filter(r => {
            const st = (r?.status || '').toString().toLowerCase().trim();
            return pids.has(r?.productref?.id) && (st === 'ongoing' || st === 'started' || st === 'initiated');
        });
        return [...live, ...this.getCardGroupedFiltered(cardId)];
    }
    /** Care Queue records with the product card they belong to. */
    private get v3CareEntries(): { r: any; cardId: string }[] {
        return this.v3Memo('careEntries', this.v3Deps, () =>
            this.v3AllCardIds.flatMap(cardId => this.v3ActiveRecordsForCard(cardId)
                .filter(r => this.v3EndsWithin(r, this.V3_CARE_DAYS))
                .map(r => ({ r, cardId }))));
    }
    /** Care Queue: DFU enrolments still active whose subscription ends within 90 days. */
    get v3CareQueue(): any[] { return this.v3CareEntries.map(e => e.r); }
    private v3CardEnding90List(cardId: string): any[] {
        return this.v3ActiveRecordsForCard(cardId).filter(r => this.v3EndsWithin(r, this.V3_CARE_DAYS));
    }
    v3CardEnding90(cardId: string): number { return this.v3CardEnding90List(cardId).length; }

    /**
     * Product pipeline columns that are not a single funnel bucket open the standard
     * product popup with exactly the records counted in that cell.
     */
    v3ModalTitle = '';
    v3OpenCell(cardId: string, kind: 'yettostart' | 'dni' | 'ending90', event: Event) {
        event.stopPropagation();
        const f = this.getCardFunnel(cardId);
        let source: any[] = [];
        if (kind === 'yettostart') {
            source = this.v3YetOf(f);
            this.v3ModalTitle = 'Yet to start';
        } else if (kind === 'dni') {
            source = this.v3DniOf(f);
            this.v3ModalTitle = 'D&I';
        } else {
            source = this.v3CardEnding90List(cardId);
            this.v3ModalTitle = 'Subscription ending ≤ ' + this.V3_CARE_DAYS + ' days';
        }
        const grouped: { [pid: string]: any[] } = {};
        for (const doc of source) (grouped[doc['profileid']] ||= []).push(doc);
        this.funnelModalProductId = cardId;
        this.funnelModalType = kind;
        this.funnelModalProfiles = grouped;
        this.funnelModalOpen = true;
    }

    /**
     * Bring the tab strip (and the list under it) to the top of the screen after a count is clicked.
     *
     * The app scrolls inside the shell's mat-drawer-content, not the window, and switching tabs swaps the long
     * Overview for a shorter list while the tab animates (200ms) — that height change cancels a smooth
     * scrollIntoView. So: scroll the real scroll container directly, once right away and once after the
     * tab animation, snapping on the second pass if the first did not land.
     */
    v3ScrollToTabs() { this.v3ScrollToEl('v3-tabs'); }
    /** Scroll the element with this id to the top of the app's scroll panel (see v3ScrollToTabs). */
    v3ScrollToEl(id: string) {
        const pass = (behavior: ScrollBehavior, onlyIfOff: boolean) => {
            const el = document.getElementById(id);
            if (!el) return;
            const scroller = this.v3ScrollParent(el);
            const top = scroller === document.scrollingElement ? 0 : scroller.getBoundingClientRect().top;
            const delta = el.getBoundingClientRect().top - top - 8;
            if (onlyIfOff && Math.abs(delta) < 24) return;
            scroller.scrollTo({ top: scroller.scrollTop + delta, behavior });
        };
        setTimeout(() => pass('smooth', false), 30);
        setTimeout(() => pass('smooth', true), 320);
        setTimeout(() => pass('auto', true), 900);
    }
    /** Ongoing-by-product card: filter the screen to that product (null = all), then show the list below. */
    async v3PickProduct(cardId: string | null) {
        this.v3ScrollToTabs();
        await this.selectProductFromStrip(cardId);
        this.v3ScrollToTabs();
    }
    /** Nearest ancestor that actually scrolls; falls back to the page. */
    private v3ScrollParent(el: HTMLElement): HTMLElement {
        for (let p = el.parentElement; p; p = p.parentElement) {
            const oy = getComputedStyle(p).overflowY;
            if ((oy === 'auto' || oy === 'scroll' || oy === 'overlay') && p.scrollHeight > p.clientHeight) return p;
        }
        return (document.scrollingElement as HTMLElement) || document.documentElement;
    }

    // ----- product pipeline -------------------------------------------------------------------

    v3YetToStart(cardId: string): number {
        return this.v3YetOf(this.getCardFunnel(cardId)).length;
    }
    v3PreProcess(cardId: string): number { return this.v3PreOf(this.getCardFunnel(cardId)).length; }
    v3DnI(cardId: string): number {
        return this.v3DniOf(this.getCardFunnel(cardId)).length;
    }
    v3Completed(cardId: string): number { return this.getCardFunnel(cardId).completed?.length || 0; }
    /** ⚠ when the stage columns do not add up to Eligible. */
    v3StagesMismatch(cardId: string): boolean {
        const stages = this.v3CardStats(cardId).stages;
        return stages !== this.getCardGroupedFiltered(cardId).length;
    }
    /**
     * Every figure on one Product pipeline row, worked out once per data change (not on every
     * screen refresh — each getCardGrouped* / getCardFunnel call re-collects the product's records).
     */
    v3CardStats(cardId: string): any {
        const all = this.v3Memo('cardStats', this.v3Deps, () => new Map<string, any>());
        let st = all.get(cardId);
        if (st) return st;
        const f = this.getCardFunnel(cardId);
        const n = (a: any[]) => a?.length || 0;
        const eligible = n(this.getCardGroupedFiltered(cardId));
        const yetToStart = n(this.v3YetOf(f));
        const preProcess = n(this.v3PreOf(f));
        const dni = n(this.v3DniOf(f));
        const snooze = n(this.v3PhaseOf(f, 'snooze'));
        const completed = n(f.completed);
        const stages = yetToStart + preProcess + dni + snooze + completed;
        const subNames = this.getCardSubNames(cardId);
        st = {
            name: this.getCardName(cardId), subNames, subLine: subNames.join(' · '),
            hidden: this.hiddenCardIds.includes(cardId),
            total: n(this.getCardGroupedAll(cardId)), notEligible: n(this.getCardGroupedNotEligible(cardId)), eligible,
            parallel: n(this.getCardGroupedParallel(cardId)), eventConfirmed: n(this.getCardEventConfirmed(cardId)),
            purchased: n(this.getCardGroupedPurchased(cardId)), bonus: n(this.getCardGroupedBonus(cardId)),
            addon: n(this.getCardGroupedAddons(cardId)),
            yetToStart, preProcess, dni, snooze, completed, stages, mismatch: stages !== eligible,
            initToStart: this.getCardAvgInitToStart(cardId), startToDone: this.getCardAvgStartToComplete(cardId),
            ending90: this.v3CardEnding90(cardId), ended: n(this.getCardGroupedNonActive(cardId)),
        };
        all.set(cardId, st);
        return st;
    }

    get v3PipelineCardIds(): string[] {
        return this.showHiddenProducts ? this.v3AllCardIds : this.visibleCardIds;
    }
    get v3PipelineTotals() {
        return this.v3Memo('pipeTotals', this.v3Deps, () => {
            const ids = this.v3PipelineCardIds;
            const keys = ['eventConfirmed', 'total', 'notEligible', 'parallel', 'eligible', 'purchased', 'bonus', 'addon', 'yetToStart', 'preProcess', 'dni', 'snooze', 'completed', 'ending90', 'ended'];
            const out: any = {};
            for (const k of keys) out[k] = ids.reduce((sum, id) => sum + (this.v3CardStats(id)[k] || 0), 0);
            return out;
        });
    }

    // ----- delivery speed ----------------------------------------------------------------------

    readonly V3_MIN_SAMPLE = 5;
    get v3Speed() {
        return this.v3Memo('speed', this.v3Deps, () => {
            const ongoing = this.v3AllCardIds.flatMap(id => this.getCardFunnel(id).ongoing);
            const completed = this.v3AllCardIds.flatMap(id => this.getCardFunnel(id).completed);
            const initToFirst: number[] = [];
            let initMissing = 0;
            for (const r of [...ongoing, ...completed]) {
                const init = this.toDateOrNull(r?.statusdate?.initiated);
                const first = this.v3Facts(this.v3Ppid(r)).first;
                const d = this.v3Days(init, first);
                if (d === null || d < 0) initMissing++; else initToFirst.push(d);
            }
            const firstToDone: number[] = [];
            let doneMissing = 0;
            for (const r of completed) {
                const first = this.v3Facts(this.v3Ppid(r)).first;
                const done = this.toDateOrNull(r?.statusdate?.completed);
                const d = this.v3Days(first, done);
                if (d === null || d < 0) doneMissing++; else firstToDone.push(d);
            }
            return {
                initToFirst: this.v3Avg(initToFirst), initN: initToFirst.length, initMissing,
                firstToDone: this.v3Avg(firstToDone), doneN: firstToDone.length, doneMissing,
                tooFew: initToFirst.length < this.V3_MIN_SAMPLE || firstToDone.length < this.V3_MIN_SAMPLE,
            };
        });
    }

    // ----- header / scope -------------------------------------------------------------------------

    get v3ScopeLabel(): string {
        switch (this.selectedTimeFilter) {
            case 'all': return 'All time';
            case 'thismonth': return 'This month';
            case '30days': return 'Last 30 days';
            default: {
                const f = (d: Date | null) => d ? d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) : '…';
                return f(this.dateRangeStart) + ' – ' + f(this.dateRangeEnd);
            }
        }
    }

    /**
     * Period buttons. Recomputing the screen for a new period is one long synchronous block, so calling it
     * straight from the click froze the page before the button could even highlight — it looked ignored and
     * got clicked again, queueing more work. Now: highlight + "Updating…" paint first, rapid clicks collapse
     * into one recompute for the last choice, and re-clicking the current period does nothing.
     */
    v3Busy = false;
    private v3PeriodTimer: any = null;
    v3SetPeriod(filter: 'all' | 'thismonth' | '30days') {
        if (filter === this.selectedTimeFilter && !this.v3PeriodTimer) return;
        this.selectedTimeFilter = filter;
        this.v3Busy = true;
        clearTimeout(this.v3PeriodTimer);
        this.v3PeriodTimer = setTimeout(() => {
            this.v3PeriodTimer = null;
            try {
                this.onFilterClick(filter);
            } finally {
                // let the recomputed screen render, then drop the indicator
                setTimeout(() => { if (!this.v3PeriodTimer) { this.v3Busy = false; this.cdr.markForCheck(); } }, 0);
            }
        }, 60);
    }

    // ----- "Do this next" bell -----------------------------------------------------------------------

    v3BellOpen = false;
    readonly V3_LONG_WAIT_DAYS = 14;
    get v3BellItems(): { n: number; label: string; action: () => void }[] { return this.v3Memo('v3BellItems', this.v3Deps, () => this.v3BellItemsCalc()); }
    private v3BellItemsCalc(): { n: number; label: string; action: () => void }[] {
        const longWaiters = (this.originalData['readyForInitiation'].data || [])
            .filter((r: any) => (r.waitingperiod ?? 0) >= this.V3_LONG_WAIT_DAYS).length;
        const noSlot = this.v3SpecialistParticipants.filter(p => !p.next).length;
        const care30 = this.v3CareQueue.filter(r => this.v3EndsWithin(r, 30)).length;
        return [
            { n: this.v3StuckNotAssigned.length, label: 'Give stuck people an owner', action: () => this.v3OpenParticipants('notassigned') },
            { n: care30, label: 'Care Queue: ends within 30 days', action: () => this.v3OpenParticipants('care30') },
            { n: longWaiters, label: 'Initiate long waiters (' + this.V3_LONG_WAIT_DAYS + '+ days)', action: () => this.v3OpenParticipants('ready') },
            { n: this.kpiInitiatedNotConsuming, label: 'Nudge the not-consuming', action: () => this.v3OpenParticipants('idle') },
            { n: noSlot, label: 'Book people with no slot', action: () => { this.v3SpecFilter = 'notbooked'; this.v3SpecProduct = ''; this.v3SpecSearch = ''; this.v3SelectTab(this.V3_TAB.specialists); this.v3ScrollToTabs(); } },
        ];
    }
    get v3BellCount(): number { return this.v3Memo('v3BellCount', [this.v3BellItems], () => this.v3BellItems.reduce((s, i) => s + i.n, 0)); }
    v3BellGo(item: { action: () => void }) { this.v3BellOpen = false; item.action(); }

    // =====================================================================================
    // PARTICIPANTS tab
    // =====================================================================================

    v3Chip: string = 'all';
    v3PSearch = '';
    v3PProduct = '';
    v3PHow = '';
    v3PStatus = '';
    v3PSpecialist = '';
    v3PPage = 1;
    v3PPageSize = 10;
    readonly v3PageSizes = [10, 25, 50, 100];

    readonly V3_CHIPS: { key: string; label: string }[] = [
        { key: 'all', label: 'All participants' },
        { key: 'nostatus', label: 'No status' },
        { key: 'completed', label: 'Completed' },
        { key: 'needs', label: 'Needs action' },
        { key: 'ready', label: 'Ready to initiate' },
        { key: 'payment', label: 'Payment follow-up' },
        { key: 'idle', label: 'Initiated – not consuming' },
        { key: 'stuck', label: 'Stuck' },
    ];
    /** Chips reached from the funnel / bell that have no button of their own. */
    readonly V3_FOCUS_LABELS: { [k: string]: string } = {
        indelivery: 'In delivery', notassigned: 'Stuck, no specialist', care: 'Care Queue · subscription ends ≤ 90 days',
        care30: 'Care Queue · subscription ends ≤ 30 days', awaiting: 'Yet to start',
    };

    private v3Key(profileId: string, productId: string): string {
        return profileId + '|' + this.shortenProductName(this.mapProductName?.[productId] || '');
    }
    private v3HowOf(r: any): string {
        const pkg = r?.packageref?.id;
        if (pkg && this.bonusPackageLookup[pkg]) return 'Bonus';
        if (pkg && this.addonsPackageLookup[pkg]) return 'Add-on';
        return 'Purchased';
    }

    /** Build one list row from a participantsproduct record. */
    private v3RowOf(r: any, cardId: string, status: string, eligible: boolean, since: any): any {
        const ppid = this.v3Ppid(r);
        return {
            ppid, profileid: r.profileid, productId: r?.productref?.id,
            name: this.mapMetaData?.[r.profileid]?.['name'] || r.profileid,
            product: this.getCardName(cardId), how: this.v3HowOf(r), eligible, status,
            specialist: status === 'Yet to start' || status === 'No status' || status === 'Not eligible' || status === 'Parallel product' ? '' : this.v3SpecialistLabel(ppid),
            since: this.toDateOrNull(since),
            key: this.v3Key(r.profileid, r?.productref?.id),
            subEnd: this.v3SubEnd(r),
            subStart: this.toDateOrNull(r?.subscriptionstart),
        };
    }

    /**
     * One row per enrolment: the not-started pool (Total) + initiated / in delivery / completed in the period.
     * Covers EVERY product the funnel counts (hidden ones too), so a funnel number and its list always agree.
     */
    get v3ParticipantRows(): any[] {
        return this.v3Memo('pRows', this.v3Deps, () => {
            const rows: any[] = [];
            const push = (r: any, cardId: string, status: string, eligible: boolean, since: any) =>
                rows.push(this.v3RowOf(r, cardId, status, eligible, since));
            for (const id of this.v3AllCardIds) {
                const f = this.getCardFunnel(id);
                const awaiting = new Set(f.awaiting.map((r: any) => this.v3Ppid(r)));
                for (const r of this.getCardGroupedFiltered(id)) {
                    push(r, id, awaiting.has(this.v3Ppid(r)) ? 'Yet to start' : 'No status', true, r.tentativestart || r.subscriptionstart);
                }
                for (const r of this.getCardGroupedNotEligible(id)) {
                    push(r, id, 'Not eligible', false, r.subscriptionstart);
                    rows[rows.length - 1].why = this.v3WhyCell(r);
                }
                for (const r of this.getCardGroupedParallel(id)) {
                    push(r, id, 'Parallel product', false, r.subscriptionstart);
                    rows[rows.length - 1].why = this.v3WhyCell(r);
                }
                for (const r of [...f.initiatedNow, ...f.ongoing]) {
                    push(r, id, this.v3PhaseLabel(r) || 'No status', true, this.v3OngoingDate(r) || r?.statusdate?.initiated);
                }
                for (const r of this.v3UnmatchedOf(id)) {
                    push(r, id, 'No status', this.eligibilityChecks(r, false).every(c => c.ok), r.subscriptionstart);
                    rows[rows.length - 1].prodSub = 'Status on record: ' + r.status;
                }
                for (const r of f.completed) push(r, id, 'Completed', true, r?.statusdate?.completed);
            }
            // Same person twice under one product group = two different products in that group: name each.
            const n = new Map<string, number>();
            rows.forEach(r => n.set(r.profileid + '|' + r.product, (n.get(r.profileid + '|' + r.product) || 0) + 1));
            // Same person + same exact product twice = a renewal (old enrolment ended, new one running):
            // tell the two apart by subscription dates.
            const byProd = new Map<string, number>();
            rows.forEach(r => byProd.set(r.profileid + '|' + r.productId, (byProd.get(r.profileid + '|' + r.productId) || 0) + 1));
            for (const r of rows) {
                if ((n.get(r.profileid + '|' + r.product) || 0) < 2) continue;
                const exact = this.v3ProdNameOf(r.productId);
                const span = 'Enrolment ' + (r.subStart ? this.v3Fmt(r.subStart) : '?') + ' – ' + (r.subEnd ? this.v3Fmt(r.subEnd) : '?');
                if ((byProd.get(r.profileid + '|' + r.productId) || 0) > 1) r.prodSub = span;
                else if (exact && exact !== r.product) r.prodSub = exact;
            }
            // EI rows always name their variation, so the filter's result is readable.
            for (const r of rows) {
                const exact = this.v3ExactProduct(r);
                if (!r.prodSub && this.v3IsEiFamily(r) && exact !== r.product) r.prodSub = exact;
            }
            return rows;
        });
    }

    /**
     * The rows behind each chip. Every chip is built from the SAME list as the number that opens it,
     * so the count on a funnel card / attention flag / bell item always equals the rows shown:
     *  - status chips (No status, Completed, In delivery) filter the full row list (all products);
     *  - cohort chips (Awaiting, Ready, Payment, Not consuming, Stuck, Not assigned) are the cohort lists;
     *  - Care Queue chips are the Care Queue records.
     */
    v3ChipRows(chip: string): any[] {
        return this.v3Memo('chipRows:' + chip, this.v3Deps, () => {
            const rows = this.v3ParticipantRows;
            switch (chip) {
                case 'all': return rows;
                case 'nostatus': return rows.filter(r => r.status === 'No status');
                case 'completed': return rows.filter(r => r.status === 'Completed');
                case 'indelivery': return rows.filter(r => r.status === 'Pre-process' || r.status === 'D&I');
                case 'awaiting': return this.v3CohortRows(this.originalData['awaitingInitiation'].data, 'Yet to start', 'onboardedtime', 'awaiting');
                case 'ready': return this.v3CohortRows(this.originalData['readyForInitiation'].data, 'Yet to start', 'onboardedtime', 'ready');
                case 'payment': return this.v3CohortRows(this.v3PaymentFollowUp, 'Yet to start', 'onboardedtime', 'payment');
                case 'idle': return this.v3CohortRows(this.originalData['currentJourneyInitiated'].data, 'Pre-process', 'initiatedtime', 'idle');
                case 'stuck': return this.v3CohortRows(this.originalData['stuckCases'].data, 'D&I', 'ongoingdate', 'stuck');
                case 'notassigned': return this.v3CohortRows(this.v3StuckNotAssigned, 'D&I', 'ongoingdate', 'stuck');
                case 'care': return this.v3CareRows(this.V3_CARE_DAYS);
                case 'care30': return this.v3CareRows(30);
                case 'needs': {
                    const seen = new Set<string>();
                    return ['ready', 'payment', 'idle', 'stuck'].flatMap(c => this.v3ChipRows(c)).filter(r => {
                        const k = r.key + '|' + r.status;
                        if (seen.has(k)) return false;
                        seen.add(k);
                        return true;
                    });
                }
                default: return rows;
            }
        });
    }
    v3ChipCount(chip: string): number { return this.v3ChipRows(chip).length; }

    /** Awaiting initiation whose payment is not cleared. */
    get v3PaymentFollowUp(): any[] { return this.v3Memo('v3PaymentFollowUp', this.v3Deps, () => this.v3PaymentFollowUpCalc()); }
    private v3PaymentFollowUpCalc(): any[] {
        return (this.originalData['awaitingInitiation'].data || []).filter((p: any) => p.financialdata !== 'Cleared');
    }

    /**
     * Turn cohort items (one per participant, carrying only profileid + short product name) into list rows:
     * take the matching full row when there is one (same enrolment id, else same person + product),
     * otherwise a minimal row, so the list never drops anyone the count included.
     */
    private v3CohortRows(items: any[], fallbackStatus: string, sinceField: string, kind: string): any[] {
        const byPpid = new Map<string, any>();
        const byKey = new Map<string, any>();
        for (const r of this.v3ParticipantRows) {
            if (r.ppid && !byPpid.has(r.ppid)) byPpid.set(r.ppid, r);
            if (!byKey.has(r.key)) byKey.set(r.key, r);
        }
        return (items || []).map((p: any) => {
            const ppid = p.participantproductid || '';
            const key = p.profileid + '|' + (p.product || '');
            const match = (ppid && byPpid.get(ppid)) || byKey.get(key);
            const since = this.toDateOrNull(p[sinceField]);
            const act = this.v3ActOf(kind, p);
            if (match) return { ...match, since: since || match.since, ...act };
            return {
                ppid, profileid: p.profileid, productId: '', key,
                name: this.mapMetaData?.[p.profileid]?.['name'] || p.profileid,
                product: p.product || '—', how: '—', eligible: true, status: fallbackStatus,
                specialist: ppid ? this.v3SpecialistLabel(ppid) : '',
                since, subEnd: this.toDateOrNull(p.subscriptionend), ...act,
            };
        });
    }

    private v3CareRows(days: number): any[] {
        const byPpid = new Map<string, any>();
        for (const r of this.v3ParticipantRows) if (r.ppid && !byPpid.has(r.ppid)) byPpid.set(r.ppid, r);
        return this.v3CareEntries.filter(e => this.v3EndsWithin(e.r, days)).map(e => {
            const act = this.v3ActOf('care', e.r);
            const hit = byPpid.get(this.v3Ppid(e.r));
            if (hit) return { ...hit, ...act };
            const st = (e.r?.status || '').toString().toLowerCase().trim();
            const status = this.v3PhaseLabel(e.r) || 'No status';
            return { ...this.v3RowOf(e.r, e.cardId, status, true, e.r?.statusdate?.[st] || e.r?.subscriptionstart), ...act };
        });
    }

    get v3Tiles(): { label: string; n: number; alert?: boolean }[] { return this.v3Memo('v3Tiles', this.v3Deps, () => this.v3TilesCalc()); }
    private v3TilesCalc(): { label: string; n: number; alert?: boolean }[] {
        const rows = this.v3ParticipantRows;
        const n = (fn: (r: any) => boolean) => rows.filter(fn).length;
        return [
            { label: 'Eligible', n: n(r => r.eligible && r.status !== 'Completed') },
            { label: 'Not eligible', n: n(r => r.status === 'Not eligible') },
            { label: 'Yet to start', n: n(r => r.status === 'Yet to start') },
            { label: 'Parallel product', n: n(r => r.status === 'Parallel product') },
            { label: 'Pre-process', n: n(r => r.status === 'Pre-process') },
            { label: 'D&I', n: n(r => r.status === 'D&I') },
            { label: 'No status', n: n(r => r.status === 'No status'), alert: true },
            { label: 'Completed', n: n(r => r.status === 'Completed') },
        ];
    }

    get v3FilteredRows(): any[] {
        return this.v3Memo('pFiltered', [...this.v3Deps, this.v3Chip, this.v3PSearch, this.v3PProduct, this.v3PHow, this.v3PStatus, this.v3PSpecialist, this.v3PJourney], () => {
            const q = this.v3PSearch.trim().toLowerCase();
            const out = this.v3ChipRows(this.v3Chip).filter(r =>
                (!q || (r.name || '').toLowerCase().includes(q))
                && (!this.v3PProduct || this.v3MatchesProduct(r, this.v3PProduct))
                && (!this.v3PHow || r.how === this.v3PHow)
                && (!this.v3PStatus || (this.v3PStatus === 'Eligible' ? r.eligible && r.status !== 'Completed' : r.status === this.v3PStatus))
                && (!this.v3PJourney || r.journey === this.v3PJourney)
                && (!this.v3PSpecialist || (this.v3PSpecialist === '__none' ? !r.specialist : (r.specialist || '').split(', ').includes(this.v3PSpecialist))));
            // Action lists: worst first, as in the design ("worst first" = longest wait / stuck).
            return this.v3IsActChip ? [...out].sort((a, b) => (b.actD ?? -1) - (a.actD ?? -1)) : out;
        });
    }
    get v3PagedRows(): any[] {
        const start = (this.v3PPage - 1) * this.v3PPageSize;
        return this.v3FilteredRows.slice(start, start + this.v3PPageSize);
    }
    get v3PPages(): number { return Math.max(1, Math.ceil(this.v3FilteredRows.length / this.v3PPageSize)); }
    // EI Solution family (operator 2026-12-24): picking "EI Solution" shows every variation (EI Solution, EI Custom
    // Solutions, for Wife / Husband / Entrepreneurs…); each variation can also be picked alone.
    readonly V3_EI_CARD = 'EI Custom Solutions';
    private v3ExactProduct(r: any): string { return this.v3ProdNameOf(r?.productId) || r?.product || ''; }
    private v3IsEiFamily(r: any): boolean {
        return r?.product === this.V3_EI_CARD || /^ei (custom )?solutions?\b/i.test(this.v3ExactProduct(r));
    }
    private v3MatchesProduct(r: any, pick: string): boolean {
        if (pick === this.V3_EI_CARD) return this.v3IsEiFamily(r);
        if (pick.startsWith('only:')) return this.v3ExactProduct(r) === pick.slice(5);
        return r.product === pick;
    }
    get v3ProductOptions(): { value: string; label: string }[] {
        return this.v3Memo('v3ProductOptions', this.v3Deps, () => {
            const rows = this.v3ParticipantRows;
            const ei = rows.filter(r => this.v3IsEiFamily(r));
            const out = [...new Set(rows.filter(r => !this.v3IsEiFamily(r)).map(r => r.product as string))].map(p => ({ value: p, label: p }));
            if (ei.length) out.push({ value: this.V3_EI_CARD, label: 'EI Solution (all variations)' });
            out.sort((a, b) => a.label.localeCompare(b.label));
            const at = out.findIndex(o => o.value === this.V3_EI_CARD);
            if (at >= 0) out.splice(at + 1, 0, ...[...new Set(ei.map(r => this.v3ExactProduct(r)))].sort()
                .map(n => ({ value: 'only:' + n, label: '\u00A0\u00A0– ' + n })));
            return out;
        });
    }
    get v3SpecialistOptions(): string[] { return this.v3Memo('v3SpecialistOptions', this.v3Deps, () => this.v3SpecialistOptionsCalc()); }
    private v3SpecialistOptionsCalc(): string[] {
        return [...new Set(this.v3ParticipantRows.flatMap(r => (r.specialist || '').split(', ').filter(Boolean)))].sort();
    }
    readonly V3_STATUSES = ['Yet to start', 'No status', 'Not eligible', 'Pre-process', 'D&I', 'Parallel product', 'Snooze mode', 'Completed'];

    v3SetChip(chip: string) { this.v3Chip = chip; this.v3PPage = 1; }
    v3ResetPage() { this.v3PPage = 1; }
    v3OpenParticipants(chip: string) {
        this.v3SetChip(chip);
        this.v3PSearch = ''; this.v3PProduct = ''; this.v3PHow = ''; this.v3PStatus = ''; this.v3PSpecialist = ''; this.v3PJourney = '';
        this.v3SelectTab(this.V3_TAB.participants);
        this.v3ScrollToTabs();
    }
    /** The "Why not eligible" column shows while the Participants table is narrowed to Not eligible. */
    get v3ShowWhy(): boolean { return this.v3PStatus === 'Not eligible'; }
    v3StatusClass(status: string): string {
        switch (status) {
            case 'No status': return 'v3-st--alert';
            case 'Not eligible': return 'v3-st--muted';
            case 'Completed': return 'v3-st--done';
            case 'Pre-process': case 'D&I': return 'v3-st--active';
            default: return '';
        }
    }
    v3ExportParticipants() {
        const rows = this.v3FilteredRows.map(r => ({
            'Name': r.name, 'Product': r.product, 'How they got it': r.how, 'Eligible': r.eligible ? 'Yes' : 'No',
            'Status': r.status, 'Implementation specialist': r.specialist || 'Not assigned',
            'Since': r.since ? r.since.toLocaleDateString('en-GB') : '',
            ...(this.v3ShowWhy ? { 'Why not eligible': r.why?.t || '' } : {}),
            ...(this.v3IsStuckChip && r.stuckCells ? {
                'Initiated date': r.stuckCells.initiated.t, 'Last appointment': r.stuckCells.last.t, 'Last appointment date': r.stuckCells.last.sub || '',
                'Days stuck': r.stuckCells.days.t, 'Subscription end date': r.stuckCells.subEnd.t,
            } : {}),
            ...(this.v3IsActChip ? { 'Notes': r.note?.t || '' } : {}),
        }));
        this.downloadExcel(rows, 'Delivery_Participants_' + (this.V3_CHIPS.find(c => c.key === this.v3Chip)?.label || this.v3Chip));
    }

    // =====================================================================================
    // SPECIALIST LOAD tab
    // =====================================================================================

    v3SpecSearch = '';
    v3SpecProduct = '';
    v3SpecFilter: 'all' | 'notbooked' | 'stuck' = 'all';
    v3SpecOpen: string | null = null;

    /** Monday 00:00 of the current week. */
    private v3WeekStart(d = new Date()): Date {
        const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
        const dow = (x.getDay() + 6) % 7;
        x.setDate(x.getDate() - dow);
        return x;
    }

    /** One entry per in-delivery enrolment (status ongoing) in scope. */
    get v3SpecialistParticipants(): any[] {
        return this.v3Memo('specP', this.v3Deps, () => {
            const out: any[] = [];
            for (const id of this.v3AllCardIds) {
                for (const r of this.getCardFunnel(id).ongoing) {
                    const ppid = this.v3Ppid(r);
                    const f = this.v3Facts(ppid);
                    const since = f.last || this.toDateOrNull(this.v3OngoingDate(r));
                    const idleDays = since ? Math.max(0, Math.floor((Date.now() - since.getTime()) / 86400000)) : null;
                    out.push({
                        ppid, profileid: r.profileid, name: this.mapMetaData?.[r.profileid]?.['name'] || r.profileid,
                        product: this.getCardName(id), initiated: this.toDateOrNull(r?.statusdate?.initiated),
                        hours: f.hours, next: f.next, idleDays,
                        stuck: !f.next && idleDays !== null && idleDays > this.STUCK_DAYS,
                        specialistIds: f.specialistIds,
                    });
                }
            }
            return out;
        });
    }

    /**
     * Hours of availability each specialist GAVE this week, from the `availability` collection (one doc per
     * slot block the specialist opens: profileref, starttime, endtime — written by add-appointment-availability).
     * One read-only query for this week's blocks. Feeds "Utilisation this week" and the "h a day" line.
     */
    v3AvailHours = new Map<string, number>();
    v3AvailState: 'idle' | 'loading' | 'done' | 'error' = 'idle';
    async v3LoadAvailability(): Promise<void> {
        if (this.v3AvailState === 'loading' || this.v3AvailState === 'done') return;
        this.v3AvailState = 'loading';
        try {
            const from = this.v3WeekStart();
            const to = new Date(from.getTime() + 7 * 86400000);
            const snap = await runInInjectionContext(this.injector, () =>
                getDocs(query(collection(this.firestore, 'availability'), where('starttime', '>=', from), where('starttime', '<', to))));
            const map = new Map<string, number>();
            for (const d of snap.docs) {
                const a = d.data();
                const ref = a['profileref'];
                const id = (ref?.id || (ref?.path || ref || '').toString().split('/').pop() || '').toString();
                const st = this.toDateOrNull(a['starttime']), en = this.toDateOrNull(a['endtime']);
                if (!id || !st || !en || en <= st) continue;
                map.set(id, (map.get(id) || 0) + (en.getTime() - st.getTime()) / 3600000);
            }
            this.v3AvailHours = map;
            this.v3AvailState = 'done';
        } catch (err) {
            console.error('v3: availability lookup failed', err);
            this.v3AvailState = 'error';
        } finally {
            this.v3ApptVersion++;      // every v3 memo keys on this, so the ledger + KPI recompute once
            this.cdr.markForCheck();
        }
    }
    /** "73%" — null when the specialist gave no availability this week (nothing to divide by). */
    v3Pct(used: number, given: number): number | null { return given > 0 ? Math.round((used / given) * 100) : null; }

    /** Hours of attended sessions this week, per specialist. */
    private get v3WeekHours(): Map<string, number> {
        return this.v3Memo('weekHours', [this.v3ApptVersion], () => {
            const from = this.v3WeekStart().getTime();
            const to = from + 7 * 86400000;
            const map = new Map<string, number>();
            for (const list of this.v3Appts.values()) {
                for (const a of list) {
                    if (a['cancelled'] === true || !a['attended']) continue;
                    const s = this.toDateOrNull(a['starttime']);
                    if (!s || s.getTime() < from || s.getTime() >= to) continue;
                    const impl = this.v3HostIds(a, 'implementation');
                    const ids = impl.length ? impl : this.v3HostIds(a, 'any');
                    for (const id of new Set(ids)) map.set(id, (map.get(id) || 0) + this.v3Hours(a));
                }
            }
            return map;
        });
    }

    get v3SpecialistRows(): any[] {
        return this.v3Memo('specRows', this.v3Deps, () => {
            const by = new Map<string, any[]>();
            for (const p of this.v3SpecialistParticipants) {
                const ids = p.specialistIds.length ? p.specialistIds : ['__none'];
                for (const id of ids) {
                    if (!by.has(id)) by.set(id, []);
                    by.get(id)!.push(p);
                }
            }
            const hours = this.v3WeekHours;
            return [...by.entries()].map(([id, people]) => {
                const products = new Map<string, number>();
                people.forEach(p => products.set(p.product, (products.get(p.product) || 0) + 1));
                return {
                    id, name: id === '__none' ? 'Not assigned' : this.v3PersonName(id), unassigned: id === '__none',
                    people: [...people].sort((a, b) => (b.idleDays ?? 0) - (a.idleDays ?? 0)),
                    ongoing: people.length,
                    products: [...products.entries()].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n),
                    hoursWeek: Math.round((hours.get(id) || 0) * 10) / 10,
                    given: Math.round((this.v3AvailHours.get(id) || 0) * 10) / 10,
                    perDay: Math.round(((this.v3AvailHours.get(id) || 0) / 5) * 10) / 10,
                    notBooked: people.filter(p => !p.next).length,
                    stuck: people.filter(p => p.stuck).length,
                };
            }).sort((a, b) => (a.unassigned ? 1 : 0) - (b.unassigned ? 1 : 0) || b.ongoing - a.ongoing);
        });
    }

    get v3SpecialistRowsFiltered(): any[] { return this.v3Memo('v3SpecialistRowsFiltered', [...this.v3Deps, this.v3SpecSearch, this.v3SpecProduct, this.v3SpecFilter], () => this.v3SpecialistRowsFilteredCalc()); }
    private v3SpecialistRowsFilteredCalc(): any[] {
        const q = this.v3SpecSearch.trim().toLowerCase();
        return this.v3SpecialistRows.filter(s =>
            (!this.v3SpecProduct || s.products.some((p: any) => p.name === this.v3SpecProduct))
            && (this.v3SpecFilter === 'all' || (this.v3SpecFilter === 'notbooked' ? s.notBooked > 0 : s.stuck > 0))
            && (!q || s.name.toLowerCase().includes(q) || s.people.some((p: any) => (p.name || '').toLowerCase().includes(q))));
    }
    v3SpecPeople(s: any): any[] {
        return this.v3Memo('specPeople:' + s.id, [s, this.v3SpecProduct, this.v3SpecFilter], () => s.people.filter((p: any) =>
            (!this.v3SpecProduct || p.product === this.v3SpecProduct)
            && (this.v3SpecFilter === 'all' || (this.v3SpecFilter === 'notbooked' ? !p.next : p.stuck))));
    }
    get v3SpecTotals() { return this.v3Memo('v3SpecTotals', this.v3Deps, () => this.v3SpecTotalsCalc()); }
    private v3SpecTotalsCalc() {
        const people = this.v3SpecialistParticipants;
        const hours = [...this.v3WeekHours.values()].reduce((s, h) => s + h, 0);
        // Utilisation over the CW specialists in the ledger: hours of sessions held ÷ availability they gave.
        const rows = this.v3SpecialistRows.filter(s => !s.unassigned);
        const used = rows.reduce((a, s) => a + s.hoursWeek, 0);
        const given = rows.reduce((a, s) => a + s.given, 0);
        return {
            used: Math.round(used * 10) / 10, given: Math.round(given * 10) / 10, pct: this.v3Pct(used, given),
            ongoing: people.length,
            specialists: this.v3SpecialistRows.filter(s => !s.unassigned).length,
            notBooked: people.filter(p => !p.next).length,
            stuck: people.filter(p => p.stuck).length,
            hours: Math.round(hours * 10) / 10,
        };
    }
    get v3SpecProductChips(): { name: string; n: number }[] { return this.v3Memo('v3SpecProductChips', this.v3Deps, () => this.v3SpecProductChipsCalc()); }
    private v3SpecProductChipsCalc(): { name: string; n: number }[] {
        const m = new Map<string, number>();
        this.v3SpecialistParticipants.forEach(p => m.set(p.product, (m.get(p.product) || 0) + 1));
        return [...m.entries()].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n);
    }
    v3MaxHours(): number { return this.v3Memo('v3MaxHours', this.v3Deps, () => Math.max(1, ...this.v3SpecialistRows.map(s => s.hoursWeek))); }
    v3MaxPersonHours(s: any): number { return this.v3Memo('maxPH:' + s.id, [s], () => Math.max(1, ...s.people.map((p: any) => p.hours))); }
    v3Ago(d: Date | null): string {
        if (!d) return '';
        const months = Math.floor((Date.now() - d.getTime()) / (30.44 * 86400000));
        if (months >= 1) return months + ' month' + (months === 1 ? '' : 's') + ' ago';
        const days = Math.floor((Date.now() - d.getTime()) / 86400000);
        return days <= 0 ? 'today' : days + ' day' + (days === 1 ? '' : 's') + ' ago';
    }

    // =====================================================================================
    // WEEKLY REPORT: week navigator, KPI tiles, day groups
    // =====================================================================================

    v3WeekFrom: Date = this.v3WeekStart();
    get v3WeekTo(): Date { const d = new Date(this.v3WeekFrom); d.setDate(d.getDate() + 6); return d; }

    v3ShiftWeek(delta: number) {
        const d = new Date(this.v3WeekFrom);
        d.setDate(d.getDate() + delta * 7);
        this.v3WeekFrom = d;
        this.v3ApplyWeek();
    }
    get v3IsThisWeek(): boolean { return this.v3WeekFrom.getTime() === this.v3WeekStart().getTime(); }
    v3GoThisWeek() { this.v3WeekFrom = this.v3WeekStart(); this.v3ApplyWeek(); }
    v3ApplyWeek() {
        this.weeklyAppointmentRange.setValue({ start: new Date(this.v3WeekFrom), end: this.v3WeekTo });
        this.applyWeeklyFilters();
    }
    v3OnWeeklyProduct() {
        this.loadWeeklyReport().then(() => this.v3ApplyWeek());
    }
    /** Called when the Weekly Report tab opens: pick a product so the tab is never blank. */
    v3EnsureWeekly() {
        if (!this.weeklyReportCardId && this.visibleCardIds.length) {
            this.weeklyReportCardId = this.visibleCardIds[0];
            this.v3OnWeeklyProduct();
        }
    }

    get v3WeekRows(): any[] { return this.v3Memo('v3WeekRows', [this.weeklyReportRows], () => this.v3WeekRowsCalc()); }
    private v3WeekRowsCalc(): any[] {
        return (this.weeklyReportRows || []).filter(r => r.start instanceof Date);
    }
    get v3WeekKpis() { return this.v3Memo('v3WeekKpis', [this.weeklyReportRows], () => this.v3WeekKpisCalc()); }
    private v3WeekKpisCalc() {
        const rows = this.v3WeekRows;
        const now = Date.now();
        return {
            seen: new Set(rows.filter(r => r.statusKey === 'completed').map(r => r.name)).size,
            completed: rows.filter(r => r.statusKey === 'completed').length,
            cancelled: rows.filter(r => r.statusKey === 'cancelled').length,
            bookedAhead: rows.filter(r => r.statusKey === 'booked' && r.start.getTime() > now).length,
        };
    }
    get v3WeekDays(): { day: Date; label: string; summary: string; rows: any[] }[] { return this.v3Memo('v3WeekDays', [this.weeklyReportRows], () => this.v3WeekDaysCalc()); }
    private v3WeekDaysCalc(): { day: Date; label: string; summary: string; rows: any[] }[] {
        const groups = new Map<string, any[]>();
        for (const r of [...this.v3WeekRows].sort((a, b) => a.start.getTime() - b.start.getTime())) {
            const k = r.start.toDateString();
            if (!groups.has(k)) groups.set(k, []);
            groups.get(k)!.push(r);
        }
        return [...groups.values()].map(rows => {
            const day = rows[0].start as Date;
            const c = (k: string) => rows.filter(r => r.statusKey === k).length;
            const people = new Set(rows.map(r => r.name)).size;
            const parts = [people + ' participant' + (people === 1 ? '' : 's'), rows.length + ' session' + (rows.length === 1 ? '' : 's')];
            if (c('completed')) parts.push(c('completed') + ' completed');
            if (c('cancelled')) parts.push(c('cancelled') + ' cancelled');
            if (c('booked')) parts.push(c('booked') + ' booked');
            return {
                day,
                label: day.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' }),
                summary: parts.join(' · '),
                rows,
            };
        });
    }
    /** Day-wise (sessions under each day) or Specialist-wise (sessions under each specialist). */
    v3WeekView: 'day' | 'specialist' = 'day';

    get v3WeekBySpecialist(): { name: string; summary: string; rows: any[] }[] { return this.v3Memo('v3WeekBySpecialist', [this.weeklyReportRows], () => this.v3WeekBySpecialistCalc()); }
    private v3WeekBySpecialistCalc(): { name: string; summary: string; rows: any[] }[] {
        const groups = new Map<string, any[]>();
        for (const r of [...this.v3WeekRows].sort((a, b) => a.start.getTime() - b.start.getTime())) {
            const k = r.apptSpecialist || 'Not assigned';
            if (!groups.has(k)) groups.set(k, []);
            groups.get(k)!.push(r);
        }
        return [...groups.entries()]
            .sort(([a], [b]) => (a === 'Not assigned' ? 1 : 0) - (b === 'Not assigned' ? 1 : 0) || a.localeCompare(b))
            .map(([name, rows]) => {
                const people = new Set(rows.map(r => r.name)).size;
                return {
                    name, rows,
                    summary: people + ' participant' + (people === 1 ? '' : 's') + ' · ' + rows.length + ' session' + (rows.length === 1 ? '' : 's'),
                };
            });
    }
    v3WeekStatusClass(statusKey: string): string {
        return statusKey === 'cancelled' ? 'v3-st--alert' : statusKey === 'completed' ? 'v3-st--done' : 'v3-st--active';
    }
    /** One colour per weekday (Mon..Sun) for the Day-wise group bands. */
    private readonly V3_DAY_COLORS = ['#2A78D6', '#1BAF7A', '#8E7CC3', '#EB6834', '#D4A20F', '#0F8FA6', '#C2477E'];
    v3DayColor(d: any): string {
        const dt = d?.rows?.[0]?.start;
        return this.V3_DAY_COLORS[dt instanceof Date ? (dt.getDay() + 6) % 7 : 0];
    }
    v3DaysLabel(days: any): string {
        return typeof days === 'number' ? days + ' day' + (days === 1 ? '' : 's') : '—';
    }

    v3ExportWeek() {
        const rows = this.v3WeekRows.map(r => ({
            'Date': r.start.toLocaleDateString('en-GB'), 'Time': r.start.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
            'Participant': r.name, 'Session': r.stage, 'Status': r.status,
            'Specialist': r.apptSpecialist || '-', 'Role': r.apptRole || '', 'Initiated': r.initiatedLabel, 'Ongoing days': r.ongoingDays,
        }));
        this.downloadExcel(rows, this.getCardName(this.weeklyReportCardId) + '_Week_' + this.v3WeekFrom.toISOString().slice(0, 10));
    }

    // =====================================================================================
    // LISTS (design "showList"): every number opens the people behind it, with the columns the
    // design gives that number. Table / speed / weekly numbers open a large popup; the funnel
    // cards and the Needs-attention flags open the list inline under the flags (design list pane).
    // =====================================================================================

    v3L: V3List | null = null;
    v3Inline: V3List | null = null;
    v3InlineKind = '';
    readonly v3ListSizes = [10, 25, 50];

    @HostListener('document:keydown.escape')
    v3OnEscape() { if (this.v3L) this.v3L = null; }

    v3Fmt(d: any): string {
        const x = d instanceof Date ? d : this.toDateOrNull(d);
        return x ? x.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
    }
    private v3DaysSince(d: any): number | null {
        const x = d instanceof Date ? d : this.toDateOrNull(d);
        return x ? Math.max(0, Math.floor((Date.now() - x.getTime()) / 86400000)) : null;
    }
    private v3NameOf(pid: string): string { return this.mapMetaData?.[pid]?.['name'] || pid || '—'; }
    private v3SpecCell(name: string): V3Cell { return name ? { t: name } : { t: 'Not assigned', k: 'bad' }; }
    private v3DaysCell(n: any, midBelow: number, invert = false): V3Cell {
        const d = typeof n === 'number' ? n : Number(n);
        if (n === null || n === undefined || n === '' || isNaN(d)) return { t: '—', k: 'muted' };
        const mid = invert ? d > midBelow : d < midBelow;
        return { t: d + ' days', k: mid ? 'days-mid' : 'days' };
    }
    private v3NumOrNull(v: any): number | null { const n = Number(v); return v === null || v === undefined || v === '' || isNaN(n) ? null : n; }

    /** Latest saved note (participant metadata.generalnotes), read-only. */
    v3NoteOf(pid: string): V3Note | null {
        if (!pid) return null;
        const ns = this.participantNotes(pid);
        const n = ns[ns.length - 1];
        if (!n) return null;
        const text = String(n.note ?? n.text ?? n.remark ?? n.notes ?? '').trim();
        if (!text) return null;
        const when = this.toDateOrNull(n.date ?? n.createdat ?? n.createdAt ?? n.timestamp ?? n.addedon ?? n.time);
        const byRaw = n.addedby ?? n.by ?? n.createdby ?? n.username ?? '';
        const by = typeof byRaw === 'string' ? (this.mapprofile?.[byRaw] || byRaw) : '';
        const sub = [by, when ? this.v3Fmt(when) : '', ns.length > 1 ? ns.length + ' notes' : ''].filter(Boolean).join(' · ');
        return { t: text.length > 70 ? text.slice(0, 70) + '…' : text, sub };
    }
    private v3LRow(pid: string, spec: string, cells: V3Cell[], src?: any): V3Row {
        return { name: this.v3NameOf(pid), pid, spec, cells, note: this.v3NoteOf(pid), src };
    }
    /** A list row built from an enrolment record: keeps the record so a repeated person can be told apart. */
    private v3LRowR(r: any, spec: string, cells: V3Cell[]): V3Row {
        return { ...this.v3LRow(r?.profileid, spec, cells), rec: r };
    }
    /** The exact product an enrolment is for (a product group card can hold several products). */
    v3ProdNameOf(productId: string | undefined): string {
        return productId ? String(this.mapProductName?.[productId] || this.mapProduct?.[productId] || '').trim() : '';
    }
    /**
     * Someone who holds two products inside one product group (e.g. a purchased CTD product plus an add-on
     * CTD product) is two enrolments, so they are two rows — counts stay per enrolment, as on the live
     * dashboard. Their rows would read identically, so each one names the exact product it is for.
     */
    private v3MarkRepeats(rows: V3Row[], cols: string[]): void {
        const n = new Map<string, number>();
        rows.forEach(r => n.set(r.pid, (n.get(r.pid) || 0) + 1));
        const at = cols.indexOf('Product') >= 0 ? cols.indexOf('Product') : 0;
        const same = new Map<string, number>();
        rows.forEach(r => { const k = r.pid + '|' + (r.rec?.productref?.id || ''); same.set(k, (same.get(k) || 0) + 1); });
        for (const r of rows) {
            if ((n.get(r.pid) || 0) < 2 || !r.rec) continue;
            const exact = this.v3ProdNameOf(r.rec?.productref?.id);
            const renewal = (same.get(r.pid + '|' + (r.rec?.productref?.id || '')) || 0) > 1;
            const st = this.toDateOrNull(r.rec?.subscriptionstart), en = this.v3SubEnd(r.rec);
            const sub = renewal ? 'Enrolment ' + (st ? this.v3Fmt(st) : '?') + ' – ' + (en ? this.v3Fmt(en) : '?') : exact;
            if (sub && sub !== r.cells[at]?.t) r.cells[at] = { ...r.cells[at], sub };
        }
    }
    /** The app's top bar stays above everything in the page, so popups and the person panel start below it. */
    v3Top = 0;
    private v3BarBottom(): number {
        const bar = document.querySelector('mat-toolbar.toolbar');
        return bar ? Math.max(0, Math.round(bar.getBoundingClientRect().bottom)) : 0;
    }
    private v3MakeList(key: string, title: string, what: string, cols: string[], rows: V3Row[],
        o: { empty?: string; inline?: boolean; note?: boolean; sp?: string } = {}): V3List {
        this.v3MarkRepeats(rows, cols);
        const specCol = cols.indexOf('Implementation Specialist');
        this.v3Top = this.v3BarBottom();
        return {
            key, title, what, cols, rows, specCol, hasNote: o.note ?? specCol >= 0,
            empty: o.empty || 'No one here.', q: '', sp: o.sp || '', page: 1, per: 10, inline: !!o.inline,
        };
    }
    v3LRows(l: V3List): V3Row[] {
        return this.v3Memo('lrows:' + (l.inline ? 'i' : 'm'), [l, l.q, l.sp], () => {
            const q = (l.q || '').trim().toLowerCase();
            return l.rows.filter(r => (!q || r.name.toLowerCase().includes(q))
                && (!l.sp || (l.sp === '__none' ? !r.spec : r.spec.split(', ').includes(l.sp))));
        });
    }
    v3LPages(l: V3List): number { return Math.max(1, Math.ceil(this.v3LRows(l).length / l.per)); }
    v3LPage(l: V3List): V3Row[] {
        const page = Math.min(l.page, this.v3LPages(l));
        return this.v3LRows(l).slice((page - 1) * l.per, page * l.per);
    }
    v3LFrom(l: V3List): number { const n = this.v3LRows(l).length; return n ? (Math.min(l.page, this.v3LPages(l)) - 1) * l.per + 1 : 0; }
    v3LTo(l: V3List): number { return Math.min(Math.min(l.page, this.v3LPages(l)) * l.per, this.v3LRows(l).length); }
    v3LSpecs(l: V3List): string[] {
        return this.v3Memo('lspecs:' + (l.inline ? 'i' : 'm'), [l], () =>
            [...new Set(l.rows.flatMap(r => (r.spec || '').split(', ').filter(Boolean)))].sort());
    }
    v3LExport(l: V3List) {
        const plain = (c: V3Cell) => [c.pre, c.t, c.post, c.tag, c.sub].filter(Boolean).join(' ').trim();
        const rows = this.v3LRows(l).map(r => {
            const o: any = {};
            l.cols.forEach((c, i) => o[c] = r.cells[i] ? plain(r.cells[i]) : '');
            if (l.hasNote) o['Latest note'] = r.note ? r.note.t : '';
            return o;
        });
        this.downloadExcel(rows, 'Delivery_' + l.title.replace(/[^A-Za-z0-9]+/g, '_'));
    }
    v3TrackLRow = (i: number, r: V3Row) => (r.pid || r.name) + '|' + i;
    v3CloseList() { this.v3L = null; }
    /** How to build the open popup list again (set by the function that opened it). */
    private v3LRedo: (() => void) | null = null;
    /**
     * A list is a snapshot taken when it is opened. When appointments arrive after that, its specialist and last
     * appointment would stay "Not assigned" / "—", so rebuild it, keeping the user's search, filter and page.
     */
    private v3RefreshLists() {
        const keep = (o: V3List, n: V3List): V3List => ({ ...n, q: o.q, sp: o.sp, page: o.page, per: o.per });
        if (this.v3Inline) this.v3Inline = keep(this.v3Inline, this.v3BuildInline(this.v3InlineKind, this.v3Inline.sp));
        const open = this.v3L;
        if (open && this.v3LRedo) { this.v3LRedo(); this.v3L = keep(open, this.v3L!); }
    }
    v3CloseInline() { this.v3Inline = null; this.v3InlineKind = ''; }

    // ----- inline lists: funnel cards + Needs attention flags -------------------------------

    v3OpenList(kind: 'awaiting' | 'ready' | 'stuck' | 'idle' | 'care', sp = '') {
        if (this.v3Inline && this.v3InlineKind === kind && (this.v3Inline.sp || '') === sp) { this.v3CloseInline(); return; }
        this.v3Inline = this.v3BuildInline(kind, sp);
        this.v3InlineKind = kind;
        this.v3ScrollToEl('v3-listpane');
    }
    /** Stuck columns, shared by the flag's list and the Participants · Stuck tab so the two always agree. */
    private v3StuckCells(p: any): { initiated: V3Cell; last: V3Cell; days: V3Cell; subEnd: V3Cell } {
        const day = (d: any): V3Cell => ({ t: this.v3Fmt(d), k: this.toDateOrNull(d) ? '' : 'muted' });
        return {
            initiated: day(p?.initiatedtime),
            last: { t: p?.appointment || '—', sub: p?.date ? this.v3Fmt(p.date) : '' },
            days: this.v3DaysCell(this.v3NumOrNull(p?.stuckdays), 30),
            subEnd: day(p?.subscriptionend),
        };
    }
    get v3IsStuckChip(): boolean { return this.v3Chip === 'stuck' || this.v3Chip === 'notassigned'; }

    private v3BuildInline(kind: string, sp: string): V3List {
        const now = Date.now();
        const nameCell = (p: any): V3Cell => {
            const end = this.toDateOrNull(p?.subscriptionend);
            return { t: this.v3NameOf(p.profileid), k: 'name', tag: end && end.getTime() < now ? 'Sub. ended' : '', tagK: 'bad' };
        };
        const specOf = (p: any) => p?.participantproductid ? this.v3SpecialistLabel(p.participantproductid) : '';
        switch (kind) {
            case 'awaiting': {
                const rows = (this.originalData['awaitingInitiation'].data || []).map((p: any) => this.v3LRow(p.profileid, '', [
                    nameCell(p), { t: p.product || '—' },
                    p.financialdata === 'Cleared' ? { t: 'Cleared', k: 'tag-ok' } : { t: 'Not cleared', k: 'tag-bad' },
                    this.v3DaysCell(this.v3NumOrNull(p.waitingperiod), 30),
                    { t: this.mapMetaData?.[p.profileid]?.['phonenumber'] || '—', k: 'muted' },
                ], p));
                return this.v3MakeList('awaiting', 'Yet to start', '', ['Name', 'Product', 'Payment', 'Days waiting', 'Mobile'], rows, { inline: true, note: true });
            }
            case 'ready': {
                const rows = (this.originalData['readyForInitiation'].data || []).map((p: any) => {
                    const paid = this.toDateOrNull(p.lastpaymentdate);
                    const wait = paid ? this.v3DaysSince(paid) : this.v3NumOrNull(p.waitingperiod);
                    const spec = specOf(p);
                    return this.v3LRow(p.profileid, spec, [nameCell(p), { t: p.product || '—' },
                        { t: paid ? this.v3Fmt(paid) : '—', k: paid ? '' : 'muted' }, this.v3DaysCell(wait, 30), this.v3SpecCell(spec)], p);
                });
                return this.v3MakeList('ready', 'Ready to start', '', ['Name', 'Product', 'Payment cleared on', 'Waiting', 'Implementation Specialist'], rows, { inline: true });
            }
            case 'stuck': {
                const rows = (this.originalData['stuckCases'].data || []).map((p: any) => {
                    const spec = specOf(p);
                    const c = this.v3StuckCells(p);
                    return this.v3LRow(p.profileid, spec, [nameCell(p), { t: p.product || '—' },
                        c.initiated, c.last, c.days, this.v3SpecCell(spec), c.subEnd], p);
                });
                return this.v3MakeList('stuck', 'Stuck > ' + this.V3_STUCK_DAYS + ' days', '', ['Name', 'Product', 'Initiated date', 'Last appointment', 'Days stuck', 'Implementation Specialist', 'Subscription end date'], rows, { inline: true, sp });
            }
            case 'idle': {
                const rows = (this.originalData['currentJourneyInitiated'].data || []).map((p: any) => {
                    const spec = specOf(p);
                    const d = this.v3DaysSince(p.initiatedtime) ?? this.v3NumOrNull(p.waitingperiod);
                    return this.v3LRow(p.profileid, spec, [nameCell(p), { t: p.product || '—' },
                        { t: this.v3Fmt(p.initiatedtime) }, { t: d === null ? '—' : d + ' days', k: d === null ? 'muted' : 'days-mid' }, this.v3SpecCell(spec)], p);
                });
                return this.v3MakeList('idle', 'Initiated, not consuming', '', ['Name', 'Product', 'Initiated on', 'Days since', 'Implementation Specialist'], rows, { inline: true });
            }
            default: {
                const entries = [...this.v3CareEntries].sort((a, b) => (this.v3SubEnd(a.r)?.getTime() || 0) - (this.v3SubEnd(b.r)?.getTime() || 0));
                const rows = entries.map(e => {
                    const ppid = this.v3Ppid(e.r);
                    const spec = this.v3SpecialistLabel(ppid);
                    const last = this.v3Facts(ppid).last;
                    const end = this.v3SubEnd(e.r);
                    const left = end ? Math.max(0, Math.ceil((end.getTime() - now) / 86400000)) : null;
                    return this.v3LRowR(e.r, spec, [
                        { t: this.v3NameOf(e.r.profileid), k: 'name' }, { t: this.getCardName(e.cardId) },
                        { t: this.v3StageOf(e.cardId, e.r), sub: 'Last appt. ' + (last ? this.v3Fmt(last) : 'none yet') },
                        { ...this.v3DaysCell(left, 30, true), t: left === null ? '—' : left + ' days left', sub: end ? this.v3Fmt(end) : '' },
                        this.v3SpecCell(spec)]);
                });
                return this.v3MakeList('care', 'Care Queue', 'DFU participants still active whose subscription ends in the next ' + this.V3_CARE_DAYS + ' days. Soonest first.',
                    ['Name', 'Product', 'Where they are', 'Subscription ends', 'Implementation Specialist'], rows, { inline: true });
            }
        }
    }

    // ----- Product pipeline cells -----------------------------------------------------------

    /** Where each enrolment of one product is now: Yet to start / Pre-process / D&I / Completed. */
    private v3StageMap(cardId: string): Map<string, string> {
        return this.v3Memo('stage:' + cardId, this.v3Deps, () => {
            const f = this.getCardFunnel(cardId);
            const m = new Map<string, string>();
            (f.awaiting || []).forEach((r: any) => m.set(this.v3Ppid(r), 'Yet to start'));
            [...(f.initiatedNow || []), ...(f.ongoing || [])].forEach((r: any) => m.set(this.v3Ppid(r), this.v3PhaseLabel(r) || 'No status'));
            (f.completed || []).forEach((r: any) => m.set(this.v3Ppid(r), 'Completed'));
            return m;
        });
    }
    private v3StageOf(cardId: string, r: any): string {
        const hit = this.v3StageMap(cardId).get(this.v3Ppid(r));
        if (hit) return hit;
        const st = (r?.status || '').toString().toLowerCase().trim();
        return this.v3PhaseLabel(r) || (st === 'completed' ? 'Completed' : 'No status');
    }

    v3OpenProd(cardId: string, k: string, ev?: Event) {
        ev?.stopPropagation();
        this.v3LRedo = () => this.v3OpenProd(cardId, k);
        const name = this.getCardName(cardId);
        const f = this.getCardFunnel(cardId);
        const ppidSpec = (r: any) => this.v3SpecialistLabel(this.v3Ppid(r));
        const ne = new Set(this.getCardGroupedNotEligible(cardId).map((r: any) => this.v3Ppid(r)));
        const par = new Set(this.getCardGroupedParallel(cardId).map((r: any) => this.v3Ppid(r)));
        const ended = new Set(this.getCardGroupedNonActive(cardId).map((r: any) => this.v3Ppid(r)));
        const typeRow = (r: any): V3Row => {
            const id = this.v3Ppid(r);
            const isPar = par.has(id);
            const isNe = ne.has(id) || isPar;
            const stage = isNe ? null : this.v3StageMap(cardId).get(id);
            const spec = ppidSpec(r);
            return this.v3LRowR(r, spec, [
                { t: this.v3NameOf(r.profileid), k: 'name' },
                { t: isPar ? 'Parallel product' : isNe ? 'Not eligible' : this.v3HowOf(r) },
                isPar ? { t: this.ongoingParallelFor(r.profileid, r?.productref?.id) }
                : isNe ? (ended.has(id) ? { t: 'Sub. ended', k: 'tag-bad' } : { t: '—', k: 'muted' })
                    : stage ? { t: stage } : { t: 'In no stage', k: 'bad' },
                this.v3SpecCell(spec)]);
        };
        const stageRow = (r: any, stage: string, since: any): V3Row => {
            const spec = ppidSpec(r);
            return this.v3LRowR(r, spec, [{ t: this.v3NameOf(r.profileid), k: 'name' }, { t: stage }, { t: this.v3Fmt(since) }, this.v3SpecCell(spec)]);
        };
        const C = ['Name', 'Type', 'Stage now', 'Implementation Specialist'];
        const S = ['Name', 'Stage', 'Since', 'Implementation Specialist'];
        const typed = (title: string, what: string, recs: any[]) =>
            this.v3MakeList('prod-' + k, title, name + ' · ' + what, C, recs.map(typeRow));
        let l: V3List;
        switch (k) {
            case 'tot': l = typed('All participants', 'Eligible + Not eligible + Parallel product.', this.getCardGroupedAll(cardId)); break;
            case 'par': {
                const rows = this.getCardGroupedParallel(cardId).map((r: any) => this.v3LRowR(r, '', [
                    { t: this.v3NameOf(r.profileid), k: 'name' }, { t: this.v3HowOf(r) },
                    { t: this.ongoingParallelFor(r.profileid, r?.productref?.id) }]));
                l = this.v3MakeList('prod-par', 'Parallel product', name + ' · Not started on this product because another product is running. They start this one when that ends.',
                    ['Name', 'Type', 'Running now'], rows); break;
            }
            case 'ne': {
                const rows = this.getCardGroupedNotEligible(cardId).map((r: any) => this.v3LRowR(r, '', [
                    { t: this.v3NameOf(r.profileid), k: 'name' }, { t: this.v3HowOf(r) }, this.v3WhyCell(r)]));
                l = this.v3MakeList('prod-ne', 'Not eligible', name + ' · Bought it but cannot start it yet. ✗ = still to be cleared. When all four are ✓, they become Eligible.',
                    ['Name', 'Type', 'Why not eligible'], rows); break;
            }
            case 'elig': l = typed('Eligible', 'Purchased + Bonus + Add-on: people who can take this product now.', this.getCardGroupedFiltered(cardId)); break;
            case 'pu': l = typed('Purchased', 'Bought this product.', this.getCardGroupedPurchased(cardId)); break;
            case 'bo': l = typed('Bonus', 'Got this product as a bonus.', this.getCardGroupedBonus(cardId)); break;
            case 'ad': l = typed('Add-on', 'Got this product as an add-on.', this.getCardGroupedAddons(cardId)); break;
            case 'se': l = typed('Subscription ended', 'Their subscription has ended, so they are not eligible now.', this.getCardGroupedNonActive(cardId)); break;
            case 'ns': {
                const rows = (f.awaiting || []).map((r: any) => stageRow(r, 'Yet to start', r.tentativestart || r.subscriptionstart));
                l = this.v3MakeList('prod-ns', 'Yet to start', name + ' · No status yet and ready to initiate. Initiated people are under Pre-process.', S, rows); break;
            }
            case 'pre': {
                const rows = this.v3PreOf(f).map((r: any) => stageRow(r, 'Pre-process', r?.statusdate?.initiated || this.v3OngoingDate(r)));
                l = this.v3MakeList('prod-pre', 'Pre-process', name + ' · initiated, started or ongoing, with nothing booked or attended from Diagnostics on (forms, VideoAsks or not started yet).', S, rows); break;
            }
            case 'dni': {
                const rows = this.v3DniOf(f).map((r: any) => stageRow(r, 'D&I', this.v3OngoingDate(r)));
                l = this.v3MakeList('prod-dni', 'D&I', name + ' · any activity from Diagnostics on: a session booked or attended.', S, rows); break;
            }
            case 'snz': {
                const rows = this.v3PhaseOf(f, 'snooze').map((r: any) => stageRow(r, 'Snooze mode', r?.modedate || this.v3OngoingDate(r) || r?.statusdate?.initiated));
                l = this.v3MakeList('prod-snz', 'Snooze mode', name + ' · initiated or in delivery, product mode is Snooze Mode.', S, rows); break;
            }
            case 'done': {
                const recs = f.completed || [];
                const c = (t: string) => recs.filter((r: any) => this.v3HowOf(r) === t).length;
                const rows = recs.map((r: any) => {
                    const spec = ppidSpec(r);
                    return this.v3LRowR(r, spec, [{ t: this.v3NameOf(r.profileid), k: 'name' }, { t: this.v3HowOf(r) },
                        { t: this.v3Fmt(r?.statusdate?.completed) }, this.v3SpecCell(spec)]);
                });
                l = this.v3MakeList('prod-done', 'Completed', name + ' · every completed cycle in the period. ' + c('Purchased') + ' purchased · '
                    + c('Bonus') + ' bonus · ' + c('Add-on') + ' add-on.', ['Name', 'How they got it', 'Completed on', 'Implementation Specialist'], rows); break;
            }
            case 'es': {
                const rows = this.v3CardEnding90List(cardId).map((r: any) => {
                    const spec = ppidSpec(r);
                    return this.v3LRowR(r, spec, [{ t: this.v3NameOf(r.profileid), k: 'name' }, { t: this.v3StageOf(cardId, r) },
                        { t: this.v3Fmt(this.v3SubEnd(r)) }, this.v3SpecCell(spec)]);
                });
                l = this.v3MakeList('prod-es', 'Subscription ending ≤ ' + this.V3_CARE_DAYS + ' days', name + ' · subscription ends in the next ' + this.V3_CARE_DAYS + ' days.',
                    ['Name', 'Where they are', 'Subscription ends', 'Implementation Specialist'], rows); break;
            }
            default: return;
        }
        this.v3L = l;
    }

    // ----- funnel cards + Ongoing-by-product numbers ---------------------------------------

    v3OpenFun(k: 'deliv' | 'done' | 'ongo', cardId?: string, ev?: Event) {
        ev?.stopPropagation();
        this.v3LRedo = () => this.v3OpenFun(k, cardId);
        const ids = cardId ? [cardId] : this.v3AllCardIds;
        const scope = cardId ? this.getCardName(cardId) : 'all products';
        const rows: V3Row[] = [];
        for (const id of ids) {
            const f = this.getCardFunnel(id);
            const recs = k === 'done' ? (f.completed || []) : (f.ongoing || []);
            for (const r of recs) {
                const ppid = this.v3Ppid(r);
                const spec = this.v3SpecialistLabel(ppid);
                const nm: V3Cell = { t: this.v3NameOf(r.profileid), k: 'name' };
                const prod: V3Cell = { t: this.getCardName(id) };
                if (k === 'deliv') {
                    const last = this.v3Facts(ppid).last;
                    rows.push(this.v3LRowR(r, spec, [nm, prod, { t: this.v3PhaseLabel(r) || 'D&I' },
                        { t: last ? this.v3Fmt(last) : '—', k: last ? '' : 'muted' }, this.v3SpecCell(spec)]));
                } else if (k === 'done') {
                    rows.push(this.v3LRowR(r, spec, [nm, prod, { t: this.v3Fmt(r?.statusdate?.completed) }, this.v3SpecCell(spec)]));
                } else {
                    rows.push(this.v3LRowR(r, spec, [nm, prod, { t: this.v3Fmt(this.v3OngoingDate(r)) }, this.v3SpecCell(spec)]));
                }
            }
        }
        if (k === 'deliv') {
            this.v3L = this.v3MakeList('fun-deliv', 'In delivery', 'Everyone being delivered now: Pre-process (Started) + D&I (Ongoing) · ' + scope + ' · Now',
                ['Name', 'Product', 'Stage', 'Last appointment', 'Implementation Specialist'], rows);
        } else if (k === 'done') {
            this.v3L = this.v3MakeList('fun-done', 'Delivered', 'Products completed in the chosen period (' + this.v3ScopeLabel + '), counted by completion date · ' + scope,
                ['Name', 'Product', 'Completed on', 'Implementation Specialist'], rows, { empty: 'No completion dates recorded in this period. Try “All time”.' });
        } else {
            this.v3L = this.v3MakeList('fun-ongo', 'Ongoing', 'In delivery now · ' + scope + ' · Now', ['Name', 'Product', 'Since', 'Implementation Specialist'], rows);
        }
    }

    // ----- delivery speed: per product ------------------------------------------------------

    v3OpenSpeed(k: 't1' | 't2', ev?: Event) {
        ev?.stopPropagation();
        this.v3LRedo = () => this.v3OpenSpeed(k);
        const rows: V3Row[] = this.v3PipelineCardIds.map(id => {
            const s = this.v3CardStats(id);
            const d = k === 't1' ? s.initToStart : s.startToDone;
            const has = d > 0;
            return {
                name: s.name, pid: '', spec: '', note: null, cells: [{ t: s.name, k: 'name' },
                has ? { t: d + 'd', k: 'strong' } : { t: '—', k: 'muted' }, has ? { t: 'Both dates', k: 'tag-ok' } : { t: 'Missing', k: 'tag-warn' }],
            };
        });
        this.v3L = this.v3MakeList('speed-' + k, k === 't1' ? 'Initiate → start: initiated → first appointment booked' : 'Start → done: first appointment booked → completed',
            'Average days, worked out per product. Only products that record both dates count — “No dates” products are left out of the average.',
            ['Product', 'Days', 'Dates recorded'], rows, { note: false });
    }

    // ----- weekly report tiles --------------------------------------------------------------

    v3OpenWeek(kind: 'seen' | 'completed' | 'cancelled' | 'booked') {
        this.v3LRedo = () => this.v3OpenWeek(kind);
        const now = Date.now();
        let src = this.v3WeekRows;
        if (kind === 'seen') {
            const seen = new Set<string>();
            src = src.filter(r => r.statusKey === 'completed' && !seen.has(r.name) && !!seen.add(r.name));
        } else if (kind === 'booked') src = src.filter(r => r.statusKey === 'booked' && r.start.getTime() > now);
        else src = src.filter(r => r.statusKey === kind);
        const when = (d: Date) => d.toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short' }) + ', '
            + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
        const rows: V3Row[] = [...src].sort((a, b) => a.start.getTime() - b.start.getTime()).map(r => ({
            name: r.name || '—', pid: '', spec: r.apptSpecialist || '', note: null, cells: [
                { t: r.name || '—', k: 'name' }, { t: r.stage || '—' }, { t: when(r.start) },
                { t: r.status, k: r.statusKey === 'completed' ? 'tag-ok' : r.statusKey === 'cancelled' ? 'tag-bad' : 'tag-pri' },
                this.v3SpecCell(r.apptSpecialist || '')],
        }));
        const titles = { seen: 'Participants seen this week', completed: 'Completed this week', cancelled: 'Cancelled this week', booked: 'Booked ahead this week' };
        this.v3L = this.v3MakeList('week-' + kind, titles[kind],
            this.getCardName(this.weeklyReportCardId) + ' · ' + this.v3Fmt(this.v3WeekFrom) + ' – ' + this.v3Fmt(this.v3WeekTo) + '.',
            ['Participant', 'Appointment', 'When', 'Status', 'Implementation Specialist'], rows, { note: false });
    }

    // =====================================================================================
    // PARTICIPANTS tab — design "action" lists (Why it needs action / Owner / Latest note)
    // =====================================================================================

    v3PJourney = '';
    readonly V3_ACT_CHIPS = ['needs', 'ready', 'payment', 'idle', 'stuck', 'notassigned', 'care', 'care30', 'awaiting'];
    get v3IsActChip(): boolean { return this.V3_ACT_CHIPS.includes(this.v3Chip); }
    readonly V3_CHIP_TIPS: { [k: string]: string } = {
        all: 'Every DFU participant per product. Filter here and check the numbers against the Product pipeline.',
        nostatus: 'In none of the stages on this screen: eligible but not ready to start (customer or finance status, or another active product), or a status this screen does not know.',
        completed: 'Completed cycles per product in the period, split by how they got the product.',
        needs: 'Everyone in the four action lists below, worst first.',
        ready: 'Bought, payment cleared, product not initiated yet. Onboarded people waiting longest come first; not onboarded yet come last.',
        payment: 'Bought, product not initiated, payment not cleared. Sales/finance follow up before delivery can start.',
        idle: 'Product initiated, but no session has happened yet.',
        stuck: 'In delivery, but no session for more than 7 days and nothing booked ahead.',
        notassigned: 'Stuck, and no Implementation Specialist on any of their sessions.',
        indelivery: 'Everyone being delivered now: Pre-process (initiated, nothing from Diagnostics on yet) plus D&I (a session from Diagnostics on).',
        care: 'DFU participants still active whose subscription ends in the next 90 days.',
        care30: 'DFU participants still active whose subscription ends in the next 30 days.',
        awaiting: 'Bought the product, but it is not initiated yet. Payment status shown per person.',
    };
    readonly V3_ACT_LABEL: { [k: string]: string } = {
        ready: 'Ready to initiate', payment: 'Payment follow-up', idle: 'Not consuming', stuck: 'Stuck', care: 'Care Queue', awaiting: 'Yet to start',
    };

    /** Why one cohort row needs action, how bad (actD, for "worst first") and its journey. */
    private v3ActOf(kind: string, p: any): any {
        const journey = p?.journey || p?.activejourney || this.mapjourneyname?.[this.mapMetaData?.[p?.profileid]?.['activejourney']] || '';
        const onb = this.toDateOrNull(p?.onboardedtime);
        const onbDays = onb ? this.v3DaysSince(onb) : null;
        let why: V3Cell, d = 0, k = kind;
        if (kind === 'awaiting') k = p?.financialdata === 'Cleared' ? 'ready' : 'payment';
        if (k === 'ready') {
            const w = this.v3NumOrNull(p?.waitingperiod) ?? onbDays;
            d = onb ? (w ?? 0) : -1;
            why = onb && w !== null ? { pre: 'Onboarded, waiting ', t: w + ' days', k: w < 30 ? 'days-mid' : 'days' } : { t: 'Not onboarded yet', k: 'muted' };
        } else if (k === 'payment') {
            d = onbDays ?? 0;
            why = { t: 'Payment not cleared', k: 'tag-bad', post: onbDays !== null ? 'onboarded ' + onbDays + ' days ago' : '' };
        } else if (k === 'idle') {
            d = this.v3DaysSince(p?.initiatedtime) ?? this.v3NumOrNull(p?.waitingperiod) ?? 0;
            why = { pre: 'Initiated ', t: d + ' days', k: d < 14 ? 'days-mid' : 'days', post: 'ago, no session yet' };
        } else if (k === 'stuck') {
            d = this.v3NumOrNull(p?.stuckdays) ?? 0;
            why = { pre: 'No session for ', t: d + ' days', k: d < 30 ? 'days-mid' : 'days', sub: p?.appointment ? 'Last: ' + p.appointment + (p?.date ? ' · ' + this.v3Fmt(p.date) : '') : '' };
        } else {
            const end = this.v3SubEnd(p);
            const left = end ? Math.max(0, Math.ceil((end.getTime() - Date.now()) / 86400000)) : 0;
            d = 1000 - left;
            why = { pre: 'Subscription ends in ', t: left + ' days', k: left > 30 ? 'days-mid' : 'days', sub: end ? this.v3Fmt(end) : '' };
        }
        return { journey, actKind: k, actWhy: why, actD: d, actSrc: p, stuckCells: k === 'stuck' ? this.v3StuckCells(p) : null, note: this.v3NoteOf(p?.profileid) };
    }
    get v3JourneyOptions(): string[] {
        return this.v3Memo('journeyOpts:' + this.v3Chip, [...this.v3Deps, this.v3Chip], () =>
            [...new Set(this.v3ChipRows(this.v3Chip).map(r => r.journey).filter(Boolean))].sort());
    }
    get v3NoOwnerCount(): number {
        return this.v3Memo('noOwner', [this.v3FilteredRows], () => this.v3FilteredRows.filter(r => !r.specialist).length);
    }
    get v3AnyPFilter(): boolean { return !!(this.v3PSearch || this.v3PProduct || this.v3PHow || this.v3PStatus || this.v3PSpecialist || this.v3PJourney); }
    v3ClearPFilters() { this.v3PSearch = this.v3PProduct = this.v3PHow = this.v3PStatus = this.v3PSpecialist = this.v3PJourney = ''; this.v3PPage = 1; }

    /** "All participants" status chips (design popchips): click filters the list to that status. */
    readonly V3_POP_CHIPS = ['Eligible', 'Not eligible', 'Yet to start', 'Pre-process', 'D&I', 'Parallel product', 'Snooze mode', 'No status', 'Completed'];
    v3PopCount(k: string): number {
        return this.v3Memo('pop:' + k, this.v3Deps, () => {
            const rows = this.v3ChipRows('all');
            return k === 'Eligible' ? rows.filter(r => r.eligible && r.status !== 'Completed').length : rows.filter(r => r.status === k).length;
        });
    }
    v3TogglePop(k: string) { this.v3PStatus = this.v3PStatus === k ? '' : k; this.v3PPage = 1; }

    /** Completed tab: per-product split by how they got it (design comp-t). */
    get v3CompTable(): { product: string; c: { [k: string]: number }; total: number }[] {
        return this.v3Memo('compT', this.v3Deps, () => {
            const by = new Map<string, any>();
            for (const r of this.v3ChipRows('completed')) {
                const e = by.get(r.product) || { product: r.product, c: { Purchased: 0, Bonus: 0, 'Add-on': 0 }, total: 0 };
                if (e.c[r.how] !== undefined) e.c[r.how]++;
                e.total++;
                by.set(r.product, e);
            }
            return [...by.values()].sort((a, b) => b.total - a.total);
        });
    }
    v3CompTotal(k: string): number { return this.v3CompTable.reduce((s, e) => s + (k === 'total' ? e.total : e.c[k] || 0), 0); }
    v3PickComp(product: string, how: string) { this.v3PProduct = product; this.v3PHow = how; this.v3PPage = 1; }
    v3AddNote(r: any) { if (r?.actSrc) this.addNotes(r.actSrc); }

    // =====================================================================================
    // SPECIALIST LOAD — design ledger (detail) + sheet view, product colour key
    // =====================================================================================

    v3SpecView: 'detail' | 'map' = 'detail';
    private readonly V3_PALETTE = ['#2A78D6', '#EB6834', '#1BAF7A', '#E0A500', '#8E7CC3', '#D6457A', '#3AA6B9', '#7A8B99', '#5C6BC0', '#A1887F'];
    v3ProdColor(name: string): string {
        const i = this.v3SpecProductChips.findIndex(p => p.name === name);
        return this.V3_PALETTE[(i < 0 ? 0 : i) % this.V3_PALETTE.length];
    }
    v3SpecKpi(k: 'all' | 'notbooked' | 'stuck') { this.v3SpecFilter = k; this.v3SpecOpen = null; }
    v3NextLabel(p: any): { t: string; k: string } {
        if (p.next) return { t: 'Booked ' + this.v3Fmt(p.next), k: 'ok' };
        if (p.stuck) return { t: 'Stuck ' + p.idleDays + ' days', k: 'bad' };
        return { t: 'Not booked', k: '' };
    }

    // ----- person panel (design: stage card / row → "Next step · Where they are · Key facts · Why they show here") -----

    v3Prof: { items: any[]; i: number; col: string; kind: 'sched' | 'wait' | 'plan' | 'card' } | null = null;
    v3ProfAppts: any[] | null = null;
    readonly V3_STEPS = ['Paid', 'Initiated', 'Onboarding', 'Diagnostics', 'Implementation', 'Review', 'Completed'];

    /** Open the panel for one stage card; ‹ › walk the other cards of the same column. */
    v3OpenPerson(card: any, col: string, kind: 'sched' | 'wait' | 'plan' | 'card', items: any[] | null | undefined, ev?: Event) {
        if (ev && (ev.target as HTMLElement)?.closest?.('button')) return;   // the card's own buttons keep working
        const list = (items && items.length) ? [...items] : [card];
        this.v3Top = this.v3BarBottom();
        this.v3Prof = { items: list, i: Math.max(0, list.indexOf(card)), col, kind };
        this.v3LoadProfAppts();
    }
    v3ProfStep(d: number) {
        if (!this.v3Prof) return;
        const i = Math.min(this.v3Prof.items.length - 1, Math.max(0, this.v3Prof.i + d));
        if (i === this.v3Prof.i) return;
        this.v3Prof = { ...this.v3Prof, i };
        this.v3LoadProfAppts();
    }
    v3CloseProf() { this.v3Prof = null; this.v3ProfAppts = null; }
    @HostListener('document:keydown', ['$event'])
    v3ProfKeys(e: KeyboardEvent) {
        if (!this.v3Prof || /INPUT|TEXTAREA|SELECT/.test((document.activeElement as HTMLElement)?.tagName || '')) return;
        if (e.key === 'ArrowRight') this.v3ProfStep(1);
        else if (e.key === 'ArrowLeft') this.v3ProfStep(-1);
        else if (e.key === 'Escape') this.v3CloseProf();
    }

    private v3ProfEnrolment(card: any): string { return card?.enrolmentid || card?.participantproductid || card?.docid || ''; }

    /** The person's appointments for the history list (read-only; cached ones first). */
    private async v3LoadProfAppts() {
        const card = this.v3Prof?.items[this.v3Prof.i];
        const pp = this.v3ProfEnrolment(card);
        this.v3ProfAppts = this.v3Appts.get(pp) || null;
        if (this.v3ProfAppts || !pp) return;
        try {
            const snap = await runInInjectionContext(this.injector, () =>
                getDocs(query(collection(this.firestore, 'appointments'), where('participantproductid', '==', pp))));
            if (this.v3ProfEnrolment(this.v3Prof?.items[this.v3Prof!.i]) !== pp) return;   // moved on meanwhile
            this.v3ProfAppts = snap.docs.map(d => d.data());
        } catch { this.v3ProfAppts = []; }
        this.cdr.markForCheck();
    }

    private v3StepOf(col: string, status: string): number {
        const c = (col || '').toLowerCase();
        if (/celebration|completion|completed/.test(c)) return 6;
        if (/review|report|post video/.test(c)) return 5;
        if (/implementation/.test(c)) return 4;
        if (/diagnostic/.test(c)) return 3;
        if (/onboarding|pre-process|pre video|form|aspiration|atc|wishlist|impact|request/.test(c)) return 2;
        const st = (status || '').toLowerCase();
        return st === 'completed' ? 6 : st === 'ongoing' ? 4 : st === 'initiated' ? 1 : 0;
    }

    get v3ProfModel(): any {
        const P = this.v3Prof;
        if (!P) return null;
        return this.v3Memo('prof', [P, P.i, this.v3ProfAppts, this.v3ApptVersion], () => {
            const card = P.items[P.i];
            const pp = this.v3ProfEnrolment(card);
            const rec = (this.allMatchedProductsRaw || []).find((r: any) => r?.docid === pp)
                || (this.everyProductRecordRaw || []).find((r: any) => r?.docid === pp) || card;
            const pid = card?.profileid || card?.clientid || rec?.profileid || this.getStageModalProfileId(card);
            const name = this.mapMetaData?.[pid]?.['name'] || pid || 'Participant';
            const productId = rec?.productref?.id;
            const product = (productId && (this.mapProductName?.[productId] || this.mapProduct?.[productId])) || this.selectedProductLabel || '';
            const status = this.stageCardStatus(rec?.status ? rec : card).toLowerCase();
            const day = 86400000, now = Date.now();
            const when = P.kind === 'sched' ? this.toDateOrNull(card?.scheduledSlot || card?.starttime) : null;
            const tentative = this.toDateOrNull(card?.tentativestart || rec?.tentativestart);
            const plan = !when && !!tentative && (!status || status === 'initiated');
            const late = plan && tentative!.getTime() < now;
            const step = plan ? 1 : this.v3StepOf(P.col, status);
            const spec = pp ? this.v3SpecialistLabel(pp) : '';
            const appts = (this.v3ProfAppts || []).map(a => {
                const st = this.toDateOrNull(a['starttime']);
                const tag = a['cancelled'] === true ? 'Cancelled' : a['attended'] ? 'Attended' : st && st.getTime() > now ? 'Booked' : 'Missed';
                return { t: this.resolveAppointmentType(a) || 'Appointment', d: st, tag };
            }).filter(a => a.d).sort((a, b) => b.d!.getTime() - a.d!.getTime());
            const lastHeld = appts.find(a => a.tag === 'Attended');
            // Soonest session already booked. A 'wait' card waits for its own stage's booking, so another one does not count.
            const booked = P.kind === 'card' ? [...appts].reverse().find(a => a.tag === 'Booked') : undefined;
            const subEnd = this.v3SubEnd(rec);
            const facts: [string, string, boolean][] = [];
            if (plan) {
                const n = Math.abs(Math.round((now - tentative!.getTime()) / day));
                facts.push(['Planned start', this.v3Fmt(tentative), late], [late ? 'Late by' : 'Starts in', n + ' day' + (n === 1 ? '' : 's'), late]);
            } else if (when) {
                facts.push(['Next appointment', this.v3Fmt(when) + ', ' + when.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }), false], ['Stage', P.col, false]);
            } else {
                facts.push(['Status', status ? status[0].toUpperCase() + status.slice(1) : 'No status', !status], ['Stage', P.col, false]);
            }
            if (lastHeld) facts.push(['Last appointment', this.v3Fmt(lastHeld.d) + ' · Attended', false]);
            if (subEnd) {
                const left = Math.round((subEnd.getTime() - now) / day);
                facts.push(['Subscription ends', left < 0 ? 'Ended ' + this.v3Fmt(subEnd) : this.v3Fmt(subEnd) + ' · ' + left + 'd left', left <= 30]);
            }
            const needsSpec = !plan && step >= 3 && status !== 'completed' && !spec;
            let next: [string, boolean, boolean];   // [text, red, show Book appointment]
            if (late) next = ['Initiate now — the planned start has passed.', true, false];
            else if (plan) next = ['Nothing to do yet. Initiate on the planned start date.', false, false];
            else if (status === 'completed' || step === 6 && P.kind !== 'sched' && P.kind !== 'wait') next = ['Delivered. Nothing to do.', false, false];
            else if (when) next = ['Appointment booked for ' + this.v3Fmt(when) + '. Nothing to do now.', false, false];
            else if (needsSpec) next = ['No Implementation Specialist on their appointments yet, so the stage cannot move.', true, true];
            else if (booked) next = [booked.t + ' booked for ' + this.v3Fmt(booked.d) + '. Nothing to do now.', false, false];
            else next = ['Book their ' + P.col + ' appointment.', false, true];
            return {
                card, pp, name, product, step, spec, facts, appts, next,
                initials: String(name).split(' ').filter(Boolean).map((w: string) => w[0]).join('').slice(0, 2).toUpperCase(),
                where: plan ? 'Planned start · ' + P.col : 'Stage · ' + P.col,
                red: late || needsSpec, plan,
                why: plan ? 'Product not started yet; planned start is ' + this.v3Fmt(tentative) + '.'
                    : 'Shown under ' + P.col + ' on the ' + (product || 'product') + ' stage board.',
            };
        });
    }
}

/** One cell of a v3 list: text plus optional styling, a prefix/suffix, a small tag and a second line. */
type V3CellKind = '' | 'name' | 'strong' | 'muted' | 'bad' | 'tag' | 'tag-ok' | 'tag-bad' | 'tag-warn' | 'tag-pri' | 'days' | 'days-mid';
interface EiStep {
    key: string; col: string; kind: 'appt' | 'form' | 'va'; nth: number;
    type?: string; form?: string; formId?: string; videos?: { id: string; title: string }[];
}
interface EiSequence { key: string; label: string; tip?: string; steps: EiStep[]; options: Set<string>; firstOf: Set<string>; }
type V3Phase = 'snooze' | 'dni' | 'pre' | 'yet';
interface V3Check { label: string; ok: boolean; detail: string; }
interface V3Cell { checks?: V3Check[]; t: string; k?: V3CellKind; pre?: string; post?: string; sub?: string; tag?: string; tagK?: string; }
interface V3Note { t: string; sub: string; }
interface V3Row { name: string; pid: string; spec: string; cells: V3Cell[]; note: V3Note | null; src?: any; rec?: any; }
interface V3List {
    key: string; title: string; what: string; cols: string[]; rows: V3Row[]; specCol: number; hasNote: boolean;
    empty: string; q: string; sp: string; page: number; per: number; inline: boolean;
}
