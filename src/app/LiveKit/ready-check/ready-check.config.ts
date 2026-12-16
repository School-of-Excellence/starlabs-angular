import type { CheckItem, CheckKey, CheckState } from './precheck-recorder';

// Settings, rules and result of the common Ready check (plan 2026-12-16-ready-check-common-component).
// Pure: no Angular, no browser calls. `CALL` is the default and is the call page's rule set.

/** required = must pass before going on; optional = checked, a problem only warns; off = never asked for. */
export type Need = 'required' | 'optional' | 'off';

export interface ReadyCheckConfig {
  camera: Need;
  mic: Need;
  speaker: Need;
  /** Browser, internet speed and computer tiles. A browser that can't work is always shown. */
  system: boolean;
  /** "Join with mic / camera off" buttons on the preview. */
  joinToggles: boolean;
  /** Warn when the picture is dark, backlit, too bright or covered. Needs the camera. */
  lighting: boolean;
  /** A face must be seen before going on (only when the camera is required). Needs the camera. */
  face: boolean;
  /** Only changes the wording. */
  purpose: 'call' | 'recording' | 'test';
}

/** Video call: camera, mic and speaker all needed (operator 2026-11-27), and a face in the picture (2026-12-16). */
export const CALL: ReadyCheckConfig = {
  camera: 'required', mic: 'required', speaker: 'required',
  system: true, joinToggles: true, lighting: true, face: true, purpose: 'call',
};
/** Voice notes and other audio recording. Never asks for the camera. */
export const MIC_ONLY: ReadyCheckConfig = {
  camera: 'off', mic: 'required', speaker: 'off',
  system: false, joinToggles: false, lighting: false, face: false, purpose: 'recording',
};
/** "Test my camera and mic", with nothing to join afterwards. */
export const DEVICE_TEST: ReadyCheckConfig = {
  camera: 'required', mic: 'required', speaker: 'required',
  system: true, joinToggles: false, lighting: true, face: true, purpose: 'test',
};

/** What the person chose. The devices are already free when this is returned. */
export interface ReadyCheckResult {
  /** `id` is '' unless the person picked a mic themselves (the caller's own default applies). */
  mic: { on: boolean; id: string };
  camera: { on: boolean; id: string };
  speakerId: string;
}

const DEVICES = ['camera', 'mic', 'speaker'] as const;
type States = Partial<Record<CheckKey, CheckState>>;

export function statesOf(checks: CheckItem[]): States {
  return Object.fromEntries(checks.map(c => [c.key, c.state])) as States;
}

export function requiredKeys(config: ReadyCheckConfig): ('camera' | 'mic' | 'speaker')[] {
  return DEVICES.filter(k => config[k] === 'required');
}

/** Checks this configuration runs; the others are neither shown nor reported. */
export function usesCheck(config: ReadyCheckConfig, key: CheckKey): boolean {
  switch (key) {
    case 'camera': case 'mic': case 'speaker': return config[key] !== 'off';
    case 'light': return config.lighting && config.camera !== 'off';
    case 'face': return config.face && config.camera !== 'off';
    case 'network': case 'computer': return config.system;
    case 'browser': return true;
  }
}

/** Nobody is in the picture → not ready. "warn" = the detector couldn't run here: that never blocks. */
export function facePasses(config: ReadyCheckConfig, states: States): boolean {
  return !config.face || config.camera !== 'required' || states.face === 'ok' || states.face === 'warn';
}

/** Every required device ticked, its camera / mic actually open, and a browser that can do it. */
export function isReady(config: ReadyCheckConfig, states: States, hasStream: boolean): boolean {
  const needsMedia = config.camera === 'required' || config.mic === 'required';
  return states.browser !== 'fail'
    && (!needsMedia || hasStream)
    && requiredKeys(config).every(k => states[k] === 'ok')
    && facePasses(config, states);
}

const FIX: Record<'camera' | 'mic' | 'speaker', string> = {
  camera: 'fix the camera',
  mic: 'say something so we can hear you',
  speaker: 'play the test sound and answer "Yes"',
};

/** Under the disabled button: exactly which ticks are still missing. */
export function missingHint(config: ReadyCheckConfig, states: States): string {
  const missing = requiredKeys(config).filter(k => states[k] !== 'ok').map(k => FIX[k]);
  if (states.camera === 'ok' && !facePasses(config, states)) missing.unshift('look at the camera so we can see your face');
  if (!missing.length) return 'Getting ready…';
  return `${config.purpose === 'call' ? 'To join' : 'To continue'}: ${missing.join(', ')}.`;
}
