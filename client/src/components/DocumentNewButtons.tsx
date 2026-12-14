import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { isApplePlatform } from "../lib/workspaceViewShortcuts";
import { useOutsideDismiss } from "../lib/useOutsideDismiss";
import { MenuIcon } from "./menuIcons";
import "./DocumentNewButtons.css";

/** A margin note: a short thought pinned to a passage, in the page's margin. */
export function MarginNoteIcon({ size = 15 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
    <rect x="9.5" y="2.5" width="4" height="11" rx="1" /><path d="M2.5 4.5h5M2.5 8h5M2.5 11.5h3" />
  </svg>;
}

/** A side document: a new page beside this one. */
export function SideDocumentIcon({ size = 15 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
    <rect x="1.5" y="2.5" width="13" height="11" rx="1.5" /><path d="M8 2.5v11" />
  </svg>;
}

/** One row of the + menu. */
export interface CreateMenuItem {
  key: string;
  label: string;
  hint?: string;
  icon: ReactNode;
  shortcut?: string;
  /** The feature this row comes with, shown as a small tag so it's clear why it's there. */
  tag?: string;
  onSelect: () => void;
}

/**
 * The document header's + button: one place to add to this page (a margin note or a side document,
 * acting on the selection, else the caret's paragraph) or to make something new (a document, a board,
 * a roadmap, a lesson, an uploaded file). Rows for opt-in features only show while that feature is on.
 * Pressing it keeps the editor's selection and caret, so Margin note still knows which passage you meant.
 */
export default function DocumentCreateMenu({ onNote, onSideDocument, onNewDocument, onNewBoard, onNewRoadmap, onNewLesson, onUpload }: {
  onNote: () => void; onSideDocument: () => void; onNewDocument: () => void;
  onNewBoard?: () => void; onNewRoadmap?: () => void; onNewLesson?: () => void;
  onUpload: (files: File[]) => void;
}) {
  const mod = isApplePlatform() ? "⇧⌘" : "Ctrl+Shift+";
  const menuId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const upload = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ left: 8, top: 8 });
  useOutsideDismiss(open, () => setOpen(false), popup, trigger);
  const keep = (event: React.SyntheticEvent) => event.preventDefault();

  const page: CreateMenuItem[] = [
    { key: "note", label: "Margin note", hint: "Beside the selection or paragraph", icon: <MarginNoteIcon size={16} />, shortcut: `${mod}M`, onSelect: onNote },
    { key: "side", label: "Side document", hint: "A new page growing from this one", icon: <SideDocumentIcon size={16} />, shortcut: `${mod}D`, onSelect: onSideDocument },
  ];
  const fresh: CreateMenuItem[] = [
    { key: "document", label: "Document", icon: <MenuIcon name="document" />, onSelect: onNewDocument },
    ...onNewBoard ? [{ key: "board", label: "Board", hint: "A canvas to draw and arrange on", icon: <MenuIcon name="board" />, onSelect: onNewBoard }] : [],
    ...onNewRoadmap ? [{ key: "roadmap", label: "Roadmap", hint: "A course to learn a topic", icon: <MenuIcon name="roadmap" />, tag: "Roadmaps", onSelect: onNewRoadmap }] : [],
    ...onNewLesson ? [{ key: "lesson", label: "Lesson", hint: "To read in the language you're learning", icon: <MenuIcon name="lesson" />, tag: "Language", onSelect: onNewLesson }] : [],
  ];

  function close(restoreFocus = false) {
    setOpen(false);
    if (restoreFocus) trigger.current?.focus();
  }

  useLayoutEffect(() => {
    if (!open) return;
    function place() {
      const bounds = trigger.current?.getBoundingClientRect();
      if (!bounds) return;
      const width = popup.current?.offsetWidth || 300;
      const height = popup.current?.offsetHeight || 360;
      const below = bounds.bottom + 6;
      setPosition({
        left: Math.max(8, Math.min(bounds.right - width, window.innerWidth - width - 8)),
        top: Math.max(8, below + height <= window.innerHeight - 8 ? below : bounds.top - height - 6),
      });
    }
    place();
    popup.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus({ preventScroll: true });
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [open]);

  function onMenuKeyDown(event: React.KeyboardEvent) {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(true); return; }
    if (event.key === "Tab") { close(); return; }
    const items = [...(popup.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === "ArrowDown" ? (index + 1) % items.length : event.key === "ArrowUp" ? (index - 1 + items.length) % items.length
      : event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : -1;
    if (next < 0) return;
    event.preventDefault();
    items[next]?.focus();
  }

  const row = (item: CreateMenuItem) => <button key={item.key} type="button" role="menuitem" className={`document-create-item is-${item.key}`}
    onPointerDown={keep} onMouseDown={keep} onClick={() => { close(); item.onSelect(); }}>
    <span className="document-create-icon">{item.icon}</span>
    <span className="document-create-text"><span>{item.label}</span>{item.hint ? <small>{item.hint}</small> : null}</span>
    {item.shortcut ? <kbd>{item.shortcut}</kbd> : item.tag ? <span className="document-create-tag">{item.tag}</span> : null}
  </button>;

  return <div className="document-create">
    <button ref={trigger} type="button" className="document-create-trigger" aria-label="Create" title="Add a note or side document, or make something new"
      aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined}
      onPointerDown={keep} onMouseDown={keep} onClick={() => open ? close(true) : setOpen(true)}
      onKeyDown={(event) => { if (event.key === "ArrowDown") { event.preventDefault(); setOpen(true); } }}>
      <MenuIcon name="plus" />
    </button>
    <input ref={upload} hidden multiple type="file" aria-hidden="true" tabIndex={-1} onChange={(event) => {
      const files = [...event.currentTarget.files ?? []];
      event.currentTarget.value = "";
      if (files.length) onUpload(files);
    }} />
    {open ? createPortal(<div ref={popup} id={menuId} role="menu" aria-label="Create" tabIndex={-1} className="document-create-menu"
      style={position} onKeyDown={onMenuKeyDown}>
      <div className="document-create-heading" aria-hidden="true">Add to this page</div>
      {page.map(row)}
      <div className="document-create-separator" role="separator" />
      <div className="document-create-heading" aria-hidden="true">New</div>
      {fresh.map(row)}
      <div className="document-create-separator" role="separator" />
      {row({ key: "upload", label: "Upload file…", hint: "PDF, image, HTML or any file", icon: <MenuIcon name="upload" />, onSelect: () => upload.current?.click() })}
    </div>, document.body) : null}
  </div>;
}
