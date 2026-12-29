import { createMapNote } from "./graphWorkspaceEdits";
import { applyRoadmapChange, buildRoadmapGraph, getRoadmap, makeRoadmapDocument, newRoadmapId, roadmapNodeTitle, roadmapStatus } from "./roadmap";
import type { RoadmapDraftPreview } from "./chatStream";
import type { AgentRoadmapProposal, AppState, Conversation, RoadmapStatus } from "../types";
import { isPageStep, pageStepId } from "./roadmapPage";

/**
 * A path is a roadmap drawn on the Map: an ordered walk through notes that stay
 * where they are, with "needs first" arrows between them. It is stored as a
 * roadmap document (its "path note"), so its name, text, stages, statuses and
 * prerequisites are the roadmap's own.
 */
export interface MapPathStep {
  nodeId: string;
  /**
   * What the step goes by on the map: its document's id, or, for a step kept in the roadmap's
   * own page, its page step id (`pageStepId`), which opens the page at the step's heading.
   */
  docId: string;
  /** The step lives in the roadmap's page: a heading there with its notes under it, not a document. */
  inPage?: true;
  title: string;
  status: RoadmapStatus;
  stageId: string;
  stageTitle: string;
  /** 1-based place in the path. */
  number: number;
  /** A side lesson: drawn dashed, and never marked next. */
  optional: boolean;
  /** Steps (by `docId`) this step needs first, and the ones it unlocks. */
  needs: string[];
  unlocks: string[];
  /** A lesson AI is still writing: shown as it streams in, before the roadmap is saved. Not openable yet. */
  drafting?: boolean;
}

export interface MapPath {
  id: string;
  name: string;
  steps: MapPathStep[];
  /** Prerequisite arrows between documents: `from` is needed first by `to`. */
  arrows: { from: string; to: string }[];
  finished: number;
  total: number;
  /** The first step that isn't done and whose prerequisites are. */
  nextUpDocId: string | null;
}

export interface MapPathSummary { id: string; name: string; finished: number; total: number; parentId?: string }

export const isPathDocument = (conversation: Conversation | undefined) => conversation?.nodeType === "roadmap";

/** Every path in the vault, most recently changed first. */
export function listMapPaths(conversations: Record<string, Conversation>): MapPathSummary[] {
  return Object.values(conversations).filter(isPathDocument)
    .sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "") || a.id.localeCompare(b.id))
    .map((conversation) => {
      // Steps kept in the roadmap's own page count like any other.
      const nodes = getRoadmap(conversation).nodes.filter((node) => conversations[node.target.docId]);
      return { id: conversation.id, name: conversation.title || "Untitled path", total: nodes.length,
        finished: nodes.filter((node) => node.status === "done" || node.status === "skipped").length };
    });
}

/** Every roadmap as Tile view shows it: how far along it is, what comes next, and the roadmap it sits under. */
export function listRoadmapTiles(conversations: Record<string, Conversation>) {
  return listMapPaths(conversations).map(({ id }) => {
    const path = buildMapPath(conversations[id], conversations);
    let parent = conversations[id].parentId ? conversations[conversations[id].parentId!] : undefined;
    const seen = new Set([id]);
    while (parent && !isPathDocument(parent) && !seen.has(parent.id)) {
      seen.add(parent.id);
      parent = parent.parentId ? conversations[parent.parentId] : undefined;
    }
    return { id, name: path.name, finished: path.finished, total: path.total,
      stages: new Set(path.steps.map((step) => step.stageId)).size,
      nextUp: path.steps.find((step) => step.docId === path.nextUpDocId)?.title ?? null,
      ...(parent && isPathDocument(parent) && !seen.has(parent.id) ? { parentName: parent.title || "Untitled path" } : {}) };
  });
}

/**
 * A path's steps in reading order (stage by stage, prerequisites first). Steps whose document is gone are left out.
 * Steps kept in the roadmap's own page each count, though they share that one document.
 */
