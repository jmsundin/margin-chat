import { useCallback, useEffect, useRef, useState } from "react";
import type { DocumentBlock } from "@margin-chat/workspace-contracts";
import { mergeBlockEdits, sameBlocks, type PublishedBlock } from "@margin-chat/workspace-contracts/publishedDocument";
import LiveDocumentEditor from "./LiveDocumentEditor";
import { MobileKeyboardDirect, MobileKeyboardProvider } from "./MobileKeyboard";
import { readPublishedPage, savePublishedPage } from "../lib/publishedDocuments";
import "./PublishedDocumentPage.css";

/** How long typing pauses before the page saves, and how often it looks for others' edits. */
const SAVE_PAUSE_MS = 800;
const CHECK_EVERY_MS = 4000;

type Status = "loading" | "saved" | "saving" | "offline" | "gone" | "failed";

const plain = (blocks: ReadonlyArray<{ id: string; content: string }>): PublishedBlock[] => blocks.map((block) => ({ id: block.id, content: block.content }));
const newId = () => `link-${crypto.randomUUID()}`;

/**
 * The page at a Publish to web link (/p/<token>): the document, editable by
 * anyone who has the link, with no account and none of the app around it.
 * Edits save themselves; edits others make meanwhile are merged in, paragraph
 * by paragraph, so nobody's text is lost.
 */
