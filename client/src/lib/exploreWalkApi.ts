import { formatCost, getModelListPrice } from "@margin-chat/workspace-contracts/modelPrices";
import { apiFetch } from "./apiTransport";
import { ApiError } from "./apiError";
import { estimateWalkPickTokens, type WalkPickRequest, type WalkSettings, type WalkSources } from "./exploreWalk";
import { isNearNote, nearNoteBatches, type NearNotes, type NearNoteTopic } from "./walkSteering";

/**
 * AI link picks for a walk (server/explore/walk.mjs). The device sends each article's ranked link
 * titles; the answer says which of them to follow. The names of the person's topic groups go
 * along only when they leave that switch on, and never any note text.
 */

export interface WalkPickCost { amountMicros: number; estimated: boolean }
export interface WalkPickAnswer { picks: Map<string, string[]>; cost: WalkPickCost | null }

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const SECTION_LIMIT = 120, INTEREST_LIMIT = 80, MAX_INTERESTS = 40, FOCUS_LIMIT = 200;

/** Topic group names as they are sent to AI: trimmed, without repeats, the first 40. */
export function walkInterests(names: readonly string[]): string[] {
  return [...new Set(names.map((name) => name.replace(/\s+/g, " ").trim().slice(0, INTEREST_LIMIT)).filter(Boolean))].slice(0, MAX_INTERESTS);
}

export async function requestWalkPicks({ userId, request, focus = "", interests = [], signal }: {
  userId: string; request: WalkPickRequest; focus?: string; interests?: readonly string[]; signal?: AbortSignal;
}): Promise<WalkPickAnswer> {
  const body = {
    start: request.start.slice(0, 200), step: request.step, steps: request.steps, perArticle: request.perArticle,
    ...(focus.trim() ? { focus: focus.replace(/\s+/g, " ").trim().slice(0, FOCUS_LIMIT) } : {}),
    ...(interests.length ? { interests: walkInterests(interests) } : {}),
    articles: request.articles.map((article) => ({ id: article.id, title: article.title.slice(0, 200), path: article.path.slice(-4).map((title) => title.slice(0, 200)),
      candidates: article.candidates.map((candidate) => ({ title: candidate.title.slice(0, 200), kind: candidate.kind, section: candidate.section ? candidate.section.slice(0, SECTION_LIMIT) : null })) })),
  };
  const response = await apiFetch("/api/explore/walk/picks", {
    method: "POST", credentials: "same-origin", signal,
    headers: { "Content-Type": "application/json", Accept: "application/json", "X-Margin-Vault-User": userId },
    body: JSON.stringify(body),
  });
  const answer: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(response.status, record(answer) && typeof answer.error === "string" ? answer.error.slice(0, 500) : "AI could not pick the links.");
  const picks = new Map<string, string[]>();
  if (record(answer) && record(answer.picks)) {
    for (const [id, titles] of Object.entries(answer.picks)) {
      if (Array.isArray(titles)) picks.set(id, titles.filter((title): title is string => typeof title === "string").slice(0, 12));
    }
  }
  const cost = record(answer) && record(answer.cost) && typeof answer.cost.amountMicros === "number" && Number.isFinite(answer.cost.amountMicros)
    ? { amountMicros: Math.max(0, answer.cost.amountMicros), estimated: answer.cost.estimated === true } : null;
  return { picks, cost };
}

/** What AI's part of a walk came to, and why it fell back to Wikipedia's order, if it did. */
export interface WalkPickTally { requests: number; costMicros: number; costKnown: boolean; estimated: boolean; fellBack: string | null }

/**
 * The walk's `pick` source backed by AI. A failed request never ends the walk: that step follows
 * Wikipedia's own order instead and the reason is kept. After a refusal that will repeat (signed
 * out, no credit, too many requests) AI is not asked again for the rest of the walk.
 */
export function aiWalkPicker({ userId, focus, interests, onAuthExpired }: { userId: string; focus?: string; interests?: readonly string[]; onAuthExpired?: () => void }): { pick: NonNullable<WalkSources["pick"]>; tally: WalkPickTally } {
  const tally: WalkPickTally = { requests: 0, costMicros: 0, costKnown: true, estimated: false, fellBack: null };
  let off = false;
  const pick: NonNullable<WalkSources["pick"]> = async (request, signal) => {
    if (off) return new Map();
    try {
      const answer = await requestWalkPicks({ userId, request, focus, interests, signal });
      tally.requests += 1;
      if (answer.cost) { tally.costMicros += answer.cost.amountMicros; tally.estimated ||= answer.cost.estimated; }
      else tally.costKnown = false;
      return answer.picks;
    } catch (error) {
      if (signal?.aborted) throw error;
      tally.fellBack = error instanceof Error ? error.message : "AI could not pick the links.";
      if (error instanceof ApiError && [401, 402, 403, 429].includes(error.statusCode)) off = true;
      if (error instanceof ApiError && error.statusCode === 401) onAuthExpired?.();
      return new Map();
    }
  };
  return { pick, tally };
}

