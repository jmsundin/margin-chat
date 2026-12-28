import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ApiError } from "../lib/apiError";
import type { MapExploration } from "../lib/mapExploration";
import { listSavedWalks, readSavedWalk, savedWalkLine, type SavedWalkMeta } from "../lib/exploreWalksApi";
import {
  branchRowIds, exploreSidebarCount, exploreSidebarTrees, openTreeIds, readSavedWalkRoots, searchExploreSidebar, shownSidebarRows,
  sidebarAncestorIds, topicCount, type ExploreSidebarRow, type ExploreSidebarTree, type SavedWalkRoots,
} from "../lib/exploreSidebar";
import { readExplorer } from "../lib/topicExplorer";
import { emptyExploration } from "../lib/mapExploration";
import "./ExploreSidebar.css";

const errorMessage = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;
const browserStorage = () => { try { return window.localStorage; } catch { return undefined; } };
/** A deep branch stops stepping in, so its names keep room on a phone. */
const MAX_INDENT = 6;
const indent = (depth: number) => ({ "--depth": Math.min(depth, MAX_INDENT) } as CSSProperties);
const Chevron = () => <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M9 6l6 6-6 6" /></svg>;
/** Arrows pointing in (fold every branch) or out (unfold them). */
const FoldAllIcon = ({ unfold }: { unfold: boolean }) => <svg aria-hidden="true" viewBox="0 0 24 24">
  {unfold ? <path d="M8 9l4-4 4 4M8 15l4 4 4-4" /> : <path d="M8 5l4 4 4-4M8 19l4-4 4 4" />}
</svg>;
type Folded = Record<string, boolean>;
/** Branches under the starting topic, the ones "fold every branch" folds. */
const innerBranchIds = (tree: ExploreSidebarTree) => branchRowIds(tree.rows.slice(1));

export interface ExploreSidebarProps {
  /** Explore's map: every topic on it is listed, under its starting topic. */
  state: MapExploration;
  /** The topic chosen on the map, marked in the list. */
  selectedId?: string | null;
  /** Starting topics that belong to a saved walk on the account. */
  savedRoots: SavedWalkRoots;
  /** Signed in: the account's saved walks are listed too. */
  userId?: string;
  onAuthExpired?: () => void;
  /** Bumped when a walk is saved, so the list of walks reads again. */
  walksChanged?: number;
  /** Explore itself is closed: the list sits folded under one row until it is opened. */
  folded?: boolean;
  /** Told when the list comes into or goes out of sight, such as when the sidebar's tab is picked. */
  onShownChange?: (shown: boolean) => void;
  onPickTopic(id: string): void;
  /** Puts a saved walk on Explore's map, showing `topicId` when one was picked inside it. */
  onOpenWalk(walk: SavedWalkMeta, topicId?: string): void;
}

/**
 * The sidebar's Explore tab: the topics on Explore's map, one tree per starting topic, and the
 * walks saved on the account. Picking one shows it in Explore. Nothing here is in the vault.
 */
