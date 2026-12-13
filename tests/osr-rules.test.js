/* Pure OSR rules: ability modifiers, AAC, saves, weight, movement, literacy. */

import test from "node:test";
import assert from "node:assert/strict";

import {
  ABILITY_KEYS,
  DEFAULT_BASE_EXPLORATION,
  DEFAULT_SAVE_BASE,
  ENCUMBRANCE_BRACKETS,
  LITERACY_LEVELS,
  MAX_CAPACITY_CN,
  SAVE_KEYS,
  WIS_SAVE_KEYS,
  abilityModifier,
  baseMovementRates,
  charismaBonuses,
  effectiveAac,
  encumbranceBracket,
  encumbranceState,
  languageBonus,
  literacyStatus,
  modifiedSaveTarget,
  modifiedSaveTargetFor,
  movementRates,
  normalizeAbilityScore,
  normalizeBaseAac,
  normalizeBaseExploration,
  openDoorsChance,
  saveAppliesWis,
  usedCn,
} from "../src/osr-rules.js";

/* --------------------------------------------------------------------------
   Ability scores and Charisma
   -------------------------------------------------------------------------- */

test("ability modifiers use the B/X bands and clamp out-of-range scores", () => {
  assert.equal(abilityModifier(3), -3);
  assert.equal(abilityModifier(4), -2);
  assert.equal(abilityModifier(5), -2);
  assert.equal(abilityModifier(6), -1);
  assert.equal(abilityModifier(8), -1);
  assert.equal(abilityModifier(9), 0);
  assert.equal(abilityModifier(12), 0);
  assert.equal(abilityModifier(13), 1);
  assert.equal(abilityModifier(15), 1);
  assert.equal(abilityModifier(16), 2);
  assert.equal(abilityModifier(17), 2);
  assert.equal(abilityModifier(18), 3);

  assert.equal(abilityModifier(1), -3, "scores below 3 clamp to 3");
  assert.equal(abilityModifier(99), 3, "scores above 18 clamp to 18");
  assert.equal(abilityModifier(undefined), 0, "missing scores default to 10");
  assert.equal(normalizeAbilityScore("16"), 16);
  assert.deepEqual(ABILITY_KEYS, ["str", "int", "wis", "dex", "con", "cha"]);
});

test("Charisma bonuses match the retainer table", () => {
  assert.deepEqual(charismaBonuses(3), { modifier: -3, reaction: -2, maxRetainers: 1, loyalty: 4 });
  assert.deepEqual(charismaBonuses(4), { modifier: -2, reaction: -1, maxRetainers: 2, loyalty: 5 });
  assert.deepEqual(charismaBonuses(8), { modifier: -1, reaction: -1, maxRetainers: 3, loyalty: 6 });
  assert.deepEqual(charismaBonuses(9), { modifier: 0, reaction: 0, maxRetainers: 4, loyalty: 7 });
  assert.deepEqual(charismaBonuses(13), { modifier: 1, reaction: 1, maxRetainers: 5, loyalty: 8 });
  assert.deepEqual(charismaBonuses(16), { modifier: 2, reaction: 1, maxRetainers: 6, loyalty: 9 });
  assert.deepEqual(charismaBonuses(18), { modifier: 3, reaction: 2, maxRetainers: 7, loyalty: 10 });
});

/* --------------------------------------------------------------------------
   Ascending AC
   -------------------------------------------------------------------------- */

test("effective AAC adds DEX whether the character is armoured or not", () => {
  assert.equal(effectiveAac(16, 16), 18, "plate with DEX +2");
  assert.equal(effectiveAac(16, 5), 14, "plate with DEX -2");
  assert.equal(effectiveAac(10, 16), 12, "unarmoured with DEX +2");
  assert.equal(effectiveAac(10, 5), 8, "unarmoured with DEX -2");
  assert.equal(effectiveAac(30, 18), 30, "effective AAC caps at 30");
  assert.equal(effectiveAac(0, 3), 0, "effective AAC floors at 0");
  assert.equal(effectiveAac(undefined, 10), 10, "missing base defaults to 10");
  assert.equal(normalizeBaseAac(""), 10);
  assert.equal(normalizeBaseAac(99), 30);
});

test("the stored base AAC is never mutated by the effective helper", () => {
  const base = 16;
  assert.equal(effectiveAac(base, 16), 18);
  assert.equal(base, 16);
});

/* --------------------------------------------------------------------------
   Saving throws
   -------------------------------------------------------------------------- */

