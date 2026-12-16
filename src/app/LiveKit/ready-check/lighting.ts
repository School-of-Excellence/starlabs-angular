// Is the person well lit? Judged from one small preview frame (plan 2026-12-16-ready-check-common-component).
// Pure: takes RGBA pixels, returns a code. Given where the face is, it judges the face itself; without that, the
// spot where a face usually sits. Limits are deliberately loose: a warning people learn to ignore is worse than a
// missed dim room. In particular
// a darker skin tone, dark clothes or a white wall in ordinary light must stay "good".

export type Lighting = 'good' | 'covered' | 'dark' | 'backlit' | 'too-bright';

/** Brightness is 0 (black) … 255 (white). Tune on real webcams. */
export const LIGHT_LIMITS = {
  coveredMean: 14, coveredSpread: 8,   // nearly black and flat: shutter closed or lens covered
  darkMean: 45, darkFace: 38,
  backlitFace: 55, backlitEdge: 160,   // the face is a silhouette while the surroundings are bright
  brightMean: 222, washedShare: 0.45,  // share of pixels at (almost) full white
};

export function lightingOf(rgba: ArrayLike<number>, width: number, height: number,
                           at: { x: number; y: number; w: number; h: number } | null = null): Lighting {
  // Inner part of the face box: leaves out hair and background at its corners.
  const fx0 = width * (at ? at.x + at.w * 0.2 : 0.38), fx1 = width * (at ? at.x + at.w * 0.8 : 0.62);
  const fy0 = height * (at ? at.y + at.h * 0.2 : 0.2), fy1 = height * (at ? at.y + at.h * 0.85 : 0.6);
  let sum = 0, sumSq = 0, edge = 0, edgeN = 0, washed = 0;
  const face: number[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const l = 0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2];
      sum += l; sumSq += l * l;
      if (l > 250) washed++;
      // The face, and the left and right strips beside the person.
      if (x >= fx0 && x < fx1 && y >= fy0 && y < fy1) face.push(l);
      else if (x < width * 0.2 || x >= width * 0.8) { edge += l; edgeN++; }
    }
  }
  // Middle value, not average: bright background showing around the head must not hide a dark face. The face only,
  // not the body: a black shirt in front of a white wall is not backlight.
  const n = width * height;
  const mean = sum / n;
  const faceLight = face.length ? face.sort((a, b) => a - b)[face.length >> 1] : mean;   // face smaller than a pixel
  const spread = Math.sqrt(Math.max(0, sumSq / n - mean * mean));
  const L = LIGHT_LIMITS;
  if (mean < L.coveredMean && spread < L.coveredSpread) return 'covered';
  if (faceLight < L.backlitFace && edge / edgeN > L.backlitEdge) return 'backlit';
  if (mean < L.darkMean || (at && faceLight < L.darkFace)) return 'dark';
  if (mean > L.brightMean || washed / n > L.washedShare) return 'too-bright';
  return 'good';
}

export const LIGHT_TEXT: Record<Lighting, { message: string; help?: string }> = {
  good:         { message: 'Good lighting' },
  covered:      { message: 'Your camera looks covered', help: 'Open the camera shutter or wipe the lens. If the room is dark, turn on a light.' },
  dark:         { message: "It's too dark to see you clearly", help: 'Turn on a light in front of you, or face a window.' },
  backlit:      { message: 'The light is behind you', help: 'Turn so the window or lamp is in front of you, or close the curtain.' },
  'too-bright': { message: 'The picture is too bright', help: 'Move away from direct light, or dim the lamp.' },
};

/** Reports a result only once it has been the same `needed` times in a row, so the message doesn't flicker. */
export class SteadyLighting {
  private last: Lighting | null = null;
  private count = 0;
  private shown: Lighting | null = null;
  constructor(private needed = 3) {}

  /** The new result when it just became steady and differs from the one already shown; otherwise null. */
  add(reading: Lighting): Lighting | null {
    this.count = reading === this.last ? this.count + 1 : 1;
    this.last = reading;
    if (this.count < this.needed || reading === this.shown) return null;
    this.shown = reading;
    return reading;
  }
}
