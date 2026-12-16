import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { Window } from "happy-dom";
import { cProgram, findRunnableFences, javaProgram, rustDiagnostics, rustProgram, previewDocument, previewPage, replaceFenceSource, runnableLanguage, sqlSetup, writeFenceSource } from "../client/src/lib/codeRunner/languages";
import { CLANG_WORKER, JAVASCRIPT_WORKER, RUST_WORKER, SQL_WORKER } from "../client/src/lib/codeRunner/workers";

// The Markdown renderer sanitizes with DOMPurify, which needs a window when it loads.
// Non-database test files share one process in CI, so keep window writable and put
// back whatever was there before: later files assign globalThis.window themselves.
const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
Object.defineProperty(globalThis, "window", { configurable: true, writable: true, value: new Window({ url: "http://fixture.test" }) });
afterAll(() => {
  if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow);
  else delete (globalThis as { window?: unknown }).window;
});
// When another test loaded DOMPurify first without a window, give its shared instance one.
const { default: DOMPurify } = await import("dompurify");
if (typeof DOMPurify.sanitize !== "function") Object.assign(DOMPurify, DOMPurify(globalThis.window as never));
const { liveBlockInfo } = await import("../client/src/lib/liveDocument");
const { renderObsidianMarkdownToHtml } = await import("../client/src/lib/markdown");

const require = createRequire(import.meta.url);

describe("runnable fences", () => {
  test("languages and their aliases run; others don't", () => {
    expect(runnableLanguage("py")).toBe("python");
    expect(runnableLanguage("ts {title}")).toBe("typescript");
    expect(runnableLanguage("JS")).toBe("javascript");
    expect(runnableLanguage("sqlite")).toBe("sql");
    expect(runnableLanguage("html")).toBe("html");
    expect(runnableLanguage("mermaid")).toBeNull();
    expect(runnableLanguage("bash")).toBeNull();
    expect(runnableLanguage("")).toBeNull();
  });

  test("finds runnable fences in order and skips the inside of other fences", () => {
    const markdown = [
      "Intro", "", "```sql", "SELECT 1;", "```", "",
      "````markdown", "```python", "print('not a cell')", "```", "````", "",
      "~~~js", "console.log(1)", "~~~", "", "```mermaid", "graph TD", "```",
    ].join("\n");
    const fences = findRunnableFences(markdown);
    expect(fences.map((fence) => [fence.language, fence.source])).toEqual([["sql", "SELECT 1;"], ["javascript", "console.log(1)"]]);
    expect(markdown.slice(fences[0].start, fences[0].end)).toBe("```sql\nSELECT 1;\n```");
  });

  test("an unclosed fence runs to the end", () => {
    const fences = findRunnableFences("```python\nprint(1)\nprint(2)");
    expect(fences[0].source).toBe("print(1)\nprint(2)");
  });

  test("an edit replaces only the code, keeping fence lines and the text around", () => {
    const markdown = "Before\n\n```python\nprint(1)\n```\nAfter";
    const [fence] = findRunnableFences(markdown);
    expect(replaceFenceSource(markdown, fence, "print(2)\nprint(3)")).toBe("Before\n\n```python\nprint(2)\nprint(3)\n```\nAfter");
    expect(replaceFenceSource(markdown, fence, "")).toBe("Before\n\n```python\n```\nAfter");
  });

  test("a save only writes over the code it last saw", () => {
    const markdown = "```sql\nSELECT 1;\n```\n\n```sql\nSELECT 2;\n```";
    expect(writeFenceSource(markdown, 0, 1, "SELECT 2;", "SELECT 3;")).toBe("```sql\nSELECT 1;\n```\n\n```sql\nSELECT 3;\n```");
    // The block changed elsewhere: nothing is overwritten.
    expect(writeFenceSource(markdown, 0, 1, "SELECT 9;", "SELECT 3;")).toBeNull();
    // A fence added above shifted the index: the one with the code it saw is still found.
    expect(writeFenceSource(`\`\`\`sql\nSELECT 0;\n\`\`\`\n\n${markdown}`, 0, 1, "SELECT 2;", "SELECT 3;")).toContain("SELECT 3;");
    // An Enter at the end of the code isn't stored, so the next save still finds its fence.
    const typed = writeFenceSource(markdown, 0, 1, "SELECT 2;", "SELECT 3;\n")!;
    expect(writeFenceSource(typed, 0, 1, "SELECT 3;\n", "SELECT 3;\n ")).toContain("SELECT 3;\n \n```");
    // Counting starts at the part of the block the cell sits in.
    const later = markdown.indexOf("```sql\nSELECT 2;");
    expect(writeFenceSource(markdown, later, 0, "SELECT 2;", "SELECT 4;")).toBe("```sql\nSELECT 1;\n```\n\n```sql\nSELECT 4;\n```");
  });
});