/** The fast model the server uses for picks, at list price, when the price table has no entry. */
const FALLBACK_RATES = { input: 100_000, output: 500_000 };

/** An upper estimate of what AI link picks cost for a walk, in micro-dollars, before it runs. */
export function estimateWalkPickCost(settings: Partial<WalkSettings>, interests = 0): number {
  const { inputTokens, outputTokens } = estimateWalkPickTokens(settings, interests);
  const price = getModelListPrice("openai", "gpt-6-luna") ?? FALLBACK_RATES;
  return Math.ceil((inputTokens * price.input + outputTokens * price.output) / 1_000_000);
}

/** "under 1 cent" or "about 3 cents": an estimate is never shown to four decimals. */
export function formatWalkEstimate(micros: number): string {
  const cents = micros / 10_000;
  return cents < 1 ? "under 1 cent" : `about ${Math.ceil(cents)} cents`;
}

/** What AI's part of a finished walk says, after the walk's own summary. */
export function walkPickSummary(tally: WalkPickTally): string {
  const parts: string[] = [];
  if (tally.requests) {
    parts.push(tally.costKnown && tally.costMicros > 0 ? `AI picked the links for ${formatCost(tally.costMicros)}${tally.estimated ? " (estimate)" : ""}.`
      : "AI picked the links.");
  }
  if (tally.fellBack) parts.push(`${tally.requests ? "For part of the walk" : "AI could not pick the links, so"} Wikipedia's own order was used: ${tally.fellBack}`);
  return parts.join(" ");
}

/** What one near-notes request found. `indexed` is false when the vault has nothing to compare with yet. */
export interface NearNotesAnswer { marks: NearNotes; indexed: boolean }

/**
 * Which of these topics sit near a saved note (server/explore/nearNotes.mjs). Only the topics'
 * names and Wikipedia's one-line descriptions are sent; the answer names the nearest note of each
 * topic that is close. Nothing is written anywhere.
 */
export async function requestNearNotes({ userId, topics, signal }: { userId: string; topics: readonly NearNoteTopic[]; signal?: AbortSignal }): Promise<NearNotesAnswer> {
  const response = await apiFetch("/api/explore/near-notes", {
    method: "POST", credentials: "same-origin", signal,
    headers: { "Content-Type": "application/json", Accept: "application/json", "X-Margin-Vault-User": userId },
    body: JSON.stringify({ topics: topics.map((topic) => ({ id: topic.id, label: topic.label.slice(0, 200), description: topic.description.slice(0, 300) })) }),
  });
  const answer: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(response.status, record(answer) && typeof answer.error === "string" ? answer.error.slice(0, 500) : "Could not compare the walk with your notes.");
  const asked = new Set(topics.map((topic) => topic.id));
  const marks: NearNotes = {};
  if (record(answer) && Array.isArray(answer.near)) {
    for (const entry of answer.near) {
      if (!record(entry) || typeof entry.id !== "string" || !asked.has(entry.id) || !record(entry.note)) continue;
      const note = { id: entry.note.id, title: entry.note.title, similarity: entry.similarity };
      // Only notes and documents can be opened from the mark; a match inside an uploaded file is left out.
      if (entry.note.sourceKind === "conversation" && isNearNote(note)) marks[entry.id] = note;
    }
  }
  return { marks, indexed: record(answer) && answer.indexed === true };
}

/**
 * Marks for a whole walk, 40 topics a request, one request at a time. It never fails the walk:
 * on the first refusal or error it stops and returns what it has, with the reason.
 */
export async function findNearNotes({ userId, topics, signal, onAuthExpired }: {
  userId: string; topics: readonly NearNoteTopic[]; signal?: AbortSignal; onAuthExpired?: () => void;
}): Promise<{ marks: NearNotes; indexed: boolean; failed: string | null }> {
  const marks: NearNotes = {};
  let indexed = false;
  for (const batch of nearNoteBatches(topics)) {
    try {
      const answer = await requestNearNotes({ userId, topics: batch, signal });
      Object.assign(marks, answer.marks);
      indexed ||= answer.indexed;
    } catch (error) {
      if (signal?.aborted) throw error;
      if (error instanceof ApiError && error.statusCode === 401) onAuthExpired?.();
      return { marks, indexed, failed: error instanceof Error ? error.message : "Could not compare the walk with your notes." };
    }
  }
  return { marks, indexed, failed: null };
}
