import {
  CAPTURE_API_PATH,
  CONNECTION_API_PATH,
  EXTENSION_SESSION_API_PATH,
  EXTENSION_WORKSPACE_SESSION_API_PATH,
  SAVED_TABS_API_PATH,
} from "@margin-chat/capture-contracts";

// Both the local server and the deployed catch-all dispatch this same registry.
// Route IDs let feature handlers evolve without repeating paths or methods.
export const API_ROUTES = Object.freeze([
  { id: "health", methods: ["GET"], path: "/api/health" },
  { id: "billingWebhook", methods: ["POST"], path: "/api/billing/webhook" },
  { id: "extensionSession", methods: ["POST", "DELETE"], path: EXTENSION_SESSION_API_PATH },
  { id: "extensionWorkspaceSession", methods: ["POST"], path: EXTENSION_WORKSPACE_SESSION_API_PATH },
  { id: "captureCreate", methods: ["POST"], path: CAPTURE_API_PATH },
  { id: "captureConnection", methods: ["GET"], path: CONNECTION_API_PATH },
  { id: "savedTabs", methods: ["POST"], path: SAVED_TABS_API_PATH },
  { id: "desktopRelease", methods: ["GET"], path: "/api/downloads/desktop" },
  { id: "desktopDownload", methods: ["GET"], path: "/api/downloads/desktop/:target", parameters: { target: "mac|windows|linux|linux-deb" } },
  { id: "trialTopics", methods: ["GET"], path: "/api/trial/topics" },
  { id: "authSession", methods: ["GET"], path: "/api/auth/session" },
  { id: "authSignup", methods: ["POST"], path: "/api/auth/signup" },
  { id: "authLogin", methods: ["POST"], path: "/api/auth/login" },
  { id: "passwordResetRequest", methods: ["POST"], path: "/api/auth/password-reset/request" },
  { id: "passwordResetConfirm", methods: ["POST"], path: "/api/auth/password-reset/confirm" },
  { id: "emailVerify", methods: ["POST"], path: "/api/auth/email/verify" },
  { id: "emailVerificationRequest", methods: ["POST"], path: "/api/auth/email/verification" },
  { id: "authLogout", methods: ["POST"], path: "/api/auth/logout" },
  { id: "billingCheckout", methods: ["POST"], path: "/api/billing/checkout" },
  { id: "billingPlans", methods: ["GET"], path: "/api/billing/plans" },
  { id: "billingTopUp", methods: ["POST"], path: "/api/billing/topup" },
  { id: "billingUpgrade", methods: ["POST"], path: "/api/billing/upgrade" },
  { id: "billingDashboard", methods: ["GET"], path: "/api/billing/dashboard" },
  { id: "captureToken", methods: ["GET", "POST", "DELETE"], path: "/api/settings/capture-token" },
  { id: "captureList", methods: ["GET"], path: CAPTURE_API_PATH },
  { id: "captureGet", methods: ["GET"], path: `${CAPTURE_API_PATH}/:id`, parameters: { id: "[0-9a-f-]{36}" } },
  { id: "billingConfirm", methods: ["POST"], path: "/api/billing/checkout/confirm" },
  { id: "billingPortal", methods: ["POST"], path: "/api/billing/portal" },
  { id: "authProfile", methods: ["PUT"], path: "/api/auth/profile" },
  { id: "passwordChange", methods: ["POST"], path: "/api/auth/password/change" },
  { id: "accountDelete", methods: ["POST"], path: "/api/auth/account/delete" },
  { id: "accountExport", methods: ["GET"], path: "/api/auth/account/export" },
  { id: "apiKeysRead", methods: ["GET"], path: "/api/settings/api-keys" },
  { id: "apiKeysWrite", methods: ["PUT"], path: "/api/settings/api-keys" },
  { id: "flashcardsSync", methods: ["POST"], path: "/api/flashcards/sync" },
  { id: "interfaceSettings", methods: ["GET", "POST"], path: "/api/interface-settings" },
  { id: "documentHistory", methods: ["GET", "POST"], path: "/api/document-history" },
  { id: "languageTermsSync", methods: ["POST"], path: "/api/language-terms/sync" },
  { id: "languageSpeech", methods: ["GET"], path: "/api/language-speech" },
  { id: "languageLessonPage", methods: ["POST"], path: "/api/language-lessons/page" },
  { id: "languageLookup", methods: ["GET"], path: "/api/language-lookup" },
  // Language courses (server/languageCourses): lessons, where the learner is in each, and what they studied.
  { id: "learnProgress", methods: ["GET"], path: "/api/learn/progress" },
  { id: "learnLibrary", methods: ["GET"], path: "/api/learn/library" },
  { id: "learnStats", methods: ["GET"], path: "/api/learn/stats" },
  { id: "learnProfiles", methods: ["GET", "PUT"], path: "/api/learn/profiles" },
  { id: "learnLessons", methods: ["POST"], path: "/api/learn/lessons" },
  { id: "learnLesson", methods: ["GET", "DELETE"], path: "/api/learn/lessons/:id", parameters: { id: "[A-Za-z0-9_-]{1,80}" } },
  { id: "learnCourseEnroll", methods: ["POST"], path: "/api/learn/courses/:id/enroll", parameters: { id: "[A-Za-z0-9_-]{1,80}" } },
  { id: "learnLessonProgress", methods: ["POST"], path: "/api/learn/lessons/:id/progress", parameters: { id: "[A-Za-z0-9_-]{1,80}" } },
  { id: "learnLessonComplete", methods: ["POST"], path: "/api/learn/lessons/:id/complete", parameters: { id: "[A-Za-z0-9_-]{1,80}" } },
  { id: "learnEvents", methods: ["POST"], path: "/api/learn/events" },
  { id: "ratchetClaims", methods: ["GET", "PUT"], path: "/api/ratchet/claims" },
  { id: "vaultStatus", methods: ["GET"], path: "/api/vault" },
  { id: "vaultIndex", methods: ["GET"], path: "/api/vault/index" },
  { id: "vaultSearch", methods: ["GET"], path: "/api/vault/search" },
  { id: "vaultRelated", methods: ["GET", "POST"], path: "/api/vault/related" },
  { id: "vaultChanges", methods: ["GET"], path: "/api/vault/changes" },
  { id: "vaultAuthorship", methods: ["GET"], path: "/api/vault/authorship" },
  { id: "vaultFileRead", methods: ["GET"], path: "/api/vault/file" },
  { id: "vaultFileWrite", methods: ["PUT"], path: "/api/vault/file" },
  { id: "vaultUpload", methods: ["POST"], path: "/api/vault/upload" },
  { id: "vaultUploadCommit", methods: ["POST"], path: "/api/vault/upload/commit" },
  { id: "vaultCommit", methods: ["POST"], path: "/api/vault/commit" },
  { id: "vaultRebuild", methods: ["POST"], path: "/api/vault/rebuild" },
  { id: "vaultTopics", methods: ["POST"], path: "/api/vault/topics" },
  { id: "vaultTopicPlacement", methods: ["PUT"], path: "/api/vault/topics/placement" },
  { id: "vaultLandscape", methods: ["POST"], path: "/api/vault/landscape" },
  { id: "libraryFields", methods: ["GET", "POST"], path: "/api/library/fields" },
  { id: "libraryField", methods: ["DELETE"], path: "/api/library/fields/:id" },
  { id: "libraryImport", methods: ["POST"], path: "/api/library/fields/:id/import" },
  { id: "libraryLayout", methods: ["POST"], path: "/api/library/fields/:id/layout" },
  { id: "libraryMap", methods: ["POST"], path: "/api/library/fields/:id/map" },
  { id: "libraryWork", methods: ["GET"], path: "/api/library/works/:id" },
  { id: "vaultPassageStatus", methods: ["GET"], path: "/api/vault/passages" },
  { id: "vaultPassageSync", methods: ["POST"], path: "/api/vault/passages" },
  { id: "vaultPassageSettings", methods: ["PUT"], path: "/api/vault/passages/settings" },
  { id: "stateRead", methods: ["GET"], path: "/api/state" },
  { id: "documentUpload", methods: ["POST"], path: "/api/documents" },
  { id: "documentOriginal", methods: ["GET"], path: "/api/documents/:id/original" },
  { id: "documentDelete", methods: ["DELETE"], path: "/api/documents/:id" },
  { id: "stateWrite", methods: ["PUT"], path: "/api/state" },
  { id: "chat", methods: ["POST"], path: "/api/chat" },
  { id: "chatTitle", methods: ["POST"], path: "/api/chat/title" },
  { id: "chatRun", methods: ["GET", "DELETE"], path: "/api/chat/runs/:id", parameters: { id: "[0-9a-f-]{36}" } },
  { id: "dictationTranscribe", methods: ["POST"], path: "/api/dictation/transcribe" },
  { id: "dictationLive", methods: ["POST"], path: "/api/dictation/live" },
  { id: "dictationLiveFinish", methods: ["POST"], path: "/api/dictation/live/finish" },
  { id: "dictationLiveRenew", methods: ["POST"], path: "/api/dictation/live/renew" },
  { id: "urlMap", methods: ["POST"], path: "/api/graph/url" },
  { id: "repoMap", methods: ["POST"], path: "/api/graph/repo" },
  { id: "repoExplain", methods: ["POST"], path: "/api/graph/repo/explain" },
  { id: "topicExpansion", methods: ["POST"], path: "/api/graph/topic" },
  { id: "publicMapStateRead", methods: ["GET"], path: "/api/public-map/state" },
  { id: "publicMapStateWrite", methods: ["PUT"], path: "/api/public-map/state" },
  { id: "publicMapAnswers", methods: ["GET"], path: "/api/public-map/answers" },
  { id: "publicMapAnswerDelete", methods: ["DELETE"], path: "/api/public-map/answers/:id", parameters: { id: "[0-9a-f-]{36}" } },
  { id: "publicMapAsk", methods: ["POST"], path: "/api/public-map/ask" },
  { id: "graphAsk", methods: ["POST"], path: "/api/graph/ask" },
  { id: "webSearch", methods: ["POST"], path: "/api/web-search" },
  // The shared public topic graph: reads and Wikipedia/Wikidata expansion work signed out.
  { id: "publicGraphSearch", methods: ["GET"], path: "/api/public-graph/search" },
  { id: "publicGraphRecent", methods: ["GET"], path: "/api/public-graph/recent" },
  { id: "publicGraphOpen", methods: ["POST"], path: "/api/public-graph/topics" },
  { id: "publicGraphFind", methods: ["GET"], path: "/api/public-graph/topics/find" },
  { id: "publicGraphNode", methods: ["GET"], path: "/api/public-graph/topics/:id", parameters: { id: "[0-9a-f-]{36}" } },
  { id: "publicGraphExpand", methods: ["POST"], path: "/api/public-graph/topics/:id/expand", parameters: { id: "[0-9a-f-]{36}" } },
  { id: "publicGraphHide", methods: ["POST"], path: "/api/public-graph/topics/:id/hide", parameters: { id: "[0-9a-f-]{36}" } },
  { id: "publicGraphTrailRead", methods: ["GET"], path: "/api/public-graph/trail" },
  { id: "publicGraphTrailRecord", methods: ["POST"], path: "/api/public-graph/trail" },
  { id: "publicGraphTrailClear", methods: ["DELETE"], path: "/api/public-graph/trail" },
  // Roadmaps shared from Explore with everyone, and each topic's lesson.
  { id: "publicGraphRoadmaps", methods: ["GET"], path: "/api/public-graph/roadmaps" },
  { id: "publicGraphRoadmapCreate", methods: ["POST"], path: "/api/public-graph/roadmaps" },
  { id: "publicGraphRoadmapDraft", methods: ["POST"], path: "/api/public-graph/roadmaps/draft" },
  { id: "publicGraphRoadmap", methods: ["GET"], path: "/api/public-graph/roadmaps/:id", parameters: { id: "[0-9a-f-]{36}" } },
  { id: "publicGraphRoadmapHide", methods: ["POST"], path: "/api/public-graph/roadmaps/:id/hide", parameters: { id: "[0-9a-f-]{36}" } },
  { id: "publicGraphLesson", methods: ["GET"], path: "/api/public-graph/topics/:id/lesson", parameters: { id: "[0-9a-f-]{36}" } },
  { id: "publicGraphLessonWrite", methods: ["POST"], path: "/api/public-graph/topics/:id/lesson", parameters: { id: "[0-9a-f-]{36}" } },
  // Explore's walks through Wikipedia (server/explore): AI picks which of an article's links to follow,
  // and each account's saved walks.
  { id: "exploreWalkPicks", methods: ["POST"], path: "/api/explore/walk/picks" },
  // AI lays out how a topic is organized, two levels deep; the device looks each name up on Wikipedia.
  { id: "exploreSubtopics", methods: ["POST"], path: "/api/explore/subtopics" },
  { id: "exploreWalks", methods: ["GET", "POST"], path: "/api/explore/walks" },
  { id: "exploreWalk", methods: ["GET", "PUT", "DELETE"], path: "/api/explore/walks/:id", parameters: { id: "[0-9a-f-]{36}" } },
  // Which topics on the explore map are near the account's notes: read only, names and descriptions in, note titles out.
  { id: "exploreNearNotes", methods: ["POST"], path: "/api/explore/near-notes" },
  // Publish to web: the owner's switch, and the page anyone with the link reads and edits (server/publishedDocuments).
  { id: "documentPublish", methods: ["GET", "POST", "DELETE"], path: "/api/publish" },
  { id: "publishedRead", methods: ["GET"], path: "/api/published/:id", parameters: { id: "[A-Za-z0-9_-]{22,64}" } },
  { id: "publishedWrite", methods: ["PUT"], path: "/api/published/:id", parameters: { id: "[A-Za-z0-9_-]{22,64}" } },
  { id: "webImage", methods: ["GET"], path: "/api/web/image" },
  { id: "jevStatus", methods: ["GET"], path: "/api/jev/status" },
  { id: "jevWorkspace", methods: ["POST"], path: "/api/jev/workspace" },
  { id: "jevSearch", methods: ["POST"], path: "/api/jev/search" },
  // Outside AI agents reach the vault here with an agent token (server/mcp).
  { id: "mcp", methods: ["GET", "POST", "DELETE"], path: "/api/mcp" },
  { id: "mcpTokens", methods: ["GET", "POST"], path: "/api/settings/mcp-tokens" },
  { id: "mcpTokenDelete", methods: ["DELETE"], path: "/api/settings/mcp-tokens/:id", parameters: { id: "[0-9a-f-]{36}" } },
  // OAuth for MCP connectors (server/mcp/oauth.mjs). /.well-known/* is rewritten to /api/well-known/*.
  { id: "oauthProtectedResource", methods: ["GET"], path: "/api/well-known/oauth-protected-resource" },
  { id: "oauthProtectedResource", methods: ["GET"], path: "/api/well-known/oauth-protected-resource/api/mcp" },
  { id: "oauthServerMetadata", methods: ["GET"], path: "/api/well-known/oauth-authorization-server" },
  { id: "oauthRegister", methods: ["POST"], path: "/api/oauth/register" },
  { id: "oauthAuthorization", methods: ["GET", "POST"], path: "/api/oauth/authorization" },
  { id: "oauthToken", methods: ["POST"], path: "/api/oauth/token" },
  { id: "oauthRevoke", methods: ["POST"], path: "/api/oauth/revoke" },
].map((route) => Object.freeze({ ...route, methods: Object.freeze(route.methods) })));

const compiledRoutes = API_ROUTES.map((route) => {
  const names = [];
  const pattern = route.path.split("/").map((segment) => {
    if (!segment.startsWith(":")) return segment.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
    const name = segment.slice(1);
    names.push(name);
    return `(${route.parameters?.[name] ?? "[^/]+"})`;
  }).join("/");
  return { ...route, names, matcher: new RegExp(`^${pattern}$`, "u") };
});

export function matchApiRoute(method, pathname) {
  for (const route of compiledRoutes) {
    if (!route.methods.includes(method)) continue;
    const match = route.matcher.exec(pathname);
    if (match) {
      return {
        id: route.id,
        params: Object.fromEntries(route.names.map((name, index) => [name, match[index + 1]])),
      };
    }
  }
  return null;
}
