import { CommonModule } from '@angular/common';
import { Component, Inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';

import { CLASS_LABEL, CLASSES, ParsedImport, parseExport } from './scope-enhancement-map';

/**
 * Pick the reference project's data/episodes_export.json, preview what will be imported,
 * return the parsed file. The component does the batched write. Only `episodes` is imported —
 * `skipped` and `meta` stay in the local file. The file identifies real people: it is read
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
        Choose <code>data/episodes_export.json</code> from the reference project
        (<code>pass-env projects/atc-finetunning -- node scripts/export_episodes.js</code>).
        Each episode is written to <code>firestore-atc/atc_se_transcript/&#123;first ATC id&#125;</code>.
        Metadata only — transcripts already saved are never overwritten.
      </p>
      <input data-testid="sem-import-file" type="file" accept=".json,application/json" (change)="onFile($event)">
      <div class="err" *ngIf="parsed?.error" data-testid="sem-import-error">{{ parsed?.error }}</div>

      <div class="preview" *ngIf="parsed?.ok" data-testid="sem-import-preview">
        <div><strong>{{ parsed!.episodes.length }}</strong> episodes to import
          <span class="sub" *ngIf="parsed!.meta">· built {{ parsed!.meta.builtAt.slice(0, 10) }} · prescribed before {{ parsed!.meta.rxBefore }}</span>
        </div>
        <div class="counts">
          <span *ngFor="let c of classes">{{ CLASS_LABEL[c] }}: <strong>{{ parsed!.counts[c] }}</strong></span>
        </div>
        <div class="sub" *ngIf="parsed!.invalid">{{ parsed!.invalid }} malformed entries will be skipped.</div>
        <div class="warn" *ngIf="d.existing">
          {{ d.existing }} episodes already exist — matching ones are updated (metadata only).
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
  parsed: ParsedImport | null = null;

  constructor(
    public ref: MatDialogRef<EpisodeImportDialog, ParsedImport>,
    @Inject(MAT_DIALOG_DATA) public d: { existing: number },
  ) {}

  async onFile(ev: Event): Promise<void> {
    const file = (ev.target as HTMLInputElement).files?.[0];
    this.parsed = null;
    if (!file) return;
    this.parsed = parseExport(await file.text());
  }
}
