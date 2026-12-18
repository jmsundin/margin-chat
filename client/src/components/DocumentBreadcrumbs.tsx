import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Conversation } from "../types";
import { formatRelativeTime } from "../lib/conversationSearch";
import { getDocumentBreadcrumbs, getDocumentKind, getPresentedParentId, type DocumentKind } from "../lib/documentBreadcrumbs";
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
  // Side documents and margin notes are documents too; only where they show differs.
  main: "Document", side: "Document", branch: "Branch chat", note: "Document",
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
  // The family tree under the page's title starts at the page and can walk into a child or up to a parent.
  const [treeRootId, setTreeRootId] = useState(focusedId);
  const treeList = useRef<HTMLUListElement>(null);
  const [curveYs, setCurveYs] = useState<number[]>([]);
  const swipe = useRef<TreeSwipe | null>(null);
  const treeView = useRef<HTMLDivElement>(null);
  const treeStage = useRef<HTMLDivElement>(null);
  // Set while the tree changes level, so the next layout can fly the chosen node into its new place.
  const arrival = useRef<{ id: string; dir: "in" | "up"; from: DOMRect | null } | null>(null);
  const swallowClick = useRef(false);
  const focusTree = useRef(false);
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
  useEffect(() => { setOpenIndex(null); setDetail(null); setTreeRootId(focusedId); }, [focusedId]);
  useEffect(() => { if (openIndex === null) setTreeRootId(focusedId); }, [openIndex, focusedId]);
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

  const treeRoot = conversations[treeRootId] ?? conversations[focusedId];
  const treeChildren = treeRoot ? childrenByParent.get(treeRoot.id) ?? [] : [];
  const treeParentId = treeRoot ? getPresentedParentId(conversations, treeRoot.id) : null;
  const treePath: Conversation[] = [];
  for (let id = treeParentId; id && conversations[id] && !treePath.some((item) => item.id === id);) {
    treePath.unshift(conversations[id]);
    id = getPresentedParentId(conversations, id);
  }

  useLayoutEffect(() => {
    // Each child hangs from the root on its own curve, ending level with the middle of its row.
    const element = treeList.current;
    if (!element) { setCurveYs((ys) => ys.length ? [] : ys); return; }
    const ys = [...element.children].map((item) => (item as HTMLElement).offsetTop + (item as HTMLElement).offsetHeight / 2);
    setCurveYs((previous) => previous.length === ys.length && previous.every((y, index) => y === ys[index]) ? previous : ys);
  });

  useLayoutEffect(() => {
    // Walking the tree from the keyboard keeps focus in it: on the first child, or on the way back up.
    if (!focusTree.current) return;
    focusTree.current = false;
    // Only the live level: a copy of the old one may still be sliding out beside it.
    const family = treeView.current;
    (family?.querySelector<HTMLElement>(".document-family-row .document-breadcrumb-row-title") ?? family?.querySelector<HTMLElement>(".document-family-up, .document-breadcrumb-rename"))?.focus();
  }, [treeRootId]);

  useLayoutEffect(() => {
    // The new level slides in from the side you swiped toward while the chosen node flies from where it was
    // to where it now sits (a row up into the root's place, or the old root down into its row), then glows.
    const move = arrival.current;
    arrival.current = null;
    const view = treeView.current;
    if (!move || !view) return;
    const target = move.dir === "in" ? view.querySelector<HTMLElement>(".document-family-root")
      : rowWithId(view, move.id);
    const slide = move.dir === "in" ? 56 : -56;
    animate(view, [{ transform: `translateX(${slide}px)` }, { transform: "none" }], TREE_SLIDE);
    if (!target) return;
    if (move.from) {
      const to = target.getBoundingClientRect();
      // The view slides with the same timing, so the node's own path subtracts that slide to fly straight.
      animate(target, [{ transform: `translate(${move.from.left - to.left - slide}px, ${move.from.top - to.top}px)` }, { transform: "none" }], TREE_SLIDE);
    }
    target.classList.remove("is-arrived");
    void target.offsetWidth;
    target.classList.add("is-arrived");
  }, [treeRootId]);

  /** Walks the tree to another level. `from` is the element the chosen node is leaving from on screen. */
  function moveTree(nextRootId: string, dir: "in" | "up", from: Element | null, offset = 0) {
    if (!treeRoot || nextRootId === treeRoot.id) return;
    setDetail(null);
    focusTree.current = globalThis.document.activeElement?.closest(".document-family") != null;
    if (moves()) {
      leaveGhost(dir, offset, dir === "in" ? from : null);
      arrival.current = { id: dir === "in" ? nextRootId : treeRoot.id, dir, from: from?.getBoundingClientRect() ?? null };
    }
    setTreeRootId(nextRootId);
  }
  /** A copy of the level being left slides out and fades, so the old and new levels read as pages side by side. */
  function leaveGhost(dir: "in" | "up", offset: number, chosen: Element | null) {
    const view = treeView.current;
    const stage = treeStage.current;
    if (!view || !stage || typeof view.animate !== "function") return;
    const ghost = view.cloneNode(true) as HTMLElement;
    ghost.removeAttribute("id");
    ghost.setAttribute("aria-hidden", "true");
    ghost.setAttribute("inert", "");
    ghost.classList.add("is-leaving");
    ghost.style.cssText = `top:${view.offsetTop}px;left:${view.offsetLeft}px;width:${view.offsetWidth}px;`;
    // The chosen node lifts out of the old level: it is the one that flies to the new place.
    const id = chosen?.getAttribute("data-breadcrumb-document-id");
    const lifted = dir === "in" && id ? rowWithId(ghost, id)
      : dir === "up" ? ghost.querySelector(".document-family-root") : null;
    if (lifted instanceof HTMLElement) lifted.style.visibility = "hidden";
    ghost.querySelectorAll<HTMLElement>("[style*=transform]").forEach((element) => { element.style.transform = ""; });
    stage.append(ghost);
    const end = offset + (dir === "in" ? -72 : 72);
    // It is gone well before the new level settles, so the two never read as one jumble.
    const run = ghost.animate([{ transform: `translateX(${offset}px)`, opacity: 1 }, { opacity: 0, offset: 0.55 }, { transform: `translateX(${end}px)`, opacity: 0 }],
      { duration: 220, easing: "ease-in", fill: "forwards" });
    run.onfinish = () => ghost.remove();
    setTimeout(() => ghost.remove(), 600);
  }

  /** Into a row: that node becomes the root and its own children hang below it. */
  function treeInto(id: string, from: Element | null) {
    moveTree(id, "in", from);
  }
  function treeUp(offset = 0) {
    if (!treeParentId) return;
    moveTree(treeParentId, "up", treeView.current?.querySelector(".document-family-root") ?? null, offset);
  }
  function treeOpen(id: string) {
    close();
    if (id !== focusedId) onExpand(id);
  }
  function treePointerDown(event: ReactPointerEvent<HTMLElement>, id: string | null) {
    if (event.pointerType === "mouse") return;
    swipe.current = { x: event.clientX, y: event.clientY, id, row: id ? event.currentTarget : null, dir: null, dx: 0 };
  }
  /** The finger drags what it will move: a row slides left toward its inside, the whole level slides right toward its parent. */
  function treePointerMove(event: ReactPointerEvent<HTMLElement>) {
    const start = swipe.current;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!start.dir) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { swipe.current = null; return; }
      if (Math.abs(dx) < 10) return;
      start.dir = dx < 0 && start.id ? "in" : dx > 0 && treeParentId ? "up" : "none";
      start.element = start.dir === "in" ? start.row : treeView.current;
      start.element?.classList.add("is-swiping", `is-swiping-${start.dir}`);
    }
    const element = start.element;
    if (!element) return;
    // Past the point where letting go walks, it moves more slowly, like a spring at its stop.
    const pull = start.dir === "none" ? dx * 0.15 : start.dir === "in" ? -resist(-Math.min(0, dx)) : resist(Math.max(0, dx));
    start.dx = pull;
    element.style.transform = `translateX(${pull}px)`;
    element.classList.toggle("is-swipe-ready", start.dir !== "none" && Math.abs(dx) >= SWIPE_DISTANCE);
  }
  function treePointerUp(event: ReactPointerEvent<HTMLElement>) {
    const start = swipe.current;
    swipe.current = null;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    const element = start.element;
    if (start.dir) swallowClick.current = true;
    const walk = Math.abs(dx) >= SWIPE_DISTANCE && Math.abs(dy) <= Math.abs(dx) * 0.6;
    if (walk && dx < 0 && start.id) {
      treeInto(start.id, start.row);
      settle(element, false);
    } else if (walk && dx > 0 && treeParentId) {
      treeUp(start.dir === "up" ? start.dx : 0);
      settle(element, false);
    } else settle(element, true);
  }
  function treePointerCancel() {
    const start = swipe.current;
    swipe.current = null;
    settle(start?.element ?? null, true);
  }

  function renderTree(phone: boolean) {
    if (!treeRoot) return null;
    const rootTitle = titleOf(treeRoot);
    const rootIsPage = treeRoot.id === focusedId;
    const last = curveYs.length ? curveYs[curveYs.length - 1] : 0;
    return <div className={`document-family${phone ? " is-phone" : ""}`}
      onPointerDown={(event) => treePointerDown(event, null)} onPointerMove={treePointerMove} onPointerUp={treePointerUp} onPointerCancel={treePointerCancel}
      onClickCapture={(event) => { if (swallowClick.current) { swallowClick.current = false; event.preventDefault(); event.stopPropagation(); } }}
      onPointerDownCapture={() => { swallowClick.current = false; }}
      onKeyDown={(event) => { if (event.key === "ArrowLeft" && treeParentId) { event.preventDefault(); event.stopPropagation(); treeUp(); } }}>
      <div ref={treeView} className={`document-family-view${rootIsPage ? "" : " is-walked"}`}>
      {treePath.length ? <button type="button" className="document-family-up" onClick={() => treeUp()}
        aria-label={`Up to ${titleOf(treePath[treePath.length - 1])}`}>
        <Icon name="back" className="document-family-up-icon" />
        <span className="document-family-path">{treePath.map(titleOf).join(" › ")}</span>
      </button> : null}
      <div className="document-breadcrumb-menu-title document-family-root">
        <span className="document-family-root-dot" aria-hidden="true" />
        {rootIsPage ? <strong title={rootTitle}>{rootTitle}</strong>
          : <button type="button" className="document-family-root-open" title={`Go to ${rootTitle}`} onClick={() => treeOpen(treeRoot.id)}><strong>{rootTitle}</strong></button>}
        {onRename && !(phone && rootIsPage) ? <button type="button" className="document-breadcrumb-rename" aria-label={`Rename ${rootTitle}`} title="Rename document"
          onClick={() => { const id = treeRoot.id; close(); onRename(id); }}>
          <Icon name="rename" className="document-breadcrumb-action-icon" />
        </button> : null}
      </div>
      {treeChildren.length ? <div className="document-family-branches">
        <svg className="document-family-curves" aria-hidden="true" width="40" height={Math.max(1, last + 2)}>
          {treeChildren.map((child, index) => {
            const y = curveYs[index];
            if (y === undefined) return null;
            const note = getDocumentKind(child) === "note";
            return <path key={child.id} className={note ? "is-note" : "is-side"}
              d={`M8 0 C 8 ${Math.max(6, y * 0.7)}, 12 ${y}, 30 ${y}`} />;
          })}
        </svg>
        <ul ref={treeList} className="document-family-list">
          {treeChildren.map((child) => renderRow(child, true))}
        </ul>
      </div> : <p className="document-family-empty">Nothing inside yet.</p>}
      </div>
      <div ref={treeStage} className="document-family-stage" aria-hidden="true" />
      <p className="document-family-hint">{phone ? "Tap to open · swipe a row left to see inside · swipe right to go back up" : "Click to open · → looks inside · ← goes up"}</p>
    </div>;
  }

  if (plain) {
    return <nav className="document-breadcrumbs is-plain" aria-label="Focused document path">
      {/* The tree below starts with the page itself, so the path lists only the pages above it. */}
      {crumbs.length > 1 ? <ol className="document-breadcrumbs-list">
        {crumbs.slice(0, -1).map(({ document, ahead }, index) => <li key={document.id} className={`document-breadcrumb${ahead ? " is-ahead" : ""}`}>
          {index ? <span className="document-breadcrumb-separator" aria-hidden="true">›</span> : null}
          <button type="button" className="document-breadcrumb-link" data-breadcrumb-document-id={document.id}
            aria-current={document.id === focusedId ? "page" : undefined} disabled={document.id === focusedId} onClick={() => onExpand(document.id)}>
            <span className="document-breadcrumb-label">{titleOf(document)}</span>
            {streamingIds.has(document.id) ? <span className="document-breadcrumb-streaming" title="AI writing">
              <span className="thread-streaming-dot" aria-hidden="true" /></span> : null}
          </button>
        </li>)}
      </ol> : null}
      <div className="document-breadcrumbs-below">{renderTree(true)}</div>
    </nav>;
  }

  function renderRow(document: Conversation, inTree = false) {
    const title = titleOf(document);
    const inside = inTree ? childrenByParent.get(document.id) ?? [] : [];
    const peek = inside[0];
    const here = document.id === focusedId;
    const onScreen = onScreenIds.has(document.id);
    const minimized = minimizedIds.has(document.id);
    const tag = here ? "Here" : onScreen ? "Open" : minimized ? "Minimized" : null;
    const Row = inTree ? "li" : "div";
    return <Row key={document.id} data-breadcrumb-document-id={document.id}
      className={`document-breadcrumb-row${inTree ? ` document-family-row is-${getDocumentKind(document)}` : ""}${here ? " is-here" : onScreen || minimized ? " is-open" : ""}`}
      onPointerEnter={(event) => { if (event.pointerType === "mouse" && panel.current) showDetail(document.id, event.currentTarget); }}
      onFocus={(event) => { if (panel.current) showDetail(document.id, event.currentTarget); }}
      onPointerDown={inTree ? (event) => { event.stopPropagation(); treePointerDown(event, document.id); } : undefined}
      onPointerMove={inTree ? (event) => { event.stopPropagation(); treePointerMove(event); } : undefined}
      onPointerUp={inTree ? (event) => { event.stopPropagation(); treePointerUp(event); } : undefined}
      onPointerCancel={inTree ? (event) => { event.stopPropagation(); treePointerCancel(); } : undefined}
      onKeyDown={inTree ? (event) => {
        if (event.key === "ArrowRight") { event.preventDefault(); event.stopPropagation(); treeInto(document.id, event.currentTarget); }
        else if (event.key === "ArrowLeft") { event.preventDefault(); event.stopPropagation(); treeUp(); }
      } : undefined}>
      <button type="button" className="document-breadcrumb-row-title" aria-current={here ? "page" : undefined}
        aria-describedby={detail?.id === document.id ? detailId : undefined}
        onClick={() => inTree ? treeOpen(document.id) : choose(document.id, onExpand)}>
        {inTree ? <span className="document-family-mark" aria-hidden="true" /> : <Icon name={getDocumentKind(document)} className="document-breadcrumb-icon" />}
        <span className="document-breadcrumb-row-label">{title}</span>
        {streamingIds.has(document.id) ? <span className="document-breadcrumb-streaming" title="AI writing">
          <span className="thread-streaming-dot" aria-hidden="true" /></span> : null}
        {tag ? <span className={`document-breadcrumb-tag is-${tag.toLowerCase()}`}>{tag}</span> : null}
      </button>
      {peek ? <button type="button" className="document-family-peek" aria-label={`Look inside ${title}: ${titleOf(peek)}${inside.length > 1 ? ` and ${inside.length - 1} more` : ""}`}
        title="Look inside" onClick={(event) => moveTree(peek.id, "in", event.currentTarget)}>
        <span className="document-family-peek-label">{titleOf(peek)}</span>
        {inside.length > 1 ? <span className="document-family-peek-count">+{inside.length - 1}</span> : null}
      </button> : null}
      {inTree && plain ? null : <span className={inTree ? "document-family-actions" : "document-breadcrumb-actions"}><button type="button" className="document-breadcrumb-action" disabled={here}
        aria-label={`Expand ${title} here`} title="Expand here" onClick={() => choose(document.id, onExpand)}>
        <Icon name="expand" className="document-breadcrumb-action-icon" />
      </button>
      <button type="button" className="document-breadcrumb-action" disabled={here}
        aria-label={`Open ${title} beside`} title="Open beside" onClick={() => choose(document.id, onOpenBeside)}>
        <Icon name="beside" className="document-breadcrumb-action-icon" />
      </button></span>}
    </Row>;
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
      <div ref={rows} className="document-breadcrumb-menu-list" onPointerLeave={() => setDetail(null)}>
        {open.document.id === focusedId ? renderTree(false) : null}
        {open.options.length && (open.document.id !== focusedId || treeRoot?.id === focusedId) ? <>
          <div className="document-breadcrumb-menu-heading">{open.heading}</div>
          {open.options.map((option) => renderRow(option))}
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

interface TreeSwipe {
  x: number;
  y: number;
  id: string | null;
  row: HTMLElement | null;
  /** Set once the finger has clearly moved sideways: into a row, up a level, or nowhere to go. */
  dir: "in" | "up" | "none" | null;
  element?: HTMLElement | null;
  dx: number;
}

const SWIPE_DISTANCE = 48;
const TREE_SLIDE: KeyframeAnimationOptions = { duration: 280, easing: "cubic-bezier(.2, .8, .2, 1)" };

function moves() {
  return !globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}
function animate(element: HTMLElement, keyframes: Keyframe[], options: KeyframeAnimationOptions) {
  if (moves() && typeof element.animate === "function") element.animate(keyframes, options);
}
function rowWithId(scope: HTMLElement, id: string) {
  return [...scope.querySelectorAll<HTMLElement>(".document-family-row")].find((row) => row.dataset.breadcrumbDocumentId === id) ?? null;
}
function resist(distance: number) {
  return distance <= SWIPE_DISTANCE ? distance : SWIPE_DISTANCE + (distance - SWIPE_DISTANCE) * 0.35;
}
/** Ends a drag: springs back to place, or just drops the drag styles when the level is about to change. */
function settle(element: HTMLElement | null | undefined, springBack: boolean) {
  if (!element) return;
  element.classList.remove("is-swiping", "is-swiping-in", "is-swiping-up", "is-swiping-none", "is-swipe-ready");
  if (!springBack || typeof element.animate !== "function" || !element.style.transform) { element.style.transform = ""; return; }
  const from = element.style.transform;
  element.style.transform = "";
  element.animate([{ transform: from }, { transform: "none" }], { duration: 220, easing: "cubic-bezier(.2, .8, .2, 1)" });
}
