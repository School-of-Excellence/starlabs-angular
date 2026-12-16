import { AfterViewInit, Component, ElementRef, EventEmitter, Inject, Input, NgZone, OnDestroy, Output, PLATFORM_ID, ViewChild } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { BrowserInfo, detectBrowser } from './browser-info';
import { DeviceKind, DeviceProblem, osSettingsUrl, problemHelp, problemMessage } from './device-help';
import { CheckItem, CheckKey, CheckState } from './precheck-recorder';
import { CALL, ReadyCheckConfig, ReadyCheckResult, facePasses, isReady, requiredKeys, statesOf, usesCheck } from './ready-check.config';
import { LIGHT_TEXT, SteadyLighting, lightingOf } from './lighting';
import { FACE_TEXT, FaceBox, FaceFinder, SteadyFace } from './face-finder';
import { NetSpeedService, SPEED_TEXT, speedLevel, speedText } from './net-speed';

/**
 * Join "Ready check" (plan 2026-11-27-join-ready-check, Phases 2–4).
 * Runs from the moment /joinroom opens — also while the video server is still starting — and
 * explains every problem with its fix: browser, camera, microphone, speaker, network, computer.
 * Camera + microphone are mandatory (operator 2026-11-27); everything else only warns.
 *
 * Common component (plan 2026-12-16-ready-check-common-component): `config` says which devices a screen needs;
 * the default is the call's rule set. Use it inline like the call page, or in one line from anywhere through
 * ReadyCheckService.open(). When the person goes on, call handoff(): it returns what they chose and frees the
 * camera / mic.
 *
 * e2e hook prefix: rck.
 */
@Component({
  selector: 'app-ready-check',
  imports: [CommonModule],
  templateUrl: './ready-check.component.html',
  styleUrl: './ready-check.component.css'
})
export class ReadyCheckComponent implements AfterViewInit, OnDestroy {
  /** Set once, before the component shows. */
  @Input() config: ReadyCheckConfig = CALL;
  /** Camera + mic acquired and the browser can run a call → Join may be enabled. */
  @Output() readyChange = new EventEmitter<boolean>();
  /** Every change of any check (for the specialist's "not joined yet" record). */
  @Output() checksChange = new EventEmitter<{ checks: CheckItem[]; retries: number }>();
  /** Join with the mic / camera on or off (plan 2026-12-06-precheck-mic-cam-toggles). Both on by default;
   *  emitted on every change. The checks themselves are unchanged — this only decides the state on Join. */
  @Output() joinPrefsChange = new EventEmitter<{ mic: boolean; cam: boolean }>();

  @ViewChild('preview') previewEl?: ElementRef<HTMLVideoElement>;

  info: BrowserInfo = detectBrowser('');
  checks: Record<CheckKey, CheckItem> = {
    browser:  { key: 'browser',  state: 'pending', code: '', message: 'Checking…' },
    camera:   { key: 'camera',   state: 'pending', code: '', message: 'Checking…' },
    mic:      { key: 'mic',      state: 'pending', code: '', message: 'Checking…' },
    speaker:  { key: 'speaker',  state: 'pending', code: 'untested', message: 'Play the test sound to check' },
    network:  { key: 'network',  state: 'pending', code: '', message: 'Checking…' },
    computer: { key: 'computer', state: 'pending', code: '', message: 'Checking…' },
    light:    { key: 'light',    state: 'pending', code: '', message: 'Checking…' },
    face:     { key: 'face',     state: 'pending', code: '', message: FACE_TEXT.looking.message },
  };
  help: Partial<Record<'camera' | 'mic' | 'speaker' | 'browser' | 'network' | 'computer' | 'light' | 'face', string>> = {};
  cameraProblem: DeviceProblem | null = null;
  micProblem: DeviceProblem | null = null;

  requesting = false;
  retries = 0;
  hasStream = false;
  ready = false;

  mics: MediaDeviceInfo[] = [];
  cameras: MediaDeviceInfo[] = [];
  speakers: MediaDeviceInfo[] = [];
  selectedMicId = '';
  selectedCameraId = '';
  selectedSpeakerId = '';
  canPickSpeaker = false;

  joinMicOn = true;           // join with the mic on (toggle on the preview)
  joinCamOn = true;           // join with the camera on
  micLevel = 0;               // 0..1, drives the meter
  meterNeedsClick = false;    // AudioContext suspended until a click (autoplay rule)
  speakerTest: 'idle' | 'asked' = 'idle';
  linkCopied = false;

