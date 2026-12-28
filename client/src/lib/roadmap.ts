import { createEmptyRoadmap, normalizeRoadmap, ROADMAP_NODE_TYPE } from "@margin-chat/workspace-contracts";
import type { AgentRoadmapProposal, AppState, Conversation, Roadmap, RoadmapNode, RoadmapStatus } from "../types";
import { setDocumentRelation } from "./documentRelations";
import { LEARNING_LANGUAGES, languageName, type LanguagePair } from "./languageLearning";
import { addPageStep, arrangeRoadmapPage, isPageStep, pageSegments, pageStepTitle, plainPreview, renamePageHeading, resolvePageHeadings, withStageHeading, withoutPageStepSection } from "./roadmapPage";
import { getEditableDocument } from "./editableDocument";

export { plainPreview };

/** A prerequisite: `from` needs `to` first. `source` says where the edge is stored. */
export interface RoadmapEdge { from: string; to: string; source: "relation" | "local" }

export interface RoadmapLayoutRow { nodeIds: string[] }
export interface RoadmapLayoutStage { id: string; title: string; rows: RoadmapLayoutRow[]; total: number; finished: number; unknown?: true }
export interface RoadmapGraph {
  roadmap: Roadmap;
  nodesById: Map<string, RoadmapNode>;
  edges: RoadmapEdge[];
  /** Prerequisites of each node, including ones from a cycle that the layout ignored. */
  needs: Map<string, string[]>;
  neededBy: Map<string, string[]>;
  stages: RoadmapLayoutStage[];
  nextUp: Set<string>;
  missing: Set<string>;
  /** Edges left out of the layout because they close a cycle (hand-edited files only). */
  cycleEdges: RoadmapEdge[];
  total: number;
  finished: number;
}

export const ROADMAP_STATUS_LABELS: Record<RoadmapStatus, string> = {
  "not-started": "Not started", learning: "Learning", done: "Done", skipped: "Skipped",
};

const normalized = new WeakMap<object, Roadmap>();

/** A document's roadmap, checked once per saved value, so the same roadmap comes back while nothing changed. */
export function getRoadmap(conversation: Conversation): Roadmap {
  const stored = conversation.roadmap;
  if (!stored) return createEmptyRoadmap();
  let roadmap = normalized.get(stored);
  if (!roadmap) {
    roadmap = normalizeRoadmap(stored) ?? createEmptyRoadmap();
    normalized.set(stored, roadmap);
  }
  return roadmap;
}

export function roadmapStatus(node: RoadmapNode): RoadmapStatus {
  return node.status ?? "not-started";
}

const isFinished = (node: RoadmapNode) => node.status === "done" || node.status === "skipped";
const byOrder = (a: RoadmapNode, b: RoadmapNode) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Prerequisites stored on the roadmap, plus `depends-on` relations between
 * whole-document targets. Block targets use the roadmap's own `dependsOn`.
 */
export function roadmapEdges(roadmap: Roadmap, conversations: Record<string, Conversation>): RoadmapEdge[] {
  const edges = new Map<string, RoadmapEdge>();
  const add = (edge: RoadmapEdge) => { const key = `${edge.from}\0${edge.to}`; if (!edges.has(key) && edge.from !== edge.to) edges.set(key, edge); };
  const byDocument = new Map<string, RoadmapNode[]>();
  for (const node of roadmap.nodes) {
    for (const to of node.dependsOn ?? []) add({ from: node.id, to, source: "local" });
    if (!node.target.blockId) byDocument.set(node.target.docId, [...(byDocument.get(node.target.docId) ?? []), node]);
  }
  for (const node of roadmap.nodes) {
    if (node.target.blockId) continue;
    for (const relation of conversations[node.target.docId]?.relations ?? []) {
      if (relation.type !== "depends-on" || !relation.targetConversationId || relation.targetBlockId) continue;
      for (const prerequisite of byDocument.get(relation.targetConversationId) ?? []) add({ from: node.id, to: prerequisite.id, source: "relation" });
    }
  }
  return [...edges.values()].sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
}

/** True when making `from` need `to` would close a loop; returns the loop as node ids, from `to` back to `from`. */
export function findRoadmapCycle(edges: RoadmapEdge[], from: string, to: string): string[] | null {
  if (from === to) return [from];
  const needs = new Map<string, string[]>();
  for (const edge of edges) needs.set(edge.from, [...(needs.get(edge.from) ?? []), edge.to]);
  // A path from `to` through its prerequisites back to `from` closes the loop.
  const previous = new Map<string, string>([[to, ""]]);
  const queue = [to];
  while (queue.length) {
    const current = queue.shift()!;
    if (current === from) {
      const path = [from];
      for (let step = previous.get(from); step; step = previous.get(step)) path.unshift(step);
      return path;
    }
    for (const next of needs.get(current) ?? []) if (!previous.has(next)) { previous.set(next, current); queue.push(next); }
  }
  return null;
}

/**
 * Deterministic layered layout: a node sits one row below its deepest
 * prerequisite, stages keep their saved order, and each row is in saved node
 * order. The same roadmap draws the same picture on every device.
 */
