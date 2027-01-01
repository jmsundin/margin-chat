import "../lib/dictationEditors";
import { Annotation, ChangeSet, Compartment, EditorSelection, EditorState, MapMode, Prec, StateEffect, StateField, Transaction, type Extension, type Range, type Text } from "@codemirror/state";
import { Decoration, EditorView, WidgetType, drawSelection, keymap, layer, type DecorationSet, type LayerMarker, type ViewUpdate } from "@codemirror/view";
import { cursorCharLeft, cursorCharRight, cursorLineDown, cursorLineUp, defaultKeymap, history, historyKeymap, indentLess, indentMore } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { syntaxTree } from "@codemirror/language";
import { indentFolding } from "../lib/indentFolding";
import { GFM } from "@lezer/markdown";
import { lazy, memo, Suspense, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal, flushSync } from "react-dom";
import { getDocumentBlockAuthorship, type DocumentBlock } from "@margin-chat/workspace-contracts";
import type { RichDocumentAuthorship, RichDocumentEditorProps, RichDocumentInvocation, RichDocumentRect, RichDocumentSelection } from "./RichDocumentEditor";
import { describeAge, describeRun } from "../lib/documentAuthorship";
import { notePaste, watchEditorCopies } from "../lib/pastedLines";
import { renderObsidianMarkdownToHtml } from "../lib/markdown";
import { codeLineBreak, getMarkdownBackspaceEdit, getMarkdownEnterEdit, lineKindChanges, listIndentChanges, type TextChange } from "../lib/markdownEditing";
import { formatDocumentDateTime } from "../lib/documentDateTime";
import { drawingMarkdown, EMPTY_DRAWING, isDrawingMarkdown, readDrawing } from "../lib/documentDrawing";
import { findMermaidFences, MERMAID_BLOCK_SELECTOR, replaceMermaidFence } from "../lib/mermaidDiagrams";
import { findRunnableFences, writeFenceSource } from "../lib/codeRunner/languages";
import { CodeCellScopeContext, type CodeCellScope } from "../lib/codeRunner/codeCellScope";
import { freshDocumentBlockId, isDraftBlockId, reconcileDocumentBlocks, sameBlockList } from "../lib/continuousDocument";
import { isMediaFile, parseMediaBlock } from "../lib/documentMedia";
import { useVaultMedia } from "../lib/vaultMedia";
import { useAppUpdateGuard } from "../lib/appUpdateSafety";
import type { DocumentEditFocus, DocumentEditOptions } from "../lib/documentEditHistory";
import { openMobileKeyboard, useMobileKeyboard } from "./MobileKeyboard";
import { CARET_MENU_HEIGHT, placeCaretMenu, typingAreaBottom, typingAreaTop } from "../lib/typingArea";
import { filterSlashCommands, findSlashQuery, SLASH_LINE_PREFIX, slashSnippet, withLinePrefix, type SlashCommand } from "../lib/slashCommands";
import SlashCommandMenu, { type SlashMenuState } from "./SlashCommandMenu";
import { detectVisitorPlatform } from "../lib/platform";
import { TYPING_SEND_MAX_MS, TYPING_SEND_PAUSE_MS, typedInPlace, withTypedBlocks } from "../lib/typingBatch";
import { autoChangeLabel, detectAutoChange, doubleSpacePeriod, gentleBackspaceAfterCompletion, revertedText, phoneTypingAids, PERIOD_EVENT, REVERT_EVENT, typingAidAttributes, type AutoChange } from "../lib/typingAids";
import { MicIcon, useDictationButton } from "./DictationButton";
import { dictationShortcutLabel, requestDictation } from "../lib/dictation";
import DocumentMedia, { MediaInsertForm } from "./DocumentMedia";
import MathEquationDialog from "./MathEquationDialog";
import { addTableColumn, addTableRow, deleteTableColumn, deleteTableRow, parseMarkdownTable, setTableCell, tableCellSource, tableCellSourceOffset, tableCellSpan, tableCellText, type TableChange } from "../lib/markdownTable";
import { caretInCellText, markTablePassages, tableCellAt, tableCellElement } from "../lib/liveTableDom";
import { BLOCK_SEPARATOR, blockIndexAt, blockSelection, isTableBlock, layoutBlocks, liveBlockInfo, reflowBlocks, renderedTableSelection, snapOutOfGaps, visibleEnd, type LiveBlock, type TextSource, type TextSpan } from "../lib/liveDocument";
import { livePreviewInline, textLinkAt, textLinkIsBeingEdited, type LivePreviewMode, type TextLink } from "../lib/livePreviewMarkdown";
import { openLinkInNewTab } from "../lib/documentLinkOpening";
import { readDocumentViewMode, saveDocumentViewMode, subscribeDocumentEditorPreference } from "../lib/documentEditorPreference";
import { editorViewFor } from "../lib/documentModes";
import { EDITOR_ACTIONS_ATTRIBUTE, WRAPPING_MARKS, insertedText, isCaretMove, lineCommandKind, listenForEditorCommands, type EditorCommand } from "../lib/editorCommands";
import { findWikiLinkAround, findWikiLinkQuery, type WikiLinkDocument, type WikiLinkSuggestion } from "../lib/wikiLinkSuggestions";
import WikiLinkMenu, { type WikiLinkMenuState } from "./WikiLinkMenu";
import { LanguageLearningBar } from "./LanguageLookup";
import { LanguageReader } from "./LanguageReader";
import { defaultLanguagePair, rememberLanguagePair } from "../lib/languageLearning";
import { watchLongPress, type LongPressPoint } from "../lib/longPress";
import { registerFindTarget } from "../lib/documentFind";
import { currentFindMatch, liveFindField, setFindQuery, stepFind, type LiveFindState } from "../lib/liveDocumentFind";
import DocumentFindBar from "./DocumentFindBar";
import "./LiveDocumentEditor.css";
const DocumentDrawing = lazy(() => import("./DocumentDrawing"));
const DrawingDialog = lazy(() => import("./DocumentDrawing").then((module) => ({ default: module.DrawingDialog })));
const MermaidDiagramDialog = lazy(() => import("./MermaidDiagramDialog"));

/**
 * The document editor as Obsidian's Live Preview: one CodeMirror editor over
 * the document's Markdown. A line is rendered until the cursor reaches it,
 * then shows its Markdown. Source mode shows the file as saved; Reading mode
 * renders everything. Blocks keep their IDs, so notes, branches and AI
 * provenance stay attached as the text changes.
 */

const externalSync = Annotation.define<boolean>();
/** How long after the last keystroke the Ask AI button comes back under the caret. */
const ASK_BUTTON_TYPING_PAUSE_MS = 900;
const askButtonMeasure = {};
const autoChangeMeasure = {};
const linkMenuMeasure = {};
/** How far from the drawn caret a fingertip still counts as tapping on it. */
const CARET_TAP_SLOP_X = 32;
const CARET_TAP_SLOP_Y = 10;
/** Taps this close together in time and place count as a double (or triple) tap. */
const MULTI_TAP_MS = 350;
const MULTI_TAP_SLOP = 24;
/** A caret closer than this to the keyboard's edge counts as out of view. */
const CARET_FOLLOW_EDGE = 8;
const followCaretMeasure = {};
/** The share of the remaining distance the page covers each frame while it glides to the caret. */
const CARET_GLIDE_SHARE = 0.16;
/** The nearest ancestor that scrolls up and down: the page the editor sits in. */
function scrollParentOf(element: HTMLElement) {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (/(auto|scroll)/.test(style.overflowY)) return node;
  }
  return null;
}
const slashMenuMeasure = {};

/**
 * Where a caret menu (`/` commands, `[[` links) goes on screen, for the `/` or `[[` at `from`. The menu floats over
 * the whole window, so a small editor, such as a margin note, never cuts it off: it opens below the line, or above
 * it when there's more room there, and stays inside the window. Null while the line is scrolled out of sight.
 */
function placeFloatingCaretMenu(view: EditorView, from: number, width: number) {
  const start = view.coordsAtPos(from);
  if (!start) return null;
  const win = view.dom.ownerDocument.defaultView ?? window;
  const scroller = scrollParentOf(view.dom)?.getBoundingClientRect();
  const visibleTop = typingAreaTop(win), visibleBottom = typingAreaBottom(win);
  if (start.bottom < Math.max(visibleTop, scroller?.top ?? -Infinity) || start.top > Math.min(visibleBottom, scroller?.bottom ?? Infinity)) return null;
  const { above, maxHeight } = placeCaretMenu({ lineTop: start.top, lineBottom: start.bottom, visibleTop, visibleBottom });
  const room = win.document.documentElement.clientWidth || win.innerWidth;
  return {
    top: Math.round(above ? start.top - 4 : start.bottom + 4),
    left: Math.round(Math.max(4, Math.min(start.left - 8, room - Math.min(width, room - 8) - 4))),
    above, maxHeight,
  };
}

interface AnchorRange { from: number; to: number; branchIds: string[]; noteIds: string[]; claim?: { id: string; verdict: string; label: string } }
/** A rendered block where the app gives no renderer of its own. It is drawn again only when its Markdown changes, so a table cell being typed in stays. */
const PlainPreview = memo(function PlainPreview({ markdown }: { markdown: string }) {
  return <div className="message-content" dangerouslySetInnerHTML={{ __html: renderObsidianMarkdownToHtml(markdown) }} />;
});
interface TableCellSession { id: string; partFrom: number; row: number; column: number; columns: number; cell: HTMLTableCellElement; html: string; text: string; stop: () => void }
interface BlockMeta { authorship: string; messageId: string; streaming: boolean }
interface LiveState {
  layout: LiveBlock[];
  anchors: AnchorRange[];
  locked: ReadonlySet<string>;
  mode: LivePreviewMode;
  focused: boolean;
  after: ReadonlySet<string>;
  meta: ReadonlyMap<string, BlockMeta>;
  placeholder: { id: string; text: string } | null;
  conversationId: string;
}

const setLayout = StateEffect.define<{ layout: LiveBlock[]; anchors: AnchorRange[] }>();
const setAnchors = StateEffect.define<AnchorRange[]>();
const setView = StateEffect.define<Partial<Omit<LiveState, "layout" | "anchors">>>();

/** Locked text, or AI text still arriving: it can be edited in place, but not joined, moved, asked about or noted. */
function busyIn(live: LiveState, id: string) {
  return live.locked.has(id) || Boolean(live.meta.get(id)?.streaming);
}

function textOf(doc: Text): TextSource {
  return { length: doc.length, slice: (from, to = doc.length) => doc.sliceString(from, to) };
}

function mapAnchors(anchors: AnchorRange[], tr: Transaction) {
  return anchors.map((anchor) => ({ ...anchor, from: tr.changes.mapPos(anchor.from, 1), to: tr.changes.mapPos(anchor.to, -1) })).filter((anchor) => anchor.to > anchor.from);
}

const liveField = StateField.define<LiveState>({
  create: () => ({ layout: [], anchors: [], locked: new Set(), mode: "live", focused: false, after: new Set(), meta: new Map(), placeholder: null, conversationId: "" }),
  update(value, tr) {
    let next = value;
    let laidOut = false;
    for (const effect of tr.effects) {
      if (effect.is(setLayout)) { next = { ...next, layout: effect.value.layout, anchors: effect.value.anchors }; laidOut = true; }
      else if (effect.is(setAnchors)) next = { ...next, anchors: effect.value };
      else if (effect.is(setView)) next = { ...next, ...effect.value };
    }
    if (tr.docChanged && !laidOut) {
      const anchors = mapAnchors(next.anchors, tr);
      const changes: Array<{ fromA: number; toA: number }> = [];
      tr.changes.iterChangedRanges((fromA, toA) => changes.push({ fromA, toA }));
      // AI text still arriving stays one block while it is edited, so the rest of the answer keeps appending to it.
      const streaming = value.layout.filter((block) => next.meta.get(block.id)?.streaming)
        .map((block) => ({ from: tr.changes.mapPos(block.from, -1), to: tr.changes.mapPos(block.to, 1) }));
      const layout = reflowBlocks({
        oldText: textOf(tr.startState.doc), newText: textOf(tr.newDoc), layout: value.layout, changes, keepTogether: streaming.length ? [...anchors, ...streaming] : anchors,
        mapping: { mapPos: (position, assoc = -1) => tr.changes.mapPos(position, assoc), mapStart: (position) => tr.changes.mapPos(position, 1, MapMode.TrackDel) },
      });
      next = { ...next, layout, anchors };
    }
    return next;
  },
});

/** Persistent DOM homes for the React parts of the editor: media, drawings, previews, and what follows a block. */
class WidgetHost {
  private containers = new Map<string, HTMLElement>();
  private listeners = new Set<() => void>();
  private resize: ResizeObserver | null = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => this.view?.requestMeasure());
  private snapshot: string[] = [];
  private scheduled = false;
  view: EditorView | null = null;
  container(key: string, className: string) {
    let element = this.containers.get(key);
    if (!element) {
      element = document.createElement("div");
      element.className = className;
      this.containers.set(key, element);
      this.resize?.observe(element);
      this.changed();
    }
    return element;
  }
  existing(key: string) { return this.containers.get(key); }
  prune(live: Set<string>) {
    for (const [key, element] of this.containers) if (!live.has(key)) { this.resize?.unobserve(element); this.containers.delete(key); this.changed(); }
  }
  private changed() {
    if (this.scheduled) return;
    this.scheduled = true;
    queueMicrotask(() => { this.scheduled = false; this.snapshot = [...this.containers.keys()]; this.listeners.forEach((listener) => listener()); });
  }
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  getSnapshot = () => this.snapshot;
  destroy() { this.resize?.disconnect(); }
}

/** A block shown by React (media, a drawing, a rendered preview) while the cursor is elsewhere. */
class BlockWidget extends WidgetType {
  constructor(readonly host: WidgetHost, readonly key: string, readonly content: string, readonly attributes: Record<string, string>) { super(); }
  eq(other: BlockWidget) { return other.key === this.key && other.content === this.content && JSON.stringify(other.attributes) === JSON.stringify(this.attributes); }
  toDOM() {
    const wrapper = document.createElement("div");
    this.updateDOM(wrapper);
    return wrapper;
  }
  updateDOM(wrapper: HTMLElement) {
    wrapper.className = "live-document-widget";
    for (const name of [...wrapper.getAttributeNames()]) if (name.startsWith("data-")) wrapper.removeAttribute(name);
    for (const [name, value] of Object.entries(this.attributes)) wrapper.setAttribute(name, value);
    const container = this.host.container(this.key, "live-document-widget-body");
    if (wrapper.firstChild !== container) wrapper.replaceChildren(container);
    return true;
  }
  ignoreEvent() { return true; }
}

/** What the document shows after a block: prompt markers, the AI composer, touch actions. */
class AfterWidget extends WidgetType {
  constructor(readonly host: WidgetHost, readonly id: string) { super(); }
  eq(other: AfterWidget) { return other.id === this.id; }
  toDOM() {
    const wrapper = document.createElement("div");
    this.updateDOM(wrapper);
    return wrapper;
  }
  updateDOM(wrapper: HTMLElement) {
    wrapper.className = "live-document-after";
    wrapper.dataset.afterBlockId = this.id;
    const container = this.host.container(`after:${this.id}`, "rich-document-block-after");
    if (wrapper.firstChild !== container) wrapper.replaceChildren(container);
    return true;
  }
  ignoreEvent() { return true; }
}

const hide = Decoration.replace({});
/** Whether a block shows rendered at its start or end, where another line can't join onto it. */
function renderedAt(content: string, edge: "start" | "end") {
  const info = liveBlockInfo(content);
  if (info.kind !== "text") return true;
  return info.parts.some((part) => edge === "start" ? !content.slice(0, part.from).trim() : !content.slice(part.to).trim());
}
/** The widget key for the rendered table or diagram at `index` among a block's paragraphs. */
const partKey = (index: number, id: string) => `part:${index}:${id}`;
const atomicMark = Decoration.mark({});

function blockAttributes(state: LiveState, block: LiveBlock): Record<string, string> {
  const meta = state.meta.get(block.id);
  return {
    "data-document-block-id": block.id,
    "data-chat-outline-id": `message-document:${block.id}`,
    "data-message-id": meta?.messageId ?? `document:${block.id}`,
    "data-authorship": meta?.authorship ?? "user",
    "data-conversation-id": state.conversationId,
    "data-message-bubble": "true",
    "data-selection-source": "document",
  };
}

/** Highlight, note and branch passages, split where they overlap so each piece names all of them. */
function anchorDecorations(all: AnchorRange[], ranges: Range<Decoration>[]) {
  // A checked claim's words get their own verdict underline, apart from chat and note anchors.
  for (const anchor of all) {
    if (!anchor.claim) continue;
    ranges.push(Decoration.mark({
      class: `ratchet-claim is-${anchor.claim.verdict}`,
      attributes: { "data-ratchet-claim": anchor.claim.id, title: anchor.claim.label },
    }).range(anchor.from, anchor.to));
  }
  const anchors = all.filter((anchor) => !anchor.claim);
  const boundaries = [...new Set(anchors.flatMap((anchor) => [anchor.from, anchor.to]))].sort((a, b) => a - b);
  for (let index = 0; index < boundaries.length - 1; index += 1) {
    const from = boundaries[index], to = boundaries[index + 1];
    const active = anchors.filter((anchor) => anchor.from <= from && anchor.to >= to);
    if (!active.length) continue;
    const branches = [...new Set(active.flatMap((anchor) => anchor.branchIds))];
    const notes = [...new Set(active.flatMap((anchor) => anchor.noteIds))];
    ranges.push(Decoration.mark({
      class: `message-anchor${notes.length ? " message-note-anchor" : ""}`,
      attributes: {
        "data-annotation-branches": JSON.stringify(branches), "data-annotation-notes": JSON.stringify(notes),
        tabindex: "0", role: branches.length ? "link" : "button",
        "aria-label": branches.length && notes.length ? "Preview linked chats and notes" : branches.length ? "Preview linked chat" : "Preview linked note",
      },
    }).range(from, to));
  }
}

function buildBlockDecorations(state: EditorState, host: WidgetHost) {
  const live = state.field(liveField);
  const { doc } = state;
  const text = textOf(doc);
  const ranges: Range<Decoration>[] = [];
  const atomic: Range<Decoration>[] = [];
  const rendered = live.mode !== "source";
  const editing = (span: TextSpan) => live.mode === "live" && live.focused && state.selection.ranges.some((range) => range.from <= span.to && range.to >= span.from);
  live.layout.forEach((block, index) => {
    const content = doc.sliceString(block.from, block.to);
    const info = liveBlockInfo(content);
    const next = live.layout[index + 1];
    const gapEnd = next ? next.from - 1 : doc.length;
    // A line break just typed at the end of a block shows as a new line while the caret is on it.
    const head = state.selection.main.head;
    const visible = visibleEnd(text, block);
    const end = editing(block) && head > visible && head <= block.to ? block.to : visible;
    const attributes = blockAttributes(live, block);
    const meta = live.meta.get(block.id);
    if (rendered && info.kind !== "text" && !editing(block)) {
      const widget = Decoration.replace({ block: true, widget: new BlockWidget(host, `${info.kind}:${block.id}`, content, attributes) }).range(block.from, Math.max(end, gapEnd));
      ranges.push(widget);
      atomic.push(widget);
    } else {
      const classes = ["live-document-block"];
      if (meta?.streaming) classes.push("is-streaming");
      if (live.placeholder?.id === block.id) classes.push("cm-lp-placeholder");
      // The empty line kept at the end for writing next; margin notes show it only while the caret is on it.
      // Under a question from the AI it stays, as the place to answer: a line you tap straight into (phones
      // only bring up the keyboard for a tap on the text itself).
      if (index > 0 && !next && block.to === block.from) classes.push(blockAttributes(live, live.layout[index - 1])["data-authorship"] === "ai"
        ? "is-awaiting-answer" : editing(block) ? "" : "is-resting-end");
      ranges.push(Decoration.line({ class: classes.filter(Boolean).join(" "), attributes: { ...attributes, ...(live.placeholder?.id === block.id ? { "data-placeholder": live.placeholder.text } : {}) } }).range(block.from));
      if (meta?.streaming) for (let line = doc.lineAt(block.from); line.to < end && line.number < doc.lines;) {
        line = doc.line(line.number + 1);
        ranges.push(Decoration.line({ class: "is-streaming" }).range(line.from));
      }
      if (rendered) {
        // Blank lines between blocks, and inside a block a note joined, read as one line break.
        for (const run of info.collapsed) {
          ranges.push(hide.range(block.from + run.from, block.from + run.to));
          atomic.push(atomicMark.range(block.from + run.from, block.from + run.to + 1));
        }
        if (gapEnd > end) ranges.push(hide.range(end, gapEnd));
        // A little air after each paragraph, so a page reads as paragraphs rather than one run of lines.
        if (next && end > block.from) ranges.push(Decoration.line({ class: "is-block-end" }).range(doc.lineAt(end).from));
        // The cursor skips the hidden lines after the last block. Between blocks, the transaction filter moves it out
        // toward where it was heading: an atomic range there would send a click past a line's end to the next line.
        if (!next && doc.length > end) atomic.push(atomicMark.range(end, doc.length));
        // Tables and diagrams among a block's paragraphs render on their own until the cursor reaches one.
        info.parts.forEach((part, partIndex) => {
          const span = { from: block.from + part.from, to: block.from + part.to };
          if (editing(span)) return;
          const widget = Decoration.replace({ block: true, widget: new BlockWidget(host, partKey(partIndex, block.id), content.slice(part.from, part.to),
            { ...attributes, "data-live-part-from": String(part.from), "data-live-part-to": String(part.to) }) }).range(span.from, span.to);
          ranges.push(widget);
          atomic.push(widget);
        });
      }
    }
    if (live.after.has(block.id)) ranges.push(Decoration.widget({ block: true, side: 1, widget: new AfterWidget(host, block.id) }).range(gapEnd));
  });
  anchorDecorations(live.anchors, ranges);
  return { decorations: Decoration.set(ranges, true), atomic: Decoration.set(atomic, true) };
}

