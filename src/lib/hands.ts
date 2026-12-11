"use client";

import type { HandLandmarker, HandLandmarkerResult } from "@mediapipe/tasks-vision";

const WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm";
const MODEL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

let loading: Promise<HandLandmarker> | null = null;

// MediaPipe needs strictly increasing timestamps across *all* calls on the shared landmarker.
let lastTs = 0;
export function nextTimestamp(minStepMs = 1) {
  lastTs = Math.max(performance.now(), lastTs + minStepMs);
  return lastTs;
}

export function loadHandLandmarker() {
  loading ??= (async () => {
    const { FilesetResolver, HandLandmarker } = await import("@mediapipe/tasks-vision");
    const fileset = await FilesetResolver.forVisionTasks(WASM);
    const make = (delegate: "GPU" | "CPU") =>
      HandLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL, delegate },
        runningMode: "VIDEO",
        numHands: 2,
      });
    // Some phones (older iOS Safari) can't create a GPU context: fall back to CPU.
    return make("GPU").catch(() => make("CPU"));
  })();
  loading.catch(() => (loading = null)); // allow a retry after a network failure
  return loading;
}

/** Number of frames every sign is resampled to before storage / comparison. */
export const SEQ_LEN = 16;
const PER_HAND = 21 * 2 + 2; // 21 landmarks (x,y) relative to wrist + wrist position in frame
export const FEATURE_LEN = PER_HAND * 2;

export type Frame = number[]; // FEATURE_LEN
export type Sequence = Frame[];

/**
 * Turns one detection result into a position- and scale-normalised feature vector.
 * Slot 0 = the hand on the image's left, slot 1 = the hand on the image's right.
 */
export function toFrame(res: HandLandmarkerResult): Frame | null {
  if (!res.landmarks?.length) return null;
  const hands = [...res.landmarks].sort((a, b) => a[0].x - b[0].x);
  const out = new Array(FEATURE_LEN).fill(0);
  // A single hand always goes in slot 0 (it used to depend on which half of the frame it was in,
  // which made one-handed signs flip between slots mid-sign). Two hands: sorted left to right.
  const slots = [0, 1];
  hands.slice(0, 2).forEach((lm, i) => {
    const base = slots[i] * PER_HAND;
    const w = lm[0];
    const scale = Math.hypot(lm[9].x - w.x, lm[9].y - w.y) || 1;
    lm.forEach((p, j) => {
      out[base + j * 2] = (p.x - w.x) / scale;
      out[base + j * 2 + 1] = (p.y - w.y) / scale;
    });
    out[base + 42] = w.x * 4; // weight absolute location so "where" the sign is matters
    out[base + 43] = w.y * 4;
  });
  return out;
}

export function resample(seq: Sequence, n = SEQ_LEN): Sequence {
  if (seq.length === 0) return [];
  return Array.from({ length: n }, (_, i) => {
    const t = (i * (seq.length - 1)) / Math.max(n - 1, 1);
    const lo = Math.floor(t);
    const hi = Math.min(lo + 1, seq.length - 1);
    const f = t - lo;
    return seq[lo].map((v, k) => +(v * (1 - f) + seq[hi][k] * f).toFixed(3));
  });
}

/** Mirror a sequence (left-handed signer ↔ right-handed signer). */
function mirror(seq: Sequence): Sequence {
  return seq.map((fr) => {
    const out = new Array(FEATURE_LEN).fill(0);
    for (let h = 0; h < 2; h++) {
      const src = h * PER_HAND;
      const dst = (1 - h) * PER_HAND;
      for (let j = 0; j < 21; j++) {
        out[dst + j * 2] = -fr[src + j * 2];
        out[dst + j * 2 + 1] = fr[src + j * 2 + 1];
      }
      out[dst + 42] = fr[src + 42] === 0 && fr[src + 43] === 0 ? 0 : 4 - fr[src + 42];
      out[dst + 43] = fr[src + 43];
    }
    return out;
  });
}

function frameDist(a: Frame, b: Frame) {
  let d = 0;
  for (let k = 0; k < FEATURE_LEN; k++) d += (a[k] - b[k]) ** 2;
  return Math.sqrt(d);
}

const isEmpty = (fr: Frame, slot: number) => {
  for (let k = slot * PER_HAND; k < (slot + 1) * PER_HAND; k++) if (fr[k] !== 0) return false;
  return true;
};

/** Canonical form: a lone hand always sits in slot 0 (also fixes recordings made before that rule). */
function canon(seq: Sequence): Sequence {
  return seq.map((fr) => (isEmpty(fr, 0) && !isEmpty(fr, 1) ? [...fr.slice(PER_HAND), ...fr.slice(0, PER_HAND)] : fr));
}

/** Dynamic time warping with a small band: tolerates signing a bit faster or slower. */
function dist(a: Sequence, b: Sequence, band = 3) {
  const n = a.length;
  const m = b.length;
  const D: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(Infinity));
  D[0][0] = 0;
  for (let i = 1; i <= n; i++) {
    for (let j = Math.max(1, i - band); j <= Math.min(m, i + band); j++) {
      D[i][j] = frameDist(a[i - 1], b[j - 1]) + Math.min(D[i - 1][j], D[i][j - 1], D[i - 1][j - 1]);
    }
  }
  return D[n][m] / n;
}

export type Template<T> = { item: T; seq: Sequence };

/** Nearest-neighbour match against recorded signs (also tries the mirrored signer). */
export function classify<T>(seq: Sequence, templates: Template<T>[], k = 3) {
  const q = canon(resample(seq));
  const qm = canon(mirror(q));
  return templates
    .filter((t) => t.seq?.length === SEQ_LEN)
    .map((t) => {
      const ts = canon(t.seq);
      return { item: t.item, distance: Math.min(dist(q, ts), dist(qm, ts)) };
    })
    .sort((a, b) => a.distance - b.distance)
    .slice(0, k);
}

/** Motion between two frames, used to detect pauses between signs. */
export function motion(a: Frame, b: Frame) {
  let d = 0;
  for (let k = 0; k < FEATURE_LEN; k++) d += Math.abs(a[k] - b[k]);
  return d / FEATURE_LEN;
}

const CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
];

export function drawHands(ctx: CanvasRenderingContext2D, res: HandLandmarkerResult, color = "#7dd3fc") {
  const { width, height } = ctx.canvas;
  ctx.clearRect(0, 0, width, height);
  ctx.lineWidth = 3;
  ctx.strokeStyle = color;
  ctx.fillStyle = "#fff";
  for (const lm of res.landmarks ?? []) {
    for (const [a, b] of CONNECTIONS) {
      ctx.beginPath();
      ctx.moveTo(lm[a].x * width, lm[a].y * height);
      ctx.lineTo(lm[b].x * width, lm[b].y * height);
      ctx.stroke();
    }
    for (const p of lm) {
      ctx.beginPath();
      ctx.arc(p.x * width, p.y * height, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