export function buildRoadmapGraph(roadmap: Roadmap, conversations: Record<string, Conversation>, roadmapId?: string): RoadmapGraph {
  const nodesById = new Map(roadmap.nodes.map((node) => [node.id, node]));
  const edges = roadmapEdges(roadmap, conversations);
  const needs = new Map<string, string[]>();
  const neededBy = new Map<string, string[]>();
  for (const edge of edges) {
    needs.set(edge.from, [...(needs.get(edge.from) ?? []), edge.to]);
    neededBy.set(edge.to, [...(neededBy.get(edge.to) ?? []), edge.from]);
  }
  // Depth-first in saved order; an edge back into the current path is a cycle
  // (only possible in a hand-edited file) and is left out of the layout.
  const visited = new Set<string>();
  const visiting = new Set<string>();
  const cycleEdges: RoadmapEdge[] = [];
  const ordered = [...roadmap.nodes].sort(byOrder);
  const findCycles = (id: string) => {
    if (visited.has(id)) return;
    visiting.add(id);
    for (const prerequisite of needs.get(id) ?? []) {
      if (visiting.has(prerequisite)) cycleEdges.push(edges.find((edge) => edge.from === id && edge.to === prerequisite)!);
      else findCycles(prerequisite);
    }
    visiting.delete(id);
    visited.add(id);
  };
  for (const node of ordered) findCycles(node.id);
  const ignored = new Set(cycleEdges.map((edge) => `${edge.from}\0${edge.to}`));
  // Rows within a stage follow prerequisites in that stage; earlier stages
  // already come first, so a step needing only earlier stages starts its stage.
  const layer = new Map<string, number>();
  const rowOf = (id: string): number => {
    const known = layer.get(id);
    if (known !== undefined) return known;
    layer.set(id, 0);
    const stage = nodesById.get(id)!.stage;
    let depth = 0;
    for (const prerequisite of needs.get(id) ?? []) {
      if (ignored.has(`${id}\0${prerequisite}`) || nodesById.get(prerequisite)!.stage !== stage) continue;
      depth = Math.max(depth, rowOf(prerequisite) + 1);
    }
    layer.set(id, depth);
    return depth;
  };
  for (const node of ordered) rowOf(node.id);

  // A step in the roadmap's own page is never missing: it keeps its name on the roadmap even if its heading is lost.
  const missing = new Set(roadmap.nodes.filter((node) => {
    const target = conversations[node.target.docId];
    if (!target) return true;
    if (roadmapId !== undefined && isPageStep(node, roadmapId)) return false;
    return Boolean(node.target.blockId) && !getEditableDocument(target).blocks.some((block) => block.id === node.target.blockId);
  }).map((node) => node.id));
  const nextUp = new Set(roadmap.nodes.filter((node) => !isFinished(node) && !missing.has(node.id)
    && (needs.get(node.id) ?? []).every((id) => ignored.has(`${node.id}\0${id}`) || isFinished(nodesById.get(id)!))).map((node) => node.id));

  const knownStages = new Set(roadmap.stages.map((stage) => stage.id));
  const unstaged = ordered.filter((node) => !knownStages.has(node.stage));
  const stageList: { id: string; title: string; unknown?: true }[] = [...roadmap.stages, ...(unstaged.length ? [{ id: "", title: "Unstaged", unknown: true as const }] : [])];
  const stages = stageList.map((stage) => {
    const members = stage.unknown ? unstaged : ordered.filter((node) => node.stage === stage.id);
    const depths = [...new Set(members.map((node) => layer.get(node.id)!))].sort((a, b) => a - b);
    return {
      ...stage,
      rows: depths.map((depth) => ({ nodeIds: members.filter((node) => layer.get(node.id) === depth).map((node) => node.id) })),
      total: members.length,
      finished: members.filter(isFinished).length,
    };
  });
  return { roadmap, nodesById, edges, needs, neededBy, stages, nextUp, missing, cycleEdges,
    total: roadmap.nodes.length, finished: roadmap.nodes.filter(isFinished).length };
}

export function roadmapNodeTitle(node: RoadmapNode, conversations: Record<string, Conversation>): string {
  const target = conversations[node.target.docId];
  // A step in the roadmap's own page is named by its heading there, so renaming it in the page renames the step.
  if (target?.nodeType === ROADMAP_NODE_TYPE && node.target.blockId) {
    const own = getRoadmap(target);
    if (resolvePageHeadings(target, own).steps.has(node.id)) return pageStepTitle(target, own, node);
  }
  if (node.title) return node.title;
  if (!target) return "Missing document";
  if (node.target.blockId) {
    const block = target.document?.blocks.find((item) => item.id === node.target.blockId);
    const line = block ? plainPreview(block.content).slice(0, 80) : "";
    if (line) return line;
  }
  return target.title || "Untitled document";
}

