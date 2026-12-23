import { whatsappLength, whatsappRuns } from './whatsapp-text';

const run = (source: string, values: Record<string, string> = {}) => whatsappRuns(source, values, 'Asha Verma');

describe('whatsapp-text', () => {
  it('fills the variables, marks which are missing, and uses the person\'s name', () => {
    expect(run('Hi {{name}}, {{ workshop_name }}!', { name: '{{name}}' })).toEqual([
      { text: 'Hi ' }, { text: 'Asha Verma', param: 'name' }, { text: ', ' }, { text: '[workshop name]', param: 'workshop_name', missing: true }, { text: '!' },
    ]);
  });

  it('formats as WhatsApp does, also around and inside a variable', () => {
    expect(run('*{{w}}* and _a ~b~_', { w: 'Clarity Lab' })).toEqual([
      { text: 'Clarity Lab', bold: true, param: 'w' }, { text: ' and ' }, { text: 'a ', italic: true }, { text: 'b', italic: true, strike: true },
    ]);
    expect(run('{{note}}', { note: 'Bring *water* and `code 42`' })).toEqual([
      { text: 'Bring ', param: 'note' }, { text: 'water', bold: true, param: 'note' }, { text: ' and ', param: 'note' }, { text: 'code 42', mono: true, param: 'note' },
    ]);
  });

  it('[NEGATIVE CONTROL] a sign that is only a character stays one', () => {
    for (const text of ['2 * 3 * 4', 'snake_case_name', '*not closed', '* spaced *', '*over\nlines*', '**', 'a`b']) {
      expect(run(text)).toEqual([{ text }]);
    }
  });

  it('a link is one piece, whatever is in it', () => {
    expect(run('See https://a.b/x_y_z?q=1. Bye')).toEqual([{ text: 'See ' }, { text: 'https://a.b/x_y_z?q=1', link: true }, { text: '. Bye' }]);
    expect(run('https://a.b/{{id}}', { id: 'k_1_2' })).toEqual([{ text: 'https://a.b/', link: true }, { text: 'k_1_2', link: true, param: 'id' }]);
  });

  it('typed markup stays text, and the length is counted in bytes', () => {
    expect(run('{{x}}', { x: '<b>hi</b>' })).toEqual([{ text: '<b>hi</b>', param: 'x' }]);
    expect(whatsappLength('Hi *✨* {{name}}', { name: '{{name}}' }, 'Asha')).toBe(13);
    expect(run('')).toEqual([]);
    expect(whatsappRuns(undefined, {}, 'x')).toEqual([]);
  });
});
