/* Biome-aware OSR weather: 2d6 tables, manual conditions, mechanical reminders. */

export const BIOMES = [
  { id: "temperate", label: "Temperate" },
  { id: "mountain", label: "Mountain / Volcanic" },
  { id: "swamp", label: "Swamp" },
  { id: "arctic", label: "Arctic" },
  { id: "desert", label: "Desert" },
];
export const BIOME_LABELS = Object.fromEntries(BIOMES.map((biome) => [biome.id, biome.label]));
export const BIOME_IDS = BIOMES.map((biome) => biome.id);

export const CONDITIONS = ["clear", "overcast", "rain", "storm", "fog", "snow", "ash"];
export const CONDITION_LABELS = {
  clear: "Clear",
  overcast: "Overcast",
  rain: "Rain",
  storm: "Storm",
  fog: "Fog",
  snow: "Snow",
  ash: "Ash / dust",
};
export const WIND_LEVELS = ["calm", "light", "strong", "gale"];
export const WIND_LABELS = { calm: "Calm", light: "Light", strong: "Strong", gale: "Gale" };
export const CONDITION_DEFAULTS = {
  clear: { intensity: 0, wind: "calm" },
  overcast: { intensity: 1, wind: "light" },
  rain: { intensity: 2, wind: "light" },
  storm: { intensity: 3, wind: "strong" },
  fog: { intensity: 1, wind: "calm" },
  snow: { intensity: 2, wind: "strong" },
  ash: { intensity: 2, wind: "strong" },
};

export const WEATHER_NOTES = {
  clear: "",
  overcast: "",
  rain: "Missile fire -1; torches gutter and may need relighting.",
  storm: "Missile fire -2; movement halved; visibility 60 ft; open flames at risk.",
  fog: "Visibility 30 ft; surprise checks are more likely; missile fire ineffective beyond 30 ft.",
  snow: "Movement halved; tracks are easy to follow; cold exposure each watch.",
  ash: "Visibility 60 ft; choking air; torches burn poorly and rests are uneasy.",
};

/* Roll 2d6 -> [condition, intensity 0-3, wind] */
export const WEATHER_TABLES = {
  temperate: {
    2: ["clear", 0, "calm"],
    3: ["clear", 0, "calm"],
    4: ["overcast", 1, "light"],
    5: ["overcast", 1, "light"],
    6: ["rain", 1, "light"],
    7: ["rain", 2, "light"],
    8: ["rain", 2, "strong"],
    9: ["fog", 1, "calm"],
    10: ["storm", 2, "strong"],
    11: ["overcast", 1, "strong"],
    12: ["clear", 0, "light"],
  },
  mountain: {
    2: ["clear", 0, "calm"],
    3: ["clear", 0, "light"],
    4: ["overcast", 1, "strong"],
    5: ["fog", 1, "strong"],
    6: ["rain", 1, "strong"],
    7: ["rain", 2, "gale"],
    8: ["storm", 2, "gale"],
    9: ["storm", 3, "gale"],
    10: ["snow", 2, "strong"],
    11: ["snow", 3, "gale"],
    12: ["ash", 2, "strong"],
  },
  swamp: {
    2: ["fog", 1, "calm"],
    3: ["fog", 2, "calm"],
    4: ["overcast", 1, "light"],
    5: ["rain", 1, "light"],
    6: ["rain", 2, "light"],
    7: ["rain", 2, "strong"],
    8: ["storm", 2, "strong"],
    9: ["storm", 3, "strong"],
    10: ["fog", 2, "light"],
    11: ["overcast", 1, "calm"],
    12: ["clear", 0, "calm"],
  },
  arctic: {
    2: ["clear", 0, "calm"],
    3: ["clear", 0, "light"],
    4: ["snow", 1, "light"],
    5: ["snow", 1, "strong"],
    6: ["snow", 2, "strong"],
    7: ["snow", 2, "gale"],
    8: ["storm", 3, "gale"],
    9: ["snow", 3, "gale"],
    10: ["overcast", 1, "strong"],
    11: ["snow", 2, "strong"],
    12: ["clear", 0, "calm"],
  },
  desert: {
    2: ["clear", 0, "calm"],
    3: ["clear", 0, "light"],
    4: ["clear", 0, "strong"],
    5: ["overcast", 1, "strong"],
    6: ["storm", 2, "strong"],
    7: ["storm", 3, "gale"],
    8: ["ash", 2, "strong"],
    9: ["clear", 0, "calm"],
    10: ["clear", 0, "light"],
    11: ["overcast", 1, "light"],
    12: ["clear", 0, "calm"],
  },
};

export function roll2d6(random = Math.random) {
  const die = () => 1 + Math.floor(Number(random()) * 6);
  return die() + die();
}

function clampRoll(roll) {
  const value = Math.round(Number(roll));
  if (!Number.isFinite(value)) return 7;
  return Math.min(12, Math.max(2, value));
}

function clampInt(value, min, max, fallback = min) {
  const number = Math.round(Number(value));
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

/** Generate weather from a biome table. Pass `roll` to make it deterministic. */
export function generateWeather({ biome = "temperate", roll = roll2d6(), effects = false } = {}) {
  const id = BIOME_IDS.includes(biome) ? biome : "temperate";
  const [condition, intensity, wind] = WEATHER_TABLES[id][clampRoll(roll)];
  return {
    enabled: true,
    biome: id,
    condition,
    intensity,
    wind,
    mechanicalNote: WEATHER_NOTES[condition] ?? "",
    showCanvasEffect: Boolean(effects),
  };
}

/** Manual override of the condition while keeping biome and display choices. */
export function weatherWithCondition(weather, condition, { intensity, wind } = {}) {
  const id = CONDITIONS.includes(condition) ? condition : "clear";
  const defaults = CONDITION_DEFAULTS[id];
  return {
    ...weather,
    enabled: true,
    condition: id,
    intensity: clampInt(intensity ?? defaults.intensity, 0, 3, defaults.intensity),
    wind: WIND_LEVELS.includes(wind) ? wind : defaults.wind,
    mechanicalNote: WEATHER_NOTES[id] ?? "",
  };
}

export function conditionHasEffect(condition) {
  return ["rain", "storm", "snow", "ash", "fog"].includes(condition);
}

export function weatherLabel(weather) {
  return CONDITION_LABELS[weather?.condition] ?? "Clear";
}

export function weatherSummary(weather) {
  if (!weather?.enabled) return "Weather off";
  const condition = weatherLabel(weather);
  const wind = WIND_LABELS[weather.wind] ?? "Light";
  return `${condition} · ${wind} wind`;
}
