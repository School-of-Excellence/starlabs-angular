import { CommonModule } from '@angular/common';
import { Component, Inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import {
  AuthorList, CLASS_LABEL, EpisodeRow, FormGroup, FormRec, isoDay, MATCH_WINDOW_DAYS, MatchedEpisode,
  renderFormQA, SKIP_LABEL,
} from './scope-enhancement-map';

export interface FormsViewData {
  row: EpisodeRow;
  authors: AuthorList;
  /** Every form-group of this participant (one per queue). */
  groups: FormGroup[];
  /** Every episode of this participant, with the group each one took. */
  matched: MatchedEpisode[];
  queueName: (queueId: string) => string;
  /** Fallback when a form's formarray was not kept from the list read. */
  loadFormArray: (docId: string) => Promise<any[]>;
}

/**
 * "How we picked this person": the matched form-group and why it matched (date + gap within
 * the 0–60 d window), each form's Q&A, the ATCs of the episode, and the participant's other
 * form-groups with the episode (if any) that used each one.
 */
@Component({
  selector: 'app-sem-forms-view',
  standalone: true,
  imports: [CommonModule, MatDialogModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule],
  template: `
    <h2 mat-dialog-title class="fv-title">
      <mat-icon>description</mat-icon>
      <span>{{ d.row.participantName || d.row.profileid }}</span>
      <span class="cls" *ngIf="d.row.cls">{{ CLASS_LABEL[d.row.cls] }}</span>
      <span class="cls skip" *ngIf="d.row.skip">skipped</span>
    </h2>

    <mat-dialog-content class="fv-body">
      <section class="why" data-testid="sem-fv-why">
        <ng-container *ngIf="d.row.group; else noGroup">
          <strong>Why:</strong> form-group in queue <strong>{{ d.queueName(d.row.group.queueId) }}</strong>
          dated <strong>{{ isoDay(d.row.group.t) }}</strong>,
          <strong>{{ d.row.formGapDays }} days</strong> before the episode's first ATC
          ({{ isoDay(d.row.rxStart) }}) — inside the 0–{{ windowDays }} day window.
          <div *ngIf="d.row.skip" class="skipnote">Not classified: {{ SKIP_LABEL[d.row.skip] }}.</div>
        </ng-container>
        <ng-template #noGroup>
          <strong>Skipped:</strong> no form-group dated 0–{{ windowDays }} days before
          {{ isoDay(d.row.rxStart) }} was left for this episode.
        </ng-template>
      </section>

      <section *ngIf="d.row.group">
        <h3>Matched forms</h3>
        <div class="form" *ngFor="let f of d.row.group.forms">
          <button data-testid="sem-fv-form-toggle" mat-button class="form-head" (click)="toggle(f)">
            <mat-icon>{{ open[f.docId] ? 'expand_less' : 'expand_more' }}</mat-icon>
            <span class="fname">{{ f.formname || f.formid }}</span>
            <span class="fdate">{{ isoDay(f.t) }}</span>
          </button>
          <div class="qa" *ngIf="open[f.docId]" data-testid="sem-fv-qa">
            <mat-spinner *ngIf="loadingQa[f.docId]" diameter="18" strokeWidth="2"></mat-spinner>
            <div class="qa-empty" *ngIf="!loadingQa[f.docId] && !qa[f.docId]?.length">No answers recorded.</div>
            <div class="qa-row" *ngFor="let x of qa[f.docId] ?? []">
              <div class="q">{{ x.q }}</div>
              <div class="a">{{ x.a }}</div>
            </div>
          </div>
        </div>
      </section>

      <section>
        <h3>ATCs in this episode</h3>
        <table class="mini">
          <tr><th>ATC id</th><th>Prescribed</th><th>Product</th><th>Required authors</th></tr>
          <tr *ngFor="let a of d.row.atcs">
            <td class="mono">{{ a.id }}</td>
            <td>{{ isoDay(a.t) }}</td>
            <td>{{ a.product }}</td>
            <td>{{ authorNames(a.requiredAuthorIds) }}</td>
          </tr>
        </table>
      </section>

      <section>
        <h3>All form-groups of this participant</h3>
        <table class="mini">
          <tr><th>Queue</th><th>Date</th><th>Forms</th><th>Used by</th></tr>
          <tr *ngFor="let g of d.groups" [class.current]="g.key === d.row.group?.key">
            <td>{{ d.queueName(g.queueId) }}</td>
            <td>{{ isoDay(g.t) }}</td>
            <td>{{ formNames(g.forms) }}</td>
            <td>{{ usedBy(g) }}</td>
          </tr>
        </table>
      </section>
    </mat-dialog-content>

    <mat-dialog-actions align="end">
      <button data-testid="sem-fv-close" mat-button mat-dialog-close>Close</button>
    </mat-dialog-actions>
  `,
  styles: [`
    .fv-title { display: flex; align-items: center; gap: 8px; }
    .cls { font-size: 11.5px; font-weight: 600; background: #e8eaf6; color: #283593; border-radius: 10px; padding: 2px 8px; }
    .cls.skip { background: #eceff1; color: #546e7a; }
    .fv-body { font-size: 13px; color: #2b3140; }
    section { margin-bottom: 16px; }
    h3 { font-size: 13px; font-weight: 600; margin: 0 0 6px; color: #48505f; }
    .why { background: #f7f8fa; border-radius: 6px; padding: 10px 12px; line-height: 1.5; }
    .skipnote { margin-top: 4px; color: #8a6100; }
    .form { border: 1px solid #eceef2; border-radius: 6px; margin-bottom: 6px; }
    .form-head { width: 100%; justify-content: flex-start; text-align: left; }
    .fname { font-weight: 500; margin-right: 10px; }
    .fdate { color: #6b7280; font-size: 12px; }
    .qa { padding: 4px 14px 10px; }
    .qa-row { padding: 6px 0; border-top: 1px dashed #eceef2; }
    .q { font-weight: 500; color: #48505f; }
    .a { white-space: pre-wrap; margin-top: 2px; }
    .qa-empty { color: #9aa0ac; }
    table.mini { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    table.mini th { text-align: left; background: #f2f4f8; padding: 6px 8px; font-weight: 600; color: #48505f; }
    table.mini td { padding: 6px 8px; border-top: 1px solid #eceef2; vertical-align: top; }
    tr.current td { background: #e8f5e9; }
    .mono { font-family: monospace; font-size: 11.5px; }
  `],
})
export class FormsViewDialog {
  readonly CLASS_LABEL = CLASS_LABEL;
  readonly SKIP_LABEL = SKIP_LABEL;
  readonly windowDays = MATCH_WINDOW_DAYS;
  readonly isoDay = isoDay;

  open: Record<string, boolean> = {};
  loadingQa: Record<string, boolean> = {};
  qa: Record<string, Array<{ q: string; a: string }>> = {};

  constructor(@Inject(MAT_DIALOG_DATA) public d: FormsViewData) {}

  async toggle(f: FormRec): Promise<void> {
    this.open[f.docId] = !this.open[f.docId];
    if (!this.open[f.docId] || this.qa[f.docId]) return;
    if (f.formarray?.length) { this.qa[f.docId] = renderFormQA(f.formarray); return; }
    this.loadingQa[f.docId] = true;
    try { this.qa[f.docId] = renderFormQA(await this.d.loadFormArray(f.docId)); }
    catch { this.qa[f.docId] = []; }
    finally { this.loadingQa[f.docId] = false; }
  }

  authorNames(ids: string[]): string {
    return ids.map((id) => this.d.authors.nameOf.get(id) ?? id).join(', ');
  }

  formNames(forms: FormRec[]): string {
    return [...new Set(forms.map((f) => f.formname || f.formid))].join(' + ');
  }

  usedBy(g: FormGroup): string {
    const m = this.d.matched.find((x) => x.group?.key === g.key);
    if (!m) return 'not used';
    const when = isoDay(m.episode.rxStart);
    return m.cls ? `episode ${when} (${CLASS_LABEL[m.cls]})` : `episode ${when} (skipped: ${SKIP_LABEL[m.skip!]})`;
  }
}
