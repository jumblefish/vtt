# Project Tasks — Player Character Sheet & Encumbrance (Epic 8)

Expansion tasks for `FEAT-13` (`src/players.js`) to support full Old-School Essentials (OSE) / B/X character records, **Ascending Armor Class (AAC)**, coin-weight (`cn`) encumbrance, and derived movement rates under `schemaVersion: 3`.

This document is ordered by implementation dependency rather than by feature grouping: the schema and migration land first, the player-window projection follows immediately, and only then does the UI consume the new fields. Every step ends with its own tests; the final step adds browser verification and documentation.

**Status:** EPIC 8 COMPLETE (2026-12-13) — schema v3, player-window privacy, character sheet, weighted inventory, and exact movement are implemented and verified.

---

## Architecture & Schema Contract (`schemaVersion: 3`)

* **Zero-Build ES Modules**: All OSR rule lookups (ability modifiers, AAC math, save offsets, encumbrance brackets, and movement conversions) live in pure functions in `src/osr-rules.js`, tested with `node --test`.
* **Stored Base AAC + Derived Effective AAC**: `player.ac` is a numeric **base** AAC input clamped `0–30` (default `10` for unarmored, or the armor value such as `16` for plate). It is edited directly and never overwritten by the runtime. The value used in play is:
  $$\text{effectiveAac} = \operatorname{clamp}(\text{ac} + \text{dexAcMod}, 0, 30)$$
  DEX therefore modifies AAC **whether the character is armored or not**; the sheet, Party card, and combat prefill display the effective AAC with its breakdown, e.g. `AAC 18 (base 16 + DEX +2)`. Armor and magic-item adjustments live in the stored base and item notes.
* **Stored vs. Derived Fields**: Raw inputs persist in `state.players[]` (AAC, ability scores, item weights, base exploration). Derived at runtime: ability modifiers, effective AAC, modified saving-throw targets, total carried weight (`cn`), load bracket, and encumbered movement rates.
* **Weight-Only Encumbrance**: `player.maxSlots` and per-item `slots` are retired in v3. Load is `Σ(qty × weight)` in `cn` against the fixed `1600 cn` capacity, and every inventory entry keeps `itemId`, `onUseEffect`, and `combinesWith`. Map-pin and token item payloads use the same `weight` field so dropped and picked-up items stay weight-based.
* **Traits vs. Status Effects**: Innate/racial abilities such as **Infravision** live in `player.traits`; transient conditions such as Poisoned, Prone, or Frightened live in `player.statusEffects`. Only `statusEffects` mirrors to tokens and combatants.
* **Spell Slots**: Existing `player.spellSlots` data is preserved (`1–9` levels, integer counts `0–99`); it is not replaced by the character-sheet work.
* **Public Player Window**: `playerName` and `xp` are public. The projection sends the public sheet (identity, stats, AC, saves, inventory, spells, load, movement) and strips only `player.notes` and other GM-only fields.

### Canonical `state.players[]` Record (`schemaVersion: 3`)

```json
{
  "id": "player-1",
  "playerName": "Alex",
  "name": "Thorin Ironfoot",
  "class": "Dwarf",
  "race": "Dwarf",
  "level": 3,
  "xp": 4850,
  "tokenId": "token-p1",
  "hp": {
    "current": 19,
    "max": 22
  },
  "ac": 16,
  "statusEffects": [],
  "traits": ["Infravision"],
  "spellSlots": { "1": 2, "2": 0 },
  "abilities": {
    "str": 15,
    "int": 10,
    "wis": 13,
    "dex": 12,
    "con": 16,
    "cha": 9
  },
  "saves": {
    "death": { "base": 8, "mod": 0, "applyWis": false },
    "wands": { "base": 9, "mod": 0, "applyWis": true },
    "paralysis": { "base": 10, "mod": 0, "applyWis": true },
    "breath": { "base": 13, "mod": 0, "applyWis": false },
    "spells": { "base": 12, "mod": 0, "applyWis": true }
  },
  "movement": {
    "baseExploration": 90
  },
  "languages": ["Alignment", "Common", "Dwarvish", "Gnome", "Goblin", "Kobold"],
  "inventory": [
    {
      "id": "item-1",
      "itemId": "plate-mail",
      "name": "Plate mail",
      "qty": 1,
      "weight": 500,
      "equipped": true,
      "onUseEffect": null,
      "combinesWith": [],
      "notes": "Base AAC 16 (plate mail)"
    },
    {
      "id": "item-2",
      "itemId": "torch",
      "name": "Torch",
      "qty": 6,
      "weight": 20,
      "equipped": false,
      "onUseEffect": "light",
      "combinesWith": [],
      "notes": "60 min duration each"
    }
  ],
  "notes": "GM-only secret notes stripped before BroadcastChannel player sync"
}
```