test("saving throws apply WIS only to wands, paralysis, and spells", () => {
  assert.deepEqual(SAVE_KEYS, ["death", "wands", "paralysis", "breath", "spells"]);
  assert.deepEqual(WIS_SAVE_KEYS, ["wands", "paralysis", "spells"]);
  assert.equal(saveAppliesWis("death"), false);
  assert.equal(saveAppliesWis("breath"), false);
  assert.equal(saveAppliesWis("wands"), true);
  assert.equal(saveAppliesWis("paralysis"), true);
  assert.equal(saveAppliesWis("spells"), true);
});

test("a positive WIS modifier lowers an allowed save target", () => {
  assert.equal(modifiedSaveTarget(9, { category: "wands", wis: 16 }), 7);
  assert.equal(modifiedSaveTarget(9, { category: "wands", wis: 16, applyWis: false }), 9);
  assert.equal(modifiedSaveTarget(9, { category: "spells", mod: 2, wis: 16 }), 5);
  assert.equal(modifiedSaveTarget(12, { category: "paralysis", wis: 5 }), 14);
});

test("death and breath never receive WIS, even if a caller asks", () => {
  assert.equal(modifiedSaveTarget(8, { category: "death", wis: 16, applyWis: true }), 8);
  assert.equal(modifiedSaveTarget(13, { category: "breath", wis: 18, applyWis: true }), 13);
  assert.equal(modifiedSaveTarget(8, { category: "death", mod: 2, wis: 16 }), 6);
  assert.equal(modifiedSaveTargetFor({ base: 8, mod: 0, applyWis: true }, { category: "death", wis: 16 }), 8);
});

test("save targets clamp to 2-20 and default missing bases", () => {
  assert.equal(modifiedSaveTarget(2, { mod: 10 }), 2);
  assert.equal(modifiedSaveTarget(20, { mod: -10 }), 20);
  assert.equal(modifiedSaveTarget(undefined, {}), DEFAULT_SAVE_BASE);
  assert.equal(modifiedSaveTargetFor({ base: 9, mod: 0, applyWis: true }, { category: "wands", wis: 16 }), 7);
});

/* --------------------------------------------------------------------------
   Weight and encumbrance
   -------------------------------------------------------------------------- */

test("carried weight sums quantity times weight and tolerates bad entries", () => {
  assert.equal(usedCn([{ qty: 1, weight: 500 }, { qty: 6, weight: 20 }]), 620);
  assert.equal(usedCn([{ qty: "2", weight: "30" }]), 60);
  assert.equal(usedCn([{ qty: -2, weight: 10 }]), 0);
  assert.equal(usedCn([{ qty: 2 }]), 0, "missing weight is zero");
  assert.equal(usedCn([{ weight: 10 }]), 10, "missing quantity defaults to one");
  assert.equal(usedCn([]), 0);
  assert.equal(usedCn(undefined), 0);
});

test("load brackets change at 400, 600, 800, and 1600 cn", () => {
  assert.equal(encumbranceBracket(0).key, "unencumbered");
  assert.equal(encumbranceBracket(400).key, "unencumbered");
  assert.equal(encumbranceBracket(401).key, "light");
  assert.equal(encumbranceBracket(600).key, "light");
  assert.equal(encumbranceBracket(601).key, "medium");
  assert.equal(encumbranceBracket(800).key, "medium");
  assert.equal(encumbranceBracket(801).key, "heavy");
  assert.equal(encumbranceBracket(1600).key, "heavy");
  assert.equal(encumbranceBracket(1601).key, "overloaded");
  assert.equal(encumbranceBracket(1601).multiplier, 0);
  assert.equal(encumbranceBracket(-20).key, "unencumbered");
  assert.equal(ENCUMBRANCE_BRACKETS.length, 5);
});

test("encumbranceState reports load and capacity", () => {
  assert.deepEqual(encumbranceState([{ qty: 1, weight: 500 }]), {
    usedCn: 500,
    capacityCn: MAX_CAPACITY_CN,
    bracket: "light",
    label: "Light",
    multiplier: 0.75,
    overloaded: false,
  });
  assert.equal(encumbranceState([{ qty: 1, weight: 2000 }]).overloaded, true);
});

/* --------------------------------------------------------------------------
   Movement
   -------------------------------------------------------------------------- */

