/** App Usage Dashboard — labels and formatting shared by the screen (no data here). */
export const TARGET = 800; // operator decision 2026-12-22: static for now

export type Group = 'used' | 'month' | 'silent' | 'noapp';
export const GK: Group[] = ['used', 'month', 'silent', 'noapp'];
export const GR: Record<Group, [string, string]> = {
  used: ['Used it this week', 'var(--g-used)'],
  month: ['Used it in the last 30 days, not this week', 'var(--g-month)'],
  silent: ['Registered, no app use in 30 days', 'var(--g-silent)'],
  noapp: ['Does not have the app', 'var(--g-noapp)'],
};
export const NEXT: Record<Group, string> = {
  used: 'Doing well. Nothing to do.',
  month: 'Send a reminder of their next step.',
  silent: 'Call, or send a strong reason to return.',
  noapp: 'Help them install by WhatsApp or a call.',
};
/** Title of the list behind every number. */
export const LIST: Record<string, string> = {
  all: 'All participants', used: 'Used the app this week', not: 'Did not use the app this week',
  month: 'Used it in the last 30 days, not this week', silent: 'Registered, no app use in 30 days', noapp: 'Does not have the app',
  app: 'Has the app', h24: 'Opened the app in the last 24 hours', d30: 'Used the app in the last 30 days', new: 'New users this week',
};

export const f = (n: number) => (n ?? 0).toLocaleString('en-IN');
export const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) + '%' : '0%');
export const pc1 = (a: number, b: number) => (b ? ((a / b) * 100).toFixed(1) + '%' : '0%');
export const pl = (n: number, w: string) => f(n) + ' ' + w + (n === 1 ? '' : 's');
export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export const csvCell = (v: unknown) => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };

const IST = 'Asia/Kolkata';
export const when = (t: number) => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: IST });
export const day = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: IST });
/** "x days ago" from a time in ms */
export const ago = (t: number | null) => {
  if (t == null) return 'No app use found';
  const d = Math.floor((Date.now() - t) / 864e5);
  return d <= 0 ? 'In the last 24 hours' : d === 1 ? '1 day ago' : d + ' days ago';
};
/** calendar month n months before the current month (IST) */
export const mon = (n: number, o: Intl.DateTimeFormatOptions = { month: 'short', year: 'numeric' }) => {
  const now = new Date(Date.now() + 330 * 60000);
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - n, 1)).toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });
};
export const rName = (r: string) => (r[0] === 'M' ? mon(+r.slice(1)) : r === '1' ? mon(0) : `${mon(+r - 1, { month: 'short' })} to ${mon(0)}`);
export const inR = (mo: number | undefined, r: string) => mo != null && (!r || (r[0] === 'M' ? mo === +r.slice(1) : mo < +r));
