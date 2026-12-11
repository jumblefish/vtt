# Project Tasks — Player Character Sheet & Encumbrance (Epic 8)

Expansion tasks for `FEAT-13` (`src/players.js`) to support full Old-School Essentials (OSE) / B/X character records, **Ascending Armor Class (AAC)**, coin-weight (`cn`) encumbrance, and derived movement rates under `schemaVersion: 3`.

---

## Architecture & Schema Contract (`schemaVersion: 3`)

* **Zero-Build ES Modules**: All OSR rule lookups (ability modifiers, save offsets, encumbrance brackets, and movement conversions) live in pure functions (`src/osr-rules.js`) testable via `node --test`.
* **Ascending AC Standard**: Unarmored baseline AAC is `10` (`10 + DEX AC modifier`). Positive `DEX` modifiers increase AAC; negative `DEX` modifiers decrease AAC.
* **Stored vs. Derived Fields**: Raw inputs are persisted in `state.players[]`; modifiers, modified saving throw targets, total carried weight (`cn`), and encumbered movement rates are computed at runtime to prevent state drift.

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
  "conditions": ["Infravision"],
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
  "items": [
    {
      "id": "item-1",
      "name": "Plate mail",
      "qty": 1,
      "weight": 500,
      "equipped": true,
      "notes": "AAC 16 (base 10 + 6 armor)"
    },
    {
      "id": "item-2",
      "name": "Torch",
      "qty": 6,
      "weight": 20,
      "equipped": false,
      "notes": "60 min duration each"
    }
  ],
  "notes": "GM-only secret notes stripped before BroadcastChannel player sync"
}
```

---

## User Stories & Acceptance Criteria

### US-8.1: Character Identity, Progression & Languages
**As a** Game Master or player,  
**I want** to record each party member's player name, character name, class, race, level, experience points, and spoken languages,  
**So that** full party identity, progression, and communication capabilities are tracked inside the VTT.

#### Acceptance Criteria
* [ ] **Schema Fields (`src/core.js`)**: `sanitizePlayer()` normalizes:
  * `playerName` (string, real-world player name, default `""`)
  * `name` (string, character name; preserved as primary identifier for token and combat linking)
  * `class` (string, e.g., `"Fighter"`, `"Magic-User"`, `"Dwarf"`, default `""`)
  * `race` (string, e.g., `"Human"`, `"Dwarf"`, `"Elf"`, `"Halfling"`, default `""`)
  * `level` (integer clamped $\ge 1$, default `1`)
  * `xp` (integer clamped $\ge 0$, default `0`)
  * `languages` (deduplicated array of non-empty strings, default `["Alignment", "Common"]`)
* [ ] **Party Card UI (`src/players.js`)**: Displays character `name` prominently with `playerName` and `{race} {class} Lv {level}` as a subtitle.
* [ ] **Character Sheet Editor (`src/players.js`)**: Provides inputs for all identity/progression fields and a tag/chip editor to add or remove spoken languages.
* [ ] **Language Allowance Hint**: Displays bonus language count (`+0` to `+3`) and literacy status (`Illiterate`, `Basic`, `Literate`) derived from `abilities.int`.

---

### US-8.2: Ability Scores & Derived OSR Modifiers (Ascending AC)
**As a** Game Master,  
**I want** to enter the six standard ability scores (`STR`, `INT`, `WIS`, `DEX`, `CON`, `CHA`) and see their OSE modifiers calculated automatically using Ascending AC conventions,  
**So that** attack rolls, Ascending AC, saving throws, HP per Hit Die, initiative, and retainer checks stay accurate without manual lookup.

#### Acceptance Criteria
* [ ] **Ability Storage (`src/core.js`)**: `player.abilities` stores integer scores clamped `3–18` (default `10`) for `str`, `int`, `wis`, `dex`, `con`, and `cha`.
* [ ] **Standard B/X / OSE Modifier Lookup (`src/osr-rules.js`)**:
  * **3**: `-3` (CHA reaction `-2`, max retainers `1`, loyalty `4`)
  * **4–5**: `-2` (CHA reaction `-1`, max retainers `2`, loyalty `5`)
  * **6–8**: `-1` (CHA reaction `-1`, max retainers `3`, loyalty `6`)
  * **9–12**: `0` (CHA reaction `0`, max retainers `4`, loyalty `7`)
  * **13–15**: `+1` (CHA reaction `+1`, max retainers `5`, loyalty `8`)
  * **16–17**: `+2` (CHA reaction `+1`, max retainers `6`, loyalty `9`)
  * **18**: `+3` (CHA reaction `+2`, max retainers `7`, loyalty `10`)
* [ ] **Ascending AC Convention**:
  * Unarmored baseline Ascending AC is **`10`** (`10 + DEX AC modifier`).
  * Positive `DEX` modifiers (`+1` to `+3`) **increase** Ascending AC (`DEX 16` $\rightarrow$ `+2` AC $\rightarrow$ unarmored AAC `12`).
  * Negative `DEX` modifiers (`-1` to `-3`) **decrease** Ascending AC (`DEX 5` $\rightarrow$ `-2` AC $\rightarrow$ unarmored AAC `8`).
  * All UI labels, tooltips, and inputs explicitly denote **AAC (Ascending AC)** with default `10` (clamped `0–30`).
* [ ] **Displayed Secondary Derivations**:
  * **STR**: Melee Attack/Damage modifier and Open Doors (`1-in-6` to `5-in-6`).
  * **INT**: Bonus languages (`0` to `+3`) and Literacy.
  * **WIS**: Magic Save modifier (`-3` to `+3`).
  * **DEX**: Ascending AC modifier (`-3` to `+3`), Missile Attack modifier (`-3` to `+3`), and Individual Initiative modifier.
  * **CON**: Hit Points per Hit Die modifier (`-3` to `+3`).
  * **CHA**: Reaction modifier (`-2` to `+2`), Max Retainers, and Retainer Loyalty.
* [ ] **Combat Tracker Sync (`src/combat.js`)**: Linking a player to combat pre-fills their Ascending AC and DEX initiative modifier.

---

### US-8.3: Base & Modified Saving Throws
**As a** Game Master,  
**I want** to track all five OSE saving throw categories with both **Base** target numbers and **Modified** target numbers,  
**So that** Wisdom magic bonuses and magic item modifiers are immediately visible during play.

#### Acceptance Criteria
* [ ] **Five Saving Throw Categories (`src/core.js`)**: `player.saves` stores objects `{ base, mod, applyWis }` (`base` clamped `1–20`, default `14`; `mod` clamped `-10` to `+10`, default `0`; `applyWis` boolean) for:
  1. `death` (**Death / Poison**, default `applyWis: false`)
  2. `wands` (**Wands**, default `applyWis: true`)
  3. `paralysis` (**Paralysis / Petrification**, default `applyWis: true`)
  4. `breath` (**Breath Weapon**, default `applyWis: false`)
  5. `spells` (**Spells / Rods / Staves**, default `applyWis: true`)
* [ ] **Modification Formula (`src/osr-rules.js`)**:
  * Because OSE saving throws are roll-over `d20 >= target`, positive bonuses lower the target number needed:
    $$\text{Modified Target} = \max\Big(2,\ \text{base} - \big(\text{mod} + (\text{applyWis} ? \text{wisMod} : 0)\big)\Big)$$
* [ ] **UI Presentation (`src/players.js`)**: Renders a 5-row Saving Throws table showing **Category**, **Base** (editable), **WIS Toggle**, **Mod** (editable), and **Modified** (read-only bold target number).

---

### US-8.4: Weight-Based Inventory & Coin-Weight Encumbrance
**As a** Game Master or player,  
**I want** each carried item to record quantity and weight in OSR coins (`cn`), automatically summing total encumbrance,  
**So that** treasure hauls and heavy gear immediately reflect total load carried.

#### Acceptance Criteria
* [ ] **Item Data Structure (`src/core.js`)**: Each entry in `player.items` stores:
  * `id` (string)
  * `name` (string)
  * `qty` (integer $\ge 1$, default `1`)
  * `weight` (number $\ge 0$, unit weight in coins `cn`, default `0`)
  * `equipped` (boolean, default `true`)
  * `notes` (string, optional)
* [ ] **Encumbrance Calculation (`src/osr-rules.js`)**:
  * Total encumbrance is $\sum (\text{item.qty} \times \text{item.weight})$ in `cn`.
  * Standard maximum capacity is `1600 cn` (`160 lbs`).
  * UI displays `{usedCn} / 1600 cn`, a visual encumbrance bar, and a load bracket badge (`Unencumbered`, `Light`, `Medium`, `Heavy`, or `Overloaded`).
* [ ] **Command Bar Integration (`src/commands.js`)**:
  * `pickup <item>` and `drop <item>` recalculate total `cn` immediately.
  * If `pickup` causes total encumbrance to cross a movement bracket or exceed `1600 cn`, the command log dock appends a warning noting the new movement rate or overload status.

---

### US-8.5: Base & Encumbered Movement Rates (Overland, Exploration & Combat)
**As a** Game Master,  
**I want** to see each character's **Base** and **Encumbered** movement rates across Overland (`miles/day`), Exploration (`feet/turn`), and Combat (`feet/round`),  
**So that** dungeon exploration turns, combat positioning, and hex-crawl travel stay synchronized with carried weight.

#### Acceptance Criteria
* [ ] **Base Movement (`src/core.js`, `src/osr-rules.js`)**:
  * `player.movement.baseExploration` stores unencumbered dungeon exploration speed in feet per turn (default `120`, supporting `90` for Dwarves/Halflings or custom values $\ge 0$).
  * Base derived rates follow OSE formulas:
    * **Base Exploration**: `baseExploration` ft/turn (e.g., `120'`)
    * **Base Combat**: $\lfloor \text{baseExploration} / 3 \rfloor$ ft/round (e.g., `40'`)
    * **Base Overland**: $\lfloor \text{baseExploration} / 5 \rfloor$ miles/day (e.g., `24` mi/day)
