import { inject, Injectable, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Auth } from '@angular/fire/auth';
import { doc, Firestore, getDoc } from '@angular/fire/firestore';
import { firstValueFrom, timeout } from 'rxjs';
import { environment } from '../../environments/environment';
import { cancelMessage, FunctionAnswer, listDays, MessageForLater, RecentlyDone, ScheduleAnswer, scheduleMessage, stillWaiting, Waiting, WatiCalls } from './whatsapp-schedule';

/** The function that sends, schedules and cancels. The staging project has no functions of its own and uses production's. */
export const WHATSAPP_FUNCTION = `https://us-central1-${environment.firebase.projectId.replace('launch-your-legacy-development', 'fir-sample-aae4a')}.cloudfunctions.net/workshopprogressmessage`;

const PAGE = 100;            // WATI's most
const PAGES = 10;
const COUNTED = 20;          // messages whose people are counted: one request each

/**
 * WhatsApp messages that go out later. The list comes straight from WATI, with the settings the template list is read with;
 * scheduling and cancelling go through the function that also sends. Nothing is kept on our side.
 */
@Injectable({ providedIn: 'root' })
export class WhatsappScheduleService {
  private readonly firestore = inject(Firestore);
  private readonly http = inject(HttpClient);
  private readonly auth = inject(Auth);

  /** WhatsApp is set up here. Until that is known there is nothing to show. */
  readonly on = signal(false);
  readonly waiting = signal<Waiting[]>([]);
  readonly loading = signal(false);
  readonly failed = signal(false);
  /** WATI has more broadcasts in these days than are read. */
  readonly cut = signal(false);

  private readonly done = new RecentlyDone();
  private readonly counts = new Map<string, number>();
  private asked = 0;
  private shown = 0;

  /** Reads the list again. Never throws: `failed` says so. */
  async load(): Promise<void> {
    const turn = ++this.asked;
    this.loading.set(true);
    let failed = false;
    try {
      const calls = await this.calls();
      if (calls) await calls.waiting();
    } catch (error) {
      failed = true;
      console.warn('Could not read the scheduled WhatsApp messages:', (error as Error)?.message);
    }
    if (turn !== this.asked) return;
    this.failed.set(failed);
    this.loading.set(false);
  }

  /** How many people the soonest messages go to; WATI's list leaves that out. */
  async count(): Promise<void> {
    const config = await this.config().catch(() => null);
    if (!config) return;
    const unknown = this.waiting().filter(w => w.people === null && !this.counts.has(w.id))
      .sort((a, b) => a.at.getTime() - b.at.getTime()).slice(0, COUNTED);
    await Promise.all(unknown.map(async w => {
      const body = await this.read(`${config.list}/${encodeURIComponent(w.id)}`, config.token).catch(() => null);
      if (body) this.counts.set(w.id, Number(body.statistics?.total_recipients) || 0);
    }));
    this.waiting.update(all => this.counted(all));
  }

  /** Hands a message to WATI. Never throws: whatever happened comes back as a sentence. */
  async schedule(message: MessageForLater): Promise<ScheduleAnswer> {
    const no = (reason: string): ScheduleAnswer => ({ ok: false, reason, people: 0, leftOut: 0, made: [] });
    // Also when the dialog was closed and opened again meanwhile.
    if (!this.done.begin(message)) return no('This message was handed over a moment ago and is not confirmed yet. Look under Scheduled in a few minutes, or give this one another name.');
    const calls = await this.calls().catch(() => null);
    const answer = calls ? await scheduleMessage(message, calls) : no('The WhatsApp settings could not be read, so nothing was scheduled. Try again.');
    this.done.end(message, answer);
    for (const m of answer.made) if (m.people) this.counts.set(m.id, m.people);
    this.waiting.update(all => [...all.filter(w => !answer.made.some(m => m.id === w.id)), ...answer.made]);
    return answer;
  }

