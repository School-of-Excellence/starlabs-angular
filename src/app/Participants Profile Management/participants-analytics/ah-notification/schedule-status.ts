// A scheduled notification that was never sent (2026-12-18, plan specs/plans/2026-12-18-scheduled-notifications.md).
//
// The cloud function's 5-minute job (cloud-function functions/components/scheduled-notifications.js) sends a scheduled
// notification at the first run after its time, catching up to 30 minutes late. Anything later than that is left
// unsent, so the saved table marks it "Missed" and the admin re-schedules it or turns it off.

/** Same as CATCH_UP_MINUTES in the cloud function. */
export const MISSED_AFTER_MINUTES = 30;

function toDate(value: any): Date | null {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate();
  if (value instanceof Date) return value;
  if (typeof value.seconds === 'number') return new Date(value.seconds * 1000);
  const d = new Date(value);
  return isNaN(d.getTime()) ? null : d;
}

/** When a saved notification was due, if it is still scheduled, not sent, and past the catch-up time; else null. */
export function missedDueAt(row: any, now: Date = new Date()): Date | null {
  if (!row || row.schedule !== true || row.sent === true) return null;
  const due = toDate(row.scheduledat);
  if (!due) return null;
  return now.getTime() - due.getTime() > MISSED_AFTER_MINUTES * 60 * 1000 ? due : null;
}

/** A saved notification's state in the dialog's Saved list (2026-12-18 redesign). */
export type SavedKind = 'scheduled' | 'missed' | 'sent' | 'saved';
export interface SavedStatus { kind: SavedKind; at: Date | null; }

/**
 * Missed (scheduled, unsent, past the catch-up time) → Scheduled (still waiting or about to go) → Sent (the job sent
 * it; `sentat`) → Saved (only saved; sending one from the list does not mark it).
 */
export function savedStatus(row: any, now: Date = new Date()): SavedStatus {
  const missed = missedDueAt(row, now);
  if (missed) return { kind: 'missed', at: missed };
  if (row?.schedule === true && row?.sent !== true) return { kind: 'scheduled', at: toDate(row.scheduledat) };
  if (row?.sent === true) return { kind: 'sent', at: toDate(row.sentat) };
  return { kind: 'saved', at: null };
}

/** The stored date as a Date (Firestore Timestamp, Date, or seconds object), or null. */
export function asDate(value: any): Date | null {
  return toDate(value);
}
