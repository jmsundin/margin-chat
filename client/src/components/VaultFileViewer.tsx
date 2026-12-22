import NotebookView from "./NotebookView";
import { createPortal } from "react-dom";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from "pdfjs-dist";
import type { Conversation, MessageAnchorLink, SelectionDraft, VaultFileReference } from "../types";
import { useVaultMedia } from "../lib/vaultMedia";
import { beginFileOpen, fileOpenWasInterrupted, FILE_OPEN_SETTLE_MS } from "../lib/fileOpenGuard";
import { useFrameEdgeSwipes } from "../lib/frameEdgeSwipe";
import { markZoomScroll } from "../lib/usePhoneHeaderTuck";
import { htmlPageTheme, useAppTheme, useHtmlPageLayout, useHtmlPagePrefs, useSmallScreen } from "../lib/htmlPagePrefs";
import HtmlPageMenu, { type HtmlPlayActions } from "./HtmlPageMenu";
import { htmlAssetContentType, htmlAssetPath, htmlPageHasAssets, inlineHtmlAssets } from "../lib/htmlAssets";
import { loadPdfjs, openPdf, readPdfPages, shareOpenPdf } from "../lib/pdfDocuments";
import { readPdfOutline, type PdfOutlineEntry } from "../lib/pdfOutline";
import { publishPdfNavigation, takePendingPdfPage } from "../lib/pdfNavigation";
import type { PdfRoadmapSource } from "../lib/pdfRoadmap";
import { decodePdfFoundContents, encodePdfFoundContents, loadLocalPdfFoundContents, pdfFoundContentsPath, pickPdfFoundContents, saveLocalPdfFoundContents } from "../lib/pdfFoundContents";
import { findPrintedContents, locatePrintedContents, parsePrintedContents, printedContentsPrompt, PRINTED_CONTENTS_SEARCH_PAGES } from "../lib/pdfPrintedContents";
import PdfSidebar, { type PdfNoteRow, type PdfSidebarTab } from "./PdfSidebar";
import { HTML_FRAME_SANDBOX, HTML_SOURCE_ID, htmlFrameDocument, htmlLayoutMessage, htmlThemeMessage, readHtmlFrameMessage, type HtmlAnchor, type HtmlRect, type HtmlScreen } from "../lib/htmlDocuments";
import { registerHtmlScreen } from "../lib/htmlScreens";
import { getPlayContent, hasPlayContent, subscribePlayContent } from "../lib/playContent";
import { decodeHtmlPageData, encodeHtmlPageData, htmlPageDataPath, loadHtmlStorage, newerHtmlPageData, saveHtmlStorage, sameHtmlPageData, type HtmlPageData } from "../lib/htmlPageData";
import {
  imageAreaFromSourceId, imageAreaQuote, imageAreaSourceId, isTextVaultFile, pdfPageFromSourceId, pdfPageSourceId, pdfPageSpotFromSourceId, pdfPageText, vaultFileContentType, vaultFileTitle,
  type ImageArea,
} from "../lib/vaultFileDocuments";
import "./VaultFileViewer.css";
import { askConfirm } from "./ConfirmDialog";

export interface VaultFileViewerProps {
  conversation: Conversation;
  file: VaultFileReference;
  /** Branches, margin notes and links anchored in this document. */
  anchors: MessageAnchorLink[];
  onSelection: (selection: SelectionDraft) => void;
  onClearSelection?: () => void;
  onOpenBranch: (id: string) => void;
  /** The document header's slot for the page count and zoom controls; they sit above the file until it exists. */
  toolbarTarget?: HTMLElement | null;
  /** How an HTML page is laid out, when the panel around it decides; otherwise the page's own remembered choice. */
  htmlLayout?: "fill" | "inline";
  /** An HTML page's controls, which the panel around it places: in its header, or in the bar over a full screen page. */
  htmlControls?: {
    target: HTMLElement | null;
    place: "header" | "bar";
    play?: HtmlPlayActions;
    view?: "page" | "notes";
    onView?: (view: "page" | "notes") => void;
    full: boolean;
    onFull: (full: boolean) => void;
  };
  /** Escape pressed inside an HTML page, which the page didn't use itself. */
  onHtmlEscape?: () => void;
  /** A PDF's Contents tab offers a roadmap made from its contents; `exists` when one was made already. */
  /**
   * Show only these pages of a PDF, as a roadmap step does for the pages it covers: from `first`
   * to the page printed as `lastLabel` (or numbered so, when the PDF has no labels of its own).
   */
  pages?: { first: number; lastLabel?: string; onShown?: (span: { first: number; last: number }) => void };
  pdfRoadmap?: {
    exists: boolean;
    onMake: (source: PdfRoadmapSource) => void;
    /** Asks AI to write out a printed table of contents the app couldn't read line by line; null when AI can't be asked. */
    onReadContents?: (prompt: string) => Promise<string | null>;
  };
}

/** The PDF pages a span covers: up to the page labelled (or numbered) as its last, at most 40 pages. */
export function pdfPageSpan(pages: { first: number; lastLabel?: string }, labels: string[] | null, pageCount: number) {
  const first = Math.min(Math.max(1, pages.first), pageCount);
  let last = first;
  const wanted = pages.lastLabel?.trim().toLowerCase();
  if (wanted) {
    const labelled = labels ? labels.findIndex((label, index) => index + 1 >= first && label.toLowerCase() === wanted) : -1;
    if (labelled >= 0) last = labelled + 1;
    else if (/^\d+$/u.test(wanted) && Number(wanted) >= first) last = Number(wanted);
  }
  return { first, last: Math.min(last, first + 39, pageCount) };
}

const flatCount = (entries: PdfOutlineEntry[]): number => entries.reduce((sum, entry) => sum + 1 + flatCount(entry.items), 0);

type Loaded = { status: "loading" } | { status: "missing" } | { status: "interrupted" } | { status: "error"; message: string } | { status: "ready"; blob: Blob };

/** The vault finished a sync: an open file may have a newer copy now. */
export const VAULT_SYNCED_EVENT = "margin-vault-synced";

async function sameBlob(a: Blob, b: Blob) {
  if (a.size !== b.size) return false;
  const [x, y] = await Promise.all([a.arrayBuffer(), b.arrayBuffer()]);
  const left = new Uint8Array(x), right = new Uint8Array(y);
  return left.every((byte, index) => byte === right[index]);
}

/**
 * The file as this device holds it. A copy changed elsewhere (another device, or an AI app editing a
 * page) arrives with a sync: a PDF or picture shows it at once, and a page that is running offers it
 * as `newer` instead, so a game in play isn't restarted under the player.
 */
function useVaultFile(path: string, holdNewer: boolean): { file: Loaded; newer: Blob | null; loadNewer: () => void; openAnyway: () => void } {
  const media = useVaultMedia();
  const [state, setState] = useState<Loaded>({ status: "loading" });
  const [newer, setNewer] = useState<Blob | null>(null);
  const [attempt, setAttempt] = useState(0);
  const shown = useRef<{ blob: Blob; version?: unknown } | null>(null);
  const newerVersion = useRef<unknown>(undefined);
  useEffect(() => {
    shown.current = null; setNewer(null);
    if (!media) { setState({ status: "missing" }); return; }
    // The page closed without warning while this file was opening: it waits to be asked for, so the app stays usable.
    if (!attempt && fileOpenWasInterrupted(path)) { setState({ status: "interrupted" }); return; }
    let cancelled = false;
    let settle: number | undefined;
    const opened = beginFileOpen(path);
    setState({ status: "loading" });
    media.read(path).then((file) => {
      if (cancelled) return;
      shown.current = file ? { blob: file.blob, version: file.version } : null;
      setState(file ? { status: "ready", blob: file.blob } : { status: "missing" });
      // Showing a large file takes more memory than reading it, so it counts as open once it has stayed open.
      if (file) settle = window.setTimeout(opened, FILE_OPEN_SETTLE_MS);
      else opened();
    }, (error: unknown) => {
      opened();
      if (!cancelled) setState({ status: "error", message: error instanceof Error ? error.message : "This file could not be opened." });
    });
    const check = () => {
      if (document.visibilityState === "hidden" || !shown.current) return;
      void (async () => {
        const current = shown.current;
        // Nearly always nothing changed, and saying so must not read a large file into memory again.
        if (current?.version && await media.unchanged?.(path, current.version).catch(() => false)) { if (!cancelled) setNewer(null); return; }
        const file = await media.read(path);
        if (cancelled || !file) return;
        if (shown.current && await sameBlob(shown.current.blob, file.blob)) {
          if (!cancelled) { shown.current = { blob: shown.current.blob, version: file.version }; setNewer(null); }
          return;
        }
        if (cancelled) return;
        if (holdNewer && shown.current) { newerVersion.current = file.version; setNewer(file.blob); }
        else { shown.current = { blob: file.blob, version: file.version }; setState({ status: "ready", blob: file.blob }); }
      })().catch(() => undefined);
    };
    window.addEventListener(VAULT_SYNCED_EVENT, check);
    document.addEventListener("visibilitychange", check);
    return () => {
      cancelled = true; window.clearTimeout(settle); opened();
      window.removeEventListener(VAULT_SYNCED_EVENT, check); document.removeEventListener("visibilitychange", check);
    };
  }, [media, path, holdNewer, attempt]);
  const loadNewer = () => {
    if (!newer) return;
    shown.current = { blob: newer, version: newerVersion.current };
    setState({ status: "ready", blob: newer });
    setNewer(null);
  };
  return { file: state, newer, loadNewer, openAnyway: () => setAttempt((count) => count + 1) };
}

/** Shows a PDF, image, HTML page or any other file from the vault, with passages and areas people can select, note and ask about. */
/** Jupyter notebooks open as cells that run, not as their JSON. */
const NOTEBOOK = /\.ipynb$/iu;

