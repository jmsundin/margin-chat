import { readJsonBody, sendJson } from "../http/json.mjs";
import { HttpError } from "../lib/errors.mjs";
import { WALK_PICK_BODY_LIMIT } from "../explore/walk.mjs";
import { EXPLORE_WALK_BODY_LIMIT } from "../explore/walks.mjs";
import { NEAR_NOTES_BODY_LIMIT } from "../explore/nearNotes.mjs";
import { SUBTOPIC_BODY_LIMIT } from "../explore/subtopics.mjs";
import { createRequestAbortScope } from "./chat.mjs";

/** Explore's own routes: walks through Wikipedia. All of them need a signed-in account. */
export const EXPLORE_ROUTES = ["exploreWalkPicks", "exploreSubtopics", "exploreWalks", "exploreWalk", "exploreNearNotes"];

const noStore = { "Cache-Control": "private, no-store" };

function requireWorkspaceJson(request, workspaceCredential) {
  if ((!workspaceCredential && request.headers["sec-fetch-site"] === "cross-site") || !String(request.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
    throw new HttpError(403, "Explore from your Margin Chat workspace.");
  }
}

export async function handleExploreRequest({ route, request, response, user, exploreWalk, exploreWalks, exploreNearNotes, exploreSubtopics, workspaceCredential = false }) {
  // Saved walks: the account's own, on every device. Any signed-in account keeps them.
  if (route.id === "exploreWalks") {
    if (request.method === "GET") { sendJson(response, 200, await exploreWalks.list({ user }), noStore); return; }
    requireWorkspaceJson(request, workspaceCredential);
    sendJson(response, 200, await exploreWalks.create({ user, body: await readJsonBody(request, EXPLORE_WALK_BODY_LIMIT) }), noStore);
    return;
  }
  if (route.id === "exploreWalk") {
    const id = route.params.id;
    if (request.method === "GET") { sendJson(response, 200, await exploreWalks.read({ user, id }), noStore); return; }
    if (request.method === "DELETE") { sendJson(response, 200, await exploreWalks.remove({ user, id }), noStore); return; }
    requireWorkspaceJson(request, workspaceCredential);
    sendJson(response, 200, await exploreWalks.update({ user, id, body: await readJsonBody(request, EXPLORE_WALK_BODY_LIMIT) }), noStore);
    return;
  }
  if (route.id === "exploreWalkPicks") {
    requireWorkspaceJson(request, workspaceCredential);
    // Stopping the walk closes the request, which stops the AI call it was paying for.
    const scope = createRequestAbortScope(request, response);
    try {
      const payload = await readJsonBody(request, WALK_PICK_BODY_LIMIT);
      const result = await exploreWalk.pickLinks({ payload, user, signal: scope.signal });
      scope.signal.throwIfAborted();
      sendJson(response, 200, result, noStore);
    } catch (error) {
      if (!scope.signal.aborted) throw error;
    } finally { scope.dispose(); }
    return;
  }
  if (route.id === "exploreSubtopics") {
    requireWorkspaceJson(request, workspaceCredential);
    const scope = createRequestAbortScope(request, response);
    try {
      const payload = await readJsonBody(request, SUBTOPIC_BODY_LIMIT);
      const result = await exploreSubtopics.outline({ payload, user, signal: scope.signal });
      scope.signal.throwIfAborted();
      sendJson(response, 200, result, noStore);
    } catch (error) {
      if (!scope.signal.aborted) throw error;
    } finally { scope.dispose(); }
    return;
  }
  if (route.id === "exploreNearNotes") {
    requireWorkspaceJson(request, workspaceCredential);
    const scope = createRequestAbortScope(request, response);
    try {
      const payload = await readJsonBody(request, NEAR_NOTES_BODY_LIMIT);
      const result = await exploreNearNotes.near({ payload, user, signal: scope.signal });
      scope.signal.throwIfAborted();
      sendJson(response, 200, result, noStore);
    } catch (error) {
      if (!scope.signal.aborted) throw error;
    } finally { scope.dispose(); }
    return;
  }
  throw new HttpError(404, "Not found.");
}
