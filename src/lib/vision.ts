"use client";

// Browser landmark source for the recognition engine: MediaPipe hands + body + face, an optional
// virtual background (person segmentation), and live capture-quality checks.

import type {
  FaceLandmarker,
  FaceLandmarkerResult,
  HandLandmarker,
  HandLandmarkerResult,
  ImageSegmenter,
  NormalizedLandmark,
  PoseLandmarker,
  PoseLandmarkerResult,
} from "@mediapipe/tasks-vision";
import { BACKDROPS, colourName, contrast, LOW_CONTRAST, medianColour, rankBackdrops, type RGB } from "./backdrop";
import { BODY_RATIO, type FaceSample, type RawFrame } from "./engine";

const WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm";
const MODELS = "https://storage.googleapis.com/mediapipe-models";
const HAND = `${MODELS}/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task`;
const POSE = `${MODELS}/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task`;
const FACE = `${MODELS}/face_landmarker/face_landmarker/float16/1/face_landmarker.task`;
const SEG = `${MODELS}/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite`;

// MediaPipe needs strictly increasing timestamps on every task.
let lastTs = 0;
export function nextTimestamp(minStepMs = 1) {
  lastTs = Math.max(performance.now(), lastTs + minStepMs);
  return lastTs;
}

type Delegate = "GPU" | "CPU";
let filesetP: Promise<any> | null = null;
const fileset = () => {
  filesetP ??= import("@mediapipe/tasks-vision").then(({ FilesetResolver }) => FilesetResolver.forVisionTasks(WASM));
  filesetP.catch(() => (filesetP = null));
  return filesetP;
};

const resets: (() => void)[] = [];

/** Load once, GPU first, CPU fallback (older phones), retry after a network failure. */
function cached<T>(make: (d: Delegate) => Promise<T>) {
  let p: Promise<T> | null = null;
  resets.push(() => (p = null));
  return () => {
    p ??= make("GPU").catch(() => make("CPU"));
    p.catch(() => (p = null));
    return p;
  };
}

/** Forget loaded models (e.g. after the browser dropped the GPU context) so the next load makes fresh ones. */
export function resetVision() {
  resets.forEach((r) => r());
}

export const loadHands = cached<HandLandmarker>(async (delegate) => {
  const { HandLandmarker } = await import("@mediapipe/tasks-vision");
  return HandLandmarker.createFromOptions(await fileset(), {
    baseOptions: { modelAssetPath: HAND, delegate },
    runningMode: "VIDEO",
    numHands: 2,
  });
});

export const loadPose = cached<PoseLandmarker>(async (delegate) => {
  const { PoseLandmarker } = await import("@mediapipe/tasks-vision");
  return PoseLandmarker.createFromOptions(await fileset(), {
    baseOptions: { modelAssetPath: POSE, delegate },
    runningMode: "VIDEO",
    numPoses: 1,
  });
});

export const loadFace = cached<FaceLandmarker>(async (delegate) => {
  const { FaceLandmarker } = await import("@mediapipe/tasks-vision");
  return FaceLandmarker.createFromOptions(await fileset(), {
    baseOptions: { modelAssetPath: FACE, delegate },
    runningMode: "VIDEO",
    numFaces: 1,
    outputFaceBlendshapes: true,
    outputFacialTransformationMatrixes: true,
  });
});

export const loadSegmenter = cached<ImageSegmenter>(async (delegate) => {
  const { ImageSegmenter } = await import("@mediapipe/tasks-vision");
  return ImageSegmenter.createFromOptions(await fileset(), {
    baseOptions: { modelAssetPath: SEG, delegate },
    runningMode: "VIDEO",
    outputConfidenceMasks: true,
    outputCategoryMask: false,
  });
});

// ───────────────────────── Result → engine types ─────────────────────────

export function bodyFromPose(res: PoseLandmarkerResult): number[] | null {
  const lm = res.landmarks?.[0];
  if (!lm) return null;
  const [nose, ls, rs] = [lm[0], lm[11], lm[12]];
  // Turned 90°, the far shoulder is hidden but still well estimated: require one visible shoulder and the nose.
  if (Math.max(ls.visibility ?? 1, rs.visibility ?? 1) < 0.5 || (nose.visibility ?? 1) < 0.5) return null;
  return [ls.x, ls.y, rs.x, rs.y, nose.x, nose.y];
}

