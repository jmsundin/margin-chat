import { HttpError } from "../lib/errors.mjs";

/** A send holds at most a few hundred ids; this is plenty. */
export const DOCUMENT_HISTORY_BODY_LIMIT = 128 * 1024;
/** How many documents a send may move at once (a device's first send carries its own history). */
const MAX_SEND = 500;
/** How many documents the account remembers, newest first. Older ones fall back to when they were made. */
export const DOCUMENT_HISTORY_KEEP = 1000;
/** Document ids are UUIDs or vault file ids such as "file:Papers/a.pdf". */
const MAX_ID = 512;
/** A device's clock may run a little fast; further ahead than this is treated as now. */
const CLOCK_SLACK_MS = 5 * 60 * 1000;
/** Before Margin Chat existed: a broken clock or a bad value. */
const EARLIEST = Date.UTC(2020, 0, 1);

function readViewed(body, now) {
  const viewed = body && typeof body === "object" && !Array.isArray(body) ? body.viewed ?? {} : null;
  if (!viewed || typeof viewed !== "object" || Array.isArray(viewed)) throw new HttpError(400, "Send history as { viewed: { documentId: milliseconds } }.");
  const entries = Object.entries(viewed);
  if (entries.length > MAX_SEND) throw new HttpError(413, `Send at most ${MAX_SEND} documents at a time.`);
  const accepted = {};
  for (const [id, at] of entries) {
    if (!id || id.length > MAX_ID) throw new HttpError(400, "A document id must be 1 to 512 characters.");
    if (typeof at !== "number" || !Number.isFinite(at)) throw new HttpError(400, "Each time must be milliseconds since 1970.");
    if (at < EARLIEST) continue;
    accepted[id] = Math.min(Math.round(at), now + CLOCK_SLACK_MS);
  }
  return accepted;
}

/**
 * When the person last opened or worked in each document, kept on the account so every
 * device (phone, desktop app, website) lists Recently viewed in the same order.
 */
export function createDocumentHistoryService({ database, now = () => Date.now() }) {
  async function read({ userId }) {
    return { viewed: await database.readDocumentHistory({ userId, limit: DOCUMENT_HISTORY_KEEP }) };
  }
  async function record({ userId, body }) {
    const viewed = readViewed(body, now());
    await database.recordDocumentHistory({ userId, viewed, keep: DOCUMENT_HISTORY_KEEP });
    return read({ userId });
  }
  return { read, record };
}
