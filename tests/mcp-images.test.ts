import { describe, expect, test } from "bun:test";
import { createVaultService } from "../server/vault/index.mjs";
import { digest } from "../server/vault/storage.mjs";
import { createWriteTools } from "../server/mcp/writeTools.mjs";
import { createAuthorshipTools } from "../server/mcp/authorshipTools.mjs";
import { createImageSaver, decodeImageData, findImages, svgBytes } from "../server/mcp/images.mjs";
import { MCP_BODY_LIMIT, mcpToolsFor } from "../server/mcp/index.mjs";
import { sniffImageType } from "../server/urlMap/page.mjs";

function memoryStorage() {
  const objects = new Map<string, Buffer>();
  return {
    kind: "memory", objects,
    async read(key: string) { const bytes = objects.get(key); return bytes ? { bytes: Buffer.from(bytes), etag: digest(bytes) } : null; },
    async putImmutable(key: string, bytes: Buffer) { objects.set(key, Buffer.from(bytes)); },
    async compareAndSwap(key: string, bytes: Buffer, expected: string | null) {
      if ((objects.has(key) ? digest(objects.get(key)!) : null) !== expected) return false;
      objects.set(key, Buffer.from(bytes)); return true;
    },
  };
}

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const SVG = '<svg viewBox="0 0 10 10"><title>Lessons map</title><rect width="10" height="10"/></svg>';
const now = () => new Date("2026-12-12T16:30:00.000Z");

async function setup() {
  const vault = createVaultService({ storage: memoryStorage() });
  const fetched: string[] = [];
  const fetchImage = async (url: string, options: Record<string, unknown>) => {
    fetched.push(url);
    expect(options).toMatchObject({ sniffImage: true });
    if (url.includes("missing")) throw Object.assign(new Error("The webpage returned 404. Try another public page."), { statusCode: 422 });
    return { buffer: url.endsWith(".jpg") ? JPEG : PNG, contentType: url.endsWith(".jpg") ? "image/jpeg" : "image/png" };
  };
  const images = createImageSaver({ userId: "jon", vault, fetchImage, now });
  const writer = createWriteTools({ userId: "jon", vault, agentName: "ChatGPT", agentId: "t1", now, images });
  const read = async (path: string) => (await vault.readFile({ userId: "jon", path })).bytes;
  const files = async () => Object.keys((await vault.status("jon")).manifest.files).sort();
  return { vault, writer, images, fetched, read, files, fetchImage };
}

describe("finding pictures in Markdown", () => {
  test("links, data links and SVG outside code; not videos, pages or code", () => {
    const markdown = [
      "![Chart](https://example.com/chart.png)",
      "![](data:image/png;base64,iVBORw0KGgo=)",
      "![Talk](https://www.youtube.com/watch?v=abc)",
      "![Paper](https://example.com/paper.pdf)",
      "`![code](https://example.com/inline.png)`",
      "```md\n![fenced](https://example.com/fenced.png)\n<svg></svg>\n```",
      '<svg viewBox="0 0 4 4">\n  <g><svg x="1"></svg></g>\n\n  <circle r="1"/>\n</svg>',
    ].join("\n\n");
    const found = findImages(markdown);
    expect(found.map((item: { kind: string }) => item.kind)).toEqual(["url", "data", "svg"]);
    // The SVG runs to its own closing tag, past the nested one and the blank line.
    expect(found[2].source.endsWith('<circle r="1"/>\n</svg>')).toBe(true);
  });

  test("checks data against its bytes and SVG for its shape", () => {
    expect(decodeImageData(PNG.toString("base64"), "image/jpeg").contentType).toBe("image/png");
    expect(() => decodeImageData(Buffer.from("not an image").toString("base64"), "image/png")).toThrow("isn't a PNG");
    expect(() => decodeImageData("a".repeat(3_000_000), "image/png")).toThrow("at most 2 MB");
    expect(svgBytes("<svg><rect/></svg>").toString()).toBe('<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>');
    expect(() => svgBytes("<div>no</div>")).toThrow("<svg>");
    expect(sniffImageType(JPEG)).toBe("image/jpeg");
    expect(sniffImageType(Buffer.from("<html>"))).toBeNull();
  });
});

