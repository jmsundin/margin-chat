/**
 * The code of the workers that run a code cell. Each is written as a function
 * with no outside references, turned into a script with toString(), and
 * started inside the sandboxed runner frame (runner.ts), so code from a
 * document never runs with the app's origin, cookies or page.
 *
 * Messages a worker sends: {type: "loaded"} when its script runs, then {type: "ready"}
 * after the "init" message gave it its runtime (or {type: "failed", error});
 * then for each run {id, type: "out", stream, text}, {id, type: "table", columns, rows, note},
 * and finally {id, type: "done", ok, error?}.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
declare const self: any;
declare function importScripts(...urls: string[]): void;

/** JavaScript and TypeScript. TypeScript is turned into JavaScript here, with the compiler sent in once. */
function javascriptWorker() {
  let ts: any = null;
  const show = (value: unknown, depth = 0, seen = new Set<unknown>()): string => {
    if (typeof value === "string") return depth ? JSON.stringify(value) : value;
    if (typeof value === "function") return `[Function ${(value as { name?: string }).name || "anonymous"}]`;
    if (typeof value === "bigint") return `${value}n`;
    if (typeof value === "symbol") return value.toString();
    if (value === null || typeof value !== "object") return String(value);
    if (seen.has(value)) return "[Circular]";
    if (value instanceof Error) return `${value.name}: ${value.message}`;
    if (value instanceof Date) return value.toISOString();
    if (value instanceof RegExp) return String(value);
    if (depth > 3) return Array.isArray(value) ? "[Array]" : "[Object]";
    seen.add(value);
    try {
      if (Array.isArray(value)) return `[ ${value.map((item) => show(item, depth + 1, seen)).join(", ")} ]`;
      if (value instanceof Map) return `Map(${value.size}) { ${[...value].map(([key, item]) => `${show(key, depth + 1, seen)} => ${show(item, depth + 1, seen)}`).join(", ")} }`;
      if (value instanceof Set) return `Set(${value.size}) { ${[...value].map((item) => show(item, depth + 1, seen)).join(", ")} }`;
      const entries = Object.entries(value as Record<string, unknown>).map(([key, item]) => `${/^[A-Za-z_$][\w$]*$/.test(key) ? key : JSON.stringify(key)}: ${show(item, depth + 1, seen)}`);
      const name = (value as { constructor?: { name?: string } }).constructor?.name;
      return `${name && name !== "Object" ? `${name} ` : ""}{ ${entries.join(", ")} }`.replace("{  }", "{}");
    } finally { seen.delete(value); }
  };
  self.onmessage = async (event: MessageEvent) => {
    const message = event.data;
    if (message.type === "load-typescript") {
      try {
        (0, eval)(message.source);
        ts = self.ts;
        self.postMessage({ type: "typescript-ready" });
      } catch (error) { self.postMessage({ type: "typescript-failed", error: String(error) }); }
      return;
    }
    if (message.type !== "run") return;
    const { id } = message;
    const out = (stream: string, parts: unknown[]) => self.postMessage({ id, type: "out", stream, text: parts.map((part) => show(part)).join(" ") });
    let code: string = message.code;
    if (message.typescript) {
      if (!ts) { self.postMessage({ id, type: "done", ok: false, error: "The TypeScript compiler did not load." }); return; }
      const result = ts.transpileModule(code, { reportDiagnostics: true, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, strict: true } });
      const problems = (result.diagnostics ?? []).map((diagnostic: any) => {
        const text = ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n");
        if (!diagnostic.file || diagnostic.start === undefined) return text;
        const { line, character } = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start);
        return `Line ${line + 1}, column ${character + 1}: ${text}`;
      });
      if (problems.length) { self.postMessage({ id, type: "done", ok: false, error: problems.join("\n") }); return; }
      code = result.outputText.replace(/^export \{\};?\s*$/m, "");
    }
    const console = {
      log: (...parts: unknown[]) => out("stdout", parts), info: (...parts: unknown[]) => out("stdout", parts), debug: (...parts: unknown[]) => out("stdout", parts),
      warn: (...parts: unknown[]) => out("stderr", parts), error: (...parts: unknown[]) => out("stderr", parts),
      table: (data: unknown) => out("stdout", [data]),
    };
    try {
      // An async function, so top-level `await` works. `console` is this run's console.
      const AsyncFunction = Object.getPrototypeOf(async () => undefined).constructor;
      await new AsyncFunction("console", `"use strict";\n${code}`)(console);
      // Let promises the code started without awaiting print before the run ends.
      await new Promise((resolve) => setTimeout(resolve, 0));
      self.postMessage({ id, type: "done", ok: true });
    } catch (error) {
      const failure = error as { name?: string; message?: string };
      self.postMessage({ id, type: "done", ok: false, error: failure && failure.message !== undefined ? `${failure.name ?? "Error"}: ${failure.message}` : String(error) });
    }
  };
  self.postMessage({ type: "loaded" });
}

