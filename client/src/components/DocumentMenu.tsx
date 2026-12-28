import { useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Conversation, ConversationGroup } from "../types";
import { getConversationGroupId } from "../lib/conversationGroups";
import { useOutsideDismiss } from "../lib/useOutsideDismiss";
import { useSuggestedDocumentTitle } from "../lib/documentTitleSuggestion";
import { readDocumentViewMode, saveDocumentViewMode } from "../lib/documentEditorPreference";
import { saveAuthorshipMode, saveAuthorshipOnlyMine, useAuthorshipMode, type AuthorshipMode } from "../lib/documentAuthorship";
import { ConversationGroupPickerContext } from "./ConversationGroupControls";
import GroupPickerModal from "./GroupPickerModal";
import SpacePickerModal from "./SpacePickerModal";
import { SpaceMenuContext } from "./Spaces";
import { useMobileKeyboard } from "./MobileKeyboard";
import "./DocumentMenu.css";
import { MarginNoteIcon, SideDocumentIcon } from "./DocumentNewButtons";
import { isApplePlatform } from "../lib/workspaceViewShortcuts";
import { DEFAULT_SHORTCUTS, SHORTCUT_COUNT, noteMenuUse, openMenuRow, type MenuShortcut } from "../lib/documentMenuUsage";
import { MenuIcon, type MenuIconName } from "./menuIcons";
import { DOCUMENT_MODE_HINTS, DOCUMENT_MODE_LABELS, type DocumentMode } from "../lib/documentModes";
import PublishDocumentDialog from "./PublishDocumentDialog";

export interface DocumentMenuProps {
  conversation: Conversation;
  pinned?: boolean;
  familyPinned?: boolean;
  minimized?: boolean;
  /** Not open in the workspace; Open replaces Restore. */
  closed?: boolean;
  onTogglePin?: (id: string) => void;
  onTogglePinScope?: (id: string) => void;
  onMinimize?: (id: string) => void;
  onClose?: (id: string) => void;
  onRestore?: (id: string) => void;
  /** A margin note on the selection, the caret's paragraph or the whole page. */
  onNewMarginNote?: (id: string) => void;
  /** A side document from the selection, the caret's paragraph or the whole page. */
  onNewSideDocument?: (id: string) => void;
  /** Opens the Ask about this note chat beside the document. */
  onAskAboutNote?: (id: string) => void;
  /** Turns a margin note into a side document of its own. */
  onMoveToSideDocument?: (id: string) => void;
  onMoveToMargin?: (id: string) => void;
  /** A note in the margin: open it beside its page. */
  onOpenBeside?: (id: string) => void;
  /** A note opened beside its page: put it back in the margin, level with its passage. */
  onPutBackInMargin?: (id: string) => void;
  /** Keep this document out of every AI request and connected app, or let AI read it again. */
  onToggleHiddenFromAI?: (id: string) => void;
  /**
   * What connected apps may edit here (spec §3): null for only lines you didn't
   * write, "locked" for nothing (they can still add to the end), "open" for any
   * line. Only settable here, never by an app.
   */
  onSetAgentEdit?: (id: string, policy: "locked" | "open" | null) => void;
  /** AI drafts a roadmap that builds on this document; it appears on the map beside it. */
  onMakeRoadmap?: (id: string) => void;
  /** Show the map around this document (a roadmap's own document turns the roadmap on). */
  onShowOnMap?: (id: string) => void;
  /** Show the document as one full-page canvas (frontmatter type "board"). */
  onToggleBoard?: (id: string) => void;
  /** Cards written in this document and its notes; the menu offers a review when there are any. */
  flashcardCount?: number;
  onReviewFlashcards?: (id: string) => void;
  /** Have the AI suggest flashcards from this document. */
  onMakeFlashcards?: (id: string) => void;
  /** Open the claims view, where the document's claims are checked against the vault (Ratchet). */
  onCheckClaims?: (id: string) => void;
  maximized?: boolean;
  onToggleMaximize?: (id: string) => void;
  onRename?: (id: string, title: string) => void;
  /** Desktop app with its own vault folder: show this document's file in Finder or Explorer. */
  onRevealInFolder?: (id: string) => void;
  /** Offers Publish to web: a public link anyone can read and edit the page at. Only for pages in the cloud vault. */
  canPublish?: boolean;
  /** Opens Version history: earlier versions of this document to compare and restore. */
  onVersionHistory?: (id: string) => void;
  /** Reads the document aloud, with a player at the bottom of the screen; `readingAloud` when it already is. */
  onReadAloud?: (id: string) => void;
  readingAloud?: boolean;
  /** What that item says here: "Reveal in Finder" on a Mac, "Show in File Explorer" on Windows. */
  revealLabel?: string;
  groups?: Record<string, ConversationGroup>;
  onAssignGroup?: (conversationId: string, groupId: string | null) => void;
  className?: string;
  onFocusFallback?: () => void;
  /**
   * The quiet page has no row above its text, so how the page shows (Live Preview, Source,
   * Reading) and who wrote which lines are chosen here.
   */
  pageView?: boolean;
  /** Opens Settings → Features, at the end of the menu. */
  onMoreFeatures?: () => void;
  /** Language learning on this page: tap a word to see what it means. */
  languageLearning?: { on: boolean; onToggle: (on: boolean) => void };
  /**
   * The document has its own mode button (Write, Read, Language, Board), so Page view offers only
   * how Write shows its Markdown, and picking one switches the document to Write.
   */
  onPickWritingView?: () => void;
  /**
   * Write, Read and the document's other modes, chosen here. On a phone with the map up, the header puts its mode
   * button away: it crowded the row, and it changes a page the map is covering (Jon 12-28).
   */
  viewModes?: { current: DocumentMode; offered: readonly DocumentMode[]; onPick: (mode: DocumentMode) => void };
  /** The document's header already shows Ask AI, Map, Read aloud and Full screen, so the menu leaves them out. */
  actionsInHeader?: boolean;
  /** A phone's top row has no room for Read aloud and Full screen, so its ⋯ menu keeps them. */
  menuKeepsListen?: boolean;
}

