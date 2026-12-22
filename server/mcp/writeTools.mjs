import { randomUUID } from "node:crypto";
import {
  DOCUMENT_RELATION_TYPES,
  discoverMarkdownWorkspace,
  isSafeMarkdownPath,
  parseMarkdownWorkspace,
  readFrontmatterValue,
  renderFrontmatterEntry,
  setFrontmatterEntries,
} from "@margin-chat/workspace-contracts";
import { ImageRefused, MAX_INLINE_IMAGE_BYTES, createImageSaver } from "./images.mjs";

/**
 * Tools that let an agent with a write token add to the vault. Agents only ever add:
 * they make new documents and append to existing ones; nothing is replaced or deleted.
 * Every change is saved through the vault's normal commit, so a conflicting edit from
 * another device is refused rather than overwritten, and open apps pick it up on sync.
 */

export const MAX_WRITE_CHARACTERS = 100_000;
const TITLE_CHARACTERS = 120;
const RELATION_IDS = DOCUMENT_RELATION_TYPES.map((type) => type.id);
const DOCUMENT_END = "<!-- margin-chat-document-end -->";
const ADDITIVE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const IMAGES_NOTE = "Pictures: a Markdown image link to a public image (![alt](https://…)) or an <svg>…</svg> element on its own lines is saved into the vault and shown from there; the result's images list says what was saved.";

export const WRITE_TOOL_DEFINITIONS = [
  {
    name: "create_document",
    title: "Create document",
    description: `Create a new document in the user's Margin Chat vault from Markdown. Optionally connect it on the map to existing documents with typed relations (for example part-of an existing project document). Returns the new document_id. ${IMAGES_NOTE}`,
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", description: "The document's title." },
        content: { type: "string", description: "The document's body in Markdown. Don't repeat the title as a heading." },
        relations: {
          type: "array",
          description: "Optional links from the new document to existing ones.",
          items: {
            type: "object",
            properties: {
              type: { type: "string", enum: RELATION_IDS, description: "How the new document relates to the target." },
              document_id: { type: "string", description: "An existing document_id from search_vault." },
            },
            required: ["type", "document_id"],
            additionalProperties: false,
          },
        },
      },
      required: ["title", "content"],
      additionalProperties: false,
    },
    annotations: ADDITIVE,
  },
  {
    name: "append_to_document",
    title: "Append to document",
    description: `Add Markdown to the end of an existing document or note in the user's Margin Chat vault. Existing text is never changed. Chats can't be appended to. ${IMAGES_NOTE}`,
    inputSchema: {
      type: "object",
      properties: {
        document_id: { type: "string", description: "Exact document ID from search_vault." },
        content: { type: "string", description: "Markdown to add at the end." },
      },
      required: ["document_id", "content"],
      additionalProperties: false,
    },
    annotations: ADDITIVE,
  },
  {
    name: "add_image",
    title: "Add image",
    description: [
      "Save a picture into the user's Margin Chat vault and get the Markdown that shows it (an ![[…]] embed).",
      "Give exactly one source: url (a public http or https image), file (an image the user attached in this chat), data (base64 image bytes, at most 2 MB, for agents that can read files), or svg (SVG markup you drew).",
      "With document_id the picture is also added to the end of that document; otherwise put the returned markdown on its own line in create_document, append_to_document or update_document.",
      "PNG, JPEG, GIF, WebP, AVIF and SVG; downloads up to 10 MB.",
    ].join(" "),
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "A public http or https address of an image." },
        file: {
          type: "object",
          description: "An image the user attached in the chat app.",
          properties: {
            download_url: { type: "string" },
            file_id: { type: "string" },
            mime_type: { type: "string" },
            file_name: { type: "string" },
          },
          required: ["download_url", "file_id"],
          additionalProperties: false,
        },
        data: { type: "string", description: `Base64 image bytes (or a data:image/… link), at most ${MAX_INLINE_IMAGE_BYTES / 1024 / 1024} MB.` },
        mime_type: { type: "string", description: "The type of data, such as image/png. Optional: the bytes are checked either way." },
        svg: { type: "string", description: "One <svg>…</svg> element. It is shown as a picture; scripts in it never run." },
        name: { type: "string", description: "Optional file name, without the extension." },
        alt: { type: "string", description: "Optional description of the picture, shown when it can't be." },
        document_id: { type: "string", description: "Optional: a document to add the picture to the end of." },
      },
      additionalProperties: false,
    },
    annotations: { ...ADDITIVE, openWorldHint: true },
    // ChatGPT passes a file the user attached as { download_url, file_id, … } to the fields listed here.
    _meta: { "openai/fileParams": ["file"] },
  },
];

