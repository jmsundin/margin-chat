import { randomBytes, randomUUID } from "node:crypto";
import {
  createMarkdownWorkspace,
  discoverMarkdownWorkspace,
  parseMarkdownWorkspace,
} from "@margin-chat/workspace-contracts";
import { PUBLISHED_BLOCK_ID, mergeBlockEdits, sameBlocks } from "@margin-chat/workspace-contracts/publishedDocument";
import { HttpError } from "../lib/errors.mjs";
import { documentLines } from "../vault/provenance/lines.mjs";

/**
 * Publish to web: a document gets a secret link, and anyone with the link can
 * read it and edit its text without an account. The document never leaves the
 * owner's vault. Each edit through the link is saved there as a normal vault
 * commit, credited line by line to "Someone with the link", so the owner's app
 * picks it up on its next sync and Version history can undo it.
 */

export const PUBLISHED_BODY_LIMIT = 2 * 1024 * 1024;
/** A published page holds at most this much text, so one visitor can't fill the owner's storage. */
export const MAX_PUBLISHED_CHARACTERS = 1_000_000;
const MAX_BLOCKS = 5_000;
export const PUBLISHED_TOKEN = /^[A-Za-z0-9_-]{22,64}$/u;
const SAVE_ATTEMPTS = 4;

const notFound = () => new HttpError(404, "This link doesn't open a document. It may have been unpublished.");

/** Who link edits are by, in line authorship. Never anything the visitor says. */
export function linkActor(token) {
  return { type: "agent", id: `link:${token.slice(0, 8)}`, label: "Someone with the link" };
}

/** The editable text of a document file: its paragraphs, or null when it isn't a page of text. */
export function readEditable(path, source) {
  const file = documentLines(path, source);
  if (!file || file.hasOriginal) return null;
  if (file.kind === "note") return { file, kind: "note", blocks: [{ id: file.blocks[0].blockId, content: file.blocks[0].lines.join("\n") }] };
  return { file, kind: "document", blocks: file.blocks.map((block) => ({ id: block.blockId, content: block.lines.join("\n") })) };
}

const FRONTMATTER = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/u;

/**
 * The file's Markdown with its text set to `blocks`, written the way the app
 * writes it, or null when that can't be done without changing anything else.
 * A plain Markdown file (Obsidian's) stays plain: only its body is replaced.
 */
export function rewriteEditable({ path, source, blocks, now }) {
  const editable = readEditable(path, source);
  if (!editable) return null;
  const { file } = editable;
  let result;
  if (editable.kind === "note") {
    const before = editable.blocks[0].content;
    let after = blocks.map((block) => block.content).join("\n\n");
    if (before.endsWith("\n") && !after.endsWith("\n")) after += "\n";
    if (file.plain) {
      const header = FRONTMATTER.exec(source)?.[0] ?? "";
      if (source.slice(header.length) !== before) return null;
      result = header + after;
    } else {
      result = renderWith(path, source, file.documentId, now, (conversation) => {
        const note = (conversation.notes ?? []).find((candidate) => candidate.kind === "standalone");
        if (!note) return false;
        note.content = after;
        note.updatedAt = now.toISOString();
        return true;
      });
    }
    if (result === null) return null;
    const reread = readEditable(path, result);
    return reread && reread.file.documentId === file.documentId && reread.blocks[0].content === after ? result : null;
  }
  const stamp = now.toISOString();
  result = renderWith(path, source, file.documentId, now, (conversation) => {
    const existing = new Map((conversation.document?.blocks ?? []).map((block) => [block.id, block]));
    conversation.document = { ...conversation.document, blocks: blocks.map((block) => {
      const old = existing.get(block.id);
      if (!old) return { id: block.id, kind: "markdown", content: block.content, createdAt: stamp, updatedAt: stamp, authorship: "user" };
      return old.content === block.content ? old : { ...old, content: block.content, updatedAt: stamp };
    }) };
    return true;
  });
  if (result === null) return null;
  const reread = readEditable(path, result);
  return reread && reread.file.documentId === file.documentId && sameBlocks(reread.blocks, blocks) ? result : null;
}

function renderWith(path, source, documentId, now, change) {
  try {
    const workspace = discoverMarkdownWorkspace({ [path]: source });
    const state = parseMarkdownWorkspace(workspace.manifest, workspace.files);
    const conversation = state?.conversations?.[documentId];
    if (!conversation || !change(conversation)) return null;
    conversation.updatedAt = now.toISOString();
    const rendered = createMarkdownWorkspace(state, now.toISOString(), workspace).files[path];
    return typeof rendered === "string" ? rendered : null;
  } catch {
    return null;
  }
}

/** The blocks a visitor sent, checked: ids unique and well formed, text within limits. */
export function readSentBlocks(value) {
  if (!Array.isArray(value) || value.length > MAX_BLOCKS) throw new HttpError(400, `Send the page as at most ${MAX_BLOCKS} paragraphs.`);
  const ids = new Set();
  let characters = 0;
  const blocks = value.map((block) => {
    if (!block || typeof block !== "object" || typeof block.content !== "string") throw new HttpError(400, "Each paragraph needs its text.");
    const id = typeof block.id === "string" && PUBLISHED_BLOCK_ID.test(block.id) && !block.id.startsWith("draft:") && !ids.has(block.id) ? block.id : `link-${randomUUID()}`;
    ids.add(id);
    characters += block.content.length;
    return { id, content: block.content.replace(/\r\n?/gu, "\n") };
  });
  if (characters > MAX_PUBLISHED_CHARACTERS) throw new HttpError(413, "This page has grown too long to save here.");
  return blocks;
}