export function landmarksToRaw(hands: NormalizedLandmark[][], body: number[] | null, ar: number): RawFrame | null {
  if (!hands.length) return null;
  return { h: hands.slice(0, 2).map((lm) => lm.flatMap((p) => [p.x, p.y, p.z])), b: body, ar };
}

export const handsToRaw = (res: HandLandmarkerResult, body: number[] | null, ar: number) => landmarksToRaw(res.landmarks ?? [], body, ar);

export function faceSample(res: FaceLandmarkerResult): FaceSample | null {
  const cats = res.faceBlendshapes?.[0]?.categories;
  if (!cats) return null;
  const g = (n: string) => cats.find((c) => c.categoryName === n)?.score ?? 0;
  const m = res.facialTransformationMatrixes?.[0]?.data;
  return {
    browUp: (g("browInnerUp") + g("browOuterUpLeft") + g("browOuterUpRight")) / 3,
    browDown: (g("browDownLeft") + g("browDownRight")) / 2,
    yaw: m ? Math.atan2(m[8], m[10]) : 0,
    pitch: m ? Math.asin(-Math.max(-1, Math.min(1, m[9]))) : 0,
  };
}

// ───────────────────────── Capture quality ─────────────────────────

export type Quality = {
  light: "ok" | "dark" | "bright";
  framing: "ok" | "no-body" | "too-close" | "too-far" | "off-center";
  hands: number;
};

export function framingOf(body: number[] | null, ar: number): Quality["framing"] {
  if (!body) return "no-body";
  // Body size as a fraction of frame width; the neck-height estimate keeps this right when turned sideways.
  const sw = Math.max(Math.hypot((body[0] - body[2]) * ar, body[1] - body[3]), 0.9 * BODY_RATIO * Math.abs(body[5] - (body[1] + body[3]) / 2)) / ar;
  const mid = (body[0] + body[2]) / 2;
  if (sw > 0.62) return "too-close";
  if (sw < 0.14) return "too-far";
  if (mid < 0.22 || mid > 0.78) return "off-center";
  return "ok";
}

export const QUALITY_TEXT: Record<string, string> = {
  dark: "More light on the signer",
  bright: "Too bright: avoid a window behind",
  "no-body": "Show head and shoulders",
  "too-close": "Step back a little",
  "too-far": "Move closer",
  "off-center": "Center the signer",
};

// ───────────────────────── Drawing ─────────────────────────

const CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
];

