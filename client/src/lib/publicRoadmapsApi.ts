import { apiFetch } from "./apiTransport";
import { isPublicGraphNode, jsonHeaders, readJson, readStreamed, record, failure, type PublicGraphNode } from "./publicGraphApi";
import type { MapPath, MapPathStep } from "./mapPaths";
import type { RoadmapStatus } from "../types";

/**
 * Roadmaps made in Public (thread "Make Public map work like My notes"): courses through public
 * topics that everyone sees. Each lesson is a public topic; its summary comes from Wikipedia and AI
 * writes the full lesson once, for everyone. Your progress through one stays on this device.
 */

export interface PublicRoadmapSummary { id: string; title: string; madeBy: "picked" | "ai"; stepCount: number; createdAt: string; hidden?: boolean }
export interface PublicRoadmap extends PublicRoadmapSummary { stages: { title: string; steps: { nodeId: string; optional: boolean }[] }[] }
export interface PublicRoadmapView { roadmap: PublicRoadmap; nodes: PublicGraphNode[] }
export interface PublicLesson { node: PublicGraphNode; summary: string; lesson: string | null }

const isSummary = (value: unknown): value is PublicRoadmapSummary => record(value) && typeof value.id === "string" && typeof value.title === "string"
  && (value.madeBy === "picked" || value.madeBy === "ai") && typeof value.stepCount === "number";

export function isPublicRoadmapView(value: unknown): value is PublicRoadmapView {
  return record(value) && record(value.roadmap) && isSummary(value.roadmap) && Array.isArray(value.roadmap.stages)
    && value.roadmap.stages.every((stage) => record(stage) && typeof stage.title === "string" && Array.isArray(stage.steps)
      && stage.steps.every((step) => record(step) && typeof step.nodeId === "string"))
    && Array.isArray(value.nodes) && value.nodes.every(isPublicGraphNode);
}

const isLesson = (value: unknown): value is PublicLesson => record(value) && isPublicGraphNode(value.node) && typeof value.summary === "string"
  && (value.lesson === null || typeof value.lesson === "string");

export async function listPublicRoadmaps(signal?: AbortSignal): Promise<PublicRoadmapSummary[]> {
  const response = await apiFetch("/api/public-graph/roadmaps", { credentials: "same-origin", signal });
  const body = await readJson(response, (value): value is { roadmaps: PublicRoadmapSummary[] } => record(value) && Array.isArray(value.roadmaps) && value.roadmaps.every(isSummary),
    "Public roadmaps could not be loaded. Try again.");
  return body.roadmaps;
}

export async function readPublicRoadmap(id: string, signal?: AbortSignal): Promise<PublicRoadmapView> {
  const response = await apiFetch(`/api/public-graph/roadmaps/${encodeURIComponent(id)}`, { credentials: "same-origin", signal });
  return readJson(response, isPublicRoadmapView, "That roadmap could not be opened. Try again.");
}

/** A roadmap through public topics, in the order picked. Shared with everyone. */
export async function createPublicRoadmap(title: string, topicIds: string[], signal?: AbortSignal): Promise<PublicRoadmapView> {
  const response = await apiFetch("/api/public-graph/roadmaps", { method: "POST", credentials: "same-origin", signal, headers: jsonHeaders, body: JSON.stringify({ title, topicIds }) });
  return readJson(response, isPublicRoadmapView, "That roadmap could not be made. Try again.");
}

/** AI drafts a roadmap for a goal, starting from the topic on screen if there is one. */
export async function draftPublicRoadmap(goal: string, topicId: string | null, { signal, onProgress }: { signal?: AbortSignal; onProgress?: (message: string) => void } = {}): Promise<PublicRoadmapView> {
  const response = await apiFetch("/api/public-graph/roadmaps/draft", {
    method: "POST", credentials: "same-origin", signal, headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
    body: JSON.stringify({ goal, ...(topicId ? { topicId } : {}) }),
  });
  return readStreamed(response, "roadmap", isPublicRoadmapView, onProgress, "The roadmap could not be drafted. Try again.");
}

export async function hidePublicRoadmap(id: string): Promise<void> {
  const response = await apiFetch(`/api/public-graph/roadmaps/${encodeURIComponent(id)}/hide`, { method: "POST", credentials: "same-origin", headers: jsonHeaders, body: JSON.stringify({ hidden: true }) });
  if (!response.ok) throw await failure(response, "That roadmap could not be hidden. Try again.");
}

