/**
 * WATI templates, read the same way everywhere (2026-12-22): the workshop configuration's pickers and the Send WhatsApp
 * dialog.
 */

/** A template's variables, in the order they appear: `{{…}}` in the header, the body and the buttons, then any other name in WATI's `customParams`. */
export function watiTemplateParams(t: any): string[] {
  const out: string[] = [];
  const add = (n: any) => { const k = String(n ?? '').trim(); if (k && !out.includes(k)) out.push(k); };
  const scan = (text: any) => {
    const re = /\{\{\s*(\w+)\s*\}\}/g;
    const s = typeof text === 'string' ? text : (text == null ? '' : JSON.stringify(text));
    let m: RegExpExecArray | null;
    while ((m = re.exec(s)) !== null) add(m[1]);
  };
  scan(t?.header?.headerOriginal ?? t?.header?.text);
  scan(t?.bodyOriginal ?? t?.body);
  scan(t?.buttons);
  (Array.isArray(t?.customParams) ? t.customParams : []).forEach((p: any) => add(p?.paramName));
  return out;
}

const SENDABLE_CATEGORIES = ['utility', 'marketing'];

/**
 * The templates the Send WhatsApp dialog offers: approved, Utility or Marketing, one per name (the newest), in WATI's
 * order. `customParams` holds every variable of the template, so each one gets a box.
 */
export function sendableWatiTemplates(raw: any): any[] {
  const lower = (v: any) => String(v ?? '').trim().toLowerCase();
  const time = (v: any): number => (typeof v === 'number' ? v : Date.parse(String(v ?? '')) || 0);
  const byName = new Map<string, any>();
  for (const t of Array.isArray(raw) ? raw : []) {
    const name = String(t?.elementName ?? '').trim();
    if (!name || t?.type !== 'template' || lower(t?.status) !== 'approved' || !SENDABLE_CATEGORIES.includes(lower(t?.category))) continue;
    const seen = byName.get(name);
    if (seen && time(seen.lastModified) >= time(t?.lastModified)) continue;
    byName.set(name, { ...t, customParams: watiTemplateParams(t).map(paramName => ({ paramName })) });
  }
  return [...byName.values()];
}

/** "workshop_name" -> "Workshop name"; a numbered variable -> "Value 1". */
export function watiLabel(param: string): string {
  const words = String(param).replace(/_+/g, ' ').trim();
  return /^\d+$/.test(words) ? `Value ${words}` : words.charAt(0).toUpperCase() + words.slice(1);
}

/** A template's text on one line for a list: no formatting signs, variables as [workshop name] or as `values` says. */
export function watiPlain(source: any, values: Record<string, string> = {}): string {
  return String(source ?? '')
    .replace(/\{\{\s*(\w+)\s*\}\}/g, (_, p) => values[p] || `[${watiLabel(p).toLowerCase()}]`)
    .replace(/\{\{name\}\}/g, '[name]').replace(/[*~`]/g, '').replace(/\s+/g, ' ').trim();
}

/** Where a variable sits: the few words around it, or which part of the template it is in. */
export function watiPlace(t: any, param: string): { before: string; after: string; part: string } {
  const at = (source: any) => new RegExp(`\\{\\{\\s*${param}\\s*\\}\\}`).exec(String(source ?? ''));
  const body = String(t?.bodyOriginal ?? t?.body ?? '');
  const line = body.split('\n').find(l => at(l));
  if (line) {
    const m = at(line)!;
    const left = line.slice(0, m.index).replace(/[*_~`]+$/, ''), right = line.slice(m.index + m[0].length).replace(/^[*_~`]+/, '');
    let before = watiPlain(left).split(' ').slice(-4).join(' '), after = watiPlain(right).split(' ').slice(0, 4).join(' ');
    if (before && /\s$/.test(left)) before += ' ';   // as in the text: "Hi [name]," but not "Hi[name] ,"
    if (after && /^\s/.test(right)) after = ' ' + after;
    return { before, after, part: before || after ? '' : 'a line of its own' };
  }
  const part = at(watiHeader(t).text) ? 'in the title' : at(JSON.stringify(t?.buttons ?? '')) ? 'in the button' : '';
  return { before: '', after: '', part };
}

export interface WatiHeader {
  kind: 'none' | 'text' | 'image' | 'video' | 'document';
  text: string;
  /** The picture or file WATI keeps for the template, when it gives a link. */
  link: string;
}

export function watiHeader(t: any): WatiHeader {
  const h = t?.header ?? {};
  const said = String(h.typeString ?? h.headerTypeString ?? '').toLowerCase();
  const text = String(h.headerOriginal ?? h.text ?? '');
  const kind = (['image', 'video', 'document'] as const).find(k => said.includes(k)) ?? (text ? 'text' : 'none');
  return { kind, text: kind === 'text' ? text : '', link: /^https:\/\//.test(h.link ?? '') ? h.link : '' };
}

export interface WatiButton {
  text: string;
  kind: 'link' | 'call' | 'reply';
}

export function watiButtons(t: any): WatiButton[] {
  return (Array.isArray(t?.buttons) ? t.buttons : [])
    .map((b: any): WatiButton => {
      const p = b?.parameter ?? b ?? {}, type = String(b?.type ?? '').toLowerCase();
      return { text: String(p.text ?? b?.text ?? '').trim(), kind: p.url || type.includes('url') ? 'link' : p.phoneNumber || /call|phone/.test(type) ? 'call' : 'reply' };
    })
    .filter((b: WatiButton) => b.text);
}
