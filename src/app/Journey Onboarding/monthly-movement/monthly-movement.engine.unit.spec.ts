import { MmFilter, mmIsGood, mmPurchaseOn, mmLastMonths, mmLinkedSaleIds, mmMonths, mmPerson, mmPrevious, mmRows, mmSalesRows, mmStatusOn, mmStatusToday, mmExtendedRows } from './monthly-movement.engine';
import { expandJourneyPicks, journeyGroupOptions } from '../journeycoach-dashboard/journeycoach.engine';

const d = (y: number, m: number, day: number, h = 0) => new Date(y, m - 1, day, h);
const TODAY = d(2026, 12, 17);
const ALL: MmFilter = { categories: [], journeyIds: [], types: { eco: 'Eco system', dfu: 'DFU' } };
const meta = (o: any = {}) => ({ profileid: 'p1', name: 'Asha', customerstatus: 'active', activejourney: 'eco', subscriptionstart: d(2026, 1, 10), subscriptionend: d(2027, 1, 9), ...o });
const salesRows = (docs: Record<string, any>, linked: Record<string, any> = {}) => mmSalesRows(new Map(Object.entries(docs)), new Map(Object.entries(linked)), new Map());

describe('Monthly Movement — periods', () => {
  it('lists months newest first and clips the running month to today', () => {
    const m = mmMonths(mmLastMonths(6, TODAY));
    expect(m.map(x => x.label)).toEqual(['Dec 26', 'Nov 26', 'Oct 26', 'Sep 26', 'Aug 26', 'Jul 26']);
    expect(m[0].to).toEqual(TODAY);
    expect(m[1].to).toEqual(d(2026, 11, 30));
  });
  it('stops at 12 months and crosses a year', () => {
    const m = mmMonths({ from: d(2024, 1, 1), to: d(2026, 2, 10) });
    expect(m.length).toBe(12);
    expect(m[2].label).toBe('Dec 25');
  });
  it('compares a part month with the same days of the month before', () => {
    expect(mmPrevious({ from: d(2026, 12, 1), to: d(2026, 12, 17) })).toEqual({ from: d(2026, 11, 1), to: d(2026, 11, 17) });
  });
  it('compares a full month with the full month before, whatever their lengths', () => {
    expect(mmPrevious({ from: d(2026, 2, 1), to: d(2026, 2, 28) })).toEqual({ from: d(2026, 1, 1), to: d(2026, 1, 31) });
    expect(mmPrevious({ from: d(2026, 3, 30), to: d(2026, 3, 31) })).toEqual({ from: d(2026, 2, 28), to: d(2026, 2, 28) });
  });
});