export default function VaultFileViewer(props: VaultFileViewerProps) {
  const { file, newer, loadNewer, openAnyway } = useVaultFile(props.file.path, props.file.kind === "html");
  const name = vaultFileTitle(props.file.path);
  if (file.status === "interrupted") return <div className="vault-file-status" role="status">
    <p>Margin Chat closed while it was opening “{name}” last time, so it hasn’t been opened again. It may be too large for this device.</p>
    <button type="button" className="thread-dialog-button" onClick={openAnyway}>Open it anyway</button>
  </div>;
  if (file.status === "loading") return <div className="vault-file-status" role="status">Opening {name}…</div>;
  if (file.status === "missing") return <div className="vault-file-status">“{name}” isn’t in your vault on this device. If you moved or renamed it, open it from its new place.</div>;
  if (file.status === "error") return <div className="vault-file-status" role="alert">{file.message}</div>;
  return props.file.kind === "pdf"
    ? <PdfView {...props} blob={file.blob} />
    : props.file.kind === "html" ? <HtmlView {...props} blob={file.blob} onLoadNewer={newer ? loadNewer : undefined} />
    : props.file.kind === "file" && NOTEBOOK.test(props.file.path) ? <NotebookView path={props.file.path} blob={file.blob} conversationId={props.conversation.id}
      onSelection={props.onSelection} onClearSelection={props.onClearSelection} />
    : props.file.kind === "file" ? <PlainFileView path={props.file.path} blob={file.blob} />
    : <ImageView {...props} blob={file.blob} />;
}

/** The most of a text file shown at once; the whole file is still there to save. */
const MAX_TEXT_PREVIEW_BYTES = 2 * 1024 * 1024;

function fileSizeLabel(bytes: number) {
  if (bytes < 1024) return `${bytes} bytes`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1; }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

/** Any other file: text shown as text, sound and video played, and every file can be saved as it is. */
function PlainFileView(props: { path: string; blob: Blob }) {
  const name = vaultFileTitle(props.path);
  const type = props.blob.type || vaultFileContentType(props.path);
  const media = /^audio\//u.test(type) ? "audio" : /^video\//u.test(type) ? "video" : null;
  const textual = !media && isTextVaultFile(props.path, type);
  const [url, setUrl] = useState<string | null>(null);
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    const next = URL.createObjectURL(props.blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [props.blob]);
  useEffect(() => {
    setText(null);
    if (!textual) return;
    let cancelled = false;
    void props.blob.slice(0, MAX_TEXT_PREVIEW_BYTES).text().then((value) => { if (!cancelled) setText(value); }, () => undefined);
    return () => { cancelled = true; };
  }, [props.blob, textual]);
  return <div className="vault-file-viewer vault-plain-file">
    <div className="vault-plain-file-bar">
      <span className="vault-plain-file-meta">{fileSizeLabel(props.blob.size)}</span>
      <span className="vault-file-toolbar-spacer" />
      {url ? <a className="vault-plain-file-save" href={url} download={name}>Save a copy</a> : null}
    </div>
    {media === "audio" && url ? <audio className="vault-plain-file-media" src={url} controls preload="metadata" /> : null}
    {media === "video" && url ? <video className="vault-plain-file-media" src={url} controls preload="metadata" /> : null}
    {textual ? text === null ? <div className="vault-file-status" role="status">Opening {name}…</div>
      : <pre className="vault-plain-file-text" tabIndex={0}>{text}{props.blob.size > MAX_TEXT_PREVIEW_BYTES ? "\n…" : ""}</pre> : null}
    {!media && !textual ? <p className="vault-file-status">Margin Chat can’t show “{name}” here. It’s kept in your vault as it is; save a copy to open it in another app.</p> : null}
  </div>;
}

const MIN_SCALE = 0.25;
const MAX_CANVAS_PIXELS = 16_000_000;
const MAX_SCALE = 5;

function clampScale(scale: number) {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.round(scale * 100) / 100));
}

function ZoomBar(props: { label: string; scale: number | null; fit: boolean; onScale: (scale: number) => void; onFit?: () => void; target?: HTMLElement | null; children?: React.ReactNode; className?: string }) {
  const percent = props.scale ? `${Math.round(props.scale * 100)}%` : "…";
  const bar = <div className={`vault-file-toolbar${props.target ? " is-in-header" : ""}${props.className ? ` ${props.className}` : ""}`} role="toolbar" aria-label={`${props.label} view`}>
    {props.children}
    <span className="vault-file-toolbar-spacer" />
    <button type="button" aria-label="Zoom out" title="Zoom out" disabled={!props.scale || props.scale <= MIN_SCALE}
      onClick={() => props.scale && props.onScale(clampScale(props.scale / 1.2))}>−</button>
    <span className="vault-file-zoom" aria-live="polite">{percent}</span>
    <button type="button" aria-label="Zoom in" title="Zoom in" disabled={!props.scale || props.scale >= MAX_SCALE}
      onClick={() => props.scale && props.onScale(clampScale(props.scale * 1.2))}>+</button>
    {props.onFit ? <button type="button" aria-pressed={props.fit} title="Fit to width" onClick={props.onFit}>Fit width</button> : null}
  </div>;
  return props.target ? createPortal(bar, props.target) : bar;
}

/* ---------- PDF ---------- */

interface PageSize { width: number; height: number }

const SIDEBAR_STORAGE_KEY = "margin.pdfSidebar";

/** Whether the pages panel was open and which tab it showed, remembered across PDFs. */
function savedSidebar(): { open: boolean; tab: PdfSidebarTab } {
  try {
    const saved = JSON.parse(localStorage.getItem(SIDEBAR_STORAGE_KEY) ?? "null") as { open?: unknown; tab?: unknown } | null;
    return { open: saved?.open === true, tab: saved?.tab === "contents" || saved?.tab === "notes" ? saved.tab : "thumbnails" };
  } catch {
    return { open: false, tab: "thumbnails" };
  }
}

/** The panel lies over the pages instead of beside them below this width. */
const SIDEBAR_BESIDE_MIN_WIDTH = 560;

