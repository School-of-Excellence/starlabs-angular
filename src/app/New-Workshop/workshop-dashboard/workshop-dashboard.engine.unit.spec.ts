// workshop-dashboard.engine.unit.spec.ts — unit tests for the Workshop Dashboard rules.
//
// WHY THESE TESTS EXIST: this engine decides what a facilitator sees about every participant in a
// workshop — how far through they are, which challenge they are stuck on, whether they are allowed to
// see a challenge at all, and which of the clickable status counts they land in. All of it lived as
// methods on TWO ~3,000-line components (workshop-dashboard and workshop-dashboardv2) that inject a
// Firestore, an HttpClient, a MatDialog and four live snapshots, so nothing could reach the rules: not
// a unit test, and not e2e, which could only assert a rendered chip. An e2e case could see
// "In Progress" — it could not see that the card and the statistics table use two DIFFERENT
// definitions of in-progress on the same data (DEFECT 3 below).
//
// WHY ONE SPEC FOR TWO COMPONENTS: every rule here was byte-identical in both. v2 is a fork that
// changed the shell and the queries, not the maths. One engine, one spec, one place a product
// decision changes — the alternative would have re-created the duplication this work exists to
// remove.
//
// WHAT THE TESTS PROTECT: the progress arithmetic and the "current challenge" cursor, the unlock
// chain (including the zoom-call special case, which is facilitator-controlled and not
// per-participant), the status vocabulary, the category access rules that decide whose progress is
// measured against what, the evergreen day buckets, and the table filters.
//
// ELEVEN behaviours here are WRONG and are pinned as-is with `DEFECT (pinned)` titles, because this
// was a refactor and fixing them was explicitly out of scope. Each carries a comment saying what it
// costs a real facilitator.
//
// NOT COVERED HERE: Firestore reads/writes, dialogs, the MatTableDataSource, file downloads and
// message sending — those stay with the workshop e2e suite.
import {
  CHALLENGE_STATUSES,
  CategoryContext,
  DAY_MS,
  ParticipantChallenge,
  ParticipantProgress,
  SUB_CHALLENGE_STATUSES,
  TABLE_CAT_PREFIX,
  accessBasedProgress,
  areChallengesEqual,
  averageProgress,
  bucketByProgress,
  calculateParticipantProgress,
  canReviewAssignment,
  challengeCategoryNames,
  challengeDisplayStatus,
  challengeStatusBuckets,
  completionRatePct,
  createCsvContent,
  evergreenDayDistribution,
  evergreenWorkshopDays,
  fallbackCurrent,
  filterTableParticipants,
  filteredProgressListForChallenge,
  formatDate, formatDateTime,
  groupProgressStat,
  hasAccessToChallenge,
  headlineMetrics,
  isChallengeVisibleForCategory,
  isPreviousChallengeCompleted,
  isReadyForChallenge,
  isReadyForSubChallenge,
  moveButtonText,
  completedSubChallengeFrom,
  personMenuNoDataNote,
  panelEntryFill,
  missingProfileIds, newUserDocsById,
  segmentTagList, personTagIds, tagTogglePlan, applyTagToggle,
  isTransientReadError, retryRead, ReadTimeoutError,
  moveButtonTooltip,
  neverStartedIds,
  normalizeSubChallengeStatus,
  oldResultTooltip,
  overallProgressLabel,
  participantChallengeStatus,
  participantTypeClass,
  participantTypeLabel,
  previousNonZoomIndex,
  shouldSetAsCurrent,
  shouldSetZoomCallAsCurrent,
  toMillis,
  filterParticipantsByName, filterParticipantsByText,
  daysRemaining,
  daysRemainingLabel,
  zoomRecordingWatchers,
} from './workshop-dashboard.engine';

// ---------------------------------------------------------------------------------------------
// Builders — a challenge with N sub-challenges, and the workshop-side twin of the same shape.
// ---------------------------------------------------------------------------------------------

/** A participant-side challenge with the given sub-challenge statuses (undefined = untouched). */
const ch = (statuses: (string | undefined)[], status?: string): ParticipantChallenge => ({
  type: 'challenge', status,
  challenges: statuses.map((s, i) => ({ name: 'sub' + i, type: 'assignment', status: s })),
});

/** A participant-side zoom call. Its state lives on the WORKSHOP doc, not here. */
const zoom = (): ParticipantChallenge => ({ type: 'zoomcall' });

/** A workshop-side challenge definition. */
const wch = (over: any = {}) => ({ type: 'challenge', challenges: [{ name: 'sub0' }], ...over });

/** The default context: a plain (non-category) workshop where everyone sees everything. */
const plainCtx = (over: Partial<CategoryContext> = {}): CategoryContext => ({
  categoryBased: false,
  facilitatorProfiles: [],
  workshopChallenges: [],
  isCohort: () => false,
  categoryOf: () => undefined,
  ...over,
});

/** A category-based workshop context. */
const catCtx = (over: Partial<CategoryContext> = {}): CategoryContext =>
  plainCtx({ categoryBased: true, ...over });

const progress = (over: Partial<ParticipantProgress> = {}): ParticipantProgress => ({
  profileid: 'p1', challenges: [], currentChallengeIndex: 0, currentSubChallengeIndex: 0,
  completedChallenges: 0, totalChallenges: 0, progressPercentage: 0, ...over,
});

