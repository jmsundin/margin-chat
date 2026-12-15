import {
  lazy,
  Suspense,
  useContext,
  useEffect,
  useId,
  useMemo,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from "react";
import { createPortal } from "react-dom";
import { renderMarkdownToHtml, renderObsidianMarkdownToHtml } from "../lib/markdown";
import { DIAGRAM_ENLARGE_EVENT, MERMAID_BLOCK_SELECTOR, drawMermaidBlock, getMermaidConfig, parseDiagramStages, renderMermaid, setMermaidStatus } from "../lib/mermaidDiagrams";
import { getHeadingOutlineId } from "../lib/chatOutline";
import {
  buildMessageDecorations,
  getMessageDecorationKey,
  partitionDecoratedText,
  type MessageDecoration,
} from "../lib/messageDecorations";
import type { ConversationNote, MessageAnchorLink, SelectionDraft } from "../types";
import { findRunnableFences } from "../lib/codeRunner/languages";
import { CodeCellScopeContext, type CodeCellScope } from "../lib/codeRunner/codeCellScope";

const CodeCell = lazy(() => import("./CodeCell"));
const RUNNABLE_BLOCK = /<pre class="message-code-block"[^>]*\sdata-runnable="[a-z]+"[^>]*>[\s\S]*?<\/pre>/gu;

interface MarkdownMessageProps {
  anchors: MessageAnchorLink[];
  className?: string;
  /** Show SQL, Python, JS, TS, Java, C, C++, Rust, HTML and CSS code blocks as runnable cells (documents). */
  codeCells?: boolean;
  content: string;
  conversationId: string;
  enableMermaidRendering: boolean;
  messageId: string;
  /** Vault documents read wiki links, callouts and hidden comments the way Obsidian does. */
  obsidian?: boolean;
  notes: ConversationNote[];
  onOpenBranch: (conversationId: string) => void;
  pendingSelection: SelectionDraft | null;
  registerAnchorRef: (
    branchConversationId: string,
    element: HTMLSpanElement | null,
  ) => void;
  registerNoteAnchorRef: (
    noteId: string,
    element: HTMLSpanElement | null,
  ) => void;
  theme: "light" | "dark";
}

const INTERACTIVE_MERMAID_SELECTOR =
  '.message-mermaid-diagram[data-mermaid-interactive="true"]';
const MERMAID_VIEWER_PADDING_PX = 24;
const MERMAID_VIEWER_MAX_SCALE = 4;
const MERMAID_VIEWER_MIN_SCALE = 0.35;

type MermaidViewerState = {
  height: number;
  source: string;
  width: number;
};

type MermaidViewerTransform = {
  scale: number;
  x: number;
  y: number;
};

type MermaidViewerDragState = {
  originX: number;
  originY: number;
  pointerId: number;
  startX: number;
  startY: number;
};

function buildMermaidRenderId(messageId: string, index: number) {
  return `mermaid-${messageId.replace(/[^a-z0-9_-]/gi, "-")}-${index}`;
}

function clampMermaidScale(scale: number) {
  return Math.min(MERMAID_VIEWER_MAX_SCALE, Math.max(MERMAID_VIEWER_MIN_SCALE, scale));
}

function parseNumericAttribute(value: string | null) {
  if (!value) {
    return null;
  }

  const parsed = Number.parseFloat(value);

  return Number.isFinite(parsed) ? parsed : null;
}

function getMermaidDiagramSize(diagram: HTMLElement) {
  const svg = diagram.querySelector("svg");

  if (svg) {
    const viewBox = svg.getAttribute("viewBox");

    if (viewBox) {
      const [left, top, width, height] = viewBox
        .trim()
        .split(/[\s,]+/)
        .map((value) => Number.parseFloat(value));

      if (
        Number.isFinite(left) &&
        Number.isFinite(top) &&
        Number.isFinite(width) &&
        Number.isFinite(height) &&
        width > 0 &&
        height > 0
      ) {
        return { height, width };
      }
    }

    const width = parseNumericAttribute(svg.getAttribute("width"));
    const height = parseNumericAttribute(svg.getAttribute("height"));

    if (width && height) {
      return { height, width };
    }

    const rect = svg.getBoundingClientRect();

    if (rect.width > 0 && rect.height > 0) {
      return { height: rect.height, width: rect.width };
    }
  }

  const fallbackRect = diagram.getBoundingClientRect();

  return {
    height: Math.max(fallbackRect.height, 240),
    width: Math.max(fallbackRect.width, 320),
  };
}

function buildMermaidViewerTransform(
  viewportWidth: number,
  viewportHeight: number,
  diagramWidth: number,
  diagramHeight: number,
): MermaidViewerTransform {
  const safeDiagramWidth = Math.max(diagramWidth, 1);
  const safeDiagramHeight = Math.max(diagramHeight, 1);
  const safeViewportWidth = Math.max(viewportWidth, MERMAID_VIEWER_PADDING_PX * 2);
  const safeViewportHeight = Math.max(viewportHeight, MERMAID_VIEWER_PADDING_PX * 2);
  const fitScale = clampMermaidScale(
    Math.min(
      (safeViewportWidth - MERMAID_VIEWER_PADDING_PX * 2) / safeDiagramWidth,
      (safeViewportHeight - MERMAID_VIEWER_PADDING_PX * 2) / safeDiagramHeight,
    ),
  );

  return {
    scale: fitScale,
    x: (safeViewportWidth - safeDiagramWidth * fitScale) / 2,
    y: (safeViewportHeight - safeDiagramHeight * fitScale) / 2,
  };
}

function findInteractiveMermaidDiagram(target: EventTarget | null) {
  if (!(target instanceof Element)) {
    return null;
  }

  return target.closest<HTMLElement>(INTERACTIVE_MERMAID_SELECTOR);
}

function findInteractiveBranchAnchor(target: EventTarget | null) {
  if (!(target instanceof Element)) {
    return null;
  }

  return target.closest<HTMLElement>("[data-branch-conversation-id]");
}

function applyDecorations(
  root: HTMLDivElement,
  decorations: MessageDecoration[],
  registerAnchorRef: (
    branchConversationId: string,
    element: HTMLSpanElement | null,
  ) => void,
  registerNoteAnchorRef: (
    noteId: string,
    element: HTMLSpanElement | null,
  ) => void,
) {
  if (!decorations.length) {
    return { anchorIds: [], noteIds: [] };
  }

  const textNodes: Text[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);

  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.textContent?.length) {
      textNodes.push(node as Text);
    }
  }

  const anchorElements = new Map<string, HTMLSpanElement>();
  const noteElements = new Map<string, HTMLSpanElement>();
  let globalOffset = 0;

  for (const textNode of textNodes) {
    const text = textNode.textContent ?? "";
    const segments = partitionDecoratedText(text, decorations, globalOffset);
    globalOffset += text.length;

    if (!segments.some((segment) => segment.active.length)) continue;

    const fragment = document.createDocumentFragment();
    for (const { active, value } of segments) {
      if (!active.length) {
        fragment.append(value);
        continue;
      }

      const branch = active.find((item) => item.type === "anchor");
      const activeNotes = active.filter((item) => item.type === "note");
      const activeBranches = active.filter((item) => item.type === "anchor");
      const mark = document.createElement("mark");
      mark.className = `message-anchor${active.some((item) => item.type === "note") ? " is-note-anchor" : ""}${active.some((item) => item.type === "preview") ? " is-pending-selection" : ""}`;
      if (activeBranches.length) mark.dataset.annotationBranches = JSON.stringify(activeBranches.map((item) => item.branchConversationId));
      if (activeNotes.length) mark.dataset.annotationNotes = JSON.stringify(activeNotes.map((item) => item.noteId));

      if (branch?.type === "anchor") {
        mark.dataset.branchConversationId = branch.branchConversationId;
        mark.setAttribute("aria-label", `Open branch ${branch.title}`);
        mark.setAttribute("role", "link");
        mark.tabIndex = 0;
      } else if (active.some((item) => item.type === "note")) {
        mark.setAttribute("aria-label", "Text with a margin note");
        mark.setAttribute("role", "link");
        mark.tabIndex = 0;
      }

      const innerSpan = document.createElement("span");
      innerSpan.textContent = value;
      mark.append(innerSpan);
      fragment.append(mark);

      if (branch?.type === "anchor" && !anchorElements.has(branch.branchConversationId)) {
        anchorElements.set(branch.branchConversationId, innerSpan);
      }

      for (const note of activeNotes) {
        if (note.type === "note") {
          noteElements.set(note.noteId, innerSpan);
        }
      }
    }

    textNode.replaceWith(fragment);
  }

  for (const [branchConversationId, element] of anchorElements) {
    registerAnchorRef(branchConversationId, element);
  }

  for (const [noteId, element] of noteElements) {
    registerNoteAnchorRef(noteId, element);
  }

  return {
    anchorIds: [...anchorElements.keys()],
    noteIds: [...noteElements.keys()],
  };
}

