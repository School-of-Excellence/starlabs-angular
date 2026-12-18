import { CommonModule, DatePipe } from '@angular/common';
import { Component, EventEmitter, Input, OnChanges, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatSelectModule } from '@angular/material/select';
import { NgxMatSelectSearchModule } from 'ngx-mat-select-search';
import { CancelRequest, SpecialistAppointmentService } from '../specialist-appointment-studio/specialist-appointment.service';
import { CANCEL_LATE_MIN, CancelKind, isLateCancel } from '../specialist-appointment-studio/sas-logic';

/* The "who cancelled" question itself (operator, 2026-12-11): the cancel dialog shows it, and Update Status shows it
   inline under "Appointment happened" when that is unticked (mode 'status', which adds "Participant didn't show up").
   The cancel dialog offers "didn't show up" too once the session has started (operator, 2026-12-18): a call whose
   time has passed is cancelled from the Journey Coach dashboard, the Onboarding Pipeline and others, not Update Status.
   It only asks: (changed) gives the answer, or null while it is incomplete. Hook prefix: csd. */
export type CancelMode = 'cancel' | 'reschedule' | 'status';
export interface CancelWhoData {
  mode: CancelMode;
  typeName: string;
  participantId: string | null;
  hostIds: string[];
  start: Date;
  end: Date;
  /* An extra line under the question, e.g. where to book the new time. */
  hint?: string;
}
type Choice = CancelKind | 'noshow';
interface Person { id: string; name: string; }

@Component({
  selector: 'app-cancel-who',
  imports: [CommonModule, FormsModule, MatSelectModule, NgxMatSelectSearchModule],
  providers: [DatePipe],
  templateUrl: './cancel-who.component.html',
  styleUrl: './cancel-who.component.css',
})
export class CancelWhoComponent implements OnChanges {
  @Input({ required: true }) d!: CancelWhoData;
  @Output() changed = new EventEmitter<CancelRequest | null>();
  choice: Choice | null = null;
  byId: string | null = null;
  reason = '';
  /* A joint session's specialists, or the A&H team, to pick from (null = no picker). */
  people: Person[] | null = null;
  q = '';
  loading = false;

  constructor(public svc: SpecialistAppointmentService, private datepipe: DatePipe) {
    this.svc.init().catch(() => null);
  }

  ngOnChanges() { this.choice = null; this.byId = null; this.people = null; this.reason = ''; this.emit(); }

  get status() { return this.d.mode === 'status'; }
  get started() { return this.d.start.getTime() <= Date.now(); }
  get offerNoShow() { return this.status || this.started; }
  get ask() { return this.status ? 'Why didn\'t it happen' : this.d.mode === 'reschedule' ? 'Asked for by' : 'Who cancelled'; }
  name(id: string | null) { return this.svc.name(id); }
  get hostNames() { return this.d.hostIds.map(id => this.name(id)).join(' + ') || 'the specialist'; }
  get when() {
    return `${this.datepipe.transform(this.d.start, 'EEE d MMM')}, ${this.datepipe.transform(this.d.start, 'h:mm a')} – ${this.datepipe.transform(this.d.end, 'h:mm a')}`;
  }
  get shownPeople() {
    const q = this.q.trim().toLowerCase();
    return (this.people ?? []).filter(p => !q || p.name.toLowerCase().includes(q));
  }
  get pickLabel() { return this.choice === 'ah' ? 'A&H member' : 'Specialist'; }

  async pick(c: Choice) {
    this.choice = c; this.byId = null; this.people = null; this.q = '';
    if (c === 'participant' || c === 'noshow') this.byId = this.d.participantId;
    else if (c === 'specialist') {
      if (this.d.hostIds.length === 1) this.byId = this.d.hostIds[0];
      else this.people = this.d.hostIds.map(id => ({ id, name: this.name(id) }));
    } else {
      this.loading = true;
      try {
        // The session's own specialists are left out: a host's id reads back as a specialist cancel. The signed-in
        // user is pre-filled when they are an A&H member and not a host; still changeable.
        await this.svc.init();
        const list = (await this.svc.ahMembers()).filter(p => !this.d.hostIds.includes(p.id));
        if (this.choice === 'ah') {
          this.people = list;
          this.byId = list.some(p => p.id === this.svc.profileId) ? this.svc.profileId : null;
        }
      } catch (e) {
        console.error('Cancel: A&H members failed', e);
        this.people = [];
      }
      this.loading = false;
    }
    this.emit();
  }

  /* What happens to the time, said before anything is written. Update Status leaves the time as it is. */
  get outcome(): string {
    if (!this.choice || this.status) return '';
    if (this.started) return `It has already started, so ${this.when} stays closed.`;
    if (isLateCancel(this.d.start, new Date())) return `It starts within ${CANCEL_LATE_MIN} minutes, so ${this.when} stays closed.`;
    if (this.choice !== 'specialist') return `${this.when} goes back to ${this.hostNames}'s open slots.`;
    const names = (ids: string[]) => ids.map(id => this.name(id)).join(' + ');
    if (!this.byId) return `${this.when} is taken out of the cancelling specialist's availability` +
      (this.d.hostIds.length > 1 ? '; the other specialist gets it back.' : '.');
    const others = this.d.hostIds.filter(id => id !== this.byId);
    return `${this.when} is taken out of ${names([this.byId])}'s availability` +
      (others.length ? ` and goes back to ${names(others)}'s open slots.` : '.');
  }

  /* The note is required too (operator, 2026-12-11). */
  get valid() { return !!this.choice && !!this.byId && !!this.reason.trim(); }
  get request(): CancelRequest | null {
    if (!this.valid) return null;
    const noShow = this.choice === 'noshow';
    return { kind: noShow ? 'participant' : this.choice as CancelKind, byId: this.byId!, reason: this.reason, noShow };
  }
  emit() { this.changed.emit(this.request); }
}
