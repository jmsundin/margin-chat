import type { RunEvent, RunResult } from "./runner";
import { stripAnsi } from "./cellOutput";

/**
 * Jupyter on the person's own computer, through the desktop app (desktop/jupyterKernel.mjs):
 * their Python with its packages, their files, R or Julia kernels, and no time limit. Only the
 * desktop app has it; the browser runs Python with Pyodide instead.
 */

export interface DesktopKernelSpec { name: string; displayName: string; language: string }

interface Answer<T> { ok: boolean; value?: T; error?: { name: string; message: string } }

interface DesktopJupyterBridge {
  version: number;
  status(): Promise<Answer<{ available: boolean; path?: string; reason?: string }>>;
  kernels(): Promise<Answer<DesktopKernelSpec[]>>;
  execute(session: string, kernel: string, code: string, runId: string): Promise<Answer<{ ok: boolean; error?: string; count?: number | null }>>;
  interrupt(session: string): Promise<Answer<void>>;
  restart(session: string): Promise<Answer<void>>;
  shutdown(session: string): Promise<Answer<void>>;
  onEvent(listener: (payload: { runId: string; event: RunEvent }) => void): () => void;
}

function bridge(): DesktopJupyterBridge | null {
  const found = (window as { marginDesktop?: { jupyter?: DesktopJupyterBridge } }).marginDesktop?.jupyter;
  return found && found.version >= 1 ? found : null;
}

/** Whether this is the desktop app with notebook support (older copies of the app don't have it). */
export const hasDesktopJupyter = () => typeof window !== "undefined" && bridge() !== null;

let kernelList: Promise<{ kernels: DesktopKernelSpec[]; reason?: string }> | null = null;

/** The Jupyter kernels installed on this computer, or why there are none. Asked once per visit. */
export function desktopKernels(): Promise<{ kernels: DesktopKernelSpec[]; reason?: string }> {
  const desktop = bridge();
  if (!desktop) return Promise.resolve({ kernels: [] });
  kernelList ??= (async () => {
    const status = await desktop.status();
    if (!status.ok || !status.value?.available) return { kernels: [], reason: status.value?.reason ?? status.error?.message };
    const answer = await desktop.kernels();
    return answer.ok ? { kernels: answer.value ?? [] } : { kernels: [], reason: answer.error?.message };
  })().catch((error: unknown) => ({ kernels: [], reason: error instanceof Error ? error.message : String(error) }));
  kernelList.then((found) => { if (!found.kernels.length) kernelList = null; }, () => { kernelList = null; });
  return kernelList;
}

let runs = 0;

/** Runs one cell on the notebook's kernel. Stop interrupts the kernel, which keeps its variables. */
export async function runOnDesktopJupyter(session: string, kernel: string, code: string, { onEvent, signal }: { onEvent: (event: RunEvent) => void; signal?: AbortSignal }): Promise<RunResult & { count?: number | null }> {
  const desktop = bridge();
  const started = performance.now();
  if (!desktop) return { ok: false, error: "Jupyter runs only in the Margin Chat desktop app.", ms: 0 };
  const runId = `jupyter-${Date.now().toString(36)}-${++runs}`;
  const stop = desktop.onEvent((payload) => { if (payload.runId === runId) onEvent(payload.event); });
  let stopped = false;
  const onAbort = () => { stopped = true; void desktop.interrupt(session); };
  signal?.addEventListener("abort", onAbort, { once: true });
  onEvent({ type: "status", text: "Running on this computer's Jupyter…" });
  try {
    const answer = await desktop.execute(session, kernel, code, runId);
    const ms = performance.now() - started;
    if (!answer.ok) return { ok: false, error: answer.error?.message ?? "Jupyter couldn't run this cell.", ms };
    const result = answer.value!;
    if (stopped && !result.ok) return { ok: false, stopped: true, ms, count: result.count ?? null };
    return { ok: result.ok, error: result.error ? stripAnsi(result.error) : undefined, ms, count: result.count ?? null };
  } finally {
    signal?.removeEventListener("abort", onAbort);
    stop();
  }
}

export async function restartDesktopKernel(session: string) {
  await bridge()?.restart(session);
}

export async function shutdownDesktopKernel(session: string) {
  await bridge()?.shutdown(session);
}
