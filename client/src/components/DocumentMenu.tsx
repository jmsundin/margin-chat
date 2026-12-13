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
  { policy: null, label: "Only what I didn't write", short: "Not my lines", title: "Apps may change lines an AI, an app or an import wrote, never yours." },
  { policy: "locked", label: "Locked", short: "Locked", title: "Apps may only add to the end of this document." },
  { policy: "open", label: "Open", short: "Open", title: "Apps may change any line here, including yours." },
];

/** The same document actions are available from its tab and its reading pane. */
export default function DocumentMenu({ conversation, pinned = false, familyPinned = false, minimized = false, closed = false,
  onTogglePin, onTogglePinScope, onMinimize, onClose, onRestore, onNewMarginNote, onNewSideDocument, onAskAboutNote, onMoveToSideDocument, onMoveToMargin, onOpenBeside, onPutBackInMargin, onToggleHiddenFromAI, onSetAgentEdit, onMakeRoadmap, onShowOnMap, onToggleBoard, flashcardCount = 0, onReviewFlashcards, onMakeFlashcards, onCheckClaims, maximized = false, onToggleMaximize, onRename, onRevealInFolder, onVersionHistory, onReadAloud, readingAloud = false, revealLabel = "Reveal in Finder", groups = {}, onAssignGroup, className = "", onFocusFallback, pageView = false, languageLearning, onPickWritingView, onMoreFeatures }: DocumentMenuProps) {
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const [groupOpen, setGroupOpen] = useState(false);
  const [agentEditOpen, setAgentEditOpen] = useState(false);
  const [spacesOpen, setSpacesOpen] = useState(false);
  const [pageViewOpen, setPageViewOpen] = useState(false);
  /** The second page of the menu: the less common actions. */
  const [more, setMore] = useState(false);
  const phone = useMobileKeyboard().mobile;
  const mod = isApplePlatform() ? "⇧⌘" : "Ctrl⇧";
  const authorship = useAuthorshipMode();
  const spaceActions = useContext(SpaceMenuContext);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameTitle, setRenameTitle] = useState("");
  const renameDialog = useRef<HTMLFormElement>(null);
  const renameInput = useRef<HTMLInputElement>(null);
  const renameInputId = useId();
  const renameHintId = useId();
  const suggestedTitle = useSuggestedDocumentTitle({ conversationId: conversation.id, open: renameOpen && !!onRename,
    value: renameTitle, setValue: setRenameTitle, input: renameInput });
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

  useEffect(() => {
    if (!renameOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    renameInput.current?.focus();
    renameInput.current?.select();
    function handleKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        setRenameOpen(false);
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
      if (trigger.current?.isConnected) trigger.current.focus();
      else focusFallback.current?.();
    };
  }, [renameOpen]);

  const hasMore = Boolean(onAssignGroup || onRevealInFolder || spaceActions || onMakeFlashcards || onMakeRoadmap
    || onCheckClaims || onToggleBoard || onToggleHiddenFromAI || onSetAgentEdit || pageView || onMoreFeatures || (onMinimize && phone && !minimized));

  function action(callback: ((id: string) => void) | undefined) {
    close(true);
    callback?.(conversation.id);
  }

  function rename() {
    const nextTitle = renameTitle.trim();
    if (!nextTitle) return;
    onRename?.(conversation.id, nextTitle);
    setRenameOpen(false);
  }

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
      {/* The everyday actions first; making things, organizing, AI access and page view wait under More,
          so the first menu a new user opens stays short. */}
      {!more ? <>
      {/* The two ways to add to a page come first: a note in its margin, or a new page beside it. */}
      {onNewMarginNote || onNewSideDocument ? <div role="group" className="document-menu-section">
        {onNewMarginNote ? <button type="button" role="menuitem" className="document-menu-new"
          title="A quick thought beside the selected passage, or the paragraph you're in."
          onClick={() => action(onNewMarginNote)}>
          <MarginNoteIcon /><span>New margin note</span>{phone ? null : <kbd>{mod}M</kbd>}
        </button> : null}
        {onNewSideDocument ? <button type="button" role="menuitem" className="document-menu-new is-side"
          title="A new page that grows from this one, from the selected passage or the paragraph you're in."
          onClick={() => action(onNewSideDocument)}>
          <SideDocumentIcon /><span>New side document</span>{phone ? null : <kbd>{mod}D</kbd>}
        </button> : null}
      </div> : null}
      {onReadAloud ? <div role="group" className="document-menu-section">
        <button type="button" role="menuitem" title={readingAloud ? "Close the player and stop reading this document aloud." : "Have this document read to you, with play, pause and skip buttons at the bottom of the screen."}
          onClick={() => action(onReadAloud)}>{readingAloud ? "Stop reading aloud" : "Read aloud"}</button>
      </div> : null}
      {onTogglePin || onRename || onVersionHistory ? <div role="group" className="document-menu-section">
        {onTogglePin ? <button type="button" role="menuitem" onClick={() => action(onTogglePin)}>
          {pinned ? "Unpin document" : "Pin document"}
        </button> : null}
        {pinned ? <button type="button" role="menuitemcheckbox" aria-checked={!familyPinned} disabled={!onTogglePinScope}
          title="When off, show this pane only with this main document and its side documents."
          onClick={() => action(onTogglePinScope)}>
          <span>Keep visible across documents</span>
          <span className="document-menu-check" aria-hidden="true">{familyPinned ? "" : "✓"}</span>
        </button> : null}
        {onRename ? <button type="button" role="menuitem" aria-haspopup="dialog" onClick={() => {
          close(true); setRenameTitle(conversation.title); setRenameOpen(true);
        }}>Rename document</button> : null}
        {onVersionHistory ? <button type="button" role="menuitem" title="See earlier versions of this document and restore one."
          onClick={() => action(onVersionHistory)}>Version history</button> : null}
      </div> : null}
      {onOpenBeside || onPutBackInMargin || onAskAboutNote || onMoveToSideDocument || onMoveToMargin ? <div role="group" className="document-menu-section">
        {onOpenBeside ? <button type="button" role="menuitem" title="Open this note beside its page, wider. It stays the same note."
          onClick={() => action(onOpenBeside)}>Open beside</button> : null}
        {onPutBackInMargin ? <button type="button" role="menuitem" title="Put this note back in its page's margin, beside its passage."
          onClick={() => action(onPutBackInMargin)}>Put back in margin</button> : null}
        {onAskAboutNote ? <button type="button" role="menuitem" onClick={() => action(onAskAboutNote)}>Ask…</button> : null}
        {onMoveToSideDocument ? <button type="button" role="menuitem" title="Open this note as its own document beside the one it's on. It keeps its text and its link to the passage."
          onClick={() => action(onMoveToSideDocument)}>Turn into side document</button> : null}
        {onMoveToMargin ? <button type="button" role="menuitem" title="Put this document back in the margin of the one it came from, beside its passage. It keeps its text."
          onClick={() => action(onMoveToMargin)}>Move to margin</button> : null}
      </div> : null}
      {onShowOnMap || (onReviewFlashcards && flashcardCount > 0) ? <div role="group" className="document-menu-section">
        {onShowOnMap ? <button type="button" role="menuitem" title="Show the map around this document, beside it (⌘G)."
          onClick={() => action(onShowOnMap)}>Show on map</button> : null}
        {onReviewFlashcards && flashcardCount > 0 ? <button type="button" role="menuitem"
          title="Study the flashcards written in this document and its notes."
          onClick={() => action(onReviewFlashcards)}>
          <span>Review cards</span>
          <span className="document-menu-group-name">{flashcardCount}</span>
        </button> : null}
      </div> : null}
      {onToggleMaximize || (onMinimize && !phone) || onRestore || onClose ? <div role="group" className="document-menu-section">
        {onToggleMaximize ? <button type="button" role="menuitem" onClick={() => action(onToggleMaximize)}>
          {maximized ? "Leave full screen" : "Full screen"}
        </button> : null}
        {!minimized && onMinimize && !phone
          ? <button type="button" role="menuitem" onClick={() => action(onMinimize)}>Minimize document</button> : null}
        {minimized && onRestore ? <button type="button" role="menuitem" onClick={() => action(onRestore)}>Restore document</button> : null}
        {closed && onRestore ? <button type="button" role="menuitem" onClick={() => action(onRestore)}>Open document</button> : null}
        {onClose ? <button type="button" role="menuitem" onClick={() => action(onClose)}>Close document</button> : null}
      </div> : null}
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
    {renameOpen && onRename ? createPortal(<div className="document-rename-backdrop"
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
      onClick={(event) => { event.stopPropagation(); if (event.target === event.currentTarget) setRenameOpen(false); }}>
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
          <button type="button" onClick={() => setRenameOpen(false)}>Cancel</button>
          <button type="submit" disabled={!renameTitle.trim()}>Save</button>
        </div>
      </form>
    </div>, document.body) : null}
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