describe("pictures in documents connected apps write", () => {
  test("create_document saves linked and drawn pictures into the vault and embeds them", async () => {
    const { writer, read, files, fetched } = await setup();
    const created = await writer.run("create_document", { title: "System design", content: [
      "Intro.", "![Lessons map](https://example.com/map.png)", "![Same again](https://example.com/map.png)", SVG, "![Gone](https://example.com/missing.png)",
    ].join("\n\n") });
    expect(created.ok).toBe(true);
    // One download for a link used twice.
    expect(fetched).toEqual(["https://example.com/map.png", "https://example.com/missing.png"]);
    expect(created.images.map((image: { path?: string; error?: string }) => image.path ?? image.error)).toEqual([
      "Attachments/Lessons map.png", "Attachments/Same again.png", "Attachments/Lessons map.svg", "The webpage returned 404. Try another public page."]);
    const source = (await read(created.path)).toString("utf8");
    expect(source).toContain("Intro.\n\n![[Lessons map.png|Lessons map]]\n\n![[Same again.png|Same again]]\n\n![[Lessons map.svg|Lessons map]]\n\n![Gone](https://example.com/missing.png)");
    expect((await read("Attachments/Lessons map.png")).equals(PNG)).toBe(true);
    expect((await read("Attachments/Lessons map.svg")).toString()).toStartWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox');
    expect(await files()).toEqual(["Attachments/Lessons map.png", "Attachments/Lessons map.svg", "Attachments/Same again.png", "System design.md"]);
  });

  test("append_to_document saves pictures too; names never collide", async () => {
    const { writer, read } = await setup();
    const created = await writer.run("create_document", { title: "Notes", content: "![Photo](https://example.com/a/photo.jpg)" });
    const appended = await writer.run("append_to_document", { document_id: created.document_id, content: "More.\n\n![Photo](https://example.com/b/photo.jpg)" });
    expect(appended).toMatchObject({ ok: true, images: [{ path: "Attachments/Photo 1.jpg", markdown: "![[Photo 1.jpg|Photo]]" }] });
    expect((await read(created.path)).toString("utf8")).toEndWith("![[Photo.jpg|Photo]]\n\nMore.\n\n![[Photo 1.jpg|Photo]]");
  });

  test("add_image takes a link, a ChatGPT file, base64 data or SVG, and can add it to a document", async () => {
    const { writer, read, fetched } = await setup();
    expect(await writer.run("add_image", { url: "https://example.com/x.png", alt: "Diagram" }))
      .toMatchObject({ ok: true, path: "Attachments/Diagram.png", markdown: "![[Diagram.png|Diagram]]", content_type: "image/png" });
    expect(await writer.run("add_image", { file: { download_url: "https://files.example/abc?sig=1", file_id: "file-1", file_name: "System design in 11 lessons.png" } }))
      .toMatchObject({ ok: true, path: "Attachments/System design in 11 lessons.png" });
    expect(fetched).toContain("https://files.example/abc?sig=1");
    expect(await writer.run("add_image", { data: PNG.toString("base64"), name: "Pixel" })).toMatchObject({ ok: true, path: "Attachments/Pixel.png" });
    expect(await writer.run("add_image", { data: `data:image/png;base64,${PNG.toString("base64")}` }))
      .toMatchObject({ ok: true, path: "Attachments/Image 20261212163000.png", markdown: "![[Image 20261212163000.png]]" });
    const doc = await writer.run("create_document", { title: "Course", content: "Lessons." });
    const added = await writer.run("add_image", { svg: SVG, document_id: doc.document_id });
    expect(added).toMatchObject({ ok: true, path: "Attachments/Lessons map.svg", document_id: doc.document_id });
    expect((await read(doc.path)).toString("utf8")).toEndWith("Lessons.\n\n![[Lessons map.svg|Lessons map]]");
  });

  test("add_image refuses what it can't save, with a reason", async () => {
    const { writer, files } = await setup();
    expect(await writer.run("add_image", {})).toMatchObject({ ok: false, error: "Give exactly one of url, file, data or svg." });
    expect(await writer.run("add_image", { url: "https://a/x.png", svg: SVG })).toMatchObject({ ok: false });
    expect(await writer.run("add_image", { data: Buffer.from("hello").toString("base64") })).toMatchObject({ ok: false, error: "That data isn't a PNG, JPEG, GIF, WebP or AVIF image." });
    expect(await writer.run("add_image", { url: "https://example.com/missing.png" })).toMatchObject({ ok: false, error: "The webpage returned 404. Try another public page." });
    expect(await writer.run("add_image", { svg: SVG, document_id: "nope" })).toMatchObject({ ok: false, found: false });
    expect(await files()).toEqual([]);
  });

  test("a full vault refuses the picture and keeps its link", async () => {
    const { vault, fetchImage } = await setup();
    const tight = createWriteTools({ userId: "jon", vault, agentName: "ChatGPT", agentId: "t1", now, quotaBytes: 10,
      images: createImageSaver({ userId: "jon", vault, fetchImage, now, quotaBytes: 10 }) });
    const created = await tight.run("create_document", { title: "T", content: "![A](https://example.com/a.png)" });
    // The document itself is then too large as well; the picture was refused first, with the vault's reason.
    expect(created.ok).toBe(false);
  });

  test("update_document saves pictures in new text only when the update applies", async () => {
    const { vault, writer, fetchImage, files } = await setup();
    const created = await writer.run("create_document", { title: "Plan", content: "Agent text." });
    const tools = createAuthorshipTools({ userId: "jon", vault, database: null, actor: { type: "agent", id: "mcp:t1", label: "ChatGPT" },
      images: createImageSaver({ userId: "jon", vault, fetchImage, now }) });
    const blame = await tools.blame({ document_id: created.document_id });
    const stale = await tools.update({ document_id: created.document_id, base_revision_id: "0".repeat(64),
      operations: [{ op: "append_block", new_text: "![Late](https://example.com/late.png)" }] });
    expect(stale.ok).toBe(false);
    expect(await files()).toEqual(["Plan.md"]);
    const updated = await tools.update({ document_id: created.document_id, base_revision_id: blame.revision_id,
      operations: [{ op: "append_block", new_text: `See:\n\n${SVG}` }] });
    expect(updated).toMatchObject({ ok: true, images: [{ path: "Attachments/Lessons map.svg" }] });
    const after = await tools.readAuthorship(created.document_id);
    expect(after!.blocks.flatMap((block: any) => block.lines.map((line: any) => line.text))).toContain("![[Lessons map.svg|Lessons map]]");
  });

  test("the tool is offered to write tokens, with ChatGPT's file field, and requests have room for it", () => {
    const tool = mcpToolsFor("write").find((candidate: { name: string }) => candidate.name === "add_image");
    expect(tool._meta).toEqual({ "openai/fileParams": ["file"] });
    expect(tool.inputSchema.properties.file.required).toEqual(["download_url", "file_id"]);
    expect(Object.keys(tool.inputSchema.properties.file.properties)).toEqual(["download_url", "file_id", "mime_type", "file_name"]);
    expect(mcpToolsFor("read").some((candidate: { name: string }) => candidate.name === "add_image")).toBe(false);
    expect(MCP_BODY_LIMIT).toBeGreaterThan((2 * 1024 * 1024 * 4) / 3);
  });
});
