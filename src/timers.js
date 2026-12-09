/* Timers: presets, per-timer controls, global pause, bulk shifts, expiry chime. */

import {
  TIMER_CATEGORIES,
  TIMER_PRESETS,
  clamp,
  formatDuration,
  formatMinutesValue,
  formatTurnRounds,
  uid,
} from "./core.js";
import {
  confirmDialog,
  escapeHtml,
  openFormDialog,
  toast,
} from "./ui.js";
import {
  applyShift,
  applyTick,
  restartTimerState,
  summarizeTimers,
} from "./timers-logic.js";
import { advanceDungeonTurn, clampExhaustion } from "./turn-tracker.js";
import { advanceWorldClock } from "./world-clock.js";

const TICK_INTERVAL = 250;
const PERSIST_INTERVAL = 30_000;

export class TimersUI {
  constructor(store, audio) {
    this.store = store;
    this.audio = audio;
    this.root = document.getElementById("timer-panel");
    this.accumulator = 0;
    this.clockAccumulator = 0;
    this.lastTick = performance.now();
    this.lastPersist = performance.now();

    this.store.on("timers", () => this.render());
    this.store.on("replaced", () => this.render());

    this.bindEvents();
    this.render();
    this.timer = setInterval(() => this.tick(), TICK_INTERVAL);
  }

  get state() { return this.store.state; }
  get timers() { return this.state.timers.items; }