function PdfView(props: VaultFileViewerProps & { blob: Blob }) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sizes, setSizes] = useState<PageSize[]>([]);
  const [fit, setFit] = useState(true);
  const [scale, setScale] = useState<number | null>(null);
  const [width, setWidth] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [sidebar, setSidebar] = useState(savedSidebar);
  const [outline, setOutline] = useState<PdfOutlineEntry[] | null>(null);
  const [labels, setLabels] = useState<string[] | null>(null);
  /** The contents came from the table of contents printed in the book, not the PDF's bookmarks. */
  const [printedContents, setPrintedContents] = useState<"none" | "busy" | "found" | "missing">("none");
  const media = useVaultMedia();
  const mediaRef = useRef(media);
  mediaRef.current = media;
  const [viewerWidth, setViewerWidth] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(0);
  const viewerRef = useRef<HTMLElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  /** The floating page controls: shown at the top, hidden while reading down, back on any scroll up. */
  const [controlsShown, setControlsShown] = useState(true);
  /** The next scroll is a zoom keeping its spot, not the reader moving, so the controls stay as they are. */
  const zoomJump = useRef(false);
  const overlay = viewerWidth > 0 && viewerWidth < SIDEBAR_BESIDE_MIN_WIDTH;

  function changeSidebar(next: { open: boolean; tab: PdfSidebarTab }) {
    setSidebar(next);
    try { localStorage.setItem(SIDEBAR_STORAGE_KEY, JSON.stringify(next)); } catch { /* storage may be blocked */ }
  }

  useEffect(() => {
    let cancelled = false;
    let close: (() => void) | null = null;
    let unshare: (() => void) | null = null;
    setPdf(null); setSizes([]); setError(null); setOutline(null); setLabels(null); setCurrentPage(1); setPrintedContents("none");
    openPdf(props.blob).then(async (opened) => {
      close = opened.close;
      if (cancelled) { opened.close(); return; }
      const document = opened.pdf;
      const first = await document.getPage(1);
      const viewport = first.getViewport({ scale: 1 });
      if (cancelled) return;
      // Every page starts at the first page's size; the rest are measured as the reader scrolls.
      setSizes(Array.from({ length: document.numPages }, () => ({ width: viewport.width, height: viewport.height })));
      // Ask AI and Find contents read the book's text from this copy, not from a second one.
      unshare = shareOpenPdf(props.file.path, document);
      setPdf(document);
    }).catch((reason: unknown) => {
      if (!cancelled) setError(reason instanceof Error && reason.name === "PasswordException"
        ? "This PDF is protected by a password, so it can’t be shown here."
        : "This PDF couldn’t be read. It may be damaged.");
    });
    return () => { cancelled = true; unshare?.(); close?.(); };
  }, [props.blob, props.file.path]);

  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const measure = () => setWidth(frame.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [pdf]);

  // The panel's size follows the document's own scrolling area, so it stays in view beside the pages.
  useLayoutEffect(() => {
    const viewer = viewerRef.current;
    const scroller = viewer?.closest<HTMLElement>(".document-body");
    if (!viewer) return;
    const measure = () => { setViewerWidth(viewer.clientWidth); setViewportHeight(scroller?.clientHeight ?? window.innerHeight); };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(viewer);
    if (scroller) observer.observe(scroller);
    return () => observer.disconnect();
  }, [pdf]);

  // The contents and page labels are read once the PDF opens; the left panel's Outline shows them too.
  useEffect(() => {
    if (!pdf || outline) return;
    let cancelled = false;
    const useFound = async (entries: PdfOutlineEntry[]) => {
      if (cancelled) return;
      if (entries.length) { setOutline(entries); return; }
      // No bookmarks of its own: contents found in its printed table of contents before, on this
      // device or another, stand in for them. The vault's copy is what other devices found.
      const path = props.file.path, size = props.blob.size;
      const local = loadLocalPdfFoundContents(path, size);
      const vault = await Promise.resolve(mediaRef.current?.readText?.(pdfFoundContentsPath(path))).then(decodePdfFoundContents, () => null);
      if (cancelled) return;
      const found = pickPdfFoundContents(size, local, vault);
      if (found && found !== local) saveLocalPdfFoundContents(path, found);
      // Contents found here before they synced go up now, so other devices get them too.
      if (found && found === local && (!vault || vault.size !== size || vault.savedAt < local.savedAt || !local.savedAt)) {
        const value = { ...local, savedAt: local.savedAt || Date.now() };
        saveLocalPdfFoundContents(path, value);
        void mediaRef.current?.writeText?.(pdfFoundContentsPath(path), encodePdfFoundContents(value)).catch(() => undefined);
      }
      setOutline(found?.entries ?? entries);
      if (found) setPrintedContents("found");
    };
    readPdfOutline(pdf).then(useFound, () => useFound([])).catch(() => undefined);
    pdf.getPageLabels().then((found) => {
      // Labels that only repeat the page numbers add nothing.
      if (!cancelled && found?.some((label, index) => label !== String(index + 1))) setLabels(found);
    }, () => undefined);
    return () => { cancelled = true; };
  }, [pdf, outline]);

  /** Scrolls the document to a page, and to a height on it when a bookmark gives one. */
  function jumpTo(page: number, top?: number | null, { fromPanel = true } = {}) {
    const frame = frameRef.current;
    const scroller = frame?.closest<HTMLElement>(".document-body");
    if (!frame || !scroller || !pdf || !shownScale) return;
    const scale = shownScale;
    let offset = 0;
    const align = () => {
      const element = frame.querySelector<HTMLElement>(`[data-pdf-page="${page}"]`);
      if (!element) return 0;
      const target = scroller.scrollTop + element.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 8 + offset;
      const moved = Math.abs(scroller.scrollTop - target);
      scroller.scrollTop = target;
      return moved;
    };
    align();
    setCurrentPage(page);
    if (overlay && fromPanel && sidebar.open) changeSidebar({ ...sidebar, open: false });
    // Pages measured as they come into view can shift the target a little; follow it for a moment.
    let frames = 0;
    let stopped = false;
    const stop = () => { stopped = true; };
    const events = ["wheel", "touchstart", "keydown", "pointerdown"] as const;
    for (const name of events) scroller.addEventListener(name, stop, { once: true, passive: true });
    const follow = () => {
      frames += 1;
      if (!stopped && (align() > 1 || frames < 20) && frames < 60) { requestAnimationFrame(follow); return; }
      for (const name of events) scroller.removeEventListener(name, stop);
    };
    requestAnimationFrame(follow);
    if (top !== null && top !== undefined) {
      pdf.getPage(page).then((proxy) => {
        const [, y] = proxy.getViewport({ scale }).convertToViewportPoint(0, top) as number[];
        offset = Math.max(0, y - 12);
        if (!stopped) align();
      }, () => undefined);
    }
  }

  const jumpRef = useRef(jumpTo);
  jumpRef.current = jumpTo;
  const conversationId = props.conversation.id;
  useEffect(() => {
    if (!pdf) return;
    // A few pages shown inside another document leave the PDF's own navigation alone.
    if (props.pages) return;
    return publishPdfNavigation(conversationId, { outline, labels, currentPage, pageCount: pdf.numPages, jump: (page, top) => jumpRef.current(page, top, { fromPanel: false }),
      spot: () => readingSpotRef.current() ?? { page: currentPage, down: 0 } });
  }, [conversationId, pdf, outline, labels, currentPage]);

  const fitScale = width && sizes[0] ? clampScale((width - 2) / sizes[0].width) : null;
  const shownScale = fit ? fitScale : scale;

  // A link to a page of this PDF (`Book.pdf#page=12`) opened it: go there once the pages are laid out.
  const pagesReady = Boolean(pdf && shownScale);
  useEffect(() => {
    if (!pagesReady) return;
    if (props.pages) return;
    const page = takePendingPdfPage(conversationId);
    if (page === null) return;
    const frame = requestAnimationFrame(() => jumpRef.current(Math.min(page, pdf!.numPages), null, { fromPanel: false }));
    return () => cancelAnimationFrame(frame);
  }, [pagesReady, conversationId, pdf]);

  const [roadmapBusy, setRoadmapBusy] = useState(false);
  const pdfRoadmap = props.pdfRoadmap;

  /**
   * Contents for a PDF without bookmarks, from the table of contents printed in it: read line by
   * line when its text allows, else written out by AI, then each entry put on the page where its
   * heading really is. They show in the Contents tab and are kept with the vault, for every device.
   */
  async function findContents(pages: string[]): Promise<PdfOutlineEntry[] | null> {
    if (!pdf) return null;
    let found = findPrintedContents(pages);
    let outlineFound = found ? locatePrintedContents(found.entries, pages, { labels, contentsPages: found.pages }) : null;
    if ((!outlineFound || flatCount(outlineFound) < 3) && pdfRoadmap?.onReadContents) {
      const first = pages.slice(0, PRINTED_CONTENTS_SEARCH_PAGES).map((text, index) => ({ page: index + 1, text }));
      const written = await pdfRoadmap.onReadContents(printedContentsPrompt(props.file.path.split("/").pop() ?? "PDF", first)).catch(() => null);
      const entries = written && !/^\s*NONE\s*$/u.test(written) ? parsePrintedContents(written.replace(/^```\w*\n?|```\s*$/gu, "")) : [];
      found = entries.length >= 3 ? { entries, pages: [] } : null;
      outlineFound = found ? locatePrintedContents(found.entries, pages, { labels }) : null;
    }
    if (!outlineFound?.length) { setPrintedContents("missing"); return null; }
    setOutline(outlineFound);
    setPrintedContents("found");
    // Kept with the vault so every device shows these contents without finding them again.
    const value = { size: props.blob.size, savedAt: Date.now(), entries: outlineFound };
    saveLocalPdfFoundContents(props.file.path, value);
    void mediaRef.current?.writeText?.(pdfFoundContentsPath(props.file.path), encodePdfFoundContents(value)).catch(() => undefined);
    return outlineFound;
  }

  async function findContentsNow() {
    if (!pdf || roadmapBusy) return;
    setRoadmapBusy(true);
    setPrintedContents("busy");
    try {
      const pages = await readPdfPages(props.file.path, props.blob).catch(() => [] as string[]);
      await findContents(pages);
    } finally {
      setRoadmapBusy(false);
    }
  }

  async function makeRoadmap() {
    if (!pdf || !outline || !pdfRoadmap || roadmapBusy) return;
    if (pdfRoadmap.exists || outline.length) { pdfRoadmap.onMake({ outline, labels, pageCount: pdf.numPages, firstPages: null }); return; }
    // No contents of its own: its printed table of contents is found and linked to pages first;
    // when that fails the first pages go to AI to draft the roadmap without page links.
    setRoadmapBusy(true);
    setPrintedContents("busy");
    try {
      const pages = await readPdfPages(props.file.path, props.blob).catch(() => [] as string[]);
      const found = await findContents(pages);
      pdfRoadmap.onMake(found ? { outline: found, labels, pageCount: pdf.numPages, firstPages: null }
        : { outline: [], labels, pageCount: pdf.numPages, firstPages: pages.slice(0, 16) });
    } finally {
      setRoadmapBusy(false);
    }
  }

  // Two fingers (or a trackpad pinch) zoom the pages, not the app. The pages stretch under the
  // fingers while they move, then draw again at the new size with the same spot of the page still
  // under them.
  const shownScaleRef = useRef(shownScale);
  shownScaleRef.current = shownScale;
  /** The place last read, kept from the last scroll, so it can be put back when the pages change size. */
  const heldSpot = useRef<{ page: number; down: number } | null>(null);
  const pinchAnchor = useRef<{ page: number; x: number; y: number; clientX: number; clientY: number } | null>(null);
  /**
   * Remembers the page point now at (`x`, `y`), as a share of its page, so that once the pages are
   * drawn at a new size it is scrolled to (`clientX`, `clientY`).
   */
  function holdPagePoint(x: number, y: number, clientX = x, clientY = y) {
    const frame = frameRef.current;
    if (!frame) return;
    let nearest: { element: HTMLElement; rect: DOMRect; gap: number } | null = null;
    for (const element of frame.querySelectorAll<HTMLElement>("[data-pdf-page]")) {
      const rect = element.getBoundingClientRect();
      const gap = y < rect.top ? rect.top - y : y > rect.bottom ? y - rect.bottom : 0;
      if (!nearest || gap < nearest.gap) nearest = { element, rect, gap };
      if (gap === 0) break;
    }
    if (!nearest) return;
    const { element, rect } = nearest;
    const share = (value: number) => Math.min(1, Math.max(0, value));
    pinchAnchor.current = { page: Number(element.dataset.pdfPage), x: share((x - rect.left) / rect.width), y: share((y - rect.top) / rect.height), clientX, clientY };
  }
  /** The middle of the part of the pages that shows on screen. */
  function shownMiddle() {
    const frame = frameRef.current;
    if (!frame) return null;
    const box = frame.getBoundingClientRect();
    const view = frame.closest<HTMLElement>(".document-body")?.getBoundingClientRect();
    const top = Math.max(box.top, view?.top ?? 0, 0);
    const bottom = Math.min(box.bottom, view?.bottom ?? window.innerHeight, window.innerHeight);
    const left = Math.max(box.left, 0);
    const right = Math.min(box.right, window.innerWidth);
    return { x: (left + right) / 2, y: (top + bottom) / 2 };
  }
  /** Zoom from the toolbar (+, −, a typed size, Fit), keeping the middle of the screen where it is. */
  function zoomFromToolbar(next: { fit: true } | { scale: number }) {
    const middle = shownMiddle();
    const target = "fit" in next ? fitScale : next.scale;
    if (middle && target && target !== shownScale) holdPagePoint(middle.x, middle.y);
    if ("fit" in next) setFit(true);
    else { setFit(false); setScale(next.scale); }
  }
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame || !pdf) return;
    // `left`/`top` is where the frame sat when the pinch began and `startX`/`startY` the point the
    // fingers began on. Both are read once, before the frame is stretched: a stretched frame's own
    // box no longer says where its untouched pages are.
    type Pinch = { base: number; ratio: number; left: number; top: number; startX: number; startY: number; clientX: number; clientY: number };
    let pinch: (Pinch & { distance: number }) | null = null;
    let wheel: Pinch | null = null;
    let wheelTimer = 0;
    const spread = (touches: TouchList) => Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
    const middle = (touches: TouchList) => ({ clientX: (touches[0].clientX + touches[1].clientX) / 2, clientY: (touches[0].clientY + touches[1].clientY) / 2 });
    const begin = (base: number, clientX: number, clientY: number): Pinch => {
      const rect = frame.getBoundingClientRect();
      return { base, ratio: 1, left: rect.left, top: rect.top, startX: clientX, startY: clientY, clientX, clientY };
    };
    // Stretch the frame so the page point first under the fingers stays under them as they move.
    const preview = (gesture: Pinch) => {
      const x = gesture.clientX - gesture.left - (gesture.startX - gesture.left) * gesture.ratio;
      const y = gesture.clientY - gesture.top - (gesture.startY - gesture.top) * gesture.ratio;
      frame.style.transformOrigin = "0 0";
      frame.style.transform = `translate(${x}px, ${y}px) scale(${gesture.ratio})`;
    };
    const commit = (gesture: Pinch) => {
      frame.style.transform = "";
      frame.style.transformOrigin = "";
      const { base, ratio, startX, startY, clientX, clientY } = gesture;
      if (Math.abs(ratio - 1) < 0.02) return;
      // The page point first under the fingers goes back under where they ended.
      holdPagePoint(startX, startY, clientX, clientY);
      setFit(false);
      setScale(clampScale(base * ratio));
    };
    const start = (event: TouchEvent) => {
      const base = shownScaleRef.current;
      if (event.touches.length !== 2 || !base) { if (pinch) finish(); return; }
      const distance = spread(event.touches);
      if (distance < 10) return;
      const { clientX, clientY } = middle(event.touches);
      pinch = { ...begin(base, clientX, clientY), distance };
      window.getSelection()?.removeAllRanges();
    };
    const move = (event: TouchEvent) => {
      if (!pinch || event.touches.length !== 2) return;
      event.preventDefault();
      const ratio = clampScale(pinch.base * spread(event.touches) / pinch.distance) / pinch.base;
      Object.assign(pinch, { ratio }, middle(event.touches));
      preview(pinch);
    };
    const finish = () => {
      if (!pinch) return;
      const gesture = pinch;
      pinch = null;
      commit(gesture);
    };
    const end = (event: TouchEvent) => { if (pinch && event.touches.length < 2) finish(); };
    // A trackpad pinch arrives as wheel events with Ctrl held (Ctrl + mouse wheel too): zoom around
    // the pointer, drawing the pages again once the pinch pauses.
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey || pinch) return;
      const base = shownScaleRef.current;
      if (!base) return;
      event.preventDefault();
      wheel ??= begin(base, event.clientX, event.clientY);
      const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
      const ratio = clampScale(wheel.base * wheel.ratio * Math.exp(-delta / 100)) / wheel.base;
      Object.assign(wheel, { ratio, clientX: event.clientX, clientY: event.clientY });
      preview(wheel);
      window.clearTimeout(wheelTimer);
      wheelTimer = window.setTimeout(() => {
        const gesture = wheel;
        wheel = null;
        if (gesture) commit(gesture);
      }, 180);
    };
    frame.addEventListener("touchstart", start, { passive: true });
    frame.addEventListener("touchmove", move, { passive: false });
    frame.addEventListener("touchend", end, { passive: true });
    frame.addEventListener("touchcancel", end, { passive: true });
    frame.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      window.clearTimeout(wheelTimer);
      frame.style.transform = "";
      frame.style.transformOrigin = "";
      frame.removeEventListener("touchstart", start);
      frame.removeEventListener("touchmove", move);
      frame.removeEventListener("touchend", end);
      frame.removeEventListener("touchcancel", end);
      frame.removeEventListener("wheel", onWheel);
    };
  }, [pdf]);
  useLayoutEffect(() => {
    const anchor = pinchAnchor.current;
    const frame = frameRef.current;
    pinchAnchor.current = null;
    const element = anchor && frame?.querySelector<HTMLElement>(`[data-pdf-page="${anchor.page}"]`);
    const scroller = frame?.closest<HTMLElement>(".document-body");
    if (!anchor) {
      // The pages changed size on their own (the margin or the contents opened, the window was resized):
      // the place being read stays where it was, rather than sliding pages away under the reader.
      const held = heldSpot.current;
      const page = held && frame?.querySelector<HTMLElement>(`[data-pdf-page="${held.page}"]`);
      const line = readingLine();
      if (!held || !page || !scroller || line === null) return;
      const rect = page.getBoundingClientRect();
      const shift = rect.top + held.down * rect.height - line;
      if (Math.abs(shift) < 2) return;
      markZoomScroll(scroller);
      zoomJump.current = true;
      scroller.scrollTop += shift;
      return;
    }
    if (!frame || !element || !scroller) return;
    // The jump is the zoom's, not the reader scrolling down, so the phone header and the page controls stay put.
    markZoomScroll(scroller);
    zoomJump.current = true;
    const rect = element.getBoundingClientRect();
    scroller.scrollTop += rect.top + anchor.y * rect.height - anchor.clientY;
    frame.scrollLeft += rect.left + anchor.x * rect.width - anchor.clientX;
  }, [shownScale]);

  /** The page that crosses a third of the way down the visible part of the document, and how far down it that line is. */
  function readingLine() {
    const frame = frameRef.current;
    if (!frame) return null;
    const scroller = frame.closest<HTMLElement>(".document-body");
    const view = scroller?.getBoundingClientRect() ?? { top: 0, height: window.innerHeight };
    return Math.max(view.top, frame.getBoundingClientRect().top) + Math.min(view.height, window.innerHeight) / 3;
  }
  function readingSpot(): { page: number; down: number } | null {
    const frame = frameRef.current;
    const middle = readingLine();
    if (!frame || middle === null) return null;
    // Pages are stacked in order, so the last one starting above the line is found by halving, not by measuring every page.
    const pages = frame.children;
    let low = 0, high = pages.length - 1, found: Element | null = null;
    while (low <= high) {
      const mid = (low + high) >> 1;
      const element = pages[mid];
      if (!(element instanceof HTMLElement) || element.dataset.pdfPage === undefined) return null;
      if (element.getBoundingClientRect().top <= middle) { found = element; low = mid + 1; } else high = mid - 1;
    }
    if (!(found instanceof HTMLElement)) return pages.length ? { page: 1, down: 0 } : null;
    const rect = found.getBoundingClientRect();
    return { page: Number(found.dataset.pdfPage), down: rect.height ? Math.min(1, Math.max(0, (middle - rect.top) / rect.height)) : 0 };
  }
  const readingSpotRef = useRef(readingSpot);
  readingSpotRef.current = readingSpot;
  useEffect(() => {
    const scroller = frameRef.current?.closest(".document-body");
    if (!scroller) return;
    // Once a frame: a fast scroll sends many events between two paints.
    let frame = 0;
    const listener = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => { frame = 0; const spot = readingSpotRef.current(); if (spot) { heldSpot.current = spot; setCurrentPage(spot.page); } });
    };
    scroller.addEventListener("scroll", listener, { passive: true });
    return () => { cancelAnimationFrame(frame); scroller.removeEventListener("scroll", listener); };
  }, [pdf]);
  useEffect(() => {
    // Like a browser's address bar: reading down puts the page controls away, any scroll up brings them back.
    // They float over the pages, so showing or hiding them never moves the text.
    const scroller = frameRef.current?.closest<HTMLElement>(".document-body");
    if (!scroller) return;
    let last = scroller.scrollTop;
    const onScroll = () => {
      const top = scroller.scrollTop;
      if (zoomJump.current) { zoomJump.current = false; last = top; return; }
      if (top < 40) { last = top; setControlsShown(true); return; }
      if (Math.abs(top - last) < 8) return;
      setControlsShown(top < last);
      last = top;
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", onScroll);
  }, [pdf]);

  // Stable, so a page is redrawn only when something of its own changes, not on every scroll past a page.
  const measured = useCallback((page: number, size: PageSize) => {
    setSizes((current) => current[page - 1] && (current[page - 1].width !== size.width || current[page - 1].height !== size.height)
      ? current.map((item, index) => index === page - 1 ? size : item) : current);
  }, []);

  // A span of pages tells the page around it which ones it shows, once the PDF's labels are known.
  const spanFirst = props.pages?.first;
  const spanLast = props.pages?.lastLabel;
  const onShown = props.pages?.onShown;
  useEffect(() => {
    if (!pdf || spanFirst === undefined) return;
    onShown?.(pdfPageSpan({ first: spanFirst, lastLabel: spanLast }, labels, pdf.numPages));
    // onShown is the page's state setter; a new function each render doesn't change the span.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdf, labels, spanFirst, spanLast]);

  const handlers = useRef(props);
  handlers.current = props;
  const onSelection = useCallback((selection: SelectionDraft) => handlers.current.onSelection(selection), []);
  const onClearSelection = useCallback(() => handlers.current.onClearSelection?.(), []);
  const onOpenBranch = useCallback((id: string) => handlers.current.onOpenBranch(id), []);
  const anchorsByPage = useMemo(() => {
    const byPage = new Map<number, MessageAnchorLink[]>();
    for (const anchor of props.anchors) {
      const page = pdfPageFromSourceId(anchor.anchor.sourceMessageId);
      if (page) byPage.set(page, [...byPage.get(page) ?? [], anchor]);
    }
    return byPage;
  }, [props.anchors]);
  // Every note on the PDF for the panel's Notes tab, one row per note, by page.
  const noteRows = useMemo<PdfNoteRow[]>(() => {
    const rows: PdfNoteRow[] = [];
    const seen = new Set<string>();
    for (const [page, links] of anchorsByPage) for (const link of links) {
      if (link.kind === "document-link" || seen.has(link.branchConversationId)) continue;
      seen.add(link.branchConversationId);
      const quote = link.anchor.quote?.trim();
      rows.push({ id: link.branchConversationId, page, name: pageNoteName(link), quote: quote && !/^Page \d+$/u.test(quote) ? quote : undefined,
        preview: link.preview?.content.trim().slice(0, 1200) || undefined });
    }
    return rows;
  }, [anchorsByPage]);

  if (error) return <div className="vault-file-status" role="alert">{error}</div>;
  const shown = props.pages && pdf ? pdfPageSpan(props.pages, labels, pdf.numPages) : null;
  if (shown) return <section className="vault-file-viewer vault-file-pdf is-page-span" ref={viewerRef} aria-label={`Pages of ${props.file.path}`}>
    <div className="vault-file-frame" ref={frameRef}>
      {shownScale ? sizes.slice(shown.first - 1, shown.last).map((size, index) => <PdfPage key={shown.first + index} pdf={pdf!} number={shown.first + index} size={size} scale={shownScale}
        conversationId={props.conversation.id} anchors={anchorsByPage.get(shown.first + index) ?? NO_ANCHORS} onMeasured={measured}
        onSelection={onSelection} onClearSelection={onClearSelection} onOpenBranch={onOpenBranch} />)
        : <div className="vault-file-status" role="status">Opening {vaultFileTitle(props.file.path)}…</div>}
    </div>
  </section>;
  return <section className={`vault-file-viewer vault-file-pdf${sidebar.open && pdf ? " has-sidebar" : ""}${overlay ? " is-narrow" : ""}`}
    ref={viewerRef} aria-label={`PDF: ${props.file.path}`}
    style={viewportHeight ? { ["--vault-pdf-sidebar-height" as string]: `${viewportHeight}px` } : undefined}>
    {/* The page controls float over the top of the pages: Thumbnails and contents in the top left corner, the
        page and zoom in the top right. Reading down puts them away; scrolling up brings them back. */}
    <div className={`vault-pdf-float${controlsShown ? "" : " is-hidden"}`} inert={!controlsShown}>
      {sidebar.open && pdf ? null : <button type="button" className="vault-pdf-sidebar-toggle vault-pdf-float-button" aria-pressed={sidebar.open} disabled={!pdf}
        aria-label="Show thumbnails and contents" title="Show thumbnails and contents"
        onClick={() => changeSidebar({ ...sidebar, open: true })}>
        <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"><rect x="1.75" y="2.25" width="12.5" height="11.5" rx="1.5" /><path d="M6 2.25v11.5M3.25 5h1.25M3.25 7.5h1.25M3.25 10h1.25" strokeLinecap="round" /></svg>
      </button>}
      {/* On a phone the contents panel covers the pages, so the page and zoom controls step aside rather than sit over its ×. */}
      {sidebar.open && pdf && overlay ? null : <ZoomBar label="PDF" className="vault-pdf-float-zoom" scale={shownScale} fit={fit} onScale={(scale) => { zoomJump.current = true; zoomFromToolbar({ scale }); }}>
        <span className="vault-file-page-count">{pdf ? `${labels?.[currentPage - 1] && labels[currentPage - 1] !== String(currentPage) ? `${labels[currentPage - 1]} (${currentPage})` : currentPage} / ${pdf.numPages}` : "Opening…"}</span>
      </ZoomBar>}
    </div>
    <div className="vault-pdf-layout">
    {sidebar.open && pdf ? <PdfSidebar pdf={pdf} tab={sidebar.tab} onTab={(tab) => changeSidebar({ ...sidebar, tab })} sizes={sizes} labels={labels}
      outline={outline} currentPage={currentPage} onJump={jumpTo} onClose={() => changeSidebar({ ...sidebar, open: false })}
      roadmap={pdfRoadmap ? { exists: pdfRoadmap.exists, busy: roadmapBusy, onClick: () => void makeRoadmap() } : undefined}
      printedContents={printedContents} onFindContents={() => void findContentsNow()}
      notes={noteRows} onOpenNote={(id) => { if (overlay) changeSidebar({ ...sidebar, open: false }); onOpenBranch(id); }} /> : null}
    <div className="vault-file-frame" ref={frameRef}>
      {pdf && shownScale ? sizes.map((size, index) => <PdfPage key={index} pdf={pdf} number={index + 1} size={size} scale={shownScale}
        conversationId={props.conversation.id} anchors={anchorsByPage.get(index + 1) ?? NO_ANCHORS} onMeasured={measured}
        onSelection={onSelection} onClearSelection={onClearSelection} onOpenBranch={onOpenBranch} />)
        : <div className="vault-file-status" role="status">Opening {vaultFileTitle(props.file.path)}…</div>}
    </div>
    </div>
  </section>;
}

interface PdfPageProps {
  pdf: PDFDocumentProxy;
  number: number;
  size: PageSize;
  scale: number;
  conversationId: string;
  anchors: MessageAnchorLink[];
  onMeasured: (page: number, size: PageSize) => void;
  onSelection: (selection: SelectionDraft) => void;
  onClearSelection?: () => void;
  onOpenBranch: (id: string) => void;
}

interface HighlightRect { id: string; left: number; top: number; width: number; height: number; first: boolean }

/** Text nodes and line breaks of a text layer, in reading order, with where each starts in the page text. */
function textLayerPieces(layer: HTMLElement) {
  const pieces: Array<{ node: Node; start: number; length: number }> = [];
  let offset = 0;
  const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === Node.TEXT_NODE) {
      const length = node.textContent?.length ?? 0;
      pieces.push({ node, start: offset, length });
      offset += length;
    } else if ((node as Element).tagName === "BR") {
      pieces.push({ node, start: offset, length: 1 });
      offset += 1;
    }
  }
  return pieces;
}