export default function PublishedDocumentPage({ token }: { token: string }) {
  const [title, setTitle] = useState("");
  const [blocks, setBlocks] = useState<DocumentBlock[]>([]);
  const [status, setStatus] = useState<Status>("loading");
  const [message, setMessage] = useState<string | null>(null);
  // The version saved on the server, and the page as it was there: what local edits are measured against.
  const synced = useRef<{ revision: string; blocks: PublishedBlock[] } | null>(null);
  const local = useRef<PublishedBlock[]>([]);
  const objects = useRef(new Map<string, DocumentBlock>());
  const saving = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const failures = useRef(0);
  const gone = useRef(false);

  /** Shows `next` in the editor, reusing the block objects whose text didn't change. */
  const show = useCallback((next: PublishedBlock[]) => {
    local.current = next;
    const stamp = new Date().toISOString();
    const reused = new Map<string, DocumentBlock>();
    const list = next.map((block) => {
      const old = objects.current.get(block.id);
      const object = old && old.content === block.content ? old : { id: block.id, kind: "markdown" as const, content: block.content, createdAt: old?.createdAt ?? stamp, updatedAt: stamp };
      reused.set(block.id, object);
      return object;
    });
    objects.current = reused;
    setBlocks(list);
  }, []);

  const dirty = () => Boolean(synced.current) && !sameBlocks(local.current, synced.current!.blocks);

  const save = useCallback(async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (saving.current || gone.current || !synced.current || !dirty()) return;
    saving.current = true;
    setStatus("saving");
    const sent = local.current;
    try {
      const result = await savePublishedPage(token, synced.current.revision, sent);
      failures.current = 0;
      synced.current = { revision: result.revision, blocks: result.blocks };
      // Typed while saving: keep that typing, on top of what the server has now.
      const next = local.current === sent ? result.blocks : mergeBlockEdits(sent, local.current, result.blocks, { newId });
      if (!sameBlocks(next, local.current)) show(next);
      setMessage(result.merged ? "Someone else edited this page too. Both of your changes are kept." : null);
      setStatus("saved");
    } catch (error) {
      const code = (error as { status?: number }).status;
      if (code === 404) { gone.current = true; setStatus("gone"); return; }
      failures.current += 1;
      setStatus(code === undefined ? "offline" : "failed");
      setMessage((error as Error).message);
    } finally {
      saving.current = false;
    }
    if (dirty()) timer.current = setTimeout(() => void save(), failures.current ? Math.min(30_000, 1000 * 2 ** failures.current) : 0);
  }, [show, token]);

  const schedule = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), SAVE_PAUSE_MS);
  }, [save]);

  // First load.
  useEffect(() => {
    const aborted = new AbortController();
    readPublishedPage(token, aborted.signal).then((page) => {
      setTitle(page.title);
      document.title = `${page.title} · Margin Chat`;
      synced.current = { revision: page.revision, blocks: page.blocks };
      show(page.blocks);
      setStatus("saved");
    }).catch((error) => {
      if (aborted.signal.aborted) return;
      if ((error as { status?: number }).status === 404) { gone.current = true; setStatus("gone"); return; }
      setStatus("failed"); setMessage((error as Error).message);
    });
    return () => aborted.abort();
  }, [show, token]);

  // Others' edits: look every few seconds while the page is open, and merge them under any typing.
  useEffect(() => {
    let running = false;
    const check = async () => {
      if (running || saving.current || gone.current || !synced.current || document.visibilityState !== "visible") return;
      running = true;
      try {
        const page = await readPublishedPage(token);
        const base = synced.current;
        if (!base || saving.current || page.revision === base.revision) return;
        const next = mergeBlockEdits(base.blocks, local.current, page.blocks, { newId });
        synced.current = { revision: page.revision, blocks: page.blocks };
        setTitle(page.title);
        if (!sameBlocks(next, local.current)) show(next);
        if (dirty()) schedule();
      } catch (error) {
        if ((error as { status?: number }).status === 404) { gone.current = true; setStatus("gone"); }
      } finally { running = false; }
    };
    const interval = setInterval(() => void check(), CHECK_EVERY_MS);
    document.addEventListener("visibilitychange", check);
    return () => { clearInterval(interval); document.removeEventListener("visibilitychange", check); };
  }, [schedule, show, token]);

  // Leaving with unsaved typing: save now, and ask the browser to warn.
  useEffect(() => {
    const leave = (event: BeforeUnloadEvent) => {
      if (!dirty() && !saving.current) return;
      void save();
      event.preventDefault();
    };
    window.addEventListener("beforeunload", leave);
    return () => window.removeEventListener("beforeunload", leave);
  }, [save]);

  const onChangeBlocks = useCallback((next: DocumentBlock[]) => {
    if (gone.current) return;
    objects.current = new Map(next.map((block) => [block.id, block]));
    local.current = plain(next);
    setBlocks(next);
    setStatus("saving");
    schedule();
  }, [schedule]);

  const label = status === "loading" ? "Opening…" : status === "saving" ? "Saving…" : status === "saved" ? "Saved"
    : status === "offline" ? "Offline: your edits will save when you're back" : status === "failed" ? "Not saved yet: retrying" : "";

  // On phones the page gets the app's writing bar above the keyboard (lists, indents, headings, the
  // cursor pad…). A visitor is here to write, so a tap on the text brings the keyboard straight up.
  return <MobileKeyboardProvider><div className="published-page is-quiet-page">
    <header className="published-page-header">
      <a className="published-page-brand" href="/" target="_blank" rel="noreferrer">Margin Chat</a>
      <span className={`published-page-status is-${status}`} role="status" aria-live="polite">{label}</span>
    </header>
    <main className="published-page-paper" data-mobile-keyboard-direct>
      {status === "gone" ? <div className="published-page-gone">
        <h1>This page isn't published anymore</h1>
        <p>The link may have been turned off by its owner. Ask them for a new one.</p>
      </div> : <>
        {/* The page usually opens with its own heading; the title shows only when it doesn't. */}
        {title && !/^#\s/u.test(blocks[0]?.content ?? "") ? <h1 className="published-page-title">{title}</h1> : null}
        {message ? <p className="published-page-note">{message}</p> : null}
        {status !== "loading" ? <MobileKeyboardDirect><LiveDocumentEditor conversationId={`published-${token.slice(0, 8)}`} blocks={blocks}
          onChangeBlocks={onChangeBlocks} pageMode="write" compactModes ariaLabel={title ? `Edit ${title}` : "Edit this page"}
          emptyExamples={["Start writing. Anyone with this link can edit this page."]} /></MobileKeyboardDirect> : null}
      </>}
    </main>
    {status === "gone" ? null : <footer className="published-page-footer">Anyone with this link can read and edit this page.</footer>}
  </div></MobileKeyboardProvider>;
}
