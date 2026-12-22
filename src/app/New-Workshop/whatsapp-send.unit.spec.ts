import { WhatsappPerson } from './whatsapp-people';
import { readAnswer, readFailure, runLeft, runText, sendWhatsapp, WHATSAPP_BATCH, WhatsappRun } from './whatsapp-send';

const person = (n: number): WhatsappPerson => ({ profileid: `p${n}`, name: `Person ${n}`, phonenumber: `+9190000${String(n).padStart(5, '0')}` });
const people = (n: number) => Array.from({ length: n }, (_, i) => person(i + 1));
const added = (c: { sent: number; failed: number; held: number; unsure: number }) => c.sent + c.failed + c.held + c.unsure;

/** A send against made-up answers, one per batch. `during` runs while a batch is on its way. */
async function trial(size: number, answers: (() => any)[], during?: (batch: number, stop: () => void) => void) {
  const bodies: any[] = [], shown: WhatsappRun[] = [], pauses: number[] = [];
  let stopped = false;
  const run = await sendWhatsapp({ template: 'day_reminder', params: [{ name: 'name', value: '{{name}}' }], people: people(size) }, {
    post: async body => { bodies.push(body); during?.(bodies.length, () => { stopped = true; }); return answers[bodies.length - 1](); },
    pause: async ms => { pauses.push(ms); },
    stopped: () => stopped,
    show: r => shown.push(r),
  });
  return { run, bodies, shown, pauses };
}
const fails = (error: any) => () => { throw error; };