const PAGE_MODES = [
  { mode: "live", label: "Live Preview", title: "Markdown shows on the line you're editing" },
  { mode: "source", label: "Source", title: "The Markdown file as saved" },
  { mode: "reading", label: "Reading", title: "Rendered, not editable (⌘E)" },
] as const;
const AUTHORSHIP_MODES: Array<{ mode: AuthorshipMode; label: string; title: string }> = [
  { mode: "mine", label: "Mark my lines", title: "Mark the lines you wrote" },
  { mode: "blame", label: "Who wrote each line", title: "Label who wrote each run of lines, and when" },
];

const AGENT_EDIT_OPTIONS: Array<{ policy: "locked" | "open" | null; label: string; short: string; title: string }> = [
  { policy: null, label: "Only what I didn't write", short: "Not my lines", title: "Apps may update lines an AI, an app or an import wrote, never yours. They can never remove anything." },
  { policy: "locked", label: "Locked", short: "Locked", title: "Apps may only add to the end of this document." },
  { policy: "open", label: "Open", short: "Open", title: "Apps may update any line here, including yours. They can never remove anything." },
];

/** The same document actions are available from its tab and its reading pane. */
export default function DocumentMenu({ conversation, pinned = false, familyPinned = false, minimized = false, closed = false,
  onTogglePin, onTogglePinScope, onMinimize, onClose, onRestore, onNewMarginNote, onNewSideDocument, onAskAboutNote, onMoveToSideDocument, onMoveToMargin, onOpenBeside, onPutBackInMargin, onToggleHiddenFromAI, onSetAgentEdit, onMakeRoadmap, onShowOnMap, onToggleBoard, flashcardCount = 0, onReviewFlashcards, onMakeFlashcards, onCheckClaims, maximized = false, onToggleMaximize, onRename, onRevealInFolder, canPublish = false, onVersionHistory, onReadAloud, readingAloud = false, revealLabel = "Reveal in Finder", groups = {}, onAssignGroup, className = "", onFocusFallback, pageView = false, languageLearning, onPickWritingView, viewModes, onMoreFeatures, actionsInHeader = false, menuKeepsListen = false }: DocumentMenuProps) {
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const [groupOpen, setGroupOpen] = useState(false);
  const [agentEditOpen, setAgentEditOpen] = useState(false);
  const [spacesOpen, setSpacesOpen] = useState(false);
  const [pageViewOpen, setPageViewOpen] = useState(false);
  /** The second page of the menu: the less common actions. */
  const [more, setMore] = useState(false);
  /** The learned shortcut row, settled each time the menu opens so it never changes while it's open. */
  const [rowKeys, setRowKeys] = useState<MenuShortcut[]>(() => [...DEFAULT_SHORTCUTS]);
  useEffect(() => { if (open) setRowKeys(openMenuRow()); }, [open]);
  const phone = useMobileKeyboard().mobile;
  const mod = isApplePlatform() ? "⇧⌘" : "Ctrl⇧";
  const authorship = useAuthorshipMode();
  const spaceActions = useContext(SpaceMenuContext);
  const [renameOpen, setRenameOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const returnedFocus = useRef(false);
  const focusFallback = useRef(onFocusFallback);
  focusFallback.current = onFocusFallback;
  const groupPicker = useContext(ConversationGroupPickerContext);
  const title = conversation.title || "Untitled document";
  const groupId = getConversationGroupId(groups, conversation.id);
  const groupName = groupId ? groups[groupId].name : "Ungrouped";

  function close(restoreFocus = false) {
    returnedFocus.current = restoreFocus;
    if (restoreFocus) trigger.current?.focus();
    setOpen(false);
  }

  useEffect(() => {
    const element = trigger.current;
    return () => {
      // Pin visibility and minimize actions can remove the originating pane.
      // Run after React has attached the remaining controls for the new layout.
      if (returnedFocus.current) queueMicrotask(() => {
        if (!element?.isConnected) focusFallback.current?.();
      });
    };
  }, []);

  useEffect(() => { if (!open) { returnedFocus.current = false; setAgentEditOpen(false); setPageViewOpen(false); setMore(false); } }, [open]);
  useOutsideDismiss(open, () => close(), menu, trigger);

  useEffect(() => {
    if (!open) return;
    function positionMenu() {
      const bounds = trigger.current?.getBoundingClientRect();
      if (!bounds) return;
      const height = menu.current?.offsetHeight || 48;
      const width = menu.current?.offsetWidth || 224;
      setPosition({
        left: Math.max(8, Math.min(bounds.right - width, window.innerWidth - width - 8)),
        top: bounds.bottom + height + 8 <= window.innerHeight ? bounds.bottom + 6 : Math.max(8, bounds.top - height - 6),
      });
    }
    function escape(event: globalThis.KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      close(true);
    }
    positionMenu();
    menu.current?.querySelector<HTMLButtonElement>('[role^="menuitem"]:not(:disabled)')?.focus();
    window.addEventListener("resize", positionMenu);
    window.addEventListener("scroll", positionMenu, true);
    document.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("resize", positionMenu);
      window.removeEventListener("scroll", positionMenu, true);
      document.removeEventListener("keydown", escape);
    };
  }, [open, more]);


  const hasMore = Boolean(onAssignGroup || onRevealInFolder || spaceActions || onMakeFlashcards || onMakeRoadmap
    || onCheckClaims || onToggleBoard || onToggleHiddenFromAI || onSetAgentEdit || pageView || onMoreFeatures || (onMinimize && phone && !minimized));

  function action(callback: ((id: string) => void) | undefined) {
    close(true);
    callback?.(conversation.id);
  }

  /** An action that counts toward the learned shortcut row. */
  function use(key: MenuShortcut, callback: ((id: string) => void) | undefined) {
    noteMenuUse(key);
    action(callback);
  }

  function openRename() {
    close(true); setRenameOpen(true);
  }

  // The shortcut row, as settled when the menu opened; only actions this document offers, topped up from the defaults.
  const shortcutChoices: Partial<Record<MenuShortcut, { icon: MenuIconName; short: string; title: string; run: () => void }>> = {
    ...onReadAloud && (!actionsInHeader || menuKeepsListen) ? { readAloud: { icon: "speaker" as const, short: readingAloud ? "Stop" : "Read aloud", title: readingAloud ? "Stop reading aloud" : "Read this document aloud", run: () => use("readAloud", onReadAloud) } } : {},
    ...onShowOnMap && !actionsInHeader ? { map: { icon: "map" as const, short: "Map", title: "Show the map around this document (⌘G)", run: () => use("map", onShowOnMap) } } : {},
    ...onVersionHistory ? { history: { icon: "history" as const, short: "History", title: "Version history", run: () => use("history", onVersionHistory) } } : {},
    ...onToggleMaximize && (!actionsInHeader || menuKeepsListen) ? { fullScreen: { icon: maximized ? "exitFullScreen" as const : "fullScreen" as const, short: maximized ? "Exit" : "Full screen", title: maximized ? "Leave full screen" : "Full screen", run: () => use("fullScreen", onToggleMaximize) } } : {},
    ...onTogglePin ? { pin: { icon: "pin" as const, short: pinned ? "Unpin" : "Pin", title: pinned ? "Unpin document" : "Pin document", run: () => use("pin", onTogglePin) } } : {},
    ...onRename ? { rename: { icon: "rename" as const, short: "Rename", title: "Rename document", run: () => { noteMenuUse("rename"); openRename(); } } } : {},
    ...onMinimize && !phone && !minimized ? { minimize: { icon: "minimize" as const, short: "Minimize", title: "Minimize document", run: () => use("minimize", onMinimize) } } : {},
    ...onClose ? { close: { icon: "close" as const, short: "Close", title: "Close document", run: () => use("close", onClose) } } : {},
    ...onAskAboutNote && !actionsInHeader ? { ask: { icon: "ask" as const, short: "Ask", title: "Ask about this", run: () => use("ask", onAskAboutNote) } } : {},
    ...onReviewFlashcards && flashcardCount > 0 ? { review: { icon: "cards" as const, short: "Review", title: "Review cards", run: () => use("review", onReviewFlashcards) } } : {},
  };
  const shortcutRow = [...new Set([...rowKeys, ...DEFAULT_SHORTCUTS, ...Object.keys(shortcutChoices) as MenuShortcut[]])]
    .filter((key) => shortcutChoices[key]).slice(0, SHORTCUT_COUNT).map((key) => ({ key, ...shortcutChoices[key]! }));

  return <>
    <button ref={trigger} type="button" className={`document-menu-trigger ${className}`.trim()} draggable={false}
      aria-label={`Options for ${title}`} title={`Options for ${title}`} aria-haspopup="menu" aria-expanded={open}
      aria-controls={open ? menuId : undefined}
      onClick={(event) => { event.stopPropagation(); if (open) close(true); else setOpen(true); }}>
      <svg viewBox="0 0 20 20" aria-hidden="true" fill="currentColor"><circle cx="10" cy="4" r="1.6"/><circle cx="10" cy="10" r="1.6"/><circle cx="10" cy="16" r="1.6"/></svg>
    </button>
    {open ? createPortal(<div ref={menu} id={menuId} role="menu" className="document-menu"
      aria-label={`Options for ${title}`} style={{ left: position.left, top: position.top }}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
          event.preventDefault();
          event.stopPropagation();
          const items = [...(menu.current?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]:not(:disabled)') ?? [])];
          const currentIndex = Math.max(0, items.findIndex((item) => item === document.activeElement));
          const nextIndex = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
            : (currentIndex + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
          items[nextIndex]?.focus();
        }
        if (event.key === "Tab") close(true);
      }}>
      {/* The menu opens on a row of up to four big shortcuts learned from what you use, then the same short list in a
          fixed order (This document, Window). The row holds copies, so nothing in the list ever moves.
          Making things lives in the header's + menu; organizing, AI access and page view wait under More. */}
      {!more ? <>
      {shortcutRow.length >= 2 ? <div role="group" aria-label="Your shortcuts" className="document-menu-shortcuts">
        {shortcutRow.map((item) => <button key={item.key} type="button" role="menuitem" className="document-menu-shortcut" data-shortcut={item.key}
          title={item.title} onClick={item.run}>
          <MenuIcon name={item.icon} size={18} /><span>{item.short}</span>
        </button>)}
      </div> : null}
      {viewModes ? <MenuSection label="View mode">
        {viewModes.offered.map((mode) => <button key={mode} type="button" role="menuitemradio" aria-checked={mode === viewModes.current} className="document-menu-item"
          title={DOCUMENT_MODE_HINTS[mode]} onClick={() => { close(true); if (mode !== viewModes.current) viewModes.onPick(mode); }}>
          <span>{DOCUMENT_MODE_LABELS[mode]}</span><span className="document-menu-check" aria-hidden="true">{mode === viewModes.current ? "✓" : ""}</span>
        </button>)}
      </MenuSection> : null}
      {/* Notes and boards have no + in their header, so adding to them stays here. */}
      {onNewMarginNote || onNewSideDocument ? <div role="group" className="document-menu-section">
        {onNewMarginNote ? <button type="button" role="menuitem" className="document-menu-new document-menu-item"
          title="A quick thought beside the selected passage, or the paragraph you're in."
          onClick={() => action(onNewMarginNote)}>
          <MarginNoteIcon size={16} /><span>New margin note</span>{phone ? null : <kbd>{mod}M</kbd>}
        </button> : null}
        {onNewSideDocument ? <button type="button" role="menuitem" className="document-menu-new is-side document-menu-item"
          title="A new page that grows from this one, from the selected passage or the paragraph you're in."
          onClick={() => action(onNewSideDocument)}>
          <SideDocumentIcon size={16} /><span>New side document</span>{phone ? null : <kbd>{mod}D</kbd>}
        </button> : null}
      </div> : null}
      {onOpenBeside || onPutBackInMargin || (onAskAboutNote && !actionsInHeader) || onMoveToSideDocument || onMoveToMargin ? <div role="group" className="document-menu-section">
        {onOpenBeside ? <button type="button" role="menuitem" className="document-menu-item" title="Open this note beside its page, wider. It stays the same note."
          onClick={() => action(onOpenBeside)}><MenuIcon name="beside" /><span>Open beside</span></button> : null}
        {onPutBackInMargin ? <button type="button" role="menuitem" className="document-menu-item" title="Put this note back in its page's margin, beside its passage."
          onClick={() => action(onPutBackInMargin)}><MarginNoteIcon size={16} /><span>Put back in margin</span></button> : null}
        {onAskAboutNote && !actionsInHeader ? <button type="button" role="menuitem" className="document-menu-item" onClick={() => use("ask", onAskAboutNote)}><MenuIcon name="ask" /><span>Ask…</span></button> : null}
        {onMoveToSideDocument ? <button type="button" role="menuitem" className="document-menu-item" title="Open this note as its own document beside the one it's on. It keeps its text and its link to the passage."
          onClick={() => action(onMoveToSideDocument)}><SideDocumentIcon size={16} /><span>Turn into side document</span></button> : null}
        {onMoveToMargin ? <button type="button" role="menuitem" className="document-menu-item" title="Put this document back in the margin of the one it came from, beside its passage. It keeps its text."
          onClick={() => action(onMoveToMargin)}><MarginNoteIcon size={16} /><span>Move to margin</span></button> : null}
      </div> : null}
      {onTogglePin || onRename || onVersionHistory || canPublish || (onReviewFlashcards && flashcardCount > 0) || (!actionsInHeader && (onReadAloud || onShowOnMap || onToggleMaximize)) || (menuKeepsListen && (onReadAloud || onToggleMaximize)) ? <MenuSection label="This document">
        {/* Pages show Ask AI, Map, Read aloud and Full screen in their header; a note's menu keeps them here. */}
        {(!actionsInHeader || menuKeepsListen) && onReadAloud ? <button type="button" role="menuitem" className="document-menu-item" title={readingAloud ? "Close the player and stop reading this document aloud." : "Have this document read to you, with play, pause and skip buttons at the bottom of the screen."}
          onClick={() => use("readAloud", onReadAloud)}><MenuIcon name="speaker" /><span>{readingAloud ? "Stop reading aloud" : "Read aloud"}</span></button> : null}
        {!actionsInHeader && onShowOnMap ? <button type="button" role="menuitem" className="document-menu-item" title="Show the map around this document, beside it (⌘G)."
          onClick={() => use("map", onShowOnMap)}><MenuIcon name="map" /><span>Show on map</span>{phone ? null : <kbd>{isApplePlatform() ? "⌘G" : "Ctrl+G"}</kbd>}</button> : null}
        {(!actionsInHeader || menuKeepsListen) && onToggleMaximize ? <button type="button" role="menuitem" className="document-menu-item" onClick={() => use("fullScreen", onToggleMaximize)}>
          <MenuIcon name={maximized ? "exitFullScreen" : "fullScreen"} /><span>{maximized ? "Leave full screen" : "Full screen"}</span>
        </button> : null}
        {onReviewFlashcards && flashcardCount > 0 ? <button type="button" role="menuitem" className="document-menu-item"
          title="Study the flashcards written in this document and its notes."
          onClick={() => use("review", onReviewFlashcards)}>
          <MenuIcon name="cards" /><span>Review cards</span>
          <span className="document-menu-group-name">{flashcardCount}</span>
        </button> : null}
        {onTogglePin ? <button type="button" role="menuitem" className="document-menu-item" onClick={() => use("pin", onTogglePin)}>
          <MenuIcon name="pin" /><span>{pinned ? "Unpin document" : "Pin document"}</span>
        </button> : null}
        {pinned ? <button type="button" role="menuitemcheckbox" aria-checked={!familyPinned} disabled={!onTogglePinScope}
          title="When off, show this pane only with this main document and its side documents."
          onClick={() => action(onTogglePinScope)}>
          <span>Keep visible across documents</span>
          <span className="document-menu-check" aria-hidden="true">{familyPinned ? "" : "✓"}</span>
        </button> : null}
        {onRename ? <button type="button" role="menuitem" className="document-menu-item" aria-haspopup="dialog" onClick={() => { noteMenuUse("rename"); openRename(); }}>
          <MenuIcon name="rename" /><span>Rename document</span></button> : null}
        {onVersionHistory ? <button type="button" role="menuitem" className="document-menu-item" title="See earlier versions of this document and restore one."
          onClick={() => use("history", onVersionHistory)}><MenuIcon name="history" /><span>Version history</span></button> : null}
        {canPublish ? <button type="button" role="menuitem" className="document-menu-item" aria-haspopup="dialog"
          title="Make a public link anyone you share it with can read and write on."
          onClick={() => { close(true); setPublishOpen(true); }}><MenuIcon name="globe" /><span>Publish to web…</span></button> : null}
      </MenuSection> : null}
      {(onMinimize && !phone && !minimized) || onRestore && (minimized || closed) || onClose ? <MenuSection label="Window">
        {!minimized && onMinimize && !phone
          ? <button type="button" role="menuitem" className="document-menu-item" onClick={() => use("minimize", onMinimize)}><MenuIcon name="minimize" /><span>Minimize document</span></button> : null}
        {minimized && onRestore ? <button type="button" role="menuitem" className="document-menu-item" onClick={() => action(onRestore)}><MenuIcon name="restore" /><span>Restore document</span></button> : null}
        {closed && onRestore ? <button type="button" role="menuitem" className="document-menu-item" onClick={() => action(onRestore)}><MenuIcon name="restore" /><span>Open document</span></button> : null}
        {onClose ? <button type="button" role="menuitem" className="document-menu-item" onClick={() => use("close", onClose)}><MenuIcon name="close" /><span>Close document</span></button> : null}
      </MenuSection> : null}
      {hasMore ? <div role="group" className="document-menu-section">
        <button type="button" role="menuitem" className="document-menu-group-setting document-menu-more" aria-haspopup="menu"
          title="Make, organize, view and AI" onClick={() => setMore(true)}>
          <span>More</span><span aria-hidden="true">›</span>
        </button>
      </div> : null}
      </> : <>
      <div role="group" className="document-menu-section">
        <button type="button" role="menuitem" className="document-menu-back" onClick={() => setMore(false)}>
          <span aria-hidden="true">‹</span><span>More</span>
        </button>
      </div>
      {onMakeFlashcards || onMakeRoadmap ? <MenuSection label="Make">
        {onMakeFlashcards ? <button type="button" role="menuitem" title="The AI suggests flashcards from this document; you choose which to add."
          onClick={() => action(onMakeFlashcards)}>Flashcards…</button> : null}
        {onMakeRoadmap ? <button type="button" role="menuitem" title="AI drafts a roadmap that builds on this document. It appears on the map, and you edit it there."
          onClick={() => action(onMakeRoadmap)}>Roadmap…</button> : null}
      </MenuSection> : null}
      {onAssignGroup || spaceActions || onRevealInFolder || (onMinimize && phone && !minimized) ? <MenuSection label="Organize">
        {onAssignGroup ? <button type="button" role="menuitem" className="document-menu-group-setting"
          aria-label={`Group for ${title}: ${groupName}`} aria-haspopup="dialog"
          onClick={() => { close(true); setGroupOpen(true); }}>
          <span>Group</span><span className="document-menu-group-name" title={groupName}>{groupName}</span><span aria-hidden="true">›</span>
        </button> : null}
        {spaceActions ? <button type="button" role="menuitem" className="document-menu-group-setting" aria-haspopup="dialog"
          title="Keep this document, with its side documents and notes, in a space you can come back to."
          onClick={() => { close(true); setSpacesOpen(true); }}>
          <span>Add to space</span>
          <span className="document-menu-group-name">{spaceActions.spaces.filter((space) => spaceActions.isIn(space.id, conversation.id)).map((space) => space.name).join(", ")}</span>
          <span aria-hidden="true">›</span>
        </button> : null}
        {onRevealInFolder ? <button type="button" role="menuitem" title="Show this document's file in your vault folder."
          onClick={() => action(onRevealInFolder)}>{revealLabel}</button> : null}
        {!minimized && onMinimize && phone
          ? <button type="button" role="menuitem" onClick={() => action(onMinimize)}>Minimize</button> : null}
      </MenuSection> : null}
      {pageView || onToggleBoard ? <MenuSection label="View">
        {pageView ? <>
          <button type="button" role="menuitem" className="document-menu-group-setting" aria-expanded={pageViewOpen}
            title="How this page shows its Markdown, and whether it marks who wrote what."
            onClick={() => setPageViewOpen((value) => !value)}>
            <span>Page view</span>
            <span className="document-menu-group-name">{languageLearning?.on ? "Language" : PAGE_MODES.find((option) => option.mode === readDocumentViewMode())!.label}</span>
            <span aria-hidden="true">{pageViewOpen ? "⌄" : "›"}</span>
          </button>
          {pageViewOpen ? <div role="group" aria-label="Page view" className="document-menu-choices">
            {PAGE_MODES.filter((option) => !onPickWritingView || option.mode !== "reading").map((option) => {
              const checked = !languageLearning?.on && readDocumentViewMode() === option.mode;
              return <button key={option.mode} type="button" role="menuitemradio" aria-checked={checked}
                title={option.title} onClick={() => { close(true); if (languageLearning?.on) languageLearning.onToggle(false); saveDocumentViewMode(option.mode); onPickWritingView?.(); }}>
                <span>{option.label}</span>
                <span className="document-menu-check" aria-hidden="true">{checked ? "✓" : ""}</span>
              </button>;
            })}
            {languageLearning ? <button type="button" role="menuitemradio" aria-checked={languageLearning.on}
              title="Tap, click or select text to see what it means" onClick={() => { close(true); languageLearning.onToggle(!languageLearning.on); }}>
              <span>Language learning</span>
              <span className="document-menu-check" aria-hidden="true">{languageLearning.on ? "✓" : ""}</span>
            </button> : null}
            {AUTHORSHIP_MODES.map((option) => <button key={option.mode} type="button" role="menuitemcheckbox" aria-checked={authorship.mode === option.mode}
              title={option.title} onClick={() => { close(true); saveAuthorshipMode(authorship.mode === option.mode ? "off" : option.mode); }}>
              <span>{option.label}</span>
              <span className="document-menu-check" aria-hidden="true">{authorship.mode === option.mode ? "✓" : ""}</span>
            </button>)}
            {authorship.onlyMine ? <button type="button" role="menuitemcheckbox" aria-checked title="Show every line again"
              onClick={() => { close(true); saveAuthorshipOnlyMine(false); }}>
              <span>Only my lines</span><span className="document-menu-check" aria-hidden="true">✓</span>
            </button> : null}
          </div> : null}
        </> : null}
        {onToggleBoard ? <button type="button" role="menuitemcheckbox" aria-checked={conversation.nodeType === "board"}
          title="Show this document as one full-page canvas. Its first drawing becomes the board; its text stays below."
          onClick={() => action(onToggleBoard)}>
          <span>Board</span>
          <span className="document-menu-check" aria-hidden="true">{conversation.nodeType === "board" ? "✓" : ""}</span>
        </button> : null}
      </MenuSection> : null}
      {onCheckClaims || onToggleHiddenFromAI || onSetAgentEdit ? <MenuSection label="AI">
        {onCheckClaims ? <button type="button" role="menuitem" title="Find the claims this document makes and check each against your other notes."
          onClick={() => action(onCheckClaims)}>Check claims…</button> : null}
        {onToggleHiddenFromAI ? <button type="button" role="menuitemcheckbox" aria-checked={conversation.hiddenFromAI === true}
          title="AI and connected apps can't read a hidden document, even when you search your whole workspace."
          onClick={() => action(onToggleHiddenFromAI)}>
          <span>Hide from AI</span>
          <span className="document-menu-check" aria-hidden="true">{conversation.hiddenFromAI ? "✓" : ""}</span>
        </button> : null}
        {onSetAgentEdit ? <>
          <button type="button" role="menuitem" className="document-menu-group-setting" aria-expanded={agentEditOpen}
            aria-label={`Agent editing: ${AGENT_EDIT_OPTIONS.find((option) => option.policy === (conversation.agentEdit ?? null))!.label}`}
            title="What connected apps, such as Claude or ChatGPT, may change in this document."
            onClick={() => setAgentEditOpen((value) => !value)}>
            <span>Agent editing</span>
            <span className="document-menu-group-name">{AGENT_EDIT_OPTIONS.find((option) => option.policy === (conversation.agentEdit ?? null))!.short}</span>
            <span aria-hidden="true">{agentEditOpen ? "⌄" : "›"}</span>
          </button>
          {agentEditOpen ? <div role="group" aria-label="Agent editing" className="document-menu-choices">
            {AGENT_EDIT_OPTIONS.map((option) => <button key={option.short} type="button" role="menuitemradio"
              aria-checked={(conversation.agentEdit ?? null) === option.policy} title={option.title}
              onClick={() => { close(true); onSetAgentEdit(conversation.id, option.policy); }}>
              <span>{option.label}</span>
              <span className="document-menu-check" aria-hidden="true">{(conversation.agentEdit ?? null) === option.policy ? "✓" : ""}</span>
            </button>)}
          </div> : null}
        </> : null}
      </MenuSection> : null}
      {onMoreFeatures ? <div role="group" className="document-menu-section document-menu-footer">
        <button type="button" role="menuitem" className="document-menu-more-features" title="Turn on more tools in Settings → Features"
          onClick={() => { close(); onMoreFeatures(); }}>More features…</button>
      </div> : null}
      </>}
    </div>, document.body) : null}
    {renameOpen && onRename ? <RenameDocumentDialog conversation={conversation} onRename={(nextTitle) => onRename(conversation.id, nextTitle)}
      onClose={() => setRenameOpen(false)} returnFocus={trigger.current} onFocusFallback={() => focusFallback.current?.()} /> : null}
    {publishOpen ? <PublishDocumentDialog documentId={conversation.id} title={title} onClose={() => setPublishOpen(false)} returnFocus={trigger.current} /> : null}
    {groupOpen && onAssignGroup ? <GroupPickerModal isOpen groups={groups} currentGroupId={groupId}
      suggestion={groupPicker.getSuggestion?.(conversation.id)} isSuggesting={groupPicker.isSuggesting} status={groupPicker.status}
      onSelect={(id) => onAssignGroup(conversation.id, id)}
      onCreate={groupPicker.onCreateAndAssign ? (name) => groupPicker.onCreateAndAssign?.(conversation.id, name) : undefined}
      onClose={() => setGroupOpen(false)} /> : null}
    {spacesOpen && spaceActions ? <SpacePickerModal isOpen documentTitle={title} spaces={spaceActions.spaces}
      isIn={(spaceId) => spaceActions.isIn(spaceId, conversation.id)}
      onToggle={(spaceId) => spaceActions.onToggle(spaceId, conversation.id)}
      onCreate={(name) => spaceActions.onCreateWith(conversation.id, name)}
      onClose={() => setSpacesOpen(false)} /> : null}
  </>;
}

