/* In-memory BroadcastChannel pair for sync tests. */

export function createChannelPair() {
  const endpoints = { a: [], b: [] };

  function makeChannel(side, other) {
    return {
      postMessage(message) {
        const data = structuredClone(message);
        queueMicrotask(() => {
          for (const handler of [...endpoints[other]]) handler({ data });
        });
      },
      addEventListener(type, handler) {
        if (type === "message") endpoints[side].push(handler);
      },
      removeEventListener(type, handler) {
        if (type !== "message") return;
        endpoints[side] = endpoints[side].filter((candidate) => candidate !== handler);
      },
      /** Deliver a message directly to this endpoint (ordering tests). */
      deliver(message) {
        const data = structuredClone(message);
        for (const handler of [...endpoints[side]]) handler({ data });
      },
      close() {
        endpoints[side] = [];
      },
      set onmessage(handler) {
        endpoints[side] = handler ? [handler] : [];
      },
    };
  }

  return { a: makeChannel("a", "b"), b: makeChannel("b", "a") };
}