test("base movement derives combat and overland rates without rounding", () => {
  assert.deepEqual(baseMovementRates(120), { exploration: 120, combat: 40, overland: 24 });
  assert.deepEqual(baseMovementRates(90), { exploration: 90, combat: 30, overland: 18 });
  assert.deepEqual(baseMovementRates(0), { exploration: 0, combat: 0, overland: 0 });
  assert.equal(normalizeBaseExploration(undefined), DEFAULT_BASE_EXPLORATION);
  assert.equal(normalizeBaseExploration(-10), 0);
});

test("encumbered movement keeps exact 120-base bands", () => {
  assert.deepEqual(movementRates(120, 0), {
    bracket: "unencumbered", label: "Unencumbered", multiplier: 1,
    exploration: 120, combat: 40, overland: 24,
  });
  assert.deepEqual(movementRates(120, 500), {
    bracket: "light", label: "Light", multiplier: 0.75,
    exploration: 90, combat: 30, overland: 18,
  });
  assert.deepEqual(movementRates(120, 700), {
    bracket: "medium", label: "Medium", multiplier: 0.5,
    exploration: 60, combat: 20, overland: 12,
  });
  assert.deepEqual(movementRates(120, 1000), {
    bracket: "heavy", label: "Heavy", multiplier: 0.25,
    exploration: 30, combat: 10, overland: 6,
  });
  assert.deepEqual(movementRates(120, 1601), {
    bracket: "overloaded", label: "Overloaded", multiplier: 0,
    exploration: 0, combat: 0, overland: 0,
  });
});

test("encumbered movement keeps the exact .5 values for a 90-foot base", () => {
  assert.deepEqual(movementRates(90, 0), {
    bracket: "unencumbered", label: "Unencumbered", multiplier: 1,
    exploration: 90, combat: 30, overland: 18,
  });
  assert.deepEqual(movementRates(90, 500), {
    bracket: "light", label: "Light", multiplier: 0.75,
    exploration: 67.5, combat: 22.5, overland: 13.5,
  });
  assert.deepEqual(movementRates(90, 700), {
    bracket: "medium", label: "Medium", multiplier: 0.5,
    exploration: 45, combat: 15, overland: 9,
  });
  assert.deepEqual(movementRates(90, 1000), {
    bracket: "heavy", label: "Heavy", multiplier: 0.25,
    exploration: 22.5, combat: 7.5, overland: 4.5,
  });
  assert.deepEqual(movementRates(90, 1601), {
    bracket: "overloaded", label: "Overloaded", multiplier: 0,
    exploration: 0, combat: 0, overland: 0,
  });

  const light = movementRates(90, 500);
  assert.equal(light.exploration, 67.5, "not rounded to 68");
  assert.equal(light.combat, 22.5, "not rounded to 23");
  assert.equal(light.overland, 13.5, "not rounded to 14");
});

/* --------------------------------------------------------------------------
   Languages and literacy
   -------------------------------------------------------------------------- */

test("INT grants up to three bonus languages", () => {
  assert.equal(languageBonus(3), 0);
  assert.equal(languageBonus(8), 0);
  assert.equal(languageBonus(9), 0);
  assert.equal(languageBonus(13), 1);
  assert.equal(languageBonus(16), 2);
  assert.equal(languageBonus(18), 3);
  assert.equal(languageBonus(undefined), 0);
});

test("literacy thresholds match the plan", () => {
  assert.deepEqual(LITERACY_LEVELS, ["Illiterate", "Basic", "Literate"]);
  assert.equal(literacyStatus(3), "Illiterate");
  assert.equal(literacyStatus(5), "Illiterate");
  assert.equal(literacyStatus(6), "Basic");
  assert.equal(literacyStatus(8), "Basic");
  assert.equal(literacyStatus(9), "Literate");
  assert.equal(literacyStatus(18), "Literate");
  assert.equal(literacyStatus(undefined), "Literate");
});

test("strength open-doors chances follow the OSE table", () => {
  assert.equal(openDoorsChance(3), 1);
  assert.equal(openDoorsChance(8), 1);
  assert.equal(openDoorsChance(9), 2);
  assert.equal(openDoorsChance(12), 2);
  assert.equal(openDoorsChance(13), 3);
  assert.equal(openDoorsChance(15), 3);
  assert.equal(openDoorsChance(16), 4);
  assert.equal(openDoorsChance(17), 4);
  assert.equal(openDoorsChance(18), 5);
  assert.equal(openDoorsChance(undefined), 2);
});
