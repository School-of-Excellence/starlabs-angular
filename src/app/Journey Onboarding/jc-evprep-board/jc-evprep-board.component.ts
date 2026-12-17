import { Component, HostListener, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { CdkDragDrop, DragDropModule } from '@angular/cdk/drag-drop';
import {
  Firestore, Timestamp, arrayUnion, collection, collectionData, doc, documentId, getDocs, query, setDoc, updateDoc, where,
} from '@angular/fire/firestore';
import { Subscription, combineLatest } from 'rxjs';
import { AuthguardService } from '../../authguard.service';
import {
  ACTIVE_STATUSES, EVPREP_BOARDS, EVPREP_LIVE_FROM, EvPrepBoard, EvPrepBoardKey, EvPrepDoc, EvPrepNote, EvPrepStage,
  EvPrepVariation, LIVE_DONE, LIVE_START, LIVE_YTO, PrepUpdate, canMove, chunk, daysInStage, groupByStage, isRemovedSale,
  liveStages, neighbourStage, normaliseVariation, planPrepMove, prepColumn, prepNeighbour, stageKey, stageOf, yetToStart,
  UP_LIVE_PRODUCT_IDS, isEcosystemJourney, boardOfUps, pipelineOfBoard,  pipelineOfUps, upAttended, yetToStartUp,
} from './evprep-board.config';
import { toParticipant } from '../../Participants Profile Management/segment-board/segment-board.facts';
import { EvprepStageConfigComponent } from './evprep-stage-config/evprep-stage-config.component';
import { EvprepInitiateComponent } from './evprep-initiate/evprep-initiate.component';
import { EvolutionPrepVariationComponent } from '../../evolutionprep-variation/evolutionprep-variation.component';

/** One card on a board. `id` is unique per card: the prep doc id, or 'yet:' + profileid, or the sample id. */
export interface EvPrepCard extends EvPrepDoc {
  id: string;
  name: string;
  email: string | null;
  journey: string | null;
  coach: string | null;
  since: Date | null;
  /** Live board only: the `evolution prep` doc behind the card (absent for Yet to start and for samples). */
  prep?: any;
  variationName?: string | null;
  /** Initiate list only: this participant already has a preparation running. */
  running?: boolean;
}

/** One row of the Evolution prep log: one `evolution prep` doc with the participant and everything done in it. */
export interface EvPrepLogRow {
  docid: string; profileid: string; name: string; email: string | null; journey: string | null;
  pipeline: 1 | 2; variationName: string; status: string; currentstage: string;
  stageNames: string[]; stagesDone: number;
  started: Date | null; stageSince: Date | null; days: number;
  startedBy: string; notes: EvPrepNote[]; lastNote: EvPrepNote | null;
}

interface PendingMove {
  card: EvPrepCard; board: EvPrepBoard; from: EvPrepStage; to: EvPrepStage;
}

/**
 * Ev. Preparation tab of Journey Coach Health, two views:
 * - Pipeline: two LIVE kanban boards.
 *   Pipeline 1 (New Participants): Onboarded (Yet to start) | the stages of Pipeline 1 variations | Ready for SE,
 *   read from `evolution prep` + `participantjourneyproduct`.
 *   Pipeline 2 (Attended 1 uP! and above): participants whose `consumedproducts` holds at least one uP! product,
 *   then the stages of Pipeline 2 variations. A prep sits on the board of its variation's pipeline.
 * - Evolution prep log: one row per `evolution prep` doc with everything done in it (like the interim report log).
 * Moves write `evolution prep` and append the required note. The move box is an in-page overlay.
 */
@Component({
  selector: 'app-jc-evprep-board',
  standalone: true,
  imports: [CommonModule, FormsModule, DragDropModule, EvprepStageConfigComponent, EvprepInitiateComponent, EvolutionPrepVariationComponent],
  templateUrl: './jc-evprep-board.component.html',
  styleUrls: ['./jc-evprep-board.component.css'],
})
export class JcEvprepBoardComponent implements OnInit, OnDestroy {
  /** New board's stages are replaced by the live columns once the variations load. */
  boards: EvPrepBoard[] = EVPREP_BOARDS.map(b => ({ ...b, stages: liveStages([], b.key === 'new') }));
  readonly liveFrom = EVPREP_LIVE_FROM;

  /** Live cards of both boards, rebuilt from Firestore. */
  liveCards: EvPrepCard[] = [];
  initiateOpen = false;
  copiedId = '';
  /** cols[boardKey][stageKey] -> cards in that column. Rebuilt after every change. */
  cols: Record<string, Record<string, EvPrepCard[]>> = {};

  loading = true;
  loadError = '';
  variations: EvPrepVariation[] = [];

  pending: PendingMove | null = null;
  moveNote = '';
  moveTouched = false;
  moveError = '';
  saving = false;
  lastMovedId: string | null = null;
  stagesOpen = false;
  variationOpen = false;
  // ─── Date range (month or custom): limits what is read ───
  rangeMode: 'month' | 'custom' = 'month';
  month = this.monthKey(new Date());
  rangeFrom = '';   // yyyy-MM-dd
  rangeTo = '';
  readonly monthOptions = this.buildMonths(12);
  rangeStart: Date = new Date();
  rangeEnd: Date = new Date();   // exclusive
  stagesPipeline: 1 | 2 = 1;
  variationPipeline: 1 | 2 = 1;
  private upDocs: any[] = [];
  private upLoaded = false;
  private sales: any[] = [];
  private onboardedSales = new Set<string>();

  /** Top-level view: the boards, or the Evolution prep log. */
  tab: 'pipeline' | 'log' = 'pipeline';
  logRows: EvPrepLogRow[] = [];
  logSearch = '';
  logStatus = '';
  logPipeline = '';
  logPage = 0;
  readonly logPageSize = 25;
  logOpenId: string | null = null;

  private preps: any[] = [];
  private pjps: any[] = [];
  /** Pipeline 2 population: Ecosystem participants with at least one uP! attended. */
  private upPeople: { profileid: string; name: string; email: string; journey: string | null; ups: number }[] = [];
  private excludedProfiles = new Set<string>();
  journeyNames: Record<string, string> = {};
  private meta: Record<string, { name?: string; email?: string; ups?: number }> = {};
  private sub?: Subscription;

  constructor(private firestore: Firestore, private guard: AuthguardService) { this.regroup(); }

  ngOnInit(): void { this.load(); }

  private monthKey(d: Date): string { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }
  private buildMonths(n: number): { key: string; label: string }[] {
    const now = new Date();
    return Array.from({ length: n }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      return { key: this.monthKey(d), label: d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) };
    });
  }
  private computeRange(): void {
    if (this.rangeMode === 'month') {
      const [y, m] = this.month.split('-').map(Number);
      this.rangeStart = new Date(y, m - 1, 1);
      this.rangeEnd = new Date(y, m, 1);
    } else {
      this.rangeStart = new Date(this.rangeFrom + 'T00:00:00');
      const to = new Date(this.rangeTo + 'T00:00:00');
      this.rangeEnd = new Date(to.getFullYear(), to.getMonth(), to.getDate() + 1);
    }
  }
  get rangeValid(): boolean { return this.rangeMode === 'month' || (!!this.rangeFrom && !!this.rangeTo && this.rangeFrom <= this.rangeTo); }
  get rangeLabel(): string {
    const f = (d: Date) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    return f(this.rangeStart) + ' – ' + f(new Date(this.rangeEnd.getTime() - 1));
  }
  applyRange(): void { if (this.rangeValid) this.load(); }
  /** A prep counts for the range when it was started inside it. */
  private inRange(p: any): boolean {
    const t = this.toDate(p?.createdon)?.getTime() ?? 0;
    return t >= this.rangeStart.getTime() && t < this.rangeEnd.getTime();
  }
  ngOnDestroy(): void { this.sub?.unsubscribe(); }

  // ─── Data ──────────────────────────────────────────────────────────────────────────────────────

  async load(): Promise<void> {
    this.loading = true;
    this.loadError = '';
    this.sub?.unsubscribe();
    this.computeRange();
    try {
      const [vSnap, sSnap, jSnap, pjpSnap] = await Promise.all([
        getDocs(collection(this.firestore, 'evolution prep variation')),
        getDocs(collection(this.firestore, 'evolution prep stages')),
        getDocs(collection(this.firestore, 'journey')),
        // Bounded by the chosen range (single field, no composite index); new + onboarded filtered below.
        getDocs(query(collection(this.firestore, 'participantjourneyproduct'),
          where('onboardedtime', '>=', Timestamp.fromDate(this.rangeStart)),
          where('onboardedtime', '<', Timestamp.fromDate(this.rangeEnd)))),
      ]);
      const stageMap: Record<string, any> = {};
      sSnap.docs.forEach(d => { stageMap[d.id] = d.data(); });
      this.variations = vSnap.docs.map(d => normaliseVariation(d.id, d.data(), stageMap));
      this.journeyNames = {};
      jSnap.docs.forEach(d => { this.journeyNames[d.id] = (d.data() as any)?.journey || d.id; });
      this.pjps = pjpSnap.docs.map(d => ({ ...(d.data() as any), docid: d.id }))
        .filter(r => r.onboarded === true && r.journeytype === 'new');
      await this.loadExclusions();
      if (!this.sales.length) {
        const [salesSnap, pjpSnap2] = await Promise.all([
          getDocs(query(collection(this.firestore, 'salesleads'), where('journeytype', '==', 'new'))),
          getDocs(query(collection(this.firestore, 'participantjourneyproduct'), where('journeytype', '==', 'new'))),
        ]);
        this.sales = salesSnap.docs.map(d => ({ ...d.data(), docid: d.id }));
        this.onboardedSales = new Set(pjpSnap2.docs.filter(d => d.data()['onboarded'] === true).map(d => d.data()['salesleadsref']?.id));
      }
      // Pipeline 2: anyone who has consumed a uP! live product. Read once per visit, not on every range change.
      if (!this.upLoaded) {
        const upSnap = await getDocs(query(collection(this.firestore, 'participant metadata'),
          where('consumedproducts', 'array-contains-any', [...UP_LIVE_PRODUCT_IDS])));
        this.upDocs = upSnap.docs;
        this.upLoaded = true;
      }
      this.loadUpPeople(this.upDocs);
      this.setBoardStages(this.liveCards);

      // Running preps (always) + preps started on/after the range start. Re-emits after every write.
      const active$ = collectionData(query(collection(this.firestore, 'evolution prep'),
        where('status', 'in', ACTIVE_STATUSES)), { idField: '_id' });
      const range$ = collectionData(query(collection(this.firestore, 'evolution prep'),
        where('createdon', '>=', Timestamp.fromDate(this.rangeStart))), { idField: '_id' });
      this.sub = combineLatest([active$, range$]).subscribe({
        next: async ([a, r]: [any[], any[]]) => {
          const byId = new Map<string, any>();
          [...r, ...a].forEach(p => byId.set(p.docid || p._id, { ...p, docid: p.docid || p._id }));
          this.preps = [...byId.values()];
          await this.loadNames();
          this.rebuildLive();
          this.loading = false;
        },
        error: (e: any) => this.fail(e),
      });
    } catch (e: any) {
      this.fail(e);
    }
  }

  private fail(e: any): void {
    this.loading = false;
    this.loadError = e?.code === 'permission-denied'
      ? 'You do not have access to the evolution prep data.'
      : 'Could not load the evolution prep data.';
  }

  /** Pipeline 2 rule: Ecosystem journey, at least one uP! attended, real participants only (no test users, no
   *  discontinued / banned / late finance status, same screen-out as the B!G dashboard). */
  private loadUpPeople(docs: any[]): void {
    const names = new Map(Object.entries(this.journeyNames));
    this.upPeople = [];
    for (const d of docs) {
      const data: any = d.data();
      if (data['testuser'] === true || !data['name']) continue;
      if (['discontinued', 'banned', 'late'].includes(String(data['financialstatus'] ?? '').toLowerCase())) continue;
      const ups = upAttended(data['consumedproducts']);
      if (ups < 1) continue;
      const person = toParticipant(d.id, data, names);
      if (!isEcosystemJourney(person.journey)) continue;
      const profileid = data['profileid'] || d.id;
      this.upPeople.push({ profileid, name: person.name, email: person.email, journey: person.journey, ups });
      this.meta[profileid] = { name: person.name, email: person.email, ups };
    }
  }

  /** Exclusion rule needs the sale: fetch only the sales leads behind the loaded onboardings (batched by id). */
  private async loadExclusions(): Promise<void> {
    const byLead = new Map<string, string>();
    for (const r of this.pjps) { const id = r.salesleadsref?.id; if (id) byLead.set(id, r.profileid); }
    this.excludedProfiles = new Set();
    for (const ids of chunk([...byLead.keys()])) {
      const snap = await getDocs(query(collection(this.firestore, 'salesleads'), where(documentId(), 'in', ids)));
      snap.docs.forEach(d => { if (isRemovedSale(d.data())) this.excludedProfiles.add(byLead.get(d.id)!); });
    }
  }

  /** Names/emails only for participants on the board (batched 'in' queries; never the whole collection). */
  private async loadNames(): Promise<void> {
    const want = new Set<string>();
    this.pjps.forEach(r => r.profileid && want.add(r.profileid));
    this.preps.forEach(p => {
      if (p.profileid) want.add(p.profileid);
      if (p.createdby) want.add(p.createdby);
      (p.notes || []).forEach((n: any) => n?.by && want.add(n.by));
    });
    const missing = [...want].filter(id => !(id in this.meta));
    for (const ids of chunk(missing)) {
      const snap = await getDocs(query(collection(this.firestore, 'participant metadata'), where('profileid', 'in', ids)));
      snap.docs.forEach(d => { const m: any = d.data(); this.meta[m.profileid] = { name: m.name, email: m.email, ups: upAttended(m.consumedproducts) }; });
      ids.forEach(id => { if (!(id in this.meta)) this.meta[id] = {}; });
    }
  }

  private toDate(t: any): Date | null { return t?.toDate ? t.toDate() : t instanceof Date ? t : null; }

  private rebuildLive(): void {
    const toDate = (t: any) => this.toDate(t);
    const journeyOf = (profileid: string) => {
      const r = this.pjps.find(x => x.profileid === profileid);
      const id = r?.journeyref?.id;
      return (id ? (this.journeyNames[id] || null) : null) || this.upPeople.find(x => x.profileid === profileid)?.journey || null;
    };
    const card = (id: string, profileid: string, board: EvPrepBoardKey, stage: string, since: Date | null, extra: Partial<EvPrepCard> = {}): EvPrepCard => ({
      id, profileid, board, stage, since,
      name: this.meta[profileid]?.name || 'Unnamed participant',
      email: this.meta[profileid]?.email || null,
      journey: journeyOf(profileid), coach: null, ...extra,
    });
    const boardOf = (p: any): EvPrepBoardKey => boardOfUps(this.meta[p.profileid]?.ups ?? 0);

    const live = this.preps
      .filter(p => ACTIVE_STATUSES.includes(p.status) || (p.status === 'completed' && this.inRange(p)))
      .map(p => ({ p, col: prepColumn(p) }))
      .filter(x => !!x.col)
      .map(({ p, col }) => card(p.docid, p.profileid, boardOf(p), col!, toDate(p.stagesince) || toDate(p.createdon), {
        prep: p, notes: p.notes || [], variationName: this.variation(p.variationid)?.variationname || null,
      }));

    const onboarded = yetToStart(this.pjps, this.preps).filter(r => !this.excludedProfiles.has(r.profileid))
      .map(r => card('yet:' + r.profileid, r.profileid, 'new', LIVE_START, toDate(r.onboardedtime)));

    const notOnboarded = this.sales.filter(s => s.paymentplan && !isRemovedSale(s) && !this.onboardedSales.has(s.docid))
      .map(s => card('sale:' + s.docid, s.profileid, 'new', LIVE_YTO, null, {
        name: s.name || 'Unnamed participant', email: s.email, journey: this.journeyNames[s.journey],
      }));

    this.liveCards = [...live, ...onboarded, ...notOnboarded];
    this.setBoardStages(live);
    this.buildLog();
    this.regroup();
  }

  private setBoardStages(cards: EvPrepCard[]): void {
    this.boards = this.boards.map(b => {
      const used = new Set(cards.filter(c => c.board === b.key).map(c => c.prep?.variationid));
      const vars = this.variations.filter(v => v.pipeline === pipelineOfBoard(b.key) || used.has(v.variationid));
      return { ...b, stages: liveStages(vars, b.key === 'new') };
    });
  }

  /** Evolution prep log: every prep (running, finished, cancelled), newest first. */
  private buildLog(): void {
    const rows: EvPrepLogRow[] = this.preps
      .filter(p => ACTIVE_STATUSES.includes(p.status) || this.inRange(p))
      .map(p => {
      const v = this.variation(p.variationid);
      const names = v?.stages ?? [];
      const at = names.indexOf(p.currentstage);
      const stagesDone = p.status === 'completed' ? names.length : Math.max(0, at);
      const notes: EvPrepNote[] = [...(p.notes || [])];
      const since = this.toDate(p.stagesince) || this.toDate(p.createdon);
      return {
        docid: p.docid, profileid: p.profileid,
        name: this.meta[p.profileid]?.name || 'Unnamed participant',
        email: this.meta[p.profileid]?.email || null,
        journey: this.pjps.find(x => x.profileid === p.profileid)?.journeyref?.id
          ? (this.journeyNames[this.pjps.find(x => x.profileid === p.profileid).journeyref.id] || null)
          : (this.upPeople.find(x => x.profileid === p.profileid)?.journey || null),
        pipeline: pipelineOfUps(this.meta[p.profileid]?.ups ?? 0),
        variationName: v?.variationname || 'Unknown variation',
        status: p.status, currentstage: p.currentstage || '',
        stageNames: names, stagesDone,
        started: this.toDate(p.createdon), stageSince: since, days: daysInStage(since),
        startedBy: this.meta[p.createdby]?.name || '',
        notes, lastNote: notes.length ? notes[notes.length - 1] : null,
      } as EvPrepLogRow;
    });
    rows.sort((a, b) => (b.started?.getTime() ?? 0) - (a.started?.getTime() ?? 0));
    this.logRows = rows;
  }

  private variation(id: string): EvPrepVariation | undefined { return this.variations.find(v => v.variationid === id); }

  regroup(): void {
    const byName = (a: EvPrepCard, b: EvPrepCard) => a.name.localeCompare(b.name);
    this.cols = {};
    for (const b of this.boards) {
      const g = this.groupLive(b, this.liveCards);
      for (const k of Object.keys(g)) g[k].sort(byName);
      this.cols[b.key] = g;
    }
  }

  /** Columns come from the variations of the board's pipeline, so bucket by the board's own stage list
   *  (cards of the other board and unknown stages are left out). */
  private groupLive(b: EvPrepBoard, cards: EvPrepCard[]): Record<string, EvPrepCard[]> {
    const out: Record<string, EvPrepCard[]> = {};
    for (const s of b.stages) out[s.key] = [];
    for (const c of cards) if (c.board === b.key && out[c.stage]) out[c.stage].push(c);
    return out;
  }

  // ─── View helpers ─────────────────────────────────────────────────────────────────────────────

  isLive(b: EvPrepBoard): boolean { return true; }
  pipelineNo(b: EvPrepBoard): 1 | 2 { return pipelineOfBoard(b.key); }
  boardOf(c: EvPrepCard): EvPrepBoard { return this.boards.find(b => b.key === c.board) ?? this.boards[0]; }
  openStages(b: EvPrepBoard): void { this.stagesPipeline = this.pipelineNo(b); this.stagesOpen = true; }
  openVariation(b: EvPrepBoard): void { this.variationPipeline = this.pipelineNo(b); this.variationOpen = true; }

  boardTotal(b: EvPrepBoard): number {
    return b.stages.reduce((n, s) => n + (this.cols[b.key]?.[s.key]?.length ?? 0), 0);
  }

  listId(b: EvPrepBoard, s: EvPrepStage): string { return `evp-${b.key}-${s.key}`; }
  connectedTo(b: EvPrepBoard): string[] { return b.stages.map(s => this.listId(b, s)); }
  initials(n: string): string { return n.split(' ').map(w => w[0] ?? '').join('').slice(0, 2).toUpperCase(); }

  days(c: EvPrepCard): number { return daysInStage(c.since); }

  next(b: EvPrepBoard, c: EvPrepCard): EvPrepStage | null {
    if (!this.isLive(b)) return neighbourStage(b.key, c.stage, 1);
    const k = prepNeighbour(this.variation(c.prep?.variationid), c.prep ?? {}, 1);
    return k ? stageOf(b, k) ?? null : null;
  }

  prev(b: EvPrepBoard, c: EvPrepCard): EvPrepStage | null {
    if (!this.isLive(b)) return neighbourStage(b.key, c.stage, -1);
    const k = prepNeighbour(this.variation(c.prep?.variationid), c.prep ?? {}, -1);
    return k ? stageOf(b, k) ?? null : null;
  }

  // ─── Moves ────────────────────────────────────────────────────────────────────────────────────

  /** Drop onto another column of the same board opens the move box; nothing changes until it is saved. */
  onDrop(b: EvPrepBoard, to: EvPrepStage, ev: CdkDragDrop<string>): void {
    const card = ev.item.data as EvPrepCard;
    if (!card || ev.previousContainer === ev.container) return;
    this.askMove(b, card, to);
  }

  askMove(b: EvPrepBoard, card: EvPrepCard, to: EvPrepStage | null): void {
    const from = stageOf(b, card.stage);
    if (!to || !from || from.key === to.key) return;
    if (!this.isLive(b) && !canMove(b.key, card.stage, to.key)) return;
    this.pending = { card, board: b, from, to };
    this.moveNote = '';
    this.moveTouched = false;
    this.moveError = '';
    // Focus the note field once the box renders (keyboard users land where the required input is).
    setTimeout(() => (document.getElementById('evp-move-note') as HTMLTextAreaElement | null)?.focus(), 0);
    const plan = planPrepMove(this.variation(card.prep?.variationid), to.key);
    if (plan.block) this.moveError = plan.block;
  }

  async copyLink(docid: string) {
    await navigator.clipboard.writeText(window.location.origin + '/evolution-prep-pipeline?epid=' + docid);
    this.copiedId = docid;
    setTimeout(() => (this.copiedId = ''), 2000);
  }

  closeMove(): void { if (!this.saving) this.pending = null; }
  /** Escape closes the move box (jc-health-ux-review F10). */
  @HostListener('document:keydown.escape')
  onEscape(): void { if (this.pending) this.closeMove(); }

  async confirmMove(): Promise<void> {
    this.moveTouched = true;
    const p = this.pending;
    const text = this.moveNote.trim();
    if (!p || !text || this.saving) return;
    if (this.moveError) return;

    if (!this.isLive(p.board)) {
      // Returning board: design preview, the move stays on this page.
      const note: EvPrepNote = { by: '', at: new Date(), note: text, fromStage: p.from.label, toStage: p.to.label };
      p.card.stage = p.to.key;
      p.card.since = new Date();
      p.card.notes = [...(p.card.notes ?? []), note];
      this.lastMovedId = p.card.id;
      this.regroup();
      this.pending = null;
      return;
    }

    this.saving = true;
    try {
      const by = this.actorId();
      if (!by) { this.moveError = 'Your profile could not be found. Sign in again and retry.'; return; }
      const now = Timestamp.now();
      const plan = planPrepMove(this.variation(p.card.prep?.variationid), p.to.key, p.card.prep?.completedstages);
      if (plan.block || !plan.update) { this.moveError = plan.block || 'This move is not allowed.'; return; }
      await this.writeMove(p.card, plan.update, p.from.label, p.to.label, text, by, now);
      this.lastMovedId = p.card.id;
      this.pending = null;
    } catch (e: any) {
      this.moveError = e?.code === 'permission-denied' ? 'You do not have permission to save this move.' : 'The move could not be saved. Try again.';
    } finally {
      this.saving = false;
    }
  }

  private async writeMove(card: EvPrepCard, u: PrepUpdate, fromLabel: string, toLabel: string, text: string, by: string, now: Timestamp): Promise<void> {
    const note: EvPrepNote = { by, at: now, note: text, fromStage: fromLabel, toStage: toLabel };
    await updateDoc(doc(this.firestore, 'evolution prep', card.prep.docid), {
      currentstage: u.currentstage,
      completedstages: u.completedstages,
      status: u.status,
      stagesince: now,
      updatedby: by,
      updatedon: now,
      notes: arrayUnion(note),
    });
  }

  /** Coach profile id for createdby / note.by (same source coach-health uses). */
  private actorId(): string | null {
    const profile: any = this.guard.loggedinProfile;
    return profile?.['profileid'] || null;
  }

  pastNotes(c: EvPrepCard): EvPrepNote[] { return [...(c.notes ?? [])].reverse(); }
  noteDate(n: EvPrepNote): Date | null { const a: any = n.at; return a?.toDate ? a.toDate() : a instanceof Date ? a : null; }

  // ─── Evolution prep log ───────────────────────────────────────────────────────────────────────

  setTab(t: 'pipeline' | 'log'): void { this.tab = t; }

  get logFiltered(): EvPrepLogRow[] {
    const q = this.logSearch.trim().toLowerCase();
    return this.logRows.filter(r =>
      (!q || r.name.toLowerCase().includes(q) || (r.email ?? '').toLowerCase().includes(q)) &&
      (!this.logStatus || r.status === this.logStatus) &&
      (!this.logPipeline || String(r.pipeline) === this.logPipeline));
  }
  get logPages(): number { return Math.max(1, Math.ceil(this.logFiltered.length / this.logPageSize)); }
  get logPageRows(): EvPrepLogRow[] {
    const page = Math.min(this.logPage, this.logPages - 1);
    return this.logFiltered.slice(page * this.logPageSize, (page + 1) * this.logPageSize);
  }
  logGo(step: -1 | 1): void { this.logPage = Math.min(Math.max(0, this.logPage + step), this.logPages - 1); }
  toggleLog(id: string): void { this.logOpenId = this.logOpenId === id ? null : id; }

  statusLabel(s: string): string {
    return ({ initiated: 'Started', ongoing: 'In progress', completed: 'Ready for SE', cancelled: 'Cancelled' } as Record<string, string>)[s] || s;
  }
  /** done / current / upcoming for one stage of a row's variation. */
  stageState(r: EvPrepLogRow, i: number): 'done' | 'current' | 'upcoming' {
    if (r.status === 'completed' || i < r.stagesDone) return 'done';
    return r.status !== 'cancelled' && r.stageNames[i] === r.currentstage ? 'current' : 'upcoming';
  }
  who(id: string): string { return this.meta[id]?.name || 'Unknown'; }
  logNotes(r: EvPrepLogRow): EvPrepNote[] { return [...r.notes].reverse(); }
}
