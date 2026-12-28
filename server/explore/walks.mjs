import { randomUUID } from "node:crypto";
import { HttpError } from "../lib/errors.mjs";

/**
 * Saved walks through Wikipedia: the account's own copy of a walk's map, so it opens on every
 * device. A walk is never part of the vault and never shared. Nothing is deleted to make room:
 * past the limit a new walk is refused until the person deletes one themselves.
 */

export const EXPLORE_WALK_LIMITS = Object.freeze({ maxWalks: 50, maxItems: 600, maxLinks: 4000, maxWalkBytes: 900 * 1024, title: 200 });
/** The largest request: one walk's map plus its title and summary. */
export const EXPLORE_WALK_BODY_LIMIT = EXPLORE_WALK_LIMITS.maxWalkBytes + 16 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const record = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const missing = () => new HttpError(404, "That walk is no longer in your walks.");

function shortText(value, maximum) {
  return typeof value === "string" ? value.replace(/\s+/gu, " ").trim().slice(0, maximum) : "";
}
function wholeNumber(value, maximum) {
  return Number.isInteger(value) && value >= 0 ? Math.min(value, maximum) : 0;
}

/** A walk as the client sends it: a title, a few facts for the list, and the map with its links. */
export function validateExploreWalk(body) {
  if (!record(body)) throw new HttpError(400, "Send the walk as { title, summary, walk }.");
  const title = shortText(body.title, EXPLORE_WALK_LIMITS.title);
  if (!title) throw new HttpError(400, "A walk needs a title.");
  const walk = body.walk;
  if (!record(walk) || !record(walk.exploration) || walk.exploration.version !== 1 || !record(walk.exploration.items)) throw new HttpError(400, "The walk's map could not be read.");
  const items = Object.keys(walk.exploration.items).length;
  if (!items) throw new HttpError(400, "A walk with no articles is not saved.");
  if (items > EXPLORE_WALK_LIMITS.maxItems) throw new HttpError(413, `A saved walk holds at most ${EXPLORE_WALK_LIMITS.maxItems} articles.`);
  const links = walk.links === undefined ? [] : walk.links;
  if (!Array.isArray(links) || links.length > EXPLORE_WALK_LIMITS.maxLinks
    || links.some((pair) => !Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== "string" || typeof pair[1] !== "string")) {
    throw new HttpError(400, "The walk's links could not be read.");
  }
  const kept = { exploration: walk.exploration, links };
  if (Buffer.byteLength(JSON.stringify(kept), "utf8") > EXPLORE_WALK_LIMITS.maxWalkBytes) throw new HttpError(413, "This walk is too large to save. Remove some branches and try again.");
  const given = record(body.summary) ? body.summary : {};
  const summary = {
    startId: shortText(given.startId, 300), startLabel: shortText(given.startLabel, EXPLORE_WALK_LIMITS.title),
    steps: wholeNumber(given.steps, 99), articles: items, ai: given.ai === true,
  };
  return { title, summary, walk: kept };
}

export function createExploreWalksService({ database, createId = randomUUID }) {
  function owner(user) {
    if (!user?.id) throw new HttpError(401, "Sign in to keep your walks.");
    return user.id;
  }
  function walkId(id) {
    if (typeof id !== "string" || !UUID.test(id)) throw missing();
    return id;
  }

  async function list({ user }) {
    return { walks: await database.listExploreWalks({ userId: owner(user), limit: EXPLORE_WALK_LIMITS.maxWalks }), limit: EXPLORE_WALK_LIMITS.maxWalks };
  }

  async function read({ user, id }) {
    const walk = await database.readExploreWalk({ userId: owner(user), id: walkId(id) });
    if (!walk) throw missing();
    return { walk };
  }

  async function create({ user, body }) {
    const userId = owner(user);
    const input = validateExploreWalk(body);
    if (await database.countExploreWalks({ userId }) >= EXPLORE_WALK_LIMITS.maxWalks) {
      throw new HttpError(409, `You have ${EXPLORE_WALK_LIMITS.maxWalks} saved walks, which is the most an account keeps. Delete one you no longer need, then this walk can be saved. It stays on this device meanwhile.`);
    }
    return { walk: await database.createExploreWalk({ userId, id: createId(), ...input }) };
  }

  async function update({ user, id, body }) {
    const userId = owner(user);
    const input = validateExploreWalk(body);
    const walk = await database.updateExploreWalk({ userId, id: walkId(id), ...input });
    if (!walk) throw missing();
    return { walk };
  }

  async function remove({ user, id }) {
    if (!await database.deleteExploreWalk({ userId: owner(user), id: walkId(id) })) throw missing();
    return { ok: true };
  }

  return { list, read, create, update, remove };
}
