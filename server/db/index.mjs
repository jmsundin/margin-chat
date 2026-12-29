import path from "node:path";
import pg from "pg";
import { createPglitePool } from "./pglitePool.mjs";
import { assertMigrationsReady, loadMigrations, migrateDatabase } from "./migrations.mjs";
import {
  changeUserPassword,
  createEmailVerificationToken,
  deleteUserAccount,
  hasAccountForCanonicalEmail,
  verifyEmailWithToken,
  createAuthSession,
  createPasswordResetToken,
  createUser,
  deleteAuthSession,
  findUserForLogin,
  getUserByAuthSession,
  getUserPasswordHash,
  resetPasswordWithToken,
  updateUserProfile,
} from "./authRepository.mjs";
import {
  deleteUserApiKey,
  listUserApiKeys,
  upsertUserApiKey,
} from "./apiKeyRepository.mjs";
import {
  chargeHostedRequest,
  settleHostedRequest,
  getBillingDashboard,
  creditHostedBalance,
  grantTrialCredit,
  getUserBillingAccount,
  incrementTrialApiCallsUsed,
  refundHostedRequest,
  findStripeCredits,
  reverseStripeCredit,
  syncUserBillingByCustomerId,
  syncUserBillingById,
  updateStripeCustomerId,
} from "./billingRepository.mjs";
import { buildConnectionOptions, getConnectionMetadata } from "./config.mjs";
import {
  completeDocument,
  createDocument,
  deleteDocument,
  failDocument,
  findRelevantDocumentChunks,
  getVaultAttachment,
  listVaultAttachments,
  restoreVaultAttachment,
} from "./documentRepository.mjs";
import { wrapStorageError } from "./errors.mjs";
import { hasStatusCode } from "../lib/errors.mjs";
import { readState, readVaultProjectionCheckpoint, readWorkspace, writeState } from "./repository.mjs";
import { readAgentConversation, searchAgentPassages, searchVaultPassages } from "./searchRepository.mjs";
import { normalizeAppState } from "./validation.mjs";
import * as captures from "./captureRepository.mjs";
import * as mcpTokens from "./mcpTokenRepository.mjs";
import * as provenance from "./provenanceRepository.mjs";
import * as chatRuns from "./chatRunRepository.mjs";
import * as publicMap from "./publicMapRepository.mjs";
import * as publicGraph from "./publicGraphRepository.mjs";
import * as topics from "./topicRepository.mjs";
import * as library from "./libraryRepository.mjs";
import * as flashcards from "./flashcardRepository.mjs";
import * as languageTerms from "./languageTermRepository.mjs";
import * as languageCourses from "./languageCourseRepository.mjs";
import * as ratchet from "./ratchetRepository.mjs";
import * as interfaceSettings from "./interfaceSettingsRepository.mjs";
import * as documentHistory from "./documentHistoryRepository.mjs";
import * as publishedDocuments from "./publishedDocumentRepository.mjs";
import * as exploreWalks from "./exploreWalkRepository.mjs";
import * as passages from "./passageRepository.mjs";
import * as rateLimitHits from "./rateLimitRepository.mjs";
import { recordDesktopDownload } from "./downloadRepository.mjs";

const { Pool } = pg;

export function resolveSchemaMode(env, requestedMode) {
  // The desktop app's own database lives beside it and is always brought up to date.
  if (localDatabaseDir(env)) return requestedMode ?? "migrate";
  const production = env.NODE_ENV === "production" || Boolean(env.VERCEL);
  const host = getConnectionMetadata(env).host ?? buildConnectionOptions(env).host;
  const localDatabase = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(host);
  // A local API can use the production database. Automatic migrations are only
  // a loopback development default; remote schema changes need explicit intent.
  const schemaMode = requestedMode ?? env.DB_SCHEMA_MODE ?? (!production && localDatabase ? "migrate" : "verify");
  if (!["verify", "migrate"].includes(schemaMode)) throw new Error("DB_SCHEMA_MODE must be verify or migrate.");
  if (production && schemaMode !== "verify") throw new Error("Production applications must use DB_SCHEMA_MODE=verify; run migrations separately before deploying.");
  return schemaMode;
}