With `DEX 12` (modifier `0`) this character's effective AAC is `16`. With `DEX 16` it would be `18`; the stored `ac` stays `16`.

---

## Recommended Implementation Order

| Order | Step | Depends on | Exit criteria |
| --- | --- | --- | --- |
| 0 | Contract, privacy allow-list, baseline fixtures | none | Field names and migration mapping agreed; frozen v2 fixture reused; no production code |
| 1 | US-8.0 pure OSR rules module | 0 | `osr-rules.test.js` green: modifiers, effective AAC, saves, weight, exact movement, literacy |
| 2 | US-8.6a schema v3 and migration | 1 | `node --test` green; v1 and v2 sessions load losslessly; version-sensitive fixtures/tests updated |
| 3 | US-8.7 player-window projection and privacy | 2 | Projected player objects carry the public allow-list and never `notes` |
| 4 | US-8.1 + US-8.2 + US-8.3 character-sheet core | 2, 3 | Sheet shell, identity/traits/languages, abilities/effective AAC, saves; combat prefill; tests |
| 5 | US-8.4 weight inventory, command bar, map pins | 2, 4 | Inventory/UI use `weight`; pickup/drop and pin metadata weight-based; encumbrance tests |
| 6 | US-8.5 movement rates and Party summary | 5 | Exact base/encumbered rates displayed; no rounding; tests for 120 and 90 bases |
| 7 | Verification, documentation, browser pass | all | Full suite plus browser migration/sheet/privacy checks; README and execution log updated |

**Why this order**

- The v3 schema and migration are the hard prerequisite; building any field or UI before them would write v2-shaped state and defer the riskiest work.
- The projection follows the schema immediately so `player.notes` can never leak while the sheet UI is being built.
- The sheet is built once: identity, traits, abilities/AAC, and saves all live in the same drawer, so splitting them across independent UI passes would rebuild it three times.
- Weight inventory precedes the command bar and movement; both consume `weight` and its bracket helpers.
- Tests accompany each step rather than landing in a final step; the final step is verification, docs, and browser coverage.

---

### Step 0 — Contract, Privacy Allow-List, and Baseline Fixtures

**Status:** COMPLETE (2026-12-12).

**Goal:** settle the field contract before changing code, and freeze the migration baseline.

Tasks:

1. Lock the v3 field names: `inventory`, `statusEffects`, `traits`, base numeric `ac`, `weight`, `itemId`, `onUseEffect`, `combinesWith`, `spellSlots`.
2. Reuse `tests/fixtures/session-v2-full.json` as the frozen v2 migration fixture. It already contains players with string `ac`, `statusEffects`, slot-based `inventory`, and `spellSlots`.
3. Write the expected v3 mapping for that fixture, including effective-AC back-solving and removed fields.
4. Approve the public player-window allow-list: `playerName` and `xp` public; `notes` GM-only.
5. Note the version fallout to handle in Step 2: `tests/fixtures/corrupt-newer-version.json` is currently schemaVersion `3` and must be retargeted to `4`; the fixtures README and all “supports v2” assertions change.

**Frozen fixture expectation** (`tests/fixtures/session-v2-full.json`):

