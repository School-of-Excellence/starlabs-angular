import { CommonModule } from '@angular/common';
import { Component, ElementRef, EventEmitter, HostListener, Input, NgZone, OnChanges, OnDestroy, Output, SimpleChanges } from '@angular/core';
import { Firestore, doc, getDoc, setDoc } from '@angular/fire/firestore';
import { FormsModule } from '@angular/forms';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { WatiTemplateOption, WorkshopChallengesv2Component } from '../../challenges/workshop-challengesv2.component';
import { MAIL_SOURCES, MailEmailData, MailSource, MailTemplateOption, WORKSHOP_SETTINGS_COLLECTION } from '../mail-template-map';
import {
  AUTO_COMMUNICATION_FIELD,
  AUTO_STATUSES,
  AutoChannel,
  AutoCommunication,
  AutoRule,
  AutoStatus,
  MainChallenge,
  autoCommunicationFingerprint,
  buildAutoCommunication,
  mainChallenges,
  readAutoCommunication,
  ruleProblem,
  ruleSends,
  ruleSummary,
  ruleVariables,
} from './auto-communication';

interface TemplateRow { id: string; name: string; note: string; variables: string[]; }

/**
 * Settings → Communication → Auto communication (hook prefix `wac`): one switch, and for each
 * main challenge what goes to the people In progress and Not started in it. Saves on its own,
 * into `workshopsettings/{id}.autocommunication` (auto-communication.ts); the 9 PM cloud function
 * sends it. The email templates come from the Settings tab, which already lists them.
 */
@Component({
  selector: 'app-auto-communication',
  imports: [CommonModule, FormsModule, MatSnackBarModule],
  templateUrl: './auto-communication.component.html',
  styleUrl: './auto-communication.component.css',
})
export class AutoCommunicationComponent implements OnChanges, OnDestroy {
  @Input() emailTemplates: MailTemplateOption[] = [];
  @Input() emailTemplatesLoaded = false;
  @Input() emailTemplatesLoading = false;
  @Input() emailTemplatesError = '';
  /** Why there is nothing to set up yet (the workshop is not created), shown instead of the section; '' when there is. */
  @Input() blocked = '';
  /** true: read them again, one was changed in the template editor. */
  @Output() needEmailTemplates = new EventEmitter<boolean>();
  /** Whether it is on, as saved. */
  @Output() enabledChange = new EventEmitter<boolean>();

  private workshopId = '';
  challenges: MainChallenge[] = [];
  private settingsDoc: any = null;
  @Input() set workshop(v: { id: string | null; data: any }) {
    this.challenges = mainChallenges(v?.data);
    if (this.loaded) this.addNewChallenges();
    if (v?.id && v.id !== this.workshopId) { this.workshopId = v.id; this.load(); }
  }

  readonly statuses = AUTO_STATUSES;
  readonly channels: { key: AutoChannel; label: string }[] = [{ key: 'wati', label: 'WhatsApp template' }, { key: 'email', label: 'Email template' }];
  readonly sources = MAIL_SOURCES;
  readonly summary = ruleSummary;
  readonly sends = ruleSends;

  state: AutoCommunication = { enabled: false, challenges: {} };
  private savedPrint = '';
  /** The switch as saved. */
  private savedOn = false;
  loaded = false;
  loadError = '';
  saving = false;
  saveError = '';
  justSaved = false;
  private savedTimer: any = null;
  private destroyed = false;

  openChallenge = '';
  openPopover = '';
  search = '';

  watiTemplates: WatiTemplateOption[] = [];
  watiLoad: 'idle' | 'loading' | 'done' | 'error' = 'idle';