describe("cells that use the cells around them", () => {
  const cells = [
    { language: "sql", source: "CREATE TABLE t (x);" },
    { language: "html", source: "<p>One</p>" },
    { language: "css", source: "p { color: red }" },
    { language: "python", source: "print(1)" },
    { language: "css", source: "p { font-weight: bold }" },
    { language: "html", source: "<p>Two</p>" },
    { language: "sql", source: "SELECT * FROM t;" },
  ] as const;

  test("SQL runs after the SQL cells above it", () => {
    expect(sqlSetup(cells, 6)).toEqual(["CREATE TABLE t (x);"]);
    expect(sqlSetup(cells, 0)).toEqual([]);
  });

  test("an HTML cell takes the CSS cells under it, up to the next HTML cell", () => {
    expect(previewPage(cells, 1)).toEqual({ html: "<p>One</p>", css: ["p { color: red }", "p { font-weight: bold }"], htmlIndex: 1 });
    expect(previewPage(cells, 5)).toEqual({ html: "<p>Two</p>", css: [], htmlIndex: 5 });
  });

  test("a CSS cell styles the HTML above it, or a sample page", () => {
    expect(previewPage(cells, 2).htmlIndex).toBe(1);
    const alone = previewPage([{ language: "css", source: "h1 { color: blue }" }], 0);
    expect(alone.htmlIndex).toBeNull();
    expect(alone.css).toEqual(["h1 { color: blue }"]);
    expect(alone.html).toContain("<h1>");
  });

  test("the preview page holds the HTML and its styles", () => {
    const page = previewDocument("<p>Hi</p>", ["p { color: red }"], false);
    expect(page).toContain("<p>Hi</p>");
    expect(page).toContain("p { color: red }");
    const full = previewDocument("<html><head><title>T</title></head><body>x</body></html>", ["b{}"], true);
    expect(full.indexOf("b{}")).toBeLessThan(full.indexOf("</head>"));
    expect(previewDocument("", ["</style><script>"], false)).not.toContain("</style><script>");
  });

  test("C, C++ and Rust fences run under their usual names", () => {
    expect(["c", "C", "cpp", "c++", "cc", "cxx", "rust", "rs"].map(runnableLanguage)).toEqual(["c", "c", "cpp", "cpp", "cpp", "cpp", "rust", "rust"]);
    expect(runnableLanguage("h")).toBeNull();
  });

  test("C and C++ statements get a main function; programs with main are left alone", () => {
    const wrapped = cProgram('#include <ctype.h>\nprintf("%d\\n", toupper(97));', "c");
    expect(wrapped).toContain("#include <stdio.h>");
    expect(wrapped).toContain("#include <ctype.h>");
    expect(wrapped).toContain('int main(void) {\n    printf("%d\\n", toupper(97));\n    return 0;\n}');
    const cpp = cProgram("using namespace std;\ncout << 1 + 2 << endl;", "cpp");
    expect(cpp).toContain("#include <iostream>");
    expect(cpp.indexOf("using namespace std;")).toBeLessThan(cpp.indexOf("int main() {"));
    const full = "#include <stdio.h>\nint main(void) { return 0; }";
    expect(cProgram(full, "c")).toBe(full);
    expect(["c89", "C89", "c90", "ansi-c"].map(runnableLanguage)).toEqual(["c89", "c89", "c89", "c89"]);
    const kr = '#include <stdio.h>\nmain() { printf("hello, world\\n"); }';
    expect(cProgram(kr, "c89")).toBe(kr);
    expect(cProgram('printf("%d\\n", 1);', "c89")).not.toContain("stdbool");
  });

  test("Rust statements get fn main; `use` lines stay on top", () => {
    const wrapped = rustProgram("use std::collections::HashMap;\nlet mut m = HashMap::new();\nm.insert(1, 2);\nprintln!(\"{:?}\", m);");
    expect(wrapped.startsWith("use std::collections::HashMap;\n\nfn main() {\n    let mut m")).toBe(true);
    const full = "fn main() {\n    println!(\"hi\");\n}";
    expect(rustProgram(full)).toBe(full);
  });

  test("the Rust Playground's Cargo lines are dropped, compiler messages kept", () => {
    const stderr = "   Compiling playground v0.0.1 (/playground)\nerror[E0425]: cannot find value `x` in this scope\n --> src/main.rs:2:20\n\nerror: could not compile `playground` (bin \"playground\") due to 1 previous error\n";
    expect(rustDiagnostics(stderr)).toBe("error[E0425]: cannot find value `x` in this scope\n --> src/main.rs:2:20");
    expect(rustDiagnostics("    Finished `dev` profile [unoptimized + debuginfo] target(s) in 0.50s\n     Running `target/debug/playground`\n")).toBe("");
  });

  test("Java statements get a main method; full classes are left alone", () => {
    const wrapped = javaProgram("import java.time.*;\nSystem.out.println(1 + 2);");
    expect(wrapped).toContain("public class Main");
    expect(wrapped).toContain("import java.time.*;");
    expect(wrapped).toContain("        System.out.println(1 + 2);");
    const full = "public class Hello { public static void main(String[] a) {} }";
    expect(javaProgram(full)).toBe(full);
  });
});

