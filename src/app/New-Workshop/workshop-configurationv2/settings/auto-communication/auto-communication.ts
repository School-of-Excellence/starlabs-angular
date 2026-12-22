import { MailEmailData, buildEmailData, emptyStaticCount, readEmailData, reservedVariables, unsetCount } from '../mail-template-map';

/**
 * Settings → Auto communication: the WhatsApp / email reminder of each main challenge.
 *
 * Stored in `workshopsettings/{workshop id}` as one map, replaced whole on save:
 *
 *   autocommunication: {
 *     enabled: boolean,
 *     challenges: { <challengeid>: { inprogress?: <rule>, notstarted?: <rule> } }
 *   }
 *   rule = {
 *     hours: number, repeat: 'once' | 'nightly', nights: number,
 *     watitemplate: string, watimessage: { <variable>: <source> },
 *     emailtemplate: <email templates doc id>, emailmessage: { <variable>: <source> }
 *   }
 *   source = the Mail template section's (mail-template-map.ts).
 *
 * Sent by `workshopautocommunicationschedule` → `sendChallengeAutoCommunication` in the cloud
 * functions (components/workshop.js), every night at 9 PM. A rule with no template sends nothing.
 */
export const AUTO_COMMUNICATION_FIELD = 'autocommunication';

export type AutoStatus = 'inprogress' | 'notstarted';
export type AutoChannel = 'wati' | 'email';

export interface AutoRule {
  hours: number | null;
  repeat: 'once' | 'nightly';
  nights: number | null;
  watitemplate: string;
  watimessage: MailEmailData;
  emailtemplate: string;
  emailmessage: MailEmailData;
}
export interface AutoCommunication {
  enabled: boolean;
  challenges: Record<string, Record<AutoStatus, AutoRule>>;
}
export interface MainChallenge { id: string; title: string; }

/** The variables a chosen template has; null while its list is not loaded or it is not in it. */
export type TemplateVariables = (channel: AutoChannel, template: string) => string[] | null;

export const AUTO_STATUSES: { key: AutoStatus; label: string; hint: string }[] = [
  { key: 'inprogress', label: 'In progress', hint: "The hours count from the person's last completed activity." },
  { key: 'notstarted', label: 'Not started', hint: 'The hours count from the date the last main challenge was completed (from the enrolment for the first challenge). If the challenge starts later, they count from its start date.' },
];

export function emptyRule(): AutoRule {
  return { hours: null, repeat: 'once', nights: 5, watitemplate: '', watimessage: {}, emailtemplate: '', emailmessage: {} };
}

const count = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 1 ? Math.floor(v) : null);
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const map = (v: unknown): any => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

/** The main challenges of a workshop, in order. Zoom calls are left out. */
export function mainChallenges(workshop: any): MainChallenge[] {
  const sets: any[] = Array.isArray(workshop?.challenges) ? workshop.challenges : [];
  return sets
    .filter(s => s?.type === 'challenge' && text(s.challengeid))
    .map(s => ({ id: text(s.challengeid), title: [text(s.heading), text(s.subheading)].filter(Boolean).join(': ') || 'Untitled challenge' }));
}

function readRule(raw: any): AutoRule {
  const r = map(raw);
  const wati = map(r.watimessage), email = map(r.emailmessage);
  return {
    hours: count(r.hours),
    repeat: r.repeat === 'nightly' ? 'nightly' : 'once',
    nights: count(r.nights) ?? emptyRule().nights,
    watitemplate: text(r.watitemplate),
    watimessage: readEmailData(wati, Object.keys(wati)),
    emailtemplate: text(r.emailtemplate),
    emailmessage: readEmailData(email, Object.keys(email)),
  };
}

