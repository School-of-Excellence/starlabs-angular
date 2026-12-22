/**
 * Pure helpers for the Participant Video Ask page (plan specs/plans/2026-12-19-participant-videoask-usability.md).
 * No Angular, no Firestore: everything here takes plain rows and lookups so it can be unit tested.
 */

// ------------------------------------------------------------------ dates

export type DatePreset = 'today' | '7d' | '30d' | '90d' | 'all' | 'custom'

export const DATE_PRESETS: { value: DatePreset, label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: '90d', label: 'Last 90 days' },
  { value: 'all', label: 'All time' },
  { value: 'custom', label: 'Custom range' },
]

/** The page opens on this window (Step 1 decision: date window, no composite indexes). */
export const DEFAULT_DATE_PRESET: DatePreset = '30d'

export function startOfDay(value: any): Date {
  return new Date(new Date(value).setHours(0, 0, 0, 0))
}

export function endOfDay(value: any): Date {
  return new Date(new Date(value).setHours(23, 59, 59, 999))
}

/** [start, end] for a preset, in local time. 'all' -> both null. 'custom' uses the given dates. */
export function dateWindow(preset: DatePreset, now: Date, customStart?: any, customEnd?: any): { start: Date | null, end: Date | null } {
  const days = { today: 0, '7d': 6, '30d': 29, '90d': 89 }[preset]
  if (days !== undefined) {
    const start = startOfDay(now)
    start.setDate(start.getDate() - days)
    return { start, end: endOfDay(now) }
  }
  if (preset === 'custom' && customStart && customEnd) return { start: startOfDay(customStart), end: endOfDay(customEnd) }
  return { start: null, end: null }
}

export function toMillis(value: any): number {
  if (value == null) return 0
  if (typeof value.toMillis === 'function') return value.toMillis()
  if (typeof value.toDate === 'function') return value.toDate().getTime()
  const parsed = new Date(value).getTime()
  return isNaN(parsed) ? 0 : parsed
}

export function inWindow(row: any, win: { start: Date | null, end: Date | null }): boolean {
  if (!win.start || !win.end) return true
  const t = toMillis(row?.uploaded)
  return !!t && t >= win.start.getTime() && t <= win.end.getTime()
}

/** Whole days between an upload and now (0 for today). */
export function daysWaiting(uploaded: any, now: Date): number {
  const t = toMillis(uploaded)
  if (!t) return 0
  return Math.max(0, Math.floor((now.getTime() - t) / 86400000))
}

// ------------------------------------------------------------------ review status

/** Step 2 decision: an answer counts as reviewed once it carries at least one tag. */
export function isReviewed(row: any): boolean {
  return Array.isArray(row?.tags) && row.tags.length > 0
}

export type StatusFilter = 'all' | 'toreview' | 'reviewed'

export function matchesStatus(row: any, status: StatusFilter): boolean {
  if (status === 'toreview') return !isReviewed(row)
  if (status === 'reviewed') return isReviewed(row)
  return true
}

/** ANY: the row carries at least one of the picked tags. Empty pick = no constraint. */
export function matchesTags(row: any, tags: string[]): boolean {
  if (!tags?.length) return true
  const rowtags = Array.isArray(row?.tags) ? row.tags : []
  return tags.some(t => rowtags.includes(t))
}

// ------------------------------------------------------------------ grouping

export type GroupBy = 'question' | 'participantEvent' | 'participant' | 'letter' | 'event' | 'eventType'
  | 'deliverySequence' | 'tag' | 'date' | 'userType' | 'conversion' | 'none'

/** Operator, 19 Dec: the page opens ungrouped (one row per answer). */
export const DEFAULT_GROUP_BY: GroupBy = 'none'

