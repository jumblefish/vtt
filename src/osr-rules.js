/* Pure OSR/BX character rules: ability modifiers, AAC, saves, weight, movement.

   These helpers operate only on plain values. They do not read or mutate
   player state, the DOM, storage, or timers, so the character sheet, combat
   tracker, command bar, and player window can share one set of calculations.

   AAC is split into a stored base (armour or unarmoured 10) and an effective
   value that applies the DEX modifier, including while armoured. Movement is
   deliberately unrounded so the 90' base bands keep their .5 results. */

export const ABILITY_KEYS = ["str", "int", "wis", "dex", "con", "cha"];
export const ABILITY_LABELS = {
  str: "Strength",
  int: "Intelligence",
  wis: "Wisdom",
  dex: "Dexterity",
  con: "Constitution",
  cha: "Charisma",
};

export const MIN_ABILITY_SCORE = 3;
export const MAX_ABILITY_SCORE = 18;
export const DEFAULT_ABILITY_SCORE = 10;

export const MIN_AAC = 0;
export const MAX_AAC = 30;
export const DEFAULT_BASE_AAC = 10;

export const DEFAULT_SAVE_BASE = 14;
export const DEFAULT_SAVE_MOD = 0;
export const MIN_SAVE_TARGET = 2;
export const MAX_SAVE_TARGET = 20;

export const MAX_CAPACITY_CN = 1600;
export const DEFAULT_BASE_EXPLORATION = 120;

export const SAVE_DEFINITIONS = [
  { key: "death", label: "Death / Poison", wis: false },
  { key: "wands", label: "Wands", wis: true },
  { key: "paralysis", label: "Paralysis / Petrification", wis: true },
  { key: "breath", label: "Breath Weapon", wis: false },
  { key: "spells", label: "Spells / Rods / Staves", wis: true },
];
export const SAVE_KEYS = SAVE_DEFINITIONS.map((save) => save.key);
export const SAVE_LABELS = Object.fromEntries(SAVE_DEFINITIONS.map((save) => [save.key, save.label]));
export const WIS_SAVE_KEYS = SAVE_DEFINITIONS.filter((save) => save.wis).map((save) => save.key);
const WIS_SAVE_SET = new Set(WIS_SAVE_KEYS);

/** Load bands: capped by the upper bound of each range, in coins. */
export const ENCUMBRANCE_BRACKETS = [
  { key: "unencumbered", label: "Unencumbered", maxCn: 400, multiplier: 1 },
  { key: "light", label: "Light", maxCn: 600, multiplier: 0.75 },
  { key: "medium", label: "Medium", maxCn: 800, multiplier: 0.5 },
  { key: "heavy", label: "Heavy", maxCn: 1600, multiplier: 0.25 },
  { key: "overloaded", label: "Overloaded", maxCn: Infinity, multiplier: 0 },
];

function finiteNumber(value, fallback) {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "string" && value.trim() === "") return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, finiteNumber(value, min)));
}

/** Clamp an ability score into the 3-18 range; invalid values become 10. */
export function normalizeAbilityScore(score) {
  return Math.round(clamp(finiteNumber(score, DEFAULT_ABILITY_SCORE), MIN_ABILITY_SCORE, MAX_ABILITY_SCORE));
}

/** B/X ability modifier: 3 -> -3 through 18 -> +3. */
export function abilityModifier(score) {
  const value = normalizeAbilityScore(score);
  if (value <= 3) return -3;
  if (value <= 5) return -2;
  if (value <= 8) return -1;
  if (value <= 12) return 0;
  if (value <= 15) return 1;
  if (value <= 17) return 2;
  return 3;
}

const CHA_ROWS = [
  { max: 3, reaction: -2, maxRetainers: 1, loyalty: 4 },
  { max: 5, reaction: -1, maxRetainers: 2, loyalty: 5 },
  { max: 8, reaction: -1, maxRetainers: 3, loyalty: 6 },
  { max: 12, reaction: 0, maxRetainers: 4, loyalty: 7 },
  { max: 15, reaction: 1, maxRetainers: 5, loyalty: 8 },
  { max: 17, reaction: 1, maxRetainers: 6, loyalty: 9 },
  { max: 18, reaction: 2, maxRetainers: 7, loyalty: 10 },
];

/** Charisma's reaction, retainer, and loyalty adjustments for a score. */
export function charismaBonuses(score) {
  const value = normalizeAbilityScore(score);
  const row = CHA_ROWS.find((entry) => value <= entry.max) ?? CHA_ROWS[CHA_ROWS.length - 1];
  return {
    modifier: abilityModifier(value),
    reaction: row.reaction,
    maxRetainers: row.maxRetainers,
    loyalty: row.loyalty,
  };
}

