export interface RecordedCall {
  method: "postMessage" | "update" | "postEphemeral";
  args: any;
}

/** In-memory adapter for the Slack chat seam. Records every call; can be told to fail. */
export function createFakeChat() {
  const calls: RecordedCall[] = [];
  const failing = new Set<RecordedCall["method"]>();
  const record = (method: RecordedCall["method"]) => async (args: any) => {
    calls.push({ method, args });
    if (failing.has(method)) throw new Error(`${method} failed`);
    return { ok: true, ts: args.ts ?? "1700.000" };
  };
  return {
    chat: {
      postMessage: record("postMessage"),
      update: record("update"),
      postEphemeral: record("postEphemeral"),
    },
    calls,
    of: (method: RecordedCall["method"]) => calls.filter((c) => c.method === method).map((c) => c.args),
    last: () => calls[calls.length - 1],
    fail: (method: RecordedCall["method"]) => failing.add(method),
  };
}