export function createPublishedDocumentService({ database, vault, now = () => new Date(), createToken = () => randomBytes(24).toString("base64url") }) {
  const available = Boolean(vault?.configured) && typeof database?.readPublishedDocument === "function";

  async function entryFor(userId, documentId) {
    const { entries } = await vault.index(userId);
    return entries.find((entry) => entry.id === documentId && entry.type === "conversation") ?? null;
  }

  async function readEntry(userId, entry, revision = entry.revision) {
    const { bytes, revision: read } = await vault.readFile({ userId, path: entry.path, revision });
    return { source: bytes.toString("utf8"), revision: read ?? revision };
  }

  /** What the owner's ⋯ menu shows: whether the document is published, and its link. */
  async function status({ userId, documentId, origin }) {
    if (!available) return { available: false, published: false };
    const row = await database.readPublishedDocumentByOwner({ userId, documentId });
    return row ? { available: true, published: true, url: `${origin}/p/${row.token}`, createdAt: row.createdAt } : { available: true, published: false };
  }

  async function publish({ userId, documentId, origin }) {
    if (!available) throw new HttpError(503, "Publishing needs cloud storage, which isn't set up here.");
    const entry = await entryFor(userId, documentId);
    if (!entry) throw new HttpError(409, "This document hasn't reached your cloud vault yet. Wait for it to sync, then publish.");
    const { source } = await readEntry(userId, entry);
    if (!readEditable(entry.path, source)) throw new HttpError(422, "Only pages of text can be published. Chats, PDFs and files can't yet.");
    const token = await database.publishDocument({ userId, documentId, token: createToken() });
    return { available: true, published: true, url: `${origin}/p/${token}` };
  }

  async function unpublish({ userId, documentId }) {
    if (!available) throw new HttpError(503, "Publishing needs cloud storage, which isn't set up here.");
    await database.unpublishDocument({ userId, documentId });
    return { available: true, published: false };
  }

  async function open(token) {
    if (!available || !PUBLISHED_TOKEN.test(token ?? "")) throw notFound();
    const link = await database.readPublishedDocument({ token });
    if (!link) throw notFound();
    const entry = await entryFor(link.userId, link.documentId);
    if (!entry) throw notFound();
    return { ...link, entry };
  }

  /** The page as a visitor with the link sees it. */
  async function read({ token }) {
    const { userId, entry } = await open(token);
    const { source, revision } = await readEntry(userId, entry);
    const editable = readEditable(entry.path, source);
    if (!editable) throw notFound();
    return { title: entry.title || "Untitled document", revision, blocks: editable.blocks };
  }

  /**
   * Saves a visitor's page. `baseRevision` is the version their edits started
   * from; when the document changed since (the owner or another visitor), their
   * edits are merged onto the latest version instead of replacing it.
   */
  async function write({ token, body }) {
    const baseRevision = typeof body?.baseRevision === "string" && body.baseRevision ? body.baseRevision : null;
    if (!baseRevision) throw new HttpError(400, "Say which version of the page these edits started from.");
    const mine = readSentBlocks(body?.blocks);
    const actor = linkActor(token);
    let base = null;
    for (let attempt = 0; attempt < SAVE_ATTEMPTS; attempt += 1) {
      const { userId, entry } = await open(token);
      const current = await readEntry(userId, entry);
      const theirs = readEditable(entry.path, current.source);
      if (!theirs) throw notFound();
      let blocks = mine;
      let merged = false;
      if (current.revision !== baseRevision) {
        if (!base) {
          let older;
          try { older = await readEntry(userId, entry, baseRevision); } catch { throw new HttpError(409, "This page changed too much while you were away. Copy your text, then reload."); }
          base = readEditable(entry.path, older.source);
          if (!base) throw new HttpError(409, "This page changed too much while you were away. Copy your text, then reload.");
        }
        blocks = mergeBlockEdits(base.blocks, mine, theirs.blocks, { newId: () => `link-${randomUUID()}` });
        merged = true;
      }
      if (sameBlocks(blocks, theirs.blocks)) return { revision: current.revision, blocks: theirs.blocks, merged };
      const next = rewriteEditable({ path: entry.path, source: current.source, blocks, now: now() });
      if (next === null) throw new HttpError(422, "This page couldn't be saved without changing other parts of it. Nothing was changed.");
      try {
        const receipt = await vault.commit(userId, [{ path: entry.path, content: next, baseRevision: current.revision }],
          { authorship: { actor, source: "link", authorFor: () => actor } });
        const saved = receipt?.manifest?.files?.[entry.path]?.revision ?? (await entryFor(userId, entry.id))?.revision;
        const reread = readEditable(entry.path, next);
        return { revision: saved, blocks: reread.blocks, merged };
      } catch (error) {
        // Someone saved in between: merge onto theirs and try again.
        if (error?.statusCode === 409) continue;
        throw error;
      }
    }
    throw new HttpError(409, "Several people are saving this page at once. Try again in a moment.");
  }

  return { available, status, publish, unpublish, read, write };
}
