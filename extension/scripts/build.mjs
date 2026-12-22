import { mkdir, readFile, rm, copyFile, writeFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";
import { build as buildWorkspace } from "vite";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outdir = resolve(root, "dist");
const serverUrl = process.env.MARGIN_EXTENSION_SERVER_URL?.trim() ?? "";
await rm(outdir, { recursive: true, force: true });
await mkdir(resolve(outdir, "icons"), { recursive: true });
for (const entry of ["background", "popup", "options", "content", "overlay", "assistant", "tabs"]) {
  const result = await Bun.build({
    entrypoints: [resolve(root, `src/${entry}.ts`)],
    outdir,
    target: "browser",
    format: entry === "content" || entry === "overlay" ? "iife" : "esm",
    minify: true,
    define: { __MARGIN_EXTENSION_SERVER_URL__: JSON.stringify(serverUrl) },
  });
  if (!result.success) throw new Error(result.logs.join("\n"));
}
for (const file of ["popup.html", "options.html", "assistant.html", "tabs.html", "styles.css", "tabs.css"]) {
  await copyFile(resolve(root, "public", file), resolve(outdir, file));
}
const manifest = JSON.parse(
  await readFile(resolve(root, "manifest.json"), "utf8"),
);
manifest.version = JSON.parse(
  await readFile(resolve(root, "package.json"), "utf8"),
).version;
// Store builds append a build number (0.3.0 -> 0.3.0.57): every Chrome Web
// Store upload needs a higher version, and the package version stays the
// human-chosen one.
const storeVersion = process.env.MARGIN_EXTENSION_VERSION?.trim();
if (storeVersion) {
  if (!/^\d+(\.\d+){0,3}$/.test(storeVersion) || storeVersion.split(".").some((part) => Number(part) > 65535))
    throw new Error(`Invalid MARGIN_EXTENSION_VERSION: ${storeVersion}`);
  manifest.version_name = process.env.MARGIN_EXTENSION_VERSION_NAME?.trim() || manifest.version;
  manifest.version = storeVersion;
}
manifest.icons = {};
const svg = await readFile(
  resolve(root, "../client/public/favicon.svg"),
  "utf8",
);
for (const size of [16, 32, 48, 128]) {
  const path = `icons/icon-${size}.png`;
  await writeFile(
    resolve(outdir, path),
    new Resvg(svg, { fitTo: { mode: "width", value: size } }).render().asPng(),
  );
  manifest.icons[size] = path;
}
manifest.action.default_icon = manifest.icons;
await writeFile(
  resolve(outdir, "manifest.json"),
  JSON.stringify(manifest, null, 2) + "\n",
);
await buildWorkspace({ configFile: resolve(root, "vite.config.ts"), logLevel: "warn" });
console.log(`Extension ${manifest.version} built in extension/dist.`);
