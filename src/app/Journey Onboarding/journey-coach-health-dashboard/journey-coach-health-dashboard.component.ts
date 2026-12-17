import { Component, OnInit, ViewChild, ElementRef, HostListener, signal, computed, ChangeDetectorRef } from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import {
  Firestore, collection, query, where, getDocs, doc, getDoc, addDoc, setDoc, serverTimestamp,
  orderBy, startAfter, limit, documentId, getCountFromServer, QueryDocumentSnapshot, writeBatch
} from '@angular/fire/firestore';
import { Auth, authState } from '@angular/fire/auth';
import { firstValueFrom } from 'rxjs';
import { take } from 'rxjs/operators';
import { environment } from '../../../environments/environment';
import { MatTableModule, MatTableDataSource } from '@angular/material/table';
import { MatPaginator, MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatSort, MatSortModule } from '@angular/material/sort';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatChipsModule } from '@angular/material/chips';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatMenuModule } from '@angular/material/menu';
import { MatCardModule } from '@angular/material/card';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatNativeDateModule } from '@angular/material/core';
import { AuthguardService } from '../../authguard.service';
import { computeHealth, normalizeTier, recencyScore, HealthState, ParticipantSignals } from './health-score.engine';
import { LogCallDialogComponent, LogCallResult } from './log-call-dialog.component';
import { SetHealthStateDialogComponent, SetHealthStateResult } from './set-health-state-dialog.component';
import { exportXlsx, fmtExportDate } from './export-xlsx';
import { NameSearchPipe } from './name-search.pipe';
import { ParticipantSlideoverComponent, SlideoverData, SlideoverActivityItem, SlideoverLogPayload, SlideoverFollowUp } from './participant-slideover.component';
import { ProfilePictureComponent } from '../../ProfilePicture/profile-picture/profile-picture.component';
import { JourneycoachDashboardComponent } from '../journeycoach-dashboard/journeycoach-dashboard.component';
import { JcEvprepBoardComponent } from '../jc-evprep-board/jc-evprep-board.component';
import {
  CoachHealthState, ActivityType, COACH_HEALTH_OPTIONS,
  coachHealthLabel, coachHealthStateClass, normalizeCoachHealth,
} from './coach-health.types';

/**
 * Journey Coach - Health Dashboard (Phase 1.5 + Phase-2 wiring prepped).
 * Triage-and-act board: rows ranked by a transparent priority, with reason/next-action,
 * log-touchpoint write-back, planning levers, clickable KPIs and CSV export.
 *
 * Phase-2 Health Score (Sad/Neutral/Happy/Evangelist) is WIRED but GATED behind
 * SHOW_HEALTH=false — it computes from whatever signals are currently available (sparse
 * until instrumentation lands) and is NOT displayed until calibration. Flip SHOW_HEALTH
 * to true only after weights/bands are calibrated. No fake scores shown meanwhile.
 */
interface PortfolioRow {
  profileid: string;
  name: string;
  number: string | null;
  email: string | null;
  coachname: string;
  coachedby?: any;                  // raw coachedby ref (real coach OR stale non-journeycoach id) — kept so the Unassign action stays available when coachNameFor resolves the name to '—' (doc item 2)
  journeyname: string;
  atcmodel: string | null;
  productType: ProductType;        // ecosystem / dfu / gifts / other (derived from journey.type)
  journeystatus: string;
  subscriptionend: Date | null;
  purchasedate: Date | null;
  customerstatus: string | null;
  financialstatus: string | null;
  opportunities: string[];
  opportunitiesConsumed: string[];
  totalpurchasevalue: number | null;
  balance: number | null;
  emi: number | null;
  lastcoachdate: Date | null;
  daysSinceCoach: number | null;
  daysToRenewal: number | null;
  openTickets: number;
  onboarded: boolean;
  goingQuiet: boolean;
  // global participant flag (star) — mirrors the `flagged` set in healthtracker_flag
  flagged: boolean;
  llCritical?: boolean;             // unresolved A&H love-letter / ask-A&H critical tag (doc item 5)
  llAttention?: boolean;            // unresolved A&H needs-attention (tagged) tag
  llOpportunity?: boolean;          // unresolved A&H opportunity tag (surfaced only; not attention)
  renewalWindow: boolean;
  // subscription-based active flag: the participant has >=1 journey-product whose subscriptionend
  // is in the future (daysToRenewal >= 0). Active/Inactive counting + levers key off THIS, not
  // customerstatus (which is empty on pjp — the prior bug). customerstatus stays for the Status pill.
  subActive: boolean;
  lapsed: boolean;
  notStarted: boolean;
  priority: number;
  priorityBand: 'High' | 'Medium' | 'Low';
  reason: string;
  naReasons?: string[];
  pjpIds: string[];              // journey-product doc ids for this participant (for assignment writes)
  recentEventRequest: { eventName: string; date: Date | null; status: string } | null;
  // Coach-set Health State (manual coach assessment, separate from customerstatus)
  coachHealthState: { state: CoachHealthState; note: string; date: Date | null } | null;
  // Phase-2 (gated)
  healthState: HealthState | null;
  healthCoverage: number;
}

type Lever = 'all' | 'active' | 'goingQuiet' | 'renewalWindow' | 'lapsed' | 'notStarted' | 'inactive' | 'tickets' | 'flagged' | 'needsAttention';

/** One coach's card in the Coaches view — every stat derived from real loaded data (no fabrication). */
interface CoachCard {
  coachId: string;
  coachName: string;
  caseload: number;     // distinct participants assigned to this coach (scoreboard baseSize)
  activeCaseload: number;   // of those, customerstatus == active (doc item 9: "total active caseload")
  jc: {                     // sessions RUN by this coach (appointments.hosts), not assignments
    doneToday: number; doneWeek: number; doneMonth: number;
    dueToday: number; dueWeek: number; pending: number; overdue: number;
  };
  needToday: number;    // this coach's rows matching the needs-attention predicate
  goingQuiet: number;   // this coach's going-quiet rows
  flagged: number;      // this coach's flagged rows
  handled: number;      // touchpoints this coach logged TODAY (0 if not derivable)
  queue: PortfolioRow[]; // real top-of-queue people (topQueueForCoach)
}

type DashboardView = 'summary' | 'base' | 'scoreboard' | 'worklist';

/** A clickable number on a coach card — each maps to a concrete list of people. */
type CoachMetric = 'caseload' | 'active' | 'needToday' | 'goingQuiet' | 'flagged'
  | 'doneToday' | 'doneWeek' | 'doneMonth' | 'dueToday' | 'dueWeek' | 'pending' | 'overdue';

/** One completed JC: an `appointments` doc with journeycoach == true AND attended == true.
 *  `coachId` is the first entry of the doc's `hosts[]` — the coach who ran the session. */
interface JcDoneEvent { profileid: string; coachId: string | null; ms: number; onboarding?: boolean; }
/** Overall Summary · Sales by Journey row (counts of the dashboard's Gross New / Upgrade / Add-on sets). */
interface OvSalesRow { id: string; name: string; newN: number; upN: number; addN: number; total: number; }
/** Overall Summary · Planned journey: one `participantplanning` doc reduced to what the grid needs. */
interface OvPlanDoc { profileid: string; ym: string; solarvoice: boolean; eiflix: boolean; generalcontent: boolean; workshop: boolean; productIds: string[]; }
/** One grid row: a plan category or a product name; cells[i] = distinct participants planned in month i. */
interface OvPlanRow { key: string; label: string; cells: string[][]; }

/** Product-type classification, derived from the `journey` collection's `type` field
 *  (and the special-cased FTO journey for gifts) — the same signal the sales dashboards use. */
type ProductType = 'ecosystem' | 'dfu' | 'gifts' | 'other';

/** Lightweight full-base index row: just the fields needed to search + filter the WHOLE base
 *  (every coach's / the admin's participants) without loading the heavy dependent collections.
 *  Built once from `participant metadata` + the already-loaded profile/journey maps. */
interface LiteIndexRow {
  profileid: string;
  name: string;
  number: string | null;
  coachedby: any;                  // raw coachedby value (for isMine / isUnassigned)
  journeyname: string;             // resolved journey name (for the journey / journey-group filter base-wide)
  productType: ProductType;
  atcmodel: string | null;
  customerstatus: string | null;
  financialstatus: string | null;
  // base-wide (paged-mode) flags — computed in the lite index so renewal/tickets filter the WHOLE base
  renewalWindow: boolean;          // subscriptionend within RENEWAL_DAYS (same logic as computeRows)
  // subscription-based active flag across ALL the participant's pjp records: true if ANY record's
  // subscriptionend is in the future. Drives base-wide Active/Inactive counts + levers in paged mode.
  subActive: boolean;
  openTickets: number;             // open clientissue count for this profile (from the full-base read)
  // base-wide lifecycle flags (for the Needs-Attention union, computed once in the lite index)
  lapsed: boolean;                 // subscription ended within LAPSED_DAYS and not an inactive status
  notStarted: boolean;             // onboarded but journey not started
  goingQuiet: boolean;             // no coach contact in QUIET_DAYS+ days (set once contact data loads)
  llCritical?: boolean;            // base-wide A&H critical tag (doc item 5)
  llAttention?: boolean;           // base-wide A&H needs-attention tag
}

/** A coach's personal journey group: a chosen name over a set of journey names (one journey per group). */
interface JourneyGroup { id: string; name: string; journeys: string[]; }

/** `detail` = an optional second line under the name (e.g. "Ravi → Priya · by Charan" for a coach change);
 *  `extra` = additional columns for the drill's Export, in insertion order. */
interface AhDrillEntry { profileid: string; name: string; created: number; detail?: string; extra?: Record<string, string>; }

/** Daily trend (item 6): one healthtracker_activity {type:'daily_snapshot'} doc per scope per day,
 *  id `snap_${scope}_${YYYY-MM-DD}`, no profileid (never in a timeline), no names. */
type TrendKey = 'needsAttention' | 'goingQuiet' | 'paymentsLocked' | 'defaulted';
interface DailySnap { date: string; counts: Record<TrendKey, number>; needsAttentionIds: string[]; goingQuietIds: string[]; }

/** One scheduled follow-up: a healthtracker_activity {type:'schedule'} event. Open until a
 *  {type:'schedule_done', scheduleId} event exists for it. dueMs = local midnight of the due day. */
interface FollowUp { id: string; profileid: string; dueMs: number | null; note: string; actorName: string; }

/** Ask A&H / Love Letter analytics (item 3) — flag breakdown per collection + combined + resolved. */
interface AHFlagCounts { total: number; tagged: number; opportunity: number; liked: number; critical: number; resolved: number; }
interface AHSummary {
  askAH: AHFlagCounts;
  loveLetter: AHFlagCounts;
  liked: number; tagged: number; opportunity: number; critical: number; unflagged: number;
  /** Docs that are critical OR tagged: the Critical + Attn tile (same predicate as its drill list). */
  critAttn: number;
  resolvedTotal: number; resolvedLiked: number; resolvedTagged: number; resolvedOpportunity: number; resolvedCritical: number;
}

/** Phase C: one coach's gamified scoreboard row for the selected date range. */
interface ScoreboardRow {
  coachId: string;
  coachName: string;
  baseSize: number;       // distinct participants assigned to this coach (coachedby)
  touchpoints: number;    // healthtracker_touchpoint by this coach in range
  contacted: number;      // distinct participants reached (real contact) in range
  coverage: number;       // contacted / baseSize, 0..1
  reachedTouches: number; // touchpoints in range that actually reached the participant
  qualityRate: number;    // reachedTouches / touchpoints, 0..1 (share of calls that connected)
  goingQuiet: number;     // current participants with no coach contact in QUIET_DAYS+ days
  onTarget: boolean;      // coverage >= COVERAGE_TARGET with a real base
  engagementScore: number; // 0..100 weighted composite
  rank: number;
}

@Component({
  selector: 'app-journey-coach-health-dashboard',
  standalone: true,
  imports: [
    CommonModule, FormsModule, RouterLink, ProfilePictureComponent, NameSearchPipe,
    JourneycoachDashboardComponent, JcEvprepBoardComponent,
    MatTableModule, MatPaginatorModule, MatSortModule,
    MatFormFieldModule, MatInputModule, MatSelectModule,
    MatChipsModule, MatIconModule, MatButtonModule, MatMenuModule,
    MatCardModule, MatTooltipModule, MatProgressSpinnerModule, MatDialogModule, MatCheckboxModule,
    MatButtonToggleModule, MatDatepickerModule, MatNativeDateModule,
  ],
  providers: [DatePipe],
  templateUrl: './journey-coach-health-dashboard.component.html',
  styleUrls: ['./journey-coach-health-dashboard.component.css'],
})
export class JourneyCoachHealthDashboardComponent implements OnInit {

  readonly QUIET_DAYS = 60;
  readonly RENEWAL_DAYS = 90;
  readonly W_LL_CRITICAL = 30;     // A&H love-letter critical → priority weight (doc item 5)
  readonly W_LL_ATTENTION = 18;    // A&H needs-attention (tagged) → priority weight
  readonly LAPSED_DAYS = 90;       // show lapses up to this many days past end
  readonly HEALTH_TTL_DAYS = 60;   // a coach-set health tag is valid 60 days, then reverts to Not assessed
  readonly ALL = '__all__';
  readonly UNASSIGNED = '__unassigned__';
  // The participant's CURRENT journey product is the single pjp doc whose journeystatus is one of
  // these. Every PJP read is scoped to this set so we load exactly one current doc per participant
  // (no historical/superseded enrollments). Values are lowercase to match the stored data.
  readonly CURRENT_JOURNEY_STATUSES = ['initiated', 'ongoing', 'completed', 'cancelled'];
  readonly SHOW_HEALTH = false;    // Phase-2: flip true only after calibration

  // ---- Phase C: Coach Scoreboard ----
  // Engagement score weights (provisional — rewards keeping the pipeline active).
  // These are NOT calibrated; they will be revisited once outcome instrumentation
  // (renewals / referrals / wins) lands and joins the composite. They sum to 100.
  readonly W_COVERAGE = 60;        // breadth of the base actually contacted in range
  readonly W_QUALITY = 25;         // share of logged calls that actually reached the participant
  readonly W_QUIET = 15;           // share of base NOT going quiet
  readonly COVERAGE_TARGET = 0.9;  // contact at least this share of the base each period

  view: DashboardView = 'summary';

  // Journey Experience top-level tabs. 'planning' = the existing coach-health screen
  // (Summary / Participants / Coaches), kept unchanged; the others are new sibling tabs
  // so a coach has one screen for onboarding, evolution prep and journey planning.
  experienceTab: 'overall' | 'onboarding' | 'evprep' | 'planning' = 'planning';
  setExperienceTab(t: 'overall' | 'onboarding' | 'evprep' | 'planning'): void {
    this.experienceTab = t;
    // ONE shared Onboarding dashboard instance (operator 2026-11-11, option B): mounted the first time
    // Overall or Onboarding opens, then kept alive (hidden off its tab) so both tabs read the same load.
    if (t === 'overall' || t === 'onboarding') this.jcdMounted = true;
    if (t === 'overall') void this.ensureOvPlan();
    // Ev. Prep stays mounted after its first visit: no reload + Firestore re-read on every switch (review F9).
        if (t === 'evprep') this.evprepMounted = true;
  }
  evprepMounted = false;

  // ═══ Overall Summary tab (operator spec 2026-11-11) ═══════════════════════════════════════════
  //  1 Sales by Journey + 2 Onboarding status read the shared embedded journeycoach-dashboard (org-wide,
  //  its date range). 3 Scheduled/completed, 5 Participant health, 6 A&H read this component's data,
  //  scoped by Viewing as (selectedCoachId). 4 Ready for SE is pending the Ev. Preparation tab.
  jcdMounted = false;
  /** The shared Onboarding dashboard, published via a signal on the next microtask so the Overall
   *  template never sees the ViewChild flip mid-check. */
  jcdRef = signal<JourneycoachDashboardComponent | null>(null);
  @ViewChild(JourneycoachDashboardComponent) set jcdChild(c: JourneycoachDashboardComponent | undefined) {
    queueMicrotask(() => this.jcdRef.set(c ?? null));
  }
  /** The embedded dashboard is OnPush: anything we change on it from here must mark ITS view for check
   *  (its own injected ChangeDetectorRef; a query-read ref at the host resolves to this view instead). */
  private markJcd(j: JourneycoachDashboardComponent): void {
    (j as unknown as { cdr?: ChangeDetectorRef }).cdr?.markForCheck();
  }