| Player | v2 data | v3 expectation |
| --- | --- | --- |
| Aria | `ac: "12"`; `statusEffects: ["Blessed"]`; torch `slots: 1, qty: 3`; rope `slots: 1, qty: 1`; `spellSlots: { "1": 2, "2": 0 }` | base AC `12` and effective AC `12` (abilities default, DEX 10); status effects unchanged; `traits: []`; torch and rope `weight: 100` each (qty preserved, 400 cn total); spell slots preserved; no `maxSlots` or `slots` |
| Bram | `ac: "14"`; `statusEffects: ["Poisoned", "Darkvision"]`; lantern `slots: 1`; `tokenId: "token_missing"` | base/effective AC `14`; status effects unchanged; lantern `weight: 100`; `tokenId: null` because the token does not exist; spell slots `{}` |

**Exit:** the mapping above is reviewed against the fixture and no production file has changed.

---

### Step 1 — US-8.0: Pure OSR Rules Module

**Status:** COMPLETE (2026-12-12) — `src/osr-rules.js` and `tests/osr-rules.test.js` (16 tests).

**As a** maintainer,  
**I want** every OSR calculation in one dependency-free module,  
**So that** the sheet, combat tracker, command bar, and player window share identical rules and are testable under `node --test`.

Acceptance criteria:

* [x] **Module**: `src/osr-rules.js` exports ability modifier lookup, effective AAC, saving-throw modification, coin-weight summation, load brackets, movement derivations, language bonus, and literacy. No DOM, storage, or state mutation.
* [x] **Ability modifiers** (clamped scores `3–18`, default `10`):

  | Score | Modifier | CHA reaction | Max retainers | Loyalty |
  | --- | --- | --- | --- | --- |
  | 3 | -3 | -2 | 1 | 4 |
  | 4–5 | -2 | -1 | 2 | 5 |
  | 6–8 | -1 | -1 | 3 | 6 |
  | 9–12 | 0 | 0 | 4 | 7 |
  | 13–15 | +1 | +1 | 5 | 8 |
  | 16–17 | +2 | +1 | 6 | 9 |
  | 18 | +3 | +2 | 7 | 10 |

* [x] **Effective AAC**: `effectiveAac(ac, dex) = clamp(ac + dexAcMod(dex), 0, 30)`.
  * DEX modifies armored AAC: base plate `16` with `DEX 16` (`+2`) → `18`; with `DEX 5` (`-2`) → `14`.
  * Unarmored base `10` with `DEX 16` → `12`; with `DEX 5` → `8`.
  * Stored base is never mutated by the helper.
* [x] **Saving throws**: `modified = clamp(base - (mod + (applyWis ? wisMod : 0)), 2, 20)`.
  * `death` and `breath` **never** receive WIS; their `applyWis` is forced `false` and the helper ignores any supplied WIS.
  * `wands`, `paralysis`, and `spells` apply WIS by default.
  * A `+2` WIS modifies a `wands` base `9` to `7`; the same WIS leaves `death` `8` and `breath` `13` unchanged.
* [x] **Weight/encumbrance**: `usedCn = Σ(qty × weight)`; brackets `0–400`, `401–600`, `601–800`, `801–1600`, `>1600` with movement multipliers `1`, `0.75`, `0.5`, `0.25`, `0`.
* [x] **Movement, no rounding**: `baseCombat = baseExploration / 3`, `baseOverland = baseExploration / 5`; bands multiply those values exactly.
  * Base `120` (exploration / combat / overland): `120' / 40' / 24 mi/day`; bands `90' / 30' / 18`, `60' / 20' / 12`, `30' / 10' / 6`, `0`.
  * Base `90` (exploration / combat / overland): `90' / 30' / 18 mi/day`; bands `67.5' / 22.5' / 13.5`, `45' / 15' / 9`, `22.5' / 7.5' / 4.5`, `0`.
  * No `floor`, `ceil`, or integer coercion in any rate or band; formatting shows `.5` values.
* [x] **Literacy/languages**: INT bonus languages `0–+3`; literacy thresholds `3–5` Illiterate, `6–8` Basic, `9–18` Literate.
* [x] **Tests** (`tests/osr-rules.test.js`): modifier boundaries (`3`, `8`, `9`, `12`, `13`, `18`), armored/unarmored AAC with positive and negative DEX, WIS exclusion on death/breath, save clamping, exact 90-base movement bands, weight brackets, literacy thresholds.

---

