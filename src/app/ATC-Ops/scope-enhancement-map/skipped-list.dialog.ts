import { CommonModule } from '@angular/common';
import { Component, Inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';

import { EpisodeRow, isoDay, SkipReason } from './scope-enhancement-map';

export interface SkippedListData {
  rows: EpisodeRow[];
  skipLabel: Record<SkipReason, string>;
  viewForms: (r: EpisodeRow) => void;
}

/** Episodes that did not become a row: no form-group in the window, or a form mix that does not classify. */
@Component({
  selector: 'app-sem-skipped-list',
  standalone: true,
  imports: [CommonModule, FormsModule, MatDialogModule, MatButtonModule, MatIconModule],
  template: `
    <h2 mat-dialog-title>Skipped episodes ({{ d.rows.length }})</h2>
    <mat-dialog-content>
      <div class="reasons">
        <button data-testid="sem-skip-all" mat-stroked-button [class.on]="!reason" (click)="reason = ''">
          All ({{ d.rows.length }})
        </button>
        <button data-testid="sem-skip-no-forms" mat-stroked-button [class.on]="reason === 'no_forms'" (click)="reason = 'no_forms'">
          No forms in window ({{ count('no_forms') }})
        </button>
        <button data-testid="sem-skip-unclassified" mat-stroked-button [class.on]="reason === 'unclassified'" (click)="reason = 'unclassified'">
          Unclassified mix ({{ count('unclassified') }})
        </button>
        <button data-testid="sem-skip-self" mat-stroked-button [class.on]="reason === 'self_atc'" (click)="reason = 'self_atc'">
          Self-ATC ({{ count('self_atc') }})
        </button>
      </div>
      <table class="mini">
        <tr><th>Participant</th><th>Episode</th><th>ATCs</th><th>Specialist</th><th>Reason</th><th></th></tr>
        <tr *ngFor="let r of shown" data-testid="sem-skip-row">
          <td>{{ r.participantName || r.profileid }}</td>
          <td>{{ isoDay(r.rxStart) }}</td>
          <td>{{ r.atcIds.length }}</td>
          <td class="cap">{{ r.specialistNames.join(', ') }}</td>
          <td>{{ d.skipLabel[r.skip!] }}<span class="sub" *ngIf="r.formSummary">: {{ r.formSummary }}</span></td>
          <td><button data-testid="sem-skip-view-forms" mat-button (click)="d.viewForms(r)">forms</button></td>
        </tr>
      </table>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button data-testid="sem-skip-close" mat-button mat-dialog-close>Close</button>
    </mat-dialog-actions>
  `,
  styles: [`
    .reasons { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; }
    .reasons .on { background: #e8eaf6; }
    table.mini { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    table.mini th { text-align: left; background: #f2f4f8; padding: 6px 8px; font-weight: 600; color: #48505f; position: sticky; top: 0; }
    table.mini td { padding: 6px 8px; border-top: 1px solid #eceef2; vertical-align: top; }
    .sub { color: #6b7280; }
    .cap { text-transform: capitalize; }
  `],
})
export class SkippedListDialog {
  readonly isoDay = isoDay;
  reason: '' | SkipReason = '';
  constructor(@Inject(MAT_DIALOG_DATA) public d: SkippedListData) {}
  get shown(): EpisodeRow[] { return this.reason ? this.d.rows.filter((r) => r.skip === this.reason) : this.d.rows; }
  count(k: SkipReason): number { return this.d.rows.filter((r) => r.skip === k).length; }
}
