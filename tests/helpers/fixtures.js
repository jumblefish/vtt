/* Read-only access to the frozen fixtures in tests/fixtures. */

import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const FIXTURE_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");

/** Raw fixture text. Used for JSON parse tests that must see exact bytes. */
export function readFixtureText(name) {
  return readFileSync(join(FIXTURE_DIR, name), "utf8");
}

/** A fresh parsed copy, so tests cannot mutate the fixture or each other. */
export function readFixture(name) {
  return JSON.parse(readFixtureText(name));
}

export function listFixtures() {
  return readdirSync(FIXTURE_DIR)
    .filter((name) => name.endsWith(".json"))
    .sort();
}

export function fixturePath(name) {
  return join(FIXTURE_DIR, name);
}
