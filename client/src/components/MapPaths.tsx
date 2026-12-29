import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import DismissibleDetails from "./DismissibleDetails";
import StatusMark, { NEXT_ROADMAP_STATUS, ROADMAP_STATUSES } from "./RoadmapStatusMark";
import type { MapOverlayContext } from "./ConversationGraphView";
import { ROADMAP_STATUS_LABELS, roadmapDraftLink, type RoadmapChange } from "../lib/roadmap";
import { waitingPathDraft, type MapPath, type MapPathStep, type MapPathSummary } from "../lib/mapPaths";
import type { AgentProgress } from "../lib/useChatStreams";
import type { AgentRoadmapProposal, Conversation, RoadmapStatus } from "../types";
import "./MapPaths.css";

/** What the Map needs from the workspace to show, make and change paths. */
export interface MapPathActions {
  /** A new path through these documents, in order; returns its id, or an error. */
  onCreatePath(title: string, docIds: string[]): { id: string } | { error: string };
  /**
   * A new roadmap with several stages (a public roadmap added to the vault). A lesson with `docId` points at
   * that note; any other is kept in the roadmap's own page, under a heading with its notes.
   */
  onCreateCourse?(title: string, stages: { title: string; lessons: { docId?: string; title: string; notes?: string; optional?: boolean; status?: RoadmapStatus }[] }[]): { id: string } | { error: string };
  /** A new path note that AI drafts from a goal or a link; returns its id, or an error. */
  onDraftPath(goal: string): { id: string } | { error: string };
  /** Ask AI to change a path as the user describes (add, remove, reorder, rename steps); returns why it couldn't start, or null. */
  onRevisePath?(pathId: string, request: string): string | null;
  /** One edit to a path; returns why it was refused, or null. */
  onChange(pathId: string, change: RoadmapChange): string | null;
  /** Explain a step with AI, or Dive deeper (the step becomes a path of its own); returns why it couldn't start, or null. */
  /** `context` says where an explained lesson sits in its roadmap. AI writes only when asked here: opening a lesson never starts it. */
  onStepAI(pathId: string, docId: string, action: "explain" | "deeper", context?: string): string | null;
  /** `docId` is the step as the path names it; a step kept in the roadmap's page becomes a document first. */
  /** A stage opens its heading in the roadmap's own page. */
  onOpenStage?(pathId: string, stageId: string): void;
  /** Make a step kept in the roadmap's page a document of its own; returns its id, or an error. */
  onMakeDocument?(pathId: string, stepId: string): { id: string } | { error: string };
  /** What folding would do: how many of the roadmap's lesson documents were never written in, of how many, and why the rest stay. */
  onPlanFold?(pathId: string): RoadmapFoldCount;
  /** Fold the lessons that were never written in back into headings in the roadmap's page; returns why it couldn't, or null. */
  onFold?(pathId: string): string | null;
  /** Keep or discard the path AI drafted; returns why it couldn't, or null. Drafts are kept on their own, so this is for older callers. */
  onDraftDecision(pathId: string, messageId: string, proposalId: string, action: "approve" | "dismiss"): string | null;
  onStopDraft(pathId: string): void;
  /** Documents AI is writing in now. */
  writingIds: Record<string, unknown>;
  progress: Record<string, AgentProgress | undefined>;
  /** Download steps' documents that are still only in the cloud. */
  onLoadDocuments?(ids: string[]): void;
}

export interface RoadmapFoldCount {
  /** Lesson documents that were never written in, and how many of the roadmap's steps are documents. */
  fold: number; of: number;
  /** Untouched stage index documents that would go too. */
  stages: number;
  /** Documents that stay: ones with something of the user's in them, and ones something else points at. */
  written: number; linked: number;
}

/** What the fold confirmation says, from the count. */
export function foldSummary(count: RoadmapFoldCount): string {
  if (!count.fold && !count.stages) {
    return count.of ? "Every lesson that is a document here has something of yours in it, or is linked from somewhere else, so nothing would be folded." : "This roadmap has no lesson documents to fold.";
  }
  const stays = [count.written ? `${count.written} you wrote in` : "", count.linked ? `${count.linked} that something else links to or that you had before` : ""].filter(Boolean).join(" and ");
  return `${count.fold} of ${count.of} lesson${count.of === 1 ? "" : "s"} ${count.fold === 1 ? "was" : "were"} never written in. ${count.fold === 1 ? "It becomes a heading" : "They become headings"} in this roadmap's page, with ${count.fold === 1 ? "its" : "their"} text under ${count.fold === 1 ? "it" : "them"}, and ${count.fold === 1 ? "its document is" : "their documents are"} removed.${count.stages ? ` ${count.stages} untouched stage index${count.stages === 1 ? "" : "es"} ${count.stages === 1 ? "goes" : "go"} too.` : ""}${stays ? ` Staying as documents: ${stays}.` : ""} Progress and prerequisites stay.`;
}

