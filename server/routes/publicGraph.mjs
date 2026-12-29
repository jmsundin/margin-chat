import { jsonHeaders, readJsonBody, sendJson } from "../http/json.mjs";
import { HttpError } from "../lib/errors.mjs";
import { createRequestAbortScope, writeChatStreamEvent } from "./chat.mjs";

export const PUBLIC_GRAPH_ROUTES = [
  "publicGraphSearch", "publicGraphRecent", "publicGraphOpen", "publicGraphFind", "publicGraphNode", "publicGraphExpand", "publicGraphHide",
  "publicGraphTrailRead", "publicGraphTrailRecord", "publicGraphTrailClear",
  "publicGraphRoadmaps", "publicGraphRoadmapCreate", "publicGraphRoadmapDraft", "publicGraphRoadmap", "publicGraphRoadmapHide",
  "publicGraphLesson", "publicGraphLessonWrite",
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
  if (route.id === "publicGraphFind") {
    sendJson(response, 200, await publicGraph.findTopic({ wikidataId: url.searchParams.get("wikidataId"), label: url.searchParams.get("label") }), noStore);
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
  if (route.id === "publicGraphRoadmaps") {
    sendJson(response, 200, await publicGraph.listRoadmaps(), shared(user));
    return;
  }
  if (route.id === "publicGraphRoadmap") {
    sendJson(response, 200, await publicGraph.readRoadmap({ id: route.params.id, user }), user?.role === "admin" ? noStore : shared(user));
    return;
  }
  if (route.id === "publicGraphLesson") {
    sendJson(response, 200, await publicGraph.readLesson({ id: route.params.id, address }), shared(user));
    return;
  }
  requireWorkspaceJson(request, workspaceCredential);
  if (route.id === "publicGraphRoadmapCreate") {
    sendJson(response, 200, await publicGraph.createRoadmap({ payload: await readJsonBody(request, 8192), address }), noStore);
    return;
  }
  if (route.id === "publicGraphRoadmapHide") {
    sendJson(response, 200, await publicGraph.setRoadmapHidden({ id: route.params.id, payload: await readJsonBody(request, 2048), user }), noStore);
    return;
  }
  if (route.id === "publicGraphRoadmapDraft") {
    await streamResult(request, response, (payload, signal, onProgress) => publicGraph.draftRoadmap({ payload, user, address, signal, onProgress }), "roadmap");
    return;
  }
  if (route.id === "publicGraphLessonWrite") {
    await streamResult(request, response, (_payload, signal, onProgress) => publicGraph.writeLesson({ id: route.params.id, user, signal, onProgress }), "lesson");
    return;
  }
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
  await streamResult(request, response, (payload, signal, onProgress) => publicGraph.expand({ id: route.params.id, payload, user, address, signal, onProgress }), "topic");
}

/** AI or Wikipedia work streams progress lines, then one "done" line carrying the result under `key`. */
async function streamResult(request, response, work, key) {
  const scope = createRequestAbortScope(request, response);
  const startStream = () => {
    if (response.headersSent) return;
    response.writeHead(200, { ...jsonHeaders, "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "private, no-store, no-transform", "X-Accel-Buffering": "no" });
    response.flushHeaders?.();
  };
  try {
    const payload = await readJsonBody(request, 2048);
    const result = await work(payload, scope.signal, (message) => {
      scope.signal.throwIfAborted();
      startStream(); writeChatStreamEvent(response, { type: "progress", message });
    });
    scope.signal.throwIfAborted();
    startStream(); writeChatStreamEvent(response, { type: "done", [key]: result });
    response.end();
  } catch (error) {
    if (!scope.signal.aborted) throw error;
  } finally { scope.dispose(); }
}
