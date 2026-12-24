import { CommonModule, DatePipe } from '@angular/common';
import { Component, Inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { CancelRequest, SpecialistAppointmentService } from '../specialist-appointment-studio/specialist-appointment.service';
import { CancelWhoComponent, CancelWhoData } from './cancel-who.component';
export type { CancelMode, CancelWhoData } from './cancel-who.component';

/* The cancel dialog (operator, 2026-12-11): every place a booked session is cancelled opens it — the studio's
   Cancel / Reschedule, Appointment details' Cancel, the Journey Coach schedule and reschedule dialogs and the Queue
   Planner's revert. The question itself is CancelWhoComponent, which Update Status shows inline instead. It only
   asks; the caller writes (SpecialistAppointmentService.cancelSession). Hook prefix: csd. */
@Component({
  selector: 'app-cancel-session-dialog',
  imports: [CommonModule, CancelWhoComponent],
  providers: [DatePipe],
  templateUrl: './cancel-session-dialog.component.html',
  styleUrl: './cancel-session-dialog.component.css',
})
export class CancelSessionDialogComponent {
  req: CancelRequest | null = null;

  constructor(@Inject(MAT_DIALOG_DATA) public d: CancelWhoData,
              private ref: MatDialogRef<CancelSessionDialogComponent, CancelRequest | undefined>,
              public svc: SpecialistAppointmentService, private datepipe: DatePipe) {
    this.svc.init().catch(() => null);
  }

  get title() { return this.d.mode === 'reschedule' ? 'Reschedule session' : 'Cancel this session?'; }
  get confirmLabel() { return this.d.mode === 'reschedule' ? 'Cancel and pick a new time' : 'Cancel session'; }
  name(id: string | null) { return this.svc.name(id); }
  get hostNames() { return this.d.hostIds.map(id => this.name(id)).join(' + ') || 'the specialist'; }
  get when() {
    return `${this.datepipe.transform(this.d.start, 'EEE d MMM')}, ${this.datepipe.transform(this.d.start, 'h:mm a')} – ${this.datepipe.transform(this.d.end, 'h:mm a')}`;
  }
  confirm() { if (this.req) this.ref.close(this.req); }
  close() { this.ref.close(undefined); }
}
