import { Component, HostListener, inject, NgZone, OnInit } from '@angular/core';
import { FormBuilder, FormControl, FormGroup, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { AuthguardService } from '../authguard.service';
import {
  arrayRemove, arrayUnion, collection, collectionData, doc, documentId, DocumentReference,
  Firestore, getCountFromServer, getDocs, limit, onSnapshot, orderBy, Query, query, runTransaction, setDoc,
  updateDoc, where
} from '@angular/fire/firestore';
import { debounceTime, Subject, takeUntil } from 'rxjs';
import { MatFormFieldModule } from '@angular/material/form-field';
import { CommonModule } from '@angular/common';
import { MatSelectModule } from '@angular/material/select';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { ActivatedRoute } from '@angular/router';
import { videoAskConversionState, videoAskHlsUrl } from '../shared/videoask-hls-url';
import {
  AnswerGroup, DATE_PRESETS, DatePreset, DEFAULT_DATE_PRESET, DEFAULT_GROUP_BY, DeliverySequenceInfo,
  GROUP_OPTIONS, GroupBy, GroupContext, StatusFilter, firstLetter, dateWindow, daysWaiting, deliverySequencesOf,
  eventRefs as rowEventRefs, groupRows, groupsOf, inWindow, isReviewed, matchesStatus, matchesTags,
  primaryEventRef, queueQuestionOrder, stackAnswers, toCsv, toMillis,
  EVENT_TYPES, EventType, SeriesInfo, matchesType, productSeriesOf, queueSeriesOf, seriesName
} from './va-model';
import { PLAYER_SPEEDS, VaReviewPlayerComponent } from './va-review-player/va-review-player.component';
import { VaTagLogComponent } from './va-tag-log/va-tag-log.component';
import { VaNotesComponent } from './va-notes/va-notes.component';
import { VaParticipantPanelComponent } from './va-participant-panel/va-participant-panel.component';

/** Collection a reference can point at -> the tag we show next to the title. */
const KIND_LABEL = {
  'event collection': 'Live Event',
  'queue generation': 'Queue Event',
  'workshopconfiguration': 'Workshop',
  'eiflix workshop': 'Workshop',
  'products': 'Product'
}

/** Event pill value prefix -> answer field and the collection its reference points at. */
const EVENT_KINDS = [
  { kind: 'live', field: 'arenaevent', collection: 'event collection', label: 'Live Event' },
  { kind: 'queue', field: 'queueref', collection: 'queue generation', label: 'Queue Event' },
  { kind: 'workshop', field: 'workshopref', collection: 'workshopconfiguration', label: 'Workshop' },
  { kind: 'product', field: 'productref', collection: 'products', label: 'Product' },
]

/** Firestore caps an "in" clause at 30 values. */
const IN_CHUNK = 30

/** Options rendered per list in a dropdown. Participants run to thousands. */
const MAX_OPTIONS = 100

/** Answers shown inside one opened group before "Show more". */
const GROUP_PAGE = 25

/** Phone layout: narrow screens, and phones held sideways. Keep in step with the CSS @media. */
const PHONE_QUERY = '(max-width: 720px), (max-height: 480px) and (max-width: 1000px)'

/** Answers to the same question this many days apart belong to the next series (Pre -> Post). */
const SERIES_GAP_DAYS = 3

/** Answers fetched per batch in the default view. */
const LOAD_BATCH = 200

/** A live change recounts its groups after this pause, so a burst of changes is one batch. */
const GROUP_RECOUNT_MS = 3000

/** A shown group's count older than this is counted again (catches changes the listener cannot see). */
const COUNT_TTL_MS = 10 * 60 * 1000

type CountEntry = { answers: number, reviewed: number, at: number } | 'loading' | 'error'

/** Participant names listed on a group row before "+N more". */
const GROUP_PEOPLE_SHOWN = 4

const REVIEW_POSITION_KEY = 'va-review-position'

@Component({
  selector: 'app-participant-videoask',
  imports: [
    ReactiveFormsModule,
    MatFormFieldModule,
    FormsModule,
    CommonModule,
    MatIconModule,
    MatSelectModule,
    MatPaginatorModule,
    MatDatepickerModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatTooltipModule,
    MatProgressSpinnerModule,
    MatDialogModule
  ],
  templateUrl: './participant-videoask.component.html',
  styleUrl: './participant-videoask.component.css'
})
export class ParticipantVideoaskComponent implements OnInit {

  readonly hlsUrl = videoAskHlsUrl
  readonly conversion = videoAskConversionState
  /** Rows whose Retry was clicked here: keep the button visible (disabled) and watch the doc until done. */
  private retryWatch = new Map<string, () => void>()
  retryError: { [docid: string]: string } = {}
  readonly datePresets = DATE_PRESETS
  readonly groupOptions = GROUP_OPTIONS
  readonly eventKinds = EVENT_KINDS
  readonly eventTypes = EVENT_TYPES

  form: FormGroup

  // participants
  participantList = []
  participantMap = {}
  participantDoc = {}
  filteredParticipantList = []

  // videoask templates
  templateList = []
  templateMap = {}
  templateDoc = {}
  filteredTemplateList = []

  // events, one normalised list per kind
  eventLists: { [kind: string]: any[] } = { live: [], queue: [], workshop: [], product: [] }
  filteredEventLists: { [kind: string]: any[] } = { live: [], queue: [], workshop: [], product: [] }
  /** Every event-ish doc keyed by its Firestore reference PATH. */
  eventIndex = {}

  // delivery sequences that contain a Video Ask step
  sequenceList: DeliverySequenceInfo[] = []
  filteredSequenceList: DeliverySequenceInfo[] = []
  private sequencesByQuestion = new Map<string, DeliverySequenceInfo[]>()
  /** queue generation path -> ordered arenavideoask ids */
  private queueOrder = new Map<string, string[]>()
  /** queue / product path -> its series (Video Ask stages, DFU Video Asks); key -> series */
  private seriesByOwner = new Map<string, SeriesInfo[]>()
  private seriesIndex = new Map<string, SeriesInfo>()
  /** Third filter's options: the picked queues' Video Ask stages, or the picked products' Video Asks. */
  seriesOptions: SeriesInfo[] = []
  /** answer docid -> its series, worked out from all of that participant's answers (see assignSeries) */
  private seriesAssign = new Map<string, SeriesInfo>()
  /** Summary card: conversions that failed, all time, server count; the list can show only them. */
  failedCount: number | null = null
  failedOnly = false
  private failedTimer: any = null

  videoAskTags = []
  loggedInProfileid = null

  searchText = { profileid: '', template: '', event: '', sequence: '' }

  // filters held outside the form
  datePreset: DatePreset = DEFAULT_DATE_PRESET
  /** The person picked a date themselves; until then the window follows the other filters. */
  dateTouched = false
  selectedTags: string[] = []
  /** Letters picked under "Participant's first letter" (empty = all). Operator: "Pick letters to show". */
  selectedLetters: string[] = []
  /** Every letter with its number of answers, for the picker. */
  letterOptions: { value: string, label: string, count: number }[] = []
  status: StatusFilter = 'all'
  groupBy: GroupBy = DEFAULT_GROUP_BY
  newestFirst = true

  // data
  bootstrapping = true
  fetching = false

  /**
   * Batched loading (operator: "initially load only 200 … as per pagination"). Only the default,
   * date-only view is batched: it is ordered by `uploaded` alone, so no composite index is needed.
   * Filtered views (participant, event, template, sequence) are small and load whole.
   */
  private pagedBase: Query | null = null
  /**
   * Top To review / Reviewed in the batched default view, from the server (operator: "use
   * getCountFromServer for the To review and Reviewed counts too"). Reviewed = answers with any of
   * the tags in the window: needs the composite index tags (array-contains) + uploaded in
   * firestore.indexes.json. Until that index exists the query fails and the counts fall back to
   * the loaded answers. Filtered views load every matching answer, so their counts are already exact.
   */
  private reviewedCountQuery: Query | null = null
  serverReviewed: number | null = null
  statusFromServer = false
  private reviewedIndexWarned = false
  hasMore = false
  loadingMore = false
  totalCount: number | null = null

  /**
   * Live updates (operator: "i need the screen to be live updation, so even the filters is on").
   * Every load is a set of onSnapshot listeners; each change is merged INTO the existing row
   * object (rowCache), so the player, panel and notes holding that row see it too, and paging,
   * open groups and playing videos stay where they are. Batches grow the listener's limit.
   */
  private liveUnsubs: (() => void)[] = []
  private pagedUnsub: (() => void) | null = null
  private rowCache = new Map<string, any>()
  private liveLimit = LOAD_BATCH
  private loadSeq = 0
  private moreResolve: (() => void) | null = null
  private countTimer: any = null
  private rebuildTimer: any = null
  /** Answers that arrived or changed since the page loaded, highlighted for a few seconds. */
  freshIds = new Set<string>()
  live = false

  /**
   * Group numbers from getCountFromServer (operator: "use getCountFromServer for the group numbers…
   * the screen is live, so fetching so much data will cost more"). All time: combining a group's
   * field with the `uploaded` window needs a composite index (probe on production, 19 Dec), so
   * counts ignore the date window; one picked event / participant / template is still applied
   * (equality filters merge without an index). Only the groups on the current page are counted.
   */
  /**
   * Counts are kept per grouping + count filters, so switching grouping and back does not count
   * again. Past answers do not change (operator: "for previous the counts will not vary… for the
   * current day and future it will change"), so a live change recounts only the groups that the
   * changed answer was or is in, and a count is refreshed after COUNT_TTL_MS when shown again
   * (changes to answers outside the listener, e.g. someone tagging an old answer, are caught then).
   */
  private countCache = new Map<string, { groupBy: GroupBy, counts: Map<string, CountEntry> }>()
  private pendingRecount = new Set<string>()
  private groupCountTimer: any = null
  /** Answers loaded for the current filters and date window (before status and tags). */
  rows: any[] = []
  /** rows after status + tags */
  viewRows: any[] = []
  groups: AnswerGroup[] = []
  /** group key -> answers outside the date window, loaded when the group was opened */
  extraRows = new Map<string, any[]>()
  expanded = new Set<string>()
  groupLoading = new Set<string>()
  groupShown: { [key: string]: number } = {}
  stackPos: { [key: string]: number } = {}

  // counts for the status buttons
  toReviewCount = 0
  reviewedCount = 0
  oldestWaitDays = 0
  /** Answers Review one by one will walk through: the loaded ones still to review. */
  reviewQueueCount = 0

  // paging (over groups, stacks or answers depending on Group by)
  pageIndex = 0
  pageSize = 25

  /**
   * The one answer playing in the list (operator, 21 Dec: one video at a time; no replay when you
   * come back to a page). Only this row renders a <video>; every other row shows its play button.
   */
  inlinePlaying: string | null = null
  /** Phone: the extra filters (Stage / Video Ask, Template, Tags, Date, Group by, Sort, Export) are folded away. */
  moreOpen = false
  inlinePaused = false
  inlineProgress = 0
  /** The small player is fetching its video (operator, 22 Dec: show it, or a click looks dead). */
  inlineLoading = false
  /**
   * Play speed for every answer this visit: the big player and the small one share it, so a speed
   * picked once carries through the whole series (operator, 22 Dec).
   */
  playerSpeed = 1
  /** Which way a series row last moved (1 next, -1 previous), for the slide; cleared after it plays. */
  slideDir: Record<string, 1 | -1> = {}
  private onAnyPlay = (event: Event) => {
    // any video starting (row, question, panel, player) pauses every other one on the page
    const started = event.target
    document.querySelectorAll('video').forEach(v => { if (v !== started && !v.paused) v.pause() })
  }
  expandedQuestion: string | null = null
  expandedQuestionVideo: string | null = null

  /** Last answer reached in Review one by one, so Continue picks up there. */
  reviewPosition: string | null = null

  private reload$ = new Subject<void>()
  private destroy$ = new Subject<void>()
  private firestore = inject(Firestore)
  private dialog = inject(MatDialog)
  private route = inject(ActivatedRoute)
  private zone = inject(NgZone)

  constructor(
    public guard: AuthguardService,
    private formbuilder: FormBuilder
  ) {
    this.form = this.formbuilder.group({
      etype: [null],
      event: [[],],
      profileid: [[],],
      sequence: [[],],
      template: [[],],
      range: new FormGroup({
        start: new FormControl(),
        end: new FormControl()
      })
    })

    this.guard.getRoles().then(roles => {
      this.loggedInProfileid = roles['profile_ref'].id
    })

    try { this.reviewPosition = localStorage.getItem(REVIEW_POSITION_KEY) } catch { this.reviewPosition = null }

    // Filters apply as they are picked: no Search button (Step 1).
    this.form.valueChanges
      .pipe(debounceTime(300), takeUntil(this.destroy$))
      .subscribe(() => this.onFiltersChanged())
    this.reload$
      .pipe(debounceTime(50), takeUntil(this.destroy$))
      .subscribe(() => this.load())

    this.bootstrap()
  }

  ngOnInit() {
    document.addEventListener('play', this.onAnyPlay, true)
  }

  ngOnDestroy() {
    document.removeEventListener('play', this.onAnyPlay, true)
    this.stopLive()
    clearTimeout(this.countTimer)
    clearTimeout(this.rebuildTimer)
    clearTimeout(this.groupCountTimer)
    clearTimeout(this.failedTimer)
    this.retryWatch.forEach(unsubscribe => unsubscribe())
    this.retryWatch.clear()
    this.destroy$.next()
    this.destroy$.complete()
  }

  // ---------------------------------------------------------------- bootstrap

  private async bootstrap() {
    this.bootstrapping = true

    const tagQuery = query(
      collection(this.firestore, 'participant tags'),
      where('tagsfor', 'array-contains', 'video ask'),
      where('isActive', '==', true)
    )
    collectionData(tagQuery, { idField: 'docid' })
      .pipe(takeUntil(this.destroy$))
      .subscribe((tags: any[]) => this.videoAskTags = tags)

    const [profiles, newProfiles, events, queues, workshops, templates, deliverySequences] = await Promise.all([
      this.guard.getProfileMap(),
      this.guard.getProfileMapNewUser(),
      getDocs(collection(this.firestore, 'event collection')),
      getDocs(collection(this.firestore, 'queue generation')),
      getDocs(collection(this.firestore, 'workshopconfiguration')),
      getDocs(collection(this.firestore, 'arenavideoask')),
      getDocs(collection(this.firestore, 'productToDeliverySequence'))
    ])

    this.participantList = [...profiles.list, ...newProfiles.list]
    this.participantMap = { ...profiles.map, ...newProfiles.map }
    this.participantDoc = { ...profiles.docdata, ...newProfiles.docdata }
    this.filteredParticipantList = this.participantList

    this.eventLists['live'] = this.normalise(events, 'live', d => d['name'])
    this.eventLists['queue'] = this.normalise(queues, 'queue', d => d['queuename'])
    this.eventLists['workshop'] = this.normalise(workshops, 'workshop', d => d['detailpage']?.['title'])
    this.eventLists['queue'].forEach(q => {
      this.queueOrder.set(q.path, queueQuestionOrder(q.raw))
      this.seriesByOwner.set(q.path, queueSeriesOf(q.path, q.raw))
    })

    // Only products whose delivery sequence has a videoask step are offered.
    const productSnapshots = await Promise.all(
      this.chunk(this.videoAskProductIds(deliverySequences)).map(c =>
        getDocs(query(collection(this.firestore, 'products'), where(documentId(), 'in', c)))))
    this.eventLists['product'] = this.normalise({ docs: productSnapshots.flatMap(s => s.docs) }, 'product', d => d['product'])
    EVENT_KINDS.forEach(k => this.filteredEventLists[k.kind] = this.eventLists[k.kind])

    const productName = (id: string) => this.eventIndex['products/' + id]?.title ?? id
    this.sequenceList = deliverySequences.docs
      .flatMap(d => deliverySequencesOf(d.id, d.data(), productName))
      .sort((a, b) => a.label.localeCompare(b.label))
    this.sequenceList.forEach(s => s.questions.forEach(q =>
      this.sequencesByQuestion.set(q, [...(this.sequencesByQuestion.get(q) ?? []), s])))
    this.filteredSequenceList = this.sequenceList

    templates.docs.forEach(d => {
      this.templateMap[d.id] = d.data()['title']
      this.templateDoc[d.id] = d.data()
    })
    this.templateList = templates.docs
      .map(d => ({ docid: d.id, title: (d.data()['title'] || d.id) + (d.data()['archived'] === true ? ' (archived)' : '') }))
      .sort((a, b) => a.title.localeCompare(b.title))
    this.filteredTemplateList = this.templateList

    // DFU products: their Video Ask series from the delivery activities mapped to the product
    const mappingsByProduct = new Map<string, any[]>()
    deliverySequences.docs.forEach(d => {
      const productId = d.data()['product']?.id
      if (productId) mappingsByProduct.set(productId, [...(mappingsByProduct.get(productId) ?? []), d.data()])
    })
    mappingsByProduct.forEach((mappings, productId) =>
      this.seriesByOwner.set('products/' + productId, productSeriesOf('products/' + productId, mappings, id => this.templateMap[id])))
    this.seriesByOwner.forEach(list => list.forEach(x => this.seriesIndex.set(x.key, x)))

    // Arriving from the templates screen's answer count: that template, all time.
    const template = this.route.snapshot.queryParamMap.get('template')
    if (template) {
      this.form.get('template').setValue([template], { emitEvent: false })
      this.datePreset = 'all'
      this.dateTouched = true
    }

    this.bootstrapping = false
    this.load()
  }

  /**
   * Product ids whose productToDeliverySequence has at least one activity pointing at an
   * arenavideoask doc. The activity sits in maps inside nested arrays, which Firestore cannot
   * query, so the walk happens here.
   */
  private videoAskProductIds(snapshot: any): string[] {
    const ids = new Set<string>()
    snapshot.docs.forEach(d => {
      const data = d.data()
      const hasVideoAsk = (data['deliveryoptions'] ?? []).some(option =>
        (option['deliverysequence'] ?? []).some(step => step['activity']?.parent?.id === 'arenavideoask'))
      if (hasVideoAsk && data['product']) ids.add(data['product'].id)
    })
    return [...ids]
  }

  /** Flattens a snapshot into {docid,title,kind,path} and indexes it by path. */
  private normalise(snapshot: any, kind: string, titleOf: (data: any) => string) {
    const list = []
    snapshot.docs.forEach(d => {
      const data = d.data()
      const item = { docid: d.id, title: titleOf(data) || d.id, kind, path: d.ref.path, raw: data }
      this.eventIndex[item.path] = item
      list.push(item)
    })
    return list.sort((a, b) => a.title.localeCompare(b.title))
  }

  // -------------------------------------------------------------- filters

  private hasNonDateFilter(): boolean {
    const f = this.form.value
    return !!(f.event.length || f.profileid.length || f.template.length)
  }

  /**
   * Any filter loads more: while the person has not picked a date themselves, a filter switches
   * the window to All time (shown in the Date pill), and clearing every filter brings back the
   * default 30 days.
   */
  private onFiltersChanged() {
    this.refreshSeriesOptions()
    if (!this.dateTouched) this.datePreset = this.hasNonDateFilter() ? 'all' : DEFAULT_DATE_PRESET
    // answers linked to nothing cannot be queried on their own: they are found inside a date range
    if (this.form.value.etype === 'appaction' && this.datePreset === 'all') this.datePreset = '90d'
    if (this.datePreset === 'custom' && !this.customRangeSet()) return
    this.reload$.next()
  }

  /** Type changed: the second and third filters start empty. */
  onTypeChange() {
    this.form.patchValue({ event: [], sequence: [] })
  }

  clearType() {
    this.form.patchValue({ etype: null, event: [], sequence: [] })
  }

  /** Kind of the second filter's list for the picked type (none for App Action Pending). */
  typeKind(): string | null {
    const t: EventType | null = this.form.value.etype
    return t && t !== 'appaction' ? t : null
  }

  typeLabel(): string {
    return { live: 'Live event', queue: 'Queue', product: 'Product', workshop: 'Workshop' }[this.typeKind()] ?? ''
  }

  private refreshSeriesOptions() {
    const t = this.form.value.etype
    const owners = (this.form.value.event as string[])
      .filter(v => (t === 'queue' && v.startsWith('queue:')) || (t === 'product' && v.startsWith('product:')))
      .map(v => (v.startsWith('queue:') ? 'queue generation/' : 'products/') + v.split(':')[1])
    const many = owners.length > 1
    this.seriesOptions = owners.flatMap(path => (this.seriesByOwner.get(path) ?? []).map(x =>
      many ? { ...x, label: (this.eventIndex[path]?.title ?? '') + ' · ' + x.label } : x))
    const valid = new Set(this.seriesOptions.map(x => x.key))
    const picked: string[] = this.form.value.sequence ?? []
    if (picked.some(k => !valid.has(k))) this.form.get('sequence').setValue(picked.filter(k => valid.has(k)), { emitEvent: false })
  }

  seriesTitle = (key: string): string => this.seriesOptions.find(x => x.key === key)?.label ?? this.seriesIndex.get(key)?.label ?? key

  setDatePreset(preset: DatePreset) {
    this.datePreset = preset
    this.dateTouched = true
    if (preset !== 'custom') {
      this.form.get('range').setValue({ start: null, end: null }, { emitEvent: false })
      this.reload$.next()
    }
  }

  private customRangeSet(): boolean {
    const r = this.form.get('range').value
    return !!(r?.start && r?.end)
  }

  currentWindow() {
    const r = this.form.get('range').value
    return dateWindow(this.datePreset, new Date(), r?.start, r?.end)
  }

  dateLabel(): string {
    if (this.datePreset === 'custom') {
      const r = this.form.get('range').value
      if (r?.start && r?.end) return `${new Date(r.start).toLocaleDateString()} – ${new Date(r.end).toLocaleDateString()}`
    }
    return DATE_PRESETS.find(p => p.value === this.datePreset)?.label ?? ''
  }

  onTagsChange(tags: string[]) {
    this.selectedTags = tags || []
    this.pageIndex = 0
    this.rebuild()
  }

  setStatus(status: StatusFilter) {
    this.status = status
    this.pageIndex = 0
    this.rebuild()
  }

  setGroupBy(by: GroupBy) {
    this.stopInline()
    this.groupBy = by
    this.resetGroupCounts()
    if (by !== 'letter') this.selectedLetters = []
    this.pageIndex = 0
    this.expanded.clear()
    this.extraRows.clear()
    this.stackPos = {}
    this.rebuild()
  }

  onLettersChange(letters: string[]) {
    this.selectedLetters = letters || []
    this.pageIndex = 0
    this.rebuild()
  }

  setSort(newestFirst: boolean) {
    this.newestFirst = newestFirst
    // batched view: the order decides WHICH answers load first, so fetch again
    if (this.pagedBase) this.load()
    else this.rebuild()
  }

  onResetForm() {
    this.form.setValue({ etype: null, event: [], profileid: [], sequence: [], template: [], range: { start: null, end: null } }, { emitEvent: false })
    this.seriesOptions = []
    this.searchText = { profileid: '', template: '', event: '', sequence: '' }
    this.filteredParticipantList = this.participantList
    this.filteredTemplateList = this.templateList
    this.filteredSequenceList = this.sequenceList
    EVENT_KINDS.forEach(k => this.filteredEventLists[k.kind] = this.eventLists[k.kind])
    this.selectedTags = []
    this.selectedLetters = []
    this.failedOnly = false
    this.status = 'all'
    this.datePreset = DEFAULT_DATE_PRESET
    this.dateTouched = false
    this.load()
  }

  activeFilterCount(): number {
    const f = this.form.value
    return (f.etype ? 1 : 0) + f.event.length + f.profileid.length + f.sequence.length + f.template.length + this.selectedTags.length
      + this.selectedLetters.length
      + (this.datePreset !== DEFAULT_DATE_PRESET ? 1 : 0)
  }

  // -------------------------------------------------------------- data loading

  private selectedEvents(): { [kind: string]: string[] } {
    const out = { live: [], queue: [], workshop: [], product: [] }
    for (const value of this.form.value.event as string[]) {
      const [kind, id] = value.split(':')
      if (out[kind]) out[kind].push(id)
    }
    return out
  }

  /** arenavideoask ids asked by the picked delivery sequences. */
  /**
   * Loads the answers for the filters and the date window.
   *
   * Every query constrains exactly ONE field (no composite indexes, journal 2026-07-26): the
   * event kinds OR together by one query each, then whatever was not sent to the server is
   * applied in memory. With no filter the window itself is the query (uploaded >= start).
   */
  async load() {
    if (this.bootstrapping) return
    this.fetching = true
    const f = this.form.value
    const events = this.selectedEvents()
    const hasEvent = EVENT_KINDS.some(k => events[k.kind].length)
    const win = this.currentWindow()
    const col = collection(this.firestore, 'participantvideoask')
    const queries = []
    let axis = 'date'

    if (this.failedOnly) {
      // every failed conversion, all time (one field, no index); the other filters apply in memory
      axis = 'failed'
      queries.push(query(col, where('hlsstatus', '==', 'failed')))
    } else if (hasEvent) {
      axis = 'event'
      EVENT_KINDS.forEach(k => this.chunk(events[k.kind]).forEach(c =>
        queries.push(query(col, where(k.field, 'in', this.refs(c, k.collection))))))
    } else if (f.profileid.length) {
      axis = 'profileid'
      this.chunk(f.profileid).forEach(c => queries.push(query(col, where('profileid', 'in', c))))
    } else if (f.template.length) {
      axis = 'template'
      this.chunk(f.template).forEach(c => queries.push(query(col, where('videoaskid', 'in', c))))
    } else if (f.etype) {
      // a type alone: inside a date range, that range (whole, not in batches, then the type is
      // applied in memory); for All time, the type's own field
      const field = { live: 'arenaevent', queue: 'queueref', product: 'productref', workshop: 'workshopref' }[f.etype]
      if (win.start && win.end) queries.push(query(col, where('uploaded', '>=', win.start), where('uploaded', '<=', win.end)))
      else if (field) { axis = 'type'; queries.push(query(col, where(field, '!=', null))) }
    }

    this.startLive(queries, axis, win)
  }

  private stopLive() {
    this.liveUnsubs.forEach(u => u())
    this.liveUnsubs = []
    this.pagedUnsub?.()
    this.pagedUnsub = null
    this.live = false
  }

  /** Starts the listeners for the current filters: whole result sets, or the batched default view. */
  private startLive(queries: Query[], axis: string, win: { start: Date | null, end: Date | null }) {
    this.stopLive()
    const seq = ++this.loadSeq
    this.pagedBase = null
    this.reviewedCountQuery = null
    this.serverReviewed = null
    this.hasMore = false
    this.totalCount = null
    this.liveLimit = LOAD_BATCH
    this.extraRows.clear()
    this.inlinePlaying = null
    this.freshIds.clear()
    this.resetGroupCounts()
    this.pageIndex = 0
    this.refreshFailedCount()
    const col = collection(this.firestore, 'participantvideoask')

    if (!queries.length) {
      // default view: newest (or oldest) LOAD_BATCH answers in the window, more on paging
      const dir = this.newestFirst ? 'desc' : 'asc'
      this.pagedBase = win.start && win.end
        ? query(col, where('uploaded', '>=', win.start), where('uploaded', '<=', win.end), orderBy('uploaded', dir))
        : query(col, orderBy('uploaded', dir))
      const tagIds: string[] = this.videoAskTags.map(t => t['id']).slice(0, 30)
      this.reviewedCountQuery = !tagIds.length ? null : win.start && win.end
        ? query(col, where('tags', 'array-contains-any', tagIds), where('uploaded', '>=', win.start), where('uploaded', '<=', win.end))
        : query(col, where('tags', 'array-contains-any', tagIds))
      this.refreshCount(seq)
      this.listenPaged(seq)
      return
    }

    // filtered view: one listener per query, merged
    const results: any[][] = queries.map(() => null)
    queries.forEach((q, i) => {
      let first = true
      const unsub = onSnapshot(q, snap => this.zone.run(() => {
        if (seq !== this.loadSeq) return
        if (!first) this.markFresh(snap)
        first = false
        results[i] = snap.docs.map(d => this.upsert(d))
        if (results.some(r => r === null)) return
        const merged = new Map<string, any>()
        results.forEach(list => list.forEach(r => merged.set(r.docid, r)))
        this.assignSeries([...merged.values()])
        this.rows = [...merged.values()].filter(row => this.residual(row, axis, true))
        this.fetching = false
        this.live = true
        this.scheduleRebuild()
      }), error => this.zone.run(() => this.onLiveError(error, seq)))
      this.liveUnsubs.push(unsub)
    })
  }

  /** (Re)listens to the batched default view at the current limit. */
  private listenPaged(seq: number) {
    if (!this.pagedBase) return
    this.pagedUnsub?.()
    let first = true
    const limitNow = this.liveLimit
    this.pagedUnsub = onSnapshot(query(this.pagedBase, limit(limitNow)), snap => this.zone.run(() => {
      if (seq !== this.loadSeq) return
      // a bigger limit first answers from the local cache with only what is already loaded:
      // wait for the server before deciding there is nothing more
      if (snap.metadata.fromCache && limitNow > LOAD_BATCH && first) return
      if (!first) {
        this.markFresh(snap)
        if (snap.docChanges().length) this.refreshCount(seq, 1500)
      }
      const growing = first && limitNow > LOAD_BATCH
      first = false
      this.rows = snap.docs.map(d => this.upsert(d))
      this.assignSeries(this.rows)
      if (!snap.metadata.fromCache) {
        this.hasMore = snap.size === limitNow && (this.totalCount === null || this.totalCount > snap.size)
      }
      this.fetching = false
      this.live = true
      if (growing || this.moreResolve) {
        this.loadingMore = false
        this.moreResolve?.()
        this.moreResolve = null
      }
      this.scheduleRebuild()
    }), error => this.zone.run(() => this.onLiveError(error, seq)))
  }

  private onLiveError(error: any, seq: number) {
    if (seq !== this.loadSeq) return
    console.error('Video Ask live load failed', error)
    this.fetching = false
    this.loadingMore = false
    this.live = false
    this.moreResolve?.()
    this.moreResolve = null
    this.scheduleRebuild()
  }

  /** Server count of the default view, for the paginator; refreshed when answers arrive or go. */
  private refreshCount(seq: number, delay = 0) {
    clearTimeout(this.countTimer)
    this.countTimer = setTimeout(() => {
      if (!this.pagedBase) return
      const reviewed = this.reviewedCountQuery
        ? getCountFromServer(this.reviewedCountQuery).then(c => c.data().count).catch(error => {
            if (!this.reviewedIndexWarned) {
              this.reviewedIndexWarned = true
              console.warn('Video Ask: reviewed count needs the tags + uploaded index (firestore.indexes.json); using loaded answers', error)
            }
            return null
          })
        : Promise.resolve(null)
      Promise.all([getCountFromServer(this.pagedBase), reviewed]).then(([c, r]) => this.zone.run(() => {
        if (seq !== this.loadSeq) return
        this.totalCount = c.data().count
        this.serverReviewed = r
        this.hasMore = this.rows.length >= this.liveLimit && this.totalCount > this.rows.length
        this.scheduleRebuild()
      })).catch(() => {})
    }, delay)
  }


  /** Merges a snapshot document into the row object already on screen (or makes one). */
  private upsert(d: any): any {
    const data = d.data()
    const existing = this.rowCache.get(d.id)
    if (!existing) {
      const row = Object.assign({}, data, { docid: d.id })
      this.rowCache.set(d.id, row)
      return row
    }
    Object.keys(existing).forEach(k => { if (k !== 'docid' && !(k in data)) delete existing[k] })
    return Object.assign(existing, data, { docid: d.id })
  }

  /** Highlights answers that arrive or change after the first snapshot. */
  private markFresh(snap: any) {
    if (snap.docChanges().some(c => c.type !== 'removed')) this.refreshFailedCount(5000)
    // before upsert: rowCache still holds each answer as it was, so old and new groups are known
    snap.docChanges().forEach(c => this.touchCounts(this.rowCache.get(c.doc.id), c.type === 'removed' ? null : c.doc.data()))
    snap.docChanges().filter(c => c.type !== 'removed').forEach(c => {
      const id = c.doc.id
      this.freshIds.add(id)
      setTimeout(() => this.zone.run(() => this.freshIds.delete(id)), 6000)
    })
  }

  /** Several listeners can fire together: rebuild once, keeping the page the person is on. */
  private scheduleRebuild() {
    clearTimeout(this.rebuildTimer)
    this.rebuildTimer = setTimeout(() => this.zone.run(() => {
      const page = this.pageIndex
      this.rebuild()
      this.pageIndex = Math.min(page, Math.max(0, Math.ceil(this.pageLength() / this.pageSize) - 1))
    }), 60)
  }

  /** Next LOAD_BATCH answers of the default view: the live listener's limit grows. */
  loadMore(): Promise<void> {
    if (!this.pagedBase || !this.hasMore || this.loadingMore) return Promise.resolve()
    this.loadingMore = true
    this.liveLimit += LOAD_BATCH
    const done = new Promise<void>(resolve => this.moreResolve = resolve)
    this.listenPaged(this.loadSeq)
    return done
  }

  /** The paginator counts every answer in the window while only some are loaded (default view, no status or tag filter). */
  pagesByTotal(): boolean {
    return this.groupBy === 'none' && this.hasMore && this.totalCount !== null && this.status === 'all' && !this.selectedTags.length
      && !this.selectedLetters.length
  }

  /** Applies the filters that were NOT sent to the server. */
  private residual(row: any, axis: string, withDate: boolean): boolean {
    const f = this.form.value
    if (axis !== 'event' && f.event.length) {
      const events = this.selectedEvents()
      const hit = EVENT_KINDS.some(k => row[k.field] && events[k.kind].includes(row[k.field].id))
      if (!hit) return false
    }
    if (axis !== 'profileid' && f.profileid.length && !f.profileid.includes(row['profileid'])) return false
    if (axis !== 'template' && f.template.length && !f.template.includes(row['videoaskid'])) return false
    if (!matchesType(row, f.etype)) return false
    if (f.sequence.length && !this.matchesSeries(row)) return false
    if (withDate && axis !== 'date' && axis !== 'failed' && !inWindow(row, this.currentWindow())) return false
    return true
  }

  /** The picked queue stages / DFU Video Asks: the answer's question is in one, for its own queue or product. */
  private matchesSeries(row: any): boolean {
    const picked: string[] = this.form.value.sequence
    const x = this.rowSeries(row)
    return !!x && picked.includes(x.key)
  }

  /** The queue or product an answer's series would belong to. */
  private seriesOwner(row: any): string | null {
    if (row.queueref) return 'queue generation/' + row.queueref.id
    if (row.productref) return 'products/' + row.productref.id
    return null
  }

  /** The series (queue Video Ask stage, DFU Video Ask) this answer is part of. */
  rowSeries(row: any): SeriesInfo | null {
    const assigned = this.seriesAssign.get(row.docid)
    if (assigned) return assigned
    const owner = this.seriesOwner(row)
    if (!owner) return null
    return (this.seriesByOwner.get(owner) ?? []).find(x => x.questions.includes(row.videoaskid)) ?? null
  }

  /**
   * The same question can sit in two series of one product (CTD Pre and CTD Post ask the same
   * questions), so the question alone cannot say which series an answer is in. Per participant and
   * question, answers are taken in upload order: the first round goes to the earliest series in the
   * delivery order, and a round more than SERIES_GAP_DAYS after the previous answer moves to the
   * next one; retakes on the same days stay in the same series.
   */
  private assignSeries(rows: any[]) {
    this.seriesAssign.clear()
    const buckets = new Map<string, any[]>()
    for (const r of rows) {
      const owner = this.seriesOwner(r)
      if (!owner) continue
      const k = owner + '|' + r.profileid + '|' + r.videoaskid
      const list = buckets.get(k)
      if (list) list.push(r)
      else buckets.set(k, [r])
    }
    buckets.forEach((list, k) => {
      const owner = k.slice(0, k.indexOf('|'))
      const candidates = (this.seriesByOwner.get(owner) ?? []).filter(x => x.questions.includes(list[0].videoaskid))
      if (candidates.length < 2) return
      list.sort((a, b) => toMillis(a.uploaded) - toMillis(b.uploaded))
      let round = 0
      list.forEach((r, i) => {
        if (i > 0 && toMillis(r.uploaded) - toMillis(list[i - 1].uploaded) > SERIES_GAP_DAYS * 864e5) round++
        this.seriesAssign.set(r.docid, candidates[Math.min(round, candidates.length - 1)])
      })
    })
  }

  /** Status + tags over the loaded rows, then grouping and paging. No Firestore read. */
  rebuild() {
    const byTag = this.rows.filter(r => matchesTags(r, this.selectedTags))
    if (this.groupBy === 'letter') {
      const counts = new Map<string, number>()
      byTag.forEach(r => { const l = firstLetter(this.participantName(r.profileid)); counts.set(l, (counts.get(l) ?? 0) + 1) })
      this.letterOptions = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', '#']
        .map(l => ({ value: l, label: l === '#' ? 'Other (not A–Z)' : l, count: counts.get(l) ?? 0 }))
    }
    const tagged = this.selectedLetters.length
      ? byTag.filter(r => this.selectedLetters.includes(firstLetter(this.participantName(r.profileid))))
      : byTag
    const waiting = tagged.filter(r => !isReviewed(r))
    this.toReviewCount = waiting.length
    this.reviewedCount = tagged.length - waiting.length
    const oldest = waiting.reduce((min, r) => Math.min(min, toMillis(r.uploaded) || min), Number.MAX_SAFE_INTEGER)
    this.oldestWaitDays = waiting.length && oldest !== Number.MAX_SAFE_INTEGER ? daysWaiting(oldest, new Date()) : 0
    this.reviewQueueCount = this.rows.filter(r => matchesTags(r, this.selectedTags) && !isReviewed(r)).length
    // batched default view: the whole window's numbers from the server, not just the loaded batch
    this.statusFromServer = !!this.pagedBase && this.totalCount !== null && this.serverReviewed !== null
      && !this.selectedTags.length && !this.selectedLetters.length
    if (this.statusFromServer) {
      this.reviewedCount = this.serverReviewed
      this.toReviewCount = Math.max(0, this.totalCount - this.serverReviewed)
    }

    this.viewRows = tagged.filter(r => matchesStatus(r, this.status))
    const dir = this.newestFirst ? -1 : 1
    this.viewRows.sort((a, b) => dir * (toMillis(a.uploaded) - toMillis(b.uploaded)))
    this.groups = this.groupBy === 'none' ? [] : groupRows(this.viewRows, this.groupBy, this.groupContext, this.newestFirst)
    if (this.groups.length === 1 && this.groupBy !== 'participantEvent' && !this.expanded.has(this.groups[0].key)) {
      this.expanded.add(this.groups[0].key)
      this.loadGroupRest(this.groups[0])
    }
    if (this.pageIndex * this.pageSize >= this.pageLength()) this.pageIndex = 0
    this.countVisibleGroups()
  }

  trackDoc = (_: number, row: any) => row.docid
  trackGroup = (_: number, group: AnswerGroup) => group.key

  pageLength(): number {
    if (this.pagesByTotal()) return Math.max(this.viewRows.length, this.totalCount)
    return this.groupBy === 'none' ? this.viewRows.length : this.groups.length
  }

  pageGroups(): AnswerGroup[] {
    return this.groups.slice(this.pageIndex * this.pageSize, (this.pageIndex + 1) * this.pageSize)
  }

  pageAnswers(): any[] {
    return this.viewRows.slice(this.pageIndex * this.pageSize, (this.pageIndex + 1) * this.pageSize)
  }

  async onPage(event: PageEvent) {
    this.stopInline()
    const target = event.pageIndex
    this.pageIndex = target
    this.pageSize = event.pageSize
    // a page past what is loaded fetches the next batches it needs, then shows the page asked for
    while (this.groupBy === 'none' && this.hasMore && (target + 1) * this.pageSize > this.viewRows.length) {
      const before = this.rows.length
      await this.loadMore()
      this.rebuild()
      if (this.rows.length === before) break
    }
    this.pageIndex = Math.min(target, Math.max(0, Math.ceil(this.pageLength() / this.pageSize) - 1))
    this.countVisibleGroups()
  }

  // ------------------------------------------------------------------- groups

  readonly groupContext: GroupContext = {
    series: row => this.rowSeries(row),
    participantName: id => this.participantName(id),
    templateTitle: id => this.templateTitle(id),
    eventLabel: ref => this.eventLabel(ref),
    eventKind: ref => this.eventKind(ref),
    tagName: id => this.tagName(id),
    isNewUser: id => this.isNewUser(id),
    conversionLabel: row => this.conversion(row).label,
    deliverySequences: row => this.deliverySequences(row),
  }

  /** Sequences asking this answer's question, for its product when the answer has one. */
  deliverySequences(row: any): { key: string, label: string }[] {
    if (!row.productref) return []
    return (this.sequencesByQuestion.get(row.videoaskid) ?? []).filter(s => s.productId === row.productref.id)
  }

  /** Position of an answer's question in its event's list: queue stage list, else delivery sequence. */
  questionOrder = (row: any): number | null => {
    const series = this.rowSeries(row)
    if (series) return series.questions.indexOf(row.videoaskid)
    const ref = primaryEventRef(row)
    if (ref?.parent?.id === 'queue generation') {
      const i = (this.queueOrder.get(ref.path) ?? []).indexOf(row.videoaskid)
      if (i >= 0) return i
    }
    const seq = this.deliverySequences(row)[0] as DeliverySequenceInfo
    if (seq) {
      const i = this.sequencesByQuestion.get(row.videoaskid)?.find(s => s.key === seq.key)?.questions.indexOf(row.videoaskid) ?? -1
      if (i >= 0) return i
    }
    return null
  }

  /** Answers of a group: the window's plus any loaded from outside it, newest/oldest first. */
  groupAnswers(group: AnswerGroup): any[] {
    const extra = this.extraRows.get(group.key) ?? []
    if (!extra.length) return group.rows
    const seen = new Set(group.rows.map(r => r.docid))
    const all = [...group.rows, ...extra.filter(r => !seen.has(r.docid))]
    const dir = this.newestFirst ? -1 : 1
    return all.sort((a, b) => dir * (toMillis(a.uploaded) - toMillis(b.uploaded)))
  }

  shownAnswers(group: AnswerGroup): any[] {
    return this.groupAnswers(group).slice(0, this.groupShown[group.key] ?? GROUP_PAGE)
  }

  showMore(group: AnswerGroup) {
    this.groupShown[group.key] = (this.groupShown[group.key] ?? GROUP_PAGE) + GROUP_PAGE
  }

  isExpanded(group: AnswerGroup): boolean {
    return this.expanded.has(group.key)
  }

  toggleGroup(group: AnswerGroup) {
    if (this.expanded.has(group.key)) {
      this.expanded.delete(group.key)
      return
    }
    this.expanded.add(group.key)
    this.loadGroupRest(group)
  }

  expandAll() {
    this.pageGroups().forEach(g => { if (!this.expanded.has(g.key)) this.toggleGroup(g) })
  }

  collapseAll() {
    this.expanded.clear()
  }

  /** The window can cut a group: a grouping whose key is one answer field can fetch the rest. */
  private groupQuery(group: AnswerGroup) {
    const col = collection(this.firestore, 'participantvideoask')
    const [prefix, ...rest] = group.key.split(':')
    const value = rest.join(':')
    if (!value || value === 'none') return null
    if (this.groupBy === 'question' && prefix === 'q') return [query(col, where('videoaskid', '==', value))]
    if (this.groupBy === 'participant' && prefix === 'p') return [query(col, where('profileid', '==', value))]
    if (this.groupBy === 'participantEvent' && prefix === 'pe') return [query(col, where('profileid', '==', value.split('|')[0]))]
    if (this.groupBy === 'tag' && prefix === 'g') return [query(col, where('tags', 'array-contains', value))]
    if (this.groupBy === 'event' && prefix === 'e') {
      const kind = EVENT_KINDS.find(k => value.startsWith(k.collection + '/'))
      return kind ? [query(col, where(kind.field, '==', doc(this.firestore, value)))] : null
    }
    if (this.groupBy === 'deliverySequence' && prefix === 's') {
      const seq = this.sequenceList.find(s => s.key === value)
      return seq ? this.chunk(seq.questions).map(c => query(col, where('videoaskid', 'in', c))) : null
    }
    return null
  }

  canLoadOlder(group: AnswerGroup): boolean {
    return !!(this.currentWindow().start) && !!this.groupQuery(group)
  }

  /** Opening a group loads its answers from outside the date window too (Step 1 decision). */
  async loadGroupRest(group: AnswerGroup) {
    if (!this.currentWindow().start || this.extraRows.has(group.key) || this.groupLoading.has(group.key)) return
    const queries = this.groupQuery(group)
    if (!queries) return
    this.groupLoading.add(group.key)
    try {
      const snapshots = await Promise.all(queries.map(q => getDocs(q)))
      const extra = snapshots.flatMap(s => s.docs.map(d => this.upsert(d)))
        .filter(r => this.residual(r, 'none', false))
        .filter(r => matchesTags(r, this.selectedTags) && matchesStatus(r, this.status))
        .filter(r => groupsOf(r, this.groupBy, this.groupContext).some(g => g.key === group.key))
      this.extraRows.set(group.key, extra)
    } catch (error) {
      console.error('Video Ask group load failed', error)
    }
    this.groupLoading.delete(group.key)
  }

  olderCount(group: AnswerGroup): number {
    return this.groupAnswers(group).length - group.rows.length
  }

  // ------------------------------------------------------------- group counts (server)

  /**
   * Groupings whose numbers come from the server (the rest count the loaded answers). Not the
   * first letter: it would need every participant id through "in" lists, ~1,200 count queries
   * for one page (5,336 participants, 19 Dec), far more than loading the answers.
   */
  serverCounted(): boolean {
    return ['question', 'participant', 'participantEvent', 'event', 'deliverySequence', 'tag'].includes(this.groupBy)
  }

  /** The counts that belong to the current grouping and count filters. */
  get groupCounts(): Map<string, CountEntry> {
    const sig = this.countSignature()
    let entry = this.countCache.get(sig)
    if (!entry) {
      entry = { groupBy: this.groupBy, counts: new Map() }
      this.countCache.set(sig, entry)
    }
    return entry.counts
  }

  /** Grouping + the filters that narrow a count (one picked event / participant / template). */
  private countSignature(): string {
    const f = this.form.value
    const events = this.selectedEvents()
    const picked = EVENT_KINDS.flatMap(k => events[k.kind].map(id => k.kind + ':' + id))
    return [this.groupBy, picked.length === 1 ? picked[0] : '', f.profileid.length === 1 ? f.profileid[0] : '',
      f.template.length === 1 ? f.template[0] : ''].join('|')
  }

  private resetGroupCounts() {
    clearTimeout(this.groupCountTimer)
    this.groupCountTimer = null
    this.pendingRecount.clear()
  }

  /**
   * An answer changed (arrived, was tagged, went away): drop the counts of every group it was or
   * is in, in every cached grouping; the ones on screen are recounted shortly, in place.
   */
  touchCounts(before: any, after: any) {
    const visible = new Set(this.isGroupedView() && this.serverCounted() ? this.pageGroups().map(g => g.key) : [])
    const current = this.groupCounts
    for (const entry of this.countCache.values()) {
      const keys = new Set<string>()
      if (before) groupsOf(before, entry.groupBy, this.groupContext).forEach(g => keys.add(g.key))
      if (after) groupsOf(after, entry.groupBy, this.groupContext).forEach(g => keys.add(g.key))
      keys.forEach(k => {
        if (!entry.counts.has(k)) return
        if (entry.counts === current && visible.has(k)) this.pendingRecount.add(k)
        else entry.counts.delete(k)
      })
    }
    if (this.pendingRecount.size && !this.groupCountTimer) {
      this.groupCountTimer = setTimeout(() => this.zone.run(() => {
        this.groupCountTimer = null
        const keys = new Set(this.pendingRecount)
        this.pendingRecount.clear()
        if (this.isGroupedView() && this.serverCounted()) this.pageGroups().filter(g => keys.has(g.key)).forEach(g => this.countGroup(g))
      }), GROUP_RECOUNT_MS)
    }
  }

  /** Counts the groups on the current page that are not counted yet, or were counted too long ago. */
  private countVisibleGroups() {
    if (!this.isGroupedView() || !this.serverCounted()) return
    const now = Date.now()
    const counts = this.groupCounts
    this.pageGroups().filter(g => {
      const c = counts.get(g.key)
      return !c || c === 'error' || (typeof c === 'object' && now - c.at > COUNT_TTL_MS)
    }).forEach(g => this.countGroup(g))
  }

  /**
   * One group's plan: equality filters, plus an optional "in" list split into chunks
   * (30 values for the answer count; fewer for the reviewed count, which adds the 6 tags
   * as array-contains-any and Firestore allows 30 combinations in all).
   */
  private groupCountPlan(group: AnswerGroup): { eq: any[], inField?: string, inValues?: string[] } | null {
    const [prefix, ...rest] = group.key.split(':')
    const value = rest.join(':')
    if (!value || value === 'none') return null
    const eq: any[] = []
    let plan: { eq: any[], inField?: string, inValues?: string[] } | null = null
    const eventEq = (path: string) => {
      const kind = EVENT_KINDS.find(k => path.startsWith(k.collection + '/'))
      return kind ? where(kind.field, '==', doc(this.firestore, path)) : null
    }
    if (prefix === 'q') plan = { eq: [where('videoaskid', '==', value)] }
    else if (prefix === 'p') plan = { eq: [where('profileid', '==', value)] }
    else if (prefix === 'pe') {
      const cut = value.indexOf('|')
      const pid = value.slice(0, cut), part = value.slice(cut + 1)
      if (part.startsWith('s:')) {
        // a series row: counted from the loaded answers (a question can sit in two series, e.g.
        // CTD Pre and Post, which a server count cannot tell apart); with a product or queue
        // picked, every one of its answers is loaded
        plan = null
      } else {
        const ev = part.startsWith('e:') ? eventEq(part.slice(2)) : null
        plan = ev ? { eq: [where('profileid', '==', pid), ev] } : null
      }
    }
    else if (prefix === 'e') { const ev = eventEq(value); plan = ev ? { eq: [ev] } : null }
    else if (prefix === 'g') plan = { eq: [where('tags', 'array-contains', value)] }
    else if (prefix === 's') {
      const seq = this.sequenceList.find(x => x.key === value)
      plan = seq ? { eq, inField: 'videoaskid', inValues: seq.questions } : null
    }
    if (!plan) return null

    // one picked filter value narrows the count (equality filters merge without an index)
    const f = this.form.value
    const events = this.selectedEvents()
    const picked = EVENT_KINDS.flatMap(k => events[k.kind].map(id => ({ k, id })))
    if (picked.length === 1 && prefix !== 'e' && prefix !== 'pe') {
      plan.eq.push(where(picked[0].k.field, '==', doc(this.firestore, picked[0].k.collection, picked[0].id)))
    }
    if (f.profileid.length === 1 && !['p', 'pe'].includes(prefix)) plan.eq.push(where('profileid', '==', f.profileid[0]))
    if (f.template.length === 1 && !['q', 's'].includes(prefix)) plan.eq.push(where('videoaskid', '==', f.template[0]))
    return plan
  }

  private async countGroup(group: AnswerGroup) {
    const plan = this.groupCountPlan(group)
    if (!plan) return
    const counts = this.groupCounts
    if (!counts.has(group.key) || counts.get(group.key) === 'error') counts.set(group.key, 'loading')
    const col = collection(this.firestore, 'participantvideoask')
    const tagIds: string[] = this.videoAskTags.map(t => t['id']).slice(0, 30)
    const isTagGroup = group.key.startsWith('g:')
    const chunks = (values: string[], size: number) => {
      const out: string[][] = []
      for (let i = 0; i < values.length; i += size) out.push(values.slice(i, i + size))
      return out
    }
    const sum = async (extra: any[], size: number) => {
      const lists = plan.inField ? chunks(plan.inValues ?? [], size) : [null]
      if (plan.inField && !lists.length) return 0
      const counts = await Promise.all(lists.map(list => getCountFromServer(query(col, ...plan.eq,
        ...(list ? [where(plan.inField, 'in', list)] : []), ...extra))))
      return counts.reduce((n, c) => n + c.data().count, 0)
    }
    try {
      const answers = await sum([], IN_CHUNK)
      const reviewed = isTagGroup ? answers
        : tagIds.length ? await sum([where('tags', 'array-contains-any', tagIds)], Math.max(1, Math.floor(30 / tagIds.length))) : 0
      this.zone.run(() => counts.set(group.key, { answers, reviewed, at: Date.now() }))
    } catch (error) {
      console.error('Video Ask group count failed', group.key, error)
      this.zone.run(() => counts.set(group.key, 'error'))
    }
  }

  /** Grouped view (one header row per group, answers when opened). Participant + event rows are answers. */
  isGroupedView(): boolean {
    return this.groupBy !== 'none' && this.groupBy !== 'participantEvent'
  }

  /** Name of the first column in a grouped view, e.g. "Question" or "Participant's first letter". */
  groupHeading(): string {
    return GROUP_OPTIONS.find(g => g.value === this.groupBy)?.label ?? 'Group'
  }

  /** Numbers on a group's row: answers, how many wait for review, reviewed, newest upload. */
  groupStats(group: AnswerGroup): { answers: number, toReview: number, reviewed: number, latest: Date | null,
                                     source: 'server' | 'loading' | 'loaded',
                                     people: { id: string, name: string }[], morePeople: number } {
    const rows = this.groupAnswers(group)
    const latest = rows.reduce((max, r) => Math.max(max, toMillis(r.uploaded)), 0)
    const server = this.groupCounts.get(group.key)
    let answers = rows.length
    let toReview = rows.filter(r => !isReviewed(r)).length
    let source: 'server' | 'loading' | 'loaded' = 'loaded'
    if (server === 'loading') source = 'loading'
    else if (server && server !== 'error') {
      answers = server.answers
      toReview = Math.max(0, server.answers - server.reviewed)
      source = 'server'
    }
    // participants in the group, A to Z, first few by name (operator: group rows show the participant name)
    const ids = [...new Set(rows.map(r => r.profileid).filter(Boolean))]
    const all = ids.map(id => ({ id, name: this.participantName(id) })).sort((a, b) => a.name.localeCompare(b.name))
    return {
      answers, toReview, reviewed: answers - toReview, latest: latest ? new Date(latest) : null, source,
      people: all.slice(0, GROUP_PEOPLE_SHOWN), morePeople: Math.max(0, all.length - GROUP_PEOPLE_SHOWN)
    }
  }

  // ----------------------------------------------------- Participant + event rows

  stack(group: AnswerGroup) {
    return stackAnswers(this.groupAnswers(group), this.questionOrder)
  }

  stackIndex(group: AnswerGroup): number {
    const n = this.stack(group).length
    return Math.min(this.stackPos[group.key] ?? 0, Math.max(0, n - 1))
  }

  stepStack(group: AnswerGroup, delta: number) {
    const n = this.stack(group).length
    const before = this.stackIndex(group)
    this.stackPos[group.key] = Math.max(0, Math.min(n - 1, before + delta))
    if (this.stackPos[group.key] === before) return
    // question and answer slide in from the side you moved to; cleared so a later redraw does not replay it
    const dir = delta > 0 ? 1 : -1
    this.slideDir[group.key] = dir
    setTimeout(() => { if (this.slideDir[group.key] === dir) delete this.slideDir[group.key] }, 400)
  }

  stackItem(group: AnswerGroup) {
    return this.stack(group)[this.stackIndex(group)]
  }

  // ------------------------------------------------------------------- helpers

  private chunk(values: string[]) {
    const out = []
    for (let i = 0; i < values.length; i += IN_CHUNK) out.push(values.slice(i, i + IN_CHUNK))
    return out
  }

  private refs(docids: string[], collectionName: string): DocumentReference[] {
    return docids.map(id => doc(this.firestore, collectionName, id))
  }

  // --------------------------------------------------------------- row display

  eventRefs(row: any): DocumentReference[] {
    return rowEventRefs(row)
  }

  eventLabel(ref: DocumentReference): string {
    return this.eventIndex[ref.path] ? this.eventIndex[ref.path].title : ref.id
  }

  /** Kind comes from the collection the reference points at, never from which field held it. */
  eventKind(ref: DocumentReference): string {
    const collectionName = ref.parent?.id
    return KIND_LABEL[collectionName] ? KIND_LABEL[collectionName] : ref.path
  }

  isNewUser(profileid: string): boolean {
    return !!this.participantDoc[profileid]?.['workshoponly']
  }

  tagName(tagid: string): string {
    const tag = this.videoAskTags.find(t => t['id'] === tagid)
    return tag ? tag['name'] : tagid
  }

  templateTitle = (docid: string): string => this.templateMap[docid] || docid

  participantName = (profileid: string): string => this.participantMap[profileid] || profileid

  uploadedDate(row: any): Date | null {
    const t = toMillis(row?.uploaded)
    return t ? new Date(t) : null
  }

  isPlaying(docid: string): boolean {
    return this.inlinePlaying === docid
  }

  /** Phone layout (same breakpoint as the CSS): cards, folded filters, full-screen player. */
  isPhone(): boolean {
    return typeof window !== 'undefined' && window.matchMedia(PHONE_QUERY).matches
  }

  /** How many of the folded filters are set (shown on the More filters button). */
  advancedCount(): number {
    const f = this.form.value
    return f.sequence.length + f.template.length + this.selectedTags.length
      + (this.datePreset !== DEFAULT_DATE_PRESET ? 1 : 0) + (this.groupBy !== 'none' ? 1 : 0)
  }

  /**
   * Phone: tapping an answer card opens the full-screen player on it (series rows: on that series,
   * at the answer shown). Taps on the card's own buttons, tags, links and question do their own thing.
   */
  onCardTap(event: Event, row: any, group: AnswerGroup | null) {
    if (!this.isPhone()) return
    const target = event.target as HTMLElement
    if (target.closest('button, a, input, label, .tags, .acts, .step, .qthumb')) return
    this.expand(row, group)
  }

  /**
   * The big player, opened on this answer with the answers around it, so Next and auto-next move
   * on: a series row gives its series, otherwise the answers listed (operator, 22 Dec: the expand
   * button used to open the one answer alone, so Next stopped at once).
   */
  expand(row: any, group: AnswerGroup | null) {
    if (group) {
      const rows = this.stack(group).map(x => x.row)
      this.openWatch(rows, Math.max(0, rows.indexOf(row)))
    } else {
      const i = this.viewRows.indexOf(row)
      this.openWatch(i >= 0 ? this.viewRows : [row], Math.max(0, i))
    }
  }

  /** Videos are placeholders until clicked, so a page never opens N streams; one plays at a time. */
  playVideo(row: any, group: AnswerGroup | null = null) {
    if (this.isPhone()) { this.expand(row, group); return }
    this.inlinePlaying = row['docid']
    this.inlinePaused = false
    this.inlineProgress = 0
    this.inlineLoading = true
  }

  /** Ready to play: the spinner goes once it plays, or at once if the browser held autoplay back. */
  onInlineReady(video: HTMLVideoElement) {
    if (video.paused) this.inlineLoading = false
  }

  nextInlineSpeed(video: HTMLVideoElement) {
    const i = PLAYER_SPEEDS.indexOf(this.playerSpeed)
    this.playerSpeed = PLAYER_SPEEDS[(i + 1) % PLAYER_SPEEDS.length]
    video.playbackRate = this.playerSpeed
  }

  stopInline() {
    this.inlinePlaying = null
  }

  toggleInline(video: HTMLVideoElement) {
    if (video.paused) video.play().catch(() => {})
    else video.pause()
  }

  onInlineTime(video: HTMLVideoElement) {
    this.inlineProgress = video.duration ? video.currentTime / video.duration : 0
  }

  seekInline(event: MouseEvent, video: HTMLVideoElement) {
    const bar = event.currentTarget as HTMLElement
    const r = bar.getBoundingClientRect()
    if (video.duration) video.currentTime = Math.max(0, Math.min(1, (event.clientX - r.left) / r.width)) * video.duration
  }

  /** In a series row the next answer plays by itself; elsewhere the video just stops. */
  onInlineEnded(row: any, group: AnswerGroup | null) {
    if (group && this.stackIndex(group) < this.stack(group).length - 1) {
      this.stepStack(group, 1)
      const next = this.stackItem(group).row
      if (this.hlsUrl(next)) { this.playVideo(next); return }
    }
    this.inlinePaused = true
  }

  question(row: any): { type: string, url: string } | null {
    const template = this.templateDoc[row['videoaskid']]
    if (!template?.['questionurl']) return null
    return { type: template['questiontype'], url: template['questionurl'] }
  }

  @HostListener('document:keydown.escape')
  closeQuestion() {
    this.expandedQuestion = null
    this.expandedQuestionVideo = null
  }

  // ------------------------------------------------------- design helpers

  /** Status buttons: pressing the pressed one again shows every answer. */
  toggleStatus(status: StatusFilter) {
    this.setStatus(this.status === status ? 'all' : status)
  }

  /** What one group is called in the count line ("27 questions, 786 answers"). */
  groupNoun(): string {
    const nouns = {
      question: 'question', participantEvent: 'Video Ask', participant: 'participant', event: 'event',
      letter: 'letter', eventType: 'event type', deliverySequence: 'delivery sequence', tag: 'tag', date: 'day',
      userType: 'user type', conversion: 'conversion status'
    }
    return nouns[this.groupBy] ?? 'group'
  }

  /** Up to five dots that follow the question shown. */
  dots(group: AnswerGroup): number[] {
    const n = this.stack(group).length
    const at = this.stackIndex(group)
    const start = Math.max(0, Math.min(at - 2, n - 5))
    return Array.from({ length: Math.min(5, n) }, (_, i) => start + i)
  }

  // ---------------------------------------------------------- failed conversions

  /** All-time count of failed conversions (hlsstatus == 'failed': one field, no index). */
  refreshFailedCount(delay = 0) {
    clearTimeout(this.failedTimer)
    this.failedTimer = setTimeout(() => {
      getCountFromServer(query(collection(this.firestore, 'participantvideoask'), where('hlsstatus', '==', 'failed')))
        .then(c => this.zone.run(() => this.failedCount = c.data().count))
        .catch(error => console.error('Video Ask failed count', error))
    }, delay)
  }

  /** The card: show only failed conversions (each with Retry), or go back to the list. */
  toggleFailed() {
    this.failedOnly = !this.failedOnly
    if (this.failedOnly) this.status = 'all'
    this.load()
  }

  // ---------------------------------------------------------- conversion retry
  // Same as the old screen (operator, 21 Dec: "we need the retry button same as before").

  /** Retry stays visible (disabled) after a click until the Cloud Function finishes. */
  isRetryVisible(row: any): boolean {
    return this.conversion(row).showRetry || this.retryWatch.has(row['docid'])
  }

  isRetryDisabled(row: any): boolean {
    return this.conversion(row).busy || this.retryWatch.has(row['docid'])
  }

  /**
   * Writes ONLY hlsstatus: 'retry'. The transaction re-reads the record so a stale row, a second
   * click or another admin can never queue a retry on something already queued, running or done.
   * The videoAskHLS Cloud Function claims it (retry -> inprogress) and sets success / failed.
   */
  async requestRetry(row: any) {
    const docid = row['docid']
    if (!docid || this.isRetryDisabled(row)) return
    delete this.retryError[docid]
    const ref = doc(this.firestore, 'participantvideoask', docid)
    this.retryWatch.set(docid, () => {})
    try {
      const queued = await runTransaction(this.firestore, async tx => {
        const snap = await tx.get(ref)
        if (!snap.exists()) return false
        if (!this.conversion(snap.data()).showRetry) return false
        tx.update(ref, { hlsstatus: 'retry' })
        return true
      })
      if (!queued) {
        this.stopWatching(docid)
        this.retryError[docid] = 'Status changed — reload to see it'
        return
      }
      row['hlsstatus'] = 'retry'
      // Follow this one record until the function finishes, so the status updates in place
      // (also for an older answer that sits outside the page's live listener).
      const unsubscribe = onSnapshot(ref, snap => this.zone.run(() => {
        const d: any = snap.data() || {}
        Object.assign(row, {
          hlsstatus: d.hlsstatus ?? null, hlserror: d.hlserror ?? null,
          hls: d.hls ?? null, convertedtohls: d.convertedtohls === true,
        })
        if (d.hlsstatus === 'success' || d.hlsstatus === 'failed') { this.stopWatching(docid); this.refreshFailedCount(1000) }
      }), () => this.stopWatching(docid))
      this.retryWatch.set(docid, unsubscribe)
    } catch (e) {
      this.stopWatching(docid)
      this.retryError[docid] = 'Retry failed — check your access and try again'
      console.error('VideoAsk retry request failed', e)
    }
  }

  private stopWatching(docid: string) {
    const unsubscribe = this.retryWatch.get(docid)
    if (unsubscribe) unsubscribe()
    this.retryWatch.delete(docid)
  }

  // ------------------------------------------------------------ dropdown search

  onOptionSearch(control: string) {
    const text = (this.searchText[control] || '').trim().toLowerCase()
    if (control === 'profileid') {
      this.filteredParticipantList = this.participantList.filter(e => e.name != undefined && e.name.toLowerCase().includes(text))
    } else if (control === 'template') {
      this.filteredTemplateList = this.templateList.filter(e => e.title.toLowerCase().includes(text))
    } else if (control === 'sequence') {
      this.filteredSequenceList = this.sequenceList.filter(e => e.label.toLowerCase().includes(text))
    } else if (control === 'event') {
      EVENT_KINDS.forEach(k => this.filteredEventLists[k.kind] = this.eventLists[k.kind].filter(e => e.title.toLowerCase().includes(text)))
    }
  }

  onPanelClosed(control: string) {
    this.searchText[control] = ''
    this.onOptionSearch(control)
  }

  /**
   * Options actually rendered: capped so a long list cannot lock the panel, with the selected
   * options always rendered (MatSelect drops a selected value whose option is not in the DOM).
   */
  visibleOptions(filtered: any[], full: any[], control: string, idKey: string, prefix = '') {
    const selected: string[] = this.form.get(control).value || []
    const isSelected = (o: any) => selected.includes(prefix + o[idKey])
    if (selected.length === 0) return filtered.slice(0, MAX_OPTIONS)
    const chosen = full.filter(isSelected)
    const rest = filtered.filter(o => !isSelected(o))
    return [...chosen, ...rest.slice(0, MAX_OPTIONS)]
  }

  hiddenCount(filtered: any[], control: string, idKey: string, prefix = ''): number {
    const selected: string[] = this.form.get(control).value || []
    const rest = filtered.filter(o => !selected.includes(prefix + o[idKey]))
    return Math.max(0, rest.length - MAX_OPTIONS)
  }

  selectedCount(control: string): number {
    return (this.form.get(control).value || []).length
  }

  selectedLabel(control: string, lookup: (id: string) => string): string {
    const values: string[] = this.form.get(control).value || []
    if (values.length === 0) return ''
    if (values.length === 1) return lookup(values[0])
    return `${lookup(values[0])}  +${values.length - 1}`
  }

  eventTitle = (value: string): string => {
    const [kind, id] = value.split(':')
    return (this.eventLists[kind] ?? []).find(e => e.docid === id)?.title ?? id
  }

  sequenceTitle = (key: string): string => this.sequenceList.find(s => s.key === key)?.label ?? key

  clearControl(control: string) {
    this.form.get(control).setValue([])
  }

  // ------------------------------------------------------------------- export

  /** CSV of exactly what the filters show (one line per answer). */
  exportCsv() {
    const header = ['Participant', 'New user', 'Question', 'Event', 'Event type', 'Uploaded', 'Tags', 'Reviewed', 'Conversion', 'Video']
    const lines = this.viewRows.map(r => {
      const ref = primaryEventRef(r)
      const up = this.uploadedDate(r)
      return [
        this.participantName(r.profileid),
        this.isNewUser(r.profileid) ? 'Yes' : 'No',
        this.templateTitle(r.videoaskid),
        this.eventRefs(r).map(e => this.eventLabel(e)).join(' · '),
        ref ? this.eventKind(ref) : '',
        up ? up.toLocaleString() : '',
        (r.tags ?? []).map(t => this.tagName(t)).join('; '),
        isReviewed(r) ? 'Yes' : 'No',
        this.conversion(r).label,
        this.hlsUrl(r) ?? '',
      ]
    })
    const blob = new Blob(['\ufeff' + toCsv(header, lines)], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `video-ask-answers-${new Date().toLocaleDateString('en-CA')}.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  // ------------------------------------------------------------------- reviewing

  /** To review answers under the current filters, oldest first (Review one by one). */
  reviewQueue(): any[] {
    return this.rows
      .filter(r => matchesTags(r, this.selectedTags) && !isReviewed(r))
      .sort((a, b) => toMillis(a.uploaded) - toMillis(b.uploaded))
  }

  canContinue(): boolean {
    return !!this.reviewPosition && this.reviewQueue().some(r => r.docid === this.reviewPosition)
  }

  remainingFromPosition(): number {
    const queue = this.reviewQueue()
    const i = queue.findIndex(r => r.docid === this.reviewPosition)
    return i < 0 ? queue.length : queue.length - i
  }

  saveReviewPosition(docid: string | null) {
    this.reviewPosition = docid
    try {
      if (docid) localStorage.setItem(REVIEW_POSITION_KEY, docid)
      else localStorage.removeItem(REVIEW_POSITION_KEY)
    } catch { /* private mode: position kept for this visit only */ }
  }

  openReview(resume = false) {
    const queue = this.reviewQueue()
    if (!queue.length) return
    const start = resume ? Math.max(0, queue.findIndex(r => r.docid === this.reviewPosition)) : 0
    this.openPlayer(queue, start, 'review')
  }

  openWatch(rows?: any[], start = 0) {
    const list = rows ?? this.viewRows
    if (!list.length) return
    this.openPlayer(list, start, 'watch')
  }

  private openPlayer(rows: any[], index: number, mode: 'review' | 'watch') {
    this.stopInline()
    const phone = this.isPhone()
    this.dialog.open(VaReviewPlayerComponent, {
      data: { rows, index, mode, host: this },
      ...(phone
        ? { width: '100vw', maxWidth: '100vw', height: '100dvh', maxHeight: '100dvh', panelClass: ['va-player-panel', 'va-phone-panel'] }
        : { width: '1280px', maxWidth: '97vw', height: 'min(860px, 95vh)', panelClass: 'va-player-panel' }),
      autoFocus: false
    }).afterClosed().subscribe(() => this.rebuild())
  }

  /** Sizes for the notes and log dialogs: full screen on a phone. */
  private dialogSize(width: string) {
    return this.isPhone()
      ? { width: '100vw', maxWidth: '100vw', height: '100dvh', maxHeight: '100dvh', panelClass: 'va-phone-panel' }
      : { width, maxWidth: '96vw' }
  }

  openLog(row: any) {
    this.dialog.open(VaTagLogComponent, { data: { row, host: this }, ...this.dialogSize('640px'), autoFocus: false })
  }

  openNotes(row: any) {
    this.dialog.open(VaNotesComponent, { data: { row, host: this }, ...this.dialogSize('560px'), autoFocus: false })
  }

  openParticipant(profileid: string) {
    this.dialog.open(VaParticipantPanelComponent, {
      data: { profileid, host: this },
      position: { right: '0', top: '0' }, width: '560px', maxWidth: '100vw', height: '100vh',
      panelClass: 'va-side-panel', autoFocus: false
    }).afterClosed().subscribe(() => this.rebuild())
  }

  // -------------------------------------------------------------------- tagging

  /** Tags work exactly as before (several per answer, confirm, three writes); the log now names the answer. */
  async updateVideoAsk(row: any, tagId: string, skipConfirm = false) {
    const isRemoving = row.tags?.includes(tagId)
    // the phone player's one-tap Good to go (and its Undo) skips the pop-up (operator, 21 Dec)
    if (!skipConfirm) {
      const check = confirm(isRemoving ? 'Are you sure want to remove this tag?' : 'Are you sure want to add this tag?')
      if (!check) return false
    }

    try {
      await updateDoc(doc(this.firestore, 'participantvideoask', row.docid), {
        tags: isRemoving ? arrayRemove(tagId) : arrayUnion(tagId)
      })

      await updateDoc(doc(this.firestore, 'participant metadata', row.profileid), {
        profiletags: isRemoving ? arrayRemove(tagId) : arrayUnion(tagId)
      })

      const logId = doc(collection(this.firestore, 'participant tag logs')).id
      await setDoc(doc(this.firestore, 'participant tag logs', logId), {
        logid: logId,
        profileid: row.profileid,
        type: isRemoving ? 'removed' : 'added',
        tags: [tagId],
        updated: new Date(),
        updatedby: this.loggedInProfileid,
        source: 'videoask',
        videoaskdocid: row.docid,
        videoaskid: row.videoaskid ?? null
      })

      const current: string[] = row.tags || []
      const before = { ...row, tags: [...current] }
      row.tags = isRemoving ? current.filter(t => t !== tagId) : [...current, tagId]
      // an older answer opened in a group is outside the live listener: recount its groups here
      this.touchCounts(before, row)
      // the same answer object can sit in rows and in a group's older answers
      this.rows.filter(r => r.docid === row.docid && r !== row).forEach(r => r.tags = row.tags)
      this.rebuild()
      return true
    } catch (error) {
      console.log(error)
      return false
    }
  }
}
