import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import type { DocumentLanguageLearning } from "../lib/languageLearning";
import { flushSync } from "react-dom";
import { useAppUpdateGuard } from "../lib/appUpdateSafety";
import type { Conversation, MessageAnchorLink, SelectionDraft } from "../types";
import { getEditableDocument } from "../lib/editableDocument";
import { findBoardBlock, isBoardDocument, withBoardBlock } from "../lib/boardDocument";
import type { BoardNoteRequest } from "../lib/boardAI";
import { getDocumentBlockAuthorship } from "@margin-chat/workspace-contracts";
import { joinDocumentBlocks } from "../lib/continuousDocument";
import { getGenerationBlocks, proposeAIChildNodes, type AIChildNodeProposal } from "../lib/aiChildNodes";
import type { DiagramAIRequest, DocumentAIRequest } from "../lib/documentAI";
import { useOutsideDismiss } from "../lib/useOutsideDismiss";
import { DocumentEditHistory, type DocumentEditOptions } from "../lib/documentEditHistory";
import { getBackendServiceModel, type RecentBackendServiceSelection } from "../lib/services";
import type { RichDocumentCaretMenu, RichDocumentInvocation, RichDocumentDecoration, RichDocumentEditorProps } from "./RichDocumentEditor";

/** The caret's action menu, with its paragraph read as a selected passage of this document. */
/** Where follow-ups that belong above the document text are kept, apart from those under a block. */
const TOP_OF_DOCUMENT = "\u0000top";

export type DocumentCaretMenu = Omit<RichDocumentCaretMenu, "paragraph"> & { paragraph?: SelectionDraft };
import RichDocumentEditor, { RichDocumentPlaceholder } from "./LazyRichDocumentEditor";
import { markStreamingEdit } from "../lib/streamingEdits";
import { useFollowStream } from "../lib/useFollowStream";
import ServicePickerModal from "./ServicePickerModal";
import AnnotationPreview from "./AnnotationPreview";
import VaultFileViewer, { type VaultFileViewerProps } from "./VaultFileViewer";
import type { HtmlPlayActions } from "./HtmlPageMenu";
import { useHtmlPageLayout, useHtmlPagePrefs } from "../lib/htmlPagePrefs";
import { OPEN_RIGHT_EVENT } from "../lib/frameEdgeSwipe";
import MarkdownMessage from "./MarkdownMessage";
import AIResponseDetails from "./AIResponseDetails";
import MobileAIComposer from "./MobileAIComposer";
import AgentModeToggle, { type AgentModeControls } from "./AgentModeToggle";
import AgentRunLog from "./AgentRunLog";
import AgentFollowUp, { type AgentProposalAction } from "./AgentFollowUp";
import DocumentMargin, { type DocumentMarginItem } from "./DocumentMargin";
import BackToTopButton from "./BackToTopButton";
import PromptHistory from "./PromptHistory";
import { loadTextDraft, saveTextDraft } from "../lib/textDrafts";
import DocumentAuthorshipBar from "./DocumentAuthorshipBar";
import { useAuthorshipMode, useDocumentAuthorship } from "../lib/documentAuthorship";
import type { AgentProgress } from "../lib/useChatStreams";
import { MobileComposerViewport, useMobileKeyboard } from "./MobileKeyboard";
import { defaultSelectionDestination } from "../lib/selectionDestination";
import { askAIQuickAction, askAIQuickActions, relatedNotesQuery, type AskAIQuickAction } from "../lib/askAIQuickActions";
import { isWholeDocumentSelection } from "../lib/selectionDestination";
import "./DocumentPanel.css";

type DocumentValue = NonNullable<Conversation["document"]>;
type Block = DocumentValue["blocks"][number];

export interface DocumentPanelProps {
  conversation: Conversation;
  /** Where words typed into Ask AI and not sent yet are kept on this device, so a reload or a stray tap doesn't lose them. */
  promptDraftKey?: string;
  minimizedSideDocuments?: Conversation[];
  moveTargets?: RichDocumentEditorProps["moveTargets"];
  onMoveBlock?: RichDocumentEditorProps["onMoveBlock"];
  linkSuggestions?: RichDocumentEditorProps["linkSuggestions"];
  resolveWikiLink?: RichDocumentEditorProps["resolveWikiLink"];
  onOpenWikiLink?: RichDocumentEditorProps["onOpenWikiLink"];
  /** A PDF's Contents tab offers to make a roadmap from its contents. */
  pdfRoadmap?: VaultFileViewerProps["pdfRoadmap"];
  /** A roadmap step made from a PDF: the book's pages it covers and the notes on them, under its own text. */
  bookPages?: ReactNode;
  isActive: boolean;
  isSubmitting: boolean;
  aiControls: ReactNode;
  /** The Agent switch in the Ask AI composer; omitted where agent mode isn't offered. */
  agentMode?: AgentModeControls;
  /** Live steps of a running agent request. */
  agentProgress?: AgentProgress;
  /** The agent's live status is shown elsewhere (a roadmap shows it where the roadmap is being built). */
  hideAgentStatus?: boolean;
  documentMenu?: ReactNode;
  /** Full screen, or the way back out of it, beside the document menu. */
  fullScreenToggle?: ReactNode;
  headerControls?: ReactNode;
  /** Controls shown at the start of the header, before the parent link. */
  headerLeading?: ReactNode;
  /** On phones the workspace header names the document and holds its menu, so the panel's own header shows only what it can't. */
  bareHeader?: boolean;
  onMinimize?: () => void;
  onClose?: () => void;
  marginNotesToggle?: ReactNode;
  compact?: boolean;
  presentationToggle?: ReactNode;
  /** The Children menu in the header. */
  childNavigation?: ReactNode;
  /** Margin notes shown in the document's right margin, each beside its passage. */
  marginNotes?: DocumentMarginItem[];
  /** Checked claims' words by block (Ratchet), underlined by verdict. */
  claimHighlights?: Record<string, Array<{ claimId: string; verdict: string; label: string; from: number; to: number }>>;
  /** Open the claims view at a claim, from its underlined words. */
  onOpenClaim?: (claimId: string) => void;
  /** Opens vault search for this text; the Ask AI box offers it as "Find related notes". */
  onFindRelated?: (query: string) => void;
  marginWidth?: number;
  /** Full screen: the margin is exactly marginWidth wide and its notes fill it; this edge (FullScreenMarginDivider) resizes it. */
  marginDivider?: ReactNode;
  /** Marks only: a dot per note beside its passage; the note opens from the dot. */
  marginMarks?: boolean;
  /** How wide a note opens in marks mode. */
  marginNoteWidth?: number;
  activeMarginNoteId?: string;
  /** The note being read or written in, when it sits inside the margin note `activeMarginNoteId`. */
  activeMarginNoteKey?: string;
  /** Horizontal tabs of this document and its siblings, above its header. */
  /** Shown after the document's text, such as where to keep reading. */
  bodyFooter?: ReactNode;
  /** What shows indented under a block: in a margin note, the notes on that line. */
  renderBlockNotes?: (blockId: string) => ReactNode;
  /** A one-line notice at the top of the document's text, such as an edit made on two devices at once. */
  notice?: ReactNode;
  /** A note written on a board: resolves to the Mermaid flowchart the AI draws beside it. */
  onAskBoardNote?: (request: BoardNoteRequest) => Promise<string>;
  /** A roadmap document's stages and steps, drawn above its notes. */
  roadmap?: ReactNode;
  /** Shown in place of the text editor: a note whose text is drawn as its own view (Work it out). */
  customBody?: ReactNode;
  /** `/` → Work it out on this line (Settings → Features → Work it out). */
  onWorkItOut?: (blockId: string) => void;
  /** `/` → Next steps: the line becomes the goal of a Next steps document under this one. */
  onNextSteps?: (blockId: string) => void;
  /** The roadmap is the page: it fills the panel, and the document's own text opens from it. */
  roadmapFill?: boolean;
  /** The "Tell the AI: …" line above the document's text. */
  aiInstruction?: ReactNode;
  /**
   * Quiet page: one row above the text that holds Tell the AI and how the AI thinks with you, then
   * the view menu and authorship. With it, the instruction line moves into the row.
   */
  pageBar?: ReactNode;
  /** A bar above a file's view, for the way of working that fits it (Play on an HTML page). */
  /** Play's actions for an HTML page, shown with the page's own controls in the header. */
  htmlPlay?: HtmlPlayActions;
  /** Where an HTML page's controls go when the app's own top row holds them (a phone); otherwise this panel's header. */
  htmlControlsTarget?: HTMLElement | null;
  /**
   * The quiet page: nothing above the text unless it has something to say (an instruction the AI
   * follows here, or authorship marks that are on). The view and authorship switches are in ⋯.
   */
  quiet?: boolean;
  /** The full path of parents in the header, as in Map View's side panel. */
  parentBreadcrumbs?: ReactNode;
  /** @deprecated Group assignment is available in the document menu. */
  groupControl?: ReactNode;
  recentModelSelections: RecentBackendServiceSelection[];
  anchors: MessageAnchorLink[];
  theme: "light" | "dark";
  error?: string;
  onChange: (document: DocumentValue) => void;
  onRename: (title: string) => void;
  onSubmit: (request: DocumentAIRequest) => void;
  /** Ask AI in the Edit diagram dialog: returns the diagram's new Mermaid text. */
  onAskDiagram?: (request: DiagramAIRequest) => Promise<string>;
  /** Language learning mode: tapping or selecting text shows what it means. */
  languageLearning?: DocumentLanguageLearning;
  /** Write or Read for this document; see lib/documentModes.ts. */
  pageMode?: "write" | "read";
  onPageModeChange?: (mode: "write" | "read") => void;
  /** Greyed examples of what the page can hold, shown while it is blank. */
  emptyExamples?: ReadonlyArray<string>;
  onStop: () => void;
  onSelection: (selection: SelectionDraft) => void;
  onClearSelection?: () => void;
  onCaretMenu?: (menu: DocumentCaretMenu) => void;
  onVisibleOutlineChange?: (conversationId: string, outlineItemId: string) => void;
  onOpenBranch: (id: string) => void;
  onRemoveLink?: (id: string) => void;
  onOpenNote: (id: string) => void;
  onModelChange: (serviceId: Conversation["serviceId"], modelId: string) => void;
  onUpload: (files: File[]) => void;
  onRemoveAttachment: (id: string) => void;
  uploading?: boolean;
  onAcceptVersion: (generationId: string) => void;
  onUndoInsertion: (generationId: string) => void;
  /** Shows an × on each prompt history entry when set: remove that prompt from the history (the text it wrote stays). */
  onDeletePrompt?: (promptId: string) => void;
  /** Offered on each AI response when set: create picked parts of it as child documents. */
  onCreateChildNodes?: (proposals: AIChildNodeProposal[]) => void;
  /** Approve, dismiss or undo a change Agent mode proposed in the reply `messageId`; returns why it failed, or null. */
  onAgentProposal?: (messageId: string, proposalId: string, action: AgentProposalAction) => string | null;
  /** The current title of any document, for naming the documents an agent's proposals change. */
  documentTitle?: (id: string) => string | undefined;
  registerPanelRef: (element: HTMLElement | null) => void;
  registerAnchorRef: (id: string, element: HTMLSpanElement | null) => void;
  registerBranchOriginRef: (element: HTMLElement | null) => void;
}