### Step 2 — US-8.6a: Schema v3 and Migration

**Status:** COMPLETE (2026-12-12) — schema v3, v2→v3 migration, consumer updates, version fallout.

**As a** maintainer,  
**I want** v3 to land as one atomic schema and migration change,  
**So that** every later step writes real v3 data and existing sessions upgrade without loss.

Acceptance criteria:

* [x] **Version**: `SCHEMA_VERSION = 3` in `src/migrations.js`; register `2 -> 3`; the chain `1 -> 2 -> 3` works.
* [x] **Player normalization** (`src/core.js`): `sanitizePlayer()` normalizes:
  * `playerName` (string, default `""`), `name` (string, primary token/combat identifier), `class`/`race` (string, default `""`)
  * `level` (integer `>= 1`, default `1`), `xp` (integer `>= 0`, default `0`)
  * `ac` (integer base AAC clamped `0–30`, default `10`)
  * `statusEffects` (deduplicated strings, default `[]`) and `traits` (deduplicated strings, default `[]`)
  * `spellSlots` (levels `1–9`, integer counts `0–99`)
  * `abilities` (six scores clamped `3–18`, default `10`)
  * `saves` (`base` `1–20` default `14`, `mod` `-10..+10` default `0`, `applyWis`); `death` and `breath` force `applyWis: false`
  * `movement.baseExploration` (integer `>= 0`, default `120`)
  * `languages` (deduplicated, default `["Alignment", "Common"]`)
  * `inventory` entries with `id`, `itemId`, `name`, `qty`, `weight`, `equipped`, `onUseEffect`, `combinesWith`, `notes`; **no `slots`**
  * `notes` (GM-only string, default `""`)
* [x] **Removed fields**: `player.maxSlots` and every `inventory[].slots` are gone after normalization.
* [x] **Migration transforms** (see table below): inventory slots → weight; map-pin/token `item.slots` → weight; numeric base AC back-solved from legacy effective AC; `Infravision` moved from `statusEffects` to `traits`; spell slots preserved; new defaults filled.
* [x] **Version fallout**: retarget `tests/fixtures/corrupt-newer-version.json` to schemaVersion `4`; update the fixtures README and every rejection message/assertion that says “supports v2”; keep `session-v2-full.json` frozen as the v2 fixture; update schema assertions across `tests/migration.test.js`, `tests/players.test.js`, `tests/session.test.js`, and `tests/storage.test.js`.
* [x] **Tests**: v1→v3 and v2→v3 lossless migration, removed fields absent, item metadata and spell slots preserved, `Infravision` in traits, effective AC unchanged by migration, export/re-import round-trip.

#### Migration map (v2 → v3)

| v2 input | v3 output |
| --- | --- |
| `schemaVersion: 2` | `schemaVersion: 3` |
| `player.maxSlots` | removed; capacity is the fixed `1600 cn` |
| `inventory[].slots` | `weight = slots * 100` cn when `weight` is absent, then `slots` removed |
| `inventory[]` missing metadata | `qty` defaults to 1, `equipped` to `true`, `itemId`/`onUseEffect` to `null`, `combinesWith` to `[]` |
| `inventory` metadata | `itemId`, `onUseEffect`, `combinesWith` preserved |
| `notes[].item.slots`, `tokens[].item.slots` | `weight = slots * 100`, `slots` removed, item metadata preserved |
| `ac: "12"`/`12` | numeric base AC preserving v2 effective AC: `base = clamp(legacy - dexMod, 0, 30)`; empty → `10` |
| `statusEffects: ["Infravision", ...]` | `"Infravision"` moves to `traits`; other effects stay in `statusEffects` |
| `spellSlots` | preserved, clamped to levels `1–9` and `0–99` |
| new identity/ability/save/movement/language fields | defaults from the contract |

---

### Step 3 — US-8.7: Player Window Projection and Privacy

**Status:** COMPLETE (2026-12-13) — explicit public allow-list, derived AAC/load/movement, notes stripped.

**As a** player,  
**I want** the shared window to show the public character sheet without GM secrets,  
**So that** the table sees AAC, saves, load, and movement while private notes stay with the GM.

