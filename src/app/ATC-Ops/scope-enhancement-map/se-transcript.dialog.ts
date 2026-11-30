import { CommonModule } from '@angular/common';
import { Component, Inject, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import { CLASS_LABEL, EpisodeRow, isoDay, MIN_TRANSCRIPT_CHARS, validateTranscript } from './scope-enhancement-map';

export interface SeTranscriptDoc {
  text: string;
  chars: number;
  savedAt: number | null;
  updatedAt: number | null;
  updatedBy: string | null;
  atcids: string[];
}

export interface SeTranscriptData {
  row: EpisodeRow;
  /** Existing transcript, or null. Injected so the dialog holds no Firestore handle. */
  load: () => Promise<SeTranscriptDoc | null>;
  /** Writes the doc; `existingAtcIds` are unioned so an earlier grouping still finds it. */
  save: (text: string, existingAtcIds: string[]) => Promise<void>;
}

/** Paste / view / replace the Scope Enhancement transcript of one episode. */
@Component({
  selector: 'app-sem-se-transcript',
  standalone: true,
  imports: [CommonModule, FormsModule, MatDialogModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule],
  template: `
    <h2 mat-dialog-title class="tx-title">
      <mat-icon>record_voice_over</mat-icon> Scope Enhancement transcript
    </h2>
    <mat-dialog-content class="tx-body">
      <div class="meta">
        <strong>{{ d.row.participantName || d.row.profileid }}</strong>
        · {{ d.row.cls ? CLASS_LABEL[d.row.cls] : '' }}
        · episode {{ isoDay(d.row.rxStart) }} · {{ d.row.atcIds.length }} ATC{{ d.row.atcIds.length === 1 ? '' : 's' }}
        <div class="sub">ATC ids: <span class="mono">{{ d.row.atcIds.join(', ') }}</span></div>
        <div class="sub">Specialist: <span class="cap">{{ d.row.specialistNames.join(', ') }}</span></div>
      </div>

      <mat-spinner *ngIf="loadingDoc" diameter="24" strokeWidth="2"></mat-spinner>

      <ng-container *ngIf="!loadingDoc">
        <div class="existing" *ngIf="existing && !editing" data-testid="sem-tx-existing">
          <div class="sub">
            Saved {{ isoDay(existing.savedAt) || '—' }}
            <ng-container *ngIf="existing.updatedAt && existing.updatedAt !== existing.savedAt">
              · updated {{ isoDay(existing.updatedAt) }}</ng-container>
            <ng-container *ngIf="existing.updatedBy"> by {{ existing.updatedBy }}</ng-container>
            · {{ existing.chars | number }} chars
          </div>
          <pre class="text">{{ existing.text }}</pre>
        </div>

        <ng-container *ngIf="editing">
          <textarea data-testid="sem-tx-input" class="input" [(ngModel)]="text"
                    placeholder="Paste the Scope Enhancement transcript here…"></textarea>
          <div class="count" [class.bad]="!!check.error && !!text">
            {{ check.chars | number }} characters (minimum {{ minChars }})
            <span *ngIf="check.error && text"> — {{ check.error }}</span>
          </div>
        </ng-container>
        <div class="err" *ngIf="saveError" data-testid="sem-tx-error">{{ saveError }}</div>
      </ng-container>
    </mat-dialog-content>

    <mat-dialog-actions align="end">
      <button data-testid="sem-tx-cancel" mat-button mat-dialog-close [disabled]="saving">
        {{ editing ? 'Cancel' : 'Close' }}
      </button>
      <button data-testid="sem-tx-replace" mat-stroked-button *ngIf="existing && !editing" (click)="startReplace()">
        <mat-icon>autorenew</mat-icon> Replace
      </button>
      <button data-testid="sem-tx-save" mat-flat-button color="primary" *ngIf="editing"
              [disabled]="!check.ok || saving" (click)="save()">
        <mat-spinner *ngIf="saving" diameter="16" strokeWidth="2"></mat-spinner>
        <span *ngIf="!saving">Save</span>
      </button>
    </mat-dialog-actions>
  `,
  styles: [`
    .tx-title { display: flex; align-items: center; gap: 8px; }
    .tx-body { font-size: 13px; color: #2b3140; }
    .meta { margin-bottom: 12px; line-height: 1.5; }
    .sub { font-size: 12px; color: #6b7280; }
    .mono { font-family: monospace; font-size: 11.5px; }
    .cap { text-transform: capitalize; }
    .input {
      width: 100%; min-height: 320px; box-sizing: border-box; resize: vertical;
      font: 13px/1.5 inherit; padding: 10px; border: 1px solid #cfd3dc; border-radius: 6px;
    }
    .count { font-size: 12px; color: #6b7280; margin-top: 4px; }
    .count.bad { color: #c62828; }
    .text {
      white-space: pre-wrap; font: 12.5px/1.55 inherit; background: #f7f8fa; border-radius: 6px;
      padding: 10px 12px; max-height: 50vh; overflow: auto; margin: 6px 0 0;
    }
    .err { color: #c62828; margin-top: 8px; }
  `],
})
export class SeTranscriptDialog implements OnInit {
  readonly CLASS_LABEL = CLASS_LABEL;
  readonly isoDay = isoDay;
  readonly minChars = MIN_TRANSCRIPT_CHARS;

  loadingDoc = true;
  existing: SeTranscriptDoc | null = null;
  editing = false;
  text = '';
  saving = false;
  saveError: string | null = null;

  constructor(
    @Inject(MAT_DIALOG_DATA) public d: SeTranscriptData,
    private ref: MatDialogRef<SeTranscriptDialog>,
  ) {}

  async ngOnInit(): Promise<void> {
    try { this.existing = await this.d.load(); }
    catch (e) { console.error('transcript load failed', e); this.existing = null; }
    finally {
      this.loadingDoc = false;
      this.editing = !this.existing;
    }
  }

  get check() { return validateTranscript(this.text); }

  startReplace(): void {
    if (!confirm('Replace the existing transcript for this episode? The current text will be overwritten.')) return;
    this.text = '';
    this.editing = true;
  }

  async save(): Promise<void> {
    if (!this.check.ok || this.saving) return;
    this.saving = true;
    this.saveError = null;
    try {
      await this.d.save(this.text, this.existing?.atcids ?? []);
      this.ref.close(true);
    } catch (e: any) {
      console.error('transcript save failed', e);
      this.saveError = `Save failed: ${e?.message ?? e}`;
    } finally {
      this.saving = false;
    }
  }
}
