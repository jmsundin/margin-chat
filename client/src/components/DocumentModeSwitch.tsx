import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { DOCUMENT_MODE_HINTS, DOCUMENT_MODE_LABELS, type DocumentMode } from "../lib/documentModes";
import { useOutsideDismiss } from "../lib/useOutsideDismiss";
import type { AIBehaviour, AIStance } from "../lib/notebookPrefs";
import "./DocumentModeSwitch.css";

export interface DocumentModeSwitchProps {
  title: string;
  mode: DocumentMode;
  /** Modes this document can switch to; Write and Read are always offered. A board is a kind of document, made from +, so Board shows only on one. */
  offered: { code: boolean; language: boolean };
  onPick: (mode: DocumentMode) => void;
  /** The roadmap this document is (or is a step of), as a course. */
  onLearn?: () => void;
  /** This document's flashcards, in their own full-screen review. */
  review?: { count: number; onOpen: () => void };
  /** This document's questions as a game (Quiz Run, in the vault). Offered when it has cards. */
  onPlay?: () => void;
  /**
   * How the AI behaves while you write, flipped here in the moment (also in Settings → Editor & look).
   * The button's dot is its light: filled while it thinks with you, hollow while it waits to be asked.
   */
  ai?: { behaviour: AIBehaviour; stance: AIStance; shortcut?: string; onBehaviour: (behaviour: AIBehaviour) => void; onStance: (stance: AIStance) => void; onSettings?: () => void };
  /** The mode this document opens in by itself, marked Automatic in the menu. */
  automatic?: DocumentMode;
  /** Forgets the pick so the document opens in its automatic mode again; offered only when they differ. */
  onAutomatic?: () => void;
  /**
   * Said once, the first time any document opens in a mode it chose by itself
   * ("Opened in Code because this page is mostly code"), under the button that switches it.
   */
  firstNote?: { text: string; onDone: () => void; onKeepWrite?: () => void };
}

/**
 * The button at the top of a document that names its mode and switches it. Each mode is a
 * different interface for the same document, so it lives here instead of among the ⋯ menu's settings.
 */