  private stream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private meterTimer: any = null;
  private meterStartedAt = 0;
  private heardVoice = false;
  private testAudio: HTMLAudioElement | null = null;
  private isBrowser: boolean;
  private destroyed = false;
  /** Optional devices that failed: left out of the next request so the needed one still opens. */
  private skipped = new Set<DeviceKind>();
  private pictureTimer: any = null;
  private finder: FaceFinder | null = null;
  private netRun: AbortController | null = null;
  private readonly onDeviceChange = () => void this.refreshDevices();
  private readonly onOnlineChange = () => void this.checkNetwork();

  private static readonly SILENT_AFTER_MS = 10_000;  // no voice for this long → "can't hear you"
  private static readonly VOICE_LEVEL = 0.06;
  private static readonly PICTURE_EVERY_MS = 1000;
  private static readonly FACE_LOAD_MS = 20_000;     // then go on without it rather than keep people out
  private static readonly LIGHT_WARMUP_MS = 2000;    // the camera is still adjusting its brightness

  constructor(@Inject(PLATFORM_ID) platformId: object, private zone: NgZone, private netSpeed: NetSpeedService) {
    this.isBrowser = isPlatformBrowser(platformId);
  }

  ngAfterViewInit(): void {
    if (!this.isBrowser) return;
    this.info = detectBrowser();
    this.canPickSpeaker = typeof (HTMLMediaElement.prototype as any).setSinkId === 'function';
    // Defer one tick: the first emissions update the parent's template (avoids ExpressionChanged).
    setTimeout(() => {
      if (this.config.system) {
        this.checkComputer();
      }
      // The face detector is a few MB: after the speed test, so it doesn't make the internet look slow.
      const speed = this.config.system ? this.checkNetwork() : Promise.resolve();
      if (this.uses('face')) void speed.then(() => this.loadFaceFinder());
      if (this.checkBrowser()) void this.requestDevices();
      else this.emit();
    });
    navigator.mediaDevices?.addEventListener?.('devicechange', this.onDeviceChange);
    window.addEventListener('online', this.onOnlineChange);
    window.addEventListener('offline', this.onOnlineChange);
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.netRun?.abort();
    this.release();
    this.finder?.close();
    navigator.mediaDevices?.removeEventListener?.('devicechange', this.onDeviceChange);
    window.removeEventListener('online', this.onOnlineChange);
    window.removeEventListener('offline', this.onOnlineChange);
  }

  // ── Public API (used by the call page) ─────────────────────────────────────────────────────

  /** "Try again" / "Enable Access": re-request camera + mic. Resolves true when both work. */
  async retry(): Promise<boolean> {
    this.retries++;
    this.skipped.clear();
    if (this.config.system && this.checks.network.state !== 'pending') void this.checkNetwork();
    if (!this.checkBrowser()) { this.emit(); return false; }
    return this.requestDevices();
  }

  /** Going on: what the person chose, with the camera / mic freed (avoids double capture by whoever opens them next). */
  handoff(): ReadyCheckResult {
    const result: ReadyCheckResult = {
      mic: { on: this.uses('mic') && this.joinMicOn, id: this.micPicked ? this.selectedMicId : '' },
      camera: { on: this.uses('camera') && this.joinCamOn, id: this.selectedCameraId || '' },
      speakerId: this.selectedSpeakerId || '',
    };
    this.netRun?.abort();   // a running speed test would compete with the call
    this.release();
    return result;
  }

  /** Free the camera / mic. */
  release(): void {
    this.stopPictureChecks();
    if (this.meterTimer) { clearInterval(this.meterTimer); this.meterTimer = null; }
    try { void this.audioCtx?.close(); } catch { /* ignore */ }
    this.audioCtx = null;
    this.stream?.getTracks().forEach(t => t.stop());
    this.stream = null;
    this.hasStream = false;
    if (this.testAudio) { this.testAudio.pause(); this.testAudio = null; }
  }

  // ── Browser / computer / network ───────────────────────────────────────────────────────────

