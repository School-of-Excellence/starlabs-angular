import { RECEIVING_APPS, receivingAppsFrom, receivingAppText } from './receiving-apps';

// The notification dialog's app checkboxes <-> the one stored text value (2026-12-18). The cloud function
// (receivingapps.js) reads the same three forms: one app, 'all', or two joined by a comma.
describe('receiving-apps', () => {
  it('lists the three apps in a fixed order', () => {
    expect(RECEIVING_APPS.map(a => a.value)).toEqual(['breakthroughsapp', 'eiflixapp', 'solarvoiceapp']);
    expect(RECEIVING_APPS.map(a => a.label)).toEqual(['Breakthroughs', 'EiFlix', 'Solar Voice']);
  });

  it('ticked apps -> stored text: one app, all three as "all", two joined in the fixed order', () => {
    expect(receivingAppText(['breakthroughsapp'])).toBe('breakthroughsapp');
    expect(receivingAppText(['eiflixapp'])).toBe('eiflixapp');
    expect(receivingAppText(['solarvoiceapp', 'breakthroughsapp'])).toBe('breakthroughsapp,solarvoiceapp');
    expect(receivingAppText(['eiflixapp', 'breakthroughsapp', 'solarvoiceapp'])).toBe('all');
    expect(receivingAppText([])).toBe('');
  });

  it('stored text -> ticks: old values open as before, nothing stored means Breakthroughs', () => {
    expect(receivingAppsFrom(undefined)).toEqual(['breakthroughsapp']);
    expect(receivingAppsFrom('')).toEqual(['breakthroughsapp']);
    expect(receivingAppsFrom('all')).toEqual(['breakthroughsapp', 'eiflixapp', 'solarvoiceapp']);
    expect(receivingAppsFrom('eiflixapp')).toEqual(['eiflixapp']);
    expect(receivingAppsFrom('eiflixapp,breakthroughsapp')).toEqual(['breakthroughsapp', 'eiflixapp']);
    expect(receivingAppsFrom('someotherapp')).toEqual(['breakthroughsapp']);
  });

  it('round-trips every choice', () => {
    const choices = [['breakthroughsapp'], ['eiflixapp'], ['solarvoiceapp'], ['breakthroughsapp', 'eiflixapp'],
      ['breakthroughsapp', 'solarvoiceapp'], ['eiflixapp', 'solarvoiceapp'], ['breakthroughsapp', 'eiflixapp', 'solarvoiceapp']];
    for (const apps of choices) expect(receivingAppsFrom(receivingAppText(apps))).toEqual(apps);
  });
});
