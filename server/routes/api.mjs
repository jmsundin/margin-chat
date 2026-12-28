import {
  jsonHeaders,
  readMultipartForm,
  readJsonBody,
  readRawBody,
  sendJson,
} from "../http/json.mjs";
import { buildAccountExport } from "../account/accountExport.mjs";
import { createRateLimiter, createSharedRateLimiter, getClientAddress } from "../http/rateLimit.mjs";
import { createNdjsonResponse, sendStreamingJson } from "../http/streamingJson.mjs";
import { createChatExecutionService } from "../chat/execution.mjs";
import { validateAIOptions } from "../chat/validation.mjs";
import { createTopicEmbeddingService } from "../documents/topics.mjs";
import { createLandscapeService } from "../documents/landscape.mjs";
import { createLibraryService } from "../library/index.mjs";
import { FLASHCARD_SYNC_BODY_LIMIT, createFlashcardService } from "../flashcards/index.mjs";
import { LANGUAGE_TERM_SYNC_BODY_LIMIT, createLanguageTermService } from "../languageTerms/index.mjs";
import { createLanguageSpeechService } from "../languageTerms/speech.mjs";
import { createLanguageLookupService } from "../languageTerms/lookup.mjs";
import { LEARN_BODY_LIMIT, LESSONS_BODY_LIMIT, createLanguageCourseService } from "../languageCourses/index.mjs";
import { RATCHET_BODY_LIMIT, createRatchetService } from "../ratchet/index.mjs";
import { INTERFACE_SETTINGS_BODY_LIMIT, createInterfaceSettingsService } from "../interfaceSettings/index.mjs";
import { SAVED_TABS_BODY_LIMIT, createSavedTabsService } from "../savedTabs/index.mjs";
import { DOCUMENT_HISTORY_BODY_LIMIT, createDocumentHistoryService } from "../documentHistory/index.mjs";
import { PUBLISHED_BODY_LIMIT, createPublishedDocumentService } from "../publishedDocuments/index.mjs";
import { createVaultPassageService } from "../vault/passageIndex.mjs";
import { MAX_VAULT_FILE_BYTES, vaultQuotaFor } from "../vault/index.mjs";
import { createRequestAbortScope, handleChatRequest, writeChatStreamEvent } from "./chat.mjs";
import { chatRunId, createChatRunService } from "../chat/runs.mjs";
import { matchApiRoute } from "./registry.mjs";
import { isLocalMode, isLocalUser } from "../local/mode.mjs";
import { parseAzureSpeechKey } from "../apiKeys/index.mjs";
import { createUrlMapService } from "../urlMap/index.mjs";
import { fetchPublicImage, normalizePublicPageUrl, readPublicPage } from "../urlMap/page.mjs";
import { handleUrlMapRequest } from "./urlMap.mjs";
import { createRepoExplainService, createRepoMapService } from "../repoMap/index.mjs";
import { handleRepoMapRequest } from "./repoMap.mjs";
import { createTopicExpansionService } from "../topicExpansion/index.mjs";
import { handleTopicExpansionRequest } from "./topicExpansion.mjs";
import { createPublicMapService } from "../publicMap/index.mjs";
import { handlePublicMapRequest, handleWebSearchRequest } from "./publicMap.mjs";
import { createPublicGraphService } from "../publicGraph/index.mjs";
import { handlePublicGraphRequest, PUBLIC_GRAPH_ROUTES } from "./publicGraph.mjs";
import { createExploreWalkService } from "../explore/walk.mjs";
import { createExploreSubtopicService } from "../explore/subtopics.mjs";
import { createExploreWalksService } from "../explore/walks.mjs";
import { createExploreNearNotesService } from "../explore/nearNotes.mjs";
import { EXPLORE_ROUTES, handleExploreRequest } from "./explore.mjs";
import { createWebSearchService } from "../webSearch/index.mjs";
import { createDictationService, MAX_DICTATION_AUDIO_BYTES } from "../dictation/index.mjs";
import { canUseOwnerOnlyFeature, OWNER_ONLY_ROUTES } from "../features/ownerOnly.mjs";
import { createDesktopDownloadService, describeDownloadRequest } from "../downloads/index.mjs";
import { createTrialTopicsService } from "../trial/topics.mjs";
import { requireCaptureAccess } from "../captures/index.mjs";
import { MCP_BODY_LIMIT, createMcpService } from "../mcp/index.mjs";
import {
  OAuthError,
  authorizationServerMetadata,
  createOAuthService,
  protectedResourceMetadata,
  publicOrigin,
} from "../mcp/oauth.mjs";
import { documentAuthorshipView } from "../vault/provenance/appView.mjs";
import { HttpError, hasStatusCode } from "../lib/errors.mjs";
import { createErrorReporter } from "../lib/errorReporting.mjs";
import {
  createAppStateFromWorkspaceDocument,
  createWorkspaceDocument,
} from "../db/workspaceDocument.mjs";

/**
 * When a plan ends, nothing saved in the cloud is locked away: the account can still list and
 * download its own files (Download vault), it just can't change them until it subscribes again.
 */
export const VAULT_READ_ONLY_ROUTES = new Set(["vaultStatus", "vaultFileRead"]);

export function canUseCloudWorkspaceStorage(user) {
  return (
    user?.role === "admin" || user?.billing?.accessKind === "subscription" || isLocalUser(user)
  );
}

/**
 * Account, billing and connector routes have nothing to do in the desktop app's local mode:
 * there is no account, and nothing here can be reached from another computer.
 */
export const LOCAL_MODE_UNAVAILABLE_ROUTES = new Set([
  "billingWebhook", "billingCheckout", "billingUpgrade", "billingTopUp", "billingDashboard", "billingConfirm", "billingPortal",
  "authSignup", "authLogin", "passwordResetRequest", "passwordResetConfirm", "emailVerify", "authLogout",
  "passwordChange", "emailVerificationRequest", "accountDelete",
  "extensionSession", "captureCreate", "savedTabs", "captureToken", "captureList", "captureGet",
  "oauthProtectedResource", "oauthRegister", "oauthAuthorization", "mcp", "mcpTokens",
  // A link on this computer can't be opened by anyone else.
  "documentPublish", "publishedRead", "publishedWrite",
]);

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;
// Failed-login budgets are per client address and per account email; signup and
// reset routes count every attempt per address because each one is expensive.
export const DEFAULT_AUTH_RATE_LIMITS = Object.freeze({
  loginFailuresByAddress: { max: 30, windowMs: FIFTEEN_MINUTES_MS },
  loginFailuresByEmail: { max: 10, windowMs: FIFTEEN_MINUTES_MS },
  signupsByAddress: { max: 20, windowMs: 60 * 60 * 1000 },
  passwordResetsByAddress: { max: 10, windowMs: FIFTEEN_MINUTES_MS },
  emailVerificationsByUser: { max: 5, windowMs: 60 * 60 * 1000 },
  passwordChangeFailuresByUser: { max: 10, windowMs: FIFTEEN_MINUTES_MS },
  accountDeleteFailuresByUser: { max: 10, windowMs: FIFTEEN_MINUTES_MS },
});

const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const AUTH_BODY_LIMIT = 16_384;
// A long article is still one lesson; the reader pages it.
const LESSON_PAGE_TEXT_LIMIT = 30_000;
// Whole conversations and legacy whole-workspace uploads are the largest JSON bodies.
const LARGE_JSON_BODY_LIMIT = 8 * 1024 * 1024;

function decodePathParameter(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    throw new HttpError(400, "The request path is invalid.");
  }
}

function requireExpectedVaultAccount(request, user) {
  const expectedUser = request.headers["x-margin-vault-user"];
  if (expectedUser !== undefined && expectedUser !== String(user.id)) {
    throw new HttpError(409, "The signed-in account changed. Reload Margin Chat before synchronizing this device's vault.");
  }
}

/** A device that syncs changes only needs the entries it just saved, not the
 * whole vault's file list, back from a commit. */
const acknowledgesChanges = (url) => url.searchParams.get("acknowledge") === "changes";
function acknowledgeVaultCommit(result, paths, url) {
  if (!acknowledgesChanges(url)) return result;
  const files = {};
  for (const path of paths) if (typeof path === "string" && Object.hasOwn(result.manifest.files, path)) files[path] = result.manifest.files[path];
  return { ...result, manifest: { schemaVersion: result.manifest.schemaVersion, revision: result.manifest.revision, files } };
}

const WEB_IMAGE_USER_AGENT = "Mozilla/5.0 (compatible; MarginChat/1.0; +https://www.marginchat.com)";

const PUBLIC_MAP_ROUTES = ["publicMapStateRead", "publicMapStateWrite", "publicMapAnswers", "publicMapAnswerDelete", "publicMapAsk", "graphAsk", "webSearch"];

// The extension can operate on workspace content, but account administration
// and billing mutations still require the website's cookie session.
const EXTENSION_WORKSPACE_ROUTES = new Set([
  "authSession", "captureList", "captureGet", "stateRead",
  "vaultStatus", "vaultIndex", "vaultSearch", "vaultChanges", "vaultFileRead", "vaultFileWrite", "vaultUpload", "vaultUploadCommit", "vaultCommit", "vaultRebuild",
  "chat", "chatRun", "chatTitle", "documentUpload", "documentOriginal", "documentDelete",
  "urlMap", "repoMap", "repoExplain", "topicExpansion", "jevStatus", "jevWorkspace", "jevSearch", "webImage",
  ...PUBLIC_MAP_ROUTES,
  ...PUBLIC_GRAPH_ROUTES,
  ...EXPLORE_ROUTES,
  "billingDashboard", "apiKeysRead",
]);