const PathIcon = () => <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="18.5" r="2.4" /><circle cx="19" cy="5.5" r="2.4" /><path d="M7.2 17.2C14 15 9 9.5 16.8 6.8" /></svg>;

/**
 * The roadmap's name in Learn's header, as a menu: switch to another roadmap, see them all, change this
 * one with AI, or start one. It names the roadmap on screen, so it never reads as a switch left on.
 */
export function MapPathsMenu({ paths, activeId, nameShownElsewhere = false, actionsOnly = false, onPick, onNew, onDraft, onRevise, onShowAll, publicTopics = false, onPlanFold, onFold }: {
  /** Fold lessons back in: offered when the roadmap on screen still has lessons that are documents. */
  onPlanFold?(): RoadmapFoldCount;
  onFold?(): string | null;
  /** No list of roadmaps to switch between (the roadmap follows the note you're on): just change it or start one. */
  actionsOnly?: boolean;
  /** Public roadmaps: lessons are public topics, and drafts come from a goal (no links). */
  publicTopics?: boolean;
  paths: MapPathSummary[];
  activeId: string | null;
  /** The roadmap's name is already on screen (Learn's header), so the button just says Roadmaps. */
  nameShownElsewhere?: boolean;
  onPick(id: string | null): void;
  onNew(): void;
  onDraft(goal: string): string | null;
  /** Change the roadmap that's on with AI; absent when none is on or AI can't change it. */
  onRevise?(request: string): string | null;
  /** Every roadmap as tiles (Tile view's Roadmaps tab). */
  onShowAll?(): void;
}) {
  const [drafting, setDrafting] = useState<false | "new" | "change">(false);
  const [folding, setFolding] = useState<RoadmapFoldCount | null>(null);
  const [goal, setGoal] = useState("");
  const [error, setError] = useState<string | null>(null);
  const active = paths.find((path) => path.id === activeId);
  const close = (element: HTMLElement) => { element.closest("details")?.removeAttribute("open"); setDrafting(false); setFolding(null); setError(null); };
  const link = roadmapDraftLink(goal);
  return <DismissibleDetails className={`map-paths-menu${active && !actionsOnly ? " is-title" : ""}`} onToggle={(event) => { if (!event.currentTarget.open) { setDrafting(false); setFolding(null); setError(null); } }}>
    {actionsOnly ? <summary className="map-paths-ai" aria-label="Change this roadmap or start a new one" title="Change this roadmap with AI, or start a new one">
      <span aria-hidden="true">✦</span>
    </summary> : <summary aria-label={active ? `Roadmap: ${active.name}. Switch or change roadmaps` : "Roadmaps"} title={active ? "Switch to another roadmap, or change this one" : "Roadmaps"}>
      {active ? null : <PathIcon />}<span>{active && !nameShownElsewhere ? active.name : "Roadmaps"}</span>
      <svg className="map-paths-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
    </summary>}
    <div role="menu">
      {folding && onFold ? <form className="map-paths-draft" onSubmit={(event) => {
        event.preventDefault();
        const reason = onFold();
        if (reason) { setError(reason); return; }
        close(event.currentTarget);
      }}>
        <label>Fold lessons back in</label>
        <small>{foldSummary(folding)}</small>
        {folding.fold || folding.stages ? <small>Nothing you wrote is touched, and Undo brings every document back.</small> : null}
        {error ? <p role="alert">{error}</p> : null}
        <div>{folding.fold || folding.stages ? <button type="submit">Fold {folding.fold} lesson{folding.fold === 1 ? "" : "s"}</button> : null}
          <button type="button" onClick={() => { setFolding(null); setError(null); }}>Back</button></div>
      </form> : drafting === "change" && active && onRevise ? <form className="map-paths-draft" onSubmit={(event) => {
        event.preventDefault();
        const reason = onRevise(goal);
        if (reason) { setError(reason); return; }
        setGoal(""); close(event.currentTarget);
      }}>
        <label htmlFor="map-paths-change">How should “{active.name}” change?</label>
        <input id="map-paths-change" autoFocus value={goal} onChange={(event) => setGoal(event.target.value)} placeholder="Add a stage on testing, drop the basics I know…" />
        <small>AI reads the roadmap and changes it. Your progress stays, and you can undo it.</small>
        {error ? <p role="alert">{error}</p> : null}
        <div><button type="submit" disabled={!goal.trim()}>Change roadmap</button><button type="button" onClick={() => { setDrafting(false); setError(null); }}>Back</button></div>
      </form> : drafting ? <form className="map-paths-draft" onSubmit={(event) => {
        event.preventDefault();
        const reason = onDraft(goal);
        if (reason) { setError(reason); return; }
        setGoal(""); close(event.currentTarget);
      }}>
        <label htmlFor="map-paths-goal">{publicTopics ? "What do you want to learn?" : "What do you want to learn? A goal, or a link to a roadmap or article."}</label>
        <input id="map-paths-goal" autoFocus maxLength={publicTopics ? 300 : undefined} value={goal} onChange={(event) => setGoal(event.target.value)} placeholder={publicTopics ? "How vaccines train the immune system" : "Lower my ApoB, or https://roadmap.sh/…"} />
        <small>{publicTopics ? "AI builds a roadmap of public topics. Everyone exploring Public can see it." : link ? "AI reads the page and builds a path from it, reusing notes you have." : "AI builds a path from your notes, and adds notes for what's missing."}</small>
        {error ? <p role="alert">{error}</p> : null}
        <div><button type="submit" disabled={!goal.trim()}>Draft roadmap</button><button type="button" onClick={() => { setDrafting(false); setError(null); }}>Back</button></div>
      </form> : <>
        {actionsOnly ? null : paths.length ? paths.map((path) => <button key={path.id} type="button" role="menuitemradio" aria-checked={path.id === activeId}
          onClick={(event) => { close(event.currentTarget); onPick(path.id === activeId ? null : path.id); }}>
          <PathIcon /><span>{path.name}</span><em>{path.finished}/{path.total}</em>
        </button>) : <p className="map-paths-empty">{publicTopics ? "No one has shared a roadmap yet." : "A roadmap is a path through your notes: steps in order, with what each needs first."}</p>}
        {actionsOnly ? null : <hr />}
        {onShowAll && !actionsOnly ? <button type="button" role="menuitem" onClick={(event) => { close(event.currentTarget); onShowAll(); }}>All roadmaps</button> : null}
        <button type="button" role="menuitem" onClick={(event) => { close(event.currentTarget); onNew(); }}>{publicTopics ? "+ New roadmap: tap topics in order" : "+ New roadmap: click notes in order"}</button>
        {active && onRevise ? <button type="button" role="menuitem" onClick={() => { setGoal(""); setDrafting("change"); }}>✦ Change this roadmap with AI…</button> : null}
        {active && onPlanFold && onFold ? <button type="button" role="menuitem" title="Lessons you never wrote in become headings in this roadmap's page, and their documents are removed"
          onClick={() => { setError(null); setFolding(onPlanFold()); }}>Fold lessons back in…</button> : null}
        <button type="button" role="menuitem" onClick={() => { setGoal(""); setDrafting("new"); }}>✦ Draft a roadmap with AI…</button>
      </>}
    </div>
  </DismissibleDetails>;
}

