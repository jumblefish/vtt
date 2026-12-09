/* Uploaded-image optimisation planning: scaling, format, transparency. */

import test from "node:test";
import assert from "node:assert/strict";

import {
  MAP_MAX_EDGE,
  OVERLAY_MAX_EDGE,
  PORTRAIT_MAX_EDGE,
  ENCODE_QUALITY,
  KEEP_ORIGINAL_MAX_CHARS,
  fitWithin,
  planImage,
  chooseImageFormat,
  typeHasAlphaChannel,
  hasTransparentPixels,
  encodingIsWorthKeeping,
} from "../src/image-optimizer.js";

test("the documented limits are 4096 for maps and overlays, 512 for portraits", () => {
  assert.equal(MAP_MAX_EDGE, 4096);
  assert.equal(OVERLAY_MAX_EDGE, 4096);
  assert.equal(PORTRAIT_MAX_EDGE, 512);
  assert.equal(ENCODE_QUALITY, 0.85);
  assert.equal(KEEP_ORIGINAL_MAX_CHARS, 1_600_000);
});

/* --------------------------------------------------------------------------
   Proportional fitting
   -------------------------------------------------------------------------- */

test("images already inside the limit keep their exact dimensions", () => {
  assert.deepEqual(fitWithin(800, 600, 4096), { width: 800, height: 600, scaled: false });
  assert.deepEqual(fitWithin(4096, 4096, 4096), { width: 4096, height: 4096, scaled: false });
  assert.deepEqual(fitWithin(512, 900, 512), { width: 291, height: 512, scaled: true });
});

test("oversized images scale by the longest edge and keep their proportion", () => {
  assert.deepEqual(fitWithin(5000, 2500, 4096), { width: 4096, height: 2048, scaled: true });
  assert.deepEqual(fitWithin(2500, 5000, 4096), { width: 2048, height: 4096, scaled: true });
  assert.deepEqual(fitWithin(9000, 9000, 4096), { width: 4096, height: 4096, scaled: true });
  assert.deepEqual(fitWithin(10000, 10, 4096), { width: 4096, height: 4, scaled: true });
  assert.deepEqual(fitWithin(4097, 4096, 4096), { width: 4096, height: 4095, scaled: true });
  assert.deepEqual(fitWithin(900, 900, 512), { width: 512, height: 512, scaled: true });
});

test("the fitted aspect ratio stays within one pixel of the original", () => {
  for (const [width, height] of [[5000, 3333], [3333, 5000], [4097, 17], [8192, 3000], [513, 512]]) {
    const fit = fitWithin(width, height, 4096);
    const original = width / height;
    const fitted = fit.width / fit.height;
    const relativeError = Math.abs(original - fitted) / original;
    assert.ok(relativeError <= 0.01, `${width}x${height} -> ${fit.width}x${fit.height} (${relativeError})`);
    assert.ok(fit.width <= 4096 && fit.height <= 4096);
  }
});

test("unusable dimensions fall back to a 1x1 result", () => {
  for (const [width, height] of [[0, 100], [100, 0], [-5, 10], [Number.NaN, 10], [10, Infinity]]) {
    assert.deepEqual(fitWithin(width, height, 4096), { width: 1, height: 1, scaled: false });
  }
  assert.deepEqual(fitWithin(100, 100, 0), { width: 1, height: 1, scaled: false });
});

/* --------------------------------------------------------------------------
   Planning
   -------------------------------------------------------------------------- */

test("normal uploads are left alone", () => {
  const plan = planImage({ width: 800, height: 600, bytes: 200_000, maxEdge: 4096 });
  assert.equal(plan.optimize, false);
  assert.equal(plan.resized, false);
  assert.equal(plan.reason, "unchanged");
});

test("oversized uploads are planned for a resize", () => {
  const plan = planImage({ width: 6000, height: 3000, bytes: 900_000, maxEdge: MAP_MAX_EDGE });
  assert.equal(plan.optimize, true);
  assert.equal(plan.resized, true);
  assert.equal(plan.reason, "resized");
  assert.deepEqual([plan.width, plan.height], [4096, 2048]);
});

