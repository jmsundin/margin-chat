import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Conversation } from "../types";
import { formatRelativeTime } from "../lib/conversationSearch";
import { getDocumentBreadcrumbs, getDocumentKind, type DocumentKind } from "../lib/documentBreadcrumbs";
import { getDocumentPreview } from "../lib/documentSources";
import { useOutsideDismiss } from "../lib/useOutsideDismiss";
import "./DocumentBreadcrumbs.css";

interface Props {
  conversations: Record<string, Conversation>;
  focusedId: string;
  /** Panes, pinned panes and margin notes currently on screen. */
  onScreenIds: ReadonlySet<string>;
  minimizedIds: ReadonlySet<string>;
  streamingIds: ReadonlySet<string>;
  backTitle: string | null;
  onBack: () => void;
  onExpand: (id: string) => void;
  onOpenBeside: (id: string) => void;
  /** Controls at the bar's far end, such as how documents around this one are shown. */
  trailing?: ReactNode;
  /** Plain links with no level menus, for the phone header's drop-down. */
  plain?: boolean;
  /** When each document was last opened, so the trail below the focused document follows the latest child. */
  openedAt?: ReadonlyMap<string, number>;
  /** The pencil beside the page's own title, at the top of its menu: opens Rename document. */
  onRename?: (id: string) => void;
}

const KIND_LABELS: Record<DocumentKind, string> = {
  main: "Main document", side: "Side document", branch: "Branch chat", note: "Margin note",
};
const ICONS = {
  main: "M6 3h8l4 4v14H6zM14 3v4h4",
  side: "M6 3h8l4 4v14H6zM9 12h6M9 16h6",
  branch: "M4 5h16v11H9l-5 4z",
  note: "M5 4h14v11l-5 5H5zM14 20v-5h5",
  chevron: "M6 9l6 6 6-6",
  back: "M15 6l-6 6 6 6",
  expand: "M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7",
  beside: "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM12 4v16",
  rename: "M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4",
};

function Icon({ name, className }: { name: keyof typeof ICONS; className: string }) {
  return <svg className={className} viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={ICONS[name]} /></svg>;
}

function titleOf(document: Conversation) {
  return document.title || "Untitled document";
}

/** A level's menu is worth opening only when it lists a document besides the one already in the path. */
function hasOtherOptions(level: { document: Conversation; options: Conversation[] }) {
  return level.options.some((option) => option.id !== level.document.id);
}

