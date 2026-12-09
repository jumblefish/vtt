/* Ruler and AoE geometry: distances, shapes, labels, zoom independence. */

import test from "node:test";
import assert from "node:assert/strict";

import {
  CONE_ANGLE,
  DEFAULT_GRID_SIZE,
  FEET_PER_SQUARE,
  MODE_LABELS,
  RULER_MODES,
  formatFeet,
  measure,
  rulerGeometry,
  rulerSummary,
} from "../src/ruler.js";

test("the table scale is 5 feet per square with a 40 px default grid", () => {
  assert.equal(FEET_PER_SQUARE, 5);
  assert.equal(DEFAULT_GRID_SIZE, 40);
  assert.deepEqual(RULER_MODES, ["distance", "sphere", "cone", "line"]);
  assert.equal(MODE_LABELS.sphere, "Sphere");
});

/* --------------------------------------------------------------------------
   Distance
   -------------------------------------------------------------------------- */

test("a 120 px drag on a 40 px grid is 3 squares and 15 feet", () => {
  const result = measure({ x: 100, y: 100 }, { x: 220, y: 100 }, { gridSize: 40 });
  assert.equal(result.pixels, 120);
  assert.equal(result.squares, 3);
  assert.equal(result.feet, 15);
});

test("diagonal distance uses the true length", () => {
  const result = measure({ x: 0, y: 0 }, { x: 120, y: 160 }, { gridSize: 40 });
  assert.equal(result.pixels, 200);
  assert.equal(result.squares, 5);
  assert.equal(result.feet, 25);
});

test("zero-length and invalid grids are handled", () => {
  const zero = measure({ x: 10, y: 10 }, { x: 10, y: 10 }, { gridSize: 40 });
  assert.deepEqual(zero, { pixels: 0, squares: 0, feet: 0 });

  const bad = measure({ x: 0, y: 0 }, { x: 40, y: 0 }, { gridSize: 0 });
  assert.equal(bad.squares, 0);
  assert.equal(bad.feet, 0);
});

test("measurement is zoom independent because it works in image pixels", () => {
  // At 100% a 120 px screen drag is 120 image px; at 200% the same image
  // distance is 240 screen px, so the feet must match.
  const at100 = measure({ x: 0, y: 0 }, { x: 120 / 1, y: 0 }, { gridSize: 40 });
  const at200 = measure({ x: 0, y: 0 }, { x: 240 / 2, y: 0 }, { gridSize: 40 });
  assert.equal(at100.feet, at200.feet);
  assert.equal(at100.feet, 15);
});

test("fractional squares display with one decimal", () => {
  assert.equal(rulerSummary("distance", measure({ x: 0, y: 0 }, { x: 100, y: 0 }, { gridSize: 40 })), "2.5 sq · 12.5 ft");
  assert.equal(rulerSummary("distance", measure({ x: 0, y: 0 }, { x: 40, y: 0 }, { gridSize: 40 })), "1 sq · 5 ft");
  assert.equal(rulerSummary("distance", measure({ x: 0, y: 0 }, { x: 0, y: 0 }, { gridSize: 40 })), "0 sq · 0 ft");
});

/* --------------------------------------------------------------------------
   Shapes
   -------------------------------------------------------------------------- */

test("distance geometry is a polyline from start to end", () => {
  const geometry = rulerGeometry("distance", { x: 3, y: 4 }, { x: 43, y: 4 });
  assert.equal(geometry.kind, "polyline");
  assert.deepEqual(geometry.points, [{ x: 3, y: 4 }, { x: 43, y: 4 }]);
});

test("sphere geometry is a circle centred on the drag origin", () => {
  const geometry = rulerGeometry("sphere", { x: 50, y: 60 }, { x: 130, y: 60 }, { gridSize: 40 });
  assert.equal(geometry.kind, "circle");
  assert.deepEqual(geometry.center, { x: 50, y: 60 });
  assert.equal(geometry.radius, 80);
});

test("cone geometry is a 53-degree wedge aimed at the cursor", () => {
  const geometry = rulerGeometry("cone", { x: 0, y: 0 }, { x: 100, y: 0 }, { gridSize: 40 });
  assert.equal(geometry.kind, "cone");
  assert.deepEqual(geometry.apex, { x: 0, y: 0 });
  assert.equal(geometry.radius, 100);
  assert.equal(geometry.direction, 0);
  assert.ok(Math.abs(geometry.halfAngle - Math.atan(0.5)) < 1e-9);
  assert.ok(Math.abs(CONE_ANGLE - Math.atan(0.5) * 2) < 1e-9);
});

test("line geometry is a one-square-wide rectangle", () => {
  const geometry = rulerGeometry("line", { x: 0, y: 0 }, { x: 200, y: 0 }, { gridSize: 40 });
  assert.equal(geometry.kind, "rect");
  assert.equal(geometry.width, 40);
  assert.equal(geometry.length, 200);
  assert.equal(geometry.corners.length, 4);
  assert.equal(geometry.corners[0].y, 20);
  assert.equal(geometry.corners[3].y, -20);
  assert.equal(geometry.corners[1].x, 200);
});

/* --------------------------------------------------------------------------
   Labels
   -------------------------------------------------------------------------- */

test("labels name the measurement for each template", () => {
  const measurement = measure({ x: 0, y: 0 }, { x: 120, y: 0 }, { gridSize: 40 });
  assert.equal(rulerSummary("distance", measurement), "3 sq · 15 ft");
  assert.equal(rulerSummary("sphere", measurement), "radius 3 sq · 15 ft");
  assert.equal(rulerSummary("cone", measurement), "length 3 sq · 15 ft");
  assert.equal(rulerSummary("line", measurement), "length 3 sq · 15 ft · 5 ft wide");
  assert.equal(formatFeet(5), "5 ft");
  assert.equal(formatFeet(2.5), "2.5 ft");
});

test("a custom grid size changes the conversion", () => {
  const measurement = measure({ x: 0, y: 0 }, { x: 100, y: 0 }, { gridSize: 50 });
  assert.equal(measurement.squares, 2);
  assert.equal(measurement.feet, 10);
  assert.equal(rulerSummary("distance", measurement), "2 sq · 10 ft");
});
