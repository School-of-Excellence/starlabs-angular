import { watiLabel } from './wati-template';

/**
 * A message as WhatsApp shows it (2026-12-22): the variables filled in, then *bold*, _italic_, ~strike~, `mono` and links.
 * Runs of text, not HTML, so nothing typed can become markup.
 */
export interface WhatsappRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  mono?: boolean;
  link?: boolean;
  /** The variable this piece came from. */
  param?: string;
  /** Nothing is filled in for it yet. */
  missing?: boolean;
}

type Marks = Pick<WhatsappRun, 'bold' | 'italic' | 'strike' | 'mono' | 'link'>;
const SIGNS: Record<string, keyof Marks> = { '*': 'bold', _: 'italic', '~': 'strike' };
const wordChar = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c);
const space = (c: string | undefined) => !c || /\s/.test(c);

interface Filled { from: number; to: number; param: string; missing: boolean }

/** The text with the variables filled in, and where each one landed. `person`: whose name {{name}} stands for in what was typed. */
function fill(source: string | null | undefined, values: Record<string, string>, person: string): { text: string; filled: Filled[] } {
  const template = source ?? '';
  const filled: Filled[] = [];
  let text = '', last = 0;
  for (const m of template.matchAll(/\{\{\s*(\w+)\s*\}\}/g)) {
    text += template.slice(last, m.index);
    last = m.index! + m[0].length;
    const value = (values[m[1]] ?? '').trim();
    const shown = value ? value.replace(/\{\{name\}\}/g, () => person) : `[${watiLabel(m[1]).toLowerCase()}]`;
    filled.push({ from: text.length, to: text.length + shown.length, param: m[1], missing: !value });
    text += shown;
  }
  return { text: text + template.slice(last), filled };
}

export function whatsappRuns(source: string | null | undefined, values: Record<string, string>, person: string): WhatsappRun[] {
  const { text, filled } = fill(source, values, person);
  const runs: WhatsappRun[] = [];
  const emit = (from: number, to: number, marks: Marks) => {
    let at = from;
    for (const f of filled) {
      if (f.to <= at || f.from >= to) continue;
      if (f.from > at) runs.push({ text: text.slice(at, f.from), ...marks });
      at = Math.min(f.to, to);
      runs.push({ text: text.slice(Math.max(f.from, from), at), ...marks, param: f.param, ...(f.missing ? { missing: true } : {}) });
    }
    if (at < to) runs.push({ text: text.slice(at, to), ...marks });
  };
  /** The closing sign of the one at `i`, on the same line; -1 when it is just a character (2 * 3, snake_case). */
  const closing = (i: number, end: number): number => {
    const sign = text[i];
    if (wordChar(text[i - 1]) || space(text[i + 1]) || text[i + 1] === sign) return -1;
    for (let j = i + 2; j < end && text[j] !== '\n'; j++) {
      if (text[j] === sign && !space(text[j - 1]) && !wordChar(text[j + 1])) return j;
    }
    return -1;
  };
  const walk = (from: number, to: number, marks: Marks) => {
    let i = from, plain = from;
    /** The part from i to `end` stands apart; what is inside it runs from `a` to `b`. */
    const part = (end: number, inside: () => void) => { emit(plain, i, marks); inside(); i = plain = end; };
    while (i < to) {
      const c = text[i];
      const link = c === 'h' ? /^https?:\/\/[^\s]*[^\s.,!?)*~]/.exec(text.slice(i, to)) : null;
      if (link) { const end = i + link[0].length; part(end, () => emit(i, end, { ...marks, link: true })); continue; }
      if (c === '`') {
        const sign = text.startsWith('```', i) ? '```' : '`';
        const end = text.indexOf(sign, i + sign.length + 1);
        if (end > 0 && end < to && (sign === '```' || !text.slice(i, end).includes('\n'))) {
          part(end + sign.length, () => emit(i + sign.length, end, { ...marks, mono: true }));
          continue;
        }
      }
      const end = SIGNS[c] ? closing(i, to) : -1;
      if (end > 0) { part(end + 1, () => walk(i + 1, end, { ...marks, [SIGNS[c]]: true })); continue; }
      i++;
    }
    emit(plain, to, marks);
  };
  walk(0, text.length, {});
  return runs;
}

/** How long the message gets, counted as the send screens always have: in bytes, formatting signs included. */
export const whatsappLength = (source: string | null | undefined, values: Record<string, string>, person: string): number =>
  new Blob([fill(source, values, person).text]).size;
