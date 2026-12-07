/**
 * Writes a file in the browser's private storage without `createWritable`.
 *
 * Safari before 26 (macOS and iOS) has the private file system but not `createWritable`, so every save of the vault
 * on this device failed there, and with it every edit (an edit is kept only once it is saved here). Those browsers
 * do have sync access handles, which exist only in workers. This writes through one.
 *
 * A sync access handle writes in place rather than to a temporary file that replaces the old one. So that a crash
 * mid-save never leaves a half-written JSON file, a shorter JSON file is padded with spaces to the old length
 * (JSON allows trailing spaces) instead of being cut first, and the new bytes go down in one write.
 */

export const SYNC_WRITE_WORKER = `
const pending = [];
async function fileFor(data) {
  if (data.handle) return data.handle;
  let directory = await navigator.storage.getDirectory();
  for (const name of data.path) directory = await directory.getDirectoryHandle(name, { create: true });
  return directory.getFileHandle(data.name, { create: true });
}
async function write(data) {
  const handle = await fileFor(data);
  const access = await handle.createSyncAccessHandle();
  try {
    const old = await access.getSize();
    let bytes = new Uint8Array(data.bytes);
    if (data.pad && bytes.length < old) {
      const padded = new Uint8Array(old).fill(0x20);
      padded.set(bytes);
      bytes = padded;
    }
    const written = await access.write(bytes, { at: 0 });
    if (written !== bytes.length) throw new Error("Wrote " + written + " of " + bytes.length + " bytes");
    if (bytes.length < old) await access.truncate(bytes.length);
    await access.flush();
  } finally {
    await access.close();
  }
}
let chain = Promise.resolve();
onmessage = ({ data }) => {
  chain = chain.then(() => write(data)).then(
    () => postMessage({ id: data.id }),
    (error) => postMessage({ id: data.id, error: String(error && (error.name + ": " + error.message) || error), name: error && error.name }),
  );
};`;

type Reply = { id: number; error?: string; name?: string };

let worker: Worker | null = null;
let nextId = 1;
const waiting = new Map<number, { resolve: () => void; reject: (error: Error) => void }>();

function writer(): Worker {
  if (worker) return worker;
  if (typeof Worker === "undefined" || typeof Blob === "undefined" || typeof URL.createObjectURL !== "function") {
    throw new Error("This browser cannot save files on this device (no workers).");
  }
  const created = new Worker(URL.createObjectURL(new Blob([SYNC_WRITE_WORKER], { type: "text/javascript" })));
  created.onmessage = ({ data }: MessageEvent<Reply>) => {
    const entry = waiting.get(data.id);
    if (!entry) return;
    waiting.delete(data.id);
    if (data.error) {
      // Keep the DOMException name, so callers that treat some refusals specially still recognize them.
      entry.reject(typeof DOMException === "function" && data.name ? new DOMException(data.error, data.name) : new Error(data.error));
    } else entry.resolve();
  };
  created.onerror = (event) => {
    for (const entry of waiting.values()) entry.reject(new Error(`The save worker stopped: ${event.message ?? "unknown error"}`));
    waiting.clear();
    worker = null;
  };
  return worker = created;
}

/** True when this browser can't write a private-storage file from the page and needs a worker. */
export function needsSyncAccessWrite(handle: FileSystemFileHandle): boolean {
  return typeof (handle as { createWritable?: unknown }).createWritable !== "function";
}

/**
 * Replaces `handle`'s contents with `bytes` through a worker. `pad` keeps a shorter JSON file valid if the save is cut
 * short. The handle is sent to the worker where the browser can send it; otherwise its path from the storage root.
 */
export async function writeWithSyncAccess(handle: FileSystemFileHandle, bytes: Uint8Array, pad: boolean): Promise<void> {
  const target = writer();
  const id = nextId++;
  const copy = new Uint8Array(bytes);
  const done = new Promise<void>((resolve, reject) => waiting.set(id, { resolve, reject }));
  try {
    target.postMessage({ id, handle, bytes: copy.buffer, pad }, [copy.buffer]);
  } catch (error) {
    if (!(error instanceof DOMException && error.name === "DataCloneError")) { waiting.delete(id); throw error; }
    const root = await navigator.storage.getDirectory();
    const path = await root.resolve(handle);
    if (!path) { waiting.delete(id); throw new Error(`Margin Chat could not find ${handle.name} in this browser's storage.`); }
    const again = new Uint8Array(bytes);
    target.postMessage({ id, path: path.slice(0, -1), name: path[path.length - 1], bytes: again.buffer, pad }, [again.buffer]);
  }
  return done;
}