export function createApiHandler({
  captureService,
  apiKeyService,
  authService,
  billingService,
  chatService,
  database,
  documentService,
  runtimeConfig,
  vaultService,
  semanticService,
  urlMapService,
  repoMapService,
  repoExplainService,
  topicExpansionService,
  publicMapService,
  publicGraphService,
  exploreWalkService,
  exploreSubtopicService,
  exploreWalksService,
  exploreNearNotesService,
  publishedDocumentService,
  webSearchService,
  webImageReader = fetchPublicImage,
  topicEmbeddingService,
  passageService,
  desktopDownloadService,
  trialTopicsService,
  dictationService,
  mcpService,
  chatRunService,
  languageSpeechService,
  lessonPageReader,
  languageLookupService,
  env = process.env,
  rateLimits,
  errorReporter = createErrorReporter({ env }),
}) {
  const fallbackHost = `${runtimeConfig.host}:${runtimeConfig.port}`;
  const localMode = isLocalMode(env);

  const executeChatReply = createChatExecutionService({ apiKeyService, billingService, chatService, database });
  const chatRuns = chatRunService ?? (typeof database?.saveChatRun === "function" ? createChatRunService({ database }) : null);
  const mapUrl = urlMapService ?? createUrlMapService({ executeChatReply });
  const mapRepo = repoMapService ?? createRepoMapService();
  const explainCode = repoExplainService ?? createRepoExplainService({ executeChatReply });
  const expandTopic = topicExpansionService ?? createTopicExpansionService({ executeChatReply });
  const topicEmbeddings = topicEmbeddingService ?? createTopicEmbeddingService({ database, env });
  const landscape = createLandscapeService({ database });
  const library = createLibraryService({ database, env });
  const flashcards = createFlashcardService({ database });
  const languageTerms = createLanguageTermService({ database });
  const languageCourses = createLanguageCourseService({ database });
  const languageSpeech = languageSpeechService ?? createLanguageSpeechService({ env });
  const readLessonPage = lessonPageReader ?? readPublicPage;
  const languageLookup = languageLookupService ?? createLanguageLookupService({ database, env });
  const ratchet = createRatchetService({ database });
  const interfaceSettings = createInterfaceSettingsService({ database });
  const documentHistory = createDocumentHistoryService({ database });
  const publishedDocuments = publishedDocumentService ?? createPublishedDocumentService({ database, vault: vaultService });
  const vaultPassages = passageService ?? createVaultPassageService({ database, env, vault: vaultService });
  const savedTabs = createSavedTabsService({ vault: vaultService });
  const publicMap = publicMapService ?? createPublicMapService({ database, executeChatReply });
  const publicGraph = publicGraphService ?? createPublicGraphService({ database, executeChatReply });
  const exploreWalk = exploreWalkService ?? createExploreWalkService({ database, executeChatReply });
  const exploreSubtopics = exploreSubtopicService ?? createExploreSubtopicService({ database, executeChatReply });
  const exploreWalks = exploreWalksService ?? createExploreWalksService({ database });
  const exploreNearNotes = exploreNearNotesService ?? createExploreNearNotesService({ vaultPassages, createUsageContext: (context) => executeChatReply.createUsageContext(context), database });
  const webSearch = webSearchService ?? createWebSearchService({ env, billingService });
  const dictation = dictationService ?? createDictationService({ env, billingService });
  const desktopDownloads = desktopDownloadService ?? createDesktopDownloadService({ database, env });
  const trialTopics = trialTopicsService ?? createTrialTopicsService({ env });
  const oauth = createOAuthService({ database });
  // Anyone can register an OAuth client, so registrations are budgeted per address.
  const oauthRegistrationsByAddress = createRateLimiter({ max: 30, windowMs: 60 * 60 * 1000 });
  /** An OAuth endpoint's form fields; JSON bodies are accepted too. */
  async function readOAuthForm(request) {
    const raw = (await readRawBody(request, 16_384)).toString("utf8");
    if (!String(request.headers["content-type"] ?? "").includes("application/json")) return new URLSearchParams(raw);
    let body;
    try { body = JSON.parse(raw); } catch { throw new OAuthError("invalid_request", "The request body isn't valid JSON."); }
    return new URLSearchParams(Object.entries(body ?? {}).filter(([, value]) => typeof value === "string"));
  }
  function sendOAuthError(error) {
    if (!(error instanceof OAuthError)) throw error;
    return { status: error.statusCode, body: error.oauth };
  }
  const mcp = mcpService ?? createMcpService({
    database, vaultService, passageService: vaultPassages, createUsageContext: executeChatReply.createUsageContext,
  });

  const limits = { ...DEFAULT_AUTH_RATE_LIMITS, ...rateLimits };
  // Counted in Postgres so every server instance shares one budget per address, email or account.
  const authLimiter = (name) => createSharedRateLimiter({ name, ...limits[name], store: database });
  const loginByAddress = authLimiter("loginFailuresByAddress");
  const loginByEmail = authLimiter("loginFailuresByEmail");
  const signupByAddress = authLimiter("signupsByAddress");
  const resetByAddress = authLimiter("passwordResetsByAddress");
  const passwordChangeByUser = authLimiter("passwordChangeFailuresByUser");
  const accountDeleteByUser = authLimiter("accountDeleteFailuresByUser");
  const emailVerificationByUser = authLimiter("emailVerificationsByUser");
  // One import saves at most a few hundred pictures; this only stops a runaway loop.
  const webImagesByUser = createRateLimiter({ max: 1_000, windowMs: 60 * 60 * 1000 });
  // A visitor's page saves about once a second while they type and checks for others' edits every few seconds.
  const publishedReadsByAddress = createRateLimiter({ max: 1_200, windowMs: 10 * 60 * 1000 });
  const publishedWritesByAddress = createRateLimiter({ max: 1_200, windowMs: 10 * 60 * 1000 });
  const clientAddress = (request) =>
    getClientAddress(request, { trustProxyHeaders: runtimeConfig.trustProxyHeaders === true });

  // Checks run before the password hash is computed, so a throttled caller
  // costs nothing. Only failed credentials count, and success clears the email.
  async function throttleLogin(request, payload, run) {
    const address = clientAddress(request);
    const email = typeof payload?.email === "string" ? payload.email.trim().toLowerCase().slice(0, 320) : null;
    await loginByAddress.check(address);
    if (email) await loginByEmail.check(email);
    try {
      const result = await run();
      if (email) await loginByEmail.reset(email);
      return result;
    } catch (error) {
      if (error?.statusCode === 401) {
        await loginByAddress.record(address);
        if (email) await loginByEmail.record(email);
      }
      throw error;
    }
  }

  async function throttleAttempt(limiter, request) {
    const address = clientAddress(request);
    await limiter.check(address);
    await limiter.record(address);
  }

  return async function handleRequest(request, response) {
    try {
      if (request.method === "OPTIONS") {
        response.writeHead(204, jsonHeaders);
        response.end();
        return;
      }

      const url = new URL(
        request.url ?? "/",
        `http://${request.headers.host ?? fallbackHost}`,
      );

      // Vercel rewrites /.well-known/* to /api/well-known/*; the local server receives it as is.
      const route = matchApiRoute(request.method, url.pathname.replace(/^\/\.well-known\//u, "/api/well-known/"));
      if (localMode && LOCAL_MODE_UNAVAILABLE_ROUTES.has(route?.id)) {
        throw new HttpError(404, "This copy of Margin Chat runs on your computer without an account.");
      }

      if (route?.id === "health") {
        try {
          await database.ready();
        } catch {
          // Health responses should still return the degraded payload.
        }

        const databaseHealth = database.checkHealth
          ? await database.checkHealth()
          : database.getHealth();
        const payload = chatService.buildHealthPayload(databaseHealth);
        payload.storage = { ...payload.storage, vault: {
          configured: Boolean(vaultService?.configured),
          kind: vaultService?.storageKind ?? null,
        } };
        payload.release = process.env.MARGIN_RELEASE_SHA ?? null;
        sendJson(response, databaseHealth.ready ? 200 : 503, payload, { "Cache-Control": "no-store" });
        return;
      }

      // Public: lets /pricing hide Cloud until its Stripe price is configured.
      if (route?.id === "billingPlans") {
        sendJson(response, 200, { cloud: Boolean(env.STRIPE_CLOUD_PRICE_ID?.trim()) }, { "Cache-Control": "public, max-age=300" });
        return;
      }

      if (route?.id === "billingWebhook") {
        const stripeSignature = request.headers["stripe-signature"];
        const signature = Array.isArray(stripeSignature)
          ? stripeSignature[0]
          : stripeSignature;
        const result = await billingService.handleWebhook({
          rawBody: await readRawBody(request),
          signature,
        });

        sendJson(response, 200, result);
        return;
      }

      if (route?.id === "extensionSession" || route?.id === "extensionWorkspaceSession") {
        response.setHeader("Cache-Control", "no-store");
        if (request.method === "POST") {
          const credentials = await readJsonBody(request, AUTH_BODY_LIMIT);
          const user = await throttleLogin(request, credentials, () => authService.authenticateCredentials(credentials));
          const session = route.id === "extensionWorkspaceSession"
            ? await captureService.issueWorkspaceSession(user, runtimeConfig.authSessionTtlMs)
            : await captureService.issueSession(user, runtimeConfig.authSessionTtlMs);
          sendJson(response, 201, session);
        } else {
          await captureService.signOut(request);
          sendJson(response, 200, { ok: true });
        }
        return;
      }

      // Existing capture credentials remain restricted to capture operations.
      if (route?.id === "captureCreate" || route?.id === "captureConnection") {
        const user = await captureService.connect(request);
        if (request.method === "GET") {
          sendJson(response, 200, { userId: user.id, displayName: user.displayName, expiresAt: user.expiresAt }, { "Cache-Control": "no-store" });
        } else {
          const capture = await captureService.save(user.id, await readJsonBody(request, 1_500_000));
          sendJson(response, 201, { capture }, { "Cache-Control": "no-store" });
        }
        return;
      }

      // Saved tabs go into a vault document, so this needs workspace access, not a capture-only session.
      if (route?.id === "savedTabs") {
        const user = await captureService.authenticateWorkspace(request);
        if (!vaultService?.configured) throw new HttpError(503, "Cloud storage isn't available just now. Your tabs are still open; try again later.");
        const body = await readJsonBody(request, SAVED_TABS_BODY_LIMIT);
        sendJson(response, 200, await savedTabs.save(user, body, { quotaBytes: vaultQuotaFor(user) }), { "Cache-Control": "private, no-store" });
        return;
      }

      if (route?.id === "oauthProtectedResource" || route?.id === "oauthServerMetadata") {
        const origin = publicOrigin(request, env);
        sendJson(response, 200, route.id === "oauthProtectedResource" ? protectedResourceMetadata(origin) : authorizationServerMetadata(origin),
          { "Cache-Control": "public, max-age=3600" });
        return;
      }

      if (route?.id === "oauthRegister" || route?.id === "oauthToken" || route?.id === "oauthRevoke") {
        response.setHeader("Cache-Control", "no-store");
        try {
          if (route.id === "oauthRegister") {
            const address = clientAddress(request);
            oauthRegistrationsByAddress.check(address);
            oauthRegistrationsByAddress.record(address);
            let body;
            try { body = await readJsonBody(request, 16_384); } catch { throw new OAuthError("invalid_client_metadata", "Send client metadata as JSON."); }
            sendJson(response, 201, await oauth.register(body));
          } else if (route.id === "oauthToken") {
            sendJson(response, 200, await oauth.token(await readOAuthForm(request)), { Pragma: "no-cache" });
          } else {
            await oauth.revoke(await readOAuthForm(request));
            sendJson(response, 200, {});
          }
        } catch (error) {
          const failed = sendOAuthError(error);
          sendJson(response, failed.status, failed.body);
        }
        return;
      }

      // The consent page asks what an authorization request is for before the member signs in.
      if (route?.id === "oauthAuthorization" && request.method === "GET") {
        response.setHeader("Cache-Control", "no-store");
        try {
          sendJson(response, 200, await oauth.describe(Object.fromEntries(url.searchParams), publicOrigin(request, env)));
        } catch (error) {
          const failed = sendOAuthError(error);
          sendJson(response, failed.status, failed.body);
        }
        return;
      }

      // MCP clients send only their agent token, never the website's cookie.
      if (route?.id === "mcp") {
        response.setHeader("Cache-Control", "no-store");
        if (request.method !== "POST") {
          // Stateless: no server-sent stream to open and no session to end.
          sendJson(response, 405, { error: "Send MCP messages with POST." }, { Allow: "POST" });
          return;
        }
        let user;
        try {
          user = await mcp.authenticate(request);
        } catch (error) {
          if (error?.statusCode === 401) {
            // Points connectors at the OAuth metadata so they can sign in.
            const metadata = `${publicOrigin(request, env)}/.well-known/oauth-protected-resource`;
            error.headers = { "WWW-Authenticate": `Bearer resource_metadata="${metadata}"${request.headers.authorization ? ', error="invalid_token"' : ""}` };
          }
          throw error;
        }
        const raw = await readRawBody(request, MCP_BODY_LIMIT);
        let message;
        try {
          message = JSON.parse(raw.toString("utf8"));
        } catch {
          sendJson(response, 400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "The request body isn't valid JSON." } });
          return;
        }
        const scope = createRequestAbortScope(request, response);
        try {
          const answer = await mcp.respond(message, user, { signal: scope.signal });
          if (!answer) {
            response.writeHead(202, { ...jsonHeaders });
            response.end();
          } else {
            sendJson(response, 200, answer);
          }
        } finally { scope.dispose(); }
        return;
      }

      const workspaceCredential = typeof request.headers.authorization === "string"
        && request.headers.authorization.startsWith("Bearer mc_workspace_");
      async function getRequestAuthContext() {
        if (!workspaceCredential) return authService.getAuthContext(request);
        const user = await captureService.authenticateWorkspace(request);
        return {
          user: apiKeyService ? await apiKeyService.decorateUser(user) : user,
          sessionId: null,
          shouldClearSession: false,
        };
      }
      if (workspaceCredential) response.setHeader("Cache-Control", "private, no-store");
      // Cookie sessions are ambient credentials, so a cross-site page must not be
      // able to drive any state-changing route (login and signup included).
      // Bearer credentials are sent deliberately and are exempt.
      if (!workspaceCredential && UNSAFE_METHODS.has(request.method)
        && request.headers["sec-fetch-site"] === "cross-site") {
        throw new HttpError(403, "Use Margin Chat from its own site.");
      }
      const authContext = await getRequestAuthContext();
      if (workspaceCredential && !EXTENSION_WORKSPACE_ROUTES.has(route?.id)) {
        throw new HttpError(403, "Manage account and billing settings on the Margin Chat website.");
      }
      const authHeaders = authContext.shouldClearSession
        ? {
            "Set-Cookie": authService.buildClearedSessionCookie(),
          }
        : undefined;

      // Public and the same for everyone, so the CDN can hold it for an hour.
      if (route?.id === "trialTopics") {
        const topics = await trialTopics.read();
        if (!topics) throw new HttpError(404, "No trial topics yet.");
        sendJson(response, 200, topics, { "Cache-Control": "public, max-age=600, s-maxage=3600" });
        return;
      }

      // A published document: anyone with its link reads and edits it, signed in or not.
      if (route?.id === "publishedRead" || route?.id === "publishedWrite") {
        const address = clientAddress(request);
        const limiter = route.id === "publishedRead" ? publishedReadsByAddress : publishedWritesByAddress;
        limiter.check(address);
        limiter.record(address);
        const noStore = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };
        if (route.id === "publishedRead") {
          sendJson(response, 200, await publishedDocuments.read({ token: route.params.id }), noStore);
          return;
        }
        // JSON only, so a plain form on another site can't post to it.
        if (!String(request.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
          throw new HttpError(415, "Send the page as JSON.");
        }
        const body = await readJsonBody(request, PUBLISHED_BODY_LIMIT);
        sendJson(response, 200, await publishedDocuments.write({ token: route.params.id, body }), noStore);
        return;
      }

      // The shared public topic graph answers signed-out visitors too (/try).
      if (PUBLIC_GRAPH_ROUTES.includes(route?.id)) {
        await handlePublicGraphRequest({ route, request, response, url, user: authContext.user, address: clientAddress(request), publicGraph, workspaceCredential });
        return;
      }

      if (route?.id === "desktopRelease") {
        sendJson(response, 200, await desktopDownloads.describe(), { "Cache-Control": "public, max-age=60" });
        return;
      }

      if (route?.id === "desktopDownload") {
        const location = await desktopDownloads.download({
          target: route.params.target,
          userId: authContext.user?.id ?? null,
          details: describeDownloadRequest(request, {
            address: clientAddress(request), trustProxyHeaders: runtimeConfig.trustProxyHeaders === true, url,
          }),
        });
        // Nothing published for that system yet: back to the download page.
        response.writeHead(302, { Location: location ?? "/download", "Cache-Control": "no-store", ...authHeaders });
        response.end();
        return;
      }

      if (route?.id === "authSession") {
        sendJson(
          response,
          200,
          {
            user: authContext.user,
          },
          authHeaders,
        );
        return;
      }

      if (route?.id === "authSignup") {
        await throttleAttempt(signupByAddress, request);
        const body = await readJsonBody(request, AUTH_BODY_LIMIT);
        const result = await authService.signup(body, { remoteIp: clientAddress(request) });

        sendJson(
          response,
          201,
          {
            user: result.user,
          },
          {
            "Set-Cookie": result.cookie,
          },
        );
        return;
      }

      if (route?.id === "authLogin") {
        const body = await readJsonBody(request, AUTH_BODY_LIMIT);
        const result = await throttleLogin(request, body, () => authService.login(body));

        sendJson(
          response,
          200,
          {
            user: result.user,
          },
          {
            "Set-Cookie": result.cookie,
          },
        );
        return;
      }

      if (route?.id === "passwordResetRequest") {
        await throttleAttempt(resetByAddress, request);
        const result = await authService.requestPasswordReset(await readJsonBody(request, AUTH_BODY_LIMIT), { remoteIp: clientAddress(request) });

        sendJson(response, 200, result);
        return;
      }

      if (route?.id === "passwordResetConfirm") {
        await throttleAttempt(resetByAddress, request);
        const result = await authService.resetPassword(await readJsonBody(request, AUTH_BODY_LIMIT));

        sendJson(response, 200, result, {
          "Set-Cookie": authService.buildClearedSessionCookie(),
        });
        return;
      }

      // Opened from the emailed link, in whatever browser it lands: the token alone confirms the address.
      if (route?.id === "emailVerify") {
        await throttleAttempt(resetByAddress, request);
        sendJson(response, 200, await authService.verifyEmail(await readJsonBody(request, AUTH_BODY_LIMIT)), { "Cache-Control": "no-store" });
        return;
      }

      if (route?.id === "authLogout") {
        const result = await authService.logout(request);

        sendJson(
          response,
          200,
          {
            ok: true,
          },
          {
            "Set-Cookie": result.cookie,
          },
        );
        return;
      }

      if (!authContext.user) {
        sendJson(
          response,
          401,
          {
            error: "Sign in to continue.",
          },
          authHeaders,
        );
        return;
      }

      if (["stateRead", "documentUpload", "documentDelete", "chat", "chatRun", "chatTitle", "dictationTranscribe", "dictationLive", "dictationLiveFinish", "dictationLiveRenew", "urlMap", "repoMap", "repoExplain", "topicExpansion", "jevStatus", "jevWorkspace", "jevSearch", "webImage", ...PUBLIC_MAP_ROUTES, ...EXPLORE_ROUTES].includes(route?.id)) {
        requireExpectedVaultAccount(request, authContext.user);
      }

      // Features still being finished answer only the accounts in OWNER_ONLY_FEATURE_EMAILS.
      const ownerOnlyFeature = route?.id && Object.hasOwn(OWNER_ONLY_ROUTES, route.id) ? OWNER_ONLY_ROUTES[route.id] : undefined;
      if (ownerOnlyFeature && !canUseOwnerOnlyFeature(authContext.user, ownerOnlyFeature, env)) {
        throw new HttpError(403, "This feature isn't available on your account yet.");
      }

      if (route?.id === "passwordChange") {
        const changeBody = await readJsonBody(request, AUTH_BODY_LIMIT);
        await passwordChangeByUser.check(authContext.user.id);
        let result;
        try {
          result = await authService.changePassword(authContext.user.id, authContext.sessionId, changeBody);
          await passwordChangeByUser.reset(authContext.user.id);
        } catch (error) {
          if (error?.statusCode === 400) await passwordChangeByUser.record(authContext.user.id);
          throw error;
        }
        sendJson(response, 200, { ok: true }, {
          "Cache-Control": "no-store",
          "Set-Cookie": result.cookie,
        });
        return;
      }

      if (route?.id === "emailVerificationRequest") {
        await emailVerificationByUser.check(authContext.user.id);
        await emailVerificationByUser.record(authContext.user.id);
        sendJson(response, 200, await authService.requestEmailVerification(authContext.user), { "Cache-Control": "no-store" });
        return;
      }

      if (route?.id === "accountExport") {
        // The account's own data, for Download vault; only from Margin Chat itself, never an extension or app token.
        if (workspaceCredential || request.headers["sec-fetch-site"] === "cross-site") {
          throw new HttpError(403, "Download your data from Margin Chat.");
        }
        sendJson(response, 200, await buildAccountExport({ database, user: authContext.user }), { "Cache-Control": "private, no-store" });
        return;
      }

      if (route?.id === "accountDelete") {
        const deleteBody = await readJsonBody(request, AUTH_BODY_LIMIT);
        if (authContext.user.role === "admin") {
          throw new HttpError(409, "Admin accounts can't be deleted from Settings.");
        }
        await accountDeleteByUser.check(authContext.user.id);
        let passwordHash;
        try {
          passwordHash = await authService.verifyAccountDeletion(authContext.user.id, deleteBody);
          await accountDeleteByUser.reset(authContext.user.id);
        } catch (error) {
          if (error?.statusCode === 400) await accountDeleteByUser.record(authContext.user.id);
          throw error;
        }
        // Billing first, so nothing renews if a later step fails; the account row goes last,
        // so a failure leaves an account that can try again.
        await billingService?.deleteCustomer(authContext.user.id);
        await vaultService?.deleteVault(authContext.user.id);
        await database.deleteUserAccount({ userId: authContext.user.id, passwordHash });
        sendJson(response, 200, { ok: true }, {
          "Cache-Control": "no-store",
          "Set-Cookie": authService.buildClearedSessionCookie(),
        });
        return;
      }

      // Agent mode's imports save a page's pictures into the vault; the browser
      // fetches them here because most image hosts don't allow other sites to.
      if (route?.id === "webImage") {
        webImagesByUser.check(authContext.user.id);
        webImagesByUser.record(authContext.user.id);
        const scope = createRequestAbortScope(request, response);
        let image;
        try {
          image = await webImageReader(normalizePublicPageUrl(url.searchParams.get("url") ?? "").href, { signal: scope.signal, userAgent: WEB_IMAGE_USER_AGENT });
        } finally {
          scope.dispose();
        }
        response.writeHead(200, {
          "Cache-Control": "private, no-store",
          "Content-Type": image.contentType,
          "Content-Length": image.buffer.length,
          "Content-Disposition": "attachment",
          "Content-Security-Policy": "default-src 'none'; sandbox",
          "X-Content-Type-Options": "nosniff",
        });
        response.end(image.buffer);
        return;
      }

      if (route?.id === "urlMap") {
        await handleUrlMapRequest({ request, response, user: authContext.user, mapUrl, workspaceCredential });
        return;
      }

      if (route?.id === "repoMap") {
        await handleRepoMapRequest({ request, response, user: authContext.user, run: mapRepo, resultKey: "graph", bodyLimit: 4096, workspaceCredential });
        return;
      }

      if (route?.id === "repoExplain") {
        await handleRepoMapRequest({ request, response, user: authContext.user, run: explainCode, resultKey: "explanation", bodyLimit: 80_000, workspaceCredential });
        return;
      }

      if (route?.id === "topicExpansion") {
        await handleTopicExpansionRequest({ request, response, user: authContext.user, expandTopic, workspaceCredential });
        return;
      }

      if (route?.id === "webSearch") {
        await handleWebSearchRequest({ request, response, user: authContext.user, webSearch, apiKeyService, workspaceCredential });
        return;
      }

      if (PUBLIC_MAP_ROUTES.includes(route?.id)) {
        await handlePublicMapRequest({ route, request, response, url, user: authContext.user, publicMap, workspaceCredential });
        return;
      }

      if (EXPLORE_ROUTES.includes(route?.id)) {
        await handleExploreRequest({ route, request, response, user: authContext.user, exploreWalk, exploreWalks, exploreNearNotes, exploreSubtopics, workspaceCredential });
        return;
      }

      if (route?.id === "jevStatus") {
        sendJson(response, 200, { configured: Boolean(semanticService?.configured) }, { "Cache-Control": "private, no-store" });
        return;
      }

      if (route?.id === "jevWorkspace" || route?.id === "jevSearch") {
        if ((!workspaceCredential && request.headers["sec-fetch-site"] === "cross-site")
          || !String(request.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
          throw new HttpError(403, "Use Jev assistance from your Margin Chat workspace.");
        }
        const scope = createRequestAbortScope(request, response);
        try {
          const payload = await readJsonBody(request, 256 * 1024);
          scope.signal.throwIfAborted();
          const method = route.id === "jevSearch" ? "analyzeSearch" : "analyzeWorkspace";
          const result = semanticService?.[method]
            ? await semanticService[method]({ payload, userId: authContext.user.id, signal: scope.signal })
            : { available: false, ...(route.id === "jevSearch" ? { scores: [], suggestedFacetIds: [] } : { categories: [], related: [] }), warning: "Jev assistance is not configured." };
          scope.signal.throwIfAborted();
          sendJson(response, 200, result, { "Cache-Control": "private, no-store" });
        } finally { scope.dispose(); }
        return;
      }

      if (["billingCheckout", "billingTopUp", "billingUpgrade", "billingDashboard", "billingConfirm", "billingPortal"].includes(route?.id)) {
        const expectedUser = request.headers["x-margin-billing-user"];
        if (expectedUser !== undefined && expectedUser !== String(authContext.user.id)) {
          throw new HttpError(409, "The signed-in account changed. Reload Margin Chat before continuing with billing.");
        }
      }

      if (route?.id === "billingCheckout") {
        // Older clients post no body and mean Plus.
        const rawBody = await readRawBody(request, 4096);
        let body = null;
        if (rawBody.length) {
          try { body = JSON.parse(rawBody.toString("utf8")); }
          catch { throw new HttpError(400, "Request body must contain valid JSON."); }
        }
        const result = await billingService.createSubscriptionCheckoutSession({
          request,
          user: authContext.user,
          plan: body?.plan ?? "plus",
        });

        sendJson(response, 200, result);
        return;
      }

      if (route?.id === "billingUpgrade") {
        const result = await billingService.upgradeToPlus({ user: authContext.user });
        const fresh = await authService.getAuthContext(request);
        sendJson(response, 200, { ...result, user: fresh.user }, { "Cache-Control": "no-store" });
        return;
      }

      if (route?.id === "billingTopUp") {
        const body = await readJsonBody(request, 4096);
        const result = await billingService.createTopUpCheckoutSession({
          request, user: authContext.user, amountCents: body?.amountCents,
        });
        sendJson(response, 200, result, { "Cache-Control": "no-store" });
        return;
      }

      if (route?.id === "billingDashboard") {
        const dashboard = await billingService.getBillingDashboard(authContext.user.id);
        const fresh = await getRequestAuthContext();
        sendJson(response, 200, { ...dashboard, user: fresh.user }, { "Cache-Control": "no-store" });
        return;
      }

      if (route?.id === "captureToken") {
        const userId = authContext.user.id;
        if (request.method === "GET") {
          sendJson(response, 200, { summary: await database.getCaptureToken(userId) }, { "Cache-Control": "no-store" });
          return;
        }
        if (request.method === "POST" || request.method === "DELETE") {
          // A non-simple header plus same-origin fetch metadata prevents form-based CSRF.
          if (request.headers["x-margin-capture-settings"] !== "1" || request.headers["sec-fetch-site"] === "cross-site") {
            throw new HttpError(403, "Manage capture keys from your Margin Chat Cloud Inbox.");
          }
          if (request.method === "POST") {
            requireCaptureAccess(authContext.user);
            sendJson(response, 201, await captureService.issueToken(userId), { "Cache-Control": "no-store" });
          } else {
            await database.deleteCaptureToken(userId);
            sendJson(response, 200, { revoked: true }, { "Cache-Control": "no-store" });
          }
          return;
        }
      }

      if (route?.id === "oauthAuthorization") {
        response.setHeader("Cache-Control", "no-store");
        // Same CSRF guard as token settings: a cross-site form can't approve a connector.
        if (request.headers["x-margin-agent-settings"] !== "1" || request.headers["sec-fetch-site"] === "cross-site") {
          throw new HttpError(403, "Approve connectors on Margin Chat's own page.");
        }
        const body = await readJsonBody(request, 16_384);
        const params = body?.request && typeof body.request === "object" ? body.request : {};
        try {
          sendJson(response, 200, await oauth.decide(authContext.user, params, publicOrigin(request, env), { allow: body.allow === true, write: body.write === true }));
        } catch (error) {
          const failed = sendOAuthError(error);
          sendJson(response, failed.status, failed.body);
        }
        return;
      }

      if (route?.id === "mcpTokens" || route?.id === "mcpTokenDelete") {
        response.setHeader("Cache-Control", "no-store");
        const userId = authContext.user.id;
        if (request.method === "GET") {
          sendJson(response, 200, { tokens: await mcp.list(userId), canConnect: canUseCloudWorkspaceStorage(authContext.user) });
          return;
        }
        // A non-simple header plus same-origin fetch metadata prevents form-based CSRF.
        if (request.headers["x-margin-agent-settings"] !== "1" || request.headers["sec-fetch-site"] === "cross-site") {
          throw new HttpError(403, "Manage agent tokens in Margin Chat's settings.");
        }
        if (route.id === "mcpTokens") {
          sendJson(response, 201, await mcp.issue(authContext.user, await readJsonBody(request, 4096)));
        } else {
          await mcp.revoke(userId, route.params.id);
          sendJson(response, 200, { revoked: true });
        }
        return;
      }

      if (route?.id === "flashcardsSync") {
        // Any signed-in account keeps its review history; it isn't part of the paid cloud vault.
        requireExpectedVaultAccount(request, authContext.user);
        if ((!workspaceCredential && request.headers["sec-fetch-site"] === "cross-site") ||
            !String(request.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
          throw new HttpError(403, "Sync flashcards from Margin Chat.");
        }
        const body = await readJsonBody(request, FLASHCARD_SYNC_BODY_LIMIT);
        sendJson(response, 200, await flashcards.sync({ userId: authContext.user.id, body }), { "Cache-Control": "private, no-store" });
        return;
      }

      if (route?.id === "interfaceSettings") {
        // Any signed-in account keeps its interface settings; they aren't part of the paid cloud vault.
        requireExpectedVaultAccount(request, authContext.user);
        if (request.method === "GET") {
          sendJson(response, 200, await interfaceSettings.read({ userId: authContext.user.id }), { "Cache-Control": "private, no-store" });
          return;
        }
        if ((!workspaceCredential && request.headers["sec-fetch-site"] === "cross-site") ||
            !String(request.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
          throw new HttpError(403, "Change interface settings from Margin Chat.");
        }
        const body = await readJsonBody(request, INTERFACE_SETTINGS_BODY_LIMIT);
        sendJson(response, 200, await interfaceSettings.save({ userId: authContext.user.id, body }), { "Cache-Control": "private, no-store" });
        return;
      }

      if (route?.id === "documentHistory") {
        // Like interface settings: any signed-in account keeps which documents it opened last.
        requireExpectedVaultAccount(request, authContext.user);
        if (request.method === "GET") {
          sendJson(response, 200, await documentHistory.read({ userId: authContext.user.id }), { "Cache-Control": "private, no-store" });
          return;
        }
        if ((!workspaceCredential && request.headers["sec-fetch-site"] === "cross-site") ||
            !String(request.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
          throw new HttpError(403, "Record document history from Margin Chat.");
        }
        const body = await readJsonBody(request, DOCUMENT_HISTORY_BODY_LIMIT);
        sendJson(response, 200, await documentHistory.record({ userId: authContext.user.id, body }), { "Cache-Control": "private, no-store" });
        return;
      }

      if (route?.id === "languageTermsSync") {
        // Like flashcards: any signed-in account keeps the words it is learning.
        requireExpectedVaultAccount(request, authContext.user);
        if ((!workspaceCredential && request.headers["sec-fetch-site"] === "cross-site") ||
            !String(request.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
          throw new HttpError(403, "Sync language terms from Margin Chat.");
        }
        const body = await readJsonBody(request, LANGUAGE_TERM_SYNC_BODY_LIMIT);
        sendJson(response, 200, await languageTerms.sync({ userId: authContext.user.id, body }), { "Cache-Control": "private, no-store" });
        return;
      }

      if (route?.id?.startsWith("learn")) {
        // Like the word list: any signed-in account keeps its courses and progress.
        requireExpectedVaultAccount(request, authContext.user);
        const userId = authContext.user.id;
        if (request.method === "GET") {
          if (!workspaceCredential && request.headers["sec-fetch-site"] === "cross-site") throw new HttpError(403, "Open your lessons from Margin Chat.");
          const lang = url.searchParams.get("lang") ?? "";
          const result = route.id === "learnProgress" ? await languageCourses.readProgress({ userId, lang })
            : route.id === "learnLibrary" ? await languageCourses.library({ userId, lang })
            : route.id === "learnStats" ? await languageCourses.stats({ userId, lang, offsetMinutes: Number(url.searchParams.get("offset")) })
            : route.id === "learnProfiles" ? await languageCourses.profiles({ userId })
            : route.id === "learnLesson" ? await languageCourses.lesson({ userId, lessonId: route.params.id }) : null;
          if (result) { sendJson(response, 200, result, { "Cache-Control": "private, no-store" }); return; }
        } else {
          if ((!workspaceCredential && request.headers["sec-fetch-site"] === "cross-site") ||
              !String(request.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
            throw new HttpError(403, "Study from Margin Chat.");
          }
          if (route.id === "learnLesson" && request.method === "DELETE") {
            sendJson(response, 200, await languageCourses.removeLesson({ userId, lessonId: route.params.id }), { "Cache-Control": "private, no-store" });
            return;
          }
          const body = await readJsonBody(request, route.id === "learnLessons" ? LESSONS_BODY_LIMIT : LEARN_BODY_LIMIT);
          let result;
          if (route.id === "learnLessons") result = await languageCourses.createLessons({ userId, body });
          else if (route.id === "learnLessonProgress") result = await languageCourses.saveProgress({ userId, lessonId: route.params.id, body });
          else if (route.id === "learnLessonComplete") result = await languageCourses.saveProgress({ userId, lessonId: route.params.id, body: { ...body, complete: true } });
          else if (route.id === "learnEvents") result = await languageCourses.recordEvents({ userId, body });
          else if (route.id === "learnProfiles") result = await languageCourses.saveProfile({ userId, body });
          else if (route.id === "learnCourseEnroll") result = await languageCourses.enroll({ userId, courseId: route.params.id, body });
          if (result) { sendJson(response, 200, result, { "Cache-Control": "private, no-store" }); return; }
        }
      }

      if (route?.id === "languageLessonPage") {
        // A web page's readable text, to read as a lesson. Public pages only, like every other import.
        requireExpectedVaultAccount(request, authContext.user);
        if ((!workspaceCredential && request.headers["sec-fetch-site"] === "cross-site") ||
            !String(request.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
          throw new HttpError(403, "Add lessons from Margin Chat.");
        }
        const body = await readJsonBody(request, 4096);
        if (typeof body?.url !== "string" || !body.url.trim() || body.url.length > 2000) throw new HttpError(400, "Paste the address of a web page.");
        const scope = createRequestAbortScope(request, response);
        try {
          const page = await readLessonPage(body.url.trim(), { markdown: true, markdownLinks: false, textLimit: LESSON_PAGE_TEXT_LIMIT, signal: scope.signal });
          if (!page.text.trim()) throw new HttpError(422, "That page has no text to read. Try the address of an article.");
          sendJson(response, 200, { url: page.url, title: page.title, text: page.text, truncated: Boolean(page.truncated) }, { "Cache-Control": "private, no-store" });
        } finally {
          scope.dispose();
        }
        return;
      }

      if (route?.id === "languageLookup") {
        // Dictionary senses and a machine translation for a tapped word: the quick sources. The AI's reading comes separately.
        requireExpectedVaultAccount(request, authContext.user);
        if (!workspaceCredential && request.headers["sec-fetch-site"] === "cross-site") throw new HttpError(403, "Look words up from Margin Chat.");
        const scope = createRequestAbortScope(request, response);
        try {
          sendJson(response, 200, await languageLookup.lookup({
            userId: authContext.user.id, term: url.searchParams.get("term") ?? "", src: url.searchParams.get("src") ?? "", tgt: url.searchParams.get("tgt") ?? "",
            sentence: url.searchParams.get("sentence") ?? "", signal: scope.signal,
            keys: apiKeyService ? await apiKeyService.getDecryptedKeys(authContext.user.id) : null,
          }), { "Cache-Control": "private, no-store" });
        } finally {
          scope.dispose();
        }
        return;
      }

      if (route?.id === "languageSpeech") {
        requireExpectedVaultAccount(request, authContext.user);
        if (!workspaceCredential && request.headers["sec-fetch-site"] === "cross-site") throw new HttpError(403, "Listen from Margin Chat.");
        const ownSpeech = apiKeyService ? parseAzureSpeechKey((await apiKeyService.getDecryptedKeys(authContext.user.id)).azure_speech) : null;
        const { audio } = await languageSpeech.speak({
          userId: authContext.user.id, text: url.searchParams.get("text") ?? "", language: url.searchParams.get("language") ?? "",
          slow: url.searchParams.get("slow") === "1", own: ownSpeech, voice: url.searchParams.get("voice"),
        });
        // The same sentence in the same voice never changes, so each device keeps its copy and pays for it once.
        response.writeHead(200, {
          "Cache-Control": "private, max-age=31536000, immutable", "Content-Type": "audio/mpeg", "Content-Length": audio.length,
          "X-Content-Type-Options": "nosniff", Vary: "Cookie, Authorization",
        });
        response.end(audio);
        return;
      }

      if (route?.id === "ratchetClaims") {
        requireExpectedVaultAccount(request, authContext.user);
        if (request.method === "GET") {
          sendJson(response, 200, await ratchet.read({ userId: authContext.user.id, documentId: url.searchParams.get("documentId") }), { "Cache-Control": "private, no-store" });
          return;
        }
        if ((!workspaceCredential && request.headers["sec-fetch-site"] === "cross-site") ||
            !String(request.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
          throw new HttpError(403, "Save claim checks from Margin Chat.");
        }
        const body = await readJsonBody(request, RATCHET_BODY_LIMIT);
        sendJson(response, 200, await ratchet.save({ userId: authContext.user.id, body }), { "Cache-Control": "private, no-store" });
        return;
      }

      if (route?.id === "captureList") {
        requireCaptureAccess(authContext.user);
        sendJson(response, 200, await captureService.list(authContext.user.id, url.searchParams.get("cursor")), { "Cache-Control": "no-store" });
        return;
      }
      if (route?.id === "captureGet") {
        requireCaptureAccess(authContext.user);
        const capture = await database.getCapture({ userId: authContext.user.id, id: route.params.id });
        if (!capture) throw new HttpError(404, "Capture not found.");
        sendJson(response, 200, { capture }, { "Cache-Control": "no-store" });
        return;
      }

      if (route?.id === "billingConfirm") {
        const body = await readJsonBody(request);
        const result = await billingService.confirmCheckout({
          sessionId: body?.sessionId,
          user: authContext.user,
        });

        const fresh = await authService.getAuthContext(request);
        sendJson(response, 200, { ...result, user: fresh.user }, { "Cache-Control": "no-store" });
        return;
      }

      if (route?.id === "billingPortal") {
        const result = await billingService.createBillingPortalSession({
          request,
          user: authContext.user,
        });

        sendJson(response, 200, result);
        return;
      }

      if (route?.id === "authProfile") {
        const body = await readJsonBody(request, AUTH_BODY_LIMIT);
        // Wrong passwords for an email change count like failed password changes.
        await passwordChangeByUser.check(authContext.user.id);
        let user;
        try {
          user = await authService.updateProfile(authContext.user.id, body, { currentEmail: authContext.user.email });
        } catch (error) {
          if (error?.statusCode === 400 && /password/i.test(error.message)) await passwordChangeByUser.record(authContext.user.id);
          throw error;
        }

        sendJson(response, 200, {
          user,
        });
        return;
      }

      if (route?.id === "apiKeysRead") {
        sendJson(response, 200, {
          apiKeys: await apiKeyService.getSummaries(authContext.user.id),
        });
        return;
      }

      if (route?.id === "apiKeysWrite") {
        sendJson(response, 200, {
          apiKeys: await apiKeyService.updateKeys(
            authContext.user.id,
            await readJsonBody(request),
          ),
        });
        return;
      }

      if (route?.id === "documentPublish") {
        requireExpectedVaultAccount(request, authContext.user);
        const userId = authContext.user.id;
        const origin = publicOrigin(request, env);
        if (request.method === "GET") {
          const documentId = url.searchParams.get("id") ?? "";
          if (!documentId || documentId.length > 512) throw new HttpError(400, "Name the document by its id.");
          sendJson(response, 200, canUseCloudWorkspaceStorage(authContext.user)
            ? await publishedDocuments.status({ userId, documentId, origin }) : { available: false, published: false }, { "Cache-Control": "private, no-store" });
          return;
        }
        if (!String(request.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
          throw new HttpError(403, "Publish documents from Margin Chat.");
        }
        const body = await readJsonBody(request, 4096);
        const documentId = typeof body?.id === "string" ? body.id : "";
        if (!documentId || documentId.length > 512) throw new HttpError(400, "Name the document by its id.");
        if (request.method === "DELETE") {
          // Stopping always works, even after a plan ends.
          sendJson(response, 200, await publishedDocuments.unpublish({ userId, documentId }), { "Cache-Control": "private, no-store" });
          return;
        }
        if (!canUseCloudWorkspaceStorage(authContext.user)) throw new HttpError(403, "Publishing needs a cloud plan, because the page lives in your cloud vault.");
        sendJson(response, 200, await publishedDocuments.publish({ userId, documentId, origin }), { "Cache-Control": "private, no-store" });
        return;
      }

      if (url.pathname === "/api/vault" || url.pathname.startsWith("/api/vault/")) {
        requireExpectedVaultAccount(request, authContext.user);
        if (!canUseCloudWorkspaceStorage(authContext.user) && !(request.method === "GET" && VAULT_READ_ONLY_ROUTES.has(route?.id))) {
          throw new HttpError(403, "Cloud workspace sync requires a paid plan or an admin account.");
        }
        if (!vaultService) throw new HttpError(503, "Cloud Markdown storage is not configured.");
        const userId = authContext.user.id;
        const quotaBytes = vaultQuotaFor(authContext.user);
        if (route?.id === "vaultStatus") {
          await sendStreamingJson(response, 200, await vaultService.status(userId, { quotaBytes }), { "Cache-Control": "private, no-store" });
          return;
        }
        if (route?.id === "vaultIndex") {
          const index = await vaultService.index(userId);
          if (!String(request.headers.accept ?? "").includes("application/x-ndjson")) {
            await sendStreamingJson(response, 200, index, { "Cache-Control": "private, no-store" });
            return;
          }
          // Newest first, one entry per line, so the newest documents list while the rest arrive.
          const stream = createNdjsonResponse(response, 200, { "Cache-Control": "private, no-store" });
          await stream.write({ type: "index", configured: index.configured, revision: index.revision, count: index.entries.length });
          for (const entry of index.entries) {
            if (response.destroyed) return;
            await stream.write(entry, { immediate: false });
          }
          await stream.end();
          return;
        }
        if (route?.id === "vaultSearch") {
          const limit = url.searchParams.has("limit") ? Number(url.searchParams.get("limit")) : 20;
          const query = url.searchParams.get("q") ?? "";
          if (query.length > 512) throw new HttpError(400, "Search for at most 512 characters.");
          const aborted = new AbortController();
          response.on("close", () => aborted.abort());
          const stream = createNdjsonResponse(response, 200, { "Cache-Control": "private, no-store" });
          let writing = Promise.resolve();
          let emitted = false;
          const emit = (value) => {
            emitted = true;
            writing = writing.then(() => stream.write(value));
          };
          // Search by meaning embeds the query, which is metered like any other AI request.
          const related = vaultPassages.available ? async () => vaultPassages.search({
            userId, query, limit: 30, // ten are listed; the rest rank whole documents for "Found it"
            context: await executeChatReply.createUsageContext({ user: authContext.user, signal: aborted.signal, operation: "vault-search" }),
          }) : null;
          try {
            await vaultService.search(userId, query, { limit, signal: aborted.signal, emit, related, found: url.searchParams.get("found") === "1" });
            await writing;
          } catch (error) {
            if (!emitted) throw error;
            await writing.catch(() => undefined);
            console.error("Vault search failed", error);
            await stream.write({ type: "error", error: "Search stopped before it finished. Try again." }).catch(() => undefined);
          }
          await stream.end();
          return;
        }
        if (route?.id === "vaultRelated") {
          // POST carries the document's paragraphs as the app has them now (see passageIndex related).
          const body = request.method === "POST" ? await readJsonBody(request, 64_000) : {};
          const documentId = String(body?.id ?? url.searchParams.get("id") ?? "");
          if (!documentId || documentId.length > 300) throw new HttpError(400, "Name the document to find related documents for.");
          const limit = Math.max(1, Math.min(30, Number(body?.limit ?? url.searchParams.get("limit")) || 12));
          const texts = Array.isArray(body?.texts) ? body.texts.filter((text) => typeof text === "string").slice(0, 20) : null;
          const aborted = new AbortController();
          response.on("close", () => aborted.abort());
          // Embedding new paragraphs is metered like any other AI request.
          const context = texts?.length
            ? await executeChatReply.createUsageContext({ user: authContext.user, signal: aborted.signal, operation: "vault-related" })
            : {};
          const related = vaultPassages.available
            ? await vaultPassages.related({ userId, documentId, limit, texts, title: typeof body?.title === "string" ? body.title : "", context })
            : { results: [], indexed: false };
          await sendStreamingJson(response, 200, related, { "Cache-Control": "private, no-store" });
          return;
        }
        if (route?.id === "vaultChanges") {
          const since = url.searchParams.get("since");
          await sendStreamingJson(response, 200, await vaultService.changes(userId, /^\d{1,15}$/u.test(since ?? "") ? Number(since) : -1), { "Cache-Control": "private, no-store" });
          return;
        }
        if (route?.id === "vaultAuthorship") {
          const documentId = url.searchParams.get("id") ?? "";
          if (!documentId || documentId.length > 512) throw new HttpError(400, "Name the document by its id.");
          await sendStreamingJson(response, 200, await documentAuthorshipView({ provenance: vaultService.provenance, userId, documentId }), { "Cache-Control": "private, no-store" });
          return;
        }
        if (route?.id === "vaultFileRead") {
          // A large file downloads from the store itself: a function's response can't exceed 4.5 MB on Vercel.
          if (url.searchParams.get("direct") === "1") {
            const downloadUrl = await vaultService.readFileUrl({ userId, path: url.searchParams.get("path"), revision: url.searchParams.get("revision") });
            if (downloadUrl) {
              sendJson(response, 200, { url: downloadUrl }, { "Cache-Control": "private, no-store", "X-Margin-Vault-Download": "direct" });
              return;
            }
          }
          const file = await vaultService.readFile({ userId, path: url.searchParams.get("path"), revision: url.searchParams.get("revision") });
          response.writeHead(200, {
            ...jsonHeaders,
            "Cache-Control": "private, no-store",
            "Content-Type": file.contentType,
            "Content-Length": file.bytes.length,
            "Content-Disposition": "attachment",
            "X-Content-Type-Options": "nosniff",
            ETag: `"${file.revision}"`,
          });
          response.end(file.bytes);
          return;
        }
        if (route?.id === "vaultFileWrite") {
          if (request.headers["x-margin-vault-write"] !== "1" || (!workspaceCredential && request.headers["sec-fetch-site"] === "cross-site")) {
            throw new HttpError(403, "Upload vault files from Margin Chat.");
          }
          const result = await vaultService.commitBinary(userId, {
            path: url.searchParams.get("path"),
            baseRevision: url.searchParams.get("baseRevision") || null,
            contentType: String(request.headers["content-type"] ?? "application/octet-stream"),
            bytes: await readRawBody(request, MAX_VAULT_FILE_BYTES),
          }, { acknowledge: acknowledgesChanges(url), quotaBytes });
          await sendStreamingJson(response, 200, acknowledgeVaultCommit(result, [url.searchParams.get("path")], url), { "Cache-Control": "private, no-store" });
          return;
        }
        if (route?.id === "vaultUpload" || route?.id === "vaultUploadCommit") {
          if (request.headers["x-margin-vault-write"] !== "1" || (!workspaceCredential && request.headers["sec-fetch-site"] === "cross-site")) {
            throw new HttpError(403, "Upload vault files from Margin Chat.");
          }
          const body = await readJsonBody(request, 64 * 1024);
          if (route.id === "vaultUploadCommit") {
            const result = await vaultService.commitUploaded(userId, body, { acknowledge: acknowledgesChanges(url), quotaBytes });
            await sendStreamingJson(response, 200, acknowledgeVaultCommit(result, [body?.path], url), { "Cache-Control": "private, no-store" });
          } else if (body?.type === "blob.generate-presigned-url") {
            // The Blob SDK in the browser asks here for the signed upload it then performs.
            const presignedUrlPayload = await vaultService.uploadPayload(userId, body.payload ?? {});
            sendJson(response, 200, { type: body.type, presignedUrlPayload }, { "Cache-Control": "private, no-store" });
          } else {
            sendJson(response, 200, await vaultService.prepareUpload(userId, body, { quotaBytes }), { "Cache-Control": "private, no-store" });
          }
          return;
        }
        if (route?.id === "vaultCommit" || route?.id === "vaultRebuild") {
          if ((!workspaceCredential && request.headers["sec-fetch-site"] === "cross-site") ||
              !String(request.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
            throw new HttpError(403, "Update your vault from Margin Chat.");
          }
          const body = await readJsonBody(request, 4 * 1024 * 1024);
          const result = route.id === "vaultCommit"
            ? acknowledgeVaultCommit(await vaultService.commit(userId, body?.changes, { acknowledge: acknowledgesChanges(url), quotaBytes, pasted: body?.pasted }), body.changes.map((change) => change.path), url)
            : await vaultService.rebuild(userId);
          await sendStreamingJson(response, 200, result, { "Cache-Control": "private, no-store" });
          return;
        }
        if (route?.id === "vaultTopicPlacement") {
          if ((!workspaceCredential && request.headers["sec-fetch-site"] === "cross-site") ||
              !String(request.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
            throw new HttpError(403, "Move documents from Margin Chat.");
          }
          const body = await readJsonBody(request, 4 * 1024);
          sendJson(response, 200, await topicEmbeddings.place({ userId, id: body?.id, anchorId: body?.anchorId ?? null }), { "Cache-Control": "private, no-store" });
          return;
        }
        if (route?.id?.startsWith("library")) {
          if (request.method !== "GET" && ((!workspaceCredential && request.headers["sec-fetch-site"] === "cross-site") ||
              (request.method === "POST" && !String(request.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")))) {
            throw new HttpError(403, "Use the library from Margin Chat.");
          }
          const fieldId = route.params?.id ? decodePathParameter(route.params.id) : undefined;
          let result;
          if (route.id === "libraryFields" && request.method === "GET") result = await library.list({ userId });
          else if (route.id === "libraryFields") {
            const body = await readJsonBody(request, 4 * 1024);
            result = await library.create({ userId, query: body?.query, size: body?.size });
          } else if (route.id === "libraryField") result = await library.remove({ userId, fieldId });
          else if (route.id === "libraryImport") {
            const scope = createRequestAbortScope(request, response);
            try {
              const context = await executeChatReply.createUsageContext({ user: authContext.user, signal: scope.signal, operation: "library-import" });
              result = await library.importStep({ userId, fieldId, context });
            } finally { scope.dispose(); }
          } else if (route.id === "libraryLayout") result = await library.layout({ userId, fieldId });
          else if (route.id === "libraryMap") result = await library.read({ userId, fieldId });
          else result = await library.work({ userId, workId: fieldId });
          await sendStreamingJson(response, 200, result, { "Cache-Control": "private, no-store" });
          return;
        }
        if (route?.id === "vaultLandscape") {
          if ((!workspaceCredential && request.headers["sec-fetch-site"] === "cross-site") ||
              !String(request.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
            throw new HttpError(403, "Open the landscape from Margin Chat.");
          }
          const body = await readJsonBody(request, 1024);
          const result = body?.relayout === true ? await landscape.relayout({ userId }) : await landscape.read({ userId });
          await sendStreamingJson(response, 200, result, { "Cache-Control": "private, no-store" });
          return;
        }
        if (route?.id === "vaultTopics") {
          if ((!workspaceCredential && request.headers["sec-fetch-site"] === "cross-site") ||
              !String(request.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
            throw new HttpError(403, "Group documents from Margin Chat.");
          }
          const body = await readJsonBody(request, 16 * 1024);
          const since = typeof body?.since === "string" && !Number.isNaN(Date.parse(body.since)) ? body.since : null;
          const ai = body?.ai === undefined ? undefined : validateAIOptions(body.ai);
          const scope = createRequestAbortScope(request, response);
          try {
            const context = await executeChatReply.createUsageContext({ user: authContext.user, signal: scope.signal, operation: "topic-embeddings" });
            const result = await topicEmbeddings.sync({ userId, since,
              context: { ...context, ...(ai ? { allowedProviders: ai.allowedProviders } : {}) } });
            await sendStreamingJson(response, 200, result, { "Cache-Control": "private, no-store" });
          } finally { scope.dispose(); }
          return;
        }
        if (route?.id === "vaultPassageStatus") {
          sendJson(response, 200, await vaultPassages.status(userId), { "Cache-Control": "private, no-store" });
          return;
        }
        if (route?.id === "vaultPassageSync" || route?.id === "vaultPassageSettings") {
          if ((!workspaceCredential && request.headers["sec-fetch-site"] === "cross-site") ||
              !String(request.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
            throw new HttpError(403, "Index your vault from Margin Chat.");
          }
          const body = await readJsonBody(request, 16 * 1024);
          if (route.id === "vaultPassageSettings") {
            if (typeof body?.cloudEmbeddings !== "boolean") throw new HttpError(400, "Say whether search by meaning is on.");
            sendJson(response, 200, await vaultPassages.setCloudEmbeddings({ userId, enabled: body.cloudEmbeddings }), { "Cache-Control": "private, no-store" });
            return;
          }
          const ai = body?.ai === undefined ? undefined : validateAIOptions(body.ai);
          const scope = createRequestAbortScope(request, response);
          try {
            const context = await executeChatReply.createUsageContext({ user: authContext.user, signal: scope.signal, operation: "vault-index" });
            const result = await vaultPassages.sync({ userId, context: { ...context, ...(ai ? { allowedProviders: ai.allowedProviders } : {}) } });
            sendJson(response, 200, result, { "Cache-Control": "private, no-store" });
          } finally { scope.dispose(); }
          return;
        }
      }

      if (route?.id === "stateRead") {
        if (!canUseCloudWorkspaceStorage(authContext.user)) {
          throw new HttpError(
            403,
            "Cloud workspace sync requires a paid plan or an admin account.",
          );
        }

        if (vaultService?.configured) {
          const { manifest } = await vaultService.status(authContext.user.id);
          const state = await vaultService.readWorkspace(authContext.user.id, manifest);
          if (!state) throw new HttpError(404, "No persisted Markdown workspace was found.");
          sendJson(response, 200, { revision: manifest.revision, workspace: createWorkspaceDocument(state) }, { "Cache-Control": "private, no-store" });
          return;
        }

        if ((await database?.getVaultProjectionRevision?.(authContext.user.id)) != null) {
          throw new HttpError(503, "This workspace's Markdown storage is unavailable. Restore its private Blob configuration before reading cloud content.");
        }

        const storedWorkspace = await database.loadWorkspace(authContext.user.id);

        if (!storedWorkspace) {
          sendJson(response, 404, {
            error: "No persisted app state was found.",
          });
          return;
        }

        sendJson(response, 200, {
          revision: storedWorkspace.revision,
          workspace: createWorkspaceDocument(storedWorkspace.state),
        });
        return;
      }

      if (route?.id === "dictationLive") {
        const body = await readJsonBody(request, 8 * 1024);
        const language = typeof body?.language === "string" && body.language ? body.language : null;
        const scope = createRequestAbortScope(request, response);
        try {
          const context = await executeChatReply.createUsageContext({ user: authContext.user, signal: scope.signal, operation: "dictation" });
          sendJson(response, 200, await dictation.startLive({ language, prompt: body?.prompt, keywords: body?.keywords, context, userId: authContext.user.id }), { "Cache-Control": "private, no-store" });
        } finally {
          scope.dispose();
        }
        return;
      }

      if (route?.id === "dictationLiveFinish") {
        const body = await readJsonBody(request, 8 * 1024);
        sendJson(response, 200, await dictation.finishLive({ token: body?.token, userId: authContext.user.id }), { "Cache-Control": "private, no-store" });
        return;
      }

      if (route?.id === "dictationLiveRenew") {
        const body = await readJsonBody(request, 8 * 1024);
        sendJson(response, 200, await dictation.renewLive({ token: body?.token, userId: authContext.user.id }), { "Cache-Control": "private, no-store" });
        return;
      }

      if (route?.id === "dictationTranscribe") {
        const contentType = String(request.headers["content-type"] ?? "");
        const language = url.searchParams.get("language") || null;
        let prompt = null;
        try { prompt = decodeURIComponent(String(request.headers["x-dictation-prompt"] ?? "")) || null; } catch { prompt = null; }
        const bytes = await readRawBody(request, MAX_DICTATION_AUDIO_BYTES);
        const scope = createRequestAbortScope(request, response);
        try {
          const context = await executeChatReply.createUsageContext({ user: authContext.user, signal: scope.signal, operation: "dictation" });
          sendJson(response, 200, await dictation.transcribe({ bytes, contentType, language, prompt, context, userId: authContext.user.id }), { "Cache-Control": "private, no-store" });
        } finally {
          scope.dispose();
        }
        return;
      }

      if (route?.id === "documentUpload") {
        const form = await readMultipartForm(request, 4 * 1024 * 1024 + 64 * 1024);
        const file = form.get("file");

        if (!file || typeof file === "string") {
          throw new HttpError(400, "A document file is required.");
        }
        const aiField = form.get("ai");
        let aiInput;
        if (aiField !== null) {
          if (typeof aiField !== "string") throw new HttpError(400, "Document AI settings must be JSON text.");
          try { aiInput = JSON.parse(aiField); }
          catch { throw new HttpError(400, "Document AI settings must contain valid JSON."); }
        }
        const ai = validateAIOptions(aiInput);

        const scope = createRequestAbortScope(request, response);
        try {
          const context = await executeChatReply.createUsageContext({
            user: authContext.user, signal: scope.signal, operation: "document-upload",
          });
          const document = await documentService.upload({
            context: { ...context, allowedProviders: ai.allowedProviders }, file, userId: authContext.user.id,
            quotaBytes: vaultQuotaFor(authContext.user),
          });
          sendJson(response, 201, { document });
        } finally {
          scope.dispose();
        }
        return;
      }

      if (route?.id === "documentOriginal") {
        requireExpectedVaultAccount(request, authContext.user);
        const documentId = decodePathParameter(route.params.id);
        const original = vaultService?.configured
          ? await vaultService.readAttachment({ userId: authContext.user.id, documentId })
          : await database.getVaultAttachment({ userId: authContext.user.id, documentId });
        if (!original) throw new HttpError(404, "Document original not found.");
        if (url.searchParams.get("metadata") === "1") {
          const { bytes: _bytes, ...attachment } = original;
          sendJson(response, 200, { attachment }, { "Cache-Control": "private, no-store" });
          return;
        }
        response.writeHead(200, {
          ...jsonHeaders,
          "Cache-Control": "private, no-store",
          "Content-Type": original.mimeType || "application/octet-stream",
          "Content-Length": original.bytes.length,
          "Content-Disposition": "attachment",
          "X-Content-Type-Options": "nosniff",
        });
        response.end(original.bytes);
        return;
      }

      if (route?.id === "documentDelete") {
        const documentId = decodePathParameter(route.params.id);
        const deleted = await documentService.delete(documentId, authContext.user.id);

        if (!deleted) {
          throw new HttpError(404, "Document not found.");
        }

        sendJson(response, 200, { deleted: true });
        return;
      }

      if (route?.id === "stateWrite") {
        if (!canUseCloudWorkspaceStorage(authContext.user)) {
          throw new HttpError(
            403,
            "Cloud workspace sync requires a paid plan or an admin account.",
          );
        }

        if (vaultService?.configured || (await database?.getVaultProjectionRevision?.(authContext.user.id)) != null) {
          throw new HttpError(409, "This workspace uses Markdown file sync. Reload Margin Chat to update this older client. Whole-workspace uploads are disabled.");
        }

        const body = await readJsonBody(request, LARGE_JSON_BODY_LIMIT);
        const workspaceState = body?.workspace
          ? createAppStateFromWorkspaceDocument(body.workspace)
          : body;

        if (!workspaceState) {
          throw new HttpError(400, "Workspace document is invalid.");
        }

        const persistedWorkspace = await database.saveState(
          authContext.user.id,
          workspaceState,
          {
            expectedRevision:
              Number.isInteger(body?.baseRevision) && body.baseRevision >= 0
                ? body.baseRevision
                : null,
          },
        );

        sendJson(response, 200, {
          revision: persistedWorkspace.revision,
          workspace: createWorkspaceDocument(persistedWorkspace.state),
        });
        return;
      }

      if (route?.id === "chat") {
        await handleChatRequest({ request, response, user: authContext.user, executeChatReply, chatRuns });
        return;
      }

      if (route?.id === "chatRun") {
        const id = chatRunId(route.params.id);
        if (!chatRuns || !id) throw new HttpError(404, "That reply is not available.");
        if (request.method === "DELETE") {
          await chatRuns.cancel({ id, userId: authContext.user.id });
          sendJson(response, 200, { ok: true }, { "Cache-Control": "no-store" });
          return;
        }
        const run = await chatRuns.read({ id, userId: authContext.user.id });
        if (!run) throw new HttpError(404, "That reply is not available.");
        sendJson(response, 200, { run }, { "Cache-Control": "no-store" });
        return;
      }

      if (route?.id === "chatTitle") {
        const body = await readJsonBody(request);
        const scope = createRequestAbortScope(request, response);
        try {
          const titleResponse = await executeChatReply({
            payload: body, user: authContext.user, signal: scope.signal, operation: "title",
          });
          sendJson(response, 200, titleResponse);
        } finally {
          scope.dispose();
        }
        return;
      }

      sendJson(response, 404, {
        error: "Not found",
      });
    } catch (error) {
      if (response.destroyed) return;
      if (response.headersSent) {
        if (!response.writableEnded) {
          writeChatStreamEvent(response, {
            error:
              error instanceof HttpError || hasStatusCode(error)
                ? error.message
                : "The model stream ended unexpectedly.",
            statusCode:
              error instanceof HttpError || hasStatusCode(error)
                ? error.statusCode
                : 500,
            type: "error",
          });
          response.end();
        }

        if (!(error instanceof HttpError) && !hasStatusCode(error)) {
          console.error(error);
          await errorReporter.report(error, { request });
        }

        return;
      }

      if (error instanceof HttpError || hasStatusCode(error)) {
        if (Array.isArray(error.conflicts)) {
          try {
            await sendStreamingJson(response, error.statusCode, {
              error: error.message, conflicts: error.conflicts, manifest: error.manifest,
            }, { "Cache-Control": "private, no-store" });
          } catch (streamError) {
            if (!response.destroyed) throw streamError;
          }
          return;
        }
        sendJson(response, error.statusCode, {
          error: error.message,
        }, error.headers);
        return;
      }

      console.error(error);
      sendJson(response, 500, {
        error: "Unexpected server error.",
      });
      await errorReporter.report(error, { request });
    }
  };
}
