import { Injectable } from '@angular/core';
import { getAuth } from '@angular/fire/auth';
import { environment } from '../../../environments/environment';

// Internet speed for the Ready check (plan 2026-12-16-ready-check-common-component).
// A call needs about 1 Mbps each way per person and is comfortable at 3 down / 2 up — worked out from the app's
// own video limits (adaptive-quality.service.ts). Warning only; it never blocks joining.
// It measures the line to Google (hosting + a Mumbai function), not to the video server.

export type SpeedLevel = 'good' | 'okay' | 'slow' | 'very-slow';
export interface Speed { down: number | null; up: number | null }   // Mbps; null = could not be measured

export const SPEED_LIMITS = { goodDown: 3, goodUp: 2, okay: 1, verySlow: 0.5 };

export function speedLevel(s: Speed): SpeedLevel | null {
  const known = [s.down, s.up].filter((v): v is number => v != null);
  if (!known.length) return null;
  const worst = Math.min(...known);
  if (worst < SPEED_LIMITS.verySlow) return 'very-slow';
  if (worst < SPEED_LIMITS.okay) return 'slow';
  return (s.down ?? Infinity) >= SPEED_LIMITS.goodDown && (s.up ?? Infinity) >= SPEED_LIMITS.goodUp ? 'good' : 'okay';
}

/** bytes moved in ms → Mbps. `delayMs` (one round trip) is taken off: it is waiting, not transfer. */
export function mbps(bytes: number, ms: number, delayMs = 0): number {
  return (bytes * 8) / Math.max(10, ms - Math.min(delayMs, ms / 2)) / 1000;
}

export function formatMbps(v: number): string {
  return v >= 50 ? '50+' : v >= 10 ? String(Math.round(v)) : v.toFixed(1);
}

export function speedText(s: Speed): string {
  const parts: string[] = [];
  if (s.down != null) parts.push(`${formatMbps(s.down)} Mbps down`);
  parts.push(s.up != null ? `${formatMbps(s.up)} Mbps up` : 'upload not tested');
  return parts.join(', ');
}

// Operator 2026-12-16: these never suggest turning the camera off.
export const SPEED_TEXT: Record<SpeedLevel, { message: string; help?: string }> = {
  good:        { message: 'Good' },
  okay:        { message: 'Okay, video may be less clear at times' },
  slow:        { message: 'Your internet is slow – video may freeze', help: 'Move closer to the Wi-Fi router, and stop downloads and other videos.' },
  'very-slow': { message: 'Your internet is too slow for a clear call', help: 'Switch to another Wi-Fi or a phone hotspot, then click "Check again".' },
};

@Injectable({ providedIn: 'root' })
export class NetSpeedService {
  private static readonly CAP_MS = 5000;            // per direction
  private static readonly UPLOAD_BYTES = 400_000;
  private static readonly UPLOAD_PIECE = 100_000;
  private static readonly DOWNLOAD_URL = 'assets/ah-black-logo-only.png';   // ~390 KB, already shipped

  private get probeUrl(): string {
    return `https://asia-south1-${environment.firebase.projectId}.cloudfunctions.net/speedProbe`;
  }

  async measure(delayMs: number, signal: AbortSignal): Promise<Speed> {
    const down = await this.download(delayMs, signal);
    const up = signal.aborted ? null : await this.upload(signal);
    return { down, up };
  }

  /** Reads the file piece by piece, so a slow line is judged on what arrived within the cap. */
  private async download(delayMs: number, outer: AbortSignal): Promise<number | null> {
    const ctl = new AbortController();
    const stop = () => ctl.abort();
    outer.addEventListener('abort', stop);
    const timer = setTimeout(stop, NetSpeedService.CAP_MS);
    const t0 = performance.now();
    let bytes = 0, finished = false;
    try {
      // ngsw-bypass: without it the app's service worker would answer from its cache.
      const res = await fetch(`${NetSpeedService.DOWNLOAD_URL}?ngsw-bypass=1&rc=${Date.now()}`, { cache: 'no-store', signal: ctl.signal });
      if (!res.ok || !res.body) return null;
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.length;
      }
      finished = true;
    } catch { /* cap reached or connection lost: use what arrived */ }
    finally { clearTimeout(timer); outer.removeEventListener('abort', stop); }
    if (outer.aborted || (!finished && !ctl.signal.aborted)) return null;
    return mbps(bytes, performance.now() - t0, delayMs);
  }

  /**
   * POSTs junk to speedProbe, which throws it away. Null when it can't be tested (signed out, blocked, not deployed).
   * Sent in pieces and counted only when the function has answered each one: the browser calls data "sent" as soon
   * as it is queued, which would make a very slow line look faster than it is.
   */
  private async upload(signal: AbortSignal): Promise<number | null> {
    try {
      const auth = getAuth();
      await auth.authStateReady();
      const token = await auth.currentUser?.getIdToken();
      if (!token || signal.aborted) return null;
      // Two tiny calls first: one wakes the function and opens the connection, the next times the round trip,
      // so neither a cold start nor distance counts as slow internet.
      if (!(await this.post(new Uint8Array(1), token, signal, 8000)).ok) return null;
      const ping = await this.post(new Uint8Array(1), token, signal, NetSpeedService.CAP_MS);
      if (!ping.ok) return null;
      const piece = new Uint8Array(NetSpeedService.UPLOAD_PIECE);
      for (let i = 0; i < piece.length; i += 65536) crypto.getRandomValues(piece.subarray(i, Math.min(i + 65536, piece.length)));   // random: can't be compressed on the way
      let bytes = 0, ms = 0, delay = 0;
      while (bytes < NetSpeedService.UPLOAD_BYTES && ms < NetSpeedService.CAP_MS) {
        const r = await this.post(piece, token, signal, NetSpeedService.CAP_MS);
        if (signal.aborted || (!r.ok && !r.timedOut)) return null;
        ms += r.ms;
        bytes += piece.length;      // a piece that hit the cap is slower than this, so the verdict is still right
        if (r.timedOut) break;
        delay += ping.ms;
      }
      return mbps(bytes, ms, delay);
    } catch { return null; }
  }

  private async post(body: Uint8Array, token: string, outer: AbortSignal, capMs: number): Promise<{ ok: boolean; ms: number; timedOut: boolean }> {
    const ctl = new AbortController();
    const stop = () => ctl.abort();
    outer.addEventListener('abort', stop);
    const timer = setTimeout(stop, capMs);
    const t0 = performance.now();
    try {
      const res = await fetch(this.probeUrl, {
        method: 'POST', body: body as any, signal: ctl.signal,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream' },
      });
      return { ok: res.status === 204, ms: performance.now() - t0, timedOut: false };
    } catch {
      return { ok: false, ms: performance.now() - t0, timedOut: ctl.signal.aborted && !outer.aborted };
    } finally { clearTimeout(timer); outer.removeEventListener('abort', stop); }
  }
}
