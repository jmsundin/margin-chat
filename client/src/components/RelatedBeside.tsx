import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { isHiddenFromAI, type AppState, type Conversation } from "@margin-chat/workspace-contracts";
import { alreadyConnected, buildRelatedIndex, currentPassageAt, findRelatedNote, type RelatedIndex, type RelatedPick } from "../lib/relatedBeside";
import { readRediscoverLog } from "../lib/rediscover";
import { useFeature } from "../lib/features";
import { joinPhrases } from "../lib/connections";
import { useRediscoverLevel } from "./RediscoverCard";
import "./RediscoverCard.css";

/** Waits for a pause in typing before looking. */
const PAUSE_MS = 3000;
/** Old notes rarely change, so the word index is rebuilt at most this often (or when the vault grows). */
const REBUILD_MS = 10 * 60 * 1000;
/** Older notes that may come back in one document in one session, one at a time. */
export const HINTS_PER_DOCUMENT = 3;
/** The hint's width in the margin left of the page, and the least room that margin needs for it. */
const HINT_WIDTH = 190;
const HINT_GAP = 28;

/** Per document this session: how many notes came back, which passages were looked at, and pairs marked "Not related". */
const shownFor = new Map<string, number>();
const lookedAt = new Set<string>();
const shownPairs = new Set<string>();
const notRelated = new Set<string>();

/** Where a hint sits, in window coordinates: left of the page's text, level with its passage. */
export type HintPlace = { top: number; left: number; body: HTMLElement };

/** The left edge of the free room beside a document: the pane or sidebar before it, or the window. */
function leftBound(body: HTMLElement) {
  const slot = body.closest<HTMLElement>(".panel-slot") ?? body.closest<HTMLElement>(".chat-panel");
  const before = slot?.previousElementSibling;
  if (before instanceof HTMLElement && before.offsetWidth) return before.getBoundingClientRect().right;
  const canvas = slot?.parentElement ?? body.parentElement;
  return canvas ? Math.max(0, canvas.getBoundingClientRect().left) : 0;
}

/**
 * The empty room left of the page's text, at the passage's first line. Null on narrow windows, when
 * that room is too small, when margin notes already use that side, or while the passage is scrolled
 * out of sight.
 */
