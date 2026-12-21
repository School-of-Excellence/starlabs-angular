// The workshops a communication can belong to (2026-12-21): id and title of every `workshopconfiguration` doc, for the calendar
// screen and the app bar's widget. One list for both, read when the first of them needs it.
//
// The light read: Firestore's REST runQuery with a field mask, as in workshop-access/participant-directory-light.ts. The SDK
// always downloads whole docs, and a workshop's holds all its challenges. If it fails for any reason: the SDK read.
import { Injectable, NgZone, inject } from '@angular/core';
import { Auth } from '@angular/fire/auth';
import { Firestore, collection, getDocsFromServer } from '@angular/fire/firestore';
import { environment } from '../../../environments/environment';
import { runQueryUrl } from '../workshop-access/participant-directory-light';
import { Option, WorkshopRow, workshopOptions } from './communication-calendar.model';

const COLLECTION = 'workshopconfiguration';

@Injectable({ providedIn: 'root' })
export class CommunicationWorkshopsService {
  private readonly firestore = inject(Firestore);
  private readonly auth = inject(Auth);
  private readonly zone = inject(NgZone);

  options: Option[] = [];
  /** 'failed' only while there is no list at all; a list that could not be renewed stays. */
  state: 'loading' | 'ready' | 'failed' = 'loading';

  private names = new Map<string, string>();
  private running = false;
  /** Ids that were not in the list: each makes it read again once (a workshop created meanwhile). */
  private readonly missed = new Set<string>();

  /** Reads the list if it is not there yet; `fresh`: also when it is, and the old one stays on screen meanwhile. */
  load(fresh = false): void {
    if (this.running || (this.state === 'ready' && !fresh)) return;
    this.running = true;
    if (this.state === 'failed') this.state = 'loading';
    this.read().then(rows => this.zone.run(() => {
      this.options = workshopOptions(rows);
      this.names = new Map(this.options.map(o => [o.id, o.name]));
      this.state = 'ready';
    })).catch(err => this.zone.run(() => {
      console.warn('Communication: could not read the workshops:', err);
      if (this.state !== 'ready') this.state = 'failed';
    })).finally(() => { this.running = false; });
  }

  /** The title; '' without a workshop, and while the list is not there. */
  name(id: string): string { return !id || this.state !== 'ready' ? '' : this.names.get(id) ?? 'Removed workshop'; }

  /** The workshops of what is on screen. */
  need(ids: readonly string[]): void {
    const unknown = this.state === 'ready' ? ids.filter(id => id && !this.names.has(id) && !this.missed.has(id)) : [];
    unknown.forEach(id => this.missed.add(id));
    if (unknown.length) this.load(true);
  }

  private async read(): Promise<WorkshopRow[]> {
    try {
      const token = await this.auth.currentUser?.getIdToken();
      if (token) return await this.readLight(token);
    } catch (err) {
      console.warn('Communication: light workshop read failed, reading whole documents:', err);
    }
    const snap = await getDocsFromServer(collection(this.firestore, COLLECTION));
    return snap.docs.map(d => {
      const page = d.data()['detailpage'];
      const start = page?.['workshopStartDate'];
      return { id: d.id, title: page?.['title'], start: typeof start?.toMillis === 'function' ? start.toMillis() : null, evergreen: d.data()['evergreenWorkshop'] === true };
    });
  }

  private async readLight(token: string): Promise<WorkshopRow[]> {
    const env = environment as { useEmulators?: boolean; emulators?: { firestore?: { host: string; port: number } } };
    const res = await fetch(runQueryUrl(this.firestore.app.options.projectId ?? '', env.useEmulators ? env.emulators?.firestore : null), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ structuredQuery: {
        from: [{ collectionId: COLLECTION }],
        select: { fields: ['detailpage.title', 'detailpage.workshopStartDate', 'evergreenWorkshop'].map(fieldPath => ({ fieldPath })) },
      } }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return lightRows(await res.json());
  }
}

/** The documents of a runQuery response. */
export function lightRows(body: unknown): WorkshopRow[] {
  const rows: WorkshopRow[] = [];
  for (const row of Array.isArray(body) ? body : []) {
    if (row?.error) throw new Error(row.error.message || 'runQuery failed');
    const name = row?.document?.name;
    if (typeof name !== 'string') continue;                                          // the read time, without a document
    const fields = row.document.fields ?? {};
    const page = fields.detailpage?.mapValue?.fields ?? {};
    const start = Date.parse(page.workshopStartDate?.timestampValue ?? '');
    rows.push({
      id: name.slice(name.lastIndexOf('/') + 1), title: page.title?.stringValue, start: Number.isNaN(start) ? null : start,
      evergreen: fields.evergreenWorkshop?.booleanValue === true,
    });
  }
  return rows;
}
