import { Component, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { collection, Firestore, getDocs, query, where } from '@angular/fire/firestore';
import { primaryEventRef, toMillis } from '../va-model';


/**
 * Participant panel (Step 2): everything one person sent, all time, in order, grouped by event,
 * with tags and the reviewed mark. No Before/after comparison and no copy link
 * (operator decisions).
 */
@Component({
  selector: 'app-va-participant-panel',
  imports: [CommonModule, MatDialogModule],
  templateUrl: './va-participant-panel.component.html',
  styleUrl: './va-participant-panel.component.css'
})
export class VaParticipantPanelComponent implements OnInit {
  private firestore = inject(Firestore)
  private ref = inject(MatDialogRef<VaParticipantPanelComponent>)
  data = inject(MAT_DIALOG_DATA)

  loading = true
  error = ''
  answers: any[] = []
  sections: { label: string, rows: any[] }[] = []
  playing = new Set<string>()

  get host() { return this.data.host }
  get profileid() { return this.data.profileid }

  async ngOnInit() {
    try {
      const snap = await getDocs(query(collection(this.firestore, 'participantvideoask'), where('profileid', '==', this.profileid)))
      this.answers = snap.docs.map(d => ({ ...d.data(), docid: d.id }))
        .sort((a, b) => toMillis(a['uploaded']) - toMillis(b['uploaded']))
      const bySection = new Map<string, any[]>()
      this.answers.forEach(a => {
        const ref = primaryEventRef(a)
        const label = ref ? `${this.host.eventLabel(ref)} (${this.host.eventKind(ref)})` : 'No event'
        bySection.set(label, [...(bySection.get(label) ?? []), a])
      })
      this.sections = [...bySection.entries()].map(([label, rows]) => ({ label, rows }))
    } catch (err) {
      console.error('Video Ask participant load failed', err)
      this.error = 'Could not load this participant\'s answers'
    }
    this.loading = false
  }

  uploaded(row: any): Date | null {
    const t = toMillis(row?.uploaded)
    return t ? new Date(t) : null
  }

  tagNames(row: any): string[] {
    return (row.tags ?? []).map(t => this.host.tagName(t))
  }

  play(row: any) {
    this.playing.add(row.docid)
  }

  watchAll() {
    this.ref.close()
    this.host.openWatch(this.answers)
  }

  close() {
    this.ref.close()
  }
}
