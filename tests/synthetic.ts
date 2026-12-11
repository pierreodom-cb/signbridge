// Synthetic signs for tests: a procedurally generated hand (no one's real data) moved along a path.
import type { RawFrame } from "../src/lib/engine.ts";

type V3 = [number, number, number];
export const AR = 4 / 3;
/** Shoulders and nose of a signer facing the camera: [lsx, lsy, rsx, rsy, nx, ny]. */
export const FRONT_BODY = [0.4, 0.55, 0.6, 0.55, 0.5, 0.4];
/** The same signer turned 90°: shoulders nearly on top of each other. */
export const SIDE_BODY = [0.49, 0.55, 0.51, 0.56, 0.47, 0.4];

/** 21 hand landmarks (MediaPipe order), fingers up, folded by `curl` (0 = open hand, 1 = fist). */
export function hand(cx: number, cy: number, curl: number, palm = 0.07): number[] {
  const pts: V3[] = new Array(21);
  pts[0] = [0, 0, 0];
  const bases: [number, number, number][] = [[5, -0.3, -0.95], [9, -0.05, -1], [13, 0.2, -0.95], [17, 0.42, -0.85]];
  for (const [b, mx, my] of bases) {
    let p: V3 = [mx, my, 0];
    pts[b] = p;
    let ang = 0;
    for (let k = 1; k <= 3; k++) {
      ang += curl * 1.4;
      const len = 0.38 - k * 0.05;
      p = [p[0], p[1] - len * Math.cos(ang), p[2] - len * Math.sin(ang)];
      pts[b + k] = p;
    }
  }
  pts[1] = [-0.35, -0.2, 0];
  pts[2] = [-0.6, -0.4, 0];
  pts[3] = [-0.75 + curl * 0.3, -0.6, -curl * 0.2];
  pts[4] = [-0.85 + curl * 0.5, -0.8, -curl * 0.3];
  return pts.flatMap(([x, y, z]) => [cx + (x * palm) / AR, cy + y * palm, z * palm]);
}

/** One sign: a hand of the given shape moving from `from` to `to` (image coordinates). */
export function sign(from: [number, number], to: [number, number], curl: number, frames = 20, body = FRONT_BODY): RawFrame[] {
  return Array.from({ length: frames }, (_, i) => {
    const t = i / (frames - 1);
    return { h: [hand(from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, curl)], b: body, ar: AR };
  });
}

/** Four signs that differ in one parameter each from OPEN_CHEST. */
export const SIGNS = {
  OPEN_CHEST: sign([0.45, 0.7], [0.58, 0.7], 0), // open hand, chest, moving across
  OPEN_FACE: sign([0.45, 0.38], [0.58, 0.38], 0), // same, at the face: location differs
  FIST_CHEST: sign([0.45, 0.7], [0.58, 0.7], 0.9), // fist at the chest: handshape differs
  OPEN_CHEST_UP: sign([0.5, 0.78], [0.5, 0.6], 0), // open hand rising: movement differs
};