function ExploreSidebar({ state, selectedId, savedRoots, userId, onAuthExpired, walksChanged = 0, folded = false, onShownChange, onPickTopic, onOpenWalk }: ExploreSidebarProps) {
  const ref = useRef<HTMLElement>(null);
  const [shown, setShown] = useState(false);
  const [unfolded, setUnfolded] = useState(false);
  const [query, setQuery] = useState("");
  /** Trees folded or unfolded by hand, or unfolded because a topic in them was chosen; the rest follow `openTreeIds`. */
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  /** Topics under a starting topic whose own branch is folded by hand. */
  const [foldedRows, setFoldedRows] = useState<Folded>({});
  const trees = useMemo(() => exploreSidebarTrees(state), [state]);
  const total = useMemo(() => exploreSidebarCount(trees), [trees]);
  const openByDefault = useMemo(() => openTreeIds(trees, null), [trees]);
  const matches = useMemo(() => searchExploreSidebar(trees, query), [trees, query]);
  const rootLabels = useMemo(() => new Map(trees.map((tree) => [tree.rootId, tree.label])), [trees]);
  /** Saved walks whose starting topic is on this map, to that topic. */
  const walksOnMap = useMemo(() => new Map(Object.entries(savedRoots).filter(([rootId]) => state.items[rootId]).map(([rootId, saved]) => [saved.id, rootId])), [savedRoots, state]);
  const body = !folded || unfolded;

  // The account is asked for walks only while the list can be seen.
  const shownChange = useRef(onShownChange);
  shownChange.current = onShownChange;
  useEffect(() => {
    const element = ref.current;
    const report = (next: boolean) => { setShown(next); shownChange.current?.(next); };
    if (!element || typeof IntersectionObserver === "undefined") { report(true); return; }
    const observer = new IntersectionObserver((entries) => report(entries.some((entry) => entry.isIntersecting)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // The tree holding the topic chosen on the map unfolds, and stays unfolded: a tree never folds unless it is folded by hand.
  const selectedRoot = useMemo(() => selectedId ? trees.find((tree) => tree.rows.some((row) => row.id === selectedId))?.rootId : undefined, [trees, selectedId]);
  useEffect(() => {
    if (selectedRoot) setToggled((current) => current[selectedRoot] === undefined ? { ...current, [selectedRoot]: true } : current);
  }, [selectedRoot]);
  // A topic chosen on the map inside a folded branch unfolds the branches above it, so it can be seen.
  useEffect(() => {
    const tree = selectedId ? trees.find((candidate) => candidate.rootId === selectedRoot) : undefined;
    if (!tree || !selectedId) return;
    const above = sidebarAncestorIds(tree.rows, selectedId);
    setFoldedRows((current) => above.some((id) => current[id]) ? { ...current, ...Object.fromEntries(above.map((id) => [id, false])) } : current);
  }, [selectedId, selectedRoot, trees]);

  const searching = query.trim().length > 0;
  const isOpen = (rootId: string) => toggled[rootId] ?? openByDefault.has(rootId);

  return <section ref={ref} className={`explore-sidebar${folded ? " is-folded" : ""}${folded && unfolded ? " is-unfolded" : ""}`} aria-label="Explored topics" data-graph-ui="true">
    {folded ? <button type="button" className="explore-sidebar-toggle" aria-expanded={unfolded} onClick={() => setUnfolded(!unfolded)}
      title="Topics from Explore. They are kept outside your vault.">
      <Chevron /><strong>Explored topics</strong>{total ? <small>{total}</small> : null}
    </button> : <header className="explore-sidebar-heading">
      <h2>Explored topics</h2>
      <p>{total ? `${topicCount(total)} on this map. ` : ""}Kept outside your vault.</p>
    </header>}
    {body ? <div className="explore-sidebar-scroll">
      {total >= 8 ? <input type="search" className="explore-sidebar-filter" value={query} placeholder="Find an explored topic…" aria-label="Find an explored topic"
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => { if (event.key === "Escape" && query) { event.stopPropagation(); setQuery(""); } }} /> : null}
      {searching ? <ul className="explore-sidebar-list" aria-label="Matching topics">
        {matches.map((row) => <li key={row.id}>
          <button type="button" className="explore-sidebar-topic is-match" aria-current={selectedId === row.id ? "true" : undefined} title={row.detail || row.label} onClick={() => onPickTopic(row.id)}>
            <strong>{row.label}</strong>{row.depth ? <small>from {rootLabels.get(row.rootId) ?? "a starting topic"}</small> : <small>starting topic</small>}
          </button>
        </li>)}
        {!matches.length ? <li><p className="explore-sidebar-note">No explored topic matches.</p></li> : null}
      </ul> : <>
        <h3 className="explore-sidebar-label">On this map</h3>
        {trees.length ? <ul className="explore-sidebar-list">
          {trees.map((tree) => {
            const open = isOpen(tree.rootId), branches = tree.rows.length > 1;
            const inner = innerBranchIds(tree), allFolded = inner.length > 0 && inner.every((id) => foldedRows[id]);
            const foldAll = () => {
              setFoldedRows((current) => ({ ...current, ...Object.fromEntries(inner.map((id) => [id, !allFolded])) }));
              if (!open) setToggled((current) => ({ ...current, [tree.rootId]: true }));
            };
            return <li key={tree.rootId}>
              <div className="explore-sidebar-root">
                {branches ? <button type="button" className="explore-sidebar-fold" aria-expanded={open} aria-label={`${open ? "Fold" : "Unfold"} the topics under ${tree.label}`}
                  onClick={() => setToggled((current) => ({ ...current, [tree.rootId]: !open }))}><Chevron /></button> : <span className="explore-sidebar-fold" aria-hidden="true" />}
                <button type="button" className="explore-sidebar-topic is-root" aria-current={selectedId === tree.rootId ? "true" : undefined} title={tree.rows[0].detail || tree.label} onClick={() => onPickTopic(tree.rootId)}>
                  <strong>{tree.label}</strong>
                  <small>{topicCount(tree.rows.length)} · {savedRoots[tree.rootId] ? "saved to your walks" : "on this device only"}</small>
                </button>
                {inner.length ? <button type="button" className="explore-sidebar-fold-all" onClick={foldAll}
                  aria-label={`${allFolded && open ? "Unfold" : "Fold"} every branch under ${tree.label}`}
                  title={allFolded && open ? "Unfold every branch" : "Fold every branch, so only the topics right under this one show"}>
                  <FoldAllIcon unfold={allFolded && open} />
                </button> : null}
              </div>
              {branches && open ? <BranchRows rows={tree.rows.slice(1)} folded={foldedRows} onFold={(id, fold) => setFoldedRows((current) => ({ ...current, [id]: fold }))}
                selectedId={selectedId} onPick={onPickTopic} /> : null}
            </li>;
          })}
        </ul> : <p className="explore-sidebar-note">Nothing is on the Explore map yet. Topics you explore show up here, and stay out of your vault.</p>}
        {userId ? <SavedWalks userId={userId} onAuthExpired={onAuthExpired} changed={walksChanged} shown={shown} onMap={walksOnMap} onPickTopic={onPickTopic} onOpenWalk={onOpenWalk} /> : null}
      </>}
    </div> : null}
  </section>;
}
const ExploreSidebarMemo = memo(ExploreSidebar);
export default ExploreSidebarMemo;

/** The topics under a starting topic. Each topic with topics under it folds like the starting topic does. */
function BranchRows({ rows, folded, onFold, selectedId, onPick }: {
  rows: readonly ExploreSidebarRow[]; folded: Folded; onFold(id: string, fold: boolean): void; selectedId?: string | null; onPick(id: string): void;
}) {
  return <ul className="explore-sidebar-branch">
    {shownSidebarRows(rows, folded).map((row) => {
      const open = !folded[row.id];
      return <li key={row.id} className="explore-sidebar-row" style={indent(row.depth)}>
        {row.branches ? <button type="button" className="explore-sidebar-fold" aria-expanded={open} aria-label={`${open ? "Fold" : "Unfold"} the topics under ${row.label}`}
          onClick={() => onFold(row.id, open)}><Chevron /></button> : <span className="explore-sidebar-fold" aria-hidden="true" />}
        <button type="button" className="explore-sidebar-topic" aria-current={selectedId === row.id ? "true" : undefined} title={row.detail || row.label} onClick={() => onPick(row.id)}>
          <span>{row.label}</span>
        </button>
      </li>;
    })}
  </ul>;
}

/** A saved walk's topics, which fold on their own. */
function WalkRows({ rows, onPick }: { rows: readonly ExploreSidebarRow[]; onPick(id: string): void }) {
  const [folded, setFolded] = useState<Folded>({});
  return <BranchRows rows={rows} folded={folded} onFold={(id, fold) => setFolded((current) => ({ ...current, [id]: fold }))} onPick={onPick} />;
}

/** The account's saved walks. One on this map shows its starting topic; another is put on the map when picked. */
function SavedWalks({ userId, onAuthExpired, changed, shown, onMap, onPickTopic, onOpenWalk }: {
  userId: string; onAuthExpired?: () => void; changed: number; shown: boolean; onMap: Map<string, string>;
  onPickTopic(id: string): void; onOpenWalk(walk: SavedWalkMeta, topicId?: string): void;
}) {
  const [walks, setWalks] = useState<SavedWalkMeta[] | null>(null);
  const [error, setError] = useState("");
  /** The topics of walks unfolded here, read from the account the first time each is unfolded. */
  const [topics, setTopics] = useState<Record<string, { rows: ExploreSidebarRow[] | null; error?: string }>>({});
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const expired = useRef(onAuthExpired);
  expired.current = onAuthExpired;

  useEffect(() => {
    if (!shown) return;
    const controller = new AbortController();
    listSavedWalks(userId, controller.signal)
      .then((found) => { if (!controller.signal.aborted) { setWalks(found.walks); setError(""); } })
      .catch((reason) => {
        if (controller.signal.aborted) return;
        if (reason instanceof ApiError && reason.statusCode === 401) expired.current?.();
        setError(errorMessage(reason, "Your walks could not be loaded."));
      });
    return () => controller.abort();
  }, [shown, changed, userId]);

  const unfold = (walk: SavedWalkMeta) => {
    // A walk saved again since it was read is read again.
    const key = `${walk.id}:${walk.updatedAt}`;
    const next = !open[key];
    setOpen((current) => ({ ...current, [key]: next }));
    if (!next || topics[key]?.rows) return;
    setTopics((current) => ({ ...current, [key]: { rows: null } }));
    readSavedWalk(userId, walk.id)
      .then((saved) => setTopics((current) => ({ ...current, [key]: { rows: exploreSidebarTrees(saved.exploration).flatMap((tree) => tree.rows) } })))
      .catch((reason) => {
        if (reason instanceof ApiError && reason.statusCode === 401) expired.current?.();
        setTopics((current) => ({ ...current, [key]: { rows: null, error: errorMessage(reason, "That walk could not be opened.") } }));
      });
  };

  return <>
    <h3 className="explore-sidebar-label">Saved walks</h3>
    {error ? <p className="explore-sidebar-note" role="alert">{error}</p> : null}
    {walks === null && !error ? <p className="explore-sidebar-note">Loading your walks…</p> : null}
    {walks && !walks.length ? <p className="explore-sidebar-note">Walks you make are saved on your account, so they open on every device. They are never part of your vault.</p> : null}
    {walks?.length ? <ul className="explore-sidebar-list">
      {walks.map((walk) => {
        const rootId = onMap.get(walk.id);
        const key = `${walk.id}:${walk.updatedAt}`;
        const unfolded = Boolean(open[key]), found = topics[key];
        return <li key={walk.id}>
          <div className="explore-sidebar-root">
            {rootId ? <span className="explore-sidebar-fold" aria-hidden="true" />
              : <button type="button" className="explore-sidebar-fold" aria-expanded={unfolded} aria-label={`${unfolded ? "Fold" : "Unfold"} the topics of the walk ${walk.title}`} onClick={() => unfold(walk)}><Chevron /></button>}
            <button type="button" className="explore-sidebar-topic is-root" title={rootId ? "Show this walk's starting topic in Explore" : "Put this walk on the Explore map. Nothing is added to your vault."}
              onClick={() => { if (rootId) onPickTopic(rootId); else onOpenWalk(walk); }}>
              <strong>{walk.title}</strong>
              <small>{savedWalkLine(walk)}{rootId ? " · on this map" : ""}</small>
            </button>
          </div>
          {!rootId && unfolded ? found?.rows ? <WalkRows rows={found.rows} onPick={(id) => onOpenWalk(walk, id)} /> : <p className="explore-sidebar-note" role={found?.error ? "alert" : undefined}>{found?.error ?? "Loading its topics…"}</p> : null}
        </li>;
      })}
    </ul> : null}
  </>;
}

/**
 * The same list while Explore is closed, read from what Explore keeps on this device. It sits
 * folded under one row; picking a topic opens Explore on it.
 */
export const StoredExploreSidebar = memo(function StoredExploreSidebar({ workspaceKey, userId, onAuthExpired, onPickTopic, onOpenWalk }: {
  workspaceKey: string; userId?: string; onAuthExpired?: () => void;
  onPickTopic(id: string): void; onOpenWalk(walk: SavedWalkMeta, topicId?: string): void;
}) {
  const [shown, setShown] = useState(false);
  // Read when the list comes into sight, so a vault that never opens the tab reads nothing.
  const stored = useMemo<{ state: MapExploration; roots: SavedWalkRoots }>(() => shown
    ? { state: readExplorer(browserStorage(), workspaceKey), roots: readSavedWalkRoots(browserStorage(), workspaceKey) }
    : { state: emptyExploration(), roots: {} }, [shown, workspaceKey]);
  const onShownChange = useCallback((next: boolean) => setShown(next), []);
  return <ExploreSidebarMemo folded state={stored.state} savedRoots={stored.roots} userId={userId} onAuthExpired={onAuthExpired}
    onShownChange={onShownChange} onPickTopic={onPickTopic} onOpenWalk={onOpenWalk} />;
});
