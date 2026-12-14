/* Discord user ↔ VTT player mapping.

   Bindings are installation settings, not campaign state. The mapping is
   intentionally strict: one Discord user maps to one player and one player maps
   to one Discord user. Remapping is an explicit unbind followed by a bind. */

import {
  cleanDiscordLabel,
  cleanDiscordUserId,
  cleanPlayerId,
} from "./settings.js";

export const UNMAPPED_MESSAGE = "No character is linked to this Discord user. Ask the GM to link your character.";

function bindingsOf(settings) {
  return Array.isArray(settings?.bindings) ? settings.bindings : [];
}

export function findBindingForPlayer(settings, playerId) {
  const id = cleanPlayerId(playerId);
  if (!id) return null;
  return bindingsOf(settings).find((binding) => binding.playerId === id) ?? null;
}

export function resolveBinding(settings, discordUserId) {
  const id = cleanDiscordUserId(discordUserId);
  if (!id) return null;
  return bindingsOf(settings).find((binding) => binding.discordUserId === id) ?? null;
}

/**
 * Bind a Discord user to a player. Does not silently steal an existing binding;
 * callers must unbind first (or use the same user/player pair to update a label).
 */
export function bindUser(settings, discordUserId, playerId, { discordLabel = "" } = {}) {
  const userId = cleanDiscordUserId(discordUserId);
  const targetPlayer = cleanPlayerId(playerId);
  if (!settings || typeof settings !== "object") {
    return { ok: false, reason: "invalid", message: "Discord settings are unavailable." };
  }
  if (!userId) {
    return { ok: false, reason: "invalid", message: "Enter a numeric Discord user ID." };
  }
  if (!targetPlayer) {
    return { ok: false, reason: "invalid", message: "Choose a character to bind." };
  }
  if (!Array.isArray(settings.bindings)) settings.bindings = [];
  const userBinding = resolveBinding(settings, userId);
  const playerBinding = findBindingForPlayer(settings, targetPlayer);

  if (userBinding && userBinding.playerId !== targetPlayer) {
    return {
      ok: false,
      reason: "user-bound",
      message: "That Discord user is already linked to another character. Unbind it first.",
    };
  }
  if (playerBinding && playerBinding.discordUserId !== userId) {
    return {
      ok: false,
      reason: "player-bound",
      message: "That character is already linked to another Discord user. Unbind it first.",
    };
  }

  const label = cleanDiscordLabel(discordLabel || userBinding?.discordLabel || "");
  if (userBinding) {
    userBinding.discordLabel = label;
    return { ok: true, binding: userBinding };
  }
  const binding = { discordUserId: userId, discordLabel: label, playerId: targetPlayer };
  settings.bindings.push(binding);
  return { ok: true, binding };
}

export function unbindUser(settings, discordUserId) {
  const id = cleanDiscordUserId(discordUserId);
  if (!id || !Array.isArray(settings?.bindings)) return false;
  const before = settings.bindings.length;
  settings.bindings = settings.bindings.filter((binding) => binding.discordUserId !== id);
  return settings.bindings.length !== before;
}

export function unbindPlayer(settings, playerId) {
  const id = cleanPlayerId(playerId);
  if (!id || !Array.isArray(settings?.bindings)) return false;
  const before = settings.bindings.length;
  settings.bindings = settings.bindings.filter((binding) => binding.playerId !== id);
  return settings.bindings.length !== before;
}

/** Annotate bindings with validity against the current party. */
export function validateBindings(settings, players = []) {
  const list = Array.isArray(players) ? players : [];
  return bindingsOf(settings).map((binding) => {
    const player = list.find((candidate) => candidate.id === binding.playerId) ?? null;
    return { ...binding, player, valid: Boolean(player) };
  });
}

/**
 * Resolve the character a Discord message should act as. The bridge uses this
 * before parsing/executing; unmapped and stale bindings never reach the adapter.
 */
export function resolveActingPlayer(settings, players, discordUserId) {
  const binding = resolveBinding(settings, discordUserId);
  if (!binding) {
    return { ok: false, status: "unmapped", message: UNMAPPED_MESSAGE, binding: null, player: null };
  }
  const player = (Array.isArray(players) ? players : []).find((candidate) => candidate.id === binding.playerId);
  if (!player) {
    return {
      ok: false,
      status: "invalid-binding",
      message: "The linked character no longer exists. Ask the GM to relink your character.",
      binding,
      player: null,
    };
  }
  return { ok: true, status: "ok", binding, player };
}
