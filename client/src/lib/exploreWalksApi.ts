import { apiFetch } from "./apiTransport";
import { ApiError } from "./apiError";
import { parseExploration, type MapExploration } from "./mapExploration";
import { isExplorerLinks, type ExplorerLinks } from "./topicExplorer";

/**
 * Saved walks (server/explore/walks.mjs): the account's copy of a walk's map, so a walk made on
 * one device opens on another. A walk is never part of the vault.
 */

export interface SavedWalkSummary { startId: string; startLabel: string; steps: number; articles: number; ai: boolean }
export interface SavedWalkMeta { id: string; title: string; summary: SavedWalkSummary; createdAt: string; updatedAt: string }
export interface SavedWalk extends SavedWalkMeta { exploration: MapExploration; links: ExplorerLinks }
export interface SavedWalkInput { title: string; summary: SavedWalkSummary; exploration: MapExploration; links: ExplorerLinks }

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const headers = (userId: string, json = false) => ({ Accept: "application/json", "X-Margin-Vault-User": userId, ...(json ? { "Content-Type": "application/json" } : {}) });

async function failure(response: Response, fallback: string): Promise<ApiError> {
  const body = await response.json().catch(() => null);
  return new ApiError(response.status, typeof body?.error === "string" ? body.error.slice(0, 500) : fallback);
}

function readMeta(value: unknown): SavedWalkMeta | null {
  if (!record(value) || typeof value.id !== "string" || typeof value.title !== "string") return null;
  const summary = record(value.summary) ? value.summary : {};
  const count = (number: unknown) => typeof number === "number" && Number.isFinite(number) && number >= 0 ? Math.round(number) : 0;
  const date = (text: unknown) => typeof text === "string" ? text : "";
  return { id: value.id, title: value.title.slice(0, 200),
    summary: { startId: typeof summary.startId === "string" ? summary.startId : "", startLabel: typeof summary.startLabel === "string" ? summary.startLabel : "",
      steps: count(summary.steps), articles: count(summary.articles), ai: summary.ai === true },
    createdAt: date(value.createdAt), updatedAt: date(value.updatedAt) };
}

export async function listSavedWalks(userId: string, signal?: AbortSignal): Promise<{ walks: SavedWalkMeta[]; limit: number }> {
  const response = await apiFetch("/api/explore/walks", { credentials: "same-origin", signal, headers: headers(userId) });
  if (!response.ok) throw await failure(response, "Your walks could not be loaded.");
  const body: unknown = await response.json();
  const walks = record(body) && Array.isArray(body.walks) ? body.walks.flatMap((item) => readMeta(item) ?? []) : [];
  return { walks, limit: record(body) && typeof body.limit === "number" ? body.limit : 50 };
}

export async function readSavedWalk(userId: string, id: string, signal?: AbortSignal): Promise<SavedWalk> {
  const response = await apiFetch(`/api/explore/walks/${encodeURIComponent(id)}`, { credentials: "same-origin", signal, headers: headers(userId) });
  if (!response.ok) throw await failure(response, "That walk could not be opened.");
  const body: unknown = await response.json();
  const walk = record(body) ? body.walk : null;
  const meta = readMeta(walk);
  const exploration = record(walk) && record(walk.walk) ? parseExploration(walk.walk.exploration) : null;
  if (!meta || !exploration) throw new Error("That walk could not be read.");
  const links = record(walk) && record(walk.walk) && isExplorerLinks(walk.walk.links) ? walk.walk.links : [];
  return { ...meta, exploration, links };
}

/** Saves a walk: a new one, or over the saved walk with `id`. */
export async function saveWalk(userId: string, input: SavedWalkInput, id?: string, signal?: AbortSignal): Promise<SavedWalkMeta> {
  const response = await apiFetch(id ? `/api/explore/walks/${encodeURIComponent(id)}` : "/api/explore/walks", {
    method: id ? "PUT" : "POST", credentials: "same-origin", signal, headers: headers(userId, true),
    body: JSON.stringify({ title: input.title.slice(0, 200), summary: input.summary, walk: { exploration: input.exploration, links: input.links } }),
  });
  if (!response.ok) throw await failure(response, "The walk could not be saved to your account.");
  const body: unknown = await response.json();
  const meta = readMeta(record(body) ? body.walk : null);
  if (!meta) throw new Error("The walk could not be saved to your account.");
  return meta;
}

export async function deleteSavedWalk(userId: string, id: string): Promise<void> {
  const response = await apiFetch(`/api/explore/walks/${encodeURIComponent(id)}`, { method: "DELETE", credentials: "same-origin", headers: headers(userId) });
  if (!response.ok && response.status !== 404) throw await failure(response, "That walk could not be deleted.");
}

/** "100 articles · 3 steps · AI picks · Dec 27" for the list of walks. */
export function savedWalkLine(walk: SavedWalkMeta): string {
  const parts = [`${walk.summary.articles} article${walk.summary.articles === 1 ? "" : "s"}`];
  if (walk.summary.steps) parts.push(`${walk.summary.steps} step${walk.summary.steps === 1 ? "" : "s"}`);
  if (walk.summary.ai) parts.push("AI picks");
  const changed = Date.parse(walk.updatedAt);
  if (Number.isFinite(changed)) parts.push(new Date(changed).toLocaleDateString(undefined, { month: "short", day: "numeric" }));
  return parts.join(" · ");
}