type Box = { x: number; y: number; width: number; height: number };
const center = (box: Box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
/** Where the line from a box's centre toward a point leaves the box. */
function edgePoint(box: Box, toward: { x: number; y: number }, pad = 4) {
  const c = center(box), dx = toward.x - c.x, dy = toward.y - c.y;
  const scale = Math.min(Math.abs((box.width / 2 + pad) / (dx || 1e-6)), Math.abs((box.height / 2 + pad) / (dy || 1e-6)));
  return { x: c.x + dx * scale, y: c.y + dy * scale };
}

/** The active path drawn over the map: numbered steps with their status, and "needs first" arrows. */
export function MapPathLayer({ context, path, currentDocId }: { context: MapOverlayContext; path: MapPath; currentDocId: string | null }) {
  const boxes = new Map<string, Box>();
  const dots = new Set<string>();
  for (const step of path.steps) {
    const dot = context.dotBox?.(step.docId);
    const box = dot ?? context.nodeBox(step.docId);
    if (dot) dots.add(step.docId);
    if (box) boxes.set(step.docId, box);
  }
  const touches = (docId: string) => currentDocId === docId;
  return <div className="map-path-layer" aria-hidden="true">
    <svg width={context.size.width} height={context.size.height}>
      <defs>
        <marker id="map-path-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" /></marker>
        <marker id="map-path-arrow-on" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" /></marker>
      </defs>
      {path.arrows.map(({ from, to }) => {
        const a = boxes.get(from), b = boxes.get(to);
        if (!a || !b) return null;
        const p1 = edgePoint(a, center(b)), p2 = edgePoint(b, center(a));
        const mx = (p1.x + p2.x) / 2, my = (p1.y + p2.y) / 2, bend = 0.12;
        const on = touches(from) || touches(to);
        return <path key={`${from}>${to}`} className={on ? "is-on" : undefined} markerEnd={`url(#${on ? "map-path-arrow-on" : "map-path-arrow"})`}
          d={`M${p1.x},${p1.y} Q${mx - (p2.y - p1.y) * bend},${my + (p2.x - p1.x) * bend} ${p2.x},${p2.y}`} />;
      })}
    </svg>
    {path.steps.map((step) => {
      const box = boxes.get(step.docId);
      if (!box) return null;
      return <span key={step.docId} className={`map-path-badge is-${step.status}${step.docId === currentDocId ? " is-current" : ""}${step.docId === path.nextUpDocId ? " is-next" : ""}`}
        style={dots.has(step.docId) ? { left: box.x - 6, top: box.y - 6 } : { left: box.x, top: box.y }}>{step.status === "done" ? "✓" : step.number}</span>;
    })}
  </div>;
}

/** With no roadmap on, each roadmap wears a small flag at its first step: its name and progress. Click to turn it on. */
export function MapRoadmapFlags({ context, starts, onPick }: { context: MapOverlayContext; starts: (MapPathSummary & { docId: string })[]; onPick(id: string): void }) {
  // Zoomed out to themes or topics, notes are not shown, so neither are the flags that mark them.
  if (context.zoomedOut) return null;
  const used = new Set<string>();
  return <div className="map-roadmap-flags" data-graph-ui="true">
    {starts.map((start) => {
      const box = context.dotBox?.(start.docId) ?? context.nodeBox(start.docId);
      if (!box || box.x + box.width < 0 || box.y < 0 || box.x > context.size.width || box.y > context.size.height) return null;
      // Two roadmaps starting at the same note stack their flags.
      let offset = 0;
      while (used.has(`${start.docId}:${offset}`)) offset += 1;
      used.add(`${start.docId}:${offset}`);
      return <button key={start.id} type="button" className="map-roadmap-flag" title={`Turn on the roadmap “${start.name}”`}
        style={{ left: box.x + Math.min(box.width / 2, 10), top: box.y - 26 - offset * 24 }} onClick={() => onPick(start.id)}>
        <PathIcon /><span>{start.name}</span>
      </button>;
    })}
  </div>;
}

/** Making a path by hand: every note on screen can be clicked to add it as the next step. */
export function MapPathPicker({ context, ids, picked, onToggle }: { context: MapOverlayContext; ids: string[]; picked: string[]; onToggle(id: string): void }) {
  const targets: { id: string; box: Box }[] = [];
  for (const id of ids) {
    const box = context.dotBox?.(id) ?? context.nodeBox(id);
    if (!box || box.x + box.width < 0 || box.y + box.height < 0 || box.x > context.size.width || box.y > context.size.height) continue;
    targets.push({ id, box });
    if (targets.length > 600) break;
  }
  return <div className="map-path-picker">
    {targets.map(({ id, box }) => {
      const index = picked.indexOf(id);
      const pad = box.width < 20 ? 8 : 0;
      return <button key={id} type="button" className={index >= 0 ? "is-picked" : undefined} aria-pressed={index >= 0}
        style={{ left: box.x - pad, top: box.y - pad, width: box.width + pad * 2, height: box.height + pad * 2 }}
        onClick={() => onToggle(id)}>{index >= 0 ? <span>{index + 1}</span> : null}</button>;
    })}
  </div>;
}

export function MapPathPickBanner({ count, onCancel, onDone, topics = false, minimum = 1, busy = false }: { count: number; onCancel(): void; onDone(title: string): void;
  /** Picking public topics (a roadmap shared from Explore) rather than your notes. */
  topics?: boolean; minimum?: number; busy?: boolean }) {
  const [title, setTitle] = useState("");
  const things = topics ? "topics" : "notes";
  return <form className="map-path-pick-banner" data-graph-ui="true" onSubmit={(event) => { event.preventDefault(); if (count >= minimum && !busy) onDone(title.trim() || (topics ? "" : "New roadmap")); }}>
    <span>{count ? `${count} step${count === 1 ? "" : "s"}. ${topics ? "Tap" : "Click"} more ${things}, or ${topics ? "tap" : "click"} one again to take it out.` : `${topics ? "Tap" : "Click"} ${things} in the order you want to learn them.${topics ? " Everyone can follow the finished roadmap." : ""}`}</span>
    <input aria-label="Roadmap name" placeholder="Name the roadmap" maxLength={topics ? 120 : undefined} value={title} onChange={(event) => setTitle(event.target.value)} />
    <button type="button" onClick={onCancel}>Cancel</button>
    <button type="submit" className="is-primary" disabled={count < minimum || busy}>{topics ? "Share roadmap" : "Make roadmap"}</button>
  </form>;
}

/**
 * The path bar at the bottom of the map: progress, ‹ step ›, Map | List and ✕,
 * with the current step's strip above it (status, needs first, unlocks, AI).
 */
export function MapPathBar({ path, trail, conversations, currentDocId, actions, message, inCourse = false, stepHidden = false, stepSlot = null, onStep, onClose, onOpenNote, onOpenStep, onGoIn, onGoTo, onMessage, onHideStep }: {
  path: MapPath;
  /** Paths this one was gone into from, outermost first. */
  trail: MapPathSummary[];
  conversations: Record<string, Conversation>;
  currentDocId: string | null;
  actions: MapPathActions;
  message: string | null;
  /** Learn shows the name, progress, every lesson and the step strip itself (docked in its header), so only messages float. */
  inCourse?: boolean;
  /** The step strip was closed for the current step. */
  stepHidden?: boolean;
  /**
   * On a phone, the bar between the map and the document below it. The step's controls go there, beside the page
   * they belong to, and the map keeps only a small pill with the roadmap's progress and ×.
   */
  stepSlot?: HTMLElement | null;
  onStep(docId: string): void;
  onClose(): void;
  onOpenNote(): void;
  onOpenStep(docId: string): void;
  onGoIn(pathId: string): void;
  onGoTo(pathId: string): void;
  onMessage(text: string | null): void;
  onHideStep(): void;
}) {
  const step = path.steps.find((item) => item.docId === currentDocId) ?? null;
  const index = step ? path.steps.indexOf(step) : -1;
  const shown = step ?? path.steps.find((item) => item.docId === path.nextUpDocId) ?? null;
  const pathNote = conversations[path.id];
  const progress = actions.progress[path.id];
  const draft = useMemo(() => pathNote ? waitingPathDraft(pathNote) : null, [pathNote]);
  const drafting = Boolean(actions.writingIds[path.id]);
  const percent = path.total ? Math.round((path.finished / path.total) * 100) : 0;
  const inSheet = Boolean(stepSlot) && !inCourse;

  return <div className={`map-path-dock${inSheet ? " is-in-sheet" : ""}`} data-graph-ui="true">
    {!inCourse && (drafting || draft) ? <div className="map-path-draft" role="status" aria-live="polite">
      {draft && !drafting ? <>
        <span className="map-path-spinner" aria-hidden="true" />
        <span>{draft.proposal.revise ? `Changing “${path.name}”…` : <>Adding {draftSize(draft.proposal)} to “{path.name}”…</>}</span>
      </> : <>
        <span className="map-path-spinner" aria-hidden="true" />
        <span>{progress?.label || (progress?.roadmapDraft ? `Drafting: ${progress.roadmapDraft.stages.reduce((sum, stage) => sum + stage.steps.length, 0)} steps so far…` : "AI is drafting this path…")}</span>
        <button type="button" onClick={() => actions.onStopDraft(path.id)}>Stop</button>
      </>}
    </div> : null}
    {inSheet && stepSlot ? createPortal(<MapPathSheetStep path={path} step={step} index={index} shown={shown} conversations={conversations} actions={actions}
      onStep={(docId) => { onStep(docId); onOpenStep(docId); }} onGoIn={onGoIn} onOpenNote={onOpenNote} onMessage={onMessage} />, stepSlot) : null}
    {inSheet ? <div className="map-path-pill" role="toolbar" aria-label={`Roadmap: ${path.name}`}>
      <button type="button" onClick={onOpenNote} title={`Open “${path.name}”`}>Roadmap · {path.finished}/{path.total}</button>
      <button type="button" className="map-path-close" aria-label="Turn the roadmap off" title="Turn the roadmap off" onClick={onClose}>×</button>
    </div> : null}
    {step && !inCourse && !inSheet && !stepHidden ? <MapPathStepStrip path={path} step={step} conversations={conversations} actions={actions}
      onStep={onStep} onOpenStep={onOpenStep} onGoIn={onGoIn} onMessage={onMessage} onHide={onHideStep} /> : null}
    {message ? <p className="map-path-message" role="status">{message}<button type="button" aria-label="Dismiss" onClick={() => onMessage(null)}>×</button></p> : null}
    {inCourse || inSheet ? null : <div className="map-path-bar" role="toolbar" aria-label={`Roadmap: ${path.name}`}>
      <span className="map-path-name">
        <PathIcon />
        {trail.map((item) => <button key={item.id} type="button" className="is-crumb" onClick={() => onGoTo(item.id)}>{item.name} ›</button>)}
        <button type="button" onClick={onOpenNote} title="Open the roadmap's own page">{path.name}</button>
      </span>
      <span className="map-path-meter" aria-hidden="true"><span style={{ width: `${percent}%` }} /></span>
      <span className="map-path-count">{path.finished}/{path.total}</span>
      <span className="map-path-stepper">
        <button type="button" aria-label="Previous step" disabled={!path.steps.length || index === 0} onClick={() => onStep(path.steps[Math.max(0, index - 1)]?.docId ?? path.steps[0].docId)}>‹</button>
        <button type="button" className="map-path-current" disabled={!shown} onClick={() => shown && onStep(shown.docId)}>
          {step ? `${index + 1}. ${step.title}` : shown ? `Next up: ${shown.title}` : path.steps.length ? "All done" : "No steps yet"}
        </button>
        <button type="button" aria-label="Next step" disabled={!path.steps.length || index === path.steps.length - 1} onClick={() => onStep(path.steps[index < 0 ? 0 : index + 1]?.docId)}>›</button>
      </span>
      <button type="button" className="map-path-close" aria-label="Turn the roadmap off" title="Turn the roadmap off" onClick={onClose}>×</button>
    </div>}
  </div>;
}

/**
 * The step's controls on a phone, in the bar above the document: status (tap to step through), where it sits,
 * ‹ › and ⋯ with AI and Optional. Needs first and Unlocks are left to the map's lines, and Open is gone because
 * the step's page is right below: ‹ › open the step they go to there, so the bar always names the page under it.
 */
function MapPathSheetStep({ path, step, index, shown, conversations, actions, onStep, onGoIn, onOpenNote, onMessage }: {
  path: MapPath;
  step: MapPathStep | null;
  index: number;
  shown: MapPathStep | null;
  conversations: Record<string, Conversation>;
  actions: MapPathActions;
  onStep(docId: string): void;
  onGoIn(pathId: string): void;
  onOpenNote(): void;
  onMessage(text: string | null): void;
}) {
  const run = (reason: string | null) => onMessage(reason);
  const close = (element: HTMLElement) => element.closest("details")?.removeAttribute("open");
  const writing = step ? Boolean(actions.writingIds[step.docId]) : false;
  const stepIsPath = step ? step.docId !== path.id && conversations[step.docId]?.nodeType === "roadmap" : false;
  const count = path.steps.length;
  const next = step ? NEXT_ROADMAP_STATUS[step.status] : null;
  return <div className="map-path-sheet-step" role="group" aria-label={step ? `Step ${index + 1} of ${count}: ${step.title}` : `Roadmap: ${path.name}`}
    data-graph-ui="true" onPointerDown={(event) => event.stopPropagation()}>
    {step && next ? <button type="button" className="map-path-sheet-status" aria-label={`${ROADMAP_STATUS_LABELS[step.status]}. Mark as ${ROADMAP_STATUS_LABELS[next]}`}
      title={`${ROADMAP_STATUS_LABELS[step.status]} (tap for ${ROADMAP_STATUS_LABELS[next]})`}
      onClick={() => run(actions.onChange(path.id, { kind: "status", nodeId: step.nodeId, status: next }))}><StatusMark status={step.status} /></button> : null}
    <button type="button" className="map-path-sheet-label" disabled={!shown || Boolean(step)} title={step ? `${step.stageTitle}: ${step.title}` : undefined}
      onClick={() => shown && onStep(shown.docId)}>
      {step ? `Step ${index + 1} of ${count}` : shown ? `Next up: ${shown.title}` : count ? "All done" : "No steps yet"}
    </button>
    <button type="button" className="map-path-sheet-arrow" aria-label="Previous step" disabled={!count || index === 0}
      onClick={() => onStep(path.steps[Math.max(0, index - 1)]?.docId ?? path.steps[0].docId)}>‹</button>
    <button type="button" className="map-path-sheet-arrow" aria-label="Next step" disabled={!count || index === count - 1}
      onClick={() => onStep(path.steps[index < 0 ? 0 : index + 1]?.docId)}>›</button>
    <DismissibleDetails className="map-path-sheet-more">
      <summary aria-label={step ? "More for this step" : "More for this roadmap"} title="More">
        <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="3.5" cy="8" r="1.2" /><circle cx="8" cy="8" r="1.2" /><circle cx="12.5" cy="8" r="1.2" /></svg>
      </summary>
      <div role="menu">
        {step ? <>
          <button type="button" role="menuitem" disabled={writing} onClick={(event) => { close(event.currentTarget); run(actions.onStepAI(path.id, step.docId, "explain", lessonContext(path, step))); }}>
            {writing ? "AI is writing…" : "✦ Explain this step"}</button>
          {stepIsPath ? <button type="button" role="menuitem" onClick={(event) => { close(event.currentTarget); onGoIn(step.docId); }}>Go into its roadmap ›</button>
            : <button type="button" role="menuitem" onClick={(event) => {
              close(event.currentTarget);
              const reason = actions.onStepAI(path.id, step.docId, "deeper");
              run(reason ?? "AI is breaking this step into a path of its own. When it's done, Go into its path.");
            }}>↘ Dive deeper</button>}
          {step.inPage && actions.onMakeDocument ? <button type="button" role="menuitem" onClick={(event) => {
            close(event.currentTarget);
            const made = actions.onMakeDocument!(path.id, step.docId); run("error" in made ? made.error : null);
          }}>Make this a document</button> : null}
          <label className="map-path-sheet-optional" title="Optional lessons are drawn dashed and never marked next">
            <input type="checkbox" checked={step.optional} onChange={(event) => run(actions.onChange(path.id, { kind: "optional", nodeId: step.nodeId, optional: event.target.checked }))} /> Optional step
          </label>
          <hr />
        </> : null}
        <button type="button" role="menuitem" onClick={(event) => { close(event.currentTarget); onOpenNote(); }}>Open “{path.name}”</button>
      </div>
    </DismissibleDetails>
  </div>;
}

/**
 * The lesson you're on: its status, what it needs first and unlocks, and AI. In Learn it is docked in
 * the course's header, so it never covers a lesson; on the map it sits above the path bar. × puts it away.
 */
export function MapPathStepStrip({ path, step, conversations, actions, docked = false, inline = false, onStep, onOpenStep, onGoIn, onMessage, onHide }: {
  /** In the Roadmap layout's one header row: just status, Optional, Explain and Dive deeper (the lesson is lit in the course). */
  inline?: boolean;
  path: MapPath;
  step: MapPathStep;
  conversations: Record<string, Conversation>;
  actions: MapPathActions;
  /** Docked in the course header: the lesson is already open beside, so there is no Open. */
  docked?: boolean;
  onStep(docId: string): void;
  onOpenStep(docId: string): void;
  onGoIn(pathId: string): void;
  onMessage(text: string | null): void;
  onHide(): void;
}) {
  const writing = Boolean(actions.writingIds[step.docId]);
  const stepIsPath = step.docId !== path.id && conversations[step.docId]?.nodeType === "roadmap";
  const titleOf = (docId: string) => path.steps.find((item) => item.docId === docId)?.title ?? conversations[docId]?.title ?? "Untitled";
  const run = (reason: string | null) => onMessage(reason);
  const stepActions = <div className="map-path-actions">
    {docked || inline ? null : <button type="button" onClick={() => onOpenStep(step.docId)}>Open</button>}
    {step.inPage && actions.onMakeDocument ? <button type="button" title="Give this step a document of its own: its notes move there, and its heading in the roadmap's page keeps a link"
      onClick={() => { const made = actions.onMakeDocument!(path.id, step.docId); run("error" in made ? made.error : null); }}>Make this a document</button> : null}
    <button type="button" disabled={writing} title={step.inPage ? "AI writes the lesson in a document of its own, made for this step" : undefined} onClick={() => run(actions.onStepAI(path.id, step.docId, "explain", lessonContext(path, step)))}>{writing ? "AI is writing…" : "✦ Explain"}</button>
    {stepIsPath ? <button type="button" onClick={() => onGoIn(step.docId)}>Go into its roadmap ›</button>
      : <button type="button" onClick={() => { const reason = actions.onStepAI(path.id, step.docId, "deeper"); run(reason ?? "AI is breaking this step into a path of its own. When it's done, Go into its path."); }}>↘ Dive deeper</button>}
  </div>;
  if (inline) return <span className="map-path-step is-inline" role="group" aria-label={`Lesson ${step.number}: ${step.title}`}>
    <select aria-label={`Status of ${step.title}`} title={`${step.number}. ${step.title}`} value={step.status} onChange={(event) => run(actions.onChange(path.id, { kind: "status", nodeId: step.nodeId, status: event.target.value as RoadmapStatus }))}>
      {ROADMAP_STATUSES.map((status) => <option key={status} value={status}>{ROADMAP_STATUS_LABELS[status]}</option>)}
    </select>
    <label className="map-path-optional" title="Optional lessons are drawn dashed and never marked next">
      <input type="checkbox" checked={step.optional} onChange={(event) => run(actions.onChange(path.id, { kind: "optional", nodeId: step.nodeId, optional: event.target.checked }))} /> Optional
    </label>
    {stepActions}
  </span>;
  return <section className={`map-path-step${docked ? " is-docked" : ""}`} aria-label={`Step ${step.number}: ${step.title}`} data-graph-ui="true">
    <header>
      <StatusMark status={step.status} />
      <strong title={step.title}>{step.number}. {step.title}</strong>
      {docked ? null : <em>{step.stageTitle}</em>}
      <select aria-label="Status" value={step.status} onChange={(event) => run(actions.onChange(path.id, { kind: "status", nodeId: step.nodeId, status: event.target.value as RoadmapStatus }))}>
        {ROADMAP_STATUSES.map((status) => <option key={status} value={status}>{ROADMAP_STATUS_LABELS[status]}</option>)}
      </select>
      <label className="map-path-optional" title="Optional lessons are drawn dashed and never marked next">
        <input type="checkbox" checked={step.optional} onChange={(event) => run(actions.onChange(path.id, { kind: "optional", nodeId: step.nodeId, optional: event.target.checked }))} /> Optional
      </label>
      {docked ? stepActions : null}
      <button type="button" className="map-path-step-close" aria-label="Hide the step details" title="Hide the step details" onClick={onHide}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 10l4-4 4 4" /></svg></button>
    </header>
    {step.needs.length || step.unlocks.length ? <div className="map-path-links">
      {step.needs.length ? <span><i className="is-needs" aria-hidden="true" />Needs first {step.needs.map((id) => <button key={id} type="button" onClick={() => onStep(id)}>{titleOf(id)}</button>)}</span> : null}
      {step.unlocks.length ? <span><i className="is-unlocks" aria-hidden="true" />Unlocks {step.unlocks.map((id) => <button key={id} type="button" onClick={() => onStep(id)}>{titleOf(id)}</button>)}</span> : null}
    </div> : null}
    {docked ? null : stepActions}
  </section>;
}

/** Where a lesson sits in its roadmap, for the AI writing it: its stage, what comes before and what it leads to. */
function lessonContext(path: MapPath, step: MapPathStep): string {
  const title = (docId: string) => path.steps.find((item) => item.docId === docId)?.title ?? "";
  const before = step.needs.map(title).filter(Boolean), after = step.unlocks.map(title).filter(Boolean);
  return [`It is in the stage \u201c${step.stageTitle}\u201d.`, before.length ? `I learn these first: ${before.join(", ")}.` : "",
    after.length ? `It leads on to: ${after.join(", ")}.` : ""].filter(Boolean).join(" ");
}

/** What the course header says while AI drafts a roadmap: how many lessons have streamed in so far. */
export function draftingLabel(progress: AgentProgress | undefined, path: MapPath): string {
  const streamed = path.steps.filter((step) => step.drafting).length;
  if (streamed) return `AI is adding lessons: ${streamed} so far…`;
  return progress?.label || "AI is drafting this roadmap…";
}

function draftSize(proposal: AgentRoadmapProposal) {
  const steps = proposal.stages.reduce((sum, stage) => sum + stage.steps.length, 0);
  const fresh = proposal.stages.reduce((sum, stage) => sum + stage.steps.filter((item) => !item.documentId).length, 0);
  return `${steps} step${steps === 1 ? "" : "s"}${fresh ? `, ${fresh} new note${fresh === 1 ? "" : "s"}` : ""}`;
}
