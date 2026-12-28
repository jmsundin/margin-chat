import { HttpError } from "../lib/errors.mjs";
import { createSharedRateLimiter } from "../http/rateLimit.mjs";
import { canPickWalkLinks } from "./walk.mjs";

/**
 * Which topics on the explore map sit near the account's own notes. Read only, both ways:
 * the topics' names and one-line descriptions (public Wikipedia text) are embedded and
 * compared with the vault's search index; no note text is sent anywhere and nothing is
 * written to the vault. The answer names, for each topic that is close, the nearest note.
 */
export const NEAR_NOTES_LIMITS = { topics: 40, label: 200, description: 300, id: 80 };
export const NEAR_NOTES_BODY_LIMIT = 48 * 1024;

const invalid = (message = "That list of topics is not valid.") => new HttpError(400, message);

/** The request's topics, cleaned: `{ id, label, description }` each. */
export function validateNearNotesRequest(payload) {
  if (!payload || typeof payload !== "object" || !Array.isArray(payload.topics)) throw invalid();
  if (!payload.topics.length || payload.topics.length > NEAR_NOTES_LIMITS.topics) throw invalid(`Send 1 to ${NEAR_NOTES_LIMITS.topics} topics at a time.`);
  const seen = new Set();
  return payload.topics.map((topic) => {
    const id = typeof topic?.id === "string" ? topic.id : "";
    const label = typeof topic?.label === "string" ? topic.label.replace(/\s+/gu, " ").trim() : "";
    if (!id || id.length > NEAR_NOTES_LIMITS.id || !label || label.length > NEAR_NOTES_LIMITS.label || seen.has(id)) throw invalid();
    seen.add(id);
    const description = typeof topic.description === "string" ? topic.description.replace(/\s+/gu, " ").trim().slice(0, NEAR_NOTES_LIMITS.description) : "";
    return { id, label, description };
  });
}

export function createExploreNearNotesService({ vaultPassages, createUsageContext, database, limits = {} }) {
  // A walk of 300 articles asks eight times; this stops a script, not a person.
  const byUser = createSharedRateLimiter({ name: "exploreNearNotesByUser", max: 240, windowMs: 60 * 60 * 1000, ...limits.exploreNearNotesByUser, store: database });

  async function near({ payload, user, signal }) {
    if (!user?.id) throw new HttpError(401, "Sign in to see which topics are near your notes.");
    if (!canPickWalkLinks(user)) throw new HttpError(402, "Marking topics near your notes needs the Cloud + AI plan or AI credit.");
    const topics = validateNearNotesRequest(payload);
    if (!vaultPassages?.available || !vaultPassages.nearTexts) return { near: [], indexed: false };
    await byUser.check(user.id);
    await byUser.record(user.id);
    // The embeddings are metered like any other AI request.
    const context = await createUsageContext({ user, signal, operation: "explore-near-notes" });
    const found = await vaultPassages.nearTexts({
      // Notes and documents only: a mark opens the note, and a match inside a PDF has no note to open.
      userId: user.id, context, sourceKind: "conversation",
      texts: topics.map((topic) => ({ id: topic.id, title: topic.label, content: topic.description })),
    });
    return {
      near: found.near.map((entry) => ({ id: entry.id, similarity: entry.similarity,
        note: { id: entry.note.id, title: String(entry.note.title ?? "").slice(0, 300), kind: entry.note.kind ?? null, sourceKind: entry.note.sourceKind } })),
      indexed: found.indexed === true,
      ...(found.warning ? { warning: found.warning, warningKind: found.warningKind } : {}),
    };
  }

  return { near };
}