  async cancel(message: Waiting): Promise<{ ok: boolean; reason: string }> {
    const calls = await this.calls().catch(() => null);
    if (!calls) return { ok: false, reason: 'The WhatsApp settings could not be read, so nothing was cancelled. Try again.' };
    const answer = await cancelMessage(message, this.done.isListed(message.id), calls);
    if (answer.ok) {
      this.done.cancel(message);
      this.waiting.update(all => all.filter(w => w.id !== message.id));
    }
    return answer;
  }

  /** Where WATI is and the key; null when WhatsApp is not set up here. */
  private async config(): Promise<{ list: string; token: string } | null> {
    const saved = (await getDoc(doc(this.firestore, 'classify', 'wati'))).data()?.['101723'];
    if (!saved?.endpoint || !saved?.watitoken) return null;
    this.on.set(true);
    // the address without the account number: that is how WATI's newer calls, the list among them, want it
    return { list: `${new URL(String(saved.endpoint).trim()).origin}/api/ext/v3/broadcasts`, token: String(saved.watitoken).trim() };
  }

  private async calls(): Promise<WatiCalls | null> {
    const config = await this.config();
    if (!config) return null;
    return {
      now: () => new Date(),
      pause: ms => new Promise(done => setTimeout(done, ms)),
      waiting: () => this.fresh(config.list, config.token),
      schedule: message => this.ask('create', {
        templateName: message.template, broadcastName: message.name, scheduledAt: message.at.toISOString(), customParams: message.params, participants: message.people,
      }),
      cancel: id => this.ask('cancel', { id }),
    };
  }

  private async fresh(list: string, token: string): Promise<Waiting[]> {
    const turn = ++this.shown, now = new Date(), { from, to } = listDays(now);
    const page = async (number: number) => {
      const days = new URLSearchParams({ date_from: from, date_to: to, page_number: String(number), page_size: String(PAGE) });
      const body = await this.read(`${list}?${days}`, token);
      if (!Array.isArray(body?.broadcasts)) throw new Error('WATI answered without a list');
      return body as { broadcasts: any[]; total?: number };
    };
    const first = await page(1), pages = Math.ceil((Number(first.total) || 0) / PAGE);
    const rest = await Promise.all(Array.from({ length: Math.max(0, Math.min(pages, PAGES) - 1) }, (_, i) => page(i + 2)));

    // Two pages can carry the same one when something is made in between.
    const inWati = [...new Map(stillWaiting([first, ...rest].flatMap(p => p.broadcasts), now).map(w => [w.id, w])).values()];
    const all = this.counted(this.done.merge(inWati));
    for (const w of all) if (w.people) this.counts.set(w.id, w.people);
    if (turn === this.shown) {   // a slower, older answer does not replace a newer one
      this.waiting.set(all);
      this.cut.set(pages > PAGES);
    }
    return all;
  }

  private counted(all: Waiting[]): Waiting[] {
    return all.map(w => ({ ...w, people: w.people ?? (this.counts.get(w.id) || null) }));
  }

  /** One question to WATI. Reading only: whatever changes something goes through `ask`. */
  private read(url: string, token: string): Promise<any> {
    return firstValueFrom(this.http.get<any>(url, { headers: { Authorization: `Bearer ${token}` } }).pipe(timeout(30_000)));
  }

  /** One request to the function. Never throws. */
  private async ask(action: 'create' | 'cancel', more: object): Promise<FunctionAnswer> {
    const nothing = action === 'create' ? 'out' : 'in';   // refused before anything happened
    try {
      const token = await this.auth.currentUser?.getIdToken();
      const answer = await firstValueFrom(this.http.post<FunctionAnswer>(WHATSAPP_FUNCTION, { type: 'whatsapp-schedule', action, ...more }, { headers: { Authorization: `Bearer ${token ?? ''}` } }));
      return answer?.state ? answer : { state: 'unsure', reason: '' };
    } catch (error: any) {
      console.warn(`WhatsApp schedule, ${action}: ${error?.status || 'no answer'}`);
      if (error?.error?.state) return error.error;
      // The function of before this feature answers "Invalid type".
      return error?.status === 400 ? { state: nothing, reason: 'Scheduling is not switched on yet.' } : { state: 'unsure', reason: '' };
    }
  }
}