  /** Overall's date range = the shared dashboard's range (one setting for Overall + Onboarding). */
  ovRange(): { start: Date; end: Date } | null {
    const j = this.jcdRef();
    if (!j?.startDate || !j?.endDate) return null;
    const s = new Date(j.startDate), e = new Date(j.endDate);
    if (isNaN(s.getTime()) || isNaN(e.getTime())) return null;
    return { start: this.startOfDay(s), end: this.endOfDay(e) };
  }
  ovMonth(): string { return this.jcdRef()?.monthyear ?? ''; }
  ovPickerMode(): string { return this.jcdRef()?.pickerMode ?? 'month'; }
  /** Date controls drive the shared dashboard's own month/range methods, then re-render it. */
  ovStepMonth(dir: -1 | 1): void {
    const j = this.jcdRef(); if (!j) return;
    j.pickerMode = 'month';
    if (dir < 0) j.backwardMonth(); else j.forwardMonth();
    this.markJcd(j);
  }
  ovSetMonth(ym: string): void {
    const j = this.jcdRef(); if (!j || !/^\d{4}-\d{2}$/.test(ym)) return;
    j.pickerMode = 'month';
    j.monthyear = ym;
    j.updateDate();
    this.markJcd(j);
  }
  ovSetRange(which: 'start' | 'end', v: string): void {
    const j = this.jcdRef(); if (!j || !v) return;
    const d = new Date(v + 'T00:00:00');
    if (isNaN(d.getTime())) return;
    j.pickerMode = 'range';
    if (which === 'start') j.startDate = d; else j.endDate = d;
    const s = new Date(j.startDate), e = new Date(j.endDate);
    if (!isNaN(s.getTime()) && !isNaN(e.getTime()) && s <= e) j.fetchData();
    this.markJcd(j);
  }
  ovIsoDate(d: Date | undefined): string {
    if (!d) return '';
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  ovLoading(): boolean { const j = this.jcdRef(); return !j || !!j.isLoading; }

  // ── 1. Sales by Journey: the dashboard's Gross New / Upgrade / Add-on sets, grouped by journey ──
  private ovSalesMemo: { k: any[]; v: { rows: OvSalesRow[]; tot: OvSalesRow } } | null = null;
  ovSales(): { rows: OvSalesRow[]; tot: OvSalesRow } {
    const j = this.jcdRef();
    const n: any[] = j?.originalData?.['grossnewsale']?.data ?? [];
    const u: any[] = j?.originalData?.['grossupgradesale']?.data ?? [];
    const a: any[] = j?.originalData?.['grossaddonsale']?.data ?? [];
    const names = j?.mapjourneyname ?? {};
    const key = [n, u, a, names, Object.keys(names).length];
    if (this.ovSalesMemo && this.ovSalesMemo.k.every((x, i) => x === key[i])) return this.ovSalesMemo.v;
    const by = new Map<string, OvSalesRow>();
    const row = (id: string): OvSalesRow => {
      let r = by.get(id);
      if (!r) { r = { id, name: id === 'unassigned' ? 'Unassigned' : (names[id] || id), newN: 0, upN: 0, addN: 0, total: 0 }; by.set(id, r); }
      return r;
    };
    const jid = (s: any): string => (typeof s?.['journey'] === 'string' && s['journey']) ? s['journey'] : 'unassigned';
    n.forEach(s => { row(jid(s)).newN++; });
    u.forEach(s => { row(jid(s)).upN++; });
    a.forEach(s => { row(jid(s)).addN++; });
    const rows = [...by.values()];
    rows.forEach(r => r.total = r.newN + r.upN + r.addN);
    rows.sort((x, y) => y.total - x.total || x.name.localeCompare(y.name));
    const tot: OvSalesRow = { id: '', name: 'Total', newN: n.length, upN: u.length, addN: a.length, total: n.length + u.length + a.length };
    this.ovSalesMemo = { k: key, v: { rows, tot } };
    return this.ovSalesMemo.v;
  }
  /** Drill a Sales-by-Journey cell: the exact sales behind it (list length == cell), native overlay. */
  ovSalesDrill(journeyId: string | null, kind: 'new' | 'upgrade' | 'addon' | 'all', title: string): void {
    const j = this.jcdRef(); if (!j) return;
    const sets: Record<string, string> = { new: 'grossnewsale', upgrade: 'grossupgradesale', addon: 'grossaddonsale' };
    const keys = kind === 'all' ? Object.values(sets) : [sets[kind]];
    const jid = (s: any): string => (typeof s?.['journey'] === 'string' && s['journey']) ? s['journey'] : 'unassigned';
    const rows: any[] = keys.flatMap(k => j.originalData?.[k]?.data ?? []).filter(s => journeyId == null || jid(s) === journeyId);
    this.openOvDrill(title, rows.map(s => {
      const pid = typeof s?.['profileid'] === 'string' ? s['profileid'] : '';
      const d = this.toDate(s?.['purchasedate']);
      return { profileid: pid, name: (pid && this.nameOf(pid)) || s?.['name'] || 'Unknown participant', created: d?.getTime() ?? 0 };
    }));
  }

  // ── 2. Onboarding status: the dashboard's own sets; a tile opens its real table on the Onboarding tab ──
  ovObCount(key: string): number { return this.jcdRef()?.originalData?.[key]?.count ?? 0; }
  ovObAvg(): string {
    const j = this.jcdRef();
    return j && j.avgAssuredList?.length > 0 ? j.avgAssured.toFixed(2) : 'N/A';
  }
  ovOpenOnboardingTable(box: 'toBeOnboarded' | 'less7Days' | 'more7Days' | 'onboarded'): void {
    const j = this.jcdRef(); if (!j) return;
    this.setExperienceTab('onboarding');
    // onBoxClick toggles: only open when that table is not already the open one.
    const open = j.showTable && j.currentTableConfig?.title === j.tableConfigs?.[box]?.title;
    if (!open) j.onBoxClick(box);
    this.markJcd(j);
  }

  // ── 3. Scheduled & completed (Journey Coaching and Onboarding kept separate) ──
  /** Booked sessions for one schedule, same predicates as the Planning Schedule card (schedCounts). */
  private ovPending(onboarding: boolean, bucket: 'today' | 'week' | 'month'): JcDoneEvent[] {
    const now = Date.now();
    const endToday = this.endOfDay(new Date()).getTime();
    const week7 = endToday + 7 * 86400000;
    // Next 30 days = days 1-30 after today (includes the next 7; today excluded, like 'week').
    const month30 = endToday + 30 * 86400000;
    const inScope = new Set(this.rosterIds());
    return this.jcPendingEvents().filter(e => (e.onboarding === true) === onboarding && inScope.has(e.profileid)
      && e.ms >= now && (bucket === 'today' ? e.ms <= endToday
        : bucket === 'week' ? (e.ms > endToday && e.ms <= week7)
        : (e.ms > endToday && e.ms <= month30)));
  }
  /** Attended sessions in the Overall date range (JC = jcDoneEvents, Onboarding = obDoneEvents). */
  private ovDone(onboarding: boolean): JcDoneEvent[] {
    const r = this.ovRange(); if (!r) return [];
    const now = Date.now();
    const from = r.start.getTime(), to = Math.min(r.end.getTime(), now);
    const inScope = new Set(this.rosterIds());
    return (onboarding ? this.obDoneEvents() : this.jcDoneEvents())
      .filter(e => inScope.has(e.profileid) && e.ms >= from && e.ms <= to);
  }
  ovSched(): { jcToday: number; jcWeek: number; jcMonth: number; jcDone: number; obToday: number; obWeek: number; obMonth: number; obDone: number; ready: boolean } {
    return {
      jcToday: this.ovPending(false, 'today').length, jcWeek: this.ovPending(false, 'week').length,
      jcMonth: this.ovPending(false, 'month').length, jcDone: this.ovDone(false).length,
      obToday: this.ovPending(true, 'today').length, obWeek: this.ovPending(true, 'week').length,
      obMonth: this.ovPending(true, 'month').length, obDone: this.ovDone(true).length,
      ready: this.contactDataLoaded() || this.contactEventsLoaded(),
    };
  }
  ovSchedDrill(onboarding: boolean, what: 'today' | 'week' | 'month' | 'done', title: string): void {
    const ev = what === 'done' ? this.ovDone(onboarding) : this.ovPending(onboarding, what);
    this.openOvDrill(title, ev.map(e => ({ profileid: e.profileid, name: this.nameOf(e.profileid), created: e.ms })),
      what === 'done' ? 'desc' : 'asc');
  }

  // ── 4. Planned journey · next 6 months (participantplanning, written by journeyplan.component) ──
  //  One doc per participant per month (id `${profileid}_${MM}_${YYYY}`). Read ONLY for the viewed coach's
  //  roster in batched `profileid in` queries (no composite index; month filtered client-side). Product
  //  names resolve from the referenced `products` docs (catalog, cached). ALL / UNASSIGNED show a note.
  ovPlan = signal<{ coachId: string; status: 'loading' | 'ready' | 'error'; rows: OvPlanRow[] } | null>(null);
  private ovPlanToken = 0;
  private productNameCache: Record<string, string> = {};
  /** The grid only renders for a specific coach (ALL / UNASSIGNED would mean reading every plan). */
  ovPlanCoachScoped(): boolean {
    return !!this.selectedCoachId && this.selectedCoachId !== this.ALL && this.selectedCoachId !== this.UNASSIGNED;
  }
  /** Next 6 months, current month first. */
  ovPlanMonths(): { ym: string; label: string; ms: number }[] {
    const now = new Date();
    return this.memo('ovPlanMonths', [now.getFullYear(), now.getMonth()], () => this.buildOvPlanMonths(now));
  }
  private buildOvPlanMonths(now: Date): { ym: string; label: string; ms: number }[] {
    const out: { ym: string; label: string; ms: number }[] = [];
    for (let i = 0; i < 6; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
      out.push({ ym: this.ovYm(d), label: d.toLocaleString('en-US', { month: 'short' }) + ' ' + String(d.getFullYear()).slice(2), ms: d.getTime() });
    }
    return out;
  }
  private ovYm(d: Date): string { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }
  /** Load (once per coach) the plan docs for the viewed coach's roster and build the grid. */
  async ensureOvPlan(): Promise<void> {
    if (!this.ovPlanCoachScoped() || this.experienceTab !== 'overall') return;
    const coachId = this.selectedCoachId;
    const cur = this.ovPlan();
    if (cur && cur.coachId === coachId && cur.status !== 'error') return;
    const ids = this.rosterIds();
    if (!ids.length && this.loading) return;   // roster not loaded yet; ngOnInit re-calls once it is
    const token = ++this.ovPlanToken;
    this.ovPlan.set({ coachId, status: 'loading', rows: [] });
    try {
      const months = this.ovPlanMonths();
      const inWindow = new Set(months.map(m => m.ym));
      const docs: OvPlanDoc[] = [];
      const snaps = await Promise.all(this.chunk30(ids).map(c =>
        getDocs(query(collection(this.firestore, 'participantplanning'), where('profileid', 'in', c)))));
      for (const snap of snaps) snap.forEach(d => {
        const x: any = d.data();
        const pid = typeof x['profileid'] === 'string' ? x['profileid'] : '';
        let ms = this.toDate(x['monthstartdate']);
        if (!ms) {   // fall back to the deterministic doc id `${profileid}_${MM}_${YYYY}`
          const m = /_(\d{2})_(\d{4})$/.exec(d.id);
          if (m) ms = new Date(Number(m[2]), Number(m[1]) - 1, 1);
        }
        if (!pid || !ms) return;
        const ym = this.ovYm(ms);
        if (!inWindow.has(ym)) return;
        const arr = (v: any): any[] => Array.isArray(v) ? v : [];
        docs.push({
          profileid: pid, ym,
          solarvoice: arr(x['solarvoice']).length > 0, eiflix: arr(x['eiflix']).length > 0,
          generalcontent: arr(x['generalcontent']).length > 0, workshop: arr(x['workshop']).length > 0,
          productIds: arr(x['products']).map((r: any) => (typeof r === 'string' ? r : r?.id) ?? '').filter(Boolean),
        });
      });
      // resolve product names (catalog collection), batched by document id, cached across coaches
      const need = [...new Set(docs.flatMap(d => d.productIds))].filter(id => !(id in this.productNameCache));
      const psnaps = await Promise.all(this.chunk30(need).map(c =>
        getDocs(query(collection(this.firestore, 'products'), where(documentId(), 'in', c)))));
      for (const ps of psnaps) ps.forEach(d => {
        const x: any = d.data();
        this.productNameCache[d.id] = String(x['product'] ?? x['name'] ?? '').trim() || 'Unnamed product';
      });
      for (const id of need) if (!(id in this.productNameCache)) this.productNameCache[id] = 'Unknown product';
      if (token !== this.ovPlanToken) return;
      this.ovPlan.set({ coachId, status: 'ready', rows: this.buildOvPlanRows(docs, months.map(m => m.ym)) });
    } catch (e) {
      console.warn('participantplanning read failed', e);
      if (token === this.ovPlanToken) this.ovPlan.set({ coachId, status: 'error', rows: [] });
    }
  }
  /** Rows: Solar Voice, EiFlix, General content, Workshops, then one row per planned product name.
   *  Cell = distinct participants with that item planned in that month. */
  private buildOvPlanRows(docs: OvPlanDoc[], yms: string[]): OvPlanRow[] {
    const idx = new Map(yms.map((ym, i) => [ym, i]));
    const cats: { key: keyof OvPlanDoc; label: string }[] = [
      { key: 'solarvoice', label: 'Solar Voice' }, { key: 'eiflix', label: 'EiFlix' },
      { key: 'generalcontent', label: 'General content' }, { key: 'workshop', label: 'Workshops' },
    ];
    const sets = (): Set<string>[] => yms.map(() => new Set<string>());
    const catRows = cats.map(c => ({ key: 'cat:' + c.key, label: c.label, sets: sets() }));
    const prodRows = new Map<string, { key: string; label: string; sets: Set<string>[] }>();
    for (const d of docs) {
      const i = idx.get(d.ym); if (i == null) continue;
      cats.forEach((c, k) => { if (d[c.key]) catRows[k].sets[i].add(d.profileid); });
      for (const pid of d.productIds) {
        const name = this.productNameCache[pid] ?? 'Unknown product';
        let r = prodRows.get(name);
        if (!r) { r = { key: 'prod:' + name, label: name, sets: sets() }; prodRows.set(name, r); }
        r.sets[i].add(d.profileid);
      }
    }
    const prods = [...prodRows.values()].sort((a, b) => a.label.localeCompare(b.label));
    return [...catRows, ...prods].map(r => ({ key: r.key, label: r.label, cells: r.sets.map(s => [...s]) }));
  }
  /** Click a cell: the participants behind it (list length == cell). */
  ovPlanDrill(row: OvPlanRow, i: number): void {
    const m = this.ovPlanMonths()[i]; if (!m) return;
    this.openOvDrill(`${row.label} · ${m.label}`, (row.cells[i] ?? []).map(pid => ({ profileid: pid, name: this.nameOf(pid), created: m.ms })));
  }

  // ── 5. Participant health: Active participants on Ecosystem products, by coach-set health state ──
  ovHealthStatus: string[] = [];
  ovHealthJourneys: string[] = [];
  ovHealthFinance: string[] = [];
  readonly ovHealthStatusOptions = [{ value: 'active', label: 'Active' },{ value: 'nonactive', label: 'Non-active' },{ value: 'discontinued', label: 'Discontinued' },{ value: 'nostatus', label: 'No status' }];
  ovStatusText(): string {
    const picked = this.ovHealthStatus;
    return picked.length === 1 ? (this.ovHealthStatusOptions.find(o => o.value === picked[0])?.label ?? '') : `Status · ${picked.length}`;
  }

  get ovHealthJourneyOptions(): string[] {
    const src: { journeyname?: string }[] = (this.pagedMode && this.fullIndexBuilt) ? this.fullIndex : this.allRows();
    return this.memo('ovHealthJourneys', [src, src.length], () =>
      [...new Set(src.map(r => this.summaryJourneyName(r)))].sort((a, b) => a.localeCompare(b)));
  }
  ovLabel(name: string, picked: string[]): string {
    return picked.length === 1 ? picked[0] : `${name} · ${picked.length}`;
  }
  get ovHealthFilterActive(): boolean {
    return this.ovHealthStatus.length > 0 || this.ovHealthJourneys.length > 0 || this.ovHealthFinance.length > 0;
  }
  resetOvHealthFilters(): void {
    this.ovHealthStatus = [];
    this.ovHealthJourneys = [];
    this.ovHealthFinance = [];
  }

  private ovHealthPeople(): { profileid: string; state: string | null; date: Date | null }[] {
    const out: { profileid: string; state: string | null; date: Date | null }[] = [];
    const keep = (r: { customerstatus: string | null; journeyname?: string; financialstatus: string | null }) =>
      (!this.ovHealthStatus.length || this.ovHealthStatus.includes(this.lifecycleOf(r.customerstatus))) &&
      (!this.ovHealthJourneys.length || this.ovHealthJourneys.includes(this.summaryJourneyName(r))) &&
      (!this.ovHealthFinance.length || this.ovHealthFinance.some(f => f.toLowerCase() === (r.financialstatus ?? '').toLowerCase()));
    if (this.pagedMode && this.fullIndexBuilt) {
      for (const l of this.fullIndex) {
        if (!this.liteInScope(l) || l.productType !== 'ecosystem' || !keep(l)) continue;
        const h = this.freshHealth(this.coachHealthByProfile[l.profileid]);
        out.push({ profileid: l.profileid, state: h?.state ?? null, date: h?.date ?? null });
      }
    } else {
      for (const r of this.allRows()) {
        if (r.productType !== 'ecosystem' || !keep(r)) continue;
        out.push({ profileid: r.profileid, state: r.coachHealthState?.state ?? null, date: r.coachHealthState?.date ?? null });
      }
    }
    return out;
  }
  ovHealth(): { happy: number; neutral: number; unhappy: number; atRisk: number; critical: number; opportunity: number; notAssessed: number; total: number } {
    const d = { happy: 0, neutral: 0, unhappy: 0, atRisk: 0, critical: 0, opportunity: 0, notAssessed: 0, total: 0 };
    for (const p of this.ovHealthPeople()) {
      d.total++;
      switch (p.state) {
        case 'HAPPY': d.happy++; break;
        case 'NEUTRAL': d.neutral++; break;
        case 'UNHAPPY': d.unhappy++; break;
        case 'AT_RISK': d.atRisk++; break;
        case 'CRITICAL': d.critical++; break;
        case 'OPPORTUNITY': d.opportunity++; break;
        default: d.notAssessed++; break;
      }
    }
    return d;
  }
  ovHealthDrill(state: 'HAPPY' | 'NEUTRAL' | 'UNHAPPY' | 'AT_RISK' | 'CRITICAL' | 'OPPORTUNITY' | null, title: string): void {
    const known = ['HAPPY', 'NEUTRAL', 'UNHAPPY', 'AT_RISK', 'CRITICAL', 'OPPORTUNITY'];
    const people = this.ovHealthPeople().filter(p => state ? p.state === state : !known.includes(p.state ?? ''));
    this.openOvDrill(title, people.map(p => ({ profileid: p.profileid, name: this.nameOf(p.profileid), created: p.date?.getTime() ?? 0 })));
  }

  // ── 6. A&H Love Letters: the Planning table's documents, scoped by Viewing as ──
  /** Viewing-as scope for A&H. All = every document (identical to the Planning table). */
  private ovAhScope(): Set<string> | undefined {
    return this.selectedCoachId === this.ALL ? undefined : new Set(this.rosterIds());
  }
  ovAh(): AHSummary | null {
    if (!this.ahSummary()) return null;
    const scope = this.ovAhScope();
    const docs = scope ? this.ahDocs.filter(d => scope.has(d.profileid)) : this.ahDocs;
    const count = (ds: typeof docs): AHFlagCounts => ({
      total: ds.length,
      tagged: ds.filter(d => d.tagged).length, opportunity: ds.filter(d => d.opportunity).length,
      liked: ds.filter(d => d.liked).length, critical: ds.filter(d => d.critical).length,
      resolved: ds.filter(d => d.resolved).length,
    });
    return {
      askAH: count(docs.filter(d => d.coll === 'ask')),
      loveLetter: count(docs.filter(d => d.coll === 'love')),
      liked: docs.filter(d => d.liked).length, tagged: docs.filter(d => d.tagged).length,
      opportunity: docs.filter(d => d.opportunity).length, critical: docs.filter(d => d.critical).length,
      unflagged: docs.filter(d => !d.tagged && !d.opportunity && !d.liked && !d.critical).length,
      resolvedTotal: docs.filter(d => d.resolved).length,
      resolvedLiked: docs.filter(d => d.liked && d.resolved).length,
      resolvedTagged: docs.filter(d => d.tagged && d.resolved).length,
      resolvedOpportunity: docs.filter(d => d.opportunity && d.resolved).length,
      resolvedCritical: docs.filter(d => d.critical && d.resolved).length,
      critAttn: docs.filter(d => d.critical || d.tagged).length,
    };
  }
  ovAhDrill(coll: 'ask' | 'love' | 'both',
    flag: 'all' | 'liked' | 'tagged' | 'opportunity' | 'critical' | 'unflagged' | 'critattn',
    resolvedOnly: boolean, title: string): void {
    this.openAhDrill(coll, flag, resolvedOnly, title, this.ovAhScope());
  }

  /** Template-bound lists must keep their identity between checks (a fresh array every check makes
   *  *ngFor rebuild its rows each cycle, which re-triggers change detection). memo() returns the
   *  cached value while every key entry is identical. */
  private memoStore: Record<string, { k: any[]; v: any }> = {};
  private memo<T>(slot: string, key: any[], fn: () => T): T {
    const m = this.memoStore[slot];
    if (m && m.k.length === key.length && m.k.every((x, i) => x === key[i])) return m.v as T;
    const v = fn();
    this.memoStore[slot] = { k: key, v };
    return v;
  }
  /** Overall drills reuse the native A&H drill overlay (no new dialog component). */
  private openOvDrill(title: string, entries: AhDrillEntry[], order: 'asc' | 'desc' = 'desc'): void {
    if (!entries.length) return;
    const sorted = entries.slice().sort((a, b) => order === 'asc' ? a.created - b.created : b.created - a.created);
    this.drillQuery = '';
    this.ahDrill.set({ title, entries: sorted });
  }
  // Dark/light theming (operator-approved): follows prefers-color-scheme by default; the header toggle
  // overrides and persists to localStorage. Applied via [attr.data-theme] on .jchd-wrap.
  theme: 'dark' | 'light' | null = null;
  private readonly THEME_KEY = 'jchd-theme';
  get isDark(): boolean {
    if (this.theme) return this.theme === 'dark';
    return typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches;
  }
  toggleTheme(): void {
    this.theme = this.isDark ? 'light' : 'dark';
    try { localStorage.setItem(this.THEME_KEY, this.theme); } catch {}
  }
  // Worklist view: a focused triage queue over the already-priority-sorted dataSource.data.
  worklistLimit = 25;
  period: 'week' | 'month' | 'custom' = 'month';
  rangeFrom: Date = this.startOfMonth(new Date());
  rangeTo: Date = new Date();
  // Phase 1: signal so coachCards()/scoreboard derivations recompute only when it changes.
  scoreboard = signal<ScoreboardRow[]>([]);
  scoreboardComputed = false;
  // True when the scoreboard's touchpoint / appointment reads were permission-denied. The reads
  // still return empty, so without this flag everyone would render at 0% coverage/quality as if
  // real. Drives an honest "data unavailable (permissions)" notice above the scoreboard.
  scoreboardDataBlocked = false;
  // all touchpoints kept raw so the scoreboard can re-filter by range without re-reading Firestore
  private allTouchpoints: { profileid: string; coachid: string; date: Date | null; outcome: string | null; contacted: boolean }[] = [];

  // Phase B: unassigned-assignment state
  selectedProfiles = new Set<string>();
  // profileid -> display name for every SELECTED participant, so the selection tray can render chips
  // for people even when they're not on the current page (selection is persistent across search /
  // filter / paging). Kept in lockstep with selectedProfiles in toggleSelect / toggleSelectAll.
  selectedMeta = new Map<string, string>();
  assignTargetCoachId = '';
  unassignedCount = 0;
  /** The roster-based count disagrees with the Unassigned view's own query (it read 0 while the view listed
   *  234), so the selector shows "…" until the Unassigned view has been loaded once (review F4). */
  unassignedKnown = false;
  assigning = false;

  loading = true;
  loadError = '';
  // ---- progressive load indicator (0–100) ----
  loadProgress = 0;
  loadProgressLabel = 'Starting…';
  coachId: string | null = null;
  coachName = '';

  coaches: { id: string; name: string }[] = [];
  selectedCoachId = '';

  // True when we could not match the logged-in coach to a base and fell back to ALL at init.
  // Drives a slim, dismissible info banner so the coach knows why they're seeing everyone.
  coachFallback = false;
  coachFallbackDismissed = false;

  matchedCount = 0;

  // ---- server-side pagination (ALL / UNASSIGNED views only) ----
  // The per-coach view keeps the existing full-load + client paginator + global priority sort.
  // ALL / UNASSIGNED page through the in-memory metadata roster (so no participant is ever
  // skipped — important for UNASSIGNED, whose docs may lack the coachedby field entirely).
  pagedMode = false;
  pageSize = 50;
  currentPage = 0;
  pageLength = 0;                 // estimate for mat-paginator [length]
  loadedRowCount = 0;            // distinct participants materialised across loaded pages
  pageLoading = false;          // per-page spinner (distinct from the initial `loading`)
  reachedEnd = false;           // last server page returned < pageSize
  // full dataset cached so switching back to a specific coach doesn't re-read 10k each time
  // profileids whose heavy joins (tickets / touchpoints / contacts / event-requests / health) are
  // already loaded into the shared maps. Lets a later full-set build (export, or paging back over a
  // page) skip re-querying Firestore for rows it has already fetched — see loadJoinsFor().
  private loadedJoinIds = new Set<string>();
  // paged KPI: accurate server counts (countable cards) + accumulate-over-loaded (the rest)
  private countedProfiles = new Set<string>();
  private serverCounts = { total: 0, renewalsSoon: 0, notStarted: 0, inactive: 0, active: 0, openTickets: 0 };
  private serverCountsReady = false;
  // true only if BOTH the total and the inactive count queries resolved — guards active = total - inactive
  private serverActiveReady = false;
  // scoreboard runs over the full base; loaded on demand so the base view can page
  private scoreboardLoaded = false;
  // true once the FULL touchpoint + contact-event collections have been read (scoreboard needs
  // all coaches' raw data). Full-mode table loads are now scoped, so this stays false until the
  // scoreboard explicitly pulls the full collections on demand.
  private fullTouchAndContactLoaded = false;
  // true once the FULL coach-health-state collection has been read (paged mode keys health by
  // profileid independent of paging, so it needs the global map). Full mode scopes it instead.
  private coachHealthFullLoaded = false;

  // Phase 1: the base rows are a signal so the ~10 derived list/count computeds below
  // recompute only when the rows actually change, not on every change-detection tick.
  allRows = signal<PortfolioRow[]>([]);
  dataSource = new MatTableDataSource<PortfolioRow>([]);

  search = '';
  journeyFilter = '';
  statusFilter = '';
  // "Assigned to me" status-band segment filter (separate from the customerstatus `statusFilter`).
  lifecycleFilter: '' | 'active' | 'nonactive' | 'discontinued' | 'nostatus' = '';
  activeLever: Lever = 'all';
  /** Journey dropdown on the Participants tab. Derived from journeyMix(), which seeds EVERY
   *  journey in the `journey` collection — so the list is the same everywhere on the screen.
   *  It used to be built from allRows(), i.e. only the 50 participants on the CURRENT PAGE, so
   *  the dropdown changed contents as you paged and never offered a journey absent from the page. */
  get journeyOptions(): string[] {
    return this.journeyMix().map(j => j.name).sort((a, b) => a.localeCompare(b));
  }

  // ---- Intelligent filter panel (client-side, applied over the FULL base) ----
  filtersExpanded = false;                         // collapsible panel state
  // No product-type default: the board opens showing all journeys (matches the summary, which counts
  // all product types). The Journey filter (journeyGroupFilter, multi) is the scoping axis instead.
  productTypeFilters: ProductType[] = [];
  tierFilters: string[] = [];                      // atcmodel: B!G / LYL / uP! / CPM (multi, hidden)
  bandFilters: Array<'High' | 'Medium' | 'Low'> = []; // priority band (multi)
  // 'UNASSESSED' = participant has no fresh coach-set health state (the "Not assessed" filter option).
  healthFilters: Array<CoachHealthState | 'UNASSESSED'> = [];
  financeFilters: string[] = [];                   // financialstatus values (multi)
  eventStatusFilters: string[] = [];
  renewalWindowOnly = false;                        // renewal window (yes)
  goingQuietOnly = false;                           // going quiet (yes)
  noEventRequestOnly = false;                       // no recent event request (null)
  readonly tierOptions = ['B!G', 'LYL', 'uP!', 'CPM'];
  readonly healthOptions: CoachHealthState[] = COACH_HEALTH_OPTIONS;
  readonly healthFilterOptions: Array<CoachHealthState | 'UNASSESSED'> = [...COACH_HEALTH_OPTIONS, 'UNASSESSED'];
  readonly eventStatusOptions: { value: string; label: string }[] = [
    { value: 'approved', label: 'Approved' },
    { value: 'requested', label: 'Requested' },
  ];
  /** Financial-status options, derived from the CURRENT view's base (2026-11-20). It used to be a
   *  field captured once at load: opening on a coach's own base and then switching to All participants
   *  reused the cached index without rebuilding it, so the dropdown offered only that first base's
   *  values (e.g. just "locked" while 20 participants were "defaulted"). De-duped case-insensitively
   *  — the filter itself matches case-insensitively. */
  get financeOptions(): string[] {
    const src: { financialstatus?: string | null }[] = (this.pagedMode && this.fullIndexBuilt) ? this.fullIndex : this.allRows();
    return this.memo('financeOptions', [src, src.length], () => {
      const byKey = new Map<string, string>();
      for (const r of src) {
        const v = (r.financialstatus ?? '').trim();
        if (v && !byKey.has(v.toLowerCase())) byKey.set(v.toLowerCase(), v);
      }
      return [...byKey.values()].sort((a, b) => a.localeCompare(b));
    });
  }

  // Set of profileids that pass the lightweight full-base filters (paged mode only). When non-null,
  // it gates which rows render — so search + filters + the ecosystem default cover EVERYONE, not
  // just the current page. null in full mode (allRows is already the full base there).
  private fullBaseMatchIds: Set<string> | null = null;
  private fullIndex: LiteIndexRow[] = [];           // lightweight full-base index (paged mode)
  private fullIndexBuilt = false;
  // base-wide open-ticket counts (profileid -> open count), read ONCE per index build (paged mode).
  // Powers both the lite-index openTickets flag and the base-wide Open-tickets KPI count.
  private fullBaseOpenTickets: Record<string, number> | null = null;
  // base-wide count of profiles with >0 open tickets (derived from the index after it builds)
  private fullBaseWithOpenTickets = 0;
  // base-wide Going-quiet / Needs-Attention — needs touchpoints + appointments, loaded in the
  // BACKGROUND after first paint (B-in-the-background); cards snap to these when ready.
  private fullBaseGoingQuiet = 0;
  private fullBaseNeedsAttention = signal(0);
  private contactDataLoaded = signal(false);
  // ---- indexed pagination (once the lite index is built): paginate over the MATCHED set so
  // filters page through ALL matches, and page-size just re-slices (no refetch / summary reset) ----
  private matchedIds: string[] = [];
  private suppressPagedRender = false;   // guards computeRows→applyFilters re-entry during a matched render

  summary = { total: 0, active: 0, inactive: 0, renewalsSoon: 0, lapsed: 0, withOpenTickets: 0, goingQuiet: 0, notStarted: 0, paymentsLocked: 0, defaulted: 0, missed: 0, discontinued: 0, nonActive: 0, noStatus: 0 };

  // Current Firebase Auth uid, resolved during resolveCoach() so the audit-trail writes
  // (logCall / setHealthState / toggleFlag) can stamp actorUid synchronously. Never reused from
  // another screen's field — actorUid is a NEW field on the healthtracker_* docs only.
  private actorUid: string | null = null;

  // Global participant flags (star). Loaded ONCE in loadPortfolio (both modes) from the
  // healthtracker_flag collection where flagged == true. Base-wide by construction, so the
  // Flagged count + filter are correct in paged mode too (no page-local caveat needed).
  flaggedIds = signal<Set<string>>(new Set());
  // Per-participant A&H love-letter / ask-A&H tags (doc item 5): unresolved, non-happy tags OR-ed
  // across a participant's docs. Plain map (rows rebuild after the load lands), like the ticket counts.
  private llTagsByProfile: Record<string, { critical: boolean; attention: boolean; opportunity: boolean }> = {};

  private profileMap: any = {};
  private metaMap: any = {};
  private journeyNameMap: any = {};
  private atcByJourney: Record<string, string> = {};
  // journey doc id -> product type ('ecosystem' | 'dfu' | 'gifts' | 'other'), from journey.type / FTO.
  private typeByJourney: Record<string, ProductType> = {};
  private openTicketCounts: Record<string, number> = {};
  private touchpointByProfile: Record<string, number> = {};
  private contactEventByProfile: Record<string, number> = {}; // raw attended-session recency
  // Appointment-type ids whose type is an ONBOARDING call (appointmenttype.onboardingcall === true).
  // Authoritative discriminator so a legacy onboarding appointment missing the onboarding/journeyid/pjp
  // markers is still recognised by its type ref and kept OUT of the Journey-Coaching schedule.
  private onboardingApptTypeIds = new Set<string>();
  // profileid -> most-recent event participation request {eventName, date, status}
  private recentEventByProfile: Record<string, { eventName: string; date: Date | null; status: string }> = {};
  // profileid -> latest coach-set Health State (manual coach assessment)
  private coachHealthByProfile: Record<string, { state: CoachHealthState; note: string; date: Date | null }> = {};
  // profileid -> latest 'addressed' snapshot (the Needs-Attention issues active when the coach marked
  // it addressed). Signal so needsAttentionRows() recomputes when a coach marks/unmarks addressed.
  addressedByProfile = signal<Record<string, { issues: string[]; date: Date | null }>>({});
  // eventref id -> {name, start} resolved on demand (paged mode), cached across pages
  private eventInfoCache: Record<string, { name: string; start: Date | null }> = {};

  @ViewChild(MatPaginator) paginator!: MatPaginator;
  // The table renders behind *ngIf (Participants view), so the MatSort only exists after the user opens it.
  // A setter binds it whenever it appears; reading it once in ngAfterViewInit left dataSource.sort undefined
  // and the headers flipped arrows without reordering rows (jc-health-ux-review F1).
  private sortRef?: MatSort;
  @ViewChild(MatSort) set sort(s: MatSort | undefined) {
    this.sortRef = s;
    if (s && this.dataSource.sort !== s) this.dataSource.sort = s;
  }
  get sort(): MatSort { return this.sortRef as MatSort; }
  @ViewChild('searchInput') searchInput?: ElementRef<HTMLInputElement>;

  // Read-only keyboard navigation for the base table (power-user triage). -1 = no focused row.
  focusedRowIndex = -1;

  /** Name of the keyboard-focused row, bound to a visually-hidden aria-live region so screen
   *  readers announce the participant as j/k moves the focus. Empty when no row is focused. */
  get focusedRowName(): string {
    const rows = this.dataSource.data;
    return this.focusedRowIndex >= 0 && this.focusedRowIndex < rows.length
      ? (rows[this.focusedRowIndex]?.name ?? '')
      : '';
  }

  constructor(
    private firestore: Firestore,
    private guard: AuthguardService,
    private datepipe: DatePipe,
    private router: Router,
    private auth: Auth,
    private dialog: MatDialog
  ) {}

  get displayedColumns(): string[] {
    if (this.selectedCoachId === this.UNASSIGNED) {
      // assignment mode: checkbox + identity + assign action (priority/levers don't apply here)
      return ['select', 'name', 'coach', 'journey', 'status', 'actions'];
    }
    // Participants table reproduces the mockup's #panel-participants columns IN ORDER:
    // Participant · Coach · Priority · Journey · Status · Finance · Renewal · Tickets.
    // The dropped intel (health / reason / recent event / tier / inline actions) lives in the
    // slide-over, which opens on row tap. Coach is always shown (the mockup always has a Coach column).
    // Last touch was REMOVED from the table (operator directive, 2026-08-26) — the slide-over shows
    // it, alongside the separate Last JC / Next JC dates. The underlying lastcoachdate /
    // daysSinceCoach are still computed: going-quiet and the priority score depend on them.
    const cols = ['name', 'coach', 'priority', 'journey', 'status', 'finance', 'renewal', 'tickets'];
    // All-participants view also supports bulk select + assign/reassign (prepend the checkbox column).
    return this.selectedCoachId === this.ALL ? ['select', ...cols] : cols;
  }

  async ngOnInit(): Promise<void> {
    try {
      const t = localStorage.getItem(this.THEME_KEY);
      if (t === 'dark' || t === 'light') this.theme = t;
    } catch {}
    void this.loadAHSummary();   // Ecosystem A&H analytics (item 3) — base-wide, loads in parallel.
    void this.loadHqLogs();      // Happiness quotient + logs for the default range (this week)
    try {
      await this.resolveCoach();
      await this.loadPortfolio();
      void this.ensureOvPlan();   // no-op unless Overall is open on a specific coach
      void this.loadFollowUps();  // scheduled follow-ups for the scope (row chip / slide-over / Schedule card)
    } catch (err: any) {
      console.error('Health dashboard load error', err);
      this.loadError = 'Failed to load the dashboard. Please make sure you are logged in. ' + (err?.message ?? '');
    } finally {
      this.loading = false;
    }
  }

  ngAfterViewInit(): void {
    this.applyPaginatorBinding();
    if (this.sortRef) this.dataSource.sort = this.sortRef;
    this.dataSource.sortingDataAccessor = (row: PortfolioRow, id: string): string | number => {
      switch (id) {
        case 'name': return (row.name ?? '').toLowerCase();
        case 'priority': return row.priority;
        case 'renewal': return row.subscriptionend ? row.subscriptionend.getTime() : Number.MAX_SAFE_INTEGER;
        default: return (row as any)[id] ?? '';
      }
    };
  }

  private async resolveCoach(): Promise<void> {
    // Resolve the Firebase Auth uid up-front (independent of how the coach profile is resolved) so
    // the audit-trail writes can stamp actorUid synchronously. Non-fatal if it can't be read.
    try {
      const authUser = await firstValueFrom(authState(this.auth).pipe(take(1)));
      this.actorUid = authUser?.uid ?? null;
    } catch { /* leave actorUid null */ }

    const profile: any = this.guard.loggedinProfile;
    if (profile && profile['profileid']) {
      this.coachId = profile['profileid'];
      this.coachName = profile['name'] ?? '';
      return;
    }
    try {
      const user = await firstValueFrom(authState(this.auth).pipe(take(1)));
      const uid = user?.uid;
      if (!uid) return;
      const snap = await getDocs(query(
        collection(this.firestore, 'profile_data'),
        where('user_ref', '==', doc(this.firestore, 'user_data', uid)),
      ));
      if (!snap.empty) {
        const d: any = snap.docs[0].data();
        this.coachId = d['profileid'] ?? snap.docs[0].id;
        this.coachName = d['name'] ?? '';
      }
    } catch {
      /* leave null */
    }
  }

  /** ALL / UNASSIGNED page through the collection; a specific coach loads its full base. */
  isPagedView(id: string): boolean {
    return id === this.ALL || id === this.UNASSIGNED;
  }

  /** Client paginator drives slicing in full mode; in paged mode we drive mat-paginator manually. */
  private applyPaginatorBinding(): void {
    if (!this.paginator) return;
    this.dataSource.paginator = this.pagedMode ? null : this.paginator;
  }

  /** Progressive-load indicator. Monotonic (never goes backward) unless reset to 0 on a fresh load. */
  private setProgress(pct: number, label: string): void {
    this.loadProgress = Math.min(100, Math.max(this.loadProgress, Math.round(pct)));
    this.loadProgressLabel = label;
  }

  private async loadPortfolio(): Promise<void> {
    this.loadProgress = 0;
    this.setProgress(8, 'Loading profiles & coaches…');
    // ---- Phase 1: independent base reads run in PARALLEL (was a sequential await-chain) ----
    // profile_data is NO LONGER loaded in full (operator directive, 2026-08-26): name / email /
    // phone all come from the participant's own metadata doc. The only profile_data reads left are
    // (a) the tiny name-gap backfill below, (b) resolveCoach()'s single user_ref query, and
    // (c) one doc fetched on demand when a participant's slide-over is opened.
    const metaP = this.guard.getParticipantMetaMap().then(m => { this.metaMap = m; });
    // single read of the 'journey' collection powers the name map + atc-model map + product type
    const journeyP = getDocs(collection(this.firestore, 'journey')).then(snap => {
      const nameMap: Record<string, any> = {};
      snap.forEach(d => {
        const data = d.data() as any;
        nameMap[d.id] = data['journey'];
        this.atcByJourney[d.id] = data['atcmodel'] ?? null;
        // product type: same signal the sales dashboards use — journey.type, with FTO as gifts.
        this.typeByJourney[d.id] = this.classifyJourneyType(data['type'], data['journey']);
      });
      this.journeyNameMap = nameMap;
    });
    // Global flags (star) — needed by computeRows so the Flagged KPI/lever are right from render.
    const flagsP = this.loadFlags();
    // Base-wide 'addressed' snapshots — needed so Needs Attention excludes addressed participants from render.
    const addressedP = this.loadAddressed();
    // Personal journey groups (owner == actorUid, resolved in resolveCoach before this runs).
    const groupsP = this.loadJourneyGroups();
    // coach names come from users_roles + the coach's own metadata doc, so this only needs meta.
    const coachesP = metaP.then(() => this.loadCoaches());
    await Promise.all([metaP, journeyP, flagsP, addressedP, groupsP, coachesP]);
    // backfill names for the handful of participants whose metadata doc has no `name`
    await this.backfillMissingNames();
    this.setProgress(35, 'Resolving your base…');

    const matchedCoach = !!(this.coachId && this.coaches.some(c => c.id === this.coachId));
    this.selectedCoachId = matchedCoach ? this.coachId! : this.ALL;
    // Fell back to ALL because we couldn't match the logged-in coach to a base.
    this.coachFallback = !matchedCoach;
    this.pagedMode = this.isPagedView(this.selectedCoachId);
    this.applyPaginatorBinding();

    if (this.pagedMode) {
      // Paint page 1 ASAP. The roster index is in-memory (metadata), so it is ready immediately
      // scan) builds in the BACKGROUND and refreshes off-page filters + base-wide summary when it
      // lands — it no longer blocks first render. Server counts are cheap (2 parallel counts) so
      // they ride alongside the first page.
      const indexP = this.ensureFullIndex();
      // Paged mode keys coach-set health by profileid base-wide. The first load only ever read the
      // CURRENT PAGE's health docs, so the Coach-set health card and the health filter counted almost
      // everyone as Not assessed until the user switched coach and back. Read the full map alongside.
      const healthP = this.coachHealthFullLoaded ? Promise.resolve() : this.loadCoachHealthStates();
      await Promise.all([this.loadServerCounts(), this.loadFirstPage()]);
      this.setProgress(60, 'First page ready · finalizing base…');
      Promise.all([indexP, healthP]).then(() => this.onFullIndexReady()).catch(() => {});
    } else {
      // full mode scopes coach-set health to the coach's base (inside loadFullPortfolio)
      await this.loadFullPortfolio();
    }
  }

  /** Background full-base index finished → refresh the off-page match set and base-wide summary,
   *  then re-apply filters. Guarded so a scope change mid-build doesn't clobber the new view. */
  private onFullIndexReady(): void {
    if (!this.pagedMode) return;
    this.indexReady.update(v => v + 1);   // trigger journeyMix + any base-wide computeds to recompute
    this.accumulatePagedSummary();   // now uses fullIndexBuilt for base-wide totals
    this.applyFilters();             // recomputes fullBaseMatchIds + dataSource
    this.setProgress(85, 'Indexed full base · loading activity…');
    const exactP = this.loadExactOpenTickets();            // exact open-ticket counts, base-wide
    const attnP = this.loadAttentionDataInBackground();   // Going-quiet / Needs-Attention base-wide
    const llP = this.loadLoveLetterTagsBaseWide();        // A&H love-letter / ask-A&H tags, base-wide (recent window)
    // daily trend snapshot once every input of the four tiles has landed
    void Promise.all([exactP, attnP, llP]).then(() => this.ensureDailySnapshot()).catch(() => {});
  }

  /** B-in-the-background: after first paint + index, load touchpoints + attended coach appointments
   *  base-wide, compute Going-quiet / Needs-Attention across the WHOLE base, then snap the cards. */
  private async loadAttentionDataInBackground(): Promise<void> {
    // already have the contact data (loaded on a prior view) — nothing to do, but finish the
    // progress bar so switching into a second paged view doesn't strand it at 85%.
    if (this.contactDataLoaded()) { this.setProgress(100, 'Up to date'); return; }
    // index not ready yet — onFullIndexReady() re-invokes this once it is, so bail quietly.
    if (!this.fullIndexBuilt) return;
    try {
      await Promise.all([this.loadTouchpoints(), this.loadContactEvents()]);
      this.contactDataLoaded.set(true);
      this.computeBaseWideAttention();
      if (this.pagedMode) {
        this.accumulatePagedSummary();   // snap Going-quiet on the cards
        // if a going-quiet / needs-attention view is open, re-scope its matched set now that the
        // per-row going-quiet flag exists (so it paginates the full base, not just the loaded page).
        if (this.activeLever === 'goingQuiet' || this.activeLever === 'needsAttention' || this.goingQuietOnly) {
          this.applyFilters();
        }
      }
    } catch (e) {
      console.warn('attention data (background) failed', e);
    } finally {
      this.setProgress(100, 'Up to date');
    }
  }

  /** Going-quiet / Needs-Attention over the full lite index, using the latest of the 3 contact
   *  signals (lastTouchMs) — same rule as computeRows, so base-wide matches per-row. */
  private computeBaseWideAttention(): void {
    const now = Date.now();
    let gq = 0, na = 0;
    for (const lite of this.fullIndex) {
      const last = this.lastTouchMs(lite.profileid);
      const daysSince = last != null ? Math.floor((now - last) / 86400000) : null;
      const goingQuiet = daysSince != null && daysSince > this.QUIET_DAYS;
      lite.goingQuiet = goingQuiet;   // flag stays base-wide so the levers can scope the matched set
      // both COUNTS are scoped to the current view (All / Unassigned / one coach); the flag above
      // is not, because the lever filters re-derive their own scope from it.
      if (!this.liteInScope(lite)) continue;
      if (goingQuiet) gq++;
      if (this.isNeedsAttentionLite(lite) && !this.isAddressedLite(lite)) na++;
    }
    this.fullBaseGoingQuiet = gq;
    this.fullBaseNeedsAttention.set(na);
  }

  /** Per-coach path — a SPECIFIC coach is selected. The roster comes from `participant metadata`
   *  (coachedby lives there), so there is no collection scan: build the in-memory index, load the
   *  dependent joins scoped to that coach's participants, and render. */
  private async loadFullPortfolio(): Promise<void> {
    await this.ensureFullIndex();
    const exactP = this.loadExactOpenTickets();   // background; rows re-render when the exact counts land
    this.setProgress(55, 'Loaded base…');
    this.unassignedCount = this.countUnassignedInRoster();

    await this.loadFullDependentsForBase();
    this.setProgress(88, 'Loaded details…');

    this.computeRows();
    this.computeAhSummary();   // roster now known — scope the A&H card (loadAHSummary may have landed first)
    this.setProgress(100, 'Ready');
    void exactP.then(() => this.ensureDailySnapshot()).catch(() => {});   // daily trend snapshot
  }

  /** Distinct profileids in the selected coach's base — from the METADATA roster (coachedby lives
   *  on the metadata doc), so the dependent joins cover every participant the table will render,
   *  including any with no pjp record. */
  private currentBaseProfileIds(): string[] {
    return this.rosterIds();
  }

  /** Load every dependent join for the selected coach's base, SCOPED via batched 'in' queries.
   *  Reuses the exact paged-mode loaders (chunk30 / where(... 'in', chunk)); replaces the old
   *  full-collection scans. Maps merge, so switching between coaches accumulates harmlessly —
   *  computeRows only reads entries for the currently-matched profiles. */
  private async loadFullDependentsForBase(): Promise<void> {
    const baseProfileIds = this.currentBaseProfileIds();
    await this.loadJoinsFor(baseProfileIds);
  }

  // ===================== server-side pagination (ALL / UNASSIGNED) =====================

  /** Accurate KPI counts that can be derived purely from fields on the pjp doc.
   *  Each is best-effort: any that needs a missing composite index just stays 0 (the card
   *  then falls back to the accumulate-over-loaded value). */
  /** Server-side counts that don't need the roster. The old `notStarted` count queried
   *  participantjourneyproduct — removed with the rest of that collection's reads; open tickets
   *  now come from each participant's metadata doc, so nothing here needs a server aggregate.
   *  Kept as a no-op hook so the call sites and the *Ready flags stay intact. */
  private async loadServerCounts(): Promise<void> {
    this.serverActiveReady = false;
    this.serverCountsReady = true;
  }

  /** KPI in paged mode: accurate server counts where available, else accumulate over loaded pages.
   *  Keyed by profileid so revisiting a cached page never double-counts. */
  private accumulatePagedSummary(): void {
    for (const r of this.allRows()) {
      if (this.countedProfiles.has(r.profileid)) continue;
      this.countedProfiles.add(r.profileid);
      // total / lifecycle split / renewalsSoon are derived base-wide from the lite index once it
      // builds (see below); until then these page-accumulated values are the fallback.
      // Lifecycle split = participant-metadata customerstatus (see lifecycleOf). `inactive` stays
      // the SUBSCRIPTION-based counter (subActive) — it backs no tile, only internal reporting.
      if (!r.subActive) this.summary.inactive++;
      switch (this.lifecycleOf(r.customerstatus)) {
        case 'active': this.summary.active++; break;
        case 'nonactive': this.summary.nonActive++; break;
        case 'discontinued': this.summary.discontinued++; break;
        default: this.summary.noStatus++; break;
      }
      if (r.renewalWindow) this.summary.renewalsSoon++;
      if (r.lapsed) this.summary.lapsed++;
      if (r.openTickets > 0) this.summary.withOpenTickets++;
      if (this.isGoingQuietBucket(r)) this.summary.goingQuiet++;
      if (r.notStarted) this.summary.notStarted++;
      if ((r.financialstatus ?? '').toLowerCase() === 'locked') this.summary.paymentsLocked++;
      if ((r.financialstatus ?? '').toLowerCase() === 'defaulted') this.summary.defaulted++;
      if ((r.financialstatus ?? '').toLowerCase() === 'late') this.summary.missed++;
    }
    this.loadedRowCount = this.countedProfiles.size;
    if (this.selectedCoachId === this.UNASSIGNED) { this.unassignedCount = this.loadedRowCount; this.unassignedKnown = true; }
    // Open-tickets count: distinct participants with at least one OPEN ticket, from the lite index
    // (metadata's customersupporttickets / the clientissue open count). This used to prefer a
    // getCountFromServer over `clientissue` for the ALL view — that query went with the rest of the
    // pjp/server-count removal, so reading serverCounts here made the card show a permanent 0.
    if (this.fullIndexBuilt) {
      this.summary.withOpenTickets = this.fullBaseWithOpenTickets;
    }
    // base-wide Going-quiet once the background touchpoint/appointment data has loaded (else it
    // stays the page-accumulated value, which is replaced the moment contact data lands).
    if (this.contactDataLoaded()) this.summary.goingQuiet = this.fullBaseGoingQuiet;
    // Base-wide participant-level counts come from the lite index (one entry per DISTINCT
    // participant). This replaces the pjp-RECORD total and the customerstatus inactive query
    // (both wrong: total counted records, inactive read an empty field). notStarted still uses the
    // server count (a pjp-field query) where available.
    if (this.fullIndexBuilt) {
      // Base-wide summary scoped by the global summary filter. The lite index carries every
      // per-participant flag, so All-view filtering is exact. Band counts (total / lifecycle split)
      // reflect the JOURNEY filter only — so the segments stay visible and switchable — while the
      // lever counts reflect BOTH filters. journeyIdx ⊇ filteredIdx.
      const journeyIdx = this.fullIndex.filter(l => this.liteInScope(l) && this.matchesSummaryJourneyLite(l));
      const filteredIdx = journeyIdx.filter(l => this.matchesSummaryLifecycleLite(l));
      this.summary.total = journeyIdx.length;                                       // distinct participants
      // Lifecycle split reads the participant-metadata customerstatus ONLY (lifecycleOf); the four
      // buckets are mutually exclusive and sum to total. `inactive` remains the subscription-based
      // counter (subActive) and backs no tile.
      this.summary.inactive = journeyIdx.reduce((n, l) => n + (l.subActive ? 0 : 1), 0);
      this.summary.active = journeyIdx.reduce((n, l) => n + (this.lifecycleOf(l.customerstatus) === 'active' ? 1 : 0), 0);
      this.summary.nonActive = journeyIdx.reduce((n, l) => n + (this.lifecycleOf(l.customerstatus) === 'nonactive' ? 1 : 0), 0);
      this.summary.discontinued = journeyIdx.reduce((n, l) => n + (this.lifecycleOf(l.customerstatus) === 'discontinued' ? 1 : 0), 0);
      this.summary.noStatus = journeyIdx.reduce((n, l) => n + (this.lifecycleOf(l.customerstatus) === 'nostatus' ? 1 : 0), 0);
      this.summary.renewalsSoon = filteredIdx.reduce((n, l) => n + (l.renewalWindow ? 1 : 0), 0);
      this.summary.paymentsLocked = filteredIdx.reduce((n, l) => n + ((l.financialstatus ?? '').toLowerCase() === 'locked' ? 1 : 0), 0);
      this.summary.defaulted = filteredIdx.reduce((n, l) => n + ((l.financialstatus ?? '').toLowerCase() === 'defaulted' ? 1 : 0), 0);
      this.summary.missed = filteredIdx.reduce((n, l) => n + ((l.financialstatus ?? '').toLowerCase() === 'late' ? 1 : 0), 0);
      // journeyIdx, NOT filteredIdx: tickets are exempt from the lifecycle filter (see
      // leverIgnoresLifecycle) so the card matches the list it opens.
      this.summary.withOpenTickets = journeyIdx.reduce((n, l) => n + (l.openTickets > 0 ? 1 : 0), 0);
      this.summary.notStarted = filteredIdx.reduce((n, l) => n + (l.notStarted ? 1 : 0), 0);
      this.summary.lapsed = filteredIdx.reduce((n, l) => n + (l.lapsed ? 1 : 0), 0);
      // going-quiet flags land on the lite rows only once contact data loads (computeBaseWideAttention);
      // until then keep the earlier fallback rather than flash 0.
      if (this.contactDataLoaded()) this.summary.goingQuiet = filteredIdx.reduce((n, l) => n + (this.isGoingQuietBucketLite(l) ? 1 : 0), 0);
      // base-wide needs-attention / flagged / shown-count / health — all scoped to the filtered set
      this.fullBaseNeedsAttention.set(filteredIdx.reduce((n, l) => n + (this.isNeedsAttentionLite(l) && !this.isAddressedLite(l) ? 1 : 0), 0));
      this.pagedFilteredCount.set(filteredIdx.length);
      const h = { happy: 0, neutral: 0, unhappy: 0, atRisk: 0, critical: 0, opportunity: 0, notAssessed: 0, total: 0 };
      for (const l of filteredIdx) {
        h.total++;
        switch (this.freshHealth(this.coachHealthByProfile[l.profileid])?.state) {
          case 'HAPPY': h.happy++; break;
          case 'NEUTRAL': h.neutral++; break;
          case 'UNHAPPY': h.unhappy++; break;
          case 'AT_RISK': h.atRisk++; break;
          case 'CRITICAL': h.critical++; break;
          case 'OPPORTUNITY': h.opportunity++; break;
          default: h.notAssessed++; break;
        }
      }
      this.pagedHealth.set(h);
    } else if (this.serverCountsReady) {
      // index not built yet — the counts stay on their page-accumulated values until it lands.
      // (The old notStarted server count queried participantjourneyproduct and is gone with it.)
      this.summary.total = this.loadedRowCount;
    } else {
      this.summary.total = this.loadedRowCount;
    }
    this.refreshTrend();
  }

  private chunk30<T>(arr: T[]): T[][] {
    const out: T[][] = [];
    for (let i = 0; i < arr.length; i += 30) out.push(arr.slice(i, i + 30));
    return out;
  }

  private resetPagedAccumulators(): void {
    this.countedProfiles.clear();
    // Only zero the summary BEFORE the base-wide numbers exist. Once the lite index is built the
    // counts are base-wide (not page-accumulated), so a page reload must not flash them to 0.
    if (!this.fullIndexBuilt) {
      this.summary = { total: 0, active: 0, inactive: 0, renewalsSoon: 0, lapsed: 0, withOpenTickets: 0, goingQuiet: 0, notStarted: 0, paymentsLocked: 0, defaulted: 0, missed: 0, discontinued: 0, nonActive: 0, noStatus: 0 };
    }
    this.loadedRowCount = 0;
  }

  private async loadFirstPage(): Promise<void> {
    this.currentPage = 0;
    this.resetPagedAccumulators();
    if (this.paginator) this.paginator.firstPage();
    // The roster index is built in memory from the meta map (no Firestore read), so it is ready
    // before the first paint: page straight over the matched roster.
    await this.ensureFullIndex();
    this.applyFilters();          // -> sortedMatchedIds() -> renderMatchedPage()
    this.accumulatePagedSummary();
  }

  /** mat-paginator (page) handler — only active in paged mode (full mode lets the dataSource slice). */
  onPageEvent(event: PageEvent): void {
    // page changed — clear the keyboard highlight so it never points at a stale row
    this.focusedRowIndex = -1;
    if (this.pagedMode) void this.onPjpPageChange(event);
  }

  private async onPjpPageChange(event: PageEvent): Promise<void> {
    // Once the index is built we page over the matched set client-side: page-size just RE-SLICES
    // (no refetch, no summary reset), and any page index is a direct slice.
    const indexed = this.pagedMode && this.fullIndexBuilt;
    if (event.pageSize !== this.pageSize) {
      this.pageSize = event.pageSize;
      if (indexed) {
        this.currentPage = 0;
        if (this.paginator) this.paginator.firstPage();
        await this.renderMatchedPage();
      } else {
        await this.loadFirstPage();
      }
      return;
    }
    this.currentPage = event.pageIndex;
    await this.renderMatchedPage();
  }

  /** Load the five heavy joins for exactly the ids not already loaded, then mark them loaded.
   *  Repeat calls for the same ids (paging back, exporting after a full load) do NO Firestore reads.
   *  Writes that mutate a participant's join data (logCall / setHealthState / toggleFlag) update the
   *  shared maps directly, so a cached id stays consistent without a reload. */
  private async loadJoinsFor(profileIds: string[]): Promise<void> {
    const missing = profileIds.filter(id => id && !this.loadedJoinIds.has(id));
    if (!missing.length) return;
    await Promise.all([
      this.loadOpenTicketCountsFor(missing),
      this.loadTouchpointsFor(missing),
      this.loadContactEventsFor(missing),
      this.loadRecentEventRequestsFor(missing),
      this.loadCoachHealthStatesFor(missing),
      this.loadLoveLetterTagsFor(missing),
    ]);
    for (const id of missing) this.loadedJoinIds.add(id);
  }

  // page-scoped variants of the full-collection dependent loaders — merge into the same maps
  private async loadOpenTicketCountsFor(profileIds: string[]): Promise<void> {
    if (!profileIds.length) return;
    try {
      for (const batch of this.chunk30(profileIds)) {
        const snap = await getDocs(query(collection(this.firestore, 'clientissue'), where('clientid', 'in', batch)));
        snap.forEach(d => {
          const data: any = d.data();
          if ((data['status']?.status ?? '').toLowerCase() !== 'open') return;
          const cid = data['clientid'];
          const key = typeof cid === 'string' ? cid : cid?.id;
          if (key) this.openTicketCounts[key] = (this.openTicketCounts[key] ?? 0) + 1;
        });
      }
    } catch (e) { console.warn('open tickets (paged) failed', e); }
  }

  private async loadTouchpointsFor(profileIds: string[]): Promise<void> {
    if (!profileIds.length) return;
    try {
      for (const batch of this.chunk30(profileIds)) {
        const snap = await getDocs(query(collection(this.firestore, 'healthtracker_touchpoint'), where('profileid', 'in', batch)));
        snap.forEach(d => {
          const data: any = d.data();
          const pid = data['profileid'];
          const dt = this.toDate(data['date']);
          if (pid && dt) this.touchpointByProfile[pid] = Math.max(this.touchpointByProfile[pid] ?? 0, dt.getTime());
        });
      }
    } catch (e) { console.warn('touchpoints (paged) failed', e); }
  }

  private async loadContactEventsFor(profileIds: string[]): Promise<void> {
    if (!profileIds.length) return;
    const scoped = { map: {} as Record<string, number>, events: [] as JcDoneEvent[], pending: [] as JcDoneEvent[], obDone: [] as JcDoneEvent[] };
    await this.loadOnboardingApptTypes();
    try {
      for (const batch of this.chunk30(profileIds)) {
        // single-field 'in' on bookedby (refs) — auto-indexed; filter journeycoach/attended client-side
        const refBatch = batch.map(pid => doc(this.firestore, 'profile_data', pid));
        const snap = await getDocs(query(collection(this.firestore, 'appointments'), where('bookedby', 'in', refBatch)));
        snap.forEach(d => {
          const data: any = d.data();
          if (data['journeycoach'] !== true) return;
          // Every JC appointment feeds the Schedule / JC-pipeline cards: classifyJcAppt drops cancelled ones
          // and splits booked (pending / overdue) from attended (done). Classifying ONLY attended docs here
          // (Joshua's F3 port) left a coach's own Schedule at zero booked sessions (hub JCH-07, 2026-11-18).
          this.classifyJcAppt(data, scoped);
          // cancelled JCs never count as contact, even when flagged attended (see loadContactEvents)
          if (data['attended'] !== true || data['cancelled'] === true) return;
          const pid = data['bookedby']?.id ?? (typeof data['profileid'] === 'string' ? data['profileid'] : null);
          const dt = this.toDate(data['starttime']) ?? this.toDate(data['date']);
          if (pid && dt) this.contactEventByProfile[pid] = Math.max(this.contactEventByProfile[pid] ?? 0, dt.getTime());
        });
      }
      // Coach (full) view never runs the base-wide loadContactEvents, so the Schedule / JC-pipeline cards
      // had no events (zeros + "loading…"). Feed them this roster's appointments instead (review F3).
      if (!this.pagedMode && !this.contactDataLoaded()) {
        this.jcDoneEvents.update(a => [...a, ...scoped.events.filter(e => this.isCoachingDone(e))]);
        this.jcPendingEvents.update(a => [...a, ...scoped.pending]);
        this.obDoneEvents.update(a => [...a, ...scoped.obDone]);
        this.contactEventsLoaded.set(true);
      }
    } catch (e) { console.warn('contact events (paged) failed', e); }
  }

  private async loadRecentEventRequestsFor(profileIds: string[]): Promise<void> {
    if (!profileIds.length) return;
    try {
      const requests: any[] = [];
      for (const batch of this.chunk30(profileIds)) {
        const snap = await getDocs(query(collection(this.firestore, 'event participation request'), where('profileid', 'in', batch)));
        snap.forEach(d => requests.push(d.data()));
      }
      // resolve ONLY the referenced event/queue docs by id (cached across pages)
      const eventIds = Array.from(new Set(requests.map(r => r['eventref']?.id).filter(Boolean)));
      await Promise.all(eventIds.filter(id => !(id in this.eventInfoCache)).map(async (id) => {
        try {
          const ev = await getDoc(doc(this.firestore, 'event collection', id));
          if (ev.exists()) { const dd: any = ev.data(); this.eventInfoCache[id] = { name: dd['name'] ?? dd['eventname'] ?? id, start: this.toDate(dd['start_date']) }; return; }
        } catch { /* fall through */ }
        try {
          const qd = await getDoc(doc(this.firestore, 'queue generation', id));
          if (qd.exists()) { const dd: any = qd.data(); this.eventInfoCache[id] = { name: dd['queuename'] ?? id, start: this.toDate(dd['queuestartdate']) }; return; }
        } catch { /* leave unresolved */ }
        this.eventInfoCache[id] = { name: id, start: null };
      }));
      const recent: Record<string, { eventName: string; date: Date | null; status: string; sortMs: number }> = {};
      for (const data of requests) {
        const pid = data['profileid'];
        if (!pid) continue;
        const eventId = data['eventref']?.id ?? null;
        const info = eventId ? this.eventInfoCache[eventId] : null;
        const reqDate = this.toDate(data['doccreateddate']) ?? info?.start ?? null;
        const sortMs = reqDate ? reqDate.getTime() : 0;
        const status = typeof data['status'] === 'string' ? data['status'] : 'requested';
        const existing = recent[pid];
        if (!existing || sortMs > existing.sortMs) recent[pid] = { eventName: info?.name ?? (eventId ?? '—'), date: reqDate, status, sortMs };
      }
      for (const pid of Object.keys(recent)) {
        this.recentEventByProfile[pid] = { eventName: recent[pid].eventName, date: recent[pid].date, status: recent[pid].status };
      }
    } catch (e) { console.warn('recent event requests (paged) failed', e); }
  }

  /** Scoreboard spans the whole base (all coaches) regardless of the table's paging — load it
   *  once on demand. The full touchpoint + contact-event collections are required here because
   *  the scoreboard ranks every coach; the table's full-mode load is now SCOPED, so we pull the
   *  full collections lazily (guarded by fullTouchAndContactLoaded) only when the scoreboard opens. */
  private async ensureScoreboardData(): Promise<void> {
    if (this.scoreboardLoaded) return;
    await this.ensureFullIndex();     // roster from metadata; no participantjourneyproduct read
    if (!this.fullTouchAndContactLoaded) {
      await this.loadTouchpoints();      // populates allTouchpoints + touchpointByProfile (full)
      await this.loadContactEvents();    // populates contactEventByProfile (full)
      this.fullTouchAndContactLoaded = true;
    }
    this.scoreboardLoaded = true;
  }

  // ===================================================================================

  /** Coach list for the Coaches tab and the Viewing selector: STRICTLY `users_roles` docs with
   *  `journeycoach == true` (operator directive, 2026-08-26). No other source, and the `tester`
   *  flag is no longer used to exclude anyone — journeycoach is the only condition.
   *
   *  Consequence worth knowing: a participant whose `coachedby` points at someone who is NOT a
   *  journeycoach has no card to appear under. In the test base all 54 coached participants point
   *  at one id with no journeycoach role doc, so they are counted nowhere on this tab. That is a
   *  DATA problem (role docs vs assignments), deliberately no longer papered over here. */
  private async loadCoaches(): Promise<void> {
    const list: { id: string; name: string }[] = [];
    try {
      const snap = await getDocs(query(collection(this.firestore, 'users_roles'), where('journeycoach', '==', true)));
      snap.forEach(d => {
        const data: any = d.data();
        const id: string | undefined = data['profile_ref']?.id;
        if (!id) return;
        list.push({ id, name: data['name'] ?? this.metaMap?.docdata?.[id]?.['name'] ?? id });
      });
    } catch (e) {
      console.warn('could not load journey coaches', e);
    }
    // the signed-in coach is always selectable in the Viewing dropdown, so they can see their own
    // base even if their role doc is missing/mis-flagged.
    if (this.coachId && !list.some(c => c.id === this.coachId)) {
      list.push({ id: this.coachId, name: this.coachName || this.coachId });
    }
    this.coaches = list.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  }

  /** Load the global participant flags ONCE: every healthtracker_flag doc with flagged == true.
   *  Populates flaggedIds (keyed by profileid). Degrades gracefully on permission-denied — same
   *  pattern as the other loaders — leaving the set empty so the rest of the board still renders. */
  private async loadFlags(): Promise<void> {
    try {
      const snap = await getDocs(query(collection(this.firestore, 'healthtracker_flag'), where('flagged', '==', true)));
      const ids = new Set<string>();
      snap.forEach(d => {
        const pid = (d.data() as any)['profileid'];
        if (pid) ids.add(pid);
      });
      this.flaggedIds.set(ids);
    } catch (e) {
      console.warn('flags load failed (non-fatal)', e);
    }
  }

  /** A&H love-letter / ask-A&H tags for a set of participants (doc item 5), SCOPED via batched
   *  where('profileid','in',chunk). One-shot getDocs (this dashboard keeps no realtime listeners);
   *  unresolved, NON-happy tags (critical / tagged=needs-attn / opportunity) OR-ed per participant.
   *  Feeds the worklist chip + Needs-attention via the row flags. Degrades on permission-denied. */
  private async loadLoveLetterTagsFor(profileIds: string[]): Promise<void> {
    const ids = profileIds.filter(id => id && !(id in this.llTagsByProfile));
    if (!ids.length) return;
    for (const id of ids) this.llTagsByProfile[id] = { critical: false, attention: false, opportunity: false };
    const chunks: string[][] = [];
    for (let i = 0; i < ids.length; i += 30) chunks.push(ids.slice(i, i + 30));
    // Same recent window as the analytics card and the base-wide loader: a years-old critical letter is
    // not a live signal (charan-release fix, lost in the 2026-11-18 merge — hub JCH-03/08).
    const llSince = Date.now() - 180 * 86400000;
    const collect = async (coll: string) => {
      for (const chunk of chunks) {
        try {
          const snap = await getDocs(query(collection(this.firestore, coll), where('profileid', 'in', chunk)));
          snap.forEach(d => {
            const data: any = d.data();
            if (data['resolved'] === true) return;               // resolved in the love-letter dashboard → cleared

            const created = this.toDate(data['created']);
            if (!created || created.getTime() < llSince) return;
            const t = this.llTagsByProfile[data['profileid']];
            if (!t) return;
            if (data['critical'] === true) t.critical = true;
            if (data['tagged'] === true) t.attention = true;     // 'tagged' == needs-attention
            if (data['opportunity'] === true) t.opportunity = true;
          });
        } catch (e) {
          if (this.isPermissionDenied(e)) return;
          console.warn(`${coll} tag load failed (non-fatal)`, e);
        }
      }
    };
    await Promise.all([collect('love letter'), collect('ask AH')]);
  }

  /** Base-wide A&H tags for the ALL / admin paged view (doc item 5): a SINGLE date-bounded read per
   *  collection (recent window, ~180d), client-filtered to unresolved non-happy, setting the lite-index
   *  flags so the base-wide Needs-attention count includes love-letter signals. Recent-window tradeoff:
   *  unresolved tags older than the cutoff aren't counted base-wide (per-coach/per-page stays exact). */
  private async loadLoveLetterTagsBaseWide(): Promise<void> {
    if (!this.fullIndexBuilt) return;
    const since = new Date(Date.now() - 180 * 86400000);
    const map: Record<string, { critical: boolean; attention: boolean }> = {};
    const collect = async (coll: string) => {
      try {
        const snap = await getDocs(query(collection(this.firestore, coll), where('created', '>=', since)));
        snap.forEach(d => {
          const data: any = d.data();
          if (data['resolved'] === true) return;
          const pid = data['profileid'];
          if (!pid) return;
          const t = map[pid] ?? (map[pid] = { critical: false, attention: false });
          if (data['critical'] === true) t.critical = true;
          if (data['tagged'] === true) t.attention = true;
        });
      } catch (e) {
        if (this.isPermissionDenied(e)) return;
        console.warn(`${coll} base-wide tag load failed (non-fatal)`, e);
      }
    };
    await Promise.all([collect('love letter'), collect('ask AH')]);
    for (const l of this.fullIndex) {
      const t = map[l.profileid];
      l.llCritical = !!t?.critical;
      l.llAttention = !!t?.attention;
    }
    this.computeBaseWideAttention();
    if (this.pagedMode) { this.accumulatePagedSummary(); this.applyFilters(); }
  }

  /** Firestore permission-denied detector (code `permission-denied` or a /permission/i message). */
  private isPermissionDenied(e: any): boolean {
    const code = (e?.code ?? '').toString();
    return code.includes('permission-denied') || /permission/i.test(e?.message ?? '');
  }

  private async loadTouchpoints(): Promise<void> {
    const map: Record<string, number> = {};
    const raw: typeof this.allTouchpoints = [];
    try {
      const snap = await getDocs(collection(this.firestore, 'healthtracker_touchpoint'));
      snap.forEach(d => {
        const data: any = d.data();
        const pid = data['profileid'];
        const dt = this.toDate(data['date']);
        if (pid && dt) map[pid] = Math.max(map[pid] ?? 0, dt.getTime());
        // keep the raw row for the Phase-C scoreboard (re-filtered by date range client-side)
        if (pid) raw.push({
          profileid: pid,
          coachid: typeof data['coachid'] === 'string' ? data['coachid'] : (data['coachid']?.id ?? ''),
          date: dt,
          outcome: typeof data['outcome'] === 'string' ? data['outcome'] : null,
          contacted: data['contacted'] === true,
        });
      });
    } catch (e) {
      if (this.isPermissionDenied(e)) this.scoreboardDataBlocked = true;
      console.warn('touchpoint load failed (non-fatal)', e);
    }
    this.touchpointByProfile = map;
    this.allTouchpoints = raw;
  }

  /** Raw coach-contact events (attended journey-coach appointments) -> latest per participant.
   *  More reliable than the drift-prone lastjourneycoachdate field (per research/audit). */
  /** One journey-coach appointment -> completed JC / pending-overdue / completed onboarding, shared by the
   *  base-wide load and the roster-scoped coach load so both classify identically (review F3). */
  private classifyJcAppt(data: any, acc: { map: Record<string, number>; events: JcDoneEvent[]; pending: JcDoneEvent[]; obDone: JcDoneEvent[] }): void {
    const pid = data['bookedby']?.id ?? (typeof data['profileid'] === 'string' ? data['profileid'] : null);
    const dt = this.toDate(data['starttime']) ?? this.toDate(data['date']);
    if (!pid || !dt) return;
    // CANCELLED JCs are excluded outright (operator directive, 2026-08-26). A doc can be
    // attended AND cancelled — 5 of 54 attended JCs in the test base — and those must not
    // count as a completed JC, nor as pending/overdue.
    if (data['cancelled'] === true) return;
    const hosts0: any[] = Array.isArray(data['hosts']) ? data['hosts'] : [];
    const host = hosts0.map(h => (typeof h === 'string' ? h : h?.id)).find(Boolean) ?? null;
    // Onboarding detection hardened (7023d94f): the schedule dialog sets onboarding===true AND a
    // journeyid + participantjourneyproductid ONLY for onboarding calls. Legacy onboarding
    // appointments missing all three markers are still caught by their appointment-type ref
    // (onboardingApptTypeIds), the authoritative discriminator, so onboarding never leaks into
    // the Journey-Coaching schedule.
    const isOnboarding = this.isOnboardingAppt(data);
    if (data['attended'] !== true) {
      // booked and live: future = pending, past = overdue (the slot passed unattended).
      acc.pending.push({ profileid: pid, coachId: host, ms: dt.getTime(), onboarding: isOnboarding });
      return;
    }
    // ACTUAL journey coach only (doc item 6): onboarding calls are ALSO written
    // journeycoach==true on `appointments` (schedule-dialog sets `onboarding: true` only for
    // calltype 'onboarding'), so an attended ONBOARDING must not count as a completed JC or show
    // in the JC-done list. Mirrors the journeycoach-dashboard rule ([null,undefined].includes(onboarding)).
    // Pending/overdue above is intentionally left untouched — the JC-vs-Onboarding schedule split
    // (doc item 1) is handled there separately.
    // Same discriminator as the Schedule split (isOnboardingAppt: flag, journeyid, PJP id, or onboarding
    // appointment-type ref) — checking only `onboarding === true` let a legacy onboarding call count as a
    // coaching session once attended (charan-release cef4e0bd, restored 2026-11-18).
    if (isOnboarding) {
      // Overall Summary: an attended onboarding call = a completed onboarding. Exactly the docs the
      // JC-done rule drops here, so JC completed and Onboarding completed stay disjoint.
      acc.obDone.push({ profileid: pid, coachId: host, ms: dt.getTime(), onboarding: true });
      return;
    }
    acc.map[pid] = Math.max(acc.map[pid] ?? 0, dt.getTime());
    // Keep each event as well — this query IS "JC done" (a journey-coach appointment that was
    // attended), and the JC pipeline metrics need the individual occurrences, not just the
    // latest per participant. `hosts[]` carries the coach who ran it (129/129 populated in the
    // test base, and they resolve to real journeycoach ids), so it attributes per coach.
    const hosts: any[] = Array.isArray(data['hosts']) ? data['hosts'] : [];
    const coachId = hosts.map(h => (typeof h === 'string' ? h : h?.id)).find(Boolean) ?? null;
    acc.events.push({ profileid: pid, coachId, ms: dt.getTime(), onboarding: false });
  }
  /** "JC done" = an attended COACHING session — never an onboarding call (revert guard: jc-pipeline spec).
   *  Reads only its argument; a missing flag (older events) counts as coaching. */
  isCoachingDone(e: { onboarding?: boolean }): boolean {
    return e?.onboarding !== true;
  }

  private async loadContactEvents(): Promise<void> {
    const map: Record<string, number> = {};
    const events: JcDoneEvent[] = [];
    const pending: JcDoneEvent[] = [];
    const obDone: JcDoneEvent[] = [];
    await this.loadOnboardingApptTypes();
    try {
      // ONE read of every journey-coach appointment (the `attended` filter used to be in the
      // query). Splitting client-side gives, from the same snapshot: completed JCs (attended),
      // and the pending / overdue ones the coach-wise view needs — without a second query.
      const snap = await getDocs(query(
        collection(this.firestore, 'appointments'),
        where('journeycoach', '==', true),
      ));
      const acc = { map, events, pending, obDone };
      snap.forEach(d => this.classifyJcAppt(d.data(), acc));
    } catch (e) {
      if (this.isPermissionDenied(e)) this.scoreboardDataBlocked = true;
      console.warn('contact events load failed (non-fatal)', e);
    }
    this.contactEventByProfile = map;
    this.jcDoneEvents.set(events.filter(e => this.isCoachingDone(e)));
    this.jcPendingEvents.set(pending);
    this.obDoneEvents.set(obDone);
    // Schedule cards are ready once the events are in, on the coach (full) path too (review F3).
    this.contactEventsLoaded.set(true);
  }
  private contactEventsLoaded = signal(false);

  // ---- JC pipeline metrics (doc item 8): JC Done Today / Last Week / Last Month ----
  /** Every completed JC (attended journey-coach appointment), from loadContactEvents. Signal so
   *  the cards fill in the moment the background contact load lands. */
  private jcDoneEvents = signal<JcDoneEvent[]>([]);
  /** Booked, not cancelled, not yet marked attended. Future = pending, past = overdue. */
  private jcPendingEvents = signal<JcDoneEvent[]>([]);
  /** Attended ONBOARDING calls (onboarding === true) — the Overall Summary's Onboarding completed. */
  private obDoneEvents = signal<JcDoneEvent[]>([]);

  /** Which count tile is active per schedule column; 'all' = show every booked session (default).
   *  Clicking a Today / Next-7 / Overdue tile filters that column's list to the bucket (toggle off). */
  jcSchedBucket = signal<'all' | 'today' | 'week' | 'overdue'>('all');
  obSchedBucket = signal<'all' | 'today' | 'week' | 'overdue'>('all');
  setSchedBucket(onboarding: boolean, bucket: 'today' | 'week' | 'overdue'): void {
    const sig = onboarding ? this.obSchedBucket : this.jcSchedBucket;
    sig.set(sig() === bucket ? 'all' : bucket);
  }

  /** True when a journeycoach appointment is really an ONBOARDING call — by its own onboarding flag,
   *  its journey/pjp refs, OR (authoritative, catches legacy docs) its appointment-type ref being an
   *  onboarding type. Named so the JC-vs-Onboarding partition is unit-testable (contract spec). */
  private isOnboardingAppt(data: any): boolean {
    const apptTypeId = data?.['appointment']?.id ?? null;
    return data?.['onboarding'] === true
      || data?.['journeyid'] != null
      || data?.['participantjourneyproductid'] != null
      || (apptTypeId != null && this.onboardingApptTypeIds.has(apptTypeId));
  }

  /** Load (once) the set of appointment-type ids that are ONBOARDING calls, so onboarding appointments
   *  missing the onboarding / journeyid / pjp markers (legacy data) are still recognised by their type
   *  ref and kept out of the Journey-Coaching schedule. One read of the small appointmenttype reference
   *  collection, cached for the session. */
  private async loadOnboardingApptTypes(): Promise<void> {
    if (this.onboardingApptTypeIds.size) return;
    try {
      const snap = await getDocs(query(
        collection(this.firestore, 'appointmenttype'),
        where('onboardingcall', '==', true),
      ));
      const ids = new Set<string>();
      snap.forEach(d => {
        ids.add(d.id);
        const fid = (d.data() as any)['id'];
        if (typeof fid === 'string' && fid) ids.add(fid);
      });
      this.onboardingApptTypeIds = ids;
    } catch (e) {
      console.warn('appointmenttype (onboarding) load failed (non-fatal)', e);
    }
  }

  /** Per-coach JC metrics for the Coaches tab (doc item 9). Attribution is the appointment's
   *  `hosts[0]` — the coach who actually ran (or is due to run) the session, which is NOT
   *  necessarily the participant's `coachedby`. Both are real and they disagree in this data;
   *  these numbers describe SESSIONS RUN, the caseload numbers describe ASSIGNMENTS. */
  coachJcStats(coachId: string): {
    doneToday: number; doneWeek: number; doneMonth: number;
    dueToday: number; dueWeek: number; pending: number; overdue: number;
  } {
    const now = Date.now();
    const dayMs = 86400000;
    const startToday = this.startOfDay(new Date()).getTime();
    const endToday = this.endOfDay(new Date()).getTime();
    let doneToday = 0, doneWeek = 0, doneMonth = 0;
    for (const e of this.jcDoneEvents()) {
      if (e.coachId !== coachId || e.ms > now) continue;
      if (e.ms >= startToday) doneToday++;
      if (e.ms >= now - 7 * dayMs) doneWeek++;
      if (e.ms >= now - 30 * dayMs) doneMonth++;
    }
    let dueToday = 0, dueWeek = 0, pending = 0, overdue = 0;
    for (const e of this.jcPendingEvents()) {
      if (e.coachId !== coachId) continue;
      if (e.ms < now) { overdue++; continue; }
      pending++;
      if (e.ms <= endToday) dueToday++;
      if (e.ms <= now + 7 * dayMs) dueWeek++;
    }
    return { doneToday, doneWeek, doneMonth, dueToday, dueWeek, pending, overdue };
  }

  /** Counts for the CURRENT scope (All / Unassigned / one coach): a JC counts when the
   *  participant it was run for is in scope, so the numbers line up with every other card.
   *  Windows are calendar-anchored: today = since midnight; week/month = the last 7 / 30 days. */
  /** The actual span each JC window covers, so the tiles state their period rather than implying
   *  a calendar week/month. "Last week" is the trailing 7 days, "last month" the trailing 30. */
  jcRange(w: 'today' | 'week' | 'month'): { from: Date; to: Date } {
    const now = new Date();
    const dayMs = 86400000;
    if (w === 'today') return { from: this.startOfDay(now), to: now };
    const days = w === 'week' ? 7 : 30;
    return { from: this.startOfDay(new Date(now.getTime() - (days - 1) * dayMs)), to: now };
  }

  /** Which window the JC list below the tiles is showing. */
  jcWindow = signal<'today' | 'week' | 'month'>('month');
  setJcWindow(w: 'today' | 'week' | 'month'): void { this.jcWindow.set(w); }

  /** The individual completed JCs behind the selected tile — WHO it was with and WHEN.
   *  participant + the coach who ran it (appointments.hosts[0]) + the session date, newest first. */
  jcDoneList = computed<{ profileid: string; participant: string; coach: string; date: Date }[]>(() => {
    const now = Date.now();
    const dayMs = 86400000;
    const w = this.jcWindow();
    const from = w === 'today' ? this.startOfDay(new Date()).getTime()
               : w === 'week' ? now - 7 * dayMs
               : now - 30 * dayMs;
    const inScope = new Set(this.rosterIds());
    return this.jcDoneEvents()
      .filter(e => inScope.has(e.profileid) && e.ms <= now && e.ms >= from)
      .sort((a, b) => b.ms - a.ms)
      .map(e => ({
        profileid: e.profileid,
        participant: this.nameOf(e.profileid),
        coach: this.jcCoachName(e.coachId),
        date: new Date(e.ms),
      }));
  });

  /** Display name for the coach who ran a JC: the coach list, then their own metadata doc. */
  private jcCoachName(coachId: string | null): string {
    if (!coachId) return 'Unknown coach';
    return this.coaches.find(c => c.id === coachId)?.name
      ?? this.metaMap?.docdata?.[coachId]?.['name']
      ?? coachId;
  }

  /** Open the participant's slide-over from the JC list (their row may not be on the page). */
  openJcParticipant(profileid: string): void {
    const existing = this.allRows().find(r => r.profileid === profileid);
    this.openSlideover(existing ?? this.buildRow(profileid, Date.now()));
  }

  jcPipeline = computed<{ today: number; week: number; month: number; ready: boolean }>(() => {
    const events = this.jcDoneEvents();
    const ready = this.contactDataLoaded() || this.contactEventsLoaded();
    const now = Date.now();
    const dayMs = 86400000;
    const startToday = this.startOfDay(new Date()).getTime();
    const inScope = new Set(this.rosterIds());
    let today = 0, week = 0, month = 0;
    for (const e of events) {
      if (!inScope.has(e.profileid)) continue;
      if (e.ms > now) continue;                       // a future booking is not a completed JC
      if (e.ms >= startToday) today++;
      if (e.ms >= now - 7 * dayMs) week++;
      if (e.ms >= now - 30 * dayMs) month++;
    }
    return { today, week, month, ready };
  });

  // ---- Schedule (doc item 1): Journey Coaching vs Onboarding, shown as two SEPARATE schedules ----
  //  Source = jcPendingEvents (booked journey-coach appointments not yet attended). Each pending
  //  event carries an `onboarding` flag (set in loadContactEvents) so the same array partitions into
  //  the two schedules with no extra read. Scope + readiness match the JC pipeline (rosterIds /
  //  contactDataLoaded). Replaces the old single "Coming up" card.
  /** Today / next-7-days / overdue counts for one schedule (JC when onboarding=false, else Onboarding). */
  private schedCounts(onboarding: boolean): { today: number; week: number; overdue: number; ready: boolean } {
    const ready = this.contactDataLoaded() || this.contactEventsLoaded();
    const now = Date.now();
    const endToday = this.endOfDay(new Date()).getTime();
    const week7 = endToday + 7 * 86400000;
    const inScope = new Set(this.rosterIds());
    let today = 0, week = 0, overdue = 0;
    for (const e of this.jcPendingEvents()) {
      if ((e.onboarding === true) !== onboarding) continue;   // JC vs Onboarding partition
      if (!inScope.has(e.profileid)) continue;
      if (e.ms < now) { overdue++; continue; }                // slot passed, never marked attended
      if (e.ms <= endToday) today++;
      else if (e.ms <= week7) week++;
    }
    return { today, week, overdue, ready };
  }
  jcSchedCounts = computed(() => this.schedCounts(false));
  obSchedCounts = computed(() => this.schedCounts(true));

  /** One schedule's booked sessions grouped by day (overdue days first, then today, then the next 7
   *  days — same horizon as the tiles). Each row = participant + host coach + time. */
  private schedList(onboarding: boolean): { day: Date; overdue: boolean; items: { profileid: string; participant: string; coach: string; date: Date }[] }[] {
    const todayStart = this.startOfDay(new Date()).getTime();
    const endToday = this.endOfDay(new Date()).getTime();
    const week7 = endToday + 7 * 86400000;
    const inScope = new Set(this.rosterIds());
    const bucket = (onboarding ? this.obSchedBucket : this.jcSchedBucket)();
    const inBucket = (ms: number): boolean => {
      if (bucket === 'all') return ms <= week7;
      const overdue = this.startOfDay(new Date(ms)).getTime() < todayStart;
      if (bucket === 'overdue') return overdue;
      if (bucket === 'today') return !overdue && ms <= endToday;
      return !overdue && ms > endToday && ms <= week7;   // 'week' = Next 7 days
    };
    const rows = this.jcPendingEvents()
      .filter(e => (e.onboarding === true) === onboarding && inScope.has(e.profileid) && inBucket(e.ms))
      .sort((a, b) => a.ms - b.ms);
    const groups = new Map<number, { day: Date; overdue: boolean; items: { profileid: string; participant: string; coach: string; date: Date }[] }>();
    for (const e of rows) {
      const dayKey = this.startOfDay(new Date(e.ms)).getTime();
      let g = groups.get(dayKey);
      if (!g) { g = { day: new Date(dayKey), overdue: dayKey < todayStart, items: [] }; groups.set(dayKey, g); }
      g.items.push({ profileid: e.profileid, participant: this.nameOf(e.profileid), coach: this.jcCoachName(e.coachId), date: new Date(e.ms) });
    }
    return [...groups.values()].sort((a, b) => a.day.getTime() - b.day.getTime());
  }
  jcSchedList = computed(() => this.schedList(false));
  obSchedList = computed(() => this.schedList(true));

  // ---- Follow-ups (item 5): the slide-over's "New log > Schedule" writes healthtracker_activity
  //  {type:'schedule', dueDate}; a {type:'schedule_done', scheduleId} event closes it. Loaded per scope:
  //  a specific coach = batched `profileid in` chunks of the roster (two equality queries per chunk, no
  //  composite index); ALL / UNASSIGNED = the two `type ==` equality reads (same shape as loadAddressed),
  //  filtered to the roster client-side. Signals so the row chip, the slide-over list and the Schedule
  //  card update without a reload after a save / Mark done.
  private fuSched = signal<Record<string, FollowUp>>({});
  private fuDone = signal<Record<string, true>>({});
  private fuLoadedIds = new Set<string>();
  private fuAllLoaded = false;
  /** Open follow-ups per participant, earliest due first (undated last). */
  fuByProfile = computed(() => {
    const done = this.fuDone();
    const out: Record<string, FollowUp[]> = {};
    for (const f of Object.values(this.fuSched())) {
      if (done[f.id]) continue;
      (out[f.profileid] ??= []).push(f);
    }
    for (const k of Object.keys(out)) out[k].sort((a, b) => (a.dueMs ?? Infinity) - (b.dueMs ?? Infinity));
    return out;
  });
  private async loadFollowUps(): Promise<void> {
    const coll = collection(this.firestore, 'healthtracker_activity');
    try {
      const sched: Record<string, FollowUp> = {};
      const done: Record<string, true> = {};
      const take = (snaps: any[]) => snaps.forEach(snap => snap.forEach((d: any) => {
        const x: any = d.data();
        if (x['type'] === 'schedule_done') { if (typeof x['scheduleId'] === 'string') done[x['scheduleId']] = true; return; }
        if (x['type'] !== 'schedule' || typeof x['profileid'] !== 'string') return;
        const due = this.toDate(x['dueDate']);
        sched[d.id] = { id: d.id, profileid: x['profileid'], dueMs: due ? this.startOfDay(due).getTime() : null,
          note: typeof x['note'] === 'string' ? x['note'] : '', actorName: typeof x['actorName'] === 'string' ? x['actorName'] : '' };
      }));
      if (this.pagedMode) {
        if (this.fuAllLoaded) return;
        take(await Promise.all([
          getDocs(query(coll, where('type', '==', 'schedule'))),
          getDocs(query(coll, where('type', '==', 'schedule_done'))),
        ]));
        this.fuAllLoaded = true;
      } else {
        if (this.fuAllLoaded) return;   // base-wide read already covers every roster
        const ids = this.rosterIds().filter(id => !this.fuLoadedIds.has(id));
        if (!ids.length) return;
        take(await Promise.all(this.chunk30(ids).flatMap(c => [
          getDocs(query(coll, where('profileid', 'in', c), where('type', '==', 'schedule'))),
          getDocs(query(coll, where('profileid', 'in', c), where('type', '==', 'schedule_done'))),
        ])));
        ids.forEach(id => this.fuLoadedIds.add(id));
      }
      this.fuSched.update(m => ({ ...m, ...sched }));
      this.fuDone.update(m => ({ ...m, ...done }));
    } catch (e) {
      console.warn('follow-ups load failed (non-fatal)', e);
    }
  }
  /** Earliest open follow-up for a participant (row chip). Undated follow-ups get no chip. */
  rowDue(profileid: string): { ms: number; overdue: boolean } | null {
    return this.fuDueMap()[profileid] ?? null;
  }
  /** Earliest dated open follow-up per participant, stable objects (one per fuByProfile change). */
  private fuDueMap = computed(() => {
    const today = this.startOfDay(new Date()).getTime();
    const out: Record<string, { ms: number; overdue: boolean }> = {};
    const by = this.fuByProfile();
    for (const pid of Object.keys(by)) {
      const f = by[pid].find(x => x.dueMs != null);
      if (f && f.dueMs != null) out[pid] = { ms: f.dueMs, overdue: f.dueMs < today };
    }
    return out;
  });
  /** Bucket of one dated follow-up relative to today. */
  private fuBucketOf(dueMs: number): 'overdue' | 'today' | 'week' | null {
    const today = this.startOfDay(new Date()).getTime();
    if (dueMs < today) return 'overdue';
    if (dueMs === today) return 'today';
    if (dueMs <= today + 7 * 86400000) return 'week';   // days 1-7 after today
    return null;
  }
  /** Follow-ups in the current Viewing scope (roster), dated, open. */
  private fuInScope(): FollowUp[] {
    const inScope = new Set(this.rosterIds());
    const by = this.fuByProfile();
    const out: FollowUp[] = [];
    for (const pid of Object.keys(by)) if (inScope.has(pid)) for (const f of by[pid]) if (f.dueMs != null) out.push(f);
    return out;
  }
  fuCounts(): { today: number; week: number; overdue: number } {
    return this.memo('fuCounts', this.fuKey(), () => {
      const c = { today: 0, week: 0, overdue: 0 };
      for (const f of this.fuInScope()) { const b = this.fuBucketOf(f.dueMs!); if (b) c[b]++; }
      return c;
    });
  }
  /** Inputs of the Follow-ups card: data, scope, roster, day. */
  private fuKey(): any[] {
    return [this.fuByProfile(), this.selectedCoachId, this.metaMap, this.allRows(), this.isoDay(new Date())];
  }
  fuBucket = signal<'all' | 'today' | 'week' | 'overdue'>('all');
  setFuBucket(b: 'today' | 'week' | 'overdue'): void { this.fuBucket.set(this.fuBucket() === b ? 'all' : b); }
  /** The Follow-ups list under the tiles: 'all' = overdue + today + next 7 days (the tiles' horizon). */
  fuList(): { profileid: string; participant: string; note: string; dueMs: number; overdue: boolean }[] {
    const sel = this.fuBucket();
    return this.memo('fuList', [...this.fuKey(), sel], () => this.fuInScope()
      .map(f => ({ f, b: this.fuBucketOf(f.dueMs!) }))
      .filter(x => x.b != null && (sel === 'all' || x.b === sel))
      .sort((a, b) => a.f.dueMs! - b.f.dueMs!)
      .map(({ f, b }) => ({ profileid: f.profileid, participant: this.nameOf(f.profileid), note: f.note, dueMs: f.dueMs!, overdue: b === 'overdue' })));
  }
  /** Slide-over list for one participant (live: read through a callback on every check). */
  private slideoverFollowUps(profileid: string): SlideoverFollowUp[] {
    const today = this.startOfDay(new Date()).getTime();
    return this.memo('so-fu', [profileid, this.fuByProfile(), today], () => (this.fuByProfile()[profileid] ?? []).map(f => ({
      id: f.id, dueDate: f.dueMs != null ? new Date(f.dueMs) : null, note: f.note, actorName: f.actorName,
      overdue: f.dueMs != null && f.dueMs < today,
    })));
  }
  /** Mark done: additive {type:'schedule_done', scheduleId} event; the follow-up leaves every list. */
  async markFollowUpDone(profileid: string, scheduleId: string): Promise<void> {
    try {
      await this.logActivity(profileid, 'schedule_done', { scheduleId });
      this.fuDone.update(m => ({ ...m, [scheduleId]: true }));
      this.guard.openSnackBar('Follow-up marked done', 'Close');
    } catch (e: any) {
      console.error('markFollowUpDone failed', e);
      this.guard.openSnackBar('Could not mark done: ' + (e?.message ?? 'permission denied'), 'Close', 5000);
    }
  }


  /** Scoped A&H love-letter / ask-A&H tags for a set of participants (doc item 5): batched
   *  where('profileid','in',chunk), one-shot getDocs; unresolved, NON-happy tags (critical /
   *  tagged=needs-attn / opportunity) OR-ed per participant, within a recent 180d window applied
   *  client-side (avoids a profileid+created composite index). Degrades on permission-denied. */
  // ---- Ecosystem Health · Ask A&H + Love Letter analytics summary (item 3) — mirrors the original
  //  journeycoach-dashboard's askAHLoveLetterSummary: flag breakdown per collection + combined + resolved,
  //  over a recent window, base-wide. One-shot read of 'ask AH' + 'love letter' (single 'created' filter,
  //  no composite index). tagged = Needs Attention · opportunity = Opportunity · liked = Happy · critical = Critical.
  ahSummary = signal<AHSummary | null>(null);

  /** Native (in-component) A&H drill overlay — replaces the former AhFlagListDialogComponent MatDialog
   *  so the list renders inside .jchd-wrap and themes with the dashboard tokens (dark included). */
  ahDrill = signal<{ title: string; entries: AhDrillEntry[] } | null>(null);
  private ahSummaryLoaded = false;
  /** One row per source A&H / Love Letter document kept behind the analytics card, so a clicked cell
   *  can drill to the exact participants that make up its count (list length reconciles the cell). */
  private ahDocs: { profileid: string; coll: 'ask' | 'love'; liked: boolean; tagged: boolean;
    opportunity: boolean; critical: boolean; resolved: boolean; created: number }[] = [];
  private async loadAHSummary(): Promise<void> {
    if (this.ahSummaryLoaded) return;
    this.ahSummaryLoaded = true;
    const since = new Date(Date.now() - 180 * 86400000);
    const read = async (coll: string): Promise<any[]> => {
      try {
        const snap = await getDocs(query(collection(this.firestore, coll), where('created', '>=', since)));
        return snap.docs.map(d => d.data());
      } catch (e) {
        if (this.isPermissionDenied(e)) return [];
        console.warn(`${coll} summary read failed (non-fatal)`, e);
        return [];
      }
    };
    const [ask, love] = await Promise.all([read('ask AH'), read('love letter')]);
    const mapDoc = (d: any, coll: 'ask' | 'love') => ({
      profileid: typeof d['profileid'] === 'string' ? d['profileid'] : '',
      coll,
      liked: d['liked'] === true, tagged: d['tagged'] === true,
      opportunity: d['opportunity'] === true, critical: d['critical'] === true,
      resolved: d['resolved'] === true,
      created: this.toDate(d['created'])?.getTime() ?? 0,
    });
    this.ahDocs = [...ask.map(d => mapDoc(d, 'ask')), ...love.map(d => mapDoc(d, 'love'))];

    this.ahDocsReady = true;
    this.computeAhSummary();
  }
  private ahDocsReady = false;

  /** The Planning A&H card follows the Viewing selector like every other card (eac54b29, restored after the
   *  2026-11-18 merge): ALL = the whole ecosystem; one coach / Unassigned = only docs on that roster, so a
   *  coach never sees or drills into another coach's participants. Same scope as Overall's ovAhScope(). */
  private ahScopeIds(): Set<string> | null {
    if (this.selectedCoachId === this.ALL) return null;
    return new Set(this.rosterIds());
  }
  /** A doc with no profileid cannot be attributed to a base, so it counts only in the unscoped ALL view. */
  private ahDocsInScope(): typeof this.ahDocs {
    const ids = this.ahScopeIds();
    if (!ids) return this.ahDocs;
    return this.ahDocs.filter(d => d.profileid && ids.has(d.profileid));
  }
  /** Recompute the card from the cached docs for the CURRENT scope — no re-read. */
  private computeAhSummary(): void {
    if (!this.ahDocsReady) return;   // the one read has not landed yet
    const docs = this.ahDocsInScope();
    const ask = docs.filter(d => d.coll === 'ask');
    const love = docs.filter(d => d.coll === 'love');
    const count = (docs: any[]): AHFlagCounts => ({
      total: docs.length,
      tagged: docs.filter(d => d['tagged'] === true).length,
      opportunity: docs.filter(d => d['opportunity'] === true).length,
      liked: docs.filter(d => d['liked'] === true).length,
      critical: docs.filter(d => d['critical'] === true).length,
      resolved: docs.filter(d => d['resolved'] === true).length,
    });
    const all = [...ask, ...love];
    this.ahSummary.set({
      askAH: count(ask),
      loveLetter: count(love),
      liked: all.filter(d => d['liked'] === true).length,
      tagged: all.filter(d => d['tagged'] === true).length,
      opportunity: all.filter(d => d['opportunity'] === true).length,
      critical: all.filter(d => d['critical'] === true).length,
      unflagged: all.filter(d => !d['tagged'] && !d['opportunity'] && !d['liked'] && !d['critical']).length,
      resolvedTotal: all.filter(d => d['resolved'] === true).length,
      resolvedLiked: all.filter(d => d['liked'] && d['resolved']).length,
      resolvedTagged: all.filter(d => d['tagged'] && d['resolved']).length,
      resolvedOpportunity: all.filter(d => d['opportunity'] && d['resolved']).length,
      resolvedCritical: all.filter(d => d['critical'] && d['resolved']).length,
      critAttn: all.filter(d => d['critical'] === true || d['tagged'] === true).length,
    });
  }

  /** A&H analytics card drill-down: list the participants behind a clicked count, then open the one
   *  the coach taps. `coll` scopes to a collection ('both' = combined); `flag` picks the predicate;
   *  `resolvedOnly` restricts to resolved docs. One row per matching document (no de-dup) so the list
   *  length equals the clicked cell's number. */
  openAhDrill(
    coll: 'ask' | 'love' | 'both',
    flag: 'all' | 'liked' | 'tagged' | 'opportunity' | 'critical' | 'unflagged' | 'critattn',
    resolvedOnly: boolean, title: string, scope?: Set<string>,
  ): void {
    const flagged = (d: { liked: boolean; tagged: boolean; opportunity: boolean; critical: boolean }) =>
      d.liked || d.tagged || d.opportunity || d.critical;
    const sc = scope ?? this.ahScopeIds() ?? undefined;   // Planning card + Overall: the Viewing-as scope (ALL = no filter)
    const docs = this.ahDocs.filter(d => {
      if (sc && !sc.has(d.profileid)) return false;
      if (coll !== 'both' && d.coll !== coll) return false;
      if (resolvedOnly && !d.resolved) return false;
      switch (flag) {
        case 'all': return true;
        case 'unflagged': return !flagged(d);
        case 'critattn': return d.critical || d.tagged;
        default: return d[flag] === true;
      }
    });
    if (!docs.length) return;
    const entries: AhDrillEntry[] = docs
      .slice()
      .sort((a, b) => b.created - a.created)
      .map(d => ({ profileid: d.profileid, name: d.profileid ? this.nameOf(d.profileid) : 'Unknown participant', created: d.created }));
    this.drillQuery = '';
    this.ahDrill.set({ title, entries });
  }

  /** Close the native A&H drill overlay. */
  closeAhDrill(): void { this.ahDrill.set(null); this.drillQuery = ''; }
  /** Name search in the drill dialog (2026-11-20). Matches the name and the second line, so a coach
   *  change can also be found by either coach or by who made it. Export downloads only the matches. */
  drillQuery = '';
  readonly drillText = (e: AhDrillEntry): string => `${e.name} ${e.detail ?? ''}`;

  /** Export the open drill list (every Summary / Overall / HQ / A&H drill uses this overlay).
   *  Participant details come from the lite index (whole base) or the loaded rows. */
  exportAhDrill(drill: { title: string; entries: AhDrillEntry[] }): void {
    const lite = new Map<string, { number: string | null; journeyname: string; customerstatus: string | null; financialstatus: string | null }>();
    for (const l of this.fullIndex) lite.set(l.profileid, l);
    for (const r of this.allRows()) if (!lite.has(r.profileid)) lite.set(r.profileid, r);
    // drill-specific columns (e.g. From coach / To coach / Changed by) go right after the name
    const extraCols: string[] = [];
    for (const e of drill.entries) for (const k of Object.keys(e.extra ?? {})) if (!extraCols.includes(k)) extraCols.push(k);
    const rows: unknown[][] = [['Name', ...extraCols, 'Phone', 'Journey', 'Customer status', 'Financial status', 'Date', 'Profile ID']];
    for (const e of drill.entries) {
      const l = e.profileid ? lite.get(e.profileid) : undefined;
      rows.push([e.name, ...extraCols.map(k => e.extra?.[k] ?? ''), l?.number ?? '', l ? this.journeyKey(l.journeyname) : '',
        l?.customerstatus ?? '', l?.financialstatus ?? '', e.created ? fmtExportDate(new Date(e.created)) : '', e.profileid ?? '']);
    }
    exportXlsx(drill.title, [{ name: 'Participants', rows }]);
  }

  /** Row click in the A&H drill: close the overlay and open that participant's slide-over. */
  pickAhDrill(e: AhDrillEntry): void {
    if (!e.profileid) return;
    this.ahDrill.set(null);
    this.openJcParticipant(e.profileid);
  }

  /** Escape closes the drill. Kept SEPARATE from onKeydown (which early-returns off the base view and
   *  when a MatDialog is open) because the drill opens from the Summary tab. */
  @HostListener('document:keydown.escape')
  onAhDrillEscape(): void { if (this.ahDrill()) this.closeAhDrill(); }



  /** Coach-set Health State: read the 'healthtracker_healthstate' audit collection once and keep
   *  the MOST RECENT doc per participant (by date). Each save is a new doc (history preserved);
   *  the latest is the current state. Degrades to none on failure. */
  private async loadCoachHealthStates(): Promise<void> {
    const latest: Record<string, { state: CoachHealthState; note: string; date: Date | null; sortMs: number }> = {};
    try {
      const snap = await getDocs(collection(this.firestore, 'healthtracker_healthstate'));
      snap.forEach(d => {
        const data: any = d.data();
        const pid = data['profileid'];
        if (!pid) return;
        // map legacy values (SAD->UNHAPPY, EVANGELIST->HAPPY) to the coach-set scale on read.
        const state = normalizeCoachHealth(data['state']);
        if (!state) return;
        const dt = this.toDate(data['date']);
        const sortMs = dt ? dt.getTime() : 0;
        const existing = latest[pid];
        if (!existing || sortMs >= existing.sortMs) {
          latest[pid] = { state, note: typeof data['note'] === 'string' ? data['note'] : '', date: dt, sortMs };
        }
      });
    } catch (e) {
      console.warn('coach health state load failed (non-fatal)', e);
    }
    const out: Record<string, { state: CoachHealthState; note: string; date: Date | null }> = {};
    for (const pid of Object.keys(latest)) {
      out[pid] = { state: latest[pid].state, note: latest[pid].note, date: latest[pid].date };
    }
    this.coachHealthByProfile = out;
    this.coachHealthFullLoaded = true;
  }

  /** Scoped coach-set Health State — query healthtracker_healthstate by the
   *  current page's profileids (batched 'in' of 30) and merge the MOST RECENT per participant
   *  into coachHealthByProfile. Avoids the full-collection scan in paged (ALL / UNASSIGNED) views. */
  private async loadCoachHealthStatesFor(profileIds: string[]): Promise<void> {
    if (!profileIds.length) return;
    try {
      for (const batch of this.chunk30(profileIds)) {
        const snap = await getDocs(query(collection(this.firestore, 'healthtracker_healthstate'), where('profileid', 'in', batch)));
        snap.forEach(d => {
          const data: any = d.data();
          const pid = data['profileid'];
          // map legacy values (SAD->UNHAPPY, EVANGELIST->HAPPY) to the coach-set scale on read.
          const state = normalizeCoachHealth(data['state']);
          if (!pid || !state) return;
          const dt = this.toDate(data['date']);
          const ms = dt ? dt.getTime() : 0;
          const existing = this.coachHealthByProfile[pid];
          const existingMs = existing?.date ? existing.date.getTime() : -1;
          if (!existing || ms >= existingMs) {
            this.coachHealthByProfile[pid] = { state, note: typeof data['note'] === 'string' ? data['note'] : '', date: dt };
          }
        });
      }
    } catch (e) { console.warn('coach health states (paged) failed', e); }
  }

  // ===================== Participants roster (operator directive, 2026-08-26) =====================
  // The Participants tab is built from `participant metadata` — ONE doc per participant, which
  // already carries coach (coachedby), journey (activejourney), finance (financialstatus),
  // status (customerstatus), subscription (subscriptionend) and tickets (customersupporttickets).
  // participantjourneyproduct is NOT read by this dashboard at all (operator directive).
  //
  // Why: the roster used to come from pjp, one doc per journey-PRODUCT, gated on
  // `journeystatus in [...]`. That made a participant's existence depend on their products'
  // statuses — people with a real customerstatus vanished from the screen — and forced the
  // merge-by-profileid dedup below. Metadata is 1:1 with participants, so neither problem exists.

  /** Display name: the participant's own metadata doc, then anything the name backfill recovered
   *  from profile_data, then the raw id as a last resort. */
  private nameOf(profileid: string): string {
    return this.metaMap?.docdata?.[profileid]?.['name']
      ?? this.nameBackfill[profileid]
      ?? profileid;
  }

  /** ~6% of `participant metadata` docs carry no `name`, but profile_data usually does. Rather
   *  than read that whole collection, fetch ONLY the missing ids (batched documentId() 'in'
   *  queries) so those rows show a person instead of a document id. */
  private nameBackfill: Record<string, string> = {};
  private async backfillMissingNames(): Promise<void> {
    const docs = this.metaMap?.docdata ?? {};
    const missing = Object.keys(docs).filter(id => docs[id]?.['name'] == null);
    if (!missing.length) return;
    try {
      for (const batch of this.chunk30(missing)) {
        const snap = await getDocs(query(
          collection(this.firestore, 'profile_data'), where(documentId(), 'in', batch)));
        snap.forEach(d => {
          const n = (d.data() as any)?.['name'];
          if (n != null) this.nameBackfill[d.id] = String(n);
        });
      }
    } catch (e) {
      console.warn('name backfill failed (rows fall back to the profileid)', e);
    }
  }

  /** Customer-status filter options, DERIVED FROM THE DATA rather than hardcoded.
   *
   *  The dropdown used to offer only Active / Late / Discontinued — so 'non active' (20 people in
   *  the test base), 'banned', 'none' and blank were unreachable, and the list silently disagreed
   *  with the status band above it. Options are now every distinct `customerstatus` actually
   *  present, in the exact stored wording (matching is an exact string compare), plus an explicit
   *  entry for participants who have no status at all.
   *
   *  `value` is the raw stored token — never prettify it, the filter compares it verbatim.
   *  BLANK_STATUS is a sentinel for "field missing / empty", which cannot be expressed as a value. */
  readonly BLANK_STATUS = '__blank__';
  statusOptions: { value: string; label: string; count: number }[] = [];

  /** Exact-token compare, with BLANK_STATUS meaning "no customerstatus on the doc". */
  private statusMatches(value: string | null | undefined): boolean {
    const token = value == null ? '' : String(value).trim();
    return this.statusFilter === this.BLANK_STATUS ? token === '' : token === this.statusFilter;
  }

  private rebuildStatusOptions(): void {
    const counts = new Map<string, number>();
    let blank = 0;
    for (const id of Object.keys(this.metaMap?.docdata ?? {})) {
      const raw = this.metaMap.docdata[id]?.['customerstatus'];
      const token = raw == null ? '' : String(raw).trim();
      if (!token) { blank++; continue; }
      counts.set(token, (counts.get(token) ?? 0) + 1);
    }
    const out = [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([value, count]) => ({ value, label: this.titleCaseStatus(value), count }));
    if (blank > 0) out.push({ value: this.BLANK_STATUS, label: 'No status', count: blank });
    this.statusOptions = out;
  }

  /** Display-only prettifier: 'non active' -> 'Non active'. The stored token is never altered. */
  private titleCaseStatus(v: string): string {
    return v.charAt(0).toUpperCase() + v.slice(1);
  }

  /** Human label for a journey id. NEVER returns the raw document id: `journeyNameMap[id] ?? id`
   *  used to fall through to the id itself, so a participant whose `activejourney` points at a
   *  missing journey doc (or one whose `journey` name field is blank) rendered as a string of
   *  random-looking characters in the table, the worklist and the By-journey chips. Those cases
   *  now read "Unknown journey", which is honest and groups them together in the filter. */
  private journeyLabelFor(journeyId: string | null | undefined): string {
    if (!journeyId) return '-';
    const name = this.journeyNameMap[journeyId];
    return (name != null && String(name).trim() !== '') ? String(name) : 'Unknown journey';
  }

  /** Every participant in scope, from the metadata collection. One id per person, no dedup. */
  private rosterIds(): string[] {
    const docs = this.metaMap?.docdata ?? {};
    const showAll = this.selectedCoachId === this.ALL;
    const showUnassigned = this.selectedCoachId === this.UNASSIGNED;
    const out: string[] = [];
    for (const id of Object.keys(docs)) {
      const cb = docs[id]?.['coachedby'];
      if (showUnassigned) { if (!this.isUnassigned(cb)) continue; }
      else if (!showAll && !this.isMine(cb, this.selectedCoachId)) continue;
      out.push(id);
    }
    return out;
  }

  /** Participants in the whole metadata collection with no coach assigned. */
  private countUnassignedInRoster(): number {
    const docs = this.metaMap?.docdata ?? {};
    let n = 0;
    for (const id of Object.keys(docs)) if (this.isUnassigned(docs[id]?.['coachedby'])) n++;
    return n;
  }

  /** When set, computeRows() builds ONLY these participants (one page of the roster). */
  private rowIds: string[] | null = null;

  /** Build one PortfolioRow from the participant's metadata doc, joining pjp for the rest. */
  private buildRow(profileid: string, now: number): PortfolioRow {
    const meta: any = this.metaMap?.docdata?.[profileid] ?? {};
    // JOURNEY / SUBSCRIPTION — both straight off the metadata doc.
    const journeyId: string | null =
      (typeof meta['activejourney'] === 'string' && meta['activejourney']) || null;
    const subEnd = this.toDate(meta['subscriptionend']);

    // Last touch = attended coach appointments + logged touchpoints. The profile_data
    // `lastjourneycoachdate` field is deliberately NOT used here: it is written from the most
    // recent NON-CANCELLED appointment by starttime, including FUTURE ones, so it could push
    // last-touch into the future and silently suppress going-quiet. It is now shown, unmixed,
    // in the slide-over only (operator directive, 2026-08-26).
    const lastCoach = this.maxDate(
      this.contactEventByProfile[profileid] ? new Date(this.contactEventByProfile[profileid]) : null,
      this.touchpointByProfile[profileid] ? new Date(this.touchpointByProfile[profileid]) : null,
    );
    const daysSinceCoach = lastCoach ? Math.floor((now - lastCoach.getTime()) / 86400000) : null;
    const daysToRenewal = subEnd ? Math.floor((subEnd.getTime() - now) / 86400000) : null;
    const subActive = daysToRenewal != null && daysToRenewal >= 0;

    const row: PortfolioRow = {
      profileid,
      name: this.nameOf(profileid),
      number: meta['phonenumber'] ?? meta['number'] ?? null,
      email: meta['email'] ?? null,
      coachname: this.coachNameFor(meta['coachedby']),
      coachedby: meta['coachedby'] ?? null,
      journeyname: this.journeyLabelFor(journeyId),
      atcmodel: journeyId ? (this.atcByJourney[journeyId] ?? null) : null,
      productType: journeyId ? (this.typeByJourney[journeyId] ?? 'other') : 'other',
      // journeystatus + onboarded lived ONLY on pjp, which this dashboard no longer reads.
      journeystatus: '',
      subscriptionend: subEnd,
      purchasedate: this.toDate(meta['purchasedate']),
      customerstatus: meta['customerstatus'] ?? null,
      financialstatus: meta['financialstatus'] ?? null,
      // opportunities were pjp fields; metadata's product arrays are the nearest equivalent.
      opportunities: Array.isArray(meta['unconsumedproducts']) ? meta['unconsumedproducts'] : [],
      opportunitiesConsumed: Array.isArray(meta['consumedproducts']) ? meta['consumedproducts'] : [],
      totalpurchasevalue: this.num(meta['pp_totalpurchasevalue']),
      balance: this.balanceFor(meta),
      emi: this.num(meta['emi']),
      lastcoachdate: lastCoach,
      daysSinceCoach,
      daysToRenewal,
      // TICKETS — metadata's own open-ticket count (verified against clientippue: it tracks the
      // OPEN count, not the total). Removes the need to scan clientissue for the row value.
      openTickets: this.openTicketsFor(meta, profileid),
      onboarded: false,          // pjp-only field; no longer read
      goingQuiet: false,
      flagged: this.flaggedIds().has(profileid),
      llCritical: !!this.llTagsByProfile[profileid]?.critical,
      llAttention: !!this.llTagsByProfile[profileid]?.attention,
      llOpportunity: !!this.llTagsByProfile[profileid]?.opportunity,
      renewalWindow: daysToRenewal != null && daysToRenewal >= 0 && daysToRenewal <= this.RENEWAL_DAYS,
      subActive,
      lapsed: daysToRenewal != null && daysToRenewal < 0 && daysToRenewal >= -this.LAPSED_DAYS
        && !this.isInactiveStatus(meta['customerstatus']),
      // NOT-STARTED is permanently false: it needs pjp's journeystatus + onboarded, and this
      // dashboard no longer reads that collection (operator directive, 2026-08-26). No metadata
      // proxy is usable — the best candidate flagged 123 people to catch 8 (115 false positives).
      // The flag, lever and scoring term are left in place so re-sourcing it is a one-function change.
      notStarted: false,
      priority: 0, priorityBand: 'Low', reason: '',
      pjpIds: [],                // assignment writes go to the metadata doc, not pjp

      recentEventRequest: this.recentEventByProfile[profileid] ?? null,
      coachHealthState: this.freshHealth(this.coachHealthByProfile[profileid]),
      healthState: null, healthCoverage: 0,
    };
    row.goingQuiet = row.subActive && daysSinceCoach != null && daysSinceCoach > this.QUIET_DAYS;
    this.scoreRow(row);
    if (this.SHOW_HEALTH) this.scoreHealth(row);
    return row;
  }

  /** OPEN tickets for one participant — never a lifetime total.
   *
   *  ONE source at any given moment, so the summary card and the table can never disagree:
   *
   *   • before the base-wide clientissue read lands → metadata's `customersupporttickets`
   *   • after it lands  → the exact count of `clientissue` docs whose status is 'open'
   *
   *  The gate is `openTicketsExact`, NOT `loadedJoinIds`. Gating on per-page joins was the bug:
   *  the lite index (built before any joins) counted from metadata while the visible rows counted
   *  from clientissue, so the "Open tickets" card and the list it opened reported different
   *  numbers. In test data metadata said 21 people and clientissue said 28 — 7 participants have
   *  open tickets but no `customersupporttickets` field at all, so metadata alone undercounts. */
  private openTicketsExact = false;
  private openTicketsFor(meta: any, profileid: string): number {
    if (this.openTicketsExact) return this.openTicketCounts[profileid] ?? 0;
    const n = meta?.['customersupporttickets'];
    if (typeof n === 'number' && isFinite(n)) return Math.max(0, Math.round(n));
    const parsed = this.num(n);
    if (parsed != null && isFinite(parsed)) return Math.max(0, Math.round(parsed));
    return this.openTicketCounts[profileid] ?? 0;
  }

  /** Background: one `clientissue` read, then re-count every lite row and re-render. Until this
   *  completes the board runs on metadata's counts — consistently, in both places. */
  private async loadExactOpenTickets(): Promise<void> {
    if (this.openTicketsExact) return;
    const counts = await this.ensureFullBaseOpenTickets();
    Object.assign(this.openTicketCounts, counts);
    this.openTicketsExact = true;
    const metaDocs: any = this.metaMap?.docdata ?? {};
    for (const lite of this.fullIndex) {
      lite.openTickets = this.openTicketsFor(metaDocs[lite.profileid], lite.profileid);
    }
    this.fullBaseWithOpenTickets = this.fullIndex.reduce((n, l) => n + (l.openTickets > 0 ? 1 : 0), 0);
    this.recomputeSummary();
    this.applyFilters();
  }

  computeRows(): void {
    const now = Date.now();
    // NOTE: selection is NOT cleared here. Clearing on every computeRows() (which runs on search /
    // filter / page) was what wiped the user's picks. Selection is persistent and survives
    // search/filter/paging; it is cleared only after a successful assignSelected() (or pruned there).
    const ids = this.rowIds ?? this.rosterIds();
    const rows = ids.map(id => this.buildRow(id, now));

    this.matchedCount = rows.length;
    this.allRows.set(rows.sort((a, b) => b.priority - a.priority));
    // financeOptions is a getter over the current base now — nothing to rebuild here.
    if (!this.pagedMode) this.computeSummary();
    this.applyFilters();
  }

  // Priority weights: revenue-at-risk first — lapsed/renewal/financial outrank going-quiet;
  // going-quiet capped at 20 so it can't outrank an imminent renewal; bands High>=40 / Medium>=22
  // (all provisional, tune on data).
  private scoreRow(r: PortfolioRow): void {
    let p = 0;
    const drivers: string[] = [];

    if (r.daysSinceCoach != null && r.daysSinceCoach > this.QUIET_DAYS) {
      p += Math.min(r.daysSinceCoach, 180) / 180 * 20;
      drivers.push(`quiet ${r.daysSinceCoach}d`);
    }
    if (r.notStarted) { p += 24; drivers.push('journey not started'); }
    if (r.lapsed) { p += 40; drivers.push(`lapsed ${Math.abs(r.daysToRenewal ?? 0)}d ago`); }
    if (r.renewalWindow) {
      p += (this.RENEWAL_DAYS - (r.daysToRenewal ?? this.RENEWAL_DAYS)) / this.RENEWAL_DAYS * 32;
      if (this.continuityOpen(r)) p += 8;
      drivers.push(`renewal ${r.daysToRenewal}d`);
    }
    const fin = (r.financialstatus ?? '').toLowerCase();
    if (fin === 'defaulted' || fin === 'locked') { p += 26; drivers.push(`${fin} payments`); }
    else if (fin === 'late') { p += 15; drivers.push('late payments'); }
    // NOTE: customerstatus 'late' means the participant is gone (unactionable) — it does NOT add
    // priority and such rows are excluded from the active board (see isInactiveStatus / applyFilters).
    if (r.openTickets > 0) { p += Math.min(r.openTickets, 3) * 4; drivers.push(`${r.openTickets} open ticket${r.openTickets > 1 ? 's' : ''}`); }
    if (r.llCritical) { p += this.W_LL_CRITICAL; drivers.push('A&H critical'); }
    if (r.llAttention) { p += this.W_LL_ATTENTION; drivers.push('A&H needs attention'); }

    r.priority = Math.max(0, Math.min(100, Math.round(p)));
    r.priorityBand = r.priority >= 40 ? 'High' : r.priority >= 22 ? 'Medium' : 'Low';
    r.reason = drivers.length ? `${drivers.slice(0, 2).join(' + ')} → ${this.actionFor(r)}` : 'On track';
    r.naReasons = this.naReasonsFor(r);
  }

  /** Phase-2 (gated): compute the Health state from whatever signals exist today. Sparse until
   *  instrumentation lands; the engine reports coverage. Not displayed unless SHOW_HEALTH. */
  private scoreHealth(r: PortfolioRow): void {
    const signals: ParticipantSignals = {
      engagement: {
        coachTouchpointRecency: recencyScore(r.lastcoachdate, 30, 180),
        appActivityRecency: null,
        pendingActionsCleared: null,
        attendanceRate: null,
      },
      progress: { aelImprovement: null, evolutionStage: null, journeyPace: null, interimAdherence: null },
      wins: { confirmedWins: null },
      relationship: { cadenceKept: null, responsiveness: null, satisfaction: null },
      advocacy: {
        referralGiven: this.referralGiven(r),
        testimonial: null,
        wishlistShared: null,
      },
    };
    const res = computeHealth(signals, normalizeTier(r.atcmodel));
    r.healthState = res.state;
    r.healthCoverage = res.coverage;
  }

  private continuityOpen(r: PortfolioRow): boolean {
    return r.opportunities.some(o => /continuity/i.test(o)) && !r.opportunitiesConsumed.some(o => /continuity/i.test(o));
  }
  private referralGiven(r: PortfolioRow): boolean {
    return r.opportunitiesConsumed.some(o => /referral/i.test(o));
  }

  private actionFor(r: PortfolioRow): string {
    if (r.lapsed) return 'win-back';
    if (r.renewalWindow) return 'continuity call';
    if (r.notStarted) return 'kickstart journey';
    const fin = (r.financialstatus ?? '').toLowerCase();
    if (fin === 'defaulted' || fin === 'locked' || fin === 'late') return 'finance follow-up';
    if (r.openTickets > 0) return 'resolve support';
    if (r.goingQuiet) return 're-engage';
    return 'check in';
  }

  /** SINGLE SOURCE OF TRUTH for the lifecycle split. Reads the PARTICIPANT METADATA
   *  `customerstatus` field ONLY — never the subscription dates. The platform writes
   *  'active' / 'non active' / 'discontinued' (plus the legacy 'late' / 'banned' tokens that
   *  the sales + journeycoach dashboards already fold into discontinued, and 'inactive',
   *  the older spelling of 'non active'). Anything else — blank, null, 'regular' — is
   *  'nostatus' so those people stay visible instead of being silently counted as Active. */
  lifecycleOf(s: string | null | undefined): 'active' | 'nonactive' | 'discontinued' | 'nostatus' {
    const t = (s ?? '').toLowerCase().trim().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ');
    if (t === 'active') return 'active';
    if (t === 'non active' || t === 'nonactive' || t === 'inactive') return 'nonactive';
    if (t === 'discontinued' || t === 'banned' || t === 'late') return 'discontinued';
    return 'nostatus';
  }

  isInactiveStatus(s: string | null | undefined): boolean {
    return this.lifecycleOf(s) === 'discontinued';
  }

  /** Map a journey's `type` field (and name) to a product type. Mirrors the sales/delivery
   *  dashboards: type 'Eco system' -> ecosystem, 'DFU' -> dfu, the FTO journey -> gifts. */
  private classifyJourneyType(type: any, journeyName: any): ProductType {
    if ((journeyName ?? '') === 'FTO') return 'gifts';
    const t = (typeof type === 'string' ? type : '').trim().toLowerCase();
    if (t === 'eco system' || t === 'ecosystem') return 'ecosystem';
    if (t === 'dfu') return 'dfu';
    return 'other';
  }

  /** Human label for a product type (used by the filter chips / option labels). */
  productTypeLabel(t: ProductType | ''): string {
    switch (t) {
      case 'ecosystem': return 'Ecosystem';
      case 'dfu': return 'DFU';
      case 'gifts': return 'Gifts';
      case 'other': return 'Other';
      default: return 'All';
    }
  }

  /** Open the participant slide-over (right-side overlay) instead of navigating to /userprofile.
   *  Hands the in-memory row to the panel, which runs its own scoped reads for the detail. */
  async openSlideover(row: PortfolioRow): Promise<void> {
    // ONE-SHOT load this participant's unified activity timeline (newest first, capped). No realtime
    // listener — getDocs only. Degrades gracefully to an empty timeline on permission-denied.
    const activity = await this.loadActivityTimeline(row.profileid);
    const data: SlideoverData = {
      row,
      coaches: this.coaches,
      activity,
      // the slide-over is presentational; these callbacks run the dashboard's real writes.
      onLog: (type, payload) => this.handleSlideoverLog(row, type, payload),
      onToggleFlag: (note: string) => this.toggleFlag(row, note),
      onAssignCoach: (coachIdOrNull: string | null) =>
        coachIdOrNull ? this.assignCoachToRow(row, coachIdOrNull) : this.unassignCoach(row),
      addressed: this.isAddressed(row),
      needsAttention: this.isNeedsAttention(row),
      onMarkAddressed: (next: boolean) => this.markAddressed(row, next),
      followUps: () => this.slideoverFollowUps(row.profileid),
      onFollowUpDone: (scheduleId: string) => this.markFollowUpDone(row.profileid, scheduleId),
      isDark: this.isDark,   // the slide-over + its composer render in CDK overlays outside .jchd-wrap
    };
    this.dialog.open(ParticipantSlideoverComponent, {
      data,
      width: 'min(520px, 100vw)',
      height: '100dvh',
      position: { right: '0', top: '0' },
      panelClass: this.isDark ? ['jchd-slideover-panel', 'jchd-overlay-dark'] : 'jchd-slideover-panel',
      // a11y: label the dialog by the participant-name heading and move focus into the panel
      // (the close button) on open, instead of leaving focus on the trigger outside the overlay.
      ariaLabelledBy: 'so-title',
      autoFocus: '.so-close',
    });
  }

  /** Route the slide-over's inline Log composer to the matching dashboard write. */
  private handleSlideoverLog(row: PortfolioRow, type: ActivityType, payload: SlideoverLogPayload): void {
    switch (type) {
      case 'call':
        void this.writeCall(row, payload.outcome ?? 'reached', (payload.note ?? '').trim(), payload.nextActionDate ?? null);
        break;
      case 'health':
        if (payload.state) void this.writeHealth(row, payload.state, (payload.note ?? '').trim());
        break;
      case 'schedule':
        void this.writeSchedule(row, payload.dueDate ?? null, (payload.note ?? '').trim());
        break;
      case 'note':
        void this.writeNote(row, (payload.note ?? '').trim());
        break;
    }
  }

  /** One-shot read of a participant's healthtracker_activity events, newest first (limit 50),
   *  mapped to the slide-over's display shape. NO onSnapshot listener. Degrades to [] on failure. */
  private async loadActivityTimeline(profileid: string): Promise<SlideoverActivityItem[]> {
    try {
      const snap = await getDocs(query(
        collection(this.firestore, 'healthtracker_activity'),
        where('profileid', '==', profileid),
        orderBy('timestamp', 'desc'),
        limit(50),
      ));
      const items: SlideoverActivityItem[] = [];
      snap.forEach(d => {
        const data: any = d.data();
        items.push({
          type: data['type'] as ActivityType,
          actorName: typeof data['actorName'] === 'string' ? data['actorName'] : '',
          date: this.toDate(data['timestamp']),
          note: typeof data['note'] === 'string' ? data['note'] : '',
          outcome: typeof data['outcome'] === 'string' ? data['outcome'] : null,
          state: data['state'] ? normalizeCoachHealth(data['state']) : null,
          flagged: data['flagged'] === true,
          dueDate: this.toDate(data['dueDate']),
          action: typeof data['action'] === 'string' ? data['action'] : null,
          fromCoachName: typeof data['fromCoachName'] === 'string' ? data['fromCoachName'] : null,
          toCoachName: typeof data['toCoachName'] === 'string' ? data['toCoachName'] : null,
        });
      });
      return items;
    } catch (e) {
      console.warn('activity timeline load failed (non-fatal)', e);
      return [];
    }
  }

  /** Read-only keyboard navigation for the base table — lets power users triage without a mouse.
   *  Strict no-op while typing in a field, when any dialog/overlay is open, when not on the base
   *  view, or with a modifier key held — so the slide-over and dialogs are never disrupted. */
  @HostListener('document:keydown', ['$event'])
  onKeydown(e: KeyboardEvent): void {
    if (this.view !== 'base') return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    const target = (e.target as HTMLElement) ?? (document.activeElement as HTMLElement | null);
    if (target) {
      const tag = target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) return;
    }
    // a slide-over / MatDialog is open — leave its own focus handling alone
    if (document.querySelector('.cdk-overlay-container .mat-mdc-dialog-container')) return;

    const lastIndex = this.dataSource.data.length - 1;

    switch (e.key) {
      case '/':
        e.preventDefault();
        this.searchInput?.nativeElement.focus();
        break;
      case 'j':
      case 'ArrowDown':
        e.preventDefault();
        this.focusedRowIndex = Math.min(this.focusedRowIndex + 1, lastIndex);
        this.scrollFocusedIntoView();
        break;
      case 'k':
      case 'ArrowUp':
        e.preventDefault();
        this.focusedRowIndex = this.focusedRowIndex <= 0 ? 0 : this.focusedRowIndex - 1;
        this.scrollFocusedIntoView();
        break;
      case 'o':
      case 'Enter':
        if (this.focusedRowIndex >= 0 && this.focusedRowIndex <= lastIndex) {
          this.openSlideover(this.dataSource.data[this.focusedRowIndex]);
        }
        break;
      case 'Escape':
        this.focusedRowIndex = -1;
        break;
    }
  }

