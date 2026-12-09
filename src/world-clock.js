/* Campaign calendar and world clock: pure arithmetic, phases, and lighting. */

export const MINUTES_PER_DAY = 1440;
export const MINUTES_PER_HOUR = 60;

export const CALENDARS = {
  standard: { id: "standard", label: "Standard · 12 months × 30 days", months: 12, days: 30 },
  greyhawk: { id: "greyhawk", label: "Greyhawk · 12 months × 28 days", months: 12, days: 28 },
  custom: { id: "custom", label: "Custom · 12 months × 30 days", months: 12, days: 30 },
};

export const PHASES = ["dawn", "morning", "afternoon", "dusk", "night"];
export const PHASE_LABELS = {
  dawn: "Dawn",
  morning: "Morning",
  afternoon: "Afternoon",
  dusk: "Dusk",
  night: "Night",
};

export function calendarFor(preset) {
  return CALENDARS[preset] ?? CALENDARS.standard;
}

function clampInt(value, min, max, fallback = min) {
  const number = Math.round(Number(value));
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

/** Clamp a clock object into a valid calendar date. */
export function normalizeClock(clock, { calendarPreset = "standard" } = {}) {
  const calendar = calendarFor(calendarPreset);
  return {
    year: clampInt(clock?.year, 1, 100_000, 1),
    month: clampInt(clock?.month, 1, calendar.months, 1),
    day: clampInt(clock?.day, 1, calendar.days, 1),
    hour: clampInt(clock?.hour, 0, 23, 8),
    minute: clampInt(clock?.minute, 0, 59, 0),
  };
}

export function clockToMinutes(clock, calendarPreset = "standard") {
  const calendar = calendarFor(calendarPreset);
  const safe = normalizeClock(clock, { calendarPreset });
  const days = (safe.year - 1) * calendar.months * calendar.days
    + (safe.month - 1) * calendar.days
    + (safe.day - 1);
  return days * MINUTES_PER_DAY + safe.hour * MINUTES_PER_HOUR + safe.minute;
}

export function minutesToClock(totalMinutes, calendarPreset = "standard") {
  const calendar = calendarFor(calendarPreset);
  const total = Math.max(0, Math.floor(Number(totalMinutes) || 0));
  const minutesInDay = total % MINUTES_PER_DAY;
  const totalDays = Math.floor(total / MINUTES_PER_DAY);
  const year = Math.floor(totalDays / (calendar.months * calendar.days)) + 1;
  const dayOfYear = totalDays % (calendar.months * calendar.days);
  return {
    year,
    month: Math.floor(dayOfYear / calendar.days) + 1,
    day: (dayOfYear % calendar.days) + 1,
    hour: Math.floor(minutesInDay / MINUTES_PER_HOUR),
    minute: minutesInDay % MINUTES_PER_HOUR,
  };
}

/** Advance (or rewind) a clock by minutes, rolling hours, days, months, years. */
export function addMinutes(clock, minutes, { calendarPreset = "standard" } = {}) {
  const delta = Math.round(Number(minutes) || 0);
  return minutesToClock(clockToMinutes(clock, calendarPreset) + delta, calendarPreset);
}

/** The phase name used by the lighting overlay and the status pill. */
export function phaseForClock(clock) {
  const hour = clampInt(clock?.hour, 0, 23, 8);
  if (hour >= 5 && hour <= 6) return "dawn";
  if (hour >= 7 && hour <= 11) return "morning";
  if (hour >= 12 && hour <= 16) return "afternoon";
  if (hour >= 17 && hour <= 19) return "dusk";
  return "night";
}

export function phaseLabel(phase) {
  return PHASE_LABELS[phase] ?? PHASE_LABELS.night;
}

export function formatClockTime(clock) {
  const hour = clampInt(clock?.hour, 0, 23, 0);
  const minute = clampInt(clock?.minute, 0, 59, 0);
  const period = hour < 12 ? "AM" : "PM";
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour12}:${String(minute).padStart(2, "0")} ${period}`;
}

/** "Day 12 · 08:30 AM (Morning)" — the compact top-bar readout. */
export function formatClockPill(clock) {
  return `Day ${clampInt(clock?.day, 1, 31, 1)} · ${formatClockTime(clock)} (${phaseLabel(phaseForClock(clock))})`;
}

/** Ambient tint for the current phase; alpha 0 means "no overlay". */
export function lightingForPhase(phase) {
  switch (phase) {
    case "dawn":
      return { phase, label: "Dawn", alpha: 0.2, css: "rgba(243, 167, 107, 0.2)" };
    case "morning":
      return { phase, label: "Morning", alpha: 0.06, css: "rgba(255, 233, 184, 0.06)" };
    case "afternoon":
      return { phase, label: "Afternoon", alpha: 0, css: "rgba(255, 255, 255, 0)" };
    case "dusk":
      return { phase, label: "Dusk", alpha: 0.22, css: "rgba(217, 122, 74, 0.22)" };
    default:
      return { phase: "night", label: "Night", alpha: 0.48, css: "rgba(11, 23, 51, 0.48)" };
  }
}

/** Advance a whole world state when timer synchronisation is enabled. */
export function advanceWorldClock(state, minutes) {
  if (!state?.world?.syncWithTimers) return null;
  const amount = Math.round(Number(minutes) || 0);
  if (!amount) return null;
  const next = addMinutes(state.world.clock, amount, { calendarPreset: state.world.calendarPreset });
  state.world.clock = next;
  return next;
}

export function setWorldClock(state, clock) {
  const next = normalizeClock(clock, { calendarPreset: state.world.calendarPreset });
  state.world.clock = next;
  return next;
}

export function setCalendarPreset(state, preset) {
  if (!CALENDARS[preset]) return state.world.calendarPreset;
  state.world.calendarPreset = preset;
  state.world.clock = normalizeClock(state.world.clock, { calendarPreset: preset });
  return preset;
}