function blockDecorationField(host: WidgetHost) {
  return StateField.define<{ decorations: DecorationSet; atomic: DecorationSet }>({
    create: (state) => buildBlockDecorations(state, host),
    update(value, tr) {
      if (!tr.docChanged && !tr.selection && !tr.effects.length) return value;
      return buildBlockDecorations(tr.state, host);
    },
    provide: (field) => [
      EditorView.decorations.from(field, (value) => value.decorations),
      EditorView.atomicRanges.of((view) => view.state.field(field).atomic),
    ],
  });
}

/** A label above the first line of a run of lines one author wrote (Blame). */
class AuthorshipLabelWidget extends WidgetType {
  constructor(readonly text: string, readonly title: string, readonly type: string) { super(); }
  eq(other: AuthorshipLabelWidget) { return other.text === this.text && other.title === this.title && other.type === this.type; }
  toDOM() {
    const element = document.createElement("div");
    element.className = `authorship-label authorship-by-${this.type}`;
    element.textContent = this.text;
    element.title = this.title;
    return element;
  }
  ignoreEvent() { return false; }
}

/** One line standing for lines folded away by Only mine. */
class AuthorshipFoldWidget extends WidgetType {
  constructor(readonly text: string) { super(); }
  eq(other: AuthorshipFoldWidget) { return other.text === this.text; }
  toDOM() {
    const element = document.createElement("div");
    element.className = "authorship-folded";
    element.textContent = this.text;
    element.title = "Only mine is on: lines you didn't write are folded.";
    return element;
  }
}

const setAuthorship = StateEffect.define<RichDocumentAuthorship | null>();

/**
 * Line authorship in the text. A Markdown line here is a line of the saved
 * file, so each line is marked on its own: Mine marks yours, Blame labels where
 * each author's run starts, and Only mine folds runs with none of yours away.
 */
function buildAuthorshipDecorations(state: EditorState, authorship: RichDocumentAuthorship | null): DecorationSet {
  if (!authorship || (authorship.mode === "off" && !authorship.onlyMine)) return Decoration.none;
  const { doc } = state;
  const ranges: Range<Decoration>[] = [];
  let fold: { from: number; to: number; lines: number; labels: string[] } | null = null;
  const closeFold = () => {
    if (!fold) return;
    const names = fold.labels.length > 2 ? `${fold.labels.slice(0, 2).join(", ")} and others` : fold.labels.join(" and ");
    ranges.push(Decoration.replace({ block: true, widget: new AuthorshipFoldWidget(`${fold.lines} ${fold.lines === 1 ? "line" : "lines"} by ${names}`) }).range(fold.from, fold.to));
    fold = null;
  };
  for (const block of state.field(liveField).layout) {
    const runs = authorship.runs[block.id];
    if (!runs?.length || block.to <= block.from) continue;
    for (const run of runs) {
      const first = doc.lineAt(Math.min(block.from + run.from, block.to));
      const last = doc.lineAt(Math.min(block.from + Math.max(run.from, run.to), block.to));
      if (authorship.onlyMine && !run.mine && run.lines > 0) {
        fold ??= { from: first.from, to: last.to, lines: 0, labels: [] };
        fold.to = last.to;
        fold.lines += run.lines;
        if (!fold.labels.includes(run.author.label)) fold.labels.push(run.author.label);
        continue;
      }
      if (!run.lines) continue;
      closeFold();
      for (let number = first.number; number <= last.number; number += 1) {
        const line = doc.line(number);
        if (authorship.mode === "mine" && run.mine) ranges.push(Decoration.line({ class: "authorship-mine" }).range(line.from));
        if (authorship.mode === "blame") ranges.push(Decoration.line({ class: `authorship-blame authorship-by-${run.author.type}` }).range(line.from));
      }
      if (authorship.mode === "blame") {
        const age = describeAge(run.origin);
        ranges.push(Decoration.widget({ block: true, side: -1, widget: new AuthorshipLabelWidget(`${run.author.label}${age ? ` · ${age}` : ""}`, describeRun(run), run.author.type) }).range(first.from));
      }
    }
  }
  closeFold();
  return Decoration.set(ranges, true);
}

const authorshipField = StateField.define<{ value: RichDocumentAuthorship | null; decorations: DecorationSet }>({
  create: () => ({ value: null, decorations: Decoration.none }),
  update(current, tr) {
    let value = current.value;
    let changed = false;
    for (const effect of tr.effects) if (effect.is(setAuthorship)) { value = effect.value; changed = true; }
    if (!changed && !tr.docChanged && !tr.effects.some((effect) => effect.is(setLayout))) return current;
    return { value, decorations: buildAuthorshipDecorations(tr.state, value) };
  },
  provide: (field) => EditorView.decorations.from(field, (value) => value.decorations),
});

