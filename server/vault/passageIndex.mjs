import { isVaultFileDocumentPath, vaultFileDocumentId, vaultFileKind, vaultFileTitle } from "@margin-chat/workspace-contracts";
import { chunkDocumentSections } from "../documents/chunking.mjs";
import { createEmbeddings } from "../documents/embeddings.mjs";
import { extractDocumentText } from "../documents/extraction.mjs";
import { getEmbeddingApiKey } from "../documents/index.mjs";
import { quantizeEmbedding, TOPIC_EMBEDDING_DIMENSIONS, TOPIC_EMBEDDING_MODEL } from "../documents/topics.mjs";
import { buildFilePassages, buildSourcePassages, LEAD_CHARACTERS, MAX_SOURCE_CHARACTERS, passageEmbeddingInput } from "./passages.mjs";
import { passageSnippet, vaultSearchTerms } from "./search.mjs";
import { rankRelatedDocuments } from "./relatedDocuments.mjs";

/**
 * Search over every saved document, note, chat, uploaded file and PDF in the
 * cloud vault, by keyword and by meaning. Passages are kept current a batch at a time (the app asks
 * while it is open, see useVaultPassageIndex), so a save never waits on it.
 * Embeddings use the topic embeddings' model and size, and a document's opening
 * passage shares its topic embedding instead of paying for the same text twice.
 */
export const PASSAGE_EMBEDDING_MODEL = TOPIC_EMBEDDING_MODEL;
const SOURCES_PER_REQUEST = 100;
const FILES_PER_REQUEST = 4;
/** PDFs from the vault read and split per request, up to this many bytes together (a larger one goes alone). */
const VAULT_FILES_PER_REQUEST = 4;
const VAULT_FILE_BATCH_BYTES = 32 * 1024 * 1024;
/** A larger PDF still syncs and opens, but reading its text would outgrow a function's memory and time. */
export const MAX_INDEXED_PDF_BYTES = 100 * 1024 * 1024;
const PASSAGES_PER_REQUEST = 256;
/** Passages each of keyword and meaning search consider before they are merged. */
const SEARCH_CANDIDATES = 50;
/** A passage found only by meaning must be at least this close to the query. */
const MIN_MEANING_SIMILARITY = 0.25;
const QUERY_CACHE_SIZE = 256;
const MAX_QUERY_CHARACTERS = 2_000;
const SNIPPET_CHARACTERS = 280;
/** Paragraphs of the open document compared for related documents, and how long each may be. */
const MAX_RELATED_TEXTS = 8;
const MAX_RELATED_TEXT_CHARACTERS = 1_500;
/** Shorter lines ("Notes", a date) say too little to match on. */
const MIN_RELATED_TEXT_CHARACTERS = 40;

/** Texts from outside the vault compared with it in one request (see nearTexts), and how long each may be. */
export const MAX_NEAR_TEXTS = 40;
const MAX_NEAR_TEXT_CHARACTERS = 300;
/** A short text at least this close to a saved passage counts as near it (the bar related documents use). */
export const NEAR_TEXT_MIN_SIMILARITY = 0.45;

export const PASSAGE_EMBEDDINGS_OFF = "Search by meaning is off in Settings. Exact-word search still works.";
const NO_OPENAI = "Search by meaning needs OpenAI. Allow OpenAI, add your own OpenAI key, or use a plan with hosted AI.";

/** Signed bytes (a stored topic embedding) back to a unit vector. */
function decodeQuantized(base64) {
  const bytes = new Int8Array(Buffer.from(base64, "base64"));
  if (bytes.length !== TOPIC_EMBEDDING_DIMENSIONS) return null;
  let length = 0;
  for (const value of bytes) length += value * value;
  length = Math.sqrt(length);
  return length ? Array.from(bytes, (value) => value / length) : null;
}

/** The text around the first query word it contains, or its opening when it matched by meaning alone. */
function snippet(text, terms) {
  const around = passageSnippet(text, terms);
  if (around) return around.snippet;
  const clean = String(text ?? "").replace(/\s+/gu, " ").trim();
  return clean.length <= SNIPPET_CHARACTERS ? clean : `${clean.slice(0, SNIPPET_CHARACTERS - 1).replace(/\s+\S*$/u, "")}…`;
}