Acceptance criteria:

* [x] **Allow-list projection** (`src/sync.js`): projects `id`, `playerName`, `name`, `class`, `race`, `level`, `xp`, `tokenId` (nulled when the token is hidden), `hp`, base `ac`, `effectiveAac`, `statusEffects`, `traits`, `spellSlots`, `abilities`, `saves`, `movement`, `languages`, `inventory`, `usedCn`, and movement rates.
* [x] `playerName` and `xp` are explicitly public.
* [x] `notes` is never sent; any future GM-only player field defaults to private until added to the allow-list.
* [x] Derived values (`effectiveAac`, `usedCn`, rates) are computed with `src/osr-rules.js`, not duplicated in `sync.js`.
* [x] Tests: projection includes `playerName`/`xp`/`traits`/`spellSlots`, omits `notes`, nulls hidden token links, and keeps AAC/load consistent with the GM sheet.

---

### Step 4 — US-8.1, US-8.2, US-8.3: Character Sheet Core

**Status:** COMPLETE (2026-12-13) — sheet drawer, Party identity line, abilities/AAC, saves, and combat prefill.

One sheet build: identity/progression/traits/languages, abilities and AAC, and saving throws. Implement as one UI pass with tests per section.

#### 4a — Identity, Traits, and Languages (US-8.1)

* [x] **Fields**: `playerName`, `name`, `class`, `race`, `level`, `xp`, `languages`, `traits` per the Step 2 contract.
* [x] **Party card**: character `name` prominent; subtitle `playerName · {race} {class} Lv {level}`.
* [x] **Sheet editor**: inputs for identity/progression; chip editors for languages and **traits** (Infravision is a trait, not a status effect).
* [x] **Allowance hints**: bonus languages (`+0` to `+3`) and literacy from INT (`Illiterate`/`Basic`/`Literate`).
* [x] **Tests**: identity defaults/limits, trait chip dedupe, language default, literacy boundaries.

#### 4b — Abilities and Effective AAC (US-8.2)

* [x] **Ability storage**: six scores clamped `3–18`, default `10`.
* [x] **Modifier lookup**: table from Step 1, including CHA reaction/retainers/loyalty.
* [x] **Stored base AAC**: `player.ac` integer `0–30`, default `10`, edited directly; armor/magic values live here or in item notes.
* [x] **Effective AAC**: `clamp(ac + dexAcMod, 0, 30)`; DEX applies to armored and unarmored AAC.
* [x] **Display**: labels say **AAC (Ascending AC)** and show the breakdown (`base 16 + DEX +2 = 18`).
* [x] **Unarmored suggestion**: base `10`, effective `10 + DEX`; applying it writes the stored base only.
* [x] **Combat prefill** (`src/combat.js`): linking by `tokenId` pre-fills effective AAC and the DEX initiative modifier; it never rewrites the player's stored base.
* [x] **Tests**: armored DEX in both directions, clamp, sheet prefill, combat prefill.

#### 4c — Base and Modified Saving Throws (US-8.3)

* [x] **Categories**: `death`, `wands`, `paralysis`, `breath`, `spells`, each `{ base, mod, applyWis }`.
* [x] **WIS rules**: `death` and `breath` force `applyWis: false` and show no WIS toggle; `wands`/`paralysis`/`spells` default `true` with a toggle.
* [x] **Formula**: `clamp(base - (mod + (applyWis ? wisMod : 0)), 2, 20)`.
* [x] **UI**: five-row table with editable base and mod, WIS toggle where allowed, read-only modified target.
* [x] **Tests**: WIS cannot affect death/breath; WIS lowers wands/paralysis/spells; clamp at 2 and 20.

---

### Step 5 — US-8.4: Weight Inventory, Command Bar, and Map Pins

**Status:** COMPLETE (2026-12-13) — inline item edits, load badge, weight-based commands and pins.

**As a** GM or player,  
**I want** carried weight in `cn` and a live load total,  
**So that** treasure and gear immediately affect encumbrance and movement.

Acceptance criteria:

