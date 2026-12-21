import { getAuth } from '@angular/fire/auth';
import { doc, Firestore, GeoPoint, Timestamp } from '@angular/fire/firestore';
import { environment } from '../../../environments/environment';
import { runQueryUrl } from '../../New-Workshop/workshop-access/participant-directory-light';

/**
 * Plain REST reads for opening the dashboard quickly (2026-12-21). Same documents, same security rules (the signed-in
 * user's token), same billed reads as the SDK. Same approach as opportunities-dashboard/opportunities-light-read.ts.
 */

/**
 * Every `participant metadata` field this dashboard reads. The client SDK always downloads whole documents, which made
 * opening the dashboard slow; REST `runQuery` takes a field mask. A NEW FIELD USED ON THE PAGE MUST BE ADDED HERE,
 * otherwise it reads as empty.
 */
export const PARTICIPANT_FIELDS = [
    'name', 'profileid', 'phonenumber', 'participantmode', 'customerstatus', 'financialstatus',
    'pp_totalpaid', 'pp_totalpurchasevalue', 'activeproduct', 'consumedproducts', 'activejourney',
    'lastpaymentdate', 'lastpayment', 'onboardedtime', 'initiatedtime', 'generalnotes',
];

const TIMEOUT_MS = 90_000;
type MakeRef = (path: string) => any;

/** REST value → what the SDK would have given (dates stay Timestamps, references real DocumentReferences). */
function decodeValue(v: any, ref: MakeRef): any {
    if (!v) return null;
    if ('stringValue' in v) return v.stringValue;
    if ('booleanValue' in v) return v.booleanValue;
    if ('integerValue' in v) return Number(v.integerValue);
    if ('doubleValue' in v) return Number(v.doubleValue);
    if ('timestampValue' in v) return Timestamp.fromDate(new Date(v.timestampValue));
    if ('referenceValue' in v) return ref(v.referenceValue.split('/documents/')[1]);
    if ('arrayValue' in v) return (v.arrayValue.values ?? []).map((x: any) => decodeValue(x, ref));
    if ('mapValue' in v) return decodeFields(v.mapValue.fields, ref);
    if ('geoPointValue' in v) return new GeoPoint(v.geoPointValue.latitude ?? 0, v.geoPointValue.longitude ?? 0);
    return null;
}

function decodeFields(fields: any, ref: MakeRef): any {
    const out: any = {};
    for (const key of Object.keys(fields ?? {})) out[key] = decodeValue(fields[key], ref);
    return out;
}

/** One plain read. Throws on any failure (refused, timeout, odd answer): the caller falls back to the SDK. */
async function lightQuery(db: Firestore, structuredQuery: any): Promise<any[]> {
    const user = getAuth(db.app).currentUser;
    const projectId = db.app.options.projectId;
    if (!user || !projectId) throw new Error('not signed in yet');
    const token = await user.getIdToken();
    const env = environment as any;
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
        const failed = rows.find((row: any) => row?.error);
        if (failed) throw new Error(failed.error.message || 'runQuery failed');
        const ref: MakeRef = path => doc(db, path);
        return rows.filter((row: any) => row?.document)
            .map((row: any) => ({ ...decodeFields(row.document.fields, ref), id: row.document.name.split('/').pop() }));
    } finally {
        clearTimeout(timer);
    }
}

/** Every participant with a name, only PARTICIPANT_FIELDS, by name. */
export const lightParticipants = (db: Firestore): Promise<any[]> => lightQuery(db, {
    from: [{ collectionId: 'participant metadata' }],
    select: { fields: PARTICIPANT_FIELDS.map(fieldPath => ({ fieldPath })) },
    orderBy: [{ field: { fieldPath: 'name' }, direction: 'ASCENDING' }],
});

const whereIn = (collectionId: string, fieldPath: string, values: any[]) => ({
    from: [{ collectionId }],
    where: { fieldFilter: { field: { fieldPath }, op: 'IN', value: { arrayValue: { values } } } },
});

/**
 * Enrolments / appointments: whole documents (their fields are used all over the page), but without the SDK's local
 * cache. On a slow computer the SDK spends far longer sorting thousands of rows into that cache than downloading them.
 * At most 30 ids per call.
 */
export const lightEnrolments = (db: Firestore, productIds: string[]): Promise<any[]> => {
    const root = `projects/${db.app.options.projectId}/databases/(default)/documents/products/`;
    return lightQuery(db, whereIn('participantsproduct', 'productref', productIds.map(id => ({ referenceValue: root + id }))));
};
export const lightAppointments = (db: Firestore, enrolmentIds: string[]): Promise<any[]> =>
    lightQuery(db, whereIn('appointments', 'participantproductid', enrolmentIds.map(id => ({ stringValue: id }))));
