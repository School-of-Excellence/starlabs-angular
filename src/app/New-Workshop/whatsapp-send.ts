import { WhatsappPerson, whatsappParticipants } from './whatsapp-people';

/**
 * Sending a WhatsApp message now (2026-12-22): everyone, in batches, through `workshopprogressmessage`, and what became of each
 * of them. The Send WhatsApp dialog shows it while it happens. No browser and no Firebase in here: the calls come in.
 *
 * sent = WATI accepted it, failed = it was refused, held = on delivery hold and skipped, unsure = no answer came back, so they
 * may have it. With the people never tried (`runLeft`) they always add up to the total.
 */
export const WHATSAPP_BATCH = 200;
const PAUSE = 1000;

export interface NotSent {
  name: string;
  phone: string;
  reason: string;
}

interface Counts {
  sent: number;
  failed: number;
  held: number;
  unsure: number;
  /** Who did not get it, or may not have, and why. */
  who: NotSent[];
}

export interface WhatsappRun extends Counts {
  total: number;
  /** Who is on the way right now, counted from 1; null between two batches and at the end. */
  now: { from: number; to: number } | null;
  ended: boolean;
}

export interface WhatsappSend {
  template: string;
  params: { name: string; value: string }[];
  people: WhatsappPerson[];
}

export interface SendCalls {
  post: (body: object) => Promise<any>;
  pause: (ms: number) => Promise<void>;
  /** Asked before every batch: true leaves the rest unsent. */
  stopped: () => boolean;
  show: (run: WhatsappRun) => void;
}

const count = (value: any): number | undefined => (typeof value === 'number' && value >= 0 ? value : undefined);
const say = (value: any) => (typeof value === 'string' && !/^\s*</.test(value) ? value.trim().slice(0, 300) : '');
const all = (people: WhatsappPerson[], reason: string): NotSent[] => people.map(p => ({ name: p.name, phone: p.phonenumber, reason }));

/** The function answered 200. WATI refusing people is part of that answer. */
export function readAnswer(answer: any, people: WhatsappPerson[]): Counts {
  const size = people.length;
  const held = Math.min(size, count(answer?.heldCount) ?? 0);
  const failed = Math.min(size - held, count(answer?.failureCount) ?? 0);
  // `??`, never `||`: 0 sent is an answer, not a missing one.
  const sent = Math.min(size - held - failed, count(answer?.successCount) ?? size);
  const heldIds = new Set<string>(Array.isArray(answer?.heldProfileIds) ? answer.heldProfileIds : []);
  const refused: any[] = Array.isArray(answer?.watiErrors) ? answer.watiErrors : [];
  return {
    sent, failed, held, unsure: size - held - failed - sent,
    who: [
      ...refused.map(r => ({ name: say(r?.name) || 'Someone WATI did not name', phone: say(r?.phone), reason: say(r?.reason) || 'WATI gave no reason' })),
      ...all(people.filter(p => heldIds.has(p.profileid)), 'On hold'),
    ],
  };
}

/**
 * The call failed. When the function, the server or WATI said no, nobody in the batch got it. When nothing came back (connection lost,
 * the function cut off, WATI silent) nobody knows, and calling that "failed" would invite sending it twice.
 */
export function readFailure(error: any, people: WhatsappPerson[]): Counts {
  const status = Number(error?.status) || 0, body = error?.error;
  const reason = [body?.reason, body?.error, body?.message, body].map(say).find(Boolean) ?? '';
  const no = (code: number) => code >= 400 && code < 500 && code !== 408;
  // The function answers 500 for anything that went wrong at WATI and passes on WATI's own status, none when WATI did not answer. With
  // nobody counted as failed it stopped before it asked WATI.
  const refused = no(status) || (status >= 500 && (count(body?.failureCount) === 0 || no(Number(body?.errorStatus))));
  const held = Math.min(people.length, count(body?.heldCount) ?? 0);
  if (!refused) return { sent: 0, failed: 0, held, unsure: people.length - held, who: all(people, 'No answer came back') };
  return { sent: 0, failed: people.length - held, held, unsure: 0, who: all(people, reason || `The server refused it (${status})`) };
}

/** Never throws: whatever happens to a batch is in the run, and the next one is still tried. */
export async function sendWhatsapp({ template, params, people }: WhatsappSend, calls: SendCalls): Promise<WhatsappRun> {
  const batches = Math.ceil(people.length / WHATSAPP_BATCH);
  let run: WhatsappRun = { total: people.length, sent: 0, failed: 0, held: 0, unsure: 0, who: [], now: null, ended: false };
  const show = (change: Partial<WhatsappRun>) => calls.show(run = { ...run, ...change });
  show({});
  for (let i = 0; i < batches && !calls.stopped(); i++) {
    if (i) await calls.pause(PAUSE);
    if (calls.stopped()) break;
    const from = i * WHATSAPP_BATCH, batch = people.slice(from, from + WHATSAPP_BATCH);
    show({ now: { from: from + 1, to: from + batch.length } });
    const got = await calls.post({
      type: 'whatsapp', templateName: template, participants: whatsappParticipants(batch, params),
      chunkInfo: { chunkIndex: i + 1, totalChunks: batches, chunkSize: batch.length },
    }).then(answer => readAnswer(answer, batch), error => readFailure(error, batch));
    show({
      now: null, sent: run.sent + got.sent, failed: run.failed + got.failed, held: run.held + got.held, unsure: run.unsure + got.unsure,
      who: [...run.who, ...got.who],
    });
  }
  show({ now: null, ended: true });
  return run;
}

/** Still to go; at the end: never tried, because the send was stopped. */
export const runLeft = (r: WhatsappRun) => r.total - r.sent - r.failed - r.held - r.unsure;

/** The headline of a run and the line under it. */
export function runText(r: WhatsappRun): { tone: 'busy' | 'ok' | 'part' | 'bad'; title: string; line: string } {
  const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`, left = runLeft(r);
  if (!r.ended) return { tone: 'busy', title: `Sending to ${people(r.total)}`, line: 'Keep this window open until it is done. It can take a minute.' };
  if (r.sent === r.total) return { tone: 'ok', title: r.total === 1 ? 'Message sent' : `All ${r.total} messages sent`, line: 'Nothing more to do here.' };
  const not = r.failed + r.held + left, nobody = !r.sent && !r.unsure;
  const counts = [`${r.sent} sent`, not ? `${not} not sent` : '', r.unsure ? `${r.unsure} not confirmed` : ''].filter(Boolean).join(', ');
  const line = [
    r.unsure ? `No answer came back for ${people(r.unsure)}, so they may have it. Look in WATI before you send it again.` : '',
    r.sent && !r.unsure && !left ? 'Everyone else has it.' : '',
    r.held ? `${people(r.held)} ${r.held === 1 ? 'is' : 'are'} on hold, so WhatsApp was skipped for them.` : '',
    left ? `The other ${people(left)} ${left === 1 ? 'was' : 'were'} never tried.` : '',
  ].filter(Boolean).join(' ');
  return { tone: nobody ? 'bad' : 'part', title: left ? `Stopped: ${counts}` : nobody ? 'Nobody got this message' : counts, line: line || 'Nothing went out.' };
}