describe('whatsapp-send', () => {
  it('0 sent stays 0: a refused or held batch is never "everybody"', () => {
    expect(readAnswer({ successCount: 0, failureCount: 3 }, people(3))).toEqual(jasmine.objectContaining({ sent: 0, failed: 3, held: 0 }));
    expect(readAnswer({ successCount: 0, failureCount: 0, heldCount: 3 }, people(3))).toEqual(jasmine.objectContaining({ sent: 0, failed: 0, held: 3 }));
  });

  it('the counts of a batch always add up to its people', () => {
    for (const answer of [{}, null, { successCount: 5, failureCount: 2, heldCount: 1 }, { successCount: 1 }, { successCount: 99, failureCount: 99, heldCount: 99 }, { successCount: '8' }]) {
      expect(added(readAnswer(answer, people(8)))).withContext(JSON.stringify(answer)).toBe(8);
    }
    expect(readAnswer({}, people(4)).sent).toBe(4);
  });

  it('names who was refused and who is on hold, with the reason', () => {
    const { who } = readAnswer({
      successCount: 1, failureCount: 2, heldCount: 1, heldProfileIds: ['p4', 'not-in-this-batch'],
      watiErrors: [{ phone: '+919000000002', name: 'Person 2', reason: 'Number not on WhatsApp' }, { phone: null, name: null, reason: 'x' }],
    }, people(4));
    expect(who).toEqual([
      { name: 'Person 2', phone: '+919000000002', reason: 'Number not on WhatsApp' },
      { name: 'Someone WATI did not name', phone: '', reason: 'x' },
      { name: 'Person 4', phone: person(4).phonenumber, reason: 'On hold' },
    ]);
  });

  it('a refused call: nobody got it, and the reason is the one given', () => {
    const no = readFailure({ status: 500, message: 'Http failure response', error: { failureCount: 3, heldCount: 1, errorStatus: 400, reason: 'Template not approved', error: { a: 1 } } }, people(4));
    expect(no).toEqual(jasmine.objectContaining({ sent: 0, failed: 3, held: 1, unsure: 0 }));
    expect(no.who[0]).toEqual({ name: 'Person 1', phone: person(1).phonenumber, reason: 'Template not approved' });
    // Stopped before WATI was asked: the hold list could not be read.
    expect(readFailure({ status: 500, error: { failureCount: 0, error: 'hold check failed' } }, people(2))).toEqual(jasmine.objectContaining({ failed: 2, unsure: 0 }));
    expect(readFailure({ status: 400, error: 'Missing required fields' }, people(2)).who[1].reason).toBe('Missing required fields');
    expect(readFailure({ status: 403, error: '<html>Forbidden</html>' }, people(2)).who[1].reason).toBe('The server refused it (403)');
  });

  it('no answer is not a failure: they may have the message', () => {
    for (const error of [{ status: 0, error: { type: 'error' }, message: 'Http failure response for https://x: 0 Unknown Error' }, { status: 504, error: 'upstream request timeout' }, new Error('Timeout'), undefined]) {
      const c = readFailure(error, people(4));
      expect(c).toEqual(jasmine.objectContaining({ sent: 0, failed: 0, held: 0, unsure: 4 }));
      expect(c.who[0].reason).toBe('No answer came back');
    }
  });

  it('WATI itself did not answer the function: not a failure either', () => {
    for (const errorStatus of [undefined, 408, 502, 504]) {
      const c = readFailure({ status: 500, error: { failureCount: 3, heldCount: 1, errorStatus, reason: 'socket hang up' } }, people(4));
      expect(c).withContext(`WATI ${errorStatus}`).toEqual(jasmine.objectContaining({ sent: 0, failed: 0, held: 1, unsure: 3 }));
    }
  });

  it('sends everyone once, in batches of 200, each with their own name', async () => {
    const { run, bodies, shown, pauses } = await trial(450, [() => ({ successCount: 200 }), () => ({ successCount: 198, failureCount: 2 }), () => ({ successCount: 50 })]);
    expect(bodies.map(b => b.participants.length)).toEqual([WHATSAPP_BATCH, WHATSAPP_BATCH, 50]);
    expect(new Set(bodies.flatMap(b => b.participants.map((p: any) => p.profileid))).size).toBe(450);
    expect(bodies[2]).toEqual(jasmine.objectContaining({ type: 'whatsapp', templateName: 'day_reminder', chunkInfo: { chunkIndex: 3, totalChunks: 3, chunkSize: 50 } }));
    expect(bodies[2].participants[49].customParams).toEqual([{ name: 'name', value: 'Person 450' }]);
    expect(pauses.length).toBe(2);
    expect(run).toEqual(jasmine.objectContaining({ total: 450, sent: 448, failed: 2, ended: true, now: null }));
    expect(shown.map(r => r.now && `${r.now.from}-${r.now.to}`).filter(Boolean)).toEqual(['1-200', '201-400', '401-450']);
    expect(shown.filter(r => r.ended).length).toBe(1);
  });

  it('Stop leaves the rest unsent; what was on its way still counts', async () => {
    const { run, bodies, pauses } = await trial(450, [() => ({ successCount: 200 })], (_, stop) => stop());
    expect(bodies.length).toBe(1);
    expect(pauses.length).toBe(0);
    expect(runLeft(run)).toBe(250);
    expect(runText(run)).toEqual({ tone: 'part', title: 'Stopped: 200 sent, 250 not sent', line: 'The other 250 people were never tried.' });
  });

  it('a batch that goes wrong does not stop the next one', async () => {
    const { run } = await trial(450, [fails({ status: 0 }), fails({ status: 500, error: { failureCount: 200, errorStatus: 400, reason: 'No credits' } }), () => ({ successCount: 50 })]);
    expect(run).toEqual(jasmine.objectContaining({ sent: 50, failed: 200, unsure: 200, ended: true }));
    expect(runLeft(run)).toBe(0);
    expect(run.who.length).toBe(400);
  });

  it('nobody to send to: no call at all', async () => {
    const { run, bodies } = await trial(0, []);
    expect(bodies.length).toBe(0);
    expect(run.ended).toBeTrue();
  });

  it('the headline says what happened to everyone', () => {
    const text = (c: Partial<WhatsappRun>) => runText({ total: 8, sent: 0, failed: 0, held: 0, unsure: 0, who: [], now: null, ended: true, ...c });
    expect(text({ ended: false }).title).toBe('Sending to 8 people');
    expect(text({ sent: 8 })).toEqual({ tone: 'ok', title: 'All 8 messages sent', line: 'Nothing more to do here.' });
    expect(text({ total: 1, sent: 1 }).title).toBe('Message sent');
    expect(text({ sent: 5, failed: 2, held: 1 })).toEqual({ tone: 'part', title: '5 sent, 3 not sent', line: 'Everyone else has it. 1 person is on hold, so WhatsApp was skipped for them.' });
    expect(text({ held: 8 })).toEqual({ tone: 'bad', title: 'Nobody got this message', line: '8 people are on hold, so WhatsApp was skipped for them.' });
    expect(text({ failed: 8 })).toEqual({ tone: 'bad', title: 'Nobody got this message', line: 'Nothing went out.' });
    expect(text({ sent: 5, unsure: 3 })).toEqual({ tone: 'part', title: '5 sent, 3 not confirmed', line: 'No answer came back for 3 people, so they may have it. Look in WATI before you send it again.' });
    expect(text({ unsure: 8 }).title).toBe('0 sent, 8 not confirmed');
  });
});
