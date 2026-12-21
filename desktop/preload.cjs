// Runs before the page in its sandbox (CommonJS: sandboxed preloads can't load modules). It
// exposes only the vault bridge; every request is checked and answered in the main process
// (vaultBridge.mjs), and nothing of Node or Electron reaches the page.
const { contextBridge, ipcRenderer } = require("electron");

const CHANNEL = "margin-vault";
const CHANGED_CHANNEL = "margin-vault-changed";
const SYNC_CHANNEL = "margin-vault-sync";
const call = (operation) => (...args) => ipcRenderer.invoke(CHANNEL, operation, args);
const JUPYTER_CHANNEL = "margin-jupyter";
const JUPYTER_EVENT_CHANNEL = "margin-jupyter-event";
const jupyter = (operation) => (...args) => ipcRenderer.invoke(JUPYTER_CHANNEL, operation, args);

contextBridge.exposeInMainWorld("marginDesktop", {
  /** Notebooks on the person's own Jupyter (desktop/jupyterKernel.mjs); code runs only after they allow it in the app's dialog. */
  jupyter: Object.freeze({
    version: 1,
    status: jupyter("status"),
    kernels: jupyter("kernels"),
    /** Runs `code` on notebook `session`'s kernel `kernel`; what it prints and shows arrives through onEvent with `runId`. */
    execute: (session, kernel, code, runId) => ipcRenderer.invoke(JUPYTER_CHANNEL, "execute", [session, kernel, code, runId]),
    interrupt: jupyter("interrupt"),
    restart: jupyter("restart"),
    shutdown: jupyter("shutdown"),
    /** Calls `listener({ runId, event })` for each output of a running cell; returns a function that stops. */
    onEvent(listener) {
      const forward = (_event, payload) => listener(payload);
      ipcRenderer.on(JUPYTER_EVENT_CHANNEL, forward);
      return () => ipcRenderer.removeListener(JUPYTER_EVENT_CHANNEL, forward);
    },
  }),
  vault: Object.freeze({
    version: 1,
    selection: call("selection"),
    choose: call("choose"),
    createVault: call("createVault"),
    connect: call("connect"),
    forget: call("forget"),
    list: call("list"),
    stat: call("stat"),
    read: call("read"),
    writeAtomic: call("writeAtomic"),
    move: call("move"),
    delete: call("delete"),
    availability: call("availability"),
    watch: call("watch"),
    unwatch: call("unwatch"),
    syncStatus: call("syncStatus"),
    syncStart: call("syncStart"),
    syncControl: call("syncControl"),
    reveal: call("reveal"),
    /** Calls `listener({ id, paths })` when a watched folder changes; returns a function that stops. */
    onChange(listener) {
      const forward = (_event, change) => listener(change);
      ipcRenderer.on(CHANGED_CHANNEL, forward);
      return () => ipcRenderer.removeListener(CHANGED_CHANNEL, forward);
    },
    /** Calls `listener(status)` whenever the app's own vault sync changes state; returns a function that stops. */
    onSyncStatus(listener) {
      const forward = (_event, status) => listener(status);
      ipcRenderer.on(SYNC_CHANNEL, forward);
      return () => ipcRenderer.removeListener(SYNC_CHANNEL, forward);
    },
  }),
});
