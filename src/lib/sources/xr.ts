// Experimental landmark source for VR/AR headsets (WebXR Hand Input, e.g. Meta Quest browser).
// Converts the wearer's tracked hand joints into the engine's RawFrame, so the same recognizer can caption
// someone signing *inside* a headset (their avatar's hands are their real hands). Not yet tested on hardware.

import type { RawFrame } from "../engine";

// MediaPipe's 21 landmark order, expressed as WebXR joint names.
const JOINTS = [
  "wrist",
  "thumb-metacarpal", "thumb-phalanx-proximal", "thumb-phalanx-distal", "thumb-tip",
  "index-finger-phalanx-proximal", "index-finger-phalanx-intermediate", "index-finger-phalanx-distal", "index-finger-tip",
  "middle-finger-phalanx-proximal", "middle-finger-phalanx-intermediate", "middle-finger-phalanx-distal", "middle-finger-tip",
  "ring-finger-phalanx-proximal", "ring-finger-phalanx-intermediate", "ring-finger-phalanx-distal", "ring-finger-tip",
  "pinky-finger-phalanx-proximal", "pinky-finger-phalanx-intermediate", "pinky-finger-phalanx-distal", "pinky-finger-tip",
] as const;

type Vec = { x: number; y: number; z: number };
type Pose = { transform: { position: Vec; orientation: Vec & { w: number } } };
/** Minimal structural types, so this compiles without the WebXR DOM typings. */
type XRFrameLike = { getJointPose?: (joint: unknown, space: unknown) => Pose | null | undefined; getViewerPose: (space: unknown) => Pose | null | undefined };
type XRHandLike = { get: (name: string) => unknown };

/** Expresses a world-space point in the viewer's (head's) frame: translate, then rotate by the inverse
 *  orientation (v' = v + w·t + q×t with t = 2·q×v, using the conjugate quaternion). */
function toHead(v: Vec, head: Pose): Vec {
  const { position: p, orientation: o } = head.transform;
  const x = v.x - p.x;
  const y = v.y - p.y;
  const z = v.z - p.z;
  const [qx, qy, qz, qw] = [-o.x, -o.y, -o.z, o.w];
  const tx = 2 * (qy * z - qz * y);
  const ty = 2 * (qz * x - qx * z);
  const tz = 2 * (qx * y - qy * x);
  return {
    x: x + qw * tx + (qy * tz - qz * ty),
    y: y + qw * ty + (qz * tx - qx * tz),
    z: z + qw * tz + (qx * ty - qy * tx),
  };
}

/** A virtual camera 1.2 m in front of the wearer, looking back at them (like a phone pointed at a signer).
 *  Head-relative metres → image-normalised coordinates; shoulders are estimated from the head. */
const SPAN = 1.1; // metres visible across the virtual frame
// Hands further forward are closer to the virtual camera, i.e. smaller (more negative) depth, as in MediaPipe.
const project = (v: Vec): [number, number, number] => [0.5 - v.x / SPAN, 0.35 - v.y / SPAN, v.z / SPAN];

export function rawFromXR(frame: XRFrameLike, hands: XRHandLike[], refSpace: unknown): RawFrame | null {
  const head = frame.getViewerPose(refSpace);
  if (!head || !frame.getJointPose) return null;
  const h: number[][] = [];
  for (const hand of hands) {
    const pts: number[] = [];
    for (const name of JOINTS) {
      const pose = frame.getJointPose(hand.get(name), refSpace);
      if (!pose) break;
      pts.push(...project(toHead(pose.transform.position, head)));
    }
    if (pts.length === 63) h.push(pts);
  }
  if (!h.length) return null;
  // Shoulders ≈ 0.22 m below and ±0.19 m beside the eyes; nose ≈ 0.08 m below.
  const ls = project({ x: 0.19, y: -0.22, z: 0 });
  const rs = project({ x: -0.19, y: -0.22, z: 0 });
  const nose = project({ x: 0, y: -0.08, z: 0 });
  return { h, b: [ls[0], ls[1], rs[0], rs[1], nose[0], nose[1]], ar: 1 };
}