describe('Monthly Movement — sales', () => {
  const nov = { from: d(2026, 11, 1), to: d(2026, 11, 30) };
  it('counts approved sales only, including the last evening of the month', () => {
    const rows = salesRows({
      a: { journeytype: 'new', status: 'Approved', journey: 'eco', purchasedate: d(2026, 11, 30, 22) },
      b: { journeytype: 'new', status: null, journey: 'eco', purchasedate: d(2026, 11, 5) },
      c: { journeytype: 'new', status: 'Approved', journey: 'eco', purchasedate: d(2026, 12, 1) },
      d: { journeytype: 'addons', status: 'Approved', journey: 'eco', purchasedate: d(2026, 11, 5) },
      e: { journeytype: 'new', status: 'Approved', journey: 'InLXMl7OBAqlDTZcXwK0', purchasedate: d(2026, 11, 5) }
    });
    expect(mmRows('New Sales', nov, rows, [], ALL, TODAY).map(r => r.key)).toEqual(['a']);
  });
  it('reads the previous journey of an upgrade from the sale it points at', () => {
    const s = { journeytype: 'upgrade', status: 'Approved', journey: 'eco', purchasedate: d(2026, 11, 5), upgradefromdocid: { id: 'old' } };
    expect(mmLinkedSaleIds(s)).toEqual(['old']);
    const [r] = salesRows({ u: s }, { old: { journey: 'dfu' } });
    expect([r.prevJourneyId, r.journeyId]).toEqual(['dfu', 'eco']);
  });
  it('dates downgrades and cancellations by `date` and drops them when the original sale is missing', () => {
    const rows = salesRows({
      g: { journeytype: 'downgrade', status: 'Approved', journey: 'dfu', purchasedate: d(2025, 1, 1), date: d(2026, 11, 8), downgradefromdocid: 'old', downgradetonewpurchase: true },
      x: { journeytype: 'cancelled', status: 'Approved', date: d(2026, 11, 9), canceldocid: 'old' },
      y: { journeytype: 'cancelled', status: 'Approved', date: d(2026, 11, 9), canceldocid: 'gone' }
    }, { old: { journey: 'eco', name: 'Asha' } });
    const [g] = mmRows('Downgrades', nov, rows, [], ALL, TODAY);
    expect([g.prevJourneyId, g.journeyId, g.toNewPurchase]).toEqual(['eco', 'dfu', true]);
    const cancelled = mmRows('Cancellation', nov, rows, [], ALL, TODAY);
    expect(cancelled.map(r => [r.key, r.journeyId, r.name, r.saleId])).toEqual([['x', 'eco', 'Asha', 'old']]);
  });
  it('counts as referral only new sales marked true or Yes, and keeps them in New Sales', () => {
    const sale = (o: any) => ({ journeytype: 'new', status: 'Approved', journey: 'eco', purchasedate: d(2026, 11, 5), ...o });
    const rows = salesRows({
      a: sale({ referral: true }), b: sale({ referral: 'Yes' }), c: sale({ referral: 'No' }), d: sale({ referral: false }), e: sale({}),
      f: sale({ referral: 'Yes', status: 'Rejected' }), g: sale({ referral: 'Yes', purchasedate: d(2026, 10, 5) }), h: sale({ referral: 'Yes', journeytype: 'upgrade' })
    });
    expect(mmRows('Referral', nov, rows, [], ALL, TODAY).map(r => r.key)).toEqual(['a', 'b']);
    expect(mmRows('New Sales', nov, rows, [], ALL, TODAY).length).toBe(5);
  });
  it('takes the purchase date from the latest approved new or upgrade sale up to the day', () => {
    const s = (journeytype: string, purchasedate: Date, status = 'Approved') => ({ journeytype, purchasedate, status, journey: 'eco' });
    const sales = [s('upgrade', d(2026, 9, 1, 10)), s('new', d(2026, 1, 5)), s('downgrade', d(2026, 10, 1)), s('upgrade', d(2026, 11, 1), 'Rejected')];
    expect(mmPurchaseOn(sales, d(2026, 12, 1))).toEqual(d(2026, 9, 1, 10));
    expect(mmPurchaseOn(sales, d(2026, 9, 1))).toEqual(d(2026, 9, 1, 10));
    expect(mmPurchaseOn(sales, d(2026, 8, 31))).toEqual(d(2026, 1, 5));
    expect(mmPurchaseOn(sales, d(2026, 1, 1))).toBeNull();
  });
  it('filters by journey before or after, and by the category after', () => {
    const rows = salesRows({ u: { journeytype: 'upgrade', status: 'Approved', journey: 'eco', purchasedate: d(2026, 11, 5), upgradefromdocid: 'old' } }, { old: { journey: 'dfu' } });
    const n = (f: Partial<MmFilter>) => mmRows('Upgrades', nov, rows, [], { ...ALL, ...f }, TODAY).length;
    expect([n({ journeyIds: ['dfu'] }), n({ journeyIds: ['eco'] }), n({ journeyIds: ['z'] })]).toEqual([1, 1, 0]);
    expect([n({ categories: ['Ecosystem'] }), n({ categories: ['DFU'] })]).toEqual([1, 0]);
  });
});