export function newRoadmapId(prefix: "node" | "stage" | "block") {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

function withRoadmap(state: AppState, roadmapId: string, change: (roadmap: Roadmap) => Roadmap, updatedAt: string): AppState {
  const conversation = state.conversations[roadmapId];
  if (!conversation) return state;
  const roadmap = normalizeRoadmap(change(getRoadmap(conversation)));
  if (!roadmap) return state;
  return { ...state, conversations: { ...state.conversations, [roadmapId]: { ...conversation, roadmap, updatedAt } } };
}

export type RoadmapChange =
  | { kind: "status"; nodeId: string; status: RoadmapStatus }
  | { kind: "proof"; nodeId: string; proof: string }
  | { kind: "optional"; nodeId: string; optional: boolean }
  | { kind: "add-node"; stageId: string; target: RoadmapNode["target"]; nodeId?: string }
  /** A step written into the roadmap's own page: a heading in its stage, with its notes under it. */
  | { kind: "add-step"; stageId: string; title: string; notes?: string; nodeId?: string; blockId?: string; stageBlockId?: string; authorship?: "ai" | "user" }
  /** Give a stage its heading in the roadmap's page, if it has none. */
  | { kind: "stage-heading"; stageId: string; blockId?: string }
  | { kind: "relink"; nodeId: string; target: RoadmapNode["target"] }
  | { kind: "remove-node"; nodeId: string }
  | { kind: "move-node"; nodeId: string; stageId?: string; direction?: -1 | 1 }
  | { kind: "rename-node"; nodeId: string; title: string }
  | { kind: "add-stage"; title: string; stageId?: string }
  | { kind: "rename-stage"; stageId: string; title: string }
  | { kind: "move-stage"; stageId: string; direction: -1 | 1 }
  | { kind: "remove-stage"; stageId: string }
  | { kind: "add-prerequisite"; nodeId: string; prerequisiteId: string }
  | { kind: "remove-prerequisite"; nodeId: string; prerequisiteId: string };

export type RoadmapChangeResult = { state: AppState; error?: string };

const swap = <T,>(items: T[], index: number, other: number) => {
  if (index < 0 || other < 0 || other >= items.length) return items;
  const next = [...items];
  [next[index], next[other]] = [next[other], next[index]];
  return next;
};

const replaceConversation = (state: AppState, conversation: Conversation): AppState =>
  state.conversations[conversation.id] === conversation ? state : { ...state, conversations: { ...state.conversations, [conversation.id]: conversation } };

/** Change the roadmap's page (its headings and the notes under them) through `change`; the roadmap it carries is kept checked. */
function withPage(state: AppState, roadmapId: string, change: (conversation: Conversation, roadmap: Roadmap) => Conversation | null): AppState {
  const conversation = state.conversations[roadmapId];
  if (!conversation) return state;
  const next = change(conversation, getRoadmap(conversation));
  if (!next || next === conversation) return state;
  const roadmap = normalizeRoadmap(next.roadmap);
  return roadmap ? replaceConversation(state, { ...next, roadmap }) : state;
}

/** Put the page's sections in the roadmap's order: stage by stage, each stage's steps as the roadmap lists them. */
export function arrangeRoadmapPageOrder(state: AppState, roadmapId: string, updatedAt: string): AppState {
  return withPage(state, roadmapId, (conversation, roadmap) => {
    const graph = buildRoadmapGraph(roadmap, state.conversations, roadmapId);
    const order = graph.stages.filter((stage) => !stage.unknown).map((stage) => ({ stageId: stage.id, nodeIds: stage.rows.flatMap((row) => row.nodeIds) }));
    return arrangeRoadmapPage(conversation, roadmap, order, updatedAt);
  });
}

/**
 * Apply one edit. A step that lives in the roadmap's page keeps its heading in step: renaming,
 * moving or removing it changes the page too. A prerequisite between two whole documents is written as a
 * `depends-on` relation on the dependent document, so other views see it too;
 * otherwise it is kept on the roadmap. Loops are refused with the loop named.
 */
export function applyRoadmapChange(state: AppState, roadmapId: string, change: RoadmapChange, updatedAt: string): RoadmapChangeResult {
  const conversation = state.conversations[roadmapId];
  if (!conversation) return { state };
  const roadmap = getRoadmap(conversation);
  const nodes = (update: (node: RoadmapNode) => RoadmapNode | null) => withRoadmap(state, roadmapId, (current) => ({
    ...current, nodes: current.nodes.flatMap((node) => { const next = update(node); return next ? [next] : []; }),
  }), updatedAt);
  switch (change.kind) {
    case "status":
      return { state: nodes((node) => {
        if (node.id !== change.nodeId) return node;
        const { status: _status, ...rest } = node;
        return change.status === "not-started" ? rest : { ...rest, status: change.status };
      }) };
    case "optional":
      return { state: nodes((node) => node.id !== change.nodeId ? node : (({ optional: _optional, ...rest }) => change.optional ? { ...rest, optional: true as const } : rest)(node)) };
    case "proof":
      return { state: nodes((node) => node.id !== change.nodeId ? node : (({ proof: _proof, ...rest }) => change.proof.trim() ? { ...rest, proof: change.proof } : rest)(node)) };
    case "rename-node": {
      const renamed = nodes((node) => node.id !== change.nodeId ? node : (({ title: _title, ...rest }) => change.title.trim() ? { ...rest, title: change.title } : rest)(node));
      const node = roadmap.nodes.find((item) => item.id === change.nodeId);
      if (!node || !isPageStep(node, roadmapId) || !change.title.trim()) return { state: node && isPageStep(node, roadmapId) ? state : renamed };
      return { state: withPage(renamed, roadmapId, (page, current) => renamePageHeading(page, current, "step", change.nodeId, change.title, updatedAt)) };
    }
    case "relink":
      return { state: nodes((node) => node.id === change.nodeId ? { ...node, target: change.target } : node) };
    case "remove-node": {
      const leaving = roadmap.nodes.find((node) => node.id === change.nodeId);
      // Its section leaves the page with it, unless the user wrote in it: then the text stays as ordinary text.
      const page = leaving && isPageStep(leaving, roadmapId) ? withPage(state, roadmapId, (conversation, current) => withoutPageStepSection(conversation, current, change.nodeId, updatedAt)) : state;
      return { state: withRoadmap(page, roadmapId, (current) => ({ ...current, nodes: current.nodes
        .filter((node) => node.id !== change.nodeId)
        .map((node) => node.dependsOn?.includes(change.nodeId) ? { ...node, dependsOn: node.dependsOn.filter((id) => id !== change.nodeId) } : node) }), updatedAt) };
    }
    case "add-step": {
      if (!change.title.trim()) return { state, error: "Give the step a name." };
      const stageId = roadmap.stages.some((stage) => stage.id === change.stageId) ? change.stageId : roadmap.stages[0]?.id;
      const staged = stageId ? state : withRoadmap(state, roadmapId, (current) => ({ ...current, stages: [{ id: newRoadmapId("stage"), title: "Stage 1" }] }), updatedAt);
      const next = withPage(staged, roadmapId, (conversation, current) => addPageStep(conversation, current, {
        nodeId: change.nodeId ?? newRoadmapId("node"), stageId: stageId ?? current.stages[0].id, title: change.title, notes: change.notes,
        blockId: change.blockId ?? newRoadmapId("block"), stageBlockId: change.stageBlockId ?? newRoadmapId("block"), authorship: change.authorship ?? "user" }, updatedAt));
      return next === staged ? { state, error: "Couldn't add the step to this roadmap's page." } : { state: next };
    }
    case "stage-heading":
      return { state: withPage(state, roadmapId, (conversation, current) => withStageHeading(conversation, current, change.stageId, { blockId: change.blockId ?? newRoadmapId("block"), at: updatedAt })) };
    case "add-node": {
      const stageId = roadmap.stages.some((stage) => stage.id === change.stageId) ? change.stageId : roadmap.stages[0]?.id;
      const withStage = stageId ? roadmap : { ...roadmap, stages: [{ id: newRoadmapId("stage"), title: "Stage 1" }] };
      const stage = stageId ?? withStage.stages[0].id;
      const order = Math.max(-1, ...roadmap.nodes.filter((node) => node.stage === stage).map((node) => node.order)) + 1;
      const node: RoadmapNode = { id: change.nodeId ?? newRoadmapId("node"), target: change.target, stage, order };
      return { state: withRoadmap(state, roadmapId, () => ({ ...withStage, nodes: [...withStage.nodes, node] }), updatedAt) };
    }
    case "move-node": {
      const moving = roadmap.nodes.find((node) => node.id === change.nodeId);
      if (!moving) return { state };
      if (change.stageId !== undefined) {
        const order = Math.max(-1, ...roadmap.nodes.filter((node) => node.stage === change.stageId).map((node) => node.order)) + 1;
        const moved = nodes((node) => node.id === moving.id ? { ...node, stage: change.stageId!, order } : node);
        // The step's section moves with it, under its new stage's heading.
        const headed = isPageStep(moving, roadmapId) ? withPage(moved, roadmapId, (conversation, current) => withStageHeading(conversation, current, change.stageId!, { blockId: newRoadmapId("block"), at: updatedAt })) : moved;
        return { state: arrangeRoadmapPageOrder(headed, roadmapId, updatedAt) };
      }
      // Earlier or later within the node's row: rows are set by prerequisites.
      const graph = buildRoadmapGraph(roadmap, state.conversations, roadmapId);
      const row = graph.stages.flatMap((stage) => stage.rows).find((item) => item.nodeIds.includes(moving.id));
      const index = row?.nodeIds.indexOf(moving.id) ?? -1;
      const neighbor = row?.nodeIds[index + (change.direction ?? 1)];
      if (!row || !neighbor) return { state };
      // Renumber the row so equal or sparse orders still swap cleanly.
      const reordered = swap(row.nodeIds, index, index + (change.direction ?? 1));
      const base = Math.min(...row.nodeIds.map((id) => graph.nodesById.get(id)!.order));
      const orders = new Map(reordered.map((id, position) => [id, base + position]));
      return { state: arrangeRoadmapPageOrder(nodes((node) => orders.has(node.id) ? { ...node, order: orders.get(node.id)! } : node), roadmapId, updatedAt) };
    }
    case "add-stage":
      return { state: withRoadmap(state, roadmapId, (current) => ({ ...current,
        stages: [...current.stages, { id: change.stageId ?? newRoadmapId("stage"), title: change.title.trim() || `Stage ${current.stages.length + 1}` }] }), updatedAt) };
    case "rename-stage": {
      const renamed = withRoadmap(state, roadmapId, (current) => ({ ...current,
        stages: current.stages.map((stage) => stage.id === change.stageId ? { ...stage, title: change.title.trim() || stage.title } : stage) }), updatedAt);
      return { state: change.title.trim() ? withPage(renamed, roadmapId, (conversation, current) => renamePageHeading(conversation, current, "stage", change.stageId, change.title, updatedAt)) : renamed };
    }
    case "move-stage": {
      const index = roadmap.stages.findIndex((stage) => stage.id === change.stageId);
      return { state: arrangeRoadmapPageOrder(withRoadmap(state, roadmapId, (current) => ({ ...current, stages: swap(current.stages, index, index + change.direction) }), updatedAt), roadmapId, updatedAt) };
    }
    case "remove-stage": {
      if (roadmap.nodes.some((node) => node.stage === change.stageId)) return { state, error: "Move or remove this stage's nodes first." };
      // An empty stage's heading goes with it; a heading with text under it stays as ordinary text.
      const page = withPage(state, roadmapId, (conversation, current) => {
        const segment = pageSegments(conversation, current).find((item) => item.kind === "stage" && item.id === change.stageId);
        if (!segment || segment.blocks.length !== 1) return conversation;
        const blocks = getEditableDocument(conversation).blocks.filter((block) => block !== segment.blocks[0]);
        return blocks.length ? { ...conversation, document: { ...getEditableDocument(conversation), blocks }, updatedAt } : conversation;
      });
      return { state: withRoadmap(page, roadmapId, (current) => ({ ...current, stages: current.stages.filter((stage) => stage.id !== change.stageId) }), updatedAt) };
    }
    case "add-prerequisite": {
      const node = roadmap.nodes.find((item) => item.id === change.nodeId);
      const prerequisite = roadmap.nodes.find((item) => item.id === change.prerequisiteId);
      if (!node || !prerequisite) return { state };
      const edges = roadmapEdges(roadmap, state.conversations);
      if (edges.some((edge) => edge.from === node.id && edge.to === prerequisite.id)) return { state };
      const cycle = findRoadmapCycle(edges, node.id, prerequisite.id);
      if (cycle) {
        const names = [node.id, ...cycle].map((id) => `“${roadmapNodeTitle(roadmap.nodes.find((item) => item.id === id)!, state.conversations)}”`);
        return { state, error: `That would make a loop: ${names.join(" needs ")}. A roadmap can't loop back on itself.` };
      }
      const sourceId = node.target.docId;
      const targetId = prerequisite.target.docId;
      if (!node.target.blockId && !prerequisite.target.blockId && sourceId !== targetId
        && !isPageStep(node, roadmapId) && !isPageStep(prerequisite, roadmapId)
        && state.conversations[sourceId] && state.conversations[targetId]) {
        const next = setDocumentRelation(state, { sourceId, targetId, type: "depends-on", updatedAt });
        if (next !== state) return { state: next };
      }
      return { state: nodes((item) => item.id === node.id ? { ...item, dependsOn: [...(item.dependsOn ?? []), prerequisite.id] } : item) };
    }
    case "remove-prerequisite": {
      const node = roadmap.nodes.find((item) => item.id === change.nodeId);
      const prerequisite = roadmap.nodes.find((item) => item.id === change.prerequisiteId);
      if (!node || !prerequisite) return { state };
      let next = nodes((item) => item.id === node.id && item.dependsOn ? (({ dependsOn, ...rest }) => {
        const kept = dependsOn!.filter((id) => id !== prerequisite.id);
        return kept.length ? { ...rest, dependsOn: kept } : rest;
      })(item) : item);
      const relation = roadmapEdges(roadmap, state.conversations).some((edge) => edge.from === node.id && edge.to === prerequisite.id && edge.source === "relation");
      if (relation) next = setDocumentRelation(next, { sourceId: node.target.docId, targetId: prerequisite.target.docId, type: null, previousType: "depends-on", remove: true, updatedAt });
      return { state: next };
    }
  }
}

/** Mark a document as a roadmap, keeping any stages it had before. */
export function makeRoadmapDocument(conversation: Conversation, updatedAt: string): Conversation {
  return { ...conversation, nodeType: ROADMAP_NODE_TYPE, roadmap: normalizeRoadmap(conversation.roadmap) ?? createEmptyRoadmap(newRoadmapId("stage")), updatedAt };
}

/** Stop drawing a roadmap; its stages and statuses stay saved in case it is turned back on. */
export function unmakeRoadmapDocument(conversation: Conversation, updatedAt: string): Conversation {
  const { nodeType: _nodeType, ...rest } = conversation;
  return { ...rest, updatedAt };
}

/** A roadmap's current stages and steps as the AI reads them: each step by its node ID, with its document (empty for a step kept in the roadmap's own page), progress and needs. */
export interface RoadmapOutline {
  stages: { title: string; steps: { step_id: string; title: string; document_id: string; status: RoadmapStatus; optional?: true; needs: string[] }[] }[];
}

export function roadmapOutline(conversation: Conversation, conversations: Record<string, Conversation>): RoadmapOutline | null {
  if (conversation.nodeType !== ROADMAP_NODE_TYPE) return null;
  const graph = buildRoadmapGraph(getRoadmap(conversation), conversations, conversation.id);
  return { stages: graph.stages.filter((stage) => stage.total).map((stage) => ({ title: stage.title,
    steps: stage.rows.flatMap((row) => row.nodeIds).map((id) => {
      const node = graph.nodesById.get(id)!;
      return { step_id: id, title: roadmapNodeTitle(node, conversations), document_id: isPageStep(node, conversation.id) ? "" : node.target.docId, status: roadmapStatus(node),
        ...(node.optional ? { optional: true as const } : {}), needs: graph.needs.get(id) ?? [] };
    }) })) };
}

export interface RoadmapDraftIds {
  stages: string[];
  nodes: Record<string, string>;
  /** The heading block each stage gets in the roadmap's page, by its place in the draft. */
  stageBlocks: string[];
  /** For steps kept in the roadmap's page (those with notes instead of a document): the heading block each gets, by step key. */
  blocks: Record<string, string>;
}

/** IDs made once per approval, so the state update gives the same roadmap however often it runs. */
export function roadmapDraftIds(proposal: AgentRoadmapProposal, createId?: (prefix: string) => string): RoadmapDraftIds {
  const steps = proposal.stages.flatMap((stage) => stage.steps);
  const blockId = () => createId ? createId("block") : newRoadmapId("block");
  return { stages: proposal.stages.map(() => newRoadmapId("stage")),
    nodes: Object.fromEntries(steps.map((step) => [step.key, newRoadmapId("node")])),
    stageBlocks: proposal.stages.map(blockId),
    blocks: Object.fromEntries(steps.filter((step) => !step.documentId).map((step) => [step.key, blockId()])) };
}

/**
 * Add an approved AI draft to a roadmap: its stages after any already there, its steps, then its
 * prerequisites (written as `depends-on` like any other). Steps citing a document this vault doesn't
 * have are left out, and so is any prerequisite that would loop with what the roadmap already has.
 * A step with notes instead of a document is written into the roadmap's own page: a heading in its
 * stage, with the notes under it. No document is made for it (`created` stays 0; `written` counts them).
 */
export function applyRoadmapDraft(state: AppState, proposal: AgentRoadmapProposal, ids: RoadmapDraftIds,
  options: { updatedAt: string; known?: (id: string) => boolean }): { state: AppState; added: number; skipped: number; created: number; written: number } | null {
  if (proposal.revise) return applyRoadmapRevision(state, proposal, ids, options);
  const conversation = state.conversations[proposal.roadmapId];
  if (!conversation) return null;
  const { updatedAt } = options;
  const known = (id: string) => Boolean(state.conversations[id]) || (options.known?.(id) ?? false);
  let next: AppState = conversation.nodeType === ROADMAP_NODE_TYPE ? state
    : { ...state, conversations: { ...state.conversations, [conversation.id]: makeRoadmapDocument(conversation, updatedAt) } };
  // A roadmap made just now has one empty placeholder stage, which the draft's stages replace.
  const current = getRoadmap(next.conversations[conversation.id]);
  const placeholder = current.nodes.length === 0 ? current.stages.map((stage) => stage.id) : [];
  const keyed = new Map<string, string>();
  let skipped = 0;
  let written = 0;
  proposal.stages.forEach((stage, index) => {
    const steps = stage.steps.filter((step) => {
      const fits = step.documentId ? known(step.documentId) && step.documentId !== conversation.id : Boolean(step.title?.trim() && ids.nodes[step.key]);
      if (!fits) skipped += 1;
      return fits;
    });
    if (!steps.length) return;
    const stageId = ids.stages[index];
    next = applyRoadmapChange(next, conversation.id, { kind: "add-stage", title: stage.title, stageId }, updatedAt).state;
    // Every stage gets its heading, so the page reads as the roadmap's outline even where its steps are documents.
    next = applyRoadmapChange(next, conversation.id, { kind: "stage-heading", stageId, blockId: ids.stageBlocks?.[index] ?? `${stageId}:heading` }, updatedAt).state;
    for (const step of steps) {
      const nodeId = ids.nodes[step.key];
      if (step.documentId) {
        next = applyRoadmapChange(next, conversation.id, { kind: "add-node", stageId, target: { docId: step.documentId }, nodeId }, updatedAt).state;
        if (step.title) next = applyRoadmapChange(next, conversation.id, { kind: "rename-node", nodeId, title: step.title }, updatedAt).state;
      } else {
        const added = applyRoadmapChange(next, conversation.id, { kind: "add-step", stageId, title: step.title!, notes: step.notes ?? "", nodeId,
          blockId: ids.blocks?.[step.key] ?? `${nodeId}:heading`, authorship: "ai" }, updatedAt);
        if (added.error) { skipped += 1; continue; }
        next = added.state;
        written += 1;
      }
      keyed.set(step.key, nodeId);
    }
  });
  if (keyed.size) for (const stageId of placeholder) next = applyRoadmapChange(next, conversation.id, { kind: "remove-stage", stageId }, updatedAt).state;
  for (const step of proposal.stages.flatMap((stage) => stage.steps)) {
    const nodeId = keyed.get(step.key);
    if (!nodeId) continue;
    for (const need of step.needs) {
      const prerequisiteId = keyed.get(need);
      if (prerequisiteId) next = applyRoadmapChange(next, conversation.id, { kind: "add-prerequisite", nodeId, prerequisiteId }, updatedAt).state;
    }
  }
  return { state: next, added: keyed.size, skipped, created: 0, written };
}

const DRAFT_LINK = /\bhttps?:\/\/[^\s<>"'`]+/iu;
const BARE_LINK = /(?:^|\s)((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,24}\/[^\s<>"'`]*)/iu;

/** The web address in what the user typed into Draft with AI, with https:// added to one typed without it. */
export function roadmapDraftLink(input: string): string | null {
  const typed = DRAFT_LINK.exec(input)?.[0] ?? (BARE_LINK.exec(input)?.[1] ? `https://${BARE_LINK.exec(input)![1]}` : null);
  if (!typed) return null;
  try { return new URL(typed.replace(/[.,;:!?)\]]+$/u, "")).href; } catch { return null; }
}

/** What Draft with AI asks Agent mode: a roadmap from the vault for a goal, or one that follows a page the user gave. */
/**
 * What every roadmap draft is told about scope: the whole subject, as an expert would teach it, not only
 * what the vault already holds. Vault documents are reused where they fit; every other topic becomes a new lesson.
 */
const ROADMAP_SCOPE = "Lay out the whole subject the way an expert teacher would (like a roadmap.sh course): every topic needed to learn it, from first steps to advanced, drawing on your own knowledge and, if you can search the web, on current, reliable sources. Don't limit the roadmap to what my vault has. Search my vault too: where one of my documents already teaches a topic, point that step at it; for every other topic, make a step with notes that list the key ideas to cover and the best sources you found (title and link); the notes are kept under the step's heading in this roadmap's page. ";

const LANGUAGE_LINE = "Language: my goal for this roadmap is";

/**
 * What a roadmap ask says about language, on a line of its own: write in the language the
 * goal asks for, else the one it is written in (never English by default), with a mix the
 * goal asks for kept exactly. In Language mode (a pair), everything is written in the
 * language being learned, whatever language the goal is in or asks for: no native-language
 * text at all, since the reader looks words up as they read.
 * The line quotes the goal, so later asks in the roadmap (Explain, lessons, Dive deeper,
 * Change with AI) can carry it: see roadmapLanguageLine and roadmapLanguageOf.
 */
export function roadmapLanguageNote(goal: string, pair?: LanguagePair | null): string {
  const quoted = goal.replace(/\s+/gu, " ").replace(/[\u201c\u201d]/gu, "\"").trim().slice(0, 600);
  if (pair && pair.target !== pair.base) {
    const target = languageName(pair.target);
    const base = languageName(pair.base);
    return `${LANGUAGE_LINE} \u201c${quoted}\u201d. Language mode (learning ${pair.target}, own language ${pair.base}): I'm learning ${target}, so write everything (goal, stage and step titles, notes, lessons, explanations, examples and exercises) entirely in ${target}, even where my goal is written in ${base} or asks for ${base}. No ${base} text and no ${base} translations: I look words up as I read. Match the level my goal names, with simple ${target} for beginners.`;
  }
  return `${LANGUAGE_LINE} \u201c${quoted}\u201d. Write everything (goal, stage and step titles, notes, lessons) in the language that goal asks for, or, if it names none, in the language it is written in, not in English by default. When it asks for a mix, such as explanations in one language with examples and translations in another, follow it exactly. If the goal is to learn a language, give every step words and phrases in that language, example sentences with translations, and a short practice exercise.`;
}

const LANGUAGE_CODE = (name: string) => LEARNING_LANGUAGES.find((language) => language.name === name)?.code ?? null;

/** The goal a language line quotes, and the Language mode pair it names (lines written before Language mode wording changed name the languages instead). */
export function roadmapLanguageOf(line: string): { goal: string; pair: LanguagePair | null } {
  const goal = /\u201c([^\u201c\u201d]*)\u201d/u.exec(line)?.[1] ?? "";
  const coded = /Language mode \(learning ([A-Za-z-]+), own language ([A-Za-z-]+)\)/u.exec(line);
  if (coded) return { goal, pair: { target: coded[1], base: coded[2] } };
  const named = /I'm learning ([A-Z][a-z]+) and my own language is ([A-Z][a-z]+)/u.exec(line);
  const target = named ? LANGUAGE_CODE(named[1]) : null;
  const base = named ? LANGUAGE_CODE(named[2]) : null;
  return { goal, pair: target && base ? { target, base } : null };
}

/**
 * The language line for a new ask in a roadmap: the one its draft carried, rewritten for
 * Language mode when the roadmap was drafted in it or `pair` (the mode now) says it is.
 */
export function roadmapLanguageFor(conversation: Pick<Conversation, "messages" | "title"> | null | undefined, pair?: LanguagePair | null): string {
  const line = roadmapLanguageLine(conversation);
  const known = roadmapLanguageOf(line);
  const learning = pair ?? known.pair;
  if (!learning) return line;
  return roadmapLanguageNote(known.goal || conversation?.title || "", learning);
}

/** The language line of the newest roadmap ask in this document (see roadmapLanguageNote), for the asks that follow it. */
export function roadmapLanguageLine(conversation: Pick<Conversation, "messages"> | null | undefined): string {
  const messages = conversation?.messages ?? [];
  for (let at = messages.length - 1; at >= 0; at -= 1) {
    if (messages[at].role !== "user") continue;
    const line = messages[at].content.split("\n").find((text) => text.startsWith(LANGUAGE_LINE));
    if (line) return line;
  }
  return "";
}

export function roadmapDraftPrompt(input: string, options: { pair?: LanguagePair | null } = {}): string {
  const link = roadmapDraftLink(input);
  const language = roadmapLanguageNote(input, options.pair);
  if (!link) return `Draft a learning roadmap for: ${input.trim()}\n\n${ROADMAP_SCOPE}Then use propose_roadmap to lay it out in stages with their prerequisites. Add the stages to this roadmap document.\n\n${language}`;
  const typedLink = DRAFT_LINK.exec(input)?.[0] ?? BARE_LINK.exec(input)?.[1] ?? "";
  const extra = input.replace(typedLink, " ").replace(/\s+/gu, " ").trim();
  return `Build this roadmap from the page at ${link}\n\nRead the page, then use propose_roadmap to lay out its sections as stages and its topics as steps, in the page's order, adding any topic the page leaves out that a learner needs. Search my vault first: where one of my documents already teaches a topic, point the step at it; for every other topic, make a step with notes that list what the page says to cover and the best sources for it (title and link); the notes are kept under the step's heading in this roadmap's page. Don't limit the roadmap to what my vault has. Add the stages to this roadmap document.${extra ? `\n\nAlso keep in mind: ${extra}` : ""}\n\n${language}`;
}

/** What Explain with AI asks: a readable explanation of a step's topic, written into the step's document. */
export function roadmapExplainPrompt(topic: string, roadmapTitle: string, context = "", options: { web?: boolean; language?: string } = {}): string {
  return `${options.language ? `${options.language}\n\n` : ""}Explain “${topic}” so I can learn it. It is a step in my roadmap “${roadmapTitle || "Untitled roadmap"}”.${context ? ` ${context}` : ""}\n\nCover what it is, why it matters here, the key ideas (the ones this document lists, if it lists any), a small worked example, and common mistakes. Use short sections with headings. End with two or three questions I can use to check I understood.${options.web
    ? " Check my vault for notes on it, and search the web for current, reliable sources; use what you find, and end with a short Sources list of the pages you relied on (title and link)."
    : ""}`;
}

/** What Dive deeper asks Agent mode: the step's topic as a roadmap of its own, in the step's document. */
export function roadmapDiveDeeperPrompt(topic: string, roadmapTitle: string, language = ""): string {
  return `${language ? `${language}\n\n` : ""}Dive deeper into “${topic}”, a step in my roadmap “${roadmapTitle || "Untitled roadmap"}”: build a roadmap of its subtopics in this document.\n\nUse propose_roadmap with this document as the roadmap: 2 to 5 stages and 6 to 16 steps, from what to learn first to the most advanced, drawing on what this document already lists and on your own knowledge of the topic. Search my vault first: where one of my documents already teaches a subtopic, point the step at it; for every other subtopic, make a step with notes that list what to cover. Don't repeat the other steps of the parent roadmap.`;
}

/** What Change with AI asks Agent mode: the roadmap open in this document, changed as the user asks. */
export function roadmapRevisePrompt(request: string, options: { pair?: LanguagePair | null } = {}): string {
  const pair = options.pair && options.pair.target !== options.pair.base ? options.pair : null;
  const learning = pair ? `\n\nThis roadmap is for learning ${languageName(pair.target)}: when you're done, nothing on it may be in ${languageName(pair.base)}. Name every stage in ${languageName(pair.target)}. A kept step whose name is in ${languageName(pair.base)} gets a ${languageName(pair.target)} title. A step whose document is in ${languageName(pair.base)} (read it if you can't tell) comes off: put a new step with a ${languageName(pair.target)} title and ${languageName(pair.target)} notes in its place, with the same needs, and point steps that needed it at the new one. New steps point only at documents written in ${languageName(pair.target)}.` : "";
  return `Change this roadmap: ${request.trim()}\n\nRead its current stages and steps under \`roadmap\` in the JSON, then use revise_roadmap to give the whole roadmap as it should be afterwards. Keep every step my request doesn't mean to remove, with its step_id. For new steps, search my vault first and point a step at a document that already teaches it; for every other new topic, make a step with notes that list the key ideas and the best sources (title and link).${learning}`;
}

/** A Change with AI request, as roadmapRevisePrompt writes it. */
export function isRoadmapReviseRequest(content: string): boolean {
  return content.includes("revise_roadmap") && /(^|\n)Change this roadmap: /u.test(content);
}

/** A Draft with AI request, as roadmapDraftPrompt writes it. */
export function isRoadmapDraftRequest(content: string): boolean {
  return content.includes("propose_roadmap") && content.includes("Add the stages to this roadmap document.");
}

/**
 * How the newest Draft with AI request in this roadmap ended when it left no draft
 * to approve here: what the agent said instead, so the roadmap page never ends a run
 * in silence. Null while there is a draft waiting, after one was decided, or when
 * the newest request has no reply (still running, or it failed and its error shows).
 */
export function roadmapDraftOutcome(conversation: Conversation): { messageId: string; reply: string; elsewhere: string | null } | null {
  const messages = conversation.messages;
  let index = -1;
  for (let at = messages.length - 1; at >= 0; at -= 1) {
    if (messages[at].role === "user" && isRoadmapDraftRequest(messages[at].content)) { index = at; break; }
  }
  if (index < 0) return null;
  const replies = messages.slice(index + 1).filter((message) => message.role === "assistant");
  if (!replies.length) return null;
  const roadmaps = replies.flatMap((message) => (message.execution?.agent?.proposals ?? []).filter((proposal) => proposal.kind === "roadmap"));
  if (roadmaps.some((proposal) => proposal.roadmapId === conversation.id)) return null;
  const reply = replies.at(-1)!;
  const elsewhere = roadmaps.find((proposal) => !proposal.status);
  return { messageId: reply.id, reply: reply.content.trim(),
    elsewhere: elsewhere?.kind === "roadmap" ? elsewhere.roadmapTitle || "another document" : null };
}

/** Draft with AI without Agent mode: one answer laid out as an outline the app reads as stages and steps. */
export function roadmapOutlinePrompt(input: string, options: { pair?: LanguagePair | null } = {}): string {
  const link = roadmapDraftLink(input);
  return `Lay out a learning roadmap for: ${input.trim()}${link ? `\n\nFollow the page at ${link} if you know it.` : ""}

${roadmapLanguageNote(input, options.pair)} Keep the Markdown form below exactly; only the words in it follow that language.

Answer with only an outline in this exact Markdown form, in the order to learn things, with 2 to 8 stages and 4 to 40 steps in all:

# <what the roadmap is for, in a few words>
## <stage title>
### <step title>
- <a point to cover in this step>
- <another point>

No other text before or after the outline.`;
}

/**
 * The roadmap in an outline answer (# goal, ## stages, ### steps with "- " points)
 * as a draft waiting for approval, each step carrying its points as notes (kept under its
 * heading in the roadmap's page) and needing the step before it. Null when the answer has no steps.
 */
export function roadmapOutlineProposal(reply: string, roadmapId: string, roadmapTitle: string, fallbackGoal: string): AgentRoadmapProposal | null {
  const stages: { title: string; steps: { key: string; title: string; notes: string; needs: string[] }[] }[] = [];
  let goal = "";
  let count = 0;
  let previous: string | null = null;
  for (const raw of reply.split("\n")) {
    const line = raw.trim();
    const heading = /^(#{1,4})\s+(.+?)\s*#*$/u.exec(line);
    const point = /^(?:[-*+]|\d+[.)])\s+(.+)$/u.exec(line);
    const title = heading?.[2].replace(/\*\*/gu, "").trim().slice(0, 200) ?? "";
    if (heading && heading[1].length === 1) goal ||= title;
    else if (heading && heading[1].length === 2 && stages.length < 12) stages.push({ title, steps: [] });
    else if (heading && stages.length && count < 60) {
      const key = `s${count += 1}`;
      stages.at(-1)!.steps.push({ key, title, notes: "", needs: previous ? [previous] : [] });
      previous = key;
    } else if (point && stages.at(-1)?.steps.length) {
      const step = stages.at(-1)!.steps.at(-1)!;
      const notes = `${step.notes}${step.notes ? "\n" : ""}- ${point[1].trim()}`;
      if (notes.length <= 2_000) step.notes = notes;
    }
  }
  const kept = stages.filter((stage) => stage.title && stage.steps.length);
  if (!kept.length) return null;
  return { id: "proposal-1", kind: "roadmap", roadmapId, roadmapTitle, goal: (goal || fallbackGoal.trim() || "Roadmap").slice(0, 200),
    summary: "Drafted without Agent mode, from the model's own knowledge.", stages: kept };
}

/**
 * Apply an AI change to a roadmap: `proposal.stages` is the whole roadmap afterwards. Steps already on it
 * (by `nodeId`) keep their target, status and proof and move to their new stage and place; new steps
 * are added as in a draft (one with notes is written into the roadmap's page); steps left out come off
 * the roadmap. A removed step's document is kept; a removed step that lived in the page takes its section
 * with it unless the user wrote in it. Stages keep their IDs and headings when their names match. The page's
 * sections are then put in the roadmap's new order. Prerequisites are set to the ones the change lists,
 * through the same edits as by hand, so `depends-on` relations stay in step and loops are refused.
 */
export function applyRoadmapRevision(state: AppState, proposal: AgentRoadmapProposal, ids: RoadmapDraftIds,
  options: { updatedAt: string; known?: (id: string) => boolean }): { state: AppState; added: number; skipped: number; created: number; written: number; removed: number; kept: number } | null {
  const conversation = state.conversations[proposal.roadmapId];
  if (!conversation || conversation.nodeType !== ROADMAP_NODE_TYPE) return null;
  const { updatedAt } = options;
  const known = (id: string) => Boolean(state.conversations[id]) || (options.known?.(id) ?? false);
  const current = getRoadmap(conversation);
  const nodesById = new Map(current.nodes.map((node) => [node.id, node]));
  const stageByTitle = new Map<string, string>();
  for (const stage of current.stages) if (!stageByTitle.has(stage.title.trim().toLowerCase())) stageByTitle.set(stage.title.trim().toLowerCase(), stage.id);
  const keyed = new Map<string, string>();
  const stages: Roadmap["stages"] = [];
  const nodes: RoadmapNode[] = [];
  const renames: { nodeId: string; title: string }[] = [];
  /** New steps to write into the page once the roadmap holds its new stages. */
  const pageSteps: { nodeId: string; stageId: string; title: string; notes: string; blockId: string; order: number }[] = [];
  const stageBlocks = new Map<string, string>();
  let added = 0;
  let skipped = 0;
  proposal.stages.forEach((stage, index) => {
    const reused = stageByTitle.get(stage.title.trim().toLowerCase());
    const stageId = reused && !stages.some((item) => item.id === reused) ? reused : ids.stages[index] ?? newRoadmapId("stage");
    const members: (RoadmapNode | { page: (typeof pageSteps)[number] })[] = [];
    for (const step of stage.steps) {
      const existing = step.nodeId ? nodesById.get(step.nodeId) : undefined;
      if (existing) {
        if (keyed.has(step.key)) continue;
        members.push({ ...existing, stage: stageId, order: members.length });
        if (step.title?.trim()) renames.push({ nodeId: existing.id, title: step.title });
        keyed.set(step.key, existing.id);
        continue;
      }
      const nodeId = ids.nodes[step.key];
      const docId = step.documentId && known(step.documentId) && step.documentId !== conversation.id ? step.documentId : "";
      if (!nodeId || (step.documentId ? !docId : !step.title?.trim())) { skipped += 1; continue; }
      if (docId) members.push({ id: nodeId, target: { docId }, stage: stageId, order: members.length, ...(step.title?.trim() ? { title: step.title } : {}) });
      else members.push({ page: { nodeId, stageId, title: step.title!, notes: step.notes ?? "", blockId: ids.blocks?.[step.key] ?? `${nodeId}:heading`, order: members.length } });
      keyed.set(step.key, nodeId);
      added += 1;
    }
    if (!members.length) return;
    const before = current.stages.find((item) => item.id === stageId);
    stages.push({ ...(before ?? {}), id: stageId, title: stage.title.trim() || (before?.title ?? `Stage ${stages.length + 1}`) });
    stageBlocks.set(stageId, ids.stageBlocks?.[index] ?? `${stageId}:heading`);
    for (const member of members) if ("page" in member) pageSteps.push(member.page); else nodes.push(member);
  });
  if (!nodes.length && !pageSteps.length) return null;
  const keptIds = new Set([...nodes.map((node) => node.id), ...pageSteps.map((step) => step.nodeId)]);
  const leaving = current.nodes.filter((node) => !keptIds.has(node.id));
  // Removed steps that lived in the page take their sections with them, while the roadmap still knows their headings.
  let next = state;
  for (const node of leaving) if (isPageStep(node, conversation.id)) next = withPage(next, conversation.id, (page, roadmap) => withoutPageStepSection(page, roadmap, node.id, updatedAt));
  // Local prerequisites on removed steps go with them; the rest are set below.
  next = withRoadmap(next, conversation.id, () => ({ version: current.version, stages,
    nodes: nodes.map((node) => node.dependsOn ? { ...node, dependsOn: node.dependsOn.filter((id) => keptIds.has(id)) } : node) }), updatedAt);
  // Only a stage that holds a step of the page gets a heading there: a roadmap of documents keeps its page as it was.
  const paged = new Set([...nodes.filter((node) => isPageStep(node, conversation.id)).map((node) => node.stage), ...pageSteps.map((step) => step.stageId)]);
  for (const stage of stages) {
    if (paged.has(stage.id)) next = applyRoadmapChange(next, conversation.id, { kind: "stage-heading", stageId: stage.id, blockId: stageBlocks.get(stage.id) }, updatedAt).state;
  }
  let written = 0;
  for (const step of pageSteps) {
    const before = next;
    next = withPage(next, conversation.id, (page, roadmap) => addPageStep(page, roadmap, { ...step, stageBlockId: stageBlocks.get(step.stageId) ?? `${step.stageId}:heading`, authorship: "ai" }, updatedAt));
    if (next === before) { skipped += 1; added -= 1; keptIds.delete(step.nodeId); } else written += 1;
  }
  for (const { nodeId, title } of renames) next = applyRoadmapChange(next, conversation.id, { kind: "rename-node", nodeId, title }, updatedAt).state;
  const wanted = new Map<string, Set<string>>();
  for (const step of proposal.stages.flatMap((stage) => stage.steps)) {
    const nodeId = keyed.get(step.key);
    if (nodeId && keptIds.has(nodeId) && !wanted.has(nodeId)) wanted.set(nodeId, new Set(step.needs.flatMap((need) => keyed.get(need) ?? []).filter((id) => keptIds.has(id))));
  }
  // Drop the needs the change no longer lists first, so adding the new ones can't loop through an old one.
  for (const edge of roadmapEdges(getRoadmap(next.conversations[conversation.id]), next.conversations)) {
    if (wanted.has(edge.from) && !wanted.get(edge.from)!.has(edge.to)) {
      next = applyRoadmapChange(next, conversation.id, { kind: "remove-prerequisite", nodeId: edge.from, prerequisiteId: edge.to }, updatedAt).state;
    }
  }
  for (const [nodeId, needs] of wanted) for (const prerequisiteId of needs) {
    if (prerequisiteId !== nodeId) next = applyRoadmapChange(next, conversation.id, { kind: "add-prerequisite", nodeId, prerequisiteId }, updatedAt).state;
  }
  next = arrangeRoadmapPageOrder(next, conversation.id, updatedAt);
  return { state: next, added, skipped, created: 0, written, removed: leaving.length, kept: keptIds.size - added };
}
