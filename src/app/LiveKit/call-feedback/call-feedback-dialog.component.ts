import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { CallFeedbackAnswers, ISSUES_UP_TO } from './call-feedback';

// e2e hook prefix: scf (specialist call feedback). Plan 2026-12-05-specialist-call-feedback.
// Shown to a room host only, after they leave the call. Returns CallFeedbackAnswers, or null for Skip.
// Hooks are literal per star / per issue (the readiness gate drops generated ids).

export interface CallFeedbackDialogData {
  /** The host's earlier answer for this room (they left, rejoined and left again); null the first time. */
  earlier: CallFeedbackAnswers | null;
}

@Component({
  selector: 'app-call-feedback-dialog',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="scf" data-testid="scf-dialog" role="dialog" aria-labelledby="scf-title">
      <h3 class="scf-title" id="scf-title">How was the call?</h3>
      <p *ngIf="data.earlier" class="scf-note" data-testid="scf-prefilled">Your earlier answer for this call is filled in. Change it or save it again.</p>

      <div class="scf-stars" role="radiogroup" aria-label="Call quality">
        <button type="button" class="scf-star" [class.on]="rating >= 1" data-testid="scf-star-1" (click)="rate(1)" aria-label="1 star">★</button>
        <button type="button" class="scf-star" [class.on]="rating >= 2" data-testid="scf-star-2" (click)="rate(2)" aria-label="2 stars">★</button>
        <button type="button" class="scf-star" [class.on]="rating >= 3" data-testid="scf-star-3" (click)="rate(3)" aria-label="3 stars">★</button>
        <button type="button" class="scf-star" [class.on]="rating >= 4" data-testid="scf-star-4" (click)="rate(4)" aria-label="4 stars">★</button>
        <button type="button" class="scf-star" [class.on]="rating >= 5" data-testid="scf-star-5" (click)="rate(5)" aria-label="5 stars">★</button>
      </div>

      <div *ngIf="rating && rating <= issuesUpTo" class="scf-issues" data-testid="scf-issues">
        <div class="scf-label">What went wrong?</div>
        <button type="button" class="scf-chip" [class.on]="has('cant_hear_participant')" data-testid="scf-issue-cant-hear-participant" (click)="toggle('cant_hear_participant')">Couldn't hear the participant</button>
        <button type="button" class="scf-chip" [class.on]="has('participant_cant_hear_me')" data-testid="scf-issue-participant-cant-hear-me" (click)="toggle('participant_cant_hear_me')">Participant couldn't hear me</button>
        <button type="button" class="scf-chip" [class.on]="has('choppy_audio')" data-testid="scf-issue-choppy-audio" (click)="toggle('choppy_audio')">Choppy or robotic audio</button>
        <button type="button" class="scf-chip" [class.on]="has('echo')" data-testid="scf-issue-echo" (click)="toggle('echo')">Echo</button>
        <button type="button" class="scf-chip" [class.on]="has('video_froze')" data-testid="scf-issue-video-froze" (click)="toggle('video_froze')">Video froze</button>
        <button type="button" class="scf-chip" [class.on]="has('participant_dropped')" data-testid="scf-issue-participant-dropped" (click)="toggle('participant_dropped')">Participant dropped</button>
        <button type="button" class="scf-chip" [class.on]="has('participant_couldnt_join')" data-testid="scf-issue-participant-couldnt-join" (click)="toggle('participant_couldnt_join')">Participant couldn't join</button>
        <button type="button" class="scf-chip" [class.on]="has('other')" data-testid="scf-issue-other" (click)="toggle('other')">Other</button>
      </div>

      <textarea class="scf-comment" data-testid="scf-comment" rows="2" maxlength="500"
                placeholder="Anything else? (optional)" [(ngModel)]="comment"></textarea>

      <button type="button" class="scf-save" data-testid="scf-submit" [disabled]="!rating" (click)="save()">Save feedback</button>
      <button type="button" class="scf-skip" data-testid="scf-skip" (click)="ref.close(null)">Skip</button>
    </div>
  `,
  styles: [`
    .scf { padding: 24px; max-width: 420px; font-family: inherit; text-align: center; }
    .scf-title { margin: 0 0 8px; font-size: 18px; font-weight: 700; }
    .scf-note { margin: 0 0 10px; color: #555; font-size: 13px; }
    .scf-stars { display: flex; justify-content: center; gap: 6px; margin: 6px 0 14px; }
    .scf-star { border: 0; background: none; font-size: 34px; line-height: 1; color: #d1d5db; cursor: pointer; padding: 0 2px; }
    .scf-star.on { color: #f59e0b; }
    .scf-label { font-size: 13px; font-weight: 600; margin-bottom: 6px; }
    .scf-issues { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; margin-bottom: 14px; }
    .scf-issues .scf-label { width: 100%; }
    .scf-chip { border: 1px solid #d1d5db; background: #fff; border-radius: 16px; padding: 6px 12px; font-size: 13px; cursor: pointer; }
    .scf-chip.on { background: #fee2e2; border-color: #ef4444; color: #991b1b; }
    .scf-comment { width: 100%; box-sizing: border-box; border: 1px solid #d1d5db; border-radius: 8px; padding: 8px; font: inherit; font-size: 14px; resize: vertical; margin-bottom: 14px; }
    .scf-save { width: 100%; padding: 12px; border: 0; border-radius: 8px; background: #2563eb; color: #fff; font-size: 16px; font-weight: 600; cursor: pointer; }
    .scf-save[disabled] { opacity: .5; cursor: default; }
    .scf-skip { margin-top: 12px; border: 0; background: none; color: #6b7280; cursor: pointer; }
  `]
})
export class CallFeedbackDialogComponent {
  ref = inject(MatDialogRef<CallFeedbackDialogComponent>);
  data: CallFeedbackDialogData = inject(MAT_DIALOG_DATA, { optional: true }) || { earlier: null };
  readonly issuesUpTo = ISSUES_UP_TO;

  rating = this.data.earlier?.rating ?? 0;
  issues = new Set<string>(this.data.earlier?.issues ?? []);
  comment = this.data.earlier?.comment ?? '';

  rate(n: number): void { this.rating = n; }
  has(k: string): boolean { return this.issues.has(k); }
  toggle(k: string): void { this.issues.has(k) ? this.issues.delete(k) : this.issues.add(k); }

  save(): void {
    if (!this.rating) return;
    const answers: CallFeedbackAnswers = { rating: this.rating, issues: [...this.issues], comment: this.comment };
    this.ref.close(answers);
  }
}