  private checkBrowser(): boolean {
    const md: any = navigator.mediaDevices;
    if (!window.isSecureContext) {
      this.set('browser', 'fail', 'insecure', 'This page must be opened with https://');
      this.help.browser = this.config.purpose === 'call'
        ? 'Open the meeting link exactly as it was sent to you (it starts with https://).'
        : 'Open the link again, starting with https://.';
      return false;
    }
    const recording = this.config.purpose === 'recording';
    if (!md?.getUserMedia || (!recording && typeof (window as any).RTCPeerConnection !== 'function')) {
      this.set('browser', 'fail', 'unsupported', recording ? "This browser can't use your microphone or camera" : "This browser can't run video calls");
      this.help.browser = 'Open this link in Google Chrome, Microsoft Edge or Safari on a computer.';
      return false;
    }
    if (this.info.inApp) {
      const app = { whatsapp: 'WhatsApp', instagram: 'Instagram', facebook: 'Facebook', linkedin: 'LinkedIn' }[this.info.inApp];
      this.set('browser', 'warn', 'in-app', `Opened inside ${app} — ${recording ? 'the microphone' : 'calls'} may not work here`);
      this.help.browser = 'Copy the link and open it in Chrome, Edge or Safari (on a computer if you can).';
      return true;
    }
    if (this.info.mobile) {
      this.set('browser', 'warn', 'mobile', 'Calls work best from a computer');
      this.help.browser = 'If you can, open this link on a laptop or desktop in Chrome, Edge or Safari.';
      return true;
    }
    this.set('browser', 'ok', 'ok', 'Supported');
    this.help.browser = undefined;
    return true;
  }

  private checkComputer(): void {
    const cores = navigator.hardwareConcurrency || 0;
    const mem = (navigator as any).deviceMemory || 0;   // Chrome / Edge only; rounded, capped at 8
    // Say exactly what was found, so the person knows WHY it isn't a tick (operator 2026-11-27).
    const reasons: string[] = [];
    if (cores && cores < 4) reasons.push(`it has ${cores} processor core${cores === 1 ? '' : 's'} (video calls run best with 4 or more)`);
    if (mem && mem < 4) reasons.push(`it has about ${mem} GB of memory (4 GB or more is recommended)`);
    if (reasons.length) {
      this.set('computer', 'warn', cores && cores < 4 ? 'low-cpu' : 'low-memory', 'May be slow for video calls');
      // Background blur and Deep Filter Noise are already off by default — keep it that way.
      this.help.computer = `This computer may struggle because ${reasons.join(' and ')}. ` +
        'Close other apps and browser tabs before joining. Background blur and extra noise filtering stay off to keep the call smooth.';
    } else {
      this.set('computer', 'ok', 'ok', 'Good');
      this.help.computer = undefined;
    }
  }

