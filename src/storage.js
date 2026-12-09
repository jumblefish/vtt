/* Native IndexedDB autosave backend.

   No libraries and no DOM assumptions: the backend only needs an IndexedDB
   factory, which makes it replaceable in tests. The Store in core.js owns the
   autosave lifecycle and the one-time localStorage migration. */

export const DB_NAME = "osr-vtt";
export const DB_VERSION = 1;
export const STORE_NAME = "sessions";
export const AUTOSAVE_KEY = "autosave";
export const FUTURE_KEY_PREFIX = "autosave.future-v";

export class AutosaveError extends Error {
  constructor(message, { cause = null, name = "AutosaveError" } = {}) {
    super(message);
    this.name = name;
    this.cause = cause;
  }
}

function toAutosaveError(error, action) {
  if (error instanceof AutosaveError) return error;
  const name = error && typeof error.name === "string" && error.name !== "Error"
    ? error.name
    : "AutosaveError";
  const detail = error && error.message ? `: ${error.message}` : ".";
  return new AutosaveError(`IndexedDB ${action} failed${detail}`, { cause: error, name });
}

/**
 * Create the IndexedDB autosave backend.
 * The database is opened lazily and reopened after a failure, so a transient
 * error (for example a blocked upgrade) does not permanently disable autosave.
 */
export function createIndexedDbBackend({
  factory = typeof globalThis === "object" ? globalThis.indexedDB : undefined,
  name = DB_NAME,
  version = DB_VERSION,
  storeName = STORE_NAME,
} = {}) {
  let dbPromise = null;

  function open() {
    if (dbPromise) return dbPromise;
    if (!factory) {
      dbPromise = Promise.reject(new AutosaveError(
        "IndexedDB is not available in this browser.",
        { name: "AutosaveUnavailableError" },
      ));
      dbPromise.catch(() => { dbPromise = null; });
      return dbPromise;
    }

    dbPromise = new Promise((resolve, reject) => {
      let request;
      try {
        request = factory.open(name, version);
      } catch (error) {
        reject(toAutosaveError(error, "open"));
        return;
      }
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(storeName)) {
          db.createObjectStore(storeName, { keyPath: "key" });
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        // Another tab upgrading the schema should not keep this tab pinned.
        db.onversionchange = () => db.close();
        resolve(db);
      };
      request.onerror = () => reject(toAutosaveError(request.error, "open"));
      request.onblocked = () => reject(new AutosaveError(
        "IndexedDB is blocked by another tab. Close the other tab and reload.",
        { name: "AutosaveBlockedError" },
      ));
    });
    dbPromise.catch(() => { dbPromise = null; });
    return dbPromise;
  }

  async function read(key) {
    const db = await open();
    return await new Promise((resolve, reject) => {
      let result = null;
      let settled = false;
      const fail = (error) => {
        if (settled) return;
        settled = true;
        reject(toAutosaveError(error, "read"));
      };
      let tx;
      try {
        tx = db.transaction(storeName, "readonly");
      } catch (error) {
        fail(error);
        return;
      }
      tx.oncomplete = () => {
        if (settled) return;
        settled = true;
        resolve(result);
      };
      tx.onerror = () => fail(tx.error);
      tx.onabort = () => fail(tx.error ?? new Error("the transaction was aborted"));
      const request = tx.objectStore(storeName).get(key);
      request.onsuccess = () => { result = request.result ?? null; };
      request.onerror = () => fail(request.error);
    });
  }

  async function write(record) {
    const db = await open();
    return await new Promise((resolve, reject) => {
      let settled = false;
      const fail = (error) => {
        if (settled) return;
        settled = true;
        reject(toAutosaveError(error, "write"));
      };
      let tx;
      try {
        tx = db.transaction(storeName, "readwrite");
      } catch (error) {
        fail(error);
        return;
      }
      tx.oncomplete = () => {
        if (settled) return;
        settled = true;
        resolve(true);
      };
      tx.onerror = () => fail(tx.error);
      tx.onabort = () => fail(tx.error ?? new Error("the transaction was aborted"));
      try {
        tx.objectStore(storeName).put(record);
      } catch (error) {
        fail(error);
      }
    });
  }

  async function remove(key) {
    const db = await open();
    return await new Promise((resolve, reject) => {
      let settled = false;
      const fail = (error) => {
        if (settled) return;
        settled = true;
        reject(toAutosaveError(error, "delete"));
      };
      let tx;
      try {
        tx = db.transaction(storeName, "readwrite");
      } catch (error) {
        fail(error);
        return;
      }
      tx.oncomplete = () => {
        if (settled) return;
        settled = true;
        resolve(true);
      };
      tx.onerror = () => fail(tx.error);
      tx.onabort = () => fail(tx.error ?? new Error("the transaction was aborted"));
      try {
        tx.objectStore(storeName).delete(key);
      } catch (error) {
        fail(error);
      }
    });
  }

  async function close() {
    if (!dbPromise) return;
    const pending = dbPromise;
    dbPromise = null;
    try {
      const db = await pending;
      db.close();
    } catch { /* already failed to open */ }
  }

  return { read, write, remove, close };
}