export const GROUP_OPTIONS: { value: GroupBy, label: string }[] = [
  { value: 'none', label: 'No grouping' },
  { value: 'question', label: 'Question' },
  { value: 'participantEvent', label: 'Participant + series' },
  { value: 'participant', label: 'Participant' },
  { value: 'letter', label: "Participant's first letter" },
  { value: 'event', label: 'Event' },
  { value: 'eventType', label: 'Event type' },
  { value: 'deliverySequence', label: 'Delivery sequence' },
  { value: 'tag', label: 'Tag' },
  { value: 'date', label: 'Recording date' },
  { value: 'userType', label: 'New or existing user' },
  { value: 'conversion', label: 'Conversion status' },
]

/** Row fields that can hold an event reference, in display order. */
export const REF_FIELDS = ['arenaevent', 'queueref', 'workshopref', 'productref']

/** What the page needs to label and order rows. Filled by the component from its maps. */
export interface GroupContext {
  participantName: (profileid: string) => string
  templateTitle: (videoaskid: string) => string
  eventLabel: (ref: any) => string
  eventKind: (ref: any) => string
  tagName: (tagid: string) => string
  isNewUser: (profileid: string) => boolean
  conversionLabel: (row: any) => string
  /** Delivery sequences (key + label) that contain this answer's question, for its product if it has one. */
  deliverySequences: (row: any) => { key: string, label: string }[]
  /** The series (queue stage or DFU Video Ask) this answer belongs to, if any. */
  series: (row: any) => SeriesInfo | null
}

/**
 * Every event reference on a row, each once. The app writes a workshop answer with the same
 * workshopconfiguration reference in both workshopref and arenaevent, so duplicates are dropped by path.
 */