describe("documents show runnable code as cells", () => {
  test("a code block in a document renders as a cell; other code stays text", () => {
    expect(liveBlockInfo("```python\nprint(1)\n```").kind).toBe("rendered");
    expect(liveBlockInfo("```bash\nls\n```").kind).toBe("text");
    const mixed = "Some words.\n\n```sql\nSELECT 1;\n```\n\nMore words.";
    const info = liveBlockInfo(mixed);
    expect(info.parts.map((part) => mixed.slice(part.from, part.to))).toEqual(["```sql\nSELECT 1;\n```"]);
  });

  test("rendered Markdown marks runnable blocks", () => {
    expect(renderObsidianMarkdownToHtml("```java\nint x = 1;\n```")).toContain('data-runnable="java"');
    expect(renderObsidianMarkdownToHtml("```html\n<p>x</p>\n```")).toContain('data-runnable="html"');
    expect(renderObsidianMarkdownToHtml("```bash\nls\n```")).not.toContain("data-runnable");
  });
});

/** Runs a worker script in this process, with `self` standing in for the worker's global. */
function startWorker(source: string) {
  const messages: Array<Record<string, unknown>> = [];
  const waiters: Array<() => void> = [];
  const self = new Proxy({ postMessage: (message: Record<string, unknown>) => { messages.push(message); waiters.splice(0).forEach((wake) => wake()); } } as Record<string, unknown>, {
    get: (target, key) => key in target ? target[key as string] : (globalThis as Record<string | symbol, unknown>)[key],
    set: (target, key, value) => { target[key as string] = value; return true; },
  });
  new Function("self", "importScripts", source)(self, () => { throw new Error("no importScripts"); });
  const send = (data: unknown) => (self.onmessage as (event: { data: unknown }) => unknown)({ data });
  const until = async (test: (message: Record<string, unknown>) => boolean) => {
    for (;;) {
      const found = messages.find(test);
      if (found) return found;
      await new Promise<void>((wake) => waiters.push(wake));
    }
  };
  return { messages, send, until };
}

