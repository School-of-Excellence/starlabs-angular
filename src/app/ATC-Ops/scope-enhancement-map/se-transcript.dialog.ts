import { CommonModule } from '@angular/common';
import { Component, Inject, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import {
  checkEntry, checkVideoLink, CLASS_LABEL, safeErrorMessage, UNNAMED_PARTICIPANT, EpisodeRow, isoDay, MIN_TRANSCRIPT_CHARS, validateTranscript, VideoLinkCheck,
} from './scope-enhancement-map';

export interface SeTranscriptDoc {
  text: string;
  chars: number;
  savedAt: number | null;
  updatedAt: number | null;
  updatedBy: string | null;
  /** Saved video link: the share link as pasted, the direct-download URL, the file name. */
  videoShared: string | null;
  videoUrl: string | null;
  videoFileName: string | null;
}

export interface SeTranscriptData {
  row: EpisodeRow;
  /** The saved transcript on the episode doc, or null. Injected — no Firestore handle here. */
  load: () => Promise<SeTranscriptDoc | null>;
  /**
   * Merges the transcript into the episode's own doc. The video link is written only when
   * `videoChanged` (then it becomes a MANUAL link; null = clear it).
   */
  save: (text: string, video: VideoLinkCheck | null, videoChanged: boolean) => Promise<void>;
  /** Confirmation before a changed link is saved as manual; `to` describes the new link. */
  confirmVideo: (to: string) => Promise<boolean>;
  /** Clears the saved transcript + video link from the episode doc (episode itself stays). */
  remove: () => Promise<void>;
}

/** Paste / view / edit the Scope Enhancement transcript + its Dropbox video link for one episode. */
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
        <strong>{{ d.row.participantName || UNNAMED_PARTICIPANT }}</strong>
        · {{ CLASS_LABEL[d.row.cls] }}
        · episode {{ isoDay(d.row.rxStart) }} · {{ d.row.atcIds.length }} ATC{{ d.row.atcIds.length === 1 ? '' : 's' }}
        <div class="sub">Specialist: {{ d.row.specialistNames.join(', ') }}</div>
      </div>

      <mat-spinner *ngIf="loadingDoc" diameter="24" strokeWidth="2"></mat-spinner>

      <ng-container *ngIf="!loadingDoc">
        <div class="existing" *ngIf="existing && !editing" data-testid="sem-tx-existing">
          <div class="sub">
            Saved {{ isoDay(existing.savedAt) || '—' }}
            <ng-container *ngIf="existing.updatedAt && existing.updatedAt !== existing.savedAt">
              · updated {{ isoDay(existing.updatedAt) }}</ng-container>
            <ng-container *ngIf="existing.updatedBy"> by {{ existing.updatedBy }}</ng-container>
            <ng-container *ngIf="existing.chars"> · {{ existing.chars | number }} chars</ng-container>
          </div>
          <div class="video-saved" data-testid="sem-tx-video-saved" *ngIf="existing.videoUrl">
            <mat-icon>movie</mat-icon>
            <a [href]="existing.videoUrl" target="_blank" rel="noopener">{{ existing.videoFileName || 'video' }}</a>
            <span class="sub">(direct download)</span>
          </div>
          <div class="sub" data-testid="sem-tx-video-none" *ngIf="!existing.videoUrl">No video link saved.</div>
          <div class="text" *ngIf="existing.text">{{ existing.text }}</div>
          <div class="sub" data-testid="sem-tx-text-none" *ngIf="!existing.text">No transcript saved.</div>
        </div>

        <ng-container *ngIf="editing">
          <div class="sub">Save a transcript, a video link, or both.</div>
          <label class="lbl" for="sem-video">Video link (Dropbox, optional)</label>
          <input id="sem-video" data-testid="sem-tx-video-input" class="video-input" [(ngModel)]="video" autocomplete="off"
                 placeholder="https://www.dropbox.com/scl/fi/…/recording.mp4?rlkey=…&dl=0">
          <div class="video-check bad" data-testid="sem-tx-video-error" *ngIf="videoChanged && video.trim() && !videoCheck.ok">
            <mat-icon>error_outline</mat-icon> {{ videoCheck.error }}
          </div>
          <div class="sub" data-testid="sem-tx-video-unchanged" *ngIf="!videoChanged && video.trim()">Saved link — unchanged.</div>
          <div class="video-check ok" data-testid="sem-tx-video-ok" *ngIf="videoChanged && videoCheck.ok">
            <mat-icon>check_circle</mat-icon>
            <span>Video file <strong>{{ videoCheck.fileName }}</strong> — direct download:
              <span class="mono">{{ videoCheck.directUrl }}</span></span>
          </div>

          <label class="lbl">Transcript (optional when a video link is given)</label>
          <textarea data-testid="sem-tx-input" class="input" [(ngModel)]="text"
                    placeholder="Paste the Scope Enhancement transcript here…"></textarea>
          <div class="count" [class.bad]="!!text.trim() && !check.ok">
            <ng-container *ngIf="text.trim()">{{ check.chars | number }} characters (minimum {{ minChars }})<span *ngIf="!check.ok"> — too short</span></ng-container>
            <ng-container *ngIf="!text.trim()">No transcript<span *ngIf="!video.trim()"> — paste a transcript or a video link</span></ng-container>
          </div>
        </ng-container>
        <div class="err" *ngIf="saveError" data-testid="sem-tx-error">{{ saveError }}</div>
      </ng-container>
    </mat-dialog-content>

    <mat-dialog-actions align="end">
      <button data-testid="sem-tx-cancel" mat-button mat-dialog-close [disabled]="saving">
        {{ editing ? 'Cancel' : 'Close' }}
      </button>
      <button data-testid="sem-tx-remove" mat-stroked-button color="warn" *ngIf="existing" class="remove-btn"
              [disabled]="saving" (click)="remove()">
        <mat-icon>delete_outline</mat-icon> Remove
      </button>
      <button data-testid="sem-tx-replace" mat-stroked-button *ngIf="existing && !editing" (click)="startEdit()">
        <mat-icon>edit</mat-icon> Edit
      </button>
      <button data-testid="sem-tx-save" mat-flat-button color="primary" *ngIf="editing"
              [disabled]="!canSave || saving" (click)="save()">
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
    .input {
      width: 100%; min-height: 320px; box-sizing: border-box; resize: vertical;
      font-family: inherit; font-size: 13px; line-height: 1.5; padding: 10px;
      border: 1px solid #cfd3dc; border-radius: 6px;
    }
    .count { font-size: 12px; color: #6b7280; margin-top: 4px; }
    .count.bad { color: #c62828; }
    .text {
      white-space: pre-wrap; font-size: 13px; line-height: 1.55; background: #f7f8fa; border-radius: 6px;
      padding: 10px 12px; max-height: 50vh; overflow: auto; margin-top: 6px;
    }
    .err { color: #c62828; margin-top: 8px; }
    .remove-btn { margin-right: auto; }
    .lbl { display: block; font-size: 12px; font-weight: 600; color: #48505f; margin: 10px 0 4px; }
    .video-input {
      width: 100%; box-sizing: border-box; font-size: 13px; padding: 8px 10px;
      border: 1px solid #cfd3dc; border-radius: 6px; font-family: inherit;
    }
    .video-check { display: flex; align-items: flex-start; gap: 6px; font-size: 12px; margin-top: 4px; word-break: break-all; }
    .video-check mat-icon { font-size: 16px; width: 16px; height: 16px; flex: none; }
    .video-check.bad { color: #c62828; }
    .video-check.ok { color: #1b6e3a; }
    .video-saved { display: flex; align-items: center; gap: 6px; margin: 4px 0; }
    .video-saved mat-icon { font-size: 18px; width: 18px; height: 18px; color: #3f51b5; }
  `],
})
export class SeTranscriptDialog implements OnInit {
  readonly CLASS_LABEL = CLASS_LABEL;
  readonly UNNAMED_PARTICIPANT = UNNAMED_PARTICIPANT;
  readonly isoDay = isoDay;
  readonly minChars = MIN_TRANSCRIPT_CHARS;

  loadingDoc = true;
  existing: SeTranscriptDoc | null = null;
  editing = false;
  text = '';
  video = '';
  saving = false;
  saveError: string | null = null;

  constructor(
    @Inject(MAT_DIALOG_DATA) public d: SeTranscriptData,
    private ref: MatDialogRef<SeTranscriptDialog>,
  ) {}

  async ngOnInit(): Promise<void> {
    try { this.existing = await this.d.load(); }
    catch (e) { console.error('transcript load failed:', safeErrorMessage(e)); this.existing = null; }
    finally {
      this.loadingDoc = false;
      this.editing = !this.existing;
    }
  }

  get check() { return validateTranscript(this.text); }
  get videoCheck(): VideoLinkCheck { return checkVideoLink(this.video); }
  /** The link input differs from what is saved (a manual change). */
  get videoChanged(): boolean { return this.video.trim() !== (this.existing?.videoShared ?? '').trim(); }
  /**
   * A transcript, a video link, or both — at least one; whatever is filled in must be valid. An unchanged
   * saved link is not re-checked (an auto link from /participant_videos_mapping may not be Dropbox).
   */
  get canSave(): boolean {
    if (this.videoChanged) return checkEntry(this.text, this.video).ok;
    if (!this.text.trim()) return !!this.video.trim();
    return validateTranscript(this.text).ok;
  }

  /** Edit both fields, pre-filled — so the link can be added/changed without re-pasting the transcript. */
  startEdit(): void {
    this.text = this.existing?.text ?? '';
    this.video = this.existing?.videoShared ?? '';
    this.editing = true;
  }

  /** Clear a wrongly saved transcript (and its video link) after confirmation. */
  async remove(): Promise<void> {
    if (!this.existing || this.saving) return;
    if (!confirm('Remove the saved transcript and video link for this episode? The episode stays; you can paste again later.')) return;
    this.saving = true;
    this.saveError = null;
    try {
      await this.d.remove();
      this.ref.close(true);
    } catch (e: any) {
      const msg = safeErrorMessage(e);
      console.error('transcript remove failed:', msg);
      this.saveError = `Remove failed: ${msg}`;
    } finally {
      this.saving = false;
    }
  }

  async save(): Promise<void> {
    if (!this.canSave || this.saving) return;
    if (this.existing?.text && !this.text.trim()
        && !confirm('The transcript box is empty — save only the video link and remove the saved transcript?')) return;
    const changed = this.videoChanged;
    if (changed) {
      const to = this.video.trim() ? `${this.videoCheck.fileName ?? this.video.trim()} (manual)` : 'no link (manual)';
      if (!(await this.d.confirmVideo(to))) return;
    }
    this.saving = true;
    this.saveError = null;
    try {
      await this.d.save(this.text, changed && this.video.trim() ? this.videoCheck : null, changed);
      this.ref.close(true);
    } catch (e: any) {
      const msg = safeErrorMessage(e);
      console.error('transcript save failed:', msg);
      this.saveError = `Save failed: ${msg}`;
    } finally {
      this.saving = false;
    }
  }
}
