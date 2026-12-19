import { Component, inject, Input, OnChanges, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { arrayUnion, doc, docData, Firestore, updateDoc } from '@angular/fire/firestore';
import { Subscription } from 'rxjs';
import { toMillis } from '../va-model';

/**
 * Team notes on one Video Ask answer (Step 2): an array `notes` on the answer doc itself
 * (`participantvideoask/{docid}`), each entry {notes, addedby, date}. Kept on the answer because
 * production rules refuse new collections and subcollections. Shown only on this web page; the
 * participant app downloads the field with the answer but never shows it.
 * Used inside the review player (inputs) and as a dialog from an answer row (dialog data).
 */
@Component({
  selector: 'app-va-notes',
  imports: [CommonModule, FormsModule, MatDialogModule, MatButtonModule, MatIconModule],
  templateUrl: './va-notes.component.html',
  styleUrl: './va-notes.component.css'
})
export class VaNotesComponent implements OnInit, OnChanges, OnDestroy {
  @Input() row: any
  @Input() host: any

  private firestore = inject(Firestore)
  private data = inject(MAT_DIALOG_DATA, { optional: true })

  /** Opened as a dialog (not embedded in the player). */
  asDialog = false
  notes: any[] = []
  loading = true
  draft = ''
  saving = false
  error = ''
  private sub: Subscription | null = null
  private watching: string | null = null

  ngOnInit() {
    if (!this.row && this.data?.row) {
      this.row = this.data.row
      this.host = this.data.host
      this.asDialog = true
    }
    this.watch()
  }

  ngOnChanges() {
    this.watch()
  }

  ngOnDestroy() {
    this.sub?.unsubscribe()
  }

  private watch() {
    const docid = this.row?.docid
    if (!docid || docid === this.watching) return
    this.watching = docid
    this.sub?.unsubscribe()
    this.loading = true
    this.notes = []
    this.draft = ''
    this.error = ''
    this.sub = docData(doc(this.firestore, 'participantvideoask', docid)).subscribe({
      next: data => {
        const notes: any[] = Array.isArray(data?.['notes']) ? data['notes'] : []
        this.notes = [...notes].sort((a, b) => toMillis(b.date) - toMillis(a.date))
        this.row.notes = notes
        this.loading = false
      },
      error: err => { console.error('Video Ask notes load failed', err); this.loading = false; this.error = 'Could not load notes' }
    })
  }

  author(note: any): string {
    return note.addedby ? this.host?.participantName(note.addedby) ?? note.addedby : 'Unknown'
  }

  when(note: any): Date | null {
    const t = toMillis(note.date)
    return t ? new Date(t) : null
  }

  async save() {
    const text = this.draft.trim()
    if (!text || this.saving || !this.row?.docid) return
    this.saving = true
    this.error = ''
    try {
      await updateDoc(doc(this.firestore, 'participantvideoask', this.row.docid), {
        notes: arrayUnion({ notes: text, addedby: this.host?.loggedInProfileid ?? null, date: new Date() })
      })
      this.draft = ''
    } catch (err) {
      console.error('Video Ask note save failed', err)
      this.error = 'Could not save the note'
    }
    this.saving = false
  }
}