const isAbort = (error) => error?.name === "AbortError";

export function createVaultPassageService({ database, env = process.env, vault = null, embed = createEmbeddings, extract = extractDocumentText }) {
  const available = Boolean(database?.listStalePassageSources && database?.searchPassages);
  const queryEmbeddings = new Map();
  /** The vault revision whose PDFs are all indexed, per user. */
  const vaultFilesIndexedAt = new Map();

  async function settings(userId) {
    return database?.readVaultIndexSettings ? database.readVaultIndexSettings({ userId }) : { cloudEmbeddings: true };
  }

  async function status(userId) {
    if (!available) return { available: false, cloudEmbeddings: false, passages: 0, embedded: 0 };
    const [current, counts] = await Promise.all([settings(userId), database.readPassageIndexStatus({ userId, model: PASSAGE_EMBEDDING_MODEL })]);
    return { available: true, cloudEmbeddings: current.cloudEmbeddings, ...counts };
  }

  /** Turns embeddings on or off; off also removes every stored passage embedding. */
  async function setCloudEmbeddings({ userId, enabled }) {
    if (!available) return status(userId);
    await database.writeVaultIndexSettings({ userId, cloudEmbeddings: enabled === true });
    if (enabled !== true) {
      await database.clearPassageEmbeddings({ userId });
      for (const key of queryEmbeddings.keys()) if (key.startsWith(`${userId}\n`)) queryEmbeddings.delete(key);
    }
    return status(userId);
  }

  /** A file's text split into passages by page; an unreadable file is recorded with its error and no passages. */
  async function filePassages(file, bytes) {
    try {
      const sections = await extract({ buffer: Buffer.from(bytes), filename: file.title, mimeType: file.mimeType ?? "" });
      return { passages: buildFilePassages({ title: file.title, chunks: chunkDocumentSections(sections) }), error: null };
    } catch (failure) {
      // Recorded, so the same unreadable file is not tried again until it changes.
      return { passages: [], error: String(failure?.message ?? "The file's text could not be read.").slice(0, 300) };
    }
  }

  /**
   * PDFs and HTML pages synced to the cloud vault whose passages are missing or were made from
   * an older revision, up to `limit` with their bytes; and how many there are.
   * Indexed PDFs that left the vault are forgotten. Each file's document ID is
   * the one the app gives it, so a match opens that document.
   */
  async function staleVaultFiles(userId, limit) {
    const none = { sources: [], remaining: 0 };
    if (!vault?.configured || !database.listVaultFilePassageSources) return none;
    // An unchanged vault isn't listed again; listing reads every shard of the file list.
    if (vaultFilesIndexedAt.has(userId) && vaultFilesIndexedAt.get(userId) === await vault.revision(userId)) return none;
    const { manifest } = await vault.snapshot(userId);
    const indexed = await database.listVaultFilePassageSources({ userId });
    // A PDF whose document the user hid from AI is not read; its passages are forgotten.
    const hidden = new Set(database.listAIHiddenIds ? await database.listAIHiddenIds({ userId }) : []);
    const current = new Map();
    for (const [path, entry] of Object.entries(manifest.files)) {
      const kind = vaultFileKind(path);
      if (entry.deleted || (kind !== "pdf" && kind !== "html") || !isVaultFileDocumentPath(path)) continue;
      if (hidden.has(vaultFileDocumentId(path))) continue;
      current.set(vaultFileDocumentId(path), { path, kind, revision: entry.revision, size: Number.isSafeInteger(entry.size) ? entry.size : 0 });
    }
    const gone = [...indexed.keys()].filter((id) => !current.has(id));
    if (gone.length) await database.deleteVaultFilePassageSources({ userId, ids: gone });
    const stale = [...current].filter(([id, file]) => indexed.get(id) !== file.revision);
    if (!stale.length) {
      vaultFilesIndexedAt.set(userId, manifest.revision);
      return none;
    }
    let skipped = 0;
    let batchBytes = 0;
    const batch = [];
    for (const item of stale) {
      const bytes = item[1].size > MAX_INDEXED_PDF_BYTES ? 0 : item[1].size;
      if (batch.length >= limit || (batch.length && batchBytes + bytes > VAULT_FILE_BATCH_BYTES)) break;
      batch.push(item);
      batchBytes += bytes;
    }
    const sources = (await Promise.all(batch.map(async ([id, file]) => {
      const source = { kind: "vault-file", id, itemKind: "file", title: vaultFileTitle(file.path), mimeType: file.kind === "html" ? "text/html" : "application/pdf",
        fingerprint: file.revision, updatedAt: null };
      if (file.size > MAX_INDEXED_PDF_BYTES) return { ...source, readError: `This ${file.kind === "html" ? "page" : "PDF"} is too large to search inside (over 100 MB). It still syncs and opens.` };
      try {
        return { ...source, bytes: (await vault.readFile({ userId, path: file.path, revision: file.revision })).bytes };
      } catch (failure) {
        // A revision whose bytes are gone stays unreadable; anything else is tried at the next check.
        if (failure?.statusCode === 404) return { ...source, readError: "The file couldn't be read from your vault." };
        console.error("Reading a vault PDF for the search index failed", failure);
        skipped += 1;
        return null;
      }
    }))).filter(Boolean);
    // Once this batch is saved, every PDF at this revision is indexed.
    const complete = stale.length === batch.length && !skipped;
    return { sources, remaining: stale.length - skipped, ...(complete ? { revision: manifest.revision } : {}) };
  }

  /** Rebuilds the passages of a batch of changed sources; no network calls except to read stored files. */
  async function refreshPassages(userId) {
    await database.deleteMissingPassageSources({ userId });
    const [conversations, files, vaultFiles] = await Promise.all([
      database.listStalePassageSources({ userId, limit: SOURCES_PER_REQUEST, maxCharacters: MAX_SOURCE_CHARACTERS, leadCharacters: LEAD_CHARACTERS }),
      database.listStaleFilePassageSources ? database.listStaleFilePassageSources({ userId, limit: FILES_PER_REQUEST }) : { sources: [], remaining: 0 },
      staleVaultFiles(userId, VAULT_FILES_PER_REQUEST).catch((error) => {
        // The rest of the index still updates; the PDFs are tried again next time.
        console.error("Listing vault PDFs for the search index failed", error);
        return { sources: [], remaining: 0 };
      }),
    ]);
    const prepared = conversations.sources.map((source) => ({
      ...source, passages: buildSourcePassages({ title: source.title, body: source.body, lead: source.lead, blocks: source.blocks, topicHash: source.topicHash }),
    }));
    for (const file of [...files.sources, ...vaultFiles.sources]) {
      const { bytes, readError, ...source } = file;
      prepared.push({ ...source, ...(readError ? { passages: [], error: readError } : await filePassages(file, bytes)) });
    }
    await database.replacePassageSources({ userId, sources: prepared });
    if (vaultFiles.revision !== undefined) vaultFilesIndexedAt.set(userId, vaultFiles.revision);
    return { remaining: conversations.remaining - conversations.sources.length + files.remaining - files.sources.length
      + vaultFiles.remaining - vaultFiles.sources.length };
  }

  /** Embeds a batch of passages, reusing topic embeddings of the same text. */
  async function embedPassages(userId, context) {
    const waiting = await database.listUnembeddedPassages({ userId, model: PASSAGE_EMBEDDING_MODEL, limit: PASSAGES_PER_REQUEST });
    if (!waiting.passages.length) return { remaining: 0 };
    const openings = waiting.passages.filter((passage) => passage.sourceKind === "conversation" && passage.topicHash);
    const topics = openings.length && database.readMatchingTopicEmbeddings
      ? await database.readMatchingTopicEmbeddings({ userId, model: TOPIC_EMBEDDING_MODEL, openings: openings.map((passage) => ({ id: passage.sourceId, topicHash: passage.topicHash })) })
      : new Map();
    const reused = [];
    const fresh = [];
    for (const passage of waiting.passages) {
      const shared = passage.topicHash && passage.sourceKind === "conversation" ? topics.get(passage.sourceId) : undefined;
      const vector = shared ? decodeQuantized(shared) : null;
      if (vector) reused.push({ ...passage, vector });
      else fresh.push(passage);
    }
    if (reused.length) await database.savePassageEmbeddings({ userId, model: PASSAGE_EMBEDDING_MODEL, embeddings: reused });
    let remaining = waiting.remaining - reused.length;
    if (!fresh.length) return { remaining };
    const apiKey = getEmbeddingApiKey(context, env);
    if (!apiKey) return { remaining, unavailable: NO_OPENAI };
    let vectors;
    try {
      vectors = await embed({
        apiKey,
        inputs: fresh.map(passageEmbeddingInput),
        userId,
        signal: context.signal,
        usageMeter: context.apiKeys?.openai ? null : context.usageMeter,
        dimensions: TOPIC_EMBEDDING_DIMENSIONS,
      });
    } catch (error) {
      if (isAbort(error)) throw error;
      console.error("Vault passage embedding failed", error);
      return { remaining, unavailable: error?.billingFailure || error?.status === 402
        ? String(error.message ?? "Your AI balance is empty.") : "Search by meaning couldn't index new passages just now. It will try again." };
    }
    context.signal?.throwIfAborted();
    const embedded = fresh.map((passage, index) => ({ ...passage, vector: vectors[index] }));
    await database.savePassageEmbeddings({ userId, model: PASSAGE_EMBEDDING_MODEL, embeddings: embedded });
    // The same vectors serve the map's topic grouping, so it need not embed these openings again.
    const topicEntries = embedded.filter((passage) => passage.sourceKind === "conversation" && passage.topicHash)
      .map((passage) => ({ id: passage.sourceId, contentHash: passage.topicHash, embedding: quantizeEmbedding(passage.vector) }));
    if (topicEntries.length && database.saveTopicEmbeddings) {
      await database.saveTopicEmbeddings({ userId, model: TOPIC_EMBEDDING_MODEL, embeddings: topicEntries }).catch((error) => {
        console.error("Sharing passage embeddings with topics failed", error);
      });
    }
    remaining -= fresh.length;
    return { remaining };
  }

  /**
   * One batch of indexing: passages of changed sources, then embeddings when the
   * user allows them. `more` tells the caller to ask again.
   */
  async function sync({ userId, context }) {
    if (!available) return { ...(await status(userId)), more: false };
    context.signal?.throwIfAborted();
    const passages = await refreshPassages(userId);
    const current = await settings(userId);
    let embedding = { remaining: 0 };
    if (current.cloudEmbeddings) embedding = await embedPassages(userId, context);
    const counts = await database.readPassageIndexStatus({ userId, model: PASSAGE_EMBEDDING_MODEL });
    return {
      available: true, cloudEmbeddings: current.cloudEmbeddings, ...counts,
      pendingSources: Math.max(0, passages.remaining),
      more: passages.remaining > 0 || (current.cloudEmbeddings && !embedding.unavailable && embedding.remaining > 0),
      ...(embedding.unavailable ? { unavailable: embedding.unavailable } : {}),
    };
  }

  async function embedQuery({ userId, query, context }) {
    const key = `${userId}\n${query}`;
    const cached = queryEmbeddings.get(key);
    if (cached) {
      queryEmbeddings.delete(key);
      queryEmbeddings.set(key, cached);
      return cached;
    }
    const apiKey = getEmbeddingApiKey(context, env);
    if (!apiKey) return null;
    const [vector] = await embed({
      apiKey, inputs: [query], userId, signal: context.signal,
      usageMeter: context.apiKeys?.openai ? null : context.usageMeter, dimensions: TOPIC_EMBEDDING_DIMENSIONS,
    });
    queryEmbeddings.set(key, vector);
    if (queryEmbeddings.size > QUERY_CACHE_SIZE) queryEmbeddings.delete(queryEmbeddings.keys().next().value);
    return vector;
  }

  /**
   * Passages best matching `query`, by keyword and (when allowed) by meaning.
   * `sourceIds` limits it to those documents and files; `meaning: false` skips
   * the embedding request. Never throws for a missing key or an empty balance:
   * it searches by keyword and says why in `warning`.
   */
  async function search({ userId, query, context = {}, limit = 8, sourceIds = null, meaning = true }) {
    if (!available) return { results: [], meaning: false };
    const text = String(query ?? "").trim().slice(0, MAX_QUERY_CHARACTERS);
    // Every word may match; ranking prefers passages with more of them.
    const terms = vaultSearchTerms(text).filter((term) => !["or", "and", "not"].includes(term));
    const keywords = terms.join(" or ");
    let vector = null;
    // "off" and "no-key" are the user's settings; "failed" is a passing problem.
    let warning;
    let warningKind;
    if (meaning && text.length >= 3) {
      const current = await settings(userId);
      if (!current.cloudEmbeddings) [warning, warningKind] = [PASSAGE_EMBEDDINGS_OFF, "off"];
      else {
        try {
          vector = await embedQuery({ userId, query: text, context });
          if (!vector) [warning, warningKind] = [NO_OPENAI, "no-key"];
        } catch (error) {
          if (isAbort(error)) throw error;
          console.error("Vault search embedding failed", error);
          [warning, warningKind] = ["Search by meaning is unavailable just now, so only exact words were matched.", "failed"];
        }
      }
    }
    const notice = warning ? { warning, warningKind } : {};
    if (!keywords && !vector) return { results: [], meaning: false, ...notice };
    const rows = await database.searchPassages({
      userId, keywords, embedding: vector, model: PASSAGE_EMBEDDING_MODEL, sourceIds,
      candidates: Math.max(SEARCH_CANDIDATES, limit * 2), limit: Math.max(limit * 2, limit + 10),
    });
    const results = rows
      .filter((row) => row.keywordRank !== null || (row.similarity ?? 0) >= MIN_MEANING_SIMILARITY)
      .slice(0, limit)
      .map((row) => ({
        id: row.id, sourceKind: row.sourceKind, kind: row.itemKind, title: row.title, heading: row.heading ?? null,
        text: row.content, snippet: snippet(row.content, terms), blockId: row.blockId ?? null, pageNumber: row.pageNumber ?? null,
        charStart: row.charStart, passageIndex: row.passageIndex, updatedAt: row.updatedAt, ...(row.attachedTo ? { attachedTo: row.attachedTo } : {}),
        matched: row.keywordRank !== null && row.semanticRank !== null ? "both" : row.keywordRank !== null ? "keyword" : "meaning",
        similarity: row.similarity, score: row.score,
      }));
    return { results, meaning: Boolean(vector), ...notice };
  }

  /**
   * Documents close in meaning to `documentId`, each with the pair of passages that matched best.
   * With `texts` (the document's paragraphs as the app has them now) those are compared, so a note
   * written a moment ago, or changed since it was indexed, still finds its neighbours; each new
   * paragraph costs one small embedding, and one already seen costs nothing. Without them, or with
   * no OpenAI key, its stored passages are used. `indexed: false` when there is nothing to compare.
   */
  async function related({ userId, documentId, exclude = [], limit = 12, title = "", texts = null, context = {} }) {
    if (!available || !database.nearDocumentPassages) return { results: [], indexed: false };
    const current = await settings(userId);
    if (!current.cloudEmbeddings) return { results: [], indexed: false, warning: PASSAGE_EMBEDDINGS_OFF, warningKind: "off" };
    const fresh = await embedTexts({ userId, title, texts, context });
    const pairs = await database.nearDocumentPassages({ userId, documentId, model: PASSAGE_EMBEDDING_MODEL, ...(fresh ? { texts: fresh } : {}) });
    const results = rankRelatedDocuments(pairs, { exclude: new Set([documentId, ...exclude]), limit });
    return { results, indexed: pairs.length > 0 };
  }

  /** The app's paragraphs with an embedding each, or null to use the stored passages instead. */
  async function embedTexts({ userId, title, texts, context }) {
    const wanted = (Array.isArray(texts) ? texts : [])
      .map((text) => String(text ?? "").replace(/\s+/gu, " ").trim().slice(0, MAX_RELATED_TEXT_CHARACTERS))
      .filter((text) => text.length >= MIN_RELATED_TEXT_CHARACTERS).slice(0, MAX_RELATED_TEXTS);
    if (!wanted.length) return null;
    const inputs = wanted.map((content) => passageEmbeddingInput({ title: String(title ?? "").slice(0, 300), heading: null, content }));
    const keys = inputs.map((input) => `${userId}\n${input}`);
    const missing = [...new Set(keys.filter((key) => !queryEmbeddings.has(key)))];
    if (missing.length) {
      const apiKey = getEmbeddingApiKey(context, env);
      if (!apiKey) return null;
      try {
        const vectors = await embed({
          apiKey, inputs: missing.map((key) => key.slice(userId.length + 1)), userId, signal: context.signal,
          usageMeter: context.apiKeys?.openai ? null : context.usageMeter, dimensions: TOPIC_EMBEDDING_DIMENSIONS,
        });
        missing.forEach((key, index) => { if (vectors[index]) queryEmbeddings.set(key, vectors[index]); });
        while (queryEmbeddings.size > QUERY_CACHE_SIZE) queryEmbeddings.delete(queryEmbeddings.keys().next().value);
      } catch (error) {
        if (isAbort(error)) throw error;
        console.error("Related documents: embedding the open document failed", error);
        return null;
      }
    }
    const found = wanted.map((content, index) => ({ content, vector: queryEmbeddings.get(keys[index]) })).filter((text) => text.vector);
    return found.length ? found : null;
  }

  /**
   * Which of some short texts from outside the vault (Explore's Wikipedia topics: a name and one
   * line about it) sit close in meaning to something saved. Read only: nothing is stored, and no
   * note text leaves. Each text costs one small embedding; `near` holds, for every text close
   * enough, the saved document nearest to it (of `sourceKind` only, when given). Documents hidden
   * from AI never match.
   */
  async function nearTexts({ userId, texts = [], context = {}, minSimilarity = NEAR_TEXT_MIN_SIMILARITY, sourceKind = null }) {
    if (!available || !database.nearDocumentPassages) return { near: [], indexed: false };
    const current = await settings(userId);
    if (!current.cloudEmbeddings) return { near: [], indexed: false, warning: PASSAGE_EMBEDDINGS_OFF, warningKind: "off" };
    const wanted = (Array.isArray(texts) ? texts : []).slice(0, MAX_NEAR_TEXTS).map((entry) => ({
      id: String(entry?.id ?? ""),
      title: String(entry?.title ?? "").replace(/\s+/gu, " ").trim().slice(0, 300),
      content: String(entry?.content ?? "").replace(/\s+/gu, " ").trim().slice(0, MAX_NEAR_TEXT_CHARACTERS),
    })).filter((entry) => entry.id && entry.title);
    if (!wanted.length) return { near: [], indexed: true };
    const apiKey = getEmbeddingApiKey(context, env);
    if (!apiKey) return { near: [], indexed: false };
    const vectors = await embed({
      apiKey, inputs: wanted.map((entry) => passageEmbeddingInput({ title: entry.title, heading: null, content: entry.content || entry.title })),
      userId, signal: context.signal,
      usageMeter: context.apiKeys?.openai ? null : context.usageMeter, dimensions: TOPIC_EMBEDDING_DIMENSIONS,
    });
    const embedded = wanted.map((entry, index) => ({ ...entry, vector: vectors[index] })).filter((entry) => entry.vector?.length);
    if (!embedded.length) return { near: [], indexed: false };
    // A few neighbours each, since the nearest may belong to a document hidden from AI.
    const pairs = await database.nearDocumentPassages({
      userId, documentId: "", model: PASSAGE_EMBEDDING_MODEL, perPassage: 4,
      texts: embedded.map((entry) => ({ content: entry.title, vector: entry.vector })),
    });
    const best = new Map();
    for (const pair of pairs) {
      const entry = embedded[pair.mine?.passageIndex];
      if (!entry || !pair.id || !Number.isFinite(pair.similarity) || pair.similarity < minSimilarity) continue;
      if (sourceKind && pair.sourceKind !== sourceKind) continue;
      const held = best.get(entry.id);
      if (!held || pair.similarity > held.similarity) {
        best.set(entry.id, { id: entry.id, similarity: Math.round(pair.similarity * 1000) / 1000, note: { id: pair.id, sourceKind: pair.sourceKind, kind: pair.itemKind, title: pair.title } });
      }
    }
    // In the order the texts were asked, so the answer does not depend on which pair came back first.
    return { near: embedded.flatMap((entry) => best.get(entry.id) ?? []), indexed: pairs.length > 0 };
  }

  /** An uploaded file's or a vault PDF's text as indexed, for reading it whole. */
  async function readFile({ userId, fileId }) {
    if (!available || !database.readFilePassages) return null;
    return database.readFilePassages({ userId, fileId });
  }

  return { available, status, setCloudEmbeddings, sync, search, related, nearTexts, readFile };
}