  bindEvents() {
    this.root.addEventListener("click", (event) => {
      const actionEl = event.target.closest("[data-action]");
      if (!actionEl || !this.root.contains(actionEl)) return;
      const action = actionEl.dataset.action;
      const timerId = actionEl.closest("[data-timer-id]")?.dataset.timerId;
      switch (action) {
        case "toggle-global": this.toggleGlobal(); break;
        case "adjust": this.adjustAll(Number(actionEl.dataset.minutes), actionEl); break;
        case "adjust-custom": this.adjustCustom(); break;
        case "advance-turn": this.advanceTurn(); break;
        case "exhaustion-dec": this.adjustExhaustion(-1); break;
        case "exhaustion-inc": this.adjustExhaustion(1); break;
        case "toggle-timer": this.toggleTimer(timerId); break;
        case "restart-timer": this.restartTimer(timerId); break;
        case "edit-timer": this.editTimer(timerId); break;
        case "delete-timer": this.deleteTimer(timerId); break;
        case "clear-expired": this.clearExpired(); break;
        default: break;
      }
    });

    this.root.addEventListener("change", (event) => {
      if (event.target.matches("[data-preset-select]")) this.applyPreset(event.target.value);
    });

    this.root.addEventListener("submit", (event) => {
      if (!event.target.matches("[data-form='add-timer']")) return;
      event.preventDefault();
      this.addTimerFromForm(event.target);
    });

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        this.store.saveNow();
      } else {
        this.lastTick = performance.now();
      }
    });
  }

  render() {
    const state = this.state;
    const paused = state.timers.paused;
    const turn = state.dungeonTurn;
    const { activeCount, expiredCount } = summarizeTimers(this.timers);

    const statusLabel = paused ? "Paused" : activeCount > 0 ? "Running" : "Idle";
    const statusClass = paused ? "badge-gold" : activeCount > 0 ? "badge-jade" : "";

    this.root.innerHTML = `
      <div class="panel-head">
        <div class="panel-head-text">
          <h2 class="panel-title" id="timer-panel-title"><span class="panel-title-icon">◷</span> Time &amp; Light</h2>
          <p class="panel-sub">Turns are 10 min · rounds are 10 sec</p>
        </div>
        <span class="badge ${statusClass}">${statusLabel}</span>
      </div>

      <div class="timer-global">
        <button type="button" class="pause-btn ${paused ? "is-paused" : ""}" data-action="toggle-global" ${this.timers.length ? "" : "disabled"} title="${paused ? "Resume the clock for every timer" : "Pause the clock for every timer"}">
          <span class="pause-glyph" aria-hidden="true">${paused ? "▶" : "⏸"}</span>
          <span>${paused ? "Resume all timers" : "Pause all timers"}</span>
        </button>
        <div class="timer-count" title="${activeCount} timer${activeCount === 1 ? "" : "s"} currently counting down">
          <strong>${activeCount}</strong>
          <span>active</span>
        </div>
      </div>

      <div class="dungeon-turn" aria-label="Dungeon turn tracker">
        <div class="dungeon-turn-head">
          <span class="dungeon-turn-label">Dungeon turn</span>
          <strong class="dungeon-turn-count" data-turn-count title="Exploration turns elapsed">${turn.count}</strong>
        </div>
        <button type="button" class="turn-advance-btn gm-only" data-action="advance-turn" title="Advance exploration by 10 minutes: +1 turn, -10 minutes on every timer, and procedure checks">
          Advance 1 turn <span aria-hidden="true">+10m</span>
        </button>
        <div class="dungeon-turn-procedures gm-only" title="Procedure intervals">
          <span>Wandering check every ${turn.wanderEvery}</span>
          <span>Rest every ${turn.restEvery}</span>
        </div>
        <div class="dungeon-turn-exhaustion gm-only">
          <span>Exhaustion</span>
          <button type="button" class="turn-step" data-action="exhaustion-dec" title="Decrease exhaustion">−</button>
          <strong data-exhaustion>${turn.exhaustion}</strong>
          <button type="button" class="turn-step" data-action="exhaustion-inc" title="Increase exhaustion">+</button>
        </div>
      </div>

      <div class="timer-bulk gm-only">
        <div class="timer-bulk-title"><span>Shift all timers</span><span>minutes</span></div>
        <div class="bulk-grid" role="group" aria-label="Shift every timer by minutes">
          <button type="button" class="bulk-btn neg" data-action="adjust" data-minutes="-60" title="Rewind every timer by 60 minutes">−60</button>
          <button type="button" class="bulk-btn neg" data-action="adjust" data-minutes="-10" title="Rewind every timer by 10 minutes">−10</button>
          <button type="button" class="bulk-btn neg" data-action="adjust" data-minutes="-5" title="Rewind every timer by 5 minutes">−5</button>
          <button type="button" class="bulk-btn neg" data-action="adjust" data-minutes="-1" title="Rewind every timer by 1 minute">−1</button>
          <button type="button" class="bulk-btn pos" data-action="adjust" data-minutes="1" title="Advance every timer by 1 minute">+1</button>
          <button type="button" class="bulk-btn pos" data-action="adjust" data-minutes="5" title="Advance every timer by 5 minutes">+5</button>
          <button type="button" class="bulk-btn pos" data-action="adjust" data-minutes="10" title="Advance every timer by 10 minutes">+10</button>
          <button type="button" class="bulk-btn pos" data-action="adjust" data-minutes="60" title="Advance every timer by 60 minutes">+60</button>
        </div>
        <div class="bulk-custom">
          <label class="visually-hidden" for="bulk-custom-minutes">Custom minutes to shift</label>
          <input id="bulk-custom-minutes" type="number" step="1" placeholder="± minutes" title="Custom number of minutes, negative or positive" />
          <button type="button" class="btn btn-small" data-action="adjust-custom">Apply</button>
        </div>
        ${expiredCount ? `<button type="button" class="link-btn" data-action="clear-expired" style="margin-top:6px">Clear ${expiredCount} expired timer${expiredCount === 1 ? "" : "s"}</button>` : ""}
      </div>

      <div class="panel-body timer-scroll">
        ${this.timers.length ? `
          <div class="timer-list">
            ${this.timers.map((timer) => this.timerCard(timer, paused)).join("")}
          </div>
        ` : `
          <div class="empty-state">
            <div class="empty-state-icon" aria-hidden="true">◷</div>
            <strong>No timers yet</strong>
            <p>Light a torch, cast a spell, or start a custom countdown below.</p>
          </div>
        `}

        <details class="timer-add gm-only">
          <summary><span aria-hidden="true">+</span> Add timer or light source</summary>
          <form class="add-form" data-form="add-timer">
            <label>Preset
              <select class="select" name="preset" data-preset-select>
                ${TIMER_PRESETS.map((preset) => `<option value="${preset.id}">${escapeHtml(preset.label)}</option>`).join("")}
              </select>
            </label>
            <div class="add-form-row">
              <label>Label
                <input class="input" name="label" type="text" maxlength="120" placeholder="e.g. Aria's torch" />
              </label>
              <label>Category
                <select class="select" name="category">
                  ${this.categoryOptions("light")}
                </select>
              </label>
            </div>
            <label>Duration (minutes)
              <input class="input" name="minutes" type="number" min="0.1" max="525600" step="any" value="60" required />
            </label>
            <button class="btn btn-primary btn-block" type="submit">Start timer</button>
            <p class="form-hint">Torches burn 6 turns (1 hour), lanterns 24 turns (4 hours).</p>
          </form>
        </details>
      </div>
    `;

    const firstPreset = TIMER_PRESETS[0];
    if (firstPreset) this.applyPreset(firstPreset.id, true);
    this.updateDynamic();
  }

  categoryOptions(selected) {
    return Object.entries(TIMER_CATEGORIES)
      .map(([key, cat]) => `<option value="${key}" ${key === selected ? "selected" : ""}>${cat.label}</option>`)
      .join("");
  }

  applyPreset(presetId, silent = false) {
    const form = this.root.querySelector("[data-form='add-timer']");
    if (!form) return;
    const preset = TIMER_PRESETS.find((p) => p.id === presetId) || TIMER_PRESETS[0];
    const minutesInput = form.elements.minutes;
    const categorySelect = form.elements.category;
    const labelInput = form.elements.label;
    if (!minutesInput || !categorySelect) return;
    if (preset.seconds !== undefined) {
      minutesInput.value = String(formatMinutesValue(preset.seconds));
    }
    categorySelect.value = preset.category;
    if (labelInput && (silent ? !labelInput.value : preset.id !== "custom")) {
      labelInput.placeholder = preset.id === "custom" ? "e.g. Potion of heroism" : preset.label.split(" — ")[0];
    }
    if (!silent && preset.id !== "custom" && labelInput && !labelInput.value.trim()) {
      labelInput.value = preset.label.split(" — ")[0];
    }
  }

  addTimerFromForm(form) {
    const data = new FormData(form);
    const preset = TIMER_PRESETS.find((p) => p.id === data.get("preset")) || TIMER_PRESETS[0];
    const minutes = Number(data.get("minutes"));
    if (!Number.isFinite(minutes) || minutes <= 0) {
      toast("Enter a positive duration in minutes.", "warning");
      form.elements.minutes?.focus();
      return;
    }
    const category = TIMER_CATEGORIES[data.get("category")] ? data.get("category") : preset.category;
    const fallbackLabel = preset.id === "custom" ? TIMER_CATEGORIES[category].label : preset.label.split(" — ")[0];
    const label = String(data.get("label") || "").trim() || fallbackLabel;
    const durationSec = clamp(Math.round(minutes * 60), 1, 31_536_000);

    this.timers.push({
      id: uid("timer"),
      label,
      category,
      durationSec,
      remainingSec: durationSec,
      running: true,
      expired: false,
      notified: false,
      createdAt: new Date().toISOString(),
    });

    if (this.state.timers.paused) {
      toast(`"${label}" added — the global clock is paused.`, "info");
    } else {
      toast(`"${label}" started · ${formatDuration(durationSec)}`, "success");
    }
    form.elements.label.value = "";
    this.store.commit("timers");
  }

  timerCard(timer, globallyPaused) {
    const cat = TIMER_CATEGORIES[timer.category] || TIMER_CATEGORIES.custom;
    const paused = globallyPaused || !timer.running;
    const progress = timer.durationSec > 0
      ? clamp((timer.remainingSec / timer.durationSec) * 100, 0, 100)
      : 0;
    const turnText = timer.expired ? "Expired — press play to restart" : `≈ ${formatTurnRounds(timer.remainingSec)}`;
    const statusBadge = timer.expired
      ? '<span class="badge badge-blood">Expired</span>'
      : timer.running
        ? `<span class="badge badge-${timer.category}">${cat.label}</span>`
        : '<span class="badge">Paused</span>';

    return `
      <article class="timer-card ${timer.expired ? "is-expired" : ""} ${paused && !timer.expired ? "is-paused" : ""}" data-timer-id="${timer.id}" style="--accent:${cat.accent}">
        <div class="timer-card-top">
          <span class="timer-icon" aria-hidden="true">${cat.icon}</span>
          <div class="timer-main">
            <span class="timer-label" title="${escapeHtml(timer.label)}">${escapeHtml(timer.label)}</span>
            <div class="timer-meta">
              ${statusBadge}
              <span class="dot">·</span>
              <span>of ${formatDuration(timer.durationSec)}</span>
            </div>
          </div>
          <div class="timer-remaining" data-remaining>${formatDuration(timer.remainingSec)}</div>
        </div>
        <div class="timer-progress" role="progressbar" aria-label="${escapeHtml(timer.label)} remaining" aria-valuemin="0" aria-valuemax="${timer.durationSec}" aria-valuenow="${timer.remainingSec}">
          <div class="timer-progress-fill" data-progress style="width:${progress.toFixed(2)}%"></div>
        </div>
        <div class="timer-turn-note" data-turn-note>${turnText}</div>
        <div class="timer-actions gm-only">
          <button type="button" class="icon-btn" data-action="toggle-timer" title="${timer.running ? "Pause timer" : "Start timer"}">${timer.running ? "⏸" : "▶"}</button>
          <button type="button" class="icon-btn" data-action="restart-timer" title="Restart from full duration">↺</button>
          <button type="button" class="icon-btn" data-action="edit-timer" title="Edit label, category, or duration">✎</button>
          <button type="button" class="icon-btn" data-action="delete-timer" title="Delete timer" style="margin-left:auto;color:#a56b64">×</button>
        </div>
      </article>
    `;
  }

  updateDynamic() {
    const globallyPaused = this.state.timers.paused;
    for (const timer of this.timers) {
      const card = this.root.querySelector(`[data-timer-id="${timer.id}"]`);
      if (!card) continue;
      const remainingEl = card.querySelector("[data-remaining]");
      if (remainingEl && remainingEl.textContent !== formatDuration(timer.remainingSec)) {
        remainingEl.textContent = formatDuration(timer.remainingSec);
      }
      const progressEl = card.querySelector("[data-progress]");
      if (progressEl) {
        const progress = timer.durationSec > 0
          ? clamp((timer.remainingSec / timer.durationSec) * 100, 0, 100)
          : 0;
        progressEl.style.width = `${progress.toFixed(2)}%`;
      }
      const progressBar = card.querySelector(".timer-progress");
      if (progressBar) progressBar.setAttribute("aria-valuenow", String(timer.remainingSec));
      const turnEl = card.querySelector("[data-turn-note]");
      if (turnEl && !timer.expired) turnEl.textContent = `≈ ${formatTurnRounds(timer.remainingSec)}`;
      card.classList.toggle("is-paused", (globallyPaused || !timer.running) && !timer.expired);
      card.classList.toggle("is-expired", timer.expired);
    }
  }

  tick() {
    const now = performance.now();
    if (this.state.timers.paused) {
      this.lastTick = now;
      this.accumulator = 0;
      return;
    }
    const delta = now - this.lastTick;
    this.lastTick = now;
    this.accumulator += delta;
    const wholeSeconds = Math.floor(this.accumulator / 1000);
    if (wholeSeconds <= 0) return;
    this.accumulator -= wholeSeconds * 1000;

    if (this.state.world?.syncWithTimers) {
      this.clockAccumulator += wholeSeconds;
      const minutes = Math.floor(this.clockAccumulator / 60);
      if (minutes > 0) {
        this.clockAccumulator -= minutes * 60;
        advanceWorldClock(this.state, minutes);
        this.store.emit("world");
        this.store.saveSoon(250);
      }
    }

    const { changed, expired: expiredNow } = applyTick(this.timers, wholeSeconds);
    if (!changed) return;

    if (expiredNow.length) {
      for (const timer of expiredNow) timer.notified = true;
      this.notifyExpiry(expiredNow);
      this.store.commit("timers");
      this.lastPersist = now;
      return;
    }

    this.updateDynamic();
    if (now - this.lastPersist > PERSIST_INTERVAL) {
      this.lastPersist = now;
      this.store.saveSoon(250);
    }
  }

  notifyExpiry(expired) {
    const result = this.audio.playExpiry();
    if (expired.length === 1) {
      const timer = expired[0];
      if (result === "pending") {
        toast(`"${timer.label}" expired. Click anywhere once to allow the chime.`, "warning", 6000);
      } else if (result === "muted") {
        toast(`"${timer.label}" expired. The chime is muted.`, "warning", 5000);
      } else {
        toast(`"${timer.label}" expired!`, "error", 6000);
      }
    } else {
      const names = expired.map((t) => `"${t.label}"`).join(", ");
      if (result === "pending") {
        toast(`${expired.length} timers expired (${names}). Click anywhere to allow the chime.`, "warning", 6000);
      } else {
        toast(`${expired.length} timers expired: ${names}`, "error", 6000);
      }
    }
  }

  toggleGlobal() {
    this.state.timers.paused = !this.state.timers.paused;
    this.lastTick = performance.now();
    this.accumulator = 0;
    this.store.commit("timers");
    toast(this.state.timers.paused ? "All timers paused." : "Timers resumed.", "info", 2200);
  }

  toggleTimer(id) {
    const timer = this.timers.find((t) => t.id === id);
    if (!timer) return;
    if (timer.expired) {
      this.restartTimer(id);
      return;
    }
    timer.running = !timer.running;
    if (timer.running) this.lastTick = performance.now();
    this.store.commit("timers");
  }

  restartTimer(id) {
    const timer = this.timers.find((t) => t.id === id);
    if (!timer) return;
    restartTimerState(timer);
    this.lastTick = performance.now();
    this.accumulator = 0;
    this.store.commit("timers");
    toast(`"${timer.label}" restarted.`, "success", 2200);
  }

  async editTimer(id) {
    const timer = this.timers.find((t) => t.id === id);
    if (!timer) return;
    const values = await openFormDialog({
      title: "Edit timer",
      subtitle: "Changing the duration restarts the countdown.",
      submitLabel: "Save timer",
      fields: [
        { name: "label", label: "Label", type: "text", value: timer.label, required: true, autofocus: true },
        {
          name: "category",
          label: "Category",
          type: "select",
          value: timer.category,
          options: Object.entries(TIMER_CATEGORIES).map(([value, cat]) => ({ value, label: cat.label })),
        },
        {
          name: "minutes",
          label: "Duration (minutes)",
          type: "number",
          value: Math.round((timer.durationSec / 60) * 100) / 100,
          min: 0.1,
          max: 525600,
          step: "any",
          required: true,
          help: `Currently showing ${formatDuration(timer.remainingSec)} · ${formatTurnRounds(timer.remainingSec)}`,
        },
      ],
      validate: (v) => (!Number.isFinite(v.minutes) || v.minutes <= 0 ? "Duration must be a positive number of minutes." : null),
    });
    if (!values) return;
    const newDuration = clamp(Math.round(values.minutes * 60), 1, 31_536_000);
    const durationChanged = newDuration !== timer.durationSec;
    timer.label = values.label;
    timer.category = values.category;
    timer.durationSec = newDuration;
    if (durationChanged) {
      timer.remainingSec = newDuration;
      timer.expired = false;
      timer.running = true;
      timer.notified = false;
      this.lastTick = performance.now();
      this.accumulator = 0;
    } else if (timer.expired) {
      timer.remainingSec = 0;
    }
    this.store.commit("timers");
    toast("Timer updated.", "success", 2000);
  }

  async deleteTimer(id) {
    const timer = this.timers.find((t) => t.id === id);
    if (!timer) return;
    const ok = await confirmDialog({
      title: "Delete timer?",
      message: `"${timer.label}" will be removed from this session.`,
      confirmLabel: "Delete timer",
      danger: true,
    });
    if (!ok) return;
    this.state.timers.items = this.timers.filter((t) => t.id !== id);
    this.store.commit("timers");
  }

  adjustAll(minutes, sourceEl = null) {
    const amount = Number(minutes);
    if (!Number.isFinite(amount) || amount === 0) return;
    if (!this.timers.length) {
      toast("Add a timer before shifting time.", "warning", 2200);
      return;
    }
    const seconds = Math.round(amount * 60);
    const { expired: expiredNow } = applyShift(this.timers, seconds);

    this.lastTick = performance.now();
    this.accumulator = 0;
    if (expiredNow.length) {
      for (const timer of expiredNow) timer.notified = true;
      this.notifyExpiry(expiredNow);
    }
    const events = ["timers"];
    if (advanceWorldClock(this.state, amount)) events.push("world");
    this.store.commit(events);
    const verb = amount > 0 ? "Advanced" : "Rewound";
    toast(`${verb} all timers by ${Math.abs(amount)} minute${Math.abs(amount) === 1 ? "" : "s"}.`, "info", 2400);
    if (sourceEl) sourceEl.blur();
  }

  adjustCustom() {
    const input = this.root.querySelector("#bulk-custom-minutes");
    if (!input) return;
    const value = Number(input.value);
    if (!Number.isFinite(value) || value === 0) {
      toast("Enter a non-zero number of minutes.", "warning", 2500);
      input.focus();
      return;
    }
    this.adjustAll(value);
    input.value = "";
  }

  advanceTurn() {
    const result = advanceDungeonTurn(this.state);
    for (const timer of result.expired) timer.notified = true;
    if (result.expired.length) this.notifyExpiry(result.expired);
    this.lastTick = performance.now();
    this.accumulator = 0;
    const events = ["timers", "dungeonTurn"];
    if (advanceWorldClock(this.state, 10)) events.push("world");
    this.store.commit(events);
    toast(`Dungeon turn ${result.count} advanced (+10 minutes).`, "info", 2400);
    if (result.reminder) toast(result.reminder, "warning", 8000);
    return result;
  }

  adjustExhaustion(delta) {
    const turn = this.state.dungeonTurn;
    const next = clampExhaustion((Number(turn.exhaustion) || 0) + Number(delta));
    if (next === turn.exhaustion) return next;
    turn.exhaustion = next;
    this.store.commit(["dungeonTurn", "timers"]);
    toast(next > 0 ? `Exhaustion level ${next}.` : "Exhaustion cleared.", "info", 2400);
    return next;
  }

  async clearExpired() {
    const expired = this.timers.filter((t) => t.expired);
    if (!expired.length) return;
    const ok = await confirmDialog({
      title: "Clear expired timers?",
      message: `Remove ${expired.length} expired timer${expired.length === 1 ? "" : "s"} from the list?`,
      confirmLabel: "Clear",
      danger: false,
    });
    if (!ok) return;
    this.state.timers.items = this.timers.filter((t) => !t.expired);
    this.store.commit("timers");
  }
}
