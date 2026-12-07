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
