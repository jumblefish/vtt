/* World clock and weather controls: status pills, clock editor, weather popover. */

import {
  CALENDARS,
  addMinutes,
  calendarFor,
  formatClockTime,
  phaseForClock,
  phaseLabel,
  setCalendarPreset,
  setWorldClock,
} from "./world-clock.js";
import {
  BIOMES,
  CONDITIONS,
  CONDITION_LABELS,
  WIND_LABELS,
  generateWeather,
  weatherLabel,
  weatherSummary,
  weatherWithCondition,
} from "./weather.js";
import { escapeHtml, toast } from "./ui.js";

function monthOptions() {
  return Array.from({ length: 12 }, (_, index) => `<option value="${index + 1}">${index + 1}</option>`).join("");
}

export class WorldUI {
  constructor(store, { readOnly = false } = {}) {
    this.store = store;
    this.readOnly = readOnly;
    this.clockPill = document.getElementById("world-clock");
    this.clockPopover = document.getElementById("clock-popover");
    this.weatherPill = document.getElementById("weather-pill");
    this.weatherPopover = document.getElementById("weather-popover");

    if (this.clockPopover) this.clockPopover.innerHTML = this.clockMarkup();
    if (this.weatherPopover) this.weatherPopover.innerHTML = this.weatherMarkup();

    this.bind();
    this.render();
    for (const event of ["world", "replaced"]) {
      this.store.on(event, () => this.render());
    }
  }

  get world() { return this.store.state.world; }

  commit() {
    this.store.commit("world");
  }

  clockMarkup() {
    const calendarOptions = Object.values(CALENDARS)
      .map((calendar) => `<option value="${calendar.id}">${escapeHtml(calendar.label)}</option>`)
      .join("");
    return `
      <div class="popover-head">
        <strong>World clock</strong>
        <button type="button" class="icon-btn" data-world-close title="Close" aria-label="Close">×</button>
      </div>
      <div class="clock-grid">
        <label>Year <input id="clock-year" class="input" type="number" min="1" max="100000" step="1" /></label>
        <label>Month <select id="clock-month" class="select">${monthOptions()}</select></label>
        <label>Day <input id="clock-day" class="input" type="number" min="1" step="1" /></label>
        <label>Hour <input id="clock-hour" class="input" type="number" min="0" max="23" step="1" /></label>
        <label>Minute <input id="clock-minute" class="input" type="number" min="0" max="59" step="1" /></label>
      </div>
      <label class="clock-row">Calendar <select id="clock-calendar" class="select">${calendarOptions}</select></label>
      <div class="clock-quick">
        <button type="button" class="btn btn-small" data-clock-step="10">+10m</button>
        <button type="button" class="btn btn-small" data-clock-step="240">+4h</button>
        <button type="button" class="btn btn-small" data-clock-step="480">+8h</button>
        <button type="button" class="btn btn-small" data-clock-step="1440">+1d</button>
      </div>
      <label class="check-field"><input id="clock-sync" type="checkbox" /> Advance with timers</label>
      <label class="check-field"><input id="clock-lighting" type="checkbox" /> Outdoor lighting</label>
      <p class="clock-hint" id="clock-phase"></p>
    `;
  }

  weatherMarkup() {
    const biomeOptions = BIOMES
      .map((biome) => `<option value="${biome.id}">${escapeHtml(biome.label)}</option>`)
      .join("");
    const conditionOptions = CONDITIONS
      .map((condition) => `<option value="${condition}">${escapeHtml(CONDITION_LABELS[condition])}</option>`)
      .join("");
    return `
      <div class="popover-head">
        <strong>Weather</strong>
        <button type="button" class="icon-btn" data-world-close title="Close" aria-label="Close">×</button>
      </div>
      <label class="check-field"><input id="weather-enabled" type="checkbox" /> Weather active</label>
      <label class="clock-row">Biome <select id="weather-biome" class="select">${biomeOptions}</select></label>
      <label class="clock-row">Condition <select id="weather-condition" class="select">${conditionOptions}</select></label>
      <div class="clock-quick">
        <button type="button" class="btn btn-small" data-weather-roll>Roll 2d6</button>
      </div>
      <label class="check-field"><input id="weather-effects" type="checkbox" /> Canvas effects</label>
      <p id="weather-note" class="weather-note"></p>
    `;
  }

  bind() {
    this.clockPill?.addEventListener("click", () => this.togglePopover(this.clockPopover));
    this.weatherPill?.addEventListener("click", () => this.togglePopover(this.weatherPopover));

    document.addEventListener("pointerdown", (event) => {
      if (event.target.closest(".world-control")) return;
      this.closePopovers();
    });

    this.clockPopover?.addEventListener("click", (event) => {
      if (event.target.closest("[data-world-close]")) {
        this.clockPopover.hidden = true;
        return;
      }
      const step = event.target.closest("[data-clock-step]");
      if (step) this.shiftClock(Number(step.dataset.clockStep));
    });
    this.clockPopover?.addEventListener("change", (event) => this.onClockChange(event));

    this.weatherPopover?.addEventListener("click", (event) => {
      if (event.target.closest("[data-world-close]")) {
        this.weatherPopover.hidden = true;
        return;
      }
      if (event.target.closest("[data-weather-roll]")) this.rollWeather();
    });
    this.weatherPopover?.addEventListener("change", (event) => this.onWeatherChange(event));
  }

  togglePopover(popover) {
    if (this.readOnly || !popover) return;
    const wasHidden = popover.hidden;
    this.closePopovers();
    popover.hidden = !wasHidden;
  }