* [x] **Item schema**: `id`, `itemId`, `name`, `qty`, `weight`, `equipped`, `onUseEffect`, `combinesWith`, `notes`; no `slots` or `maxSlots`.
* [x] **Load calculation**: `Σ(qty × weight)` against `1600 cn`; display `{usedCn} / 1600 cn`, a bar, and a bracket badge (`Unencumbered`, `Light`, `Medium`, `Heavy`, `Overloaded`).
* [x] **Sheet/Party UI**: weight and quantity editable in the inventory list; load updates live.
* [x] **Command bar**: `pickup` and `drop` read/write `weight`, recalculate load, and append a warning when the bracket or `1600 cn` limit is crossed.
* [x] **Map pins/tokens**: their item payload uses `weight`; dropping creates a weighted, takeable pin; pickup carries the weight into inventory.
* [x] **Tests**: weight sums, bracket boundaries, metadata preservation, pickup/drop weight transfer, warning text.

---

### Step 6 — US-8.5: Movement Rates and Party Summary

**Status:** COMPLETE (2026-12-13) — exact Base vs. Encumbered table and active Party rates.

**As a** GM,  
**I want** Base and Encumbered rates for Overland, Exploration, and Combat,  
**So that** exploration turns, combat movement, and travel match the load carried.

Acceptance criteria:

* [x] **Base movement**: `baseExploration` default `120`, supports `90` and custom non-negative values.
* [x] **Base rates**: exploration = `baseExploration`; combat = `baseExploration / 3`; overland = `baseExploration / 5`.
* [x] **Bands, no rounding**: multipliers `1`, `0.75`, `0.5`, `0.25`, `0` applied exactly.
  * Base `120` (exploration / combat / overland): `120 / 40 / 24`; `90 / 30 / 18`; `60 / 20 / 12`; `30 / 10 / 6`; `0`.
  * Base `90` (exploration / combat / overland): `90 / 30 / 18`; `67.5 / 22.5 / 13.5`; `45 / 15 / 9`; `22.5 / 7.5 / 4.5`; `0`.
  * `.5` values are displayed, never rounded or truncated.
* [x] **UI**: sheet shows a 3-row Base vs. Encumbered comparison; Party card shows the active exploration/combat rates.
* [x] **Tests**: exact 120 and 90 band values, overload `0`, no rounding, live update after inventory changes.

---

### Step 7 — Verification, Documentation, and Browser Pass

**Status:** COMPLETE (2026-12-13) — 266 unit tests, 10/10 final browser checks, export/re-import verified.

Acceptance criteria:

* [x] `node --test` green, including rules, migration, projection, players, commands, storage, and sync suites.
* [x] Browser pass: load a v2 session and confirm the lossless migration; edit identity/traits/abilities/saves; verify effective AAC with armored DEX; check weight/load and exact movement; open a player window and confirm public fields (`playerName`, `xp`, AAC, saves, load, rates) and absence of `notes`.
* [x] Session export/re-import and reload preserve every v3 field and drop `maxSlots`/`slots`.
* [x] README state-snapshot example and version policy updated to v3; execution log entry written.
* [x] No dependency added; no silent data loss.

---

## Test Matrix

| Area | File | Must cover |
| --- | --- | --- |
| Rules | `tests/osr-rules.test.js` | Ability boundaries, effective AAC armored/unarmored, WIS exclusion, save clamps, exact 90 bands, brackets, literacy |
| Migration | `tests/migration.test.js` | v1→v3 and v2→v3, removed fields, inventory/pin weights, AC back-solve, Infravision→traits, spell slots, v4 rejection fixture |
| Projection | `tests/sync.test.js` | Public allow-list, `playerName`/`xp`, `traits`, `spellSlots`, no `notes`, hidden token links, derived values |
| Player sheet | `tests/players.test.js` | Identity/traits/languages, abilities/AAC, saves, inventory weights, load, rates |
| Commands | `tests/commands.test.js` | Pickup/drop weight transfer, pin metadata, bracket warnings |
| Browser | throwaway Playwright run | Migration, sheet editing, player-window privacy, reload/export |

---

## Definition of Done