* [ ] **Encumbered Movement Table (`src/osr-rules.js`)**:
  * `0 – 400 cn`: `100%` of base (`120'` turn / `40'` round / `24` mi/day)
  * `401 – 600 cn`: `75%` of base (`90'` turn / `30'` round / `18` mi/day)
  * `601 – 800 cn`: `50%` of base (`60'` turn / `20'` round / `12` mi/day)
  * `801 – 1600 cn`: `25%` of base (`30'` turn / `10'` round / `6` mi/day)
  * `> 1600 cn`: `0%` (0' turn / 0' round / 0 mi/day — Overloaded)
* [ ] **UI Presentation (src/players.js)**:
	• Character Sheet displays a 3-row Movement table comparing Base vs. Encumbered across Overland (mi/day), Exploration (ft/turn), and Combat (ft/round).
	• Compact Party sidebar card displays the active encumbered Exploration / Combat rate (e.g., 90' / 30').

US-8.6: Schema v3 Migration, Player Window Sync & Unit Tests

As a maintainer,
I want seamless migration from schemaVersion: 2 snapshots, safe projection to the BroadcastChannel player window, and automated node:test coverage,
So that existing sessions upgrade without data loss and all OSR calculations remain regression-free.

Acceptance Criteria

• Schema Migration (src/migrations.js):
	• Bump SCHEMA_VERSION from 2 to 3.
	• Register a 2 -> 3 migration step that populates default identity, ability scores (10), Ascending AC (10), saving throws (14), baseExploration: 120, and converts legacy item slots into qty: 1, weight: slots * 100 (cn) when weight is absent.
	• Add a frozen v2 session fixture in tests/fixtures/ and verify lossless upgrade in tests/migration.test.js.