  closePopovers() {
    if (this.clockPopover) this.clockPopover.hidden = true;
    if (this.weatherPopover) this.weatherPopover.hidden = true;
  }

  value(id) {
    const element = document.getElementById(id);
    return element ? element.value : "";
  }

  shiftClock(minutes) {
    const world = this.world;
    world.clock = addMinutes(world.clock, minutes, { calendarPreset: world.calendarPreset });
    this.commit();
  }

  onClockChange(event) {
    if (this.readOnly) return;
    const world = this.world;
    const id = event.target.id;
    if (id === "clock-calendar") {
      setCalendarPreset(this.store.state, event.target.value);
      this.commit();
      return;
    }
    if (id === "clock-sync") {
      world.syncWithTimers = event.target.checked;
      this.commit();
      return;
    }
    if (id === "clock-lighting") {
      world.lightingEnabled = event.target.checked;
      this.commit();
      return;
    }
    if (!["clock-year", "clock-month", "clock-day", "clock-hour", "clock-minute"].includes(id)) return;
    setWorldClock(this.store.state, {
      year: this.value("clock-year"),
      month: this.value("clock-month"),
      day: this.value("clock-day"),
      hour: this.value("clock-hour"),
      minute: this.value("clock-minute"),
    });
    this.commit();
  }

  onWeatherChange(event) {
    if (this.readOnly) return;
    const world = this.world;
    const id = event.target.id;
    if (id === "weather-enabled") {
      world.weather.enabled = event.target.checked;
      this.commit();
      return;
    }
    if (id === "weather-biome") {
      if (BIOMES.some((biome) => biome.id === event.target.value)) {
        world.weather.biome = event.target.value;
      }
      this.commit();
      return;
    }
    if (id === "weather-condition") {
      world.weather = weatherWithCondition(world.weather, event.target.value);
      this.commit();
      return;
    }
    if (id === "weather-effects") {
      world.weather.showCanvasEffect = event.target.checked;
      this.commit();
    }
  }

  rollWeather() {
    if (this.readOnly) return;
    const world = this.world;
    const weather = generateWeather({
      biome: world.weather.biome,
      effects: world.weather.showCanvasEffect,
    });
    world.weather = weather;
    this.commit();
    const note = weather.mechanicalNote ? ` — ${weather.mechanicalNote}` : "";
    toast(`${weatherLabel(weather)} (${WIND_LABELS[weather.wind]} wind)${note}`, "info", 6000);
  }

  render() {
    const world = this.world;
    const calendar = calendarFor(world.calendarPreset);
    const phase = phaseLabel(phaseForClock(world.clock));

    if (this.clockPill) {
      this.clockPill.textContent = `Day ${world.clock.day} · ${formatClockTime(world.clock)}`;
      this.clockPill.title = `${phase} · Day ${world.clock.day}, month ${world.clock.month}, year ${world.clock.year} · ${calendar.label}`;
    }
    if (this.weatherPill) {
      this.weatherPill.textContent = world.weather.enabled ? weatherLabel(world.weather) : "Weather off";
      this.weatherPill.title = weatherSummary(world.weather);
    }

    this.updateClockPopover(world, calendar, phase);
    this.updateWeatherPopover(world);
  }

  updateClockPopover(world, calendar, phase) {
    const setValue = (id, value) => {
      const element = document.getElementById(id);
      if (element && document.activeElement !== element) element.value = String(value);
    };
    setValue("clock-year", world.clock.year);
    setValue("clock-month", world.clock.month);
    setValue("clock-day", world.clock.day);
    setValue("clock-hour", world.clock.hour);
    setValue("clock-minute", world.clock.minute);
    const dayInput = document.getElementById("clock-day");
    if (dayInput) dayInput.max = String(calendar.days);
    const calendarSelect = document.getElementById("clock-calendar");
    if (calendarSelect && document.activeElement !== calendarSelect) calendarSelect.value = world.calendarPreset;
    const sync = document.getElementById("clock-sync");
    if (sync) sync.checked = Boolean(world.syncWithTimers);
    const lighting = document.getElementById("clock-lighting");
    if (lighting) lighting.checked = Boolean(world.lightingEnabled);
    const hint = document.getElementById("clock-phase");
    if (hint) {
      hint.textContent = `${phase} · ${calendar.label}${world.syncWithTimers ? " · advancing with timers" : " · timer sync off"}`;
    }
  }

  updateWeatherPopover(world) {
    const weather = world.weather;
    const enabled = document.getElementById("weather-enabled");
    if (enabled) enabled.checked = Boolean(weather.enabled);
    const biome = document.getElementById("weather-biome");
    if (biome && document.activeElement !== biome) biome.value = weather.biome;
    const condition = document.getElementById("weather-condition");
    if (condition && document.activeElement !== condition) condition.value = weather.condition;
    const effects = document.getElementById("weather-effects");
    if (effects) effects.checked = Boolean(weather.showCanvasEffect);
    const note = document.getElementById("weather-note");
    if (note) {
      if (!weather.enabled) {
        note.textContent = "Weather is off. Turn it on to roll or pick a condition.";
      } else {
        const wind = WIND_LABELS[weather.wind] ?? "Light";
        const mechanical = weather.mechanicalNote || "No mechanical effect for this condition.";
        note.textContent = `${wind} wind · intensity ${weather.intensity} · ${mechanical}`;
      }
    }
  }
}
