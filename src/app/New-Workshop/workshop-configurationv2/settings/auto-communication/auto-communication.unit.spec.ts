import { AutoRule, autoCommunicationFingerprint, buildAutoCommunication, emptyRule, mainChallenges, readAutoCommunication, ruleProblem, ruleSummary } from './auto-communication';

describe('auto-communication', () => {
  const challenges = [{ id: 'c1', title: 'One' }, { id: 'c2', title: 'Two' }];
  const unloaded = () => null;
  const rule = (extra: Partial<AutoRule> = {}): AutoRule => ({
    ...emptyRule(), hours: 12, watitemplate: 'tpl', watimessage: { name: { type: 'name' }, 1: { type: 'static', value: 'Hi' } }, ...extra,
  });
  const stored = (r: any, enabled: any = true) => ({ workshopid: 'w1', mail: {}, autocommunication: { enabled, challenges: { c1: { inprogress: r } } } });

  it('lists the main challenges only, in order, named heading: subheading', () => {
    expect(mainChallenges({ challenges: [
      { type: 'challenge', challengeid: 'a', heading: '01 ', subheading: 'First step' },
      { type: 'zoomcall', challengeid: 'z', heading: 'Call' },
      { type: 'challenge', challengeid: 'b', heading: 'Exclusive Offer', subheading: '' },
      { type: 'challenge', heading: 'No id' },
    ] })).toEqual([{ id: 'a', title: '01: First step' }, { id: 'b', title: 'Exclusive Offer' }]);
    expect(mainChallenges(null)).toEqual([]);
  });

  it('reads nothing saved as off, with both rules empty for every challenge', () => {
    for (const doc of [null, {}, { autocommunication: 'x' }, { autocommunication: { enabled: 'yes', challenges: [] } }]) {
      const s = readAutoCommunication(doc, challenges);
      expect(s.enabled).toBe(false);
      expect(s.challenges['c2']).toEqual({ inprogress: emptyRule(), notstarted: emptyRule() });
    }
  });

  it('round-trips what it stores', () => {
    const s = readAutoCommunication(stored(rule({ repeat: 'nightly', nights: 3 })), challenges);
    const built = buildAutoCommunication(s, challenges, unloaded);
    expect(built).toEqual({ enabled: true, challenges: { c1: { inprogress: { ...rule(), repeat: 'nightly', nights: 3 } } } });
    expect(readAutoCommunication({ autocommunication: built }, challenges)).toEqual(s);
  });

  it('drops malformed values: hours, templates, unknown sources, deleted challenges', () => {
    const doc = stored({ hours: '12', watitemplate: 7, watimessage: { a: 'name', b: { type: 'name' } }, nights: 0 });
    (doc.autocommunication.challenges as any).gone = { inprogress: rule() };
    const s = readAutoCommunication(doc, challenges);
    expect(s.challenges['c1'].inprogress).toEqual({ ...emptyRule(), watimessage: { b: { type: 'name' } } });
    expect(Object.keys(s.challenges)).toEqual(['c1', 'c2']);
  });

  it('stores exactly the template variables once the template is known', () => {
    const s = readAutoCommunication(stored(rule()), challenges);
    const known = () => ['name', 'link'];
    expect(buildAutoCommunication(s, challenges, known).challenges.c1.inprogress.watimessage).toEqual({ name: { type: 'name' } });
    expect(ruleProblem(s.challenges['c1'].inprogress, known)).toBe('choose a value for 1 WhatsApp variable');
  });

  it('fingerprint: the same whatever the variable order, different for every real change', () => {
    const print = (r: any, on = true) => autoCommunicationFingerprint(readAutoCommunication(stored(r, on), challenges), challenges, unloaded);
    const base = print(rule());
    expect(print(rule({ watimessage: { 1: { type: 'static', value: 'Hi' }, name: { type: 'name' } } }))).toBe(base);
    expect(print(rule(), false)).not.toBe(base);
    expect(print(rule({ hours: 13 }))).not.toBe(base);
    expect(print(rule({ repeat: 'nightly' }))).not.toBe(base);
    expect(print(rule({ emailtemplate: 'e' }))).not.toBe(base);
    expect(print(rule({ watimessage: { name: { type: 'name' }, 1: { type: 'static', value: 'Hey' } } }))).not.toBe(base);
  });

  it('says in one line what a rule does', () => {
    expect(ruleSummary(emptyRule())).toBe('Off');
    expect(ruleSummary(rule())).toBe('12 h · Once · WhatsApp');
    expect(ruleSummary(rule({ repeat: 'nightly', nights: 5, emailtemplate: 'e' }))).toBe('12 h · 5 nights · WhatsApp, Email');
    expect(ruleSummary(rule({ repeat: 'nightly', nights: 1 }))).toBe('12 h · 1 night · WhatsApp');
  });

  it('names what is missing, and nothing for a rule that sends nothing', () => {
    expect(ruleProblem(emptyRule(), unloaded)).toBe('');
    expect(ruleProblem(rule(), unloaded)).toBe('');
    expect(ruleProblem(rule({ hours: null }), unloaded)).toBe('enter the hours');
    expect(ruleProblem(rule({ repeat: 'nightly', nights: null }), unloaded)).toBe('enter the number of nights');
    expect(ruleProblem(rule({ watimessage: { name: { type: 'static', value: ' ' } } }), unloaded)).toBe('type the text for 1 WhatsApp variable');
    expect(ruleProblem(rule({ emailtemplate: 'e' }), (c) => c === 'email' ? ['x', 'y'] : null)).toBe('choose a value for 2 email variables');
  });
});