- All eight steps complete, with tests written inside each step.
- A v2 snapshot upgrades to v3 with unchanged effective AC, preserved spell slots/item metadata, and `Infravision` in traits.
- `player.maxSlots` and every `slots` field are absent from v3 state and exported JSON.
- Effective AAC includes DEX for armored characters; movement bands are exact and unrounded.
- WIS never modifies Death/Poison or Breath Weapon saves.
- `playerName` and `xp` reach the player window; `notes` never does.
- No new runtime dependency; the zero-build, offline-first architecture is unchanged.

---

## Progress Log

### 2026-12-12 — Step 0 and Step 1

- Step 0 completed: v3 field names, privacy allow-list, the frozen `session-v2-full.json` baseline, and its expected v3 mapping are recorded above.
- Step 1 completed: added `src/osr-rules.js` with ability/CHA modifiers, stored-base + effective AAC (DEX applies while armoured), WIS-gated saving throws, `cn` weight and load brackets, exact unrounded movement, and INT language/literacy rules.
- Added `tests/osr-rules.test.js` (16 tests): modifier boundaries, CHA table, armoured/unarmoured AAC, death/breath WIS exclusion, save clamping, bracket boundaries, 120/90 movement bands including `.5` values, and literacy.
- `node --test`: 256 tests, 256 pass.
- Next: Step 2 — schema v3 and migration.

### 2026-12-12 — Step 2

- Bumped `SCHEMA_VERSION` to 3 and added the `2 -> 3` migration; the v1 chain now runs `1 -> 2 -> 3`.
- Expanded `normalizePlayer()` with identity (`playerName`, class, race, level, xp), numeric base AAC, abilities, five saves (death/breath never apply WIS), movement, languages, traits, spell slots, weighted inventory, and GM-only notes.
- Removed `maxSlots` and inventory `slots`; legacy slots convert to `weight = slots * 100` cn, and descriptions become inventory `notes`.
- Migrated map-pin and token item metadata from `slots` to `weight`, preserved `spellSlots`, moved `Infravision` from status effects to traits, and back-solved legacy AC so the effective AAC is unchanged.
- Adapted the player data API, Party card, item form, and command bar to weight-based items; the player projection no longer sends `notes`.
- Retargeted `corrupt-newer-version.json` to v4 and updated fixtures README, session/schema assertions, and the README schema/version sections.
- `node --test`: 260 tests, 260 pass. Browser smoke: 8/8 (v2 migration, Party AAC/cn, editor without maxSlots, weight-only item form, reload, player-notes privacy, no console errors).
- Next: Step 3 — player-window projection and privacy (replace the interim `notes` deletion with the full public allow-list).

### 2026-12-13 — Step 3

- Replaced the interim `notes` deletion with an explicit public allow-list in `src/sync.js`: identity (`playerName`, name, class, race, level, xp), token link, HP, stored base AC, effective AAC, status effects, traits, spell slots, abilities, saves, movement, languages, inventory, `usedCn`, and `movementRates`.
- Derived values come from `src/osr-rules.js` (`effectiveAac`, `usedCn`, `movementRates`), not duplicated in `sync.js`; unknown player and item fields are omitted by construction.
- Hidden token links are nulled; `notes` is absent from the projected object; the GM source state is untouched.
- `tests/sync.test.js` gained an allow-list/privacy test covering public identity, traits, spell slots, armoured DEX AAC, 500 cn load, exact movement rates, hidden token links, unknown-field stripping, and no mutation.
- Browser smoke: 6/6 — player window received `playerName`/`xp`/traits/spell slots/AAC, no GM notes or hidden fields, and the Party view rendered Aria's AAC 18, 400 cn load, conditions, and spell slots.
- `node --test`: 261 tests, 261 pass.
- Next: Step 4 — character-sheet core (identity/traits/languages, abilities/effective AAC, saves).

### 2026-12-13 — Step 4

