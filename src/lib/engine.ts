// SignBridge recognition engine: pure TypeScript, no DOM, no MediaPipe.
//
// Any landmark source (phone/webcam MediaPipe, a glasses camera, WebXR hand tracking) produces
// RawFrames. The engine turns them into signer-invariant features (body-relative location,
// joint angles, palm orientation, speed-normalised movement) and matches them against a
// variant-aware model built from community recordings:
//
//   • takes of the same meaning that look alike are merged into one *variant*, and the spread
//     between them (different bodies, heights, exact placement) becomes that variant's tolerance;
//   • takes of the same meaning that look clearly different (e.g. two approved regional forms)
//     become separate variants, so the model learns there is more than one way to sign it;
//   • tolerances never grow past the distance to a *different* meaning (margin-aware), so
//     learning variation does not swallow neighbouring signs.

// ───────────────────────── Types ─────────────────────────

/** One captured frame. h: up to 2 hands × 21 landmarks × (x, y, z), image-normalised (0..1).
 *  b: [leftShoulderX, leftShoulderY, rightShoulderX, rightShoulderY, noseX, noseY] or null.
 *  ar: image width / height. */
export type RawFrame = { h: number[][]; b: number[] | null; ar: number };
export type Sequence = number[][];
export type Mode = "full" | "legacy";
export type Features = { full: Sequence | null; legacy: Sequence };
/** Camera angle of a take: facing the camera, or turned 90° (profile) so handshape depth and the hand's
 *  distance from the body are visible. */
export type View = "front" | "side";

export const SEQ_LEN = 16;
export const FEATURE_VERSION = 2;
const PER_HAND = 29; // present 1 · angles 19 · palm normal 3 · finger direction 2 · location 2 · velocity 2
export const FEATURE_LEN = PER_HAND * 2;
const O = { present: 0, angles: 1, normal: 20, dir: 23, loc: 25, vel: 27 } as const;

// ───────────────────────── Small vector helpers ─────────────────────────

