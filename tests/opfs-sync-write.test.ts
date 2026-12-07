import { describe, expect, test } from "bun:test";
import { SYNC_WRITE_WORKER, needsSyncAccessWrite } from "../client/src/lib/opfsSyncWrite";

/** A file behind a sync access handle that writes in place, as Safari's does. */
function fakeFile(initial: string) {
  let bytes = new TextEncoder().encode(initial);
  const log: string[] = [];
  const handle = {
    name: "vault-journal.json",
    async createSyncAccessHandle() {
      return {
        getSize: () => bytes.length,
        write(data: Uint8Array, { at }: { at: number }) {
          const next = new Uint8Array(Math.max(bytes.length, at + data.length));
          next.set(bytes); next.set(data, at); bytes = next;
          log.push(`write ${data.length}`);
          return data.length;
        },
        truncate(size: number) { bytes = bytes.slice(0, size); log.push(`truncate ${size}`); },
        flush() { log.push("flush"); },
        close() { log.push("close"); },
      };
    },
  };
  return { handle, log, text: () => new TextDecoder().decode(bytes) };
}

/** Runs the worker's source with the page side's messages, and returns its replies. */
function runWorker(messages: unknown[]) {
  const replies: unknown[] = [];
  const scope: { onmessage?: (event: { data: unknown }) => void } = {};
  new Function("postMessage", "navigator", "self", `${SYNC_WRITE_WORKER}; self.onmessage = onmessage;`)(
    (reply: unknown) => replies.push(reply), {}, scope);
  for (const data of messages) scope.onmessage!({ data });
  return new Promise<unknown[]>((resolve) => setTimeout(() => resolve(replies), 20));
}

describe("writing private storage without createWritable (Safari before 26)", () => {
  test("only browsers without createWritable use the worker", () => {
    expect(needsSyncAccessWrite({} as FileSystemFileHandle)).toBe(true);
    expect(needsSyncAccessWrite({ createWritable() {} } as unknown as FileSystemFileHandle)).toBe(false);
  });

  test("a shorter JSON file is padded, never cut first, so a cut-short save still parses", async () => {
    const file = fakeFile(JSON.stringify({ schemaVersion: 2, checkpoint: "checkpoint-000123.json", from: 100, generation: 123 }));
    const next = JSON.stringify({ schemaVersion: 2, checkpoint: "c-1.json", from: 1, generation: 2 });
    const replies = await runWorker([{ id: 1, handle: file.handle, bytes: new TextEncoder().encode(next).buffer, pad: true }]);
    expect(replies).toEqual([{ id: 1 }]);
    expect(file.log).toEqual([`write ${file.text().length}`, "flush", "close"]);
    expect(JSON.parse(file.text())).toEqual(JSON.parse(next));
  });

  test("other files are replaced exactly, longer or shorter", async () => {
    const file = fakeFile("old contents that are long");
    await runWorker([{ id: 1, handle: file.handle, bytes: new TextEncoder().encode("new").buffer, pad: false }]);
    expect(file.text()).toBe("new");
    await runWorker([{ id: 2, handle: file.handle, bytes: new TextEncoder().encode("a longer replacement").buffer, pad: false }]);
    expect(file.text()).toBe("a longer replacement");
  });

  test("a refused write is reported with its error name, and the handle is closed", async () => {
    const handle = { async createSyncAccessHandle() {
      return { getSize: () => 0, write() { throw new DOMException("full", "QuotaExceededError"); }, truncate() {}, flush() {}, close() { closed = true; } };
    } };
    let closed = false;
    const replies = await runWorker([{ id: 7, handle, bytes: new Uint8Array([1]).buffer, pad: false }]);
    expect(replies).toEqual([{ id: 7, error: "QuotaExceededError: full", name: "QuotaExceededError" }]);
    expect(closed).toBe(true);
  });
});