describe('Monthly Movement — status', () => {
  it('is active from the first to the last day of the subscription', () => {
    const p = mmPerson(meta({ subscriptionstart: d(2026, 3, 10, 9), subscriptionend: d(2026, 9, 10), customerstatus: 'non active' }));
    expect(mmStatusOn(p, d(2026, 3, 9), TODAY)).toBeNull();
    expect(mmStatusOn(p, d(2026, 3, 10), TODAY)).toBe('Active');
    expect(mmStatusOn(p, d(2026, 9, 10), TODAY)).toBe('Active');
    expect(mmStatusOn(p, d(2026, 9, 11), TODAY)).toBe('Non Active');
  });
  it('uses the last subscription and last journey when there is no current one', () => {
    const p = mmPerson(meta({ subscriptionstart: null, subscriptionend: null, activejourney: null, lastcompletedjourney: 'dfu', lastsubscriptionstart: d(2025, 1, 1), lastsubscriptionend: d(2026, 1, 1) }));
    expect([p.journeyId, p.end]).toEqual(['dfu', d(2026, 1, 1)]);
  });
  it('keeps discontinued apart from non active once the subscription is over', () => {
    const p = mmPerson(meta({ subscriptionend: d(2026, 8, 1), customerstatus: 'Discontinued' }));
    expect(mmStatusOn(p, d(2026, 7, 31), TODAY)).toBe('Active');
    expect(mmStatusOn(p, d(2026, 8, 31), TODAY)).toBe('Discontinued');
  });
  it('gives someone stopped early the same status in every month, so no month shows a false drop', () => {
    const p = mmPerson(meta({ customerstatus: 'discontinued' }));
    expect([mmStatusOn(p, d(2026, 11, 30), TODAY), mmStatusOn(p, TODAY, TODAY)]).toEqual(['Discontinued', 'Discontinued']);
  });
  it('leaves out people with no subscription dates', () => {
    expect(mmStatusOn(mmPerson(meta({ subscriptionstart: null, subscriptionend: null })), TODAY, TODAY)).toBeNull();
  });
  it('colours a rise by whether it is good news', () => {
    expect([mmIsGood(2, 'New Sales'), mmIsGood(2, 'Cancellation'), mmIsGood(-2, 'Non Active')]).toEqual([true, false, true]);
  });
});

describe('Monthly Movement — matches Customer Status', () => {
  const names = { up: 'uP!', upc: 'uP! Continuity', upl: 'uP! Lite', eco: 'Eco One' };
  it('offers uP! as one group in the Journey filter, and picking it picks all three uP! journeys', () => {
    expect(journeyGroupOptions(['up', 'upc', 'upl', 'eco'], names).map(o => o.label)).toEqual(['Eco One', 'uP!']);
    expect(expandJourneyPicks(['group:uP!'], names).sort()).toEqual(['up', 'upc', 'upl']);
  });
  it('counts someone on uP! Continuity under the uP! group (the Kalpana case)', () => {
    const p = mmPerson(meta({ activejourney: 'upc' }));
    const f = { ...ALL, journeyIds: expandJourneyPicks(['group:uP!'], names) };
    expect(mmRows('Active', { from: d(2026, 12, 1), to: TODAY }, [], [p], f, TODAY).length).toBe(1);
  });
  it('uses the saved status for a period ending today, subscription dates for an earlier one', () => {
    // Saved as active, but the subscription ended in October: Active today, Non Active at the end of November.
    const p = mmPerson(meta({ customerstatus: 'Active', subscriptionend: d(2026, 10, 1) }));
    expect(mmRows('Active', { from: d(2026, 12, 1), to: TODAY }, [], [p], ALL, TODAY).length).toBe(1);
    expect(mmRows('Active', { from: d(2026, 11, 1), to: d(2026, 11, 30) }, [], [p], ALL, TODAY).length).toBe(0);
    expect(mmRows('Non Active', { from: d(2026, 11, 1), to: d(2026, 11, 30) }, [], [p], ALL, TODAY).length).toBe(1);
  });
  it('leaves someone out of periods before their first subscription started', () => {
    const p = mmPerson(meta({ subscriptionstart: d(2026, 10, 15), lastsubscriptionstart: d(2026, 3, 1), lastsubscriptionend: d(2026, 10, 14), lastcompletedjourney: 'eco' }));
    const n = (from: Date, to: Date) => mmRows('Active', { from, to }, [], [p], ALL, TODAY).length;
    expect([n(d(2026, 2, 1), d(2026, 2, 28)), n(d(2026, 3, 1), d(2026, 3, 31)), n(d(2026, 12, 1), TODAY)]).toEqual([0, 1, 1]);
  });
  it('today, counts people with no dates and puts banned / late under Discontinued, by the status journey', () => {
    const noDates = mmPerson(meta({ subscriptionstart: null, subscriptionend: null }));
    const banned = mmPerson(meta({ customerstatus: 'banned', activejourney: null, lastsubscribedjourney: 'dfu' }));
    const today = { from: d(2026, 12, 1), to: TODAY };
    expect(mmRows('Active', today, [], [noDates], ALL, TODAY).length).toBe(1);
    expect(mmRows('Discontinued', today, [], [banned], { ...ALL, categories: ['DFU'] }, TODAY).length).toBe(1);
  });
  it('today, leaves out someone whose status journey is empty, as Customer Status does', () => {
    const p = mmPerson(meta({ activejourney: null, lastcompletedjourney: 'eco' }));
    expect(mmStatusToday(p)).toBeNull();
  });
});