/** SQLite through sql.js. Every run starts from an empty database, then the cells above it, then the query. */
function sqlWorker() {
  let SQL: any = null;
  const ROW_LIMIT = 500;
  self.onmessage = async (event: MessageEvent) => {
    const message = event.data;
    if (message.type === "init") {
      try {
        (0, eval)(message.glue);
        SQL = await self.initSqlJs({ wasmBinary: message.wasm });
        self.postMessage({ type: "ready" });
      } catch (error) { self.postMessage({ type: "failed", error: String(error) }); }
      return;
    }
    if (message.type !== "run" || !SQL) return;
    const { id } = message;
    const db = new SQL.Database();
    try {
      for (const setup of message.setup as string[]) {
        try { db.exec(setup); } catch { /* A cell above that fails is that cell's problem, not this one's. */ }
      }
      const results = db.exec(message.code);
      if (!results.length) self.postMessage({ id, type: "out", stream: "stdout", text: `Done. ${db.getRowsModified()} row${db.getRowsModified() === 1 ? "" : "s"} changed.` });
      for (const result of results) {
        const rows = result.values.slice(0, ROW_LIMIT);
        self.postMessage({ id, type: "table", columns: result.columns, rows, note: result.values.length > ROW_LIMIT ? `Showing ${ROW_LIMIT} of ${result.values.length} rows.` : `${result.values.length} row${result.values.length === 1 ? "" : "s"}` });
      }
      self.postMessage({ id, type: "done", ok: true });
    } catch (error) {
      self.postMessage({ id, type: "done", ok: false, error: String((error as Error)?.message ?? error) });
    } finally { db.close(); }
  };
  self.postMessage({ type: "loaded" });
}

/** Python through Pyodide, loaded from its CDN the first time a Python cell runs. */
function pythonWorker() {
  let pyodide: any = null;
  let current: string | null = null;
  self.onmessage = async (event: MessageEvent) => {
    const message = event.data;
    if (message.type === "init") {
      try {
        importScripts(`${message.indexURL}pyodide.js`);
        pyodide = await self.loadPyodide({ indexURL: message.indexURL });
        const write = (stream: string) => ({ batched: (text: string) => { if (current) self.postMessage({ id: current, type: "out", stream, text }); } });
        pyodide.setStdout(write("stdout"));
        pyodide.setStderr(write("stderr"));
        pyodide.setStdin({ stdin: () => { throw new Error("input() is not available in code blocks."); } });
        self.postMessage({ type: "ready" });
      } catch (error) { self.postMessage({ type: "failed", error: String((error as Error)?.message ?? error) }); }
      return;
    }
    if (message.type !== "run" || !pyodide) return;
    const { id } = message;
    current = id;
    const globals = pyodide.toPy({ __name__: "__main__" });
    try {
      // Packages the code imports (numpy, pandas…) load on first use.
      await pyodide.loadPackagesFromImports(message.code, { messageCallback: () => undefined, errorCallback: () => undefined }).catch(() => undefined);
      await pyodide.runPythonAsync(message.code, { globals });
      self.postMessage({ id, type: "done", ok: true });
    } catch (error) {
      const text = String((error as Error)?.message ?? error);
      // Keep the traceback from the cell's own code: drop Pyodide's internal frames.
      const lines = text.split("\n");
      const start = lines.findIndex((line) => line.includes('File "<exec>"'));
      self.postMessage({ id, type: "done", ok: false, error: start > 0 ? ["Traceback (most recent call last):", ...lines.slice(start)].join("\n") : text });
    } finally {
      globals.destroy();
      current = null;
    }
  };
  self.postMessage({ type: "loaded" });
}

