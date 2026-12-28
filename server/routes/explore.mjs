import { readJsonBody, sendJson } from "../http/json.mjs";
import { HttpError } from "../lib/errors.mjs";
import { WALK_PICK_BODY_LIMIT } from "../explore/walk.mjs";
import { createRequestAbortScope } from "./chat.mjs";

/** Explore's own routes: walks through Wikipedia. All of them need a signed-in account. */
export const EXPLORE_ROUTES = ["exploreWalkPicks"];

const noStore = { "Cache-Control": "private, no-store" };

function requireWorkspaceJson(request, workspaceCredential) {
  if ((!workspaceCredential && request.headers["sec-fetch-site"] === "cross-site") || !String(request.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
    throw new HttpError(403, "Explore from your Margin Chat workspace.");
  }
}

export async function handleExploreRequest({ route, request, response, user, exploreWalk, workspaceCredential = false }) {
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
  throw new HttpError(404, "Not found.");
}