describe('workshop-dashboard.engine', () => {

  // ===============================================================================================
  // WSU-01 — the status vocabulary
  // ===============================================================================================
  describe('WSU-01 sub-challenge status vocabulary', () => {
    it('passes through the four terminal statuses unchanged', () => {
      expect(normalizeSubChallengeStatus('completed')).toBe('completed');
      expect(normalizeSubChallengeStatus('inreview')).toBe('inreview');
      expect(normalizeSubChallengeStatus('rework')).toBe('rework');
      expect(normalizeSubChallengeStatus('readyformobile')).toBe('readyformobile');
    });

    it('folds the two "started" statuses into inprogress', () => {
      // 'ready' and 'ongoing' are what the mobile app writes; the dashboard shows one column.
      expect(normalizeSubChallengeStatus('ready')).toBe('inprogress');
      expect(normalizeSubChallengeStatus('ongoing')).toBe('inprogress');
    });

    it('is case-insensitive about what the app wrote', () => {
      expect(normalizeSubChallengeStatus('COMPLETED')).toBe('completed');
      expect(normalizeSubChallengeStatus('Ongoing')).toBe('inprogress');
    });

    it('treats a missing status as not started', () => {
      expect(normalizeSubChallengeStatus(undefined)).toBe('notstarted');
      expect(normalizeSubChallengeStatus('')).toBe('notstarted');
    });

    it('DEFECT (pinned): an UNKNOWN status silently reports as "not started"', () => {
      // The mobile app owns these strings. The day it ships a new one — 'submitted', say — every
      // participant using it drops into the Not Started column, and the facilitator chases people
      // who have already done the work. There is no warning anywhere.
      expect(normalizeSubChallengeStatus('submitted')).toBe('notstarted');
      expect(normalizeSubChallengeStatus('awaiting-review')).toBe('notstarted');
    });

    it('exposes the two bucket vocabularies the counts are built from', () => {
      expect(CHALLENGE_STATUSES).toEqual(['completed', 'inprogress', 'notstarted', 'notstartedcurrent']);
      expect(SUB_CHALLENGE_STATUSES).toEqual(
        ['completed', 'inprogress', 'inreview', 'rework', 'readyformobile', 'notstarted', 'notstartedcurrent']
      );
    });
  });

  // ===============================================================================================
  // WSU-02 — a whole challenge's status
  // ===============================================================================================
  describe('WSU-02 challenge status', () => {
    it('is completed when the participant\'s challenge says so', () => {
      expect(participantChallengeStatus(ch([], 'completed'), wch())).toBe('completed');
    });

    it('is notstarted when the participant has no such challenge at all', () => {
      expect(participantChallengeStatus(undefined, wch())).toBe('notstarted');
    });

    it('reads a zoom call off the WORKSHOP doc, ignoring the participant entirely', () => {
      // A zoom call has no per-participant state: when the facilitator marks the call done, every
      // participant flips at once. That is deliberate, and worth stating.
      expect(participantChallengeStatus(zoom(), { status: 'completed' })).toBe('completed');
      expect(participantChallengeStatus(zoom(), { status: 'ongoing' })).toBe('notstarted');
      expect(participantChallengeStatus(zoom(), undefined)).toBe('notstarted');
    });

    it('is inprogress when a sub-challenge has been started', () => {
      expect(participantChallengeStatus(ch(['ongoing']), wch())).toBe('inprogress');
    });

    it('is notstarted when no sub-challenge has any status', () => {
      expect(participantChallengeStatus(ch([undefined, undefined]), wch())).toBe('notstarted');
    });

    it('DEFECT (pinned): a literal "notstarted" sub-status counts as IN PROGRESS', () => {
      // The test is `.some(sc => sc.status)` — any truthy string, and 'notstarted' is truthy. The
      // card beside it (challengeDisplayStatus) excludes 'notstarted' explicitly, so the SAME
      // participant is "In Progress" in the statistics table and "Not Started" on the card. Whichever
      // number a facilitator quotes in a stand-up, the other one contradicts it.
      const c = ch(['notstarted']);
      expect(participantChallengeStatus(c, wch())).toBe('inprogress');
      expect(challengeDisplayStatus(c, wch())).toBe('notstarted');
    });

    it('agrees with the card everywhere else', () => {
      expect(challengeDisplayStatus(ch([], 'completed'), wch())).toBe('completed');
      expect(challengeDisplayStatus(ch(['ongoing']), wch())).toBe('inprogress');
      expect(challengeDisplayStatus(zoom(), { status: 'completed' })).toBe('completed');
      expect(challengeDisplayStatus(undefined, wch())).toBe('notstarted');
    });
  });

  // ===============================================================================================
  // WSU-03 — the unlock chain
  // ===============================================================================================
  describe('WSU-03 unlock chain', () => {
    it('always unlocks the first challenge', () => {
      expect(isPreviousChallengeCompleted([ch([])], 0)).toBe(true);
      expect(isPreviousChallengeCompleted([], -1)).toBe(true);
    });

    it('needs the previous challenge completed on the PARTICIPANT doc', () => {
      expect(isPreviousChallengeCompleted([ch([], 'completed'), ch([])], 1)).toBe(true);
      expect(isPreviousChallengeCompleted([ch([], 'ongoing'), ch([])], 1)).toBe(false);
    });

    it('needs a previous ZOOM call completed on the WORKSHOP doc', () => {
      // The participant doc carries nothing for a zoom call, so reading it there would block the
      // whole workshop forever.
      const chs = [zoom(), ch([])];
      expect(isPreviousChallengeCompleted(chs, 1, [{ status: 'completed' }, wch()])).toBe(true);
      expect(isPreviousChallengeCompleted(chs, 1, [{ status: 'pending' }, wch()])).toBe(false);
    });

    it('makes the first sub-challenge current only once the challenge is unlocked', () => {
      const chs = [ch([], 'ongoing'), ch([undefined])];
      expect(shouldSetAsCurrent(chs, 0, 0)).toBe(true);
      expect(shouldSetAsCurrent(chs, 1, 0)).toBe(false);
    });

    it('makes a later sub-challenge current only once the one before it is completed', () => {
      const chs = [ch(['completed', undefined, undefined])];
      expect(shouldSetAsCurrent(chs, 0, 1)).toBe(true);
      expect(shouldSetAsCurrent(chs, 0, 2)).toBe(false);
    });

    it('makes a zoom call current when it is unlocked and not yet run', () => {
      expect(shouldSetZoomCallAsCurrent([zoom()], 0, { status: 'pending' })).toBe(true);
      expect(shouldSetZoomCallAsCurrent([zoom()], 0, { status: 'completed' })).toBe(false);
    });

    it('never makes a locked zoom call current', () => {
      const chs = [ch([], 'ongoing'), zoom()];
      expect(shouldSetZoomCallAsCurrent(chs, 1, { status: 'pending' }, [wch(), { status: 'pending' }])).toBe(false);
    });
  });

  // ===============================================================================================
  // WSU-04 — the fallback cursor
  // ===============================================================================================
  describe('WSU-04 fallback cursor', () => {
    it('points at the LAST sub-challenge of the last real challenge', () => {
      // A finished participant must land at the end of the workshop, not back at the start.
      expect(fallbackCurrent([ch(['completed']), ch(['completed', 'completed'])]))
        .toEqual({ challengeIndex: 1, subChallengeIndex: 1 });
    });

    it('points at a trailing zoom call', () => {
      expect(fallbackCurrent([ch(['completed']), zoom()]))
        .toEqual({ challengeIndex: 1, subChallengeIndex: 0 });
    });

    it('returns null when there is nothing to point at', () => {
      expect(fallbackCurrent([])).toBeNull();
      expect(fallbackCurrent([{ type: 'mystery' } as any])).toBeNull();
    });
  });

  // ===============================================================================================
  // WSU-05 — participant progress
  // ===============================================================================================
  describe('WSU-05 participant progress', () => {
    it('counts every sub-challenge as one unit of work', () => {
      const r = calculateParticipantProgress('p1', [ch(['completed', undefined]), ch([undefined])]);
      expect(r.totalChallenges).toBe(3);
      expect(r.completedChallenges).toBe(1);
      expect(r.progressPercentage).toBeCloseTo(33.333, 3);
    });

    it('reads 0% rather than dividing by zero on an empty workshop', () => {
      const r = calculateParticipantProgress('p1', []);
      expect(r.progressPercentage).toBe(0);
      expect(r.totalChallenges).toBe(0);
    });

    it('parks the cursor on the first unstarted sub-challenge', () => {
      const r = calculateParticipantProgress('p1', [ch(['completed', undefined, undefined])]);
      expect(r.currentChallengeIndex).toBe(0);
      expect(r.currentSubChallengeIndex).toBe(1);
    });

    it('does not move the cursor once it has been set', () => {
      // The first thing that qualifies wins; later candidates must not overwrite it.
      const r = calculateParticipantProgress('p1', [ch([undefined]), ch([undefined])]);
      expect(r.currentChallengeIndex).toBe(0);
    });

    it('falls back to the end of the workshop when everything is done', () => {
      const r = calculateParticipantProgress('p1', [ch(['completed', 'completed'])]);
      expect(r.progressPercentage).toBe(100);
      expect(r.currentChallengeIndex).toBe(0);
      expect(r.currentSubChallengeIndex).toBe(1);
    });

    it('carries the profile id and the challenges through untouched', () => {
      const chs = [ch(['completed'])];
      const r = calculateParticipantProgress('abc', chs);
      expect(r.profileid).toBe('abc');
      expect(r.challenges).toBe(chs);
    });

    it('DEFECT (pinned): a zoom call is INVISIBLE to the percentage', () => {
      // Only `type === 'challenge'` contributes to totalChallenges, so a participant with every
      // written challenge done and an unattended zoom call still reads 100% — "Completed" on their
      // row, "Completed" in the tile, and nobody is told they skipped the call.
      const r = calculateParticipantProgress('p1', [ch(['completed']), zoom()], [wch(), { status: 'pending' }]);
      expect(r.totalChallenges).toBe(1);
      expect(r.progressPercentage).toBe(100);
      expect(r.currentChallengeIndex).toBe(1);   // the cursor DOES know about the zoom call
    });
  });

  // ===============================================================================================
  // WSU-06 — the progress cache key
  // ===============================================================================================
  describe('WSU-06 challenge equality (cache key)', () => {
    it('matches when every status matches', () => {
      expect(areChallengesEqual([ch(['completed'])], [ch(['completed'])])).toBe(true);
    });

    it('differs on a changed sub-challenge status', () => {
      expect(areChallengesEqual([ch(['completed'])], [ch(['ongoing'])])).toBe(false);
    });

    it('differs on a changed challenge status, and on a different shape', () => {
      expect(areChallengesEqual([ch([], 'completed')], [ch([], 'ongoing')])).toBe(false);
      expect(areChallengesEqual([ch(['a'])], [ch(['a', 'b'])])).toBe(false);
      expect(areChallengesEqual([ch([])], [])).toBe(false);
    });

    it('treats a missing side as "not equal" so the cache is rebuilt, not trusted', () => {
      expect(areChallengesEqual(null as any, [])).toBe(false);
      expect(areChallengesEqual([], null as any)).toBe(false);
    });

    it('ignores everything that is not a status — that is the point of the key', () => {
      // A challenge doc that gains a title or a due date has not moved anyone's progress, and
      // recomputing every participant on that would be the expensive path this key exists to avoid.
      const a = [{ type: 'challenge', status: 'x', challenges: [{ status: 'completed', name: 'one' }] }];
      const b = [{ type: 'challenge', status: 'x', challenges: [{ status: 'completed', name: 'TWO' }] }];
      expect(areChallengesEqual(a, b)).toBe(true);
    });
  });

  // ===============================================================================================
  // WSU-07 — "ready to start"
  // ===============================================================================================
  describe('WSU-07 ready to start', () => {
    const wchs = [wch(), { type: 'zoomcall' }, wch()];

    it('finds the nearest non-zoom challenge before an index', () => {
      expect(previousNonZoomIndex(2, wchs)).toBe(0);
      expect(previousNonZoomIndex(1, wchs)).toBe(0);
      expect(previousNonZoomIndex(0, wchs)).toBe(-1);
    });

    it('is always ready for the first challenge', () => {
      expect(isReadyForChallenge({ challenges: [] }, 0)).toBe(true);
    });

    it('is ready when only zoom calls precede — a zoom call cannot gate the queue', () => {
      const p = { challenges: [zoom(), ch([undefined])] };
      expect(isReadyForChallenge(p, 1, [{ type: 'zoomcall' }, wch()])).toBe(true);
    });

    it('needs the previous real challenge completed', () => {
      const done = { challenges: [ch([], 'completed'), ch([undefined])] };
      const notDone = { challenges: [ch(['ongoing']), ch([undefined])] };
      expect(isReadyForChallenge(done, 1, [wch(), wch()])).toBe(true);
      expect(isReadyForChallenge(notDone, 1, [wch(), wch()])).toBe(false);
    });

    it('lets the first sub-challenge inherit the challenge\'s own readiness', () => {
      const p = { challenges: [ch([], 'completed'), ch([undefined])] };
      expect(isReadyForSubChallenge(p, 1, 0, [wch(), wch()])).toBe(true);
    });

    it('needs the sub-challenge directly before it completed', () => {
      const p = { challenges: [ch(['completed', undefined, undefined])] };
      expect(isReadyForSubChallenge(p, 0, 1)).toBe(true);
      expect(isReadyForSubChallenge(p, 0, 2)).toBe(false);
    });

    it('is not ready when the participant has no sub-challenge array yet', () => {
      expect(isReadyForSubChallenge({ challenges: [{ type: 'challenge' }] }, 0, 1)).toBe(false);
    });
  });

  // ===============================================================================================
  // WSU-08 — the clickable status counts
  // ===============================================================================================
  describe('WSU-08 challenge status buckets', () => {
    // NOTE the challenge-level 'completed' on `done`: a challenge is only completed when its OWN
    // status says so. Every sub-challenge being done is not enough — that still reads as in progress
    // until the app writes the challenge status. Asserted explicitly two cases down.
    const participants = [
      { profileid: 'done', challenges: [ch(['completed'], 'completed')] },
      { profileid: 'busy', challenges: [ch(['ongoing'])] },
      { profileid: 'fresh', challenges: [ch([undefined])] },
    ];

    it('buckets every participant on the challenge itself', () => {
      const b = challengeStatusBuckets(participants, wch(), 0, [wch()]);
      expect(b.participantsByStatus.get('completed')).toEqual(['done']);
      expect(b.participantsByStatus.get('inprogress')).toEqual(['busy']);
      expect(b.participantsByStatus.get('notstarted')).toEqual(['fresh']);
    });

    it('on the FIRST challenge nobody is "ready to start" — everyone not started is simply not started', () => {
      // Nothing precedes the first challenge, so "ready" would just repeat "not started"; the overview
      // showed the same people twice (operator, 2026-09-21).
      const b = challengeStatusBuckets(participants, wch(), 0, [wch()]);
      expect(b.participantsByStatus.get('notstarted')).toEqual(['fresh']);
      expect(b.participantsByStatus.get('notstartedcurrent')).toEqual([]);
    });

    it('on a later challenge "ready to start" and "not started" are EXCLUSIVE and add up', () => {
      // ready: previous challenge completed; blocked: previous challenge still in progress.
      const later = [
        { profileid: 'ready', challenges: [ch(['completed'], 'completed'), ch([undefined])] },
        { profileid: 'blocked', challenges: [ch(['ongoing']), ch([undefined])] },
        { profileid: 'busy', challenges: [ch(['completed'], 'completed'), ch(['ongoing'])] },
      ];
      const b = challengeStatusBuckets(later, wch(), 1, [wch(), wch()]);
      expect(b.participantsByStatus.get('notstartedcurrent')).toEqual(['ready']);
      expect(b.participantsByStatus.get('notstarted')).toEqual(['blocked']);
      expect(b.participantsByStatus.get('inprogress')).toEqual(['busy']);
      const total = CHALLENGE_STATUSES.reduce((n, s) => n + (b.participantsByStatus.get(s)?.length || 0), 0);
      expect(total).toBe(later.length);
    });

    it('sub-challenges split ready / not started the same way, and the very first step is never "ready"', () => {
      const two = wch({ challenges: [{ name: 'a' }, { name: 'b' }] });
      const p = [
        { profileid: 'onB', challenges: [ch(['completed', undefined])] },   // did a → ready for b
        { profileid: 'onA', challenges: [ch([undefined, undefined])] },     // untouched → not started on both
      ];
      const b = challengeStatusBuckets(p, two, 0, [two]);
      const subA = b.subChallengeStats[0].participantsByStatus, subB = b.subChallengeStats[1].participantsByStatus;
      expect(subA.get('notstarted')).toEqual(['onA']);
      expect(subA.get('notstartedcurrent')).toEqual([]);                     // first step of the workshop
      expect(subB.get('notstartedcurrent')).toEqual(['onB']);
      expect(subB.get('notstarted')).toEqual(['onA']);                       // blocked by a, not double-counted
    });

    it('a challenge that only follows zoom calls counts as the first', () => {
      const p = [{ profileid: 'x', challenges: [zoom(), ch([undefined])] }];
      const b = challengeStatusBuckets(p, wch(), 1, [{ type: 'zoomcall' }, wch()]);
      expect(b.participantsByStatus.get('notstarted')).toEqual(['x']);
      expect(b.participantsByStatus.get('notstartedcurrent')).toEqual([]);
    });

    it('does NOT call a challenge completed just because every sub-challenge is', () => {
      // The challenge-level status is the authority; sub-challenges rolling up to it is the app's
      // job, not the dashboard's. Until that write lands the participant reads as in progress.
      const rolled = [{ profileid: 'x', challenges: [ch(['completed'])] }];
      const b = challengeStatusBuckets(rolled, wch(), 0, [wch()]);
      expect(b.participantsByStatus.get('completed')).toEqual([]);
      expect(b.participantsByStatus.get('inprogress')).toEqual(['x']);
    });

    it('does not mark someone ready when the previous challenge is unfinished', () => {
      const locked = [{ profileid: 'x', challenges: [ch(['ongoing']), ch([undefined])] }];
      const b = challengeStatusBuckets(locked, wch(), 1, [wch(), wch()]);
      expect(b.participantsByStatus.get('notstarted')).toEqual(['x']);
      expect(b.participantsByStatus.get('notstartedcurrent')).toEqual([]);
    });

    it('buckets each sub-challenge separately, carrying its name and type', () => {
      const b = challengeStatusBuckets(participants, wch({ challenges: [{ name: 'Read it', type: 'form' }] }), 0, [wch()]);
      expect(b.subChallengeStats.length).toBe(1);
      expect(b.subChallengeStats[0].subChallengeName).toBe('Read it');
      expect(b.subChallengeStats[0].type).toBe('form');
      expect(b.subChallengeStats[0].participantsByStatus.get('completed')).toEqual(['done']);
      expect(b.subChallengeStats[0].participantsByStatus.get('inprogress')).toEqual(['busy']);
    });

    it('opens every bucket even when nobody is in it, so a count is never undefined', () => {
      const b = challengeStatusBuckets([], wch(), 0, [wch()]);
      CHALLENGE_STATUSES.forEach(s => expect(b.participantsByStatus.get(s)).toEqual([]));
    });

    it('DEFECT (pinned): a zoom-call challenge produces NO statistics at all', () => {
      // A zoom call has no `challenges` array, so there are no sub-stats — and the component's
      // calculateZoomCallStats() fills only "who watched the recording" (2026-12-08, when a recording is
      // attached — zoomRecordingWatchers below), never attendance. Every zoom-call
      // row on the statistics table is permanently blank: a facilitator cannot see who attended from
      // this screen, even though the attendance list exists on the doc.
      const b = challengeStatusBuckets(participants, { type: 'zoomcall' }, 0, [{ type: 'zoomcall', status: 'pending' }]);
      expect(b.subChallengeStats).toEqual([]);
    });
  });

  // Zoom call recording (operator 2026-12-08): the component counts this only when the call has a `zoomvideoref`.
  describe('zoomRecordingWatchers — who watched a zoom call recording', () => {
    const call = { type: 'zoomcall', challengeid: 'call1', heading: 'Live Call' };
    const set = (extra: any = {}) => ({ type: 'zoomcall', challengeid: 'call1', status: 'pending', ...extra });
    const intro = { type: 'challenge', challengeid: 'mod1', challenges: [] };

    it('lists the people whose OWN zoom set says zoomvideowatch "completed"', () => {
      const people = [
        { profileid: 'watched', challenges: [intro, set({ zoomvideowatch: 'completed', zoomvideowatchedat: new Date() })] },
        { profileid: 'none', challenges: [intro, set()] },
        { profileid: 'other-value', challenges: [intro, set({ zoomvideowatch: 'started' })] },   // only the app's value counts
        { profileid: 'true-flag', challenges: [intro, set({ zoomvideowatch: true })] },
      ];
      expect(zoomRecordingWatchers(people as any, call, 1)).toEqual(['watched']);
    });

    it('finds the set by challengeid, as the app does — not by position', () => {
      const people = [
        // a curriculum insert shifted this person's copy: the call is at position 2, not 1
        { profileid: 'shifted', challenges: [intro, intro, set({ zoomvideowatch: 'completed' })] },
        // [NEGATIVE CONTROL] the set at the call's position is ANOTHER call (other id) marked completed
        { profileid: 'other-call', challenges: [intro, set({ challengeid: 'call0', zoomvideowatch: 'completed' })] },
        // [NEGATIVE CONTROL] same id but not a zoom set
        { profileid: 'not-zoom', challenges: [intro, { type: 'challenge', challengeid: 'call1', zoomvideowatch: 'completed' }] },
      ];
      expect(zoomRecordingWatchers(people as any, call, 1)).toEqual(['shifted']);
    });

    it('a workshop set without a challengeid falls back to the same position; nothing breaks on missing data', () => {
      const noId = { type: 'zoomcall', heading: 'Old Call' };
      const people = [
        { profileid: 'here', challenges: [intro, { type: 'zoomcall', zoomvideowatch: 'completed' }] },
        { profileid: 'elsewhere', challenges: [{ type: 'zoomcall', zoomvideowatch: 'completed' }, intro] },
        { profileid: 'no-challenges', challenges: undefined },
        { profileid: 'short', challenges: [intro] },
      ];
      expect(zoomRecordingWatchers(people as any, noId, 1)).toEqual(['here']);
      expect(zoomRecordingWatchers([], call, 1)).toEqual([]);
    });
  });

  // ===============================================================================================
  // WSU-09 — headline metrics
  // ===============================================================================================
  describe('WSU-09 headline metrics', () => {
    const enrolled = [
      { profileid: 'a', status: 'enrolled' },
      { profileid: 'b', status: 'enrollednotstarted' },
      { profileid: 'c', status: 'enrolled' },
    ];
    const progressList = [
      { profileid: 'a', progressPercentage: 100 },
      { profileid: 'c', progressPercentage: 40 },
    ];

    it('splits enrolled participants by their enrolment status', () => {
      const m = headlineMetrics(enrolled, progressList);
      expect(m['totalEnrolled']).toEqual(['a', 'b', 'c']);
      expect(m['totalStarted']).toEqual(['a', 'c']);
      expect(m['notStarted']).toEqual(['b']);
    });

    it('DEFECT (pinned): the "active" tile INCLUDES the completed participants', () => {
      // active is `> 0`, completed is `=== 100`, so the finished ones are counted twice and the
      // tiles do not add up to the enrolled total. A facilitator reading "2 active, 1 completed" out
      // of 3 believes everyone is engaged; in fact only one person is still working.
      const m = headlineMetrics(enrolled, progressList);
      expect(m['activeParticipants']).toEqual(['a', 'c']);
      expect(m['completedParticipants']).toEqual(['a']);
    });

    it('computes the completion rate, and 0 for an empty workshop', () => {
      expect(completionRatePct(1, 4)).toBe(25);
      expect(completionRatePct(0, 0)).toBe(0);
    });

    it('averages progress, and reads 0 for an empty list', () => {
      expect(averageProgress([{ progressPercentage: 100 }, { progressPercentage: 0 }])).toBe(50);
      expect(averageProgress([])).toBe(0);
    });

    it('labels overall progress in the CSV\'s three words', () => {
      expect(overallProgressLabel(100)).toBe('Completed');
      expect(overallProgressLabel(1)).toBe('In Progress');
      expect(overallProgressLabel(0)).toBe('Not Started');
      expect(overallProgressLabel(undefined)).toBe('Not Started');   // no progress record at all
    });

    it('finds the enrolled participants who never appear in the progress list', () => {
      expect(neverStartedIds(enrolled, progressList)).toEqual(['b']);
    });
  });

  // ===============================================================================================
  // WSU-10 — evergreen day buckets
  // ===============================================================================================
  describe('WSU-10 evergreen day distribution', () => {
    const NOW = Date.UTC(2026, 4, 18, 12, 0, 0);
    const enrolledDaysAgo = (profileid: string, days: number) =>
      ({ profileid, enrollmentdate: new Date(NOW - days * DAY_MS) });

    it('puts a participant enrolled today on Day 1', () => {
      const d = evergreenDayDistribution([enrolledDaysAgo('a', 0)], 5, NOW);
      expect(d.buckets[0]).toEqual({ day: 1, count: 1, profileIds: ['a'] });
      expect(d.total).toBe(1);
    });

    it('advances a day for every full 24 hours', () => {
      const d = evergreenDayDistribution([enrolledDaysAgo('a', 3)], 5, NOW);
      expect(d.buckets[3].count).toBe(1);   // day 4
    });

    it('moves anyone past the last day into the Completed bucket', () => {
      const d = evergreenDayDistribution([enrolledDaysAgo('a', 9)], 5, NOW);
      expect(d.completed.count).toBe(1);
      expect(d.completed.profileIds).toEqual(['a']);
      expect(d.completed.day).toBe(-1);
      expect(d.buckets.every(b => b.count === 0)).toBe(true);
    });

    it('opens a bucket for every day even when nobody is on it', () => {
      const d = evergreenDayDistribution([], 3, NOW);
      expect(d.buckets.map(b => b.day)).toEqual([1, 2, 3]);
      expect(d.total).toBe(0);
    });

    it('skips a participant with no enrolment date, and does not count them in the total', () => {
      // No date is not "day 1" — it is unknown, and inventing a day would put someone on a bucket
      // the facilitator then works through.
      const d = evergreenDayDistribution([{ profileid: 'a' }, enrolledDaysAgo('b', 0)], 5, NOW);
      expect(d.total).toBe(1);
      expect(d.buckets[0].profileIds).toEqual(['b']);
    });

    it('returns nothing at all when the workshop has no configured length', () => {
      const d = evergreenDayDistribution([enrolledDaysAgo('a', 0)], 0, NOW);
      expect(d.buckets).toEqual([]);
      expect(d.total).toBe(0);
    });

    it('DEFECT (pinned): a FUTURE-dated enrolment is silently clamped to Day 1', () => {
      // A device with a skewed clock, or a scheduled enrolment, lands on Day 1 alongside the people
      // who genuinely started today — and the facilitator welcomes someone whose workshop has not
      // begun. The guard hides the bad data instead of surfacing it.
      const d = evergreenDayDistribution([enrolledDaysAgo('future', -30)], 5, NOW);
      expect(d.buckets[0].profileIds).toEqual(['future']);
    });

    it('reads the configured length off the meta, defaulting to 0', () => {
      expect(evergreenWorkshopDays({ workshopDays: '7' })).toBe(7);
      expect(evergreenWorkshopDays({ workshopDays: 'seven' })).toBe(0);
      expect(evergreenWorkshopDays(undefined)).toBe(0);
    });

    it('accepts every timestamp shape Firestore hands back', () => {
      expect(toMillis({ toMillis: () => 42 })).toBe(42);
      expect(toMillis({ toDate: () => new Date(42) })).toBe(42);
      expect(toMillis({ seconds: 2 })).toBe(2000);
      expect(toMillis(new Date(42))).toBe(42);
      expect(toMillis('2026-05-18T00:00:00.000Z')).toBe(Date.UTC(2026, 4, 18));
      expect(toMillis(null)).toBeNull();
      expect(toMillis('not a date')).toBeNull();
    });
  });

  // ===============================================================================================
  // WSU-11 — category access
  // ===============================================================================================
  describe('WSU-11 category access', () => {
    it('gives everyone everything on a workshop that is not category-based', () => {
      expect(hasAccessToChallenge('p1', 0, plainCtx({ workshopChallenges: [wch({ facilitatoronly: true })] }))).toBe(true);
    });

    it('restricts a facilitator-only challenge to facilitators', () => {
      const ctx = catCtx({ workshopChallenges: [wch({ facilitatoronly: true })], facilitatorProfiles: ['fac'] });
      expect(hasAccessToChallenge('fac', 0, ctx)).toBe(true);
      expect(hasAccessToChallenge('p1', 0, ctx)).toBe(false);
    });

    it('excludes a COHORT member from a facilitator-only challenge', () => {
      // Cohort membership is a broad pass everywhere else, so this exception is easy to break.
      const ctx = catCtx({ workshopChallenges: [wch({ facilitatoronly: true })], isCohort: () => true });
      expect(hasAccessToChallenge('p1', 0, ctx)).toBe(false);
    });

    it('gives cohort members and facilitators everything else', () => {
      const ctx = catCtx({ workshopChallenges: [wch({ workshopcategory: ['catA'] })], isCohort: id => id === 'coh', facilitatorProfiles: ['fac'] });
      expect(hasAccessToChallenge('coh', 0, ctx)).toBe(true);
      expect(hasAccessToChallenge('fac', 0, ctx)).toBe(true);
    });

    it('matches a category participant against the challenge\'s categories', () => {
      const ctx = catCtx({
        workshopChallenges: [wch({ workshopcategory: ['catA'] })],
        categoryOf: id => (id === 'inA' ? 'catA' : 'catB'),
      });
      expect(hasAccessToChallenge('inA', 0, ctx)).toBe(true);
      expect(hasAccessToChallenge('inB', 0, ctx)).toBe(false);
    });

    it('denies a participant with no category on a categorised challenge', () => {
      const ctx = catCtx({ workshopChallenges: [wch({ workshopcategory: ['catA'] })] });
      expect(hasAccessToChallenge('p1', 0, ctx)).toBe(false);
    });

    it('allows access when the challenge index does not exist yet', () => {
      // The participant doc can be ahead of the workshop doc mid-edit; blocking would blank the row.
      expect(hasAccessToChallenge('p1', 9, catCtx({ workshopChallenges: [wch()] }))).toBe(true);
    });

    it('DEFECT (pinned): an UNCATEGORISED challenge is invisible to every plain participant', () => {
      // A challenge with no `workshopcategory` falls to the final `return false`. The natural reading
      // of "no restriction listed" is "open to everyone"; this does the opposite. On a category-based
      // workshop, adding a challenge and forgetting to tag it hides it from everybody except
      // facilitators and the cohort — and it silently stops counting toward their progress too.
      const ctx = catCtx({ workshopChallenges: [wch({ workshopcategory: [] })], categoryOf: () => 'catA' });
      expect(hasAccessToChallenge('p1', 0, ctx)).toBe(false);
    });
  });

  // ===============================================================================================
  // WSU-12 — access-scoped progress
  // ===============================================================================================
  describe('WSU-12 access-based progress', () => {
    it('passes the plain progress straight through when not category-based', () => {
      const p = progress({ completedChallenges: 2, totalChallenges: 4, progressPercentage: 50 });
      expect(accessBasedProgress(p, plainCtx())).toEqual({ completedChallenges: 2, totalChallenges: 4, progressPercentage: 50 });
    });

    it('measures a participant only against the challenges they can see', () => {
      // The whole point: a category participant must not be marked down for work never offered.
      const p = progress({
        profileid: 'p1',
        challenges: [ch(['completed']), ch([undefined])],
      });
      const ctx = catCtx({
        workshopChallenges: [wch({ workshopcategory: ['catA'] }), wch({ workshopcategory: ['catB'] })],
        categoryOf: () => 'catA',
      });
      const r = accessBasedProgress(p, ctx);
      expect(r.totalChallenges).toBe(1);
      expect(r.completedChallenges).toBe(1);
      expect(r.progressPercentage).toBe(100);
    });

    it('ignores zoom calls here too', () => {
      const p = progress({ profileid: 'p1', challenges: [ch(['completed']), zoom()] });
      const ctx = catCtx({ workshopChallenges: [wch({ workshopcategory: ['catA'] }), { type: 'zoomcall' }], categoryOf: () => 'catA' });
      expect(accessBasedProgress(p, ctx).totalChallenges).toBe(1);
    });

    it('DEFECT (pinned): no accessible challenges reads as 0%, exactly like "has done nothing"', () => {
      // A participant whose category matches no challenge at all — a mis-tagged category, or the
      // uncategorised-challenge defect above — sits at 0% forever. They appear at the top of the
      // "not started" list and get chased repeatedly for work that was never assigned to them.
      const p = progress({ profileid: 'p1', challenges: [ch(['completed'])] });
      const ctx = catCtx({ workshopChallenges: [wch({ workshopcategory: ['catB'] })], categoryOf: () => 'catA' });
      const r = accessBasedProgress(p, ctx);
      expect(r.totalChallenges).toBe(0);
      expect(r.progressPercentage).toBe(0);
    });
  });

  // ===============================================================================================
  // WSU-13 — participant type badges
  // ===============================================================================================
  describe('WSU-13 participant type', () => {
    const nameOf = (id: string) => ({ catA: 'Category A' } as any)[id];

    it('shows nothing on a workshop that is not category-based', () => {
      expect(participantTypeLabel('p1', plainCtx(), nameOf)).toBe('');
      expect(participantTypeClass('p1', plainCtx())).toBe('');
    });

    it('ranks facilitator above cohort above category', () => {
      // Someone can be all three; the badge has to pick one, and this is the order it picks in.
      const ctx = catCtx({ facilitatorProfiles: ['x'], isCohort: () => true, categoryOf: () => 'catA' });
      expect(participantTypeLabel('x', ctx, nameOf)).toBe('Facilitator');
      expect(participantTypeClass('x', ctx)).toBe('type-facilitator');
    });

    it('names the cohort in the product\'s own words', () => {
      const ctx = catCtx({ isCohort: () => true });
      expect(participantTypeLabel('x', ctx, nameOf)).toBe('Above Diagnostics');
      expect(participantTypeClass('x', ctx)).toBe('type-cohort');
    });

    it('shows the category name, falling back to "Category" when it cannot be resolved', () => {
      expect(participantTypeLabel('x', catCtx({ categoryOf: () => 'catA' }), nameOf)).toBe('Category A');
      expect(participantTypeLabel('x', catCtx({ categoryOf: () => 'unknown' }), nameOf)).toBe('Category');
    });

    it('shows N/A for a participant with no category at all', () => {
      expect(participantTypeLabel('x', catCtx(), nameOf)).toBe('N/A');
      expect(participantTypeClass('x', catCtx())).toBe('type-category');   // still styled as one
    });

    it('joins a challenge\'s category names, marking ones it cannot resolve', () => {
      expect(challengeCategoryNames(['catA', 'gone'], nameOf)).toBe('Category A, Unknown');
      expect(challengeCategoryNames([], nameOf)).toBe('');
    });
  });

  // ===============================================================================================
  // WSU-14 — challenge visibility under a category filter
  // ===============================================================================================
  describe('WSU-14 challenge visibility', () => {
    const ctx = catCtx({ workshopChallenges: [wch({ workshopcategory: ['catA'] }), wch({ facilitatoronly: true })] });

    it('shows everything under "all", under "cohort", and on a plain workshop', () => {
      expect(isChallengeVisibleForCategory(1, 'all', ctx)).toBe(true);
      expect(isChallengeVisibleForCategory(0, 'cohort', ctx)).toBe(true);
      expect(isChallengeVisibleForCategory(0, 'catB', plainCtx())).toBe(true);
    });

    it('shows only facilitator-only challenges under the facilitator filter', () => {
      expect(isChallengeVisibleForCategory(1, 'facilitator', ctx)).toBe(true);
      expect(isChallengeVisibleForCategory(0, 'facilitator', ctx)).toBe(false);
    });

    it('matches the picked category against the challenge\'s own list', () => {
      expect(isChallengeVisibleForCategory(0, 'catA', ctx)).toBe(true);
      expect(isChallengeVisibleForCategory(0, 'catB', ctx)).toBe(false);
    });
  });

  // ===============================================================================================
  // WSU-15 — whose progress a challenge's statistics cover
  // ===============================================================================================
  describe('WSU-15 statistics population', () => {
    const list = [progress({ profileid: 'coh' }), progress({ profileid: 'fac' }), progress({ profileid: 'a' }), progress({ profileid: 'b' })];
    const base = {
      facilitatorProfiles: ['fac'],
      isCohort: (id: string) => id === 'coh',
      categoryOf: (id: string) => (id === 'a' ? 'catA' : id === 'b' ? 'catB' : undefined),
    };

    it('covers everyone on a workshop that is not category-based', () => {
      expect(filteredProgressListForChallenge(list, 0, 'all', plainCtx(base)).length).toBe(4);
    });

    it('honours an explicit filter over anything the challenge says', () => {
      expect(filteredProgressListForChallenge(list, 1, 'cohort', catCtx(base)).map(p => p.profileid)).toEqual(['coh']);
      expect(filteredProgressListForChallenge(list, 1, 'facilitator', catCtx(base)).map(p => p.profileid)).toEqual(['fac']);
      expect(filteredProgressListForChallenge(list, 1, 'catA', catCtx(base)).map(p => p.profileid)).toEqual(['coh', 'fac', 'a']);
    });

    it('counts only facilitators on a facilitator-only challenge', () => {
      const ctx = catCtx({ ...base, workshopChallenges: [wch({ facilitatoronly: true })] });
      expect(filteredProgressListForChallenge(list, 0, 'all', ctx).map(p => p.profileid)).toEqual(['fac']);
    });

    it('counts cohort + facilitators + the matching category on a categorised challenge', () => {
      const ctx = catCtx({ ...base, workshopChallenges: [wch({ workshopcategory: ['catA'] })] });
      expect(filteredProgressListForChallenge(list, 0, 'all', ctx).map(p => p.profileid)).toEqual(['coh', 'fac', 'a']);
    });

    it('counts only cohort + facilitators on an UNCATEGORISED challenge', () => {
      // The same "no categories means nobody" default as hasAccessToChallenge — pinned there as a
      // defect; asserted here because the statistics silently inherit it.
      const ctx = catCtx({ ...base, workshopChallenges: [wch({ workshopcategory: [] })] });
      expect(filteredProgressListForChallenge(list, 0, 'all', ctx).map(p => p.profileid)).toEqual(['coh', 'fac']);
    });

    it('covers everyone when no challenge index is given', () => {
      expect(filteredProgressListForChallenge(list, undefined, 'all', catCtx(base)).length).toBe(4);
      expect(filteredProgressListForChallenge(list, null, 'all', catCtx(base)).length).toBe(4);
    });
  });

  // ===============================================================================================
  // WSU-16 — the participants table's filters
  // ===============================================================================================
  describe('WSU-16 table filters', () => {
    // The status filter runs on ACCESS-scoped progress, which is recomputed from the challenge docs
    // on a category-based workshop — so these rows carry real sub-challenges rather than a bare
    // percentage. One challenge, open to both categories, two sub-challenges each.
    const mk = (profileid: string, doneCount: number) => progress({
      profileid,
      challenges: [ch([doneCount > 0 ? 'completed' : undefined, doneCount > 1 ? 'completed' : undefined])],
      progressPercentage: doneCount * 50, completedChallenges: doneCount, totalChallenges: 2,
    });
    const list = [mk('coh', 2), mk('fac', 1), mk('a', 0), mk('b', 2)];
    const base = {
      workshopChallenges: [wch({ workshopcategory: ['catA', 'catB'] })],
      facilitatorProfiles: ['fac'],
      isCohort: (id: string) => id === 'coh',
      categoryOf: (id: string) => (id === 'a' ? 'catA' : id === 'b' ? 'catB' : undefined),
    };
    const f = (over: any = {}) => ({ selectedCategoryFilter: 'all', tableTypeFilter: 'all', tableStatusFilter: 'all', ...over });

    it('does nothing on a workshop that is not category-based', () => {
      expect(filterTableParticipants(list, f({ tableStatusFilter: 'completed' }), plainCtx(base)).length).toBe(4);
    });

    it('filters by type', () => {
      expect(filterTableParticipants(list, f({ tableTypeFilter: 'facilitator' }), catCtx(base)).map(p => p.profileid)).toEqual(['fac']);
      expect(filterTableParticipants(list, f({ tableTypeFilter: 'cohort' }), catCtx(base)).map(p => p.profileid)).toEqual(['coh']);
    });

    it('makes the cat_ type filter EXCLUSIVE where the category filter is inclusive', () => {
      // "Show me category A" here means the plain category-A participants — deliberately dropping
      // facilitators and cohort members, who would otherwise dominate every category view.
      const only = filterTableParticipants(list, f({ tableTypeFilter: TABLE_CAT_PREFIX + 'catA' }), catCtx(base));
      expect(only.map(p => p.profileid)).toEqual(['a']);
      const inclusive = filterTableParticipants(list, f({ selectedCategoryFilter: 'catA' }), catCtx(base));
      expect(inclusive.map(p => p.profileid)).toEqual(['coh', 'fac', 'a']);
    });

    it('filters by status using ACCESS-scoped progress', () => {
      expect(filterTableParticipants(list, f({ tableStatusFilter: 'completed' }), catCtx(base)).map(p => p.profileid)).toEqual(['coh', 'b']);
      expect(filterTableParticipants(list, f({ tableStatusFilter: 'notstarted' }), catCtx(base)).map(p => p.profileid)).toEqual(['a']);
    });

    it('DEFECT (pinned): the table\'s "active" EXCLUDES the completed, but the tile\'s includes them', () => {
      // filterTableParticipants uses `pct > 0 && pct < 100`; headlineMetrics uses `pct > 0`. Clicking
      // the Active tile and then reading the table gives two different numbers for the same word, on
      // the same screen, with nothing to say why.
      const table = filterTableParticipants(list, f({ tableStatusFilter: 'active' }), catCtx(base));
      expect(table.map(p => p.profileid)).toEqual(['fac']);
      const tile = headlineMetrics([], list as any)['activeParticipants'];
      expect(tile).toEqual(['coh', 'fac', 'b']);
    });

    it('stacks the three filters', () => {
      const r = filterTableParticipants(
        list, f({ selectedCategoryFilter: 'catA', tableTypeFilter: 'cohort', tableStatusFilter: 'completed' }), catCtx(base)
      );
      expect(r.map(p => p.profileid)).toEqual(['coh']);
    });
  });

  // ===============================================================================================
  // WSU-17 — aggregate progress buckets
  // ===============================================================================================
  describe('WSU-17 aggregate buckets', () => {
    const pct = (p: ParticipantProgress) => p.progressPercentage;
    const list = [progress({ profileid: 'a', progressPercentage: 100 }), progress({ profileid: 'b', progressPercentage: 50 }), progress({ profileid: 'c', progressPercentage: 0 })];

    it('splits a list three ways and accumulates the total in one pass', () => {
      const b = bucketByProgress(list, pct);
      expect(b.completedIds).toEqual(['a']);
      expect(b.activeIds).toEqual(['b']);
      expect(b.notStartedIds).toEqual(['c']);
      expect(b.completedCount).toBe(1);
      expect(b.totalProgress).toBe(150);
    });

    it('computes a group\'s average and completion rate', () => {
      const s = groupProgressStat(list, pct);
      expect(s.avgProgress).toBe(50);
      expect(s.completionRate).toBeCloseTo(33.333, 3);
      expect(s.totalCount).toBe(3);
    });

    it('reads zeroes for an empty group rather than NaN', () => {
      // An empty category is normal early in a workshop; NaN would render as "NaN%" on the card.
      expect(groupProgressStat([], pct)).toEqual({ avgProgress: 0, completionRate: 0, completedCount: 0, totalCount: 0 });
    });
  });

  // ===============================================================================================
  // WSU-18 — row actions
  // ===============================================================================================
  describe('WSU-18 row actions', () => {
    it('says Completed once the participant is at 100%', () => {
      expect(moveButtonText({ progressPercentage: 100 }, wch())).toBe('Completed');
      expect(moveButtonTooltip({ progressPercentage: 100 }, wch())).toBe('Workshop completed');
    });

    it('refuses to advance a zoom call by hand, and says why', () => {
      expect(moveButtonText({ progressPercentage: 10 }, { type: 'zoomcall' })).toBe('Zoom Call');
      expect(moveButtonTooltip({ progressPercentage: 10 }, { type: 'zoomcall' }))
        .toBe('Zoom call challenges cannot be moved manually');
    });

    it('offers Move Next otherwise, including when the challenge is unknown', () => {
      expect(moveButtonText({ progressPercentage: 10 }, wch())).toBe('Move Next');
      expect(moveButtonText({ progressPercentage: 10 }, undefined)).toBe('Move Next');
    });

    // Move to next rewrites the person's step from the workshop copy (operator 2026-12-08): `claimed: true` — written
    // only by claimWorkshopCallPopup (offer "Enable send message") — must survive, or the next tap re-sends.
    // e2e twin: starlabs-e2e-tests workshops/workshop-dashboard-move-next-claimed.spec.ts (WMC-01/02).
    describe('completedSubChallengeFrom — Move to next keeps claimed', () => {
      const now = { seconds: 1765000000, nanoseconds: 0 };   // stands in for Timestamp.now(): passed through untouched
      const workshopSub = { type: 'offer', challengeid: 'off1', heading: 'Workshop heading', sendmessage: true, status: '' };

      it('keeps claimed: true from the person\'s step, on top of the completed workshop copy', () => {
        const r = completedSubChallengeFrom(workshopSub, { ...workshopSub, status: 'inprogress', claimed: true }, now);
        expect(r).toEqual({ ...workshopSub, status: 'completed', completed: now, manualcompletion: true, claimed: true });
      });

      it('[NEGATIVE CONTROL] the person\'s step without claimed → no claimed key at all', () => {
        const r = completedSubChallengeFrom(workshopSub, { ...workshopSub, status: 'inprogress' }, now);
        expect('claimed' in r).toBe(false);
        expect(r).toEqual({ ...workshopSub, status: 'completed', completed: now, manualcompletion: true });
      });

      it('[NEGATIVE CONTROL] claimed false, or any value other than the boolean true → no claimed key', () => {
        for (const claimed of [false, 'true', 1, null, undefined, {}]) {
          const r = completedSubChallengeFrom(workshopSub, { ...workshopSub, claimed }, now);
          expect('claimed' in r).withContext(`claimed=${JSON.stringify(claimed)}`).toBe(false);
          expect(r.status).toBe('completed');
        }
      });

      it('no person step yet (the padding {} / undefined / null) → the completed workshop copy, no claimed', () => {
        for (const personSub of [{}, undefined, null]) {
          const r = completedSubChallengeFrom(workshopSub, personSub, now);
          expect('claimed' in r).withContext(`personSub=${JSON.stringify(personSub)}`).toBe(false);
          expect(r).toEqual({ ...workshopSub, status: 'completed', completed: now, manualcompletion: true });
        }
      });

      it('the workshop copy\'s fields win otherwise: the person\'s other keys are dropped, the completion triple is set', () => {
        const person = {
          type: 'video', challengeid: 'stale', heading: 'Person heading', sendmessage: false, status: 'inreview',
          platform_name: 'eiflixapp', manualcompletion: false, completed: 'person-time', claimed: true,
        };
        const r = completedSubChallengeFrom({ ...workshopSub, status: 'notstarted', manualcompletion: false }, person, now);
        expect(r.type).toBe('offer');
        expect(r.challengeid).toBe('off1');
        expect(r.heading).toBe('Workshop heading');
        expect(r.sendmessage).toBe(true);
        expect('platform_name' in r).toBe(false);
        expect(r.status).toBe('completed');
        expect(r.completed).toBe(now);
        expect(r.manualcompletion).toBe(true);
        expect(r.claimed).toBe(true);
      });

      it('does not mutate either input', () => {
        const w = { ...workshopSub };
        const p = { ...workshopSub, claimed: true };
        completedSubChallengeFrom(w, p, now);
        expect(w).toEqual(workshopSub);
        expect(p).toEqual({ ...workshopSub, claimed: true });
      });
    });

    it('offers a review only for an assignment that is in review AND flagged reviewable', () => {
      // All three must hold — `reviewassignemnt` is misspelled in Firestore and the misspelling is
      // load-bearing; correcting it here would silently switch the button off for everyone.
      const p = (sub: any) => ({ currentChallengeIndex: 0, currentSubChallengeIndex: 0, challenges: [{ challenges: [sub] }] });
      expect(canReviewAssignment(p({ type: 'assignment', reviewassignemnt: true, status: 'inreview' }))).toBe(true);
      expect(canReviewAssignment(p({ type: 'assignment', reviewassignemnt: true, status: 'ongoing' }))).toBe(false);
      expect(canReviewAssignment(p({ type: 'assignment', reviewassignemnt: false, status: 'inreview' }))).toBe(false);
      expect(canReviewAssignment(p({ type: 'form', reviewassignemnt: true, status: 'inreview' }))).toBe(false);
    });

    it('returns false rather than throwing on a half-built participant', () => {
      expect(canReviewAssignment({})).toBe(false);
      expect(canReviewAssignment({ challenges: [], currentChallengeIndex: 3, currentSubChallengeIndex: 0 })).toBe(false);
    });

    it('words the history tooltip for the two submission kinds', () => {
      expect(oldResultTooltip({ isQuestionAssignment: true, date: '18 May 2026' }))
        .toBe('Click to view previous question assignment from 18 May 2026');
      expect(oldResultTooltip({ date: '18 May 2026' }))
        .toBe('Click to view previous form submission from 18 May 2026');
    });

    it('words the person menu\'s "no data" line by the enrolled doc, never as Not started for someone who started', () => {
      // A progress row needs status 'enrolled' AND a participant workshop doc; the other three cases have none.
      expect(personMenuNoDataNote({ status: 'enrollednotstarted' })).toBe('Not started — no data in this workshop yet');
      expect(personMenuNoDataNote({ status: 'enrolled' })).toBe('Started — no progress recorded yet');
      expect(personMenuNoDataNote(undefined)).toBe('Not enrolled in this workshop');
      expect(personMenuNoDataNote(null)).toBe('Not enrolled in this workshop');
      expect(personMenuNoDataNote({})).toBe('Not started — no data in this workshop yet');
    });

    // Manage tag in the side-panel person menu (operator 2026-11-19): segment tags, added or removed per person.
    describe('Manage tag', () => {
      describe('segmentTagList', () => {
        it('drops blank names, missing or repeated ids, and trims names', () => {
          expect(segmentTagList([
            { id: 't1', name: '  Beta ' }, { id: 't2', name: '' }, { id: 't3', name: '   ' }, { id: 't4', name: null },
            { id: 't5' }, { id: '', name: 'No id' }, { name: 'No id either' }, { id: 't1', name: 'Beta again' },
            { id: 't6', name: 'Alpha' },
          ])).toEqual([{ id: 't6', name: 'Alpha' }, { id: 't1', name: 'Beta' }]);
        });

        it('sorts A→Z ignoring case, keeping the incoming order for names equal once lower-cased', () => {
          const out = segmentTagList([
            { id: 'z', name: 'zeta' }, { id: 'b1', name: 'beta' }, { id: 'A', name: 'Alpha' },
            { id: 'b2', name: 'Beta' }, { id: 'b3', name: 'BETA' }, { id: 'a', name: 'alpha' },
          ]);
          expect(out.map(t => t.id)).toEqual(['A', 'a', 'b1', 'b2', 'b3', 'z']);
        });

        it('treats missing rows as an empty list and never changes its input', () => {
          expect(segmentTagList(null)).toEqual([]);
          expect(segmentTagList(undefined)).toEqual([]);
          expect(segmentTagList([null as any, undefined as any])).toEqual([]);
          const rows = [{ id: 'b', name: 'B' }, { id: 'a', name: 'A' }];
          segmentTagList(rows);
          expect(rows.map(r => r.id)).toEqual(['b', 'a']);
        });
      });

      const enrolled = [
        { profileid: 'p1', id: 'e1', tags: ['t1', 't2'] },
        { profileid: 'p2', id: 'e2', tags: ['t1'] },
        { profileid: 'p1', id: 'e1b', tags: ['t3', 't1'] },   // a second enrolment doc, if one ever exists
        { profileid: 'p3', id: 'e3', tags: 'not-a-list' },
        { profileid: 'p4', id: 'e4' },
      ];

      describe('personTagIds', () => {
        it('is every tag on every enrolled doc of that person, and only theirs', () => {
          expect([...personTagIds(enrolled, 'p1')].sort()).toEqual(['t1', 't2', 't3']);
          expect([...personTagIds(enrolled, 'p2')]).toEqual(['t1']);
        });

        it('is empty for no tags, a malformed tags field, someone not enrolled, or no person', () => {
          expect(personTagIds(enrolled, 'p3').size).toBe(0);
          expect(personTagIds(enrolled, 'p4').size).toBe(0);
          expect(personTagIds(enrolled, 'nobody').size).toBe(0);
          expect(personTagIds(enrolled, '').size).toBe(0);
          expect(personTagIds(null, 'p1').size).toBe(0);
          expect(personTagIds([{ profileid: 'p', tags: ['', null, 5, 'ok'] }], 'p')).toEqual(new Set(['ok']));
        });
      });

      describe('tagTogglePlan', () => {
        it('adds a tag the person does not carry, on each of their enrolled docs', () => {
          expect(tagTogglePlan(enrolled, 'p1', 't9')).toEqual({ docIds: ['e1', 'e1b'], add: true });
          expect(tagTogglePlan(enrolled, 'p4', 't1')).toEqual({ docIds: ['e4'], add: true });
        });

        it('removes a tag the person carries on any of their docs, from all of them', () => {
          expect(tagTogglePlan(enrolled, 'p1', 't2')).toEqual({ docIds: ['e1', 'e1b'], add: false });
          expect(tagTogglePlan(enrolled, 'p1', 't3')).toEqual({ docIds: ['e1', 'e1b'], add: false });
        });

        it('touches nobody else: another person carrying the tag changes nothing', () => {
          expect(tagTogglePlan(enrolled, 'p2', 't2')).toEqual({ docIds: ['e2'], add: true });
        });

        it('plans nothing without a person, a tag or an enrolment here', () => {
          expect(tagTogglePlan(enrolled, 'nobody', 't1')).toBeNull();
          expect(tagTogglePlan(enrolled, '', 't1')).toBeNull();
          expect(tagTogglePlan(enrolled, 'p1', '')).toBeNull();
          expect(tagTogglePlan(null, 'p1', 't1')).toBeNull();
          expect(tagTogglePlan([{ profileid: 'p1', tags: [] }], 'p1', 't1')).toBeNull();   // no doc id
        });

        it('lists a doc id once', () => {
          expect(tagTogglePlan([{ profileid: 'p', id: 'd' }, { profileid: 'p', id: 'd' }], 'p', 't'))
            .toEqual({ docIds: ['d'], add: true });
        });
      });

      describe('applyTagToggle', () => {
        it('appends a new tag once, keeping the order', () => {
          expect(applyTagToggle(['a', 'b'], 'c', true)).toEqual(['a', 'b', 'c']);
          expect(applyTagToggle(['a', 'c', 'b'], 'c', true)).toEqual(['a', 'c', 'b']);
          expect(applyTagToggle(undefined, 'c', true)).toEqual(['c']);
        });

        it('removes every copy of the tag', () => {
          expect(applyTagToggle(['c', 'a', 'c', 'b'], 'c', false)).toEqual(['a', 'b']);
          expect(applyTagToggle(['a'], 'c', false)).toEqual(['a']);
          expect(applyTagToggle(null, 'c', false)).toEqual([]);
        });

        it('returns a new array and leaves the doc as it was', () => {
          const tags = ['a', 'b'];
          const out = applyTagToggle(tags, 'a', true);
          expect(out).not.toBe(tags);
          expect(tags).toEqual(['a', 'b']);
        });
      });
    });

    // new_user_data lands after a side panel was opened (2026-11-18): the open rows are patched in place.
    describe('panelEntryFill', () => {
      const nuDoc = { name: 'NU Alpha', email: 'nu@x.test', phonenumber: '900' };
      const movedDoc = { name: 'Moved One', email: 'old@x.test', movedtoexist: true };

      it('names a row built before the read landed, and gives it the details the senders and exports read', () => {
        // Built while loading: buildParticipantEntry found no name and no profile.
        expect(panelEntryFill({ profileid: 'nu', name: 'Unknown', metadata: undefined }, nuDoc, nuDoc))
          .toEqual({ name: 'NU Alpha', metadata: nuDoc });
        // openZoomAttendees falls back to an empty object.
        expect(panelEntryFill({ profileid: 'nu', name: '', metadata: {} }, nuDoc, nuDoc))
          .toEqual({ name: 'NU Alpha', metadata: nuDoc });
      });

      it('names a moved person from their new_user_data doc but never takes their stale details from it', () => {
        // No participant metadata yet: the profile map has nothing for them, only new_user_data names them.
        expect(panelEntryFill({ profileid: 'm', name: 'Unknown' }, undefined, movedDoc)).toEqual({ name: 'Moved One' });
        expect(panelEntryFill({ profileid: 'm', name: 'Unknown', metadata: {} }, {}, movedDoc)).toEqual({ name: 'Moved One' });
      });

      it('never overwrites a name or details the row already had', () => {
        const meta = { name: 'Meta Name', email: 'm@x.test' };
        expect(panelEntryFill({ name: 'Shared As', metadata: meta }, nuDoc, nuDoc)).toBeNull();
        // A share / purchase row keeps the name it was given, and only gains the missing details.
        expect(panelEntryFill({ name: 'Shared As' }, nuDoc, nuDoc)).toEqual({ metadata: nuDoc });
        expect(panelEntryFill({ name: 'Unknown', metadata: meta }, nuDoc, nuDoc)).toEqual({ name: 'NU Alpha' });
      });

      it('changes nothing when neither directory knows the person', () => {
        expect(panelEntryFill({ profileid: 'x', name: 'Unknown' }, undefined, undefined)).toBeNull();
        expect(panelEntryFill({ profileid: 'x', name: 'Unknown', metadata: {} }, {}, {})).toBeNull();
        expect(panelEntryFill(null, undefined, undefined)).toBeNull();
      });
    });

    // Someone who enrolls while the dashboard is open is in neither profile map (2026-11-19): look them up on their own.
    describe('missingProfileIds', () => {
      const meta = { e1: { name: 'Exist One' } };
      const nu = { n1: { name: 'New One' }, mv: { name: 'Moved', movedtoexist: true } };

      it('returns the enrolled ids in neither map, in enrolment order', () => {
        expect(missingProfileIds(['late2', 'e1', 'n1', 'late1', 'mv'], meta, nu, new Set())).toEqual(['late2', 'late1']);
      });

      it('skips ids already asked, found or not, so an orphan enrolment is read once', () => {
        expect(missingProfileIds(['late1', 'orphan', 'late2'], meta, nu, new Set(['orphan', 'late1']))).toEqual(['late2']);
      });

      it('trims, drops empty and duplicate ids, and leaves out an id that cannot be a document id', () => {
        expect(missingProfileIds([' late1 ', 'late1', '', '   ', null, undefined, 'a/b', 42], {}, {}, new Set()))
          .toEqual(['late1', '42']);
        expect(missingProfileIds([' e1 ', ' n1'], meta, nu, null)).toEqual([]);   // trimmed before the maps are checked
      });

      it('reads only own keys of the maps, never inherited ones', () => {
        expect(missingProfileIds(['constructor', 'toString'], {}, {}, new Set())).toEqual(['constructor', 'toString']);
      });

      it('treats missing maps and a missing seen set as empty', () => {
        expect(missingProfileIds(['a', 'b'], null, undefined, undefined)).toEqual(['a', 'b']);
        expect(missingProfileIds(null, meta, nu, null)).toEqual([]);
        expect(missingProfileIds(undefined, undefined, undefined, undefined)).toEqual([]);
      });
    });

    // The late-enrollee lookup takes only a server answer (2026-11-19 review): offline, a cache answer is empty.
    describe('newUserDocsById', () => {
      const snap = (fromCache: boolean, docs: [string, any][]) =>
        ({ metadata: { fromCache }, docs: docs.map(([id, data]) => ({ id, data: () => data })) });

      it('maps every doc of every batch by id, with its id, without changing the doc', () => {
        const raw = { name: 'Late One', uid: 'u1' };
        const out = newUserDocsById([snap(false, [['late1', raw]]), snap(false, [['late2', { name: 'Late Two' }]])]);
        expect(out).toEqual({ late1: { name: 'Late One', uid: 'u1', id: 'late1' }, late2: { name: 'Late Two', id: 'late2' } });
        expect(raw).toEqual({ name: 'Late One', uid: 'u1' });
        expect(newUserDocsById([snap(false, [])])).toEqual({});        // nobody found: orphan enrolments
        expect(newUserDocsById([snap(false, [['x', undefined]])])).toEqual({ x: { id: 'x' } });
      });

      it('throws a transient error when any batch was answered from the cache, so nobody is taken for an orphan', () => {
        let err: any;
        try { newUserDocsById([snap(false, [['late1', {}]]), snap(true, [])]); } catch (e) { err = e; }
        expect(err).toBeDefined();
        expect(err.code).toBe('unavailable');
        expect(isTransientReadError(err)).toBe(true);
      });
    });

    // The one-time new_user_data read retries a dropped connection and gives up by a deadline (2026-11-18 review).
    describe('isTransientReadError / retryRead', () => {
      const err = (code: string) => Object.assign(new Error(code), { code });
      const noWait = () => Promise.resolve();

      it('retries only what trying again can help: a dropped connection or a server hiccup, never rules or auth', () => {
        for (const c of ['unknown', 'unavailable', 'deadline-exceeded', 'internal', 'resource-exhausted', 'aborted', 'cancelled', 'firestore/unavailable']) {
          expect(isTransientReadError(err(c))).withContext(c).toBeTrue();
        }
        for (const c of ['permission-denied', 'unauthenticated', 'invalid-argument', 'failed-precondition', 'not-found', 'unimplemented']) {
          expect(isTransientReadError(err(c))).withContext(c).toBeFalse();
        }
        expect(isTransientReadError(new TypeError('a bug'))).toBeFalse();
        expect(isTransientReadError(undefined)).toBeFalse();
      });

      it('a dropped connection is tried again after each wait, and the read that gets through wins', async () => {
        const waits: number[] = []; let calls = 0;
        const v = await retryRead(async () => { calls++; if (calls < 3) throw err('unknown'); return 'data'; },
          { delaysMs: [1000, 3000], timeoutMs: 60_000, sleep: async ms => { waits.push(ms); } });
        expect(v).toBe('data');
        expect(calls).toBe(3);
        expect(waits).toEqual([1000, 3000]);
      });

      it('gives up after the last retry with the last error', async () => {
        let calls = 0;
        await expectAsync(retryRead(async () => { calls++; throw err('unavailable'); }, { delaysMs: [1, 1], timeoutMs: 60_000, sleep: noWait }))
          .toBeRejectedWith(jasmine.objectContaining({ code: 'unavailable' }));
        expect(calls).toBe(3);
      });

      it('never retries an error that would fail the same way again', async () => {
        let calls = 0;
        await expectAsync(retryRead(async () => { calls++; throw err('permission-denied'); }, { delaysMs: [1, 1], timeoutMs: 60_000, sleep: noWait }))
          .toBeRejectedWith(jasmine.objectContaining({ code: 'permission-denied' }));
        expect(calls).toBe(1);
      });

      it('a stalled read settles at the deadline, and if it lands afterwards the late value is handed over', async () => {
        let land!: (v: string) => void;
        const late: string[] = [];
        const p = retryRead(() => new Promise<string>(r => { land = r; }), { delaysMs: [1, 1], timeoutMs: 20, onLate: v => late.push(v) });
        await expectAsync(p).toBeRejectedWith(jasmine.any(ReadTimeoutError));
        await expectAsync(p).toBeRejectedWith(jasmine.objectContaining({ code: 'deadline-exceeded' }));
        land('late data');
        await new Promise(r => setTimeout(r, 0));
        expect(late).toEqual(['late data']);
      });

      it('starts no new attempt once the deadline has passed during a wait', async () => {
        let calls = 0;
        const p = retryRead(async () => { calls++; throw err('unknown'); }, { delaysMs: [60, 60], timeoutMs: 20 });
        await expectAsync(p).toBeRejectedWith(jasmine.any(ReadTimeoutError));
        await new Promise(r => setTimeout(r, 80));
        expect(calls).toBe(1);
      });

      it('a read on time never calls onLate', async () => {
        const late: any[] = [];
        expect(await retryRead(async () => 7, { delaysMs: [], timeoutMs: 1000, onLate: v => late.push(v) })).toBe(7);
        expect(late).toEqual([]);
      });
    });
  });

  // ===============================================================================================
  // WSU-19 — CSV and dates
  // ===============================================================================================
  describe('WSU-19 CSV and dates', () => {
    it('emits a header row followed by one row per record', () => {
      const csv = createCsvContent([{ Name: 'Ada', Days: 3 }, { Name: 'Grace', Days: 4 }]);
      expect(csv.split('\n')).toEqual(['Name,Days', 'Ada,3', 'Grace,4']);
    });

    it('quotes only the text cells that need it, doubling inner quotes', () => {
      const csv = createCsvContent([{ A: 'a,b', B: 'say "hi"', C: 'line\nbreak', D: 'plain', E: 5 }]);
      expect(csv).toBe('A,B,C,D,E\n"a,b","say ""hi""","line\nbreak",plain,5');
    });

    it('returns an empty string for no data', () => {
      expect(createCsvContent([])).toBe('');
    });

    it('DEFECT (pinned): the header comes from the FIRST row only', () => {
      // A row carrying a key the first row lacks loses that column entirely, and a row missing a key
      // emits an empty cell with no complaint. An export that silently drops a column is worse than
      // one that fails: nobody re-runs it.
      const csv = createCsvContent([{ A: 1 }, { A: 2, B: 'lost' }]);
      expect(csv).toBe('A\n1\n2');
    });

    it('formats a date as dd Mon yyyy', () => {
      expect(formatDate(new Date(2026, 4, 18))).toBe('18 May 2026');
      expect(formatDate({ toDate: () => new Date(2026, 4, 18) })).toBe('18 May 2026');
    });

    it('renders nothing for a missing date', () => {
      expect(formatDate(null)).toBe('');
      expect(formatDate(undefined)).toBe('');
    });

    it('formatDateTime adds the clock time to the same day format (completed steps are moments)', () => {
      expect(formatDateTime(new Date(2026, 8, 15, 20, 5))).toBe('15 Sept 2026, 8:05 pm');
      expect(formatDateTime({ toDate: () => new Date(2026, 8, 15, 9, 0) })).toBe('15 Sept 2026, 9:00 am');
      expect(formatDateTime(null)).toBe('');
      expect(formatDateTime('not a date')).toBe('');
    });

    it('DEFECT (pinned): a broken timestamp is swallowed into an empty string', () => {
      // A doc whose date field is corrupt renders exactly like one that has no date, so nothing on
      // screen or in the export distinguishes "never enrolled properly" from "enrolment date is
      // garbage" — and the try/catch means it is never logged either.
      expect(formatDate({ toDate: () => { throw new Error('bad doc'); } })).toBe('');
    });
  });

  // ────────────────────────────────────────────────────────────────────────────────────────────
  // Side-panel name search.
  // ────────────────────────────────────────────────────────────────────────────────────────────
  describe('filterParticipantsByText (side panel: name or email)', () => {
    const people = [
      { name: 'Anita Rao', email: 'anita@mail.test' }, { name: 'Bala', email: 'b.krishnan@work.test' }, { name: 'Chitra', email: '' },
    ];
    const texts = (p: any) => [p.name, p.email];
    it('matches the name or the email, any case, the whole term', () => {
      expect(filterParticipantsByText(people, 'anita', texts).length).toBe(1);
      expect(filterParticipantsByText(people, 'KRISHNAN@', texts).map(p => p.name)).toEqual(['Bala']);
      expect(filterParticipantsByText(people, 'mail.test', texts).map(p => p.name)).toEqual(['Anita Rao']);
      expect(filterParticipantsByText(people, 'rao anita', texts)).toEqual([]);
    });
    it('empty keeps everyone (a copy); missing texts never throw', () => {
      const out = filterParticipantsByText(people, '  ', texts);
      expect(out).toEqual(people);
      expect(out).not.toBe(people);
      expect(filterParticipantsByText(null, 'x', texts)).toEqual([]);
      expect(filterParticipantsByText([{}], 'x', () => [undefined, null])).toEqual([]);
    });
  });

  describe('filterParticipantsByName', () => {
    const people = [
      { name: 'Anita Rao' }, { name: 'Bala Krishnan' }, { name: 'anita sharma' }, { name: 'Chitra' },
    ];
    const nameOf = (p: any) => p.name;

    it('matches anywhere in the name, ignoring case', () => {
      expect(filterParticipantsByName(people, 'anita', nameOf).map(nameOf))
        .toEqual(['Anita Rao', 'anita sharma']);
      expect(filterParticipantsByName(people, 'KRISHNAN', nameOf).map(nameOf)).toEqual(['Bala Krishnan']);
      // 'Chitra' is NOT a match — it contains "itr", not "ita". A mid-name substring hit:
      expect(filterParticipantsByName(people, 'ita', nameOf).map(nameOf))
        .toEqual(['Anita Rao', 'anita sharma']);
      expect(filterParticipantsByName(people, 'hit', nameOf).map(nameOf)).toEqual(['Chitra']);
    });

    it('returns EVERYTHING for an empty or whitespace-only term', () => {
      // A cleared box must show the whole list again, and a stray space must not empty the panel.
      expect(filterParticipantsByName(people, '', nameOf).length).toBe(4);
      expect(filterParticipantsByName(people, '   ', nameOf).length).toBe(4);
      expect(filterParticipantsByName(people, null, nameOf).length).toBe(4);
      expect(filterParticipantsByName(people, undefined, nameOf).length).toBe(4);
    });

    it('trims the term, so a trailing space still finds the person', () => {
      expect(filterParticipantsByName(people, '  bala  ', nameOf).map(nameOf)).toEqual(['Bala Krishnan']);
    });

    it('returns nothing when nobody matches', () => {
      expect(filterParticipantsByName(people, 'zzz', nameOf)).toEqual([]);
    });

    it('keeps the order it was given', () => {
      expect(filterParticipantsByName(people, 'a', nameOf).map(nameOf))
        .toEqual(['Anita Rao', 'Bala Krishnan', 'anita sharma', 'Chitra']);
    });

    it('treats a missing or non-string name as no match rather than throwing', () => {
      // The panel's entries come from several builders; one that omits `name` must not crash the
      // search for everybody else.
      const ragged = [{ name: 'Anita' }, {}, { name: null }, { name: 42 }] as any[];
      expect(() => filterParticipantsByName(ragged, 'a', (p: any) => p.name)).not.toThrow();
      expect(filterParticipantsByName(ragged, 'a', (p: any) => p.name).length).toBe(1);
    });

    it('survives an empty or absent list', () => {
      expect(filterParticipantsByName([], 'a', nameOf)).toEqual([]);
      expect(filterParticipantsByName(null, 'a', nameOf)).toEqual([]);
      expect(filterParticipantsByName(undefined, null, nameOf)).toEqual([]);
    });

    it('returns a copy, so the caller cannot mutate the source list', () => {
      const out = filterParticipantsByName(people, '', nameOf);
      out.push({ name: 'Injected' });
      expect(people.length).toBe(4);
    });
  });

  // ────────────────────────────────────────────────────────────────────────────────────────────
  // Evergreen "days remaining" — shown per profile in the Extended Participants dialog.
  // ────────────────────────────────────────────────────────────────────────────────────────────
  describe('daysRemaining', () => {
    // A fixed "now" so these never drift. Mid-afternoon, deliberately not midnight.
    const now = new Date(2026, 9, 8, 15, 30, 0).getTime();
    // extenduntill is stored at 23:59 on the chosen day.
    const until = (y: number, m: number, d: number, h = 23, min = 59) => new Date(y, m, d, h, min).getTime();

    it('counts today as the LAST day, not zero days gone', () => {
      expect(daysRemaining(until(2026, 9, 8), now)).toBe(0);
    });

    it('counts whole calendar days ahead', () => {
      expect(daysRemaining(until(2026, 9, 9), now)).toBe(1);
      expect(daysRemaining(until(2026, 9, 20), now)).toBe(12);
    });

    it('ignores the time of day on both sides — only the calendar day counts', () => {
      // The whole reason this is day-based: an hours-based count would call 23:59 tomorrow "1"
      // but 00:01 tomorrow "0", when both are the same number of days away.
      expect(daysRemaining(until(2026, 9, 9, 0, 1), now)).toBe(1);
      expect(daysRemaining(until(2026, 9, 9, 23, 59), now)).toBe(1);
      const earlyNow = new Date(2026, 9, 8, 0, 5, 0).getTime();
      const lateNow = new Date(2026, 9, 8, 23, 50, 0).getTime();
      expect(daysRemaining(until(2026, 9, 9), earlyNow)).toBe(1);
      expect(daysRemaining(until(2026, 9, 9), lateNow)).toBe(1);
    });

    it('goes negative once the access has lapsed', () => {
      expect(daysRemaining(until(2026, 9, 7), now)).toBe(-1);
      expect(daysRemaining(until(2026, 8, 28), now)).toBe(-10);
    });

    it('crosses a month and a year boundary correctly', () => {
      expect(daysRemaining(until(2026, 10, 1), now)).toBe(24);   // 8 Oct → 1 Nov
      expect(daysRemaining(until(2027, 0, 1), now)).toBe(85);    // 8 Oct 2026 → 1 Jan 2027
    });

    it('returns null when there is nothing to count to', () => {
      expect(daysRemaining(null, now)).toBeNull();
      expect(daysRemaining(undefined, now)).toBeNull();
      expect(daysRemaining(NaN, now)).toBeNull();
      expect(daysRemaining(Infinity, now)).toBeNull();
      expect(daysRemaining('2026-10-09' as any, now)).toBeNull();
    });
  });

  describe('daysRemainingLabel', () => {
    it('reads as a person would say it', () => {
      expect(daysRemainingLabel(12)).toBe('12 days left');
      expect(daysRemainingLabel(2)).toBe('2 days left');
      expect(daysRemainingLabel(1)).toBe('1 day left');   // singular
      expect(daysRemainingLabel(0)).toBe('Last day');
    });

    it('says Expired rather than a negative number of days', () => {
      expect(daysRemainingLabel(-1)).toBe('Expired');
      expect(daysRemainingLabel(-99)).toBe('Expired');
    });

    it('says nothing at all when there is no date', () => {
      // '' and not 'Expired': a participant with no extension has not expired, there is just
      // nothing to show. The template hides the pill on an empty string.
      expect(daysRemainingLabel(null)).toBe('');
      expect(daysRemainingLabel(undefined)).toBe('');
    });
  });
});
