import { CommonModule } from '@angular/common';
import { Component, Inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';

import {
  eventAfterQueueEnd, eventFitsQueue, eventsInRange, isoDay, QueueEventMap, QueueWindow, safeErrorMessage, SeEvent,
} from './scope-enhancement-map';

export interface SeEventMapData {
  queues: QueueWindow[];
  events: SeEvent[];
  map: QueueEventMap;
  /** "queueId|eventId" links queue creation already made. */
  existing: Set<string>;
  /** true when classify/sequeueeventmap was missing and the map was pre-filled. */
  prefilled: boolean;
  marginDays: number;
  totalRows: number;
  countMatched: (map: QueueEventMap) => number;
  save: (map: QueueEventMap) => Promise<void>;
}

/**
 * Event × queue grid. One event can belong to many queues, one queue to many events.
 * Listed by default: events starting inside [queue start, queue end + margin]. Search and
 * "Show all events" look through every event; any cell can be ticked, ⚠ when outside the window. Saved by the component to classify/sequeueeventmap.
 */
@Component({
  selector: 'app-sem-event-map',
  standalone: true,
  imports: [
    CommonModule, FormsModule, MatDialogModule, MatButtonModule, MatCheckboxModule, MatFormFieldModule,
    MatIconModule, MatInputModule, MatProgressSpinnerModule, MatTooltipModule,
  ],
  template: `
    <h2 mat-dialog-title>Map Scope Enhancement events to queues</h2>
    <mat-dialog-content>
      <p class="hint">
        Tick every event that served a queue. An event can belong to several queues. Events are listed from each
        queue's start to <strong>{{ data.marginDays }} days after its end</strong>; ⚑ = after the queue's end date.
        <strong>Search looks through every event</strong> (e.g. a uP! live event); ⚠ = outside that queue's window, still allowed.
        Saved to <code>classify/sequeueeventmap</code> — queue and event docs are not changed.
      </p>
      <p class="hint prefill" *ngIf="data.prefilled" data-testid="sem-em-prefilled">
        <mat-icon>info</mat-icon> Nothing saved yet — pre-ticked from the links queue creation already made.
      </p>

      <div class="tools">
        <mat-form-field appearance="outline" class="search">
          <mat-label>Search all events</mat-label>
          <input matInput data-testid="sem-em-search" [(ngModel)]="search">
        </mat-form-field>
        <mat-checkbox data-testid="sem-em-show-all" [(ngModel)]="showAll">Show all events</mat-checkbox>
        <span class="count" data-testid="sem-em-count">
          Participants matched <strong>{{ matched }}</strong> / {{ data.totalRows }}
        </span>
      </div>

      <div class="grid-wrap">
        <table class="grid">
          <thead>
            <tr>
              <th class="ev-col">Event</th>
              <th class="date-col">Date</th>
              <th *ngFor="let q of data.queues" class="q-col" data-testid="sem-em-queue">
                <div class="qname">{{ q.name || q.id }}</div>
                <div class="qwin">{{ isoDay(q.start) || '?' }} → {{ isoDay(q.end) || '?' }}</div>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr *ngFor="let e of visibleEvents" data-testid="sem-em-row">
              <td class="ev-col" data-testid="sem-em-event-name">{{ e.name }}</td>
              <td class="date-col">{{ isoDay(e.start) || '—' }}</td>
              <td *ngFor="let q of data.queues" class="q-col">
                <mat-checkbox data-testid="sem-em-cell" [checked]="isTicked(q, e)" (change)="toggle(q, e, $event.checked)"></mat-checkbox>
                <span *ngIf="fits(e, q) && late(e, q)" class="flag" data-testid="sem-em-late" matTooltip="After this queue's end date">⚑</span>
                <span *ngIf="!fits(e, q)" class="warn" data-testid="sem-em-outside"
                      matTooltip="Outside this queue's window (start → end + {{ data.marginDays }} d) — tick only if you're sure">⚠</span>
                <mat-icon *ngIf="isExisting(q, e)" class="link-ic" data-testid="sem-em-existing"
                          matTooltip="Already linked by queue creation">link</mat-icon>
              </td>
            </tr>
            <tr *ngIf="!visibleEvents.length">
              <td [attr.colspan]="data.queues.length + 2" class="none" data-testid="sem-em-none">No events match.</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="err" *ngIf="error" data-testid="sem-em-error">{{ error }}</div>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button data-testid="sem-em-cancel" [disabled]="saving" (click)="ref.close()">Cancel</button>
      <button mat-flat-button color="primary" data-testid="sem-em-save" [disabled]="saving" (click)="onSave()">
        <mat-spinner *ngIf="saving" diameter="16"></mat-spinner> Save mapping
      </button>
    </mat-dialog-actions>
  `,
  styles: [`
    .hint { font-size: 12.5px; color: #4b5563; margin: 0 0 8px; }
    .prefill { display: flex; align-items: center; gap: 6px; color: #1d4ed8; }
    .prefill mat-icon { font-size: 18px; width: 18px; height: 18px; }
    .tools { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }
    .search { width: 260px; }
    .count { margin-left: auto; font-size: 13px; }
    .grid-wrap { max-height: 52vh; overflow: auto; border: 1px solid #e5e7eb; border-radius: 6px; }
    .grid { border-collapse: collapse; width: 100%; font-size: 12.5px; }
    .grid th, .grid td { border-bottom: 1px solid #f1f5f9; padding: 4px 8px; text-align: left; vertical-align: middle; }
    .grid thead th { position: sticky; top: 0; background: #f8fafc; z-index: 1; }
    .q-col { text-align: center !important; min-width: 120px; white-space: nowrap; }
    .qname { font-weight: 600; white-space: normal; }
    .qwin { font-size: 11px; color: #6b7280; font-weight: 400; }
    .date-col { white-space: nowrap; color: #374151; }
    .flag { color: #b45309; margin-left: 2px; }
    .link-ic { font-size: 15px; width: 15px; height: 15px; color: #2563eb; vertical-align: middle; }
    .warn { color: #dc2626; margin-left: 2px; }
    .none { text-align: center; color: #6b7280; padding: 16px; }
    .err { color: #b91c1c; margin-top: 8px; }
    mat-spinner { display: inline-block; margin-right: 6px; }
  `],
})
export class SeEventMapDialog {
  readonly isoDay = isoDay;
  search = '';
  showAll = false;
  saving = false;
  error: string | null = null;
  map: QueueEventMap;
  matched = 0;

  constructor(public ref: MatDialogRef<SeEventMapDialog>, @Inject(MAT_DIALOG_DATA) public data: SeEventMapData) {
    this.map = {};
    data.queues.forEach((q) => { this.map[q.id] = [...(data.map[q.id] ?? [])]; });
    this.recount();
  }

  get visibleEvents(): SeEvent[] {
    const term = this.search.trim().toLowerCase();
    // searching looks through EVERY event — an SE event can sit outside the queue windows
    const base = this.showAll || term
      ? [...this.data.events].sort((a, b) => (b.start ?? -Infinity) - (a.start ?? -Infinity))
      : eventsInRange(this.data.events, this.data.queues, this.map, this.data.marginDays);
    return term ? base.filter((e) => e.name.toLowerCase().includes(term) || isoDay(e.start).startsWith(term)) : base;
  }

  fits(e: SeEvent, q: QueueWindow): boolean { return eventFitsQueue(e, q, this.data.marginDays); }
  late(e: SeEvent, q: QueueWindow): boolean { return eventAfterQueueEnd(e, q); }
  isTicked(q: QueueWindow, e: SeEvent): boolean { return (this.map[q.id] ?? []).includes(e.id); }
  isExisting(q: QueueWindow, e: SeEvent): boolean { return this.data.existing.has(`${q.id}|${e.id}`); }

  toggle(q: QueueWindow, e: SeEvent, on: boolean): void {
    const cur = new Set(this.map[q.id] ?? []);
    if (on) cur.add(e.id); else cur.delete(e.id);
    this.map = { ...this.map, [q.id]: [...cur] };
    this.recount();
  }

  private recount(): void { this.matched = this.data.countMatched(this.map); }

  async onSave(): Promise<void> {
    this.saving = true;
    this.error = null;
    try {
      await this.data.save(this.map);
      this.ref.close(true);
    } catch (e) {
      this.error = `Save failed: ${safeErrorMessage(e)}`;
    } finally {
      this.saving = false;
    }
  }
}