function pageOffset(layer: HTMLElement, container: Node, offset: number): number | null {
  if (!layer.contains(container)) return null;
  const pieces = textLayerPieces(layer);
  if (container.nodeType === Node.TEXT_NODE) {
    const piece = pieces.find((item) => item.node === container);
    return piece ? piece.start + Math.min(offset, piece.length) : null;
  }
  // A boundary between elements: the first piece at or after that point.
  const boundary = container.childNodes[offset] ?? null;
  if (!boundary) {
    const after = pieces.filter((piece) => container.contains(piece.node)).at(-1);
    return after ? after.start + after.length : pieces.at(-1) ? pieces.at(-1)!.start + pieces.at(-1)!.length : 0;
  }
  const next = pieces.find((piece) => piece.node === boundary || boundary.contains(piece.node)
    || (boundary.compareDocumentPosition(piece.node) & Node.DOCUMENT_POSITION_FOLLOWING));
  return next ? next.start : pieces.at(-1) ? pieces.at(-1)!.start + pieces.at(-1)!.length : 0;
}

const NO_ANCHORS: MessageAnchorLink[] = [];
/** How far past the screen a page stays drawn. Further away, its picture is let go so a long PDF doesn't fill memory. */
const PAGE_KEEP_MARGIN = 2400;