describe("runners", () => {
  test("JavaScript prints what console.log gets, and reports errors", async () => {
    const worker = startWorker(JAVASCRIPT_WORKER);
    await worker.until((message) => message.type === "loaded");
    await worker.send({ type: "run", id: "a", code: "console.log('sum', 1 + 2, [1, {b: 'c'}], new Map([[1, 2]]));\nconst x = await Promise.resolve(5); console.error(x);" });
    expect((await worker.until((message) => message.id === "a" && message.type === "done")).ok).toBe(true);
    expect(worker.messages.filter((message) => message.id === "a" && message.type === "out").map((message) => [message.stream, message.text]))
      .toEqual([["stdout", "sum 3 [ 1, { b: \"c\" } ] Map(1) { 1 => 2 }"], ["stderr", "5"]]);
    await worker.send({ type: "run", id: "b", code: "null.x" });
    const failed = await worker.until((message) => message.id === "b" && message.type === "done");
    expect(failed.ok).toBe(false);
    expect(String(failed.error)).toContain("TypeError");
  });

  test("TypeScript is checked for syntax, then runs", async () => {
    const worker = startWorker(JAVASCRIPT_WORKER);
    await worker.until((message) => message.type === "loaded");
    await worker.send({ type: "load-typescript", source: readFileSync(require.resolve("typescript/lib/typescript.js"), "utf8") });
    await worker.until((message) => message.type === "typescript-ready");
    await worker.send({ type: "run", id: "t", typescript: true, code: "interface P { n: number }\nconst p: P = { n: 2 };\nconsole.log(p.n * 21);" });
    expect((await worker.until((message) => message.id === "t" && message.type === "done")).ok).toBe(true);
    expect(worker.messages.find((message) => message.id === "t" && message.type === "out")?.text).toBe("42");
    await worker.send({ type: "run", id: "u", typescript: true, code: "const x: = 1;" });
    const bad = await worker.until((message) => message.id === "u" && message.type === "done");
    expect(bad.ok).toBe(false);
    expect(String(bad.error)).toContain("Line 1");
  }, 30000);

  test("SQL runs after its setup and returns tables", async () => {
    const worker = startWorker(SQL_WORKER);
    await worker.until((message) => message.type === "loaded");
    // sql.js sees Node here (in the browser it's a worker) and wants `require`.
    const dist = require.resolve("sql.js/dist/sql-wasm.js").replace(/sql-wasm\.js$/, "");
    Object.assign(globalThis, { require, __dirname: dist });
    await worker.send({ type: "init", glue: readFileSync(`${dist}sql-wasm.js`, "utf8"), wasm: new Uint8Array(readFileSync(`${dist}sql-wasm.wasm`)).buffer });
    const started = await worker.until((message) => message.type === "ready" || message.type === "failed");
    expect(started.error).toBeUndefined();
    await worker.send({ type: "run", id: "q", setup: ["CREATE TABLE t (name TEXT, n INT); INSERT INTO t VALUES ('a', 1), ('b', NULL);", "THIS IS NOT SQL"], code: "SELECT name, n FROM t ORDER BY name;" });
    expect((await worker.until((message) => message.id === "q" && message.type === "done")).ok).toBe(true);
    const table = worker.messages.find((message) => message.id === "q" && message.type === "table");
    expect(table?.columns).toEqual(["name", "n"]);
    expect(table?.rows).toEqual([["a", 1], ["b", null]]);
    await worker.send({ type: "run", id: "e", setup: [], code: "SELECT * FROM missing;" });
    const failed = await worker.until((message) => message.id === "e" && message.type === "done");
    expect(failed.ok).toBe(false);
    expect(String(failed.error)).toContain("no such table");
  }, 30000);

  test("C and C++: compiler messages come back, and the program runs with what it prints and its exit code", async () => {
    // A stand-in for Clang: it "compiles" any code to a small WASI program built from
    // printf("hello %d\n", 6 * 7); fprintf(stderr, "warn\n"); return 3;
    // and fails code that says BROKEN, as a compile error would.
    const seenArgs: string[][] = [];
    Object.assign(globalThis, { __fakeClang: {
      runClang: (args: string[], files: Record<string, string>, options: { stderr?: (bytes: Uint8Array | null) => void }) => {
        if (args[0] === "clang" && args[1] === "--version") return {};
        const code = Object.values(files)[0];
        seenArgs.push(args);
        if (code.includes("main()") && args.includes("-std=c17")) { options.stderr?.(new TextEncoder().encode("main.c:1:1: error: type specifier missing, defaults to 'int'; ISO C99 and later do not support implicit int [-Wimplicit-int]\n")); throw new Error("Exited with status 1"); }
        if (code.includes("BROKEN")) { options.stderr?.(new TextEncoder().encode("main.c:1:1: error: unknown type name 'BROKEN'\n")); throw new Error("Exited with status 1"); }
        if (code.includes("throw")) { options.stderr?.(new TextEncoder().encode("main.cpp:1:1: error: cannot use 'throw' with exceptions disabled\n")); throw new Error("Exited with status 1"); }
        return { "main.wasm": new Uint8Array(readFileSync(new URL("./fixtures/hello-wasi.wasm", import.meta.url))) };
      },
    } });
    const worker = startWorker(CLANG_WORKER);
    await worker.until((message) => message.type === "loaded");
    const fake = join(mkdtempSync(join(tmpdir(), "fake-clang-")), "bundle.mjs");
    writeFileSync(fake, "export const runClang = (...a) => globalThis.__fakeClang.runClang(...a);\n");
    await worker.send({ type: "init", url: pathToFileURL(fake).href });
    const started = await worker.until((message) => message.type === "ready" || message.type === "failed");
    expect(started.error).toBeUndefined();
    await worker.send({ type: "run", id: "c", language: "c", code: "int main(void) { return 3; }" });
    const done = await worker.until((message) => message.id === "c" && message.type === "done");
    expect(worker.messages.filter((message) => message.id === "c" && message.type === "out").map((message) => [message.stream, message.text]))
      .toEqual([["stdout", "hello 42"], ["stderr", "warn"]]);
    expect(done.ok).toBe(false);
    expect(done.error).toBe("Exited with code 3.");
    await worker.send({ type: "run", id: "bad", language: "c", code: "BROKEN" });
    const bad = await worker.until((message) => message.id === "bad" && message.type === "done");
    expect(bad.ok).toBe(false);
    expect(String(bad.error)).toContain("unknown type name 'BROKEN'");
    await worker.send({ type: "run", id: "ex", language: "cpp", code: "throw 1;" });
    const exception = await worker.until((message) => message.id === "ex" && message.type === "done");
    expect(String(exception.error)).toContain("exceptions (try, throw) can't run");
    // K&R's `main()` fails as C17 with a hint to use c89, and builds as C89.
    await worker.send({ type: "run", id: "kr17", language: "c", code: "main() { }" });
    const kr17 = await worker.until((message) => message.id === "kr17" && message.type === "done");
    expect(String(kr17.error)).toContain("```c89");
    await worker.send({ type: "run", id: "kr89", language: "c89", code: "main() { }" });
    await worker.until((message) => message.id === "kr89" && message.type === "done");
    const c89Args = seenArgs[seenArgs.length - 1];
    expect(c89Args).toContain("-std=gnu89");
    expect(c89Args).toContain("main.c");
    expect(c89Args).toContain("-Wno-implicit-int");
  });

  test("Rust sends the code to the Rust Playground and passes its answer on", async () => {
    const realFetch = globalThis.fetch;
    const sent: Array<{ url: string; body: Record<string, unknown> }> = [];
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      sent.push({ url, body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify({ success: true, stdout: "3\n", stderr: "   Compiling playground\n" }), { headers: { "Content-Type": "application/json" } });
    }) as typeof fetch;
    try {
      const worker = startWorker(RUST_WORKER);
      await worker.until((message) => message.type === "loaded");
      await worker.send({ type: "run", id: "r", code: "fn main() { println!(\"{}\", 1 + 2); }" });
      const result = await worker.until((message) => message.id === "r");
      expect(result).toMatchObject({ type: "result", success: true, stdout: "3\n" });
      expect(sent[0].url).toBe("https://play.rust-lang.org/execute");
      expect(sent[0].body).toMatchObject({ channel: "stable", edition: "2024", crateType: "bin", code: "fn main() { println!(\"{}\", 1 + 2); }" });
      globalThis.fetch = (async () => { throw new TypeError("offline"); }) as unknown as typeof fetch;
      await worker.send({ type: "run", id: "o", code: "fn main() {}" });
      const offline = await worker.until((message) => message.id === "o");
      expect(offline).toMatchObject({ type: "done", ok: false });
      expect(String(offline.error)).toContain("internet");
    } finally { globalThis.fetch = realFetch; }
  });
});