export function buildMapPath(conversation: Conversation, conversations: Record<string, Conversation>): MapPath {
  const graph = buildRoadmapGraph(getRoadmap(conversation), conversations, conversation.id);
  const docOf = (nodeId: string) => {
    const node = graph.nodesById.get(nodeId);
    return node && (isPageStep(node, conversation.id) ? pageStepId(conversation.id, node.id) : node.target.docId);
  };
  const steps: MapPathStep[] = [];
  const seen = new Set<string>();
  for (const stage of graph.stages) {
    for (const row of stage.rows) for (const nodeId of row.nodeIds) {
      const node = graph.nodesById.get(nodeId);
      const docId = docOf(nodeId);
      if (!node || !docId || graph.missing.has(nodeId) || seen.has(docId)) continue;
      seen.add(docId);
      steps.push({ nodeId, docId, ...(isPageStep(node, conversation.id) ? { inPage: true as const } : {}), title: roadmapNodeTitle(node, conversations), status: roadmapStatus(node),
        stageId: stage.id, stageTitle: stage.title, number: steps.length + 1, optional: node.optional === true, needs: [], unlocks: [] });
    }
  }
  const byDoc = new Map(steps.map((step) => [step.docId, step]));
  const arrows: MapPath["arrows"] = [];
  const arrowKeys = new Set<string>();
  for (const edge of graph.edges) {
    const from = docOf(edge.to), to = docOf(edge.from);
    if (!from || !to || from === to || !byDoc.has(from) || !byDoc.has(to) || arrowKeys.has(`${from}\0${to}`)) continue;
    arrowKeys.add(`${from}\0${to}`);
    arrows.push({ from, to });
    byDoc.get(to)!.needs.push(from);
    byDoc.get(from)!.unlocks.push(to);
  }
  const finished = steps.filter((step) => step.status === "done" || step.status === "skipped").length;
  const open = (step: MapPathStep) => step.status !== "done" && step.status !== "skipped";
  // Side lessons never block the way: the next one is a main lesson when there is one left.
  const ready = (step: MapPathStep) => step.needs.every((id) => { const need = byDoc.get(id); return !need || need.optional || !open(need); });
  const nextUp = steps.find((step) => !step.optional && open(step) && ready(step)) ?? steps.find((step) => !step.optional && open(step))
    ?? steps.find((step) => graph.nextUp.has(step.nodeId)) ?? steps.find(open);
  return { id: conversation.id, name: conversation.title || "Untitled path", steps, arrows, finished, total: steps.length, nextUpDocId: nextUp?.docId ?? null };
}

/**
 * The path with the roadmap AI is writing right now laid over it: each streamed stage and lesson
 * appears as soon as it arrives, the way an answer's text streams in. Lessons already on the path
 * are not repeated; a streamed stage with the same title as one already there joins it.
 */
export function withDraftPreview(path: MapPath, draft: RoadmapDraftPreview | null | undefined, conversations: Record<string, Conversation>): MapPath {
  if (!draft?.stages.length) return path;
  const steps = [...path.steps];
  const seen = new Set(steps.map((step) => step.docId));
  const titled = new Set(steps.map((step) => step.title.trim().toLowerCase()));
  const stageIds = new Map<string, string>();
  for (const step of path.steps) if (!stageIds.has(step.stageTitle.trim().toLowerCase())) stageIds.set(step.stageTitle.trim().toLowerCase(), step.stageId);
  draft.stages.forEach((stage, stageIndex) => {
    const key = stage.title.trim().toLowerCase();
    const stageId = stageIds.get(key) ?? `draft-stage-${stageIndex}`;
    stageIds.set(key, stageId);
    const added: MapPathStep[] = [];
    stage.steps.forEach((item, index) => {
      const known = item.documentId && conversations[item.documentId] ? item.documentId : null;
      const title = item.title?.trim() || (known ? conversations[known].title : "") || "Untitled";
      if ((known && seen.has(known)) || (!known && titled.has(title.toLowerCase()))) return;
      const docId = known ?? `draft:${stageIndex}:${index}`;
      seen.add(docId); titled.add(title.toLowerCase());
      added.push({ nodeId: docId, docId, title, status: "not-started", stageId, stageTitle: stage.title, number: 0, optional: false, needs: [], unlocks: [], drafting: true });
    });
    // A lesson joins the end of its stage, so stages stay together in reading order.
    const lastOfStage = steps.map((step) => step.stageId).lastIndexOf(stageId);
    if (lastOfStage >= 0) steps.splice(lastOfStage + 1, 0, ...added); else steps.push(...added);
  });
  steps.forEach((step, index) => { if (step.number !== index + 1) steps[index] = { ...step, number: index + 1 }; });
  return { ...path, steps, total: steps.length };
}

