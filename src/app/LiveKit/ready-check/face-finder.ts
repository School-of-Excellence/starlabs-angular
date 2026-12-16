// Finds the person's face in the preview (plan 2026-12-16-ready-check-common-component; operator: a face must be
// seen before Join). Google's MediaPipe detector, run in the browser with the engine files the app already ships for
// background blur plus a 230 KB model. Frames are never stored or sent.

import type { FaceDetector } from '@mediapipe/tasks-vision';

/** Face position as shares (0…1) of the picture. */
export interface FaceBox { x: number; y: number; w: number; h: number }

/** What the detector reports, as shares of the picture. Points: right eye, left eye, nose, mouth, … */
export interface FaceCandidate { score: number; box: FaceBox; points: { x: number; y: number }[] }

// A striped shirt with the head out of the picture scored up to 0.69 on a real webcam, always as a "face" cut off by
// the top edge (2026-12-16). So: a clear score, the whole face inside the picture, and eyes above the mouth.
export const FACE_LIMITS = { score: 0.8, edge: 0.01 };

export function isWholeFace(c: FaceCandidate): boolean {
  const { box: b, points: [eyeA, eyeB, , mouth] } = c, e = FACE_LIMITS.edge;
  if (c.score < FACE_LIMITS.score) return false;
  if (b.x < e || b.y < e || b.x + b.w > 1 - e || b.y + b.h > 1 - e) return false;
  return !!eyeA && !!eyeB && !!mouth && eyeA.y < mouth.y && eyeB.y < mouth.y;
}

export class FaceFinder {
  private static readonly ENGINE = '/assets/mediapipe/wasm';
  private static readonly MODEL = '/assets/mediapipe/blaze_face_short_range.tflite';

  private constructor(private detector: FaceDetector) {}

  /** Null when it can't run here (files blocked, old browser) or isn't ready in time. Never throws. */
  static async load(timeoutMs: number): Promise<FaceFinder | null> {
    let late = false;
    const loading = (async () => {
      const { FaceDetector, FilesetResolver } = await import('@mediapipe/tasks-vision');
      const detector = await FaceDetector.createFromOptions(await FilesetResolver.forVisionTasks(FaceFinder.ENGINE), {
        baseOptions: { modelAssetPath: FaceFinder.MODEL, delegate: 'CPU' },   // CPU: one small picture a second, and no fight over the GPU
        runningMode: 'IMAGE',
        minDetectionConfidence: FACE_LIMITS.score,
      });
      if (late) { detector.close(); return null; }
      return new FaceFinder(detector);
    })().catch(e => { console.warn('[ready-check] face detection unavailable:', e?.message || e); return null; });
    const timeout = new Promise<null>(resolve => setTimeout(() => { late = true; resolve(null); }, timeoutMs));
    return Promise.race([loading, timeout]);
  }

  /** The largest whole face in the picture, or null. */
  find(video: HTMLVideoElement): FaceBox | null {
    const W = video.videoWidth, H = video.videoHeight;
    if (!W || !H) return null;
    const faces = this.detector.detect(video).detections.filter(d => !!d.boundingBox).map(d => ({
      score: d.categories[0]?.score ?? 0,
      box: { x: d.boundingBox!.originX / W, y: d.boundingBox!.originY / H, w: d.boundingBox!.width / W, h: d.boundingBox!.height / H },
      points: d.keypoints ?? [],
    })).filter(isWholeFace);
    return faces.sort((p, q) => q.box.w * q.box.h - p.box.w * p.box.h)[0]?.box ?? null;
  }

  close(): void {
    try { this.detector.close(); } catch { /* already closed */ }
  }
}

/** Seen twice in a row = there; gone only after 5 misses in a row, so a glance away doesn't switch Join off. */
export class SteadyFace {
  private hits = 0;
  private misses = 0;
  private shown: boolean | null = null;
  constructor(private needHits = 2, private needMisses = 5) {}

  /** true / false when the answer just changed; otherwise null. */
  add(found: boolean): boolean | null {
    if (found) { this.hits++; this.misses = 0; } else { this.misses++; this.hits = 0; }
    const now = this.hits >= this.needHits ? true : this.misses >= this.needMisses ? false : null;
    if (now === null || now === this.shown) return null;
    this.shown = now;
    return now;
  }
}

export const FACE_TEXT = {
  looking:     { message: 'Looking for your face…' },
  seen:        { message: 'We can see your face' },
  missing:     { message: "We can't see your face", help: 'Tilt the screen or move back until your whole face is in the picture. Also check the light.' },
  unavailable: { message: "Couldn't check for your face" },
};
