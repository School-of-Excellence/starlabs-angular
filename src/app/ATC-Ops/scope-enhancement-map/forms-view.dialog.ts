import { CommonModule } from '@angular/common';
import { Component, Inject, OnInit } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import { CLASS_LABEL, EpisodeRow, GROUP_DATE_LABEL, isoDay, renderFormQA, UNNAMED_PARTICIPANT } from './scope-enhancement-map';

export interface FormDocView { formname: string; date: number | null; formarray: any[]; }

export interface FormsViewData {
  row: EpisodeRow;
  /** Reads ONE formsByClient doc — injected so the dialog holds no Firestore handle. */
  loadForm: (docId: string) => Promise<FormDocView | null>;
}

/**
 * "How we picked this person": the matched form-group (queue, date, gap inside the 0–60 d
 * window), each form's Q&A, and the episode's ATCs. Reads only this episode's 1–3 form docs.
 */
@Component({
  selector: 'app-sem-forms-view',
  standalone: true,
  imports: [CommonModule, MatDialogModule, MatButtonModule, MatIconModule, MatProgressSpinnerModule],
  template: `
    <h2 mat-dialog-title class="fv-title">
      <mat-icon>description</mat-icon>
      <span>{{ r.participantName || UNNAMED_PARTICIPANT }}</span>
      <span class="cls">{{ CLASS_LABEL[r.cls] }}<ng-container *ngIf="r.product"> · {{ r.product }}</ng-container></span>
    </h2>

    <mat-dialog-content class="fv-body">
      <section class="why" data-testid="sem-fv-why">
        <strong>Why:</strong> form-group in queue <strong>{{ r.queueName || '—' }}</strong>
        dated <strong>{{ isoDay(r.formDate) }}</strong>,
        <strong>{{ r.formGapDays }} days</strong> before the episode's first ATC ({{ isoDay(r.rxStart) }}) —
        inside the 0–{{ windowDays }} day window<ng-container *ngIf="groupDateLabel"> ({{ groupDateLabel }})</ng-container>. Forms: <strong>{{ r.formNames.join(' + ') || r.formSummary }}</strong>.
      </section>

      <section>
        <h3>Matched forms</h3>
        <mat-spinner *ngIf="loading" diameter="22" strokeWidth="2"></mat-spinner>
        <div class="empty" *ngIf="!loading && !forms.length">No form documents found.</div>
        <div class="form" *ngFor="let f of forms; let i = index">
          <button data-testid="sem-fv-form-toggle" mat-button class="form-head" (click)="open[i] = !open[i]">
            <mat-icon>{{ open[i] ? 'expand_less' : 'expand_more' }}</mat-icon>
            <span class="fname">{{ f.formname }}</span>
            <span class="fdate">{{ isoDay(f.date) }}</span>
          </button>
          <div class="qa" *ngIf="open[i]" data-testid="sem-fv-qa">
            <div class="empty" *ngIf="!f.qa.length">No answers recorded.</div>
            <div class="qa-row" *ngFor="let x of f.qa">
              <div class="q">{{ x.q }}</div>
              <div class="a">{{ x.a }}</div>
            </div>
          </div>
        </div>
      </section>

      <section>
        <h3>ATCs in this episode</h3>
        <div class="atcs">
          <span>{{ r.atcIds.length }} ATC{{ r.atcIds.length === 1 ? '' : 's' }}</span>
          <span class="sub"> · {{ r.product }} · {{ isoDay(r.rxStart) }}<ng-container *ngIf="r.rxEnd !== r.rxStart"> → {{ isoDay(r.rxEnd) }}</ng-container></span>
          <div class="sub">Specialist: {{ r.specialistNames.join(', ') }}</div>
        </div>
      </section>
    </mat-dialog-content>

    <mat-dialog-actions align="end">
      <button data-testid="sem-fv-close" mat-button mat-dialog-close>Close</button>
    </mat-dialog-actions>
  `,
  styles: [`
    .fv-title { display: flex; align-items: center; gap: 8px; }
    .cls { font-size: 11.5px; font-weight: 600; background: #e8eaf6; color: #283593; border-radius: 10px; padding: 2px 8px; }
    .fv-body { font-size: 13px; color: #2b3140; }
    section { margin-bottom: 16px; }
    h3 { font-size: 13px; font-weight: 600; margin: 0 0 6px; color: #48505f; }
    .why { background: #f7f8fa; border-radius: 6px; padding: 10px 12px; line-height: 1.5; }
    .form { border: 1px solid #eceef2; border-radius: 6px; margin-bottom: 6px; }
    .form-head { width: 100%; justify-content: flex-start; text-align: left; }
    .fname { font-weight: 500; margin-right: 10px; }
    .fdate { color: #6b7280; font-size: 12px; }
    .qa { padding: 4px 14px 10px; }
    .qa-row { padding: 6px 0; border-top: 1px dashed #eceef2; }
    .q { font-weight: 500; color: #48505f; }
    .a { white-space: pre-wrap; margin-top: 2px; }
    .empty { color: #9aa0ac; }
    .sub { color: #6b7280; font-size: 12px; }
    .mono { font-family: monospace; font-size: 11.5px; }
  `],
})
export class FormsViewDialog implements OnInit {
  readonly CLASS_LABEL = CLASS_LABEL;
  readonly UNNAMED_PARTICIPANT = UNNAMED_PARTICIPANT;
  get windowDays(): number { return this.r.source?.windowdays ?? 60; }
  get groupDateLabel(): string { const g = this.r.source?.groupdate; return g ? (GROUP_DATE_LABEL[g] ?? g) : ''; }
  readonly isoDay = isoDay;

  loading = true;
  forms: Array<{ formname: string; date: number | null; qa: Array<{ q: string; a: string }> }> = [];
  open: Record<number, boolean> = { 0: true };

  constructor(@Inject(MAT_DIALOG_DATA) public d: FormsViewData) {}

  get r(): EpisodeRow { return this.d.row; }

  async ngOnInit(): Promise<void> {
    try {
      const docs = await Promise.all(this.r.formDocIds.map((id) => this.d.loadForm(id).catch(() => null)));
      this.forms = docs.filter((x): x is FormDocView => !!x)
        .sort((a, b) => (a.date ?? 0) - (b.date ?? 0))
        .map((f) => ({ formname: f.formname, date: f.date, qa: renderFormQA(f.formarray) }));
    } finally {
      this.loading = false;
    }
  }
}
