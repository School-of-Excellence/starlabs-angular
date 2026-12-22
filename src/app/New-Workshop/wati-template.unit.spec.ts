import { sendableWatiTemplates, watiButtons, watiHeader, watiLabel, watiPlace, watiPlain, watiTemplateParams } from './wati-template';

const template = (elementName: string, more: any = {}) => ({ elementName, type: 'template', status: 'APPROVED', category: 'UTILITY', customParams: [], ...more });

describe('wati-template', () => {
  it('offers approved Utility and Marketing templates only', () => {
    const names = sendableWatiTemplates([
      template('utility_ok'), template('marketing_ok', { category: 'MARKETING' }), template('lower_case', { status: 'approved', category: 'marketing' }),
      template('waiting', { status: 'PENDING' }), template('refused', { status: 'REJECTED' }), template('gone', { status: 'DELETED' }),
      template('no_status', { status: undefined }), template('otp', { category: 'AUTHENTICATION' }), template('other', { type: 'hsm' }), template(''),
    ]).map(t => t.elementName);
    expect(names).toEqual(['utility_ok', 'marketing_ok', 'lower_case']);
  });

  it('one per name: the newest approved one', () => {
    const list = sendableWatiTemplates([
      template('same', { bodyOriginal: 'old', lastModified: '2026-01-01T00:00:00Z' }),
      template('same', { bodyOriginal: 'new', lastModified: '2026-06-01T00:00:00Z' }),
      template('same', { bodyOriginal: 'newest, refused', status: 'REJECTED', lastModified: '2026-09-01T00:00:00Z' }),
    ]);
    expect(list.map(t => t.bodyOriginal)).toEqual(['new']);
  });

  it('every variable gets a box: header, body, buttons, then the rest', () => {
    const t = template('vars', {
      header: { headerOriginal: 'Hi {{title}}' }, bodyOriginal: '{{name}} joins {{ event }}', buttons: [{ parameter: { url: 'https://a.b/{{link}}' } }],
      customParams: [{ paramName: 'name' }, { paramName: 'extra' }],
    });
    expect(watiTemplateParams(t)).toEqual(['title', 'name', 'event', 'link', 'extra']);
    expect(sendableWatiTemplates([t])[0].customParams).toEqual(['title', 'name', 'event', 'link', 'extra'].map(paramName => ({ paramName })));
  });

  it('something that is not a list gives no templates', () => {
    for (const raw of [undefined, null, {}, 'x']) expect(sendableWatiTemplates(raw)).toEqual([]);
  });

  it('names variables and shows a template on one line', () => {
    expect(['workshop_name', 'name', '1', 'eventDate'].map(watiLabel)).toEqual(['Workshop name', 'Name', 'Value 1', 'EventDate']);
    expect(watiPlain('Hi {{name}},\n\n*{{workshop_name}}* starts')).toBe('Hi [name], [workshop name] starts');
    expect(watiPlain('Hi {{name}}: {{note}}', { name: '{{name}}', note: 'Bring *water*' })).toBe('Hi [name]: Bring water');
  });

  it('says where a variable sits', () => {
    const t = template('t', { header: { typeString: 'text', headerOriginal: 'For {{title}}' }, buttons: [{ type: 'url', parameter: { text: 'Go', url: 'https://a.b/{{link}}' } }],
      bodyOriginal: 'Hi {{name}}, *{{workshop}}* starts on {{ day }} at noon.\n{{note}}' });
    expect(watiPlace(t, 'day')).toEqual({ before: '[name], [workshop] starts on ', after: ' at noon.', part: '' });
    expect(watiPlace(t, 'workshop')).toEqual({ before: 'Hi [name], ', after: ' starts on [day] at', part: '' });
    expect(watiPlace(t, 'name').after.startsWith(', ')).toBe(true);
    expect(watiPlace(t, 'note').part).toBe('a line of its own');
    expect(watiPlace(t, 'title').part).toBe('in the title');
    expect(watiPlace(t, 'link').part).toBe('in the button');
    expect(watiPlace(t, 'elsewhere')).toEqual({ before: '', after: '', part: '' });
  });

  it('reads the header and the buttons', () => {
    expect(watiHeader(template('a', { header: { type: 1, typeString: 'text', text: 'Hi', headerOriginal: 'Hi {{x}}', link: null } }))).toEqual({ kind: 'text', text: 'Hi {{x}}', link: '' });
    expect(watiHeader(template('b', { header: { typeString: 'image', headerOriginal: 'x', link: 'https://a.b/c.png' } }))).toEqual({ kind: 'image', text: '', link: 'https://a.b/c.png' });
    expect(watiHeader(template('c', { header: { typeString: 'video', link: 'javascript:alert(1)' } }))).toEqual({ kind: 'video', text: '', link: '' });
    expect(watiHeader(template('d', { header: { type: 0, typeString: 'none' } })).kind).toBe('none');
    expect(watiHeader({}).kind).toBe('none');
    expect(watiButtons({ buttons: [{ type: 'url', parameter: { text: 'Join', url: 'https://a.b' } }, { type: 'call', parameter: { text: 'Call us', phoneNumber: '+91' } }, { type: 'quick_reply', parameter: { text: 'Yes' } }, { type: 'x' }] }))
      .toEqual([{ text: 'Join', kind: 'link' }, { text: 'Call us', kind: 'call' }, { text: 'Yes', kind: 'reply' }]);
    expect(watiButtons({ buttons: null })).toEqual([]);
  });
});
