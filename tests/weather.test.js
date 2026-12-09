/* Biome weather: 2d6 tables, overrides, reminders, and state clamping. */

import test from "node:test";
import assert from "node:assert/strict";

import { normalizeState } from "../src/core.js";
import {
  BIOMES,
  BIOME_IDS,
  CONDITIONS,
  WEATHER_TABLES,
  WIND_LEVELS,
  conditionHasEffect,
  generateWeather,
  roll2d6,
  weatherLabel,
  weatherSummary,
  weatherWithCondition,
} from "../src/weather.js";

test("2d6 rolls span 2 to 12", () => {
  assert.equal(roll2d6(() => 0), 2);
  assert.equal(roll2d6(() => 0.999), 12);
  assert.equal(roll2d6(() => 0.5), 8);
  for (let index = 0; index < 200; index += 1) {
    const roll = roll2d6();
    assert.ok(roll >= 2 && roll <= 12);
    assert.ok(Number.isInteger(roll));
  }
});

test("all five biomes have complete tables", () => {
  assert.equal(BIOMES.length, 5);
  assert.deepEqual(BIOME_IDS, ["temperate", "mountain", "swamp", "arctic", "desert"]);
  for (const biome of BIOME_IDS) {
    for (let roll = 2; roll <= 12; roll += 1) {
      const entry = WEATHER_TABLES[biome][roll];
      assert.ok(entry, `${biome} roll ${roll}`);
      const [condition, intensity, wind] = entry;
      assert.ok(CONDITIONS.includes(condition), `${biome} ${roll} condition`);
      assert.ok(intensity >= 0 && intensity <= 3, `${biome} ${roll} intensity`);
      assert.ok(WIND_LEVELS.includes(wind), `${biome} ${roll} wind`);
    }
  }
});

test("generation is deterministic for an injected roll", () => {
  const weather = generateWeather({ biome: "temperate", roll: 10 });
  assert.equal(weather.condition, "storm");
  assert.equal(weather.intensity, 2);
  assert.equal(weather.wind, "strong");
  assert.match(weather.mechanicalNote, /Missile fire -2/);
  assert.equal(weather.enabled, true);
  assert.equal(weather.showCanvasEffect, false);

  const withEffects = generateWeather({ biome: "arctic", roll: 4, effects: true });
  assert.equal(withEffects.showCanvasEffect, true);
  assert.equal(withEffects.condition, "snow");
});

test("unknown biomes fall back and rolls clamp to the table", () => {
  assert.equal(generateWeather({ biome: "moon", roll: 7 }).biome, "temperate");
  assert.deepEqual(generateWeather({ biome: "temperate", roll: 99 }).condition, WEATHER_TABLES.temperate[12][0]);
  assert.deepEqual(generateWeather({ biome: "temperate", roll: 0 }).condition, WEATHER_TABLES.temperate[2][0]);
});

test("manual overrides keep biome and display choices", () => {
  const base = generateWeather({ biome: "swamp", roll: 2, effects: true });
  const storm = weatherWithCondition(base, "storm");
  assert.equal(storm.condition, "storm");
  assert.equal(storm.biome, "swamp");
  assert.equal(storm.showCanvasEffect, true);
  assert.match(storm.mechanicalNote, /movement halved/);
  assert.equal(storm.intensity, 3);
  assert.equal(storm.wind, "strong");

  const custom = weatherWithCondition(base, "fog", { intensity: 3, wind: "gale" });
  assert.equal(custom.intensity, 3);
  assert.equal(custom.wind, "gale");
  assert.match(custom.mechanicalNote, /Visibility 30 ft/);

  assert.equal(weatherWithCondition(base, "lava").condition, "clear");
});

test("conditions report whether they draw canvas effects", () => {
  assert.equal(conditionHasEffect("rain"), true);
  assert.equal(conditionHasEffect("storm"), true);
  assert.equal(conditionHasEffect("snow"), true);
  assert.equal(conditionHasEffect("fog"), true);
  assert.equal(conditionHasEffect("clear"), false);
  assert.equal(conditionHasEffect("overcast"), false);
});

test("labels summarise the weather", () => {
  const weather = generateWeather({ biome: "desert", roll: 7 });
  assert.equal(weatherLabel(weather), "Storm");
  assert.match(weatherSummary(weather), /Storm · Gale wind/);
  assert.equal(weatherSummary({ enabled: false }), "Weather off");
});

test("the state schema clamps weather and keeps lighting", () => {
  const state = normalizeState({
    world: {
      lightingEnabled: true,
      weather: { enabled: true, biome: "moon", condition: "lava", intensity: 9, wind: "hurricane", mechanicalNote: "x".repeat(400) },
    },
  });
  assert.equal(state.world.lightingEnabled, true);
  assert.equal(state.world.weather.biome, "temperate");
  assert.equal(state.world.weather.condition, "clear");
  assert.equal(state.world.weather.intensity, 3);
  assert.equal(state.world.weather.wind, "calm");
  assert.equal(state.world.weather.mechanicalNote.length, 200);
});