/** A draft path AI finished for this path note, waiting to be kept or discarded. */
export function waitingPathDraft(conversation: Conversation): { messageId: string; proposal: AgentRoadmapProposal } | null {
  for (const item of [...conversation.messages].reverse()) {
    const proposal = item.execution?.agent?.proposals?.find((entry) => entry.kind === "roadmap" && entry.roadmapId === conversation.id && !entry.status);
    if (proposal?.kind === "roadmap") return { messageId: item.id, proposal };
  }
  return null;
}

/** The step after or before `docId`; with no current step, the next-up step. */
export function stepAround(path: MapPath, docId: string | null, direction: 1 | -1): string | null {
  if (!path.steps.length) return null;
  const index = docId ? path.steps.findIndex((step) => step.docId === docId) : -1;
  if (index < 0) return path.nextUpDocId ?? path.steps[0].docId;
  return path.steps[Math.max(0, Math.min(path.steps.length - 1, index + direction))].docId;
}

/**
 * A new path through the given documents, in the order given: a new path note
 * (a roadmap document) with one stage, each document a step needing the one
 * before it. The active document stays the one you were on.
 */
export function createMapPath(state: AppState, args: { id: string; noteId: string; title: string; docIds: string[]; createdAt: string; position?: { x: number; y: number }; stageTitle?: string;
  /** Fixed ids, so the same call gives the same path when replayed on newer state. */
  stageId?: string; nodeIds?: string[];
  /** Several stages instead of one (a public roadmap added to the vault). `docIds` and `stageTitle` are then ignored. */
  stages?: { title: string; stageId: string; docIds: string[]; nodeIds: string[]; optional?: string[] }[];
  /** Progress to carry over, by document id. */
  statuses?: Record<string, RoadmapStatus> }): AppState {
  const made = createMapNote(state, { id: args.id, noteId: args.noteId, createdAt: args.createdAt, title: args.title, position: args.position });
  const note = made.conversations[args.id];
  if (!note) return state;
  const stages = args.stages?.length ? args.stages
    : [{ title: args.stageTitle ?? "Steps", stageId: args.stageId ?? newRoadmapId("stage"), docIds: [...new Set(args.docIds)], nodeIds: args.nodeIds ?? [], optional: [] }];
  let next: AppState = { ...made, activeConversationId: state.activeConversationId, rootId: state.rootId,
    conversations: { ...made.conversations, [args.id]: { ...makeRoadmapDocument(note, args.createdAt), roadmap: { version: 1, stages: stages.map((stage) => ({ id: stage.stageId, title: stage.title })), nodes: [] } } } };
  const placed = new Set<string>();
  let before: string | undefined;
  for (const stage of stages) {
    stage.docIds.forEach((docId, index) => {
      if (!next.conversations[docId] || docId === args.id || placed.has(docId)) return;
      placed.add(docId);
      const nodeId = stage.nodeIds[index] ?? newRoadmapId("node");
      next = applyRoadmapChange(next, args.id, { kind: "add-node", stageId: stage.stageId, target: { docId }, nodeId }, args.createdAt).state;
      const optional = stage.optional?.includes(docId) === true;
      if (optional) next = applyRoadmapChange(next, args.id, { kind: "optional", nodeId, optional: true }, args.createdAt).state;
      const status = args.statuses?.[docId];
      if (status && status !== "not-started") next = applyRoadmapChange(next, args.id, { kind: "status", nodeId, status }, args.createdAt).state;
      // A loop (B already needs A) is refused; the step simply has no arrow in. Side lessons hang off the main line.
      if (before) {
        const linked = applyRoadmapChange(next, args.id, { kind: "add-prerequisite", nodeId, prerequisiteId: before }, args.createdAt);
        if (!linked.error) next = linked.state;
      }
      if (!optional) before = nodeId;
    });
  }
  return next;
}

/** One lesson of a course made in one go: a document the vault already has, or a title and notes kept in the roadmap's own page. */
export interface MapCourseLesson { docId?: string; title: string; notes?: string; optional?: boolean; status?: RoadmapStatus; nodeId: string; blockId: string }

