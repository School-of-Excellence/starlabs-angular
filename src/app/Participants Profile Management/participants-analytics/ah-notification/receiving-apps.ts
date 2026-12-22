// Which apps a push notification goes to (operator 2026-12-18: checkboxes instead of one choice).
//
// Stored as ONE text value in `receivingapp`, so the ~20 screens that open the notification dialog pass it on
// unchanged and the record keeps its old shape:
//   one app        -> that app, e.g. 'eiflixapp' (as before)
//   all three      -> 'all' (as before)
//   two apps       -> the two joined by a comma, in the order below, e.g. 'breakthroughsapp,eiflixapp'
// The cloud function notifyMobileApp reads the same three forms (cloud-function functions/components/communication.js).

export interface ReceivingAppChoice { value: string; label: string; }

/** Every app a notification can go to, in the order they are shown and stored. */
export const RECEIVING_APPS: ReceivingAppChoice[] = [
  { value: 'breakthroughsapp', label: 'Breakthroughs' },
  { value: 'eiflixapp', label: 'EiFlix' },
  { value: 'solarvoiceapp', label: 'Solar Voice' },
];

const KNOWN = RECEIVING_APPS.map(a => a.value);

/** The stored text (or nothing) as a list of apps, in the order above. Nothing stored means Breakthroughs, as before. */
export function receivingAppsFrom(value: unknown): string[] {
  if (value === null || value === undefined || value === '') return ['breakthroughsapp'];
  const text = Array.isArray(value) ? value.join(',') : String(value);
  if (text.trim() === 'all') return [...KNOWN];
  const picked = new Set(text.split(',').map(s => s.trim()));
  const apps = KNOWN.filter(a => picked.has(a));
  return apps.length ? apps : ['breakthroughsapp'];
}

/** The list of ticked apps as the stored text. '' when none is ticked (the dialog does not send then). */
export function receivingAppText(apps: string[]): string {
  const list = KNOWN.filter(a => apps.includes(a));
  if (!list.length) return '';
  if (list.length === KNOWN.length) return 'all';
  return list.join(',');
}