/** A titled block of the More page: a small heading over a few related actions. */
function MenuSection({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  return <div role="group" aria-labelledby={id} className="document-menu-section">
    <div id={id} className="document-menu-heading" aria-hidden="true">{label}</div>
    {children}
  </div>;
}

/** The Rename document dialog, from the ⋯ menu or the pencil beside a document's title. */
export function RenameDocumentDialog({ conversation, onRename, onClose, returnFocus, onFocusFallback }: {
  conversation: Conversation;
  onRename: (title: string) => void;
  onClose: () => void;
  /** Gets focus back when the dialog closes, if it is still on the page. */
  returnFocus?: HTMLElement | null;
  onFocusFallback?: () => void;
}) {
  const [renameTitle, setRenameTitle] = useState(conversation.title);
  const renameDialog = useRef<HTMLFormElement>(null);
  const renameInput = useRef<HTMLInputElement>(null);
  const renameInputId = useId();
  const renameHintId = useId();
  const suggestedTitle = useSuggestedDocumentTitle({ conversationId: conversation.id, open: true,
    value: renameTitle, setValue: setRenameTitle, input: renameInput });
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const focusBack = useRef({ returnFocus, onFocusFallback });
  focusBack.current = { returnFocus, onFocusFallback };

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    renameInput.current?.focus();
    renameInput.current?.select();
    function handleKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        closeRef.current();
      } else if (event.key === "Tab") {
        const controls = [...(renameDialog.current?.querySelectorAll<HTMLElement>('input, button:not(:disabled)') ?? [])];
        const first = controls[0], last = controls.at(-1);
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    }
    function keepFocusInside(event: FocusEvent) {
      if (event.target instanceof Node && !renameDialog.current?.contains(event.target)) renameInput.current?.focus();
    }
    document.addEventListener("keydown", handleKeyDown, true);
    document.addEventListener("focusin", keepFocusInside);
    return () => {
      document.removeEventListener("keydown", handleKeyDown, true);
      document.removeEventListener("focusin", keepFocusInside);
      document.body.style.overflow = previousOverflow;
      const { returnFocus: element, onFocusFallback: fallback } = focusBack.current;
      if (element?.isConnected) element.focus();
      else fallback?.();
    };
  }, []);

  function rename() {
    const nextTitle = renameTitle.trim();
    if (!nextTitle) return;
    onRename(nextTitle);
    onClose();
  }

  return createPortal(<div className="document-rename-backdrop"
    onPointerDown={(event) => event.stopPropagation()}
    onKeyDown={(event) => event.stopPropagation()}
    onClick={(event) => { event.stopPropagation(); if (event.target === event.currentTarget) onClose(); }}>
    <form ref={renameDialog} className="document-rename-dialog" role="dialog" aria-modal="true" aria-label="Rename document"
      onSubmit={(event) => { event.preventDefault(); rename(); }}>
      <h2>Rename document</h2>
      <label htmlFor={renameInputId}>Document name</label>
      <input ref={renameInput} id={renameInputId} aria-label="Document name" value={renameTitle} autoComplete="off"
        aria-describedby={suggestedTitle ? renameHintId : undefined}
        onChange={(event) => setRenameTitle(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); rename(); }
        }} />
      {suggestedTitle ? <p id={renameHintId} className="document-rename-hint">Suggested from the document. Type to replace it.</p> : null}
      <div className="document-rename-actions">
        <button type="button" onClick={onClose}>Cancel</button>
        <button type="submit" disabled={!renameTitle.trim()}>Save</button>
      </div>
    </form>
  </div>, document.body);
}
