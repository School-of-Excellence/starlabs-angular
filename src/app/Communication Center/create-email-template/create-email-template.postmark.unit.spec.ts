// create-email-template.postmark.unit.spec.ts — unit tests for the Email templates screen's Postmark rules
// (2026-12-18).
//
// WHY: the status word is the whole point of this change. A wrong rule either hides a template Postmark never got
// (the bug we are fixing) or cries wolf on a healthy one, and the Save check must never block HTML Postmark accepts.
// The cases use the real production shapes found in the 2026-12-18 read-only sweep.
//
// NOT COVERED HERE: the template, the strip, Send again and the after-Approve wait on a live document — those are
// in the hub's comms suite (comms/template-postmark-status.spec.ts).
import {
  approvalOutcome,
  matchesPostmarkFilter,
  needsFixing,
  postmarkHtmlProblems,
  postmarkReasonText,
  postmarkState,
} from './create-email-template.postmark';

const ts = (ms: number) => ({ toMillis: () => ms });

describe('postmarkState', () => {
  it('approved with a Postmark id is "in"', () => {
    expect(postmarkState({ templatevalidated: true, templatestatus: 'created', postmarktemplateid: '49035303' })).toBe('in');
    expect(postmarkState({ templatevalidated: true, templatestatus: 'created', postmarktemplateid: 49035303 })).toBe('in');
  });

  it('approved with no Postmark id is "missing" (the 77 stuck templates)', () => {
    expect(postmarkState({ templatevalidated: true, templatestatus: 'created' })).toBe('missing');
    expect(postmarkState({ templatevalidated: true, templatestatus: 'created', postmarktemplateid: null })).toBe('missing');
    expect(postmarkState({ templatevalidated: true, templatestatus: 'created', postmarktemplateid: '' })).toBe('missing');
  });

  it('a saved Postmark reason on an unapproved template is "refused"', () => {
    expect(postmarkState({ templatevalidated: false, templatestatus: 'created', postmarkerror: "The 'HtmlBody' could not be parsed." })).toBe('refused');
    expect(postmarkState({ templatevalidated: false, templatestatus: 'updated', postmarktemplateid: '1', postmarkerror: 'x' })).toBe('refused');
  });

  it('a blank reason does not count as refused', () => {
    expect(postmarkState({ templatevalidated: false, templatestatus: 'created', postmarkerror: '  ' })).toBe('waiting');
  });

  it('new and unapproved is "waiting"; edited or duplicated is "draft"', () => {
    expect(postmarkState({ templatevalidated: false, templatestatus: 'created' })).toBe('waiting');
    expect(postmarkState({ templatevalidated: false, templatestatus: 'updated', postmarktemplateid: '1' })).toBe('draft');
    expect(postmarkState({ templatevalidated: false, templatestatus: 'duplicated' })).toBe('draft');
  });

  it('"sending" wins while this screen waits for Postmark', () => {
    expect(postmarkState({ templatevalidated: true, templatestatus: 'created' }, true)).toBe('sending');
  });
});

describe('needsFixing / matchesPostmarkFilter', () => {
  const stuck = { templatevalidated: true, templatestatus: 'created' };
  const refused = { templatevalidated: false, templatestatus: 'created', postmarkerror: 'no' };
  const live = { templatevalidated: true, templatestatus: 'created', postmarktemplateid: '5' };

  it('counts stuck and refused, not live, not deleted', () => {
    expect(needsFixing(stuck)).toBeTrue();
    expect(needsFixing(refused)).toBeTrue();
    expect(needsFixing(live)).toBeFalse();
    expect(needsFixing({ ...stuck, delete: true })).toBeFalse();
  });

  it('filters by state, "fix" = both problem states, "" = all', () => {
    expect(matchesPostmarkFilter(stuck, 'fix')).toBeTrue();
    expect(matchesPostmarkFilter(refused, 'fix')).toBeTrue();
    expect(matchesPostmarkFilter(live, 'fix')).toBeFalse();
    expect(matchesPostmarkFilter(live, 'in')).toBeTrue();
    expect(matchesPostmarkFilter(stuck, 'in')).toBeFalse();
    expect(matchesPostmarkFilter(stuck, '')).toBeTrue();
  });
});

