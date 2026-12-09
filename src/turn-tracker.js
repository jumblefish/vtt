/* OSR dungeon turn procedure.

   Pure helpers around the v2 dungeonTurn state: reminder scheduling, exhaustion
   tracking, and the one-click turn advance. The UI (timers.js) owns rendering,
   audio, toasts, and persistence. */

import { MAX_EXHAUSTION, TURN_SECONDS } from "./core.js";
import { applyShift } from "./timers-logic.js";

export const DEFAULT_WANDER_EVERY = 2;
export const DEFAULT_REST_EVERY = 6;

/**
 * Which procedure checks fall due on this turn number.
 * Turn 0 is the start of exploration and never triggers a reminder.
 */
export function turnReminders(count, {
  wanderEvery = DEFAULT_WANDER_EVERY,
  restEvery = DEFAULT_REST_EVERY,
} = {}) {
  const turn = Math.max(0, Math.floor(Number(count) || 0));
  const due = (every) => Number.isInteger(every) && every > 0 && turn > 0 && turn % every === 0;
  return { wander: due(wanderEvery), rest: due(restEvery) };
}

/** Human-readable reminder for a turn, or "" when nothing is due. */
export function reminderText(count, options = {}) {
  const turn = Math.max(0, Math.floor(Number(count) || 0));
  const { wander, rest } = turnReminders(turn, options);
  if (!wander && !rest) return "";
  if (wander && rest) return `Turn ${turn}: wandering monster check and mandatory rest are due.`;
  if (wander) return `Turn ${turn}: wandering monster check due.`;
  return `Turn ${turn}: mandatory rest turn due.`;
}

/** Clamp an exhaustion level into 0..max. */
export function clampExhaustion(value, max = MAX_EXHAUSTION) {
  const number = Math.round(Number(value) || 0);
  return Math.min(Math.max(number, 0), max);
}

/**
 * Advance one exploration turn: +1 turn and −10 minutes on every timer.
 * Mutates the given state exactly like the bulk "−10 minutes" control, then
 * reports what expired and which procedure checks are now due.
 */
export function advanceDungeonTurn(state, { turnSeconds = TURN_SECONDS } = {}) {
  if (!state.dungeonTurn) state.dungeonTurn = { count: 0, wanderEvery: 2, restEvery: 6, exhaustion: 0 };
  const turn = state.dungeonTurn;
  const count = Math.max(0, Math.round(Number(turn.count) || 0)) + 1;
  turn.count = count;
  const { expired } = applyShift(state.timers.items, -Math.max(1, Math.round(Number(turnSeconds) || TURN_SECONDS)));
  return {
    count,
    expired,
    reminders: turnReminders(count, turn),
    reminder: reminderText(count, turn),
  };
}