export async function readPublicLesson(topicId: string, signal?: AbortSignal): Promise<PublicLesson> {
  const response = await apiFetch(`/api/public-graph/topics/${encodeURIComponent(topicId)}/lesson`, { credentials: "same-origin", signal });
  return readJson(response, isLesson, "That lesson could not be loaded. Try again.");
}

/** AI writes the lesson once for everyone; when someone already did, it comes back at once. */
export async function writePublicLesson(topicId: string, { signal, onProgress }: { signal?: AbortSignal; onProgress?: (message: string) => void } = {}): Promise<PublicLesson> {
  const response = await apiFetch(`/api/public-graph/topics/${encodeURIComponent(topicId)}/lesson`, {
    method: "POST", credentials: "same-origin", signal, headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" }, body: "{}",
  });
  return readStreamed(response, "lesson", isLesson, onProgress, "The lesson could not be written. Try again.");
}

/* Your progress through public roadmaps is yours alone, so it stays on this device. */
const PROGRESS_KEY = "margin-chat:public-roadmap-progress";
type Progress = Record<string, Record<string, RoadmapStatus>>;
export function readPublicRoadmapProgress(): Progress {
  try {
    const value: unknown = JSON.parse(window.localStorage?.getItem(PROGRESS_KEY) ?? "{}");
    return record(value) ? value as Progress : {};
  } catch { return {}; }
}
export function writePublicRoadmapProgress(roadmapId: string, nodeId: string, status: RoadmapStatus): Progress {
  const all = readPublicRoadmapProgress();
  const next = { ...all, [roadmapId]: { ...all[roadmapId], [nodeId]: status } };
  try { window.localStorage?.setItem(PROGRESS_KEY, JSON.stringify(next)); } catch { /* not remembered */ }
  return next;
}

const ACTIVE_KEY = "margin-chat:public-roadmap";
export function readActivePublicRoadmap(): string | null {
  try { return window.localStorage?.getItem(ACTIVE_KEY) || null; } catch { return null; }
}
export function rememberActivePublicRoadmap(id: string | null) {
  try { if (id) window.localStorage?.setItem(ACTIVE_KEY, id); else window.localStorage?.removeItem(ACTIVE_KEY); } catch { /* not remembered */ }
}
const MODE_KEY = "margin-chat:public-map-mode";
export function readPublicMapMode(): "learn" | "explore" {
  try { return window.localStorage?.getItem(MODE_KEY) === "learn" ? "learn" : "explore"; } catch { return "explore"; }
}
export function rememberPublicMapMode(mode: "learn" | "explore") {
  try { window.localStorage?.setItem(MODE_KEY, mode); } catch { /* not remembered */ }
}

/**
 * A public roadmap in the shape Learn draws for your own roadmaps: each lesson's "document" is
 * its public topic id, and each lesson needs the one before it in its stage.
 */
export function publicRoadmapPath(view: PublicRoadmapView, progress: Record<string, RoadmapStatus> = {}): MapPath {
  const nodes = new Map(view.nodes.map((node) => [node.id, node]));
  const steps: MapPathStep[] = [];
  view.roadmap.stages.forEach((stage, stageIndex) => {
    let before: MapPathStep | null = null;
    for (const item of stage.steps) {
      const node = nodes.get(item.nodeId);
      if (!node || steps.some((step) => step.docId === node.id)) continue;
      const step: MapPathStep = { nodeId: node.id, docId: node.id, title: node.label, status: progress[node.id] ?? "not-started",
        stageId: `stage-${stageIndex}`, stageTitle: stage.title, number: steps.length + 1, optional: item.optional === true,
        needs: before ? [before.docId] : [], unlocks: [] };
      if (before) before.unlocks.push(step.docId);
      if (!step.optional) before = step;
      steps.push(step);
    }
  });
  const done = (step: MapPathStep) => step.status === "done" || step.status === "skipped";
  const byId = new Map(steps.map((step) => [step.docId, step]));
  const next = steps.find((step) => !step.optional && !done(step) && step.needs.every((id) => { const need = byId.get(id); return !need || done(need); }));
  return {
    id: view.roadmap.id, name: view.roadmap.title, steps,
    arrows: steps.flatMap((step) => step.needs.map((from) => ({ from, to: step.docId }))),
    finished: steps.filter(done).length, total: steps.length, nextUpDocId: next?.docId ?? null,
  };
}
