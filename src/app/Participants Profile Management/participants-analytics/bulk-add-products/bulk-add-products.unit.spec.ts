// Pure logic of the Bulk Add Products dialog (no TestBed): which purchases count as a participant's
// active journey in Auto package mode.
import { countsAsActiveJourney } from './bulk-add-products.component';

describe('BulkAddProducts — countsAsActiveJourney (2026-12-09)', () => {
  it('counts initiated / ongoing / completed journey purchases', () => {
    for (const journeystatus of ['initiated', 'ongoing', 'completed']) {
      expect(countsAsActiveJourney({ journeystatus, journeytype: 'new' })).toBeTrue();
    }
    expect(countsAsActiveJourney({ journeystatus: 'ongoing', journeytype: 'upgrade' })).toBeTrue();
    expect(countsAsActiveJourney({ journeystatus: 'ongoing' })).toBeTrue(); // older docs without journeytype
  });

  it('ignores add-on purchases, so an add-on is not a second journey', () => {
    expect(countsAsActiveJourney({ journeystatus: 'ongoing', journeytype: 'addons' })).toBeFalse();
    const purchases = [
      { journeystatus: 'ongoing', journeytype: 'new' },
      { journeystatus: 'ongoing', journeytype: 'addons' },
      { journeystatus: 'initiated', journeytype: 'addons' },
    ];
    expect(purchases.filter(countsAsActiveJourney).length).toBe(1);
  });

  it('ignores inactive statuses', () => {
    expect(countsAsActiveJourney({ journeystatus: 'cancelled', journeytype: 'new' })).toBeFalse();
    expect(countsAsActiveJourney({ journeystatus: null, journeytype: 'new' })).toBeFalse();
  });
});
