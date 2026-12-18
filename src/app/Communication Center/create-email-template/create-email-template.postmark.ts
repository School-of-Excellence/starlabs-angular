// create-email-template.postmark.ts — what the Email templates screen says about Postmark (2026-12-18).
//
// WHY: Approve used to say "Approved" at once, while the cloud function (createPostMarkEmailTemplate) only logged
// Postmark's refusals. 77 production templates were "approved" but never existed in Postmark, so no picker listed
// them and nobody knew. The cloud function now saves Postmark's reason (and undoes the approval) and stamps the
// time of each success; these pure rules turn a template's saved state into one honest status, word Postmark's
// reasons in plain language, and catch on Save the HTML Postmark always refuses.
// Plan + why: specs/journals/2026-12-18-postmark-eiflix-server.md (Round 5).

export type PostmarkState = 'in' | 'sending' | 'missing' | 'refused' | 'waiting' | 'draft';

/** The saved template fields these rules read (a subset of the screen's EmailTemplate). */
export interface PostmarkFields {
  templatevalidated?: boolean;
  templatestatus?: string;
  postmarktemplateid?: unknown;
  postmarkerror?: string | null;
  delete?: boolean;
}

export const POSTMARK_STATE_LABEL: Record<PostmarkState, string> = {
  in: 'In Postmark',
  sending: 'Sending to Postmark…',
  missing: 'Not in Postmark',
  refused: 'Postmark refused it',
  waiting: 'Waiting for approval',
  draft: 'Draft',
};

/** Status filter choices, in menu order. 'fix' = Not in Postmark + Postmark refused it. */
export const POSTMARK_FILTERS: { value: string; label: string }[] = [
  { value: 'fix', label: 'Needs fixing' },
  { value: 'in', label: POSTMARK_STATE_LABEL.in },
  { value: 'missing', label: POSTMARK_STATE_LABEL.missing },
  { value: 'refused', label: POSTMARK_STATE_LABEL.refused },
  { value: 'waiting', label: POSTMARK_STATE_LABEL.waiting },
  { value: 'draft', label: POSTMARK_STATE_LABEL.draft },
];

export function hasPostmarkId(t: PostmarkFields): boolean {
  const id = t.postmarktemplateid;
  return id !== undefined && id !== null && id !== '' && id !== 0 && id !== '0';
}

/** One status per template. `sending` = this screen approved it and is still waiting for Postmark's answer. */
export function postmarkState(t: PostmarkFields, sending = false): PostmarkState {
  if (sending) return 'sending';
  const refusedReason = !!(t.postmarkerror && String(t.postmarkerror).trim());
  if (t.templatevalidated) return hasPostmarkId(t) ? 'in' : 'missing';
  if (refusedReason) return 'refused';
  return t.templatestatus === 'created' ? 'waiting' : 'draft';
}

/** Counted in the "not in Postmark" strip and the Needs fixing filter. Deleted templates are left out. */
export function needsFixing(t: PostmarkFields): boolean {
  if (t.delete) return false;
  const s = postmarkState(t);
  return s === 'missing' || s === 'refused';
}

export function matchesPostmarkFilter(t: PostmarkFields, filter: string): boolean {
  if (!filter) return true;
  if (filter === 'fix') return needsFixing(t);
  return postmarkState(t) === filter;
}

/** Postmark's (or the cloud function's) reason, in plain words. Unknown reasons keep Postmark's own sentence. */
export function postmarkReasonText(raw: string | null | undefined): string {
  const r = String(raw || '').trim();
  if (!r) return 'Postmark refused it without a reason. Edit it, then approve again.';
  if (/HtmlBody.*could not be parsed/i.test(r)) {
    return "Postmark couldn't read the HTML. A linked stylesheet (such as Google Fonts) or a broken {{ }} placeholder is the usual cause. Edit it, fix that, then approve again.";
  }
  if (/Subject.*could not be parsed/i.test(r)) {
    return "Postmark couldn't read the subject. Check its {{ }} placeholders, then approve again.";
  }
  if (/TextBody.*could not be parsed/i.test(r)) {
    return "Postmark couldn't read the plain-text version. Check the {{ }} placeholders in the content, then approve again.";
  }
  if (/Invalid server name/i.test(r)) {
    return "This template's server isn't connected to StarLabs. Pick another server in Edit, then approve again.";
  }
  if (/alias/i.test(r) && /(already|exist|in use|unique|taken)/i.test(r)) {
    return 'Another template in Postmark already uses this alias. Change the alias in Edit, then approve again.';
  }
  return `Postmark said: "${r}". Edit it, then approve again.`;
}