/**
 * C and C++ through Clang built for WebAssembly (YoWASP), loaded from its CDN
 * the first time a C or C++ cell runs. A cell is compiled to a WebAssembly
 * program, which then runs here with a small WASI layer: what it prints comes
 * back as output, and it reads no input and no files.
 */
function clangWorker() {
  let clang: any = null;
  /** Most text a run keeps per stream, so a loop that prints forever can't fill memory. */
  const OUTPUT_LIMIT = 200_000;
  const decoder = new TextDecoder();
  const text = (bytes: Uint8Array | null) => bytes ? decoder.decode(bytes, { stream: true }) : "";

  class ProgramExit { constructor(readonly code: number) {} }

  /** Runs a compiled WASI program; returns its exit code, stdout and stderr. */
  function runProgram(wasm: Uint8Array) {
    const output = { 1: "", 2: "" } as Record<number, string>;
    let cut = false;
    let memory: WebAssembly.Memory;
    const view = () => new DataView(memory.buffer);
    const bytes = () => new Uint8Array(memory.buffer);
    const ESUCCESS = 0, EBADF = 8, ENOSYS = 52;
    const wasi: Record<string, (...args: any[]) => number> = {
      args_sizes_get: (count, size) => { view().setUint32(count, 1, true); view().setUint32(size, 5, true); return ESUCCESS; },
      args_get: (argv, buffer) => { view().setUint32(argv, buffer, true); bytes().set([109, 97, 105, 110, 0], buffer); return ESUCCESS; },
      environ_sizes_get: (count, size) => { view().setUint32(count, 0, true); view().setUint32(size, 0, true); return ESUCCESS; },
      environ_get: () => ESUCCESS,
      clock_res_get: (_id, result) => { view().setBigUint64(result, 1000n, true); return ESUCCESS; },
      clock_time_get: (id, _precision, result) => {
        const ns = id === 0 ? BigInt(Date.now()) * 1_000_000n : BigInt(Math.round(performance.now() * 1_000_000));
        view().setBigUint64(result, ns, true);
        return ESUCCESS;
      },
      random_get: (pointer, length) => { crypto.getRandomValues(bytes().subarray(pointer, pointer + length)); return ESUCCESS; },
      fd_write: (fd, iovs, count, written) => {
        if (fd !== 1 && fd !== 2) return EBADF;
        let total = 0;
        for (let at = 0; at < count; at += 1) {
          const pointer = view().getUint32(iovs + at * 8, true);
          const length = view().getUint32(iovs + at * 8 + 4, true);
          total += length;
          if (output[fd].length < OUTPUT_LIMIT) output[fd] += decoder.decode(bytes().subarray(pointer, pointer + length));
          else cut = true;
        }
        view().setUint32(written, total, true);
        return ESUCCESS;
      },
      fd_read: (fd, _iovs, _count, read) => { if (fd !== 0) return EBADF; view().setUint32(read, 0, true); return ESUCCESS; },
      fd_fdstat_get: (fd, stat) => {
        if (fd > 2) return EBADF;
        const target = bytes();
        target.fill(0, stat, stat + 24);
        target[stat] = 2; // A character device, as a terminal is.
        return ESUCCESS;
      },
      fd_fdstat_set_flags: () => ESUCCESS,
      fd_prestat_get: () => EBADF,
      fd_prestat_dir_name: () => EBADF,
      fd_close: () => ESUCCESS,
      fd_seek: () => 70, // ESPIPE: the standard streams have no position.
      fd_sync: () => ESUCCESS,
      sched_yield: () => ESUCCESS,
      poll_oneoff: () => ENOSYS,
      proc_raise: () => ENOSYS,
      proc_exit: (code) => { throw new ProgramExit(code); },
    };
    const imports = { wasi_snapshot_preview1: new Proxy(wasi, { get: (target, name) => target[name as string] ?? (() => ENOSYS) }) };
    const module = new WebAssembly.Module(wasm);
    const instance = new WebAssembly.Instance(module, imports as WebAssembly.Imports);
    memory = instance.exports.memory as WebAssembly.Memory;
    let code = 0;
    let crash: string | null = null;
    try { (instance.exports._start as () => void)(); } catch (error) {
      if (error instanceof ProgramExit) code = error.code;
      else crash = error instanceof WebAssembly.RuntimeError ? `The program crashed: ${error.message}.` : String((error as Error)?.message ?? error);
    }
    const note = cut ? "\n… (output cut short)" : "";
    return { code, crash, stdout: output[1] + note, stderr: output[2] };
  }

  self.onmessage = async (event: MessageEvent) => {
    const message = event.data;
    if (message.type === "init") {
      try {
        // Imported from the CDN (it allows any origin, so the frame's lack of one is fine). Written
        // through Function so the app's bundler leaves this import as it is in the worker's text.
        clang = await new Function("url", "return import(url)")(message.url);
        let last = -1;
        const fetchProgress = ({ totalLength, doneLength }: { totalLength: number; doneLength: number }) => {
          const percent = totalLength ? Math.floor((doneLength / totalLength) * 100 / 5) * 5 : 0;
          if (percent !== last) { last = percent; self.postMessage({ type: "progress", percent }); }
        };
        // Compiles nothing: it downloads and starts Clang so the first run is quick.
        await clang.runClang(["clang", "--version"], {}, { stdout: () => undefined, stderr: () => undefined, fetchProgress });
        self.postMessage({ type: "ready" });
      } catch (error) { self.postMessage({ type: "failed", error: String((error as Error)?.message ?? error) }); }
      return;
    }
    if (message.type !== "run" || !clang) return;
    const { id, language, code } = message as { id: string; language: "c" | "c89" | "cpp"; code: string };
    const source = language === "cpp" ? "main.cpp" : "main.c";
    // C89 (fence ```c89) runs K&R-era code as printed: `main()` with no type,
    // old-style parameter lists and undeclared functions build, with
    // warnings only where they point at a likely mistake.
    const args = language === "c"
      ? ["clang", "-std=c17", "-O1", "-Wall", source, "-o", "main.wasm"]
      : language === "c89"
      ? ["clang", "-std=gnu89", "-O1", "-Wall", "-Wno-implicit-int", "-Wno-deprecated-non-prototype", "-Wno-strict-prototypes", source, "-o", "main.wasm"]
      : ["clang++", "-std=c++23", "-O1", "-Wall", "-fno-exceptions", source, "-o", "main.wasm"];
    let diagnostics = "";
    const collect = (bytes: Uint8Array | null) => { diagnostics += text(bytes); };
    let wasm: Uint8Array;
    try {
      const files = await clang.runClang(args, { [source]: code }, { stdout: collect, stderr: collect });
      wasm = files["main.wasm"];
    } catch (error) {
      let reason = diagnostics.trim() || String((error as Error)?.message ?? error);
      if (/exceptions disabled/u.test(reason)) reason += "\n\nC++ exceptions (try, throw) can't run in documents yet.";
      if (language === "c" && /ISO C99 and later do not support implicit|implicit declaration of function/u.test(reason)) reason += "\n\nOld-style C (like K&R's examples)? Change this block's ```c to ```c89 to run it as C89.";
      self.postMessage({ id, type: "done", ok: false, error: reason.replace(/wasm-ld: error: \S+\.o: /gu, "linker: ") });
      return;
    }
    if (diagnostics.trim()) self.postMessage({ id, type: "out", stream: "stderr", text: diagnostics.trim() });
    try {
      const run = runProgram(wasm);
      if (run.stdout) self.postMessage({ id, type: "out", stream: "stdout", text: run.stdout.replace(/\n$/u, "") });
      if (run.stderr) self.postMessage({ id, type: "out", stream: "stderr", text: run.stderr.replace(/\n$/u, "") });
      if (run.crash) self.postMessage({ id, type: "done", ok: false, error: run.crash });
      else self.postMessage({ id, type: "done", ok: run.code === 0, error: run.code === 0 ? undefined : `Exited with code ${run.code}.` });
    } catch (error) {
      self.postMessage({ id, type: "done", ok: false, error: String((error as Error)?.message ?? error) });
    }
  };
  self.postMessage({ type: "loaded" });
}

