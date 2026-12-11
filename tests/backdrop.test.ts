import assert from "node:assert/strict";
import { test } from "node:test";
import { colourName, contrast, LOW_CONTRAST, rankBackdrops, type RGB } from "../src/lib/backdrop.ts";

const LIGHT_SKIN: RGB = [224, 178, 156];
const DARK_SKIN: RGB = [108, 72, 52];
const lightness = (c: RGB) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

test("a grey top on light skin gets a dark backdrop", () => {
  assert.ok(lightness(rankBackdrops(LIGHT_SKIN, [128, 128, 130])[0].rgb) < 80);
});

test("a grey top on dark skin gets a light backdrop", () => {
  assert.ok(lightness(rankBackdrops(DARK_SKIN, [128, 128, 130])[0].rgb) > 170);
});

test("hands always stand out, and the top still differs from the backdrop", () => {
  // Hands come first: with dark skin and a white top no colour contrasts strongly with both, so the skin wins.
  for (const skin of [LIGHT_SKIN, DARK_SKIN]) {
    for (const top of [[20, 20, 22], [240, 240, 238], [128, 128, 130], [26, 36, 72], [180, 30, 40]] as RGB[]) {
      const best = rankBackdrops(skin, top)[0];
      assert.ok(contrast(best.rgb, skin) >= 0.4, `${best.name} vs skin ${skin}`);
      assert.ok(contrast(best.rgb, top) >= 0.2, `${best.name} vs top ${top}`);
    }
  }
});

test("garment colours get plain names", () => {
  assert.equal(colourName([128, 128, 130]), "grey");
  assert.equal(colourName([20, 20, 22]), "black");
  assert.equal(colourName([180, 30, 40]), "red");
  assert.equal(colourName([26, 36, 72]), "navy");
});

test("a beige top on light skin is flagged as low contrast", () => {
  assert.ok(contrast(LIGHT_SKIN, [210, 190, 160]) < LOW_CONTRAST);
});