describe('Monthly Movement — status on each period\'s last day', () => {
  const A = { from: d(2026, 11, 1), to: d(2026, 11, 7) }, B = { from: d(2026, 12, 11), to: TODAY };
  const n = (m: any, r: any, ps: any[]) => mmRows(m, r, [], ps.map(mmPerson), ALL, TODAY).length;
  it('gives different counts for different ranges', () => {
    const ended = meta({ customerstatus: 'non active', activejourney: null, lastcompletedjourney: 'eco', subscriptionstart: null, subscriptionend: null,
      lastsubscriptionstart: d(2026, 1, 1), lastsubscriptionend: d(2026, 12, 1) });
    const joined = meta({ subscriptionstart: d(2026, 12, 5) });
    expect([n('Active', A, [ended, joined]), n('Active', B, [ended, joined])]).toEqual([1, 1]);   // ended then active / joined later
    expect([n('Non Active', A, [ended]), n('Non Active', B, [ended])]).toEqual([0, 1]);
  });
  it('a range ending today is exactly today\'s saved status, dates or not', () => {
    expect(n('Active', B, [meta({ customerstatus: 'Active', subscriptionstart: null, subscriptionend: null })])).toBe(1);
    expect(n('Active', A, [meta({ customerstatus: 'Active', subscriptionstart: null, subscriptionend: null })])).toBe(0);
  });
  it('leaves out a journey missing from the journey list when names are given', () => {
    const f = { ...ALL, names: { eco: 'Eco One' } };
    expect(mmRows('Active', B, [], [mmPerson(meta({ activejourney: 'gone' }))], f, TODAY).length).toBe(0);
    expect(mmRows('Active', B, [], [mmPerson(meta())], f, TODAY).length).toBe(1);
  });
});

describe('Monthly Movement — Subscription Extended', () => {
  const log = (o: any = {}) => ({ profileid: 'p1', docid: 'pjp1', journeyref: 'dfu', subscriptionstart: d(2025, 1, 1), subscriptionend: d(2026, 12, 3), extendreason: 'Health', ...o });
  const rows = (logs: any[]) => mmExtendedRows(logs, new Map([['p1', mmPerson(meta())]]));
  it('counts an extension on the day it was done, an older one on the end date it replaced', () => {
    const r = rows([log({ extendedat: d(2026, 11, 20), extendedto: d(2027, 6, 3) }), log()]);
    expect(r.map(x => [x.date, x.dated, x.prevEnd, x.end])).toEqual([
      [d(2026, 11, 20), 'extended', d(2026, 12, 3), d(2027, 6, 3)], [d(2026, 12, 3), 'old end', d(2026, 12, 3), null]]);
    const n = (from: Date, to: Date) => mmRows('Subscription Extended', { from, to }, r, [], ALL, TODAY).length;
    expect([n(d(2026, 11, 1), d(2026, 11, 30)), n(d(2026, 12, 1), TODAY)]).toEqual([1, 1]);
  });
  it('follows the Category and Journey filters by the extended journey', () => {
    const r = rows([log()]);
    const n = (f: Partial<MmFilter>) => mmRows('Subscription Extended', { from: d(2026, 12, 1), to: TODAY }, r, [], { ...ALL, ...f }, TODAY).length;
    expect([n({ categories: ['DFU'] }), n({ categories: ['Ecosystem'] }), n({ journeyIds: ['eco'] })]).toEqual([1, 0, 0]);
  });
  it('takes the name from participant metadata and skips logs with no date', () => {
    const r = rows([log(), log({ subscriptionend: null })]);
    expect(r.map(x => [x.name, x.reason, x.productId])).toEqual([['Asha', 'Health', 'pjp1']]);
  });
});
