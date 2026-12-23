import { afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, ElementRef, inject, Injector, OnInit, signal, viewChild } from '@angular/core';
import { formatDate, NgTemplateOutlet } from '@angular/common';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { collection, doc, Firestore, getDoc, getDocs, query, where } from '@angular/fire/firestore';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { firstValueFrom, timeout } from 'rxjs';
import { sendableWatiTemplates, watiLabel, watiPlace, watiPlain } from '../../wati-template';
import { whatsappPeople, WhatsappPerson, WhatsappSkipped } from '../../whatsapp-people';
import { whatsappLength } from '../../whatsapp-text';
import { WhatsappPhone } from '../../whatsapp-phone';
import { broadcastName, dayValue, LONGEST_NAME, quickTimes, readWhen, sayWhen, timeProblem, timeValue, tomorrowAtTen } from '../../whatsapp-schedule';
import { WHATSAPP_FUNCTION, WhatsappScheduleService } from '../../whatsapp-schedule.service';
import { WhatsappScheduledComponent } from '../../whatsapp-scheduled.component';
import { runLeft, runText, sendWhatsapp, WHATSAPP_BATCH, WhatsappRun } from '../../whatsapp-send';

/** A message kept in this browser, to send again. */
interface RecentMessage {
  templateName: string;
  params: Record<string, string>;
  timestamp: number;
  previewText: string;
}

interface TemplateRow {
  template: any;
  name: string;
  /** The name in pieces, so a long one breaks after an underscore. */
  pieces: string[];
  text: string;
  kind: string;
  find: string;
}

type Step = 'pick' | 'write' | 'look';
type Kind = 'all' | 'utility' | 'marketing';

const RECENT_KEY = 'whatsapp_message_cache';
const PINS_KEY = 'pinned_wati_templates';
const RECENT_KEPT = 50;
/** Stands for each person's own name in what is typed; the send puts it in. */
const NAME = '{{name}}';