/**
 * Rust through the Rust Playground (play.rust-lang.org), run by the Rust
 * project: no Rust compiler runs in a browser yet, so the cell's code is sent
 * there to build and run, and its output comes back.
 */
function rustWorker() {
  const PLAYGROUND = "https://play.rust-lang.org/execute";
  self.onmessage = async (event: MessageEvent) => {
    const message = event.data;
    if (message.type !== "run") return;
    const { id } = message;
    try {
      const response = await fetch(PLAYGROUND, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel: "stable", mode: "debug", edition: "2024", crateType: "bin", tests: false, backtrace: false, code: message.code }),
      });
      if (!response.ok) {
        self.postMessage({ id, type: "done", ok: false, error: response.status === 429 ? "The Rust Playground is busy. Try again in a minute." : `The Rust Playground answered ${response.status}. Try again in a minute.` });
        return;
      }
      const result = await response.json() as { success?: boolean; stdout?: string; stderr?: string; exitDetail?: string; error?: string };
      self.postMessage({ id, type: "result", ...result });
    } catch {
      self.postMessage({ id, type: "done", ok: false, error: "Couldn't reach the Rust Playground (play.rust-lang.org). Rust cells need an internet connection." });
    }
  };
  self.postMessage({ type: "loaded" });
}

/**
 * Runs before the Java compiler's own worker script: it answers that script's
 * requests for its compiler files from bytes the app sent in, since the
 * sandboxed frame cannot fetch them from the app.
 */
