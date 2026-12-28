import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { canRecoverFromStaleBuild, isStaleBuildError } from "../client/src/lib/staleBuildRecovery";

test("files missing after a deploy are recognised in Safari, Chrome and Firefox wording", () => {
  expect(isStaleBuildError(new Error("Unable to preload CSS for /assets/WorkspaceApp-Byxl8Ype.css"))).toBe(true);
  expect(isStaleBuildError(new TypeError("Importing a module script failed."))).toBe(true);
  expect(isStaleBuildError(new TypeError("Failed to fetch dynamically imported module: https://x/assets/a-1.js"))).toBe(true);
  expect(isStaleBuildError(new TypeError("error loading dynamically imported module"))).toBe(true);
  expect(isStaleBuildError(new Error("Cannot read properties of undefined"))).toBe(false);
  expect(isStaleBuildError(null)).toBe(false);
});

test("reloads once, never in a loop, and not while offline", () => {
  const store = (value: string | null) => ({ getItem: () => value });
  const now = 1_000_000;
  expect(canRecoverFromStaleBuild(now, store(null), true)).toBe(true);
  expect(canRecoverFromStaleBuild(now, store(String(now - 5_000)), true)).toBe(false);
  expect(canRecoverFromStaleBuild(now, store(String(now - 120_000)), true)).toBe(true);
  expect(canRecoverFromStaleBuild(now, store(null), false)).toBe(false);
});

test("a missing build file answers 404 instead of the app page", () => {
  const config = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
  const spa = config.rewrites.find((rewrite: { destination: string }) => rewrite.destination === "/index.html");
  const pattern = new RegExp(`^/${spa.source.match(/^\/:path\((.*)\)$/)[1]}$`);
  expect(pattern.test("/assets/WorkspaceApp-Byxl8Ype.css")).toBe(false);
  expect(pattern.test("/app")).toBe(true);
  expect(pattern.test("/settings/updates")).toBe(true);
});
