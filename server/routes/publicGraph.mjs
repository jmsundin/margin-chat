import { jsonHeaders, readJsonBody, sendJson } from "../http/json.mjs";
import { HttpError } from "../lib/errors.mjs";
import { createRequestAbortScope, writeChatStreamEvent } from "./chat.mjs";

export const PUBLIC_GRAPH_ROUTES = [
  "publicGraphSearch", "publicGraphRecent", "publicGraphOpen", "publicGraphNode", "publicGraphExpand", "publicGraphHide",
  "publicGraphTrailRead", "publicGraphTrailRecord", "publicGraphTrailClear",
];

// The same for everyone, so a short shared cache is fine; signed-in requests stay private.
const shared = (user) => user ? { "Cache-Control": "private, no-store" } : { "Cache-Control": "public, max-age=30, s-maxage=30" };
const noStore = { "Cache-Control": "private, no-store" };

function requireWorkspaceJson(request, workspaceCredential) {
  if ((!workspaceCredential && request.headers["sec-fetch-site"] === "cross-site") || !String(request.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
    throw new HttpError(403, "Explore public topics from Margin Chat.");
  }
}

export async function handlePublicGraphRequest({ route, request, response, url, user, address, publicGraph, workspaceCredential = false }) {
  if (route.id === "publicGraphSearch") {
    sendJson(response, 200, await publicGraph.search({ query: url.searchParams.get("q"), address }), noStore);
    return;
  }
  if (route.id === "publicGraphRecent") {
    sendJson(response, 200, await publicGraph.recent(), shared(user));
    return;
  }
  if (route.id === "publicGraphNode") {
    sendJson(response, 200, await publicGraph.readNode({ id: route.params.id, user }), user?.role === "admin" ? noStore : shared(user));
    return;
  }
  if (route.id === "publicGraphTrailRead") {
    sendJson(response, 200, await publicGraph.readTrail({ user }), noStore);
    return;
  }
  if (route.id === "publicGraphTrailClear") {
    sendJson(response, 200, await publicGraph.clearTrail({ user }), noStore);
    return;
  }
  requireWorkspaceJson(request, workspaceCredential);
  if (route.id === "publicGraphOpen") {
    sendJson(response, 200, await publicGraph.openTopic({ payload: await readJsonBody(request, 2048), address }), noStore);
    return;
  }
  if (route.id === "publicGraphHide") {
    sendJson(response, 200, await publicGraph.setHidden({ id: route.params.id, payload: await readJsonBody(request, 2048), user }), noStore);
    return;
  }
  if (route.id === "publicGraphTrailRecord") {
    sendJson(response, 200, await publicGraph.recordTrail({ user, payload: await readJsonBody(request, 2048) }), noStore);
    return;
  }
  // Expanding streams progress, then the topic with its new children.
  const scope = createRequestAbortScope(request, response);
  const startStream = () => {
    if (response.headersSent) return;
    response.writeHead(200, { ...jsonHeaders, "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "private, no-store, no-transform", "X-Accel-Buffering": "no" });
    response.flushHeaders?.();
  };
  try {
    const payload = await readJsonBody(request, 2048);
    const result = await publicGraph.expand({ id: route.params.id, payload, user, address, signal: scope.signal, onProgress(message) {
      scope.signal.throwIfAborted();
      startStream(); writeChatStreamEvent(response, { type: "progress", message });
    } });
    scope.signal.throwIfAborted();
    startStream(); writeChatStreamEvent(response, { type: "done", topic: result });
    response.end();
  } catch (error) {
    if (!scope.signal.aborted) throw error;
  } finally { scope.dispose(); }
}
