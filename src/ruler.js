/* Tactical ruler and AoE template geometry, measured in map-image pixels.

   The UI converts pointer positions with screenToImage(), so every measurement
   here is zoom independent. The map grid supplies pixels-per-square; OSR table
   conventions put 5 feet in a square, matching the "30 ft / 6 squares" example. */

export const FEET_PER_SQUARE = 5;
export const DEFAULT_GRID_SIZE = 40;
export const RULER_MODES = ["distance", "sphere", "cone", "line"];
export const MODE_LABELS = {
  distance: "Distance",
  sphere: "Sphere",
  cone: "Cone",
  line: "Line",
};
/** 53.13° cone: half-angle atan(0.5), so a cone is as wide as it is long. */
export const CONE_ANGLE = Math.atan(0.5) * 2;

function safeGrid(gridSize) {
  const size = Number(gridSize);
  return Number.isFinite(size) && size > 0 ? size : 0;
}

function round1(value) {
  return Math.round(value * 10) / 10;
}

function formatNumber(value) {
  const rounded = round1(value);
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/** Straight-line distance in pixels, grid squares, and feet. */
export function measure(start, end, { gridSize = DEFAULT_GRID_SIZE, feetPerSquare = FEET_PER_SQUARE } = {}) {
  const dx = Number(end?.x ?? 0) - Number(start?.x ?? 0);
  const dy = Number(end?.y ?? 0) - Number(start?.y ?? 0);
  const pixels = Math.hypot(dx, dy);
  const size = safeGrid(gridSize);
  const squares = size ? pixels / size : 0;
  return { pixels, squares, feet: squares * feetPerSquare };
}

/** Convert a pixel width to a rounded feet string for template widths. */
export function formatFeet(feet) {
  return `${formatNumber(Number(feet) || 0)} ft`;
}

/**
 * Shape geometry in image space:
 * - distance: a polyline
 * - sphere: a circle centred on the drag origin
 * - cone: a wedge from the origin toward the cursor
 * - line: a one-square-wide rectangle from the origin
 */
export function rulerGeometry(mode, start, end, { gridSize = DEFAULT_GRID_SIZE } = {}) {
  const { pixels } = measure(start, end, { gridSize });
  const dx = Number(end?.x ?? 0) - Number(start?.x ?? 0);
  const dy = Number(end?.y ?? 0) - Number(start?.y ?? 0);
  const direction = Math.atan2(dy, dx);

  if (mode === "sphere") {
    return { kind: "circle", center: { x: start.x, y: start.y }, radius: pixels, direction };
  }
  if (mode === "cone") {
    return {
      kind: "cone",
      apex: { x: start.x, y: start.y },
      radius: pixels,
      direction,
      halfAngle: CONE_ANGLE / 2,
    };
  }
  if (mode === "line") {
    const size = safeGrid(gridSize) || DEFAULT_GRID_SIZE;
    const half = size / 2;
    const nx = pixels ? -dy / pixels : 0;
    const ny = pixels ? dx / pixels : 1;
    return {
      kind: "rect",
      corners: [
        { x: start.x + nx * half, y: start.y + ny * half },
        { x: end.x + nx * half, y: end.y + ny * half },
        { x: end.x - nx * half, y: end.y - ny * half },
        { x: start.x - nx * half, y: start.y - ny * half },
      ],
      width: size,
      length: pixels,
    };
  }
  return { kind: "polyline", points: [{ x: start.x, y: start.y }, { x: end.x, y: end.y }] };
}

/** Short label for the measurement, e.g. "3 sq · 15 ft" or "radius 2 sq · 10 ft". */
export function rulerSummary(mode, measurement, { feetPerSquare = FEET_PER_SQUARE } = {}) {
  const squares = formatNumber(Number(measurement?.squares) || 0);
  const feet = formatNumber(Number(measurement?.feet) || 0);
  const core = `${squares} sq · ${feet} ft`;
  if (mode === "sphere") return `radius ${core}`;
  if (mode === "cone") return `length ${core}`;
  if (mode === "line") return `length ${core} · ${formatFeet(feetPerSquare)} wide`;
  return core;
}
