/* In-memory stand-in for the IndexedDB autosave backend. */

export function quotaError() {
  const error = new Error("The quota has been exceeded.");
  error.name = "QuotaExceededError";
  return error;
}

export function transientError(message = "transaction aborted") {
  const error = new Error(message);
  error.name = "AbortError";
  return error;
}

/**
 * Backend with the same {read, write, remove, close} contract as
 * createIndexedDbBackend(), plus failure switches and a call log.
 */
export function createMemoryBackend({
  records = [],
  failRead = false,
  failWrite = false,
  failRemove = false,
  writeError = null,
  tamperRead = false,
} = {}) {
  const store = new Map(records.map((record) => [record.key, record]));
  const calls = [];

  const backend = {
    calls,
    records: store,
    failRead,
    failWrite,
    failRemove,
    tamperRead,
    writeError,

    async read(key) {
      calls.push(["read", key]);
      if (backend.failRead) throw transientError("read failed");
      const record = store.get(key) ?? null;
      if (!record || !backend.tamperRead) return record;
      return { ...record, state: { ...record.state, meta: { ...record.state.meta, name: "tampered" } } };
    },

    async write(record) {
      calls.push(["write", record.key]);
      if (backend.failWrite) throw backend.writeError ?? transientError("write failed");
      store.set(record.key, record);
      return true;
    },

    async remove(key) {
      calls.push(["remove", key]);
      if (backend.failRemove) throw transientError("remove failed");
      store.delete(key);
    },

    close() {
      calls.push(["close"]);
    },

    lastRecord(key = "autosave") {
      return store.get(key) ?? null;
    },

    keys() {
      return [...store.keys()];
    },

    writeCount() {
      return calls.filter(([action]) => action === "write").length;
    },
  };

  return backend;
}