export default function DocumentModeSwitch({ title, mode, offered, onPick, onLearn, review, onPlay, ai, automatic, onAutomatic, firstNote }: DocumentModeSwitchProps) {
  const popupId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ left: 8, top: 8 });
  useOutsideDismiss(open, () => setOpen(false), popup, trigger);
  const note = useRef<HTMLDivElement>(null);
  const [notePosition, setNotePosition] = useState<{ left: number; top: number } | null>(null);
  const showNote = Boolean(firstNote) && !open;

  useLayoutEffect(() => {
    if (!showNote) { setNotePosition(null); return; }
    function place() {
      const bounds = trigger.current?.getBoundingClientRect();
      if (!bounds || (!bounds.width && !bounds.height)) { setNotePosition(null); return; }
      const width = note.current?.offsetWidth || 280;
      setNotePosition({ left: Math.max(8, Math.min(bounds.left + bounds.width / 2 - width / 2, window.innerWidth - width - 8)), top: bounds.bottom + 8 });
    }
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [showNote]);

  function close(restoreFocus = false) {
    setOpen(false);
    if (restoreFocus) trigger.current?.focus();
  }

  useLayoutEffect(() => {
    if (!open) return;
    function place() {
      const bounds = trigger.current?.getBoundingClientRect();
      if (!bounds) return;
      const width = popup.current?.offsetWidth || 280;
      const height = popup.current?.offsetHeight || 200;
      const below = bounds.bottom + 6;
      setPosition({
        left: Math.max(8, Math.min(bounds.right - width, window.innerWidth - width - 8)),
        top: Math.max(8, below + height <= window.innerHeight - 8 ? below : bounds.top - height - 6),
      });
    }
    place();
    popup.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [open]);

  function onMenuKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(true); return; }
    if (event.key === "Tab") { close(); return; }
    const items = [...(popup.current?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]') ?? [])];
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === "ArrowDown" ? (index + 1) % items.length : event.key === "ArrowUp" ? (index - 1 + items.length) % items.length
      : event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : -1;
    if (next < 0) return;
    event.preventDefault();
    items[next]?.focus();
  }

  const modes: DocumentMode[] = ["write", "read", ...(offered.code || mode === "code" ? ["code" as const] : []), ...(offered.language || mode === "language" ? ["language" as const] : []), ...(mode === "board" ? ["board" as const] : [])];
  const thinks = ai?.behaviour === "thinks";

  return <div className="document-mode-switch">
    <button ref={trigger} type="button" className="document-mode-trigger" data-mode={mode} data-ai={ai ? ai.behaviour : undefined}
      aria-haspopup="menu" aria-expanded={open} aria-controls={open ? popupId : undefined}
      aria-label={`Mode: ${DOCUMENT_MODE_LABELS[mode]}${ai ? `, AI ${thinks ? "thinks with you" : "only when you ask"}` : ""}. Change how ${title || "this document"} opens`}
      title={ai ? `How this document opens, and how the AI works with you (dot filled: Thinks with you${ai.shortcut ? `, ${ai.shortcut}` : ""})` : "How this document opens"}
      onClick={() => open ? close(true) : setOpen(true)}
      onKeyDown={(event) => { if (event.key === "ArrowDown") { event.preventDefault(); setOpen(true); } }}>
      <span className="document-mode-dot" aria-hidden="true" />
      <span className="document-mode-label">{DOCUMENT_MODE_LABELS[mode]}</span>
      <span aria-hidden="true" className="document-mode-caret">▾</span>
    </button>
    {open ? createPortal(<div ref={popup} id={popupId} role="menu" aria-label="View and AI" tabIndex={-1}
      className="document-mode-menu" style={position} onKeyDown={onMenuKeyDown}>
      <div className="document-mode-heading" aria-hidden="true">View</div>
      <div className="document-mode-views" role="group" aria-label="View">
        {modes.map((candidate) => <button key={candidate} type="button" role="menuitemradio" aria-checked={candidate === mode}
          data-mode={candidate} title={`${DOCUMENT_MODE_HINTS[candidate]}${candidate === automatic ? " (this page opens this way by itself)" : ""}`}
          onClick={() => { close(true); if (candidate !== mode) onPick(candidate); }}>
          {DOCUMENT_MODE_LABELS[candidate]}
        </button>)}
      </div>
      <p className="document-mode-view-hint">{DOCUMENT_MODE_HINTS[mode]}{mode === automatic ? <span className="document-mode-auto" title="This page opens this way by itself">Automatic</span> : null}
        {mode !== "read" ? <kbd title="Switch between Write and Read">⌘E</kbd> : null}</p>
      {onAutomatic && automatic && automatic !== mode ? <button type="button" role="menuitem" data-mode={automatic} className="document-mode-reset"
        onClick={() => { close(true); onAutomatic(); }}>
        <span className="document-mode-dot" aria-hidden="true" />
        <span className="document-mode-name">Back to automatic</span>
        <span className="document-mode-hint">Open as {DOCUMENT_MODE_LABELS[automatic]} again, the way this page opens by itself</span>
      </button> : null}
      {onLearn || (review && review.count > 0) || onPlay ? <div className="document-mode-separator" role="separator" /> : null}
      {onLearn ? <button type="button" role="menuitem" data-mode="learn" onClick={() => { close(); onLearn(); }}>
        <span className="document-mode-dot" aria-hidden="true" />
        <span className="document-mode-name">Learn</span>
        <span className="document-mode-hint">This roadmap as a course, one step at a time</span>
      </button> : null}
      {review && review.count > 0 ? <button type="button" role="menuitem" data-mode="review" onClick={() => { close(); review.onOpen(); }}>
        <span className="document-mode-dot" aria-hidden="true" />
        <span className="document-mode-name">Review<span className="document-mode-count">{review.count}</span></span>
        <span className="document-mode-hint">This document's flashcards, one at a time</span>
      </button> : null}
      {onPlay ? <button type="button" role="menuitem" data-mode="play" onClick={() => { close(); onPlay(); }}>
        <span className="document-mode-dot" aria-hidden="true" />
        <span className="document-mode-name">Play</span>
        <span className="document-mode-hint">This document's questions as a game</span>
      </button> : null}
      {ai ? <>
        <div className="document-mode-separator" role="separator" />
        <div className="document-mode-heading" aria-hidden="true">AI</div>
        <button type="button" role="menuitemcheckbox" aria-checked={thinks} className="document-mode-ai-toggle"
          onClick={() => ai.onBehaviour(thinks ? "asks" : "thinks")}>
          <span className="document-mode-ai-text">
            <span className="document-mode-name">Thinks with you</span>
            <span className="document-mode-hint">{thinks ? "Enter after a paragraph: one question in the margin" : "Off: the AI only answers what you ask"}</span>
          </span>
          <span className="document-mode-switch-track" aria-hidden="true"><span /></span>
        </button>
        <div className="document-mode-stance-label" id={`${popupId}-stance`}>Its questions lean</div>
        <div className="document-mode-stance" role="group" aria-labelledby={`${popupId}-stance`}>
          {(["supportive", "neutral", "antagonistic"] as const).map((stance) => <button key={stance} type="button" role="menuitemradio"
            aria-checked={ai.stance === stance} onClick={() => ai.onStance(stance)}>
            {stance === "supportive" ? "Supportive" : stance === "neutral" ? "Neutral" : "Antagonistic"}
          </button>)}
        </div>
        {ai.onSettings ? <button type="button" role="menuitem" className="document-mode-ai-settings" onClick={() => { close(); ai.onSettings!(); }}>
          <span>AI settings…</span>{ai.shortcut ? <kbd title="Turns Thinks with you on or off">{ai.shortcut}</kbd> : null}
        </button> : null}
      </> : null}
    </div>, document.body) : null}
    {showNote && firstNote ? createPortal(<div ref={note} className="document-mode-note" role="status"
      style={notePosition ?? { left: -9999, top: 0, visibility: "hidden" }} data-mode={mode}>
      <p>{firstNote.text}</p>
      <div className="document-mode-note-actions">
        {firstNote.onKeepWrite ? <button type="button" onClick={firstNote.onKeepWrite}>Keep Write for this page</button> : null}
        <button type="button" className="is-primary" onClick={firstNote.onDone}>Got it</button>
      </div>
    </div>, document.body) : null}
  </div>;
}