type V3 = [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const angle = (a: V3, b: V3) => {
  const l = len(a) * len(b);
  return l < 1e-9 ? 0 : Math.acos(Math.max(-1, Math.min(1, dot(a, b) / l)));
};
const median = (xs: number[]) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// ───────────────────────── Body geometry ─────────────────────────

/** Shoulder width ÷ nose-to-shoulder-line height for a signer facing the camera (measured: 1.76–2.25). */
export const BODY_RATIO = 1.95;

/** How square-on the signer is: ~1 facing the camera, ~0 turned 90°. Shoulders shrink with the turn, the
 *  neck height doesn't. */
export function facing(b: number[], ar: number) {
  const sw = Math.hypot((b[0] - b[2]) * ar, b[1] - b[3]);
  const neck = Math.abs(b[5] - (b[1] + b[3]) / 2);
  return neck > 1e-3 ? sw / (BODY_RATIO * neck) : 1;
}

/** Body scale that survives turning: shoulder width, or the neck-height estimate of it when turned. */
function bodyScale(b: number[], ar: number) {
  const sw = Math.hypot((b[0] - b[2]) * ar, b[1] - b[3]);
  const neck = Math.abs(b[5] - (b[1] + b[3]) / 2);
  return Math.max(sw, 0.9 * BODY_RATIO * neck);
}

export function estimateView(raw: RawFrame[]): View | "angled" | null {
  const f = raw.filter((x) => x.b).map((x) => facing(x.b!, x.ar || 1));
  if (!f.length) return null;
  const m = median(f);
  return m > 0.75 ? "front" : m < 0.5 ? "side" : "angled";
}

// ───────────────────────── Raw frame utilities ─────────────────────────

/** Nearest-frame resampling of raw frames (hand counts can differ between frames). */
export function resampleRaw(raw: RawFrame[], n: number): RawFrame[] {
  if (!raw.length) return [];
  return Array.from({ length: n }, (_, i) => raw[Math.round((i * (raw.length - 1)) / Math.max(n - 1, 1))]);
}

/** Rounded, ≤ 32-frame copy for storage. */
export function compactRaw(raw: RawFrame[], max = 32): RawFrame[] {
  const r = raw.length > max ? resampleRaw(raw, max) : raw;
  const q = (v: number) => Math.round(v * 1e4) / 1e4;
  return r.map((f) => ({ h: f.h.map((h) => h.map(q)), b: f.b ? f.b.map(q) : null, ar: q(f.ar) }));
}

/** Converts the v1 stored format (16 × 88: per hand 21 wrist-relative x,y / palm size + wrist × 4) back to
 *  approximate raw frames, so recordings made before v2 keep working (compared in "legacy" mode). */
export function legacyToRaw(seq: number[][]): RawFrame[] {
  return seq.map((fr) => {
    const h: number[][] = [];
    for (let s = 0; s < 2; s++) {
      const base = s * 44;
      let any = false;
      for (let k = base; k < base + 44; k++) if (fr[k]) { any = true; break; }
      if (!any) continue;
      const wx = fr[base + 42] / 4;
      const wy = fr[base + 43] / 4;
      const pts: number[] = [];
      for (let j = 0; j < 21; j++) pts.push(wx + fr[base + j * 2] * 0.08, wy + fr[base + j * 2 + 1] * 0.08, 0);
      h.push(pts);
    }
    return { h, b: null, ar: 1 };
  });
}

/** Mean movement of wrist + fingertips between frames, in palm lengths (used to find pauses). */
export function rawMotion(a: RawFrame, b: RawFrame): number {
  if (a.h.length !== b.h.length || !a.h.length) return 1;
  const order = (f: RawFrame) => [...f.h].sort((x, y) => x[0] - y[0]);
  const ha = order(a);
  const hb = order(b);
  let total = 0;
  for (let i = 0; i < ha.length; i++) {
    const p = ha[i];
    const q = hb[i];
    const palm = Math.hypot((p[27] - p[0]) * a.ar, p[28] - p[1]) || 0.05;
    let d = 0;
    for (const j of [0, 4, 8, 12, 16, 20]) d += Math.hypot((p[j * 3] - q[j * 3]) * a.ar, p[j * 3 + 1] - q[j * 3 + 1]);
    total += d / 6 / palm;
  }
  return total / ha.length;
}

// ───────────────────────── Features ─────────────────────────

const CHAINS = [
  [0, 1, 2, 3, 4],
  [0, 5, 6, 7, 8],
  [0, 9, 10, 11, 12],
  [0, 13, 14, 15, 16],
  [0, 17, 18, 19, 20],
];
const FINGER_DIRS: [number, number][] = [[2, 4], [5, 8], [9, 12], [13, 16], [17, 20]];

/** Splits hands into two tracks that follow the same physical hand across frames. */
function trackHands(frames: RawFrame[]): [(number[] | null)[], (number[] | null)[]] {
  const A: (number[] | null)[] = [];
  const B: (number[] | null)[] = [];
  let la: number[] | null = null;
  let lb: number[] | null = null;
  const d = (last: number[] | null, h: number[]) => (last ? Math.hypot(last[0] - h[0], last[1] - h[1]) : 0.3);
  for (const f of frames) {
    const hs = f.h.slice(0, 2);
    let a: number[] | null = null;
    let b: number[] | null = null;
    if (hs.length === 1) {
      if (!la && !lb) a = hs[0];
      else if (d(la, hs[0]) <= d(lb, hs[0])) a = hs[0];
      else b = hs[0];
    } else if (hs.length === 2) {
      if (!la && !lb) [a, b] = hs[0][0] <= hs[1][0] ? [hs[0], hs[1]] : [hs[1], hs[0]];
      else if (d(la, hs[0]) + d(lb, hs[1]) <= d(la, hs[1]) + d(lb, hs[0])) [a, b] = [hs[0], hs[1]];
      else [a, b] = [hs[1], hs[0]];
    }
    if (a) la = a;
    if (b) lb = b;
    A.push(a);
    B.push(b);
  }
  return [A, B];
}

function pathLength(track: (number[] | null)[]) {
  let total = 0;
  let prev: number[] | null = null;
  let n = 0;
  for (const h of track) {
    if (!h) continue;
    n++;
    if (prev) total += Math.hypot(h[0] - prev[0], h[1] - prev[1]);
    prev = h;
  }
  return total + n * 0.002;
}

/** Fill short interior detection gaps (≤ 3 frames); a hand seen in fewer than 3 frames is noise. */
function fillTrack(track: (number[] | null)[]): (number[] | null)[] {
  if (track.filter(Boolean).length < 3) return track.map(() => null);
  const out = [...track];
  let lastIdx = -1;
  for (let i = 0; i < out.length; i++) {
    if (!out[i]) continue;
    const gap = i - lastIdx - 1;
    if (lastIdx >= 0 && gap > 0 && gap <= 3) for (let k = lastIdx + 1; k < i; k++) out[k] = k - lastIdx <= gap / 2 ? out[lastIdx] : out[i];
    lastIdx = i;
  }
  return out;
}

/** Resample one hand's per-frame features. Never blends a real hand with "no hand": features come from the
 *  present neighbour, only the presence flag is interpolated. */
function resampleHand(rows: (number[] | null)[], n: number): number[][] {
  const zero = new Array(27).fill(0);
  return Array.from({ length: n }, (_, i) => {
    const t = (i * (rows.length - 1)) / Math.max(n - 1, 1);
    const lo = Math.floor(t);
    const hi = Math.min(lo + 1, rows.length - 1);
    const f = t - lo;
    const a = rows[lo];
    const b = rows[hi];
    if (a && b) return a.map((v, k) => v * (1 - f) + b[k] * f);
    if (!a && !b) return zero;
    const only = (a ?? b)!;
    return [a ? 1 - f : f, ...only.slice(1)];
  });
}

function handFeatures(h: number[], ar: number, useZ: boolean, origin: [number, number], scale: number): number[] {
  const P: V3[] = Array.from({ length: 21 }, (_, j) => [h[j * 3] * ar, h[j * 3 + 1], useZ ? h[j * 3 + 2] * ar : 0]);
  const out: number[] = [1];
  // Handshape: 15 joint flexion angles (0 = straight, 1 = folded back on itself) — rotation and size invariant.
  for (const c of CHAINS) for (let i = 1; i <= 3; i++) out.push(1 - angle(sub(P[c[i - 1]], P[c[i]]), sub(P[c[i + 1]], P[c[i]])) / Math.PI);
  // Finger spread between neighbouring fingers.
  const dirs = FINGER_DIRS.map(([a, b]) => sub(P[b], P[a]));
  for (let i = 0; i < 4; i++) out.push((angle(dirs[i], dirs[i + 1]) / Math.PI) * 2);
  // Palm orientation (normal) and pointing direction.
  const n = cross(sub(P[5], P[0]), sub(P[17], P[0]));
  const nl = len(n) || 1;
  out.push(n[0] / nl, n[1] / nl, n[2] / nl);
  const dx = P[9][0] - P[0][0];
  const dy = P[9][1] - P[0][1];
  const dl = Math.hypot(dx, dy) || 1;
  out.push(dx / dl, dy / dl);
  // Location: palm centre relative to the signer's body (shoulder midpoint, in shoulder widths).
  const cx = (P[0][0] + P[5][0] + P[9][0] + P[13][0] + P[17][0]) / 5;
  const cy = (P[0][1] + P[5][1] + P[9][1] + P[13][1] + P[17][1]) / 5;
  out.push((cx - origin[0]) / scale, (cy - origin[1]) / scale);
  return out; // 27 values; velocity (2) is added after resampling
}

/** Raw frames → SEQ_LEN × FEATURE_LEN signer-invariant features.
 *  "full": uses depth and the body frame. "legacy": 2-D only, frame-relative (to compare with v1 recordings). */
export function featurize(raw: RawFrame[], mode: Mode = "full"): Sequence {
  const frames = raw.filter((f) => f.h.length > 0);
  if (frames.length < 2) return [];
  const useZ = mode === "full";
  const arOf = (f: RawFrame) => (mode === "full" ? f.ar || 1 : 1);

  // Body frame: median shoulder midpoint and body scale over the clip (robust to missed detections).
  // Turned 90°, the shoulder midpoint is the torso line and x measures how far the hand is from the body.
  let origin: [number, number] = [0.5 * arOf(frames[0]), 0.55];
  let scale = 0.3 * arOf(frames[0]);
  if (mode === "full") {
    const bodies = frames.filter((f) => f.b);
    const w = median(bodies.map((f) => bodyScale(f.b!, arOf(f))));
    if (bodies.length && w > 0.05) {
      origin = [median(bodies.map((f) => ((f.b![0] + f.b![2]) / 2) * arOf(f))), median(bodies.map((f) => (f.b![1] + f.b![3]) / 2))];
      scale = w;
    }
  }

  // Dominant hand = the one that moves more (works for right- and left-handed signers).
  let [A, B] = trackHands(frames);
  if (pathLength(B) > pathLength(A)) [A, B] = [B, A];
  const dom = fillTrack(A);
  const non = fillTrack(B);

  const hands = [dom, non].map((track) =>
    resampleHand(
      frames.map((f, i) => (track[i] ? handFeatures(track[i]!, arOf(f), useZ, origin, scale) : null)),
      SEQ_LEN,
    ),
  );
  // Movement: central-difference velocity of each hand's location, relative to the sign's own duration.
  return Array.from({ length: SEQ_LEN }, (_, t) => {
    const out: number[] = [];
    for (const h of hands) {
      const r = h[t];
      const prev = h[Math.max(0, t - 1)];
      const next = h[Math.min(SEQ_LEN - 1, t + 1)];
      const ok = r[0] > 0.5 && prev[0] > 0.5 && next[0] > 0.5;
      out.push(...r, ok ? (next[25] - prev[25]) * 2 : 0, ok ? (next[26] - prev[26]) * 2 : 0);
    }
    return out.map((v) => Math.round(v * 1e4) / 1e4);
  });
}

export function features(raw: RawFrame[]): Features {
  const full = featurize(raw, "full");
  return { full: full.length ? full : null, legacy: featurize(raw, "legacy") };
}

// ───────────────────────── Distance ─────────────────────────

const W = (() => {
  const w = new Float64Array(FEATURE_LEN);
  for (let hnd = 0; hnd < 2; hnd++) {
    const b = hnd * PER_HAND;
    const k = hnd === 0 ? 1 : 0.6; // dominant hand matters more
    w[b + O.present] = 1 * k;
    for (let i = 0; i < 19; i++) w[b + O.angles + i] = 1 * k;
    for (let i = 0; i < 3; i++) w[b + O.normal + i] = 0.5 * k;
    for (let i = 0; i < 2; i++) w[b + O.dir + i] = 0.6 * k;
    for (let i = 0; i < 2; i++) w[b + O.loc + i] = 1.5 * k;
    for (let i = 0; i < 2; i++) w[b + O.vel + i] = 1 * k;
  }
  return w;
})();

/** Cost of a hand being visible in one take and not the other (dominant, non-dominant): detection of the
 *  non-dominant hand is flaky at the frame edge, so it costs less. Missing hands' features are not compared. */
const MISSING = [3, 1.2];

type FrameDist = (a: number[], b: number[]) => number;

function weightedFrameDist(w: Float64Array, missing: number[]): FrameDist {
  return (a, b) => {
    let d = 0;
    for (let hnd = 0; hnd < 2; hnd++) {
      const s = hnd * PER_HAND;
      const pa = a[s] > 0.5;
      const pb = b[s] > 0.5;
      if (pa && pb) {
        for (let k = s; k < s + PER_HAND; k++) {
          const x = a[k] - b[k];
          d += w[k] * x * x;
        }
      } else if (pa !== pb) d += missing[hnd];
    }
    return Math.sqrt(d);
  };
}

const frameDist = weightedFrameDist(W, MISSING);

/** Frames that may be skipped at either end: recordings include raising and lowering the hands, live clips
 *  are cut wherever the signer paused. */
const SKIP = 3;

/** Open-ended dynamic time warping with a Sakoe–Chiba band: tolerates faster/slower signing and
 *  different start/end points. Returns the mean cost per matched frame (+ a small cost per skipped frame). */
export function dtw(a: Sequence, b: Sequence, band = 4, fd: FrameDist = frameDist) {
  const n = a.length;
  const m = b.length;
  if (!n || !m) return Infinity;
  const D: Float64Array[] = Array.from({ length: n + 1 }, () => new Float64Array(m + 1).fill(Infinity));
  const L: Float64Array[] = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  for (let i = 0; i <= SKIP; i++) D[i][0] = 0;
  for (let j = 0; j <= SKIP; j++) D[0][j] = 0;
  for (let i = 1; i <= n; i++) {
    for (let j = Math.max(1, i - band); j <= Math.min(m, i + band); j++) {
      let best = D[i - 1][j - 1];
      let bl = L[i - 1][j - 1];
      if (D[i - 1][j] < best) [best, bl] = [D[i - 1][j], L[i - 1][j]];
      if (D[i][j - 1] < best) [best, bl] = [D[i][j - 1], L[i][j - 1]];
      D[i][j] = fd(a[i - 1], b[j - 1]) + best;
      L[i][j] = bl + 1;
    }
  }
  let out = Infinity;
  for (let s = 0; s <= SKIP; s++) {
    for (const [i, j] of [[n - s, m], [n, m - s]]) {
      if (i < 1 || j < 1 || !Number.isFinite(D[i][j])) continue;
      const skipped = n - i + (m - j) + Math.max(0, n - L[i][j] - (n - i));
      out = Math.min(out, D[i][j] / L[i][j] + 0.03 * skipped);
    }
  }
  return out;
}

/** The same sign by a signer of the other handedness. */
export function mirrorSeq(s: Sequence): Sequence {
  return s.map((f) => {
    const o = [...f];
    for (let hnd = 0; hnd < 2; hnd++) {
      const b = hnd * PER_HAND;
      o[b + O.normal + 1] = -f[b + O.normal + 1];
      o[b + O.normal + 2] = -f[b + O.normal + 2];
      o[b + O.dir] = -f[b + O.dir];
      o[b + O.loc] = -f[b + O.loc];
      o[b + O.vel] = -f[b + O.vel];
    }
    return o;
  });
}

export const seqDist = (a: Sequence, b: Sequence) => Math.min(dtw(a, b), dtw(mirrorSeq(a), b));

// ───────────────────────── Augmentation ─────────────────────────

export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type AugmentOptions = { mirror?: boolean; strength?: number };

/** Simulates another signer / another take: different camera distance and body size, slightly different
 *  placement of the sign, different hand size, different speed, sensor jitter, optionally other handedness. */
export function augmentRaw(raw: RawFrame[], rand: () => number, opt: AugmentOptions = {}): RawFrame[] {
  const k = opt.strength ?? 1;
  const u = (a: number) => (rand() * 2 - 1) * a * k;
  const g = () => (rand() + rand() + rand() - 1.5) * 0.004 * k;
  const zoom = 1 + u(0.15);
  const shiftX = u(0.05); // placement of the sign relative to the body
  const shiftY = u(0.05);
  const panX = u(0.06); // where the signer stands in the frame
  const panY = u(0.04);
  const handScale = 1 + u(0.1);
  const speed = 1 + u(0.28);
  const mx = (x: number) => (opt.mirror ? 1 - x : x);
  const Z = (v: number, c: number) => c + (v - c) * zoom;
  const PX = (x: number) => mx(Z(x, 0.5) + panX);
  const PY = (y: number) => Z(y, 0.5) + panY;
  const out = raw.map((f) => ({
    ar: f.ar,
    b: f.b ? [PX(f.b[0]), PY(f.b[1]), PX(f.b[2]), PY(f.b[3]), PX(f.b[4]), PY(f.b[5])] : null,
    h: f.h.map((h) => {
      const wx = h[0];
      const wy = h[1];
      const o: number[] = [];
      for (let j = 0; j < 21; j++) {
        const x = wx + (h[j * 3] - wx) * handScale + shiftX;
        const y = wy + (h[j * 3 + 1] - wy) * handScale + shiftY;
        o.push(PX(x) + g(), PY(y) + g(), h[j * 3 + 2] * handScale * zoom);
      }
      return o;
    }),
  }));
  return resampleRaw(out, Math.max(8, Math.round(out.length * speed)));
}

// ───────────────────────── Variant-aware model ─────────────────────────

export type Template<T> = {
  id: string;
  concept: string;
  item: T;
  signer: string | null;
  verified: boolean;
  personal?: boolean;
  view?: View;
  /** Where the signer learned to sign (state or province). */
  region?: string | null;
  raw: RawFrame[] | null;
  feats: Features;
  /** Cropped views of the take (without the hands rising / lowering), matched against live clips. */
  views: Features[];
};

/** Recordings run rest → sign → rest, while a live clip is cut wherever the signer pauses. */
const CROPS: [number, number][] = [[0, 1], [0.25, 1], [0, 0.7], [0.2, 0.8]];
function viewsOf(raw: RawFrame[], full: Features): Features[] {
  const hands = raw.filter((f) => f.h.length);
  const out = [full];
  for (const [a, b] of CROPS.slice(1)) {
    const part = hands.slice(Math.floor(hands.length * a), Math.ceil(hands.length * b));
    if (part.length >= 6) {
      const f = features(part);
      if (f.legacy.length) out.push(f);
    }
  }
  return out;
}

export function makeTemplate<T>(t: {
  id: string;
  concept: string;
  item: T;
  signer: string | null;
  verified: boolean;
  personal?: boolean;
  view?: View;
  region?: string | null;
  raw?: RawFrame[] | null;
  legacy?: number[][] | null;
}): Template<T> | null {
  if (t.raw && t.raw.length >= 6) {
    const feats = features(t.raw);
    if (!feats.legacy.length) return null;
    return { ...t, raw: t.raw, feats, views: viewsOf(t.raw, feats) };
  }
  if (t.legacy?.length === SEQ_LEN && t.legacy[0]?.length === 88) {
    const raw = legacyToRaw(t.legacy);
    const legacy = featurize(raw, "legacy");
    if (!legacy.length) return null;
    const feats = { full: null, legacy };
    return { ...t, raw, feats, views: viewsOf(raw, feats).map((v) => ({ full: null, legacy: v.legacy })) };
  }
  return null;
}

export type Variant<T> = {
  concept: string;
  view: View;
  members: Template<T>[];
  tolerance: number;
  spread: number;
  signers: number;
  verified: number;
};

export type Model<T> = {
  templates: Template<T>[];
  variants: Variant<T>[];
  byConcept: Map<string, Variant<T>[]>;
  scale: { full: number; legacy: number };
};

// Defaults (typical distance between *different* signs) until there is enough data to measure it.
const DEFAULT_SCALE = { full: 2.2, legacy: 1.6 };
/** Two takes further apart than this fraction of a typical different-sign distance are different variants. */
export const SPLIT = 0.8;
const BASE_TOL = 0.45;

function rawPair(a: Features, b: Features): { mode: Mode; d: number } {
  if (a.full && b.full) return { mode: "full", d: seqDist(a.full, b.full) };
  return { mode: "legacy", d: seqDist(a.legacy, b.legacy) };
}

export function buildModel<T>(templates: Template<T>[]): Model<T> {
  const n = templates.length;
  const raw: { mode: Mode; d: number }[][] = Array.from({ length: n }, () => new Array(n));
  for (let i = 0; i < n; i++) {
    raw[i][i] = { mode: templates[i].feats.full ? "full" : "legacy", d: 0 };
    for (let j = i + 1; j < n; j++) raw[i][j] = raw[j][i] = rawPair(templates[i].feats, templates[j].feats);
  }
  // Scale = median distance from each take to the nearest take of a *different* meaning, per mode.
  const nn: Record<Mode, number[]> = { full: [], legacy: [] };
  for (let i = 0; i < n; i++) {
    const best: Record<Mode, number> = { full: Infinity, legacy: Infinity };
    for (let j = 0; j < n; j++) {
      if (templates[j].concept === templates[i].concept) continue;
      const p = raw[i][j];
      best[p.mode] = Math.min(best[p.mode], p.d);
    }
    for (const m of ["full", "legacy"] as Mode[]) if (best[m] < Infinity) nn[m].push(best[m]);
  }
  const scale = {
    full: nn.full.length >= 4 ? median(nn.full) : DEFAULT_SCALE.full,
    legacy: nn.legacy.length >= 4 ? median(nn.legacy) : DEFAULT_SCALE.legacy,
  };
  const D = (i: number, j: number) => raw[i][j].d / scale[raw[i][j].mode];

  // Group by meaning and camera angle (front and side takes are never merged), then average-linkage
  // clustering into forms.
  const groups = new Map<string, number[]>();
  templates.forEach((t, i) => {
    const key = `${t.concept}|${t.view ?? "front"}`;
    groups.set(key, [...(groups.get(key) ?? []), i]);
  });
  const variants: Variant<T>[] = [];
  const rand = rng(7);
  for (const idx of groups.values()) {
    const concept = templates[idx[0]].concept;
    const view = templates[idx[0]].view ?? "front";
    let clusters = idx.map((i) => [i]);
    for (;;) {
      let best = Infinity;
      let bi = -1;
      let bj = -1;
      for (let a = 0; a < clusters.length; a++) {
        for (let b = a + 1; b < clusters.length; b++) {
          let s = 0;
          for (const i of clusters[a]) for (const j of clusters[b]) s += D(i, j);
          const avg = s / (clusters[a].length * clusters[b].length);
          if (avg < best) [best, bi, bj] = [avg, a, b];
        }
      }
      if (bi < 0 || best > SPLIT) break;
      clusters = [...clusters.filter((_, k) => k !== bi && k !== bj), [...clusters[bi], ...clusters[bj]]];
    }
    for (const c of clusters) {
      // Spread: how far apart approved takes of this variant are (people's bodies and placement differ).
      let spread = 0;
      for (const i of c) {
        let m = Infinity;
        for (const j of c) if (j !== i) m = Math.min(m, D(i, j));
        if (m < Infinity) spread = Math.max(spread, m);
      }
      // Augmentation: how far natural variation (size, placement, speed, jitter) moves a single take.
      let aug = 0;
      let augN = 0;
      for (const i of c) {
        const t = templates[i];
        if (!t.raw) continue;
        for (let r = 0; r < 3; r++) {
          const f = features(augmentRaw(t.raw, rand, { strength: 0.6 }));
          const p = rawPair(t.feats, f);
          if (Number.isFinite(p.d)) {
            aug += p.d / scale[p.mode];
            augN++;
          }
        }
      }
      aug = augN ? aug / augN : 0;
      const signers = new Set(c.map((i) => templates[i].signer ?? templates[i].id)).size;
      const verified = c.filter((i) => templates[i].verified).length;
      let tol = Math.max(BASE_TOL, 1.3 * spread, 1.5 * aug);
      tol *= Math.min(1.4, 1 + 0.08 * (signers - 1)); // more signers agreeing → more variation is normal
      if (!verified) tol *= 0.9; // unapproved takes are trusted a little less
      // Margin-aware cap: never reach most of the way to a different meaning.
      let other = Infinity;
      for (const i of c) for (let j = 0; j < n; j++) if (templates[j].concept !== concept) other = Math.min(other, D(i, j));
      if (other < Infinity) tol = Math.max(0.3, Math.min(tol, 0.9 * other));
      variants.push({ concept, view, members: c.map((i) => templates[i]), tolerance: tol, spread, signers, verified });
    }
  }
  const byConcept = new Map<string, Variant<T>[]>();
  for (const v of variants) byConcept.set(v.concept, [...(byConcept.get(v.concept) ?? []), v]);
  return { templates, variants, byConcept, scale };
}

export type Candidate<T> = {
  concept: string;
  item: T;
  /** distance ÷ the variant's learned tolerance: ≤ 1 means "within the variation seen for this sign". */
  score: number;
  distance: number;
  variant: number;
  variants: number;
  signers: number;
  verified: boolean;
  personal: boolean;
  view: View;
  /** Set when a learned contrast picked this one over a sign it's often confused with. */
  resolvedBy?: Aspect;
  /** Set when a close call went to this sign because it's the form used in the signer's region. */
  byRegion?: boolean;
};

export function classify<T>(model: Model<T>, q: Features, k = 5): Candidate<T>[] {
  const best = new Map<string, Candidate<T>>();
  for (const [concept, vs] of model.byConcept) {
    vs.forEach((v, vi) => {
      let d = Infinity;
      let who: Template<T> | null = null;
      for (const m of v.members) {
        for (const view of m.views) {
          const p = q.full && view.full ? seqDist(q.full, view.full) / model.scale.full : seqDist(q.legacy, view.legacy) / model.scale.legacy;
          if (p < d) [d, who] = [p, m];
        }
      }
      if (!who) return;
      const score = d / v.tolerance;
      const cur = best.get(concept);
      if (!cur || score < cur.score) {
        best.set(concept, {
          concept,
          item: who.item,
          score,
          distance: d,
          variant: vi + 1,
          variants: vs.length,
          signers: v.signers,
          verified: v.verified > 0,
          personal: !!who.personal,
          view: v.view,
        });
      }
    });
  }
  return [...best.values()].sort((a, b) => a.score - b.score).slice(0, k);
}

/** Accept the best candidate only if it is within tolerance and clearly ahead of the next meaning (or a
 *  learned contrast just told the two apart). */
export function decide<T>(c: Candidate<T>[], strictness = 1.3, margin = 1.12) {
  const [a, b] = c;
  if (!a || a.score > strictness || a.byRegion) return false;
  return !b || !!a.resolvedBy || b.score / Math.max(a.score, 1e-6) >= margin;
}

// ───────────────────────── Learning to tell two signs apart ─────────────────────────
// When the camera guesses A and the signer says it was B, find which parameter of the sign (handshape,
// palm orientation, location, movement, one vs two hands) separates this take from A, and remember it.
// Next time A and B come out close, they are compared again with that parameter weighted up.

export const ASPECTS = ["handshape", "palm", "location", "movement", "hands"] as const;
export type Aspect = (typeof ASPECTS)[number];

export const ASPECT_TEXT: Record<Aspect, string> = {
  handshape: "handshape",
  palm: "palm orientation",
  location: "where it's signed",
  movement: "movement",
  hands: "one vs two hands",
};

const ASPECT_FD: Record<Aspect, FrameDist> = (() => {
  const out = {} as Record<Aspect, FrameDist>;
  for (const a of ASPECTS) {
    const w = new Float64Array(FEATURE_LEN);
    for (let hnd = 0; hnd < 2; hnd++) {
      const b = hnd * PER_HAND;
      const keep = (o: number, n: number) => {
        for (let i = 0; i < n; i++) w[b + o + i] = W[b + o + i];
      };
      if (a === "handshape") keep(O.angles, 19);
      if (a === "palm") {
        keep(O.normal, 3);
        keep(O.dir, 2);
      }
      if (a === "location") keep(O.loc, 2);
      if (a === "movement") keep(O.vel, 2);
    }
    out[a] = weightedFrameDist(w, a === "hands" ? MISSING : [0, 0]);
  }
  return out;
})();

/** Per-parameter distance, in the handedness (as signed or mirrored) that matches best overall. */
export function aspectDists(q: Sequence, t: Sequence): Record<Aspect, number> {
  const qq = dtw(mirrorSeq(q), t) < dtw(q, t) ? mirrorSeq(q) : q;
  return Object.fromEntries(ASPECTS.map((a) => [a, dtw(qq, t, 4, ASPECT_FD[a])])) as Record<Aspect, number>;
}

function nearestTake<T>(model: Model<T>, q: Features, concept: string): Sequence | null {
  let best = Infinity;
  let seq: Sequence | null = null;
  for (const v of model.byConcept.get(concept) ?? []) {
    for (const m of v.members) {
      for (const view of m.views) {
        if (!q.full || !view.full) continue;
        const d = seqDist(q.full, view.full);
        if (d < best) [best, seq] = [d, view.full];
      }
    }
  }
  return seq;
}

const aspectScaleCache = new WeakMap<object, Record<Aspect, number>>();

/** How much different signs typically differ in each parameter (median over pairs of meanings). */
function aspectScale<T>(model: Model<T>): Record<Aspect, number> {
  const hit = aspectScaleCache.get(model);
  if (hit) return hit;
  const seqs = model.templates.filter((t) => t.feats.full);
  const per: Record<Aspect, number[]> = Object.fromEntries(ASPECTS.map((a) => [a, []])) as unknown as Record<Aspect, number[]>;
  for (let i = 0, pairs = 0; i < seqs.length && pairs < 300; i++) {
    for (let j = i + 1; j < seqs.length && pairs < 300; j++) {
      if (seqs[i].concept === seqs[j].concept) continue;
      const d = aspectDists(seqs[i].feats.full!, seqs[j].feats.full!);
      for (const a of ASPECTS) per[a].push(d[a]);
      pairs++;
    }
  }
  const out = Object.fromEntries(ASPECTS.map((a) => [a, Math.max(0.05, median(per[a]) || 0.3)])) as Record<Aspect, number>;
  aspectScaleCache.set(model, out);
  return out;
}

export type Contrast = { right: string; wrong: string; aspect: Aspect; weights: Record<Aspect, number>; at: number };

/** A correction: the camera guessed `wrong`, the signer meant `right`. */
export function learnContrast<T>(model: Model<T>, q: Features, right: string, wrong: string): Contrast | null {
  if (!q.full) return null;
  const tw = nearestTake(model, q, wrong);
  if (!tw) return null;
  const dw = aspectDists(q.full, tw);
  const tr = nearestTake(model, q, right);
  const dr = tr ? aspectDists(q.full, tr) : null;
  const scale = aspectScale(model);
  // Per parameter: how much closer this take is to `right` than to `wrong` (or, with no other take of
  // `right` yet, how far it is from `wrong`), in units of how much different signs usually differ there.
  // One-vs-two-hands is damped: the second hand drops in and out of detection, so it's the least reliable cue.
  const gap = Object.fromEntries(ASPECTS.map((a) => [a, ((dw[a] - (dr ? dr[a] : 0)) / scale[a]) * (a === "hands" ? 0.6 : 1)])) as Record<Aspect, number>;
  const aspect = ASPECTS.reduce((p, a) => (gap[a] > gap[p] ? a : p), ASPECTS[0]);
  const weights = Object.fromEntries(ASPECTS.map((a) => [a, 1 + 2 * Math.min(1.5, Math.max(0, gap[a]))])) as Record<Aspect, number>;
  return { right, wrong, aspect, weights, at: Date.now() };
}

/** Re-checks the top two candidates when they are a pair the signer has corrected before. */
export function applyContrasts<T>(model: Model<T>, q: Features, cands: Candidate<T>[], contrasts: Contrast[]): Candidate<T>[] {
  if (cands.length < 2 || !q.full || !contrasts.length) return cands;
  const [a, b] = cands;
  if (b.score > a.score * 1.6) return cands; // not close: nothing to resolve
  const pair = contrasts.filter((c) => (c.right === a.concept && c.wrong === b.concept) || (c.right === b.concept && c.wrong === a.concept));
  if (!pair.length) return cands;
  const w = Object.fromEntries(ASPECTS.map((x) => [x, pair.reduce((s, c) => s + c.weights[x], 0) / pair.length])) as Record<Aspect, number>;
  const cost = (concept: string) => {
    const t = nearestTake(model, q, concept);
    if (!t) return Infinity;
    const d = aspectDists(q.full!, t);
    return ASPECTS.reduce((s, x) => s + w[x] * d[x], 0);
  };
  const [ca, cb] = [cost(a.concept), cost(b.concept)];
  if (!Number.isFinite(ca) || !Number.isFinite(cb)) return cands;
  const aspect = ASPECTS.reduce((p, x) => (w[x] > w[p] ? x : p), ASPECTS[0]);
  const [win, lose] = cb < ca ? [b, a] : [a, b];
  return [{ ...win, resolvedBy: aspect }, lose, ...cands.slice(2)];
}

// ───────────────────────── Regional forms: settling a close call ─────────────────────────

/** When the top two are too close to call, prefer the one whose form is used in the signer's region, but only
 *  if we also know how that region signs the other meaning and it isn't like this. (A meaning nobody there has
 *  recorded yet says nothing.) Region only changes which guess comes first: `decide` still treats it as unsure,
 *  so the signer is asked. `near` scores a region: 0 = elsewhere, higher = closer. */
export function applyRegion<T>(model: Model<T>, cands: Candidate<T>[], near: (region: string | null | undefined) => number, margin = 1.12): Candidate<T>[] {
  const [a, b] = cands;
  if (!a || !b || a.personal || a.resolvedBy || b.score / Math.max(a.score, 1e-6) >= margin) return cands;
  const formNear = (v: Variant<T> | undefined) => Math.max(0, ...(v?.members ?? []).map((m) => near(m.region)));
  const forms = (c: Candidate<T>) => model.byConcept.get(c.concept) ?? [];
  const nearA = formNear(forms(a)[a.variant - 1]);
  const nearB = formNear(forms(b)[b.variant - 1]);
  const knownA = Math.max(0, ...forms(a).filter((v) => v.view === a.view).map(formNear));
  if (nearB <= nearA || knownA < nearB) return cands;
  return [{ ...b, byRegion: true }, a, ...cands.slice(2)];
}

// ───────────────────────── Non-manual markers (facial grammar) ─────────────────────────

export type FaceSample = { browUp: number; browDown: number; yaw: number; pitch: number };
export type NmmTag = "yn-question" | "wh-question" | "negation" | "affirmation";

/** Tracks a signer's neutral face, then reads grammar from changes during a sign:
 *  raised brows → yes/no question, furrowed brows → WH-question, head shake → negation, nod → affirmation. */
export class NmmTracker {
  private base = { browUp: 0.15, browDown: 0.1 };
  private win: FaceSample[] = [];
  push(s: FaceSample | null, signing: boolean) {
    if (!s) return;
    if (signing) this.win.push(s);
    else {
      this.base.browUp = this.base.browUp * 0.97 + s.browUp * 0.03;
      this.base.browDown = this.base.browDown * 0.97 + s.browDown * 0.03;
    }
  }
  /** Tags for the sign that just ended; resets the window. */
  end(): NmmTag[] {
    const w = this.win;
    this.win = [];
    if (w.length < 4) return [];
    const tags: NmmTag[] = [];
    const up = median(w.map((s) => s.browUp)) - this.base.browUp;
    const down = median(w.map((s) => s.browDown)) - this.base.browDown;
    if (up > 0.18 && up > down) tags.push("yn-question");
    else if (down > 0.18) tags.push("wh-question");
    const osc = (xs: number[], amp: number) => {
      const m = median(xs);
      let flips = 0;
      let side = 0;
      for (const x of xs) {
        const s = x - m > amp ? 1 : x - m < -amp ? -1 : 0;
        if (s && s !== side) {
          if (side) flips++;
          side = s;
        }
      }
      return flips;
    };
    if (osc(w.map((s) => s.yaw), 0.07) >= 2) tags.push("negation");
    else if (osc(w.map((s) => s.pitch), 0.06) >= 2) tags.push("affirmation");
    return tags;
  }
}
