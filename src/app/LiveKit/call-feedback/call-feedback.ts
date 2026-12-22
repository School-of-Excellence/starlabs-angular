// Specialist feedback after an OpenVidu call (plan 2026-12-05-specialist-call-feedback, operator 2026-12-05).
// Only a room host is asked, when they leave (Leave / End call for all / another host ended it) after being in
// the call for at least a minute. The answer is stored on the room doc: openviduroom/<roomId>.feedback.<hostId>.
// A host who leaves, rejoins and leaves again is asked again with the earlier answer filled in.

/** What a specialist can tick when the call was not good (asked only for rating ≤ ISSUES_UP_TO). */
export const CALL_ISSUES = [
  { key: 'cant_hear_participant', label: "Couldn't hear the participant" },
  { key: 'participant_cant_hear_me', label: "Participant couldn't hear me" },
  { key: 'choppy_audio', label: 'Choppy or robotic audio' },
  { key: 'echo', label: 'Echo' },
  { key: 'video_froze', label: 'Video froze' },
  { key: 'participant_dropped', label: 'Participant dropped' },
  { key: 'participant_couldnt_join', label: "Participant couldn't join" },
  { key: 'other', label: 'Other' },
] as const;

export type CallIssue = typeof CALL_ISSUES[number]['key'];

/** Ratings at or below this ask "what went wrong". */
export const ISSUES_UP_TO = 3;

/** Minimum time in the call (this page) before the form is shown. */
export const MIN_CALL_MS = 60_000;

/** What the form returns. */
export interface CallFeedbackAnswers {
  rating: number;
  issues: string[];
  comment: string;
}

/** True when this person should get the form: a room host, connected on this page for at least a minute. */
export function shouldAskFeedback(isRoomHost: boolean, firstConnectedAt: number, now: number = Date.now()): boolean {
  return isRoomHost && firstConnectedAt > 0 && now - firstConnectedAt >= MIN_CALL_MS;
}

/** Earlier answer from the room doc's feedback map, cleaned for pre-filling; null when there is none. */
export function earlierAnswers(feedback: unknown, hostId: string): CallFeedbackAnswers | null {
  const e = feedback && typeof feedback === 'object' ? (feedback as Record<string, any>)[hostId] : null;
  if (!e || typeof e !== 'object') return null;
  const rating = Number(e.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return null;
  const known = new Set<string>(CALL_ISSUES.map(i => i.key));
  return {
    rating,
    issues: Array.isArray(e.issues) ? e.issues.filter((k: unknown) => typeof k === 'string' && known.has(k)) : [],
    comment: typeof e.comment === 'string' ? e.comment : '',
  };
}

/** One host's answer, ready to show (OpenVidu Recordings screen). */
export interface FeedbackRow { hostId: string; rating: number; issues: string[]; comment: string; version: string; at: Date | null }

/** The room doc's feedback map as rows for display: valid entries only, issue keys as their labels, oldest first. */
export function feedbackRows(feedback: unknown): FeedbackRow[] {
  if (!feedback || typeof feedback !== 'object') return [];
  const label = new Map<string, string>(CALL_ISSUES.map(i => [i.key, i.label]));
  return Object.keys(feedback as object).flatMap(hostId => {
    const a = earlierAnswers(feedback, hostId);
    if (!a) return [];
    const e = (feedback as Record<string, any>)[hostId];
    const at = e.at && typeof e.at.toDate === 'function' ? e.at.toDate() : null;
    return [{ hostId, rating: a.rating, issues: a.issues.map(k => label.get(k) || k), comment: a.comment,
      version: typeof e.version === 'string' ? e.version : '', at }];
  }).sort((p, q) => (p.at?.getTime() ?? 0) - (q.at?.getTime() ?? 0));
}

/** The entry stored at feedback.<hostId> (without `at`, which the caller adds as a server timestamp).
 *  Issues are kept only for a low rating; the comment is trimmed. */
export function feedbackEntry(a: CallFeedbackAnswers, version: string): { rating: number; issues: string[]; comment: string; version: string } {
  const rating = Math.min(5, Math.max(1, Math.round(a.rating)));
  return {
    rating,
    issues: rating <= ISSUES_UP_TO ? [...new Set(a.issues)] : [],
    comment: (a.comment || '').trim(),
    version,
  };
}