  constructor(private firestore: Firestore, private snackBar: MatSnackBar, private zone: NgZone, private host: ElementRef<HTMLElement>) { }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['emailTemplatesLoaded'] && this.emailTemplatesLoaded) this.revealPopover();
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    if (this.savedTimer) clearTimeout(this.savedTimer);
  }

  // Its own attribute, not the Settings tab's `data-pop`: a click here must still close a list open there.
  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (this.openPopover && !(event.target as HTMLElement).closest('[data-acpop]')) this.closePopover();
  }
  @HostListener('document:keydown.escape')
  closePopover(): void { this.openPopover = ''; this.search = ''; }
  togglePopover(id: string): void {
    const open = this.openPopover !== id;
    this.closePopover();
    if (open) { this.openPopover = id; this.revealPopover(); }
  }
  /** A list opened low on the page hangs below the window: scroll until all of it can be clicked. */
  private revealPopover(): void {
    if (!this.openPopover) return;
    setTimeout(() => this.host.nativeElement.querySelector('.pop')?.scrollIntoView({ block: 'nearest' }));
  }

  // ───────────────────────── load / save ─────────────────────────
  async load(): Promise<void> {
    if (!this.workshopId) return;
    this.loadError = '';
    try {
      const snap = await getDoc(doc(this.firestore, WORKSHOP_SETTINGS_COLLECTION, this.workshopId));
      if (this.destroyed) return;
      this.zone.run(() => {
        this.settingsDoc = snap.data() || null;
        this.state = readAutoCommunication(this.settingsDoc, this.challenges);
        this.savedPrint = this.print;
        this.savedOn = this.state.enabled;
        this.loaded = true;
        this.enabledChange.emit(this.state.enabled);
      });
    } catch (err) {
      console.error('Could not read the auto communication settings:', err);
      if (!this.destroyed) this.zone.run(() => { this.loadError = 'Could not read the saved auto communication.'; });
    }
  }

  /** A challenge added in the Challenges tab after this was read gets its (empty) rules too. */
  private addNewChallenges(): void {
    const fresh = readAutoCommunication(this.settingsDoc, this.challenges.filter(c => !this.state.challenges[c.id]));
    Object.assign(this.state.challenges, fresh.challenges);
  }

  private get print(): string { return autoCommunicationFingerprint(this.state, this.challenges, this.variablesOf); }
  get dirty(): boolean { return this.loaded && this.print !== this.savedPrint; }

  /** The first rule that is not filled in, in words; '' when all are. */
  private get problem(): string {
    for (const [i, c] of this.challenges.entries()) {
      for (const s of this.statuses) {
        const r = this.rule(c, s.key);
        const gone = this.switchingOn ? this.channels.find(ch => this.missing(r, ch.key)) : undefined;   // while it runs only a warning: other rules can still be changed
        const problem = ruleProblem(r, this.variablesOf)
          || (this.unrecorded(r, 'email') ? "the email template's variables were not recorded, choose another template" : '')
          || (gone ? `the ${gone.key === 'wati' ? 'WhatsApp' : 'email'} template is no longer approved, choose another or remove it` : '');
        if (problem) return `${i + 1}. ${s.label}: ${problem}`;
      }
    }
    return '';
  }
  private get switchingOn(): boolean { return this.state.enabled && !this.savedOn; }
  /** Switching off never waits for a rule: Save then stores the switch alone, and the rules stay as they were saved. */
  private get onlyOff(): boolean { return this.savedOn && !this.state.enabled && !!this.problem; }

  /**
   * The templates of the rules that send, looked at again when it is switched on: one may have got a new variable, or be
   * gone, while this was off, and nobody opened the challenge. '' when it is not being switched on, or when they are all here.
   */
  get check(): '' | 'loading' | 'error' {
    if (!this.switchingOn) return '';
    const states = this.channelsInUse().map(channel => channel === 'email' && this.emailTemplatesLoading ? 'loading'
      : channel === 'email' && this.emailTemplatesError ? 'error' : this.templateState(channel));   // an older list may still be shown
    return states.includes('error') ? 'error' : states.includes('loading') ? 'loading' : '';
  }
  private channelsInUse(): AutoChannel[] {
    const rules = this.challenges.flatMap(c => this.statuses.map(s => this.rule(c, s.key)));
    return this.channels.map(ch => ch.key).filter(channel => rules.some(r => this.chosen(r, channel)));
  }
  loadTemplatesInUse(again = false): void { this.channelsInUse().forEach(channel => this.retry(channel, again)); }
  toggleEnabled(): void {
    this.state.enabled = !this.state.enabled;
    if (this.state.enabled) this.loadTemplatesInUse(this.switchingOn);
  }

  /** What still stops Save, in words; '' when nothing does. While `onlyOff`: what stays open after it. */
  get blocker(): string {
    if (this.onlyOff) return `Save switches it off now. Still to fill in: ${this.problem}`;
    return this.problem || { '': '', loading: 'Checking the templates…', error: 'Could not load the templates to check them.' }[this.check];
  }
  get canSave(): boolean { return this.dirty && !this.saving && !this.blocked && (this.onlyOff || !this.blocker); }

  async save(): Promise<void> {
    if (!this.canSave || !this.workshopId) return;
    if (this.onlyOff) return this.saveOff();
    const value = buildAutoCommunication(this.state, this.challenges, this.variablesOf);
    const print = this.print;
    // The map is replaced whole.
    await this.write(value, AUTO_COMMUNICATION_FIELD, () => print, 'Auto communication saved');
  }

  /** The switch alone. What was changed in the rules stays on the screen, unsaved. */
  private saveOff(): Promise<void> {
    const value = { ...this.settingsDoc?.[AUTO_COMMUNICATION_FIELD], enabled: false };
    return this.write(value, `${AUTO_COMMUNICATION_FIELD}.enabled`,
      () => autoCommunicationFingerprint(readAutoCommunication(this.settingsDoc, this.challenges), this.challenges, this.variablesOf), 'Auto communication is off');
  }

  /** Stores `field` of `value`; the rest of the document is left as it is. `print`: the fingerprint of what is stored then. */
  private async write(value: any, field: string, print: () => string, done: string): Promise<void> {
    this.saving = true;
    this.saveError = '';
    try {
      await setDoc(
        doc(this.firestore, WORKSHOP_SETTINGS_COLLECTION, this.workshopId),
        { workshopid: this.workshopId, [AUTO_COMMUNICATION_FIELD]: value },
        { mergeFields: ['workshopid', field] },
      );
      if (this.destroyed) return;
      this.zone.run(() => {
        this.settingsDoc = { ...this.settingsDoc, [AUTO_COMMUNICATION_FIELD]: value };
        this.savedPrint = print();
        this.savedOn = value.enabled;
        this.justSaved = true;
        if (this.savedTimer) clearTimeout(this.savedTimer);
        this.savedTimer = setTimeout(() => { this.justSaved = false; }, 4000);
        this.enabledChange.emit(value.enabled);
        this.snackBar.open(done, 'Close', { duration: 2000, panelClass: 'sx-snack' });
      });
    } catch (err) {
      console.error('Error saving auto communication:', err);
      this.zone.run(() => { this.saveError = 'Could not save. Please try again.'; });
    } finally {
      this.zone.run(() => { this.saving = false; });
    }
  }

  // ───────────────────────── challenges and rules ─────────────────────────
  toggleChallenge(id: string): void {
    this.openChallenge = this.openChallenge === id ? '' : id;
    this.closePopover();
    if (this.openChallenge) { this.loadWati(); this.needEmailTemplates.emit(false); }
  }
  rule(c: MainChallenge, status: AutoStatus): AutoRule { return this.state.challenges[c.id][status]; }
  /** Whole numbers from 1; anything else is "not filled in". */
  toCount(v: any): number | null { const n = Math.floor(Number(v)); return n >= 1 ? n : null; }

  // ───────────────────────── templates ─────────────────────────
  loadWati(again = false): void {
    if (this.watiLoad === 'loading' || (this.watiLoad === 'done' && !again)) return;
    this.watiLoad = 'loading';
    WorkshopChallengesv2Component.loadWatiTemplates(this.firestore)
      .then(raw => this.zone.run(() => {
        this.watiTemplates = WorkshopChallengesv2Component.approvedWatiTemplates(raw);
        this.watiLoad = 'done';
        this.revealPopover();
      }))
      .catch(e => this.zone.run(() => {
        console.error('WATI templates could not be loaded:', e?.message || e);
        this.watiLoad = 'error';
      }));
  }
  templateState(channel: AutoChannel): 'loading' | 'done' | 'error' {
    if (channel === 'wati') return this.watiLoad === 'idle' ? 'loading' : this.watiLoad;
    return this.emailTemplatesLoaded ? 'done' : this.emailTemplatesError ? 'error' : 'loading';
  }
  retry(channel: AutoChannel, again = false): void { channel === 'wati' ? this.loadWati(again) : this.needEmailTemplates.emit(again); }

  /**
   * The rows of a channel, built once per loaded list. An account has hundreds of templates: new row
   * objects on every check made Angular rebuild the open list at each event, which was slow, and a
   * row replaced between pressing and releasing the mouse never got its click.
   */
  private readonly lists = new Map<AutoChannel, { from: unknown; rows: TemplateRow[]; byId: Map<string, TemplateRow>; query: string; matches: TemplateRow[] }>();
  private list(channel: AutoChannel) {
    const from = channel === 'wati' ? this.watiTemplates : this.emailTemplates;
    let list = this.lists.get(channel);
    if (!list || list.from !== from) {
      const rows = channel === 'wati' ? this.watiRows() : this.emailRows();
      list = { from, rows, byId: new Map(rows.map(r => [r.id, r])), query: '', matches: rows };
      this.lists.set(channel, list);
    }
    return list;
  }
  private watiRows(): TemplateRow[] {
    return this.watiTemplates.map(t => ({ id: t.name, name: t.name, note: t.category ? t.category.charAt(0).toUpperCase() + t.category.slice(1).toLowerCase() : '', variables: t.params }));
  }
  private emailRows(): TemplateRow[] {
    return this.emailTemplates.map(t => ({ id: t.id, name: t.name, note: t.variablesRecorded ? '' : 'Variables not recorded', variables: t.variables }));
  }
  filteredRows(channel: AutoChannel): TemplateRow[] {
    const list = this.list(channel);
    const q = this.search.trim().toLowerCase();
    if (q !== list.query) {
      list.query = q;
      list.matches = q ? list.rows.filter(t => t.name.toLowerCase().includes(q)) : list.rows;
    }
    return list.matches;
  }
  private find(channel: AutoChannel, id: string): TemplateRow | undefined { return this.list(channel).byId.get(id); }
  private variablesOf = (channel: AutoChannel, id: string): string[] | null =>
    this.templateState(channel) === 'done' ? this.find(channel, id)?.variables ?? null : null;

  chosen(r: AutoRule, channel: AutoChannel): string { return channel === 'wati' ? r.watitemplate : r.emailtemplate; }
  chosenLabel(r: AutoRule, channel: AutoChannel): string {
    const id = this.chosen(r, channel);
    if (!id) return 'Choose a template…';
    return this.find(channel, id)?.name || (channel === 'wati' ? id : this.templateState(channel) === 'done' ? 'Saved template' : 'Loading…');
  }
  /** The saved template is not among the approved ones any more. */
  missing(r: AutoRule, channel: AutoChannel): boolean {
    const id = this.chosen(r, channel);
    return !!id && this.templateState(channel) === 'done' && !this.find(channel, id);
  }
  /** Its variables are unknown, so they can't be filled here. */
  unrecorded(r: AutoRule, channel: AutoChannel): boolean {
    return channel === 'email' && !!r.emailtemplate && this.emailTemplates.some(t => t.id === r.emailtemplate && !t.variablesRecorded);
  }
  pick(r: AutoRule, channel: AutoChannel, id: string): void {
    // The values stay: a variable the next template shares keeps what was chosen for it.
    if (channel === 'wati') r.watitemplate = id; else r.emailtemplate = id;
    this.closePopover();
  }

  // ───────────────────────── variables ─────────────────────────
  variables(r: AutoRule, channel: AutoChannel): string[] { return ruleVariables(r, channel, this.variablesOf); }
  private data(r: AutoRule, channel: AutoChannel): MailEmailData { return channel === 'wati' ? r.watimessage : r.emailmessage; }
  sourceOf(r: AutoRule, channel: AutoChannel, v: string): MailSource | null { return this.data(r, channel)[v]?.type || null; }
  sourceLabel(r: AutoRule, channel: AutoChannel, v: string): string {
    return this.sources.find(s => s.key === this.sourceOf(r, channel, v))?.label || 'Choose…';
  }
  staticText(r: AutoRule, channel: AutoChannel, v: string): string { return this.data(r, channel)[v]?.value ?? ''; }
  setSource(r: AutoRule, channel: AutoChannel, v: string, type: MailSource): void {
    this.data(r, channel)[v] = type === 'static' ? { type, value: this.staticText(r, channel, v) } : { type };
    this.closePopover();
  }
  setStatic(r: AutoRule, channel: AutoChannel, v: string, value: string): void { this.data(r, channel)[v] = { type: 'static', value }; }
  token(v: string): string { return '{{' + v + '}}'; }

  trackById = (_: number, c: MainChallenge) => c.id;
  trackByValue = (_: number, v: string) => v;
  trackByRow = (_: number, t: TemplateRow) => t.id;
}
