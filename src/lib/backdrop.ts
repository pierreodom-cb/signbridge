// Picks a virtual-background colour that stands out from the signer's skin and clothing, so hands and
// arms keep a clear edge against the backdrop (the reason interpreters wear solid colours that contrast
// with their skin). Pure functions: no DOM.

export type RGB = [number, number, number];

export type Backdrop = { id: string; name: string; rgb: RGB };

export const BACKDROPS: Backdrop[] = [
  { id: "white", name: "soft white", rgb: [236, 238, 242] },
  { id: "sky", name: "sky blue", rgb: [150, 198, 235] },
  { id: "sand", name: "sand", rgb: [214, 190, 150] },
  { id: "green", name: "green", rgb: [36, 140, 76] },
  { id: "teal", name: "teal", rgb: [0, 118, 122] },
  { id: "blue", name: "blue", rgb: [38, 92, 196] },
  { id: "plum", name: "plum", rgb: [96, 46, 104] },
  { id: "navy", name: "navy", rgb: [22, 38, 84] },
  { id: "charcoal", name: "charcoal", rgb: [40, 44, 52] },
];

const lin = (c: number) => {
  c /= 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

/** sRGB → OKLab (perceptually even colour space). */
export function oklab([R, G, B]: RGB): [number, number, number] {
  const [r, g, b] = [lin(R), lin(G), lin(B)];
  const l = Math.cbrt(0.4122214708 * r + 0.5363020237 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** How easily two colours are told apart. Lightness counts more: edges are found mostly in brightness. */
export function contrast(x: RGB, y: RGB) {
  const [L1, a1, b1] = oklab(x);
  const [L2, a2, b2] = oklab(y);
  return Math.hypot(1.6 * (L1 - L2), a1 - a2, b1 - b2);
}

/** Below this, skin and clothing blur together for the camera (hands in front of the chest). */
export const LOW_CONTRAST = 0.16;

export type BackdropScore = Backdrop & { score: number };

/** Rank backdrops by their worst-case contrast with skin and clothing, favouring skin (the hands). */
export function rankBackdrops(skin: RGB | null, cloth: RGB | null): BackdropScore[] {
  return BACKDROPS.map((bd) => {
    const ds = skin ? contrast(bd.rgb, skin) : null;
    const dc = cloth ? contrast(bd.rgb, cloth) : null;
    const [, a, b] = oklab(bd.rgb);
    let score = ds === null && dc === null ? 0 : Math.min(ds ?? Infinity, dc ?? Infinity) + 0.3 * (ds ?? dc ?? 0);
    score -= 0.05 * Math.hypot(a, b); // calmer colours win ties
    return { ...bd, score };
  }).sort((p, q) => q.score - p.score);
}

/** Plain colour name for a garment ("grey", "navy", "dark green"...). */
export function colourName(rgb: RGB): string {
  const [L, a, b] = oklab(rgb);
  const C = Math.hypot(a, b);
  if (C < 0.035) return L < 0.3 ? "black" : L < 0.5 ? "dark grey" : L < 0.72 ? "grey" : L < 0.9 ? "light grey" : "white";
  const h = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  let hue =
    h < 15 || h >= 345 ? "pink" : h < 45 ? "red" : h < 75 ? "orange" : h < 115 ? "yellow" : h < 165 ? "green" : h < 205 ? "teal" : h < 275 ? "blue" : "purple";
  if ((hue === "orange" || hue === "yellow") && L < 0.6) hue = "brown";
  else if (hue === "red" && L < 0.4) hue = "maroon";
  else if ((hue === "orange" || hue === "yellow") && C < 0.08 && L > 0.7) hue = "beige";
  else if (hue === "blue" && L < 0.4) hue = "navy";
  else if (L < 0.45) hue = `dark ${hue}`;
  else if (L > 0.82) hue = `light ${hue}`;
  return hue;
}

/** Per-channel median of colour samples (robust to a few stray pixels). */
export function medianColour(xs: RGB[]): RGB | null {
  if (!xs.length) return null;
  const med = (i: number) => {
    const s = xs.map((x) => x[i]).sort((p, q) => p - q);
    return s[s.length >> 1];
  };
  return [med(0), med(1), med(2)];
}