const PdfPage = memo(function PdfPage(props: PdfPageProps) {
  const pageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(props.number <= 2);
  const [text, setText] = useState<string | null>(null);
  const [rendered, setRendered] = useState(0);
  const [highlights, setHighlights] = useState<HighlightRect[]>([]);
  const width = Math.floor(props.size.width * props.scale);
  const height = Math.floor(props.size.height * props.scale);

  useEffect(() => {
    const element = pageRef.current;
    if (!element || typeof IntersectionObserver === "undefined") { setVisible(true); return; }
    // Measured against the document's own scrolling area: against the window, that area clips the page
    // and the head start is lost, so pages were only drawn once already on screen.
    const root = element.closest(".document-body");
    // Drawn a little before it scrolls in; let go only once it is well away, so reading back and forth doesn't redraw.
    const near = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setVisible(true);
    }, { root, rootMargin: "800px 0px" });
    const far = new IntersectionObserver((entries) => {
      if (entries.every((entry) => !entry.isIntersecting)) setVisible(false);
    }, { root, rootMargin: `${PAGE_KEEP_MARGIN}px 0px` });
    near.observe(element);
    far.observe(element);
    return () => { near.disconnect(); far.disconnect(); };
  }, []);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    let task: RenderTask | null = null;
    let page: PDFPageProxy | null = null;
    (async () => {
      const pdfjs = await loadPdfjs();
      page = await props.pdf.getPage(props.number);
      if (cancelled) return;
      const natural = page.getViewport({ scale: 1 });
      props.onMeasured(props.number, { width: natural.width, height: natural.height });
      const viewport = page.getViewport({ scale: props.scale });
      const canvas = canvasRef.current;
      const layer = layerRef.current;
      if (!canvas || !layer) return;
      // Phones refuse canvases past about 16 million pixels, so a page zoomed far in draws a little softer instead of blank.
      const ratio = Math.min(window.devicePixelRatio || 1, 3, Math.sqrt(MAX_CANVAS_PIXELS / (viewport.width * viewport.height)));
      canvas.width = Math.floor(viewport.width * ratio);
      canvas.height = Math.floor(viewport.height * ratio);
      canvas.style.width = `${Math.floor(viewport.width)}px`;
      canvas.style.height = `${Math.floor(viewport.height)}px`;
      task = page.render({ canvas, canvasContext: canvas.getContext("2d")!, viewport, transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : undefined });
      // A drawing stopped because the page scrolled away is not an error.
      task.promise.catch(() => undefined);
      const content = await page.getTextContent();
      if (cancelled) return;
      // The text is laid out off the page and put in at once. pdf.js measures each piece of text as it adds
      // it, and on the page every one of those made the browser restyle the whole document: most of a
      // second per page of a long PDF, which is what made scrolling stutter.
      const built = document.createElement("div");
      const textLayer = new pdfjs.TextLayer({ textContentSource: content, container: built, viewport });
      await textLayer.render();
      if (cancelled) return;
      layer.style.cssText = built.style.cssText;
      layer.replaceChildren(...built.childNodes);
      layer.style.width = `${Math.floor(viewport.width)}px`;
      layer.style.height = `${Math.floor(viewport.height)}px`;
      setText(pdfPageText(content.items as Array<{ str?: string; hasEOL?: boolean }>));
      setRendered((count) => count + 1);
      await task.promise.catch(() => undefined);
    })().catch(() => undefined);
    return () => {
      cancelled = true;
      task?.cancel();
      page?.cleanup();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, props.pdf, props.number, props.scale]);

  // A page let go gives back its picture and its selectable text (thousands of elements over a long
  // book). Marks on its passages stay as drawn, and the text is kept while a selection runs through it.
  // Only on letting go: a page redrawn at a new size keeps both until the new ones are ready.
  useEffect(() => {
    if (visible) return;
    const canvas = canvasRef.current;
    if (canvas) { canvas.width = 0; canvas.height = 0; }
    const layer = layerRef.current;
    const selection = window.getSelection();
    if (layer && !(selection && !selection.isCollapsed && selection.containsNode(layer, true))) layer.replaceChildren();
  }, [visible]);

  // Saved passages on this page, drawn under the selectable text.
  useLayoutEffect(() => {
    const layer = layerRef.current;
    const page = pageRef.current;
    if (!layer || !page || text === null || !rendered) { setHighlights([]); return; }
    const pieces = textLayerPieces(layer);
    const origin = page.getBoundingClientRect();
    const rects: HighlightRect[] = [];
    for (const link of props.anchors) {
      if (pdfPageSpotFromSourceId(link.anchor.sourceMessageId) !== null) continue;
      let { startOffset: start, endOffset: end } = link.anchor;
      if (link.anchor.quote && text.slice(start, end) !== link.anchor.quote) {
        const found = text.indexOf(link.anchor.quote);
        if (found < 0) continue;
        start = found; end = found + link.anchor.quote.length;
      }
      const startPiece = pieces.find((piece) => piece.node.nodeType === Node.TEXT_NODE && start < piece.start + piece.length);
      const endPiece = [...pieces].reverse().find((piece) => piece.node.nodeType === Node.TEXT_NODE && end > piece.start);
      if (!startPiece || !endPiece) continue;
      const range = document.createRange();
      range.setStart(startPiece.node, Math.max(0, start - startPiece.start));
      range.setEnd(endPiece.node, Math.min(endPiece.length, end - endPiece.start));
      let first = true;
      for (const rect of range.getClientRects()) {
        if (rect.width < 1 || rect.height < 1) continue;
        rects.push({ id: link.branchConversationId, left: rect.left - origin.left, top: rect.top - origin.top, width: rect.width, height: rect.height, first });
        first = false;
      }
    }
    setHighlights(rects);
  }, [props.anchors, text, rendered, props.scale]);

  function select() {
    const layer = layerRef.current;
    const selection = window.getSelection();
    if (!layer || text === null || !selection || selection.isCollapsed || !selection.rangeCount) return;
    const range = selection.getRangeAt(0);
    if (!layer.contains(range.startContainer) && !layer.contains(range.endContainer)) return;
    // A selection that runs past this page keeps the part on it.
    const start = layer.contains(range.startContainer) ? pageOffset(layer, range.startContainer, range.startOffset) : 0;
    const end = layer.contains(range.endContainer) ? pageOffset(layer, range.endContainer, range.endOffset) : text.length;
    if (start === null || end === null || end <= start) return;
    // Leading and trailing spaces and line breaks are not part of the passage.
    let from = start;
    let to = end;
    while (from < to && /\s/u.test(text[from])) from += 1;
    while (to > from && /\s/u.test(text[to - 1])) to -= 1;
    if (to <= from) return;
    const rect = range.getBoundingClientRect();
    props.onSelection({
      conversationId: props.conversationId, messageId: pdfPageSourceId(props.number), quote: text.slice(from, to),
      startOffset: from, endOffset: to, prompt: "", sourceKind: "message", sourceContent: text,
      rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
    });
  }

  // Phones select by touch, which ends without a mouse-up; follow the selection itself.
  const selectRef = useRef(select);
  selectRef.current = select;
  useEffect(() => {
    let timer = 0;
    const changed = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const selection = window.getSelection();
        const layer = layerRef.current;
        if (!selection?.rangeCount || !layer) return;
        // A selection across pages belongs to the page it starts on.
        const range = selection.getRangeAt(0);
        const startElement = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
        if (layer.contains(range.startContainer) || (!startElement?.closest(".textLayer") && layer.contains(range.endContainer))) selectRef.current();
      }, 350);
    };
    document.addEventListener("selectionchange", changed);
    return () => { window.clearTimeout(timer); document.removeEventListener("selectionchange", changed); };
  }, []);

  const spots = useMemo(() => props.anchors.flatMap((link) => {
    const down = pdfPageSpotFromSourceId(link.anchor.sourceMessageId);
    return down === null ? [] : [{ id: link.branchConversationId, down }];
  }), [props.anchors]);

  function click(event: React.MouseEvent) {
    if (!window.getSelection()?.isCollapsed) return;
    const page = pageRef.current;
    if (!page) return;
    const origin = page.getBoundingClientRect();
    const x = event.clientX - origin.left;
    const y = event.clientY - origin.top;
    const hit = highlights.find((rect) => x >= rect.left && x <= rect.left + rect.width && y >= rect.top && y <= rect.top + rect.height);
    if (hit) props.onOpenBranch(hit.id);
  }

  return <div className="vault-pdf-page" ref={pageRef} data-pdf-page={props.number} aria-label={`Page ${props.number}`} role="group"
    style={{ width, height, ["--scale-factor" as string]: props.scale, ["--user-unit" as string]: 1, ["--total-scale-factor" as string]: props.scale,
      ["--scale-round-x" as string]: "1px", ["--scale-round-y" as string]: "1px" }}
    onMouseUp={select} onKeyUp={select} onClick={click}>
    <canvas ref={canvasRef} aria-hidden="true" />
    <div className="vault-file-highlights" aria-hidden="true">
      {highlights.map((rect, index) => <span key={`${rect.id}-${index}`} className="vault-file-highlight"
        style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }}
        {...(rect.first ? { "data-annotation-branches": JSON.stringify([rect.id]) } : {})} />)}
      {/* Notes made on the page itself, not on words: a mark at the page's edge, there before the page is drawn. */}
      {spots.map((spot) => <span key={spot.id} className="vault-pdf-page-spot" style={{ top: Math.round(spot.down * height) }}
        onClick={(event) => { event.stopPropagation(); props.onOpenBranch(spot.id); }}
        data-annotation-branches={JSON.stringify([spot.id])} />)}
    </div>
    <div className="textLayer" ref={layerRef} />
    {!visible || text === null ? <span className="vault-pdf-page-placeholder">Page {props.number}</span> : null}
    <PdfPageNotesTab page={props.number} anchors={props.anchors} onOpen={props.onOpenBranch} />
  </div>;
});

