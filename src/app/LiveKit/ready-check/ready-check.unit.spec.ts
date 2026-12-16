// ready-check.unit.spec.ts — rules of the common Ready check (plan 2026-12-16-ready-check-common-component).
//
// WHY UNIT: these rules decide who may join and who is warned, and their edge cases (a dark room, a 0.4 Mbps line,
// a camera that is optional) can't be produced reliably in a browser test. CALL is the
// call page's rule: camera + mic + speaker all ticked, a face in the picture, the stream open, a working browser.

import { CALL, DEVICE_TEST, MIC_ONLY, ReadyCheckConfig, isReady, missingHint, usesCheck } from './ready-check.config';
import { SteadyLighting, lightingOf } from './lighting';
import { SteadyFace, isWholeFace } from './face-finder';
import { SPEED_TEXT, formatMbps, mbps, speedLevel, speedText } from './net-speed';
import { problemMessage } from './device-help';

const W = 64, H = 48;
/** Frame from a brightness function; person = the middle 40% below the top quarter. */
function frame(brightness: (person: boolean, x: number, y: number) => number): number[] {
  const px: number[] = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = brightness(x >= W * 0.3 && x < W * 0.7 && y >= H * 0.25, x, y);
    px.push(v, v, v, 255);
  }
  return px;
}
const light = (b: (person: boolean, x: number, y: number) => number) => lightingOf(frame(b), W, H);

describe('ready check rules', () => {
  const ok = { browser: 'ok', camera: 'ok', mic: 'ok', speaker: 'ok', face: 'ok' } as const;

  it('RCC-01 a call needs camera, mic AND speaker, an open stream and a working browser', () => {
    expect(isReady(CALL, ok, true)).toBeTrue();
    expect(isReady(CALL, { ...ok, camera: 'fail' }, true)).toBeFalse();
    expect(isReady(CALL, { ...ok, mic: 'pending' }, true)).toBeFalse();
    expect(isReady(CALL, { ...ok, speaker: 'warn' }, true)).toBeFalse();
    expect(isReady(CALL, { ...ok, browser: 'fail' }, true)).toBeFalse();
    expect(isReady(CALL, ok, false)).toBeFalse();
  });

  it('RCC-02 bad lighting, slow internet and a weak computer never block', () => {
    expect(isReady(CALL, { ...ok, light: 'warn', network: 'warn', computer: 'warn' }, true)).toBeTrue();
  });

  it('RCC-03 mic only: the camera and speaker are not used and not waited for', () => {
    expect(isReady(MIC_ONLY, { browser: 'ok', mic: 'ok' }, true)).toBeTrue();
    expect(['camera', 'speaker', 'light', 'network', 'computer'].some(k => usesCheck(MIC_ONLY, k as any))).toBeFalse();
  });

  it('RCC-04 an optional camera that failed does not block', () => {
    const optional: ReadyCheckConfig = { ...CALL, camera: 'optional' };
    expect(isReady(optional, { ...ok, camera: 'warn' }, true)).toBeTrue();
    expect(missingHint(optional, { ...ok, camera: 'warn', mic: 'pending' })).not.toContain('camera');
  });

  it('RCC-05 the hint names only what is missing, with the call wording only for a call', () => {
    expect(missingHint(CALL, { camera: 'fail', mic: 'pending', speaker: 'pending' }))
      .toBe('To join: fix the camera, say something so we can hear you, play the test sound and answer "Yes".');
    expect(missingHint(CALL, ok)).toBe('Getting ready…');
    expect(missingHint(DEVICE_TEST, { ...ok, mic: 'warn' })).toBe('To continue: say something so we can hear you.');
    expect(problemMessage('camera', 'missing', false)).not.toContain('join this call');
  });
});

