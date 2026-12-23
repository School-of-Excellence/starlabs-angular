import { Component, ElementRef, HostListener, inject, OnDestroy, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { VaNotesComponent } from '../va-notes/va-notes.component';
import { eventRefs, isReviewed, toMillis } from '../va-model';

export const PLAYER_SPEEDS = [1, 1.5, 2]

// bumped 23 Dec: the taps changed (middle = play / pause, sides = 5 s), so everyone sees the hint once more
const HINT_KEY = 'va-phone-hint-seen-2'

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
  /** Shared with the page (host.playerSpeed): picked once, it holds for every answer after. */
  speed: number = this.data.host.playerSpeed ?? 1
  failed = false
  /** Bumped by Try again so the <video> element is rebuilt. */
  attempt = 0
  reachedEnd = false

  // ------------------------------------------------------------ phone layout
  // On a phone the same player fills the screen (operator, 21 Dec; taps changed 23 Dec): tap the
  // middle = play / pause, tap left / right = back / forward 5 s, Previous / Next buttons = answer
  // before / after, swipe = next / previous participant, one-tap Good to go with a 5-second Undo,
  // tags and notes in a sheet, the phone's Back closes it, a first-time hint.
  phone: boolean = this.data.host.isPhone?.() ?? false
  sheetOpen = false
  questionOpen = false
  showHint = false
  progress = 0
  paused = false
  /** True from the moment a video starts loading (or stalls) until it plays or is ready while paused. */
  loading = true
  /** -1 / 1 for a moment after a side tap, to show "−5 s" / "+5 s". */
  seekFlash: -1 | 0 | 1 = 0
  private seekTimer: any = null
  undo: { row: any, tagId: string, index: number } | null = null
  private undoTimer: any = null
  private down: { x: number, y: number, at: number } | null = null
  private poppedBack = false
  private onPop = () => { this.poppedBack = true; this.ref.close() }

  get host() { return this.data.host }
  get row() { return this.rows[this.index] }
  get isReview() { return this.mode === 'review' }

  constructor() {
    this.remember()
    if (this.phone) {
      // the phone's Back button closes the player instead of leaving the page
      history.pushState({ vaPlayer: true }, '')
      window.addEventListener('popstate', this.onPop)
      try { this.showHint = !localStorage.getItem(HINT_KEY) } catch { this.showHint = false }
    }
  }

  ngOnDestroy() {
    this.remember()
    clearTimeout(this.undoTimer)
    clearTimeout(this.seekTimer)
    if (this.phone) {
      window.removeEventListener('popstate', this.onPop)
      if (!this.poppedBack && history.state?.vaPlayer) history.back()
    }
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
    if (next !== this.index) this.loading = true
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
    this.host.playerSpeed = speed
    const video = this.player?.nativeElement
    if (video) video.playbackRate = speed
  }

  /** A speed picked in the video's own menu is kept too, so the next answer plays at it. */
  onRate() {
    const video = this.player?.nativeElement
    if (!video || video.readyState === 0 || video.playbackRate === this.speed) return
    this.speed = video.playbackRate
    this.host.playerSpeed = this.speed
  }

  onError() {
    this.failed = true
    this.loading = false
  }

  /** Ready to play: if it is not going to start by itself (paused), stop showing Loading. */
  onCanPlay() {
    if (this.player?.nativeElement.paused) this.loading = false
  }

  tryAgain() {
    this.failed = false
    this.loading = true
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

  // ------------------------------------------------------------ phone gestures

  onDown(event: PointerEvent) {
    if ((event.target as HTMLElement).closest('button')) return
    this.down = { x: event.clientX, y: event.clientY, at: Date.now() }
  }

  /** Swipe sideways = participant; a tap: left third back 5 s, right third forward 5 s, middle play / pause. */
  onUp(event: PointerEvent) {
    const d = this.down
    this.down = null
    if (!d) return
    const dx = event.clientX - d.x, dy = event.clientY - d.y
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) { this.nextParticipant(dx < 0 ? 1 : -1); return }
    if (Math.abs(dx) > 30 || Math.abs(dy) > 30) return
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
    const x = (event.clientX - box.left) / box.width
    if (x < 1 / 3) this.tapSeek(-1)
    else if (x > 2 / 3) this.tapSeek(1)
    else this.togglePlay()
  }

  onCancel() {
    this.down = null
  }

  private tapSeek(dir: -1 | 1) {
    if (!this.player?.nativeElement) return
    this.seek(dir * 5)
    this.seekFlash = dir
    clearTimeout(this.seekTimer)
    this.seekTimer = setTimeout(() => this.seekFlash = 0, 600)
  }

  /** Swipe: the first answer of the next (or previous) participant in the list. */
  nextParticipant(dir: 1 | -1) {
    const me = this.row?.profileid
    let i = this.index
    if (dir === 1) {
      while (i < this.rows.length && this.rows[i].profileid === me) i++
      if (i >= this.rows.length) { this.go(this.rows.length - this.index); return }
    } else {
      while (i > 0 && this.rows[i - 1].profileid === me) i--
      if (i === 0) return
      i--
      const them = this.rows[i].profileid
      while (i > 0 && this.rows[i - 1].profileid === them) i--
    }
    this.go(i - this.index)
  }

  /** This participant's answers around the current one, for the bars at the top. */
  segments(): number[] {
    const me = this.row?.profileid
    let a = this.index, b = this.index
    while (a > 0 && this.rows[a - 1].profileid === me) a--
    while (b < this.rows.length - 1 && this.rows[b + 1].profileid === me) b++
    return Array.from({ length: b - a + 1 }, (_, k) => a + k)
  }

  onTime() {
    const v = this.player?.nativeElement
    this.progress = v && v.duration ? v.currentTime / v.duration : 0
  }

  seekTo(event: MouseEvent) {
    const v = this.player?.nativeElement
    const r = (event.currentTarget as HTMLElement).getBoundingClientRect()
    if (v && v.duration) v.currentTime = Math.max(0, Math.min(1, (event.clientX - r.left) / r.width)) * v.duration
  }

  playPause() {
    this.togglePlay()
  }

  nextSpeed() {
    const i = this.speeds.indexOf(this.speed)
    this.setSpeed(this.speeds[(i + 1) % this.speeds.length])
  }

  closeHint() {
    this.showHint = false
    try { localStorage.setItem(HINT_KEY, '1') } catch { /* private mode */ }
    this.player?.nativeElement.play().catch(() => {})
  }

  hasGoodToGo(): boolean {
    const id = this.goodToGoId()
    return !!id && this.hasTag(id)
  }

  /** One tap: Good to go is saved (no pop-up), the next answer starts, Undo stays for 5 seconds. */
  async goodToGo() {
    const id = this.goodToGoId()
    const row = this.row
    if (!id || !row) return
    if (this.hasTag(id)) { this.go(1); return }
    const ok = await this.host.updateVideoAsk(row, id, true)
    if (!ok) return
    clearTimeout(this.undoTimer)
    this.undo = { row, tagId: id, index: this.index }
    this.undoTimer = setTimeout(() => this.undo = null, 5000)
    this.go(1)
  }

  async undoGoodToGo() {
    const u = this.undo
    if (!u) return
    this.undo = null
    clearTimeout(this.undoTimer)
    if (u.row.tags?.includes(u.tagId)) await this.host.updateVideoAsk(u.row, u.tagId, true)
    this.reachedEnd = false
    this.go(u.index - this.index)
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
