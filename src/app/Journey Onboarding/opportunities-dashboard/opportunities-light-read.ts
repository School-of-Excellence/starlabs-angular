import { environment } from '../../../environments/environment';
import { runQueryUrl } from '../../New-Workshop/workshop-access/participant-directory-light';

/**
 * Reads only the fields the dashboard uses. The client SDK always downloads whole documents, and several of these
 * collections hold large ones; REST `runQuery` takes a field mask (`select`). Same documents, same security rules
 * (the signed-in user's token), same billed reads. Same approach as participant-directory-light.ts.
 * Throws on any failure: the caller then falls back to the SDK read.
 */
export type Filter = [field: string, op: '>=' | '<' | '==' | 'in' | '!=null', value?: any];
/** The part of an SDK document snapshot the dashboard uses. */
export interface LightDoc { id: string; data(): any; }

const TIMEOUT_MS = 60_000;
const OPS = { '>=': 'GREATER_THAN_OR_EQUAL', '<': 'LESS_THAN', '==': 'EQUAL', in: 'IN' } as const;

function encode(v: any): any {
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(encode) } };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  throw new Error('Unsupported filter value');
}

function decode(v: any): any {
  if (!v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('timestampValue' in v) return new Date(v.timestampValue);
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return v.booleanValue;
  if ('referenceValue' in v) return { id: v.referenceValue.split('/').pop() };
  if ('arrayValue' in v) return (v.arrayValue.values ?? []).map(decode);
  if ('mapValue' in v) return decodeFields(v.mapValue.fields);
  return null;
}
function decodeFields(f: any): any {
  const out: any = {};
  for (const k of Object.keys(f ?? {})) out[k] = decode(f[k]);
  return out;
}

export async function lightRead(projectId: string, token: string, col: string, fields: string[], filters: Filter[]): Promise<LightDoc[]> {
  const env = environment as any;
  const parts = filters.map(([field, op, value]) => op === '!=null'
    ? { unaryFilter: { field: { fieldPath: field }, op: 'IS_NOT_NULL' } }
    : { fieldFilter: { field: { fieldPath: field }, op: OPS[op], value: encode(value) } });
  const structuredQuery: any = {
    from: [{ collectionId: col }],
    select: { fields: fields.map(fieldPath => ({ fieldPath })) },
  };
  if (parts.length) structuredQuery.where = parts.length === 1 ? parts[0] : { compositeFilter: { op: 'AND', filters: parts } };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(runQueryUrl(projectId, env.useEmulators ? env.emulators?.firestore : null), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ structuredQuery }),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rows: any = await res.json();
    if (!Array.isArray(rows)) throw new Error('Unexpected answer');
    const out: LightDoc[] = [];
    for (const row of rows) {
      if (row?.error) throw new Error(row.error.message || 'runQuery failed');
      if (!row?.document) continue;
      const data = decodeFields(row.document.fields);
      out.push({ id: row.document.name.split('/').pop(), data: () => data });
    }
    return out;
  } finally { clearTimeout(timer); }
}