export function placeHint(documentId: string, blockId: string, root: ParentNode = document): HintPlace | null {
  if (typeof window !== "undefined" && window.matchMedia?.("(max-width: 900px)").matches) return null;
  const escape = (value: string) => (typeof CSS !== "undefined" && CSS.escape ? CSS.escape(value) : value.replace(/["\\]/g, "\\$&"));
  const editor = root.querySelector(`[data-block-editor-conversation-id="${escape(documentId)}"]`);
  const line = editor?.querySelector<HTMLElement>(`[data-document-block-id="${escape(blockId)}"]`);
  const body = line?.closest<HTMLElement>(".document-body");
  if (!line || !body) return null;
  if (body.parentElement?.querySelector(":scope > .document-margin.has-left-notes")) return null;
  const bodyRect = body.getBoundingClientRect(), lineRect = line.getBoundingClientRect();
  if (lineRect.top < bodyRect.top || lineRect.top > bodyRect.bottom - 40) return null;
  const left = lineRect.left - HINT_GAP - HINT_WIDTH;
  if (left - leftBound(body) < 12) return null;
  return { body, top: lineRect.top + 3, left };
}

type Hint = RelatedPick & { forId: string; blockId: string | null };

/**
 * Rediscover while writing (Settings → Editor & look → Rediscover → While writing too): after a
 * pause in typing, an older note about the passage being written comes back as a quiet line in the
 * page's left margin, level with the passage: "You wrote about this in March". Pointing at it shows
 * why and what to do. Up to three per document per session, one at a time, each for a different
 * passage. On phones and narrow windows it is the small card instead. Nothing shows just for
 * opening a document; only text written here starts it.
 */
export default function RelatedBeside({ state, active, onOpenBeside, onConnect }: {
  state: Pick<AppState, "conversations">;
  active: Conversation;
  onOpenBeside: (conversationId: string) => void;
  /** Connection questions: the AI asks, in a margin note on the passage, how it and the older note connect. */
  onConnect?: (conversationId: string, blockId: string, otherId: string) => void;
}) {
  const level = useRediscoverLevel();
  const connections = useFeature("connections");
  const [hint, setHint] = useState<Hint | null>(null);
  const [place, setPlace] = useState<HintPlace | null>(null);
  const [open, setOpen] = useState(false);
  const index = useRef<RelatedIndex | null>(null);
  const latest = useRef({ state, active });
  latest.current = { state, active };
  const current = level === "writing" ? currentPassageAt(active) : { text: "", blockId: null };
  const passage = current.text;
  // The passage as the document opened; only a change from it counts as writing.
  const opening = useRef<{ id: string; passage: string } | null>(null);
  if (!opening.current || opening.current.id !== active.id) opening.current = { id: active.id, passage };

  useEffect(() => {
    if (hint && hint.forId !== active.id) setHint(null);
  }, [active.id, hint]);

  useEffect(() => {
    if (level !== "writing" || !passage || passage === opening.current?.passage || (shownFor.get(active.id) ?? 0) >= HINTS_PER_DOCUMENT) return;
    const timer = window.setTimeout(() => {
      const { state: vault, active: doc } = latest.current;
      const { text, blockId } = currentPassageAt(doc);
      // One look per passage: a paragraph that found nothing, or already brought a note back, isn't asked again.
      const key = `${doc.id}\n${blockId ?? ""}`;
      if (lookedAt.has(key)) return;
      const now = Date.now();
      const size = Object.keys(vault.conversations).length;
      if (!index.current || index.current.size !== size || now - index.current.builtAt > REBUILD_MS) index.current = buildRelatedIndex(vault, now);
      const exclude = alreadyConnected(doc, vault);
      for (const pair of [...notRelated, ...shownPairs]) if (pair.startsWith(`${doc.id}\n`)) exclude.add(pair.slice(doc.id.length + 1));
      const found = findRelatedNote({ index: index.current, passage: text, exclude, log: readRediscoverLog(), now });
      if (!found) return;
      lookedAt.add(key);
      shownPairs.add(`${doc.id}\n${found.id}`);
      shownFor.set(doc.id, (shownFor.get(doc.id) ?? 0) + 1);
      setOpen(false);
      setHint({ ...found, shared: joinPhrases(found.shared, text).slice(0, 3), forId: doc.id, blockId });
    }, PAUSE_MS);
    return () => window.clearTimeout(timer);
  }, [level, passage, active.id]);

  // Keeps the margin line level with its passage as the page reflows, resizes or the sidebar opens.
  useLayoutEffect(() => {
    if (!hint?.blockId || hint.forId !== active.id) { setPlace(null); return; }
    const measure = () => setPlace((before) => {
      const next = placeHint(hint.forId, hint.blockId!);
      return before && next && before.body === next.body && Math.abs(before.top - next.top) < 1 && Math.abs(before.left - next.left) < 1 ? before : next;
    });
    measure();
    const timer = window.setInterval(measure, 800);
    window.addEventListener("resize", measure);
    // The page scrolls under a hint fixed to the window, so it follows on every scroll.
    document.addEventListener("scroll", measure, { capture: true, passive: true });
    return () => { window.clearInterval(timer); window.removeEventListener("resize", measure); document.removeEventListener("scroll", measure, { capture: true }); };
  }, [hint, active.id]);

  useEffect(() => {
    if (!hint) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && open) setOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [hint, open]);

  if (level !== "writing" || !hint || hint.forId !== active.id) return null;
  const close = () => { setHint(null); setOpen(false); };
  const other = state.conversations[hint.id];
  // Only an older note the AI may read can be asked about, and only from a passage it can pin a note to.
  const canConnect = connections && !!onConnect && !!hint.blockId && !!other && !isHiddenFromAI(other) && !isHiddenFromAI(active);
  const openBeside = () => { close(); onOpenBeside(hint.id); };
  const connect = () => { close(); onConnect?.(hint.forId, hint.blockId!, hint.id); };
  const notRelatedNow = () => { notRelated.add(`${hint.forId}\n${hint.id}`); close(); };
  const actions = (
    <div className="rediscover-card-actions">
      <button type="button" className="rediscover-card-action is-primary" onClick={openBeside}>Open beside</button>
      {canConnect ? <button type="button" className="rediscover-card-action" onClick={connect}>How do they connect?</button> : null}
      <button type="button" className="rediscover-card-action" onClick={notRelatedNow}>Not related</button>
    </div>
  );
  const when = hint.when ? `You wrote about this ${hint.when}` : "You wrote about this before";

  if (place) {
    return createPortal(
      <aside className={`writing-hint${open ? " is-open" : ""}`} aria-label="An older note about this passage"
        style={{ top: place.top, left: place.left, width: HINT_WIDTH } as CSSProperties}
        onPointerEnter={() => setOpen(true)} onPointerLeave={(event) => { if (!event.currentTarget.contains(document.activeElement)) setOpen(false); }}
        onFocus={() => setOpen(true)} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false); }}>
        <button type="button" className="writing-hint-main" onClick={openBeside} aria-describedby="writing-hint-why">
          <span className="writing-hint-when">{when}</span>
          <span className="writing-hint-title">{hint.title}</span>
        </button>
        {open ? <div className="writing-hint-more">
          <p className="writing-hint-why" id="writing-hint-why">Both mention {joinWords(hint.shared)}.</p>
          {actions}
          <button type="button" className="writing-hint-dismiss" onClick={close}>Hide</button>
        </div> : <span hidden id="writing-hint-why">Both mention {joinWords(hint.shared)}.</span>}
      </aside>,
      document.body,
    );
  }
  return (
    <aside className="rediscover-card is-related" aria-labelledby="related-beside-title">
      <div className="rediscover-card-head">
        <span className="rediscover-card-eyebrow">{when}</span>
        <button type="button" className="rediscover-card-close" aria-label="Close" onClick={close}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        </button>
      </div>
      <button type="button" className="rediscover-card-title" id="related-beside-title" onClick={openBeside}>{hint.title}</button>
      <p className="rediscover-card-why">Both mention {joinWords(hint.shared)}.</p>
      {actions}
    </aside>
  );
}

export function joinWords(words: string[]) {
  return words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}