  /** Scroll the keyboard-focused base-table row into view after the class binding has applied. */
  private scrollFocusedIntoView(): void {
    setTimeout(() => {
      const el = document.querySelector('tr.jchd-row-focused');
      if (el) el.scrollIntoView({ block: 'nearest' });
    }, 0);
  }

  /** Append one event to the unified, append-only healthtracker_activity log. NEW collection — every
   *  write stamps actorUid/actorName + a server timestamp. Callers dual-write: they keep their
   *  EXISTING collection write AND call this IN PARALLEL (Promise.all). Returns the addDoc promise so
   *  callers can Promise.all it; never throws synchronously (the catch keeps the primary write honest). */
  private logActivity(profileid: string, type: ActivityType, payload: Record<string, any>): Promise<unknown> {
    return addDoc(collection(this.firestore, 'healthtracker_activity'), {
      profileid,
      type,
      actorUid: this.actorUid,
      actorName: this.coachName,
      timestamp: serverTimestamp(),
      ...payload,
    });
  }

  /** Open the Log-call dialog; on save, write the enriched touchpoint and close the loop. */
  logCall(row: PortfolioRow): void {
    const ref = this.dialog.open(LogCallDialogComponent, { data: { name: row.name }, autoFocus: false, panelClass: this.isDark ? 'jchd-overlay-dark' : undefined });
    ref.afterClosed().subscribe(async (res: LogCallResult | undefined) => {
      if (!res) return;
      await this.writeCall(row, res.outcome, res.note, res.nextActionDate ?? null);
    });
  }