/** What the screen edits: every given challenge has both rules. Tolerates any stored shape. */
export function readAutoCommunication(settingsDoc: any, challenges: MainChallenge[]): AutoCommunication {
  const raw = map(settingsDoc?.[AUTO_COMMUNICATION_FIELD]);
  const stored = map(raw.challenges);
  const out: AutoCommunication = { enabled: raw.enabled === true, challenges: {} };
  for (const c of challenges) {
    out.challenges[c.id] = { inprogress: readRule(stored[c.id]?.inprogress), notstarted: readRule(stored[c.id]?.notstarted) };
  }
  return out;
}

/** The variables a rule's channel fills: the template's, else the ones already saved. */
export function ruleVariables(rule: AutoRule, channel: AutoChannel, variablesOf: TemplateVariables): string[] {
  const template = channel === 'wati' ? rule.watitemplate : rule.emailtemplate;
  if (!template) return [];
  return variablesOf(channel, template) ?? Object.keys(channel === 'wati' ? rule.watimessage : rule.emailmessage);
}

export function ruleSends(rule: AutoRule): boolean { return !!(rule.watitemplate || rule.emailtemplate); }

/** The map to store. A rule nobody touched is left out. */
export function buildAutoCommunication(state: AutoCommunication, challenges: MainChallenge[], variablesOf: TemplateVariables): any {
  const out: any = {};
  for (const c of challenges) {
    for (const { key } of AUTO_STATUSES) {
      const rule = state.challenges[c.id]?.[key];
      if (!rule || (!ruleSends(rule) && rule.hours === null)) continue;
      (out[c.id] ??= {})[key] = {
        hours: rule.hours,
        repeat: rule.repeat,
        nights: rule.nights,
        watitemplate: rule.watitemplate,
        watimessage: buildEmailData(ruleVariables(rule, 'wati', variablesOf), rule.watimessage),
        emailtemplate: rule.emailtemplate,
        emailmessage: buildEmailData(ruleVariables(rule, 'email', variablesOf), rule.emailmessage),
      };
    }
  }
  return { enabled: state.enabled, challenges: out };
}

/** Equal for two states that would be stored the same (whatever the order of the variables). */
export function autoCommunicationFingerprint(state: AutoCommunication, challenges: MainChallenge[], variablesOf: TemplateVariables): string {
  const sorted = (v: any): any => (v && typeof v === 'object' ? Object.keys(v).sort().map(k => [k, sorted(v[k])]) : v);
  return JSON.stringify(sorted(buildAutoCommunication(state, challenges, variablesOf)));
}

/** The row's one line: `12 h · Once · WhatsApp, Email`, or `Off`. */
export function ruleSummary(rule: AutoRule): string {
  if (!ruleSends(rule)) return 'Off';
  const nights = rule.repeat === 'once' ? 'Once' : `${rule.nights ?? '–'} ${rule.nights === 1 ? 'night' : 'nights'}`;
  return `${rule.hours ?? '–'} h · ${nights} · ${[rule.watitemplate && 'WhatsApp', rule.emailtemplate && 'Email'].filter(Boolean).join(', ')}`;
}

/** What still stops this rule from being saved, in words; '' when nothing does. */
export function ruleProblem(rule: AutoRule, variablesOf: TemplateVariables): string {
  if (!ruleSends(rule)) return '';
  if (rule.hours === null) return 'enter the hours';
  if (rule.repeat === 'nightly' && rule.nights === null) return 'enter the number of nights';
  for (const channel of ['wati', 'email'] as AutoChannel[]) {
    const data = channel === 'wati' ? rule.watimessage : rule.emailmessage;
    const variables = ruleVariables(rule, channel, variablesOf);
    const name = channel === 'wati' ? 'WhatsApp' : 'email';
    const reserved = reservedVariables(variables);
    if (reserved.length) return `the ${name} variable {{${reserved[0]}}} cannot be stored, rename it in the template`;
    const unset = unsetCount(variables, data);
    if (unset) return `choose a value for ${unset} ${name} ${unset === 1 ? 'variable' : 'variables'}`;
    const empty = emptyStaticCount(variables, data);
    if (empty) return `type the text for ${empty} ${name} ${empty === 1 ? 'variable' : 'variables'}`;
  }
  return '';
}
