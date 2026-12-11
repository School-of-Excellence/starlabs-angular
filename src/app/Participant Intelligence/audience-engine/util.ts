// Small value helpers shared by the mapping, rules and loaders.
import { ProductSubscriptionDoc } from './model';

export function dayKey(value: string | Date | null): string | null {
  if (!value) return null;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export type Dict = Record<string, any>;

// Id lists: blank and non-string entries are dropped so they never count as a product / tag / member.
export const arr = (x: unknown): string[] =>
  Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string' && v.trim() !== '') : [];
export const tsToIso = (x: any): string | null => {
  if (!x) return null;
  if (typeof x?.toDate === 'function') return x.toDate().toISOString();
  if (typeof x === 'string') return x;
  if (x instanceof Date) return x.toISOString();
  return null;
};
// A saved date as yyyy-mm-dd: day strings are kept as they are, timestamps and ISO strings become their local day.
export const toDay = (x: unknown): string | null => dayKey(tsToIso(x));
// participantsproduct docs -> what the product subscription filter needs; cancelled / shifted (any
// case) and docs without a profile id are dropped.
export const SKIPPED_PRODUCT_STATUSES = new Set(['cancelled', 'shifted']);
export function toProductSubscriptionDocs(raw: Dict[]): ProductSubscriptionDoc[] {
  return raw
    .filter((d) => typeof d['profileid'] === 'string' && d['profileid'] && !SKIPPED_PRODUCT_STATUSES.has(String(d['status'] ?? '').toLowerCase()))
    .map((d) => ({ profileid: d['profileid'], start: toDay(d['subscriptionstart']), end: toDay(d['subscriptionend']) }));
}
export const num = (x: unknown): number | null => (x == null || x === '' || Number.isNaN(Number(x)) ? null : Number(x));
export const ageFrom = (iso: string | null): number | null => {
  if (!iso) return null;
  const dob = new Date(iso);
  const now = new Date();
  let age = now.getFullYear() - dob.getFullYear();
  if (now.getMonth() < dob.getMonth() || (now.getMonth() === dob.getMonth() && now.getDate() < dob.getDate())) age--;
  return age >= 0 && age < 130 ? age : null;
};