export function drawSkeleton(ctx: CanvasRenderingContext2D, raw: RawFrame | null, body: number[] | null, color = "#a5b4fc") {
  const { width: W, height: H } = ctx.canvas;
  ctx.clearRect(0, 0, W, H);
  if (body) {
    ctx.strokeStyle = "rgba(255,255,255,.55)";
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(body[0] * W, body[1] * H);
    ctx.lineTo(body[2] * W, body[3] * H);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "rgba(255,255,255,.7)";
    ctx.beginPath();
    ctx.arc(body[4] * W, body[5] * H, 4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.lineWidth = 3;
  ctx.strokeStyle = color;
  ctx.fillStyle = "#fff";
  for (const h of raw?.h ?? []) {
    for (const [a, b] of CONNECTIONS) {
      ctx.beginPath();
      ctx.moveTo(h[a * 3] * W, h[a * 3 + 1] * H);
      ctx.lineTo(h[b * 3] * W, h[b * 3 + 1] * H);
      ctx.stroke();
    }
    for (let j = 0; j < 21; j++) {
      ctx.beginPath();
      ctx.arc(h[j * 3] * W, h[j * 3 + 1] * H, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

// ───────────────────────── Live pipeline ─────────────────────────

export type FrameInfo = { quality: Quality; face: FaceSample | null; body: number[] | null };

export type BackdropInfo = {
  /** Picked automatically from the signer's skin and clothing (false = chosen by hand). */
  auto: boolean;
  id: string;
  name: string;
  rgb: RGB;
  /** Colour name of the signer's top, once it has been seen. */
  shirt: string | null;
  /** Skin and top are close in colour: hands in front of the chest are hard to see. */
  lowShirtContrast: boolean;
};

export type PipelineOptions = {
  video: HTMLVideoElement;
  overlay?: HTMLCanvasElement | null;
  composite?: HTMLCanvasElement | null;
  background?: boolean;
  /** "auto" (default) or one of BACKDROPS' ids. */
  backdrop?: string;
  face?: boolean;
  color?: string;
  onFrame: (raw: RawFrame | null, info: FrameInfo) => void;
  onBackdrop?: (b: BackdropInfo) => void;
  /** Tracking kept failing (e.g. the browser dropped the GPU context in a background tab). The pipeline has
   *  stopped; call resetVision() and start a new one. */
  onError?: (e: unknown) => void;
};

const PALM = [0, 1, 5, 9, 13, 17];
const TIPS = [4, 8, 12, 16, 20];

export class VisionPipeline {
  private stopped = false;
  private raf = 0;
  private last = -1;
  private n = 0;
  private fails = 0;
  private body: number[] | null = null;
  private bodyAge = 99;
  private face: FaceSample | null = null;
  private light: Quality["light"] = "ok";
  private hands?: HandLandmarker;
  private pose?: PoseLandmarker;
  private faceLm?: FaceLandmarker;
  private seg?: ImageSegmenter;
  private probe?: CanvasRenderingContext2D;
  // Clean background: smoothed person mask at the segmenter's resolution, and the canvases that apply it.
  private alpha?: Float32Array;
  private mw = 0;
  private mh = 0;
  private maskCv?: HTMLCanvasElement;
  private maskCtx?: CanvasRenderingContext2D;
  private maskImg?: ImageData;
  private person?: HTMLCanvasElement;
  private pctx?: CanvasRenderingContext2D;
  private colours?: CanvasRenderingContext2D;
  // Backdrop colour: what's chosen, what's on screen (eases toward the choice), and the signer's colours.
  private bdChoice: string;
  private bdId = BACKDROPS[0].id;
  private bdRgb: RGB = [...BACKDROPS[0].rgb];
  private locked = false;
  private skin: RGB | null = null;
  private cloth: RGB | null = null;
  private lastInfo = "";

  constructor(private opts: PipelineOptions) {
    this.bdChoice = opts.backdrop ?? "auto";
    if (this.bdChoice !== "auto" && BACKDROPS.some((b) => b.id === this.bdChoice)) this.bdId = this.bdChoice;
    this.bdRgb = [...this.target()];
  }

  async start() {
    this.hands = await loadHands();
    this.pose = await loadPose().catch(() => undefined);
    if (this.opts.face) this.faceLm = await loadFace().catch(() => undefined);
    if (this.opts.background) this.seg = await loadSegmenter().catch(() => undefined);
    if (!this.stopped) this.loop();
  }

  async setBackground(on: boolean) {
    this.opts.background = on;
    if (on && !this.seg) this.seg = await loadSegmenter().catch(() => undefined);
  }

  async setFace(on: boolean) {
    this.opts.face = on;
    if (on && !this.faceLm) this.faceLm = await loadFace().catch(() => undefined);
    if (!on) this.face = null;
  }

  /** "auto" or a BACKDROPS id. */
  setBackdrop(choice: string) {
    this.bdChoice = choice;
    if (choice !== "auto" && BACKDROPS.some((b) => b.id === choice)) this.bdId = choice;
    this.pickBackdrop();
  }

  /** Hold the backdrop colour steady (while recording, so a saved take has one backdrop). */
  lockBackdrop(on: boolean) {
    this.locked = on;
    if (on) this.bdRgb = [...this.target()];
  }

  get backgroundActive() {
    return !!(this.opts.background && this.seg && this.opts.composite);
  }

  stop() {
    this.stopped = true;
    cancelAnimationFrame(this.raf);
  }

  private loop = () => {
    if (this.stopped) return;
    const v = this.opts.video;
    if (v.readyState >= 2 && v.videoWidth && v.currentTime !== this.last) {
      this.last = v.currentTime;
      try {
        this.process(v);
        this.fails = 0;
      } catch (e) {
        if (++this.fails === 1) console.warn("vision frame failed", e);
        if (this.fails >= 30 && this.opts.onError) {
          this.stop();
          this.opts.onError(e);
          return;
        }
      }
    }
    this.raf = requestAnimationFrame(this.loop);
  };

  private process(v: HTMLVideoElement) {
    const w = v.videoWidth;
    const h = v.videoHeight;
    const ar = w / h;
    // Hands always come from the camera image itself, so the backdrop can never cut fingers out of what's tracked.
    let hands = this.hands!.detectForVideo(v, nextTimestamp()).landmarks ?? [];
    let src: HTMLVideoElement | HTMLCanvasElement = v;
    if (this.backgroundActive && this.segment(v)) {
      // "Hands" found in the background (posters, clutter) are dropped: a signer's palm is on their body mask,
      // or at least within signing space around their shoulders (an outstretched arm the mask missed).
      hands = hands.filter((lm) => Math.max(...PALM.map((j) => this.alphaAt(lm[j].x, lm[j].y))) >= 0.2 || this.inSigningSpace(lm[0], ar));
      src = this.compose(v, w, h, hands);
      if (this.n % 20 === 0) this.sampleColours(v, hands, ar);
    }
    this.n++;
    // Body and face are read from the clean image: people behind the signer can't be picked up.
    if (this.pose && this.n % 2 === 0) {
      const b = bodyFromPose(this.pose.detectForVideo(src, nextTimestamp()));
      if (b) {
        this.body = b;
        this.bodyAge = 0;
      }
    }
    if (++this.bodyAge > 20) this.body = null;
    if (this.opts.face && this.faceLm && this.n % 2 === 1) this.face = faceSample(this.faceLm.detectForVideo(src, nextTimestamp()));
    if (this.n % 15 === 1) this.light = this.measureLight(v);
    const raw = landmarksToRaw(hands, this.body, ar);
    const ov = this.opts.overlay;
    if (ov) {
      if (ov.width !== w || ov.height !== h) [ov.width, ov.height] = [w, h];
      const ctx = ov.getContext("2d");
      if (ctx) drawSkeleton(ctx, raw, this.body, this.opts.color);
    }
    this.opts.onFrame(raw, {
      quality: { light: this.light, framing: framingOf(this.body, ar), hands: hands.length },
      face: this.opts.face ? this.face : null,
      body: this.body,
    });
  }

  private inSigningSpace(p: NormalizedLandmark, ar: number) {
    const b = this.body;
    if (!b) return false;
    const sw = Math.max(Math.hypot((b[0] - b[2]) * ar, b[1] - b[3]), 0.9 * BODY_RATIO * Math.abs(b[5] - (b[1] + b[3]) / 2));
    return Math.hypot((p.x - (b[0] + b[2]) / 2) * ar, p.y - (b[1] + b[3]) / 2) < 2.5 * sw;
  }

  private alphaAt(x: number, y: number) {
    if (!this.alpha || x < 0 || x >= 1 || y < 0 || y >= 1) return 0;
    return this.alpha[((y * this.mh) | 0) * this.mw + ((x * this.mw) | 0)];
  }

  /** Person mask with a soft edge and a short hold: a hand moving fast is often missed for a frame or two. */
  private segment(v: HTMLVideoElement) {
    let got = false;
    this.seg!.segmentForVideo(v, nextTimestamp(), (r) => {
      const ms = r.confidenceMasks ?? [];
      const m = ms[0];
      if (!m) return;
      const bgFirst = ms.length > 1; // several masks = per category, background first
      const f = m.getAsFloat32Array();
      if (!this.alpha || m.width !== this.mw || m.height !== this.mh) {
        [this.mw, this.mh] = [m.width, m.height];
        this.alpha = new Float32Array(this.mw * this.mh);
      }
      const A = this.alpha;
      for (let i = 0; i < f.length; i++) {
        const p = bgFirst ? 1 - f[i] : f[i];
        const a = p <= 0.12 ? 0 : p >= 0.45 ? 1 : (p - 0.12) / 0.33;
        A[i] = Math.max(a, A[i] * 0.6);
      }
      got = true;
    });
    return got;
  }

  private target(): RGB {
    return (BACKDROPS.find((b) => b.id === this.bdId) ?? BACKDROPS[0]).rgb;
  }

  private compose(v: HTMLVideoElement, w: number, h: number, hands: NormalizedLandmark[][]): HTMLCanvasElement {
    const out = this.opts.composite!;
    if (out.width !== w || out.height !== h) [out.width, out.height] = [w, h];
    const octx = out.getContext("2d")!;
    const t = this.target();
    for (let i = 0; i < 3; i++) this.bdRgb[i] += (t[i] - this.bdRgb[i]) * 0.12; // ease to a new colour
    octx.fillStyle = `rgb(${this.bdRgb.map(Math.round).join(",")})`;
    octx.fillRect(0, 0, w, h);

    // Mask = person confidence plus the tracked hands, drawn as thick strokes along every finger, so the
    // segmenter can never erase fingers (it often does: they're thin and move fast).
    if (!this.maskCv || this.maskCv.width !== this.mw || this.maskCv.height !== this.mh) {
      this.maskCv = document.createElement("canvas");
      [this.maskCv.width, this.maskCv.height] = [this.mw, this.mh];
      this.maskCtx = this.maskCv.getContext("2d")!;
      this.maskImg = this.maskCtx.createImageData(this.mw, this.mh);
      this.maskImg.data.fill(255);
    }
    const d = this.maskImg!.data;
    const A = this.alpha!;
    for (let i = 0; i < A.length; i++) d[i * 4 + 3] = A[i] * 255;
    const m = this.maskCtx!;
    m.putImageData(this.maskImg!, 0, 0);
    if (hands.length) {
      m.save();
      m.setTransform(this.mw / w, 0, 0, this.mh / h, 0, 0); // draw in video pixels
      m.fillStyle = m.strokeStyle = "#fff";
      m.lineCap = m.lineJoin = "round";
      for (const lm of hands) {
        const P = lm.map((p) => [p.x * w, p.y * h] as const);
        const palm = Math.hypot(P[0][0] - P[9][0], P[0][1] - P[9][1]);
        m.lineWidth = Math.max(8, palm * 0.45);
        m.beginPath();
        for (const [a, b] of CONNECTIONS) {
          m.moveTo(P[a][0], P[a][1]);
          m.lineTo(P[b][0], P[b][1]);
        }
        m.stroke();
        m.beginPath();
        PALM.forEach((j, k) => (k ? m.lineTo(P[j][0], P[j][1]) : m.moveTo(P[j][0], P[j][1])));
        m.closePath();
        m.fill();
        for (const j of TIPS) {
          m.beginPath();
          m.arc(P[j][0], P[j][1], Math.max(5, palm * 0.3), 0, Math.PI * 2);
          m.fill();
        }
      }
      m.restore();
    }

    // Signer = camera image through the (smoothly upscaled) mask, on top of the backdrop. All GPU canvas ops.
    if (!this.person) {
      this.person = document.createElement("canvas");
      this.pctx = this.person.getContext("2d")!;
    }
    if (this.person.width !== w || this.person.height !== h) [this.person.width, this.person.height] = [w, h];
    const p = this.pctx!;
    p.globalCompositeOperation = "copy";
    p.imageSmoothingEnabled = true;
    p.imageSmoothingQuality = "high";
    p.drawImage(this.maskCv, 0, 0, w, h);
    p.globalCompositeOperation = "source-in";
    p.drawImage(v, 0, 0, w, h);
    p.globalCompositeOperation = "source-over";
    octx.drawImage(this.person, 0, 0);
    return out;
  }

  /** Samples skin (palms, cheeks) and clothing (chest) colours, then picks a backdrop that contrasts with both. */
  private sampleColours(v: HTMLVideoElement, hands: NormalizedLandmark[][], ar: number) {
    const [W, H] = [96, 72];
    if (!this.colours) {
      const c = document.createElement("canvas");
      [c.width, c.height] = [W, H];
      this.colours = c.getContext("2d", { willReadFrequently: true })!;
    }
    this.colours.drawImage(v, 0, 0, W, H);
    const d = this.colours.getImageData(0, 0, W, H).data;
    const px = (x: number, y: number): RGB | null => {
      if (x < 0 || x >= 1 || y < 0 || y >= 1) return null;
      const i = (((y * H) | 0) * W + ((x * W) | 0)) * 4;
      return [d[i], d[i + 1], d[i + 2]];
    };
    const nearHand = (x: number, y: number) =>
      hands.some((lm) => {
        const r = Math.hypot(lm[0].x - lm[9].x, lm[0].y - lm[9].y) * 0.8;
        return lm.some((p) => Math.hypot(p.x - x, p.y - y) < r);
      });
    const skin: RGB[] = [];
    const cloth: RGB[] = [];
    for (const lm of hands) {
      // Palm centre and the base of each finger: skin, rarely a sleeve or a ring.
      const cx = [0, 5, 9, 13, 17].reduce((s, j) => s + lm[j].x, 0) / 5;
      const cy = [0, 5, 9, 13, 17].reduce((s, j) => s + lm[j].y, 0) / 5;
      for (const [x, y] of [[cx, cy], ...[5, 9, 13, 17].map((j) => [(lm[j].x + cx) / 2, (lm[j].y + cy) / 2])]) {
        const c = px(x, y);
        if (c) skin.push(c);
      }
    }
    const b = this.body;
    if (b) {
      const midX = (b[0] + b[2]) / 2;
      const midY = (b[1] + b[3]) / 2;
      // Body width in frame-width units; the neck-height estimate keeps it right when turned sideways.
      const sx = Math.max(Math.abs(b[0] - b[2]), (0.9 * BODY_RATIO * Math.abs(b[5] - midY)) / ar);
      for (const dx of [-0.12, 0.12]) {
        const [x, y] = [b[4] + dx * sx, b[5] + 0.02];
        const c = px(x, y);
        if (c && this.alphaAt(x, y) > 0.6 && !nearHand(x, y)) skin.push(c);
      }
      for (let i = 0; i < 5; i++) {
        for (let j = 0; j < 4; j++) {
          const x = midX + (i / 4 - 0.5) * 0.6 * sx;
          const y = midY + (0.25 + (j / 3) * 0.6) * sx * ar;
          const c = px(x, y);
          if (c && this.alphaAt(x, y) > 0.7 && !nearHand(x, y)) cloth.push(c);
        }
      }
    } else {
      for (let i = 0; i < 5; i++) {
        for (let j = 0; j < 3; j++) {
          const [x, y] = [0.35 + i * 0.075, 0.75 + j * 0.09];
          const c = px(x, y);
          if (c && this.alphaAt(x, y) > 0.7 && !nearHand(x, y)) cloth.push(c);
        }
      }
    }
    const mix = (old: RGB | null, now: RGB | null): RGB | null =>
      now ? (old ? (old.map((o, k) => o * 0.6 + now[k] * 0.4) as RGB) : now) : old;
    this.skin = mix(this.skin, medianColour(skin));
    this.cloth = mix(this.cloth, cloth.length >= 4 ? medianColour(cloth) : null);
    this.pickBackdrop();
  }

  private pickBackdrop() {
    if (this.bdChoice === "auto" && !this.locked && (this.skin || this.cloth)) {
      const ranked = rankBackdrops(this.skin, this.cloth);
      const cur = ranked.find((r) => r.id === this.bdId);
      // Switch only for a clear improvement, so the backdrop doesn't flicker between close options.
      if (ranked[0].id !== this.bdId && (!cur || ranked[0].score > cur.score * 1.12 + 0.02)) this.bdId = ranked[0].id;
    }
    const bd = BACKDROPS.find((x) => x.id === this.bdId) ?? BACKDROPS[0];
    const info: BackdropInfo = {
      auto: this.bdChoice === "auto",
      id: bd.id,
      name: bd.name,
      rgb: bd.rgb,
      shirt: this.cloth ? colourName(this.cloth) : null,
      lowShirtContrast: !!(this.skin && this.cloth && contrast(this.skin, this.cloth) < LOW_CONTRAST),
    };
    const key = JSON.stringify(info);
    if (key !== this.lastInfo) {
      this.lastInfo = key;
      this.opts.onBackdrop?.(info);
    }
  }

  private measureLight(v: HTMLVideoElement): Quality["light"] {
    if (!this.probe) {
      const c = document.createElement("canvas");
      [c.width, c.height] = [32, 24];
      this.probe = c.getContext("2d", { willReadFrequently: true })!;
    }
    this.probe.drawImage(v, 0, 0, 32, 24);
    const d = this.probe.getImageData(0, 0, 32, 24).data;
    let s = 0;
    for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    const lum = s / (d.length / 4) / 255;
    return lum < 0.22 ? "dark" : lum > 0.88 ? "bright" : "ok";
  }
}

// ───────────────────────── Camera ─────────────────────────

export function openCamera(facingMode: "user" | "environment" = "user") {
  return navigator.mediaDevices.getUserMedia({ video: { facingMode, width: 640, height: 480 }, audio: false });
}

/** Whether the browser will open the camera without asking (permission already granted). */
export async function cameraAllowed() {
  try {
    return (await navigator.permissions.query({ name: "camera" as PermissionName })).state === "granted";
  } catch {
    return false;
  }
}

/** Keeps a camera preview running across tab switches. While a page is hidden, browsers pause its video and
 *  some (Safari, iOS, Chrome on Android) end the camera track. When the page is visible again this replays a
 *  paused preview, or calls `reopen` once if the track ended. Returns a cleanup function. */
export function keepCameraAlive(video: HTMLVideoElement, stream: MediaStream, reopen: () => void) {
  let done = false;
  const check = () => {
    if (done || document.visibilityState !== "visible") return;
    const t = stream.getVideoTracks()[0];
    if (!t || t.readyState === "ended") {
      done = true;
      reopen();
      return;
    }
    if (video.srcObject !== stream) video.srcObject = stream;
    if (video.paused) video.play().catch(() => {});
  };
  const tracks = stream.getVideoTracks();
  tracks.forEach((t) => {
    t.addEventListener("ended", check);
    t.addEventListener("unmute", check);
  });
  document.addEventListener("visibilitychange", check);
  window.addEventListener("pageshow", check);
  window.addEventListener("focus", check);
  video.addEventListener("pause", check);
  const iv = setInterval(check, 2000); // some browsers resume without firing any event
  return () => {
    done = true;
    clearInterval(iv);
    tracks.forEach((t) => {
      t.removeEventListener("ended", check);
      t.removeEventListener("unmute", check);
    });
    document.removeEventListener("visibilitychange", check);
    window.removeEventListener("pageshow", check);
    window.removeEventListener("focus", check);
    video.removeEventListener("pause", check);
  };
}

// ───────────────────────── Offline: landmarks from a stored clip ─────────────────────────

/** Steps through a CORS-enabled clip by seeking (~12 fps; works in background tabs) and returns raw frames. */
export async function rawFromClip(url: string, onProgress?: (frames: number) => void, fps = 12): Promise<RawFrame[]> {
  const [hands, pose] = await Promise.all([loadHands(), loadPose().catch(() => undefined)]);
  const v = document.createElement("video");
  v.crossOrigin = "anonymous";
  v.muted = true;
  v.playsInline = true;
  v.preload = "auto";
  v.style.cssText = "position:fixed;left:-9999px;top:0;width:640px;height:360px;";
  document.body.appendChild(v);
  v.src = url;
  try {
    await new Promise<void>((res, rej) => {
      v.onloadeddata = () => res();
      v.onerror = () => rej(new Error("Could not load the clip for hand tracking."));
    });
    // MediaRecorder webm files often report Infinity duration until seeked to the end.
    if (!Number.isFinite(v.duration)) {
      await new Promise<void>((res) => {
        v.ondurationchange = () => Number.isFinite(v.duration) && res();
        v.currentTime = 1e6;
        setTimeout(res, 3000);
      });
    }
    const duration = Number.isFinite(v.duration) ? v.duration : 5;
    const frames: RawFrame[] = [];
    const ar = (v.videoWidth || 4) / (v.videoHeight || 3);
    for (let t = 0; t < duration; t += 1 / fps) {
      await new Promise<void>((res) => {
        v.onseeked = () => res();
        v.currentTime = t;
      });
      const hr = hands.detectForVideo(v, nextTimestamp(1000 / fps));
      const body = pose ? bodyFromPose(pose.detectForVideo(v, nextTimestamp(1))) : null;
      const raw = handsToRaw(hr, body, ar);
      if (raw) {
        frames.push(raw);
        onProgress?.(frames.length);
      }
    }
    return frames;
  } finally {
    v.remove();
  }
}