describe('postmarkReasonText', () => {
  it('words the known reasons plainly', () => {
    expect(postmarkReasonText("The 'HtmlBody' could not be parsed.")).toContain("couldn't read the HTML");
    expect(postmarkReasonText('Invalid server name: POSTMARK_STARLABS_V9')).toContain("server isn't connected");
    expect(postmarkReasonText('This alias is already in use.')).toContain('already uses this alias');
  });

  it('keeps an unknown reason in Postmark\'s own words', () => {
    expect(postmarkReasonText('Something new happened')).toContain('Something new happened');
  });
});

describe('postmarkHtmlProblems', () => {
  it('flags a Google Fonts stylesheet link with its line', () => {
    const html = '<html>\n<head>\n<link href="https://fonts.googleapis.com/css2?family=Montserrat" rel="stylesheet">\n</head>';
    const p = postmarkHtmlProblems(html);
    expect(p.length).toBe(1);
    expect(p[0].line).toBe(3);
    expect(p[0].message).toContain('fonts.googleapis.com');
  });

  it('leaves non-stylesheet links alone (icons, preconnect)', () => {
    expect(postmarkHtmlProblems('<link rel="icon" href="/favicon.ico"><link rel="preconnect" href="https://x.com">')).toEqual([]);
  });

  it('flags a placeholder with no closing braces, once', () => {
    const p = postmarkHtmlProblems('<p>Dear {{name,</p>\n<a href="{{login_link}}">Log in</a>');
    expect(p.length).toBe(1);
    expect(p[0].line).toBe(1);
    expect(p[0].message).toContain('{{name,');
  });

  it('accepts good placeholders, including triple braces and sections', () => {
    const ok = '<p>{{name}} {{{html_block}}}</p>{{#each items}}<li>{{title}}</li>{{/each}}';
    expect(postmarkHtmlProblems(ok)).toEqual([]);
  });

  it('flags an unclosed {{#each}}', () => {
    const p = postmarkHtmlProblems('{{#each items}}<li>{{title}}</li>');
    expect(p.length).toBe(1);
    expect(p[0].message).toContain('{{/each}}');
  });

  it('is empty for empty content', () => {
    expect(postmarkHtmlProblems('')).toEqual([]);
    expect(postmarkHtmlProblems(null)).toEqual([]);
  });
});

describe('approvalOutcome', () => {
  it('waits until the cloud function answers after this approval', () => {
    expect(approvalOutcome({ approvedDate: ts(1000), templatevalidated: true }, false)).toBeNull();
  });

  it('a refusal stamped after the approval is "refused"; an older one is ignored', () => {
    expect(approvalOutcome({ approvedDate: ts(1000), postmarkerror: 'no', postmarkerrorat: ts(1500) }, false)).toBe('refused');
    expect(approvalOutcome({ approvedDate: ts(1000), postmarkerror: 'no', postmarkerrorat: ts(500), templatevalidated: true }, false)).toBeNull();
  });

  it('a success stamped after the approval is "in" (also for an update)', () => {
    expect(approvalOutcome({ approvedDate: ts(1000), postmarksyncedat: ts(1200), postmarktemplateid: 7 }, true)).toBe('in');
    expect(approvalOutcome({ approvedDate: ts(1000), postmarksyncedat: ts(900), postmarktemplateid: 7, templatevalidated: true, postmarkstatus: 'approved' }, true)).toBeNull();
  });

  it('a new template counts as "in" once its Postmark id appears (cloud function without the stamp)', () => {
    expect(approvalOutcome({ approvedDate: ts(1000), templatevalidated: true, postmarktemplateid: 7, postmarkstatus: 'approved' }, false)).toBe('in');
  });

  it('nothing to compare before the approval time is known', () => {
    expect(approvalOutcome({ approvedDate: null, postmarktemplateid: 7 }, false)).toBeNull();
  });
});
