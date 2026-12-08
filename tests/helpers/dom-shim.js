/* Minimal document stand-in: enough for ui.js toast() to no-op under Node. */

export function installDocumentShim(t) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  const shim = {
    // toast() looks up #toast-stack and returns early when it is absent.
    getElementById() { return null; },
    querySelector() { return null; },
    createElement() { return { addEventListener() {}, append() {}, setAttribute() {} }; },
  };
  Object.defineProperty(globalThis, "document", {
    value: shim,
    configurable: true,
    writable: true,
  });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else delete globalThis.document;
  });
  return shim;
}