- Added a GM-only Character Sheet drawer (`src/players.js`) with identity/progression fields, HP/token/notes, language and trait chip editors, a six-ability grid, stored base AAC with a live effective-AAC breakdown and base-10 shortcut, and a five-row saving-throw table.
- Live calculations use `src/osr-rules.js`: ability modifiers, DEX AAC, language/literacy hints, open-doors odds, CHA retainers/loyalty, and modified save targets. WIS is applied only to wands/paralysis/spells; Death/Poison and Breath show no WIS toggle.
- The Party card now shows `playerName · race class · Lv level` plus effective AAC and cn load.
- `updatePlayer()` accepts save edits (forcing death/breath WIS off) and identity/traits/languages; combat linking uses `playerCombatDefaults()` to pre-fill effective AAC and DEX initiative from the linked token without changing the stored base.
- `openFormDialog()` gained an optional field-change hook so combat can react to token selection.
- Tests: 263 unit tests pass; added open-doors coverage and combat-prefill coverage.
- Browser smoke: 9/9 — sheet controls, live AAC/language/save calculations, trait/language chips, saved identity/abilities/saves/traits/languages, Party subtitle/AAC, combat prefill (18 AAC, +2 init), stored base unchanged, no console errors. Screenshot reviewed.
- Next: Step 5 — weight inventory, command bar, and map pins.

### 2026-12-13 — Step 5

- Party inventory rows gained an edit action with weight, quantity, equipped, name, and notes fields; `updateInventoryItem()` clamps values and preserves `itemId`, `onUseEffect`, and `combinesWith`.
- The Party encumbrance block now always shows a bracket badge (Unencumbered/Light/Medium/Heavy/Overloaded) alongside `used / 1600 cn` and the progress bar.
- Command-bar pickup and drop read/write `weight`, recalculate load, and append a warning naming the new bracket and movement rates (or overload status) when a bracket is crossed.
- Dropped items keep their weight on the map pin and return to the pack with that weight; pickup no longer removes a pin when the pack is full.
- Tests: 266 unit tests pass; added inventory-edit metadata preservation, pickup bracket warning, drop bracket warning, and drop→pickup weight-transfer coverage.
- Browser smoke: 4/4 — initial Unencumbered badge, editing weight/qty moves load to 700 cn / Medium, pickup of a 1000 cn anvil logs “Overloaded; movement 0” at 1700/1600, pin removed, no console errors. Screenshot reviewed.
- Next: Step 6 — movement rates and Party summary.

### 2026-12-13 — Step 6

- Added a Movement section to the character sheet with an editable base exploration rate and a three-row Base vs. Encumbered table (exploration ft/turn, combat ft/round, overland mi/day), plus the current load and bracket badge.
- Rates are computed with `baseMovementRates()` and `movementRates()` from `src/osr-rules.js`; no floor/ceil coercion, and `.5` values display exactly.
- The Party card now shows the active exploration/combat rates with the current bracket, updating after edits to base movement or inventory weight.
- `updatePlayer()` already clamps the base movement; the sheet now persists Its value instead of reusing the old one.
- Tests: 266 unit tests pass; added 120-base overload zero rates and movement-update boundaries.
- Browser smoke: 8/8 — 120/40/24 initial rates, live 90/30/18 base change, persisted base drives the Party card, 500 cn load renders 67.5/22.5/13.5 for a 90-base Light character, and 3200 cn renders 0/0 Overloaded; no console errors. Screenshot reviewed.
- Next: Step 7 — verification, documentation, browser pass.

### 2026-12-13 — Step 7 (final verification)

- `node --test`: 266 tests, 266 pass across rules, migration, projection, players, commands, storage, and sync.
- Final browser pass 10/10: v2→v3 migration; sheet identity/traits/languages/abilities/saves; armoured DEX AAC 18; 90-base movement; 500 cn Light at 67.5/22.5/13.5; autosave reload; schema-v3 export with no `maxSlots`/`slots`; lossless re-import; player window received `playerName`, `xp`, traits, spell slots, base AAC, saves, load, and active rates; GM notes absent; no console errors.
- Export/re-import comparison was field-for-field on the player array; the downloaded file retained every v3 field and no legacy slot fields.
- Documentation updated: README state snapshot now includes a v3 player example, version policy describes the v1/v2→v3 path, testing notes reflect weight/AAC/saves and v3 migration, and the character sheet/movement are covered in the running-the-table notes.
- No dependencies added. No data-loss paths found.

**Epic 8 is complete.**