• Player Window Sync (src/sync.js):
	• BroadcastChannel player projections include the expanded public player stats (identity, AAC, HP, conditions, encumbrance cn, and movement rates) while stripping player.notes (GM-only).
• Automated Test Suite (tests/players.test.js):
	• Verify ability modifier boundaries (3–18), Ascending AC calculation (10 + DEX mod), base vs. modified saving throws, coin-weight summation (qty * weight), all five encumbrance movement brackets (0–400, 401–600, 601–800, 801–1600, >1600), and JSON export/import round-trips via node --test.

Implementation Checklist by File

1. Create src/osr-rules.js — Pure ability lookup helpers, Ascending AC calculation, modified saving throw math, total cn encumbrance sum, and movement rate derivations (overland, exploration, combat).
2. Update src/core.js — Extend sanitizePlayer() and default factory helpers for playerName, class, race, level, xp, abilities, saves, movement, languages, and weighted items.
3. Update src/migrations.js — Bump SCHEMA_VERSION to 3 and implement the 2 -> 3 migration step.
4. Update src/players.js & styles.css — Render the expanded Party sidebar summary and interactive Character Sheet drawer (Ascending AC, Abilities grid, 5-row Saving Throws, 3-row Movement table, Languages chip editor, and weighted Inventory).
5. Update src/combat.js, src/commands.js, & src/sync.js — Wire Ascending AC and DEX initiative into combat linking, add encumbrance threshold warnings to pickup/drop, and project safe public player fields to the player window.
6. Update tests/players.test.js & tests/migration.test.js — Add frozen v2 fixture migration tests and unit tests for all OSR derivations and round-trip serialization.

