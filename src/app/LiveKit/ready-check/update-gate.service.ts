import { Injectable } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { SwUpdate } from '@angular/service-worker';
import { UpdateRequiredDialogComponent } from './update-required-dialog.component';

/**
 * "Update to start the call" (plan 2026-12-01-call-update-gate, operator 2026-12-01): before an OpenVidu join
 * (participant Join Meeting Now, specialist appointment join / Start Meeting), check for a newer STARLABS web
 * version. If there is one, the call does not start: a popup asks to update (reload), then join again.
 *
 * Created at app start (AppComponent injects it) so a VERSION_READY seen by the app's 5-minute / tab-focus checks
 * is remembered — Angular's checkForUpdate() resolves false for a version that is already downloaded.
 * Never blocks a join it can't decide: no service worker (dev build, unsupported browser), offline, or a check
 * slower than 3 s → the join goes ahead.
 */
@Injectable({ providedIn: 'root' })
export class UpdateGateService {
  private versionReady = false;

  constructor(private sw: SwUpdate, private dialog: MatDialog) {
    if (this.sw.isEnabled) {
      this.sw.versionUpdates.subscribe(e => {
        if (e.type === 'VERSION_READY') this.versionReady = true;
      });
    }
  }

  /** True when a newer version is downloaded and waiting for a reload. */
  async updateWaiting(timeoutMs = 3000): Promise<boolean> {
    if (!this.sw.isEnabled) return false;
    if (this.versionReady) return true;
    try {
      const found = await Promise.race([
        this.sw.checkForUpdate(),
        new Promise<boolean>(resolve => setTimeout(() => resolve(false), timeoutMs)),
      ]);
      return found || this.versionReady;
    } catch {
      return false;
    }
  }

  /**
   * Call right after CallTabService.open(), before any room work. Returns false (and closes the blank call tab,
   * shows the update popup) when an update is waiting; the caller then stops.
   */
  async allowJoin(callWin: Window | null): Promise<boolean> {
    if (!(await this.updateWaiting())) return true;
    try { callWin?.close(); } catch { /* ignore */ }
    if (!this.dialog.openDialogs.some(d => d.componentInstance instanceof UpdateRequiredDialogComponent)) {
      this.dialog.open(UpdateRequiredDialogComponent, { maxWidth: '92vw', disableClose: true });
    }
    return false;
  }

  /** "Update now": switch to the new version and reload (falls back to a plain reload). */
  async updateNow(): Promise<void> {
    try {
      if (this.sw.isEnabled) await this.sw.activateUpdate();
    } catch { /* reload anyway */ }
    window.location.reload();
  }
}
