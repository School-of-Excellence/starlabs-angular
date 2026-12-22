import { ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, Injector, input, signal, afterNextRender, viewChild } from '@angular/core';
import { formatDate, NgTemplateOutlet } from '@angular/common';
import { watiButtons, watiHeader } from './wati-template';
import { whatsappRuns } from './whatsapp-text';

/**
 * The message in WhatsApp on an iPhone (operator, 2026-12-22: "strictly look like a whatsapp", "iphone theme not android").
 * The colours and shapes here copy WhatsApp for iOS, light mode: they are not our design system's.
 */
@Component({
  selector: 'app-whatsapp-phone',
  standalone: true,
  imports: [NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ip">
      <div class="ip-screen">
        <div class="ip-status" aria-hidden="true">
          <b>{{ clock }}</b><i class="ip-island"></i>
          <span>
            <svg width="17" height="11" viewBox="0 0 17 11"><rect x="0" y="7" width="3" height="4" rx=".8"/><rect x="4.6" y="4.8" width="3" height="6.2" rx=".8"/><rect x="9.2" y="2.4" width="3" height="8.6" rx=".8"/><rect x="13.8" y="0" width="3" height="11" rx=".8"/></svg>
            <svg width="16" height="11" viewBox="0 0 16 11.5"><path d="M8 2.3c2.2 0 4.2.9 5.7 2.3.1.1.3.1.4 0l1.1-1.1c.1-.1.1-.3 0-.5A10.4 10.4 0 0 0 .8 3c-.1.2-.1.4 0 .5l1.1 1.1c.1.1.3.1.4 0A8.2 8.2 0 0 1 8 2.3zm0 3.7c1.2 0 2.3.4 3.1 1.2.1.1.3.1.5 0l1.1-1.1c.1-.1.1-.3 0-.5a6.8 6.8 0 0 0-9.4 0c-.1.2-.1.4 0 .5l1.1 1.1c.2.1.4.1.5 0C5.7 6.4 6.8 6 8 6zm2.2 2.5c.1-.1.1-.3 0-.4a3.3 3.3 0 0 0-4.4 0c-.1.1-.1.3 0 .4l2 1.9c.1.1.3.1.4 0z"/></svg>
            <svg width="26" height="12" viewBox="0 0 26 12"><rect x=".5" y=".5" width="22" height="11" rx="3.4" fill="none" stroke="#000" stroke-opacity=".4"/><rect x="2" y="2" width="19" height="8" rx="2.1"/><path d="M24 4v4c.8-.3 1.4-1.1 1.4-2S24.8 4.3 24 4z" opacity=".45"/></svg>
          </span>
        </div>
        <div class="wa-nav">
          <svg class="wa-back" width="12" height="20" viewBox="0 0 12 20" aria-hidden="true"><path d="M10 2 2.2 10 10 18"/></svg>
          <span class="wa-face" aria-hidden="true">A&amp;H</span>
          <span class="wa-who"><b>A&amp;H <svg width="15" height="15" viewBox="0 0 24 24" aria-label="Verified"><path fill="#0a84ff" d="M12 1.5l2.7 2.3 3.5-.4 1 3.4 3.1 1.7-1.2 3.3 1.2 3.4-3.1 1.7-1 3.4-3.5-.4L12 22.5l-2.7-2.6-3.5.4-1-3.4-3.1-1.7 1.2-3.4-1.2-3.3 3.1-1.7 1-3.4 3.5.4z"/><path d="M7.8 12.2l2.9 2.9 5.5-6" fill="none" stroke="#fff" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/></svg></b><small>Business account</small></span>
          <svg class="wa-line" width="25" height="25" viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="6" width="13.5" height="12" rx="3.5"/><path d="M15.5 10.7l5-3c.5-.3 1 0 1 .5v7.6c0 .5-.5.8-1 .5l-5-3"/></svg>
          <svg class="wa-line" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M8.2 3.5 5.5 4A2.5 2.5 0 0 0 3.5 6.7C4.3 14 10 19.7 17.3 20.5a2.5 2.5 0 0 0 2.7-2l.5-2.7a1.5 1.5 0 0 0-.9-1.6l-3-1.3a1.5 1.5 0 0 0-1.7.4l-1.1 1.3a11 11 0 0 1-4.4-4.4l1.3-1.1a1.5 1.5 0 0 0 .4-1.7l-1.3-3a1.5 1.5 0 0 0-1.6-.9z"/></svg>
        </div>
        <div class="wa-chat" #chat>
          <div class="wa-day">Today</div>
          <div class="wa-lock"><svg width="9" height="11" viewBox="0 0 9 11" aria-hidden="true"><path d="M7.5 4.5V3a3 3 0 0 0-6 0v1.5A1 1 0 0 0 .5 5.5V9a1.5 1.5 0 0 0 1.5 1.5h5A1.5 1.5 0 0 0 8.5 9V5.5a1 1 0 0 0-1-1zm-1 0h-4V3a2 2 0 0 1 4 0z"/></svg> Messages are end-to-end encrypted. Only people in this chat can read them. <b>Learn more</b></div>
          @if (template(); as t) {
            <div class="wa-msg" [class.wa-wide]="header().kind === 'image' || header().kind === 'video' || header().kind === 'document' || buttons().length">
              <svg class="wa-tail" width="17" height="18" viewBox="0 0 17 18" aria-hidden="true"><path d="M17 0v18c-5 0-8.5-1.3-10.7-3.5C4.6 16.3 2.5 17.2 0 17.4 3.5 15 5 11.5 5 7V0z"/></svg>
              @switch (header().kind) {
                @case ('image') {
                  <div class="wa-pic">
                    @if (header().link && broken() !== header().link) { <img [src]="header().link" alt="" (error)="broken.set(header().link)"> }
                    @else { <span class="wa-nopic"><svg width="34" height="34" viewBox="0 0 24 24"><rect x="3" y="4.5" width="18" height="15" rx="3"/><circle cx="8.5" cy="10" r="1.7"/><path d="M3.5 17l5-4.5 3.5 3 3.5-3.5 5 5"/></svg>Picture</span> }
                  </div>
                }
                @case ('video') { <div class="wa-pic"><span class="wa-nopic wa-video"><svg width="46" height="46" viewBox="0 0 46 46"><circle cx="23" cy="23" r="23" fill="#000" fill-opacity=".5"/><path d="M18.5 14.5v17l14-8.5z" fill="#fff"/></svg></span></div> }
                @case ('document') { <div class="wa-pic"><span class="wa-file"><svg width="24" height="28" viewBox="0 0 24 28"><path d="M3 0h12l9 9v16a3 3 0 0 1-3 3H3a3 3 0 0 1-3-3V3a3 3 0 0 1 3-3z" fill="#f0554a"/><path d="M15 0l9 9h-6a3 3 0 0 1-3-3z" fill="#fff" fill-opacity=".45"/></svg>Document</span></div> }
                @case ('text') { <div class="wa-head">@for (r of headRuns(); track $index) {<span [class.wa-todo]="r.missing" [attr.data-part]="r.param">{{ r.text }}</span>}</div> }
              }
              <div class="wa-text">@for (r of runs(); track $index) {<span [class.wa-b]="r.bold" [class.wa-i]="r.italic" [class.wa-s]="r.strike" [class.wa-m]="r.mono" [class.wa-link]="r.link" [class.wa-todo]="r.missing" [attr.data-part]="r.param">{{ r.text }}</span>}@if (!t.footer) {<ng-container [ngTemplateOutlet]="time" />}</div>
              @if (t.footer) { <div class="wa-small">{{ t.footer }}<ng-container [ngTemplateOutlet]="time" /></div> }
              @for (b of buttons(); track $index) {
                <div class="wa-act">
                  @switch (b.kind) {
                    @case ('link') { <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path d="M13.5 4H20v6.5M20 4l-9.5 9.5M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/></svg> }
                    @case ('call') { <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path d="M8.2 3.5 5.5 4A2.5 2.5 0 0 0 3.5 6.7C4.3 14 10 19.7 17.3 20.5a2.5 2.5 0 0 0 2.7-2l.5-2.7a1.5 1.5 0 0 0-.9-1.6l-3-1.3a1.5 1.5 0 0 0-1.7.4l-1.1 1.3a11 11 0 0 1-4.4-4.4l1.3-1.1a1.5 1.5 0 0 0 .4-1.7l-1.3-3a1.5 1.5 0 0 0-1.6-.9z"/></svg> }
                    @default { <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 5 3.5 11.5 10 18M4 11.5h9a7 7 0 0 1 7 7"/></svg> }
                  }
                  {{ b.text }}
                </div>
              }
            </div>
          }
        </div>
        <div class="wa-bar" aria-hidden="true">
          <svg class="wa-line" width="25" height="25" viewBox="0 0 24 24"><path d="M12 4.5v15M4.5 12h15"/></svg>
          <span class="wa-field"><svg class="wa-line" width="20" height="20" viewBox="0 0 24 24"><path d="M20.5 13.5V8A4.5 4.5 0 0 0 16 3.5H8A4.5 4.5 0 0 0 3.5 8v8A4.5 4.5 0 0 0 8 20.5h5.5z"/><path d="M20.5 13.5H17a3.5 3.5 0 0 0-3.5 3.5v3.5"/></svg></span>
          <svg class="wa-line" width="25" height="25" viewBox="0 0 24 24"><path d="M3 9.5A2.5 2.5 0 0 1 5.5 7h1.7l1.3-2.2a1.5 1.5 0 0 1 1.3-.8h4.4a1.5 1.5 0 0 1 1.3.8L16.8 7h1.7A2.5 2.5 0 0 1 21 9.5v7a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 16.5z"/><circle cx="12" cy="12.8" r="3.4"/></svg>
          <svg class="wa-line" width="25" height="25" viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/></svg>
        </div>
        <i class="ip-home" aria-hidden="true"></i>
      </div>
    </div>
    <ng-template #time><span class="wa-time">{{ clock }} {{ half }}</span></ng-template>
  `,
  styles: `
    :host { display: flex; justify-content: center; min-height: 0; width: 100%; }
    * { box-sizing: border-box; }
    svg { display: block; flex: none; }
    .ip { width: 100%; max-width: 384px; display: flex; min-height: 0; padding: 7px; border-radius: 46px; background: #0b0b0d; box-shadow: 0 0 0 1.5px #6d7076, 0 0 0 3px #2b2d31, 0 12px 30px rgba(16, 28, 42, .22); }
    .ip-screen { flex: 1; min-width: 0; display: flex; flex-direction: column; border-radius: 39px; overflow: hidden; background: #f6f6f6; color: #0a0a0a; font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Helvetica Neue', Arial, sans-serif; line-height: 1.3; letter-spacing: -.01em; -webkit-font-smoothing: antialiased; }
    .ip-status { flex: none; position: relative; display: flex; align-items: center; justify-content: space-between; height: 40px; padding: 5px 22px 0 30px; }
    .ip-status b { font-size: 15px; font-weight: 600; }
    .ip-status span { display: flex; align-items: center; gap: 5px; }
    .ip-island { position: absolute; left: 50%; top: 9px; width: 92px; height: 26px; margin-left: -46px; border-radius: 13px; background: #000; }

    .wa-line { fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
    .wa-nav { flex: none; display: flex; align-items: center; gap: 9px; padding: 5px 14px 8px 10px; border-bottom: .5px solid #c9c9cc; }
    .wa-nav > .wa-line { margin-left: 9px; }
    .wa-back { fill: none; stroke: #0a0a0a; stroke-width: 2.3; stroke-linecap: round; stroke-linejoin: round; margin-right: 3px; }
    .wa-face { width: 36px; height: 36px; border-radius: 50%; background: #1a3c5e; color: #fff; display: grid; place-items: center; font-size: 12px; font-weight: 700; flex: none; }
    .wa-who { min-width: 0; margin-right: auto; white-space: nowrap; }
    .wa-who b { display: flex; align-items: center; gap: 4px; font-size: 16px; font-weight: 600; line-height: 1.2; }
    .wa-who small { display: block; font-size: 12px; line-height: 1.25; color: #6c6c70; overflow: hidden; text-overflow: ellipsis; }

    .wa-chat { position: relative; flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: none; padding: 9px 12px 14px 16px; background-color: #f0e9e0; background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180' fill='none' stroke='%23e0d6c8' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M14 22a9 9 0 1 1 5 8l-6 2z'/%3E%3Cpath d='M70 16c4-6 12-2 8 5l-8 8-8-8c-4-7 4-11 8-5z'/%3E%3Crect x='112' y='14' width='26' height='18' rx='4'/%3E%3Ccircle cx='125' cy='23' r='5'/%3E%3Cpath d='M160 40l3 7 7 1-5 5 1 7-6-4-6 4 1-7-5-5 7-1z'/%3E%3Cpath d='M20 74h18l-3 18H23z M24 74c0-9 10-9 10 0'/%3E%3Cpath d='M66 62c10 0 16 6 16 16-10 0-16-6-16-16z M66 62l22 22'/%3E%3Ccircle cx='122' cy='78' r='12'/%3E%3Cpath d='M122 71v7l5 3'/%3E%3Cpath d='M154 92c6 0 6-9 0-9 0 12 14 14 14 4'/%3E%3Cpath d='M18 126l22-8-8 22-4-10z'/%3E%3Cpath d='M66 120v20 M66 122l14-4v18'/%3E%3Ccircle cx='62' cy='140' r='4'/%3E%3Ccircle cx='76' cy='136' r='4'/%3E%3Cpath d='M108 122h24v16h-24z M108 122l12 9 12-9'/%3E%3Cpath d='M156 122l12 12 M168 122l-12 12'/%3E%3Cpath d='M30 164c6-8 14 8 20 0s14 8 20 0'/%3E%3Cpath d='M98 160a8 8 0 0 0 14 6 8 8 0 0 1-6-12 8 8 0 0 0-8 6z'/%3E%3Cpath d='M142 158l8 12 12-14'/%3E%3C/svg%3E"); }
    .wa-chat::-webkit-scrollbar { display: none; }
    .wa-day { display: table; margin: 0 auto 9px; padding: 4px 11px; border-radius: 12px; background: rgba(255, 255, 255, .92); color: #4b4b4f; font-size: 12px; font-weight: 500; box-shadow: 0 .5px 1px rgba(0, 0, 0, .1); }
    .wa-lock { margin: 0 auto 12px; max-width: 286px; padding: 7px 12px; border-radius: 12px; background: #fdf3cf; color: #55523f; font-size: 12px; line-height: 1.35; text-align: center; box-shadow: 0 .5px 1px rgba(0, 0, 0, .08); }
    .wa-lock svg { display: inline; vertical-align: -1px; fill: currentColor; }
    .wa-lock b { font-weight: 600; }

    .wa-msg { position: relative; width: fit-content; min-width: 116px; max-width: 86%; border-radius: 17px; background: #fff; box-shadow: 0 .5px 1px rgba(0, 0, 0, .13); }
    .wa-msg.wa-wide { width: 86%; }
    .wa-tail { position: absolute; left: -5px; bottom: 0; fill: #fff; }
    .wa-pic { position: relative; padding: 4px 4px 0; }
    .wa-pic img { display: block; width: 100%; max-height: 260px; object-fit: cover; border-radius: 13px; }
    .wa-nopic { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; aspect-ratio: 1.91; border-radius: 13px; background: #e9e9ee; color: #8e8e93; font-size: 13px; }
    .wa-nopic svg { fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
    .wa-video { background: linear-gradient(#8f959c, #5d636a); }
    .wa-video svg { stroke: none; }
    .wa-file { display: flex; align-items: center; gap: 10px; padding: 11px 12px; border-radius: 13px; background: #f2f2f4; font-size: 15px; }
    .wa-head, .wa-text, .wa-small { position: relative; padding: 0 12px; overflow-wrap: anywhere; }
    .wa-head { padding-top: 8px; font-size: 15.5px; font-weight: 600; }
    .wa-text { padding-top: 7px; padding-bottom: 7px; font-size: 15.5px; line-height: 1.31; white-space: pre-wrap; }
    .wa-head + .wa-text { padding-top: 3px; }
    .wa-small { padding-bottom: 7px; margin-top: -3px; font-size: 13px; color: #8a8a8e; }
    .wa-text::after, .wa-small::after { content: ''; display: block; clear: both; }
    .wa-time { float: right; margin: 6px -2px -2px 12px; font-size: 11px; line-height: 14px; color: #8a8a8e; white-space: nowrap; }
    .wa-b { font-weight: 600; }
    .wa-i { font-style: italic; }
    .wa-s { text-decoration: line-through; }
    .wa-m { font-family: ui-monospace, 'SF Mono', Menlo, monospace; font-size: .92em; }
    .wa-link { color: #0b7ad1; text-decoration: underline; }
    .wa-todo { color: #9a9aa0; }
    .wa-act { position: relative; display: flex; align-items: center; justify-content: center; gap: 7px; min-height: 43px; padding: 9px 12px; border-top: .5px solid #d5d5d9; color: #1b8755; font-size: 15.5px; text-align: center; }
    .wa-act svg { fill: none; stroke: currentColor; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }

    .wa-bar { flex: none; display: flex; align-items: center; gap: 11px; padding: 6px 12px 4px 10px; border-top: .5px solid #c9c9cc; }
    .wa-field { flex: 1; min-width: 0; height: 33px; display: flex; align-items: center; justify-content: flex-end; padding: 0 8px; border-radius: 17px; border: .5px solid #d1d1d6; background: #fff; color: #55555a; }
    .ip-home { flex: none; width: 124px; height: 4.5px; margin: 8px auto 7px; border-radius: 3px; background: #0a0a0a; }

    @media (max-height: 800px) {
      .ip { border-radius: 38px; }
      .ip-screen { border-radius: 31px; }
      .ip-status { height: 34px; padding-top: 3px; }
      .ip-island { top: 7px; width: 80px; height: 22px; margin-left: -40px; }
      .wa-nav { padding: 2px 14px 6px 10px; }
      .ip-home { margin: 4px auto 6px; }
    }
  `,
})
export class WhatsappPhone {
  /** WATI's template; nothing chosen yet: an empty chat. */
  readonly template = input<any>(null);
  readonly values = input<Record<string, string>>({});
  /** Whose phone it is. */
  readonly person = input('');
  /** The variable being written: the chat keeps it in sight. */
  readonly part = input('');

  readonly header = computed(() => watiHeader(this.template()));
  readonly buttons = computed(() => watiButtons(this.template()));
  readonly headRuns = computed(() => whatsappRuns(this.header().text, this.values(), this.person()));
  readonly runs = computed(() => whatsappRuns(this.template()?.bodyOriginal ?? this.template()?.body, this.values(), this.person()));
  readonly broken = signal('');

  private readonly opened = new Date();
  readonly clock = formatDate(this.opened, 'h:mm', 'en-US');
  readonly half = formatDate(this.opened, 'a', 'en-US');

  private readonly chat = viewChild.required<ElementRef<HTMLElement>>('chat');
  private shown = '';

  constructor() {
    const injector = inject(Injector);
    effect(() => {
      const name = this.template()?.elementName ?? '', part = this.part();
      this.runs(); this.headRuns();
      afterNextRender(() => this.scroll(name, part), { injector });
    });
  }

  /** A new message shows from its start; while writing, the chat moves only when the part being written is out of sight. */
  private scroll(name: string, part: string): void {
    const chat = this.chat().nativeElement;
    const message = chat.querySelector<HTMLElement>('.wa-msg');
    if (!message) { this.shown = ''; return; }
    if (name !== this.shown) { chat.scrollTop = message.offsetTop - 10; this.shown = name; }
    const at = part ? [...chat.querySelectorAll<HTMLElement>('[data-part]')].find(e => e.dataset['part'] === part) : null;
    if (!at) return;
    const a = at.getBoundingClientRect(), c = chat.getBoundingClientRect(), zoom = c.height / chat.offsetHeight || 1;
    if (a.top < c.top + 8 || a.bottom > c.bottom - 24) chat.scrollTop += (a.top - c.top) / zoom - chat.clientHeight / 2;
  }
}