test("heavy images inside the limit are recompressed without resizing", () => {
  const plan = planImage({
    width: 1200,
    height: 900,
    bytes: KEEP_ORIGINAL_MAX_CHARS + 1,
    maxEdge: MAP_MAX_EDGE,
  });
  assert.equal(plan.optimize, true);
  assert.equal(plan.resized, false);
  assert.equal(plan.reason, "compressed");
});

test("the heavy threshold is exclusive", () => {
  const plan = planImage({
    width: 1200,
    height: 900,
    bytes: KEEP_ORIGINAL_MAX_CHARS,
    maxEdge: MAP_MAX_EDGE,
  });
  assert.equal(plan.optimize, false);
});

test("portrait planning uses the 512 edge", () => {
  const plan = planImage({ width: 1024, height: 768, bytes: 100_000, maxEdge: PORTRAIT_MAX_EDGE });
  assert.equal(plan.resized, true);
  assert.deepEqual([plan.width, plan.height], [512, 384]);
});

/* --------------------------------------------------------------------------
   Encoding choice
   -------------------------------------------------------------------------- */

test("opaque images use WebP, or JPEG when WebP is unavailable", () => {
  assert.deepEqual(chooseImageFormat({ hasAlpha: false, webpSupported: true }), {
    mime: "image/webp", quality: 0.85, preservesAlpha: false,
  });
  assert.deepEqual(chooseImageFormat({ hasAlpha: false, webpSupported: false }), {
    mime: "image/jpeg", quality: 0.85, preservesAlpha: false,
  });
});

test("transparent images never become JPEG", () => {
  assert.deepEqual(chooseImageFormat({ hasAlpha: true, webpSupported: true }), {
    mime: "image/webp", quality: 0.85, preservesAlpha: true,
  });
  assert.deepEqual(chooseImageFormat({ hasAlpha: true, webpSupported: false }), {
    mime: "image/png", quality: undefined, preservesAlpha: true,
  });
});

test("JPEG uploads skip the alpha scan", () => {
  assert.equal(typeHasAlphaChannel("image/jpeg"), false);
  assert.equal(typeHasAlphaChannel("image/jpg"), false);
  for (const mime of ["image/png", "image/webp", "image/gif", "image/avif"]) {
    assert.equal(typeHasAlphaChannel(mime), true, mime);
  }
});

/* --------------------------------------------------------------------------
   Transparency scan
   -------------------------------------------------------------------------- */

test("the alpha scan finds fully and partially transparent pixels", () => {
  const opaque = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255]);
  assert.equal(hasTransparentPixels(opaque), false);

  const clear = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 0]);
  assert.equal(hasTransparentPixels(clear), true);

  const soft = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 254]);
  assert.equal(hasTransparentPixels(soft), true);
});

test("the alpha scan ignores missing data and RGB values", () => {
  assert.equal(hasTransparentPixels(null), false);
  assert.equal(hasTransparentPixels(undefined), false);
  assert.equal(hasTransparentPixels(new Uint8ClampedArray(0)), false);
  assert.equal(hasTransparentPixels(new Uint8ClampedArray([0, 0, 0, 255])), false);
});

/* --------------------------------------------------------------------------
   Worth keeping?
   -------------------------------------------------------------------------- */

test("a re-encode is kept only when it shrinks or a resize happened", () => {
  assert.equal(encodingIsWorthKeeping({ originalChars: 1000, encodedChars: 800, resized: false }), true);
  assert.equal(encodingIsWorthKeeping({ originalChars: 1000, encodedChars: 1000, resized: false }), false);
  assert.equal(encodingIsWorthKeeping({ originalChars: 1000, encodedChars: 1200, resized: false }), false);
  assert.equal(encodingIsWorthKeeping({ originalChars: 1000, encodedChars: 1200, resized: true }), true);
});