const BoardCanvas = lazy(() => import("./DocumentDrawing").then((module) => ({ default: module.BoardCanvas })));

/**
 * Scrolls the page under a margin note until the element shows above the margin's bottom edge.
 * The margin clips its notes and moves with the page's own scroll, so focus alone can't reveal it.
 * Tries for a few frames while the note grows and the page makes room. Returns a cleanup.
 */
function revealInMargin(ref: RefObject<HTMLElement | null>) {
  const GAP = 16;
  let frame = 0;
  let tries = 0;
  const step = () => {
    const element = ref.current;
    const margin = element?.closest<HTMLElement>(".document-margin");
    const body = margin?.parentElement?.querySelector<HTMLElement>(":scope > .panel-body");
    if (!element || !margin || !body) return;
    const box = element.getBoundingClientRect();
    const edge = Math.min(margin.getBoundingClientRect().bottom, window.innerHeight);
    const room = box.top - margin.getBoundingClientRect().top - GAP;
    const needed = Math.min(box.bottom + GAP - edge, room);
    if (needed > 1 && body.scrollTop + body.clientHeight < body.scrollHeight - 1) body.scrollTop += needed;
    if (needed > 1 && ++tries < 30) frame = window.requestAnimationFrame(step);
  };
  frame = window.requestAnimationFrame(step);
  return () => window.cancelAnimationFrame(frame);
}

function freshBlock(content = ""): Block {
  const now = new Date().toISOString();
  return { id: `block-${crypto.randomUUID()}`, kind: "markdown", content, createdAt: now, updatedAt: now, authorship: "user" };
}