/** One breadcrumb follows the focused document; each level lists its peers to expand here or open beside. */
export default function DocumentBreadcrumbs({ conversations, focusedId, onScreenIds, minimizedIds, streamingIds, backTitle, onBack, onExpand, onOpenBeside, trailing, plain = false, openedAt, onRename }: Props) {
  const { levels, children: below, childrenByParent } = useMemo(() => getDocumentBreadcrumbs(conversations, focusedId, openedAt), [conversations, focusedId, openedAt]);
  // Below the focused document the path goes on by title: the latest child opened at each level.
  // The path ends at the page you're on. What grows from it (side documents and margin notes, closed ones too)
  // is in the page's own title menu, under a count such as "2 side docs · 3 notes", instead of continuing the
  // path into pages you aren't on. The menu opens with the title and a pencil to rename it.
  const belowNotes = below.filter((option) => option.document?.marginNote).length;
  const belowSides = below.length - belowNotes;
  const belowLabel = [belowSides ? `${belowSides} side doc${belowSides === 1 ? "" : "s"}` : "", belowNotes ? `${belowNotes} note${belowNotes === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ");
  const crumbs = levels.map((level) => {
    const here = level.document.id === focusedId;
    return { key: level.document.id, document: level.document, ahead: false,
      // Peers are worth listing only when there is another one to pick.
      options: here && !hasOtherOptions(level) ? [] : level.options,
      below: here ? below : [],
      heading: level.parent ? `Children of ${titleOf(level.parent)}` : "Peer documents" };
  });
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const [detail, setDetail] = useState<{ id: string; top: number; left: number } | null>(null);
  const bar = useRef<HTMLElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const panel = useRef<HTMLElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  const triggers = useRef(new Map<number, HTMLButtonElement>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const focusFirst = useRef(false);
  const hoverOpenedAt = useRef(0);
  const panelId = useId();
  const detailId = useId();
  const opens = (crumb: typeof crumbs[number]) => crumb.document.id === focusedId ? Boolean(onRename || crumb.below.length || crumb.options.length) : hasOtherOptions(crumb);
  const open = openIndex === null || !crumbs[openIndex] || !opens(crumbs[openIndex]) ? null : crumbs[openIndex];

  function cancelTimer() { if (timer.current !== null) clearTimeout(timer.current); timer.current = null; }
  function close(returnFocus = false) {
    cancelTimer();
    if (returnFocus && openIndex !== null) triggers.current.get(openIndex)?.focus();
    setOpenIndex(null);
    setDetail(null);
  }
  function show(index: number, focusRows = false) {
    cancelTimer();
    if (openIndex === index) {
      if (focusRows) rows.current?.querySelector<HTMLButtonElement>(".document-breadcrumb-row-title")?.focus();
      return;
    }
    focusFirst.current = focusRows;
    setDetail(null);
    setOpenIndex(index);
  }
  function enter(index: number, pointerType: string, buttons: number) {
    cancelTimer();
    if (pointerType === "touch" || buttons) return;
    // Moving along the bar switches levels at once, like a menu bar, once one level is open.
    if (openIndex !== null) { if (openIndex !== index) { show(index); hoverOpenedAt.current = Date.now(); } return; }
    timer.current = setTimeout(() => { setOpenIndex(index); hoverOpenedAt.current = Date.now(); }, 200);
  }
  function leave() {
    cancelTimer();
    if (bar.current?.contains(document.activeElement) || panel.current?.contains(document.activeElement)) return;
    timer.current = setTimeout(() => { setOpenIndex(null); setDetail(null); }, 250);
  }
  function choose(id: string, action: (id: string) => void) {
    close();
    if (id !== focusedId) action(id);
  }
  function showDetail(id: string, row: HTMLElement) {
    const menu = panel.current?.getBoundingClientRect();
    if (!menu) return;
    const width = 300;
    const right = menu.right + 8 + width <= window.innerWidth - 12;
    if (!right && menu.left - 8 - width < 12) { setDetail(null); return; }
    const top = Math.max(12, Math.min(row.getBoundingClientRect().top - 4, window.innerHeight - 240));
    setDetail({ id, top, left: right ? menu.right + 8 : menu.left - 8 - width });
  }

  useEffect(() => () => cancelTimer(), []);
  useEffect(() => { setOpenIndex(null); setDetail(null); }, [focusedId]);
  useEffect(() => { if (openIndex !== null && openIndex >= crumbs.length) close(); }, [crumbs.length, openIndex]);
  useOutsideDismiss(openIndex !== null, () => close(), bar, panel);
  useLayoutEffect(() => {
    // Deep paths keep the focused document in view: it sits at the right edge with the documents above it to its
    // left, and the faded steps below it scroll in from the right. Scrolling to the far end hid the page you're on.
    const element = list.current;
    const current = element?.querySelector<HTMLElement>('[aria-current="page"]')?.closest("li");
    if (element && current) element.scrollLeft = Math.max(0, current.offsetLeft + current.offsetWidth - element.clientWidth);
  }, [focusedId, crumbs.length]);

  useLayoutEffect(() => {
    const popup = panel.current;
    const trigger = openIndex === null ? undefined : triggers.current.get(openIndex);
    if (!popup || !trigger) return;
    function position() {
      const anchor = trigger!.getBoundingClientRect();
      const width = Math.min(360, window.innerWidth - 24);
      const top = anchor.bottom + 6;
      Object.assign(popup!.style, {
        width: `${width}px`, maxHeight: `${Math.max(160, window.innerHeight - top - 16)}px`, top: `${top}px`,
        left: `${Math.max(12, Math.min(anchor.left, window.innerWidth - width - 12))}px`,
      });
    }
    position();
    if (focusFirst.current) { (rows.current?.querySelector<HTMLButtonElement>(".document-breadcrumb-row-title") ?? popup.querySelector<HTMLButtonElement>("button"))?.focus(); focusFirst.current = false; }
    const onScroll = (event: Event) => {
      if (event.target instanceof Node && popup.contains(event.target)) { setDetail(null); return; }
      position();
    };
    window.addEventListener("resize", position);
    window.addEventListener("scroll", onScroll, true);
    return () => { window.removeEventListener("resize", position); window.removeEventListener("scroll", onScroll, true); };
  }, [openIndex, open?.options.length, open?.below.length]);

  useEffect(() => {
    const surface = panel.current;
    const scroller = rows.current;
    if (openIndex === null || !surface || !scroller) return;
    // Wheel input scrolls this list instead of the documents behind it.
    const scrollRows = (event: WheelEvent) => {
      if (event.ctrlKey) return;
      event.preventDefault();
      event.stopPropagation();
      const delta = event.deltaY || event.deltaX;
      const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? scroller.clientHeight : 1;
      scroller.scrollTop = Math.max(0, Math.min(scroller.scrollHeight - scroller.clientHeight, scroller.scrollTop + delta * scale));
      setDetail(null);
    };
    surface.addEventListener("wheel", scrollRows, { passive: false });
    return () => surface.removeEventListener("wheel", scrollRows);
  }, [openIndex]);

  function moveFocus(event: ReactKeyboardEvent<HTMLElement>) {
    const current = document.activeElement as HTMLElement | null;
    const row = current?.closest<HTMLElement>(".document-breadcrumb-row");
    if (event.key === "Escape") {
      event.preventDefault(); event.stopPropagation(); close(true);
      return;
    }
    if (!row || !rows.current) return;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      const buttons = [...row.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
      const index = buttons.indexOf(current as HTMLButtonElement);
      const next = buttons[index + (event.key === "ArrowRight" ? 1 : -1)];
      if (!next) return;
      event.preventDefault(); next.focus();
      return;
    }
    if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
    const titles = [...rows.current.querySelectorAll<HTMLButtonElement>(".document-breadcrumb-row-title")];
    const index = titles.indexOf(row.querySelector<HTMLButtonElement>(".document-breadcrumb-row-title")!);
    event.preventDefault(); event.stopPropagation();
    const next = event.key === "Home" ? 0 : event.key === "End" ? titles.length - 1
      : (index + (event.key === "ArrowDown" ? 1 : titles.length - 1)) % titles.length;
    titles[next]?.focus(); titles[next]?.scrollIntoView?.({ block: "nearest" });
  }

  if (plain) {
    return <nav className="document-breadcrumbs is-plain" aria-label="Focused document path">
      <ol className="document-breadcrumbs-list">
        {crumbs.map(({ document, ahead }, index) => <li key={document.id} className={`document-breadcrumb${ahead ? " is-ahead" : ""}`}>
          {index ? <span className="document-breadcrumb-separator" aria-hidden="true">›</span> : null}
          <button type="button" className="document-breadcrumb-link" data-breadcrumb-document-id={document.id}
            aria-current={document.id === focusedId ? "page" : undefined} disabled={document.id === focusedId} onClick={() => onExpand(document.id)}>
            <span className="document-breadcrumb-label">{titleOf(document)}</span>
            {streamingIds.has(document.id) ? <span className="document-breadcrumb-streaming" title="AI writing">
              <span className="thread-streaming-dot" aria-hidden="true" /></span> : null}
          </button>
        </li>)}
      </ol>
      {below.length ? <div className="document-breadcrumbs-below">
        <div className="document-header-section-label">{belowLabel}</div>
        <ul className="document-breadcrumbs-list">
          {below.map((document) => <li key={document.id} className="document-breadcrumb">
            <button type="button" className="document-breadcrumb-link" data-breadcrumb-document-id={document.id} onClick={() => onExpand(document.id)}>
              <Icon name={getDocumentKind(document)} className="document-breadcrumb-icon" />
              <span className="document-breadcrumb-label">{titleOf(document)}</span>
            </button>
          </li>)}
        </ul>
      </div> : null}
    </nav>;
  }

  function renderRow(document: Conversation) {
    const title = titleOf(document);
    const here = document.id === focusedId;
    const onScreen = onScreenIds.has(document.id);
    const minimized = minimizedIds.has(document.id);
    const tag = here ? "Here" : onScreen ? "Open" : minimized ? "Minimized" : null;
    return <div key={document.id} data-breadcrumb-document-id={document.id}
      className={`document-breadcrumb-row${here ? " is-here" : onScreen || minimized ? " is-open" : ""}`}
      onPointerEnter={(event) => showDetail(document.id, event.currentTarget)}
      onFocus={(event) => showDetail(document.id, event.currentTarget)}>
      <button type="button" className="document-breadcrumb-row-title" aria-current={here ? "page" : undefined}
        aria-describedby={detail?.id === document.id ? detailId : undefined}
        onClick={() => choose(document.id, onExpand)}>
        <Icon name={getDocumentKind(document)} className="document-breadcrumb-icon" />
        <span className="document-breadcrumb-row-label">{title}</span>
        {streamingIds.has(document.id) ? <span className="document-breadcrumb-streaming" title="AI writing">
          <span className="thread-streaming-dot" aria-hidden="true" /></span> : null}
        {tag ? <span className={`document-breadcrumb-tag is-${tag.toLowerCase()}`}>{tag}</span> : null}
      </button>
      <button type="button" className="document-breadcrumb-action" disabled={here}
        aria-label={`Expand ${title} here`} title="Expand here" onClick={() => choose(document.id, onExpand)}>
        <Icon name="expand" className="document-breadcrumb-action-icon" />
      </button>
      <button type="button" className="document-breadcrumb-action" disabled={here}
        aria-label={`Open ${title} beside`} title="Open beside" onClick={() => choose(document.id, onOpenBeside)}>
        <Icon name="beside" className="document-breadcrumb-action-icon" />
      </button>
    </div>;
  }

  const detailDocument = detail ? conversations[detail.id] : undefined;
  const detailChildren = detailDocument ? childrenByParent.get(detailDocument.id)?.length ?? 0 : 0;

  return <>
    <nav ref={bar} className="document-breadcrumbs" aria-label="Focused document path"
      onBlur={(event) => {
        if (openIndex !== null && !bar.current?.contains(event.relatedTarget) && !panel.current?.contains(event.relatedTarget)) close();
      }}>
      <button type="button" className="document-breadcrumbs-back" disabled={!backTitle} onClick={onBack}
        aria-label={backTitle ? `Back to ${backTitle}` : "Back"} title={backTitle ? `Back to ${backTitle}` : "Back"}>
        <Icon name="back" className="document-breadcrumbs-back-icon" />
      </button>
      <ol ref={list} className="document-breadcrumbs-list">
        {crumbs.map((crumb, index) => {
          const label = titleOf(crumb.document);
          const current = crumb.document.id === focusedId;
          const streaming = streamingIds.has(crumb.document.id) ? <span className="document-breadcrumb-streaming" title="AI writing">
            <span className="thread-streaming-dot" aria-hidden="true" /></span> : null;
          // A level with no other documents has nothing to pick, so it shows no menu: just the title.
          if (!opens(crumb)) return <li key={crumb.key} className="document-breadcrumb is-alone">
            {index ? <span className="document-breadcrumb-separator" aria-hidden="true">›</span> : null}
            <button type="button" className="document-breadcrumb-trigger" data-breadcrumb-document-id={crumb.document.id}
              ref={(element) => { if (element) triggers.current.set(index, element); else triggers.current.delete(index); }}
              aria-current={current ? "page" : undefined} disabled={current} onClick={() => choose(crumb.document.id, onExpand)}>
              <span className="document-breadcrumb-label">{label}</span>
              {streaming}
            </button>
          </li>;
          // The page's own title: its menu holds Rename, its side documents and notes, and its peers.
          const countLabel = current ? belowLabel : "";
          return <li key={crumb.key} className={`document-breadcrumb${current ? " is-current" : ""}`}
            onPointerEnter={(event) => enter(index, event.pointerType, event.buttons)} onPointerLeave={leave}>
            {index ? <span className="document-breadcrumb-separator" aria-hidden="true">›</span> : null}
            <button type="button" className="document-breadcrumb-trigger"
              ref={(element) => { if (element) triggers.current.set(index, element); else triggers.current.delete(index); }}
              aria-current={current ? "page" : undefined} aria-expanded={openIndex === index}
              aria-controls={openIndex === index ? panelId : undefined}
              aria-label={current ? `${label}${countLabel ? ` (${countLabel})` : ""}: rename, side documents and notes` : `${label} (${crumb.heading}: ${crumb.options.length})`}
              title={current ? countLabel ? `${label} · ${countLabel}` : label : undefined}
              // A click right after hover opened the level keeps it open instead of toggling it shut.
              onClick={() => openIndex === index && Date.now() - hoverOpenedAt.current > 600 ? close() : show(index)}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") { event.preventDefault(); event.stopPropagation(); show(index, true); }
                else if (event.key === "Escape" && openIndex !== null) { event.preventDefault(); event.stopPropagation(); close(true); }
              }}>
              <span className="document-breadcrumb-label">{label}</span>
              {streaming}
              {current && crumb.below.length ? <span className="document-breadcrumb-count" aria-hidden="true">{crumb.below.length}</span> : null}
              <Icon name="chevron" className="document-breadcrumb-chevron" />
            </button>
          </li>;
        })}
      </ol>
      {trailing}
    </nav>
    {open && openIndex !== null ? createPortal(<nav ref={panel} id={panelId} className="document-breadcrumb-menu" aria-label={open.document.id === focusedId ? titleOf(open.document) : open.heading}
      onPointerEnter={cancelTimer} onPointerLeave={leave} onKeyDown={moveFocus}
      onBlur={(event) => {
        if (!bar.current?.contains(event.relatedTarget) && !panel.current?.contains(event.relatedTarget)) close();
      }}>
      {open.document.id === focusedId ? <div className="document-breadcrumb-menu-title">
        <strong title={titleOf(open.document)}>{titleOf(open.document)}</strong>
        {onRename ? <button type="button" className="document-breadcrumb-rename" aria-label={`Rename ${titleOf(open.document)}`} title="Rename document"
          onClick={() => { const id = open.document.id; close(); onRename(id); }}>
          <Icon name="rename" className="document-breadcrumb-action-icon" />
        </button> : null}
      </div> : null}
      <div ref={rows} className="document-breadcrumb-menu-list" onPointerLeave={() => setDetail(null)}>
        {open.below.length ? <>
          <div className="document-breadcrumb-menu-heading">{belowLabel}</div>
          {open.below.map(renderRow)}
        </> : null}
        {open.options.length ? <>
          <div className="document-breadcrumb-menu-heading">{open.heading}</div>
          {open.options.map(renderRow)}
        </> : null}
      </div>
    </nav>, document.body) : null}
    {open && detail && detailDocument ? createPortal(<div id={detailId} role="tooltip" className="document-breadcrumb-detail"
      style={{ top: `${detail.top}px`, left: `${detail.left}px` }}>
      <div className="document-breadcrumb-detail-kind">
        <Icon name={getDocumentKind(detailDocument)} className="document-breadcrumb-icon" />
        <span>{KIND_LABELS[getDocumentKind(detailDocument)]}</span>
        {streamingIds.has(detailDocument.id) ? <span className="document-breadcrumb-streaming"><span className="thread-streaming-dot" aria-hidden="true" />AI writing</span> : null}
      </div>
      <strong className="document-breadcrumb-detail-title">{titleOf(detailDocument)}</strong>
      {detailDocument.branchAnchor?.quote ? <blockquote>“{detailDocument.branchAnchor.quote}”</blockquote> : null}
      <p>{getDocumentPreview(detailDocument, 220)}</p>
      <div className="document-breadcrumb-detail-meta">
        <span>{detailChildren ? `${detailChildren} ${detailChildren === 1 ? "child" : "children"}` : "No children"}</span>
        <span>Edited {formatRelativeTime(detailDocument.updatedAt)}</span>
      </div>
    </div>, document.body) : null}
  </>;
}