/**
 * Connections each server process may hold. Every warm serverless instance has
 * its own pool, so a busy deployment multiplies this; PG_POOL_MAX overrides it.
 */
export function poolSize(env) {
  const configured = Number(env.PG_POOL_MAX);
  if (Number.isSafeInteger(configured) && configured > 0) return configured;
  return env.VERCEL ? 5 : 10;
}

/** Where the desktop app keeps its in-process database (local mode), or null for a Postgres server. */
export function localDatabaseDir(env) {
  const dir = env.MARGIN_LOCAL_DATA_DIR?.trim();
  return dir ? path.join(dir, "database") : null;
}

export function createAppDatabase(env, { schemaMode: requestedMode } = {}) {
  const schemaMode = resolveSchemaMode(env, requestedMode);
  const localDir = localDatabaseDir(env);
  const connectionMetadata = localDir ? { configured: true, host: null, port: null } : getConnectionMetadata(env);
  const pool = localDir ? createPglitePool({ dataDir: localDir }) : new Pool({
    ...buildConnectionOptions(env),
    connectionTimeoutMillis: 10_000,
    max: poolSize(env),
  });

  let initializationError = null;
  let initializationState = "pending";
  let initializationPromise = null;
  let migrations = null;

  async function ready() {
    if (!initializationPromise) {
      initializationPromise = initialize().catch((error) => {
        initializationPromise = null;
        throw error;
      });
    }

    return initializationPromise;
  }

  async function initialize() {
    try {
      migrations ??= await loadMigrations();
      const client = await pool.connect();
      let clientError;
      try {
        if (schemaMode === "migrate") await migrateDatabase(client, { migrations });
        else await assertMigrationsReady(client, { migrations });
      } catch (error) {
        clientError = error;
        throw error;
      } finally {
        // Discard failed migration sessions so a failed unlock or lost COMMIT
        // cannot return a connection with uncertain state to the application.
        client.release(clientError);
      }
      initializationError = null;
      initializationState = "ready";
    } catch (error) {
      initializationError = error;
      initializationState = "error";
      throw error;
    }
  }

  async function withClient(callback) {
    try {
      await ready();

      const client = await pool.connect();

      try {
        return await callback(client);
      } finally {
        client.release();
      }
    } catch (error) {
      if (!hasStatusCode(error)) {
        console.error("Postgres storage error", error);
      }
      throw wrapStorageError(error);
    }
  }

  async function createAuthSessionRecord(args) {
    return withClient((client) => createAuthSession(client, args));
  }

  async function deleteUserAccountRecord(args) {
    return withClient((client) => deleteUserAccount(client, args));
  }

  async function changeUserPasswordRecord(args) {
    return withClient((client) => changeUserPassword(client, args));
  }

  async function createUserRecord(args) {
    return withClient((client) => createUser(client, args));
  }

  async function createPasswordResetTokenRecord(args) {
    return withClient((client) => createPasswordResetToken(client, args));
  }

  async function deleteAuthSessionRecord(sessionId) {
    return withClient((client) => deleteAuthSession(client, sessionId));
  }

  async function findUserForLoginRecord(email) {
    return withClient((client) => findUserForLogin(client, email));
  }

  async function getUserByAuthSessionRecord(sessionId) {
    return withClient((client) => getUserByAuthSession(client, sessionId));
  }

  async function getUserPasswordHashRecord(userId) {
    return withClient((client) => getUserPasswordHash(client, userId));
  }

  async function updateUserProfileRecord(args) {
    return withClient((client) => updateUserProfile(client, args));
  }

  async function deleteUserApiKeyRecord(args) {
    return withClient((client) => deleteUserApiKey(client, args));
  }

  async function listUserApiKeysRecord(userId) {
    return withClient((client) => listUserApiKeys(client, userId));
  }

  async function upsertUserApiKeyRecord(args) {
    return withClient((client) => upsertUserApiKey(client, args));
  }

  async function createDocumentRecord(args) {
    return withClient((client) => createDocument(client, args));
  }

  async function completeDocumentRecord(args) {
    return withClient((client) => completeDocument(client, args));
  }

  async function failDocumentRecord(args) {
    return withClient((client) => failDocument(client, args));
  }

  async function deleteDocumentRecord(args) {
    return withClient((client) => deleteDocument(client, args));
  }

  async function findRelevantDocumentChunksRecord(args) {
    return withClient((client) => findRelevantDocumentChunks(client, args));
  }

  async function listVaultAttachmentsRecord(userId) {
    return withClient((client) => listVaultAttachments(client, userId));
  }

  async function getVaultAttachmentRecord(args) {
    return withClient((client) => getVaultAttachment(client, args));
  }

  async function restoreVaultAttachmentRecord(args) {
    return withClient((client) => restoreVaultAttachment(client, args));
  }

  async function projectVaultState(
    userId,
    payload,
    vaultRevision,
    { force = false, attachments = [], deletedAttachmentIds = [], attachmentRevisions = {}, expectedProjectionRevision, unchangedConversationIds } = {},
  ) {
    const normalizedState = payload === null ? null : normalizeAppState(payload);
    return withClient((client) =>
      writeState(client, userId, normalizedState, {
        vaultRevision,
        forceVaultProjection: force,
        vaultAttachments: attachments,
        deletedVaultAttachmentIds: deletedAttachmentIds,
        attachmentRevisions,
        expectedVaultProjectionRevision: expectedProjectionRevision,
        unchangedConversationIds,
      }),
    );
  }

  async function getVaultProjectionRevision(userId) {
    return withClient(async (client) => {
      const result = await client.query(
        "select vault_revision from marginchat_vault_projections where user_id = $1",
        [userId],
      );
      return result.rowCount ? Number(result.rows[0].vault_revision) : null;
    });
  }

  async function getVaultProjectionCheckpoint(userId) {
    return withClient((client) => readVaultProjectionCheckpoint(client, userId));
  }

  async function searchVaultPassagesRecord(args) {
    return withClient((client) => searchVaultPassages(client, args));
  }

  async function searchAgentPassagesRecord(args) {
    return withClient((client) => searchAgentPassages(client, args));
  }

  async function readAgentConversationRecord(args) {
    return withClient((client) => readAgentConversation(client, args));
  }

  async function loadState(userId) {
    return withClient((client) => readState(client, userId));
  }

  async function loadWorkspace(userId) {
    return withClient((client) => readWorkspace(client, userId));
  }

  async function resetPasswordWithTokenRecord(args) {
    return withClient((client) => resetPasswordWithToken(client, args));
  }

  async function getUserBillingAccountRecord(userId) {
    return withClient((client) => getUserBillingAccount(client, userId));
  }

  async function chargeHostedRequestRecord(args) {
    return withClient((client) => chargeHostedRequest(client, args));
  }

  async function creditHostedBalanceRecord(args) {
    return withClient((client) => creditHostedBalance(client, args));
  }

  async function grantTrialCreditRecord(args) {
    return withClient((client) => grantTrialCredit(client, args));
  }

  async function refundHostedRequestRecord(args) {
    return withClient((client) => refundHostedRequest(client, args));
  }

  async function updateStripeCustomerIdRecord(args) {
    return withClient((client) => updateStripeCustomerId(client, args));
  }

  async function incrementTrialApiCallsUsedRecord(userId) {
    return withClient((client) => incrementTrialApiCallsUsed(client, userId));
  }

  async function syncUserBillingByCustomerIdRecord(args) {
    return withClient((client) => syncUserBillingByCustomerId(client, args));
  }

  async function syncUserBillingByIdRecord(args) {
    return withClient((client) => syncUserBillingById(client, args));
  }

  async function saveState(userId, payload, options) {
    const normalizedState = normalizeAppState(payload);

    return withClient(async (client) => {
      await writeState(
        client,
        userId,
        normalizedState,
        options,
      );
      return readWorkspace(client, userId);
    });
  }

  async function close() {
    await pool.end();
  }

  function getHealth() {
    return {
      configured: connectionMetadata.configured,
      error: initializationError?.message ?? null,
      host: connectionMetadata.host,
      port: connectionMetadata.port,
      ready: initializationState === "ready",
      schemaMode,
      migration: migrations?.at(-1)?.id ?? null,
    };
  }

  async function checkHealth() {
    try {
      await ready();
      const client = await pool.connect();
      try {
        await client.query("select 1");
        await assertMigrationsReady(client, { migrations });
      } finally {
        client.release();
      }
      return { ...getHealth(), ready: true, error: null };
    } catch (error) {
      return { ...getHealth(), ready: false, error: error.message };
    }
  }

  void ready().catch((error) => {
    console.error("Postgres initialization failed", error);
  });

  return {
    checkHealth,
    ...Object.fromEntries(Object.entries({ ...captures, ...mcpTokens, ...chatRuns, ...provenance }).filter(([, operation]) => typeof operation === "function").map(([name, operation]) => [
      name, (args) => withClient((client) => operation(client, args)),
    ])),
    chargeHostedRequest: chargeHostedRequestRecord,
    changeUserPassword: changeUserPasswordRecord,
    deleteUserAccount: deleteUserAccountRecord,
    hasAccountForCanonicalEmail: (canonical) => withClient((client) => hasAccountForCanonicalEmail(client, canonical)),
    createEmailVerificationToken: (args) => withClient((client) => createEmailVerificationToken(client, args)),
    verifyEmailWithToken: (args) => withClient((client) => verifyEmailWithToken(client, args)),
    settleHostedRequest: (args) => withClient((client) => settleHostedRequest(client, args)),
    findStripeCredits: (args) => withClient((client) => findStripeCredits(client, args)),
    reverseStripeCredit: (args) => withClient((client) => reverseStripeCredit(client, args)),
    getBillingDashboard: (userId) => withClient((client) => getBillingDashboard(client, userId)),
    close,
    createAuthSession: createAuthSessionRecord,
    createPasswordResetToken: createPasswordResetTokenRecord,
    createUser: createUserRecord,
    completeDocument: completeDocumentRecord,
    createDocument: createDocumentRecord,
    creditHostedBalance: creditHostedBalanceRecord,
    grantTrialCredit: grantTrialCreditRecord,
    deleteAuthSession: deleteAuthSessionRecord,
    deleteUserApiKey: deleteUserApiKeyRecord,
    deleteDocument: deleteDocumentRecord,
    failDocument: failDocumentRecord,
    findUserForLogin: findUserForLoginRecord,
    findRelevantDocumentChunks: findRelevantDocumentChunksRecord,
    getUserBillingAccount: getUserBillingAccountRecord,
    getVaultAttachment: getVaultAttachmentRecord,
    getVaultProjectionRevision,
    getVaultProjectionCheckpoint,
    getHealth,
    getUserByAuthSession: getUserByAuthSessionRecord,
    getUserPasswordHash: getUserPasswordHashRecord,
    incrementTrialApiCallsUsed: incrementTrialApiCallsUsedRecord,
    listUserApiKeys: listUserApiKeysRecord,
    listVaultAttachments: listVaultAttachmentsRecord,
    loadState,
    loadWorkspace,
    ready,
    projectVaultState,
    restoreVaultAttachment: restoreVaultAttachmentRecord,
    searchVaultPassages: searchVaultPassagesRecord,
    searchAgentPassages: searchAgentPassagesRecord,
    readAgentConversation: readAgentConversationRecord,
    resetPasswordWithToken: resetPasswordWithTokenRecord,
    refundHostedRequest: refundHostedRequestRecord,
    saveState,
    syncUserBillingByCustomerId: syncUserBillingByCustomerIdRecord,
    syncUserBillingById: syncUserBillingByIdRecord,
    updateUserProfile: updateUserProfileRecord,
    updateStripeCustomerId: updateStripeCustomerIdRecord,
    upsertUserApiKey: upsertUserApiKeyRecord,
    readPublicMapState: (userId) => withClient((client) => publicMap.readPublicMapState(client, userId)),
    writePublicMapState: (args) => withClient((client) => publicMap.writePublicMapState(client, args)),
    createPublicAnswer: (args) => withClient((client) => publicMap.createPublicAnswer(client, args)),
    listPublicAnswers: (args) => withClient((client) => publicMap.listPublicAnswers(client, args)),
    deletePublicAnswer: (args) => withClient((client) => publicMap.deletePublicAnswer(client, args)),
    upsertPublicGraphNode: (args) => withClient((client) => publicGraph.upsertPublicGraphNode(client, args)),
    findPublicGraphNodeId: (args) => withClient((client) => publicGraph.findPublicGraphNodeId(client, args)),
    readPublicGraphNode: (args) => withClient((client) => publicGraph.readPublicGraphNode(client, args)),
    hasPublicGraphExpansion: (args) => withClient((client) => publicGraph.hasPublicGraphExpansion(client, args)),
    savePublicGraphExpansion: (args) => withClient((client) => publicGraph.savePublicGraphExpansion(client, args)),
    searchPublicGraphNodes: (args) => withClient((client) => publicGraph.searchPublicGraphNodes(client, args)),
    listHiddenPublicGraphWikidataIds: (args) => withClient((client) => publicGraph.listHiddenPublicGraphWikidataIds(client, args)),
    listRecentPublicGraphExpansions: (args) => withClient((client) => publicGraph.listRecentPublicGraphExpansions(client, args)),
    setPublicGraphNodeHidden: (args) => withClient((client) => publicGraph.setPublicGraphNodeHidden(client, args)),
    recordPublicGraphTrail: (args) => withClient((client) => publicGraph.recordPublicGraphTrail(client, args)),
    readPublicGraphTrail: (args) => withClient((client) => publicGraph.readPublicGraphTrail(client, args)),
    clearPublicGraphTrail: (args) => withClient((client) => publicGraph.clearPublicGraphTrail(client, args)),
    readPublicGraphNodes: (args) => withClient((client) => publicGraph.readPublicGraphNodes(client, args)),
    savePublicGraphRoadmap: (args) => withClient((client) => publicGraph.savePublicGraphRoadmap(client, args)),
    readPublicGraphRoadmap: (args) => withClient((client) => publicGraph.readPublicGraphRoadmap(client, args)),
    listPublicGraphRoadmaps: (args) => withClient((client) => publicGraph.listPublicGraphRoadmaps(client, args)),
    setPublicGraphRoadmapHidden: (args) => withClient((client) => publicGraph.setPublicGraphRoadmapHidden(client, args)),
    readPublicGraphLesson: (args) => withClient((client) => publicGraph.readPublicGraphLesson(client, args)),
    savePublicGraphLesson: (args) => withClient((client) => publicGraph.savePublicGraphLesson(client, args)),
    listStaleTopicSources: (args) => withClient((client) => topics.listStaleTopicSources(client, args)),
    saveTopicEmbeddings: (args) => withClient((client) => topics.saveTopicEmbeddings(client, args)),
    readTopicEmbeddings: (args) => withClient((client) => topics.readTopicEmbeddings(client, args)),
    readTopicPlacements: (args) => withClient((client) => topics.readTopicPlacements(client, args)),
    listUnneighbouredTopicDocuments: (args) => withClient((client) => topics.listUnneighbouredTopicDocuments(client, args)),
    refreshTopicNeighbours: (args) => withClient((client) => topics.refreshTopicNeighbours(client, args)),
    readTopicNeighbours: (args) => withClient((client) => topics.readTopicNeighbours(client, args)),
    readLandscape: (args) => withClient((client) => topics.readLandscape(client, args)),
    writeLandscape: (args) => withClient((client) => topics.writeLandscape(client, args)),
    saveFlashcardChanges: (args) => withClient(async (client) => {
      // All of a sync's rows land together or not at all, so the device can safely send them again.
      await client.query("begin");
      try { await flashcards.saveFlashcardChanges(client, args); await client.query("commit"); }
      catch (error) { await client.query("rollback").catch(() => undefined); throw error; }
    }),
    readFlashcardChanges: (args) => withClient((client) => flashcards.readFlashcardChanges(client, args)),
    saveLanguageTerms: (args) => withClient((client) => languageTerms.saveLanguageTerms(client, args)),
    readLanguageTerms: (args) => withClient((client) => languageTerms.readLanguageTerms(client, args)),
    readLookupCache: (args) => withClient((client) => languageTerms.readLookupCache(client, args)),
    saveLookupCache: (args) => withClient((client) => languageTerms.saveLookupCache(client, args)),
    saveLessons: (args) => withClient(async (client) => {
      // A document's lessons are saved together or not at all.
      await client.query("begin");
      try { const saved = await languageCourses.saveLessons(client, args); await client.query("commit"); return saved; }
      catch (error) { await client.query("rollback").catch(() => undefined); throw error; }
    }),
    readLearningProfiles: (args) => withClient((client) => languageCourses.readLearningProfiles(client, args)),
    saveLearningProfile: (args) => withClient((client) => languageCourses.saveLearningProfile(client, args)),
    saveCourse: (args) => withClient((client) => languageCourses.saveCourse(client, args)),
    listCourses: (args) => withClient((client) => languageCourses.listCourses(client, args)),
    findCourseForDocument: (args) => withClient((client) => languageCourses.findCourseForDocument(client, args)),
    replaceLessonText: (args) => withClient((client) => languageCourses.replaceLessonText(client, args)),
    readLesson: (args) => withClient((client) => languageCourses.readLesson(client, args)),
    listLessons: (args) => withClient((client) => languageCourses.listLessons(client, args)),
    deleteLesson: (args) => withClient((client) => languageCourses.deleteLesson(client, args)),
    enroll: (args) => withClient((client) => languageCourses.enroll(client, args)),
    readEnrollments: (args) => withClient((client) => languageCourses.readEnrollments(client, args)),
    saveProgress: (args) => withClient((client) => languageCourses.saveProgress(client, args)),
    readProgress: (args) => withClient((client) => languageCourses.readProgress(client, args)),
    addLearningEvents: (args) => withClient((client) => languageCourses.addLearningEvents(client, args)),
    readDailyStats: (args) => withClient((client) => languageCourses.readDailyStats(client, args)),
    readWordCounts: (args) => withClient((client) => languageCourses.readWordCounts(client, args)),
    exportLanguageCourses: (args) => withClient((client) => languageCourses.exportLanguageCourses(client, args)),
    saveRatchetCheck: (args) => withClient(async (client) => {
      // A check's claims replace the document's old ones only together with its receipt.
      await client.query("begin");
      try { await ratchet.saveRatchetCheck(client, args); await client.query("commit"); }
      catch (error) { await client.query("rollback").catch(() => undefined); throw error; }
    }),
    readRatchetCheck: (args) => withClient((client) => ratchet.readRatchetCheck(client, args)),
    countRateLimitHits: (args) => withClient((client) => rateLimitHits.countRateLimitHits(client, args)),
    recordRateLimitHit: (args) => withClient((client) => rateLimitHits.recordRateLimitHit(client, args)),
    clearRateLimitHits: (args) => withClient((client) => rateLimitHits.clearRateLimitHits(client, args)),
    readInterfaceSettings: (args) => withClient((client) => interfaceSettings.readInterfaceSettings(client, args)),
    saveInterfaceSettings: (args) => withClient((client) => interfaceSettings.saveInterfaceSettings(client, args)),
    readDocumentHistory: (args) => withClient((client) => documentHistory.readDocumentHistory(client, args)),
    recordDocumentHistory: (args) => withClient((client) => documentHistory.recordDocumentHistory(client, args)),
    readPublishedDocumentByOwner: (args) => withClient((client) => publishedDocuments.readPublishedDocumentByOwner(client, args)),
    readPublishedDocument: (args) => withClient((client) => publishedDocuments.readPublishedDocument(client, args)),
    publishDocument: (args) => withClient((client) => publishedDocuments.publishDocument(client, args)),
    unpublishDocument: (args) => withClient((client) => publishedDocuments.unpublishDocument(client, args)),
    listExploreWalks: (args) => withClient((client) => exploreWalks.listExploreWalks(client, args)),
    countExploreWalks: (args) => withClient((client) => exploreWalks.countExploreWalks(client, args)),
    readExploreWalk: (args) => withClient((client) => exploreWalks.readExploreWalk(client, args)),
    createExploreWalk: (args) => withClient((client) => exploreWalks.createExploreWalk(client, args)),
    updateExploreWalk: (args) => withClient((client) => exploreWalks.updateExploreWalk(client, args)),
    deleteExploreWalk: (args) => withClient((client) => exploreWalks.deleteExploreWalk(client, args)),
    exportExploreWalks: (args) => withClient((client) => exploreWalks.exportExploreWalks(client, args)),
    listLibraryFields: (args) => withClient((client) => library.listLibraryFields(client, args)),
    readLibraryField: (args) => withClient((client) => library.readLibraryField(client, args)),
    createLibraryField: (args) => withClient((client) => library.createLibraryField(client, args)),
    deleteLibraryField: (args) => withClient((client) => library.deleteLibraryField(client, args)),
    saveLibraryWorks: (args) => withClient((client) => library.saveLibraryWorks(client, args)),
    linkLibraryWorks: (args) => withClient((client) => library.linkLibraryWorks(client, args)),
    listUnembeddedLibraryWorks: (args) => withClient((client) => library.listUnembeddedLibraryWorks(client, args)),
    saveLibraryVectors: (args) => withClient((client) => library.saveLibraryVectors(client, args)),
    readLibraryNeighbours: (args) => withClient((client) => library.readLibraryNeighbours(client, args)),
    writeLibraryLayout: (args) => withClient((client) => library.writeLibraryLayout(client, args)),
    readLibraryMap: (args) => withClient((client) => library.readLibraryMap(client, args)),
    readLibraryWork: (args) => withClient((client) => library.readLibraryWork(client, args)),
    readLibraryWorkTopics: (args) => withClient((client) => library.readLibraryWorkTopics(client, args)),
    writeTopicPlacement: (args) => withClient((client) => topics.writeTopicPlacement(client, args)),
    listStalePassageSources: (args) => withClient((client) => passages.listStalePassageSources(client, args)),
    listStaleFilePassageSources: (args) => withClient((client) => passages.listStaleFilePassageSources(client, args)),
    deleteMissingPassageSources: (args) => withClient((client) => passages.deleteMissingPassageSources(client, args)),
    listAIHiddenIds: (args) => withClient((client) => passages.listAIHiddenIds(client, args)),
    listVaultFilePassageSources: (args) => withClient((client) => passages.listVaultFilePassageSources(client, args)),
    deleteVaultFilePassageSources: (args) => withClient((client) => passages.deleteVaultFilePassageSources(client, args)),
    replacePassageSources: (args) => withClient((client) => passages.replacePassageSources(client, args)),
    listUnembeddedPassages: (args) => withClient((client) => passages.listUnembeddedPassages(client, args)),
    readMatchingTopicEmbeddings: (args) => withClient((client) => passages.readMatchingTopicEmbeddings(client, args)),
    savePassageEmbeddings: (args) => withClient((client) => passages.savePassageEmbeddings(client, args)),
    clearPassageEmbeddings: (args) => withClient((client) => passages.clearPassageEmbeddings(client, args)),
    readPassageIndexStatus: (args) => withClient((client) => passages.readPassageIndexStatus(client, args)),
    readVaultIndexSettings: (args) => withClient((client) => passages.readVaultIndexSettings(client, args)),
    writeVaultIndexSettings: (args) => withClient((client) => passages.writeVaultIndexSettings(client, args)),
    searchPassages: (args) => withClient((client) => passages.searchPassages(client, args)),
    nearDocumentPassages: (args) => withClient((client) => passages.nearDocumentPassages(client, args)),
    readFilePassages: (args) => withClient((client) => passages.readFilePassages(client, args)),
    recordDesktopDownload: (args) => withClient((client) => recordDesktopDownload(client, args)),
  };
}