  /** Core call write: dual-writes the EXISTING healthtracker_touchpoint AND the unified
   *  healthtracker_activity event IN PARALLEL (Promise.all), then runs the optimistic UI. Shared
   *  by the dialog flow (logCall) and the slide-over's inline Log composer. */
  async writeCall(row: PortfolioRow, outcome: LogCallResult['outcome'], note: string, nextActionDate: Date | null): Promise<void> {
    const writer = this.coachId || this.selectedCoachId || '';
    const contacted = outcome === 'reached' || outcome === 'scheduled';
    try {
      await Promise.all([
        addDoc(collection(this.firestore, 'healthtracker_touchpoint'), {
          profileid: row.profileid,
          coachid: this.selectedCoachId === this.ALL ? writer : this.selectedCoachId,
          loggedby: writer,
          date: serverTimestamp(),
          outcome,
          note,
          nextactiondate: nextActionDate ?? null,
          contacted,
          source: 'health-dashboard',
          // audit trail (new namespaced fields): who performed the action + when (server-stamped).
          actorName: this.coachName,
          actorUid: this.actorUid,
        }),
        this.logActivity(row.profileid, 'call', { outcome, note, contacted, nextactiondate: nextActionDate ?? null }),
      ]);
      this.guard.openSnackBar(`Call logged for ${row.name}`, 'Close');
      this.sendNoteToCrm(row, 'Call ' + outcome, note, nextActionDate ? 'Next action: ' + this.datepipe.transform(nextActionDate, 'dd MMM yyyy') : '');


      // Optimistic UI runs ONLY after the write succeeds — on permission-denied the row must
      // not visually clear its quiet flag. Only an actual contact (reached/scheduled) resets
      // the going-quiet clock; a no-answer is still logged but does not clear the quiet flag.
      if (contacted) {
        const now = Date.now();
        this.touchpointByProfile[row.profileid] = now;
        row.lastcoachdate = new Date(now);
        row.daysSinceCoach = 0;
        row.goingQuiet = false;
        this.scoreRow(row);
        // re-sort via an immutable set() so the derived computeds pick up the new order
        this.allRows.set([...this.allRows()].sort((a, b) => b.priority - a.priority));
        this.computeSummary();
        this.applyFilters();
      }
    } catch (e: any) {
      console.error('logCall write failed', e);
      this.guard.openSnackBar('Could not save call: ' + (e?.message ?? 'permission denied'), 'Close', 5000);
    }
  }

