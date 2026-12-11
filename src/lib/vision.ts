"use client";

// Browser landmark source for the recognition engine: MediaPipe hands + body + face, an optional
// virtual background (person segmentation), and live capture-quality checks.

import type {
  FaceLandmarker,
  FaceLandmarkerResult,
  HandLandmarker,
  HandLandmarkerResult,
  ImageSegmenter,
  PoseLandmarker,
  PoseLandmarkerResult,
} from "@mediapipe/tasks-vision";
import type { FaceSample, RawFrame } from "./engine";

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

/** Load once, GPU first, CPU fallback (older phones), retry after a network failure. */
function cached<T>(make: (d: Delegate) => Promise<T>) {
  let p: Promise<T> | null = null;
  return () => {
    p ??= make("GPU").catch(() => make("CPU"));
    p.catch(() => (p = null));
    return p;
  };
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
  if ((ls.visibility ?? 1) < 0.5 || (rs.visibility ?? 1) < 0.5) return null;
  return [ls.x, ls.y, rs.x, rs.y, nose.x, nose.y];
}

export function handsToRaw(res: HandLandmarkerResult, body: number[] | null, ar: number): RawFrame | null {
  if (!res.landmarks?.length) return null;
  return { h: res.landmarks.slice(0, 2).map((lm) => lm.flatMap((p) => [p.x, p.y, p.z])), b: body, ar };
}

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
  const sw = Math.hypot((body[0] - body[2]) * ar, body[1] - body[3]) / ar; // fraction of frame width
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

export type PipelineOptions = {
  video: HTMLVideoElement;
  overlay?: HTMLCanvasElement | null;
  /** Canvas that shows the signer on a plain background when `background` is on. */
  composite?: HTMLCanvasElement | null;
  background?: boolean;
  face?: boolean;
  color?: string;
  onFrame: (raw: RawFrame | null, info: FrameInfo) => void;
};

const BG: [number, number, number] = [232, 236, 243];

export class VisionPipeline {
  private stopped = false;
  private raf = 0;
  private last = -1;
  private n = 0;
  private body: number[] | null = null;
  private bodyAge = 99;
  private face: FaceSample | null = null;
  private light: Quality["light"] = "ok";
  private hands?: HandLandmarker;
  private pose?: PoseLandmarker;
  private faceLm?: FaceLandmarker;
  private seg?: ImageSegmenter;
  private work?: HTMLCanvasElement;
  private wctx?: CanvasRenderingContext2D;
  private probe?: CanvasRenderingContext2D;

  constructor(private opts: PipelineOptions) {}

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
      } catch (e) {
        console.warn("vision frame failed", e);
      }
    }
    this.raf = requestAnimationFrame(this.loop);
  };

  private process(v: HTMLVideoElement) {
    const w = v.videoWidth;
    const h = v.videoHeight;
    const ar = w / h;
    // Virtual background: detect on the signer alone, so people/clutter behind them can't be mistaken for hands.
    const src: HTMLVideoElement | HTMLCanvasElement = this.backgroundActive ? this.compose(v, w, h) : v;
    const hr = this.hands!.detectForVideo(src, nextTimestamp());
    this.n++;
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
    const raw = handsToRaw(hr, this.body, ar);
    const ov = this.opts.overlay;
    if (ov) {
      if (ov.width !== w) [ov.width, ov.height] = [w, h];
      const ctx = ov.getContext("2d");
      if (ctx) drawSkeleton(ctx, raw, this.body, this.opts.color);
    }
    this.opts.onFrame(raw, {
      quality: { light: this.light, framing: framingOf(this.body, ar), hands: hr.landmarks?.length ?? 0 },
      face: this.opts.face ? this.face : null,
      body: this.body,
    });
  }

  private compose(v: HTMLVideoElement, w: number, h: number): HTMLCanvasElement {
    const out = this.opts.composite!;
    if (out.width !== w) [out.width, out.height] = [w, h];
    if (!this.work) {
      this.work = document.createElement("canvas");
      this.wctx = this.work.getContext("2d", { willReadFrequently: true })!;
    }
    if (this.work.width !== w) [this.work.width, this.work.height] = [w, h];
    const ctx = this.wctx!;
    ctx.drawImage(v, 0, 0, w, h);
    const img = ctx.getImageData(0, 0, w, h);
    let mask: Float32Array | null = null;
    let mw = 0;
    let mh = 0;
    let bgIsFirst = false;
    this.seg!.segmentForVideo(v, nextTimestamp(), (r) => {
      const ms = r.confidenceMasks ?? [];
      // One mask = person confidence; several = per-category with background first.
      const m = ms[0];
      bgIsFirst = ms.length > 1;
      if (m) {
        mask = m.getAsFloat32Array().slice();
        mw = m.width;
        mh = m.height;
      }
    });
    if (mask) {
      const M = mask as Float32Array;
      const d = img.data;
      const sx = mw / w;
      const sy = mh / h;
      for (let y = 0; y < h; y++) {
        const my = Math.min(mh - 1, (y * sy) | 0) * mw;
        for (let x = 0; x < w; x++) {
          let p = M[my + Math.min(mw - 1, (x * sx) | 0)];
          if (bgIsFirst) p = 1 - p;
          const a = p <= 0.25 ? 0 : p >= 0.6 ? 1 : (p - 0.25) / 0.35; // soft edge keeps fast-moving hands
          if (a < 1) {
            const i = (y * w + x) * 4;
            d[i] = d[i] * a + BG[0] * (1 - a);
            d[i + 1] = d[i + 1] * a + BG[1] * (1 - a);
            d[i + 2] = d[i + 2] * a + BG[2] * (1 - a);
          }
        }
      }
    }
    out.getContext("2d")!.putImageData(img, 0, 0);
    return out;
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