describe('face', () => {
  const ok = { browser: 'ok', camera: 'ok', mic: 'ok', speaker: 'ok' } as const;
  it('RCC-14 a call waits until a face is seen; a detector that cannot run blocks nobody', () => {
    expect(isReady(CALL, { ...ok, face: 'pending' }, true)).toBeFalse();
    expect(isReady(CALL, { ...ok, face: 'fail' }, true)).toBeFalse();
    expect(isReady(CALL, { ...ok, face: 'ok' }, true)).toBeTrue();
    expect(isReady(CALL, { ...ok, face: 'warn' }, true)).toBeTrue();
    expect(missingHint(CALL, { ...ok, face: 'fail' })).toBe('To join: look at the camera so we can see your face.');
  });
  it('RCC-15 no face needed when the camera is optional or not used', () => {
    expect(isReady({ ...CALL, camera: 'optional' }, { ...ok, face: 'fail' }, true)).toBeTrue();
    expect(isReady(MIC_ONLY, { browser: 'ok', mic: 'ok' }, true)).toBeTrue();
  });
  it('RCC-16 seen after 2 hits; a glance away (under 5 misses) does not undo it', () => {
    const s = new SteadyFace();
    expect([true, true, false, false, false, false, true].map(f => s.add(f))).toEqual([null, true, null, null, null, null, null]);
    expect([false, false, false, false, false].map(f => s.add(f))).toEqual([null, null, null, null, false]);
  });
  it('RCC-18 a shirt with the head out of the picture is not a face (real webcam readings)', () => {
    const shirt = { score: 0.69, box: { x: 0.42, y: 0, w: 0.36, h: 0.49 }, points: [{ x: 0.49, y: 0.07 }, { x: 0.62, y: 0.03 }, { x: 0.56, y: 0.19 }, { x: 0.59, y: 0.26 }] };
    expect(isWholeFace(shirt)).toBeFalse();
    expect(isWholeFace({ ...shirt, score: 0.95 })).toBeFalse();                                        // cut off at the top
    const face = { score: 0.93, box: { x: 0.35, y: 0.2, w: 0.3, h: 0.4 }, points: [{ x: 0.43, y: 0.32 }, { x: 0.56, y: 0.32 }, { x: 0.5, y: 0.41 }, { x: 0.5, y: 0.49 }] };
    expect(isWholeFace(face)).toBeTrue();
    expect(isWholeFace({ ...face, score: 0.69 })).toBeFalse();
    expect(isWholeFace({ ...face, points: [...face.points].reverse() })).toBeFalse();                  // mouth above the eyes
  });
  it('RCC-17 lighting is judged on the face that was found, also off-centre', () => {
    const at = { x: 0.6, y: 0.2, w: 0.2, h: 0.4 };
    const inFace = (x: number, y: number) => x >= W * 0.6 && x < W * 0.8 && y >= H * 0.2 && y < H * 0.6;
    const px = frame((_p, x, y) => inFace(x, y) ? 35 : 210);
    expect(lightingOf(px, W, H)).toBe('good');          // without the face position it is missed
    expect(lightingOf(px, W, H, at)).toBe('backlit');
  });
});

describe('lighting', () => {
  it('RCC-06 ordinary light is good', () => expect(light(p => p ? 130 : 110)).toBe('good'));
  it('RCC-07 darker skin and clothes in ordinary light stay good, also in front of a white wall', () => {
    expect(light(p => p ? 65 : 120)).toBe('good');
    expect(light(p => p ? 70 : 205)).toBe('good');
    // black shirt below the face, white wall behind
    expect(light((p, _x, y) => !p ? 205 : y < H * 0.6 ? 70 : 25)).toBe('good');
  });
  it('RCC-08 a dark room, a covered lens, a window behind, and a washed-out picture are told apart', () => {
    expect(light((p, x) => (p ? 35 : 20) + x % 20)).toBe('dark');
    expect(light(() => 4)).toBe('covered');
    expect(light(p => p ? 35 : 225)).toBe('backlit');
    // a silhouette with bright background around the head (first version called this good)
    expect(light((_p, x, y) => Math.hypot(x - 32, y - 20) < 9.6 || (y > 28 && x > 18 && x < 46) ? 38 : 225)).toBe('backlit');
    expect(light(() => 253)).toBe('too-bright');
  });
  it('RCC-09 a result shows only after 3 equal readings, and once', () => {
    const s = new SteadyLighting(3);
    expect(['dark', 'good', 'dark', 'dark'].map(r => s.add(r as any))).toEqual([null, null, null, null]);
    expect(s.add('dark')).toBe('dark');
    expect(s.add('dark')).toBeNull();
  });
});

describe('internet speed', () => {
  it('RCC-10 limits: 3 down / 2 up good, 1 each okay, under 1 slow, under 0.5 very slow', () => {
    expect(speedLevel({ down: 3, up: 2 })).toBe('good');
    expect(speedLevel({ down: 30, up: 1.5 })).toBe('okay');
    expect(speedLevel({ down: 1, up: 1 })).toBe('okay');
    expect(speedLevel({ down: 30, up: 0.9 })).toBe('slow');
    expect(speedLevel({ down: 0.4, up: 5 })).toBe('very-slow');
  });
  it('RCC-11 no upload test: judged on download and says so; nothing measured: no verdict', () => {
    expect(speedLevel({ down: 20, up: null })).toBe('good');
    expect(speedText({ down: 20, up: null })).toBe('20 Mbps down, upload not tested');
    expect(speedLevel({ down: null, up: null })).toBeNull();
  });
  it('RCC-12 the round trip is not counted as transfer time, and big numbers are capped', () => {
    expect(mbps(400_000, 1000)).toBeCloseTo(3.2, 5);
    expect(mbps(400_000, 1000, 200)).toBeCloseTo(4, 5);
    expect([formatMbps(0.42), formatMbps(24.3), formatMbps(320)]).toEqual(['0.4', '24', '50+']);
  });
  it('RCC-13 slow-internet messages never suggest turning the camera off (operator)', () => {
    Object.values(SPEED_TEXT).forEach(t => expect(`${t.message} ${t.help ?? ''}`.toLowerCase()).not.toContain('camera'));
  });
});