function stored<T>(key: string): T[] {
  try {
    const list = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function store(key: string, list: unknown[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch (error) {
    console.error('Could not keep it in this browser:', error);
  }
}

/** The list from the last time the dialog was open: shown at once, while the latest one is read. */
let lastTemplates: any[] = [];

/**
 * Send WhatsApp: choose an approved template, fill it in, see it on a phone, send (redesigned 2026-12-22, mockup in
 * specs/journals/2026-12-22-send-whatsapp-dialog/). It sends and schedules by itself and stays open: "Send now" shows how the
 * send goes and what became of everyone. The screen that opens it only says which people.
 */
@Component({
  selector: 'app-sendmessages',
  standalone: true,
  imports: [NgTemplateOutlet, WhatsappPhone, WhatsappScheduledComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(click)': 'pop.set("")' },
  templateUrl: './sendmessages.component.html',
  styleUrls: ['./sendmessages.component.css'],
})
export class SendmessagesComponent implements OnInit {
  /** `people`: the screen's own entries, read by `whatsappPeople`. */
  static open(dialog: MatDialog, people: any[]): MatDialogRef<SendmessagesComponent> {
    return dialog.open(SendmessagesComponent, {
      width: '90vw', height: '80vh', maxWidth: '90vw', maxHeight: '80vh', panelClass: 'sen-dialog',
      disableClose: true,   // Escape and a click outside are handled here: they must not throw away what was typed
      data: { people },
    });
  }

  private readonly dialogRef = inject<MatDialogRef<SendmessagesComponent>>(MatDialogRef);
  private readonly http = inject(HttpClient);
  private readonly firestore = inject(Firestore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly schedule = inject(WhatsappScheduleService);
  private readonly snackBar = inject(MatSnackBar);
  private readonly waiting = viewChild(WhatsappScheduledComponent);
  private readonly people = whatsappPeople(inject<{ people?: any[] }>(MAT_DIALOG_DATA)?.people);

  readonly NAME = NAME;
  readonly LONGEST = 950;
  readonly emojis = ['😀', '🙏', '🎉', '✨', '💛', '❤️', '👍', '👏', '🔥', '✅', '⏰', '📅', '📍', '✍️', '🎥', '🚀'];
  readonly step = signal<Step>('pick');
  /** The one panel that is open: 'people', 'recent' or 'emoji:<variable>'. */
  readonly pop = signal('');
  readonly asking = signal(false);

  // ── Who gets it ──
  private readonly held = signal<ReadonlySet<string>>(new Set());
  /** While a send is shown: the people it went to, whatever is learned about them meanwhile. */
  private readonly sendingTo = signal<WhatsappPerson[] | null>(null);
  readonly receivers = computed(() => this.sendingTo() ?? this.people.ready.filter(p => !this.held().has(p.profileid)));
  readonly skipped = computed<WhatsappSkipped[]>(() => [
    ...this.people.skipped,
    ...this.people.ready.filter(p => this.held().has(p.profileid)).map(p => ({ profileid: p.profileid, name: p.name, reason: 'On hold' })),
  ]);
  readonly peopleSearch = signal('');
  /** The first of each list: hundreds of rows help nobody, the search finds the rest. */
  readonly peopleShown = computed(() => {
    const wanted = this.peopleSearch().trim().toLowerCase(), named = (p: { name: string }) => p.name.toLowerCase().includes(wanted);
    const skipped = this.skipped().filter(named), receivers = this.receivers().filter(named);
    return { skipped: skipped.slice(0, 100), moreSkipped: Math.max(0, skipped.length - 100), receivers: receivers.slice(0, 100), moreReceivers: Math.max(0, receivers.length - 100) };
  });
  private readonly who = signal(0);
  /** Whose phone the preview is; the list can get shorter while it is open (someone on hold). */
  readonly at = computed(() => Math.max(0, Math.min(this.who(), this.receivers().length - 1)));
  readonly person = computed(() => this.receivers()[this.at()] ?? null);

  // ── The templates ──
  readonly templates = signal<any[]>(lastTemplates);
  readonly loading = signal(true);
  readonly failed = signal(false);
  readonly search = signal('');
  readonly kind = signal<Kind>('all');
  private readonly pins = signal(stored<any>(PINS_KEY));
  private readonly rows = computed(() => this.templates().map((template): TemplateRow => {
    const name = String(template.elementName), body = template.bodyOriginal ?? template.body;
    return {
      template, name, pieces: name.match(/[^_]*_|[^_]+$/g) ?? [name], text: watiPlain(body), kind: String(template.category).trim().toLowerCase(),
      find: `${name} ${name.replace(/_/g, ' ')} ${body ?? ''}`.toLowerCase(),
    };
  }));
  readonly counts = computed(() => {
    const of = (kind: string) => this.rows().filter(r => r.kind === kind).length;
    return { all: this.rows().length, utility: of('utility'), marketing: of('marketing') };
  });
  private readonly found = computed(() => {
    const wanted = this.search().trim().toLowerCase(), kind = this.kind();
    return this.rows().filter(r => (kind === 'all' || r.kind === kind) && r.find.includes(wanted));
  });
  /**
   * The pins live in the browser and may be old: one whose template is no longer approved is not in the list, so not shown. It
   * stays pinned and comes back with its approval.
   */
  readonly pinned = computed(() => this.pins().map(pin => this.found().find(r => r.name === pin.elementName)).filter((r): r is TemplateRow => !!r));
  readonly others = computed(() => this.found().filter(r => !this.pinned().includes(r)));

  // ── The message ──
  readonly selected = signal<any>(null);
  readonly values = signal<Record<string, string>>({});
  readonly fields = computed(() => {
    const t = this.selected();
    return ((t?.customParams ?? []) as { paramName: string }[]).map(({ paramName }) => ({ param: paramName, label: watiLabel(paramName), place: watiPlace(t, paramName) }));
  });
  readonly missing = computed(() => this.fields().filter(f => !(this.values()[f.param] ?? '').trim()));
  /** "Write something else" was pressed for the name: it is a box from then on. */
  readonly ownWords = signal(false);
  /** The box in use, and the one where Enter was pressed. */
  readonly writing = signal('');
  readonly enterIn = signal('');
  /** The chosen template left the list (no longer approved): said once, until another is chosen. */
  readonly gone = signal(false);
  readonly length = computed(() => whatsappLength(this.selected()?.bodyOriginal ?? this.selected()?.body, this.values(), this.person()?.name ?? 'Name'));
  readonly ready = computed(() => !!this.selected() && !this.missing().length && !!this.receivers().length);

  // ── The send ──
  /** How the send goes, and how it went; null while a message is written. */
  readonly run = signal<WhatsappRun | null>(null);
  readonly said = computed(() => this.run() && runText(this.run()!));
  readonly untried = computed(() => (this.run() ? runLeft(this.run()!) : 0));
  /** The parts of the bar, in percent. */
  readonly bar = computed(() => {
    const r = this.run()!, part = (n: number) => (n / r.total) * 100;
    return { sent: part(r.sent), failed: part(r.failed), rest: part(r.held + r.unsure), now: r.now ? part(r.now.to - r.now.from + 1) : 0 };
  });
  readonly notSent = computed(() => ({ first: this.run()!.who.slice(0, 100), more: Math.max(0, this.run()!.who.length - 100) }));
  readonly stopping = signal(false);
  /** Stop only helps while there is a batch that has not left yet. */
  readonly canStop = computed(() => { const r = this.run(); return !!r && !r.ended && r.total > WHATSAPP_BATCH && r.now?.to !== r.total; });

  // ── When it goes out ──
  readonly LONGEST_NAME = LONGEST_NAME;
  /** The strip is open. `name` is the person's own; '' while it follows the time. `id`: the message's, so a second try is the same one. */
  readonly when = signal<{ day: string; time: string; name: string | null } | null>(null);
  /** What the boxes open with. Never what is being typed: writing a half-typed date back into its box empties it. */
  readonly start = signal({ day: '', time: '' });
  readonly quick = signal<{ label: string; day: string; time: string }[]>([]);
  readonly today = signal('');
  /** On its way to WATI: until the answer, nothing else in the dialog can be used. */
  readonly handing = signal(false);
  private left = false;
  /** What the person did wrong, or what the function answered. */
  readonly whenProblem = signal('');
  readonly whenAt = computed(() => readWhen(this.when()?.day ?? '', this.when()?.time ?? ''));
  readonly whenName = computed(() => this.when()?.name ?? broadcastName(this.selected()?.elementName ?? '', this.whenAt()));
  readonly whenSaid = computed(() => (isNaN(this.whenAt().getTime()) ? '' : sayWhen(this.whenAt(), new Date())));
  /** How the last scheduling ended, until the next message is begun: "Scheduled: Tomorrow, 10:00 AM, 9 people." */
  readonly scheduledNote = signal<{ ok: boolean; text: string } | null>(null);

  // ── Recent messages ──
  private readonly kept = signal(stored<RecentMessage>(RECENT_KEY));
  readonly saved = signal(false);
  readonly recents = computed(() => {
    const now = new Date(), chosen = this.selected()?.elementName;
    return this.kept()
      .map(message => ({ message, row: this.rows().find(r => r.name === message.templateName) }))
      .filter(r => !!r.row && (!chosen || r.row.name === chosen))
      .slice(0, chosen ? 10 : 5)
      .map(({ message, row }) => ({
        message, pieces: row!.pieces, when: this.savedOn(message.timestamp, now),
        text: watiPlain(row!.template.bodyOriginal ?? row!.template.body, message.params ?? {}),
      }));
  });

  constructor() {
    this.dialogRef.keydownEvents().pipe(takeUntilDestroyed()).subscribe(event => {
      const clearsSearch = event.target instanceof HTMLInputElement && event.target.type === 'search' && !!event.target.value;
      if (event.key === 'Escape' && !event.isComposing && !clearsSearch) this.stepOut();
    });
    inject(DestroyRef).onDestroy(() => { this.left = true; });
    this.dialogRef.backdropClick().pipe(takeUntilDestroyed()).subscribe(() => this.stepOut());
  }

  ngOnInit(): void {
    void this.loadTemplates();
    void this.loadHolds();
  }

  // ── Loading ──

  /** Who is on hold right now, participants and new users. The send checks it again; here it is so the numbers are true before sending. */
  private async loadHolds(): Promise<void> {
    if (!this.people.ready.length) return;
    const read = (name: string) => getDocs(query(collection(this.firestore, name), where('deliveryonhold', '==', true)))
      .then(snap => snap.docs.flatMap(d => [d.id, String(d.data()['profileid'] || d.id)]))
      .catch(error => { console.error('Could not read who is on hold:', error); return null; });
    const lists = await Promise.all([read('profile_data'), read('new_user_data')]);
    this.held.update(before => new Set([...(lists.includes(null) ? before : []), ...lists.flatMap(ids => ids ?? [])]));
  }

  async loadTemplates(): Promise<void> {
    this.loading.set(true);
    this.failed.set(false);
    try {
      const config = (await getDoc(doc(this.firestore, 'classify', 'wati'))).data()?.['101723'];
      if (!config?.endpoint) throw new Error('WhatsApp is not set up here');
      const answer: any = await firstValueFrom(this.http.get(`${config.endpoint}/api/v1/getMessageTemplates`, {
        headers: new HttpHeaders({ Authorization: `Bearer ${config.watitoken}`, 'Content-Type': 'application/json' }),
        params: { pageSize: '1000', pageNumber: '1' },
      }).pipe(timeout(30_000)));
      if (!Array.isArray(answer?.messageTemplates)) throw new Error('WATI did not send a list');
      lastTemplates = sendableWatiTemplates(answer.messageTemplates);
      this.templates.set(lastTemplates);
      this.recheckSelected();
    } catch (error) {
      console.error('Could not load the templates:', error);
      this.failed.set(true);
    } finally {
      this.loading.set(false);
    }
  }

  /** After the list was read again: the chosen template may have changed, or be gone. */
  private recheckSelected(): void {
    const chosen = this.selected();
    if (!chosen || this.handing() || this.run()) return;
    const fresh = this.templates().find(t => t.elementName === chosen.elementName);
    if (!fresh) return this.dropSelected();
    this.selected.set(fresh);   // what was typed stays, for every variable it still has
    if (this.asking() && !this.ready()) this.asking.set(false);
    if (!this.ready()) this.when.set(null);
  }

  private dropSelected(): void {
    this.selected.set(null);
    this.asking.set(false);
    this.when.set(null);
    this.gone.set(true);
    this.step.set('write');
  }

  // ── Choosing ──

  pick(template: any, params: Record<string, string> = {}): void {
    const values: Record<string, string> = {};
    for (const { paramName } of template.customParams ?? []) values[paramName] = params[paramName] ?? (paramName === 'name' ? NAME : '');
    this.selected.set(template);
    this.values.set(values);
    this.ownWords.set(false);
    this.gone.set(false);
    this.changed();
    this.pop.set('');
    this.writing.set('');
    this.step.set('write');
    this.focusLater('.wm-box textarea');
  }

  pickRecent(recent: RecentMessage): void {
    const template = this.templates().find(t => t.elementName === recent.templateName);
    if (template) this.pick(template, recent.params ?? {});
  }

  togglePin(row: TemplateRow): void {
    const pins = this.pins(), kept = pins.filter(p => p.elementName !== row.name);
    this.pins.set(kept.length < pins.length ? kept : [...pins, row.template]);
    store(PINS_KEY, this.pins());
  }

  // ── Writing ──

  /** WhatsApp takes no new line or tab inside a variable: pasted ones become spaces, the cursor stays where it was. */
  write(box: HTMLTextAreaElement, param: string): void {
    const oneLine = (text: string) => text.replace(/[\r\n\t]+/g, ' ');
    if (oneLine(box.value) !== box.value) {
      const at = oneLine(box.value.slice(0, box.selectionStart)).length;
      box.value = oneLine(box.value);
      box.setSelectionRange(at, at);
    }
    this.enterIn.set('');
    this.setValue(param, box.value);
  }

  enter(event: KeyboardEvent, param: string): void {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    this.enterIn.set(param);
  }

  /** `field`: its place in `fields`, as the box's id has it. */
  insert(field: number, text: string): void {
    const box = this.box(field);
    this.put(field, text, box.selectionStart + text.length);
  }

  /** The formatting signs around what is selected, the cursor before the closing one. */
  wrap(field: number, sign: string): void {
    const box = this.box(field), chosen = box.value.slice(box.selectionStart, box.selectionEnd);
    this.put(field, sign + chosen + sign, box.selectionStart + sign.length + chosen.length);
  }

  private put(field: number, text: string, cursor: number): void {
    const box = this.box(field);
    box.setRangeText(text);
    box.focus();
    box.setSelectionRange(cursor, cursor);
    this.setValue(this.fields()[field].param, box.value);
  }

  private box(field: number): HTMLTextAreaElement {
    return this.host.nativeElement.querySelector<HTMLTextAreaElement>(`#sen-box-${field}`)!;
  }

  private setValue(param: string, value: string): void {
    this.values.update(values => ({ ...values, [param]: value }));
    this.changed();
  }

  private changed(): void {
    this.asking.set(false);
    this.when.set(null);
    this.saved.set(false);
    this.scheduledNote.set(null);
  }

  writeOwnWords(param: string): void {
    this.ownWords.set(true);
    this.setValue(param, '');
    this.focusLater('.wm-box textarea');
  }

  // ── Recent messages ──

  save(): void {
    const template = this.selected();
    if (!template) return;
    const params: Record<string, string> = {};
    for (const f of this.fields()) {
      const value = (this.values()[f.param] ?? '').trim();
      if (value) params[f.param] = value;
    }
    if (!Object.keys(params).length) return;
    const text = watiPlain(template.bodyOriginal ?? template.body, params);
    const entry: RecentMessage = { templateName: template.elementName, params, timestamp: Date.now(), previewText: text.length > 100 ? `${text.slice(0, 100)}...` : text };
    const same = (m: RecentMessage) => m.templateName === entry.templateName && JSON.stringify(m.params) === JSON.stringify(entry.params);
    this.keep([entry, ...this.kept().filter(m => !same(m))].slice(0, RECENT_KEPT));
    this.saved.set(true);
  }

  forget(recent: RecentMessage): void {
    this.keep(this.kept().filter(m => m !== recent));
    if (!this.recents().length) this.pop.set('');
  }

  forgetAll(): void {
    this.keep(this.kept().filter(m => m.templateName !== this.selected()?.elementName));
    this.pop.set('');
  }

  private keep(list: RecentMessage[]): void {
    this.kept.set(list);
    store(RECENT_KEY, list);
  }

  private savedOn(timestamp: number, now: Date): string {
    const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const at = new Date(timestamp), days = Math.round((day(now) - day(at)) / 86_400_000);
    if (isNaN(days)) return '';
    const date = days === 0 ? 'Today' : days === 1 ? 'Yesterday' : formatDate(at, at.getFullYear() === now.getFullYear() ? 'd MMM' : 'd MMM y', 'en-US');
    return `${date}, ${formatDate(at, 'h:mm a', 'en-US')}`;
  }

  // ── The preview ──

  look(by: number): void {
    const all = this.receivers().length;
    if (all) this.who.set((this.at() + by + all) % all);
  }

  // ── Sending ──

  ask(): void {
    if (!this.ready()) return;
    this.pop.set('');
    this.asking.set(true);
    this.focusLater('.wm-back');
  }

  back(): void {
    this.asking.set(false);
    this.focusLater('.wm-send');
  }

  /** The second click of a double click on Send lands here: it is not an answer. */
  async send(event: MouseEvent): Promise<void> {
    if (event.detail > 1 || !this.ready() || this.run()) return;
    const template = this.selected();
    if (!this.templates().some(t => t.elementName === template.elementName)) return this.dropSelected();   // only an approved template goes out
    this.save();
    const people = this.receivers();
    this.sendingTo.set(people);
    this.stopping.set(false);
    this.asking.set(false);
    this.focusLater('.wm-run-head');
    const run = await sendWhatsapp({ template: template.elementName, params: this.typed(), people }, {
      // Without a limit a silent WATI would keep the dialog shut for as long as the function may run (30 minutes).
      post: body => firstValueFrom(this.http.post(WHATSAPP_FUNCTION, body).pipe(timeout(300_000))),
      pause: ms => new Promise(done => setTimeout(done, ms)),
      stopped: () => this.stopping(),
      show: run => this.run.set(run),
    });
    if (!this.left) return this.focusLater('.wm-done');
    const { title, line } = runText(run);   // the page was left meanwhile: the rest still went out, so say how it ended
    this.snackBar.open(`WhatsApp “${template.elementName}”: ${title}. ${run.sent === run.total ? '' : line}`.trim(), 'Close');
  }

  /** Back to an empty message for the same people. */
  another(): void {
    this.run.set(null);
    this.sendingTo.set(null);
    this.clear();
    void this.loadHolds();
    this.focusLater('.wm-find input');
  }

  private typed(): { name: string; value: string }[] {
    return this.fields().map(f => ({ name: f.param, value: this.values()[f.param].trim() }));
  }

  private clear(): void {
    this.selected.set(null);
    this.values.set({});
    this.changed();
    this.step.set('pick');
  }

  // ── Sending later ──

  openWhen(): void {
    if (!this.ready()) return;
    const now = new Date(), start = tomorrowAtTen(now);
    this.pop.set('');
    this.whenProblem.set('');
    this.today.set(dayValue(now));
    this.quick.set(quickTimes(now).map(q => ({ label: q.label, day: dayValue(q.at), time: timeValue(q.at) })));
    this.start.set({ day: dayValue(start), time: timeValue(start) });
    this.when.set({ ...this.start(), name: null });
    this.focusLater('.wm-when-day');
  }

  setWhen(change: { day?: string; time?: string; name?: string }): void {
    this.when.update(when => when && { ...when, ...change });
    this.whenProblem.set(change.name === undefined ? timeProblem(this.whenAt(), new Date()) : '');
  }

  closeWhen(): void {
    if (this.handing()) return;
    this.when.set(null);
    this.focusLater('.wm-later');
  }

  async scheduleIt(event: MouseEvent): Promise<void> {
    const when = this.when(), template = this.selected();
    if (event.detail > 1 || !when || !this.ready() || this.handing()) return;
    if (!this.templates().some(t => t.elementName === template.elementName)) return this.dropSelected();
    const wrong = timeProblem(this.whenAt(), new Date()) || (this.whenName().trim() ? '' : 'Give the broadcast a name.');
    this.whenProblem.set(wrong);
    if (wrong) return;
    this.save();
    this.handing.set(true);
    const answer = await this.schedule.schedule({
      template: template.elementName, name: this.whenName(), at: this.whenAt(),
      params: this.typed(), people: this.receivers(),
    });
    this.handing.set(false);
    if (this.left) {   // closed meanwhile: only bad news is worth a message
      if (!answer.ok) this.snackBar.open(`WhatsApp message not scheduled. ${answer.reason}`, 'Close');
      return;
    }
    if (!answer.ok && !answer.unsure) return this.whenProblem.set(answer.reason);
    // "unsure": WATI may have it, so it does not stay here, where one press could send it a second time. It is under Recent messages.
    const said = this.whenSaid(), count = `${answer.people} ${answer.people === 1 ? 'person' : 'people'}`;
    this.clear();
    this.scheduledNote.set({ ok: answer.ok, text: answer.ok ? `Scheduled: ${said}, ${count}.${answer.leftOut ? ` ${answer.leftOut} left out: on hold, or no usable phone number.` : ''}` : answer.reason });
    this.waiting()?.show(answer.made);
  }

  // ── Leaving ──

  close(): void {
    this.dialogRef.close();
  }

  /** Escape, or a click outside: one step back; the dialog itself closes only when nothing typed would be lost. */
  private stepOut(): void {
    if (this.handing() || (this.run() && !this.run()!.ended)) return;
    if (this.run()) this.close();
    else if (this.waiting()?.open()) this.waiting()!.close();
    else if (this.pop()) this.pop.set('');
    else if (this.when()) this.closeWhen();
    else if (this.asking()) this.back();
    else if (this.saved() || !this.selected() || Object.values(this.values()).every(v => !v.trim() || v === NAME)) this.close();
  }

  private focusLater(where: string): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(where)?.focus(), { injector: this.injector });
  }
}
