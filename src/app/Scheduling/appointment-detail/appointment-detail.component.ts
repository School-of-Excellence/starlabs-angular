import { CommonModule } from '@angular/common';
import { Component, Inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogRef, MAT_DIALOG_DATA } from '@angular/material/dialog';
import { MarkAppointmentStatusComponent } from '../mark-appointment-status/mark-appointment-status.component';
import { SpecialistAppointmentService } from '../specialist-appointment-studio/specialist-appointment.service';
import { cancelledByText, cancelNote } from '../specialist-appointment-studio/sas-logic';

@Component({
  selector: 'app-appointment-detail',
  imports: [
    CommonModule,
    MatButtonModule
  ],
  templateUrl: './appointment-detail.component.html',
  styleUrl: './appointment-detail.component.css'
})
export class AppointmentDetailComponent {
  metaData:any = {}
  enableCancel:boolean = false
  enableStatus:boolean = false
  /* A cancelled session says who cancelled it and their note (operator, 2026-12-11). */
  cancelledBy: string | null = null
  cancelledNote: string | null = null

  constructor(public dialog: MatDialog, public dialogRef:MatDialogRef<any>,  @Inject(MAT_DIALOG_DATA) public data:any,
              private sas: SpecialistAppointmentService) {
    this.metaData = data
    if (this.metaData['cancelled']) {
      this.cancelledNote = cancelNote({ cancelledNote: this.metaData['cancellednote'] ?? null, cancelledReason: this.metaData['cancelledreason'] ?? null })
      this.sas.init()
        .then(() => this.cancelledBy = cancelledByText(this.metaData, id => this.sas.name(id)) ?? 'Not recorded')
        .catch(() => this.cancelledBy = cancelledByText(this.metaData, () => '') ?? 'Not recorded')
    }
    // disableCancel: set by the specialist appointment studio for CW / mentor views (only A&H cancels there)
    if(!this.metaData['disableCancel'] && !this.metaData['cancelled'] && new Date() < this.metaData['starttime'].toDate()){ // this.metaData['type'] == 'appointment' && 
      this.enableCancel = true
    }
    if(!this.metaData['cancelled'] && !this.metaData['attended'] && this.metaData['starttime'].toDate() < new Date()){ // this.metaData['type'] == 'slot' && 
      this.enableStatus = true
    }
  }

  cancel(){
    this.dialogRef.close(this.metaData)
  }

  updateStatus(){
    this.close()
    this.dialog.open(MarkAppointmentStatusComponent, {
      data: this.metaData,
      disableClose: true,
      autoFocus: false
    })
  }

  close(){
    this.dialogRef.close(null)
  }
}