export default function DocumentPanel(props: DocumentPanelProps) {
  const { conversation } = props;
  const mobileKeyboard = useMobileKeyboard();
  const minimizedSideDocuments = props.minimizedSideDocuments ?? [];
  const document = useMemo(() => getEditableDocument(conversation), [conversation]);
  const historyRef = useRef<{ conversationId: string; history: DocumentEditHistory } | null>(null);
  if (!historyRef.current || historyRef.current.conversationId !== conversation.id) historyRef.current = { conversationId: conversation.id, history: new DocumentEditHistory(document.blocks) };
  const editHistory = historyRef.current.history;
  editHistory.sync(document.blocks);
  const latestDocument = useRef(document);
  latestDocument.current = document;
  // A board shows its drawing as the page; the editor below gets only the document's other text.
  const board = isBoardDocument(conversation) ? findBoardBlock(document.blocks) : undefined;
  const editorBlocks = board ? document.blocks.filter((block) => block.id !== board.id) : document.blocks;
  // An HTML page is an app, not paper: it fills the panel and scrolls inside its own frame, unless the person chose inline.
  const htmlPage = conversation.vaultFile?.kind === "html";
  const [htmlPrefs] = useHtmlPagePrefs(conversation.id);
  // The bar over a full screen page, where the page's view puts its controls.
  const [htmlBar, setHtmlBar] = useState<HTMLElement | null>(null);
  // Full screen: the page over the whole app window under its bar. The body is restyled in place, so the page isn't loaded again.
  const [htmlFullFor, setHtmlFullFor] = useState<string | null>(null);
  const htmlFull = htmlPage && htmlFullFor === conversation.id;
  const htmlChosenLayout = useHtmlPageLayout(htmlPrefs.layout);
  const htmlLayout = htmlFull ? "fill" : htmlChosenLayout;
  const htmlFill = htmlPage && htmlLayout === "fill";
  const htmlWasFull = useRef(false);
  const [htmlViewFor, setHtmlViewFor] = useState<{ id: string; view: "page" | "notes" }>({ id: conversation.id, view: "page" });
  const htmlView = htmlViewFor.id === conversation.id ? htmlViewFor.view : "page";
  const setHtmlView = (view: "page" | "notes") => setHtmlViewFor({ id: conversation.id, view });
  const showEditor = !props.customBody && (!board || editorBlocks.some((block) => block.content.trim()));
  const bodyRef = useRef<HTMLDivElement>(null);
  const leaveHtmlFull = useCallback(() => setHtmlFullFor(null), []);
  // On a phone, a swipe in from the right edge of the page brings its notes in, as the margin sits to the page's right on a wider screen.
  useEffect(() => {
    const body = bodyRef.current;
    if (!body || !htmlFill) return;
    const openNotes = () => setHtmlViewFor({ id: conversation.id, view: "notes" });
    body.addEventListener(OPEN_RIGHT_EVENT, openNotes);
    return () => body.removeEventListener(OPEN_RIGHT_EVENT, openNotes);
  }, [htmlFill, conversation.id]);
  const panelRoot = () => bodyRef.current?.closest<HTMLElement>(".document-panel") ?? null;
  useEffect(() => {
    if (!htmlFull) {
      // Back where the person was: on the button that opened full screen.
      if (htmlWasFull.current) window.setTimeout(() => (panelRoot()?.querySelector<HTMLElement>(".html-page-full-screen") ?? window.document.querySelector<HTMLElement>(".html-page-header-slot .html-page-title"))?.focus(), 0);
      htmlWasFull.current = false;
      return;
    }
    htmlWasFull.current = true;
    bodyRef.current?.querySelector<HTMLIFrameElement>(".vault-html-frame")?.focus();
    // Ask AI's sheet and the selected-text popup belong over the page, so they are lifted above it while it covers the window.
    window.document.documentElement.classList.add("has-html-full-screen");
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      // A dialog or menu opened over the page takes Escape first.
      if (window.document.querySelector('[aria-modal="true"], [role="menu"]')) return;
      event.preventDefault();
      event.stopPropagation();
      setHtmlFullFor(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => { window.removeEventListener("keydown", onKey, true); window.document.documentElement.classList.remove("has-html-full-screen"); };
  }, [htmlFull]);
  // A new note opens beside the page, which full screen would cover: step out so it can be seen. The page keeps running.
  const htmlNoteCount = props.marginNotes?.length ?? 0;
  const htmlNotesSeen = useRef(htmlNoteCount);
  useEffect(() => {
    if (htmlNoteCount > htmlNotesSeen.current) setHtmlFullFor(null);
    htmlNotesSeen.current = htmlNoteCount;
  }, [htmlNoteCount]);
  const [marginHeight, setMarginHeight] = useState(0);
  /** Extra margin width while an open note needs it (bubbles mode), taken from the page, so the note never covers the text. */
  const [marginWiden, setMarginWiden] = useState(0);
  const marginWidth = props.marginWidth ?? 300;
  // The PDF or image viewer puts its page count and zoom here, in the header.
  const [fileControls, setFileControls] = useState<HTMLDivElement | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // Each block is its own editor, so documents far outside the viewport wait
  // until they are scrolled near (or focused) before mounting them.
  const [editorMounted, setEditorMounted] = useState(() => props.isActive || typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (editorMounted) return;
    if (props.isActive) { setEditorMounted(true); return; }
    const body = bodyRef.current;
    if (!body) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setEditorMounted(true);
    }, { rootMargin: "100%" });
    observer.observe(body);
    return () => observer.disconnect();
  }, [editorMounted, props.isActive]);
  const [invocation, setInvocation] = useState<RichDocumentInvocation | null>(null);
  const [prompt, setPrompt] = useState("");
  /** Typing in the Ask AI box. What is typed is also kept on the device until it is sent or cleared. */
  function typePrompt(text: string) {
    setPrompt(text);
    if (props.promptDraftKey) saveTextDraft(props.promptDraftKey, text);
  }
  const [destination, setDestination] = useState<"inline" | "side">("inline");
  const [replaceSelection, setReplaceSelection] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [openPromptId, setOpenPromptId] = useState<string | null>(null);
  const [promptFlash, setPromptFlash] = useState<{ key: number; top: number; height: number } | null>(null);
  const [rerunText, setRerunText] = useState("");
  useAppUpdateGuard("document-prompt", {
    check: () => prompt.trim() || (openPromptId && rerunText.trim()) ? "An unsent document prompt is open in a tab. Send or clear it before restarting." : null,
  });
  const [hiddenVersions, setHiddenVersions] = useState<string[]>([]);
  const [childNodes, setChildNodes] = useState<{ promptId: string; proposals: AIChildNodeProposal[]; picked: string[]; existing: string[]; created?: number } | null>(null);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const composerRef = useRef<HTMLFormElement>(null);
  useOutsideDismiss(Boolean(invocation), () => {
    setInvocation(null);
    setPrompt("");
  }, composerRef);
  // Ask AI opens with the words that were typed here and never sent: closed by a tap outside, a reload or a crash.
  const asking = Boolean(invocation);
  useEffect(() => {
    if (asking && props.promptDraftKey) setPrompt((current) => current || loadTextDraft(props.promptDraftKey!));
  }, [asking, props.promptDraftKey]);
  useEffect(() => {
    if (!invocation || mobileKeyboard.mobile) return;
    promptRef.current?.focus();
    // In a margin note the prompt can open below the margin's clipped edge, where focus can't scroll to it.
    return revealInMargin(composerRef);
  }, [invocation, mobileKeyboard.mobile]);
  // Who wrote which lines, where the vault records it (§9). Margin notes and file viewers don't show it.
  const authorshipView = useAuthorshipMode();
  // On the quiet page the share-of-lines chip shows only while marks are on, to explain them and turn them off.
  const authorshipShown = !props.quiet || authorshipView.mode !== "off" || authorshipView.onlyMine;
  const generationModels = useMemo(() => new Map(document.generations.map((generation) => [generation.id, generation.modelId])), [document.generations]);
  const authorship = useDocumentAuthorship(conversation.id, document.blocks, conversation.messages,
    (block) => (block.generationId && generationModels.get(block.generationId)) || null,
    editorMounted && !props.compact && !conversation.vaultFile);
  const hasPrompts = document.prompts.length > 0;
  useEffect(() => {
    const body = bodyRef.current;
    if (!body || !hasPrompts || !editorMounted) return;
    let frame = 0;
    // Each prompt leaves an invisible outline target at the top of its block.
    // The Live Preview editor puts it after the block, so it is moved up to the block's first line.
    const layout = () => {
      for (const marker of body.querySelectorAll<HTMLElement>(".document-prompt-marker")) {
        if (marker.closest(".document-body") !== body) continue;
        const after = marker.closest<HTMLElement>("[data-after-block-id]");
        const origin = (marker.closest(".rich-document-block") ?? after ?? marker.parentElement)?.getBoundingClientRect().top ?? 0;
        const id = after?.dataset.afterBlockId;
        const start = id ? after!.closest(".live-document-editor")?.querySelector(`:is(.cm-line, .live-document-widget)[data-document-block-id="${CSS.escape(id)}"]`) : null;
        const offset = `${Math.round((start?.getBoundingClientRect().top ?? origin) - origin)}px`;
        if (marker.style.getPropertyValue("--prompt-stack-offset") !== offset) marker.style.setProperty("--prompt-stack-offset", offset);
      }
    };
    const schedule = () => { window.cancelAnimationFrame(frame); frame = window.requestAnimationFrame(layout); };
    schedule();
    const mutations = typeof MutationObserver === "undefined" ? null : new MutationObserver(schedule);
    mutations?.observe(body, { childList: true, subtree: true, characterData: true });
    const resizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    resizes?.observe(body);
    body.querySelectorAll(".rich-document-editor").forEach((editor) => resizes?.observe(editor));
    return () => { window.cancelAnimationFrame(frame); mutations?.disconnect(); resizes?.disconnect(); };
  }, [hasPrompts, editorMounted]);
  useEffect(() => {
    if (!invocation || document.blocks.some((block) => block.id === invocation.blockId)) return;
    setInvocation(null);
  }, [document.blocks, invocation]);

  function change(next: DocumentValue, edit: DocumentEditOptions = {}) {
    editHistory.record(latestDocument.current.blocks, next.blocks, edit);
    latestDocument.current = next;
    props.onChange(next);
  }
  /**
   * The editor sends complete block lists. AI output still being written can be edited: the edit is marked with the
   * text the editor showed, so words that stream in before it is saved are added back after it.
   */
  function changeBlocks(next: Block[], edit?: DocumentEditOptions) {
    const current = latestDocument.current;
    const boardBlock = board && current.blocks.find((block) => block.id === board.id);
    if (boardBlock) next = withBoardBlock(next, current.blocks, boardBlock);
    const streaming = new Set(streamingIds);
    const blocks = next.map((block) => {
      if (!streaming.has(block.id)) return block;
      const stored = current.blocks.find((item) => item.id === block.id);
      if (!stored || stored.content === block.content) return stored ?? block;
      markStreamingEdit(block, stored.content);
      return block;
    });
    change({ ...current, blocks: blocks.length ? blocks : [freshBlock()] }, edit);
  }
  /** The canvas saves its whole scene; it isn't part of the text's undo history. */
  function changeBoard(blockId: string, content: string) {
    const current = latestDocument.current;
    if (!current.blocks.some((block) => block.id === blockId && block.content !== content)) return;
    const updatedAt = new Date().toISOString();
    const next = { ...current, blocks: current.blocks.map((block) => block.id === blockId ? { ...block, content, updatedAt } : block) };
    latestDocument.current = next;
    props.onChange(next);
  }
  function historyAction(action: "undo" | "redo") {
    const current = latestDocument.current;
    const result = editHistory[action](current.blocks);
    if (!result) return null;
    // Text undo never rolls the board back: the canvas keeps its own undo.
    const boardBlock = board && current.blocks.find((block) => block.id === board.id);
    const blocks = boardBlock ? withBoardBlock(result.blocks, current.blocks, boardBlock) : result.blocks;
    const next = { ...current, blocks };
    latestDocument.current = next;
    props.onChange(next);
    props.onClearSelection?.();
    return result.focus ?? { blockId: result.blocks[0]?.id ?? "", from: 0, to: 0 };
  }
  function dismissAI(restoreSpaces = true) {
    const previous = invocation;
    setInvocation(null);
    setPrompt("");
    previous?.restoreFocus({ restoreSpaces });
  }
  function submit(text = prompt) {
    if (!invocation || !text.trim() || props.isSubmitting) return;
    props.onSubmit({ blockId: invocation.blockId, from: invocation.selection?.startOffset ?? invocation.offset,
      to: invocation.selection?.endOffset ?? invocation.offset, quote: invocation.selection?.quote,
      prompt: text, destination, replaceSelection, sourceContent: invocation.markdown });
    setInvocation(null);
    setPrompt("");
  }
  const quickActions = invocation ? askAIQuickActions({ title: conversation.title, contents: document.blocks.map((block) => block.content), quote: invocation.selection?.quote })
    .filter((action) => action.prompt || props.onFindRelated) : [];
  /** A chip sends its prompt at once; words already typed in the box go along as extra direction. */
  function runQuickAction(action: AskAIQuickAction) {
    if (!invocation) return;
    if (!action.prompt) {
      const query = relatedNotesQuery({ title: conversation.title, quote: invocation.selection?.quote });
      dismissAI(false);
      props.onFindRelated?.(query);
      return;
    }
    const extra = prompt.trim();
    submit(extra ? `${action.prompt}\n\n${extra}` : action.prompt);
  }
  const quickActionChips = quickActions.length ? <div className="document-ai-quick" role="group" aria-label="Quick asks">
    {quickActions.map((action) => <button key={action.id} type="button" disabled={Boolean(action.prompt) && props.isSubmitting}
      onClick={() => runQuickAction(action)}>{action.label}</button>)}
  </div> : null;
  const streamingIds = document.generations.filter((generation) => generation.status === "streaming" && props.isSubmitting).flatMap((generation) => generation.blockIds);
  // The page follows the answer only while its newest words are in view; scrolling away or editing stops that.
  useFollowStream(bodyRef, streamingIds.length > 0);
  function currentVersion(original: DocumentValue["generations"][number] | undefined) {
    return original && ([...document.generations].reverse().find((generation)=>(generation.id===original.id || generation.alternativeOf===original.id) && generation.acceptedAt && generation.blockIds.some((id)=>document.blocks.some((block)=>block.id===id))) ?? original);
  }
  const promptBlockIds = new Map(document.prompts.map((item) => {
    const generation = currentVersion(document.generations.find((candidate) => candidate.promptId === item.id && !candidate.alternativeOf));
    return [item.id, generation?.blockIds.find((id) => document.blocks.some((block) => block.id === id)) ?? document.blocks.at(-1)?.id];
  }));
  // Under each agent reply: a way to answer the question it stopped with, and the changes it proposed.
  const agentFollowUps = new Map<string, ReactNode[]>();
  for (const item of document.prompts) {
    const active = currentVersion(document.generations.find((candidate) => candidate.promptId === item.id && !candidate.alternativeOf));
    if (!active || (active.status === "streaming" && props.isSubmitting)) continue;
    const agent = conversation.messages.find((message) => message.id === active.messageId)?.execution?.agent;
    const shown = active.blockIds.filter((id) => document.blocks.some((block) => block.id === id));
    const questionBlock = agent?.stopReason === "question" && agent.question && document.generations.at(-1)?.id === active.id
      ? document.blocks.find((block) => block.id === shown[0]) : undefined;
    if (!agent || (!questionBlock && !agent.proposals?.length)) continue;
    const anchor = shown.at(-1) ?? document.blocks.at(-1)?.id;
    if (!anchor) continue;
    const request = document.prompts.find((prompt) => prompt.id === active.promptId)?.content ?? item.content;
    // Changes still waiting for a decision sit at the top of the document, where they're seen without scrolling to
    // the end of a long one; once decided they stay under the reply as its record. A roadmap shows its own draft.
    const waiting = !questionBlock && !props.roadmap && agent.proposals?.some((proposal) => !proposal.status);
    const place = waiting ? TOP_OF_DOCUMENT : anchor;
    agentFollowUps.set(place, [...agentFollowUps.get(place) ?? [], <AgentFollowUp key={active.id} agent={agent} asking={Boolean(questionBlock)}
      disabled={props.isSubmitting} currentDocumentId={conversation.id} documentTitle={props.documentTitle} onOpen={props.onOpenBranch}
      // The answer takes the question's place, and the agent hears what it asked and about which request.
      onAnswer={(answer) => questionBlock && props.onSubmit({ blockId: questionBlock.id, from: 0, to: questionBlock.content.length, quote: questionBlock.content,
        prompt: answer, destination: "inline", replaceSelection: true, sourceContent: questionBlock.content,
        agentAnswer: { question: agent.question!.text, request } })}
      onProposal={(proposalId, action) => props.onAgentProposal ? props.onAgentProposal(active.messageId, proposalId, action) : "Changes can't be approved here."}/>]);
  }
  const modelLabel = conversation.serviceId === "backend-services" ? "Auto" : getBackendServiceModel(conversation.serviceId, conversation.modelId)?.label ?? conversation.modelId;
  const decorations = useMemo(() => {
    const ranges: Record<string, RichDocumentDecoration[]> = {};
    const sourceOffsets = new Map<string, number>();
    for (const block of document.blocks) {
      const sourceId = block.sourceMessageId ?? `document:${block.id}`;
      const base = sourceOffsets.get(sourceId) ?? 0;
      sourceOffsets.set(sourceId, base + block.content.length);
      function addRange(anchor: {sourceMessageId: string | null; sourceBlockId?: string; startOffset: number | null; endOffset: number | null; quote: string | null}, ids: Pick<RichDocumentDecoration,"branchIds"|"noteIds">) {
        if (anchor.sourceBlockId ? anchor.sourceBlockId !== block.id : anchor.sourceMessageId !== sourceId) return;
        if (anchor.startOffset === null || anchor.endOffset === null) return;
        let from = anchor.startOffset - (anchor.sourceBlockId ? 0 : base);
        let to = anchor.endOffset - (anchor.sourceBlockId ? 0 : base);
        const quote = anchor.quote ?? "";
        // Legacy highlights used rendered-text offsets. Recover an exact quote
        // when possible; an edited-away passage must not highlight another phrase.
        if (quote && block.content.slice(from,to) !== quote) {
          if (anchor.sourceBlockId) return;
          const found = block.content.indexOf(quote);
          if (found < 0 || block.content.indexOf(quote, found + 1) >= 0) return;
          from = found; to = found + quote.length;
        }
        if (from < 0 || to > block.content.length || to <= from) return;
        (ranges[block.id] ??= []).push({from,to,...ids});
      }
      props.anchors.forEach((anchor) => addRange(anchor.anchor,{branchIds:[anchor.branchConversationId]}));
      conversation.notes?.forEach((note) => addRange(note,{noteIds:[note.id]}));
    }
    // Claims are anchored to the editor's blocks, as the document reads them.
    for (const [blockId, claims] of Object.entries(props.claimHighlights ?? {})) {
      for (const claim of claims) (ranges[blockId] ??= []).push({ from: claim.from, to: claim.to, claim: { id: claim.claimId, verdict: claim.verdict, label: claim.label } });
    }
    return ranges;
  }, [document, props.anchors, conversation.notes, props.claimHighlights]);
  useEffect(() => {
    let ids: string[] = [];
    let frame = 0;
    const register = () => {
      ids.forEach((id)=>props.registerAnchorRef(id,null));
      ids = [];
      bodyRef.current?.querySelectorAll<HTMLSpanElement>("[data-annotation-branches]").forEach((element)=>{
        try { for(const id of JSON.parse(element.dataset.annotationBranches ?? "[]")) {if(typeof id === "string") {props.registerAnchorRef(id,element);ids.push(id);}} } catch { /* A stale decoration is ignored. */ }
      });
    };
    const schedule = () => { window.cancelAnimationFrame(frame); frame = window.requestAnimationFrame(register); };
    schedule();
    // The block editor loads and mounts lazily, so its decorations can appear after this effect first runs.
    const observer = typeof MutationObserver === "undefined" || !bodyRef.current ? null : new MutationObserver(schedule);
    if (bodyRef.current) observer?.observe(bodyRef.current, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-annotation-branches"] });
    return () => {observer?.disconnect();window.cancelAnimationFrame(frame);ids.forEach((id)=>props.registerAnchorRef(id,null));};
  },[document,props.anchors]);
  function reportVisibleOutline() {
    const panel = bodyRef.current;
    if (!panel || !props.onVisibleOutlineChange) return;
    const headerBottom = panel.querySelector(".document-header")?.getBoundingClientRect().bottom ?? panel.getBoundingClientRect().top;
    const readingLine = Math.max(panel.getBoundingClientRect().top, headerBottom) + 32;
    const targets = Array.from(panel.querySelectorAll<HTMLElement>("[data-chat-outline-id]"));
    let visibleId = targets[0]?.dataset.chatOutlineId;
    let closestTop = -Infinity;
    for (const target of targets) {
      const top = target.getBoundingClientRect().top;
      if (top <= readingLine && top >= closestTop) {
        closestTop = top;
        visibleId = target.dataset.chatOutlineId;
      }
    }
    if (visibleId) props.onVisibleOutlineChange(conversation.id, visibleId);
  }

  function openHighlight(target: EventTarget | null) {
    const mark=target instanceof Element ? target.closest<HTMLElement>("[data-annotation-branches]") : null;
    if(!mark || !window.getSelection()?.isCollapsed)return;
    try { const id=JSON.parse(mark.dataset.annotationBranches ?? "[]")[0];if(typeof id === "string")props.onOpenBranch(id); } catch { /* Ignore malformed saved decorations. */ }
  }

  /** Prompts listed in the history: a rerun shares its original's entry. */
  const historyPrompts = document.prompts.filter((item) => promptBlockIds.has(item.id) && !document.generations.some((generation) => generation.promptId === item.id && generation.alternativeOf));
  function promptVersions(item: DocumentValue["prompts"][number]) {
    const generations = document.generations.filter((generation) => generation.promptId === item.id);
    const original = generations.find((generation) => !generation.alternativeOf) ?? generations[0];
    const active = currentVersion(original);
    const activePrompt = document.prompts.find((prompt) => prompt.id === active?.promptId) ?? item;
    const alternatives = document.generations.filter((generation) => generation.alternativeOf === original?.id && !generation.acceptedAt && !hiddenVersions.includes(generation.id));
    return { original, active, activePrompt, alternatives };
  }
  function closePromptHistory() {
    setHistoryOpen(false);
    setOpenPromptId(null);
    setChildNodes(null);
  }
  function expandPrompt(item: DocumentValue["prompts"][number]) {
    setOpenPromptId(item.id);
    setRerunText(promptVersions(item).activePrompt.content);
  }
  function togglePromptHistory() {
    if (historyOpen) { closePromptHistory(); return; }
    setInvocation(null);
    setChildNodes(null);
    setHistoryOpen(true);
    // With a single prompt there is nothing to pick, so its details open at once.
    if (historyPrompts.length === 1) expandPrompt(historyPrompts[0]);
    else setOpenPromptId(null);
  }
  /** Scroll to the text a prompt wrote and briefly highlight it. */
  function showPromptText(item: DocumentValue["prompts"][number]) {
    const body = bodyRef.current;
    if (!body) return;
    const { active } = promptVersions(item);
    const shown = active?.blockIds.filter((id) => document.blocks.some((block) => block.id === id)) ?? [];
    const ids = shown.length ? shown : [promptBlockIds.get(item.id)].filter((id): id is string => Boolean(id));
    let top = Infinity, bottom = -Infinity;
    for (const id of ids) {
      const escaped = CSS.escape(id);
      body.querySelectorAll<HTMLElement>(`[data-document-block-id="${escaped}"], [data-after-block-id="${escaped}"]`).forEach((element) => {
        const bounds = element.getBoundingClientRect();
        top = Math.min(top, bounds.top);
        bottom = Math.max(bottom, element.dataset.afterBlockId ? bounds.top : bounds.bottom);
      });
    }
    if (!Number.isFinite(top)) return;
    const offset = top - body.getBoundingClientRect().top + body.scrollTop;
    body.scrollTo?.({ top: Math.max(0, offset - body.clientHeight / 4), behavior: "smooth" });
    setPromptFlash({ key: Date.now(), top: offset, height: Math.max(24, bottom - top) });
  }
  function renderPromptMarker(item: DocumentValue["prompts"][number]) {
    return <span className="document-prompt-marker" key={item.id} aria-hidden="true" data-chat-outline-id={`message-${item.sourceMessageId ?? `document-prompt:${item.id}`}`}/>;
  }

  function excerptPrompt(content: string) {
    const text = content.replace(/\s+/g, " ").trim() || "Untitled prompt";
    return text.length > 60 ? `${text.slice(0, 59)}…` : text;
  }
  function renderPromptEntry(item: DocumentValue["prompts"][number]) {
    const { original, active, activePrompt, alternatives } = promptVersions(item);
    const receipt = conversation.messages.find((message) => message.id === active?.messageId)?.execution;
    const expanded = openPromptId === item.id;
    const writing = active?.status === "streaming" && props.isSubmitting;
    const remove = props.onDeletePrompt && !writing ? () => {
      if (expanded) setOpenPromptId(null);
      // Removing the last prompt leaves nothing to show, so the history closes.
      if (historyPrompts.length <= 1) closePromptHistory();
      props.onDeletePrompt?.(item.id);
    } : null;
    return <li key={item.id} className={expanded ? "is-open" : undefined}>
      <div className="document-prompt-row">
      <button type="button" className="document-prompt-entry" aria-expanded={expanded}
        onClick={() => { if (expanded) { setOpenPromptId(null); return; } expandPrompt(item); if (!mobileKeyboard.mobile) showPromptText(item); }}>
        {/* Open, the prompt is the editable box below. */}
        {expanded ? null : <span className="document-prompt-entry-text">{activePrompt.content || "Untitled prompt"}</span>}
        <small>{activePrompt.modelId || "Auto"} · {new Date(activePrompt.createdAt).toLocaleDateString()}{writing ? " · Writing…" : alternatives.length ? ` · ${alternatives.length} new ${alternatives.length === 1 ? "version" : "versions"}` : ""}</small>
      </button>
      {remove ? <button type="button" className="document-prompt-delete" aria-label={`Delete prompt from history: ${excerptPrompt(activePrompt.content)}`}
        title="Delete from prompt history (the text it wrote stays)" onClick={remove}>×</button> : null}
      </div>
      {expanded ? <div className="document-prompt-details">
        <textarea aria-label="Saved AI prompt" value={rerunText} onChange={(event) => setRerunText(event.target.value)} rows={3}/>
        <div className="document-version-actions">
          <button type="button" onClick={() => { if (mobileKeyboard.mobile) { closePromptHistory(); window.requestAnimationFrame(() => showPromptText(item)); } else showPromptText(item); }}>Go to text</button>
          <button type="button" aria-label="Choose AI model for another version" aria-haspopup="dialog" onClick={() => setModelOpen(true)}>{modelLabel} ⌄</button>
          <button type="button" disabled={props.isSubmitting || !rerunText.trim()} onClick={() => {
            props.onSubmit({ blockId: active?.blockIds[0] ?? document.blocks[0]?.id ?? "", from:0,to:0,prompt:rerunText,destination:"inline",rerunGenerationId:original?.id });
          }}>↻ Try another version</button>
          {active && active.blockIds.some((id) => document.blocks.some((block) => block.id === id)) ? <button disabled={props.isSubmitting} type="button" onClick={() => props.onUndoInsertion(active.id)}>Undo insertion</button> : null}
          {props.onCreateChildNodes && active && !writing ? <button type="button" onClick={() => openChildNodes(item.id, active)}>Make child nodes…</button> : null}
        </div>
        {receipt ? <AIResponseDetails execution={receipt} isStreaming={props.isSubmitting} onOpenSource={props.onOpenBranch}/> : null}
        {alternatives.map((alternative) => <section className="document-alternative" key={alternative.id}>
          <strong>{alternative.status === "streaming" && props.isSubmitting ? "Writing another version…" : "Alternative version"}</strong>
          <MarkdownMessage anchors={[]} content={conversation.messages.find((message) => message.id === alternative.messageId)?.content ?? ""} conversationId={conversation.id} messageId={alternative.messageId} notes={[]} onOpenBranch={props.onOpenBranch} pendingSelection={null} registerAnchorRef={() => {}} registerNoteAnchorRef={() => {}} enableMermaidRendering theme={props.theme}/>
          {alternative.status !== "streaming" || !props.isSubmitting ? <div className="document-version-actions"><button type="button" disabled={alternative.status === "failed" || (alternative.status === "streaming" && props.isSubmitting) || !conversation.messages.find((message)=>message.id===alternative.messageId)?.content.trim()} onClick={() => props.onAcceptVersion(alternative.id)}>Use this version</button><button type="button" onClick={() => setHiddenVersions((current) => [...current, alternative.id])}>Keep current</button></div> : null}
        </section>)}
      </div> : null}
    </li>;
  }

  function renderPromptHistory() {
    if (childNodes) return renderChildNodes();
    return <>
      <header><strong>Prompt history</strong><button aria-label="Close prompt history" type="button" onClick={closePromptHistory}>×</button></header>
      <ol className="document-prompt-list">{historyPrompts.map(renderPromptEntry)}</ol>
    </>;
  }

  function openChildNodes(promptId: string, generation: DocumentValue["generations"][number]) {
    const proposals = proposeAIChildNodes(getGenerationBlocks(document, generation));
    // A passage that already anchors a child is not offered again.
    const anchored = new Set(props.anchors.map(({ anchor }) => `${anchor.sourceBlockId}:${anchor.startOffset}:${anchor.endOffset}`));
    const existing = proposals.filter((proposal) => anchored.has(`${proposal.blockId}:${proposal.from}:${proposal.to}`)).map((proposal) => proposal.id);
    setChildNodes({ promptId, proposals, existing, picked: proposals.map((proposal) => proposal.id).filter((id) => !existing.includes(id)) });
  }

  function renderChildNodes() {
    if (!childNodes) return null;
    const { proposals, picked, existing, created } = childNodes;
    const chosen = proposals.filter((proposal) => picked.includes(proposal.id) && proposal.title.trim());
    const edit = (id: string, title: string) => setChildNodes((current) => current && { ...current, proposals: current.proposals.map((proposal) => proposal.id === id ? { ...proposal, title } : proposal) });
    const toggle = (id: string) => setChildNodes((current) => current && { ...current, picked: current.picked.includes(id) ? current.picked.filter((candidate) => candidate !== id) : [...current.picked, id] });
    return <div className="document-child-nodes" aria-label="Make child nodes" role="group">
      <header><button type="button" className="document-prompt-back" aria-label="Back to prompt history" onClick={() => setChildNodes(null)}>‹</button><strong>Make child nodes</strong><button aria-label="Close child nodes" type="button" onClick={closePromptHistory}>×</button></header>
      {created !== undefined ? <p className="document-child-nodes-done" role="status">Created {created} child {created === 1 ? "node" : "nodes"}. {"They're linked to this document and placed beside it in the map."}</p>
        : !proposals.length ? <p>This response has no headings, list items or paragraphs to split into child nodes.</p> : <>
        <p className="document-child-nodes-hint">{existing.length === proposals.length ? "Every part of this response already has a child node."
          : "Each picked part of this response becomes a child document, linked from its passage here."}</p>
        <ul>{proposals.map((proposal) => <li key={proposal.id}>
          <input type="checkbox" aria-label={`Create child node ${proposal.title || "Untitled"}`} checked={picked.includes(proposal.id)} disabled={existing.includes(proposal.id)} onChange={() => toggle(proposal.id)}/>
          <div><input type="text" aria-label="Child node title" value={proposal.title} disabled={existing.includes(proposal.id)} onChange={(event) => edit(proposal.id, event.target.value)}/>
            <small>{existing.includes(proposal.id) ? "Already a child node" : proposal.content.replace(/\s+/g, " ").slice(0, 120)}</small></div>
        </li>)}</ul>
        <div className="document-version-actions">
          {existing.length < proposals.length ? <button type="button" disabled={!chosen.length} onClick={() => {
            props.onCreateChildNodes?.(chosen);
            setChildNodes((current) => current && { ...current, created: chosen.length });
          }}>Create {chosen.length} child {chosen.length === 1 ? "node" : "nodes"}</button> : null}
          <button type="button" onClick={() => setChildNodes(null)}>Cancel</button>
        </div>
      </>}
    </div>;
  }

  function renderAIComposer() {
    if (!invocation) return null;
    if (mobileKeyboard.mobile) return <MobileAIComposer formRef={composerRef} textareaRef={promptRef}
      prompt={prompt} onPromptChange={typePrompt} onSubmit={() => submit()} onClose={() => dismissAI()} quickActions={quickActionChips}
      quote={invocation.selection?.quote} disabled={props.isSubmitting}
      options={<>
        <div className="document-ai-options"><div role="group" aria-label="Response destination">
          <button aria-pressed={destination === "inline"} onClick={() => setDestination("inline")} type="button">In this document</button>
          <button aria-pressed={destination === "side"} onClick={() => setDestination("side")} type="button">Side document ↗</button>
        </div>
          {invocation.selection && destination === "inline" ? <label><input type="checkbox" checked={replaceSelection} onChange={(event) => setReplaceSelection(event.target.checked)}/>Replace selection</label> : null}
        </div>
        <div className="mobile-ai-options-actions">
          <button type="button" aria-label="Attach documents" onClick={() => fileRef.current?.click()}>＋ Attach</button>
          <button type="button" aria-label="Choose AI model" onClick={() => setModelOpen(true)}>{modelLabel} ⌄</button>
          {props.agentMode ? <AgentModeToggle controls={props.agentMode} disabled={props.isSubmitting}/> : null}
        </div>
      </>}/>;
    return <form ref={composerRef} className="document-ai-composer" onSubmit={(event) => {event.preventDefault();submit();}} onKeyDown={(event)=>{if(event.key==="Escape"){event.preventDefault();event.stopPropagation();dismissAI();}}}>
            <div className="document-ai-heading"><strong>✦ Ask AI</strong><button type="button" aria-label="Close AI prompt" onClick={()=>dismissAI()}>×</button></div>
            <div className="document-ai-fields">
            {invocation.selection?.quote ? <blockquote>{invocation.selection.quote}</blockquote> : null}
            <textarea data-mobile-keyboard inputMode={mobileKeyboard.inputMode} aria-label="AI prompt" placeholder="What would you like to write or explore?" value={prompt} onChange={(event)=>typePrompt(event.target.value)} ref={promptRef} rows={2} onKeyDown={(event)=>{if(event.key==="Enter"&&!event.shiftKey&&!event.nativeEvent.isComposing){event.preventDefault();submit();}}}/>
            {quickActionChips}
            <div className="document-ai-options"><div role="group" aria-label="Response destination"><button aria-pressed={destination==="inline"} onClick={()=>setDestination("inline")} type="button">In this document</button><button aria-pressed={destination==="side"} onClick={()=>setDestination("side")} type="button">Side document ↗</button></div>
              {invocation.selection && destination==="inline" ? <label><input type="checkbox" checked={replaceSelection} onChange={(event)=>setReplaceSelection(event.target.checked)}/>Replace selection</label> : null}</div>
            </div>
            <div className="document-ai-toolbar"><button type="button" aria-label="Attach documents" onClick={()=>fileRef.current?.click()}>＋ Attach</button><button type="button" aria-label="Choose AI model" onClick={()=>setModelOpen(true)}>{modelLabel}⌄</button>{props.agentMode ? <AgentModeToggle controls={props.agentMode} disabled={props.isSubmitting}/> : null}<button className="document-ai-send" type="submit" disabled={!prompt.trim()||props.isSubmitting}>Generate ↑</button></div>
            <small className="document-ai-hint">Uses this document{invocation.selection?.quote ? " and the selected passage" : ""} · Enter to send</small>
          </form>;
  }

  return <article className={`chat-panel document-panel${props.roadmapFill && props.roadmap ? " is-roadmap" : ""}${props.compact ? " is-compact-document" : ""}${props.isActive ? " is-active" : ""}${minimizedSideDocuments.length ? " has-minimized-side-documents" : ""}`} ref={props.registerPanelRef}>
    {minimizedSideDocuments.length ? <nav className="document-side-restores" aria-label="Minimized side documents">
      {minimizedSideDocuments.map((sideDocument) => <button key={sideDocument.id} type="button"
        className="document-side-restore" aria-label={`Open side document: ${sideDocument.title || "Untitled document"}`}
        title={`Open side document: ${sideDocument.title || "Untitled document"}`}
        onClick={() => props.onOpenBranch(sideDocument.id)}>
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14 3H5v18h14v-9M14 3v5h5l-5-5M8 12h3M8 16h3"/>
          <path d="m17 13 3 3-3 3m-4-3h7"/>
        </svg>
      </button>)}
    </nav> : null}
      {(props.bareHeader ? ((conversation.vaultFile && conversation.vaultFile.kind !== "pdf") || conversation.hiddenFromAI || document.marginNote || props.fullScreenToggle)
        : (conversation.vaultFile || props.fullScreenToggle || props.headerLeading || props.onMinimize || props.onClose || conversation.parentId || props.parentBreadcrumbs || props.headerControls || props.childNavigation || props.marginNotesToggle || props.presentationToggle || props.documentMenu || conversation.hiddenFromAI)) ? <header className="document-header">
        <div className="document-header-toolbar">
          {props.headerLeading}
          {props.onMinimize ? <button type="button" className="document-window-button document-minimize-button" aria-label={`Minimize document: ${conversation.title || "Untitled document"}`} title="Minimize document" onClick={props.onMinimize}>−</button> : null}
          {props.parentBreadcrumbs ? props.parentBreadcrumbs : conversation.parentId && !props.bareHeader ? <div className="document-origin" ref={props.registerBranchOriginRef}>
            {!document.marginNote && conversation.branchAnchor ? <span title={conversation.branchAnchor.quote}>{conversation.branchAnchor.quote}</span> : null}
          </div> : null}
          {/* A PDF's page controls float over its pages instead. */}
          {conversation.vaultFile && conversation.vaultFile.kind !== "pdf" ? <div className="document-file-controls" ref={setFileControls} /> : null}
          {conversation.hiddenFromAI ? <span className="document-ai-hidden" role="note"
            title="AI and connected apps can't read this document. Turn it off in the document menu.">Hidden from AI</span> : null}
          <div className={`document-header-actions${document.marginNote ? " document-margin-actions" : ""}`}>
            {props.headerControls}
            {props.childNavigation}
            {props.marginNotesToggle}
            {props.presentationToggle}
            {props.fullScreenToggle}
            {props.documentMenu}
          </div>
          {props.onClose ? <button type="button" className="document-window-button document-close-button" aria-label={`Close document: ${conversation.title || "Untitled document"}`} title="Close document" onClick={props.onClose}>×</button> : null}
        </div>
      </header> : null}
    {props.roadmapFill && props.roadmap ? <div className="document-roadmap-fill">{props.roadmap}</div> : <div className={`document-panel-content${props.marginNotes?.length ? " has-margin-notes" : ""}`}
      style={props.marginNotes?.length ? { "--document-margin-width": `${marginWidth + (props.marginMarks ? marginWiden : 0)}px` } as CSSProperties : undefined}>
    <div className={`panel-body document-body${board ? " is-board" : ""}${htmlFill ? " is-html-page" : ""}${htmlFull ? " is-html-full-screen" : ""}${conversation.vaultFile?.kind === "pdf" ? " is-pdf" : ""}`} data-html-view={htmlFill ? htmlView : undefined}
      role={htmlFull ? "dialog" : undefined} aria-label={htmlFull ? `${conversation.title || "Page"} — full screen` : undefined} ref={bodyRef} onScroll={reportVisibleOutline} onClickCapture={(event)=>{const claim=event.target instanceof Element ? event.target.closest<HTMLElement>("[data-ratchet-claim]") : null;if(claim?.dataset.ratchetClaim && props.onOpenClaim && window.getSelection()?.isCollapsed !== false){props.onOpenClaim(claim.dataset.ratchetClaim);return;}openHighlight(event.target);}} onKeyDownCapture={(event)=>{if(event.key === "Enter" && (event.target as Element).closest?.("[data-annotation-branches]")){event.preventDefault();openHighlight(event.target);}}}>
      {conversation.vaultFile ? <>
        {/* A page's controls live in the header; over a full screen page, which covers the header, they get a slim bar of their own. */}
        {htmlFull ? <div className="html-page-bar" ref={setHtmlBar} /> : null}
        <VaultFileViewer conversation={conversation} file={conversation.vaultFile} anchors={props.anchors} pdfRoadmap={props.pdfRoadmap}
          onSelection={props.onSelection} onClearSelection={props.onClearSelection} onOpenBranch={(id) => { setHtmlFullFor(null); props.onOpenBranch(id); }} toolbarTarget={fileControls}
          htmlLayout={htmlPage ? htmlLayout : undefined} htmlControls={htmlPage ? { target: htmlFull ? htmlBar : props.htmlControlsTarget !== undefined ? props.htmlControlsTarget : fileControls, place: htmlFull ? "bar" : "header", play: props.htmlPlay,
            view: htmlFill ? htmlView : undefined, onView: setHtmlView, full: htmlFull, onFull: (full) => setHtmlFullFor(full ? conversation.id : null) } : undefined} onHtmlEscape={htmlFull ? leaveHtmlFull : undefined}/>
        <div className="vault-file-notes-label">Notes</div>
      </> : null}
      {props.notice}
      {(props.pageBar || props.quiet) && editorMounted ? null : props.aiInstruction}
      {props.roadmap}
      {props.customBody}
      {agentFollowUps.get(TOP_OF_DOCUMENT)?.length ? <div className="document-proposals-top">{agentFollowUps.get(TOP_OF_DOCUMENT)}</div> : null}
      {board ? <Suspense fallback={<p className="document-board" role="status">Loading board…</p>}>
        <BoardCanvas key={`${conversation.id}:${board.id}`} markdown={board.content} theme={props.theme}
          readOnly={streamingIds.includes(board.id)} onChange={(content) => changeBoard(board.id, content)}
          onAskNote={props.onAskBoardNote} />
      </Suspense> : null}
      {!showEditor ? null : editorMounted ? <RichDocumentEditor conversationId={conversation.id} blocks={editorBlocks} sourceMessages={conversation.messages} readOnlyBlockIds={streamingIds} streamingBlockIds={streamingIds} decorations={decorations} hidePlaceholder={Boolean(invocation)}
        moveTargets={props.moveTargets} onMoveBlock={props.onMoveBlock} linkSuggestions={props.linkSuggestions}
        resolveWikiLink={props.resolveWikiLink} onOpenWikiLink={props.onOpenWikiLink} onAskDiagram={props.onAskDiagram} languageLearning={props.languageLearning}
        pageMode={props.pageMode} onPageModeChange={props.onPageModeChange} emptyExamples={props.emptyExamples}
        authorship={authorship ? { mode: authorshipView.mode, onlyMine: authorshipView.onlyMine, runs: authorship.runs } : null}
        compactModes={Boolean(props.pageBar || props.quiet)}
        toolbarStart={props.pageBar || historyPrompts.length || (authorship?.summary.totalLines && authorshipShown) ? <>
          {props.pageBar}
          {authorship && authorshipShown ? <DocumentAuthorshipBar summary={authorship.summary} mode={authorshipView.mode} onlyMine={authorshipView.onlyMine}
            onModeChange={authorshipView.setMode} onOnlyMineChange={authorshipView.setOnlyMine}/> : null}
          {historyPrompts.length ? <PromptHistory count={historyPrompts.length} open={historyOpen} onToggle={togglePromptHistory} onClose={closePromptHistory}
            modal={mobileKeyboard.mobile}>{renderPromptHistory()}</PromptHistory> : null}
        </> : null}
        onChangeBlocks={changeBlocks}
        onHistory={historyAction}
        onReorderBlock={(id,beforeId) => {const current=latestDocument.current;const block=current.blocks.find((item)=>item.id===id);if(!block||id===beforeId)return;const blocks=current.blocks.filter((item)=>item.id!==id);const index=blocks.findIndex((item)=>item.id===beforeId);blocks.splice(index<0?blocks.length:index,0,block);change({...current,blocks}, { beforeFocus: { blockId: id, from: 0, to: 0 }, afterFocus: { blockId: id, from: 0, to: 0 } });}}
        onInvokeAI={(next) => {
          if (next.quickAsk === "nextsteps") {
            props.onClearSelection?.();
            setTimeout(() => props.onNextSteps?.(next.blockId), 0);
            return;
          }
          if (next.quickAsk === "workitout") {
            props.onClearSelection?.();
            // After the edit that removed the typed command has reached the document.
            setTimeout(() => props.onWorkItOut?.(next.blockId), 0);
            return;
          }
          if (next.quickAsk) {
            // A `/` command sends its ask straight away, written where the command was typed.
            if (props.isSubmitting) return;
            const action = askAIQuickAction(next.quickAsk, { title: conversation.title, contents: latestDocument.current.blocks.map((block) => block.content) });
            props.onClearSelection?.();
            // After the edit that removed the typed command has reached the document.
            setTimeout(() => props.onSubmit({ blockId: next.blockId, from: next.offset, to: next.offset, prompt: action.prompt!, destination: "inline", replaceSelection: false, sourceContent: next.markdown }), 0);
            return;
          }
          const open = () => { props.onClearSelection?.(); setInvocation(next); setDestination(next.selection ? defaultSelectionDestination(latestDocument.current.blocks, { sourceBlockId: next.blockId, quote: next.selection.quote }) : "inline"); setReplaceSelection(false); closePromptHistory(); };
          if (mobileKeyboard.mobile) {
            // The prompt opens with the keyboard up: iOS only raises it for a focus made inside
            // the tap (or the keystroke) itself, so render the prompt now and focus it here.
            flushSync(open);
            promptRef.current?.focus();
          } else open();
        }}
        onCaretMenu={props.onCaretMenu ? ({ paragraph, ...menu }) => props.onCaretMenu?.({ ...menu,
          paragraph: paragraph && { ...paragraph, prompt: "", sourceKind: "message", sourceContent: paragraph.quote } }) : undefined}
        onSelectionChange={(selection) => {
          if (!selection) { props.onClearSelection?.(); return; }
          // A passage across lines is read in those lines joined as one block.
          const blocks = selection.joinBlockIds ? joinDocumentBlocks(document.blocks, selection.sourceBlockId, selection.joinBlockIds) : document.blocks;
          props.onSelection({ ...selection, prompt: "", sourceKind: "message", sourceContent: blocks?.find((block) => block.id === selection.sourceBlockId)?.content,
            ...(isWholeDocumentSelection(document.blocks, selection) ? { wholeDocument: true } : {}) });
        }}
        renderBlockPreview={(block)=><MarkdownMessage anchors={[]} codeCells content={block.content} conversationId={conversation.id} messageId={block.sourceMessageId ?? `document:${block.id}`} notes={[]} onOpenBranch={props.onOpenBranch} pendingSelection={null} registerAnchorRef={props.registerAnchorRef} registerNoteAnchorRef={()=>{}} enableMermaidRendering obsidian theme={props.theme}/>}
        renderAfterBlock={(block) => <>
          {props.renderBlockNotes?.(block.id)}
          {document.prompts.filter((item) => promptBlockIds.get(item.id) === block.id && !document.generations.some((generation) => generation.promptId === item.id && generation.alternativeOf)).map(renderPromptMarker)}
          {agentFollowUps.get(block.id)}
          {!mobileKeyboard.mobile && invocation?.blockId === block.id ? renderAIComposer() : null}
        </>}/> : <RichDocumentPlaceholder blocks={editorBlocks} />}
      {props.bookPages}
      {props.isSubmitting && props.hideAgentStatus ? null : props.isSubmitting && (props.agentProgress || (props.agentMode?.enabled && props.agentMode.available))
        ? <div className="document-writing-status is-agent" role="status">
          <div className="document-agent-status-head"><strong>Agent is working</strong><button type="button" onClick={props.onStop}>Stop</button></div>
          <AgentRunLog live steps={props.agentProgress?.steps ?? []} spentMicros={props.agentProgress?.spentMicros}
            thinking={props.agentProgress?.thinking} activity={props.agentProgress?.activity}
            label={props.agentProgress?.label} since={props.agentProgress?.since}
            budgetMicros={props.agentMode?.showBudget ? props.agentMode.budgetMicros : undefined}/>
        </div>
        : props.isSubmitting ? <div className="document-writing-status" role="status">Writing… You can keep reading and editing.<button type="button" onClick={props.onStop}>Stop</button></div> : null}
      {props.error ? <p className="document-error" role="alert">{props.error}</p> : null}
      {conversation.documents?.length || props.uploading ? <div className="document-attachments" aria-label="Attached documents">{conversation.documents?.map((attachment)=><span key={attachment.id}>{attachment.filename}<button type="button" aria-label={`Remove ${attachment.filename}`} onClick={()=>props.onRemoveAttachment(attachment.id)}>×</button></span>)}{props.uploading ? <span>Uploading…</span>:null}</div>:null}
      {props.bodyFooter}
      <input hidden multiple type="file" ref={fileRef} onChange={(event)=>{const files=Array.from(event.target.files??[]);event.target.value="";if(files.length)props.onUpload(files);}}/>
      {promptFlash ? <div className="document-prompt-flash" key={promptFlash.key} aria-hidden="true" style={{ top: promptFlash.top, height: promptFlash.height }} onAnimationEnd={() => setPromptFlash(null)}/> : null}
      {props.marginNotes?.length && marginHeight ? <div className="document-margin-spacer" aria-hidden="true" style={{ top: marginHeight }}/> : null}
    </div>
    {props.marginNotes?.length && props.marginDivider ? props.marginDivider : null}
    {props.marginNotes?.length ? <DocumentMargin bodyRef={bodyRef} documentId={conversation.id} items={props.marginNotes}
      label={`Notes for ${conversation.title || "Untitled document"}`} width={marginWidth} fixedWidth={Boolean(props.marginDivider)}
      activeId={props.activeMarginNoteId} activeNoteKey={props.activeMarginNoteKey} onHeightChange={setMarginHeight}
      marks={props.marginMarks} noteWidth={props.marginNoteWidth} onWidenChange={setMarginWiden}/> : null}
    <BackToTopButton scrollRef={bodyRef} active={props.isActive}/>
    </div>}
    {mobileKeyboard.mobile && invocation && <MobileComposerViewport>{renderAIComposer()}</MobileComposerViewport>}
    <AnnotationPreview containerRef={bodyRef} anchors={props.anchors} notes={conversation.notes??[]} onOpenBranch={props.onOpenBranch} onOpenNote={props.onOpenNote} onRemoveLink={props.onRemoveLink}/>
    <ServicePickerModal contextControls={props.aiControls} currentModelId={conversation.modelId} currentServiceId={conversation.serviceId} isOpen={modelOpen} onClose={()=>setModelOpen(false)} onSelectModel={props.onModelChange} recentSelections={props.recentModelSelections}/>
  </article>;
}
