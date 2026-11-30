import { CommonModule } from '@angular/common';
import { Component, Inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';

import { CLASS_LABEL, CLASSES, EpisodeSet, GROUP_DATE_LABEL, lastRxDay, ParsedImport, parseExport, SET_LABEL } from './scope-enhancement-map';

/**
 * Pick one of the reference project's data/episodes_export_*.json files, preview what will be
 * imported and into which set (Core / LFL, from meta.products), return the parsed file. The
 * component does the batched write. `episodes` are imported with `meta` copied onto each doc as
 * `source`; `skipped` stays in the local file. The file identifies real people: it is read
 * in the browser and written to Firestore, never committed.
 */
@Component({
  selector: 'app-sem-episode-import',
  standalone: true,
  imports: [CommonModule, MatDialogModule, MatButtonModule, MatIconModule],
  template: `
    <h2 mat-dialog-title>Import episodes</h2>
    <mat-dialog-content>
      <p class="hint">
        Choose <code>data/episodes_export_latest_before_rx.json</code> (Core) or
        <code>data/episodes_export_lfl_latest_before_rx.json</code> (LFL) from the reference project
        (<code>pass-env projects/atc-finetunning -- node scripts/export_episodes.js</code>).
        Each episode is written to <code>firestore-atc/atc_se_transcript/&#123;first ATC id&#125;</code>.
        Metadata only — transcripts already saved are never overwritten.
      </p>
      <input data-testid="sem-import-file" type="file" accept=".json,application/json" (change)="onFile($event)">
      <div class="err" *ngIf="parsed?.error" data-testid="sem-import-error">{{ parsed?.error }}</div>

      <div class="preview" *ngIf="parsed?.ok" data-testid="sem-import-preview">
        <div><strong>{{ parsed!.episodes.length }}</strong> episodes → set
          <strong data-testid="sem-import-set">{{ SET_LABEL[parsed!.source!.set] }}</strong>
          <span class="sub">· built {{ parsed!.source!.builtat.slice(0, 10) }}</span>
        </div>
        <div class="sub">
          {{ parsed!.source!.products.join(' / ') }} · {{ parsed!.source!.anyauthor ? 'any author' : 'required authors only' }}
          · on or before {{ lastRxDay(parsed!.source!.rxbefore) }}
          · {{ GROUP_DATE_LABEL[parsed!.source!.groupdate] || parsed!.source!.groupdate }}
        </div>
        <div class="counts">
          <span *ngFor="let c of classes">{{ CLASS_LABEL[c] }}: <strong>{{ parsed!.counts[c] }}</strong></span>
        </div>
        <div class="sub" *ngIf="parsed!.invalid">{{ parsed!.invalid }} malformed entries will be skipped.</div>
        <div class="warn" *ngIf="d.existing(parsed!.source!.set)">
          {{ d.existing(parsed!.source!.set) }} {{ SET_LABEL[parsed!.source!.set] }} episodes already exist —
          matching ones are updated (metadata only; transcripts kept).
        </div>
      </div>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button data-testid="sem-import-cancel" mat-button mat-dialog-close>Cancel</button>
      <button data-testid="sem-import-confirm" mat-flat-button color="primary" [disabled]="!parsed?.ok" (click)="ref.close(parsed)">
        Import {{ parsed?.ok ? parsed!.episodes.length : '' }}
      </button>
    </mat-dialog-actions>
  `,
  styles: [`
    .hint { font-size: 12.5px; color: #6b7280; line-height: 1.5; }
    .err { color: #c62828; font-size: 12.5px; margin-top: 8px; }
    .preview { margin-top: 12px; background: #f7f8fa; border-radius: 6px; padding: 10px 12px; font-size: 13px; line-height: 1.6; }
    .counts { display: flex; gap: 16px; flex-wrap: wrap; }
    .sub { color: #6b7280; font-size: 12px; }
    .warn { color: #8a6100; font-size: 12.5px; margin-top: 4px; }
  `],
})
export class EpisodeImportDialog {
  readonly CLASS_LABEL = CLASS_LABEL;
  readonly classes = CLASSES;
  readonly SET_LABEL = SET_LABEL;
  readonly GROUP_DATE_LABEL = GROUP_DATE_LABEL;
  readonly lastRxDay = lastRxDay;
  parsed: ParsedImport | null = null;

  constructor(
    public ref: MatDialogRef<EpisodeImportDialog, ParsedImport>,
    @Inject(MAT_DIALOG_DATA) public d: { existing: (set: EpisodeSet) => number },
  ) {}

  async onFile(ev: Event): Promise<void> {
    const file = (ev.target as HTMLInputElement).files?.[0];
    this.parsed = null;
    if (!file) return;
    this.parsed = parseExport(await file.text());
  }
}
