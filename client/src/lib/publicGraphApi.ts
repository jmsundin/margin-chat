import { apiFetch } from "./apiTransport";
import { ApiError } from "./apiError";

/**
 * The shared public topic graph on the server (thread "Build a shared public topic graph"):
 * one graph every visitor grows by expanding topics from Wikipedia, Wikidata or AI.
 */

export type PublicGraphSource = "wikipedia" | "wikidata" | "ai";
export const PUBLIC_GRAPH_SOURCES: PublicGraphSource[] = ["wikipedia", "wikidata", "ai"];

export interface PublicGraphNode {
  id: string;
  wikidataId: string | null;
  label: string;
  description: string;
  /** Where the topic came from: a Wikipedia article, a Wikidata item, or a topic only AI named. */
  source: PublicGraphSource;
  createdAt: string;
  hidden?: boolean;
}

export interface PublicGraphEdgeNode extends PublicGraphNode {
  /** Which expansion linked it. */
  via: PublicGraphSource;
  relation: string;
}

export interface PublicGraphTopic {
  node: PublicGraphNode;
  children: PublicGraphEdgeNode[];
  parents: PublicGraphEdgeNode[];
  /** Sources someone already expanded this topic from; their children are listed. */
  expanded: PublicGraphSource[];
}

export interface PublicGraphSearchResult {
  shared: PublicGraphNode[];
  wikipedia: { wikidataId: string; label: string; description: string }[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
export const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const isSource = (value: unknown): value is PublicGraphSource => PUBLIC_GRAPH_SOURCES.includes(value as PublicGraphSource);

export function isPublicGraphNode(value: unknown): value is PublicGraphNode {
  return record(value) && typeof value.id === "string" && UUID.test(value.id) && typeof value.label === "string" && value.label.length > 0
    && typeof value.description === "string" && isSource(value.source) && (value.wikidataId === null || typeof value.wikidataId === "string");
}

export function isPublicGraphTopic(value: unknown): value is PublicGraphTopic {
  const edge = (item: unknown) => isPublicGraphNode(item) && record(item) && isSource(item.via) && typeof item.relation === "string";
  return record(value) && isPublicGraphNode(value.node) && Array.isArray(value.children) && value.children.every(edge)
    && Array.isArray(value.parents) && value.parents.every(edge) && Array.isArray(value.expanded) && value.expanded.every(isSource);
}

export async function failure(response: Response, fallback: string) {
  let message = fallback;
  try { const body = await response.json(); if (record(body) && typeof body.error === "string") message = body.error.slice(0, 500); } catch { /* Keep the fallback. */ }
  return new ApiError(response.status, message);
}

export async function readJson<T>(response: Response, accept: (value: unknown) => value is T, fallback: string): Promise<T> {
  if (!response.ok) throw await failure(response, fallback);
  const value: unknown = await response.json().catch(() => null);
  if (!accept(value)) throw new Error(fallback);
  return value;
}

export const jsonHeaders = { "Content-Type": "application/json", Accept: "application/json" };

export async function searchPublicGraph(query: string, signal?: AbortSignal): Promise<PublicGraphSearchResult> {
  const response = await apiFetch(`/api/public-graph/search?q=${encodeURIComponent(query)}`, { credentials: "same-origin", signal });
  return readJson(response, (value): value is PublicGraphSearchResult => record(value) && Array.isArray(value.shared) && value.shared.every(isPublicGraphNode)
    && Array.isArray(value.wikipedia) && value.wikipedia.every((item) => record(item) && typeof item.wikidataId === "string" && typeof item.label === "string"),
  "Public topics could not be searched. Try again.");
}

export async function recentPublicGraphTopics(signal?: AbortSignal): Promise<PublicGraphNode[]> {
  const response = await apiFetch("/api/public-graph/recent", { credentials: "same-origin", signal });
  const body = await readJson(response, (value): value is { topics: PublicGraphNode[] } => record(value) && Array.isArray(value.topics) && value.topics.every(isPublicGraphNode),
    "Recent topics could not be loaded.");
  return body.topics;
}

export async function openPublicGraphTopic(wikidataId: string, signal?: AbortSignal): Promise<PublicGraphTopic> {
  const response = await apiFetch("/api/public-graph/topics", { method: "POST", credentials: "same-origin", signal, headers: jsonHeaders, body: JSON.stringify({ wikidataId }) });
  return readJson(response, isPublicGraphTopic, "That topic could not be opened. Try again.");
}

export async function readPublicGraphTopic(id: string, signal?: AbortSignal): Promise<PublicGraphTopic> {
  const response = await apiFetch(`/api/public-graph/topics/${encodeURIComponent(id)}`, { credentials: "same-origin", signal });
  return readJson(response, isPublicGraphTopic, "That topic could not be read. Try again.");
}

/** What people already shared about a topic, or null. A look only: it never adds the topic to the shared graph. */
export async function findPublicGraphTopic(wanted: { wikidataId: string } | { label: string }, signal?: AbortSignal): Promise<PublicGraphTopic | null> {
  const query = "wikidataId" in wanted ? `wikidataId=${encodeURIComponent(wanted.wikidataId)}` : `label=${encodeURIComponent(wanted.label.slice(0, 200))}`;
  const response = await apiFetch(`/api/public-graph/topics/find?${query}`, { credentials: "same-origin", signal });
  const body = await readJson(response, (value): value is { topic: PublicGraphTopic | null } => record(value) && (value.topic === null || isPublicGraphTopic(value.topic)),
    "Shared branches could not be read. Try again.");
  return body.topic;
}

/** Expands a topic for everyone; resolves at once when someone already did. */
export async function expandPublicGraphTopic(id: string, source: PublicGraphSource, { signal, onProgress }: { signal?: AbortSignal; onProgress?: (message: string) => void } = {}): Promise<PublicGraphTopic> {
  const response = await apiFetch(`/api/public-graph/topics/${encodeURIComponent(id)}/expand`, {
    method: "POST", credentials: "same-origin", signal, headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" }, body: JSON.stringify({ source }),
  });
  return readStreamed(response, "topic", isPublicGraphTopic, onProgress, "That topic could not be expanded. Try again.");
}

/** Reads streamed work: progress lines, then one "done" line carrying the result under `key`. */
export async function readStreamed<T>(response: Response, key: string, accept: (value: unknown) => value is T, onProgress: ((message: string) => void) | undefined, fallback: string): Promise<T> {
  if (!response.ok) throw await failure(response, fallback);
  const text = await response.text();
  let result: T | null = null;
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let event: unknown;
    try { event = JSON.parse(line); } catch { throw new Error("The answer could not be read. Try again."); }
    if (!record(event)) continue;
    if (event.type === "error") throw new ApiError(typeof event.statusCode === "number" ? event.statusCode : 502, typeof event.error === "string" ? event.error.slice(0, 500) : fallback);
    if (event.type === "progress" && typeof event.message === "string") onProgress?.(event.message.slice(0, 200));
    if (event.type === "done" && accept(event[key])) result = event[key] as T;
  }
  if (!result) throw new Error("The connection ended before it finished. Try again.");
  return result;
}

/** Admin only: hides a topic from everyone's search, recent topics and expansions. */
export async function hidePublicGraphTopic(id: string): Promise<void> {
  const response = await apiFetch(`/api/public-graph/topics/${encodeURIComponent(id)}/hide`, { method: "POST", credentials: "same-origin", headers: jsonHeaders, body: JSON.stringify({ hidden: true }) });
  if (!response.ok) throw await failure(response, "That topic could not be hidden. Try again.");
}

/** A link to read the topic where it came from. */
export function publicGraphTopicUrl(node: PublicGraphNode): string | null {
  if (node.source === "wikipedia") return `https://en.wikipedia.org/wiki/${encodeURIComponent(node.label.replace(/ /gu, "_"))}`;
  if (node.wikidataId) return `https://www.wikidata.org/wiki/${node.wikidataId}`;
  return null;
}

/** What a note made from a public topic starts with: its description and where it came from. */
export function publicGraphNoteContent(node: PublicGraphNode): string {
  const url = publicGraphTopicUrl(node);
  const source = url ? `Source: [${node.label} on ${node.source === "wikipedia" ? "Wikipedia" : "Wikidata"}](${url})` : "Source: a topic AI suggested in the public graph";
  return [node.description.trim(), source].filter(Boolean).join("\n\n") + "\n";
}

export interface PublicGraphTrailStep {
  node: PublicGraphNode;
  action: "open" | "expand" | "save";
  source: PublicGraphSource | null;
  visitedAt: string;
}

const isTrailStep = (value: unknown): value is PublicGraphTrailStep => record(value) && isPublicGraphNode(value.node)
  && ["open", "expand", "save"].includes(value.action as string) && (value.source === null || isSource(value.source)) && typeof value.visitedAt === "string";

/** Where a person's own trail through the public graph is kept: their account, or this browser when signed out. */
export interface PublicGraphTrail {
  read(signal?: AbortSignal): Promise<PublicGraphTrailStep[]>;
  record(step: Omit<PublicGraphTrailStep, "visitedAt">): Promise<void>;
  clear(): Promise<void>;
}

const LOCAL_TRAIL_KEY = "margin-chat:public-graph-trail";
const LOCAL_TRAIL_LIMIT = 500;

export function localPublicGraphTrail(storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null = typeof window === "undefined" ? null : window.localStorage): PublicGraphTrail {
  const load = (): PublicGraphTrailStep[] => {
    try { const value: unknown = JSON.parse(storage?.getItem(LOCAL_TRAIL_KEY) ?? "[]"); return Array.isArray(value) ? value.filter(isTrailStep) : []; }
    catch { return []; }
  };
  return {
    async read() { return load(); },
    async record(step) {
      const next = [{ ...step, visitedAt: new Date().toISOString() }, ...load()].slice(0, LOCAL_TRAIL_LIMIT);
      try { storage?.setItem(LOCAL_TRAIL_KEY, JSON.stringify(next)); } catch { /* A full browser store keeps the older trail. */ }
    },
    async clear() { try { storage?.removeItem(LOCAL_TRAIL_KEY); } catch { /* Nothing to clear. */ } },
  };
}

export function accountPublicGraphTrail(): PublicGraphTrail {
  return {
    async read(signal) {
      const response = await apiFetch("/api/public-graph/trail", { credentials: "same-origin", signal });
      const body = await readJson(response, (value): value is { steps: PublicGraphTrailStep[] } => record(value) && Array.isArray(value.steps) && value.steps.every(isTrailStep),
        "Your trail could not be loaded. Try again.");
      return body.steps;
    },
    async record(step) {
      const response = await apiFetch("/api/public-graph/trail", { method: "POST", credentials: "same-origin", headers: jsonHeaders,
        body: JSON.stringify({ nodeId: step.node.id, action: step.action, source: step.source ?? null }) });
      if (!response.ok) throw await failure(response, "That step could not be saved to your trail.");
    },
    async clear() {
      const response = await apiFetch("/api/public-graph/trail", { method: "DELETE", credentials: "same-origin" });
      if (!response.ok) throw await failure(response, "Your trail could not be cleared. Try again.");
    },
  };
}
