/* Map-backed localStorage stand-in for Store persistence tests. */

export function createMemoryStorage({ initial = {}, failOnSetItem = false } = {}) {
  const map = new Map(Object.entries(initial).map(([key, value]) => [String(key), String(value)]));

  const storage = {
    failOnSetItem,
    get length() { return map.size; },
    key(index) { return [...map.keys()][index] ?? null; },
    getItem(key) {
      const value = map.get(String(key));
      return value === undefined ? null : value;
    },
    setItem(key, value) {
      if (storage.failOnSetItem) {
        const error = new Error("The quota has been exceeded.");
        error.name = "QuotaExceededError";
        throw error;
      }
      map.set(String(key), String(value));
    },
    removeItem(key) { map.delete(String(key)); },
    clear() { map.clear(); },
    /** Flip the shim into quota-failure mode mid-test. */
    setFailOnSetItem(value) { storage.failOnSetItem = Boolean(value); },
    /** Raw snapshot of the backing map, for assertions. */
    dump() { return Object.fromEntries(map); },
  };

  return storage;
}

/**
 * Install a memory storage as globalThis.localStorage for the duration of a
 * test, restoring whatever was there before (usually nothing under Node).
 */
export function installMemoryStorage(t, options = {}) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const storage = createMemoryStorage(options);
  Object.defineProperty(globalThis, "localStorage", {
    value: storage,
    configurable: true,
    writable: true,
  });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else delete globalThis.localStorage;
  });
  return storage;
}