  /**
   * Connection check: online, round-trip time to this website, then download + upload speed. A test against
   * the media server itself needs a call token (and LiveKit's checker joins the room as the person), so it is
   * not run before joining.
   */
  async checkNetwork(): Promise<void> {
    if (!this.config.system) return;
    this.netRun?.abort();
    const run = this.netRun = new AbortController();
    if (!navigator.onLine) {
      this.set('network', 'fail', 'offline', "You're offline");
      this.help.network = 'Check your Wi-Fi or cable connection.';
      this.emit();
      return;
    }
    this.set('network', 'pending', 'testing', 'Checking your internet speed…');
    this.help.network = undefined;
    this.emit();
    const samples: number[] = [];
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      try {
        await fetch(`assets/ah-black-logo-only.png?rc=${Date.now()}-${i}`, { method: 'HEAD', cache: 'no-store', signal: run.signal });
        samples.push(performance.now() - t0);
      } catch { /* counted as missing */ }
    }
    const rtt = samples.length ? samples.sort((a, b) => a - b)[Math.floor(samples.length / 2)] : Infinity;
    const speed = samples.length ? await this.netSpeed.measure(rtt, run.signal) : { down: null, up: null };
    if (this.destroyed || run.signal.aborted) return;   // a newer check (or the call) took over
    const level = speedLevel(speed);
    if (!samples.length) {
      this.set('network', 'warn', 'unreachable', "Couldn't reach our server — the connection may be blocked");
      this.help.network = 'If you are on an office or hotel network, try another Wi-Fi or a phone hotspot.';
    } else if (level === 'slow' || level === 'very-slow') {
      this.set('network', 'warn', level, `${SPEED_TEXT[level].message} (${speedText(speed)})`);
      this.help.network = SPEED_TEXT[level].help;
    } else if (rtt > 800) {
      this.set('network', 'warn', 'delay', 'Your connection is slow to respond — video may freeze');
      this.help.network = 'Move closer to the Wi-Fi router, or pause downloads and other videos.';
    } else {
      const good = level ?? 'good';
      this.set('network', 'ok', good === 'okay' ? 'okay' : 'ok', level ? `${SPEED_TEXT[good].message} · ${speedText(speed)}` : SPEED_TEXT.good.message);
      this.help.network = undefined;
    }
    this.emit();
  }

  // ── Camera + microphone ────────────────────────────────────────────────────────────────────

  private async requestDevices(): Promise<boolean> {
    if (this.requesting) return this.ready;
    const wantMic = this.uses('mic') && !this.skipped.has('mic');
    const wantCam = this.uses('camera') && !this.skipped.has('camera');
    if (!wantMic && !wantCam) {
      // Speaker only, or every optional device failed: nothing to open.
      await this.refreshDevices();
      this.updateReady();
      this.emit();
      return this.ready;
    }
    this.requesting = true;
    // Camera already tested and switched off on the preview: re-request the mic only, so the camera light
    // stays off (plan 2026-12-06-precheck-mic-cam-toggles).
    const keepCamOff = wantMic && !this.joinCamOn && this.checks.camera.state === 'ok';
    if (!wantMic && !this.joinCamOn) { this.joinCamOn = true; this.emitJoinPrefs(); }
    // The mic is always checked again here, and a muted mic can't be heard, so it comes back on.
    if (!this.joinMicOn) { this.joinMicOn = true; this.emitJoinPrefs(); }
    this.release();
    this.cameraProblem = this.micProblem = null;
    if (wantCam && !keepCamOff) this.set('camera', 'pending', '', 'Checking…');
    if (wantMic) this.set('mic', 'pending', '', 'Checking…');
    this.emit();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: !wantCam || keepCamOff ? false : this.cameraConstraint(),
        audio: !wantMic ? false : this.selectedMicId ? { deviceId: { exact: this.selectedMicId } } : true,
      });
      if (this.destroyed) { stream.getTracks().forEach(t => t.stop()); return false; }
      this.stream = stream;
      this.hasStream = true;
      if (wantCam && !keepCamOff) this.set('camera', 'ok', 'ok', 'Working');
      if (wantMic) this.set('mic', 'pending', 'listening', 'Say something — the bar should move');
      if (wantCam) this.help.camera = undefined;
      if (wantMic) this.help.mic = undefined;
      setTimeout(() => this.attachPreview());
      await this.refreshDevices();
      this.startMeter();
    } catch (err: any) {
      console.warn('[ready-check] camera/mic error:', err?.name, err?.message);
      // A device picked earlier was unplugged → fall back to the default once.
      if (err?.name === 'OverconstrainedError' && (this.selectedCameraId || this.selectedMicId)) {
        this.selectedCameraId = this.selectedMicId = '';
        this.requesting = false;
        return this.requestDevices();
      }
      await this.classify(err, wantCam && !keepCamOff, wantMic);
      // Only an optional device failed: it stays a warning, and the needed one is opened without it.
      const drop = (['camera', 'mic'] as DeviceKind[]).filter(k => this.config[k] === 'optional' && (k === 'camera' ? this.cameraProblem : this.micProblem));
      const blocked = (['camera', 'mic'] as DeviceKind[]).some(k => this.config[k] === 'required' && (k === 'camera' ? this.cameraProblem : this.micProblem));
      if (drop.length && !blocked) {
        drop.forEach(k => { this.skipped.add(k); this.checks[k] = { ...this.checks[k], state: 'warn' }; });
        this.requesting = false;
        return this.requestDevices();
      }
    } finally {
      this.requesting = false;
    }
    this.updateReady();
    this.emit();
    return this.ready;
  }

  /** Turn one getUserMedia error into a per-device problem with its own message and fix. */
  private async classify(err: any, askedCam: boolean, askedMic: boolean): Promise<void> {
    const name = err?.name || '';
    const msg = String(err?.message || '');
    let cam: DeviceProblem | null = null;
    let mic: DeviceProblem | null = null;

    if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
      const [camPerm, micPerm] = await Promise.all([this.permission('camera'), this.permission('microphone')]);
      const bySystem = /system/i.test(msg);          // Chrome: "Permission denied by system"
      const dismissed = /dismiss/i.test(msg);
      const pick = (perm: string | null): DeviceProblem | null =>
        bySystem ? 'os-blocked'
        : perm === 'denied' ? 'site-blocked'
        : perm === 'granted' ? 'os-blocked'           // the site may use it, so the OS refused
        : dismissed || perm === 'prompt' ? 'dismissed'
        : 'site-blocked';                             // no Permissions API (older Safari / Firefox)
      cam = pick(camPerm);
      mic = pick(micPerm);
      // Only one of the two is the culprit when the other is known-good.
      if (camPerm === 'granted' && !bySystem && micPerm !== 'granted') cam = null;
      if (micPerm === 'granted' && !bySystem && camPerm !== 'granted') mic = null;
      if (!cam && !mic) cam = mic = pick(null);
    } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
      const devices = await navigator.mediaDevices.enumerateDevices().catch(() => [] as MediaDeviceInfo[]);
      if (!devices.some(d => d.kind === 'videoinput')) cam = 'missing';
      if (!devices.some(d => d.kind === 'audioinput')) mic = 'missing';
      if (!cam && !mic) cam = mic = 'error';
    } else if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') {
      // Find which device is held by another app by trying each one alone.
      cam = !askedCam || (await this.tryAlone({ video: true })) ? null : 'busy';
      mic = !askedMic || (await this.tryAlone({ audio: true })) ? null : 'busy';
      if (!cam && !mic) cam = mic = 'busy';
    } else {
      cam = mic = 'error';
    }

    // Asked for one device only: the failure is its own, whatever the browser said about the other.
    if (askedCam !== askedMic) {
      if (askedCam) { cam = cam ?? mic ?? 'error'; mic = null; }
      else { mic = mic ?? cam ?? 'error'; cam = null; }
    }
    this.cameraProblem = cam;
    this.micProblem = mic;
    if (askedCam) this.applyProblem('camera', cam);
    if (askedMic) this.applyProblem('mic', mic);
  }

  private applyProblem(kind: DeviceKind, p: DeviceProblem | null): void {
    if (!p) {
      this.set(kind, 'warn', 'other-failed', 'Waiting for the other device to be fixed');
      this.help[kind] = undefined;
      return;
    }
    this.set(kind, 'fail', p, problemMessage(kind, p, this.config.purpose === 'call'));
    this.help[kind] = problemHelp(kind, p, this.info);
  }

  private async permission(name: 'camera' | 'microphone'): Promise<string | null> {
    try { return (await (navigator as any).permissions.query({ name })).state; } catch { return null; }
  }

  private async tryAlone(c: MediaStreamConstraints): Promise<boolean> {
    try {
      const s = await navigator.mediaDevices.getUserMedia(c);
      s.getTracks().forEach(t => t.stop());
      return true;
    } catch { return false; }
  }

  osSettingsFor(kind: DeviceKind): string | null {
    const p = kind === 'camera' ? this.cameraProblem : this.micProblem;
    return p === 'os-blocked' ? osSettingsUrl(kind, this.info) : null;
  }

  openOsSettings(kind: DeviceKind): void {
    const url = osSettingsUrl(kind, this.info);
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.click();
  }

  private attachPreview(): void {
    const el = this.previewEl?.nativeElement;
    if (!el || !this.stream) return;
    el.srcObject = new MediaStream(this.stream.getVideoTracks());
    el.muted = true;
    void el.play().catch(() => { /* muted autoplay is allowed; ignore */ });
    this.startPictureChecks(el);
  }

  // ── Face + lighting ───────────────────────────────────────────────────────────────────────────────

  /** Loaded once per page. If it can't run here the check becomes a note and blocks nobody. */
  private async loadFaceFinder(): Promise<void> {
    if (this.destroyed || this.finder || this.checks.face.code === 'unavailable') return;
    const slow = this.checks.network.code === 'slow' || this.checks.network.code === 'very-slow' || this.checks.network.code === 'offline';
    const finder = slow ? null : await FaceFinder.load(ReadyCheckComponent.FACE_LOAD_MS);
    if (this.destroyed) { finder?.close(); return; }
    this.zone.run(() => {
      this.finder = finder;
      if (finder) return;   // the next picture check uses it
      this.set('face', 'warn', 'unavailable', FACE_TEXT.unavailable.message);
      this.updateReady();
      this.emit();
    });
  }

  /** Looks at one frame a second while the preview runs: is there a face, and is it well lit? Frames never leave here. */
  private startPictureChecks(video: HTMLVideoElement): void {
    this.stopPictureChecks();
    if (!this.stream?.getVideoTracks().length || (!this.uses('light') && !this.uses('face'))) return;
    // A newly opened camera must show the face again.
    if (this.uses('face') && this.checks.face.code !== 'unavailable') {
      this.set('face', 'pending', '', FACE_TEXT.looking.message);
      this.help.face = undefined;
      this.updateReady();
      this.emit();
    }
    const w = 64, h = 48;
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const steadyLight = new SteadyLighting(), steadyFace = new SteadyFace();
    const startedAt = Date.now();
    this.zone.runOutsideAngular(() => {
      this.pictureTimer = setInterval(() => {
        if (document.hidden || video.readyState < 2) return;
        let box: FaceBox | null = null;
        try {
          if (this.finder) {
            box = this.finder.find(video);
            const seen = steadyFace.add(!!box);
            if (seen !== null) this.zone.run(() => this.onFace(seen));
          }
        } catch (e) {
          console.warn('[ready-check] face detection stopped:', e);
          this.finder?.close();
          this.finder = null;
          this.zone.run(() => { this.set('face', 'warn', 'unavailable', FACE_TEXT.unavailable.message); this.help.face = undefined; this.updateReady(); this.emit(); });
        }
        if (!ctx || !this.uses('light') || Date.now() - startedAt < ReadyCheckComponent.LIGHT_WARMUP_MS) return;
        try {
          ctx.drawImage(video, 0, 0, w, h);
          const result = steadyLight.add(lightingOf(ctx.getImageData(0, 0, w, h).data, w, h, box));
          if (!result) return;
          this.zone.run(() => {
            this.set('light', result === 'good' ? 'ok' : 'warn', result === 'good' ? 'ok' : result, LIGHT_TEXT[result].message);
            this.help.light = LIGHT_TEXT[result].help;
            this.emit();
          });
        } catch { /* frame not readable yet */ }
      }, ReadyCheckComponent.PICTURE_EVERY_MS);
    });
  }

  private onFace(seen: boolean): void {
    if (seen) this.set('face', 'ok', 'ok', FACE_TEXT.seen.message);
    else this.set('face', 'fail', 'missing', FACE_TEXT.missing.message);
    this.help.face = seen ? undefined : FACE_TEXT.missing.help;
    this.updateReady();
    this.emit();
  }

  /** The face result is kept: switching the camera off after being seen doesn't undo it. */
  private stopPictureChecks(): void {
    if (this.pictureTimer) { clearInterval(this.pictureTimer); this.pictureTimer = null; }
    this.set('light', 'pending', '', 'Checking…');
    this.help.light = undefined;
  }

  // ── Mic level meter ────────────────────────────────────────────────────────────────────────

  private startMeter(): void {
    const track = this.stream?.getAudioTracks()[0];
    if (!track) return;
    try {
      const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
      this.audioCtx = new AC();
      const src = this.audioCtx!.createMediaStreamSource(new MediaStream([track]));
      const analyser = this.audioCtx!.createAnalyser();
      analyser.fftSize = 512;
      src.connect(analyser);
      const buf = new Float32Array(analyser.fftSize);
      this.heardVoice = false;
      this.meterStartedAt = Date.now();
      this.meterNeedsClick = this.audioCtx!.state === 'suspended';
      if (this.meterNeedsClick) void this.audioCtx!.resume().then(() => { this.meterNeedsClick = this.audioCtx?.state === 'suspended'; });

      this.zone.runOutsideAngular(() => {
        this.meterTimer = setInterval(() => {
          if (!this.audioCtx || this.audioCtx.state !== 'running') return;
          analyser.getFloatTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
          const level = Math.min(1, Math.sqrt(sum / buf.length) * 5);
          this.zone.run(() => this.onLevel(level, track));
        }, 150);
      });
    } catch (e) {
      console.warn('[ready-check] mic meter unavailable:', e);
      this.set('mic', 'ok', 'ok', 'Working');
      this.updateReady();
      this.emit();
    }
  }

  private onLevel(level: number, track: MediaStreamTrack): void {
    this.micLevel = level;
    if (level >= ReadyCheckComponent.VOICE_LEVEL && !this.heardVoice) {
      this.heardVoice = true;
      this.set('mic', 'ok', 'ok', 'Working — we can hear you');
      this.help.mic = undefined;
      this.updateReady();
      this.emit();
      return;
    }
    if (!this.heardVoice && Date.now() - this.meterStartedAt > ReadyCheckComponent.SILENT_AFTER_MS && this.checks.mic.code !== 'silent') {
      this.set('mic', 'warn', 'silent', track.muted ? 'Your microphone is muted' : "We can't hear you yet");
      this.help.mic = 'Check the mute switch or key on your headset / laptop, speak closer, or pick another microphone below.';
      this.updateReady();
      this.emit();
    }
  }

  async startMeterByClick(): Promise<void> {
    try { await this.audioCtx?.resume(); } catch { /* ignore */ }
    this.meterNeedsClick = this.audioCtx?.state === 'suspended';
  }

  // ── Speaker test ───────────────────────────────────────────────────────────────────────────

  async playTestSound(): Promise<void> {
    if (this.testAudio) this.testAudio.pause();
    const audio = new Audio(ReadyCheckComponent.chimeUrl());
    this.testAudio = audio;
    if (this.selectedSpeakerId && typeof (audio as any).setSinkId === 'function') {
      try { await (audio as any).setSinkId(this.selectedSpeakerId); } catch { /* default output */ }
    }
    try {
      await audio.play();
      this.speakerTest = 'asked';
    } catch (e) {
      console.warn('[ready-check] test sound failed:', e);
      this.set('speaker', 'warn', 'play-failed', "Couldn't play the test sound");
      this.emit();
    }
  }

  heard(yes: boolean): void {
    this.speakerTest = 'idle';
    if (yes) {
      this.set('speaker', 'ok', 'ok', 'Working');
      this.help.speaker = undefined;
    } else {
      this.set('speaker', 'warn', 'not-heard', "You didn't hear the test sound");
      this.help.speaker = this.canPickSpeaker && this.speakers.length > 1
        ? 'Turn up the volume (and check the mute key), or pick your earphones / speaker below and play the sound again.'
        : 'Turn up the volume and check the mute key. If you use earphones, check they are connected and selected in your computer\'s sound settings, then play the sound again.';
    }
    this.updateReady();
    this.emit();
  }

  /** 1 s two-note chime as a WAV data URL (no asset to ship). */
  private static chimeCache = '';
  private static chimeUrl(): string {
    if (ReadyCheckComponent.chimeCache) return ReadyCheckComponent.chimeCache;
    const rate = 22050, len = rate;   // 1 s
    const data = new Int16Array(len);
    for (let i = 0; i < len; i++) {
      const t = i / rate;
      const f = t < 0.45 ? 660 : 880;
      const local = t < 0.45 ? t : t - 0.45;
      const env = Math.min(1, local * 40) * Math.exp(-local * 4);
      data[i] = Math.round(Math.sin(2 * Math.PI * f * t) * env * 0.5 * 32767);
    }
    const bytes = new Uint8Array(44 + data.length * 2);
    const dv = new DataView(bytes.buffer);
    const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); dv.setUint32(4, 36 + data.length * 2, true); w(8, 'WAVE');
    w(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
    dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
    w(36, 'data'); dv.setUint32(40, data.length * 2, true);
    data.forEach((v, i) => dv.setInt16(44 + i * 2, v, true));
    let bin = '';
    bytes.forEach(b => bin += String.fromCharCode(b));
    ReadyCheckComponent.chimeCache = 'data:audio/wav;base64,' + btoa(bin);
    return ReadyCheckComponent.chimeCache;
  }

  // ── Device pickers ─────────────────────────────────────────────────────────────────────────

  async refreshDevices(): Promise<void> {
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      this.mics = list.filter(d => d.kind === 'audioinput' && d.deviceId);
      this.cameras = list.filter(d => d.kind === 'videoinput' && d.deviceId);
      this.speakers = list.filter(d => d.kind === 'audiooutput' && d.deviceId);
      const v = this.stream?.getVideoTracks()[0]?.getSettings().deviceId;
      const a = this.stream?.getAudioTracks()[0]?.getSettings().deviceId;
      if (v) this.selectedCameraId = v;
      if (a) this.selectedMicId = a;
    } catch { /* ignore */ }
  }

  /** True once the person chose a mic here — the call then uses it instead of its own default. */
  micPicked = false;
  /** A newly picked mic must be heard again, so picking one also switches the mic back on. */
  pickMic(id: string): void {
    this.selectedMicId = id;
    this.micPicked = true;
    if (!this.joinMicOn) { this.joinMicOn = true; this.emitJoinPrefs(); }
    void this.requestDevices();
  }

  /** Picking a camera shows it: swaps only the camera (the mic check is kept) and switches the camera on. */
  async pickCamera(id: string): Promise<void> {
    this.selectedCameraId = id;
    if (!this.stream || this.checks.camera.state !== 'ok') { void this.requestDevices(); return; }
    if (!this.joinCamOn) { this.joinCamOn = true; this.emitJoinPrefs(); }
    await this.startPreviewCamera();
  }
  /** A different speaker must be tested again before Join. */
  pickSpeaker(id: string): void {
    this.selectedSpeakerId = id;
    this.speakerTest = 'idle';
    this.set('speaker', 'pending', 'untested', 'Play the test sound on this speaker');
    this.help.speaker = undefined;
    this.updateReady();
    this.emit();
  }

  async copyLink(): Promise<void> {
    try { await navigator.clipboard.writeText(window.location.href); this.linkCopied = true; }
    catch { window.prompt('Copy this link:', window.location.href); }
  }

  // ── State ──────────────────────────────────────────────────────────────────────────────────

  private set(key: CheckKey, state: CheckState, code: string, message: string): void {
    this.checks[key] = { key, state, code, message };
  }

  /** For a call, Join needs ALL of: camera working, microphone heard the person, speaker test answered "Yes"
   *  (operator 2026-11-27: Join must stay off until the mic and speaker are ticked). */
  private updateReady(): void {
    const ok = isReady(this.config, statesOf(Object.values(this.checks)), this.hasStream);
    if (ok !== this.ready) { this.ready = ok; this.readyChange.emit(ok); }
  }

  private emit(): void {
    this.checksChange.emit({ checks: Object.values(this.checks).filter(c => this.uses(c.key)).map(c => ({ ...c })), retries: this.retries });
  }

  /** The mic / camera buttons on the preview appear once both of those checks have passed. */
  showJoinToggles(): boolean {
    return this.config.joinToggles && this.hasStream && this.checks.camera.state === 'ok' && this.checks.mic.state === 'ok'
      && this.faceOk();   // or switching the camera off would be a way around the face check
  }

  faceOk(): boolean { return facePasses(this.config, statesOf(Object.values(this.checks))); }

  /** Does this screen's configuration run the check? */
  uses(key: CheckKey): boolean { return usesCheck(this.config, key); }

  /** Mic off = really off here too: the track is disabled (sends silence) and the level bar drops to 0. */
  toggleJoinMic(): void {
    this.joinMicOn = !this.joinMicOn;
    this.stream?.getAudioTracks().forEach(t => t.enabled = this.joinMicOn);
    if (!this.joinMicOn) this.micLevel = 0;
    this.emitJoinPrefs();
  }

  /** Camera off = the camera is stopped (its light goes off); on = it is opened again for the preview. */
  async toggleJoinCam(): Promise<void> {
    this.joinCamOn = !this.joinCamOn;
    this.emitJoinPrefs();
    if (this.joinCamOn) await this.startPreviewCamera();
    else { this.stopPreviewCamera(); this.emit(); }   // emit: an old lighting warning no longer applies
  }

  private emitJoinPrefs(): void {
    this.joinPrefsChange.emit({ mic: this.joinMicOn, cam: this.joinCamOn });
  }

  private cameraConstraint(): MediaTrackConstraints | boolean {
    return this.selectedCameraId ? { deviceId: { exact: this.selectedCameraId } } : true;
  }

  private stopPreviewCamera(): void {
    this.stopPictureChecks();
    this.stream?.getVideoTracks().forEach(t => { t.stop(); this.stream!.removeTrack(t); });
    const el = this.previewEl?.nativeElement;
    if (el) el.srcObject = null;
  }

  /** Open (or switch) the preview camera without touching the mic. */
  private async startPreviewCamera(): Promise<void> {
    if (!this.stream) return;
    this.stopPreviewCamera();
    try {
      const cam = await navigator.mediaDevices.getUserMedia({ video: this.cameraConstraint() });
      const track = cam.getVideoTracks()[0];
      if (this.destroyed || !this.stream || !this.joinCamOn) { cam.getTracks().forEach(t => t.stop()); return; }
      this.stream.addTrack(track);
      this.help.camera = undefined;
      setTimeout(() => this.attachPreview());
      await this.refreshDevices();
    } catch (err: any) {
      console.warn('[ready-check] camera restart failed:', err?.name, err?.message);
      this.joinCamOn = false;
      this.emitJoinPrefs();
      this.help.camera = "Couldn't start this camera. Pick another one, or join with the camera off.";
    }
  }

  /** The checks that must be ticked before going on (for a call: camera, mic, speaker). */
  required(): ('camera' | 'mic' | 'speaker')[] { return requiredKeys(this.config); }

  /** The camera step also needs a face in the picture. */
  stepDone(k: 'camera' | 'mic' | 'speaker'): boolean {
    return this.checks[k].state === 'ok' && (k !== 'camera' || this.faceOk());
  }

  requiredDone(): number {
    return this.required().filter(k => this.stepDone(k)).length;
  }

  icon(state: CheckState): string {
    return state === 'ok' ? 'check_circle' : state === 'warn' ? 'error' : state === 'fail' ? 'cancel' : 'hourglass_empty';
  }
}
