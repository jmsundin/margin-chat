import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Window } from "happy-dom";
import { createVaultService } from "../../server/vault/index.mjs";
import { createFileVaultStorage } from "../../server/vault/storage.mjs";

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}
const browser = new Window({ url: "http://fixture.test" });
for (const name of ["window", "document", "navigator", "HTMLElement", "Event", "localStorage"]) {
  Object.defineProperty(globalThis, name, { configurable: true, value: name === "window" ? browser : (browser as any)[name] });
}
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let writeGate: ReturnType<typeof deferred> | null = null;
// Holds the first matching local file write open, so a test can act while it is pending.
let gatedWrite: { when: (file: string, contents: string) => boolean; gate: ReturnType<typeof deferred>; entered: ReturnType<typeof deferred> } | null = null;
let writeEntered: ReturnType<typeof deferred> | null = null;
let failLocalWrites = false;
// onWrite hears every file written or removed in this folder and the folders inside it.
function directory(name: string, onWrite?: (file: string) => void): any {
  const entries = new Map<string, any>();
  const identity = Symbol(name);
  return {
    name, kind: "directory",
    fixtureIdentity: identity,
    async isSameEntry(other: any) { return other.fixtureIdentity === identity; },
    queryPermission: async () => "granted",
    async *entries() { yield* entries.entries(); },
    async removeEntry(child: string) { onWrite?.(child); entries.delete(child); },
    async getDirectoryHandle(child: string, options: any = {}) {
      if (!entries.has(child) && options.create) entries.set(child, directory(child, onWrite));
      if (!entries.has(child)) throw new DOMException("Missing directory", "NotFoundError");
      return entries.get(child);
    },
    async getFileHandle(child: string, options: any = {}) {
      if (!entries.has(child) && options.create) {
        let contents = Buffer.alloc(0);
        entries.set(child, {
          name: child, kind: "file",
          getFile: async () => new File([contents], child),
          async createWritable() {
            let pending = contents;
            return {
              write: async (value: any) => { pending = Buffer.from(value); },
              abort: async () => undefined,
              async close() {
                if (child === "vault-journal.json" && failLocalWrites) throw new DOMException("Injected local disk failure", "QuotaExceededError");
                if (gatedWrite?.when(child, pending.toString())) {
                  const held = gatedWrite;
                  gatedWrite = null;
                  held.entered.resolve();
                  await held.gate.promise;
                }
                if (child === "vault-journal.json" && writeGate) {
                  const gate = writeGate;
                  writeGate = null;
                  writeEntered?.resolve();
                  await gate.promise;
                }
                onWrite?.(child);
                contents = pending;
              },
            };
          },
        });
      }
      if (!entries.has(child)) throw new DOMException("Missing file", "NotFoundError");
      return entries.get(child);
    },
  };
}
// Saves on this device, counted by the journal each one appends to.
let journalWrites = 0;
const opfs = directory("root", (file) => { if (file === "vault-journal.json") journalWrites++; });
const connectedFolder = directory("Connected preview folder");
// Browsers forget folder access between visits until the user allows it again.
let folderPermission: PermissionState = "granted";
connectedFolder.queryPermission = async () => folderPermission;
connectedFolder.requestPermission = async () => { folderPermission = "granted"; return folderPermission; };
const storedDirectories = new Map<string, any>();
Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: {
  open() {
    const request: any = {};
    queueMicrotask(() => {
      request.result = {
        close() {}, objectStoreNames: { contains: () => true },
        transaction() {
          const transaction: any = { objectStore: () => ({
            get(id: string) {
              const result: any = {};
              queueMicrotask(() => { result.result = storedDirectories.get(id); result.onsuccess?.(); });
              return result;
            },
            put(handle: any, id: string) { storedDirectories.set(id, handle); queueMicrotask(() => transaction.oncomplete?.()); },
            delete(id: string) { storedDirectories.delete(id); queueMicrotask(() => transaction.oncomplete?.()); },
          }) };
          return transaction;
        },
      };
      request.onsuccess?.();
    });
    return request;
  },
} });
(browser as any).showDirectoryPicker = async () => connectedFolder;
Object.defineProperty(browser.navigator, "storage", { value: { getDirectory: async () => opfs, persist: async () => true } });
const locks = new Map<string, Promise<unknown>>();
Object.defineProperty(browser.navigator, "locks", { value: {
  request(name: string, operation: () => Promise<unknown>) {
    const next = (locks.get(name) ?? Promise.resolve()).then(operation);
    locks.set(name, next.catch(() => undefined));
    return next;
  },
} });
const { act, createElement, useState } = await import("react");
const { createRoot } = await import("react-dom/client");
const { createEmptyState } = await import("../../client/src/initialState");
const { useMarkdownVault } = await import("../../client/src/lib/useMarkdownVault");
const { createBrowserVaultStore, exportVault } = await import("../../client/src/lib/vaultLocal");
const { emptyVault } = await import("../../client/src/lib/vaultTypes");
const user: any = {
  id: "preview-hook", displayName: "Fixture", email: "fixture@example.test", role: "admin",
  billing: { accessKind: "admin" }, apiKeys: { byProvider: {}, hasAny: false },
};
const storageDirectory = await mkdtemp(join(tmpdir(), "margin-chat-hook-test-"));
const remote = createVaultService({ storage: createFileVaultStorage(storageDirectory), env: {} });
const emptySettingsScenario = process.argv.includes("--empty-settings");
const historyScenario = process.argv.includes("--chat-history");
const focusScenario = process.argv.includes("--document-focus");
const projectionScenario = process.argv.includes("--projection-pending");
const partialScenario = process.argv.includes("--partial-load");
const workingSetScenario = process.argv.includes("--working-set");
const folderDeletionScenario = process.argv.includes("--folder-mass-delete");
const onlyCopyScenario = process.argv.includes("--only-copy");
const desktopGateScenario = process.argv.includes("--desktop-gate");
const typingBatchScenario = process.argv.includes("--typing-batch");
const anyFileScenario = process.argv.includes("--any-file");
const freeAccount = process.argv.includes("--free");
let projectionPending = projectionScenario;
let commitRequests = 0;
function vaultResponse(result: any) {
  return Response.json(projectionPending ? { ...result, projection: { status: "pending", revision: result.manifest?.revision ?? result.revision } } : result);
}
if (!emptySettingsScenario && !historyScenario && !focusScenario && !partialScenario && !workingSetScenario && !folderDeletionScenario && !onlyCopyScenario && !desktopGateScenario && !typingBatchScenario && !anyFileScenario) await remote.commit(user.id, [{ path: "Notes/phone.md", content: "# From phone\n\nCloud Markdown arrived.", baseRevision: null }]);
const initialNetwork = deferred();
const networkEntered = deferred();
let networkReleased = false;
globalThis.fetch = (async (input: any, init: any) => {
  const url = new URL(String(input), "http://fixture.test");
  if (url.pathname === "/api/vault") {
    if (!networkReleased) { networkEntered.resolve(); await initialNetwork.promise; }
    return vaultResponse(await remote.status(user.id));
  }
  if (url.pathname === "/api/vault/changes") {
    if (!networkReleased) { networkEntered.resolve(); await initialNetwork.promise; }
    return vaultResponse(await remote.changes(user.id, Number(url.searchParams.get("since"))));
  }
  if (url.pathname === "/api/vault/file") {
    if (init?.method === "PUT") {
      commitRequests++;
      return vaultResponse(await remote.commitBinary(user.id, {
        path: url.searchParams.get("path"), baseRevision: url.searchParams.get("baseRevision") || null,
        bytes: Buffer.from(init.body), contentType: new Headers(init.headers).get("Content-Type"),
      }));
    }
    const source = await remote.readFile({ userId: user.id, path: url.searchParams.get("path"), revision: url.searchParams.get("revision") });
    return new Response(source.bytes, { headers: { "Content-Type": source.contentType } });
  }
  if (url.pathname === "/api/vault/index" && (partialScenario || workingSetScenario)) return Response.json(await remote.index(user.id));
  if (url.pathname === "/api/vault/commit") {
    commitRequests++;
    return vaultResponse(await remote.commit(user.id, JSON.parse(init.body).changes));
  }
  throw new Error(`Unexpected fixture request: ${url.pathname}`);
}) as typeof fetch;
let current: any;
function Host() {
  const [state, setState] = useState(createEmptyState);
  const vault = useMarkdownVault({ user, state, setState, legacyHasState: false });
  current = { state, setState, vault };
  return createElement("div", null, vault.ready ? "ready" : "loading");
}
const container = browser.document.createElement("div");
browser.document.body.append(container);
let root = createRoot(container as unknown as Element);
const local = createBrowserVaultStore(user.id);
async function until(predicate: () => boolean | Promise<boolean>, reason: string, timeout = 2500) {
  const expires = Date.now() + timeout;
  while (Date.now() < expires) {
    if (await predicate()) return;
    await act(async () => { await new Promise((done) => setTimeout(done, 5)); });
  }
  throw new Error(reason);
}
/** Waits until nothing still running from an unmounted vault writes to this device's copy. */
async function untilLocalCopySettles(timeout = 2500) {
  const expires = Date.now() + timeout;
  let last = JSON.stringify(await local.read());
  while (Date.now() < expires) {
    await act(async () => { await new Promise((done) => setTimeout(done, 100)); });
    const now = JSON.stringify(await local.read());
    if (now === last) return;
    last = now;
  }
  throw new Error("The vault kept writing to this device's copy after it was closed.");
}
function type(content: string) {
  current.setState((state: any) => ({ ...state, conversations: {
    ...state.conversations,
    [state.rootId]: { ...state.conversations[state.rootId], title: "Local drafting", messages: [
      { id: "typed-message", role: "user", createdAt: "2026-09-13T00:00:00.000Z", content },
    ] },
  } }));
}
async function checkTypingBatch() {
  networkReleased = true;
  initialNetwork.resolve();
  await act(async () => { root.render(createElement(Host)); });
  await until(() => current?.vault.ready && !current.vault.saving, "The vault did not open.");
  const savedText = async () => Object.values((await local.read())?.files ?? {}).map((file: any) => file.content).join("\n");
  const before = journalWrites;
  const words = "Keys typed one after another";
  for (let length = 10; length <= words.length; length += 3) {
    await act(async () => { type(words.slice(0, length)); await new Promise((done) => setTimeout(done, 25)); });
  }
  await act(async () => { type(words); });
  await until(async () => !current.vault.saving && (await savedText()).includes(words), "The typed words were not saved.");
  const saves = journalWrites - before;
  assert(saves >= 1 && saves <= 2, `Keys typed within a moment were saved ${saves} times instead of together.`);

  // Putting the app away saves what was just typed at once, without waiting for the moment to pass.
  await act(async () => { type("Put away mid-sentence"); });
  Object.defineProperty(browser.document, "visibilityState", { configurable: true, value: "hidden" });
  await act(async () => { browser.document.dispatchEvent(new browser.Event("visibilitychange")); });
  await until(async () => (await savedText()).includes("Put away mid-sentence"), "Hiding the app did not save the last words at once.", 250);
  Object.defineProperty(browser.document, "visibilityState", { configurable: true, value: "visible" });

  // Closing the workspace saves the last words too.
  await act(async () => { type("Typed just before closing"); });
  await act(async () => { root.unmount(); });
  await until(async () => (await savedText()).includes("Typed just before closing"), "Closing the workspace lost the last words.", 250);
  root = createRoot(container as unknown as Element);

  // The tab is torn down before its save lands (a reload right after a key): the rescue copy brings the words back.
  await act(async () => { root.render(createElement(Host)); });
  await until(() => current?.vault.ready && !current.vault.saving, "The vault did not open again.");
  failLocalWrites = true;
  await act(async () => { type("Typed as the tab was reloaded"); });
  await act(async () => { browser.window.dispatchEvent(new browser.Event("pagehide")); await new Promise((done) => setTimeout(done, 50)); });
  await act(async () => { root.unmount(); await new Promise((done) => setTimeout(done, 50)); });
  assert(!(await savedText()).includes("Typed as the tab was reloaded"), "The fixture's failed save still reached the vault.");
  failLocalWrites = false;
  root = createRoot(container as unknown as Element);
  await act(async () => { root.render(createElement(Host)); });
  await until(() => current?.vault.ready, "The vault did not open after the reload.");
  await until(async () => (await savedText()).includes("Typed as the tab was reloaded"), "Words typed just before a reload were lost.");
  assert(JSON.stringify(current.state).includes("Typed as the tab was reloaded"), "The recovered words are not shown.");
  assert(!Object.keys(browser.localStorage).some((key) => key.startsWith("margin-chat:unsaved-edits:")), "The rescue copy was kept after it was merged.");
  // The merged rescue copy is still being saved and synced. Let that finish, or its late write to this copy lands
  // after the stranded edit below is planted and erases it (seen on a loaded CI runner).
  await until(() => !current.vault.saving, "The recovered words were never finished saving.");
  await act(async () => { root.unmount(); });
  await untilLocalCopySettles();
  root = createRoot(container as unknown as Element);

  // Chrome refused this copy once, so a fresh copy started; an edit the old copy never uploaded is merged back.
  const old = (await local.read())!;
  await local.write({ ...old, files: { ...old.files, "Notes/stranded.md": { content: "# Stranded\n\nWritten before Chrome refused the copy.\n" } } });
  browser.localStorage.setItem(`margin-chat-vault-fresh-copy:${user.id}`, "freshcopy1");
  await act(async () => { root.render(createElement(Host)); });
  await until(() => current?.vault.ready && !current.vault.saving, "The fresh copy did not open.");
  await until(() => JSON.stringify(current.state).includes("Written before Chrome refused the copy."), "An edit left in the older copy was not brought back.");
  assert.match(current.vault.recoveryNotice ?? "", /older copy of your vault/, "The person wasn't told the edit came back.");
  await act(async () => { await current.vault.syncNow(); });
  assert((await remote.status(user.id)).manifest.files["Notes/stranded.md"], "The recovered edit did not reach the cloud.");
  assert((await local.read())!.files["Notes/stranded.md"], "The older copy was changed or removed.");
  await act(async () => { root.unmount(); });
  root = createRoot(container as unknown as Element);
  await act(async () => { root.render(createElement(Host)); });
  await until(() => current?.vault.ready && !current.vault.saving, "The fresh copy did not open again.");
  assert.equal(current.vault.recoveryNotice, null, "The older copy was merged a second time.");
  await act(async () => { root.unmount(); });
  root = createRoot(container as unknown as Element);
  console.log(JSON.stringify({ checks: ["keys typed together share one save", "hiding the app saves at once", "closing the workspace saves at once", "words typed just before a reload come back", "edits left in an older copy come back"] }));
}
async function checkProjectionPending() {
  const { pendingVaultChanges } = await import("../../client/src/lib/vaultSync");
  networkReleased = true;
  initialNetwork.resolve();
  await act(async () => { root.render(createElement(Host)); });
  await until(() => current?.vault.ready && current.vault.matchesCloud && !current.vault.saving, "The pending projection prevented cloud hydration.");
  assert.equal(current.vault.storageMode, "server");
  assert.match(current.vault.message, /files are saved in the cloud.*features are still updating/);

  await act(async () => { type("Cloud content survives a pending feature projection."); });
  await act(async () => { await current.vault.syncNow(); });
  assert.equal(current.vault.matchesCloud, true, "Saved Blob content was incorrectly shown as pending upload.");
  assert.equal(pendingVaultChanges((await local.read())!).length, 0, "A pending projection left successful uploads unacknowledged.");
  assert.match(current.vault.message, /features are still updating/);
  const writes = commitRequests;
  assert(writes > 0, "The edited file was never uploaded.");
  await act(async () => { await current.vault.syncNow(); });
  assert.equal(commitRequests, writes, "Projection retries uploaded already saved files again.");
  assert.match(current.vault.message, /features are still updating/);

  projectionPending = false;
  await act(async () => { await current.vault.syncNow(); });
  assert.equal(current.vault.message, null, "The recovered projection warning did not clear.");
  assert.equal(current.vault.matchesCloud, true);
  assert.equal(commitRequests, writes, "Projection recovery created a redundant upload.");
  console.log(JSON.stringify({ checks: ["pending projection is visible after hydration", "successful uploads remain acknowledged", "pending feature retries do not reupload files", "ready projection clears the warning"] }));
}
async function checkDocumentFocus() {
  const { createMainConversation, createChildConversation } = await import("../../client/src/initialState");
  const { stateToVaultFiles } = await import("../../client/src/lib/vaultWorkspace");
  const { focusDocument } = await import("../../client/src/lib/documentWorkspace");
  const seed = createEmptyState();
  const other = createMainConversation({ id: "other-root" });
  other.title = "Other document";
  const child = createChildConversation({ id: "last-focused-child", parentConversation: other });
  child.title = "Last focused side document";
  seed.conversations[other.id] = other;
  seed.conversations[child.id] = child;
  other.childIds = [child.id];
  const snapshot = emptyVault();
  snapshot.files = stateToVaultFiles(seed, {});
  await local.write(snapshot);
  const onlineFetch = globalThis.fetch;
  globalThis.fetch = (async () => { throw new TypeError("Offline fixture"); }) as typeof fetch;
  const reopen = async (beforeMount?: () => Promise<void> | void) => {
    await act(async () => { root.unmount(); });
    // The app remounts the workspace per account, so switch accounts only while unmounted.
    await beforeMount?.();
    current = null;
    root = createRoot(container as unknown as Element);
    await act(async () => { root.render(createElement(Host)); });
    await until(() => current?.vault.ready, "Focus fixture did not reopen.");
  };
  await act(async () => { root.render(createElement(Host)); });
  await until(() => current?.vault.ready, "Focus fixture did not load.");
  const before = (await local.read())!.files;
  await act(async () => { current.setState((state: any) => focusDocument(state, child.id)); });
  // Reopen immediately after navigation, without an edit, explicit save or sync debounce.
  await reopen();
  assert.equal(current.state.activeConversationId, child.id, "Reopening lost the last focused document.");
  assert.equal(current.state.rootId, other.id, "Reopening selected the wrong document family.");
  assert.deepEqual((await local.read())!.files, before, "Navigation rewrote authored vault files.");

  // An account with identical document IDs must keep its own selection.
  const originalUserId = user.id;
  await reopen(async () => {
    user.id = "another-focus-user";
    await createBrowserVaultStore(user.id).write(snapshot);
  });
  assert.notEqual(current.state.activeConversationId, child.id, "Another account inherited the focused document.");
  await reopen(() => { user.id = originalUserId; });
  assert.equal(current.state.activeConversationId, child.id);

  // The remembered document may arrive after the initial local hydration.
  await act(async () => { root.unmount(); });
  await remote.commit(user.id, Object.entries(snapshot.files).map(([path, file]) => ({ path, content: file.content, baseRevision: null })));
  await local.write(emptyVault());
  globalThis.fetch = onlineFetch;
  current = null;
  root = createRoot(container as unknown as Element);
  await act(async () => { root.render(createElement(Host)); });
  await until(() => current?.vault.ready, "Local readiness waited for cloud focus restoration.");
  await networkEntered.promise;
  networkReleased = true;
  initialNetwork.resolve();
  await until(() => Boolean(current.state.conversations[child.id]), "Cloud documents did not load.");
  assert.equal(current.state.activeConversationId, child.id, "Initial local fallback replaced the remembered cloud document.");
  assert.equal(current.state.rootId, other.id);

  // A user's selection while cloud hydration is pending wins over startup restoration.
  await act(async () => { await current.vault.syncNow(); });
  await act(async () => { root.unmount(); });
  const partial = emptyVault();
  const partialState = { ...seed, conversations: { ...seed.conversations } };
  delete partialState.conversations[child.id];
  partial.files = stateToVaultFiles(partialState, {});
  await local.write(partial);
  const delayedCloud = deferred();
  const delayedCloudEntered = deferred();
  globalThis.fetch = (async (input: any, init: any) => {
    if (new URL(String(input), "http://fixture.test").pathname === "/api/vault") {
      delayedCloudEntered.resolve();
      await delayedCloud.promise;
    }
    return onlineFetch(input, init);
  }) as typeof fetch;
  current = null;
  root = createRoot(container as unknown as Element);
  await act(async () => { root.render(createElement(Host)); });
  await until(() => current?.vault.ready, "Partial local vault did not load.");
  await delayedCloudEntered.promise;
  await act(async () => { current.setState((state: any) => focusDocument(state, other.id)); });
  delayedCloud.resolve();
  await until(() => Boolean(current.state.conversations[child.id]), "Delayed cloud child did not load.");
  assert.equal(current.state.activeConversationId, other.id, "Cloud hydration overrode the user's new selection.");
  await act(async () => { await current.vault.syncNow(); });
  await act(async () => { current.setState((state: any) => focusDocument(state, child.id)); });

  // Deleted targets must fall back to a valid document and matching root.
  globalThis.fetch = (async () => { throw new TypeError("Offline fixture"); }) as typeof fetch;
  await act(async () => { root.unmount(); });
  delete seed.conversations[child.id];
  other.childIds = [];
  const withoutChild = emptyVault();
  withoutChild.files = stateToVaultFiles(seed, {});
  await local.write(withoutChild);
  current = null;
  root = createRoot(container as unknown as Element);
  await act(async () => { root.render(createElement(Host)); });
  await until(() => current?.vault.ready, "Deleted focus fallback did not load.");
  assert(current.state.conversations[current.state.activeConversationId]);
  assert.equal(current.state.rootId, current.state.activeConversationId);
  await act(async () => { current.setState((state: any) => focusDocument(state, other.id)); });
  await reopen();
  assert.equal(current.state.activeConversationId, other.id, "New navigation did not replace the missing remembered document.");
  console.log(JSON.stringify({ checks: ["focus-only offline reopen", "side-document root restoration", "no authored file changes", "account isolation", "delayed cloud restoration", "new navigation wins over delayed restoration", "deleted target fallback", "new selection replaces missing target"] }));
}
async function checkChatHistory() {
  const { parseChatGPTHistory } = await import("../../client/src/lib/chatHistoryImport");
  const { chatGPTFixture } = await import("./chatHistoryFixture");
  networkReleased = true;
  initialNetwork.resolve();
  await act(async () => { root.render(createElement(Host)); });
  await until(() => current?.vault.ready, "Workspace did not become ready.");
  await act(async () => { await current.vault.syncNow(); });
  const preview = await parseChatGPTHistory([chatGPTFixture(), chatGPTFixture("second")]);
  const first = preview.chats[0];
  const second = preview.chats[1];
  const model = current.state.defaultModelId;
  const gate = deferred();
  writeEntered = deferred();
  writeGate = gate;
  const importing = current.vault.importChatHistory([first]);
  await writeEntered.promise;
  await act(async () => { type("My draft while history is importing."); });
  gate.resolve();
  let receipt: any;
  await act(async () => { receipt = await importing; });
  assert.equal(receipt.conversationIds[0], first.id);
  assert.deepEqual(current.state.conversations[first.id].messages, first.messages);
  assert(Object.values(current.state.conversations).some((chat: any) => chat.messages.some((m: any) => m.content === "My draft while history is importing.")), "Import lost concurrent writing.");
  assert.equal(current.state.defaultModelId, model);
  await act(async () => { await current.vault.syncNow(); });
  const cloud = await remote.snapshot(user.id);
  const { workspaceFromVault } = await import("../../client/src/lib/vaultWorkspace");
  const importedPath = workspaceFromVault((await local.read())!.files).manifest.files.find((record) => record.id === first.id)!.path;
  assert(cloud.manifest.files[importedPath] && !cloud.manifest.files[importedPath].deleted, "Imported chat did not reach cloud storage.");
  const uploaded = await remote.readFile({ userId: user.id, path: importedPath });
  assert(uploaded.bytes.toString().includes(`margin-chat-id: ${JSON.stringify(first.id)}`), "Cloud file lost the imported identity.");
  await act(async () => { assert.equal((await current.vault.importChatHistory([first])).skipped, 1); });
  await act(async () => {
    current.setState((state: any) => ({ ...state, conversations: { ...state.conversations,
      [first.id]: { ...state.conversations[first.id], messages: [...state.conversations[first.id].messages,
        { id: "continued", role: "user", content: "Continue my imported conversation.", createdAt: new Date().toISOString() }] },
    } }));
  });
  await act(async () => { assert.deepEqual(await current.vault.undoChatHistory(receipt), { removed: 0, kept: 1 }); });
  let secondReceipt: any;
  await act(async () => { secondReceipt = await current.vault.importChatHistory([second]); });
  await act(async () => { assert.deepEqual(await current.vault.undoChatHistory(secondReceipt), { removed: 1, kept: 0 }); });
  assert.equal(current.state.conversations[second.id], undefined);
  await act(async () => { await current.vault.syncNow(); });
  await act(async () => { root.unmount(); });
  globalThis.fetch = (async () => { throw new TypeError("Offline fixture"); }) as typeof fetch;
  current = null;
  root = createRoot(container as unknown as Element);
  await act(async () => { root.render(createElement(Host)); });
  await until(() => current?.vault.ready, "Imported history did not reopen offline.");
  assert.equal(current.state.conversations[first.id].messages.at(-1).content, "Continue my imported conversation.");
  assert.equal(current.state.conversations[second.id], undefined);
  console.log(JSON.stringify({ checks: ["import preserves concurrent writing", "cloud synchronization", "duplicate prevention", "undo keeps continued chats", "undo removes unchanged chats", "offline reopening"] }));
}
async function checkEmptyWorkspaceSettings() {
  networkReleased = true;
  initialNetwork.resolve();
  await act(async () => { root.render(createElement(Host)); });
  await until(() => current?.vault.ready, "Empty workspace did not become ready.");
  await act(async () => { await current.vault.syncNow(); });
  await act(async () => {
    current.setState((state: any) => ({
      ...state, defaultServiceId: "openai-api", defaultModelId: "gpt-6-astra",
      groups: { drafts: { id: "drafts", name: "Drafts", color: "#4fbf9f", collapsed: false, conversationIds: [] } },
      conversations: { ...state.conversations, [state.rootId]: {
        ...state.conversations[state.rootId], serviceId: "openai-api", modelId: "gpt-6-astra",
      } },
    }));
  });
  // Exercise the real automatic debounce: no explicit save/sync hides a reset.
  await act(async () => { await new Promise((done) => setTimeout(done, 1100)); });
  await until(() => !current.vault.saving, "Automatic empty-workspace save did not finish.");
  const assertSelection = () => {
    assert.equal(current.state.defaultServiceId, "openai-api");
    assert.equal(current.state.defaultModelId, "gpt-6-astra");
    assert.equal(current.state.conversations[current.state.rootId].serviceId, "openai-api");
    assert.equal(current.state.conversations[current.state.rootId].modelId, "gpt-6-astra");
    assert.equal(current.state.groups.drafts.name, "Drafts");
  };
  const assertNoDocuments = async () => {
    assert.equal(Object.keys((await local.read())!.files).filter((path) => /\.md$/i.test(path)).length, 0,
      "Saving empty-workspace settings created a Markdown placeholder.");
    const cloud = await remote.snapshot(user.id);
    assert.equal(Object.entries(cloud.manifest.files).filter(([path, entry]: [string, any]) => /\.md$/i.test(path) && !entry.deleted).length, 0,
      "A deleted or empty editor was published as a cloud document.");
    const settings = JSON.parse((await remote.readFile({ userId: user.id, path: "workspace.json" })).bytes.toString());
    assert.equal(settings.workspace.preferences.defaultServiceId, "openai-api");
    assert.equal(settings.workspace.preferences.defaultModelId, "gpt-6-astra");
  };
  assertSelection();
  await assertNoDocuments();

  // Reopen from the durable settings while offline, before any cloud response.
  await act(async () => { root.unmount(); });
  const onlineFetch = globalThis.fetch;
  globalThis.fetch = (async () => { throw new TypeError("Offline fixture"); }) as typeof fetch;
  current = null;
  root = createRoot(container as unknown as Element);
  await act(async () => { root.render(createElement(Host)); });
  await until(() => current?.vault.ready, "Empty workspace settings did not hydrate offline.");
  assertSelection();
  globalThis.fetch = onlineFetch;
  await act(async () => { await current.vault.syncNow(); });

  await act(async () => { type("Create a document before deleting it from another device."); });
  await act(async () => { await current.vault.syncNow(); });
  const beforeDeletion = await remote.snapshot(user.id);
  const deletions = Object.entries(beforeDeletion.manifest.files)
    .filter(([path, entry]: [string, any]) => /\.md$/i.test(path) && !entry.deleted)
    .map(([path, entry]: [string, any]) => ({ path, baseRevision: entry.revision, content: null }));
  assert.equal(deletions.length, 1, "The real authored document was not saved.");
  await remote.commit(user.id, deletions);
  await act(async () => { await current.vault.syncNow(); });
  assertSelection();
  assert.equal(current.state.conversations[current.state.rootId].messages.length, 0);
  await act(async () => { current.setState((state: any) => ({ ...state, railOpen: !state.railOpen })); });
  await act(async () => { await new Promise((done) => setTimeout(done, 1100)); });
  await until(() => !current.vault.saving, "Refresh after deletion did not finish.");
  await assertNoDocuments();

  // Writing into the starter document makes it a real document, even while it is still titled "New chat".
  await act(async () => {
    current.setState((state: any) => {
      const starter = state.conversations[state.rootId];
      const now = "2026-09-13T00:00:00.000Z";
      return { ...state, conversations: { ...state.conversations, [state.rootId]: { ...starter, title: "New chat", document: {
        schemaVersion: 1, prompts: [], generations: [],
        blocks: [{ id: "starter-block", kind: "markdown", content: "First words in the starter document.", createdAt: now, updatedAt: now, authorship: "user" }],
      } } } };
    });
  });
  await act(async () => { await new Promise((done) => setTimeout(done, 1100)); });
  await until(() => !current.vault.saving, "Automatic save of the starter document did not finish.");
  await act(async () => { await current.vault.syncNow(); });
  assert(Object.values(current.state.conversations).some((conversation: any) => conversation.document?.blocks.some((block: any) => block.content === "First words in the starter document.")),
    "Text written into the starter document disappeared after saving.");
  assert(Object.values((await local.read())!.files).some((file: any) => file.content?.includes("First words in the starter document.")),
    "Text written into the starter document was not saved as Markdown.");
  console.log(JSON.stringify({ checks: ["starter document text is saved", "empty settings survive automatic debounce", "settings sync without placeholder Markdown", "offline reopen restores selected provider and model", "empty groups survive reopening", "remote deletion does not resurrect placeholder"] }));
}
async function checkPopulatedWorkspace() {
  await act(async () => { root.render(createElement(Host)); });
  await until(() => current?.vault.ready, "Local editor waited for the cloud before becoming ready.");
  await networkEntered.promise;
  await act(async () => { type("Typed while the cloud is still pending."); });
  await until(async () => Object.values((await local.read())?.files ?? {}).some((file: any) => file.content.includes("Typed while the cloud is still pending.")),
    "A pending network request blocked the local Markdown save.");
  assert.equal(networkReleased, false);
  networkReleased = true;
  initialNetwork.resolve();
  await until(() => Object.values(current.state.conversations).some((conversation: any) => conversation.title === "From phone"),
    "Actual UTF-8 cloud Markdown was not hydrated into the editor.");
  assert(Object.values(current.state.conversations).some((conversation: any) => conversation.messages.some((message: any) => message.content === "Typed while the cloud is still pending.")),
    "Hydration lost typing that occurred during the initial request.");

  const slowWrite = deferred();
  writeEntered = deferred();
  writeGate = slowWrite;
  await act(async () => { type("First edit while OPFS closes."); });
  await writeEntered.promise;
  await act(async () => { type("Newest edit during the pending OPFS write."); });
  const refresh = current.vault.syncNow();
  slowWrite.resolve();
  await act(async () => { await refresh; });
  assert(Object.values(current.state.conversations).some((conversation: any) => conversation.messages.some((message: any) => message.content === "Newest edit during the pending OPFS write.")),
    "Publishing an earlier snapshot replaced the newest editor text.");
  assert(Object.values((await local.read())?.files ?? {}).some((file: any) => file.content.includes("Newest edit during the pending OPFS write.")),
    "Newest typing was marked saved without reaching durable Markdown.");

  const importedVault = emptyVault();
  importedVault.files = {
    "Notes/imported.md": { content: "# Imported note\n\nImported content survives concurrent typing." },
    "Attachments/raw.bin": { content: "AP8BAg==", encoding: "base64", contentType: "application/octet-stream" },
  };
  const archive = new File([exportVault(importedVault)], "import.zip", { type: "application/zip" });
  const importGate = deferred();
  writeEntered = deferred();
  writeGate = importGate;
  const importing = current.vault.importArchive(archive);
  await writeEntered.promise;
  await act(async () => { type("Typing continued while a vault was importing."); });
  importGate.resolve();
  await act(async () => { await importing; });
  assert(Object.values(current.state.conversations).some((conversation: any) => conversation.title === "Imported note"), "Imported note disappeared while reconciling concurrent typing.");
  assert(Object.values(current.state.conversations).some((conversation: any) => conversation.messages.some((message: any) => message.content === "Typing continued while a vault was importing.")), "Import replaced concurrent editor typing.");

  const olderExport = emptyVault();
  olderExport.files = { "Notes/older-name.md": structuredClone((await local.read())!.files["Notes/imported.md"]) };
  await act(async () => {
    current.setState((state: any) => ({ ...state, conversations: Object.fromEntries(Object.entries(state.conversations).map(([id, conversation]: [string, any]) => [id,
      conversation.title === "Imported note" ? { ...conversation, notes: conversation.notes.map((note: any) => ({ ...note, content: "Newer writing must survive an older archive." })) } : conversation,
    ])) }));
    await current.vault.flushLocal();
  });
  await act(async () => { await current.vault.importArchive(new File([exportVault(olderExport)], "older.zip")); });
  const importConflict = (await local.read())!.conflicts.find((conflict: any) => conflict.sourcePath === "Notes/older-name.md");
  assert(importConflict, "An older-path archive did not preserve its divergent version for review.");
  assert.equal((await local.read())!.files["Notes/older-name.md"], undefined, "Import persisted a duplicate document identity.");
  assert((await local.read())!.files["Notes/imported.md"].content.includes("Newer writing must survive an older archive."));
  await act(async () => { await current.vault.resolveConflict(importConflict.id, "current"); });

  let exportsCreated = 0;
  const createObjectURL = URL.createObjectURL;
  URL.createObjectURL = (() => { exportsCreated++; return "blob:fixture-export"; }) as typeof URL.createObjectURL;
  failLocalWrites = true;
  await act(async () => { type("This edit must not be silently omitted from a download."); });
  await until(() => Boolean(current.vault.localSaveError), "A local durable-write failure was not reported.");
  await act(async () => { await assert.rejects(current.vault.download(), /Injected local disk failure/); });
  assert.equal(exportsCreated, 0, "A failed durable write still produced an incomplete vault download.");
  URL.createObjectURL = createObjectURL;
  failLocalWrites = false;
  await act(async () => { await current.vault.flushLocal(); });

  await act(async () => { await current.vault.chooseDirectory(); });
  const attachmentFolder = await connectedFolder.getDirectoryHandle("Attachments");
  const companionBytes = new Uint8Array(await (await (await attachmentFolder.getFileHandle("raw.bin")).getFile()).arrayBuffer());
  assert.deepEqual([...companionBytes], [0, 255, 1, 2], "Connected folder did not receive original companion bytes.");
  const settingsHandle = await connectedFolder.getFileHandle("workspace.json");
  const settings = JSON.parse(await (await settingsHandle.getFile()).text());
  settings.workspace.preferences.externalSetting = "Retain external companion changes";
  const settingsWriter = await settingsHandle.createWritable();
  await settingsWriter.write(JSON.stringify(settings, null, 2));
  await settingsWriter.close();
  await act(async () => { await current.vault.syncNow(); });
  assert.equal(JSON.parse((await local.read())!.files["workspace.json"].content).workspace.preferences.externalSetting, "Retain external companion changes",
    "A connected folder settings edit was overwritten during synchronization.");

  const addedWriter = await (await connectedFolder.getFileHandle("Added in Finder.md", { create: true })).createWritable();
  await addedWriter.write("# Added in Finder\n\nSaved into the folder while Margin Chat was open.\n");
  await addedWriter.close();
  folderPermission = "prompt";
  await act(async () => { await current.vault.syncNow(); });
  assert(current.vault.folderAccessMessage, "A folder the browser stopped reading was not reported.");
  assert(!Object.values(current.state.conversations).some((conversation: any) => conversation.title === "Added in Finder"));
  await act(async () => { await current.vault.allowDirectoryAccess(); });
  assert.equal(current.vault.folderAccessMessage, null, "Allowing folder access left the notice up.");
  assert(Object.values(current.state.conversations).some((conversation: any) => conversation.title === "Added in Finder"),
    "A Markdown file added to the connected folder did not appear after allowing access.");
  const added: any = Object.values(current.state.conversations).find((conversation: any) => conversation.title === "Added in Finder");
  assert(Date.parse(added.updatedAt) > Date.now() - 60_000, "A file added on disk was dated as the oldest document instead of when it was saved.");

  const originalDirectoryId = current.vault.localDirectoryStatus.directoryId;
  assert(originalDirectoryId && (await local.read())!.directoryBaselines?.[originalDirectoryId], "Folder baseline was not durable.");
  await act(async () => { root.unmount(); });
  const noteDirectory = await connectedFolder.getDirectoryHandle("Notes");
  const renamedWriter = await (await noteDirectory.getFileHandle("renamed.md", { create: true })).createWritable();
  await renamedWriter.write(await (await (await noteDirectory.getFileHandle("imported.md")).getFile()).text());
  await renamedWriter.close();
  await noteDirectory.removeEntry("imported.md");
  current = null;
  root = createRoot(container as unknown as Element);
  await act(async () => { root.render(createElement(Host)); });
  await until(() => current?.vault.ready, "Folder rename prevented reopening the vault.");
  await act(async () => { await current.vault.syncNow(); });
  assert.equal((await local.read())!.files["Notes/imported.md"], undefined, "Reopening retained a renamed document's old path.");
  assert((await local.read())!.files["Notes/renamed.md"].content.includes("Newer writing must survive an older archive."));

  await act(async () => { root.unmount(); });
  await noteDirectory.removeEntry("renamed.md");
  await attachmentFolder.removeEntry("raw.bin");
  current = null;
  root = createRoot(container as unknown as Element);
  await act(async () => { root.render(createElement(Host)); });
  await until(() => current?.vault.ready, "Folder deletions prevented reopening the vault.");
  await act(async () => { await current.vault.syncNow(); });
  assert.equal((await local.read())!.files["Notes/renamed.md"], undefined, "Reopening resurrected a deleted note.");
  assert.equal((await local.read())!.files["Attachments/raw.bin"], undefined, "Reopening resurrected a deleted companion.");

  const anotherFolder = directory(connectedFolder.name);
  (browser as any).showDirectoryPicker = async () => anotherFolder;
  const beforeSwitch = Object.keys((await local.read())!.files);
  await act(async () => { await current.vault.chooseDirectory(); });
  assert.notEqual(current.vault.localDirectoryStatus.directoryId, originalDirectoryId, "Different folders with the same name reused a deletion baseline.");
  for (const path of beforeSwitch) assert((await local.read())!.files[path], "Switching to an empty folder deleted vault content.");
  (browser as any).showDirectoryPicker = async () => ({ ...connectedFolder });
  await act(async () => { await current.vault.chooseDirectory(); });
  assert.equal(current.vault.localDirectoryStatus.directoryId, originalDirectoryId, "Reselecting the same folder lost its identity.");
  await act(async () => { await current.vault.clearDirectory(); });

  const normalFetch = globalThis.fetch;
  const automaticGate = deferred();
  const automaticEntered = deferred();
  let automaticManifestRequests = 0;
  globalThis.fetch = (async (input: any, init: any) => {
    if (["/api/vault", "/api/vault/changes"].includes(new URL(String(input), "http://fixture.test").pathname)) {
      automaticManifestRequests++;
      automaticEntered.resolve();
      await automaticGate.promise;
    }
    return normalFetch(input, init);
  }) as typeof fetch;
  await act(async () => { browser.dispatchEvent(new browser.Event("focus")); });
  await automaticEntered.promise;
  await act(async () => {
    for (let index = 0; index < 30; index++) browser.dispatchEvent(new browser.Event("focus"));
  });
  automaticGate.resolve();
  await act(async () => { await new Promise((done) => setTimeout(done, 80)); });
  assert.equal(automaticManifestRequests, 1, "Repeated automatic triggers accumulated cloud requests behind a slow sync.");
  globalThis.fetch = normalFetch;

  const beforeConflict = (await local.read())!;
  const changedPath = Object.entries(beforeConflict.files).find(([path, file]) => path.endsWith(".md") && file.content.includes("This edit must not be silently omitted from a download."))![0];
  const remoteBeforeConflict = await remote.snapshot(user.id);
  const remotePlain = "# Remote plain note\n\nThe remote version remains current after conflict review.\n";
  await act(async () => { type("Preserve this local version as a conflict."); });
  await act(async () => { await current.vault.flushLocal(); });
  await remote.commit(user.id, [{
    path: changedPath,
    baseRevision: remoteBeforeConflict.manifest.files[changedPath].revision,
    content: remotePlain,
  }]);
  await act(async () => { await current.vault.syncNow(); });
  await act(async () => { await new Promise((done) => setTimeout(done, 1100)); });
  assert((await remote.readFile({ userId: user.id, path: changedPath })).bytes.toString().includes("The remote version remains current after conflict review."),
    "The hook rewrote a conflicted remote document without a new editor change.");
  assert((await local.read())!.conflicts.some((conflict: any) => conflict.local?.content.includes("Preserve this local version as a conflict.")),
    "The offline version was not retained for review.");
  // A device-only UI change must not auto-stamp the conflicting plain remote
  // file and make its preserved local version impossible to select.
  await act(async () => { current.setState((state: any) => ({ ...state, railOpen: !state.railOpen })); });
  await act(async () => { await current.vault.flushLocal(); });
  const plainConflict = (await local.read())!.conflicts.find((conflict: any) => conflict.path === changedPath)!;
  assert(plainConflict, "The plain Markdown conflict was not available for resolution.");
  assert.equal((await local.read())!.files[changedPath].content, remotePlain,
    "Saving unchanged content rewrote the plain remote file before conflict resolution.");
  await act(async () => { await current.vault.resolveConflict(plainConflict.id, "local"); });
  assert((await remote.readFile({ userId: user.id, path: changedPath })).bytes.toString().includes("Preserve this local version as a conflict."),
    "Selecting the local conflict version did not synchronize it to the cloud.");
  assert.equal((await local.read())!.conflicts.length, 0, "Resolved conflicts remained pending.");
  await act(async () => { root.unmount(); });
  globalThis.fetch = (async () => { throw new TypeError("Offline fixture"); }) as typeof fetch;
  root = createRoot(container as unknown as Element);
  await act(async () => { root.render(createElement(Host)); });
  await until(() => current?.vault.ready, "Offline reopen did not hydrate the durable local vault.");
  assert(Object.values(current.state.conversations).some((conversation: any) => conversation.messages.some((message: any) => message.content === "Preserve this local version as a conflict.")),
    "Offline reopen lost the previously persisted Markdown.");
  console.log(JSON.stringify({ checks: ["local hydration before network", "local saves during pending sync", "real server UTF-8 hydration", "typing retained during hydration", "typing retained during delayed OPFS close", "offline reopen from durable Markdown", "import retains concurrent typing", "failed local write blocks download", "folder preserves original companion bytes", "external folder settings sync safely", "folder access can be allowed again to show added files", "plain files added on disk are dated by their disk time", "automatic refresh requests coalesce", "conflict resolution does not create spontaneous writes", "plain Markdown conflict resolves to local and syncs", "older archive preserves current edits without duplicate identities", "folder rename survives reopening", "folder note and companion deletions survive reopening", "directory baselines follow identity instead of name"] }));
}
async function checkPartialLoad() {
  const { recentVaultEntries } = await import("../../client/src/lib/vaultHydration");
  const documents = Array.from({ length: 15 }, (_, index) => {
    const day = String(index + 1).padStart(2, "0");
    return { path: `Docs/doc-${day}.md`, baseRevision: null,
      content: `---\nmargin-chat-id: "doc-${day}"\ntitle: "Document ${day}"\nupdated: "2026-09-${day}T00:00:00.000Z"\n---\n# Document ${day}\n\nBody ${day}.\n` };
  });
  await remote.commit(user.id, documents);
  networkReleased = true;
  initialNetwork.resolve();
  const normalFetch = globalThis.fetch;
  const downloadGate = deferred();
  let gated = true;
  globalThis.fetch = (async (input: any, init: any) => {
    const url = new URL(String(input), "http://fixture.test");
    if (gated && url.pathname === "/api/vault/file" && init?.method !== "PUT") await downloadGate.promise;
    return normalFetch(input, init);
  }) as typeof fetch;
  await act(async () => { root.render(createElement(Host)); });
  await until(() => current?.vault.ready, "The workspace waited for the cloud before opening.");
  await until(() => current.vault.streamingPaths?.size === 12, "Recent documents were not queued to stream in.");
  assert.match(current.vault.fetchStatus.label, /recent documents/, "No indicator showed while documents were arriving.");
  assert.deepEqual(current.vault.cloudDocuments.slice(0, 2).map((entry: any) => entry.id), ["doc-15", "doc-14"],
    "The index did not list arriving documents before they landed.");
  gated = false;
  downloadGate.resolve();
  await until(() => Object.keys(current.state.conversations).some((id) => id.startsWith("doc-")), "No document streamed in.");
  assert(Object.keys(current.state.conversations).length < 12 || current.vault.streamingPaths.size === 0,
    "Documents were published all at once instead of as each arrived.");
  await until(() => current.vault.matchesCloud && !current.vault.fetchStatus && current.vault.cloudDocuments.length === 3,
    "Recent documents did not finish loading.");
  assert.equal(current.state.activeConversationId, "doc-15", "The most recent document did not open first.");
  const loaded = Object.keys(current.state.conversations).sort();
  assert.deepEqual(loaded, documents.slice(3).map((document) => document.path.slice(5, -3)), "The device did not load exactly the 12 most recent documents.");
  assert.deepEqual(current.vault.cloudDocuments.map((entry: any) => entry.id), ["doc-03", "doc-02", "doc-01"], "The cloud index is not ordered by recent activity.");
  assert.equal(Object.keys((await local.read())!.deferred ?? {}).length, 3, "Older documents were downloaded before being opened.");

  await act(async () => { await current.vault.openCloudDocument("Docs/doc-01.md"); });
  assert.equal(current.state.activeConversationId, "doc-01", "Opening a cloud document did not show it.");
  assert(current.state.conversations["doc-01"], "The opened document did not download.");
  assert.deepEqual(current.vault.cloudDocuments.map((entry: any) => entry.id), ["doc-03", "doc-02"]);
  assert.equal(current.vault.openingPath, null);

  const untouched = (await remote.snapshot(user.id)).manifest.files["Docs/doc-02.md"].revision;
  await act(async () => { current.setState((state: any) => ({ ...state, conversations: { ...state.conversations,
    "doc-01": { ...state.conversations["doc-01"], title: "Edited after opening" } } })); });
  await act(async () => { await current.vault.syncNow(); });
  assert.equal((await remote.snapshot(user.id)).manifest.files["Docs/doc-02.md"].revision, untouched, "Editing on a partial device changed a cloud-only document.");
  assert(recentVaultEntries((await remote.index(user.id)).entries).length === 15, "A cloud document disappeared from the index.");

  await act(async () => { await current.vault.download(); });
  assert.equal((await local.read())!.deferred, undefined, "Downloading the vault left documents in the cloud only.");
  assert.equal(Object.keys(current.state.conversations).length, 15);
  assert.equal(current.vault.cloudDocuments.length, 0);
  globalThis.fetch = normalFetch;
  console.log(JSON.stringify({ checks: ["ready before cloud", "arriving indicator", "recent documents first", "index ordered by activity",
    "older documents deferred", "open on demand", "partial edits leave cloud documents untouched", "complete download before export"] }));
}
async function checkWorkingSet() {
  const doc = (id: string, updated: string) => ({ path: `Docs/${id}.md`, baseRevision: null,
    content: `---\nmargin-chat-id: "${id}"\ntitle: "${id}"\nupdated: "${updated}"\n---\n# ${id}\n\nBody of ${id}.\n` });
  await remote.commit(user.id, [doc("idle", "2025-01-01T00:00:00.000Z"), doc("current", new Date().toISOString())]);
  networkReleased = true;
  initialNetwork.resolve();
  await act(async () => { root.render(createElement(Host)); });
  // Documents a new device brings in stay, even old ones.
  await until(() => current?.vault.ready && current.vault.matchesCloud && current.state.conversations.idle && current.state.conversations.current,
    "The new device did not bring in its documents.");
  await act(async () => { await current.vault.syncNow(); });
  assert(current.state.conversations.idle, "A document that just arrived went straight back to the cloud.");

  // Months later, without opening it again, the next daily check returns it.
  const openedKey = `margin-chat:vault-opened:${user.id}`;
  const checkedKey = `margin-chat:vault-working-set-checked:${user.id}`;
  const sinceKey = `margin-chat:vault-working-set-since:${user.id}`;
  assert(browser.localStorage.getItem(sinceKey), "The device did not start recording what it opens.");
  const opened = JSON.parse(browser.localStorage.getItem(openedKey) ?? "{}");
  browser.localStorage.setItem(openedKey, JSON.stringify({ ...opened, idle: Date.now() - 200 * 24 * 60 * 60 * 1000 }));
  browser.localStorage.setItem(sinceKey, String(Date.now() - 200 * 24 * 60 * 60 * 1000));
  browser.localStorage.removeItem(checkedKey);
  if (current.state.activeConversationId === "idle") {
    await act(async () => { current.setState((state: any) => ({ ...state, activeConversationId: "current" })); });
  }
  // Typing while the idle document is being removed from this device is kept.
  const removing = deferred();
  const removalEntered = deferred();
  gatedWrite = { when: (file, contents) => file !== "vault-journal.json" && contents.includes('"deferred"') && contents.includes("Docs/idle.md"),
    gate: removing, entered: removalEntered };
  const refresh = current.vault.syncNow();
  await removalEntered.promise;
  await act(async () => { current.setState((state: any) => ({ ...state, conversations: { ...state.conversations,
    current: { ...state.conversations.current, title: "Typed while returning" } } })); });
  removing.resolve();
  await act(async () => { await refresh; });
  await until(() => current.vault.cloudDocuments.length === 1, "A document idle for months stayed on the device.");
  assert.equal(current.state.conversations.current?.title, "Typed while returning", "Returning a document replaced newer typing.");
  await act(async () => { await current.vault.syncNow(); });
  assert.equal(current.state.conversations.current?.title, "Typed while returning", "Typing during the return was reverted by the next save.");
  assert(Object.values((await local.read())!.files).some((file: any) => file.content.includes("Typed while returning")),
    "Typing during the return did not reach durable Markdown.");
  assert.equal(current.vault.cloudDocuments[0].id, "idle");
  assert(!current.state.conversations.idle, "The returned document is still shown as downloaded.");
  assert(current.state.conversations.current, "A current document left the device.");
  assert.equal((await local.read())!.deferred?.["Docs/idle.md"]?.id, "idle", "The returned document lost its identity.");

  await act(async () => { await current.vault.openCloudDocument("Docs/idle.md"); });
  assert.equal(current.state.activeConversationId, "idle", "The returned document did not open on demand.");
  browser.localStorage.removeItem(checkedKey);
  await act(async () => { await current.vault.syncNow(); });
  assert(current.state.conversations.idle, "An opened document was returned to the cloud.");
  assert.equal(current.vault.cloudDocuments.length, 0);
  const files = (await remote.snapshot(user.id)).manifest.files;
  assert(!files["Docs/idle.md"].deleted && !files["Docs/current.md"].deleted, "Returning a document changed the cloud.");
  console.log(JSON.stringify({ checks: ["arrivals kept", "idle document returned", "typing during return kept", "current kept", "identity kept", "opens on demand", "opened kept", "cloud unchanged"] }));
}
async function checkFolderMassDeletion() {
  const checks: string[] = [];
  const documents = Array.from({ length: 12 }, (_, index) => {
    const id = `kept-${String(index + 1).padStart(2, "0")}`;
    return { path: `Docs/${id}.md`, baseRevision: null,
      content: `---\nmargin-chat-id: "${id}"\ntitle: "${id}"\nupdated: "2026-10-01T00:00:00.000Z"\n---\n# ${id}\n\nBody of ${id}.\n` };
  });
  await remote.commit(user.id, documents);
  networkReleased = true;
  initialNetwork.resolve();
  await act(async () => { root.render(createElement(Host)); });
  await until(() => current?.vault.ready && current.vault.matchesCloud && Object.keys(current.state.conversations).length >= 12,
    "The vault did not open with its documents.");
  await act(async () => { await current.vault.chooseDirectory(); });
  const docs = await connectedFolder.getDirectoryHandle("Docs");
  const onDisk = async () => { const names: string[] = []; for await (const [name] of docs.entries()) names.push(name); return names.sort(); };
  assert.equal((await onDisk()).length, 12, "The connected folder did not receive the vault.");

  const emptyFolder = async () => { for (const name of await onDisk()) await docs.removeEntry(name); };
  const cloudDeletions = async () => Object.values((await remote.snapshot(user.id)).manifest.files).filter((entry: any) => entry.deleted).length;
  await emptyFolder();
  await act(async () => { await current.vault.syncNow().catch(() => undefined); });
  assert.equal(current.vault.heldFolderDeletion?.paths.length, 12, "Emptying the folder was not held for an answer.");
  assert.equal(Object.keys((await local.read())!.files).filter((path) => path.startsWith("Docs/")).length, 12, "Held deletions reached the vault.");
  assert.equal(await cloudDeletions(), 0, "Held deletions reached the cloud.");
  // Later scans while waiting keep holding the same files, and app edits still save.
  await act(async () => { await current.vault.syncNow().catch(() => undefined); });
  assert.equal(current.vault.heldFolderDeletion?.paths.length, 12);
  assert.equal(await cloudDeletions(), 0, "A second scan deleted the held files.");

  await act(async () => { await current.vault.resolveHeldFolderDeletion("restore"); });
  assert.equal(current.vault.heldFolderDeletion, null, "Putting the files back left the prompt up.");
  assert.equal((await onDisk()).length, 12, "Putting the files back did not restore them in the folder.");
  assert.equal(await cloudDeletions(), 0, "Putting the files back deleted them in the cloud.");
  await act(async () => { await current.vault.syncNow(); });
  assert.equal(current.vault.heldFolderDeletion, null, "Restored files were held again.");

  // A few files removed by hand are deleted without asking.
  await docs.removeEntry("kept-01.md");
  await act(async () => { await current.vault.syncNow(); });
  assert.equal(current.vault.heldFolderDeletion, null, "Deleting one file by hand asked for confirmation.");
  assert.equal(await cloudDeletions(), 1, "Deleting one file by hand did not reach the cloud.");

  await emptyFolder();
  await act(async () => { await current.vault.syncNow().catch(() => undefined); });
  assert.equal(current.vault.heldFolderDeletion?.paths.length, 11);
  await act(async () => { await current.vault.resolveHeldFolderDeletion("delete"); });
  assert.equal(current.vault.heldFolderDeletion, null, "Confirming the deletion left the prompt up.");
  assert.equal(Object.keys((await local.read())!.files).filter((path) => path.startsWith("Docs/")).length, 0, "Confirmed deletions stayed in the vault.");
  assert.equal(await cloudDeletions(), 12, "Confirmed deletions did not reach the cloud.");

  // Both deletions wait in Recently deleted, also as hidden files in the folder.
  await until(() => current.vault.recentlyDeleted.length === 2, "Deleted documents were not listed in Recently deleted.");
  const [everything, single] = current.vault.recentlyDeleted;
  assert.equal(everything.files.length, 11, "The confirmed folder deletion did not keep every file.");
  assert.deepEqual(single.files.map((file: any) => file.path), ["Docs/kept-01.md"]);
  const trashOnDisk = await (await connectedFolder.getDirectoryHandle(".margin-chat")).getDirectoryHandle("trash");
  let trashEntries = 0;
  for await (const _ of trashOnDisk.entries()) trashEntries++;
  assert.equal(trashEntries, 2, "Recently deleted copies were not written to the connected folder.");
  const cloudFiles = (await remote.snapshot(user.id)).manifest.files;
  assert(Object.entries(cloudFiles).some(([path, entry]: [string, any]) => path.startsWith(`.margin-chat/trash/${everything.key}/`) && !entry.deleted),
    "Recently deleted copies did not reach the cloud.");
  checks.push("deleted documents kept in Recently deleted");

  await act(async () => { await current.vault.restoreDeleted(everything.key); });
  assert.equal(Object.keys((await local.read())!.files).filter((path) => /^Docs\//.test(path)).length, 11, "Restoring did not bring the files back.");
  assert.equal((await onDisk()).length, 11, "Restored files were not written back to the folder.");
  assert.equal(await cloudDeletions(), 1 + Object.keys(cloudFiles).filter((path) => path.startsWith(`.margin-chat/trash/${everything.key}/`)).length,
    "Restored files did not come back in the cloud, or their copies stayed.");
  assert.deepEqual(current.vault.recentlyDeleted.map((entry: any) => entry.key), [single.key], "A restored entry stayed in Recently deleted.");
  assert(Object.values(current.state.conversations).some((conversation: any) => conversation.title === "kept-05"), "A restored document did not show in the app.");
  checks.push("restore brings files back everywhere");
  console.log(JSON.stringify({ checks: ["emptied folder held", "vault and cloud untouched while held", "held across scans", "put back restores files",
    "single deletion not held", "confirmed deletion applies everywhere", ...checks] }));
}
async function checkOnlyCopy() {
  const { vaultFingerprint } = await import("../../client/src/lib/vaultBackupReminder");
  const DAY = 24 * 60 * 60 * 1000;
  // A free account has no cloud sync, so this browser holds the only copy.
  user.role = "user";
  user.billing = { accessKind: "free" };
  networkReleased = true;
  initialNetwork.resolve();
  const key = `margin-chat:vault-backup:${user.id}`;
  const record = () => JSON.parse(localStorage.getItem(key) ?? "{}");
  const recheck = () => act(async () => { browser.document.dispatchEvent(new browser.Event("visibilitychange") as any); });
  await act(async () => { root.render(createElement(Host)); });
  await until(() => current?.vault.ready, "The free vault did not open.");
  assert.equal(current.vault.onlyCopyReminder, null, "An empty vault was warned about.");
  await act(async () => { type("Only this browser has this note."); });
  await act(async () => { await current.vault.flushLocal(); });
  await recheck();
  assert.equal(current.vault.onlyCopyReminder, null, "A brand new note was warned about right away.");
  assert(Math.abs(record().since - Date.now()) < 60_000, "The first note was not noted.");
  localStorage.setItem(key, JSON.stringify({ since: Date.now() - 2 * DAY }));
  await recheck();
  assert.deepEqual(current.vault.onlyCopyReminder, { downloadedAt: null }, "A day-old vault with no copy was not warned about.");

  await act(async () => { current.vault.snoozeOnlyCopyReminder(); });
  assert.equal(current.vault.onlyCopyReminder, null, "Later left the reminder up.");
  await recheck();
  assert.equal(current.vault.onlyCopyReminder, null, "Later did not last.");
  assert(record().snoozedUntil > Date.now() + 6 * DAY, "Later was not remembered for a week.");

  const createObjectURL = URL.createObjectURL;
  URL.createObjectURL = (() => "blob:fixture-export") as typeof URL.createObjectURL;
  await act(async () => { await current.vault.download(); });
  URL.createObjectURL = createObjectURL;
  assert(Math.abs(record().downloadedAt - Date.now()) < 60_000, "The download was not remembered.");
  assert.equal(record().snoozedUntil, undefined, "A download kept the old Later.");
  assert.equal(record().fingerprint, vaultFingerprint((await local.read())!.files), "The download did not remember what it held.");
  assert.equal(current.vault.lastDownloadedAt, record().downloadedAt);
  assert.equal(current.vault.onlyCopyReminder, null);

  // A week later, an unchanged vault still has a current copy; an edited one doesn't.
  const downloadedAt = Date.now() - 8 * DAY;
  localStorage.setItem(key, JSON.stringify({ ...record(), downloadedAt }));
  await recheck();
  assert.equal(current.vault.onlyCopyReminder, null, "An unchanged vault was warned about.");
  await act(async () => { type("Written after the download."); });
  await act(async () => { await current.vault.flushLocal(); });
  await recheck();
  assert.deepEqual(current.vault.onlyCopyReminder, { downloadedAt }, "Edits after a week-old download were not warned about.");

  // A connected folder keeps a copy outside the browser.
  await act(async () => { await current.vault.chooseDirectory(); });
  await until(() => current.vault.onlyCopyReminder === null, "Choosing a folder left the reminder up.");
  console.log(JSON.stringify({ checks: ["new vault not warned at once", "day-old vault with no copy warned", "Later lasts a week",
    "download remembered", "edits after a week-old download warned", "folder ends the warning"] }));
}
async function checkDesktopGate() {
  const checks: string[] = [];
  // The desktop app's window, loaded from the Vite dev server: only the user agent says so.
  Object.defineProperty(browser.navigator, "userAgent", { configurable: true,
    value: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) margin-chat-desktop/0.1.0 Chrome/146.0.0.0 Electron/44.7.0 Safari/537.36" });
  const doc = (id: string, body: string) =>
    `---\nmargin-chat-id: "${id}"\ntitle: "${id}"\ncreated: "2026-10-01T00:00:00.000Z"\nupdated: "2026-10-01T00:00:00.000Z"\n---\n# ${id}\n\n${body}\n`;
  const desktopFolder = (name: string) => {
    const writes: string[] = [];
    const handle = directory(name, (file) => writes.push(file));
    let permission: PermissionState = "granted";
    const folder = { handle, writes, requests: 0, setPermission(next: PermissionState) { permission = next; } };
    handle.queryPermission = async () => permission;
    handle.requestPermission = async () => { folder.requests++; permission = "granted"; return permission; };
    return folder;
  };
  const nested = async (folder: any, path: string, create = false) => {
    const segments = path.split("/");
    const name = segments.pop()!;
    let parent = folder;
    for (const segment of segments) parent = await parent.getDirectoryHandle(segment, { create });
    return parent.getFileHandle(name, { create });
  };
  const readText = async (folder: any, path: string) => (await (await nested(folder, path)).getFile()).text();
  const writeText = async (folder: any, path: string, text: string) => {
    const writer = await (await nested(folder, path, true)).createWritable();
    await writer.write(text);
    await writer.close();
  };
  const reopen = async (whileClosed?: () => Promise<void> | void) => {
    await act(async () => { root.unmount(); });
    await whileClosed?.();
    current = null;
    root = createRoot(container as unknown as Element);
    await act(async () => { root.render(createElement(Host)); });
    await until(() => current?.vault.ready, "The desktop vault did not reopen.");
  };
  const typeIn = (id: string, content: string) => current.setState((state: any) => ({ ...state, conversations: { ...state.conversations,
    [id]: { ...state.conversations[id], messages: [...state.conversations[id].messages,
      { id: `typed-${state.conversations[id].messages.length}`, role: "user", createdAt: new Date().toISOString(), content }] } } }));
  const markdown = (files: Record<string, any>) => Object.fromEntries(Object.entries(files).filter(([path]) => path.endsWith(".md") && !path.startsWith(".margin-chat/")));
  const cloudDeletions = async () => Object.values((await remote.snapshot(user.id)).manifest.files).filter((entry: any) => entry.deleted).length;

  await remote.commit(user.id, [
    { path: "Docs/plan.md", content: doc("plan", "The plan as the app has it."), baseRevision: null },
    { path: "Docs/notes.md", content: doc("notes", "Notes kept in the app."), baseRevision: null },
  ]);
  networkReleased = true;
  initialNetwork.resolve();
  await act(async () => { root.render(createElement(Host)); });
  await until(() => current?.vault.ready && current.vault.matchesCloud && current.state.conversations.plan && current.state.conversations.notes,
    "The desktop vault did not open with its documents.");
  assert.equal(current.vault.vaultFolderPrompt, "choose", "First run did not ask for a vault folder.");
  checks.push("first run asks for a vault folder");

  await act(async () => { current.vault.snoozeVaultFolderPrompt(); });
  assert.equal(current.vault.vaultFolderPrompt, null, "Not now left the prompt up.");
  await reopen();
  assert.equal(current.vault.vaultFolderPrompt, null, "Not now did not last while the app stayed open.");
  browser.sessionStorage.clear();
  await reopen();
  assert.equal(current.vault.vaultFolderPrompt, "choose", "The next launch did not ask for a folder again.");
  checks.push("Not now lasts until the next launch");

  const first = desktopFolder("Margin Chat");
  const beforeConnect = (await local.read())!.files;
  (browser as any).showDirectoryPicker = async () => first.handle;
  let picked: any;
  await act(async () => { picked = await current.vault.pickFolder(); });
  assert.equal(picked, first.handle);
  await act(async () => { await current.vault.connectFolder(picked); });
  assert.equal(current.vault.vaultFolderPrompt, null, "The prompt stayed up after choosing a folder.");
  const connected = (await local.read())!.files;
  for (const [path, file] of Object.entries(markdown(beforeConnect))) {
    assert.equal(await readText(first.handle, path), (file as any).content, `${path} was not copied into the folder as it is.`);
    assert.equal(connected[path]?.content, (file as any).content, `Choosing a folder changed ${path} in the vault.`);
  }
  for (const path of Object.keys(beforeConnect)) assert(connected[path], `Choosing a folder removed ${path} from the vault.`);
  await act(async () => { await current.vault.syncNow(); });
  assert.equal(await cloudDeletions(), 0, "Choosing a folder deleted something in the cloud.");
  checks.push("an empty folder receives the whole vault and nothing is deleted");

  // The workspace opens from this device's copy; the folder's files are read once it shows. Hold that read.
  const folderRead = deferred();
  let heldReads = 0;
  const addedWhileClosed = () => Object.values(current.state.conversations).some((conversation: any) => conversation.title === "Added while closed");
  await reopen(async () => {
    await writeText(first.handle, "Docs/added.md", "# Added while closed\n\nWritten by another app while Margin Chat was closed.\n");
    const added = await nested(first.handle, "Docs/added.md");
    const getFile = added.getFile;
    added.getFile = async () => { heldReads++; await folderRead.promise; return getFile(); };
  });
  assert.equal(current.vault.vaultFolderPrompt, null, "A remembered folder that is still allowed asked again.");
  await until(() => heldReads > 0, "The folder was not read after the workspace opened.");
  assert.equal(current.vault.fetchStatus?.label, "Reading “Margin Chat”…", "Reading the folder at launch was not shown.");
  assert(!addedWhileClosed(), "The held folder read finished anyway.");
  checks.push("the workspace opens before the folder is read, and says it is reading it");
  folderRead.resolve();
  await until(addedWhileClosed, "A file added to the folder while the app was closed did not appear.");
  await until(() => current.vault.fetchStatus?.label !== "Reading “Margin Chat”…", "The reading notice stayed up.");
  assert.equal(first.requests, 0, "Opening a remembered folder asked for access again.");
  checks.push("a remembered folder opens at launch without asking, with files added while closed");

  await reopen(() => first.setPermission("prompt"));
  assert.equal(current.vault.vaultFolderPrompt, "allow", "A folder waiting for access did not ask to be allowed.");
  const writesWhileWaiting = first.writes.length;
  await act(async () => { typeIn("notes", "Typed before allowing access."); });
  await act(async () => { await current.vault.flushLocal(); });
  await act(async () => { await current.vault.syncNow(); });
  assert.equal(first.writes.length, writesWhileWaiting, "Margin Chat wrote to a folder it was not allowed to open.");
  const typedPath = Object.entries((await local.read())!.files).find(([, file]: [string, any]) => file.content.includes("Typed before allowing access."))?.[0];
  assert(typedPath, "Typing while waiting for access was not saved.");
  let allowed: boolean | undefined;
  await act(async () => { allowed = await current.vault.allowDirectoryAccess(); });
  assert.equal(allowed, true);
  assert.equal(current.vault.vaultFolderPrompt, null, "Allowing access left the prompt up.");
  assert((await readText(first.handle, typedPath)).includes("Typed before allowing access."), "Typing did not reach the folder after allowing access.");
  checks.push("a folder waiting for access is not written until allowed, and typing reaches it afterwards");

  // Offline, typing still reaches the folder: other apps read those Markdown files, and cloud sync waits.
  const onlineFetch = globalThis.fetch;
  globalThis.fetch = (async () => { throw new TypeError("Offline fixture"); }) as typeof fetch;
  try {
    await act(async () => { typeIn("notes", "Typed with no network."); });
    await act(async () => { await current.vault.syncNow().catch(() => undefined); });
    assert((await readText(first.handle, typedPath)).includes("Typed with no network."), "Typing offline did not reach the folder.");
  } finally {
    globalThis.fetch = onlineFetch;
  }
  await act(async () => { await current.vault.syncNow(); });
  checks.push("typing offline reaches the folder before the cloud");

  const second = desktopFolder("Old copy");
  const diskPlan = doc("plan", "The plan as edited in another app.");
  await writeText(second.handle, "Docs/plan.md", diskPlan);
  const appPlan = (await local.read())!.files["Docs/plan.md"].content;
  assert.notEqual(appPlan, diskPlan);
  await act(async () => { await current.vault.connectFolder(second.handle); });
  assert.equal(await readText(second.handle, "Docs/plan.md"), diskPlan, "Connecting a folder changed a file already in it.");
  const merged = (await local.read())!;
  assert.equal(merged.files["Docs/plan.md"].content, diskPlan, "The folder's version did not stay current.");
  const kept = merged.conflicts.find((conflict: any) => conflict.path === "Docs/plan.md");
  assert(kept && kept.local?.content === appPlan, "The app's version was not kept in history.");
  assert.equal(merged.files[`.margin-chat/history/${kept.id}/local/plan.md`]?.content, appPlan);
  assert.equal(await readText(second.handle, `.margin-chat/history/${kept.id}/local/plan.md`), appPlan, "The folder did not receive the app's version in its history.");
  assert((await readText(second.handle, typedPath)).includes("Typed before allowing access."), "The rest of the vault did not reach the folder.");
  checks.push("a folder's own version of a file stays current on first connect, with the app's in history");

  const intact = markdown((await local.read())!.files);
  const writesBeforeMissing = second.writes.length;
  const present = { entries: second.handle.entries, getFileHandle: second.handle.getFileHandle, getDirectoryHandle: second.handle.getDirectoryHandle };
  await reopen(() => {
    // Moved, deleted, or on a drive that isn't plugged in; access itself still looks granted.
    const gone = () => { throw new DOMException("The folder could not be found.", "NotFoundError"); };
    second.handle.entries = async function* () { gone(); };
    second.handle.getFileHandle = async () => gone();
    second.handle.getDirectoryHandle = async () => gone();
  });
  assert.equal(current.vault.vaultFolderPrompt, "missing", "A missing folder did not show the launch screen.");
  assert.equal(current.vault.folderUnavailable, true);
  assert.equal(current.vault.fetchStatus, null, "A missing folder was read at launch.");
  assert.equal(current.vault.message, null, "A missing folder showed a generic error.");
  await act(async () => { await current.vault.syncNow().catch(() => undefined); });
  assert.equal(second.writes.length, writesBeforeMissing, "Margin Chat wrote to a missing folder.");
  const afterMissing = (await local.read())!.files;
  assert.deepEqual(Object.keys(markdown(afterMissing)).sort(), Object.keys(intact).sort(), "A missing folder removed documents from the vault.");
  for (const [path, file] of Object.entries(intact)) assert.equal(afterMissing[path].content, (file as any).content, `${path} changed while its folder was missing.`);
  assert.equal(await cloudDeletions(), 0, "A missing folder deleted something in the cloud.");
  Object.assign(second.handle, present);
  await act(async () => { await current.vault.checkFolder(); });
  assert.equal(current.vault.vaultFolderPrompt, null, "The folder coming back left the prompt up.");
  assert.equal(await readText(second.handle, "Docs/plan.md"), diskPlan);
  checks.push("a missing vault folder is reported, never read as empty, and nothing is written");

  // An unplugged drive while the workspace is open: a notice, not the vault folder screen.
  const writesBeforeUnplug = second.writes.length;
  second.handle.entries = async function* () { throw new DOMException("The folder could not be found.", "NotFoundError"); };
  await act(async () => { await current.vault.syncNow().catch(() => undefined); });
  assert.equal(current.vault.folderUnavailable, true, "A folder gone while the app was open was not noticed.");
  assert.equal(current.vault.vaultFolderPrompt, null, "A folder gone while the app was open took the workspace away.");
  assert.equal(second.writes.length, writesBeforeUnplug, "Margin Chat wrote to a folder that went missing.");
  Object.assign(second.handle, present);
  await act(async () => { await current.vault.checkFolder(); });
  assert.equal(current.vault.folderUnavailable, false, "The folder coming back was not noticed.");
  checks.push("a folder gone while the app is open shows a notice and keeps the workspace");

  // The app's window is behind the browser or minimized (macOS reports it hidden) while people edit in the
  // browser and in other apps: the folder and the cloud still meet, both ways, without the window coming back.
  // A hidden window checks the cloud only every 10 minutes (each check wakes the database), so time moves on.
  await act(async () => { await current.vault.syncNow(); });
  Object.defineProperty(browser.document, "visibilityState", { configurable: true, value: "hidden" });
  const realNow = Date.now;
  Date.now = () => realNow() + 11 * 60_000;
  try {
    await remote.commit(user.id, [{ path: "Docs/from-browser.md", content: doc("from-browser", "Written in the browser while the app was hidden."), baseRevision: null }]);
    await writeText(second.handle, "Docs/from-editor.md", "# From another editor\n\nSaved in the folder while the app was hidden.\n");
    await act(async () => { browser.document.dispatchEvent(new browser.Event("visibilitychange")); });
    await until(async () => (await readText(second.handle, "Docs/from-browser.md").catch(() => "")).includes("Written in the browser while the app was hidden."),
      "A browser edit did not reach the folder while the app's window was hidden.");
    await until(async () => {
      const files = (await remote.snapshot(user.id)).manifest.files;
      return Object.entries(files).some(([path, entry]: [string, any]) => path.endsWith(".md") && !entry.deleted && path.includes("from-editor"));
    }, "A file saved in the folder did not reach the cloud while the app's window was hidden.");
  } finally {
    Date.now = realNow;
    Object.defineProperty(browser.document, "visibilityState", { configurable: true, value: "visible" });
  }
  checks.push("with the window hidden, the folder and the cloud still sync both ways");
  console.log(JSON.stringify({ checks }));
}
/**
 * Every kind of file in a connected folder opens from the folder; paid and admin accounts upload them, free
 * accounts keep them on this device. A big folder is taken in a batch at a time without touching files not yet read.
 */
async function checkAnyFile() {
  const checks: string[] = [];
  if (freeAccount) { user.role = "user"; user.billing = { accessKind: "free" }; }
  (globalThis as any).MARGIN_FOLDER_SCAN_NEW_BYTES = 40;
  networkReleased = true;
  initialNetwork.resolve();
  const put = async (folder: any, name: string, bytes: Uint8Array | string) => {
    const writer = await (await folder.getFileHandle(name, { create: true })).createWritable();
    await writer.write(typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes);
    await writer.close();
  };
  const read = async (folder: any, name: string) => new Uint8Array(await (await (await folder.getFileHandle(name)).getFile()).arrayBuffer());
  const names = async (folder: any) => { const found: string[] = []; for await (const [name] of folder.entries()) found.push(name); return found.sort(); };
  const data = await connectedFolder.getDirectoryHandle("Data", { create: true });
  const clips = await connectedFolder.getDirectoryHandle("Clips", { create: true });
  const game = await connectedFolder.getDirectoryHandle("Game", { create: true });
  await put(connectedFolder, "Note.md", "# Note\n\nA note beside the files.\n");
  await put(data, "table.csv", "a,b\n1,2\n");
  await put(connectedFolder, "Sheet.xlsx", new Uint8Array([80, 75, 3, 4, 9, 9]));
  await put(connectedFolder, "~$Sheet.xlsx", "office lock");
  for (const name of ["a.bin", "b.bin", "c.bin"]) await put(clips, name, new Uint8Array(30).fill(name.charCodeAt(0)));
  await put(game, "Game.html", "<script src=engine.js></script>");
  await put(game, "engine.js", "var engine = 1;");
  await act(async () => { root.render(createElement(Host)); });
  await until(() => current?.vault.ready, "The vault did not open.");
  await act(async () => { await current.vault.chooseDirectory(); });
  const files = () => Object.values(current.state.conversations).filter((conversation: any) => conversation.vaultFile).map((conversation: any) => conversation.vaultFile);
  const listed = ["Clips/a.bin", "Clips/b.bin", "Clips/c.bin", "Data/table.csv", "Game/Game.html", "Sheet.xlsx"];
  // Folder files are listed right away, before each is taken in.
  await until(() => listed.every((path) => files().some((file: any) => file.path === path)), "Files in the folder were not listed as documents.");
  const vaultFiles = async () => (await local.read())!.files;
  const taken = ["Clips/a.bin", "Clips/b.bin", "Clips/c.bin", "Data/table.csv", "Sheet.xlsx", "Game/engine.js"];
  // A batch is 40 bytes here, so the folder comes in over several scans, each started by the one before.
  await until(async () => { const held = await vaultFiles(); return taken.every((path) => held[path]); }, "The folder's files were not all taken in.", 6000);
  for (let scan = 0; scan < 2; scan += 1) await act(async () => { await current.vault.syncNow().catch(() => undefined); });
  const held = await vaultFiles();
  for (const path of taken) {
    assert(held[path], `“${path}” was not taken into the vault.`);
  }
  assert.equal(held["~$Sheet.xlsx"], undefined, "An office lock file was taken in.");
  assert.deepEqual(files().map((file: any) => [file.path, file.kind]).sort(),
    [["Clips/a.bin", "file"], ["Clips/b.bin", "file"], ["Clips/c.bin", "file"], ["Data/table.csv", "file"], ["Game/Game.html", "html"], ["Sheet.xlsx", "file"]],
    "Documents did not match the folder's files (a page's script, or a lock file, was listed).");
  checks.push("every kind of file is listed and taken in, a batch at a time; lock files and a page's scripts aren't documents");

  // Nothing in the folder was rewritten, copied or duplicated while it was taken in over several scans.
  assert.deepEqual(await read(connectedFolder, "Sheet.xlsx"), new Uint8Array([80, 75, 3, 4, 9, 9]));
  assert.deepEqual(await read(clips, "c.bin"), new Uint8Array(30).fill("c".charCodeAt(0)));
  assert.deepEqual(await names(clips), ["a.bin", "b.bin", "c.bin"], "Copies of files appeared in the folder.");
  assert.deepEqual(await names(data), ["table.csv"]);
  assert.equal(new TextDecoder().decode(await read(connectedFolder, "~$Sheet.xlsx")), "office lock", "The lock file was touched.");
  assert.equal(current.vault.conflicts?.length ?? 0, 0, "Taking the folder in reported conflicts.");
  checks.push("the folder's files are left exactly as they were");

  const opened = await current.vault.media.read("Data/table.csv");
  assert.equal(await opened.blob.text(), "a,b\n1,2\n", "A text file did not open.");
  assert.equal(opened.blob.type, "text/csv");
  checks.push("a file opens on this device");

  const cloudPaths = async () => Object.entries((await remote.snapshot(user.id)).manifest.files)
    .filter(([, entry]: [string, any]) => !entry.deleted).map(([path]) => path);
  if (freeAccount) {
    assert.equal(commitRequests, 0, "A free account uploaded files.");
    assert.equal((await cloudPaths()).length, 0, "A free account's files reached the cloud.");
    checks.push("a free account keeps every file on this device");
  } else {
    const cloud = await cloudPaths();
    for (const path of ["Clips/a.bin", "Clips/b.bin", "Clips/c.bin", "Data/table.csv", "Sheet.xlsx", "Game/Game.html", "Game/engine.js"]) {
      assert(cloud.includes(path), `“${path}” was not uploaded.`);
    }
    assert(!cloud.includes("~$Sheet.xlsx"), "A lock file was uploaded.");
    const sheet = await remote.readFile({ userId: user.id, path: "Sheet.xlsx" });
    assert.deepEqual(new Uint8Array(sheet.bytes), new Uint8Array([80, 75, 3, 4, 9, 9]), "The uploaded file's bytes changed.");
    checks.push("an admin's files upload byte for byte");
  }

  // A file added later shows up and (for paid accounts) uploads; one removed in the folder goes to Recently deleted.
  await put(connectedFolder, "Later.docx", new Uint8Array([1, 2, 3]));
  await connectedFolder.removeEntry("Sheet.xlsx");
  await act(async () => { await current.vault.syncNow().catch(() => undefined); });
  await act(async () => { await current.vault.syncNow().catch(() => undefined); });
  assert(files().some((file: any) => file.path === "Later.docx"), "A file added later was not listed.");
  assert((await vaultFiles())["Later.docx"], "A file added later was not taken in.");
  assert.equal((await vaultFiles())["Sheet.xlsx"], undefined, "A file removed in the folder stayed.");
  assert(current.vault.recentlyDeleted.some((entry: any) => entry.files.some((file: any) => file.path === "Sheet.xlsx")),
    "A removed file was not kept in Recently deleted.");
  if (!freeAccount) {
    const cloud = await cloudPaths();
    assert(cloud.includes("Later.docx"), "A file added later was not uploaded.");
    assert(!cloud.includes("Sheet.xlsx"), "A file removed in the folder stayed in the cloud.");
  } else assert.equal(commitRequests, 0, "A free account uploaded files.");
  checks.push("added files arrive, removed ones go to Recently deleted");
  console.log(JSON.stringify({ checks }));
}
try {
  if (anyFileScenario) await checkAnyFile();
  else if (typingBatchScenario) await checkTypingBatch();
  else if (desktopGateScenario) await checkDesktopGate();
  else if (onlyCopyScenario) await checkOnlyCopy();
  else if (folderDeletionScenario) await checkFolderMassDeletion();
  else if (partialScenario) await checkPartialLoad();
  else if (workingSetScenario) await checkWorkingSet();
  else if (projectionScenario) await checkProjectionPending();
  else if (focusScenario) await checkDocumentFocus();
  else if (historyScenario) await checkChatHistory();
  else if (emptySettingsScenario) await checkEmptyWorkspaceSettings();
  else await checkPopulatedWorkspace();
} finally {
  initialNetwork.resolve();
  writeGate?.resolve();
  await act(async () => { root.unmount(); });
  await browser.happyDOM.abort();
  await rm(storageDirectory, { recursive: true, force: true });
}
