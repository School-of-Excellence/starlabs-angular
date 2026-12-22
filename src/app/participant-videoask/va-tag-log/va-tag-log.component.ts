import { Component, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { collection, Firestore, getDocs, query, where } from '@angular/fire/firestore';
import { toMillis } from '../va-model';

const SOURCE_LABEL = { videoask: 'Video Ask', bulk: 'Bulk tagging', 'journey coach': 'Journey coach' }

/**
 * View log (Step 2): the tag history from `participant tag logs`, read the way Participant
 * Intelligence's openTagHistory() reads it (where profileid ==, sorted in memory, no index).
 * Entries written since Step 2 carry videoaskdocid, so this answer's changes come first; older
 * Video Ask entries have no answer id and are listed for the person as a whole.
 */
@Component({
  selector: 'app-va-tag-log',
  imports: [CommonModule, MatDialogModule, MatButtonModule],
  templateUrl: './va-tag-log.component.html',
  styleUrl: './va-tag-log.component.css'
})
export class VaTagLogComponent implements OnInit {
  private firestore = inject(Firestore)
  data = inject(MAT_DIALOG_DATA)

  loading = true
  error = ''
  thisAnswer: any[] = []
  earlier: any[] = []

  get row() { return this.data.row }
  get host() { return this.data.host }

  async ngOnInit() {
    try {
      const snap = await getDocs(query(collection(this.firestore, 'participant tag logs'), where('profileid', '==', this.row.profileid)))
      const entries = snap.docs.map(d => d.data()).sort((a, b) => toMillis(b['updated']) - toMillis(a['updated']))
      this.thisAnswer = entries.filter(e => e['videoaskdocid'] === this.row.docid)
      this.earlier = entries.filter(e => e['source'] === 'videoask' && !e['videoaskdocid'])
    } catch (err) {
      console.error('Video Ask tag log load failed', err)
      this.error = 'Could not load the tag log'
    }
    this.loading = false
  }

  who(entry: any): string {
    return entry.updatedby ? this.host.participantName(entry.updatedby) : 'Unknown'
  }

  when(entry: any): Date | null {
    const t = toMillis(entry.updated)
    return t ? new Date(t) : null
  }

  change(entry: any): string {
    return entry.type === 'removed' ? 'Removed' : entry.type === 'added' ? 'Added' : (entry.type ?? '')
  }

  tags(entry: any): string {
    return (entry.tags ?? []).map(t => this.host.tagName(t)).join(', ')
  }

  source(entry: any): string {
    return SOURCE_LABEL[entry.source] ?? entry.source ?? ''
  }
}