  /** Open the Set-health-state dialog; on save, append a new audit doc and reflect immediately.
   *  This is the coach's MANUAL assessment — it never touches customerstatus / lifecycle. */
  setHealthState(row: PortfolioRow): void {
    const ref = this.dialog.open(SetHealthStateDialogComponent, {
      data: { name: row.name, current: row.coachHealthState?.state ?? null },
      autoFocus: false,
      panelClass: this.isDark ? 'jchd-overlay-dark' : undefined,
    });
    ref.afterClosed().subscribe(async (res: SetHealthStateResult | undefined) => {
      if (!res) return;
      await this.writeHealth(row, res.state, res.note);
    });
  }

  /** Core health write: dual-writes the EXISTING healthtracker_healthstate audit doc AND the unified
   *  healthtracker_activity event IN PARALLEL (Promise.all). Shared by the dialog flow and the
   *  slide-over's inline Log composer. Never touches customerstatus / lifecycle. */
  async writeHealth(row: PortfolioRow, state: CoachHealthState, note: string): Promise<void> {
    const writer = this.coachId || this.selectedCoachId || '';
    try {
      await Promise.all([
        addDoc(collection(this.firestore, 'healthtracker_healthstate'), {
          profileid: row.profileid,
          state,
          note,
          coachid: writer,
          date: serverTimestamp(),
          source: 'health-dashboard',
          // audit trail (new namespaced fields): who performed the action + when (server-stamped).
          actorName: this.coachName,
          actorUid: this.actorUid,
        }),
        this.logActivity(row.profileid, 'health', { state, note }),
      ]);
      this.guard.openSnackBar(`Health state set to ${this.healthLabel(state)} for ${row.name}`, 'Close');
      this.sendNoteToCrm(row, 'Health ' + this.healthLabel(state), note);
    } catch (e: any) {
      console.error('setHealthState write failed', e);
      this.guard.openSnackBar('Could not save health state: ' + (e?.message ?? 'permission denied'), 'Close', 5000);
      return;
    }
    // optimistic: reflect on the row + the in-memory map so the Health column updates without reload
    const entry = { state, note, date: new Date() };
    row.coachHealthState = entry;
    this.coachHealthByProfile[row.profileid] = entry;
    if (this.pagedMode) this.recomputeSummary();
    else this.allRows.set([...this.allRows()]);
    void this.loadHqLogs();
  }

  /** Schedule-type log: there is no dedicated schedule collection today, so this writes ONLY the
   *  unified activity event (a 'schedule' due-date + note). When a schedule collection lands, add the
   *  parallel write here. Keeps the slide-over's Schedule tab honest (it records, it does not fabricate). */
  async writeSchedule(row: PortfolioRow, dueDate: Date | null, note: string): Promise<void> {
    try {
      const ref: any = await this.logActivity(row.profileid, 'schedule', { dueDate: dueDate ?? null, note });
      // show it at once in the row chip, the slide-over list and the Schedule card (no reload)
      if (ref?.id) this.fuSched.update(m => ({ ...m, [ref.id]: {
        id: ref.id, profileid: row.profileid, dueMs: dueDate ? this.startOfDay(dueDate).getTime() : null,
        note, actorName: this.coachName } }));
      this.guard.openSnackBar(`Scheduled follow-up logged for ${row.name}`, 'Close');
      this.sendNoteToCrm(row, 'Follow-up', note, dueDate ? 'Due: ' + this.datepipe.transform(dueDate, 'dd MMM yyyy') : '');

    } catch (e: any) {
      console.error('writeSchedule failed', e);
      this.guard.openSnackBar('Could not save schedule: ' + (e?.message ?? 'permission denied'), 'Close', 5000);
    }
  }

  /** Note-type log: writes ONLY the unified activity event (a free-text coach note). */
  async writeNote(row: PortfolioRow, note: string): Promise<void> {
    if (!note.trim()) return;
    try {
      await this.logActivity(row.profileid, 'note', { note: note.trim() });
      this.guard.openSnackBar(`Note added for ${row.name}`, 'Close');
      this.sendNoteToCrm(row, 'Note', note);
    } catch (e: any) {
      console.error('writeNote failed', e);
      this.guard.openSnackBar('Could not save note: ' + (e?.message ?? 'permission denied'), 'Close', 5000);
    }
  }

  /** Immutable add/remove on the flaggedIds signal so the Flagged count/filter computeds update. */
  private setFlagged(profileid: string, on: boolean): void {
    const next = new Set(this.flaggedIds());
    if (on) next.add(profileid); else next.delete(profileid);
    this.flaggedIds.set(next);
  }

  /** Toggle a participant's GLOBAL flag (star). Optimistic: flip row.flagged + flaggedIds, then
   *  await the merge-write to healthtracker_flag (docId = profileid). Un-flag NEVER deletes the
   *  doc — it sets flagged: false. On failure, REVERT the optimistic change and snackbar the
   *  permission message. Recompute filters so the Flagged count + filter update immediately. */
  async toggleFlag(row: PortfolioRow, note = ''): Promise<void> {
    const next = !row.flagged;
    // optimistic flip (row + the base-wide set the count/filter read from)
    row.flagged = next;
    this.setFlagged(row.profileid, next);
    this.applyFilters();
    try {
      // dual-write: the EXISTING healthtracker_flag on/off doc AND the unified activity event, in parallel.
      await Promise.all([
        setDoc(
          doc(this.firestore, 'healthtracker_flag', row.profileid),
          {
            profileid: row.profileid, flagged: next, flaggedby: this.coachId ?? null,
            note: note.trim(),
            date: serverTimestamp(),
            // audit trail (new namespaced fields): who performed the action + when (server-stamped).
            actorName: this.coachName,
            actorUid: this.actorUid,
          },
          { merge: true },
        ),
        this.logActivity(row.profileid, 'flag', { flagged: next, note: note.trim() }),
      ]);
    } catch (e: any) {
      console.error('toggleFlag write failed', e);
      // revert the optimistic change
      row.flagged = !next;
      this.setFlagged(row.profileid, !next);
      this.applyFilters();
      this.guard.openSnackBar('Could not update flag: ' + (e?.message ?? 'permission denied'), 'Close', 5000);
    }
  }

    // crmUrl = 'https://us-central1-salescrm-test-19.cloudfunctions.net/crmApi/v1/leads';
    private crmToken = '';

    private async getCrmToken(): Promise<string> {
      if (this.crmToken) return this.crmToken;
      const snap = await getDoc(doc(this.firestore, 'slack webhookurls', 'SalesCRM Update Secret'));
      this.crmToken = String((snap.data() as any)?.['webhookurl'] ?? '').trim();
      return this.crmToken;
    }

