import { CommonModule } from '@angular/common';
import { Component } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';

import { AuthorList, parseAuthorList } from './scope-enhancement-map';

/**
 * One-time setup of classify/requiredatcauthors. The operator pastes the reference
 * requiredauthorlist.json ({ "name": "profileId", … }) or a { authors: [{ id, name }] } doc;
 * the dialog previews the parsed list and returns it. The component does the write.
 * The JSON identifies real people — it is pasted here, never committed to the repo.
 */
@Component({
  selector: 'app-sem-author-setup',
  standalone: true,
  imports: [CommonModule, FormsModule, MatDialogModule, MatButtonModule, MatIconModule],
  template: `
    <h2 mat-dialog-title>Set up the required author list</h2>
    <mat-dialog-content>
      <p class="hint">
        Paste <code>requiredauthorlist.json</code> from the reference project
        (<code>{{ '{' }} "name": "profileId", … {{ '}' }}</code>). It is saved to
        <code>classify/requiredatcauthors</code>.
      </p>
      <textarea data-testid="sem-author-input" class="input" [(ngModel)]="raw" (ngModelChange)="parse()"
                placeholder='{ "name": "profileId", … }'></textarea>
      <div class="err" *ngIf="error">{{ error }}</div>
      <div class="preview" *ngIf="list?.authors?.length">
        <strong>{{ list!.authors.length }} authors:</strong>
        <span class="chip" *ngFor="let a of list!.authors">{{ a.name }} <span class="id">{{ a.id }}</span></span>
      </div>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button data-testid="sem-author-cancel" mat-button mat-dialog-close>Cancel</button>
      <button data-testid="sem-author-save" mat-flat-button color="primary"
              [disabled]="!list?.authors?.length" (click)="ref.close(list)">Save</button>
    </mat-dialog-actions>
  `,
  styles: [`
    .hint { font-size: 12.5px; color: #6b7280; }
    .input { width: 100%; min-height: 180px; box-sizing: border-box; font: 12px monospace; padding: 8px; border: 1px solid #cfd3dc; border-radius: 6px; }
    .err { color: #c62828; font-size: 12.5px; margin-top: 4px; }
    .preview { margin-top: 10px; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; font-size: 12.5px; }
    .chip { background: #e8eaf6; color: #283593; border-radius: 10px; padding: 2px 8px; text-transform: capitalize; }
    .id { font-family: monospace; font-size: 10.5px; color: #5c6bc0; text-transform: none; }
  `],
})
export class AuthorSetupDialog {
  raw = '';
  list: AuthorList | null = null;
  error: string | null = null;

  constructor(public ref: MatDialogRef<AuthorSetupDialog, AuthorList>) {}

  parse(): void {
    this.list = null;
    this.error = null;
    if (!this.raw.trim()) return;
    try {
      const l = parseAuthorList(JSON.parse(this.raw));
      if (!l.authors.length) this.error = 'No authors found in that JSON';
      else this.list = l;
    } catch {
      this.error = 'Not valid JSON';
    }
  }
}
