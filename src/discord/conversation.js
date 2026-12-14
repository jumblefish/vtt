/* Per-user short-lived pronoun memory for the text game.

   Entries are keyed by the caller (normally the Discord user ID), expire after
   ten minutes, and are never persisted. The resolver only reads the record; the
   runner updates it after a successful command. */

export const PRONOUN_TTL_MS = 10 * 60 * 1000;

export function createConversationMemory({ ttlMs = PRONOUN_TTL_MS, now = () => Date.now() } = {}) {
  const entries = new Map();

  return {
    get(key) {
      if (!key) return null;
      const entry = entries.get(key);
      if (!entry) return null;
      if (now() - entry.at > ttlMs) {
        entries.delete(key);
        return null;
      }
      return { ...entry };
    },

    remember(key, { direct = null, indirect = null } = {}) {
      if (!key) return null;
      if (direct === null && indirect === null) return null;
      const entry = { direct, indirect, at: now() };
      entries.set(key, entry);
      return { ...entry };
    },

    forget(key) {
      entries.delete(key);
    },

    clear() {
      entries.clear();
    },

    get size() {
      return entries.size;
    },
  };
}
