import { describe, expect, it } from "bun:test";
import { existsSync, readFileSync } from "node:fs";

const publicFile = (name: string) => new URL(`../client/public/${name}`, import.meta.url);
const isPng = (name: string) => readFileSync(publicFile(name)).subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));

describe("home screen icon", () => {
  // iOS ignores SVG manifest icons; without a PNG apple-touch-icon the installed app shows no icon.
  it("links a PNG apple-touch-icon from index.html", () => {
    const html = readFileSync(new URL("../client/index.html", import.meta.url), "utf8");
    const match = html.match(/<link rel="apple-touch-icon"[^>]*href="\/([^"]+)"/u);
    expect(match?.[1]).toBe("apple-touch-icon.png");
    expect(isPng("apple-touch-icon.png")).toBe(true);
  });

  it("lists 192 and 512 PNG icons in the manifest", () => {
    const manifest = JSON.parse(readFileSync(publicFile("manifest.webmanifest"), "utf8"));
    const pngs = manifest.icons.filter((icon: { type: string }) => icon.type === "image/png");
    expect(pngs.map((icon: { sizes: string }) => icon.sizes)).toEqual(expect.arrayContaining(["192x192", "512x512"]));
    for (const icon of manifest.icons) {
      const name = icon.src.replace(/^\//u, "");
      expect(existsSync(publicFile(name))).toBe(true);
      if (icon.type === "image/png") expect(isPng(name)).toBe(true);
    }
  });
});
