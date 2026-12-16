import { Injectable, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { ReadyCheckDialogComponent, ReadyCheckOptions } from './ready-check-dialog.component';
import { ReadyCheckResult } from './ready-check.config';

/**
 * The Ready check from any screen, in one line:
 *
 *   const r = await this.readyCheck.open({ config: MIC_ONLY, title: 'Check your microphone', action: 'Start recording' });
 *   if (!r) return;                 // closed without going on
 *   // r.mic.id / r.camera.id / r.speakerId — the devices are already free to open
 */
@Injectable({ providedIn: 'root' })
export class ReadyCheckService {
  private dialog = inject(MatDialog);

  async open(options: ReadyCheckOptions): Promise<ReadyCheckResult | null> {
    const narrow = options.config?.camera === 'off';
    const ref = this.dialog.open<ReadyCheckDialogComponent, ReadyCheckOptions, ReadyCheckResult | null>(ReadyCheckDialogComponent, {
      data: options, width: narrow ? '480px' : '960px', maxWidth: '96vw', maxHeight: '92vh', autoFocus: false,
    });
    return (await firstValueFrom(ref.afterClosed())) ?? null;
  }
}