export function eventRefs(row: any): any[] {
  const seen = new Set<string>()
  return REF_FIELDS.filter(f => row?.[f]).map(f => row[f]).filter(ref => {
    const key = ref?.path ?? String(ref)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** First event reference on a row (the event an answer belongs to), or null. */
export function primaryEventRef(row: any): any {
  return eventRefs(row)[0] ?? null
}

function dayKey(row: any): string {
  const t = toMillis(row?.uploaded)
  if (!t) return 'none'
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/**
 * Every group a row belongs to under a grouping. Most groupings give one; Tag and
 * Delivery sequence can give several (an answer with two tags shows under both).
 */
export function groupsOf(row: any, by: GroupBy, ctx: GroupContext): { key: string, label: string }[] {
  switch (by) {
    case 'question':
      return [{ key: 'q:' + (row.videoaskid ?? ''), label: ctx.templateTitle(row.videoaskid) }]
    case 'participant':
      return [{ key: 'p:' + row.profileid, label: ctx.participantName(row.profileid) }]
    case 'letter': {
      const l = firstLetter(ctx.participantName(row.profileid))
      return [{ key: 'l:' + l, label: l === '#' ? 'Other (not A–Z)' : l }]
    }
    case 'participantEvent': {
      // one row per participant per series (a queue's Video Ask stage, a DFU product's Video Ask);
      // answers outside any series fall back to participant + event, as before
      const series = ctx.series(row)
      if (series) return [{ key: 'pe:' + row.profileid + '|s:' + series.key, label: ctx.participantName(row.profileid) + ' · ' + series.label }]
      const ref = primaryEventRef(row)
      // no event on the answer -> participant + recording date (Step 1 decision)
      const part = ref ? 'e:' + ref.path : 'd:' + (row.created ?? dayKey(row))
      const label = ref ? ctx.eventLabel(ref) : 'No event · ' + (row.created ?? dayKey(row))
      return [{ key: 'pe:' + row.profileid + '|' + part, label: ctx.participantName(row.profileid) + ' · ' + label }]
    }
    case 'event': {
      const ref = primaryEventRef(row)
      return ref ? [{ key: 'e:' + ref.path, label: ctx.eventLabel(ref) + ' (' + ctx.eventKind(ref) + ')' }]
                 : [{ key: 'e:none', label: 'No event' }]
    }
    case 'eventType': {
      const ref = primaryEventRef(row)
      const kind = ref ? ctx.eventKind(ref) : 'No event'
      return [{ key: 't:' + kind, label: kind }]
    }
    case 'deliverySequence': {
      const seqs = ctx.deliverySequences(row)
      return seqs.length ? seqs.map(s => ({ key: 's:' + s.key, label: s.label })) : [{ key: 's:none', label: 'No delivery sequence' }]
    }
    case 'tag': {
      const tags: string[] = Array.isArray(row.tags) ? row.tags : []
      return tags.length ? tags.map(t => ({ key: 'g:' + t, label: ctx.tagName(t) })) : [{ key: 'g:none', label: 'No tag yet' }]
    }
    case 'date': {
      const k = dayKey(row)
      return [{ key: 'd:' + k, label: k === 'none' ? 'No upload date' : k }]
    }
    case 'userType':
      return ctx.isNewUser(row.profileid) ? [{ key: 'u:new', label: 'New users' }] : [{ key: 'u:existing', label: 'Existing users' }]
    case 'conversion':
      return [{ key: 'c:' + ctx.conversionLabel(row), label: ctx.conversionLabel(row) }]
    default:
      return [{ key: 'all', label: 'All answers' }]
  }
}

export interface AnswerGroup {
  key: string
  label: string
  rows: any[]
  /** newest (or oldest, by sort) upload in the group, used to order groups */
  edge: number
}

/** Groups rows; rows inside a group and the groups themselves follow `newestFirst`. */
export function groupRows(rows: any[], by: GroupBy, ctx: GroupContext, newestFirst: boolean): AnswerGroup[] {
  const map = new Map<string, AnswerGroup>()
  for (const row of rows) {
    for (const g of groupsOf(row, by, ctx)) {
      let group = map.get(g.key)
      if (!group) {
        group = { key: g.key, label: g.label, rows: [], edge: newestFirst ? 0 : Number.MAX_SAFE_INTEGER }
        map.set(g.key, group)
      }
      group.rows.push(row)
      const t = toMillis(row.uploaded)
      group.edge = newestFirst ? Math.max(group.edge, t) : Math.min(group.edge, t || group.edge)
    }
  }
  const dir = newestFirst ? -1 : 1
  const groups = [...map.values()]
  groups.forEach(g => g.rows.sort((a, b) => dir * (toMillis(a.uploaded) - toMillis(b.uploaded))))
  // letters read A to Z ("Other" last); every other grouping follows the newest/oldest upload
  if (by === 'letter') return groups.sort((a, b) => letterRank(a.key) - letterRank(b.key))
  return groups.sort((a, b) => dir * (a.edge - b.edge) || a.label.localeCompare(b.label))
}

/** First letter of a name, A–Z, or '#' for anything else (digits, other scripts, empty). */
export function firstLetter(name: string): string {
  const c = (name ?? '').trim().charAt(0).toUpperCase()
  return c >= 'A' && c <= 'Z' ? c : '#'
}

function letterRank(key: string): number {
  const l = key.slice(2)
  return l === '#' ? 99 : l.charCodeAt(0)
}

/**
 * One participant's answers for one event, as steps: question order first, then upload time.
 * Every answer is its own step. The same question answered on two days (e.g. a daily Video Ask
 * filled on 18 and 19 Dec) shows both; nothing is treated as a duplicate (operator, 19 Dec).
 */
export function stackAnswers(rows: any[], orderOf: (row: any) => number | null): { row: any }[] {
  return [...rows].sort((a, b) => {
    const oa = orderOf(a), ob = orderOf(b)
    if (oa != null && ob != null && oa !== ob) return oa - ob
    if (oa != null && ob == null) return -1
    if (oa == null && ob != null) return 1
    return toMillis(a.uploaded) - toMillis(b.uploaded)
  }).map(row => ({ row }))
}

// ------------------------------------------------------------------ question order sources

/** Last path segment of a reference, path string or id. */
export function refId(value: any): string | null {
  if (!value) return null
  if (typeof value === 'string') return value.split('/').filter(Boolean).pop() ?? null
  return value.id ?? null
}

/**
 * Ordered arenavideoask ids a queue asks, from queue generation.stageproperty[stage].actionresource
 * (actiontype 'videoask'), in stage order then list order.
 */
export function queueQuestionOrder(queueDoc: any): string[] {
  const out: string[] = []
  const stages: string[] = Array.isArray(queueDoc?.stages) ? queueDoc.stages : Object.keys(queueDoc?.stageproperty ?? {})
  for (const stage of stages) {
    const prop = queueDoc?.stageproperty?.[stage]
    if (!prop || prop.actiontype !== 'videoask') continue
    const res = Array.isArray(prop.actionresource) ? prop.actionresource : [prop.actionresource]
    res.map(refId).filter(Boolean).forEach(id => { if (!out.includes(id)) out.push(id) })
  }
  return out
}

export interface DeliverySequenceInfo {
  key: string
  label: string
  productId: string | null
  /** arenavideoask ids in step order */
  questions: string[]
}

/** Delivery sequences (one per delivery option) that have at least one Video Ask step. */
export function deliverySequencesOf(mappingId: string, mapping: any, productName: (id: string) => string): DeliverySequenceInfo[] {
  const productId = refId(mapping?.product)
  const out: DeliverySequenceInfo[] = []
  ;(mapping?.deliveryoptions ?? []).forEach((option: any, i: number) => {
    const questions = (option?.deliverysequence ?? [])
      .map((step: any) => step?.activity)
      .filter((a: any) => a && (typeof a === 'string' ? a.includes('arenavideoask/') : a?.parent?.id === 'arenavideoask'))
      .map(refId)
      .filter(Boolean)
    if (!questions.length) return
    const name = productId ? productName(productId) : 'No product'
    out.push({
      key: mappingId + '#' + i,
      label: name + (option?.deliverytype ? ' · ' + option.deliverytype : ''),
      productId,
      questions,
    })
  })
  return out
}

// ------------------------------------------------------------------ export

export function csvCell(value: any): string {
  const s = value == null ? '' : String(value)
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
}

export function toCsv(header: string[], rows: any[][]): string {
  return [header, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n')
}

// ------------------------------------------------------------------ type + series (round 2)

/** First filter: what the answer belongs to (operator, 21 Dec). */
export type EventType = 'live' | 'queue' | 'product' | 'workshop' | 'appaction'

export const EVENT_TYPES: { value: EventType, label: string }[] = [
  { value: 'live', label: 'Live Event' },
  { value: 'queue', label: 'Queue Event' },
  { value: 'product', label: 'DFU Product' },
  { value: 'workshop', label: 'Workshop' },
  { value: 'appaction', label: 'App Action Pending' },
]

/**
 * Which type an answer is. The app writes a workshop answer's reference in both workshopref and
 * arenaevent, so a live event is an arenaevent pointing at `event collection`. App Action Pending
 * answers are linked to nothing: no event, queue, workshop or product.
 */
export function matchesType(row: any, type: EventType | null): boolean {
  if (!type) return true
  if (type === 'live') return !!row.arenaevent && refCollection(row.arenaevent) === 'event collection'
  if (type === 'queue') return !!row.queueref
  if (type === 'product') return !!row.productref
  if (type === 'workshop') return !!row.workshopref || refCollection(row.arenaevent) === 'workshopconfiguration'
  return !row.arenaevent && !row.queueref && !row.workshopref && !row.productref
}

function refCollection(ref: any): string | null {
  if (!ref) return null
  if (typeof ref === 'string') return ref.split('/').filter(Boolean).slice(-2, -1)[0] ?? null
  return ref.parent?.id ?? null
}

/** A run of Video Ask questions shown together: a queue's Video Ask stage, or a DFU product's Video Ask. */
export interface SeriesInfo {
  key: string
  label: string
  /** Path of the queue or product it belongs to. */
  ownerPath: string
  /** arenavideoask ids, in the order the queue / delivery sequence asks them */
  questions: string[]
}

/** "CTD Pre video ask - 01" → "CTD Pre video ask": a series name from a step label or a question title. */
export function seriesName(text: string): string {
  return (text ?? '').replace(/[\s\-–—_:#.]*\(?\d+\)?\s*$/, '').trim()
}

/** One series per Video Ask stage of a queue (stageproperty[stage].actiontype === 'videoask'). */
export function queueSeriesOf(queuePath: string, queueDoc: any): SeriesInfo[] {
  const out: SeriesInfo[] = []
  const stages: string[] = Array.isArray(queueDoc?.stages) ? queueDoc.stages : Object.keys(queueDoc?.stageproperty ?? {})
  for (const stage of stages) {
    const prop = queueDoc?.stageproperty?.[stage]
    if (!prop || prop.actiontype !== 'videoask') continue
    const res = Array.isArray(prop.actionresource) ? prop.actionresource : [prop.actionresource]
    const questions = res.map(refId).filter(Boolean)
    if (!questions.length) continue
    const label = String(prop.stagename ?? prop.name ?? prop.title ?? stage)
    out.push({ key: queuePath + '~' + stage, label, ownerPath: queuePath, questions })
  }
  return out
}

/**
 * A DFU product's series, from its delivery activities (productToDeliverySequence, every delivery
 * option). A series is a run of Video Ask steps with no other activity between them (CTD: steps 4–6
 * are the Pre questions, 9–12 the Post ones). It is named from its questions' titles without their
 * number ("CTD Pre video ask - 01…03" → CTD Pre video ask) because step labels are not reliable
 * (production, 21 Dec: CTD's 1st Cycle labels its Pre steps "CTD Post Video Ask"); the step label is
 * used for the name's casing when it agrees, or when the titles do not share a name. Runs with the
 * same name across delivery options are one series; questions keep the step order.
 */
export function productSeriesOf(productPath: string, mappings: any[], titleOf: (id: string) => string): SeriesInfo[] {
  const byName = new Map<string, SeriesInfo>()
  const addRun = (run: { id: string, label: string }[]) => {
    if (!run.length) return
    const titles = run.map(r => seriesName(titleOf(r.id) || '')).filter(Boolean)
    const sameTitle = titles.length === run.length && titles.every(t => t.toLowerCase() === titles[0].toLowerCase())
    const labels = run.map(r => seriesName(r.label || '')).filter(Boolean)
    let name = sameTitle ? titles[0] : (labels[0] || titles[0] || 'Video Ask')
    const label = labels.find(l => l.toLowerCase() === name.toLowerCase())
    if (label) name = label
    let series = byName.get(name.toLowerCase())
    if (!series) {
      series = { key: productPath + '~' + name, label: name, ownerPath: productPath, questions: [] }
      byName.set(name.toLowerCase(), series)
    }
    // a later run with a matching label gives the name its label's casing ("CTD Pre Video Ask")
    if (label && series.label !== label && series.label.toLowerCase() === label.toLowerCase()) series.label = label
    run.forEach(r => { if (!series.questions.includes(r.id)) series.questions.push(r.id) })
  }
  for (const mapping of mappings) {
    for (const option of mapping?.deliveryoptions ?? []) {
      let run: { id: string, label: string }[] = []
      for (const step of option?.deliverysequence ?? []) {
        const a = step?.activity
        const isVideoAsk = a && (typeof a === 'string' ? a.includes('arenavideoask/') : a?.parent?.id === 'arenavideoask')
        const id = isVideoAsk ? refId(a) : null
        if (id) run.push({ id, label: step?.label ?? '' })
        else { addRun(run); run = [] }
      }
      addRun(run)
    }
  }
  return [...byName.values()]
}