export default function MarkdownMessage({
  anchors,
  className,
  codeCells = false,
  content,
  conversationId,
  enableMermaidRendering,
  obsidian = false,
  messageId,
  notes,
  onOpenBranch,
  pendingSelection,
  registerAnchorRef,
  registerNoteAnchorRef,
  theme,
}: MarkdownMessageProps) {
  const contentRef = useRef<HTMLDivElement>(null);
  const decorationsRef = useRef<MessageDecoration[]>([]);
  const registerAnchorRefRef = useRef(registerAnchorRef);
  const registerNoteAnchorRefRef = useRef(registerNoteAnchorRef);
  const registeredAnchorIdsRef = useRef<string[]>([]);
  const registeredNoteIdsRef = useRef<string[]>([]);
  const viewerDragRef = useRef<MermaidViewerDragState | null>(null);
  const viewerRenderCountRef = useRef(0);
  // Several previews of one message (a document's tables and diagrams render one by one) each draw their own diagrams.
  const renderScope = useId();
  const viewerTransformRef = useRef<MermaidViewerTransform>({
    scale: 1,
    x: 0,
    y: 0,
  });
  const viewerViewportRef = useRef<HTMLDivElement>(null);
  const openViewerRef = useRef<(diagram: HTMLElement) => void>(() => {});
  const [activeViewer, setActiveViewer] = useState<MermaidViewerState | null>(null);
  const [isViewerDragging, setViewerDragging] = useState(false);
  const [viewerError, setViewerError] = useState<string | null>(null);
  const [viewerSvgMarkup, setViewerSvgMarkup] = useState<string | null>(null);
  const [viewerTransform, setViewerTransform] = useState<MermaidViewerTransform>({
    scale: 1,
    x: 0,
    y: 0,
  });
  const fullHtml = obsidian ? renderObsidianMarkdownToHtml(content) : renderMarkdownToHtml(content);
  // Runnable code blocks become slots that code cells fill. The page around them is
  // drawn from this "skeleton", so typing in a cell (which changes the Markdown)
  // doesn't redraw the page and take the cell's focus away.
  const fences = useMemo(() => codeCells ? findRunnableFences(content) : [], [codeCells, content]);
  const renderedHtml = useMemo(() => {
    if (!fences.length) return fullHtml;
    const blocks = fullHtml.match(RUNNABLE_BLOCK) ?? [];
    // Fences inside lists or quotes can read differently; then leave every block as plain code.
    if (blocks.length !== fences.length) return fullHtml;
    let index = 0;
    return fullHtml.replace(RUNNABLE_BLOCK, () => `<div class="code-cell-slot" data-code-cell-slot="${index++}"></div>`);
  }, [fences, fullHtml]);
  const [cellSlots, setCellSlots] = useState<HTMLElement[]>([]);
  const outerScope = useContext(CodeCellScopeContext);
  const cellScope = useMemo<CodeCellScope>(() => outerScope ?? { cells: fences.map(({ language, source }) => ({ language, source })), offset: 0 }, [outerScope, fences]);
  const decorations = buildMessageDecorations(anchors, notes, pendingSelection);
  const decorationsKey = getMessageDecorationKey(decorations);

  decorationsRef.current = decorations;
  registerAnchorRefRef.current = registerAnchorRef;
  registerNoteAnchorRefRef.current = registerNoteAnchorRef;
  viewerTransformRef.current = viewerTransform;

  function resetViewerTransform(nextViewer = activeViewer) {
    const viewport = viewerViewportRef.current;

    if (!viewport || !nextViewer) {
      return;
    }

    setViewerTransform(
      buildMermaidViewerTransform(
        viewport.clientWidth,
        viewport.clientHeight,
        nextViewer.width,
        nextViewer.height,
      ),
    );
  }

  function closeViewer() {
    viewerDragRef.current = null;
    setViewerDragging(false);
    setViewerError(null);
    setViewerSvgMarkup(null);
    setActiveViewer(null);
  }

  function updateViewerScale(nextScale: number, anchorX?: number, anchorY?: number) {
    setViewerTransform((current) => {
      const viewport = viewerViewportRef.current;
      const clampedScale = clampMermaidScale(nextScale);

      if (!viewport || clampedScale === current.scale) {
        return current;
      }

      const nextAnchorX = anchorX ?? viewport.clientWidth / 2;
      const nextAnchorY = anchorY ?? viewport.clientHeight / 2;
      const contentX = (nextAnchorX - current.x) / current.scale;
      const contentY = (nextAnchorY - current.y) / current.scale;

      return {
        scale: clampedScale,
        x: nextAnchorX - contentX * clampedScale,
        y: nextAnchorY - contentY * clampedScale,
      };
    });
  }

  function openViewer(diagram: HTMLElement) {
    const block = diagram.closest<HTMLElement>(MERMAID_BLOCK_SELECTOR);
    const fullSource = block?.querySelector("code")?.textContent?.trim() ?? "";
    // A staged diagram opens at the stage on screen, not the finished diagram.
    const stages = block?.classList.contains("is-staged") ? parseDiagramStages(fullSource) : null;
    const stage = Number(block?.dataset.stage ?? 0);
    const source = stages?.[stage]?.source.trim() ?? fullSource;

    if (!source) {
      return;
    }

    const nextViewer = {
      ...getMermaidDiagramSize(diagram.querySelector<HTMLElement>(".diagram-stage-view.is-current") ?? diagram),
      source,
    };

    setViewerError(null);
    setViewerSvgMarkup(null);
    setActiveViewer(nextViewer);
    setViewerTransform({
      scale: 1,
      x: 0,
      y: 0,
    });
  }

  openViewerRef.current = openViewer;

  function handleMarkdownClick(event: ReactMouseEvent<HTMLDivElement>) {
    const branchAnchor = findInteractiveBranchAnchor(event.target);

    if (branchAnchor) {
      const selection = window.getSelection();

      if (selection && !selection.isCollapsed) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      onOpenBranch(branchAnchor.dataset.branchConversationId!);
      return;
    }

    const diagram = findInteractiveMermaidDiagram(event.target);

    if (!diagram) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    openViewer(diagram);
  }

  function handleMarkdownKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Enter" && event.key !== " ") {
      return;
    }

    const branchAnchor = findInteractiveBranchAnchor(event.target);

    if (branchAnchor) {
      event.preventDefault();
      event.stopPropagation();
      onOpenBranch(branchAnchor.dataset.branchConversationId!);
      return;
    }

    const diagram = findInteractiveMermaidDiagram(event.target);

    if (!diagram) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    openViewer(diagram);
  }

  function handleViewerPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) {
      return;
    }

    const viewport = viewerViewportRef.current;

    if (!viewport) {
      return;
    }

    event.preventDefault();
    viewport.setPointerCapture(event.pointerId);
    viewerDragRef.current = {
      originX: viewerTransformRef.current.x,
      originY: viewerTransformRef.current.y,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
    };
    setViewerDragging(true);
  }

  function handleViewerPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const dragState = viewerDragRef.current;

    if (!dragState || dragState.pointerId !== event.pointerId) {
      return;
    }

    event.preventDefault();
    setViewerTransform((current) => ({
      ...current,
      x: dragState.originX + event.clientX - dragState.startX,
      y: dragState.originY + event.clientY - dragState.startY,
    }));
  }

  function finishViewerDrag(pointerId?: number) {
    if (
      pointerId !== undefined &&
      viewerDragRef.current &&
      viewerDragRef.current.pointerId !== pointerId
    ) {
      return;
    }

    viewerDragRef.current = null;
    setViewerDragging(false);
  }

  function handleViewerWheel(event: ReactWheelEvent<HTMLDivElement>) {
    const viewport = viewerViewportRef.current;

    if (!viewport) {
      return;
    }

    event.preventDefault();

    const rect = viewport.getBoundingClientRect();
    const anchorX = event.clientX - rect.left;
    const anchorY = event.clientY - rect.top;
    const nextScale =
      event.deltaY < 0
        ? viewerTransformRef.current.scale * 1.12
        : viewerTransformRef.current.scale / 1.12;

    updateViewerScale(nextScale, anchorX, anchorY);
  }

  useLayoutEffect(() => {
    const root = contentRef.current;
    const nextRegisterAnchorRef = registerAnchorRefRef.current;
    const nextRegisterNoteAnchorRef = registerNoteAnchorRefRef.current;

    if (!root) {
      return;
    }

    for (const branchConversationId of registeredAnchorIdsRef.current) {
      nextRegisterAnchorRef(branchConversationId, null);
    }

    for (const noteId of registeredNoteIdsRef.current) {
      nextRegisterNoteAnchorRef(noteId, null);
    }

    root.innerHTML = renderedHtml;
    const slots = [...root.querySelectorAll<HTMLElement>("[data-code-cell-slot]")];
    setCellSlots((current) => current.length === slots.length && current.every((slot, index) => slot === slots[index]) ? current : slots);
    root
      .querySelectorAll<HTMLElement>("h1, h2, h3")
      .forEach((heading, headingIndex) => {
        heading.dataset.chatOutlineId = getHeadingOutlineId(
          messageId,
          headingIndex,
        );
        heading.tabIndex = -1;
      });
    const registeredIds = applyDecorations(
      root,
      decorationsRef.current,
      nextRegisterAnchorRef,
      nextRegisterNoteAnchorRef,
    );
    registeredAnchorIdsRef.current = registeredIds.anchorIds;
    registeredNoteIdsRef.current = registeredIds.noteIds;

    return () => {
      const currentRegisterAnchorRef = registerAnchorRefRef.current;

      for (const branchConversationId of registeredAnchorIdsRef.current) {
        currentRegisterAnchorRef(branchConversationId, null);
      }

      const currentRegisterNoteAnchorRef = registerNoteAnchorRefRef.current;

      for (const noteId of registeredNoteIdsRef.current) {
        currentRegisterNoteAnchorRef(noteId, null);
      }

      registeredAnchorIdsRef.current = [];
      registeredNoteIdsRef.current = [];
    };
  }, [decorationsKey, renderedHtml]);

  useEffect(() => {
    const root = contentRef.current;

    if (!root || !enableMermaidRendering) {
      return;
    }

    const mermaidBlocks = [
      ...root.querySelectorAll<HTMLElement>(MERMAID_BLOCK_SELECTOR),
    ];

    if (!mermaidBlocks.length) {
      return;
    }

    let cancelled = false;

    const renderMermaidBlocks = async () => {
      const { default: mermaid } = await import("mermaid");

      if (cancelled) {
        return;
      }

      mermaid.initialize(getMermaidConfig(theme));

      for (const [index, block] of mermaidBlocks.entries()) {
        const source = block.querySelector("code")?.textContent ?? "";
        const diagram = block.querySelector<HTMLElement>(".message-mermaid-diagram");

        if (!source.trim() || !diagram) {
          continue;
        }

        try {
          await drawMermaidBlock(mermaid, block, diagram, source, buildMermaidRenderId(`${messageId}-${renderScope}`, index));

          if (cancelled) {
            return;
          }

          diagram.dataset.mermaidInteractive = "true";
          diagram.tabIndex = 0;
          diagram.setAttribute("aria-label", "Open Mermaid diagram fullscreen");
          diagram.setAttribute("role", "button");
          block.classList.add("is-rendered");
          block.classList.remove("has-error");
          setMermaidStatus(block, null);
        } catch (error) {
          if (cancelled) {
            return;
          }

          block.classList.remove("is-rendered");
          block.classList.add("has-error");
          diagram.innerHTML = "";
          delete diagram.dataset.mermaidInteractive;
          diagram.removeAttribute("aria-label");
          diagram.removeAttribute("role");
          diagram.removeAttribute("tabindex");
          setMermaidStatus(
            block,
            error instanceof Error && error.message
              ? `Mermaid render error: ${error.message}`
              : "Mermaid render error: diagram source is shown instead.",
          );
        }
      }
    };

    void renderMermaidBlocks();

    return () => {
      cancelled = true;
    };
  }, [
    decorationsKey,
    enableMermaidRendering,
    messageId,
    renderedHtml,
    renderScope,
    theme,
  ]);

  // A staged diagram's Enlarge button (its stepper's listener sends this event) opens the viewer.
  useEffect(() => {
    const root = contentRef.current;
    if (!root) return;
    const enlarge = (event: Event) => {
      const diagram = (event.target as Element | null)?.querySelector?.<HTMLElement>(".message-mermaid-diagram");
      if (!diagram?.querySelector("svg")) return;
      event.preventDefault();
      openViewerRef.current(diagram);
    };
    root.addEventListener(DIAGRAM_ENLARGE_EVENT, enlarge);
    return () => root.removeEventListener(DIAGRAM_ENLARGE_EVENT, enlarge);
  }, []);

  useLayoutEffect(() => {
    if (!activeViewer) {
      return;
    }

    resetViewerTransform(activeViewer);
  }, [activeViewer]);

  useEffect(() => {
    if (!activeViewer) {
      return;
    }

    let cancelled = false;

    const renderViewerDiagram = async () => {
      const { default: mermaid } = await import("mermaid");

      if (cancelled) {
        return;
      }

      mermaid.initialize(getMermaidConfig(theme));

      try {
        const { svg } = await renderMermaid(
          mermaid,
          buildMermaidRenderId(
            `${messageId}-viewer-${viewerRenderCountRef.current}`,
            viewerRenderCountRef.current,
          ),
          activeViewer.source,
        );

        if (cancelled) {
          return;
        }

        viewerRenderCountRef.current += 1;
        setViewerSvgMarkup(svg);
        setViewerError(null);
      } catch (error) {
        if (cancelled) {
          return;
        }

        setViewerSvgMarkup(null);
        setViewerError(
          error instanceof Error && error.message
            ? error.message
            : "Unable to open this Mermaid diagram fullscreen.",
        );
      }
    };

    void renderViewerDiagram();

    return () => {
      cancelled = true;
    };
  }, [activeViewer, messageId, theme]);

  useEffect(() => {
    if (!activeViewer) {
      return;
    }

    const previousOverflow = document.body.style.overflow;

    function handleWindowKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        closeViewer();
      }
    }

    function handleWindowResize() {
      resetViewerTransform();
    }

    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleWindowKeyDown);
    window.addEventListener("resize", handleWindowResize);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleWindowKeyDown);
      window.removeEventListener("resize", handleWindowResize);
    };
  }, [activeViewer]);

  const viewerOverlay =
    activeViewer && typeof document !== "undefined"
      ? createPortal(
          <div
            className="mermaid-viewer-backdrop"
            onClick={closeViewer}
            role="presentation"
          >
            <div
              aria-label="Mermaid diagram viewer"
              aria-modal="true"
              className="mermaid-viewer"
              onClick={(event) => event.stopPropagation()}
              role="dialog"
            >
              <div className="mermaid-viewer-head">
                <div className="mermaid-viewer-copy">
                  <strong>Mermaid Diagram</strong>
                  <span>Drag to move. Use the wheel or controls to zoom.</span>
                </div>

                <div className="mermaid-viewer-actions">
                  <span className="mermaid-viewer-zoom-label">
                    {Math.round(viewerTransform.scale * 100)}%
                  </span>
                  <button
                    className="mermaid-viewer-button"
                    onClick={() => updateViewerScale(viewerTransform.scale / 1.18)}
                    type="button"
                  >
                    -
                  </button>
                  <button
                    className="mermaid-viewer-button"
                    onClick={() => resetViewerTransform()}
                    type="button"
                  >
                    Fit
                  </button>
                  <button
                    className="mermaid-viewer-button"
                    onClick={() => updateViewerScale(viewerTransform.scale * 1.18)}
                    type="button"
                  >
                    +
                  </button>
                  <button
                    className="mermaid-viewer-button is-primary"
                    onClick={closeViewer}
                    type="button"
                  >
                    Close
                  </button>
                </div>
              </div>

              <div className="mermaid-viewer-stage">
                <div
                  ref={viewerViewportRef}
                  className={
                    isViewerDragging
                      ? "mermaid-viewer-viewport is-dragging"
                      : "mermaid-viewer-viewport"
                  }
                  onLostPointerCapture={(event) => finishViewerDrag(event.pointerId)}
                  onPointerCancel={(event) => finishViewerDrag(event.pointerId)}
                  onPointerDown={handleViewerPointerDown}
                  onPointerMove={handleViewerPointerMove}
                  onPointerUp={(event) => finishViewerDrag(event.pointerId)}
                  onWheel={handleViewerWheel}
                >
                  {viewerError ? (
                    <div className="mermaid-viewer-state is-error" role="alert">
                      {viewerError}
                    </div>
                  ) : viewerSvgMarkup ? (
                    <div
                      className="mermaid-viewer-canvas"
                      style={{
                        height: `${activeViewer.height}px`,
                        transform: `translate(${viewerTransform.x}px, ${viewerTransform.y}px) scale(${viewerTransform.scale})`,
                        width: `${activeViewer.width}px`,
                      }}
                    >
                      <div
                        className="mermaid-viewer-diagram"
                        dangerouslySetInnerHTML={{ __html: viewerSvgMarkup }}
                      />
                    </div>
                  ) : (
                    <div className="mermaid-viewer-state">Rendering diagram…</div>
                  )}
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      <div
        ref={contentRef}
        className={className ? `${className} is-markdown` : "message-content is-markdown"}
        data-message-bubble="true"
        data-conversation-id={conversationId}
        data-message-id={messageId}
        onClick={handleMarkdownClick}
        onKeyDown={handleMarkdownKeyDown}
      />
      {viewerOverlay}
      {cellSlots.map((slot, index) => {
        const fence = fences[index];
        if (!fence || !slot.isConnected) return null;
        return createPortal(
          <CodeCellScopeContext.Provider value={cellScope}>
            <Suspense fallback={<pre className="message-code-block code-cell-loading">{fence.source}</pre>}>
              <CodeCell dark={theme === "dark"} index={index} language={fence.language} source={fence.source} />
            </Suspense>
          </CodeCellScopeContext.Provider>,
          slot,
          `code-cell-${index}`,
        );
      })}
    </>
  );
}