    async sendNoteToCrm(row: PortfolioRow, label: string, note: string, details: string = '') {
    if (!row.email) {
      this.guard.openSnackBar('CRM skipped: no email for ' + row.name, 'Close');
      return;
    }
    if (!note || !note.trim()) return;

    let url: string = '';
    if (environment.firebase.projectId == 'starlabs-test') {
      url = 'https://us-central1-salescrm-test-19.cloudfunctions.net/crmApi/v1/leads';
    } else if (environment.firebase.projectId == 'fir-sample-aae4a') {
      url = 'https://us-central1-salesleadcrm.cloudfunctions.net/crmApi/v1/leads';
    }
    if (!url) return;

    const text = label + ': ' + note.trim() + (details ? ' | ' + details : '');
    const body = { email: row.email, note: text };
    console.log('CRM body', body);

    try {
      const token = await this.getCrmToken();
      if (!token) {
        this.guard.openSnackBar('CRM token not found', 'Close');
        return;
      }
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + token,
          'Content-Type': 'application/json',
          'X-System': 'breakthroughs',
        },
        body: JSON.stringify(body)
      });
      console.log('body', body);
      console.log('url:', url);
      console.log('CRM response', res.status);
      if (!res.ok) this.guard.openSnackBar('CRM status: ' + res.status, 'Close');
    } catch (err) {
      console.log('CRM failed', err);
      this.guard.openSnackBar('CRM call failed', 'Close');
    }
  }



  /** Title-case label for a coach-set Health State (Happy / Neutral / Unhappy / At-risk / Critical). */
  healthLabel(s: CoachHealthState | null | undefined): string {
    return coachHealthLabel(s);
  }
  /** Label for the Coach-health filter options, including the synthetic 'Not assessed' bucket. */
  healthFilterLabel(h: CoachHealthState | 'UNASSESSED'): string {
    return h === 'UNASSESSED' ? 'Not assessed' : this.healthLabel(h);
  }

  /** A coach-set health tag is valid for HEALTH_TTL_DAYS; a null/undated or older tag is expired. */
  private isHealthFresh(date: Date | null | undefined): boolean {
    if (!date) return false;
    return (Date.now() - date.getTime()) <= this.HEALTH_TTL_DAYS * 86400000;
  }
  /** Return the health entry only while it is still valid, else null (reverts to Not assessed).
   *  Single choke point so the chip, the summary distribution, and the health filter all agree. */
  private freshHealth(
    entry: { state: CoachHealthState; note: string; date: Date | null } | null | undefined,
  ): { state: CoachHealthState; note: string; date: Date | null } | null {
    return entry && this.isHealthFresh(entry.date) ? entry : null;
  }

  // ---- "Mark addressed": a coach-set acknowledgement that drops a participant out of Needs
  //      Attention until a NEW issue appears (stored as an 'addressed' healthtracker_activity event). ----
  /** The Needs-Attention issue keys currently active on a row. */
  private activeIssues(r: { lapsed: boolean; notStarted: boolean; openTickets: number; llCritical?: boolean; llAttention?: boolean }): string[] {
    // Keys MUST match the isNeedsAttention() predicate (doc item 4) so the Mark-addressed snapshot
    // re-surfaces a participant when a NEW needs-attention issue appears. Going-quiet & renewals are
    // no longer needs-attention issues (own tiles), so they are not tracked here. Payments locked /
    // defaulted left Needs attention 2026-11-11 (own tiles: hero finance chips + Participants tiles).
    // Takes the shared fields so the lite index (paged views) uses the SAME keys (isAddressedLite).
    const out: string[] = [];
    if (r.lapsed) out.push('lapsed');
    if (r.notStarted) out.push('notStarted');
    if (r.openTickets > 0) out.push('tickets');
    if (r.llCritical) out.push('llCritical');
    if (r.llAttention) out.push('llAttention');
    return out;
  }
  /** Needs-attention — the ONE actionable-now predicate (doc item 4), the single source of truth that
   *  every count / lever / hero / coach-card site delegates to. Renewals and going-quiet are
   *  deliberately NOT folded in (they keep their own tiles/levers) so the count stays honest;
   *  financial locked / defaulted were REMOVED 2026-11-11 (they keep their own tiles). Love-letter
   *  critical / needs-attention join in doc item 5. */
  /** "Going Quiet" BUCKET membership — quiet AND not already a Needs-Attention case, so a participant
   *  shows in exactly ONE of the two buckets (Needs Attention wins; per Joshua — no duplicates). Every
   *  Going-Quiet count / lever / list uses this; the raw `goingQuiet` flag stays for the scoreboard
   *  coverage metric (which measures contact, independent of needs-attention). */
  private isGoingQuietBucket(r: PortfolioRow): boolean {
    return r.goingQuiet && !this.isNeedsAttention(r);
  }
  private isGoingQuietBucketLite(l: LiteIndexRow): boolean {
    return l.goingQuiet && !this.isNeedsAttentionLite(l);
  }
  /** Human-readable needs-attention conditions for a row — the SAME triggers as isNeedsAttention(),
   *  mapped to labels so the UI shows WHY a participant needs attention (doc item 4).
   *  Going-quiet & renewals are deliberately NOT here (they keep their own tiles). */
  private naReasonsFor(r: PortfolioRow): string[] {
    const out: string[] = [];
    if (r.lapsed) out.push('Lapsed');
    if (r.notStarted) out.push('Journey not started');
    if (r.openTickets > 0) out.push(`${r.openTickets} open ticket${r.openTickets > 1 ? 's' : ''}`);
    if (r.llCritical) out.push('Critical');
    if (r.llAttention) out.push('Needs Attention');
    return out;
  }
  private isNeedsAttention(r: PortfolioRow): boolean {
    return r.lapsed || r.notStarted || r.openTickets > 0
      || !!r.llCritical || !!r.llAttention;
  }
  /** Base-wide (lite index) twin of isNeedsAttention — same rule over a LiteIndexRow. */
  private isNeedsAttentionLite(l: LiteIndexRow): boolean {
    return l.lapsed || l.notStarted || l.openTickets > 0
      || !!l.llCritical || !!l.llAttention;
  }
  /** Does this row have at least one live Needs-Attention issue, i.e. is there anything to address?
   *  Delegates to isNeedsAttention(). Public so the table can render the Mark-addressed control
   *  disabled (rather than hidden) when it is false. */
  hasAddressableIssue(r: PortfolioRow): boolean {
    return this.isNeedsAttention(r);
  }

  /** True when the coach marked this participant addressed AND no NEW issue type has appeared since
   *  (current issues are a subset of the snapshot). A new issue re-surfaces them into Needs Attention. */
  isAddressed(r: PortfolioRow): boolean {
    return this.addressedCovers(r.profileid, this.activeIssues(r));
  }
  /** Lite-index twin of isAddressed: the paged (ALL / UNASSIGNED) Needs-attention COUNT and matched
   *  set exclude addressed participants exactly like the list does (they used to ignore it). */
  private isAddressedLite(l: LiteIndexRow): boolean {
    return this.addressedCovers(l.profileid, this.activeIssues(l));
  }
  private addressedCovers(profileid: string, cur: string[]): boolean {
    const rec = this.addressedByProfile()[profileid];
    if (!rec || !rec.issues.length) return false;
    if (!cur.length) return false;                       // nothing active -> not in Needs Attention anyway
    return cur.every(i => rec.issues.includes(i));
  }

  /** Load the latest 'addressed' snapshot per participant from the unified activity log (base-wide;
   *  addressed events are rare, so one type-scoped read is cheaper than per-page batches). Degrades
   *  to none on permission-denied. */
  private async loadAddressed(): Promise<void> {
    try {
      const snap = await getDocs(query(collection(this.firestore, 'healthtracker_activity'), where('type', '==', 'addressed')));
      const latest: Record<string, { issues: string[]; date: Date | null; ms: number }> = {};
      snap.forEach(d => {
        const data: any = d.data();
        const pid = data['profileid'];
        if (!pid) return;
        const dt = this.toDate(data['timestamp']);
        const ms = dt ? dt.getTime() : 0;
        const cur = latest[pid];
        if (!cur || ms >= cur.ms) latest[pid] = { issues: Array.isArray(data['issues']) ? data['issues'] : [], date: dt, ms };
      });
      const out: Record<string, { issues: string[]; date: Date | null }> = {};
      for (const pid of Object.keys(latest)) out[pid] = { issues: latest[pid].issues, date: latest[pid].date };
      this.addressedByProfile.set(out);
    } catch (e) {
      console.warn('addressed load failed (non-fatal)', e);
    }
  }

  /** Mark (or re-open) a participant. Marking snapshots the currently-active issues; re-opening
   *  clears them. Optimistic — reverts + toasts on write failure (same pattern as flag/health). */
  async markAddressed(row: PortfolioRow, addressed = true): Promise<void> {
    const issues = addressed ? this.activeIssues(row) : [];
    if (addressed && !issues.length) {
      this.guard.openSnackBar(`${row.name} has no active issues to address`, 'Close');
      return;
    }
    const map = this.addressedByProfile();
    const prev = map[row.profileid] ?? null;
    this.addressedByProfile.set({ ...map, [row.profileid]: { issues, date: new Date() } });
    this.recomputeSummary();   // paged Needs-attention count excludes addressed too (count == list)
    this.applyFilters();
    try {
      await this.logActivity(row.profileid, 'addressed', { issues });
      this.guard.openSnackBar(addressed ? `Marked addressed — ${row.name} leaves Needs Attention` : `Re-opened ${row.name}`, 'Close');
    } catch (e: any) {
      const rb = { ...this.addressedByProfile() };
      if (prev) rb[row.profileid] = prev; else delete rb[row.profileid];
      this.addressedByProfile.set(rb);
      this.recomputeSummary();
      this.applyFilters();
      this.guard.openSnackBar('Could not update: ' + (e?.message ?? 'permission denied'), 'Close', 5000);
    }
  }

  /** Per-row assign / change coach — works for any participant (assign or reassign).
   *  Writes real coachedby for every pjp doc of the row (reusing the Phase-B write pattern),
   *  reflects locally (coachedby + coach name + unassignedCount), and snackbars the result. */
  async assignCoachToRow(row: PortfolioRow, coachId: string, note = ''): Promise<void> {
    if (!coachId) return;
    const coachRef = doc(this.firestore, 'profile_data', coachId);
    const coachName = this.coaches.find(c => c.id === coachId)?.name ?? coachId;
    // capture the previous coach BEFORE the write so the activity event records from->to + action.
    const fromCoachName = row.coachname && row.coachname !== '—' ? row.coachname : null;
    const fromCoachId = this.coaches.find(c => c.name === fromCoachName)?.id ?? null;
    const wasUnassigned = !fromCoachName;
    const action: 'assign' | 'reassign' = wasUnassigned ? 'assign' : 'reassign';
    const fail = await this.writeCoachForProfile(row.profileid, [coachRef]);
    if (fail > 0) {
      this.guard.openSnackBar(`Could not assign ${row.name}: ${fail} write(s) failed (permission denied?)`, 'Close', 5000);
      return;
    }
    // unified activity event (coachedby write is per-pjp above; the activity log carries the change once).
    void this.logActivity(row.profileid, 'coach_change', {
      action, fromCoachId, fromCoachName, toCoachId: coachId, toCoachName: coachName, note: note.trim(),
    });
    // reflect on the row + recompute the unassigned count from live data
    row.coachname = coachName;
    this.unassignedCount = this.countUnassignedInRoster();
    // if we're viewing a single coach or the unassigned bucket, this row may no longer belong here
    if (this.selectedCoachId !== this.ALL) this.computeRows();
    this.guard.openSnackBar(`Assigned ${row.name} to ${coachName}`, 'Close');
  }

  /** Remove the coach from a participant: write coachedby:[] for every pjp doc, log a 'coach_change'
   *  (action 'unassign'), reflect locally, and refresh the unassigned count. Mirrors assignCoachToRow. */
  async unassignCoach(row: PortfolioRow, note = ''): Promise<void> {
    const fromCoachName = row.coachname && row.coachname !== '—' ? row.coachname : null;
    const fromCoachId = this.coaches.find(c => c.name === fromCoachName)?.id ?? null;
    const fail = await this.writeCoachForProfile(row.profileid, []);
    if (fail > 0) {
      this.guard.openSnackBar(`Could not unassign ${row.name}: ${fail} write(s) failed (permission denied?)`, 'Close', 5000);
      return;
    }
    void this.logActivity(row.profileid, 'coach_change', {
      action: 'unassign', fromCoachId, fromCoachName, toCoachId: null, toCoachName: null, note: note.trim(),
    });
    row.coachname = '—';
    this.unassignedCount = this.countUnassignedInRoster();
    if (this.selectedCoachId !== this.ALL) this.computeRows();
    this.guard.openSnackBar(`Removed coach from ${row.name}`, 'Close');
  }

  // ---- Phase C: Coach Scoreboard ----

  async setView(v: DashboardView): Promise<void> {
    if (!v) return; // mat-button-toggle can emit null on deselect; ignore
    this.view = v;
    if (v === 'scoreboard' && !this.scoreboardComputed) {
      await this.ensureScoreboardData();   // scoreboard spans all coaches; loaded once on demand
      this.computeScoreboard();
    }
  }

  // ===================== iOS Summary view + compact strip helpers =====================

  /** Initials for a participant/coach name (max two letters), for the iOS avatar circles. */
  initials(name: string | null | undefined): string {
    const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '–';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  /** Deterministic iOS avatar-tint class for a person (rotates colours per name). */
  avatarClass(key: string | null | undefined): string {
    const palette = ['av-blue', 'av-green', 'av-orange', 'av-red', 'av-indigo', 'av-teal', 'av-pink'];
    const s = (key ?? '').toString();
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return palette[h % palette.length];
  }

  /** Distinct participants matching ANY active lever — the "Needs Attention" set. Reuses the
   *  existing per-row lever flags (no new scoring): goingQuiet ∪ lapsed ∪ notStarted ∪
   *  renewalWindow ∪ openTickets. Computed over the currently-loaded base rows (allRows). */
  /** Stable identity for *ngFor / mat-table rows so the DOM diffs by participant, not by index. */
  trackByProfileId = (_: number, r: { profileid: string }): string => r.profileid;
  trackByCoachId = (_: number, c: { coachId: string }): string => c.coachId;

  needsAttentionRows = computed<PortfolioRow[]>(() =>
    this.filteredRows()
      .filter(r => this.isNeedsAttention(r) && !this.isAddressed(r))
      .sort((a, b) => b.priority - a.priority));
  // backing computed for the parens-free `needsAttentionCount` getter (template binds the getter).
  private _needsAttentionCount = computed<number>(() => {
    // Always read the local (filtered) count first so this computed stays subscribed to
    // needsAttentionRows — otherwise, after taking the paged branch, it never recomputes when
    // allRows changes on a scope switch (it would show a stale base-wide number in a coach view).
    const local = this.needsAttentionRows().length;
    // paged: use the base-wide count once contact data has loaded (else page-local rows).
    if (this.pagedMode && this.contactDataLoaded()) return this.fullBaseNeedsAttention();
    return local;
  });
  get needsAttentionCount(): number { return this._needsAttentionCount(); }

  // ---- Daily trend + new since yesterday (item 6) ----
  //  First dashboard load per day per scope (coach profileid or ALL) writes one deterministic
  //  setDoc snapshot of the four tile counts + the Needs-attention / Going-quiet id lists, taken
  //  under the DEFAULT summary filter (Active, all journeys) so the numbers equal the tiles. The last
  //  14 are read back by id (documentId() in, no index). Trend UI shows only when yesterday's snapshot
  //  exists, the data for the scope is ready, and the summary filter is the default (no fake numbers).
  private snaps = signal<{ scope: string; list: DailySnap[] } | null>(null);
  trend = signal<{ k: Record<TrendKey, { delta: number; spark: string | null }>; naNew: Set<string>; gqNew: Set<string> } | null>(null);
  private trendDataScope: string | null = null;
  private snapToken = 0;
  private isoDay(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  private dayOffset(n: number): Date { const t = new Date(); return new Date(t.getFullYear(), t.getMonth(), t.getDate() + n); }
  /** Snapshot scope: a coach's profileid, or ALL. Unassigned has no snapshot. */
  private snapScope(): string | null {
    if (!this.selectedCoachId || this.selectedCoachId === this.UNASSIGNED) return null;
    return this.selectedCoachId === this.ALL ? 'ALL' : this.selectedCoachId;
  }
  private trendFilterDefault(): boolean { return this.sumLifecycle() === 'active' && this.sumJourneys().size === 0; }
  /** The tile id sets under the CURRENT summary filter — the same sets the tiles count and open. */
  private currentTrendIds(): { na: string[]; gq: string[] } {
    if (this.pagedMode) {
      const idx = this.fullIndex.filter(l => this.liteInScope(l) && this.matchesSummaryJourneyLite(l) && this.matchesSummaryLifecycleLite(l));
      return {
        na: idx.filter(l => this.isNeedsAttentionLite(l) && !this.isAddressedLite(l)).map(l => l.profileid),
        gq: idx.filter(l => this.isGoingQuietBucketLite(l)).map(l => l.profileid),
      };
    }
    return { na: this.needsAttentionRows().map(r => r.profileid), gq: this.goingQuietRows().map(r => r.profileid) };
  }
  private liveTrendCounts(ids: { na: string[]; gq: string[] }): Record<TrendKey, number> {
    return { needsAttention: ids.na.length, goingQuiet: ids.gq.length, paymentsLocked: this.summary.paymentsLocked, defaulted: this.summary.defaulted };
  }
  /** Called once the scope's data is complete (full: after exact tickets; paged: after contact data,
   *  A&H tags and exact tickets). Reads the last 14 snapshots and writes today's if it is missing. */
  private async ensureDailySnapshot(): Promise<void> {
    const scope = this.snapScope(); if (!scope) return;
    if (this.pagedMode && !(this.fullIndexBuilt && this.contactDataLoaded())) return;
    this.trendDataScope = scope;
    const token = ++this.snapToken;
    const today = this.isoDay(new Date());
    const ids = Array.from({ length: 14 }, (_, i) => `snap_${scope}_${this.isoDay(this.dayOffset(-i))}`);
    try {
      const snap = await getDocs(query(collection(this.firestore, 'healthtracker_activity'), where(documentId(), 'in', ids)));
      const list: DailySnap[] = [];
      const arr = (v: any): string[] => Array.isArray(v) ? v.filter((x: any) => typeof x === 'string') : [];
      snap.forEach(d => {
        const x: any = d.data();
        if (x['type'] !== 'daily_snapshot' || x['scope'] !== scope || typeof x['date'] !== 'string') return;
        const c = x['counts'] ?? {};
        list.push({ date: x['date'], needsAttentionIds: arr(x['needsAttentionIds']), goingQuietIds: arr(x['goingQuietIds']),
          counts: { needsAttention: Number(c['needsAttention']) || 0, goingQuiet: Number(c['goingQuiet']) || 0,
                    paymentsLocked: Number(c['paymentsLocked']) || 0, defaulted: Number(c['defaulted']) || 0 } });
      });
      if (token !== this.snapToken || scope !== this.snapScope()) return;
      if (!list.some(x => x.date === today) && this.trendFilterDefault()) {
        const cur = this.currentTrendIds();
        const counts = this.liveTrendCounts(cur);
        await setDoc(doc(this.firestore, 'healthtracker_activity', `snap_${scope}_${today}`), {
          type: 'daily_snapshot', scope, date: today, counts,
          needsAttentionIds: cur.na, goingQuietIds: cur.gq, timestamp: serverTimestamp(),
        });
        list.push({ date: today, counts, needsAttentionIds: cur.na, goingQuietIds: cur.gq });
      }
      if (token !== this.snapToken) return;
      list.sort((a, b) => a.date.localeCompare(b.date));
      this.snaps.set({ scope, list });
      this.refreshTrend();
    } catch (e) {
      console.warn('daily snapshot failed (non-fatal)', e);
    }
  }
  /** Recompute deltas / sparklines / new-since-yesterday from the live tile sets (called after every
   *  summary recompute). Nothing shows until yesterday's snapshot exists for this scope. */
  private refreshTrend(): void {
    const s = this.snaps(); const scope = this.snapScope();
    const yIso = this.isoDay(this.dayOffset(-1));
    const yday = s && s.scope === scope ? s.list.find(x => x.date === yIso) : undefined;
    if (!s || !yday || this.trendDataScope !== scope || !this.trendFilterDefault()) {
      if (this.trend()) this.trend.set(null);
      return;
    }
    const cur = this.currentTrendIds();
    const live = this.liveTrendCounts(cur);
    const keys: TrendKey[] = ['needsAttention', 'goingQuiet', 'paymentsLocked', 'defaulted'];
    const k = {} as Record<TrendKey, { delta: number; spark: string | null }>;
    for (const key of keys) {
      const pts: { i: number; v: number }[] = [];
      for (let i = 13; i >= 1; i--) {
        const sn = s.list.find(x => x.date === this.isoDay(this.dayOffset(-i)));
        if (sn) pts.push({ i: 13 - i, v: sn.counts[key] });
      }
      pts.push({ i: 13, v: live[key] });   // today = the live tile value
      k[key] = { delta: live[key] - yday.counts[key], spark: pts.length >= 2 ? this.sparkPoints(pts) : null };
    }
    const yNa = new Set(yday.needsAttentionIds), yGq = new Set(yday.goingQuietIds);
    this.trend.set({ k, naNew: new Set(cur.na.filter(id => !yNa.has(id))), gqNew: new Set(cur.gq.filter(id => !yGq.has(id))) });
  }
  /** SVG polyline points for a 52x14 sparkline (x = day slot of the 14-day window). */
  private sparkPoints(pts: { i: number; v: number }[]): string {
    const vs = pts.map(p => p.v);
    const min = Math.min(...vs), span = (Math.max(...vs) - min) || 1;
    return pts.map(p => `${p.i * 4},${(13 - ((p.v - min) / span) * 12).toFixed(1)}`).join(' ');
  }
  trendFor(k: TrendKey): { delta: number; spark: string | null } | null { return this.trend()?.k[k] ?? null; }
  newCount(kind: 'na' | 'gq'): number { const t = this.trend(); return t ? (kind === 'na' ? t.naNew.size : t.gqNew.size) : 0; }
  /** Highlight a row in the opened Needs-attention / Going-quiet list when it is new since yesterday. */
  isNewRow(r: PortfolioRow): boolean {
    const t = this.trend(); if (!t) return false;
    if (this.activeLever === 'needsAttention') return t.naNew.has(r.profileid);
    if (this.activeLever === 'goingQuiet' || this.goingQuietOnly) return t.gqNew.has(r.profileid);
    return false;
  }

  /** Real participant rows behind a given Summary card (from the loaded base). */
  goingQuietRows = computed<PortfolioRow[]>(() =>
    this.filteredRows().filter(r => this.isGoingQuietBucket(r)).sort((a, b) => (b.daysSinceCoach ?? 0) - (a.daysSinceCoach ?? 0)));
  paymentsLockedRows = computed<PortfolioRow[]>(() =>
    this.filteredRows().filter(r => (r.financialstatus ?? '').toLowerCase() === 'locked').sort((a, b) => b.priority - a.priority));
  renewalRows = computed<PortfolioRow[]>(() =>
    this.filteredRows().filter(r => r.renewalWindow).sort((a, b) => (a.daysToRenewal ?? 0) - (b.daysToRenewal ?? 0)));
  openTicketRows = computed<PortfolioRow[]>(() =>
    this.filteredRows().filter(r => r.openTickets > 0).sort((a, b) => b.openTickets - a.openTickets));
  flaggedRows = computed<PortfolioRow[]>(() =>
    this.filteredRows().filter(r => r.flagged).sort((a, b) => b.priority - a.priority));
  /** Scope-aware flagged count: base-wide for the ALL view, but this coach's flagged participants
   *  for a specific coach (allRows is that coach's full base in non-paged mode). The global
   *  flaggedIds set is base-wide, so it must NOT be used as the count when a coach is selected.
   *
   *  Computed LIVE from the lite index rather than from a stored snapshot. It previously read
   *  `pagedFlagged`, a number written only inside accumulatePagedSummary() — so if the flags
   *  finished loading after the last summary pass (they load in parallel with everything else),
   *  or a coach starred someone afterwards, the card stayed on 0 while the Flagged FILTER, which
   *  reads the live flaggedIds signal, correctly listed those participants. Card and filter now
   *  share one source, so they cannot disagree. Depends on indexReady() so it recomputes when the
   *  index is (re)built, and on the two summary-filter signals so it honours the same scope. */
  flaggedCount = computed<number>(() => {
    if (!this.pagedMode) return this.flaggedRows().length;
    const flags = this.flaggedIds();
    if (!this.fullIndexBuilt) return flags.size;
    this.indexReady();                     // recompute when the index is rebuilt
    this.sumLifecycle(); this.sumJourneys();   // and when the summary filter changes
    return this.fullIndex.reduce((n, l) =>
      n + (flags.has(l.profileid)
        && this.liteInScope(l)
        && this.matchesSummaryJourneyLite(l)
        && this.matchesSummaryLifecycleLite(l) ? 1 : 0), 0);
  });

  /** Coach-set health distribution across the CURRENT scope's loaded rows (allRows). Honest: it
   *  reflects only KNOWN/loaded states — every row without a coach assessment is Not assessed (no
   *  fabrication). Counts per state come from the row's coachHealthState (built from
   *  coachHealthByProfile in computeRows). */
  healthDistribution = computed<{ happy: number; neutral: number; unhappy: number; atRisk: number; critical: number; opportunity: number; notAssessed: number; total: number }>(() => {
    // All view: base-wide + filtered from the lite index against the (base-wide) coach-health map.
    if (this.pagedMode && this.fullIndexBuilt) return this.pagedHealth();
    const d = { happy: 0, neutral: 0, unhappy: 0, atRisk: 0, critical: 0, opportunity: 0, notAssessed: 0, total: 0 };
    for (const r of this.filteredRows()) {
      d.total++;
      switch (r.coachHealthState?.state) {
        case 'HAPPY': d.happy++; break;
        case 'NEUTRAL': d.neutral++; break;
        case 'UNHAPPY': d.unhappy++; break;
        case 'AT_RISK': d.atRisk++; break;
        case 'CRITICAL': d.critical++; break;
        case 'OPPORTUNITY': d.opportunity++; break;
        default: d.notAssessed++; break;   // no coach assessment yet
      }
    }
    return d;
  });

  /** Percentage width for a health-bar segment (0 when nothing loaded). */
  healthPct(count: number, total: number): number {
    return total > 0 ? (count / total) * 100 : 0;
  }

  /** Participant ids in the CURRENT summary scope (view + journey + lifecycle filter) — the same set
   *  the Coach-set health card counts. Base-wide from the lite index once it is built (paged view),
   *  else the loaded rows (a coach's full base). */
  private summaryScopeIdSet(): Set<string> {
    if (this.pagedMode && this.fullIndexBuilt) {
      return new Set(this.fullIndex
        .filter(l => this.liteInScope(l) && this.matchesSummaryJourneyLite(l) && this.matchesSummaryLifecycleLite(l))
        .map(l => l.profileid));
    }
    return new Set(this.filteredRows().map(r => r.profileid));
  }

  /** Coach-set health card → the participants behind one legend count (same scope as the card).
   *  `null` = Not assessed. Reuses the Overall drill overlay; a row opens the slide-over. */
  healthCardDrill(state: CoachHealthState | null, title: string): void {
    const people: AhDrillEntry[] = [];
    const take = (pid: string, h: { state: CoachHealthState; date: Date | null } | null | undefined) => {
      if ((h?.state ?? null) !== state) return;
      people.push({ profileid: pid, name: this.nameOf(pid), created: h?.date?.getTime() ?? 0 });
    };
    if (this.pagedMode && this.fullIndexBuilt) {
      for (const l of this.fullIndex) {
        if (!this.liteInScope(l) || !this.matchesSummaryJourneyLite(l) || !this.matchesSummaryLifecycleLite(l)) continue;
        take(l.profileid, this.freshHealth(this.coachHealthByProfile[l.profileid]));
      }
    } else {
      for (const r of this.filteredRows()) take(r.profileid, r.coachHealthState);
    }
    people.sort((a, b) => a.name.localeCompare(b.name));   // stable base order; the drill re-sorts by date
    this.openOvDrill(title, people);
  }

  // ===== Happiness quotient + JC Health logs by type over a date range (operator 2026-11-20) =====
  // Source: healthtracker_activity — every log this dashboard writes, stamped with a server `timestamp`.
  // One range query per date change; scoping to the summary filter is client-side so filter changes
  // cost no reads. HQ = Happy health logs ÷ all health logs in the range (logs, not people — operator
  // confirmed). The per-type counts are shown; the overall "logs created" total was removed (operator).
  readonly hqTypeLabels: Record<string, string> = {
    call: 'Calls', health: 'Health', note: 'Notes', schedule: 'Follow-ups', schedule_done: 'Follow-ups done',
    flag: 'Flags', coach_change: 'Coach changes', addressed: 'Addressed',
  };
  /** Plain-words meaning of each log type, shown as the chip tooltip. */
  private readonly hqTypeHints: Record<string, string> = {
    call: 'Calls logged with Log call (reached, no answer, scheduled…)',
    health: 'Times a coach set a participant\'s health state',
    note: 'Notes added from the participant panel',
    schedule: 'Follow-ups scheduled for a later date',
    schedule_done: 'Follow-ups marked done',
    flag: 'Participants flagged or un-flagged',
    coach_change: 'Coach assigned, reassigned or removed — one log per participant, so a bulk assignment of 100 people adds 100',
    addressed: 'Needs-attention issues marked addressed (or re-opened)',
  };
  hqTypeHint(key: string): string { return (this.hqTypeHints[key] ?? key) + '. Click for the list.'; }
  hqPreset = signal<'week' | 'lastweek' | 'month' | 'custom'>('week');
  hqRange = signal<{ start: Date; end: Date }>(this.hqWeekRange(0));
  hqLoading = signal(false);
  hqError = signal(false);
  private hqLogs = signal<{ profileid: string; type: string; state: CoachHealthState | null; ms: number; actor: string; from: string | null; to: string | null; action: string }[]>([]);
  private hqReq = 0;
  /** Monday 00:00 → Sunday 23:59:59.999 of this week (+offset weeks). */
  private hqWeekRange(offsetWeeks: number): { start: Date; end: Date } {
    const now = new Date();
    const dow = (now.getDay() + 6) % 7;   // Monday = 0
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dow + offsetWeeks * 7);
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6, 23, 59, 59, 999);
    return { start, end };
  }
  hqSetPreset(p: 'week' | 'lastweek' | 'month' | 'custom'): void {
    this.hqPreset.set(p);
    if (p === 'custom') return;   // keeps the current dates; the date inputs appear
    if (p === 'week') this.hqRange.set(this.hqWeekRange(0));
    else if (p === 'lastweek') this.hqRange.set(this.hqWeekRange(-1));
    else {
      const n = new Date();
      this.hqRange.set({ start: new Date(n.getFullYear(), n.getMonth(), 1), end: new Date(n.getFullYear(), n.getMonth() + 1, 0, 23, 59, 59, 999) });
    }
    void this.loadHqLogs();
  }
  hqIso(d: Date): string { return this.datepipe.transform(d, 'yyyy-MM-dd') ?? ''; }
  hqSetDate(which: 'start' | 'end', iso: string): void {
    if (!iso) return;
    const [y, m, d] = iso.split('-').map(Number);
    const cur = this.hqRange();
    let start = which === 'start' ? new Date(y, m - 1, d) : cur.start;
    let end = which === 'end' ? new Date(y, m - 1, d, 23, 59, 59, 999) : cur.end;
    if (start > end) {   // keep the range valid: the edited end drags the other one along
      if (which === 'start') end = new Date(y, m - 1, d, 23, 59, 59, 999); else start = new Date(y, m - 1, d);
    }
    this.hqPreset.set('custom');
    this.hqRange.set({ start, end });
    void this.loadHqLogs();
  }
  async loadHqLogs(): Promise<void> {
    const req = ++this.hqReq;   // drop stale responses when the range changes mid-flight
    const { start, end } = this.hqRange();
    this.hqLoading.set(true);
    this.hqError.set(false);
    try {
      const snap = await getDocs(query(collection(this.firestore, 'healthtracker_activity'),
        where('timestamp', '>=', start), where('timestamp', '<=', end)));
      if (req !== this.hqReq) return;
      const out: { profileid: string; type: string; state: CoachHealthState | null; ms: number; actor: string; from: string | null; to: string | null; action: string }[] = [];
      snap.forEach(d => {
        const data: any = d.data();
        const pid = data['profileid'];
        if (!pid) return;   // daily_snapshot docs carry no profileid — not a coach log
        const type = String(data['type'] ?? '');
        out.push({
          profileid: pid, type,
          state: type === 'health' ? normalizeCoachHealth(data['state']) : null,
          ms: this.toDate(data['timestamp'])?.getTime() ?? 0,
          actor: String(data['actorName'] ?? '').trim(),
          // coach_change only: who it moved from / to ('assign' has no from, 'unassign' no to)
          from: data['fromCoachName'] ?? null, to: data['toCoachName'] ?? null,
          action: String(data['action'] ?? ''),
        });
      });
      this.hqLogs.set(out);
    } catch (e) {
      if (req !== this.hqReq) return;
      console.warn('JC health logs (range) failed', e);
      this.hqError.set(true);
      this.hqLogs.set([]);
    } finally {
      if (req === this.hqReq) this.hqLoading.set(false);
    }
  }
  /** Range logs scoped to the summary filter, with the HQ, per-type and per-state counts. */
  hq(): {
    healthTotal: number; happy: number; pct: number | null;
    types: { key: string; label: string; n: number }[];
    states: { key: CoachHealthState; label: string; cls: string; n: number }[];
  } {
    return this.memo('hq', [this.hqLogs(), this.sumJourneys(), this.sumLifecycle(), this.selectedCoachId,
      this.allRows(), this.indexReady(), this.fullIndexBuilt], () => {
      const scope = this.summaryScopeIdSet();
      const logs = this.hqLogs().filter(l => scope.has(l.profileid));
      const byType = new Map<string, number>();
      const byState = new Map<CoachHealthState, number>();
      for (const l of logs) {
        byType.set(l.type, (byType.get(l.type) ?? 0) + 1);
        if (l.type === 'health' && l.state) byState.set(l.state, (byState.get(l.state) ?? 0) + 1);
      }
      const healthTotal = [...byState.values()].reduce((a, b) => a + b, 0);
      const happy = byState.get('HAPPY') ?? 0;
      return {
        healthTotal, happy,
        types: [...byType.entries()].map(([key, n]) => ({ key, label: this.hqTypeLabels[key] ?? key, n }))
          .sort((a, b) => b.n - a.n),
        pct: healthTotal ? Math.round((happy / healthTotal) * 100) : null,
        states: COACH_HEALTH_OPTIONS.map(key => ({ key, label: this.healthLabel(key), cls: this.stateClass(key), n: byState.get(key) ?? 0 })),
      };
    });
  }
  /** Drill a log count: one row per log (so the list length equals the number clicked). */
  hqDrill(type: string | null, state: CoachHealthState | null, title: string): void {
    const scope = this.summaryScopeIdSet();
    const entries: AhDrillEntry[] = this.hqLogs()
      .filter(l => scope.has(l.profileid) && (!type || l.type === type) && (!state || l.state === state))
      .map(l => {
        const by = l.actor || 'Unknown';
        if (l.type === 'coach_change') {
          // From → To + who made the change. 'assign' has no previous coach, 'unassign' no new one.
          const from = l.from || 'Unassigned', to = l.to || 'Unassigned';
          return { profileid: l.profileid, name: this.nameOf(l.profileid), created: l.ms,
            detail: `${from} → ${to} · by ${by}`,
            extra: { 'From coach': from, 'To coach': to, 'Changed by': by } };
        }
        return { profileid: l.profileid, name: this.nameOf(l.profileid), created: l.ms,
          detail: `by ${by}`, extra: { 'Logged by': by } };
      });
    this.openOvDrill(title, entries);
  }

  /** Journey-wise split of the current scope's participants (actual journey names, desc by count).
   *  Exact in a coach's full view; page-local in the paged All view (the lite index carries no
   *  journey name yet). */
  journeyMix = computed<{ name: string; count: number }[]>(() => {
    const m = new Map<string, number>();
    this.indexReady();   // recompute when the lite index finishes building (paged mode)
    // SHOW EVERY JOURNEY (operator directive, 2026-08-26): seed the map from the whole `journey`
    // collection at zero first. Previously this list was derived only from the participants in
    // scope, so a journey nobody is currently on simply vanished from the By-journey card and the
    // filter dropdown — the list silently changed shape depending on who was loaded.
    for (const id of Object.keys(this.journeyNameMap)) {
      const label = this.journeyLabelFor(id);
      if (label && label !== '-') m.set(label, 0);
    }
    // Paged/All view: count the WHOLE base from the lite index (allRows is only the loaded page);
    // coach view: allRows is the full base. journeyname is carried on both.
    const src: { journeyname?: string }[] = (this.pagedMode && this.fullIndexBuilt)
      ? this.fullIndex.filter(l => this.liteInScope(l))   // scope: All / Unassigned / one coach
      : this.allRows();
    for (const r of src) {
      const j = (r.journeyname && r.journeyname !== '-') ? r.journeyname : 'Unknown';
      m.set(j, (m.get(j) ?? 0) + 1);
    }
    // busiest first, then alphabetical so the zero-count journeys have a stable order
    return [...m.entries()].map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  });

  // ---- personal journey groups (a named roll-up over chosen journeys, one journey per group) ----
  journeyGroups = signal<JourneyGroup[]>([]);
  groupPanelOpen = false;
  editingGroupId: string | null = null;
  newGroupName = '';
  newGroupJourneys = new Set<string>();
  journeyGroupFilter: string[] = [];   // journeys of the tapped group (Participants filter)

  /** The "By journey" split: every journey listed, plus any personal groups as roll-ups. */
  journeyView = computed<{ name: string; count: number; group: boolean; journeys: string[] }[]>(() => {
    const mix = this.journeyMix();
    const countOf = new Map(mix.map(j => [j.name, j.count] as const));
    const out: { name: string; count: number; group: boolean; journeys: string[] }[] = [];
    for (const g of this.journeyGroups()) {
      let c = 0;
      for (const j of g.journeys) c += countOf.get(j) ?? 0;
      out.push({ name: g.name, count: c, group: true, journeys: g.journeys });
    }
    // Every individual journey is listed as well, INCLUDING ones that belong to a group. Groups
    // used to swallow their members (`if (!grouped.has(...))`), so creating a group removed those
    // journeys from the list — the same journey could be visible or not depending on a personal,
    // machine-local group definition. Groups are now roll-ups ON TOP of the full list, not
    // replacements for it (operator directive, 2026-08-26).
    for (const j of mix) out.push({ name: j.name, count: j.count, group: false, journeys: [j.name] });
    return out.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  });

  // ---- global summary filter: lifecycle + journey/group, scopes EVERY summary metric ----
  // Only active when the base is fully loaded (!pagedMode); in the paged/All view the numbers come
  // from base-wide server/index counts that can't be row-filtered accurately, so the bar is disabled.
  // Default view is ACTIVE participants; other segments (All / Non-active / Discontinued) are opt-in.
  // Switching between them only re-slices the already-loaded allRows — never a new fetch.
  sumLifecycle = signal<'all' | 'active' | 'nonactive' | 'discontinued' | 'nostatus'>('active');
  // Multi-select By-journey: a set of the selected journey NAMES (union). A group contributes all of
  // its journeys; individual chips contribute one. Empty = all journeys (the default).
  sumJourneys = signal<Set<string>>(new Set());
  journeyMenuOpen = false;

  private summaryJourneyName(r: { journeyname?: string }): string {
    return (r.journeyname && r.journeyname !== '-') ? r.journeyname : 'Unknown';
  }
  private matchesSummaryJourney(r: PortfolioRow): boolean {
    const s = this.sumJourneys();
    return s.size === 0 || s.has(this.summaryJourneyName(r));
  }
  private matchesSummaryLifecycle(r: PortfolioRow): boolean {
    const kind = this.sumLifecycle();
    return kind === 'all' || this.lifecycleOf(r.customerstatus) === kind;
  }
  /** allRows scoped by the JOURNEY filter only — the band shows the full lifecycle split for it. */
  journeyFilteredRows = computed<PortfolioRow[]>(() => this.allRows().filter(r => this.matchesSummaryJourney(r)));
  /** allRows scoped by BOTH filters — the source for every KPI / needs-attention / health count. */
  filteredRows = computed<PortfolioRow[]>(() => this.journeyFilteredRows().filter(r => this.matchesSummaryLifecycle(r)));

  // Paged/All-view: the summary is computed base-wide from the lite index (accumulatePagedSummary),
  // so the filtered needs-attention / flagged / health / shown-count live in these signals (set there)
  // and are read by the corresponding computeds — keeping the All view reactive to filter changes.
  private pagedHealth = signal<{ happy: number; neutral: number; unhappy: number; atRisk: number; critical: number; opportunity: number; notAssessed: number; total: number }>(
    { happy: 0, neutral: 0, unhappy: 0, atRisk: 0, critical: 0, opportunity: 0, notAssessed: 0, total: 0 });
  private pagedFilteredCount = signal(0);
  // Bumped when the lite index finishes building, so journeyMix (which reads the plain fullIndex
  // array in paged mode) recomputes to the base-wide counts instead of the page-local ones.
  private indexReady = signal(0);
  /** Is this lite row inside the CURRENTLY SELECTED scope (All / Unassigned / one coach)?
   *
   *  The lite index always holds the whole roster, so every base-wide computation over it has to
   *  apply the scope itself. It didn't — so selecting "Unassigned" (or any paged view) left the
   *  Summary tab reporting whole-base totals, lifecycle split, KPIs and journey mix while the
   *  Participants list underneath was correctly scoped. */
  private liteInScope(l: LiteIndexRow): boolean {
    if (this.selectedCoachId === this.UNASSIGNED) return this.isUnassigned(l.coachedby);
    if (this.selectedCoachId === this.ALL) return true;
    return this.isMine(l.coachedby, this.selectedCoachId);
  }

  /** Same journey predicate as matchesSummaryJourney, over a lite index row (base-wide). */
  private matchesSummaryJourneyLite(l: LiteIndexRow): boolean {
    const s = this.sumJourneys();
    if (s.size === 0) return true;
    const name = (l.journeyname && l.journeyname !== '-') ? l.journeyname : 'Unknown';
    return s.has(name);
  }
  /** Same lifecycle predicate as matchesSummaryLifecycle, over a lite index row (base-wide). */
  private matchesSummaryLifecycleLite(l: LiteIndexRow): boolean {
    const kind = this.sumLifecycle();
    return kind === 'all' || this.lifecycleOf(l.customerstatus) === kind;
  }
  /** Page-size options for the table paginator: the fixed steps PLUS the overall matched count, so
   *  the user can select "all" and show every matched row on one page. Total = pageLength in paged
   *  mode (full matched set once the lite index is built), else the loaded base. Appended only when
   *  it exceeds the largest fixed step, and de-duped so it never doubles up with 100. */
  get pageSizeOptions(): number[] {
    const total = this.pagedMode ? this.pageLength : this.dataSource.data.length;
    const opts = [25, 50, 100];
    if (total > 100) opts.push(total);
    return opts;
  }

  /** Base-wide count matching the applied filter — paged from the lite index, else the loaded rows. */
  get summaryShownCount(): number { return this.pagedMode ? this.pagedFilteredCount() : this.filteredRows().length; }
  get summaryScopeTotal(): number {
    return this.pagedMode ? this.fullIndex.filter(l => this.liteInScope(l)).length : this.allRows().length;
  }

  /** Default is Active; a filter is "active" (Clear appears) only when it differs from that default. */
  get summaryFilterActive(): boolean { return this.sumLifecycle() !== 'active' || this.sumJourneys().size > 0; }
  /** Highlighted lifecycle segment — the filter now applies in both the coach and All views. */
  get shownLifecycle(): 'all' | 'active' | 'nonactive' | 'discontinued' | 'nostatus' { return this.sumLifecycle(); }
  /** Pill label: 'All journeys' → the single chip's name → 'N journeys' for a multi-select. */
  get summaryJourneyLabel(): string {
    const s = this.sumJourneys();
    if (s.size === 0) return 'All journeys';
    const on = this.journeyView().filter(j => this.isSummaryJourneyOn(j));
    return on.length === 1 ? on[0].name : `${s.size} journeys`;
  }
  /** A chip (journey or group) is on when every journey it represents is selected. */
  isSummaryJourneyOn(item: { name: string; group: boolean; journeys: string[] }): boolean {
    const s = this.sumJourneys();
    return item.journeys.length > 0 && item.journeys.every(j => s.has(j));
  }

  /** Status-band tile / segmented control → set the lifecycle filter in place. 'all' resets the
   *  lifecycle (keeps the journey); a repeated segment toggles back to 'all'. */
  /** The filter is usable once the data backing it is present: the coach view has full rows; the
   *  paged/All view needs the lite index built (that's when the base-wide counts become filterable). */
  get summaryFilterReady(): boolean { return !this.pagedMode || this.fullIndexBuilt; }
  /** Recompute the summary through the active filter — base-wide from the lite index when paged. */
  private recomputeSummary(): void { if (this.pagedMode) this.accumulatePagedSummary(); else this.computeSummary(); }

  setSumLifecycle(kind: 'all' | 'active' | 'nonactive' | 'discontinued' | 'nostatus'): void {
    if (!this.summaryFilterReady) return;
    this.sumLifecycle.set(kind);   // plain selector — pick one, no toggle back to 'all'
    this.journeyMenuOpen = false;
    this.recomputeSummary();
  }
  /** Journey chip / dropdown item → toggle its journey(s) in the multi-select set. `null` clears all.
   *  Multi-select: the dropdown stays open so several can be picked; the By-journey chips toggle too. */
  setSumJourney(item: { name: string; group: boolean; journeys: string[] } | null): void {
    if (!this.summaryFilterReady) return;
    const next = new Set(this.sumJourneys());
    if (!item) {
      next.clear();
    } else if (this.isSummaryJourneyOn(item)) {
      for (const j of item.journeys) next.delete(j);   // all present → turn the chip off
    } else {
      for (const j of item.journeys) next.add(j);       // turn the chip on (whole group at once)
    }
    this.sumJourneys.set(next);
    this.recomputeSummary();
  }
  toggleJourneyMenu(): void { if (this.summaryFilterReady) this.journeyMenuOpen = !this.journeyMenuOpen; }
  closeJourneyMenu(): void { this.journeyMenuOpen = false; }
  clearSummaryFilter(): void {
    this.sumLifecycle.set('active');   // reset to the default view, not to 'all'
    this.sumJourneys.set(new Set());
    this.journeyMenuOpen = false;
    this.recomputeSummary();
  }

  /** Personal groups for the logged-in coach — stored locally (per-coach, this browser only).
   *  Key is scoped by actorUid so coaches sharing a browser don't see each other's groups. */
  private journeyGroupKey(): string { return `jchd_journeygroups_${this.actorUid}`; }
  private newGroupId(): string {
    try { return crypto.randomUUID(); }
    catch { return 'g_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  }
  private persistJourneyGroups(groups: JourneyGroup[]): void {
    if (!this.actorUid) return;
    localStorage.setItem(this.journeyGroupKey(), JSON.stringify(groups));
  }
  private async loadJourneyGroups(): Promise<void> {
    if (!this.actorUid) return;
    try {
      const raw = localStorage.getItem(this.journeyGroupKey());
      const arr = raw ? JSON.parse(raw) : [];
      this.journeyGroups.set(Array.isArray(arr) ? arr.map((x: any) => ({
        id: (x?.id ?? '').toString(),
        name: (x?.name ?? '').toString(),
        journeys: Array.isArray(x?.journeys) ? x.journeys : [],
      })) : []);
    } catch (e) { console.warn('journey groups load failed (non-fatal)', e); }
  }

  /** Every journey in the base — what the group picker offers. */
  pickerJourneys(): string[] { return this.journeyMix().map(j => j.name); }
  /** Group a journey already belongs to (excluding the one being edited) — one-journey-per-group. */
  groupOfJourney(name: string): JourneyGroup | null {
    return this.journeyGroups().find(g => g.id !== this.editingGroupId && g.journeys.includes(name)) ?? null;
  }
  isJourneyPicked(name: string): boolean { return this.newGroupJourneys.has(name); }
  toggleGroupPanel(): void { this.groupPanelOpen = !this.groupPanelOpen; if (this.groupPanelOpen) this.startNewGroup(); }
  startNewGroup(): void { this.editingGroupId = null; this.newGroupName = ''; this.newGroupJourneys = new Set(); }
  editGroup(g: JourneyGroup): void { this.groupPanelOpen = true; this.editingGroupId = g.id; this.newGroupName = g.name; this.newGroupJourneys = new Set(g.journeys); }
  toggleJourneyInNewGroup(name: string): void {
    if (this.groupOfJourney(name)) return;                 // locked to another group
    if (this.newGroupJourneys.has(name)) this.newGroupJourneys.delete(name); else this.newGroupJourneys.add(name);
  }

  /** Create or update the group being edited (honest write; optimistic reload). */
  async saveGroup(): Promise<void> {
    const name = this.newGroupName.trim();
    const journeys = [...this.newGroupJourneys];
    if (!name) { this.guard.openSnackBar('Give the group a name', 'Close'); return; }
    if (!journeys.length) { this.guard.openSnackBar('Pick at least one journey', 'Close'); return; }
    try {
      const groups = [...this.journeyGroups()];
      if (this.editingGroupId) {
        const i = groups.findIndex(g => g.id === this.editingGroupId);
        if (i >= 0) groups[i] = { ...groups[i], name, journeys };
      } else {
        groups.push({ id: this.newGroupId(), name, journeys });
      }
      this.persistJourneyGroups(groups);
      await this.loadJourneyGroups();
      this.startNewGroup();
      this.guard.openSnackBar(`Group "${name}" saved`, 'Close');
    } catch (e: any) {
      this.guard.openSnackBar('Could not save group: ' + (e?.message ?? 'unknown error'), 'Close', 5000);
    }
  }
  async deleteGroup(g: JourneyGroup): Promise<void> {
    try {
      this.persistJourneyGroups(this.journeyGroups().filter(x => x.id !== g.id));
      await this.loadJourneyGroups();
      if (this.editingGroupId === g.id) this.startNewGroup();
      this.guard.openSnackBar(`Group "${g.name}" removed`, 'Close');
    } catch (e: any) {
      this.guard.openSnackBar('Could not delete: ' + (e?.message ?? 'unknown error'), 'Close', 5000);
    }
  }

  /** A By-journey row (single journey OR a group) → Participants filtered to its journey(s). */
  goToJourney(item: { name: string; group: boolean; journeys: string[] }): void {
    this.statusFilter = '';
    this.financeFilters = [];
    this.lifecycleFilter = '';
    this.activeLever = 'all';
    if (item.group) {
      const same = this.journeyGroupFilter.length === item.journeys.length && item.journeys.every(j => this.journeyGroupFilter.includes(j));
      this.journeyFilter = '';
      this.journeyGroupFilter = same ? [] : [...item.journeys];
    } else {
      this.journeyGroupFilter = [];
      this.journeyFilter = this.journeyFilter === item.name ? '' : item.name;
    }
    this.view = 'base';
    this.applyFilters();
  }

  /** Every participant assigned to one coach, as full rows — built from the METADATA ROSTER, not
   *  from the loaded page.
   *
   *  This is the fix for "clicking any caseload shows the same three participants". The old
   *  implementation filtered `allRows()`, which in paged mode holds ONLY the current 50-row page,
   *  so every coach card drew its queue from the same 50 people — coaches whose participants were
   *  not on that page showed nothing, and the ones who were showed up under card after card.
   *  The lite index covers the whole base, and buildRow() is pure in-memory (metadata + the
   *  already-loaded join maps), so scoping by coach is exact and costs no Firestore read. */
  private rowsForCoach(coachId: string): PortfolioRow[] {
    const now = Date.now();
    if (this.fullIndexBuilt) {
      return this.fullIndex
        .filter(l => this.isMine(l.coachedby, coachId))
        .map(l => this.buildRow(l.profileid, now));
    }
    // pre-index fallback: the loaded rows, matched by resolved coach name
    const coachName = this.coaches.find(c => c.id === coachId)?.name ?? '';
    return coachName ? this.allRows().filter(r => r.coachname === coachName) : [];
  }

  /** Top-of-queue preview for a coach card: their participants who need action, highest priority
   *  first. Was hardcoded to 3 (`slice(0, 3)`) — the other half of the "only three participants"
   *  report — now COACH_QUEUE_SIZE. */
  readonly COACH_QUEUE_SIZE = 10;
  topQueueForCoach(coachId: string): PortfolioRow[] {
    return this.rowsForCoach(coachId)
      .filter(r => this.isNeedsAttention(r))
      .sort((a, b) => b.priority - a.priority)
      .slice(0, this.COACH_QUEUE_SIZE);
  }

  /** Jump to the Summary view (used by the compact strip when no matching lever applies). */
  goToSummary(): void { this.view = 'summary'; }

  /** Summary-card click → switch to the Participants tab AND apply the matching lever (no drawer).
   *  Each Summary category maps to the lever that reproduces exactly that set on the Participants
   *  table. 'paymentsLocked' has no lever — it uses the existing finance filter instead. */
  /** Carry the summary filter (lifecycle + selected journeys) onto the Participants table so a KPI
   *  click lands on the already-scoped list — no re-filtering. Reuses the existing base-list filters
   *  (journeyGroupFilter already matches an arbitrary set of journey names). */
  private carrySummaryFilterToBase(): void {
    const lc = this.sumLifecycle();
    this.lifecycleFilter = lc === 'all' ? '' : lc;
    this.journeyFilter = '';
    this.journeyGroupFilter = [...this.sumJourneys()];
  }

  goToParticipantsWithLever(lever: Lever): void {
    this.statusFilter = '';
    this.financeFilters = [];
    this.carrySummaryFilterToBase();   // keep the current summary filter on the list
    if (this.leverIgnoresLifecycle(lever)) this.lifecycleFilter = '';
    this.view = 'base';
    this.setLever(lever);
  }

  /** Summary "Assigned to me" status band → Participants tab filtered to one lifecycle segment.
   *  Toggling the same segment clears it. Discontinued reveals the normally-gated inactive rows. */
  goToStatus(kind: 'active' | 'nonactive' | 'discontinued' | 'nostatus'): void {
    this.statusFilter = '';
    this.financeFilters = [];
    this.activeLever = 'all';
    this.lifecycleFilter = this.lifecycleFilter === kind ? '' : kind;
    this.view = 'base';
    this.applyFilters();
  }


  /** Summary "Payments locked" card → Participants tab filtered to the existing 'locked' finance
   *  filter (there is no payments-locked lever; the finance filter is the real, existing path). */
  goToPaymentsLocked(): void {
    this.statusFilter = '';
    this.activeLever = 'all';
    this.carrySummaryFilterToBase();   // keep the current summary filter on the list
    this.view = 'base';
    this.financeFilters = ['locked'];
    this.applyFilters();
  }

  /** Summary "Defaulted" / "Missed" finance tiles → Participants filtered to the matching finance
   *  token ('defaulted' / 'late'), reusing the SAME finance-filter drill-down as Payments locked. */
  goToDefaulted(): void {
    this.statusFilter = '';
    this.activeLever = 'all';
    this.carrySummaryFilterToBase();
    this.view = 'base';
    this.financeFilters = ['defaulted'];
    this.applyFilters();
  }

  goToMissed(): void {
    this.statusFilter = '';
    this.activeLever = 'all';
    this.carrySummaryFilterToBase();
    this.view = 'base';
    this.financeFilters = ['late'];
    this.applyFilters();
  }

  /** Build one coach card per coach, every stat traced to real loaded data (honest zeros otherwise).
   *  Caseload reuses the scoreboard's baseSize (distinct coachedby assignments); the action stats are
   *  grouped from the currently-loaded base rows by coach name; Handled today = touchpoints this coach
   *  logged today (from the already-loaded touchpoint data). Coaches with no assigned base are dropped
   *  so the view never invents coaches or numbers. */
  coachCards = computed<CoachCard[]>(() => {
    const todayStart = this.startOfDay(new Date()).getTime();
    const todayEnd = this.endOfDay(new Date()).getTime();
    this.indexReady();   // rebuild when the roster index lands
    // touchpoints logged TODAY, counted per coach from the already-loaded raw touchpoints
    const handledByCoach: Record<string, number> = {};
    for (const tp of this.allTouchpoints) {
      if (!tp.coachid || !tp.date) continue;
      const t = tp.date.getTime();
      if (t < todayStart || t > todayEnd) continue;
      handledByCoach[tp.coachid] = (handledByCoach[tp.coachid] ?? 0) + 1;
    }
    // scoreboard baseSize (distinct coachedby) when computed — the authoritative caseload
    const baseByScoreboard: Record<string, number> = {};
    for (const sb of this.scoreboard()) baseByScoreboard[sb.coachId] = sb.baseSize;

    const cards: CoachCard[] = [];
    for (const c of this.coaches) {
      // BASE-WIDE rows for this coach (see rowsForCoach) — these stats used to be computed from
      // the loaded page only, so every card under-reported unless its coach happened to be on it.
      const rows = this.rowsForCoach(c.id);
      const caseload = baseByScoreboard[c.id] || rows.length;
      const needToday = rows.filter(r => this.isNeedsAttention(r)).length;
      const goingQuiet = rows.filter(r => this.isGoingQuietBucket(r)).length;
      const flagged = rows.filter(r => r.flagged).length;
      const handled = handledByCoach[c.id] ?? 0;
      // only surface coaches with an actual base (assignments OR loaded rows) — never invent coaches
      if (caseload === 0 && rows.length === 0) continue;
      cards.push({
        coachId: c.id, coachName: c.name, caseload, needToday, goingQuiet, flagged, handled,
        activeCaseload: rows.filter(r => this.lifecycleOf(r.customerstatus) === 'active').length,
        jc: this.coachJcStats(c.id),
        queue: rows
          .filter(r => this.isNeedsAttention(r))
          .sort((a, b) => b.priority - a.priority)
          .slice(0, this.COACH_QUEUE_SIZE),
      });
    }
    return cards;
  });

  // ---- Coaches tab: click a stat, see exactly the people behind that number ----
  /** Which coach + which metric is currently drilled into. */
  coachDrill = signal<{ coachId: string; metric: CoachMetric } | null>(null);

  /** Click a number on a coach card: expand the card and list THOSE people underneath.
   *  Clicking the same number again collapses back to the default needs-action queue. */
  drillCoach(coachId: string, metric: CoachMetric, ev?: Event): void {
    ev?.stopPropagation();
    const cur = this.coachDrill();
    this.coachDrill.set(cur && cur.coachId === coachId && cur.metric === metric ? null : { coachId, metric });
    this.expandedCoachIds.add(coachId);   // a drill always opens the card
  }

  isCoachDrill(coachId: string, metric: CoachMetric): boolean {
    const cur = this.coachDrill();
    return !!cur && cur.coachId === coachId && cur.metric === metric;
  }

  coachDrillTitle(metric: CoachMetric): string {
    switch (metric) {
      case 'caseload': return 'Caseload — all assigned participants';
      case 'active': return 'Active caseload';
      case 'needToday': return 'Need action today';
      case 'goingQuiet': return 'Going quiet';
      case 'flagged': return 'Flagged';
      case 'doneToday': return 'JC done today';
      case 'doneWeek': return 'JC done last week';
      case 'doneMonth': return 'JC done last month';
      case 'dueToday': return 'JC due today';
      case 'dueWeek': return 'JC due this week';
      case 'pending': return 'Pending JCs';
      case 'overdue': return 'Overdue JCs';
      default: return 'Needs action — top of queue';
    }
  }

  /** The people behind one number on a coach card. Assignment-based metrics come from the coach's
   *  roster rows; JC metrics come from the appointments they host, so `detail` shows the session
   *  date rather than a priority reason. */
  coachDrillPeople(coachId: string, metric: CoachMetric): { profileid: string; name: string; detail: string }[] {
    const now = Date.now();
    const dayMs = 86400000;
    const startToday = this.startOfDay(new Date()).getTime();
    const endToday = this.endOfDay(new Date()).getTime();

    const fromRows = (rows: PortfolioRow[]) => rows
      .sort((a, b) => b.priority - a.priority)
      .map(r => ({ profileid: r.profileid, name: r.name, detail: r.reason || 'On track' }));

    const fromEvents = (events: JcDoneEvent[], keep: (ms: number) => boolean) => events
      .filter(e => e.coachId === coachId && keep(e.ms))
      .sort((a, b) => b.ms - a.ms)
      .map(e => ({
        profileid: e.profileid,
        name: this.nameOf(e.profileid),
        detail: this.fmtDate(new Date(e.ms)),
      }));

    switch (metric) {
      case 'caseload':   return fromRows(this.rowsForCoach(coachId));
      case 'active':     return fromRows(this.rowsForCoach(coachId).filter(r => this.lifecycleOf(r.customerstatus) === 'active'));
      case 'needToday':  return fromRows(this.rowsForCoach(coachId).filter(r => this.hasAddressableIssue(r)));
      case 'goingQuiet': return fromRows(this.rowsForCoach(coachId).filter(r => this.isGoingQuietBucket(r)));
      case 'flagged':    return fromRows(this.rowsForCoach(coachId).filter(r => r.flagged));
      case 'doneToday':  return fromEvents(this.jcDoneEvents(), ms => ms <= now && ms >= startToday);
      case 'doneWeek':   return fromEvents(this.jcDoneEvents(), ms => ms <= now && ms >= now - 7 * dayMs);
      case 'doneMonth':  return fromEvents(this.jcDoneEvents(), ms => ms <= now && ms >= now - 30 * dayMs);
      case 'dueToday':   return fromEvents(this.jcPendingEvents(), ms => ms >= now && ms <= endToday);
      case 'dueWeek':    return fromEvents(this.jcPendingEvents(), ms => ms >= now && ms <= now + 7 * dayMs);
      case 'pending':    return fromEvents(this.jcPendingEvents(), ms => ms >= now);
      case 'overdue':    return fromEvents(this.jcPendingEvents(), ms => ms < now);
      default:           return [];
    }
  }

  /** Doc item 9: clicking a coach's name opens the Participants tab scoped to that coach.
   *  Resets the levers/filters first so the list is their WHOLE base, not a carried-over slice. */
  openCoachBase(coachId: string): void {
    this.activeLever = 'all';
    this.statusFilter = '';
    this.financeFilters = [];
    this.lifecycleFilter = '';
    this.journeyFilter = '';
    this.journeyGroupFilter = [];
    this.search = '';
    this.view = 'base';
    void this.onCoachChange(coachId);
  }

  /** Progress-bar fill for a coach card: handled / needToday, clamped 0..100 (0 when nothing due). */
  handledPct(card: CoachCard): number {
    if (card.needToday <= 0) return card.handled > 0 ? 100 : 0;
    return Math.max(0, Math.min(100, Math.round(card.handled / card.needToday * 100)));
  }

  /** Coaches view card expand/collapse (mirrors the mockup's tap-to-reveal top-of-queue). */
  expandedCoachIds = new Set<string>();
  toggleCoachCard(coachId: string): void {
    if (this.expandedCoachIds.has(coachId)) this.expandedCoachIds.delete(coachId);
    else this.expandedCoachIds.add(coachId);
  }

  onRangeChange(): void {
    if (this.view === 'scoreboard') this.computeScoreboard();
  }

  // ---- Today's Worklist (read-only triage queue over dataSource.data) ----
  // dataSource.data is already filtered and in priority order; the worklist is just a
  // capped, card-based presentation of the top of that same queue. No extra loading.
  worklistRows(): PortfolioRow[] {
    return this.dataSource.data.slice(0, this.worklistLimit);
  }
  worklistTotal(): number {
    return this.dataSource.data.length;
  }
  showMoreWorklist(): void {
    this.worklistLimit = Math.min(this.worklistLimit + 25, this.dataSource.data.length);
  }

  /** Period toggle: week / month set the range from a cadence preset; custom reveals the pickers. */
  setPeriod(p: 'week' | 'month' | 'custom'): void {
    if (!p) return; // mat-button-toggle can emit null on deselect; ignore
    this.period = p;
    if (p === 'week') {
      this.rangeFrom = this.startOfWeek(new Date());
      this.rangeTo = new Date();
    } else if (p === 'month') {
      this.rangeFrom = this.startOfMonth(new Date());
      this.rangeTo = new Date();
    }
    if (this.view === 'scoreboard') this.computeScoreboard();
  }

  /** True if a touchpoint counts as real contact (matches logCall's contact rule). */
  private isRealContact(tp: { outcome: string | null; contacted: boolean }): boolean {
    return tp.contacted === true || tp.outcome === 'reached' || tp.outcome === 'scheduled';
  }

  /** Latest coach-contact timestamp for a participant (same signals as computeRows). */
  private lastTouchMs(profileid: string): number | null {
    const derived: Date | null = null;   // see buildRow(): lastjourneycoachdate is slide-over only
    const candidates = [
      derived ? derived.getTime() : null,
      this.contactEventByProfile[profileid] ?? null,
      this.touchpointByProfile[profileid] ?? null,
    ].filter((v): v is number => v != null);
    return candidates.length ? Math.max(...candidates) : null;
  }

  /** Build the leaderboard across all coaches for the selected [rangeFrom, rangeTo]. */
  computeScoreboard(): void {
    const now = Date.now();
    // normalize range to whole-day bounds (inclusive of the 'to' day)
    const from = this.rangeFrom ? this.startOfDay(this.rangeFrom).getTime() : 0;
    const to = this.rangeTo ? this.endOfDay(this.rangeTo).getTime() : now;

    // base size + current going-quiet are computed from current assignments (coachedby)
    const baseByCoach: Record<string, Set<string>> = {};
    const quietByCoach: Record<string, number> = {};
    for (const c of this.coaches) { baseByCoach[c.id] = new Set(); quietByCoach[c.id] = 0; }

    // distinct participant -> coach (first matching assignment), so quiet is counted once per person
    const seen = new Set<string>();
    const metaDocs: any = this.metaMap?.docdata ?? {};
    for (const pid of Object.keys(metaDocs)) {
      const coachedby = metaDocs[pid]?.['coachedby'];
      for (const c of this.coaches) {
        if (!this.isMine(coachedby, c.id)) continue;
        baseByCoach[c.id].add(pid);
        const key = c.id + '|' + pid;
        if (!seen.has(key)) {
          seen.add(key);
          const lt = this.lastTouchMs(pid);
          const daysSince = lt != null ? Math.floor((now - lt) / 86400000) : null;
          if (daysSince == null || daysSince > this.QUIET_DAYS) quietByCoach[c.id]++;
        }
      }
    }

    // touchpoints + distinct real contacts + reached-call volume within range, per coach
    const touchByCoach: Record<string, number> = {};
    const reachedByCoach: Record<string, number> = {};
    const contactedByCoach: Record<string, Set<string>> = {};
    for (const c of this.coaches) { touchByCoach[c.id] = 0; reachedByCoach[c.id] = 0; contactedByCoach[c.id] = new Set(); }
    for (const tp of this.allTouchpoints) {
      if (!tp.coachid || !(tp.coachid in touchByCoach)) continue;
      if (!tp.date) continue;
      const t = tp.date.getTime();
      if (t < from || t > to) continue;
      touchByCoach[tp.coachid]++;
      if (this.isRealContact(tp)) {
        reachedByCoach[tp.coachid]++;
        contactedByCoach[tp.coachid].add(tp.profileid);
      }
    }

    const rows: ScoreboardRow[] = this.coaches.map(c => {
      const baseSize = baseByCoach[c.id].size;
      const touchpoints = touchByCoach[c.id];
      const reachedTouches = reachedByCoach[c.id];
      const contacted = contactedByCoach[c.id].size;
      const goingQuiet = quietByCoach[c.id];
      const coverage = baseSize > 0 ? contacted / baseSize : 0;
      const qualityRate = touchpoints > 0 ? reachedTouches / touchpoints : 0;
      const quietFree = 1 - goingQuiet / Math.max(baseSize, 1);
      const onTarget = baseSize > 0 && coverage >= this.COVERAGE_TARGET;
      const score =
        coverage * this.W_COVERAGE +
        qualityRate * this.W_QUALITY +
        quietFree * this.W_QUIET;
      const engagementScore = Math.max(0, Math.min(100, Math.round(score)));
      return { coachId: c.id, coachName: c.name, baseSize, touchpoints, contacted, coverage, reachedTouches, qualityRate, goingQuiet, onTarget, engagementScore, rank: 0 };
    });

    rows.sort((a, b) => b.engagementScore - a.engagementScore || b.coverage - a.coverage || a.coachName.localeCompare(b.coachName));
    rows.forEach((r, i) => r.rank = i + 1);
    this.scoreboard.set(rows);
    this.scoreboardComputed = true;
  }

  rankClass(rank: number): string {
    return rank === 1 ? 'rank-1' : rank === 2 ? 'rank-2' : rank === 3 ? 'rank-3' : 'rank-n';
  }

  private startOfMonth(d: Date): Date { return new Date(d.getFullYear(), d.getMonth(), 1); }
  /** Monday 00:00 of the ISO week containing d (Sunday treated as end of the prior week). */
  private startOfWeek(d: Date): Date {
    const day = d.getDay();              // 0=Sun..6=Sat
    const diff = (day + 6) % 7;          // days since most recent Monday
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() - diff, 0, 0, 0, 0);
  }
  private startOfDay(d: Date): Date { return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0); }
  private endOfDay(d: Date): Date { return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999); }

  async onCoachChange(id: string): Promise<void> {
    // Re-picking the scope that's already loaded is a no-op — don't re-read the base or wipe the
    // active summary filter. (Initial load sets selectedCoachId via loadPortfolio, not here.)
    if (id === this.selectedCoachId) return;
    this.selectedCoachId = id;
    this.trendDataScope = null;   // hide the trend until the new scope's data is complete
    this.trend.set(null);
    this.activeLever = 'all';
    this.assignTargetCoachId = '';
    // scope changed → reset the summary filter to its default (Active, no journey).
    this.sumLifecycle.set('active');
    this.sumJourneys.set(new Set());
    this.journeyMenuOpen = false;
    this.pagedMode = this.isPagedView(id);
    this.applyPaginatorBinding();
    this.loadProgress = 0;
    this.setProgress(25, 'Switching view…');
    if (this.pagedMode) {
      // paged mode keys coach-set health by profileid globally — ensure the full map is present
      // (it may not be if the dashboard first opened on a specific coach, which scopes health)
      if (!this.coachHealthFullLoaded) await this.loadCoachHealthStates();
      // build the heavy full-base index in the BACKGROUND; paint page 1 (+ cheap counts) first
      const indexP = this.ensureFullIndex();
      const first: Promise<any>[] = [this.loadFirstPage()];
      if (!this.serverCountsReady) first.push(this.loadServerCounts());
      await Promise.all(first);
      this.setProgress(60, 'First page ready · finalizing base…');
      indexP.then(() => this.onFullIndexReady()).catch(() => {});
    } else {
      // a specific coach needs its full base (global priority sort + accurate KPIs); the pjp
      // collection is cached, but the dependent joins must be (re)loaded SCOPED to this coach.
      if (this.paginator) this.paginator.firstPage();
      await this.loadFullPortfolio();   // roster is in memory; this only re-scopes the joins
    }
    this.computeAhSummary();   // A&H card follows the Viewing scope (cached docs, no re-read)
    void this.ensureOvPlan();   // Overall plan grid follows Viewing as (no-op off Overall / for ALL)
    void this.loadFollowUps();  // follow-ups for the new scope (cached per id / base-wide once)
  }

  /** Map a KPI card key to its lever. 'total' resets the board to 'all'. */
  private kpiLever(which: 'total' | 'active' | 'inactive' | 'renewalsSoon' | 'goingQuiet' | 'tickets' | 'flagged'): Lever {
    switch (which) {
      case 'active': return 'active';
      case 'inactive': return 'inactive';
      case 'renewalsSoon': return 'renewalWindow';
      case 'goingQuiet': return 'goingQuiet';
      case 'tickets': return 'tickets';
      case 'flagged': return 'flagged';
      default: return 'all';
    }
  }

  /** Clickable KPI cards -> toggle the relevant lever (click again to clear back to 'all'). */
  kpi(which: 'total' | 'active' | 'inactive' | 'renewalsSoon' | 'goingQuiet' | 'tickets' | 'flagged'): void {
    this.statusFilter = '';
    this.financeFilters = [];   // KPI cards are ONE mutually-exclusive group — clear the finance
                                // (Payments-locked) filter so it can't stack with a lever card.
    // Carry the summary filter onto the list, exactly as goToParticipantsWithLever() does.
    // WITHOUT this the card and the list it opens disagree: every KPI number is counted through
    // the summary filter (which DEFAULTS to Active), while the list was left unscoped — so
    // "People with tickets" showed the active-only count and then listed every lifecycle
    // (17 vs 28 in test data). The count and the rows now share one scope.
    this.carrySummaryFilterToBase();
    const target = this.kpiLever(which);
    if (this.leverIgnoresLifecycle(target)) this.lifecycleFilter = '';
    this.setLever(this.activeLever === target ? 'all' : target);
  }

  /** Whether a given KPI card's lever is the currently active one (drives the selected highlight). */
  kpiActive(which: 'total' | 'active' | 'inactive' | 'renewalsSoon' | 'goingQuiet' | 'tickets' | 'flagged'): boolean {
    return this.activeLever === this.kpiLever(which);
  }

  async exportCsv(): Promise<void> {
    // Export EVERY matched row, not just the visible page. In paged mode (ALL / UNASSIGNED)
    // dataSource.data is only the current 50-row page, so collect the full matched set first.
    const rows = await this.collectExportRows();
    const q = (v: any) => `"${(v ?? '').toString().replace(/"/g, '""')}"`;
    const headers = ['Priority', 'Band', 'Participant', 'Number', 'Coach', 'Reason', 'Journey', 'Tier',
      'Status', 'Financial', 'Renewal', 'DaysToRenewal', 'LastTouch', 'DaysSinceTouch', 'OpenTickets'];
    const lines = [headers.join(',')];
    for (const r of rows) {
      lines.push([
        r.priority, r.priorityBand, q(r.name), q(r.number), q(r.coachname), q(r.reason), q(r.journeyname),
        q(r.atcmodel), q(r.customerstatus), q(r.financialstatus), this.fmtDate(r.subscriptionend),
        r.daysToRenewal ?? '', this.fmtDate(r.lastcoachdate), r.daysSinceCoach ?? '', r.openTickets,
      ].join(','));
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `base-${(this.selectedCoachName || 'export').replace(/\s+/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  /** Every row matched by the active search/filters — the WHOLE set, not just the visible page.
   *  Full mode: allRows is already the full base, so just filter it. Paged mode (ALL / UNASSIGNED):
   *  build rows for every matched profile id (loading their joins), then restore the visible page. */
  private async collectExportRows(): Promise<PortfolioRow[]> {
    if (!this.pagedMode) {
      return this.allRows().filter(r => this.rowMatches(r));
    }
    // ensure the base-wide lite index exists so the matched set spans ALL pages, not the loaded one.
    await this.ensureFullIndex();
    this.recomputeFullBaseMatch();
    const ids = this.sortedMatchedIds();
    if (!ids.length) return [];
    // load the heavy joins ONLY for matched rows not already fetched (paging / a prior export cache
    // them). Show the spinner only when there is genuinely something to fetch.
    const needsFetch = ids.some(id => id && !this.loadedJoinIds.has(id));
    if (needsFetch) this.pageLoading = true;
    try {
      await this.loadJoinsFor(ids);
      this.suppressPagedRender = true;
      this.rowIds = ids;    // build the ENTIRE matched set from the roster (applyFilters suppressed)
      this.computeRows();
      this.rowIds = null;
      const rows = this.allRows().filter(r => this.rowMatches(r));
      this.suppressPagedRender = false;
      // restore the visible page (rebuilds allRows / dataSource for the current slice).
      await this.renderMatchedPage();
      return rows;
    } finally {
      this.pageLoading = false;
    }
  }

  private coachNameFor(coachedby: any): string {
    let id: string | null = null;
    if (Array.isArray(coachedby)) {
      const first = coachedby[0];
      id = first ? (typeof first === 'string' ? first : first?.id) : null;
    } else if (typeof coachedby === 'string') {
      id = coachedby;
    } else {
      id = coachedby?.id ?? null;
    }
    // ACTUAL journey coaches only (doc item 2): a coachedby pointing at someone who is NOT a
    // journeycoach must NOT render their name — resolve only within this.coaches, else '—'
    // (the raw ref is still carried on the row as `coachedby` so it stays clearable).
    return id ? (this.coaches.find(c => c.id === id)?.name ?? '—') : '—';
  }

  /** Row still holds a coachedby ref (a real coach OR a stale non-journeycoach id) — used to keep the
   *  row-menu "Unassign" action available even when coachNameFor resolves the name to '—' (doc item 2). */
  rowHasCoachRef(r: PortfolioRow): boolean { return !this.isUnassigned(r.coachedby); }

  private isMine(coachedby: any, coachId: string): boolean {
    if (!coachId || coachedby == null) return false;
    if (typeof coachedby === 'string') return coachedby === coachId;
    if (Array.isArray(coachedby)) {
      return coachedby.some((x: any) => (typeof x === 'string' ? x : x?.id) === coachId);
    }
    return (coachedby?.id ?? null) === coachId;
  }

  private isUnassigned(coachedby: any): boolean {
    if (coachedby == null) return true;
    if (typeof coachedby === 'string') return coachedby.trim() === '';
    if (Array.isArray(coachedby)) return coachedby.length === 0 || coachedby.every((x: any) => x == null);
    return false; // a single ref object means assigned
  }

  // ---- Phase B: selection + bulk assign ----
  // Selection is PERSISTENT: it survives search / filter / paging (computeRows no longer clears it).
  // selectedMeta mirrors selectedProfiles with display names so the tray can show off-page picks.
  isSelected(id: string): boolean { return this.selectedProfiles.has(id); }
  toggleSelect(id: string, name?: string): void {
    if (this.selectedProfiles.has(id)) {
      this.selectedProfiles.delete(id);
      this.selectedMeta.delete(id);
    } else {
      this.selectedProfiles.add(id);
      this.selectedMeta.set(id, name ?? this.nameForProfile(id) ?? id);
    }
  }
  get allVisibleSelected(): boolean {
    const rows = this.dataSource.data;
    return rows.length > 0 && rows.every(r => this.selectedProfiles.has(r.profileid));
  }
  toggleSelectAll(): void {
    const rows = this.dataSource.data;
    if (this.allVisibleSelected) {
      rows.forEach(r => { this.selectedProfiles.delete(r.profileid); this.selectedMeta.delete(r.profileid); });
    } else {
      rows.forEach(r => { this.selectedProfiles.add(r.profileid); this.selectedMeta.set(r.profileid, r.name); });
    }
  }
  get selectedCount(): number { return this.selectedProfiles.size; }

  /** Selection tray rows (id + name) in name order — reads from selectedMeta so off-page picks show. */
  get selectedTray(): { id: string; name: string }[] {
    return Array.from(this.selectedMeta.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => (a.name || '').toLowerCase().localeCompare((b.name || '').toLowerCase()));
  }

  /** Remove one participant from the selection (tray chip ✕). */
  deselect(id: string): void {
    this.selectedProfiles.delete(id);
    this.selectedMeta.delete(id);
  }

  /** Clear the entire selection (tray "Clear all" + after a successful assign). */
  clearSelection(): void {
    this.selectedProfiles.clear();
    this.selectedMeta.clear();
  }

  /** Best-effort display name for a profileid from the loaded maps (for tray chips of off-page picks). */
  private nameForProfile(id: string): string | null {
    return this.metaMap?.docdata?.[id]?.['name'] ?? this.coaches.find(c => c.id === id)?.name ?? null;
  }

  /** Bulk-assign the selected unassigned participants to a coach — writes real coachedby. */
  /** Coach assignment lives on the participant's SINGLE `participant metadata` doc (id == profileid),
   *  NOT on the per-journey-product docs. Stamp it onto each loaded pjp row from the meta map so every
   *  downstream read of d['coachedby'] (filters / computeRows / scoreboard) keeps working unchanged. */

  /** Write `value` (array) to coachedby on the participant's `participant metadata` doc (id ==
   *  profileid) — one write per participant, regardless of how many journey-products they have.
   *  Reflects locally on the meta map (the authoritative read source) + any loaded pjp rows so the
   *  board updates immediately. Returns 0 on success, 1 on failure (callers check `fail > 0`). */
  private async writeCoachForProfile(profileid: string, value: any[]): Promise<number> {
    if (!profileid) return 1;
    try {
      // merge so we never clobber the rest of the metadata doc (and create it if somehow absent).
      await setDoc(doc(this.firestore, 'participant metadata', profileid), { coachedby: value }, { merge: true });
    } catch (e) {
      console.error('assign: could not write coachedby for', profileid, e);
      return 1;
    }
    // reflect locally on the meta map — the single read source for coach assignment.
    if (this.metaMap?.docdata?.[profileid]) this.metaMap.docdata[profileid]['coachedby'] = value;
    for (const lite of this.fullIndex) { if (lite.profileid === profileid) lite.coachedby = value; }
    return 0;
  }

  async assignSelected(): Promise<void> {
    if (!this.assignTargetCoachId || this.selectedProfiles.size === 0) return;
    this.assigning = true;
    const targetCoachId = this.assignTargetCoachId;
    const coachRef = doc(this.firestore, 'profile_data', targetCoachId);
    const targetCoachName = this.coaches.find(c => c.id === targetCoachId)?.name ?? targetCoachId;
    const rowsById = new Map(this.allRows().map(r => [r.profileid, r]));
    const ids = Array.from(this.selectedProfiles);
    const failed = new Set<string>();
    // Write coachedby to EVERY pjp doc of each participant (queried by profileid, not the loaded
    // page) so the assignment is complete and survives a refresh — including selections made on
    // earlier pages/searches that aren't in allRows. Run in small parallel chunks.
    for (let i = 0; i < ids.length; i += 8) {
      await Promise.all(ids.slice(i, i + 8).map(async pid => {
        const fail = await this.writeCoachForProfile(pid, [coachRef]);
        if (fail > 0) { failed.add(pid); return; }
        const row = rowsById.get(pid);
        const fromCoachName = row && row.coachname && row.coachname !== '—' ? row.coachname : null;
        const fromCoachId = this.coaches.find(c => c.name === fromCoachName)?.id ?? null;
        if (row) row.coachname = targetCoachName;
        void this.logActivity(pid, 'coach_change', {
          action: fromCoachName ? 'reassign' : 'assign',
          fromCoachId, fromCoachName, toCoachId: targetCoachId, toCoachName: targetCoachName, note: '',
        });
      }));
    }
    this.assigning = false;
    const okCount = ids.length - failed.size;
    this.guard.openSnackBar(
      `Assigned ${okCount} participant(s) to ${targetCoachName}${failed.size ? ` — ${failed.size} failed (permission denied?)` : ''}`,
      'Close', 5000);
    this.unassignedCount = this.countUnassignedInRoster();
    this.assignTargetCoachId = '';
    // clear ONLY the participants we actually assigned; any that failed stay selected for retry.
    for (const pid of ids) { if (!failed.has(pid)) this.deselect(pid); }
    this.computeRows();
  }

  private computeSummary(): void {
    // allRows is already per-distinct-participant. Total = distinct participants. The lifecycle
    // split (Active / Non-active / Discontinued / No status) is CUSTOMERSTATUS-based, read from the
    // participant metadata doc — NOT from the pjp record, whose customerstatus is empty.
    const s = { total: 0, active: 0, inactive: 0, renewalsSoon: 0, lapsed: 0, withOpenTickets: 0, goingQuiet: 0, notStarted: 0, paymentsLocked: 0, defaulted: 0, missed: 0, discontinued: 0, nonActive: 0, noStatus: 0 };
    // Band (lifecycle split) reflects the JOURNEY filter only, so all three segments stay visible and
    // switchable even while one is selected as the active lifecycle filter.
    for (const r of this.journeyFilteredRows()) {
      s.total++;
      if (!r.subActive) s.inactive++;   // subscription-based; backs no tile
      // Lifecycle split for the status band — participant-metadata customerstatus ONLY:
      // 'active' / 'non active' / 'discontinued' (+ legacy late|banned, and 'inactive' for
      // 'non active'). Anything else lands in No status rather than inflating Active.
      switch (this.lifecycleOf(r.customerstatus)) {
        case 'active': s.active++; break;
        case 'nonactive': s.nonActive++; break;
        case 'discontinued': s.discontinued++; break;
        default: s.noStatus++; break;
      }
      // tickets are exempt from the lifecycle filter, so they are tallied in the JOURNEY-scoped
      // loop rather than the fully-filtered one below (see leverIgnoresLifecycle).
      if (r.openTickets > 0) s.withOpenTickets++;
    }
    // Lever counts reflect BOTH filters (lifecycle + journey) — the fully-scoped subset.
    for (const r of this.filteredRows()) {
      if (r.renewalWindow) s.renewalsSoon++;
      if (r.lapsed) s.lapsed++;
      if (this.isGoingQuietBucket(r)) s.goingQuiet++;
      if (r.notStarted) s.notStarted++;
      // Payments locked: rows whose financialstatus is the 'locked' token (same token the
      // priority/action logic keys off — see scoreRow / actionFor). New count for the Summary view.
      if ((r.financialstatus ?? '').toLowerCase() === 'locked') s.paymentsLocked++;
      if ((r.financialstatus ?? '').toLowerCase() === 'defaulted') s.defaulted++;
      if ((r.financialstatus ?? '').toLowerCase() === 'late') s.missed++;
    }
    this.summary = s;
    this.refreshTrend();
  }

  applyFilters(): void {
    // In paged mode, recompute the full-base match set so search + filters + the ecosystem default
    // cover EVERYONE (not just the loaded page). In full mode allRows is already the full base.
    if (this.pagedMode) this.recomputeFullBaseMatch();
    // Indexed pagination: once the lite index is built, paginate over the MATCHED set so a filter
    // pages through ALL matches (not just the loaded page). suppressPagedRender breaks the
    // computeRows→applyFilters re-entry while a matched page is being built.
    if (this.pagedMode && this.fullIndexBuilt && !this.suppressPagedRender) {
      this.matchedIds = this.sortedMatchedIds();
      this.pageLength = this.matchedIds.length;
      this.currentPage = 0;
      if (this.paginator) this.paginator.firstPage();
      void this.renderMatchedPage();
      return;
    }
    this.dataSource.data = this.allRows().filter(r => this.rowMatches(r));
    // the visible rows just changed — drop the keyboard highlight so it never points at a stale row
    this.focusedRowIndex = -1;
  }

  /** Matched profileids (full-base filter result) in a stable display order (by name). */
  private sortedMatchedIds(): string[] {
    const set = this.fullBaseMatchIds;
    if (!set) return [];
    return this.fullIndex
      .filter(l => set.has(l.profileid))
      .sort((a, b) => (a.name || '').toLowerCase().localeCompare((b.name || '').toLowerCase()))
      .map(l => l.profileid);
  }

  /** Render one page of the matched set: slice the ids, load that page's joins, build the rows.
   *  Summary is NOT touched here — it stays base-wide from the index/server counts. */
  private async renderMatchedPage(): Promise<void> {
    this.pageLoading = true;
    try {
      const start = this.currentPage * this.pageSize;
      const slice = this.matchedIds.slice(start, start + this.pageSize);
      await this.loadJoinsFor(slice);
      // Roster page: computeRows builds exactly these participants from their metadata docs.
      // (It used to slice pjp records here; the roster is now metadata, so we slice profileids.)
      this.suppressPagedRender = true;
      this.rowIds = slice;
      this.computeRows();   // builds allRows for this page; applyFilters (suppressed) sets dataSource.data
      this.rowIds = null;
      this.suppressPagedRender = false;
      this.pageLength = this.matchedIds.length;
      this.loadedRowCount = this.matchedIds.length;
    } finally {
      this.pageLoading = false;
    }
  }

  /** Full per-row predicate: levers + journey/status + search + the intelligent filter panel.
   *  In paged mode rows also have to be in the full-base match set (so off-page filtering counts). */
  private rowMatches(r: PortfolioRow): boolean {
    const term = this.search.trim().toLowerCase();
    // NO DEFAULT SUBSCRIPTION GATE (operator directive, 2026-08-26). The board used to hide every
    // participant whose subscriptionend had passed unless a lever/segment opted out; the unfiltered
    // list therefore showed fewer people than the status band counted. The list now starts as the
    // WHOLE base and only the explicitly-chosen filters below narrow it. Subscription state is
    // still filterable on demand via the Active / Inactive levers (see below).
    // Status-band segments — participant-metadata customerstatus, same predicate as the counts.
    if (this.lifecycleFilter && this.lifecycleOf(r.customerstatus) !== this.lifecycleFilter) return false;
    // needsAttention: SAME predicate as needsAttentionRows() — see isNeedsAttention() (doc item 4:
    // lapsed | notStarted | open ticket | locked/defaulted payments; renewals & going-quiet excluded).
    if (this.activeLever === 'needsAttention'
      && (!this.isNeedsAttention(r) || this.isAddressed(r))) return false;
    if (this.activeLever === 'flagged' && !r.flagged) return false;
    if (this.activeLever === 'goingQuiet' && !this.isGoingQuietBucket(r)) return false;
    if (this.activeLever === 'renewalWindow' && !r.renewalWindow) return false;
    if (this.activeLever === 'lapsed' && !r.lapsed) return false;
    if (this.activeLever === 'notStarted' && !r.notStarted) return false;
    // subscription-based levers — the ONLY place subActive still filters the list.
    if (this.activeLever === 'active' && !r.subActive) return false;
    if (this.activeLever === 'inactive' && r.subActive) return false;
    if (this.activeLever === 'tickets' && !(r.openTickets > 0)) return false;
    if (this.journeyFilter && r.journeyname !== this.journeyFilter) return false;
    if (this.journeyGroupFilter.length && !this.journeyGroupFilter.includes(this.journeyKey(r.journeyname))) return false;
    if (this.statusFilter && !this.statusMatches(r.customerstatus)) return false;
    if (term && !(`${r.name} ${r.number ?? ''}`.toLowerCase().includes(term))) return false;
    // --- intelligent filter panel ---
    if (this.productTypeFilters.length && !this.productTypeFilters.includes(r.productType)) return false;
    if (this.tierFilters.length && !this.tierFilters.includes(r.atcmodel ?? '')) return false;
    if (this.bandFilters.length && !this.bandFilters.includes(r.priorityBand)) return false;
    if (this.healthFilters.length) {
      const st = r.coachHealthState?.state;
      // a row matches if its state is selected, or 'Not assessed' is selected and it has no fresh state
      if (!(st ? this.healthFilters.includes(st) : this.healthFilters.includes('UNASSESSED'))) return false;
    }
    // case-insensitive: the data holds 'Defaulted' and 'defaulted' alike, the tiles count both (restored 2026-11-18)
    if (this.financeFilters.length && !this.financeFilters.some(f => f.toLowerCase() === (r.financialstatus ?? '').toLowerCase())) return false;
    if (this.eventStatusFilters.length && !this.eventStatusFilters.includes((r.recentEventRequest?.status ?? '').toLowerCase())) return false;
    if (this.renewalWindowOnly && !r.renewalWindow) return false;
    if (this.goingQuietOnly && !this.isGoingQuietBucket(r)) return false;
    if (this.noEventRequestOnly && r.recentEventRequest) return false;
    // paged mode: only rows whose lightweight full-base entry also matches the index-level filters
    if (this.pagedMode && this.fullBaseMatchIds && !this.fullBaseMatchIds.has(r.profileid)) return false;
    return true;
  }

  /** Lightweight predicate over the full-base index. Only covers the filters that can be evaluated
   *  WITHOUT the heavy dependent data: scope (coach/unassigned), search, product type, tier,
   *  customerstatus, financial status. Band / health / renewal-window / going-quiet need per-row
   *  dependent data and stay page-local refinements (see report tradeoff). */
  private liteMatches(lite: LiteIndexRow): boolean {
    const term = this.search.trim().toLowerCase();
    // scope to the current view (ALL = everyone; UNASSIGNED = no coach)
    if (this.selectedCoachId === this.UNASSIGNED) {
      if (!this.isUnassigned(lite.coachedby)) return false;
    }
    // No default subscription gate — mirrors rowMatches (operator directive, 2026-08-26).
    // Status-band segments, base-wide via the lite index — same customerstatus predicate as the counts.
    if (this.lifecycleFilter && this.lifecycleOf(lite.customerstatus) !== this.lifecycleFilter) return false;
    // flags are a base-wide global Set, so the flagged filter covers the WHOLE base in paged mode.
    if (this.activeLever === 'flagged' && !this.flaggedIds().has(lite.profileid)) return false;
    if (this.activeLever === 'active' && !lite.subActive) return false;
    if (this.activeLever === 'inactive' && lite.subActive) return false;
    if (this.journeyFilter && lite.journeyname !== this.journeyFilter) return false;
    if (this.journeyGroupFilter.length && !this.journeyGroupFilter.includes(this.journeyKey(lite.journeyname))) return false;
    if (this.statusFilter && !this.statusMatches(lite.customerstatus)) return false;
    if (term && !(`${lite.name} ${lite.number ?? ''}`.toLowerCase().includes(term))) return false;
    if (this.productTypeFilters.length && !this.productTypeFilters.includes(lite.productType)) return false;
    if (this.tierFilters.length && !this.tierFilters.includes(lite.atcmodel ?? '')) return false;
    // case-insensitive, same as rowMatches — 'Defaulted' and 'defaulted' both live in the data (restored 2026-11-20)
    if (this.financeFilters.length && !this.financeFilters.some(f => f.toLowerCase() === (lite.financialstatus ?? '').toLowerCase())) return false;
    // renewal window + open-tickets lever filter the FULL base (computed in the lite index)
    if (this.renewalWindowOnly && !lite.renewalWindow) return false;
    if (this.activeLever === 'tickets' && !(lite.openTickets > 0)) return false;
    if (this.activeLever === 'renewalWindow' && !lite.renewalWindow) return false;
    // Coach health, base-wide: paged mode holds the FULL coach-health map (coachHealthFullLoaded), so
    // the filter can scope the matched set instead of only refining the loaded page — which left a
    // "Happy" filter showing a near-empty page 1 of the whole base.
    if (this.healthFilters.length && this.coachHealthFullLoaded) {
      const st = this.freshHealth(this.coachHealthByProfile[lite.profileid])?.state;
      if (!(st ? this.healthFilters.includes(st) : this.healthFilters.includes('UNASSESSED'))) return false;
    }
    // lifecycle levers — lapsed / not-started come straight from the lite index.
    if (this.activeLever === 'lapsed' && !lite.lapsed) return false;
    if (this.activeLever === 'notStarted' && !lite.notStarted) return false;
    // going-quiet / needs-attention need touchpoint+appointment data. Once it has loaded (lite.goingQuiet
    // is populated), scope the matched set base-wide; before that, fall through (page-local refine).
    if (this.contactDataLoaded()) {
      if (this.activeLever === 'goingQuiet' && !this.isGoingQuietBucketLite(lite)) return false;
      if (this.goingQuietOnly && !this.isGoingQuietBucketLite(lite)) return false;
      if (this.activeLever === 'needsAttention'
        && (!this.isNeedsAttentionLite(lite) || this.isAddressedLite(lite))) return false;
    }
    return true;
  }

  /** Rebuild fullBaseMatchIds from the lightweight index (paged mode only). */
  private recomputeFullBaseMatch(): void {
    if (!this.fullIndexBuilt) { this.fullBaseMatchIds = null; return; }
    const ids = new Set<string>();
    for (const lite of this.fullIndex) {
      if (this.liteMatches(lite)) ids.add(lite.profileid);
    }
    this.fullBaseMatchIds = ids;
  }

  /** Build the lightweight full-base index from `participant metadata` — the SAME roster the
   *  Participants table renders (operator directive, 2026-08-26). One lite row per participant,
   *  carrying every field the base-wide filters and the status band need: coach, journey, product
   *  type, tier, customerstatus, financialstatus, subscription state and open tickets.
   *
   *  This dashboard does not read participantjourneyproduct at all: metadata already holds
   *  everything, so the index is built in memory the moment the meta map loads — no extra
   *  Firestore round trip, and no `journeystatus` gate deciding who exists. */
  private async ensureFullIndex(): Promise<void> {
    if (this.fullIndexBuilt) return;
    const now = Date.now();
    const docs = this.metaMap?.docdata ?? {};
    const out: LiteIndexRow[] = [];

    for (const profileid of Object.keys(docs)) {
      const meta: any = docs[profileid] ?? {};
      const journeyId: string | null =
        (typeof meta['activejourney'] === 'string' && meta['activejourney']) || null;
      const fin = meta['financialstatus'] ?? null;

      const subEnd = this.toDate(meta['subscriptionend']);
      const daysToRenewal = subEnd ? Math.floor((subEnd.getTime() - now) / 86400000) : null;

      out.push({
        profileid,
        name: this.nameOf(profileid),
        number: meta['phonenumber'] ?? meta['number'] ?? null,
        coachedby: meta['coachedby'] ?? null,
        journeyname: this.journeyLabelFor(journeyId),
        productType: journeyId ? (this.typeByJourney[journeyId] ?? 'other') : 'other',
        atcmodel: journeyId ? (this.atcByJourney[journeyId] ?? null) : null,
        customerstatus: meta['customerstatus'] ?? null,
        financialstatus: fin,
        renewalWindow: daysToRenewal != null && daysToRenewal >= 0 && daysToRenewal <= this.RENEWAL_DAYS,
        subActive: daysToRenewal != null && daysToRenewal >= 0,
        openTickets: this.openTicketsFor(meta, profileid),
        lapsed: daysToRenewal != null && daysToRenewal < 0 && daysToRenewal >= -this.LAPSED_DAYS
          && !this.isInactiveStatus(meta['customerstatus']),
        notStarted: false,   // pjp-only signal; not available (see buildRow)
        goingQuiet: false,   // needs touchpoints/appointments — see computeBaseWideAttention()
      });
    }

    this.fullIndex = out;
    this.rebuildStatusOptions();
    this.fullBaseWithOpenTickets = this.fullIndex.reduce((n, l) => n + (l.openTickets > 0 ? 1 : 0), 0);
    this.fullIndexBuilt = true;
  }




  /** Full-base open-ticket counts via ONE read of the `clientissue` collection (cached for the
   *  session). A single collection scan is far cheaper than ~N/30 batched `in`-queries over a
   *  multi-thousand base, and clientissue reads are not rules-blocked. Returns profileid -> open
   *  count, using the SAME "open" criterion as the per-page loader (status.status === 'open'),
   *  keyed by clientid (which is the participant's profileid). */
  private async ensureFullBaseOpenTickets(): Promise<Record<string, number>> {
    if (this.fullBaseOpenTickets) return this.fullBaseOpenTickets;
    const counts: Record<string, number> = {};
    try {
      const snap = await getDocs(collection(this.firestore, 'clientissue'));
      snap.forEach(d => {
        const data: any = d.data();
        if ((data['status']?.status ?? '').toLowerCase() !== 'open') return;
        const cid = data['clientid'];
        const key = typeof cid === 'string' ? cid : cid?.id;
        if (key) counts[key] = (counts[key] ?? 0) + 1;
      });
    } catch (e) { console.warn('full-base open tickets failed', e); }
    this.fullBaseOpenTickets = counts;
    return counts;
  }

  /** Levers that are NOT scoped by the status-band lifecycle filter (operator directive,
   *  2026-08-26). An open support ticket needs handling whether or not the participant is still
   *  'active' — scoping it to Active hid real tickets belonging to non-active, discontinued and
   *  no-status people. Both the COUNT and the LIST it opens honour this, so they stay equal. */
  private leverIgnoresLifecycle(lever: Lever): boolean {
    return lever === 'tickets';
  }

  setLever(lever: Lever): void {
    this.activeLever = lever;
    this.applyFilters();
  }

  // ---- Panel "Journey" multi-select (chips): groups + individual journeys, toggled into
  //      journeyGroupFilter (the base-list multi-journey filter, honored in both views). ----
  /** A chip (journey or group) is on when every journey it represents is in the base-list filter. */
  baseJourneyOn(item: { journeys: string[] }): boolean {
    return item.journeys.length > 0 && item.journeys.every(j => this.journeyGroupFilter.includes(j));
  }
  /** Toggle a chip's journey(s) in the base-list journey filter. `null` clears them. Clears the
   *  search-bar single-select Journey so the two controls never intersect into an empty list. */
  toggleBaseJourney(item: { journeys: string[] } | null): void {
    let next = [...this.journeyGroupFilter];
    if (!item) next = [];
    else if (this.baseJourneyOn(item)) next = next.filter(j => !item.journeys.includes(j));
    else next = [...new Set([...next, ...item.journeys])];
    this.journeyGroupFilter = next;
    this.journeyFilter = '';   // guard: the panel multi-select wins over the search-bar single-select
    this.applyFilters();
  }
  /** Search-bar Journey pill is now a MULTI-select bound straight to journeyGroupFilter (the same
   *  array the panel chips toggle), so both controls always show one selection. The legacy
   *  single-value journeyFilter is cleared so it can never intersect the multi-select. */
  onTopJourneyChange(): void {
    this.journeyFilter = '';
    this.applyFilters();
  }
  /** Pill label for the Journey multi-select: All → the one name → 'N journeys'. */
  get topJourneyLabel(): string {
    const n = this.journeyGroupFilter.length;
    return n === 0 ? 'All' : (n === 1 ? this.journeyGroupFilter[0] : `${n} journeys`);
  }
  /** journeyMix lists a blank / '-' journey as 'Unknown'; filter on the same key so picking
   *  'Unknown' actually matches those participants. */
  private journeyKey(name: string | undefined | null): string {
    return (name && name !== '-') ? name : 'Unknown';
  }

  /** Clear every filter affordance (panel + journey/status/search + lever) and reset to defaults. */
  clearFilters(): void {
    this.search = '';
    this.journeyFilter = '';
    this.journeyGroupFilter = [];
    this.statusFilter = '';
    this.lifecycleFilter = '';
    this.activeLever = 'all';
    this.productTypeFilters = [];
    this.tierFilters = [];
    this.bandFilters = [];
    this.healthFilters = [];
    this.financeFilters = [];
    this.eventStatusFilters = [];
    this.renewalWindowOnly = false;
    this.goingQuietOnly = false;
    this.noEventRequestOnly = false;
    this.applyFilters();
  }

  /** True when any filter differs from its default (drives the "Clear filters" affordance). */
  get hasActiveFilters(): boolean {
    return !!this.search || !!this.journeyFilter || this.journeyGroupFilter.length > 0 || !!this.statusFilter || !!this.lifecycleFilter || this.activeLever !== 'all'
      || this.productTypeFilters.length > 0 || this.tierFilters.length > 0 || this.bandFilters.length > 0
      || this.healthFilters.length > 0 || this.financeFilters.length > 0 || this.eventStatusFilters.length > 0
      || this.renewalWindowOnly || this.goingQuietOnly || this.noEventRequestOnly;
  }

  /** True when a PAGE-LOCAL filter is active — priority band / coach-health / going-quiet.
   *  These need per-row dependent data (touchpoints not yet read base-wide) so they only refine the
   *  loaded pages (see liteMatches). Search / product type / tier / status / finance — and now
   *  renewal-window + open-tickets — cover the full base via the lite index, so they do NOT trigger
   *  the caveat. Drives the visible "filtering loaded pages only" caveat in paged (ALL/UNASSIGNED) mode. */
  get pageLocalFilterActive(): boolean {
    // band / health are never in the lite index → always page-local. Going-quiet / needs-attention
    // are page-local ONLY until the touchpoint+appointment data loads (then they're base-wide).
    return this.bandFilters.length > 0 || this.healthFilters.length > 0 || this.eventStatusFilters.length > 0
      || (!this.contactDataLoaded() && (this.goingQuietOnly || this.activeLever === 'goingQuiet' || this.activeLever === 'needsAttention'));
  }

  /** One plain-English line describing who's in the list for the card you clicked. Shown next to
   *  the table. '' = nothing clicked, so no note. */
  get activeFilterNote(): string {
    if (this.financeFilters.includes('locked')) {
      return `Showing people whose payments are locked and need a finance follow-up.`;
    }
    switch (this.activeLever) {
      case 'tickets':
        return `Showing people who have an open support ticket. The card number counts every ticket, so someone with 3 tickets is counted 3 times — that's why it's higher than this list of people.`;
      case 'goingQuiet':
        return `Showing people you haven't been in contact with for ${this.QUIET_DAYS}+ days.`;
      case 'renewalWindow':
        return `Showing people whose plan is due to renew within the next 90 days.`;
      case 'needsAttention':
        return `Showing people who need a follow-up — lapsed, not started, with an open support ticket, or with locked / defaulted payments. (Going quiet and renewals have their own cards.)`;
      case 'flagged':
        return `Showing people that you or another coach starred.`;
      case 'lapsed':
        return `Showing people whose plan ended within the last ${this.LAPSED_DAYS} days.`;
      case 'notStarted':
        return `Showing people who signed up but haven't started their journey yet.`;
      case 'inactive':
        return `Showing people who don't have an active plan right now.`;
      case 'active':
        return `Showing people who have an active plan.`;
      default:
        return '';
    }
  }

  get selectedCoachName(): string {
    if (this.selectedCoachId === this.ALL) return 'All participants';
    if (this.selectedCoachId === this.UNASSIGNED) return 'Unassigned (no coach)';
    return this.coaches.find(c => c.id === this.selectedCoachId)?.name ?? this.coachName ?? '';
  }

  openProfile(row: PortfolioRow): void {
    this.router.navigate(['/userprofile', row.profileid]);
  }

  private toDate(v: any): Date | null {
    if (!v) return null;
    if (v instanceof Date) return v;
    if (typeof v?.toDate === 'function') return v.toDate();
    const d = new Date(v);
    return isNaN(d.getTime()) ? null : d;
  }
  private maxDate(a: Date | null, b: Date | null): Date | null {
    if (!a) return b;
    if (!b) return a;
    return a.getTime() >= b.getTime() ? a : b;
  }
  private num(v: any): number | null {
    const n = Number(v);
    return isNaN(n) ? null : n;
  }
  /** Outstanding balance = pp_totalpurchasevalue − pp_totalpaid (both from participant metadata).
   *  Null only when NEITHER field is present; otherwise the missing side counts as 0. */
  private balanceFor(meta: any): number | null {
    const total = this.num(meta?.['pp_totalpurchasevalue']);
    const paid = this.num(meta?.['pp_totalpaid']);
    if (total == null && paid == null) return null;
    return (total ?? 0) - (paid ?? 0);
  }
  fmtDate(v: Date | null): string {
    return v ? (this.datepipe.transform(v, 'dd-MMM-yyyy') ?? '-') : '-';
  }
  statusClass(s: string | null): string {
    const v = (s ?? '').toLowerCase();
    if (v === 'active') return 'chip-good';
    if (v === 'late') return 'chip-warn';
    if (v === 'discontinued' || v === 'banned') return 'chip-bad';
    return 'chip-neutral';
  }
  eventStatusClass(s: string | null): string {
    const v = (s ?? '').toLowerCase();
    if (v === 'approved' || v === 'attended') return 'chip-good';
    if (v === 'requested' || v === 'pending') return 'chip-warn';
    if (v === 'unattended' || v === 'rejected' || v === 'cancelled') return 'chip-bad';
    return 'chip-neutral';
  }
  bandClass(b: string): string {
    return b === 'High' ? 'pri-high' : b === 'Medium' ? 'pri-med' : 'pri-low';
  }

  // ===================== mockup Participants-table cell helpers =====================
  // Map the existing priority band to the mockup's label + dot/text colour class.
  // High → Urgent (red) · Medium → Watch (orange) · Low → Calm (gray). No invented values.

  /** Mockup priority label for a band: Urgent / Watch / Calm. */
  prioLabel(band: 'High' | 'Medium' | 'Low'): string {
    return band === 'High' ? 'Urgent' : band === 'Medium' ? 'Watch' : 'Calm';
  }
  /** Mockup priority class (drives dot colour + label tint): urgent / watch / calm. */
  prioClass(band: 'High' | 'Medium' | 'Low'): string {
    return band === 'High' ? 'urgent' : band === 'Medium' ? 'watch' : 'calm';
  }

  /** Mockup Status capsule label: subscription-active → Active, else Non-Active. */
  statusCapsuleLabel(r: PortfolioRow): string {
    return r.subActive ? 'Active' : 'Non-Active';
  }
  /** Mockup Status capsule colour class: Active green / Non-Active red. */
  statusCapsuleClass(r: PortfolioRow): string {
    return r.subActive ? 'cap-green' : 'cap-red';
  }

  /** Mockup Finance capsule label from financialstatus: Locked / Fully paid / Regular. */
  financeCapsuleLabel(r: PortfolioRow): string {
    const fin = (r.financialstatus ?? '').toLowerCase();
    if (fin === 'locked') return 'Locked';
    if (fin === 'fully paid' || fin === 'fullypaid' || fin === 'paid') return 'Fully paid';
    if (!fin) return '—';
    return r.financialstatus as string;
  }
  /** Mockup Finance capsule colour: Locked orange / Fully paid green / everything else gray. */
  financeCapsuleClass(r: PortfolioRow): string {
    const fin = (r.financialstatus ?? '').toLowerCase();
    if (fin === 'locked') return 'cap-orange';
    if (fin === 'fully paid' || fin === 'fullypaid' || fin === 'paid') return 'cap-green';
    return 'cap-gray';
  }

  /** Mockup renewal main date: "10 Jan 2027" style (em-dash when no subscription end). */
  renewalDate(r: PortfolioRow): string {
    return r.subscriptionend ? (this.datepipe.transform(r.subscriptionend, 'dd MMM yyyy') ?? '—') : '—';
  }
  /** Mockup renewal day-sub: "214d" (days to renewal), shown only when a future/known date exists. */
  renewalSub(r: PortfolioRow): string | null {
    return r.daysToRenewal != null ? `${r.daysToRenewal}d` : null;
  }

  /** Mockup last-touch text: "68d ago" — or a calm em-dash when never contacted. */
  lastTouchLabel(r: PortfolioRow): string {
    return r.daysSinceCoach != null ? `${r.daysSinceCoach}d ago` : '—';
  }
  stateClass(s: CoachHealthState | null): string {
    return coachHealthStateClass(s);
  }
}