function javaFileShim() {
  const files = new Map<string, ArrayBuffer>();
  const realFetch = self.fetch.bind(self);
  self.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith("https://code-runner.invalid/")) {
      const name = url.slice(url.lastIndexOf("/") + 1);
      const bytes = files.get(name);
      if (!bytes) return Promise.resolve(new Response(null, { status: 404 }));
      return Promise.resolve(new Response(bytes.slice(0), { headers: { "Content-Type": name.endsWith(".wasm") ? "application/wasm" : "application/octet-stream" } }));
    }
    return realFetch(input, init);
  };
  self.addEventListener("message", (event: MessageEvent) => {
    if (event.data?.type !== "java-files") return;
    for (const [name, bytes] of Object.entries(event.data.files as Record<string, ArrayBuffer>)) files.set(name, bytes);
    event.stopImmediatePropagation();
  });
}

const script = (fn: () => void) => `(${fn.toString()})();\n`;

export const JAVASCRIPT_WORKER = script(javascriptWorker);
export const SQL_WORKER = script(sqlWorker);
export const PYTHON_WORKER = script(pythonWorker);
export const CLANG_WORKER = script(clangWorker);
export const RUST_WORKER = script(rustWorker);
export const JAVA_FILE_SHIM = script(javaFileShim);