export interface HtmlProblem {
  line: number;
  snippet: string;
  message: string;
}

const LINK_TAG = /<link\b[^>]*>/gi;

/**
 * HTML Postmark always refuses as a template (checked on Save). Only certain rules, so Save is never blocked by a
 * guess: anything else Postmark dislikes still comes back as "Postmark refused it" after Approve.
 */
export function postmarkHtmlProblems(html: string | null | undefined): HtmlProblem[] {
  const src = String(html || '');
  if (!src) return [];
  const problems: HtmlProblem[] = [];
  const lineAt = (i: number) => src.slice(0, i).split('\n').length;
  const clip = (s: string) => (s.length > 70 ? s.slice(0, 67) + '…' : s).replace(/\s+/g, ' ');

  // 1. <link> to an outside stylesheet (Postmark: "<link> tags are not allowed to reference external stylesheets").
  for (const m of src.matchAll(LINK_TAG)) {
    const tag = m[0];
    if (!/stylesheet/i.test(tag) && !/\.css\b/i.test(tag) && !/fonts\.googleapis/i.test(tag)) continue;
    const host = (tag.match(/href\s*=\s*["']?\s*(?:https?:)?\/\/([^/"'\s>]+)/i) || [])[1];
    problems.push({
      line: lineAt(m.index ?? 0),
      snippet: clip(tag),
      message: `Links to an outside stylesheet${host ? ` (${host})` : ''}. Postmark only allows styles inside <style>. Remove this line.`,
    });
  }

  // 2. A {{ placeholder with no closing }} before the next {{ (or the end).
  let i = 0;
  while ((i = src.indexOf('{{', i)) !== -1) {
    let j = i;
    while (src[j] === '{') j++; // {{ or {{{
    const close = src.indexOf('}}', j);
    const nextOpen = src.indexOf('{{', j);
    if (close === -1 || (nextOpen !== -1 && nextOpen < close)) {
      const text = clip(src.slice(i, i + 30).split(/[<\n]/)[0]);
      problems.push({ line: lineAt(i), snippet: text, message: `"${text}" is missing its closing }}.` });
      i = j;
    } else {
      i = close + 2;
    }
  }

  // 3. {{#each …}} without a matching {{/each}}.
  const eachOpen = [...src.matchAll(/\{\{\s*#each\b[^}]*\}\}/g)];
  const eachClose = (src.match(/\{\{\s*\/each\s*\}\}/g) || []).length;
  if (eachOpen.length > eachClose) {
    const last = eachOpen[eachOpen.length - 1];
    problems.push({
      line: lineAt(last.index ?? 0),
      snippet: clip(last[0]),
      message: `${eachOpen.length - eachClose} {{#each}} block(s) are never closed with {{/each}}.`,
    });
  }

  return problems.sort((a, b) => a.line - b.line);
}

/** Firestore Timestamp (or {seconds}) → ms; anything else → null. */
export function stampMs(x: any): number | null {
  if (x && typeof x.toMillis === 'function') return x.toMillis();
  if (x && typeof x.seconds === 'number') return x.seconds * 1000;
  return null;
}

/**
 * After this screen approved a template: did Postmark answer yet? Compares the cloud function's stamps with the
 * approval's own time, so an older result never counts. `hadIdBefore` = Postmark already had a copy (an update).
 */
export function approvalOutcome(d: any, hadIdBefore: boolean): 'in' | 'refused' | null {
  if (!d) return null;
  const approvedAt = stampMs(d.approvedDate);
  if (approvedAt === null) return null;
  const errAt = stampMs(d.postmarkerrorat);
  if (d.postmarkerror && errAt !== null && errAt >= approvedAt) return 'refused';
  const syncedAt = stampMs(d.postmarksyncedat);
  if (syncedAt !== null && syncedAt >= approvedAt && hasPostmarkId(d)) return 'in';
  // A cloud function from before the stamp: a new template counts once Postmark's id appears.
  if (!hadIdBefore && d.templatevalidated && hasPostmarkId(d) && d.postmarkstatus === 'approved') return 'in';
  return null;
}
