/* Pure planning for uploaded-image optimisation: no DOM, no canvas, no I/O.

   ui.js owns the canvas and FileReader work; this module decides whether an
   upload needs work, how far to scale it, and which encoding preserves its
   transparency. Everything here is unit-testable under Node. */

export const MAP_MAX_EDGE = 4096;
export const OVERLAY_MAX_EDGE = 4096;
export const PORTRAIT_MAX_EDGE = 512;
export const ENCODE_QUALITY = 0.85;
/** Data-URL characters above which a within-limits image is still re-encoded. */
export const KEEP_ORIGINAL_MAX_CHARS = 1_600_000;

/**
 * Proportional fit inside a square limit. Images already inside the limit keep
 * their exact dimensions; oversized images scale by the longest edge.
 */
export function fitWithin(width, height, maxEdge) {
  const w = Number(width);
  const h = Number(height);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0
    || !Number.isFinite(maxEdge) || maxEdge <= 0) {
    return { width: 1, height: 1, scaled: false };
  }
  const longest = Math.max(w, h);
  if (longest <= maxEdge) {
    return { width: Math.round(w), height: Math.round(h), scaled: false };
  }
  const ratio = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(w * ratio)),
    height: Math.max(1, Math.round(h * ratio)),
    scaled: true,
  };
}

/** Decide whether and how to change an upload. */
export function planImage({ width, height, bytes = 0, maxEdge }) {
  const fit = fitWithin(width, height, maxEdge);
  const heavy = Number(bytes) > KEEP_ORIGINAL_MAX_CHARS;
  if (!fit.scaled && !heavy) {
    return { ...fit, optimize: false, resized: false, reason: "unchanged" };
  }
  return {
    ...fit,
    optimize: true,
    resized: fit.scaled,
    reason: fit.scaled ? "resized" : "compressed",
  };
}

/**
 * Pick an encoding. Transparent images never become JPEG; they use WebP when
 * available and PNG otherwise. Opaque images use WebP with a JPEG fallback.
 */
export function chooseImageFormat({ hasAlpha = false, webpSupported = true } = {}) {
  if (hasAlpha) {
    return webpSupported
      ? { mime: "image/webp", quality: ENCODE_QUALITY, preservesAlpha: true }
      : { mime: "image/png", quality: undefined, preservesAlpha: true };
  }
  return webpSupported
    ? { mime: "image/webp", quality: ENCODE_QUALITY, preservesAlpha: false }
    : { mime: "image/jpeg", quality: ENCODE_QUALITY, preservesAlpha: false };
}

/** JPEG cannot carry an alpha channel, so it never needs an alpha scan. */
export function typeHasAlphaChannel(mime) {
  return mime !== "image/jpeg" && mime !== "image/jpg";
}

/** Scan RGBA bytes for any pixel that is not fully opaque. */
export function hasTransparentPixels(rgba) {
  if (!rgba || typeof rgba.length !== "number") return false;
  for (let index = 3; index < rgba.length; index += 4) {
    if (rgba[index] < 255) return true;
  }
  return false;
}

/** True when an encoding at or above the original size is not worth keeping. */
export function encodingIsWorthKeeping({ originalChars, encodedChars, resized }) {
  if (!Number.isFinite(originalChars) || !Number.isFinite(encodedChars)) return true;
  if (resized) return true;
  return encodedChars < originalChars;
}