const fail = (error) => ({ ok: false, error });

/** A file name a title can live under: no path separators or characters other systems refuse. */
export function documentFileName(title) {
  const base = title.replace(/[\u0000-\u001f\u007f/\\:*?"<>|#^[\]]+/gu, " ").replace(/\s+/gu, " ").trim()
    .replace(/^\.+/u, "").slice(0, TITLE_CHARACTERS).trim();
  return base || "Untitled";
}

/** True when the file still reads as exactly one item with this identity. */
export function readsAs(path, source, id) {
  try {
    const { manifest, files } = discoverMarkdownWorkspace({ [path]: source });
    return manifest.files.length === 1 && manifest.files[0].id === id && parseMarkdownWorkspace(manifest, files) !== null;
  } catch {
    return false;
  }
}

/** The text with `addition` placed at the end of its readable body, or null when it has no such place. */
export function appendToSource(source, addition) {
  const end = source.lastIndexOf(DOCUMENT_END);
  if (end !== -1) {
    // After the last block: the app reads it as a new paragraph block written by the user.
    return `${source.slice(0, end).replace(/\s*$/u, "")}\n\n${addition}\n\n${source.slice(end)}`;
  }
  if (readFrontmatterValue(source, "margin-chat") === undefined) {
    // A plain Markdown file, as Obsidian or an agent writes it.
    return `${source.replace(/\s*$/u, "")}\n\n${addition}`;
  }
  const note = /\n<\/user>\s*$/u.exec(source);
  if (note && /<user note-id="/u.test(source)) {
    return `${source.slice(0, note.index).replace(/\s*$/u, "")}\n\n${addition}\n\n</user>\n`;
  }
  return null;
}

/** Who an MCP write is by: the token or signed-in app, as the member named it. Never anything the agent says. */
export function agentActor({ agentId, agentName }) {
  return { type: "agent", id: `mcp:${agentId ?? "unknown"}`, label: agentName || "Connected app" };
}

export function createWriteTools({ userId, vault, agentName, agentId, quotaBytes, now = () => new Date(), images = createImageSaver({ userId, vault, quotaBytes, now }) }) {
  const entries = async () => (await vault.index(userId)).entries;
  const actor = agentActor({ agentId, agentName });
  const pictures = (found) => (found.length ? { images: found } : {});

  /**
   * Saves one change and waits until it can be read back: the line authorship
   * is recorded and the projection read_document serves has caught up. When the
   * projection is behind, the answer says so instead of implying it is readable.
   */
  async function commit(change) {
    try {
      const receipt = await vault.commit(userId, [change], { quotaBytes,
        authorship: { wait: true, actor, source: "mcp", authorFor: () => actor } });
      const sidecar = receipt?.authorship?.[change.path];
      return { revision_id: sidecar?.revisionId ?? receipt?.manifest?.files?.[change.path]?.revision ?? null,
        ...(receipt?.projection && receipt.projection.status !== "ready" ? { projection: "pending" } : {}) };
    } catch (error) {
      if (error?.statusCode === 409) return fail("That document changed on another device just now. Read it again, then retry.");
      if (error?.statusCode === 413) return fail(error.message);
      throw error;
    }
  }

  async function create(args) {
    const title = typeof args.title === "string" ? args.title.trim().replace(/\s+/gu, " ") : "";
    let content = typeof args.content === "string" ? args.content.trim() : "";
    if (!title) return fail("Give the document a title.");
    if (content.length > MAX_WRITE_CHARACTERS) return fail(`Documents can hold at most ${MAX_WRITE_CHARACTERS} characters at a time.`);
    const relations = Array.isArray(args.relations) ? args.relations : [];
    if (relations.length > 20) return fail("Link a new document to at most 20 others.");
    const listed = await entries();
    const byId = new Map(listed.filter((entry) => entry.type === "conversation").map((entry) => [entry.id, entry]));
    const links = new Map();
    for (const relation of relations) {
      if (!RELATION_IDS.includes(relation?.type)) return fail(`Relation types are ${RELATION_IDS.join(", ")}.`);
      const target = byId.get(String(relation.document_id ?? ""));
      if (!target) return fail(`No document has the id ${relation.document_id}.`);
      const link = `[[${target.path.replace(/\.md$/iu, "")}|${target.title.replace(/[[\]|]/gu, " ")}]]`;
      links.set(relation.type, [...new Set([...(links.get(relation.type) ?? []), link])]);
    }
    const taken = new Set(listed.map((entry) => entry.path.toLowerCase()));
    const base = documentFileName(title);
    let path = `${base}.md`;
    for (let copy = 2; taken.has(path.toLowerCase()); copy += 1) path = `${base} ${copy}.md`;
    if (!isSafeMarkdownPath(path)) return fail("That title can't be used as a file name. Try a shorter, plainer title.");
    const id = `mcp-${randomUUID()}`;
    const imported = await images.importMarkdown(content);
    content = imported.markdown;
    const stamp = now().toISOString();
    const frontmatter = [
      renderFrontmatterEntry("margin-chat-id", id),
      renderFrontmatterEntry("title", title),
      renderFrontmatterEntry("created", stamp),
      renderFrontmatterEntry("updated", stamp),
      ...(agentName ? [renderFrontmatterEntry("created-by", agentName)] : []),
      ...[...links].map(([type, targets]) => renderFrontmatterEntry(type, targets)),
    ];
    // The body starts right after the frontmatter and has no final newline, so it reads back exactly as written.
    const source = `---\n${frontmatter.join("\n")}\n---\n${content}`;
    if (!readsAs(path, source, id)) return fail("That content couldn't be saved as a Margin Chat document.");
    const saved = await commit({ path, content: source, baseRevision: null });
    return saved.ok === false ? saved : { ok: true, document_id: id, title, path, ...saved, ...pictures(imported.images) };
  }

  async function append(args) {
    const id = String(args.document_id ?? "");
    let content = typeof args.content === "string" ? args.content.trim() : "";
    if (!content) return fail("There's nothing to append.");
    if (content.length > MAX_WRITE_CHARACTERS) return fail(`Append at most ${MAX_WRITE_CHARACTERS} characters at a time.`);
    const entry = (await entries()).find((candidate) => candidate.id === id && candidate.type === "conversation");
    if (!entry) return { document_id: id, found: false, ok: false, error: "No document has that id." };
    const { bytes, revision } = await vault.readFile({ userId, path: entry.path, revision: entry.revision });
    const source = bytes.toString("utf8");
    if (appendToSource(source, content) === null) return fail("This item is a chat, which can't be appended to. Create a new document instead.");
    const imported = await images.importMarkdown(content);
    content = imported.markdown;
    const appended = appendToSource(source, content);
    const next = setFrontmatterEntries(appended, { updated: renderFrontmatterEntry("updated", now().toISOString()) });
    if (!readsAs(entry.path, next, id)) return fail("That content couldn't be added without damaging the document.");
    const saved = await commit({ path: entry.path, content: next, baseRevision: revision });
    return saved.ok === false ? saved : { ok: true, document_id: id, title: entry.title, ...saved, ...pictures(imported.images) };
  }

  async function addImage(args) {
    const documentId = typeof args.document_id === "string" && args.document_id ? args.document_id : null;
    if (documentId && !(await entries()).some((entry) => entry.id === documentId && entry.type === "conversation")) {
      return { document_id: documentId, found: false, ok: false, error: "No document has that id." };
    }
    let saved;
    try {
      saved = await images.fromSource({ url: args.url, file: args.file, data: args.data, mimeType: args.mime_type, svg: args.svg, name: args.name, alt: args.alt });
    } catch (error) {
      if (error instanceof ImageRefused) return fail(error.message);
      throw error;
    }
    const image = { ok: true, path: saved.path, markdown: saved.markdown, bytes: saved.bytes, content_type: saved.content_type };
    if (!documentId) return image;
    const appended = await append({ document_id: documentId, content: saved.markdown });
    if (appended.ok === false) return { ...appended, error: `The image was saved as ${saved.path}, but ${appended.error.charAt(0).toLowerCase()}${appended.error.slice(1)}`, path: saved.path, markdown: saved.markdown };
    return { ...image, document_id: documentId, revision_id: appended.revision_id ?? null, ...(appended.projection ? { projection: appended.projection } : {}) };
  }

  const handlers = { create_document: create, append_to_document: append, add_image: addImage };
  return {
    has: (name) => Object.hasOwn(handlers, name),
    async run(name, args) {
      try {
        return await handlers[name](args);
      } catch (error) {
        console.error("MCP write tool failed", error);
        return fail("The vault couldn't be saved just now. Nothing was changed.");
      }
    },
  };
}