/** A margin note's name in the page's list: its title, else its first words. */
function pageNoteName(link: MessageAnchorLink) {
  // A note nobody named is called after where it was made ("Page 12", or its passage): its own first words say more.
  const title = link.title?.trim();
  if (title && title !== link.anchor.quote?.trim() && !/^(new note|untitled|page \d+$)/iu.test(title)) return title;
  const first = link.preview?.content.split("\n").map((line) => line.replace(/^[#>*\-\s]+/u, "").trim()).find(Boolean);
  return first || title || "Untitled note";
}

/** What a peek says under a note's name: its first words past the name, else the words it is about. */
function notePeek(link: MessageAnchorLink) {
  const name = pageNoteName(link);
  const words = link.preview?.content.split("\n").map((line) => line.replace(/^[#>*\-\s]+/u, "").trim()).filter((line) => line && line !== name).join(" ");
  if (words) return words;
  const quote = link.anchor.quote?.trim();
  return quote && !/^Page \d+$/u.test(quote) ? `“${quote}”` : "";
}

/**
 * Phones have no margin beside a PDF, so a page with notes on it carries a small tab in its top right corner with how many.
 * A tap slides that page's notes out of the tab as peeks, each its name and first words; a tap on one opens it. Computers show the notes in the margin instead (CSS hides the tab).
 */
function PdfPageNotesTab({ page, anchors, onOpen }: { page: number; anchors: MessageAnchorLink[]; onOpen: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const notes = useMemo(() => {
    const seen = new Set<string>();
    return anchors.filter((link) => link.kind !== "document-link" && !seen.has(link.branchConversationId) && seen.add(link.branchConversationId));
  }, [anchors]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!ref.current?.contains(event.target as Node)) setOpen(false); };
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", outside, true); document.removeEventListener("keydown", key); };
  }, [open]);
  if (!notes.length) return null;
  const stop = (event: React.SyntheticEvent) => event.stopPropagation();
  return <div ref={ref} className={`vault-pdf-page-notes${open ? " is-open" : ""}`} onClick={stop} onMouseUp={stop} onKeyUp={stop}>
    <button type="button" className="vault-pdf-page-notes-tab" aria-expanded={open}
      aria-label={`${notes.length === 1 ? "1 note" : `${notes.length} notes`} on page ${page}`}
      onClick={() => setOpen((shown) => !shown)}>
      <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round">
        <path d="M3 2.75h7.5L13 5.25v8H3z" /><path d="M5.5 7h5M5.5 9.5h5M5.5 12h3" /></svg>
      <span>{notes.length}</span>
    </button>
    {open ? <div className="vault-pdf-page-notes-list" role="menu" aria-label={`Notes on page ${page}`}>
      {notes.map((link) => <button key={link.branchConversationId} type="button" role="menuitem"
        onClick={() => { setOpen(false); onOpen(link.branchConversationId); }}>
        <span className="vault-pdf-page-notes-name">{pageNoteName(link)}</span>
        {notePeek(link) ? <span className="vault-pdf-page-notes-quote">{notePeek(link)}</span> : null}
      </button>)}
    </div> : null}
  </div>;
}

/* ---------- Images ---------- */

function ImageView(props: VaultFileViewerProps & { blob: Blob }) {
  const [url, setUrl] = useState<string | null>(null);
  const [natural, setNatural] = useState<PageSize | null>(null);
  const [fit, setFit] = useState(true);
  const [scale, setScale] = useState<number | null>(null);
  const [width, setWidth] = useState(0);
  const [picking, setPicking] = useState(false);
  const [drag, setDrag] = useState<{ x: number; y: number; toX: number; toY: number } | null>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    const next = URL.createObjectURL(props.blob);
    setUrl(next); setNatural(null); setError(false);
    return () => URL.revokeObjectURL(next);
  }, [props.blob]);

  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const measure = () => setWidth(frame.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  const fitScale = natural && width ? clampScale(Math.min(1, (width - 2) / natural.width)) : null;
  const shownScale = fit ? fitScale : scale;
  const areas = useMemo(() => props.anchors.flatMap((link) => {
    const area = imageAreaFromSourceId(link.anchor.sourceMessageId);
    return area ? [{ id: link.branchConversationId, title: link.title, area }] : [];
  }), [props.anchors]);

  function point(event: ReactPointerEvent) {
    const rect = stageRef.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)), y: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)) };
  }

  function finish() {
    if (!drag || !stageRef.current) return;
    const area: ImageArea = { x: Math.min(drag.x, drag.toX), y: Math.min(drag.y, drag.toY), width: Math.abs(drag.toX - drag.x), height: Math.abs(drag.toY - drag.y) };
    setDrag(null);
    if (area.width < 0.01 || area.height < 0.01) return;
    const stage = stageRef.current.getBoundingClientRect();
    const quote = imageAreaQuote(area);
    setPicking(false);
    props.onSelection({
      conversationId: props.conversation.id, messageId: imageAreaSourceId(area), quote, startOffset: 0, endOffset: quote.length,
      prompt: "", sourceKind: "message", sourceContent: quote,
      rect: { left: stage.left + area.x * stage.width, top: stage.top + area.y * stage.height, width: area.width * stage.width, height: area.height * stage.height },
    });
  }

  const box = drag ? { x: Math.min(drag.x, drag.toX), y: Math.min(drag.y, drag.toY), width: Math.abs(drag.toX - drag.x), height: Math.abs(drag.toY - drag.y) } : null;
  return <section className="vault-file-viewer vault-file-image" aria-label={`Image: ${props.file.path}`}>
    <ZoomBar label="Image" target={props.toolbarTarget} scale={shownScale} fit={fit} onFit={() => setFit(true)} onScale={(next) => { setFit(false); setScale(next); }}>
      <button type="button" aria-pressed={picking} title="Drag across the image to pick an area to note or ask about"
        onClick={() => { setPicking((current) => !current); props.onClearSelection?.(); }}>{picking ? "Drag to pick an area…" : "Pick an area"}</button>
    </ZoomBar>
    <div className="vault-file-frame" ref={frameRef}>
      {error ? <div className="vault-file-status" role="alert">This image couldn’t be shown. It may be damaged or in a format this browser can’t open.</div> : null}
      {url && !error ? <div className={`vault-image-stage${picking ? " is-picking" : ""}`} ref={stageRef}
        style={natural && shownScale ? { width: natural.width * shownScale, height: natural.height * shownScale } : undefined}
        onPointerDown={(event) => {
          if (!picking || event.button !== 0) return;
          event.preventDefault();
          (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
          const start = point(event);
          setDrag({ x: start.x, y: start.y, toX: start.x, toY: start.y });
        }}
        onPointerMove={(event) => { if (drag) { const next = point(event); setDrag({ ...drag, toX: next.x, toY: next.y }); } }}
        onPointerUp={finish} onPointerCancel={() => setDrag(null)}>
        <img src={url} alt={vaultFileTitle(props.file.path)} draggable={false}
          onLoad={(event) => setNatural({ width: event.currentTarget.naturalWidth || 800, height: event.currentTarget.naturalHeight || 600 })}
          onError={() => setError(true)} />
        {/* The document opens a marked area's note or chat when it is clicked. */}
        {areas.map(({ id, title, area }) => <button key={id} type="button" className="vault-image-area" title={title}
          aria-label={`Open note or chat on this area: ${title}`} data-annotation-branches={JSON.stringify([id])}
          style={{ left: `${area.x * 100}%`, top: `${area.y * 100}%`, width: `${area.width * 100}%`, height: `${area.height * 100}%` }} />)}
        {box ? <span className="vault-image-area is-drawing" style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.width * 100}%`, height: `${box.height * 100}%` }} /> : null}
      </div> : null}
    </div>
  </section>;
}

/* ---------- HTML pages ---------- */

/** A page that keeps growing a little each time its frame grows (one sized by `100vh` plus a margin) is held at this many steps. */
const MAX_CREEPING_GROWTHS = 6;
const MAX_FRAME_HEIGHT = 60_000;
const FRAME_BORDERS = 2;

const escapeAttribute = (value: string) => value.replace(/&/gu, "&amp;").replace(/"/gu, "&quot;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;");

/**
 * The page by itself in a new tab. The tab's address belongs to Margin Chat, so the page is not put there
 * directly: it runs in the same kind of sandboxed frame as here, filling the tab, where its scripts
 * still can't reach the app's sign-in or storage.
 */
function openHtmlPageInTab(title: string, document: string) {
  const shell = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">`
    + `<title>${escapeAttribute(title)}</title><style>html,body{margin:0;height:100%}iframe{display:block;width:100%;height:100%;border:0}</style></head>`
    + `<body><iframe title="${escapeAttribute(title)}" sandbox="${HTML_FRAME_SANDBOX}" allow="fullscreen; clipboard-write" referrerpolicy="no-referrer" srcdoc="${escapeAttribute(document)}"></iframe></body></html>`;
  const url = URL.createObjectURL(new Blob([shell], { type: "text/html" }));
  window.open(url, "_blank", "noopener");
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function downloadText(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/html" }));
  const link = document.createElement("a");
  link.href = url; link.download = /\.html?$/iu.test(name) ? name : `${name}.html`;
  document.body.appendChild(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** How long a page's saves gather before they go into the vault; a game can save on every answer. */
const PAGE_DATA_SAVE_DELAY = 4_000;

function HtmlView(props: VaultFileViewerProps & { blob: Blob; onLoadNewer?: () => void }) {
  const [html, setHtml] = useState<{ text: string; storage: Record<string, string> } | null>(null);
  const [height, setHeight] = useState<number | null>(null);
  const [reloads, setReloads] = useState(0);
  const [marks, setMarks] = useState<Array<HtmlRect & { id: string }>>([]);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const growth = useRef({ count: 0, at: 0 });
  const latest = useRef(props);
  latest.current = props;

  const media = useVaultMedia();
  const mediaRef = useRef(media);
  mediaRef.current = media;
  // The page follows the app's theme unless it was pinned to one. A page with no dark styles of its own stays white.
  const appTheme = useAppTheme();
  const [prefs, setPrefs] = useHtmlPagePrefs(props.conversation.id);
  const small = useSmallScreen();
  const theme = htmlPageTheme(prefs.theme, appTheme);
  const themeRef = useRef(theme);
  themeRef.current = theme;
  // Filling its panel, the page scrolls inside the frame; inline, the frame is as tall as the page and the document scrolls.
  const layout = useHtmlPageLayout(props.htmlLayout ?? prefs.layout);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  // What the page saved and the vault doesn't hold yet; written after a pause, and at once when the page closes.
  const unsaved = useRef<{ path: string; value: HtmlPageData; timer: number } | null>(null);
  const flushPageData = () => {
    const pending = unsaved.current;
    if (!pending) return;
    unsaved.current = null;
    window.clearTimeout(pending.timer);
    // This device's copy already holds it; a failed write is made up for by the next save or the next time the page opens.
    void mediaRef.current?.writeText?.(pending.path, encodeHtmlPageData(pending.value)).catch(() => undefined);
  };

  /** A file beside the page, from the page's own folder in the vault; null when there is none or the page may not have it. */
  const readAsset = async (pagePath: string, relative: string) => {
    const path = htmlAssetPath(pagePath, relative);
    const found = path ? await mediaRef.current?.read(path).catch(() => null) : null;
    // Only the exact file: an embed's looser matching by name would reach outside the folder.
    return found && found.path === path ? new Blob([found.blob], { type: htmlAssetContentType(path) }) : null;
  };

  useEffect(() => {
    let cancelled = false;
    setHtml(null); setHeight(null); setMarks([]);
    const documentId = props.conversation.id;
    const dataPath = htmlPageDataPath(props.file.path);
    const local = loadHtmlStorage(documentId);
    // The copy saved last wins: this device's, or the one another device put in the vault.
    const fromVault = Promise.resolve(mediaRef.current?.readText?.(dataPath)).then(decodeHtmlPageData, () => null);
    const pagePath = props.file.path;
    // Scripts and stylesheets the page's markup names are read from its folder before it starts.
    const page = props.blob.text().catch(() => "").then((text) => htmlPageHasAssets(pagePath)
      ? inlineHtmlAssets(text, async (relative) => (await readAsset(pagePath, relative))?.text() ?? null).catch(() => text) : text);
    Promise.all([page, fromVault]).then(([text, vault]) => {
      if (cancelled) return;
      const saved = newerHtmlPageData(local, vault);
      if (saved && saved !== local) saveHtmlStorage(documentId, saved);
      // Progress this device made before pages synced, or while the vault couldn't be written, goes up now.
      if (saved && saved === local && Object.keys(saved.data).length && (!vault || !sameHtmlPageData(vault.data, saved.data))) {
        void mediaRef.current?.writeText?.(dataPath, encodeHtmlPageData({ savedAt: saved.savedAt || Date.now(), data: saved.data })).catch(() => undefined);
      }
      setHtml({ text, storage: saved?.data ?? {} });
    });
    window.addEventListener("pagehide", flushPageData);
    return () => { cancelled = true; window.removeEventListener("pagehide", flushPageData); flushPageData(); };
  }, [props.blob, props.conversation.id, props.file.path]);

  // The page's saved storage is read once as it opens; later saves don't reload the frame.
  const source = useMemo(() => html === null ? null : htmlFrameDocument(html.text, html.storage,
    { assets: htmlPageHasAssets(props.file.path), theme: themeRef.current, layout: layoutRef.current }), [html]);
  useEffect(() => {
    frameRef.current?.contentWindow?.postMessage(htmlLayoutMessage(layout), "*");
    if (layout === "fill") { setMarks([]); setHeight(null); }
  }, [layout]);
  // A change of theme reaches the open page as a message: reloading it would lose where the person is in a game.
  useEffect(() => {
    frameRef.current?.contentWindow?.postMessage(htmlThemeMessage(theme), "*");
  }, [theme]);
  const anchors = useMemo<HtmlAnchor[]>(() => props.anchors.filter((link) => link.anchor.sourceMessageId === HTML_SOURCE_ID)
    .map((link) => ({ id: link.branchConversationId, quote: link.anchor.quote, start: link.anchor.startOffset, end: link.anchor.endOffset })), [props.anchors]);
  const anchorsRef = useRef(anchors);
  anchorsRef.current = anchors;
  const sendAnchors = () => frameRef.current?.contentWindow?.postMessage({ marginHtml: 1, type: "anchors", anchors: anchorsRef.current }, "*");
  useEffect(sendAnchors, [anchors]);

  // A game's questions come from the vault: sent when the page asks, and again whenever they change.
  const sendContent = () => {
    if (!hasPlayContent(latest.current.conversation.id)) return;
    const { questions, decks } = getPlayContent(latest.current.conversation.id);
    frameRef.current?.contentWindow?.postMessage({ marginHtml: 1, type: "content", questions, decks }, "*");
  };
  useEffect(() => subscribePlayContent(props.conversation.id, sendContent), [props.conversation.id]);

  // Play asks what the page shows now: the part of the frame inside the window, read by the bridge.
  const screenRequests = useRef(new Map<string, (screen: HtmlScreen | null) => void>());
  useEffect(() => registerHtmlScreen(props.conversation.id, () => new Promise((resolve) => {
    const frame = frameRef.current;
    if (!frame?.contentWindow) { resolve(null); return; }
    const box = frame.getBoundingClientRect();
    const requestId = `screen-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const timeout = window.setTimeout(() => { screenRequests.current.delete(requestId); resolve(null); }, 1_500);
    screenRequests.current.set(requestId, (screen) => { window.clearTimeout(timeout); resolve(screen); });
    if (layoutRef.current === "fill") { frame.contentWindow.postMessage({ marginHtml: 1, type: "read-screen", requestId, mode: "self" }, "*"); return; }
    frame.contentWindow.postMessage({ marginHtml: 1, type: "read-screen", requestId,
      top: Math.max(0, -box.top), bottom: Math.max(0, Math.min(box.height, window.innerHeight - box.top)) }, "*");
  })), [props.conversation.id]);

  useEffect(() => {
    function receive(event: MessageEvent) {
      const frame = frameRef.current;
      // Only the bridge in this page's own frame is listened to.
      if (!frame || event.source !== frame.contentWindow) return;
      const message = readHtmlFrameMessage(event.data);
      if (!message) return;
      const current = latest.current;
      if (message.type === "escape") { current.onHtmlEscape?.(); return; }
      if (message.type === "size") {
        // A page that fills its panel is as tall as the panel, whatever its content.
        if (layoutRef.current === "fill") return;
        setHeight((shown) => {
          // The frame's border is outside the page.
          const next = Math.min(MAX_FRAME_HEIGHT, Math.max(120, message.height + FRAME_BORDERS));
          if (shown !== null && next > shown && next - shown <= 64) {
            const now = Date.now();
            growth.current = now - growth.current.at < 2_000 ? { count: growth.current.count + 1, at: now } : { count: 1, at: now };
            if (growth.current.count > MAX_CREEPING_GROWTHS) return shown;
          }
          return next;
        });
      } else if (message.type === "marks") {
        // Filling, the page draws its own marks, which scroll with it.
        if (layoutRef.current !== "fill") setMarks(message.marks.filter((mark) => anchorsRef.current.some((anchor) => anchor.id === mark.id)));
      } else if (message.type === "open") {
        if (anchorsRef.current.some((anchor) => anchor.id === message.id)) current.onOpenBranch(message.id);
      } else if (message.type === "content-request") {
        sendContent();
      } else if (message.type === "asset-request") {
        const { id } = message;
        void readAsset(current.file.path, message.path).catch(() => null).then((blob) => {
          if (frameRef.current === frame) frame.contentWindow?.postMessage({ marginHtml: 1, type: "asset", id, blob }, "*");
        });
      } else if (message.type === "screen") {
        const answer = screenRequests.current.get(message.requestId);
        screenRequests.current.delete(message.requestId);
        answer?.(message.screen);
      } else if (message.type === "storage") {
        const value = { savedAt: Date.now(), data: message.data };
        saveHtmlStorage(current.conversation.id, value);
        // The first save starts the wait and later ones ride along, so a page that saves constantly still reaches the vault.
        unsaved.current = { path: htmlPageDataPath(current.file.path), value,
          timer: unsaved.current?.timer ?? window.setTimeout(flushPageData, PAGE_DATA_SAVE_DELAY) };
      } else if (message.type === "clear") {
        current.onClearSelection?.();
      } else if (message.type === "selection") {
        const box = frame.getBoundingClientRect();
        current.onSelection({
          conversationId: current.conversation.id, messageId: HTML_SOURCE_ID, quote: message.quote,
          startOffset: message.start, endOffset: message.end, prompt: "", sourceKind: "message", sourceContent: message.context,
          rect: { left: box.left + message.rect.left, top: box.top + message.rect.top, width: message.rect.width, height: message.rect.height },
        });
      }
    }
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, []);

  // On a phone, swipes in from the screen's edges open the app's panels over the page, as they do elsewhere.
  useFrameEdgeSwipes(frameRef, `${reloads}:${source === null}`);

  const name = vaultFileTitle(props.file.path);
  /** Starts the page again with what it last saved; its runtime state (an open tab, a half-played round) is dropped. */
  const reload = () => {
    flushPageData();
    setHtml((current) => current && { ...current, storage: loadHtmlStorage(props.conversation.id)?.data ?? {} });
    setHeight(null); setMarks([]);
    setReloads((count) => count + 1);
  };
  const resetData = async () => {
    if (!await askConfirm({ title: `Clear what “${name}” saved?`, message: "Everything this page saved, such as progress in a game, is cleared. This can’t be undone.",
      confirmLabel: "Clear saved data", danger: true })) return;
    if (unsaved.current) { window.clearTimeout(unsaved.current.timer); unsaved.current = null; }
    const empty = { savedAt: Date.now(), data: {} };
    saveHtmlStorage(props.conversation.id, empty);
    void mediaRef.current?.writeText?.(htmlPageDataPath(props.file.path), encodeHtmlPageData(empty)).catch(() => undefined);
    reload();
  };
  const controls = props.htmlControls;
  const menu = controls?.target && html ? createPortal(<HtmlPageMenu title={name} prefs={prefs} layoutFixed={small} onPrefs={setPrefs}
    place={controls.place} play={controls.play} view={controls.view} onView={controls.onView} full={controls.full} onFull={controls.onFull}
    onOpenInTab={() => openHtmlPageInTab(name, htmlFrameDocument(html.text, loadHtmlStorage(props.conversation.id)?.data ?? {}, { theme }))}
    onDownload={() => downloadText(name, html.text)}
    onCopySource={() => { void navigator.clipboard?.writeText(html.text).catch(() => undefined); }}
    onReload={reload} onResetData={resetData} />, controls.target) : null;
  if (source === null) return <div className={`vault-file-status${layout === "fill" ? " is-fill" : ""}`} role="status">Opening {name}…</div>;
  const firstOfEach = new Set<string>();
  return <section className={`vault-file-viewer vault-file-html${layout === "fill" ? " is-fill" : ""}`} aria-label={`HTML page: ${props.file.path}`}>
    {menu}
    {props.onLoadNewer ? <div className="vault-html-newer" role="status">
      <span>This page has a newer version in your vault.</span>
      <button type="button" onClick={() => { flushPageData(); props.onLoadNewer?.(); }}>Load it</button>
    </div> : null}
    <div className="vault-html-stage">
      {/* No same-origin access: the page's scripts run, but can't reach the app, its sign-in or its storage. */}
      <iframe key={reloads} ref={frameRef} className="vault-html-frame" title={name} srcDoc={source} sandbox={HTML_FRAME_SANDBOX}
        allow="fullscreen; clipboard-write" referrerPolicy="no-referrer" style={{ colorScheme: theme, ...(height && layout !== "fill" ? { height } : {}) }} data-theme={theme}
        onLoad={() => {
          growth.current = { count: 0, at: 0 };
          frameRef.current?.contentWindow?.postMessage(htmlThemeMessage(themeRef.current), "*");
          frameRef.current?.contentWindow?.postMessage(htmlLayoutMessage(layoutRef.current), "*");
          sendAnchors();
        }} />
      <div className="vault-file-highlights" aria-hidden="true">
        {marks.map((mark, index) => {
          const first = !firstOfEach.has(mark.id);
          firstOfEach.add(mark.id);
          return <span key={`${mark.id}-${index}`} className="vault-file-highlight"
            style={{ left: mark.left, top: mark.top, width: mark.width, height: mark.height }}
            {...(first ? { "data-annotation-branches": JSON.stringify([mark.id]) } : {})} />;
        })}
      </div>
    </div>
  </section>;
}