/** Zero-size stand-ins at the right height for blocks, headings and passages CodeMirror hasn't drawn, so the app can find and scroll to them. */
class BeaconMarker implements LayerMarker {
  constructor(readonly attributes: Record<string, string>, readonly top: number) {}
  eq(other: BeaconMarker) { return other.top === this.top && JSON.stringify(other.attributes) === JSON.stringify(this.attributes); }
  draw() {
    const element = document.createElement("div");
    element.className = "live-document-beacon";
    element.tabIndex = -1;
    element.style.top = `${this.top}px`;
    for (const [name, value] of Object.entries(this.attributes)) element.setAttribute(name, value);
    return element;
  }
}
const HEADING_LINE = /^(#{1,3})[ \t]+\S/;
const beacons = layer({
  above: false,
  class: "live-document-beacons",
  update: (update) => update.docChanged || update.viewportChanged || update.geometryChanged || update.transactions.some((tr) => tr.effects.length > 0),
  markers(view) {
    const live = view.state.field(liveField);
    const { doc } = view.state;
    const rect = view.scrollDOM.getBoundingClientRect();
    const baseTop = rect.top - view.scrollDOM.scrollTop;
    const topOf = (position: number) => Math.round(view.documentTop + view.lineBlockAt(position).top - baseTop);
    const { from, to } = view.viewport;
    const markers: BeaconMarker[] = [];
    for (const block of live.layout) {
      if (block.from < from || block.from > to) markers.push(new BeaconMarker(blockAttributes(live, block), topOf(block.from)));
      // Outline targets for headings (a line holds only one target, its block's).
      let heading = 0;
      for (let line = doc.lineAt(block.from); ; line = doc.line(line.number + 1)) {
        if (HEADING_LINE.test(line.text)) markers.push(new BeaconMarker({ "data-chat-outline-id": `heading-document:${block.id}-${heading++}` }, topOf(line.from)));
        if (line.to >= block.to || line.number >= doc.lines) break;
      }
    }
    for (const anchor of live.anchors) {
      if (anchor.to >= from && anchor.from <= to) continue;
      markers.push(new BeaconMarker({ "data-annotation-branches": JSON.stringify(anchor.branchIds), "data-annotation-notes": JSON.stringify(anchor.noteIds) }, topOf(anchor.from)));
    }
    return markers;
  },
});

function selectionRect(view: EditorView): RichDocumentRect {
  try {
    const range = window.getSelection()?.rangeCount ? window.getSelection()!.getRangeAt(0).getBoundingClientRect() : null;
    if (range?.width || range?.height) return { left: range.left, top: range.top, width: range.width, height: range.height };
    const point = view.coordsAtPos(view.state.selection.main.head);
    if (point) return { left: point.left, top: point.top, width: point.right - point.left, height: point.bottom - point.top };
  } catch { /* Fall back to the editor's box. */ }
  const rect = view.dom.getBoundingClientRect();
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
}

const CODE_NODES = new Set(["InlineCode", "FencedCode", "CodeBlock", "CodeText"]);
function inCode(state: EditorState, position: number) {
  for (let node: ReturnType<ReturnType<typeof syntaxTree>["resolveInner"]> | null = syntaxTree(state).resolveInner(position, -1); node; node = node.parent) {
    if (CODE_NODES.has(node.name)) return true;
  }
  return false;
}

function toggleWrap(view: EditorView, marker: string) {
  const { state } = view;
  view.dispatch(state.changeByRange((range) => {
    const before = state.sliceDoc(range.from - marker.length, range.from);
    const after = state.sliceDoc(range.to, range.to + marker.length);
    if (before === marker && after === marker) {
      return { changes: [{ from: range.from - marker.length, to: range.from }, { from: range.to, to: range.to + marker.length }], range: EditorSelection.range(range.from - marker.length, range.to - marker.length) };
    }
    return { changes: [{ from: range.from, insert: marker }, { from: range.to, insert: marker }], range: EditorSelection.range(range.from + marker.length, range.to + marker.length) };
  }), { userEvent: "input.format", scrollIntoView: true });
  return true;
}

/** The editor that last had focus, so a button outside it can act on the paragraph its caret is in. */
let lastFocusedEditor: { conversationId: string; view: EditorView; paragraph: () => RichDocumentSelection | undefined; caret: () => { blockId: string; offset: number } | undefined } | null = null;

/** The paragraph around the caret of the document's editor, when it was the last one typed or tapped in. */
export function caretParagraphIn(conversationId: string) {
  const editor = lastFocusedEditor;
  if (!editor || editor.conversationId !== conversationId || !editor.view.dom.isConnected) return undefined;
  return editor.paragraph();
}

/** Where the caret of the document's editor sits, as a block and an offset in its Markdown, when it has focus. */
export function caretBlockIn(conversationId: string, element?: Element | null) {
  const editor = lastFocusedEditor;
  if (!editor || editor.conversationId !== conversationId || !editor.view.dom.isConnected) return undefined;
  if (element && !editor.view.dom.contains(element)) return undefined;
  return editor.caret();
}

const VIEW_LABELS = { live: "Live Preview", source: "Source", reading: "Reading" } as const;
const VIEW_HINTS = { live: "Markdown shows on the line you're editing", source: "The Markdown file as saved", reading: "Rendered, not editable (⌘E)" } as const;

export default function LiveDocumentEditor(props: RichDocumentEditorProps) {
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const latest = useRef(props);
  latest.current = props;
  /**
   * Until the next render brings them back as props, the blocks just sent are the ones to compare with,
   * so a second edit in the same moment that undoes the first, like voice typing swapping its live words
   * for the same final words, still reaches the document.
   */
  function sent(blocks: DocumentBlock[]) { if (latest.current.onChangeBlocks) latest.current = { ...latest.current, blocks }; }
  const mobileKeyboard = useMobileKeyboard();
  const micShown = useDictationButton();
  const micShownRef = useRef(micShown);
  micShownRef.current = micShown;
  /** Voice typing at the caret, from the mic beside Ask AI. */
  const talkHere = () => { const content = viewRef.current?.contentDOM; if (content) requestDictation(content); };
  const rootRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const widgets = useMemo(() => new WidgetHost(), []);
  useEffect(() => () => widgets.destroy(), [widgets]);
  const containerKeys = useSyncExternalStore(widgets.subscribe, widgets.getSnapshot, widgets.getSnapshot);
  const viewMode = useSyncExternalStore(subscribeDocumentEditorPreference, readDocumentViewMode, () => "live" as const);
  // Language learning mode shows the text in its own reader, where every word can be tapped; the editor waits underneath.
  const learning = props.languageLearning ?? null;
  const languagePair = learning?.pair ?? null;
  const ownModes = Boolean(props.onPageModeChange);
  const mode: LivePreviewMode = languagePair ? "reading" : props.pageMode ? editorViewFor(props.pageMode, viewMode) : viewMode;
  const [focusedBlockId, setFocusedBlockId] = useState<string | null>(null);
  const [editorFocused, setEditorFocused] = useState(false);
  const [insertMenu, setInsertMenu] = useState<{ top: number; blockId: string; open: boolean } | null>(null);
  const [mediaFormFor, setMediaFormFor] = useState<string | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [drawing, setDrawing] = useState<{ blockId: string; markdown: string; original?: string } | null>(null);
  const [drawingError, setDrawingError] = useState<string | null>(null);
  const [diagram, setDiagram] = useState<{ blockId: string; index: number; original: string } | null>(null);
  const [diagramError, setDiagramError] = useState<string | null>(null);
  const [equation, setEquation] = useState<{ blockId: string; at: number; docLength: number } | null>(null);
  const [announcement, setAnnouncement] = useState("");
  // Find in document (⌘F): the bar's query and count; the matches themselves live in the editor's state.
  const [find, setFind] = useState<{ query: string; current: number; total: number; focusKey: number } | null>(null);
  const findRef = useRef(find);
  findRef.current = find;
  /** Where the caret was when find opened: typing a query finds from there, not from the top. */
  const findFrom = useRef(0);
  const syncFind = useRef((state: LiveFindState) => setFind((current) => current && { ...current, current: state.current, total: state.matches.length }));
  const pendingFocus = useRef<{ id: string; offset: number; to?: number } | null>(null);
  const previewSelection = useRef(false);
  // The table cell being typed in: it shows its Markdown, and saves when you leave it.
  const cellSession = useRef<TableCellSession | null>(null);
  /** The cell to go on typing in once the table has been drawn again after a change. */
  const pendingCell = useRef<{ id: string; partFrom: number; row: number; column: number; until: number } | null>(null);
  const [cellEdit, setCellEdit] = useState<{ id: string; partFrom: number; row: number; column: number; rows: number; columns: number } | null>(null);
  // A diagram tapped in a rendered preview is selected whole, for the selection menu and Ask AI.
  const diagramSelection = useRef<{ diagram: HTMLElement; preview: HTMLElement } | null>(null);
  // The Ask AI button under the caret; it steps aside while you type.
  const [askButton, setAskButton] = useState<{ top: number; left: number } | null>(null);
  const typing = useRef(false);
  // The last word the phone keyboard corrected on its own, with a chip under it that puts it back, like Notes.
  const [autoChange, setAutoChangeState] = useState<(AutoChange & { top: number; left: number }) | null>(null);
  const autoChangeRef = useRef<AutoChange | null>(null);
  const autoChangeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const typingAids = useMemo(() => phoneTypingAids(), []);
  const iPhonePeriod = useMemo(() => detectVisitorPlatform() === "ios", []);
  // The list of documents that opens after `[[`.
  const [linkMenu, setLinkMenuState] = useState<WikiLinkMenuState | null>(null);
  const linkMenuRef = useRef<WikiLinkMenuState | null>(null);
  const setLinkMenu = (next: WikiLinkMenuState | null) => { linkMenuRef.current = next; setLinkMenuState(next); };
  // The command list that opens after typing `/`.
  const [slashMenu, setSlashMenuState] = useState<SlashMenuState | null>(null);
  const slashMenuRef = useRef<SlashMenuState | null>(null);
  const setSlashMenu = (next: SlashMenuState | null) => { slashMenuRef.current = next; setSlashMenuState(next); };
  // The `/` and `[[` lists float over the window, so they follow their line when anything around the editor scrolls or resizes.
  const caretMenuOpen = Boolean(slashMenu || linkMenu);
  useEffect(() => {
    if (!caretMenuOpen) return;
    let frame = 0;
    const follow = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const view = viewRef.current;
        if (!view) return;
        if (slashMenuRef.current) handlers.current.updateSlashMenu(view);
        if (linkMenuRef.current) handlers.current.updateLinkMenu(view);
      });
    };
    window.addEventListener("scroll", follow, true);
    window.addEventListener("resize", follow);
    window.visualViewport?.addEventListener("resize", follow);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", follow, true);
      window.removeEventListener("resize", follow);
      window.visualViewport?.removeEventListener("resize", follow);
    };
  }, [caretMenuOpen]);
  /** The `/` whose list Escape closed; it stays closed until you type another. */
  const dismissedSlash = useRef<number | null>(null);
  /** The `[[` whose list Escape closed; it stays closed until you type another. */
  const dismissedLink = useRef<number | null>(null);
  /** Where the finished link being typed in starts: it lists documents to change to, not the one to open. */
  const editingLink = useRef<number | null>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const mobileRef = useRef(false);
  /** The phone's keyboard is up for the document (the keyboard button or a tap on the caret). */
  const keyboardOpenRef = useRef(false);
  const vaultMedia = useVaultMedia();
  const vaultMediaRef = useRef(vaultMedia);
  vaultMediaRef.current = vaultMedia;
  const draftIdentity = useId();
  // Only mine hides text, so nothing can be typed into what can't be seen.
  const onlyMine = Boolean(props.authorship?.onlyMine);
  const editable = Boolean(props.onChangeBlocks) && !onlyMine;
  useAppUpdateGuard("document-dialog", {
    check: () => equation || drawing ? "Finish or close the equation or drawing editor in each tab before restarting." : null,
  });

  // AI text still arriving is editable: it is busy (no passages, placeholder or insert menu on it) but not locked.
  const lockedKey = (props.readOnlyBlockIds ?? []).filter((id) => !props.streamingBlockIds?.includes(id)).join("|");
  const busyKey = [...new Set([...(props.readOnlyBlockIds ?? []), ...(props.streamingBlockIds ?? [])])].join("|");
  const readOnlyIds = useMemo(() => new Set(busyKey ? busyKey.split("|") : []), [busyKey]);
  const lockedIds = useMemo(() => new Set(lockedKey ? lockedKey.split("|") : []), [lockedKey]);
  // A blank line after the last block is always ready for typing. It is saved only once it holds text.
  const draft: DocumentBlock = useMemo(() => ({ id: `draft:${props.conversationId}:${draftIdentity}`, kind: "markdown", content: "", createdAt: "", updatedAt: "" }), [props.conversationId, draftIdentity]);
  const lastBlock = props.blocks.at(-1);
  const needsContinuation = editable && (!lastBlock || Boolean(lastBlock.content) || readOnlyIds.has(lastBlock.id));
  const visibleBlocks = useMemo(() => needsContinuation ? [...props.blocks, draft] : props.blocks, [needsContinuation, props.blocks, draft]);
  const blockById = useMemo(() => new Map(visibleBlocks.map((block) => [block.id, block])), [visibleBlocks]);
  /** The document's runnable code blocks in reading order: SQL cells build on the ones above, CSS styles the HTML above. */
  const codeCells = useMemo(() => visibleBlocks.flatMap((block) => findRunnableFences(block.content).map((fence) => ({ blockId: block.id, start: fence.start, language: fence.language, source: fence.source }))), [visibleBlocks]);
  const codeCellList = useMemo(() => codeCells.map(({ language, source }) => ({ language, source })), [codeCells]);
  const placeholderText = "Write here, or type / for commands…";

  function emit(next: DocumentBlock[], edit?: DocumentEditOptions) {
    sendTyping();
    if (sameBlockList(latest.current.blocks, next)) return;
    latest.current.onChangeBlocks?.(next, edit);
    sent(next);
  }
  function fresh(content: string): DocumentBlock {
    const now = new Date().toISOString();
    return { id: freshDocumentBlockId(), kind: "markdown", content, createdAt: now, updatedAt: now, authorship: "user" };
  }
  function setBlockContent(id: string, markdown: string) {
    sendTyping();
    const blocks = latest.current.blocks;
    if (isDraftBlockId(id)) { if (markdown) emit([...blocks, fresh(markdown)]); return; }
    const existing = blocks.find((block) => block.id === id);
    if (!existing || existing.content === markdown) return;
    emit(blocks.map((block) => block === existing ? { ...block, content: markdown, updatedAt: new Date().toISOString(),
      authorship: getDocumentBlockAuthorship(block, latest.current.sourceMessages) === "user" ? "user" : "mixed" } : block));
  }
  /** New blocks after `afterId`; an empty line is replaced by the first of them. */
  function insertAfter(afterId: string, markdowns: string[]) {
    sendTyping();
    const blocks = [...latest.current.blocks];
    const index = blocks.findIndex((block) => block.id === afterId);
    const added = markdowns.map(fresh);
    if (index >= 0 && !blocks[index].content.trim() && !readOnlyIds.has(afterId)) blocks.splice(index, 1, ...added);
    else blocks.splice(index < 0 ? blocks.length : index + 1, 0, ...added);
    emit(blocks);
    const last = added.at(-1);
    if (last) pendingFocus.current = { id: last.id, offset: last.content.length };
    return last?.id;
  }

  function stateOf(view: EditorView) { return view.state.field(liveField); }
  function blockAtHead(view: EditorView) {
    const live = stateOf(view);
    if (!live.layout.length) return null;
    const index = blockIndexAt(live.layout, view.state.selection.main.head);
    return { index, block: live.layout[index], live };
  }

  /** The selection as one block's Markdown offsets (or several blocks' joined ones). */
  function bookmark(state: EditorState): DocumentEditFocus | undefined {
    const live = state.field(liveField);
    const { from, to } = state.selection.main;
    const selection = blockSelection(textOf(state.doc), live.layout, from, to);
    if (!selection) return undefined;
    const joined = selection.joinBlockIds.length > 0;
    return { blockId: selection.id, from: selection.from, to: joined ? selection.from : selection.to };
  }

  /** The editor's blocks become the saved block list. Unchanged blocks keep their objects. */
  /** Typing not yet sent to the app: where it started, the lines typed in, and the timer that sends it. */
  const pendingTyping = useRef<{ startState: EditorState; group?: string; since: number; ids: Set<string>; timer?: ReturnType<typeof setTimeout> } | null>(null);

  /**
   * Sends the typing that waits for a pause, as of `upTo` (by default what the editor shows now).
   * `now` renders the app at once, for a tap, shortcut or leaving the page that reads the document next.
   */
  function sendTyping(options: { upTo?: EditorState; now?: boolean } = {}) {
    const pending = pendingTyping.current;
    if (!pending) return;
    pendingTyping.current = null;
    clearTimeout(pending.timer);
    const view = viewRef.current;
    const current = latest.current;
    const state = options.upTo ?? view?.state;
    if (!state || !current.onChangeBlocks) return;
    const live = state.field(liveField);
    const typed = new Map<string, string>();
    for (const block of live.layout) if (pending.ids.has(block.id)) typed.set(block.id, state.doc.sliceString(block.from, block.to));
    const next = withTypedBlocks(current.blocks, typed, current.sourceMessages);
    if (sameBlockList(current.blocks, next)) return;
    const send = () => current.onChangeBlocks!(next, { group: pending.group, beforeFocus: bookmark(pending.startState), afterFocus: bookmark(state) });
    if (options.now) flushSync(send); else send();
    sent(next);
  }
  const sendTypingRef = useRef(sendTyping);
  sendTypingRef.current = sendTyping;

  function commit(update: ViewUpdate) {
    const current = latest.current;
    if (!current.onChangeBlocks) return;
    const live = update.state.field(liveField);
    const startLive = update.startState.field(liveField);
    const typed = update.transactions.find((tr) => tr.docChanged);
    const head = live.layout.length ? live.layout[blockIndexAt(live.layout, update.state.selection.main.head)]?.id : undefined;
    const group = typed && head ? typed.isUserEvent("input.type") ? `${head}:typing` : typed.isUserEvent("delete") ? `${head}:deleting` : undefined : undefined;
    // Letters typed inside a line wait for a pause, so a key repaints only the editor, not the whole app.
    const inPlace = group ? typedInPlace({ transactions: update.transactions, startDoc: update.startState.doc, doc: update.state.doc,
      startLayout: startLive.layout, layout: live.layout, busy: (id) => busyIn(live, id) }) : null;
    if (inPlace) {
      if (pendingTyping.current && pendingTyping.current.group !== group) sendTyping({ upTo: update.startState });
      const pending = pendingTyping.current ?? (pendingTyping.current = { startState: update.startState, group, since: Date.now(), ids: new Set() });
      for (const id of inPlace) pending.ids.add(id);
      clearTimeout(pending.timer);
      pending.timer = setTimeout(() => sendTypingRef.current(), Date.now() - pending.since >= TYPING_SEND_MAX_MS ? 0 : TYPING_SEND_PAUSE_MS);
      return;
    }
    // Typing that was waiting goes first, as its own edit.
    if (pendingTyping.current) sendTyping({ upTo: update.startState });
    const after = latest.current;
    const byId = new Map(after.blocks.map((block) => [block.id, block]));
    const items = live.layout.map((block) => {
      const markdown = update.state.doc.sliceString(block.from, block.to);
      return { id: block.id, splitFrom: block.splitFrom, markdown, changed: byId.get(block.id)?.content !== markdown };
    });
    const next = reconcileDocumentBlocks(after.blocks, items, after.sourceMessages);
    if (sameBlockList(after.blocks, next)) return;
    after.onChangeBlocks!(next, { group, beforeFocus: bookmark(update.startState), afterFocus: bookmark(update.state) });
    sent(next);
  }

  function notifySelection(view: EditorView) {
    const current = latest.current;
    // In Language learning mode the reader is on screen, not the editor.
    if (current.languageLearning?.pair) return;
    if (!current.onSelectionChange) return;
    const live = stateOf(view);
    if (!view.hasFocus && live.mode !== "reading") return;
    const main = view.state.selection.main;
    if (main.empty) { current.onSelectionChange(null); return; }
    const selection = blockSelection(textOf(view.state.doc), live.layout, main.from, main.to);
    if (!selection || selection.to <= selection.from) { current.onSelectionChange(null); return; }
    const ids = [selection.id, ...selection.joinBlockIds];
    // Media, streaming text and the unsaved typing line can't hold a passage.
    if (ids.some((id) => isDraftBlockId(id) || busyIn(live, id)) || selection.joinBlockIds.length && ids.some((id) => {
      const block = live.layout.find((item) => item.id === id);
      return !block || liveBlockInfo(view.state.doc.sliceString(block.from, block.to)).kind !== "text";
    })) { current.onSelectionChange(null); return; }
    const block = blockById.get(selection.id);
    current.onSelectionChange({ conversationId: current.conversationId, messageId: block?.sourceMessageId ?? `document:${selection.id}`, sourceBlockId: selection.id,
      startOffset: selection.from, endOffset: selection.to, quote: selection.markdown.slice(selection.from, selection.to), rect: selectionRect(view),
      ...(selection.joinBlockIds.length ? { joinBlockIds: selection.joinBlockIds } : {}) });
  }

  /** Text selected in a rendered table, which CodeMirror doesn't see, as a passage of the table's Markdown. */
  function notifyPreviewSelection() {
    const current = latest.current;
    const view = viewRef.current;
    const root = rootRef.current;
    if (!current.onSelectionChange || !view || !root) return;
    const selection = window.getSelection();
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
    // Words selected in the cell being typed in are a passage too, once what was typed there is saved.
    const session = cellSession.current;
    if (session && range && !range.collapsed && session.cell.contains(range.startContainer) && session.cell.contains(range.endContainer) && (session.cell.textContent ?? "") === session.text) {
      const found = tableIn(view, session.id, session.partFrom);
      const span = found && tableCellSpan(found.markdown, found.table, session.row, session.column);
      if (found && span) {
        const source = found.markdown.slice(span.from, span.to);
        const at = (node: Node, offset: number) => { const before = document.createRange(); before.selectNodeContents(session.cell); before.setEnd(node, offset); return span.from + tableCellSourceOffset(source, before.toString().length); };
        const from = at(range.startContainer, range.startOffset), to = at(range.endContainer, range.endOffset);
        if (to > from) {
          previewSelection.current = true;
          const rect = range.getBoundingClientRect();
          current.onSelectionChange({ conversationId: current.conversationId, messageId: blockById.get(session.id)?.sourceMessageId ?? `document:${session.id}`, sourceBlockId: session.id,
            startOffset: session.partFrom + from, endOffset: session.partFrom + to, quote: found.markdown.slice(from, to), rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height } });
          return;
        }
      }
    }
    const widgetOf = (node: Node) => (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>(".live-document-widget") ?? null;
    const widget = range && !range.collapsed ? widgetOf(range.startContainer) : null;
    const id = widget?.dataset.documentBlockId;
    const live = stateOf(view);
    const block = id ? live.layout.find((item) => item.id === id) : undefined;
    // A table among a block's paragraphs is a part of it: its offsets start where the table does.
    const partFrom = Number(widget?.dataset.livePartFrom ?? 0);
    const partTo = widget?.dataset.livePartTo === undefined ? undefined : Number(widget.dataset.livePartTo);
    const blockMarkdown = block ? view.state.doc.sliceString(block.from, block.to) : "";
    const markdown = blockMarkdown.slice(partFrom, partTo);
    const body = widget?.querySelector(".live-document-widget-body");
    if (!range || !widget || !id || !block || !body || widgetOf(range.endContainer) !== widget || !root.contains(widget)
      || isDraftBlockId(id) || busyIn(live, id) || !isTableBlock(markdown)) {
      if (previewSelection.current) {
        // Typing into the Ask AI popup moves focus out of the document; the passage stays selected for it.
        const active = document.activeElement;
        if (active && active !== document.body && !root.contains(active) && !(range && root.contains(range.startContainer))) return;
        // A selected diagram has no text selection of its own; it stays selected until focus moves elsewhere.
        const diagram = diagramSelection.current;
        if (diagram && (!range || range.collapsed) && (!active || active === document.body || diagram.preview.contains(active))) return;
        clearDiagramSelection();
        previewSelection.current = false;
        if (view.state.selection.main.empty) current.onSelectionChange(null);
      }
      return;
    }
    const offset = (node: Node, at: number) => {
      const before = document.createRange();
      before.selectNodeContents(body);
      before.setEnd(node, at);
      return before.toString().length;
    };
    const span = renderedTableSelection(markdown, body.textContent ?? "", offset(range.startContainer, range.startOffset), offset(range.endContainer, range.endOffset));
    if (!span) return;
    previewSelection.current = true;
    const rect = range.getBoundingClientRect();
    current.onSelectionChange({ conversationId: current.conversationId, messageId: blockById.get(id)?.sourceMessageId ?? `document:${id}`, sourceBlockId: id,
      startOffset: partFrom + span.from, endOffset: partFrom + span.to, quote: markdown.slice(span.from, span.to), rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height } });
  }

  /** Selects the whole Mermaid fence behind a tapped diagram, so the selection menu and Ask AI work on it. */
  function selectDiagram(id: string, diagram: HTMLElement, preview: HTMLElement, firstFence: number) {
    const current = latest.current;
    const view = viewRef.current;
    if (!current.onSelectionChange || !view) return false;
    const live = stateOf(view);
    const block = live.layout.find((item) => item.id === id);
    if (!block || isDraftBlockId(id) || busyIn(live, id)) return false;
    const markdown = view.state.doc.sliceString(block.from, block.to);
    const fence = findMermaidFences(markdown)[firstFence + [...preview.querySelectorAll(MERMAID_BLOCK_SELECTOR)].indexOf(diagram)];
    if (!fence) return false;
    clearDiagramSelection();
    diagram.classList.add("is-diagram-selected");
    diagramSelection.current = { diagram, preview };
    previewSelection.current = true;
    window.getSelection()?.removeAllRanges();
    const rect = diagram.getBoundingClientRect();
    current.onSelectionChange({ conversationId: current.conversationId, messageId: blockById.get(id)?.sourceMessageId ?? `document:${id}`, sourceBlockId: id,
      startOffset: fence.start, endOffset: fence.end, quote: markdown.slice(fence.start, fence.end), rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height } });
    return true;
  }
  function clearDiagramSelection() {
    diagramSelection.current?.diagram.classList.remove("is-diagram-selected");
    diagramSelection.current = null;
  }

  function invoke(view: EditorView, blockId?: string, afterBlock = false, quickAsk?: RichDocumentInvocation["quickAsk"]) {
    sendTyping();
    const current = latest.current;
    if (!current.onInvokeAI) return false;
    const live = stateOf(view);
    const main = view.state.selection.main;
    let selection = blockSelection(textOf(view.state.doc), live.layout, main.from, main.to);
    if (selection?.joinBlockIds.length) selection = null;
    // The touch "Ask AI" under a block answers after it; only a real selection keeps its range, so the
    // caret a tap leaves mid-word no longer splits the paragraph.
    if (blockId && (selection?.id !== blockId || (afterBlock && selection.from === selection.to))) {
      const block = live.layout.find((item) => item.id === blockId);
      if (!block) return false;
      const markdown = view.state.doc.sliceString(block.from, block.to);
      selection = { index: 0, id: blockId, markdown, from: markdown.length, to: markdown.length, joinBlockIds: [] };
    }
    if (!selection || busyIn(live, selection.id)) return false;
    let id = selection.id;
    const { markdown, from: offset, to: endOffset } = selection;
    if (isDraftBlockId(id)) {
      // AI writes after a saved block, so a blank continuation line is saved first.
      const created = fresh(markdown);
      emit([...current.blocks, created]);
      id = created.id;
    }
    current.onInvokeAI({ blockId: id, markdown, offset, rect: selectionRect(view), quickAsk,
      selection: endOffset > offset ? { startOffset: offset, endOffset, quote: markdown.slice(offset, endOffset) } : undefined,
      restoreFocus() {
        const target = viewRef.current;
        if (!target) return;
        const block = stateOf(target).layout.find((item) => item.id === id);
        if (!block) return;
        const position = block.from + Math.min(offset, block.to - block.from);
        target.focus();
        target.dispatch({ selection: EditorSelection.cursor(position) });
      },
    });
    return true;
  }

  /** A paragraph as a passage, when it has saved text a note or side document can point at. */
  function paragraphOf(view: EditorView, block: LiveBlock): RichDocumentSelection | undefined {
    const live = stateOf(view);
    const markdown = view.state.doc.sliceString(block.from, block.to);
    const saved = !isDraftBlockId(block.id) && !busyIn(live, block.id) && markdown.trim() && liveBlockInfo(markdown).kind === "text";
    return saved ? { conversationId: latest.current.conversationId, messageId: blockById.get(block.id)?.sourceMessageId ?? `document:${block.id}`,
      sourceBlockId: block.id, startOffset: 0, endOffset: markdown.length, quote: markdown, rect: selectionRect(view) } : undefined;
  }
  const paragraphAtCaret = useRef(() => undefined as RichDocumentSelection | undefined);
  paragraphAtCaret.current = () => {
    const view = viewRef.current;
    const live = view && stateOf(view);
    if (!view || !live || live.mode === "reading" || !live.layout.length) return undefined;
    return paragraphOf(view, live.layout[blockIndexAt(live.layout, view.state.selection.main.head)]);
  };

  const caretAt = useRef(() => undefined as { blockId: string; offset: number } | undefined);
  caretAt.current = () => {
    const view = viewRef.current;
    const live = view && stateOf(view);
    if (!view || !live || live.mode === "reading" || !live.layout.length) return undefined;
    const head = view.state.selection.main.head;
    const block = live.layout[blockIndexAt(live.layout, head)];
    return block ? { blockId: block.id, offset: Math.max(0, Math.min(head, block.to) - block.from) } : undefined;
  };

  /**
   * The action menu at the caret: the paragraph it sits in, plus Ask AI, Paste and Select
   * that act where the caret was when the menu opened. Only an empty selection opens it.
   */
  function openCaretMenu(view: EditorView, blockId?: string, link?: TextLink) {
    const current = latest.current;
    if (!current.onCaretMenu) return false;
    const live = stateOf(view);
    const main = view.state.selection.main;
    if (live.mode === "reading" || !main.empty || !live.layout.length) return false;
    const block = blockId ? live.layout.find((item) => item.id === blockId) : live.layout[blockIndexAt(live.layout, main.head)];
    if (!block) return false;
    const head = blockId ? block.to : main.head;
    const markdown = view.state.doc.sliceString(block.from, block.to);
    const writable = !view.state.readOnly && !busyIn(live, block.id);
    const back = () => {
      const target = viewRef.current;
      if (!target) return null;
      target.focus();
      target.dispatch({ selection: EditorSelection.cursor(Math.min(head, target.state.doc.length)) });
      return target;
    };
    const selectParagraph = () => {
      const target = back();
      const layout = target ? stateOf(target).layout.find((item) => item.id === block.id) : undefined;
      if (!target || !layout) return;
      target.dispatch({ selection: EditorSelection.range(layout.from, visibleEnd(textOf(target.state.doc), layout)) });
      notifySelection(target);
    };
    current.onCaretMenu({
      paragraph: paragraphOf(view, block),
      rect: selectionRect(view),
      ...(link ? { link: {
        kind: link.kind,
        address: link.address,
        label: link.label,
        open() { openTextLink(link); },
        // Into the link's words with the keyboard up: its Markdown shows on that line, so the words and the address both can change.
        edit: writable ? () => {
          const target = viewRef.current;
          if (!target) return;
          target.focus();
          target.dispatch({ selection: EditorSelection.cursor(Math.min(link.to, target.state.doc.length)), userEvent: "select", scrollIntoView: true });
          openMobileKeyboard(target.contentDOM);
        } : undefined,
      } } : {}),
      // Like the writing bar's Ask AI: the answer goes after the caret's paragraph, so the caret a tap left mid-word
      // doesn't split the sentence around the answer.
      askAI() { const target = back(); if (target) editorCommand(target, "ask-ai"); },
      async paste() {
        // Read in the tap itself: iOS asks with its own small Paste bubble unless the text was copied here.
        if (!writable || !navigator.clipboard?.readText) return false;
        let text: string;
        try { text = await navigator.clipboard.readText(); } catch { return false; }
        const target = back();
        if (!target || !text) return false;
        target.dispatch({ changes: { from: target.state.selection.main.head, insert: text }, selection: EditorSelection.cursor(target.state.selection.main.head + text.length),
          userEvent: "input.paste", scrollIntoView: true });
        return true;
      },
      selectWord() {
        const target = back();
        if (!target) return;
        const at = target.state.selection.main.head;
        const word = target.state.wordAt(at) ?? target.state.wordAt(Math.max(0, at - 1));
        if (!word) { selectParagraph(); return; }
        target.dispatch({ selection: EditorSelection.range(word.from, word.to) });
        notifySelection(target);
      },
      selectParagraph,
    });
    return true;
  }

  /**
   * Press and hold on a phone opens the menu at the finger, Paste first, wherever the hold lands:
   * on a word, between lines, or in the empty page below the text (the caret goes to the end).
   * The phone may select the word under a hold on its own; that selection gives way to the caret,
   * so a hold always brings the same menu. Text selected before the hold keeps its selection bar.
   */
  /**
   * The caret for a hold: on the line drawn under the finger. CodeMirror's nearest position for an
   * empty line can fall on the hidden blank lines between blocks, which then step the caret onto
   * the next line, so the touched line is found on screen first and the caret kept inside it.
   */
  function caretAtPoint(view: EditorView, point: LongPressPoint) {
    const lines = [...view.contentDOM.querySelectorAll<HTMLElement>(".cm-line")]
      .map((element) => ({ element, rect: element.getBoundingClientRect() }))
      .filter(({ rect }) => rect.height > 0);
    if (!lines.length) return view.posAtCoords({ x: point.x, y: point.y }, false);
    const touched = lines.find(({ rect }) => point.y >= rect.top && point.y < rect.bottom)
      // Between lines or below the last one: the nearest line.
      ?? lines.reduce((best, item) => Math.min(Math.abs(point.y - item.rect.top), Math.abs(point.y - item.rect.bottom))
        < Math.min(Math.abs(point.y - best.rect.top), Math.abs(point.y - best.rect.bottom)) ? item : best);
    let line;
    try { line = view.state.doc.lineAt(view.posAtDOM(touched.element, 0)); } catch { return view.posAtCoords({ x: point.x, y: point.y }, false); }
    const y = Math.max(touched.rect.top + 1, Math.min(point.y, touched.rect.bottom - 1));
    const position = view.posAtCoords({ x: point.x, y }, false) ?? line.from;
    return Math.max(line.from, Math.min(position, line.to));
  }

  /**
   * The word drawn under the finger, or null when the finger is on blank space (an empty line, past
   * the end of a line, the page below the text).
   */
  function wordAtPoint(view: EditorView, point: LongPressPoint) {
    const at = caretAtPoint(view, point);
    if (at == null) return null;
    const line = view.state.doc.lineAt(at);
    const word = view.state.wordAt(at) ?? (at > line.from ? view.state.wordAt(at - 1) : null);
    if (!word || word.from < line.from || word.to > line.to) return null;
    const start = view.coordsAtPos(word.from, 1), end = view.coordsAtPos(word.to, -1);
    if (!start || !end) return null;
    // A finger is wide: a little either side of the word still counts as on it.
    const slop = 8;
    const sameRow = start.top === end.top;
    if (sameRow && (point.x < start.left - slop || point.x > end.right + slop)) return null;
    if (point.y < Math.min(start.top, end.top) - slop || point.y > Math.max(start.bottom, end.bottom) + slop) return null;
    return word;
  }

  /** Selects a range the way a finger asked for it (a hold or a double tap), with the selection bar to act on it. */
  function selectForFinger(view: EditorView, from: number, to: number) {
    if (!view.hasFocus) view.focus();
    view.dispatch({ selection: EditorSelection.range(from, to), userEvent: "select.pointer" });
    notifySelection(view);
  }

  /**
   * Press and hold on a word selects that word, as everywhere else on a phone, so the handles can be
   * dragged right away and the selection bar (Note, Link, Ask AI…) is up. A hold on blank space opens
   * the caret menu there, Paste first. Text selected before the hold keeps its selection bar.
   */
  function longPress(view: EditorView, point: LongPressPoint, selectedBefore: boolean) {
    if (viewRef.current !== view || stateOf(view).mode === "reading") return;
    if (selectedBefore && !view.state.selection.main.empty) return;
    tapMenuAt.current = null;
    // A hold on a link brings its own menu (Open, Edit, Copy link) at the link, rather than selecting a word of it.
    const link = textLinkAt(view, point.target);
    if (link && !textLinkIsBeingEdited(view.state, view.hasFocus, link.from, stateOf(view).mode)) {
      const native = window.getSelection();
      if (native && !native.isCollapsed && native.anchorNode && view.dom.contains(native.anchorNode)) native.collapse(native.focusNode, native.focusOffset);
      view.dispatch({ selection: EditorSelection.cursor(link.to) });
      openCaretMenu(view, undefined, link);
      return;
    }
    // The phone selected the word itself (it does unless the touch started on the caret): keep it.
    if (!view.state.selection.main.empty) { notifySelection(view); return; }
    const word = wordAtPoint(view, point);
    if (word) { selectForFinger(view, word.from, word.to); return; }
    const head = caretAtPoint(view, point) ?? view.state.selection.main.head;
    view.dispatch({ selection: EditorSelection.cursor(head) });
    // The phone's own word selection can outlive the editor's; clear it so the menu isn't swapped for the selection bar.
    const native = window.getSelection();
    if (native && !native.isCollapsed && native.anchorNode && view.dom.contains(native.anchorNode)) native.collapse(native.focusNode, native.focusOffset);
    openCaretMenu(view);
  }

  /**
   * A tap in the text on a phone places the caret and opens the menu there, so Ask AI is the
   * very next tap. Tapping the same spot again closes the menu instead of opening it again.
   * Links, checkboxes and other widgets in the text keep their own tap.
   */
  const tapMenuAt = useRef<number | null>(null);
  function tap(view: EditorView, point: LongPressPoint) {
    if (viewRef.current !== view || stateOf(view).mode === "reading") return;
    const target = point.target;
    if (!target || !view.contentDOM.contains(target) || target.closest("a, [data-note-target], .obsidian-wikilink, [contenteditable='false']")) { tapMenuAt.current = null; return; }
    let main = view.state.selection.main;
    if (!main.empty || !view.hasFocus) { tapMenuAt.current = null; return; }
    // The phone doesn't always move the caret on the first tap (a tap a line away from the caret can
    // count as a tap on the caret), so the caret goes where the finger was when it ended up elsewhere.
    const wanted = caretAtPoint(view, point);
    if (wanted != null && wanted !== main.head && !tapHitsCaret(view, main.head, point)) {
      view.dispatch({ selection: EditorSelection.cursor(wanted), userEvent: "select.pointer" });
      main = view.state.selection.main;
    }
    const again = tapMenuAt.current === main.head && caretMenuOpenAtPress.current;
    tapMenuAt.current = null;
    if (again) return;
    tapMenuAt.current = openCaretMenu(view) ? main.head : null;
  }
  /**
   * Double tap selects the word under the finger, triple tap its paragraph, as in the phone's own
   * text fields. The app takes these over because the first tap already put the caret (and its
   * menu) there, so the phone would count the second as a tap on the caret.
   */
  const lastTap = useRef<{ x: number; y: number; at: number; count: number } | null>(null);
  function multiTap(view: EditorView, point: LongPressPoint) {
    const now = Date.now();
    const last = lastTap.current;
    const count = last && now - last.at <= MULTI_TAP_MS && Math.hypot(point.x - last.x, point.y - last.y) <= MULTI_TAP_SLOP ? last.count + 1 : 1;
    lastTap.current = { x: point.x, y: point.y, at: now, count };
    if (count < 2 || !point.target || !view.contentDOM.contains(point.target)) return false;
    if (point.target.closest("a, [data-note-target], .obsidian-wikilink, [contenteditable='false']")) return false;
    const live = stateOf(view);
    if (count === 2) {
      const word = wordAtPoint(view, point);
      if (!word) return false;
      tapMenuAt.current = null;
      selectForFinger(view, word.from, word.to);
      return true;
    }
    const at = caretAtPoint(view, point);
    const block = at == null ? undefined : live.layout[blockIndexAt(live.layout, at)];
    if (!block) return false;
    tapMenuAt.current = null;
    lastTap.current = null;
    selectForFinger(view, block.from, visibleEnd(textOf(view.state.doc), block));
    return true;
  }
  /** Whether a tap landed on the caret drawn at `head` (a finger is wide, so a little either side counts). */
  function tapHitsCaret(view: EditorView, head: number, point: { x: number; y: number }) {
    const coords = view.coordsAtPos(head);
    if (!coords) return false;
    return Math.abs(point.x - coords.left) <= CARET_TAP_SLOP_X && point.y >= coords.top - CARET_TAP_SLOP_Y && point.y <= coords.bottom + CARET_TAP_SLOP_Y;
  }

  /**
   * Whether a touch on a phone starts on the caret: on its line, and either right on it or where a tap
   * would leave it in place (its empty line, past the end of its line). Such a touch is handled here from
   * its start (see tapEnd), never by the phone.
   */
  function touchStartsOnCaret(view: EditorView, point: LongPressPoint) {
    if (!mobileRef.current || viewRef.current !== view || stateOf(view).mode === "reading" || !latest.current.onCaretMenu) return false;
    const main = view.state.selection.main;
    if (!main.empty || !point.target || !view.contentDOM.contains(point.target)) return false;
    if (point.target.closest("a, [data-href], [data-note-target], .obsidian-wikilink, [contenteditable='false'], input, button, textarea, select")) return false;
    // With the keyboard down and the page read-only there is nothing for the tap to do here.
    if (!keyboardOpenRef.current && view.state.readOnly) return false;
    const coords = view.coordsAtPos(main.head);
    if (!coords || point.y < coords.top - CARET_TAP_SLOP_Y || point.y > coords.bottom + CARET_TAP_SLOP_Y) return false;
    return tapHitsCaret(view, main.head, point) || caretAtPoint(view, point) === main.head;
  }

  /** The caret before a touch came down: a tap right on it asks for the keyboard. */
  const caretAtPress = useRef<{ head: number; focused: boolean } | null>(null);
  /**
   * On a phone, a tap on the caret while the keyboard is down brings the keyboard up there, in the
   * touch itself. A tap anywhere else moves the caret and opens the menu (see tap).
   */
  function tapEnd(view: EditorView, point: LongPressPoint) {
    const before = caretAtPress.current;
    caretAtPress.current = null;
    if (viewRef.current !== view || !before || stateOf(view).mode === "reading") return false;
    // One tap opens a link, inside the touch (so the phone lets it open a tab) and without moving the caret
    // or raising the keyboard. A link on the line being written is text like the rest: the tap places the caret.
    const link = view.state.selection.main.empty ? textLinkAt(view, point.target) : null;
    if (link && !textLinkIsBeingEdited(view.state, view.hasFocus, link.from, stateOf(view).mode)) {
      tapMenuAt.current = null;
      lastTap.current = null;
      openTextLink(link);
      return true;
    }
    if (multiTap(view, point)) return true;
    const main = view.state.selection.main;
    if (!main.empty || main.head !== before.head || !point.target || !view.contentDOM.contains(point.target)) return false;
    if (point.target.closest("a, [data-note-target], .obsidian-wikilink, [contenteditable='false']")) return false;
    // On the caret: right on it, or anywhere a tap would put the caret where it already is (an empty
    // line, the end of a line). The editor may have lost focus since (the keyboard's own Done blurs it).
    if (!tapHitsCaret(view, main.head, point) && caretAtPoint(view, point) !== main.head) return false;
    tapMenuAt.current = null;
    if (!keyboardOpenRef.current) return !view.state.readOnly && openMobileKeyboard(view.contentDOM);
    // With the keyboard already up, the tap is the app's menu at the caret (a second tap puts it away).
    // Taking the tap over keeps the phone's own Paste / Select bubble from opening on top of it.
    if (!before.focused) view.focus();
    if (!caretMenuOpenAtPress.current) openCaretMenu(view);
    return true;
  }
  /** Opens a link from the text: a web address in a new tab, a `[[link]]` beside this document. */
  function openTextLink(link: TextLink) {
    if (link.kind === "web") { openLinkInNewTab(link.address); return; }
    const view = viewRef.current;
    if (openWikiLinkTarget(link.address) && keyboardOpenRef.current) view?.contentDOM.blur();
  }

  /**
   * The phone moves the caret without asking the editor to scroll there: the space bar's trackpad,
   * the keyboard's arrows, a caret drag. While the keyboard is up, a caret that left the visible part
   * of the page is brought back into it (typing and Enter already scroll it into view themselves).
   */
  function followCaret(update: ViewUpdate) {
    if (!keyboardOpenRef.current || !update.view.hasFocus) return;
    // A selection being stretched by its handles is the phone's to scroll; following it here fought the drag.
    if (!update.state.selection.main.empty) return;
    if (!update.docChanged && !(update.selectionSet && update.state.selection.main.head !== update.startState.selection.main.head)) return;
    update.view.requestMeasure({ key: followCaretMeasure, read: (view) => caretFollowTarget(view), write: (target) => {
      if (target) glideTo(target.scroller, target.top);
    } });
  }
  /**
   * The glide to the caret: each frame covers a share of what is left, so it starts quick and settles
   * softly. A new target while it runs (the next letter, the next line) only moves where it is heading,
   * so fast typing never restarts it. The writer's own finger on the page ends it at once.
   */
  const glide = useRef<{ scroller: HTMLElement; top: number; frame: number; stop: () => void } | null>(null);
  function glideTo(scroller: HTMLElement, top: number) {
    const win = scroller.ownerDocument.defaultView ?? window;
    if (win.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { glide.current?.stop(); scroller.scrollTop = top; return; }
    const running = glide.current;
    if (running && running.scroller === scroller) { running.top = top; return; }
    running?.stop();
    const stop = () => {
      const current = glide.current;
      if (!current || current.scroller !== scroller) return;
      win.cancelAnimationFrame(current.frame);
      scroller.removeEventListener("touchstart", stop);
      scroller.removeEventListener("wheel", stop);
      glide.current = null;
    };
    const step = () => {
      const current = glide.current;
      if (!current) return;
      const left = current.top - scroller.scrollTop;
      if (Math.abs(left) < 1) { scroller.scrollTop = current.top; stop(); return; }
      const before = scroller.scrollTop;
      scroller.scrollTop = before + Math.sign(left) * Math.max(1, Math.abs(left) * CARET_GLIDE_SHARE);
      // The page can't scroll any further (its end): done.
      if (scroller.scrollTop === before) { stop(); return; }
      current.frame = win.requestAnimationFrame(step);
    };
    glide.current = { scroller, top, frame: win.requestAnimationFrame(step), stop };
    scroller.addEventListener("touchstart", stop, { passive: true });
    scroller.addEventListener("wheel", stop, { passive: true });
  }
  useEffect(() => () => glide.current?.stop(), []);
  /**
   * Where the page should scroll to once the caret leaves the part of the page the writer can see (below
   * the top of the page, above the keyboard and the writing bar riding on it): the caret then rests in
   * the middle of that space. While it stays in view the page doesn't move, so typing along a line never
   * scrolls. The target is a scroll position, not a distance, so a letter typed mid-glide aims at the
   * same spot instead of adding another push.
   */
  function caretFollowTarget(view: EditorView) {
    const coords = view.coordsAtPos(view.state.selection.main.head);
    const scroller = scrollParentOf(view.dom);
    if (!coords || !scroller) return null;
    const win = view.dom.ownerDocument.defaultView ?? window;
    const bottom = typingAreaBottom(win), top = Math.max(typingAreaTop(win), scroller.getBoundingClientRect().top);
    if (bottom - top < 80) return null;
    if (coords.bottom <= bottom - CARET_FOLLOW_EDGE && coords.top >= top && glide.current?.scroller !== scroller) return null;
    const middle = (top + bottom) / 2;
    const caretMiddle = (coords.top + coords.bottom) / 2;
    // Measured from where a glide already under way is heading, so each letter aims at the same resting place.
    const next = Math.max(0, Math.min(scroller.scrollHeight - scroller.clientHeight, Math.round(scroller.scrollTop + caretMiddle - middle)));
    return Math.abs(next - scroller.scrollTop) < 2 ? null : { scroller, top: next };
  }

  /** Whether the caret menu was up when the finger came down; the menu itself closes on that press. */
  const caretMenuOpenAtPress = useRef(false);

  /** The Ask AI button sits over the line below the caret; a drag that starts on it selects that text as if it weren't there. */
  const askButtonDragged = useRef(false);
  function dragFromAskButton(start: MouseEvent) {
    const view = viewRef.current;
    if (!view || start.button !== 0) return;
    askButtonDragged.current = false;
    let anchor: number | null = null;
    const move = (event: MouseEvent) => {
      if (anchor === null) {
        if (Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) < 4) return;
        askButtonDragged.current = true;
        setAskButton(null);
        anchor = view.posAtCoords({ x: start.clientX, y: start.clientY }, false);
      }
      const head = view.posAtCoords({ x: event.clientX, y: event.clientY });
      if (head !== null) view.dispatch({ selection: EditorSelection.range(anchor, head), userEvent: "select.pointer" });
    };
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up, true);
      if (askButtonDragged.current) notifySelection(view);
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up, true);
  }

  function clearAutoChange() {
    window.clearTimeout(autoChangeTimer.current);
    if (autoChangeRef.current) { autoChangeRef.current = null; setAutoChangeState(null); }
  }
  /** Offers an undo for a word the keyboard just corrected, and keeps that offer on the word while you type on. */
  function followAutoChange(update: ViewUpdate) {
    if (!typingAids) return;
    let change = autoChangeRef.current;
    if (update.docChanged) {
      for (const tr of update.transactions) {
        if (!tr.docChanged) continue;
        const found = detectAutoChange(tr);
        if (found) { change = found; continue; }
        if (!change) continue;
        const from = tr.changes.mapPos(change.from, 1), to = tr.changes.mapPos(change.to, -1);
        change = to - from === change.replacement.length && tr.state.sliceDoc(from, to) === change.replacement ? { ...change, from, to } : null;
      }
    }
    if (change && (!update.view.hasFocus || update.state.readOnly)) change = null;
    if (!change) { clearAutoChange(); return; }
    const isNew = change !== autoChangeRef.current && (!autoChangeRef.current || autoChangeRef.current.original !== change.original || autoChangeRef.current.replacement !== change.replacement);
    autoChangeRef.current = change;
    if (isNew) { window.clearTimeout(autoChangeTimer.current); autoChangeTimer.current = setTimeout(clearAutoChange, 6000); }
    const placed = change;
    update.view.requestMeasure({
      key: autoChangeMeasure,
      read(target) {
        const start = target.coordsAtPos(placed.from, 1);
        const root = rootRef.current?.getBoundingClientRect();
        if (!start || !root) return null;
        return { top: Math.round(start.bottom - root.top + 4), left: Math.round(Math.max(0, Math.min(start.left - root.left - 6, root.width - 120))) };
      },
      write(position) {
        if (autoChangeRef.current !== placed) return;
        setAutoChangeState(position ? { ...placed, ...position } : null);
      },
    });
  }
  /** The chip's tap: the keyboard's word goes back to what was typed. */
  function revertAutoChange() {
    const view = viewRef.current;
    const change = autoChangeRef.current;
    clearAutoChange();
    if (!view || !change || view.state.readOnly || view.state.sliceDoc(change.from, change.to) !== change.replacement) return;
    view.dispatch({ changes: { from: change.from, to: change.to, insert: revertedText(change) }, userEvent: REVERT_EVENT });
    setAnnouncement(`Changed back to ${autoChangeLabel(change)}.`);
  }

  function placeAskButton(view: EditorView) {
    const clear = () => setAskButton((current) => current ? null : current);
    if (!latest.current.onInvokeAI || !view.hasFocus || mobileRef.current || typing.current || view.state.readOnly) { clear(); return; }
    const live = stateOf(view);
    const main = view.state.selection.main;
    if (live.mode === "reading" || !main.empty || !live.layout.length || inCode(view.state, main.head)
      || busyIn(live, live.layout[blockIndexAt(live.layout, main.head)].id)) { clear(); return; }
    view.requestMeasure({
      key: askButtonMeasure,
      read(target) {
        const caret = target.coordsAtPos(target.state.selection.main.head);
        const root = rootRef.current?.getBoundingClientRect();
        if (!caret || !root) return null;
        return { top: Math.round(caret.bottom - root.top + 4), left: Math.round(Math.max(0, Math.min(caret.left - root.left - 4, root.width - 128))) };
      },
      write(position) { setAskButton((current) => position && current && current.top === position.top && current.left === position.left ? current : position); },
    });
  }

  /** Opens, follows or closes the document list for a `[[` just before the caret. */
  function updateLinkMenu(view: EditorView, typed = false) {
    const close = () => { if (linkMenuRef.current) setLinkMenu(null); };
    const suggest = latest.current.linkSuggestions;
    const main = view.state.selection.main;
    if (!view.hasFocus || view.state.readOnly || !main.empty || stateOf(view).mode === "reading") { close(); return; }
    const line = view.state.doc.lineAt(main.head);
    // A tap or click in a finished link offers to open the document it names; typing in it lists others.
    const around = findWikiLinkAround(line.text, main.head - line.from);
    const aroundFrom = around ? line.from + around.start : null;
    if (aroundFrom === null) editingLink.current = null;
    else if (typed) editingLink.current = aroundFrom;
    const linked = around && aroundFrom !== editingLink.current && !inCode(view.state, aroundFrom!)
      ? latest.current.resolveWikiLink?.(around.target) ?? null : null;
    const found = linked ? null : suggest ? findWikiLinkQuery(view.state.doc.sliceString(line.from, main.head)) : null;
    if (!found && !linked) { dismissedLink.current = null; close(); return; }
    const from = linked ? aroundFrom! : line.from + found!.start;
    if (dismissedLink.current === from || inCode(view.state, from)) { close(); return; }
    dismissedLink.current = null;
    const previous = linkMenuRef.current;
    const query = found?.query ?? "";
    const items = found && suggest ? suggest(query) : [];
    const index = previous && previous.from === from && previous.query === query ? Math.min(previous.index, Math.max(0, items.length - 1)) : 0;
    const base = { from, to: main.head, query, items, index, linked: linked ?? undefined };
    // It shows once measured; a first open waits a frame for its place under the `[[`.
    setLinkMenu(previous ? { ...previous, ...base } : { ...base, top: 0, left: 0, above: false, maxHeight: CARET_MENU_HEIGHT, placed: false });
    view.requestMeasure({
      key: linkMenuMeasure,
      read(target) { return { position: placeFloatingCaretMenu(target, from, 320) }; },
      write({ position }) {
        const current = linkMenuRef.current;
        if (current && current.from !== from) return;
        // Hidden, not closed, while its line is scrolled out of sight.
        setLinkMenu({ top: 0, left: 0, above: false, ...(current ?? base), ...base, index: current?.from === from ? current.index : base.index, ...(position ?? {}), placed: Boolean(position) });
      },
    });
  }

  /**
   * Opens, follows or closes the command list for a `/` just before the caret. It opens only as you type the `/`,
   * at the start of a line or after a space, never in code, and closes once nothing matches.
   */
  function updateSlashMenu(view: EditorView, typed = false) {
    const previous = slashMenuRef.current;
    const close = () => { if (slashMenuRef.current) setSlashMenu(null); };
    const main = view.state.selection.main;
    if (!view.hasFocus || view.state.readOnly || !main.empty || stateOf(view).mode === "reading" || !latest.current.onChangeBlocks) { close(); return; }
    const line = view.state.doc.lineAt(main.head);
    const found = findSlashQuery(view.state.doc.sliceString(line.from, main.head));
    const from = found ? line.from + found.start : null;
    if (from === null || dismissedSlash.current !== from) dismissedSlash.current = null;
    if (from === null || dismissedSlash.current === from || inCode(view.state, from)) { close(); return; }
    // Moving the caret into an old `/word` doesn't open it; only typing does.
    if (!typed && previous?.from !== from) { close(); return; }
    if (busyIn(stateOf(view), stateOf(view).layout[blockIndexAt(stateOf(view).layout, from)]?.id ?? "")) { close(); return; }
    const items = filterSlashCommands(found!.query, { ai: Boolean(latest.current.onInvokeAI) });
    if (!items.length) { close(); return; }
    const index = previous && previous.from === from && previous.query === found!.query ? Math.min(previous.index, items.length - 1) : 0;
    const base = { from, to: main.head, query: found!.query, items, index };
    setSlashMenu(previous && previous.from === from ? { ...previous, ...base } : { ...base, top: 0, left: 0, above: false, maxHeight: CARET_MENU_HEIGHT, placed: false });
    view.requestMeasure({
      key: slashMenuMeasure,
      read(target) { return { position: placeFloatingCaretMenu(target, from, 280) }; },
      write({ position }) {
        const current = slashMenuRef.current;
        if (!current || current.from !== from) return;
        setSlashMenu({ ...current, ...(position ?? {}), placed: Boolean(position) });
      },
    });
  }

  function slashMenuKey(view: EditorView, key: "up" | "down" | "pick" | "close") {
    const menu = slashMenuRef.current;
    if (!menu) return false;
    if (key === "close") { dismissedSlash.current = menu.from; setSlashMenu(null); return true; }
    if (key === "pick") return runSlashCommand(view, menu.items[menu.index]);
    const count = menu.items.length;
    setSlashMenu({ ...menu, index: (menu.index + (key === "down" ? 1 : -1) + count) % count });
    return true;
  }

  /** Removes the typed `/command`, then does what it names at that spot. */
  function runSlashCommand(view: EditorView, command: SlashCommand) {
    const menu = slashMenuRef.current;
    setSlashMenu(null);
    if (!menu || view.state.readOnly) return false;
    // A space typed before the `/` mid-line goes with it, so "word /h1" leaves "word".
    const line = view.state.doc.lineAt(menu.from);
    const cut = menu.from > line.from && /[ \u00a0]/.test(view.state.doc.sliceString(menu.from - 1, menu.from)) && menu.to === line.to ? menu.from - 1 : menu.from;
    view.dispatch({ changes: { from: cut, to: menu.to }, selection: EditorSelection.cursor(cut), userEvent: "delete.slash" });
    const head = view.state.selection.main.head;
    const current = view.state.doc.lineAt(head);
    const empty = current.from === current.to;
    const blockAt = () => { const live = stateOf(view); return live.layout[blockIndexAt(live.layout, view.state.selection.main.head)]; };
    view.focus();
    switch (command.id) {
      case "ai": return invoke(view);
      case "explain": case "summarize": case "continue": case "quiz": case "workitout": case "nextsteps": return invoke(view, undefined, false, command.id);
      case "link": case "date":
        view.dispatch(view.state.replaceSelection(command.id === "link" ? "[[" : formatDocumentDateTime()), { userEvent: "input", scrollIntoView: true });
        return true;
      case "image": case "drawing": case "equation": {
        const block = blockAt();
        const saved = block && blockById.get(block.id);
        if (!block || !saved) return true;
        if (command.id === "image") setMediaFormFor(block.id);
        else if (command.id === "drawing") openDrawing(saved);
        else setEquation({ blockId: block.id, at: 0, docLength: 0 });
        return true;
      }
    }
    const prefix = SLASH_LINE_PREFIX[command.id];
    if (prefix) {
      const next = withLinePrefix(current.text, prefix);
      const caret = Math.max(current.from + next.added, head - next.removed + next.added);
      view.dispatch({ changes: { from: current.from, to: current.to, insert: next.text }, selection: EditorSelection.cursor(caret), userEvent: "input", scrollIntoView: true });
      return true;
    }
    const snippet = slashSnippet(command.id);
    if (!snippet) return true;
    // A block goes on its own line: in place of an empty one, else on a new line after this one.
    const at = empty ? current.from : current.to;
    const insert = (empty ? "" : BLOCK_SEPARATOR) + snippet.text + (command.id === "divider" ? BLOCK_SEPARATOR : "");
    const start = at + (empty ? 0 : BLOCK_SEPARATOR.length);
    const selection = command.id === "divider" ? EditorSelection.cursor(at + insert.length)
      : EditorSelection.cursor(start + snippet.caret);
    view.dispatch({ changes: { from: at, to: empty ? current.to : at, insert }, selection, userEvent: "input", scrollIntoView: true });
    return true;
  }

  /** The phone keyboard bar's buttons: the same edits as typing `[[`, ⌘D, Tab and Shift+Tab. */
  function editorCommand(view: EditorView, command: EditorCommand) {
    // Ask AI answers after the caret's paragraph, as the touch Ask AI under a block used to.
    if (command === "ask-ai") {
      const live = stateOf(view);
      const block = live.layout[blockIndexAt(live.layout, view.state.selection.main.head)];
      return view.state.selection.main.empty && block ? invoke(view, block.id, true) : invoke(view);
    }
    if (command === "caret-menu") return openCaretMenu(view);
    if (command === "dictate") { if (!micShownRef.current) return false; talkHere(); return true; }
    if (isCaretMove(command)) {
      const move = { "caret-left": cursorCharLeft, "caret-right": cursorCharRight, "caret-up": cursorLineUp, "caret-down": cursorLineDown }[command];
      return move(view);
    }
    if (view.state.readOnly) return false;
    const text = insertedText(command);
    if (text != null) {
      const main = view.state.selection.main;
      if (!main.empty && WRAPPING_MARKS.has(text)) {
        view.dispatch({ changes: [{ from: main.from, insert: text }, { from: main.to, insert: text }],
          selection: EditorSelection.range(main.from + text.length, main.to + text.length), userEvent: "input", scrollIntoView: true });
        return true;
      }
      view.dispatch(view.state.replaceSelection(text), { userEvent: "input", scrollIntoView: true });
      return true;
    }
    const kind = lineCommandKind(command);
    if (kind) return changeLines(view, lineKindChanges(view.state.doc.toString(), view.state.selection.main.from, view.state.selection.main.to, kind));
    if (command === "indent") return indentLines(view, "in");
    if (command === "outdent") return indentLines(view, "out");
    view.dispatch(view.state.replaceSelection(command === "wiki-link" ? "[[" : formatDocumentDateTime()), { userEvent: "input", scrollIntoView: true });
    return true;
  }

  /** Makes the writing bar's line edits as one undo step, the caret staying on the same text. */
  function changeLines(view: EditorView, changes: TextChange[]) {
    if (!changes.length) return true;
    const set = ChangeSet.of(changes, view.state.doc.length);
    view.dispatch({ changes: set, selection: view.state.selection.map(set, 1), userEvent: "input", scrollIntoView: true });
    return true;
  }

  /** Tab and Shift+Tab: list items nest under the item above (so numbered items nest too); other lines indent as code does. */
  function indentLines(view: EditorView, direction: "in" | "out") {
    if (view.state.readOnly) return false;
    const main = view.state.selection.main;
    const changes = listIndentChanges(view.state.doc.toString(), main.from, main.to, direction);
    if (changes) return changeLines(view, changes);
    return direction === "in" ? indentMore(view) : indentLess(view);
  }

  /** Puts `[[Title]]` in place of what was typed, closing the brackets, with the caret after them. */
  function pickLink(view: EditorView, item: WikiLinkSuggestion) {
    const menu = linkMenuRef.current;
    if (!menu) return false;
    // Picking inside an existing link replaces its whole name, up to and including its `]]`.
    const rest = view.state.doc.sliceString(menu.to, view.state.doc.lineAt(menu.to).to);
    const to = menu.to + (/^[^[\]]*\]\]/.exec(rest)?.[0].length ?? (rest.startsWith("]") ? 1 : 0));
    const insert = `[[${item.link}]]`;
    setLinkMenu(null);
    view.dispatch({ changes: { from: menu.from, to, insert }, selection: EditorSelection.cursor(menu.from + insert.length), userEvent: "input.complete", scrollIntoView: true });
    view.focus();
    return true;
  }

  /** Opens the document the link at the caret names as a side document, and leaves the link. */
  function openLinked(view: EditorView, document: WikiLinkDocument) {
    const menu = linkMenuRef.current;
    setLinkMenu(null);
    if (menu) {
      const line = view.state.doc.lineAt(menu.from);
      const around = findWikiLinkAround(line.text, menu.to - line.from);
      if (around) view.dispatch({ selection: EditorSelection.cursor(line.from + around.end) });
    }
    // Reading on, not typing: the phone keyboard goes away so the side document has the room.
    view.contentDOM.blur();
    latest.current.onOpenWikiLink?.(document);
  }

  /** Cmd or Ctrl and click on a link, or a click in Reading mode, opens it beside this document. */
  function openWikiLinkTarget(target: string) {
    const document = latest.current.onOpenWikiLink ? latest.current.resolveWikiLink?.(target) : null;
    if (!document) return false;
    setLinkMenu(null);
    latest.current.onOpenWikiLink!(document);
    return true;
  }

  function linkMenuKey(view: EditorView, key: "up" | "down" | "pick" | "close") {
    const menu = linkMenuRef.current;
    if (!menu) return false;
    if (key === "close") { dismissedLink.current = menu.from; setLinkMenu(null); return true; }
    // Enter and the arrows keep their usual jobs in a finished link.
    if (menu.linked) return false;
    if (!menu.items.length) { if (key === "pick") setLinkMenu(null); return false; }
    if (key === "pick") return pickLink(view, menu.items[menu.index]);
    const count = menu.items.length;
    setLinkMenu({ ...menu, index: (menu.index + (key === "down" ? 1 : -1) + count) % count });
    return true;
  }

  function enter(view: EditorView) {
    const live = stateOf(view);
    if (view.state.readOnly) return false;
    const main = view.state.selection.main;
    if (!main.empty) view.dispatch(view.state.replaceSelection(""), { userEvent: "delete" });
    const head = view.state.selection.main.head;
    const doc = view.state.doc;
    const edit = getMarkdownEnterEdit(doc.toString(), head);
    if (live.mode === "source") {
      if (edit) view.dispatch({ changes: { from: edit.from, to: edit.to, insert: edit.insert }, selection: EditorSelection.cursor(edit.selection), userEvent: "input", scrollIntoView: true });
      else view.dispatch(view.state.replaceSelection("\n"), { userEvent: "input", scrollIntoView: true });
      return true;
    }
    const block = live.layout[blockIndexAt(live.layout, head)];
    if (edit) {
      const line = doc.lineAt(head);
      // Enter on an empty list item or quote line ends it with a new line below, not more of the same block.
      if (!edit.insert && edit.from === line.from && line.from > block.from) {
        view.dispatch({ changes: { from: line.from - 1, to: line.to, insert: BLOCK_SEPARATOR }, selection: EditorSelection.cursor(line.from + 1), userEvent: "input", scrollIntoView: true });
        return true;
      }
      view.dispatch({ changes: { from: edit.from, to: edit.to, insert: edit.insert }, selection: EditorSelection.cursor(edit.selection), userEvent: "input", scrollIntoView: true });
      return true;
    }
    if (inCode(view.state, head)) {
      // Code keeps the current line's indentation on the new line.
      const line = codeLineBreak(doc.toString(), head);
      view.dispatch({ changes: { from: line.from, to: line.to, insert: line.insert }, selection: EditorSelection.cursor(line.selection), userEvent: "input", scrollIntoView: true });
      return true;
    }
    // Enter starts a new line, which is a new block. At the end of a line that saved blank lines after it, the new line goes after them.
    const end = visibleEnd(textOf(doc), block);
    // On an empty line just started with Shift+Enter, Enter replaces it with a new line block.
    if (head > end && head <= block.to) {
      view.dispatch({ changes: { from: end, to: head }, selection: EditorSelection.cursor(end), userEvent: "delete" });
      return enter(view);
    }
    const at = head === end ? block.to : head;
    view.dispatch({ changes: { from: at, insert: BLOCK_SEPARATOR }, selection: EditorSelection.cursor(at + BLOCK_SEPARATOR.length), userEvent: "input", scrollIntoView: true });
    return true;
  }

  function backspace(view: EditorView) {
    const live = stateOf(view);
    const main = view.state.selection.main;
    if (!main.empty || view.state.readOnly) return false;
    const doc = view.state.doc;
    const edit = getMarkdownBackspaceEdit(doc.toString(), main.head);
    if (edit) {
      view.dispatch({ changes: { from: edit.from, to: edit.to, insert: edit.insert }, selection: EditorSelection.cursor(edit.selection), userEvent: "delete" });
      return true;
    }
    if (live.mode === "source" || !live.layout.length) return false;
    const index = blockIndexAt(live.layout, main.head);
    const block = live.layout[index];
    if (main.head === block.from && index > 0) {
      const previous = live.layout[index - 1];
      if (busyIn(live, block.id) || busyIn(live, previous.id)) return true;
      // A line never joins onto media, a drawing or a table; an empty line before it just goes away.
      if (renderedAt(doc.sliceString(previous.from, previous.to), "end") && block.to > block.from) { view.dispatch({ selection: EditorSelection.cursor(previous.from) }); return true; }
      const end = visibleEnd(textOf(doc), previous);
      view.dispatch({ changes: { from: end, to: block.from }, selection: EditorSelection.cursor(end), userEvent: "delete", scrollIntoView: true });
      return true;
    }
    // Inside a block, a line break after hidden blank lines removes them too.
    const content = doc.sliceString(block.from, block.to);
    for (const run of liveBlockInfo(content).collapsed) {
      if (main.head === block.from + run.to + 1) {
        view.dispatch({ changes: { from: block.from + run.from, to: main.head }, userEvent: "delete" });
        return true;
      }
    }
    return false;
  }

  function deleteForward(view: EditorView) {
    const live = stateOf(view);
    const main = view.state.selection.main;
    if (!main.empty || view.state.readOnly || live.mode === "source" || !live.layout.length) return false;
    const doc = view.state.doc;
    const index = blockIndexAt(live.layout, main.head);
    const block = live.layout[index];
    const next = live.layout[index + 1];
    if (!next || main.head !== visibleEnd(textOf(doc), block)) return false;
    if (busyIn(live, block.id) || busyIn(live, next.id)) return true;
    if (renderedAt(doc.sliceString(next.from, next.to), "start")) {
      if (block.from === block.to) view.dispatch({ changes: { from: block.from, to: next.from }, userEvent: "delete" });
      return true;
    }
    view.dispatch({ changes: { from: main.head, to: next.from }, userEvent: "delete" });
    return true;
  }

  function moveBlock(view: EditorView, direction: -1 | 1) {
    const current = latest.current;
    const at = blockAtHead(view);
    if (!at || !current.onReorderBlock) return false;
    const { index, block, live } = at;
    if (isDraftBlockId(block.id) || busyIn(live, block.id)) return true;
    const target = direction < 0 ? live.layout[index - 1] : live.layout[index + 2];
    if (direction < 0 && !target) return true;
    if (direction > 0 && (!live.layout[index + 1] || isDraftBlockId(live.layout[index + 1].id))) return true;
    const main = view.state.selection.main;
    pendingFocus.current = { id: block.id, offset: main.from - block.from, to: main.to - block.from };
    current.onReorderBlock(block.id, target && !isDraftBlockId(target.id) ? target.id : null);
    setAnnouncement(direction < 0 ? "Line moved up." : "Line moved down.");
    return true;
  }

  function insertMediaFiles(view: EditorView, files: File[]) {
    const store = vaultMediaRef.current;
    const at = blockAtHead(view);
    if (!store || !files.length || !at || busyIn(at.live, at.block.id)) return false;
    setMediaError(null);
    const id = at.block.id;
    void (async () => {
      const saved: string[] = [];
      try { for (const file of files) saved.push(await store.save(file)); }
      catch (error) { setMediaError(error instanceof Error ? error.message : "This file could not be saved."); }
      if (saved.length) insertAfter(id, saved);
    })();
    return true;
  }

  /** "Ask in margin" on a word's card: the app's own passage menu (note, Ask AI) opens on that word, or on its sentence or line. */
  function askInMargin(request: { blockId: string; term: string; sentence: string; rect: RichDocumentRect }) {
    const current = latest.current;
    const block = blockById.get(request.blockId);
    if (!current.onSelectionChange || !block || isDraftBlockId(block.id)) return;
    let start = block.content.indexOf(request.term);
    let quote = request.term;
    if (start < 0) { start = block.content.indexOf(request.sentence); quote = request.sentence; }
    if (start < 0) { start = 0; quote = block.content; }
    current.onSelectionChange({ conversationId: current.conversationId, messageId: block.sourceMessageId ?? `document:${block.id}`, sourceBlockId: block.id,
      startOffset: start, endOffset: start + quote.length, quote, rect: request.rect });
  }

  function setLanguageLearning(on: boolean) {
    const current = latest.current.languageLearning;
    if (!current) return;
    if (!on) { current.onChange(null); return; }
    const pair = current.pair ?? defaultLanguagePair();
    rememberLanguagePair(pair);
    current.onChange(pair);
    viewRef.current?.contentDOM.blur();
  }

  function setMode(next: LivePreviewMode) {
    if (latest.current.languageLearning?.pair) latest.current.languageLearning.onChange(null);
    // A document with its own mode remembers Read for itself; Live Preview or Source stays the device's way of writing.
    if (latest.current.onPageModeChange) {
      latest.current.onPageModeChange(next === "reading" ? "read" : "write");
      if (next !== "reading") saveDocumentViewMode(next);
    } else saveDocumentViewMode(next);
    const view = viewRef.current;
    if (view && next !== "reading") requestAnimationFrame(() => view.focus());
  }

  // The editor is created once per document; its handlers reach this render through these proxies.
  const handlers = useRef({ commit, editorCommand, notifySelection, notifyPreviewSelection, clearDiagramSelection, enter, backspace, deleteForward, moveBlock, insertMediaFiles, setMode, invoke, placeAskButton, followAutoChange, openCaretMenu, longPress, tap, tapEnd, touchStartsOnCaret, followCaret, updateLinkMenu, linkMenuKey, updateSlashMenu, slashMenuKey, openWikiLinkTarget, indentLines });
  handlers.current = { commit, editorCommand, notifySelection, notifyPreviewSelection, clearDiagramSelection, enter, backspace, deleteForward, moveBlock, insertMediaFiles, setMode, invoke, placeAskButton, followAutoChange, openCaretMenu, longPress, tap, tapEnd, touchStartsOnCaret, followCaret, updateLinkMenu, linkMenuKey, updateSlashMenu, slashMenuKey, openWikiLinkTarget, indentLines };
  useEffect(() => {
    let frame = 0;
    const changed = () => { window.cancelAnimationFrame(frame); frame = window.requestAnimationFrame(() => handlers.current.notifyPreviewSelection()); };
    document.addEventListener("selectionchange", changed);
    // The selection menu closes on its own (its close button, Escape, sending a prompt); the diagram's outline goes with it.
    let outlineFrame = 0;
    const syncOutline = (event: Event) => {
      if (!diagramSelection.current || (event.target instanceof Node && diagramSelection.current.preview.contains(event.target))) return;
      window.cancelAnimationFrame(outlineFrame);
      outlineFrame = window.requestAnimationFrame(() => {
        if (!document.querySelector('[data-testid="branch-composer"]')) { handlers.current.clearDiagramSelection(); previewSelection.current = false; }
      });
    };
    document.addEventListener("click", syncOutline, true);
    document.addEventListener("keyup", syncOutline, true);
    return () => {
      document.removeEventListener("selectionchange", changed); window.cancelAnimationFrame(frame);
      document.removeEventListener("click", syncOutline, true); document.removeEventListener("keyup", syncOutline, true); window.cancelAnimationFrame(outlineFrame);
    };
  }, []);
  mobileRef.current = mobileKeyboard.mobile;
  keyboardOpenRef.current = mobileKeyboard.mobile && mobileKeyboard.inputMode === "text";
  const compartments = useMemo(() => ({ editable: new Compartment(), attributes: new Compartment(), history: new Compartment() }), []);

  function editableExtensions(currentMode: LivePreviewMode): Extension {
    const writable = editable && currentMode !== "reading";
    return [EditorView.editable.of(writable), EditorState.readOnly.of(!writable)];
  }
  function attributeExtensions(): Extension {
    return EditorView.contentAttributes.of({
      "aria-label": latest.current.ariaLabel ?? "Editable document", "aria-multiline": "true", role: "textbox",
      spellcheck: "true", "data-mobile-keyboard": "", inputmode: mobileKeyboard.inputMode,
      // What the phone keyboard bar may offer here besides its writing keys.
      [EDITOR_ACTIONS_ATTRIBUTE]: [latest.current.onInvokeAI && "ask-ai", latest.current.onCaretMenu && "caret-menu", micShownRef.current && "dictate"].filter(Boolean).join(" "),
    });
  }

  useLayoutEffect(() => {
    watchEditorCopies();
    const host = hostRef.current!;
    const { text, layout } = layoutBlocks(visibleBlocks);
    const proxy = handlers;
    const state = EditorState.create({
      doc: text,
      extensions: [
        liveField.init(() => ({ layout, anchors: [], locked: new Set(), mode, focused: false, after: new Set(), meta: new Map(), placeholder: null, conversationId: props.conversationId })),
        blockDecorationField(widgets),
        authorshipField,
        liveFindField,
        EditorView.updateListener.of((update) => {
          const find = update.state.field(liveFindField);
          if (find !== update.startState.field(liveFindField)) syncFind.current(find);
        }),
        compartments.history.of(props.onHistory ? [] : history()),
        compartments.editable.of(editableExtensions(mode)),
        compartments.attributes.of(attributeExtensions()),
        // The keyboard's autocorrect, capitals and double-space period, but not inside code.
        EditorView.contentAttributes.compute(["selection", "doc"], (current) => typingAidAttributes(typingAids, inCode(current, current.selection.main.head))),
        EditorView.updateListener.of((update) => proxy.current.followAutoChange(update)),
        // While typing on a phone, the page follows the caret so it never slips under the keyboard or the
        // writing bar riding on it (see followCaret).
        EditorView.updateListener.of((update) => proxy.current.followCaret(update)),
        // Backspace right after the keyboard finishes a word takes one letter, not the whole finished part.
        typingAids ? gentleBackspaceAfterCompletion() : [],
        // Two spaces after a word make ". ", as everywhere else on an iPhone.
        EditorView.inputHandler.of((view, from, to, text) => {
          const main = view.state.selection.main;
          if (!iPhonePeriod || from !== to || !main.empty || main.head !== from || view.state.readOnly || inCode(view.state, from)) return false;
          const line = view.state.doc.lineAt(from);
          const period = doubleSpacePeriod(line.text.slice(0, from - line.from), text);
          if (!period) return false;
          view.dispatch({ changes: { from: from - period.back, to: from, insert: period.insert }, selection: EditorSelection.cursor(from - period.back + period.insert.length),
            userEvent: PERIOD_EVENT, scrollIntoView: true });
          return true;
        }),
        drawSelection(),
        markdown({ extensions: [GFM], addKeymap: false }),
        EditorView.lineWrapping,
        // Indented lines fold under the line above them, at any depth.
        indentFolding(),
        livePreviewInline((current) => current.field(liveField).mode, (target) => proxy.current.openWikiLinkTarget(target)),
        beacons,
        EditorView.focusChangeEffect.of((_state, focusing) => setView.of({ focused: focusing })),
        EditorState.transactionFilter.of((tr) => {
          if (tr.annotation(externalSync)) return tr;
          const live = tr.startState.field(liveField);
          if (tr.docChanged && (live.locked.size || live.meta.size)) {
            let blocked = false;
            tr.changes.iterChangedRanges((fromA, toA) => {
              for (const block of live.layout) {
                if (live.locked.has(block.id) && fromA <= block.to && toA >= block.from) blocked = true;
                // AI text still arriving can be edited inside, but not joined to or deleted along with its neighbours.
                else if (live.meta.get(block.id)?.streaming && (fromA < block.from && toA >= block.from || fromA <= block.to && toA > block.to)) blocked = true;
              }
            });
            if (blocked) return [];
          }
          // A click past the end of a line can land in the hidden blank line after it; the cursor belongs at the line's end.
          // Moving right from a line's end goes on through the hidden line to the next one. Typing and deleting
          // leave the caret where the edit put it, such as on the empty line Shift+Enter just started.
          if (tr.selection && live.mode !== "source") {
            const edited = tr.docChanged && (tr.isUserEvent("input") || tr.isUserEvent("delete"));
            const next = tr.state.field(liveField);
            const doc = textOf(tr.newDoc);
            const previous = tr.startState.selection.main.head;
            const from = live.layout.length && !tr.docChanged ? live.layout[blockIndexAt(live.layout, previous)] : null;
            const direction = from && !tr.isUserEvent("select.pointer") && previous === visibleEnd(textOf(tr.startState.doc), from) && tr.newSelection.main.head > previous ? 1 : -1;
            const ranges = tr.newSelection.ranges.map((range) => {
              const anchor = snapOutOfGaps(doc, next.layout, range.anchor, range.empty ? direction : -1, edited);
              const head = snapOutOfGaps(doc, next.layout, range.head, direction, edited);
              return anchor === range.anchor && head === range.head ? range : EditorSelection.range(anchor, head);
            });
            if (ranges.some((range, index) => range !== tr.newSelection.ranges[index])) {
              return [tr, { selection: EditorSelection.create(ranges, tr.newSelection.mainIndex), sequential: true }];
            }
          }
          return tr;
        }),
        // While the `[[` or `/` list is open, the arrows move through it, Enter or Tab picks and Escape closes it.
        Prec.highest(keymap.of([
          { key: "ArrowDown", run: (view) => proxy.current.slashMenuKey(view, "down") },
          { key: "ArrowUp", run: (view) => proxy.current.slashMenuKey(view, "up") },
          { key: "Ctrl-n", run: (view) => proxy.current.slashMenuKey(view, "down") },
          { key: "Ctrl-p", run: (view) => proxy.current.slashMenuKey(view, "up") },
          { key: "Enter", run: (view) => proxy.current.slashMenuKey(view, "pick") },
          { key: "Tab", run: (view) => proxy.current.slashMenuKey(view, "pick") },
          { key: "Escape", run: (view) => proxy.current.slashMenuKey(view, "close") },
          { key: "ArrowDown", run: (view) => proxy.current.linkMenuKey(view, "down") },
          { key: "ArrowUp", run: (view) => proxy.current.linkMenuKey(view, "up") },
          { key: "Ctrl-n", run: (view) => proxy.current.linkMenuKey(view, "down") },
          { key: "Ctrl-p", run: (view) => proxy.current.linkMenuKey(view, "up") },
          { key: "Enter", run: (view) => proxy.current.linkMenuKey(view, "pick") },
          { key: "Tab", run: (view) => proxy.current.linkMenuKey(view, "pick") },
          { key: "Escape", run: (view) => proxy.current.linkMenuKey(view, "close") },
        ])),
        keymap.of([
          { key: "Enter", run: (view) => proxy.current.enter(view) },
          { key: "Shift-Enter", run: (view) => { if (view.state.readOnly) return false; view.dispatch(view.state.replaceSelection("\n"), { userEvent: "input", scrollIntoView: true }); return true; } },
          { key: "Backspace", run: (view) => proxy.current.backspace(view) },
          { key: "Delete", run: (view) => proxy.current.deleteForward(view) },
          { key: "Tab", run: (view) => proxy.current.indentLines(view, "in") },
          { key: "Shift-Tab", run: (view) => proxy.current.indentLines(view, "out") },
          { key: "Alt-ArrowUp", run: (view) => proxy.current.moveBlock(view, -1) },
          { key: "Alt-ArrowDown", run: (view) => proxy.current.moveBlock(view, 1) },
          { key: "Mod-b", run: (view) => !view.state.readOnly && toggleWrap(view, "**") },
          { key: "Mod-i", run: (view) => !view.state.readOnly && toggleWrap(view, "*") },
          { key: "Mod-d", run: (view) => { if (view.state.readOnly) return false; view.dispatch(view.state.replaceSelection(formatDocumentDateTime()), { userEvent: "input" }); return true; } },
          { key: "Mod-e", run: (view) => { const live = view.state.field(liveField); proxy.current.setMode(live.mode === "reading" ? "live" : "reading"); return true; } },
          // ⌘/ stays CodeMirror's comment toggle; Alt+Enter is the "actions here" key in many editors.
          { key: "Alt-Enter", run: (view) => proxy.current.openCaretMenu(view) },
          { key: "Escape", run: () => { latest.current.onSelectionChange?.(null); return false; } },
          ...defaultKeymap,
          ...(props.onHistory ? [] : historyKeymap),
        ]),
        EditorView.domEventHandlers({
          // Right-click with nothing selected opens the app's menu at the caret; Shift keeps the browser's.
          contextmenu(event, view) {
            if (event.shiftKey || mobileRef.current || !latest.current.onCaretMenu || !view.state.selection.main.empty) return false;
            const position = view.posAtCoords({ x: event.clientX, y: event.clientY });
            if (position !== null) view.dispatch({ selection: EditorSelection.cursor(position) });
            if (!proxy.current.openCaretMenu(view)) return false;
            event.preventDefault();
            return true;
          },
          mouseup(_event, view) { queueMicrotask(() => { if (viewRef.current === view) proxy.current.notifySelection(view); }); return false; },
          paste(event, view) {
            const files = [...event.clipboardData?.files ?? []].filter(isMediaFile);
            if (!files.length || !proxy.current.insertMediaFiles(view, files)) return false;
            event.preventDefault();
            return true;
          },
          drop(event, view) {
            const files = [...event.dataTransfer?.files ?? []].filter(isMediaFile);
            if (!files.length || !proxy.current.insertMediaFiles(view, files)) return false;
            event.preventDefault();
            return true;
          },
        }),
        EditorView.updateListener.of((update) => {
          const external = update.transactions.some((tr) => tr.annotation(externalSync));
          if (update.docChanged && !external) {
            // Pasted lines are credited to "Pasted" rather than to the member when the save is recorded.
            for (const tr of update.transactions) {
              if (!tr.isUserEvent("input.paste")) continue;
              const inserted: string[] = [];
              tr.changes.iterChanges((_fromA, _toA, _fromB, _toB, text) => { if (text.length) inserted.push(text.toString()); });
              if (inserted.length) void notePaste(latest.current.conversationId, inserted.join("\n"));
            }
            proxy.current.commit(update);
          }
          if (update.docChanged && update.transactions.some((tr) => tr.isUserEvent("input") || tr.isUserEvent("delete"))) {
            typing.current = true;
            clearTimeout(typingTimer.current);
            typingTimer.current = setTimeout(() => {
              typing.current = false;
              if (viewRef.current === update.view) proxy.current.placeAskButton(update.view);
            }, ASK_BUTTON_TYPING_PAUSE_MS);
          }
          if (update.selectionSet || update.focusChanged || update.docChanged || update.geometryChanged) proxy.current.placeAskButton(update.view);
          if (update.selectionSet || update.focusChanged || update.docChanged || (update.geometryChanged && slashMenuRef.current)) {
            proxy.current.updateSlashMenu(update.view, update.transactions.some((tr) => tr.isUserEvent("input.type") || tr.isUserEvent("input.complete") || tr.isUserEvent("delete.backward")));
          }
          if (update.selectionSet || update.focusChanged || update.docChanged || (update.geometryChanged && linkMenuRef.current)) {
            proxy.current.updateLinkMenu(update.view, update.transactions.some((tr) => tr.isUserEvent("input") || tr.isUserEvent("delete")));
          }
          if (update.selectionSet || update.focusChanged) {
            if (update.selectionSet) proxy.current.notifySelection(update.view);
            const live = update.state.field(liveField);
            const id = live.layout.length ? live.layout[blockIndexAt(live.layout, update.state.selection.main.head)].id : null;
            setFocusedBlockId(id);
            setEditorFocused(update.view.hasFocus);
            if (update.view.hasFocus) lastFocusedEditor = { conversationId: latest.current.conversationId, view: update.view, paragraph: () => paragraphAtCaret.current(), caret: () => caretAt.current() };
          }
        }),
      ],
    });
    const view = new EditorView({ state, parent: host });
    viewRef.current = view;
    widgets.view = view;
    const stopCommands = listenForEditorCommands(view.contentDOM, (command) => proxy.current.editorCommand(view, command));
    // The whole page under the editor answers a hold, not only its lines: a short note leaves most
    // of the screen empty, and a hold there should paste at the end.
    const pressArea = view.dom.closest<HTMLElement>(".panel-body") ?? view.dom;
    let selectedBefore = false;
    // On the window, ahead of the menu's own outside-press listener on the document.
    const notePress = () => { caretMenuOpenAtPress.current = Boolean(document.querySelector("[data-testid='caret-actions']")); };
    window.addEventListener("pointerdown", notePress, true);
    // Typing waiting for a pause reaches the app before anything else can read the document: a tap anywhere, a
    // shortcut, leaving the editor, or the page going to the background (where a phone may close it).
    const sendNow = () => sendTypingRef.current({ now: true });
    const sendBeforeKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || (event.key.length > 1 && !["Backspace", "Delete", "Shift", "Unidentified", "Process", "Dead"].includes(event.key))) sendNow();
    };
    const sendWhenHidden = () => { if (document.visibilityState === "hidden") sendNow(); };
    window.addEventListener("pointerdown", sendNow, true);
    window.addEventListener("keydown", sendBeforeKey, true);
    window.addEventListener("pagehide", sendNow, true);
    window.addEventListener("visibilitychange", sendWhenHidden, true);
    window.addEventListener("freeze", sendNow, true);
    view.contentDOM.addEventListener("blur", sendNow);
    // A touch that starts on the caret is the editor's own from the first moment: stopping the phone there is
    // the only thing that keeps iOS from opening its Paste / Select / Select All bubble over the app's menu
    // (stopping it when the finger lifts is too late). The phone then scrolls nothing for that touch either,
    // so a finger that slides scrolls the page by hand.
    let ownTouch: { y: number; scroller: HTMLElement | null; sliding: boolean } | null = null;
    const ownTouchStart = (event: TouchEvent) => {
      ownTouch = null;
      if (event.touches.length !== 1 || !event.cancelable) return;
      const touch = event.touches[0];
      const target = event.target instanceof Element ? event.target : null;
      if (!proxy.current.touchStartsOnCaret(view, { x: touch.clientX, y: touch.clientY, target })) return;
      event.preventDefault();
      ownTouch = { y: touch.clientY, scroller: scrollParentOf(view.dom), sliding: false };
    };
    const ownTouchMove = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!ownTouch || !touch) return;
      const dy = touch.clientY - ownTouch.y;
      if (!ownTouch.sliding && Math.abs(dy) < 10) return;
      ownTouch.sliding = true;
      if (ownTouch.scroller) ownTouch.scroller.scrollTop -= dy;
      ownTouch.y = touch.clientY;
    };
    const ownTouchEnd = () => { ownTouch = null; };
    view.contentDOM.addEventListener("touchstart", ownTouchStart, { passive: false });
    view.contentDOM.addEventListener("touchmove", ownTouchMove, { passive: true });
    view.contentDOM.addEventListener("touchend", ownTouchEnd, { passive: true });
    view.contentDOM.addEventListener("touchcancel", ownTouchEnd, { passive: true });
    const stopLongPress = watchLongPress(pressArea, {
      enabled: (target) => {
        if (!mobileRef.current || !latest.current.onCaretMenu) return false;
        // Outside the editor, leave other editors, margin notes, forms and dialogs to themselves.
        const other = target && !view.dom.contains(target) ? target.closest(".rich-document-editor, [contenteditable], .document-margin, [role='dialog'], form, [role='toolbar']") : null;
        // This editor's own wrapper (its padding under the last line) is part of the page, not another field.
        if (other && !other.contains(view.dom)) return false;
        selectedBefore = !view.state.selection.main.empty;
        caretAtPress.current = { head: view.state.selection.main.head, focused: view.hasFocus };
        return true;
      },
      onTapEnd: (point) => proxy.current.tapEnd(view, point),
      onLongPress: (point) => proxy.current.longPress(view, point, selectedBefore),
      onTap: (point) => proxy.current.tap(view, point),
    });
    return () => {
      stopCommands();
      stopLongPress();
      view.contentDOM.removeEventListener("touchstart", ownTouchStart);
      view.contentDOM.removeEventListener("touchmove", ownTouchMove);
      view.contentDOM.removeEventListener("touchend", ownTouchEnd);
      view.contentDOM.removeEventListener("touchcancel", ownTouchEnd);
      window.removeEventListener("pointerdown", notePress, true);
      window.removeEventListener("pointerdown", sendNow, true);
      window.removeEventListener("keydown", sendBeforeKey, true);
      window.removeEventListener("pagehide", sendNow, true);
      window.removeEventListener("visibilitychange", sendWhenHidden, true);
      window.removeEventListener("freeze", sendNow, true);
      view.contentDOM.removeEventListener("blur", sendNow);
      // A table cell still being typed in is saved before the editor goes.
      finishCellRef.current(true);
      sendTypingRef.current();
      widgets.view = null;
      viewRef.current = null;
      clearTimeout(typingTimer.current);
      typing.current = false;
      view.destroy();
    };
    // The editor is created once per document; later prop changes are synchronized below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.conversationId]);

  /** Brings the current match into view, clear of the floating header and the find bar. */
  function revealFindMatch(view: EditorView) {
    const match = currentFindMatch(view.state);
    if (match) view.dispatch({ effects: EditorView.scrollIntoView(match.from, { y: "nearest", yMargin: 96 }) });
  }
  /** ⌘F: opens the bar, or goes back to it, starting with the selected words when there are some. */
  function openFind() {
    const view = viewRef.current;
    if (!view || languagePair) return false;
    const selection = view.state.selection.main;
    // Words selected in the page start the search; pressing ⌘F again from the bar keeps what you typed there.
    const selected = selection.empty || !view.hasFocus ? "" : view.state.sliceDoc(selection.from, selection.to);
    const query = selected.trim() && selected.length <= 200 && !selected.includes("\n") ? selected : findRef.current?.query ?? "";
    findFrom.current = selection.from;
    setFind((current) => ({ query, current: -1, total: 0, focusKey: (current?.focusKey ?? 0) + 1 }));
    view.dispatch({ effects: setFindQuery.of({ query, from: selection.from }) });
    revealFindMatch(view);
    return true;
  }
  const openFindRef = useRef(openFind);
  openFindRef.current = openFind;
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    return registerFindTarget({ element: root, open: () => openFindRef.current() });
  }, []);
  // Each document opens with find closed.
  useEffect(() => { setFind(null); }, [props.conversationId]);
  function changeFindQuery(query: string) {
    setFind((current) => current && { ...current, query });
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({ effects: setFindQuery.of({ query, from: findFrom.current }) });
    revealFindMatch(view);
  }
  function stepFindMatch(direction: 1 | -1) {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({ effects: stepFind.of(direction) });
    revealFindMatch(view);
  }
  /** Esc: the highlights go and the caret waits at the match you stopped on, ready to type there. */
  function closeFind() {
    setFind(null);
    const view = viewRef.current;
    if (!view) return;
    const match = currentFindMatch(view.state);
    view.dispatch({ effects: setFindQuery.of(null) });
    if (match && view.state.facet(EditorView.editable)) {
      view.dispatch({ selection: EditorSelection.cursor(match.from), scrollIntoView: false });
      view.focus();
    }
  }

  // Saved blocks (AI output, undo, moves, other tabs) come into the editor without disturbing the caret.
  const decorationKey = JSON.stringify(props.decorations ?? {});
  const authorshipKey = JSON.stringify(props.authorship ?? null);
  const metaKey = visibleBlocks.map((block) => `${block.id}:${getDocumentBlockAuthorship(block, props.sourceMessages)}:${block.sourceMessageId ?? ""}:${readOnlyIds.has(block.id) ? 1 : 0}`).join("|");
  const askShown = Boolean(askButton && (props.onInvokeAI || props.onCaretMenu) && editable && editorFocused && mode !== "reading" && !mobileKeyboard.mobile);
  const emptyBlockId = props.hidePlaceholder ? undefined
    : (visibleBlocks.find((block) => !block.content && !readOnlyIds.has(block.id) && block.id === focusedBlockId) ?? visibleBlocks.filter((block) => !block.content && !readOnlyIds.has(block.id)).at(-1))?.id;
  // The Ask AI buttons sit on the line below the caret; the empty line's hint would show through them.
  // On a phone, typing elsewhere hides it too, so a second "Write here…" doesn't sit under the line being written.
  const placeholderId = (askShown || (mobileKeyboard.mobile && editorFocused && focusedBlockId)) && emptyBlockId !== focusedBlockId ? undefined : emptyBlockId;
  const [syncRetry, setSyncRetry] = useState(0);
  /** The saved blocks the editor last took in; typing that waits for a pause is ahead of them. */
  const syncedBlocks = useRef<DocumentBlock[] | null>(null);
  useLayoutEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    if (pendingTyping.current) {
      // The editor holds typing the app hasn't seen yet. Saved blocks from elsewhere wait until it has, then come in
      // on the render that follows, so they never put back what was just typed.
      if (props.blocks !== syncedBlocks.current) sendTyping();
      return;
    }
    syncedBlocks.current = props.blocks;
    const live = view.state.field(liveField);
    const doc = view.state.doc;
    const blocks = visibleBlocks;
    const layout = live.layout;
    const same = (index: number, at: number) => blocks[index].id === layout[at].id && blocks[index].content.length === layout[at].to - layout[at].from
      && blocks[index].content === doc.sliceString(layout[at].from, layout[at].to);
    let prefix = 0;
    while (prefix < blocks.length && prefix < layout.length && same(prefix, prefix)) prefix += 1;
    let suffix = 0;
    while (suffix < blocks.length - prefix && suffix < layout.length - prefix && same(blocks.length - 1 - suffix, layout.length - 1 - suffix)) suffix += 1;
    const effects: StateEffect<unknown>[] = [];
    let changes: { from: number; to: number; insert: string } | undefined;
    const blocksChanged = prefix !== blocks.length || prefix !== layout.length;
    const nextLayout = blocksChanged ? layoutBlocks(blocks).layout : layout;
    if (blocksChanged) {
      const middle = blocks.slice(prefix, blocks.length - suffix).map((block) => block.content);
      const removed = layout.length - suffix - prefix;
      let from: number, to: number, insert: string;
      if (removed > 0 && middle.length) { from = layout[prefix].from; to = layout[prefix + removed - 1].to; insert = middle.join(BLOCK_SEPARATOR); }
      else if (middle.length) {
        if (prefix > 0) { from = to = layout[prefix - 1].to; insert = BLOCK_SEPARATOR + middle.join(BLOCK_SEPARATOR); }
        else { from = to = 0; insert = middle.join(BLOCK_SEPARATOR) + (layout.length ? BLOCK_SEPARATOR : ""); }
      } else if (prefix > 0) { from = layout[prefix - 1].to; to = layout[prefix + removed - 1].to; insert = ""; }
      else if (suffix > 0) { from = 0; to = layout[removed].from; insert = ""; }
      else { from = 0; to = doc.length; insert = ""; }
      // Only the characters that differ are replaced, so AI text streaming onto the end of a block leaves the
      // rest of it alone: the caret, a selection and the measured heights above (and so the scroll) stay put.
      const before = doc.sliceString(from, to);
      if (before !== insert) {
        const most = Math.min(before.length, insert.length);
        let head = 0;
        while (head < most && before.charCodeAt(head) === insert.charCodeAt(head)) head += 1;
        let tail = 0;
        while (tail < most - head && before.charCodeAt(before.length - 1 - tail) === insert.charCodeAt(insert.length - 1 - tail)) tail += 1;
        changes = { from: from + head, to: to - tail, insert: insert.slice(head, insert.length - tail) };
      }
    }
    const anchors = anchorRanges(nextLayout, blocks, props.decorations);
    if (blocksChanged || JSON.stringify(anchors) !== JSON.stringify(live.anchors)) effects.push(setLayout.of({ layout: nextLayout, anchors }));
    const meta = new Map(blocks.map((block) => [block.id, { authorship: getDocumentBlockAuthorship(block, props.sourceMessages), messageId: block.sourceMessageId ?? `document:${block.id}`, streaming: readOnlyIds.has(block.id) }]));
    const viewChanges: Partial<LiveState> = {};
    if (live.conversationId !== props.conversationId) viewChanges.conversationId = props.conversationId;
    if (live.mode !== mode) viewChanges.mode = mode;
    if ([...live.locked].join("|") !== [...lockedIds].join("|")) viewChanges.locked = lockedIds;
    if ([...live.meta].map(([id, item]) => `${id}:${item.authorship}:${item.messageId}:${item.streaming ? 1 : 0}`).join("|") !== [...meta].map(([id, item]) => `${id}:${item.authorship}:${item.messageId}:${item.streaming ? 1 : 0}`).join("|")) viewChanges.meta = meta;
    const placeholder = placeholderId ? { id: placeholderId, text: placeholderText } : null;
    if (JSON.stringify(placeholder) !== JSON.stringify(live.placeholder)) viewChanges.placeholder = placeholder;
    if (Object.keys(viewChanges).length) effects.push(setView.of(viewChanges));
    if (viewChanges.mode !== undefined || view.state.facet(EditorView.editable) !== (editable && mode !== "reading")) effects.push(compartments.editable.reconfigure(editableExtensions(mode)));
    if (JSON.stringify(view.state.field(authorshipField).value) !== authorshipKey) effects.push(setAuthorship.of(props.authorship ?? null));
    if (!changes && !effects.length) return;
    try {
      view.dispatch({ changes, effects, annotations: [externalSync.of(true), Transaction.addToHistory.of(false)] });
    } catch {
      // An update arrived while the editor was mid-update (a handler emitted synchronously); try again next frame.
      requestAnimationFrame(() => setSyncRetry((value) => value + 1));
    }
  });
  // decorationKey and metaKey are read through the render above.
  void decorationKey; void metaKey; void syncRetry; void authorshipKey;

  useLayoutEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({ effects: compartments.attributes.reconfigure(attributeExtensions()) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.ariaLabel, mobileKeyboard.inputMode, micShown, Boolean(props.onInvokeAI), Boolean(props.onCaretMenu)]);

  // Undo and redo, and lines moved with Alt+arrows, put the caret back where the change happened.
  const pendingHistoryFocus = useRef<DocumentEditFocus | null>(null);
  const [historyRevision, setHistoryRevision] = useState(0);
  useLayoutEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const live = stateOf(view);
    const history = pendingHistoryFocus.current;
    const request = history ? { id: history.blockId, offset: history.from, to: history.to } : pendingFocus.current;
    if (!request) return;
    const block = live.layout.find((item) => item.id === request.id) ?? (history ? live.layout.at(-1) : undefined);
    if (!block) return;
    if (history) pendingHistoryFocus.current = null; else pendingFocus.current = null;
    const length = block.to - block.from;
    const anchor = block.from + Math.min(request.offset, length);
    const head = block.from + Math.min(request.to ?? request.offset, length);
    view.dispatch({ selection: EditorSelection.range(anchor, head), scrollIntoView: true });
    view.focus();
  }, [historyRevision, props.blocks]);

  // What follows each block, and the media, drawings and previews shown in place of their Markdown.
  const afterContent = useRef(new Set<string>());
  useLayoutEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    // Every block gets a home for what follows it; only those React fills take up a line.
    const ids = new Set<string>();
    for (const block of visibleBlocks) if (widgets.container(`after:${block.id}`, "rich-document-block-after").childNodes.length) ids.add(block.id);
    const live = view.state.field(liveField);
    if ([...ids].join("|") !== [...live.after].join("|")) {
      afterContent.current = ids;
      try { view.dispatch({ effects: setView.of({ after: ids }), annotations: externalSync.of(true) }); }
      catch { requestAnimationFrame(() => setSyncRetry((value) => value + 1)); }
    }
    const keys = new Set<string>();
    for (const block of visibleBlocks) {
      keys.add(`after:${block.id}`);
      const info = liveBlockInfo(block.content);
      if (info.kind !== "text") keys.add(`${info.kind}:${block.id}`);
      info.parts.forEach((_part, index) => keys.add(partKey(index, block.id)));
    }
    widgets.prune(keys);
  });

  // The "+" beside an empty line inserts media, a drawing, a table or an equation.
  useLayoutEffect(() => {
    const view = viewRef.current;
    const root = rootRef.current;
    if (!view || !root || !editable || mode === "reading" || !editorFocused || !focusedBlockId) { if (insertMenu && !insertMenu.open) setInsertMenu(null); return; }
    const block = view.state.field(liveField).layout.find((item) => item.id === focusedBlockId);
    if (!block || block.from !== block.to || readOnlyIds.has(block.id)) { if (insertMenu && !insertMenu.open) setInsertMenu(null); return; }
    const coords = view.coordsAtPos(block.from);
    if (!coords) return;
    const top = Math.round(coords.top - root.getBoundingClientRect().top + (coords.bottom - coords.top) / 2);
    if (insertMenu?.blockId !== block.id || insertMenu.top !== top) setInsertMenu({ top, blockId: block.id, open: false });
  });

  function insertMarkdown(blockId: string, markdown: string) {
    setInsertMenu(null);
    insertAfter(blockId, [markdown]);
  }

  function openDrawing(block: DocumentBlock) {
    setDrawingError(null);
    const isDrawing = isDrawingMarkdown(block.content);
    if (isDrawing) {
      try { readDrawing(block.content); } catch (error) { setDrawingError(error instanceof Error ? error.message : "Invalid drawing."); return; }
    }
    setInsertMenu(null);
    setDrawing({ blockId: block.id, markdown: isDrawing ? block.content : drawingMarkdown(EMPTY_DRAWING), original: isDrawing ? block.content : undefined });
  }
  function saveDrawing(markdown: string) {
    if (!drawing) return;
    const block = blockById.get(drawing.blockId);
    if (!block || readOnlyIds.has(block.id)) return;
    if (drawing.original !== undefined && block.content !== drawing.original) {
      setDrawingError("This drawing changed while it was open. Close the editor and reopen the latest drawing before saving.");
      return;
    }
    if (drawing.original !== undefined || !block.content.trim()) setBlockContent(block.id, markdown);
    else insertAfter(block.id, [markdown]);
    setDrawing(null);
  }
  function openDiagram(block: DocumentBlock, index: number) {
    setDiagramError(null);
    setDiagram({ blockId: block.id, index, original: block.content });
  }
  function saveDiagram(source: string) {
    if (!diagram) return;
    const block = blockById.get(diagram.blockId);
    if (!block || readOnlyIds.has(block.id)) return;
    const fence = findMermaidFences(block.content)[diagram.index];
    if (block.content !== diagram.original || !fence) {
      setDiagramError("This diagram changed while it was open. Cancel and reopen the latest diagram before saving.");
      return;
    }
    setBlockContent(block.id, replaceMermaidFence(block.content, fence, source));
    setDiagram(null);
  }
  function saveEquation(latex: string, display: boolean) {
    if (!equation) return;
    setEquation(null);
    const clean = latex.trim();
    if (!clean) return;
    insertMarkdown(equation.blockId, display ? `$$\n${clean}\n$$` : `$${clean}$`);
  }
  /** Put the caret in a block, or `offset` into it, which shows its Markdown. */
  function editBlock(id: string, offset = 0) {
    const view = viewRef.current;
    const block = view?.state.field(liveField).layout.find((item) => item.id === id);
    if (!view || !block || !editable || mode === "reading") return;
    view.focus();
    view.dispatch({ selection: EditorSelection.cursor(Math.min(block.from + offset, block.to)), scrollIntoView: true });
  }

  /** The table a rendered widget shows: its Markdown, where it starts in the editor's text, and its cells. */
  function tableIn(view: EditorView, id: string, partFrom: number) {
    const live = stateOf(view);
    const block = live.layout.find((item) => item.id === id);
    if (!block || isDraftBlockId(id) || busyIn(live, id)) return null;
    const content = view.state.doc.sliceString(block.from, block.to);
    const part = liveBlockInfo(content).parts.find((item) => item.from === partFrom);
    if (!part && partFrom) return null;
    const markdown = part ? content.slice(part.from, part.to) : content;
    const table = isTableBlock(markdown) ? parseMarkdownTable(markdown) : null;
    return table ? { markdown, table, from: block.from + partFrom } : null;
  }
  function tableElement(id: string, partFrom: number) {
    for (const widget of rootRef.current?.querySelectorAll<HTMLElement>(".live-document-widget") ?? []) {
      if (widget.dataset.documentBlockId === id && Number(widget.dataset.livePartFrom ?? 0) === partFrom) return widget.querySelector("table");
    }
    return null;
  }
  function changeTable(view: EditorView, from: number, changes: TableChange[]) {
    if (!changes.length) return false;
    view.dispatch({ changes: changes.map((change) => ({ from: from + change.from, to: from + change.to, insert: change.insert })), userEvent: "input" });
    return true;
  }
  /**
   * Typing in a table cell, in place: the cell shows its Markdown and saves when you leave it.
   * Enter goes to the cell below and Tab to the next one (each adds a row at the end), Escape
   * puts the cell back as it was.
   */
  function editTableCell(id: string, partFrom: number, row: number, column: number, caret: number | "end" = "end") {
    const view = viewRef.current;
    const found = view && editable && mode === "live" && !readOnlyIds.has(id) ? tableIn(view, id, partFrom) : null;
    const table = found ? tableElement(id, partFrom) : null;
    const cell = table && tableCellElement(table, row, column);
    if (!found || !cell || row >= found.table.rows.length || column >= found.table.columns) return false;
    if (cellSession.current) finishTableCell(true);
    const text = tableCellText(found.markdown, found.table, row, column);
    const html = cell.innerHTML;
    try { cell.contentEditable = "plaintext-only"; } catch { cell.contentEditable = "true"; }
    if (cell.contentEditable !== "plaintext-only") cell.contentEditable = "true";
    cell.classList.add("is-editing");
    cell.setAttribute("inputmode", "text");
    cell.setAttribute("enterkeyhint", "next");
    cell.spellcheck = true;
    cell.textContent = text;
    const move = (toRow: number, toColumn: number) => finishTableCell(true, { row: toRow, column: toColumn });
    const keydown = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      const session = cellSession.current;
      if (!session || session.cell !== cell) return;
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); finishTableCell(false); return; }
      // With nothing typed in this cell to take back, undo is the document's: it takes back the last cell or row.
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "z" && (cell.textContent ?? "") === session.text && latest.current.onHistory) {
        event.preventDefault();
        event.stopPropagation();
        finishCellRef.current(false);
        runHistoryRef.current(event.shiftKey ? "redo" : "undo");
        return;
      }
      if (event.key === "Enter" && !event.metaKey && !event.ctrlKey) { event.preventDefault(); event.stopPropagation(); move(row + 1, column); return; }
      if (event.key === "Tab") {
        event.preventDefault();
        event.stopPropagation();
        const columns = session.columns;
        if (event.shiftKey) { if (column > 0) move(row, column - 1); else if (row > 0) move(row - 1, columns - 1); }
        else if (column < columns - 1) move(row, column + 1);
        else move(row + 1, 0);
      }
    };
    const beforeInput = (event: InputEvent) => {
      // The phone keyboard's return key: a cell is one line, so it goes to the cell below.
      if (event.inputType !== "insertParagraph" && event.inputType !== "insertLineBreak") return;
      event.preventDefault();
      move(row + 1, column);
    };
    const paste = (event: ClipboardEvent) => {
      event.preventDefault();
      const pasted = (event.clipboardData?.getData("text/plain") ?? "").replace(/\s*\n\s*/g, " ");
      if (pasted) document.execCommand("insertText", false, pasted);
    };
    const blur = () => { if (cellSession.current?.cell === cell) finishTableCell(true); };
    cell.addEventListener("keydown", keydown);
    cell.addEventListener("beforeinput", beforeInput);
    cell.addEventListener("paste", paste);
    cell.addEventListener("blur", blur);
    cellSession.current = { id, partFrom, row, column, columns: found.table.columns, cell, html, text, stop: () => {
      cell.removeEventListener("keydown", keydown); cell.removeEventListener("beforeinput", beforeInput);
      cell.removeEventListener("paste", paste); cell.removeEventListener("blur", blur);
    } };
    pendingCell.current = null;
    const shown = { id, partFrom, row, column, rows: found.table.rows.length, columns: found.table.columns };
    setCellEdit((current) => current && JSON.stringify(current) === JSON.stringify(shown) ? current : shown);
    cell.focus({ preventScroll: true });
    const at = caret === "end" ? text.length : Math.max(0, Math.min(caret, text.length));
    const selection = window.getSelection();
    const range = document.createRange();
    if (cell.firstChild) range.setStart(cell.firstChild, at); else range.setStart(cell, 0);
    range.collapse(true);
    selection?.removeAllRanges();
    selection?.addRange(range);
    cell.scrollIntoView({ block: "nearest", inline: "nearest" });
    return true;
  }
  /**
   * Leaves the cell being typed in. `save` writes what was typed into the table's Markdown; `then`
   * goes on to another cell (a row past the last one adds it) or changes the table's rows or columns.
   */
  function finishTableCell(save: boolean, then?: { row: number; column: number } | "add-row" | "add-column" | "delete-row" | "delete-column") {
    const session = cellSession.current;
    const view = viewRef.current;
    if (!session) return;
    cellSession.current = null;
    session.stop();
    const { id, partFrom, cell } = session;
    const typed = cell.textContent ?? "";
    cell.removeAttribute("contenteditable");
    cell.removeAttribute("inputmode");
    cell.removeAttribute("enterkeyhint");
    cell.classList.remove("is-editing");
    let changed = false;
    let found = view ? tableIn(view, id, partFrom) : null;
    // What was typed is saved only into the cell it was typed in: not when the table changed under it meanwhile.
    if (view && found && save && typed !== session.text && tableCellText(found.markdown, found.table, session.row, session.column) === session.text) {
      changed = changeTable(view, found.from, setTableCell(found.markdown, found.table, session.row, session.column, tableCellSource(typed)));
      found = tableIn(view, id, partFrom);
    }
    let target = typeof then === "object" ? then : null;
    if (view && found && then) {
      const { markdown, table } = found;
      const last = table.rows.length - 1;
      let changes: TableChange[] = [];
      if (then === "add-row") { changes = addTableRow(markdown, table, session.row); target = { row: session.row + 1, column: session.column }; }
      else if (then === "add-column") { changes = addTableColumn(markdown, table, session.column); target = { row: session.row, column: session.column + 1 }; }
      else if (then === "delete-row") { changes = deleteTableRow(markdown, table, session.row); target = { row: Math.max(0, Math.min(session.row, last - 1)), column: session.column }; }
      else if (then === "delete-column") { changes = deleteTableColumn(markdown, table, session.column); target = { row: session.row, column: Math.max(0, Math.min(session.column, table.columns - 2)) }; }
      else if (target && target.row > last) changes = addTableRow(markdown, table, last);
      if (then !== "add-row" && then !== "add-column" && typeof then === "string" && !changes.length) target = { row: session.row, column: session.column };
      if (changeTable(view, found.from, changes)) changed = true;
    }
    // An unchanged table is not drawn again, so the cell shows its rendered text again here.
    if (!changed && cell.isConnected) cell.innerHTML = session.html;
    else if (changed && cell.isConnected && (!then || !target)) cell.textContent = typed;
    if (target && changed) pendingCell.current = { id, partFrom, ...target, until: Date.now() + 1500 };
    else if (target && !editTableCell(id, partFrom, target.row, target.column)) setCellEdit(null);
    else if (!target) setCellEdit(null);
  }
  // After each draw: passages are marked on rendered tables, and typing goes on in the cell a change was heading for.
  useLayoutEffect(() => {
    const root = rootRef.current;
    const view = viewRef.current;
    if (!root || !view) return;
    const session = cellSession.current;
    // The table was drawn again under the cell being typed in (a sync, a new highlight): what was typed is kept.
    if (session && !session.cell.isConnected) finishTableCell(true, { row: session.row, column: session.column });
    for (const widget of root.querySelectorAll<HTMLElement>(".live-document-widget")) {
      const body = widget.querySelector<HTMLElement>(".live-document-widget-body");
      const id = widget.dataset.documentBlockId;
      const block = id ? blockById.get(id) : undefined;
      if (!body || !id || !block || !body.querySelector("table") || cellSession.current?.cell.closest(".live-document-widget") === widget) continue;
      const partFrom = Number(widget.dataset.livePartFrom ?? 0);
      const partTo = widget.dataset.livePartTo === undefined ? block.content.length : Number(widget.dataset.livePartTo);
      const markdown = block.content.slice(partFrom, partTo);
      if (!isTableBlock(markdown)) continue;
      const passages = (props.decorations?.[id] ?? []).filter((range) => !range.claim && range.to > partFrom && range.from < partTo)
        .map((range) => ({ from: Math.max(0, range.from - partFrom), to: Math.min(partTo, range.to) - partFrom, branchIds: range.branchIds ?? [], noteIds: range.noteIds ?? [] }));
      markTablePassages(body, markdown, passages);
    }
    const pending = pendingCell.current;
    if (pending && !cellSession.current) {
      if (Date.now() > pending.until) { pendingCell.current = null; setCellEdit(null); }
      else {
        const found = tableIn(view, pending.id, pending.partFrom);
        const table = tableElement(pending.id, pending.partFrom);
        // Wait until the drawn table is the changed one.
        if (found && table && table.querySelectorAll("tr").length === found.table.rows.length && (table.querySelector("tr")?.children.length ?? 0) === found.table.columns
          && blockById.get(pending.id)?.content.slice(pending.partFrom, pending.partFrom + found.markdown.length) === found.markdown) {
          pendingCell.current = null;
          if (!editTableCell(pending.id, pending.partFrom, pending.row, pending.column)) setCellEdit(null);
        }
      }
    }
  });
  function runHistory(action: "undo" | "redo") {
    const onHistory = latest.current.onHistory;
    if (!onHistory) return;
    pendingFocus.current = null;
    // Undo starts from everything typed, including what waits for a pause.
    sendTyping({ now: true });
    const focus = onHistory(action);
    if (focus) { pendingHistoryFocus.current = focus; setHistoryRevision((revision) => revision + 1); setAnnouncement(action === "redo" ? "Edit redone." : "Edit undone."); }
  }
  const runHistoryRef = useRef(runHistory);
  runHistoryRef.current = runHistory;
  const finishCellRef = useRef(finishTableCell);
  finishCellRef.current = finishTableCell;

  function renderWidget(key: string) {
    const element = widgets.existing(key);
    if (!element) return null;
    const separator = key.indexOf(":");
    const kind = key.slice(0, separator);
    const id = key.slice(separator + 1);
    if (kind === "part") {
      // A table or diagram among a block's paragraphs: "part:<index>:<id>".
      const at = id.indexOf(":");
      const partBlock = blockById.get(id.slice(at + 1));
      const part = partBlock && liveBlockInfo(partBlock.content).parts[Number(id.slice(0, at))];
      return partBlock && part ? createPortal(renderPreview(partBlock, part), element, key) : null;
    }
    const block = blockById.get(id);
    if (!block) return null;
    const readOnly = !editable || readOnlyIds.has(id) || mode === "reading";
    if (kind === "after") {
      // Phones used to get an "Ask AI · More · Talk" row under the caret's paragraph, which pushed the
      // text down each time the caret moved. Those actions now sit in the keyboard bar while typing.
      return createPortal(<>
        {!isDraftBlockId(id) ? props.renderAfterBlock?.(block) : null}
      </>, element, key);
    }
    if (kind === "media") {
      const media = parseMediaBlock(block.content);
      return media ? createPortal(<DocumentMedia markdown={block.content} media={media} readOnly={readOnly} onChange={(markdown) => setBlockContent(id, markdown)} onEditSource={() => editBlock(id)} />, element, key) : null;
    }
    if (kind === "drawing") {
      return createPortal(<Suspense fallback={<p role="status">Loading drawing…</p>}><DocumentDrawing markdown={block.content} readOnly={readOnly} onEdit={() => openDrawing(block)} /></Suspense>, element, key);
    }
    return createPortal(renderPreview(block), element, key);
  }

  /**
   * What the code cells in a rendered block (or part of one, from `partFrom`)
   * see: the whole document's cells, and a save that writes an edited cell back
   * into its fence only while the fence still holds what the cell last saw.
   */
  function codeCellScope(id: string, partFrom: number, readOnly: boolean): CodeCellScope {
    const offset = codeCells.findIndex((cell) => cell.blockId === id && cell.start >= partFrom);
    return {
      cells: codeCellList,
      documentId: props.conversationId,
      offset: offset < 0 ? codeCellList.length : offset,
      save: readOnly ? undefined : (index, previous, next) => {
        sendTyping();
        const current = latest.current.blocks.find((block) => block.id === id);
        if (!current) return false;
        const content = writeFenceSource(current.content, partFrom, index, previous, next);
        if (content === null) return false;
        setBlockContent(id, content);
        return true;
      },
      // Code selected in a cell is a passage of its block, so Explain and Ask AI read the whole document around it.
      select: (index, selection) => {
        const current = latest.current;
        if (!current.onSelectionChange) return;
        if (!selection) { current.onSelectionChange(null); return; }
        const block = current.blocks.find((item) => item.id === id);
        const fence = block ? findRunnableFences(block.content).filter((item) => item.start >= partFrom)[index] : undefined;
        if (!block || !fence || isDraftBlockId(id) || block.content.slice(fence.from + selection.from, fence.from + selection.to) !== selection.quote) return;
        current.onSelectionChange({ conversationId: current.conversationId, messageId: block.sourceMessageId ?? `document:${id}`, sourceBlockId: id,
          startOffset: fence.from + selection.from, endOffset: fence.from + selection.to, quote: selection.quote, rect: selection.rect, code: { language: fence.language } });
      },
    };
  }

  /** A rendered block, or a rendered part of one (a table or diagram among its paragraphs). */
  function renderPreview(block: DocumentBlock, part?: TextSpan) {
    const id = block.id;
    const readOnly = !editable || readOnlyIds.has(id) || mode === "reading";
    const markdown = part ? block.content.slice(part.from, part.to) : block.content;
    const offset = part?.from ?? 0;
    // Diagrams are numbered across the whole block, as the editor dialog and Ask AI find them.
    const firstFence = part ? findMermaidFences(block.content).filter((fence) => fence.start < part.from).length : 0;
    const diagrams = readOnly ? [] : findMermaidFences(markdown);
    // The preview takes focus itself, so the editor doesn't put its own selection back over text selected here.
    const diagramAt = (target: EventTarget) => target instanceof Element && !target.closest("a, button") ? target.closest<HTMLElement>(MERMAID_BLOCK_SELECTOR) : null;
    return <div className="live-document-preview" tabIndex={-1} onClickCapture={(event) => {
      // A click on a diagram selects it for the selection menu (Ask AI changes it in place) instead of opening the viewer.
      // A double-click edits its Mermaid text.
      const diagram = !readOnly && mode === "live" ? diagramAt(event.target) : null;
      if (!diagram) return;
      event.stopPropagation();
      event.preventDefault();
      if (event.detail > 1) { clearDiagramSelection(); latest.current.onSelectionChange?.(null); editBlock(id, offset); return; }
      selectDiagram(id, diagram, event.currentTarget, firstFence);
    }} onKeyDown={(event) => {
      if (event.key !== "Escape" || !diagramSelection.current || !event.currentTarget.contains(diagramSelection.current.diagram)) return;
      clearDiagramSelection();
      previewSelection.current = false;
      latest.current.onSelectionChange?.(null);
    }} onClick={(event) => {
      if (!window.getSelection()?.isCollapsed || (event.target instanceof Element && event.target.closest("a, button, input, summary, [data-annotation-branches], .is-editing"))) return;
      // A click in a table cell types in that cell, where the click landed; the rest of the table stays as it reads.
      const hit = !readOnly && mode === "live" && isTableBlock(markdown) ? tableCellAt(event.target) : null;
      if (hit) {
        const selection = window.getSelection();
        let caret: number | "end" = "end";
        if (selection?.anchorNode && hit.cell.contains(selection.anchorNode)) {
          const before = document.createRange();
          before.selectNodeContents(hit.cell);
          before.setEnd(selection.anchorNode, selection.anchorOffset);
          const view = viewRef.current;
          const found = view ? tableIn(view, id, offset) : null;
          if (found) caret = caretInCellText(tableCellText(found.markdown, found.table, hit.row, hit.column), before.toString(), hit.cell.textContent ?? "");
        }
        if (editTableCell(id, offset, hit.row, hit.column, caret)) return;
      }
      editBlock(id, offset);
    }}>
      <CodeCellScopeContext.Provider value={codeCellScope(id, offset, readOnly)}>
        {props.renderBlockPreview?.(part ? { ...block, content: markdown } : block) ?? <PlainPreview markdown={markdown} />}
      </CodeCellScopeContext.Provider>
      {cellEdit && cellEdit.id === id && cellEdit.partFrom === offset && <div className="live-table-tools" role="toolbar" aria-label="Table rows and columns" onMouseDown={(event) => event.preventDefault()}>
        <button type="button" onClick={() => finishTableCell(true, "add-row")}>+ Row</button>
        <button type="button" onClick={() => finishTableCell(true, "add-column")}>+ Column</button>
        <button type="button" disabled={cellEdit.row === 0} title={cellEdit.row === 0 ? "The header row stays" : undefined} onClick={() => finishTableCell(true, "delete-row")}>Delete row</button>
        <button type="button" disabled={cellEdit.columns <= 1} onClick={() => finishTableCell(true, "delete-column")}>Delete column</button>
      </div>}
      {diagrams.length > 0 && <div className="live-document-diagram-actions">
        {diagrams.map((_fence, index) => <button key={index} type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => openDiagram(block, firstFence + index)}>
          {diagrams.length > 1 ? `Edit diagram ${index + 1}` : "Edit diagram"}
        </button>)}
      </div>}
    </div>;
  }

  return <div ref={rootRef} data-block-editor-conversation-id={props.conversationId} data-mode={mode} data-language-learning={languagePair ? `${languagePair.target}-${languagePair.base}` : undefined}
    className={`rich-document-editor live-document-editor ${props.className ?? ""}`} role="group" aria-label={props.ariaLabel ?? "Editable document"}
    onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}
    onKeyDownCapture={(event) => {
      if (!props.onHistory || !(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== "z" || event.nativeEvent.isComposing) return;
      const target = event.target instanceof Element ? event.target : null;
      if (!target || target.closest(".document-ai-composer, .document-prompt-history, .math-equation-dialog, .document-drawing-dialog, .mermaid-diagram-dialog, .live-document-after, .live-document-widget")) return;
      if (target.closest("input, textarea")) return;
      event.preventDefault();
      event.stopPropagation();
      runHistoryRef.current(event.shiftKey ? "redo" : "undo");
    }}>
    {find && !languagePair ? <DocumentFindBar query={find.query} current={find.current} total={find.total} focusKey={find.focusKey}
      onQuery={changeFindQuery} onStep={stepFindMatch} onClose={closeFind} /> : null}
    {/* The quiet page keeps Live Preview, Source and Reading in the document's ⋯ menu (and ⌘E), so its row shows only when it holds something. */}
    {/* A document with its own mode button picks Read and Language there; Write keeps Live Preview and Source here. */}
    {(ownModes ? !props.toolbarStart && (props.compactModes || mode === "reading") : props.compactModes && !props.toolbarStart && !languagePair) ? null : <div className={`live-document-modes${props.compactModes ? " is-compact" : ""}`} role="toolbar" aria-label="Document view">
      {props.toolbarStart}
      {ownModes && (props.compactModes || mode === "reading") ? null : props.compactModes ? !languagePair ? null : <div className="live-document-view-menu" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setViewMenuOpen(false); }}>
        <button type="button" className="live-document-view-trigger" aria-haspopup="menu" aria-expanded={viewMenuOpen}
          title="How this page shows its Markdown (⌘E switches to Reading)"
          onMouseDown={(event) => event.preventDefault()} onClick={() => setViewMenuOpen((open) => !open)}>
          {languagePair ? "Language learning" : VIEW_LABELS[mode]}<span aria-hidden="true">▾</span>
        </button>
        {viewMenuOpen ? <div className="live-document-view-options" role="menu">
          {(["live", "source", "reading"] as const).map((candidate) => <button key={candidate} type="button" role="menuitemradio" aria-checked={!languagePair && mode === candidate}
            onMouseDown={(event) => event.preventDefault()} onClick={() => { setMode(candidate); setViewMenuOpen(false); }}>
            <span>{VIEW_LABELS[candidate]}</span><small>{VIEW_HINTS[candidate]}</small>
          </button>)}
          {learning ? <button type="button" role="menuitemradio" aria-checked={Boolean(languagePair)}
            onMouseDown={(event) => event.preventDefault()} onClick={() => { setLanguageLearning(true); setViewMenuOpen(false); }}>
            <span>Language learning</span><small>Tap a word to see, save and rate what it means</small>
          </button> : null}
        </div> : null}
      </div> : <>
        {(ownModes ? ["live", "source"] as const : ["live", "source", "reading"] as const).map((candidate) => <button key={candidate} type="button" aria-pressed={!languagePair && mode === candidate}
          title={candidate === "live" ? "Live Preview: Markdown shows on the line you're editing" : candidate === "source" ? "Source: the Markdown file as saved" : "Reading: rendered, not editable (⌘E)"}
          onMouseDown={(event) => event.preventDefault()} onClick={() => setMode(candidate)}>
          {VIEW_LABELS[candidate]}
        </button>)}
        {learning && !ownModes ? <button type="button" aria-pressed={Boolean(languagePair)} title="Language learning: tap a word to see, save and rate what it means"
          onMouseDown={(event) => event.preventDefault()} onClick={() => setLanguageLearning(!languagePair)}>Language</button> : null}
      </>}
    </div>}
    {languagePair && learning ? <LanguageLearningBar pair={languagePair} onChange={(pair) => { rememberLanguagePair(pair); learning.onChange(pair); }} onNewLesson={learning.newLesson} onStudy={learning.studyThis} /> : null}
    {languagePair && learning ? <LanguageReader blocks={props.blocks} pair={languagePair} learning={learning} onAskInMargin={props.onSelectionChange ? askInMargin : undefined} /> : null}
    {/* Its mics are beside Ask AI and in the pane's corner, so voice typing doesn't float one over the text. */}
    <div ref={hostRef} className={`live-document-host${mobileKeyboard.mobile && mobileKeyboard.inputMode === "text" ? " is-typing-on-phone" : ""}`} data-dictation-button="own" />
    {props.emptyExamples?.length && editable && mode !== "reading" && !languagePair && props.blocks.every((block) => !block.content.trim())
      ? <ul className="live-document-examples" aria-label="Things a page can hold">
        {props.emptyExamples.map((example) => <li key={example}>{example}</li>)}
      </ul> : null}
    {askShown && askButton && <div className="live-document-ask-group" style={{ top: askButton.top, left: askButton.left }}>
        {props.onInvokeAI && <button type="button" className="live-document-ask"
          aria-label="Ask AI here" title="Ask AI here (or type /ai)"
          onMouseDown={(event) => { event.preventDefault(); dragFromAskButton(event.nativeEvent); }}
          onClick={() => { const view = viewRef.current; if (view && !askButtonDragged.current) invoke(view); askButtonDragged.current = false; }}>✦ Ask AI</button>}
        {props.onCaretMenu && <button type="button" className="live-document-ask is-more"
          aria-label="More actions here" title="More actions here (Alt+Enter or right-click)"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => { const view = viewRef.current; if (view) openCaretMenu(view); }}>⋯</button>}
        {micShown && <button type="button" className="live-document-ask is-mic"
          aria-label="Voice typing here" title={`Voice typing here (hold Space or ${dictationShortcutLabel()})`}
          onMouseDown={(event) => event.preventDefault()} onClick={talkHere}><MicIcon size={13} /></button>}
      </div>}
    {autoChange && editorFocused && mode !== "reading" && <button type="button" className="live-document-autocorrect" style={{ top: autoChange.top, left: autoChange.left }}
        aria-label={`Undo autocorrect: change “${autoChange.replacement.trim() || autoChange.replacement}” back to ${autoChangeLabel(autoChange)}`}
        onPointerDown={(event) => event.preventDefault()} onMouseDown={(event) => event.preventDefault()} onClick={revertAutoChange}>
        <span aria-hidden="true">↶</span> {autoChangeLabel(autoChange)}
      </button>}
    {linkMenu && editorFocused && mode !== "reading" && <WikiLinkMenu menu={linkMenu}
      onHover={(index) => { const current = linkMenuRef.current; if (current) setLinkMenu({ ...current, index }); }}
      onPick={(item) => { const view = viewRef.current; if (view) pickLink(view, item); }}
      onOpen={(document) => { const view = viewRef.current; if (view) openLinked(view, document); }} />}
    {slashMenu && editorFocused && mode !== "reading" && <SlashCommandMenu menu={slashMenu}
      onHover={(index) => { const current = slashMenuRef.current; if (current) setSlashMenu({ ...current, index }); }}
      onPick={(command) => { const view = viewRef.current; if (view) runSlashCommand(view, command); }} />}
    {insertMenu && <div className="live-document-insert" style={{ top: insertMenu.top }}>
      <button type="button" className="live-document-insert-toggle" aria-label="Insert media, a drawing, a table or an equation" aria-expanded={insertMenu.open} title="Insert"
        onMouseDown={(event) => event.preventDefault()} onClick={() => setInsertMenu({ ...insertMenu, open: !insertMenu.open })}>+</button>
      {insertMenu.open && <div className="live-document-insert-menu" role="menu">
        <button type="button" role="menuitem" onMouseDown={(event) => event.preventDefault()} onClick={() => { setMediaFormFor(insertMenu.blockId); setInsertMenu(null); }}>Image or video</button>
        <button type="button" role="menuitem" onMouseDown={(event) => event.preventDefault()} onClick={() => { const block = blockById.get(insertMenu.blockId); if (block) openDrawing(block); }}>Drawing</button>
        <button type="button" role="menuitem" onMouseDown={(event) => event.preventDefault()} onClick={() => insertMarkdown(insertMenu.blockId, "| Column 1 | Column 2 |\n| --- | --- |\n|  |  |")}>Table</button>
        <button type="button" role="menuitem" onMouseDown={(event) => event.preventDefault()} onClick={() => { setEquation({ blockId: insertMenu.blockId, at: 0, docLength: 0 }); setInsertMenu(null); }}>Equation</button>
      </div>}
    </div>}
    {mediaFormFor && <div className="live-document-media-form"><MediaInsertForm onInsert={(markdown) => { const id = mediaFormFor; setMediaFormFor(null); insertMarkdown(id, markdown); }} onClose={() => setMediaFormFor(null)} /></div>}
    {mediaError && <p className="rich-document-media-error" role="alert">{mediaError}</p>}
    {drawingError && !drawing && <p role="alert">{drawingError}</p>}
    {containerKeys.map(renderWidget)}
    {drawing && <Suspense fallback={<p role="status">Opening drawing editor…</p>}><DrawingDialog markdown={drawing.markdown} error={drawingError ?? ""} onSave={saveDrawing} onClose={() => setDrawing(null)} /></Suspense>}
    {diagram && <Suspense fallback={<p role="status">Opening diagram editor…</p>}><MermaidDiagramDialog source={findMermaidFences(diagram.original)[diagram.index]?.source ?? ""} error={diagramError ?? ""} onSave={saveDiagram} onClose={() => setDiagram(null)} onAsk={props.onAskDiagram} /></Suspense>}
    {equation && <MathEquationDialog latex="" display={false} editing={false} error={null} onSave={saveEquation} onClose={() => setEquation(null)} />}
    <span className="rich-document-announcement" role="status" aria-live="polite">{announcement}</span>
  </div>;
}

/** Saved passages as text positions, from each block's Markdown offsets. */
function anchorRanges(layout: LiveBlock[], blocks: DocumentBlock[], decorations: RichDocumentEditorProps["decorations"]): AnchorRange[] {
  if (!decorations) return [];
  const ranges: AnchorRange[] = [];
  layout.forEach((block, index) => {
    const length = blocks[index]?.content.length ?? block.to - block.from;
    for (const range of decorations[block.id] ?? []) {
      if (!(range.to > range.from && range.from >= 0 && range.to <= length)) continue;
      ranges.push({ from: block.from + range.from, to: block.from + range.to, branchIds: range.branchIds ?? [], noteIds: range.noteIds ?? [], ...(range.claim ? { claim: range.claim } : {}) });
    }
  });
  return ranges;
}
