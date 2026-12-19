import { Component, ElementRef, HostListener, inject, OnDestroy, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { VaNotesComponent } from '../va-notes/va-notes.component';
import { eventRefs, isReviewed, toMillis } from '../va-model';

export const PLAYER_SPEEDS = [1, 1.5, 2]

/**
 * Review one by one / Just watch (Step 2).
 *
 * Review: the To review answers, oldest first. Tick tags beside the video (exactly as on the
 * page: several per answer, the same confirm and writes), then Next. The position is saved on
 * every move so Continue picks up there. Just watch / Watch and tag (a group): the same player, tagging allowed, auto-next (operator, 19 Dec).
 */
@Component({
  selector: 'app-va-review-player',
  imports: [CommonModule, MatDialogModule, VaNotesComponent],
  templateUrl: './va-review-player.component.html',
  styleUrl: './va-review-player.component.css'
})
export class VaReviewPlayerComponent implements OnDestroy {
  @ViewChild('player') player: ElementRef<HTMLVideoElement>

  private ref = inject(MatDialogRef<VaReviewPlayerComponent>)
  data = inject(MAT_DIALOG_DATA)

  readonly speeds = PLAYER_SPEEDS
  rows: any[] = this.data.rows
  index: number = Math.min(this.data.index ?? 0, Math.max(0, this.data.rows.length - 1))
  mode: 'review' | 'watch' = this.data.mode
  speed = 1
  failed = false
  /** Bumped by Try again so the <video> element is rebuilt. */
  attempt = 0
  reachedEnd = false

  get host() { return this.data.host }
  get row() { return this.rows[this.index] }
  get isReview() { return this.mode === 'review' }

  constructor() {
    this.remember()
  }

  ngOnDestroy() {
    this.remember()
  }

  videoUrl(): string | null {
    return this.row ? this.host.hlsUrl(this.row) : null
  }

  eventText(): string {
    return eventRefs(this.row).map(r => `${this.host.eventLabel(r)} (${this.host.eventKind(r)})`).join(' · ') || 'No event'
  }

  uploaded(): Date | null {
    const t = toMillis(this.row?.uploaded)
    return t ? new Date(t) : null
  }

  reviewedCount(): number {
    return this.rows.filter(r => isReviewed(r)).length
  }

  // ------------------------------------------------------------------ moving

  go(delta: number) {
    const next = this.index + delta
    if (next < 0) return
    if (next >= this.rows.length) {
      this.reachedEnd = true
      if (this.isReview) this.host.saveReviewPosition(null)
      return
    }
    this.index = next
    this.failed = false
    this.reachedEnd = false
    this.remember()
  }

  /** Review position: the answer on screen, so Continue reopens there. */
  private remember() {
    if (this.isReview && this.row && !this.reachedEnd) this.host.saveReviewPosition(this.row.docid)
  }

  onEnded() {
    if (!this.isReview) this.go(1)
  }

  // ------------------------------------------------------------------ video

  onLoaded() {
    const video = this.player?.nativeElement
    if (video) video.playbackRate = this.speed
  }

  setSpeed(speed: number) {
    this.speed = speed
    const video = this.player?.nativeElement
    if (video) video.playbackRate = speed
  }

  onError() {
    this.failed = true
  }

  tryAgain() {
    this.failed = false
    this.attempt++
  }

  private togglePlay() {
    const video = this.player?.nativeElement
    if (!video) return
    if (video.paused) video.play().catch(() => {})
    else video.pause()
  }

  private seek(seconds: number) {
    const video = this.player?.nativeElement
    if (video) video.currentTime = Math.max(0, video.currentTime + seconds)
  }

  // ------------------------------------------------------------------ tags

  hasTag(tagId: string): boolean {
    return !!this.row?.tags?.includes(tagId)
  }

  async toggleTag(tagId: string) {
    if (!this.row) return
    await this.host.updateVideoAsk(this.row, tagId)
  }

  private goodToGoId(): string | null {
    const tag = this.host.videoAskTags.find(t => (t.name ?? '').trim().toLowerCase() === 'good to go')
    return tag ? tag.id : null
  }

  // ------------------------------------------------------------------ keys

  /** Space play/pause · ← → 5 s · N next · P previous · G Good to go. Ignored while typing. */
  @HostListener('document:keydown', ['$event'])
  onKey(event: KeyboardEvent) {
    const target = event.target as HTMLElement
    if (target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)) return
    const key = event.key.toLowerCase()
    if (key === ' ') { event.preventDefault(); this.togglePlay() }
    else if (key === 'arrowright') { event.preventDefault(); this.seek(5) }
    else if (key === 'arrowleft') { event.preventDefault(); this.seek(-5) }
    else if (key === 'n') this.go(1)
    else if (key === 'p') this.go(-1)
    else if (key === 'g') {
      const id = this.goodToGoId()
      if (id) this.toggleTag(id)
    }
  }

  openParticipant() {
    this.host.openParticipant(this.row.profileid)
  }

  openLog() {
    this.host.openLog(this.row)
  }

  close() {
    this.ref.close()
  }
}