/** Clamp a stored (base) AAC; empty or invalid values default to unarmoured 10. */
export function normalizeBaseAac(ac) {
  return Math.round(clamp(finiteNumber(ac, DEFAULT_BASE_AAC), MIN_AAC, MAX_AAC));
}

/** Effective AAC = stored base + DEX modifier, applied armoured or not. */
export function effectiveAac(ac, dex) {
  return Math.round(clamp(normalizeBaseAac(ac) + abilityModifier(dex), MIN_AAC, MAX_AAC));
}

export function saveAppliesWis(category) {
  return WIS_SAVE_SET.has(category);
}

/**
 * Roll-over target for a saving throw.
 *
 * `category` gates WIS: death and breath never receive it even when a caller
 * passes applyWis: true. For an allowed category WIS applies by default and
 * can be turned off explicitly with applyWis: false.
 */
export function modifiedSaveTarget(base, { category, mod = DEFAULT_SAVE_MOD, applyWis, wis = DEFAULT_ABILITY_SCORE } = {}) {
  const baseTarget = Math.round(clamp(finiteNumber(base, DEFAULT_SAVE_BASE), 1, MAX_SAVE_TARGET));
  const modifier = Math.round(clamp(finiteNumber(mod, DEFAULT_SAVE_MOD), -10, 10));
  const categoryAllowsWis = category ? saveAppliesWis(category) : Boolean(applyWis);
  const wisApplies = categoryAllowsWis && applyWis !== false;
  const wisModifier = wisApplies ? abilityModifier(wis) : 0;
  return Math.round(clamp(baseTarget - (modifier + wisModifier), MIN_SAVE_TARGET, MAX_SAVE_TARGET));
}

/** Convenience wrapper for a stored { base, mod, applyWis } save entry. */
export function modifiedSaveTargetFor(save, { category, wis } = {}) {
  return modifiedSaveTarget(save?.base, {
    category,
    mod: save?.mod,
    applyWis: save?.applyWis,
    wis,
  });
}

/** Total carried weight in coins; invalid entries contribute nothing. */
export function usedCn(inventory) {
  if (!Array.isArray(inventory)) return 0;
  let total = 0;
  for (const entry of inventory) {
    const qty = Math.max(0, finiteNumber(entry?.qty, 1));
    const weight = Math.max(0, finiteNumber(entry?.weight, 0));
    total += qty * weight;
  }
  return total;
}

export function encumbranceBracket(used) {
  const value = Math.max(0, finiteNumber(used, 0));
  return ENCUMBRANCE_BRACKETS.find((bracket) => value <= bracket.maxCn)
    ?? ENCUMBRANCE_BRACKETS[ENCUMBRANCE_BRACKETS.length - 1];
}

/** Combined load summary for the sheet, Party card, and command warnings. */
export function encumbranceState(inventory) {
  const used = usedCn(inventory);
  const bracket = encumbranceBracket(used);
  return {
    usedCn: used,
    capacityCn: MAX_CAPACITY_CN,
    bracket: bracket.key,
    label: bracket.label,
    multiplier: bracket.multiplier,
    overloaded: bracket.key === "overloaded",
  };
}

export function normalizeBaseExploration(value) {
  return Math.max(0, finiteNumber(value, DEFAULT_BASE_EXPLORATION));
}

/** Base rates before load: feet/turn, feet/round, miles/day. Not rounded. */
export function baseMovementRates(baseExploration) {
  const base = normalizeBaseExploration(baseExploration);
  return {
    exploration: base,
    combat: base / 3,
    overland: base / 5,
  };
}

/** Base rates scaled by the current load bracket; fractions are preserved. */
export function movementRates(baseExploration, used) {
  const base = baseMovementRates(baseExploration);
  const bracket = encumbranceBracket(used);
  return {
    bracket: bracket.key,
    label: bracket.label,
    multiplier: bracket.multiplier,
    exploration: base.exploration * bracket.multiplier,
    combat: base.combat * bracket.multiplier,
    overland: base.overland * bracket.multiplier,
  };
}

export const LITERACY_LEVELS = ["Illiterate", "Basic", "Literate"];

/** OSE strength-based chance to force open a stuck door, in sixths. */
export function openDoorsChance(score) {
  const value = normalizeAbilityScore(score);
  if (value <= 8) return 1;
  if (value <= 12) return 2;
  if (value <= 15) return 3;
  if (value <= 17) return 4;
  return 5;
}

/** Bonus languages from INT: +0 through +3. */
export function languageBonus(intScore) {
  return Math.max(0, abilityModifier(intScore));
}

export function literacyStatus(intScore) {
  const score = normalizeAbilityScore(intScore);
  if (score <= 5) return "Illiterate";
  if (score <= 8) return "Basic";
  return "Literate";
}