/**
 * A new roadmap with several stages (a public roadmap added to the vault). A lesson the vault already
 * has a note for points at that note; every other lesson is written into the roadmap's own page, as a
 * heading in its stage with its notes under it, so adding a roadmap makes one document. Lessons need
 * the one before them, side lessons hang off the main line, and progress carries over.
 */
export function createMapCourse(state: AppState, args: { id: string; noteId: string; title: string; createdAt: string;
  stages: { title: string; stageId: string; blockId: string; lessons: MapCourseLesson[] }[] }): AppState {
  const made = createMapNote(state, { id: args.id, noteId: args.noteId, createdAt: args.createdAt, title: args.title });
  const note = made.conversations[args.id];
  if (!note) return state;
  const stages = args.stages.filter((stage) => stage.lessons.length);
  let next: AppState = { ...made, activeConversationId: state.activeConversationId, rootId: state.rootId,
    conversations: { ...made.conversations, [args.id]: { ...makeRoadmapDocument(note, args.createdAt), roadmap: { version: 1, stages: stages.map((stage) => ({ id: stage.stageId, title: stage.title })), nodes: [] } } } };
  const change = (edit: Parameters<typeof applyRoadmapChange>[2]) => {
    const result = applyRoadmapChange(next, args.id, edit, args.createdAt);
    if (!result.error) next = result.state;
    return !result.error;
  };
  const placed = new Set<string>();
  let before: string | undefined;
  for (const stage of stages) {
    change({ kind: "stage-heading", stageId: stage.stageId, blockId: stage.blockId });
    for (const lesson of stage.lessons) {
      const existing = lesson.docId && next.conversations[lesson.docId] && lesson.docId !== args.id && !placed.has(lesson.docId) ? lesson.docId : null;
      if (existing) placed.add(existing);
      const added = existing ? change({ kind: "add-node", stageId: stage.stageId, target: { docId: existing }, nodeId: lesson.nodeId })
        : Boolean(lesson.title.trim()) && change({ kind: "add-step", stageId: stage.stageId, title: lesson.title, notes: lesson.notes ?? "", nodeId: lesson.nodeId, blockId: lesson.blockId, authorship: "ai" });
      if (!added) continue;
      if (lesson.optional) change({ kind: "optional", nodeId: lesson.nodeId, optional: true });
      if (lesson.status && lesson.status !== "not-started") change({ kind: "status", nodeId: lesson.nodeId, status: lesson.status });
      // A loop is refused; the step simply has no arrow in.
      if (before) change({ kind: "add-prerequisite", nodeId: lesson.nodeId, prerequisiteId: before });
      if (!lesson.optional) before = lesson.nodeId;
    }
  }
  return next;
}

/** A short name for a path from what was asked for: the goal itself, or the page a link points at. */
export function pathNameFromGoal(goal: string): string {
  const text = goal.trim().replace(/\s+/g, " ");
  try {
    const url = new URL(text);
    const last = url.pathname.split("/").filter(Boolean).at(-1) ?? url.hostname;
    const words = decodeURIComponent(last).replace(/[-_]+/g, " ").replace(/\b[a-z0-9]{4,6}$/i, (tail) => /\d/.test(tail) ? "" : tail).trim();
    return (words ? words[0].toUpperCase() + words.slice(1) : url.hostname).slice(0, 80);
  } catch {
    return (text.length > 80 ? `${text.slice(0, 79)}…` : text) || "New path";
  }
}

const ACTIVE_KEY = "margin-chat:map-path";
export function readActivePath(workspaceKey: string): string | null {
  try { return window.localStorage?.getItem(`${ACTIVE_KEY}:${workspaceKey}`) || null; } catch { return null; }
}
export function rememberActivePath(workspaceKey: string, pathId: string | null) {
  try {
    if (pathId) window.localStorage?.setItem(`${ACTIVE_KEY}:${workspaceKey}`, pathId);
    else window.localStorage?.removeItem(`${ACTIVE_KEY}:${workspaceKey}`);
  } catch { /* not remembered */ }
}
const LAYOUT_KEY = "margin-chat:map-path-layout";
export function readPathLayout(): "map" | "list" {
  try { return window.localStorage?.getItem(LAYOUT_KEY) === "list" ? "list" : "map"; } catch { return "map"; }
}
export function rememberPathLayout(layout: "map" | "list") {
  try { window.localStorage?.setItem(LAYOUT_KEY, layout); } catch { /* not remembered */ }
}
