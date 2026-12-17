import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Conversation } from "../types";
import { getDocumentKind, getPresentedParentId } from "../lib/documentBreadcrumbs";
import { getDocumentWorkspace } from "../lib/documentWorkspace";
import "./FamilyTreeMap.css";

/**
 * Map's Tree layout (thread "Simplify the document and PDF header", board S4): a document on top and
 * everything that grew from it hanging below on Bézier curves, like an outline you can see. Side
 * documents hang on solid green curves with a square mark, notes on dashed amber curves with a round one.
 * Tap a title to go there; the count beside it unfolds the next level; Focus (or a long press, right-click
 * or ⌥-click) makes that document the top of the tree, and the path above it steps back up.
 */
export default function FamilyTreeMap({ conversations, startId, leading, onOpen }: {
  conversations: Record<string, Conversation>;
  /** The document the tree starts on; with none it lists every main document. */
  startId: string | null;
  leading?: ReactNode;
  onOpen: (id: string) => void;
}) {
  const [rootId, setRootId] = useState<string | null>(() => startId && conversations[startId] ? startId : null);
  // Documents whose fold was flipped by hand; the first two levels under the top start unfolded.
  const [flipped, setFlipped] = useState<ReadonlySet<string>>(new Set());
  const root = rootId ? conversations[rootId] : undefined;
  const scroller = useRef<HTMLDivElement>(null);
  // The document last opened from a title in this tree: it opens beside the map, and the tree stays where it is.
  const openedHere = useRef<string | null>(null);
  const shownStart = useRef(startId);
  useEffect(() => {
    // The tree follows the open document: whenever another document is opened (from the sidebar, search,
    // a link, the path…), it becomes the top of the tree. A title tapped here doesn't re-root it.
    if (startId === shownStart.current) return;
    shownStart.current = startId;
    if (!startId || !conversations[startId] || startId === openedHere.current) return;
    openedHere.current = null;
    setRootId(startId);
    setFlipped(new Set());
    scroller.current?.scrollTo({ top: 0 });
  }, [startId, conversations]);
  const openDocument = (id: string) => { openedHere.current = id; onOpen(id); };

  const { byParent, mains } = useMemo(() => {
    const byParent = new Map<string, Conversation[]>();
    const mains: Conversation[] = [];
    const placed = new Set<string>();
    for (const document of Object.values(conversations)) {
      if (document.noteChat || document.parentId) continue;
      mains.push(document);
      // Each family keeps its own order: the order its documents sit in on the page.
      for (const member of getDocumentWorkspace(conversations, document.id).documents) {
        const parentId = getPresentedParentId(conversations, member.id);
        if (!parentId || member.noteChat || placed.has(member.id)) continue;
        placed.add(member.id);
        byParent.set(parentId, [...byParent.get(parentId) ?? [], member]);
      }
    }
    for (const document of Object.values(conversations)) {
      const parentId = getPresentedParentId(conversations, document.id);
      if (!parentId || document.noteChat || placed.has(document.id)) continue;
      placed.add(document.id);
      byParent.set(parentId, [...byParent.get(parentId) ?? [], document]);
    }
    mains.sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
    return { byParent, mains };
  }, [conversations]);

  const path = useMemo(() => {
    const ancestors: Conversation[] = [];
    for (let id = root ? getPresentedParentId(conversations, root.id) : null; id && conversations[id] && !ancestors.some((item) => item.id === id);) {
      ancestors.unshift(conversations[id]);
      id = getPresentedParentId(conversations, id);
    }
    return ancestors;
  }, [conversations, root]);

  const focus = (id: string | null) => { setRootId(id); setFlipped(new Set()); };
  const toggle = (id: string) => setFlipped((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const top = root ? byParent.get(root.id) ?? [] : mains;
  const titleOf = (document: Conversation) => document.title?.trim() || "Untitled";

  return <div className="explore-library is-tree" data-graph-ui="true">
    <nav className="explore-library-crumbs" aria-label="Where you are in the tree">
      {leading}
      {root ? <span><button type="button" onClick={() => focus(null)}>All documents</button><span aria-hidden="true">›</span></span> : null}
      {path.map((document) => <span key={document.id}><button type="button" onClick={() => focus(document.id)}>{titleOf(document)}</button><span aria-hidden="true">›</span></span>)}
      <span className="is-here" aria-current="location">{root ? titleOf(root) : "All documents"}</span>
    </nav>
    <div ref={scroller} className="family-tree-scroll">
      {root ? <div className="family-tree-root">
        <span className="family-tree-root-dot" aria-hidden="true" />
        <button type="button" className="family-tree-root-title" onClick={() => openDocument(root.id)} title={`Go to ${titleOf(root)}`}>{titleOf(root)}</button>
      </div> : null}
      {top.length ? <TreeLevel items={top} depth={root ? 0 : 1} byParent={byParent} flipped={flipped} titleOf={titleOf}
        onOpen={openDocument} onFocus={focus} onToggle={toggle} hangs={Boolean(root)} />
        : <p className="family-tree-empty">{root ? "Nothing inside yet. Side documents and notes you add to it hang here." : "Documents you write show up here."}</p>}
      <p className="family-tree-hint"><span className="family-tree-hint-mouse">Click a title to go there · the count unfolds it · Focus, right-click or ⌥-click puts it on top</span><span className="family-tree-hint-touch">Tap a title to go there · the count unfolds it · Focus or a long press puts it on top</span></p>
    </div>
  </div>;
}

function TreeLevel({ items, depth, byParent, flipped, titleOf, onOpen, onFocus, onToggle, hangs }: {
  items: Conversation[];
  depth: number;
  byParent: ReadonlyMap<string, Conversation[]>;
  flipped: ReadonlySet<string>;
  titleOf: (document: Conversation) => string;
  onOpen: (id: string) => void;
  onFocus: (id: string) => void;
  onToggle: (id: string) => void;
  /** Rows hang from a parent above on curves; the list of main documents has none. */
  hangs: boolean;
}) {
  const list = useRef<HTMLUListElement>(null);
  const [ys, setYs] = useState<number[]>([]);
  const press = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressed = useRef(false);

  useLayoutEffect(() => {
    // Every curve ends level with the middle of its own row, wherever unfolded levels above pushed it.
    const element = list.current;
    if (!element || !hangs) return;
    const next = [...element.children].map((item) => {
      const row = (item as HTMLElement).querySelector<HTMLElement>(":scope > .family-tree-row");
      // The level is the rows' offset parent, so a row's offsetTop is already measured from the level's top.
      return row ? row.offsetTop + row.offsetHeight / 2 : (item as HTMLElement).offsetTop + 16;
    });
    setYs((previous) => previous.length === next.length && previous.every((y, index) => y === next[index]) ? previous : next);
  });

  const endPress = () => { if (press.current) clearTimeout(press.current); press.current = null; };
  const last = ys.length ? ys[ys.length - 1] : 0;
  return <div className={`family-tree-level${hangs ? " is-hanging" : ""}`}>
    {hangs ? <svg className="family-tree-curves" aria-hidden="true" width="36" height={Math.max(1, last + 2)}>
      {items.map((item, index) => ys[index] === undefined ? null
        : <path key={item.id} className={getDocumentKind(item) === "note" ? "is-note" : "is-side"}
          d={`M8 0 C 8 ${Math.max(6, ys[index] * 0.7)}, 12 ${ys[index]}, 30 ${ys[index]}`} />)}
    </svg> : null}
    <ul ref={list} className="family-tree-list">
      {items.map((item) => {
        const children = byParent.get(item.id) ?? [];
        const open = children.length > 0 && ((depth < 1) !== flipped.has(item.id));
        const title = titleOf(item);
        return <li key={item.id} className={`family-tree-item is-${getDocumentKind(item)}`} data-tree-document-id={item.id}>
          <div className="family-tree-row" onContextMenu={(event) => { event.preventDefault(); onFocus(item.id); }}>
            <span className="family-tree-mark" aria-hidden="true" />
            <button type="button" className="family-tree-title" title={title}
              onPointerDown={(event) => {
                if (event.pointerType !== "touch") return;
                pressed.current = false;
                endPress();
                press.current = setTimeout(() => { pressed.current = true; onFocus(item.id); }, 500);
              }}
              onPointerUp={endPress} onPointerLeave={endPress} onPointerCancel={endPress}
              onClick={(event) => {
                if (pressed.current) { pressed.current = false; return; }
                if (event.altKey) onFocus(item.id); else onOpen(item.id);
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowRight" && children.length && !open) { event.preventDefault(); onToggle(item.id); }
                else if (event.key === "ArrowLeft" && open) { event.preventDefault(); onToggle(item.id); }
              }}>{title}</button>
            {children.length ? <button type="button" className="family-tree-count" aria-expanded={open}
              aria-label={`${open ? "Fold" : "Unfold"} ${title}: ${children.length} inside`} onClick={() => onToggle(item.id)}>
              {children.length} {open ? "▾" : "▸"}
            </button> : null}
            <button type="button" className="family-tree-focus" aria-label={`Put ${title} on top`} title="Focus: put it on top" onClick={() => onFocus(item.id)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /><circle cx="12" cy="12" r="2.5" /></svg>
            </button>
          </div>
          {open ? <TreeLevel items={children} depth={depth + 1} byParent={byParent} flipped={flipped} titleOf={titleOf}
            onOpen={onOpen} onFocus={onFocus} onToggle={onToggle} hangs /> : null}
        </li>;
      })}
    </ul>
  </div>;
}
