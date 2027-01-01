/**
 * Isolated browser fixture: serves the real built client and vault API on loopback.
 * Uses temporary files and in-memory feature/auth records; never loads production
 * configuration, a live database, an embedding provider, or a cloud account.
 * Run: bun scripts/test-vault-preview.mjs [port]
 * Control: POST /api/fixture with X-Margin-Test-Fixture: 1 and a JSON body.
 * Optional synthetic suggestions: { action: "controls", jev: true }. No model calls
 * or external network are made. Optional { action: "controls", chat: true }
 * serves deterministic synthetic document replies; chat otherwise stays unavailable.
 * With { web: true } as well, a roadmap built from a link reads that page from the network.
 * { action: "library", count: 10000 } adds a large made-up vault (tests/helpers/libraryVault.mjs)
 * in themed folders with links; from then on the Map groups notes by made-up meaning vectors and
 * names its groups from that vault's own themes, topics and blocks, with no model calls.
 */
import { createServer } from "node:http";
import { mkdtemp, readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createApiHandler } from "../server/routes/api.mjs";
import { createVaultService } from "../server/vault/index.mjs";
import { createFileVaultStorage } from "../server/vault/storage.mjs";
import { createDocumentService } from "../server/documents/index.mjs";
import { readJsonBody, sendJson } from "../server/http/json.mjs";
import { validateWorkspaceAnalysis } from "../server/semantic/index.mjs";
import { readImportPage } from "../server/chat/agent/webImport.mjs";
import { createProposalTools, describeProposalStep, documentInPrompt } from "../server/chat/agent/proposalTools.mjs";
import { createLanguageLookupService } from "../server/languageTerms/lookup.mjs";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { loadMigrations, migrateDatabase } from "../server/db/migrations.mjs";
import * as languageCourseRepository from "../server/db/languageCourseRepository.mjs";
import * as publicGraphRepository from "../server/db/publicGraphRepository.mjs";
import * as publishedDocumentRepository from "../server/db/publishedDocumentRepository.mjs";
import { createPublicGraphService } from "../server/publicGraph/index.mjs";
import { buildLibraryVault, fixtureEmbedding } from "../tests/helpers/libraryVault.mjs";
import { parseGeneratedCategories, parseGeneratedDocumentCategories, parseGeneratedMapLevels } from "../server/chat/title.mjs";
import germanStories from "../packages/workspace-contracts/miniStories/de.mjs";
import { readStoryLines } from "../packages/workspace-contracts/languageCourses.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
await stat(join(dist, "index.html"));
// PREVIEW_DIR reuses a vault saved by an earlier run (for timing runs on a large seeded vault).
const directory = process.env.PREVIEW_DIR || await mkdtemp(join(tmpdir(), "margin-chat-preview-"));
const controls = { offline: false, delayMs: 0, authDelayMs: 0, signedIn: true, free: false, jev: false, chat: false, web: false, userId: "preview-user" };
let activeApiRequests = 0;
const requestCounts = { chat: 0, jevWorkspace: 0 };
let lastChatRequest = null;
let syntheticReplyCount = 0;
const projection = new Map();
const attachments = new Map();
const noKeys = { byProvider: Object.fromEntries(["openai", "anthropic", "gemini", "huggingface", "xai"].map((provider) => [provider, { configured: false, hint: null }])), hasAny: false };
function user() {
  return {
    id: controls.userId, displayName: "Vault Preview", email: `${controls.userId}@example.test`,
    emailVerified: controls.emailVerified !== false,
    role: controls.free ? "member" : "admin", apiKeys: noKeys,
    billing: {
      accessKind: controls.free ? "trial" : "admin", status: controls.free ? "inactive" : "active",
      cancelAtPeriodEnd: false, creditBalanceMicros: 0, currentPeriodEnd: null,
      hasAccess: true, hasCustomer: false, priceId: null,
      trialCallsLimit: 100, trialCallsRemaining: 100, trialCallsUsed: 0,
    },
  };
}
const key = (userId, documentId) => `${userId}/${documentId}`;
const flashcardRows = { cards: new Map(), reviews: new Map(), seq: 0 };
const languageTermRows = { terms: new Map(), seq: 0 };
const ratchetRows = new Map();

/**
 * A synthetic agent run for a roadmap request. "Build this roadmap from the page at <link>" reads
 * that page with the real reader (only with { action: "controls", web: true }, the one case this
 * fixture uses the network); "Dive deeper" uses the list in the prompt's document. The outline's
 * headings become stages and steps through the real propose_roadmap tool. No model is called.
 */
async function syntheticRoadmapRun(body) {
  const prompt = String(body.messages?.at(-1)?.content ?? "");
  const link = /Build this roadmap from the page at (\S+)/u.exec(prompt)?.[1];
  const steps = [];
  let outline = "", goal = "";
  if (link) {
    if (!controls.web) return null;
    const page = await readImportPage(link, {});
    outline = page.markdown;
    goal = page.title;
    steps.push({ label: `Read \u201c${page.title}\u201d`, detail: new URL(link).hostname, ok: true });
  } else if (prompt.includes("Dive deeper into")) {
    const document = documentInPrompt(body);
    goal = document?.title || "This topic";
    const topics = String(document?.text ?? "").split(/\n#/u)[0].split("\n").map((line) => /^\s*[-*]\s+(.+)$/u.exec(line)?.[1]?.trim()).filter(Boolean).slice(0, 12);
    const half = Math.ceil(topics.length / 2);
    outline = `## Start here\n${topics.slice(0, half).map((topic) => `### ${topic}\n- What it is\n- When to use it\n- A small example`).join("\n")}\n## Go further\n${topics.slice(half).map((topic) => `### ${topic}\n- How it works\n- Common mistakes`).join("\n")}`;
  } else if (prompt.includes("Draft a learning roadmap for:")) {
    // A goal with no link: a fixed sleep course, so drafting from the Map can be tried without a model.
    goal = /Draft a learning roadmap for: (.+)/u.exec(prompt)?.[1]?.trim() || "This goal";
    outline = "## Foundations\n### Why sleep matters\n### Circadian rhythm\n### Sleep stages\n## Habits\n### Light in the morning\n### Caffeine timing\n### A wind-down routine\n## Environment\n### Dark, cool, quiet room\n### Screens at night\n## Measure and adjust\n### Sleep diary\n### Wearables and their limits\n### When to see a doctor";
  } else return null;
  const stages = [];
  for (const line of outline.split("\n")) {
    const heading = /^(#{2,3})\s+(.+)$/u.exec(line);
    const bullet = /^\s*[-*]\s+(.+)$/u.exec(line);
    if (heading?.[1] === "##") stages.push({ title: heading[2].trim(), steps: [] });
    else if (heading && stages.length) stages.at(-1).steps.push({ title: heading[2].trim(), notes: [] });
    else if (bullet && stages.at(-1)?.steps.length) stages.at(-1).steps.at(-1).notes.push(`- ${bullet[1].trim()}`);
    // A page with one level of headings: its list items are the steps.
    else if (bullet && stages.length) stages.at(-1).flat = [...(stages.at(-1).flat ?? []), bullet[1].trim()];
  }
  let count = 0, previous = null;
  const args = { roadmap_id: "", goal, summary: link ? "Follows the page's sections and topics." : "Subtopics, from first steps to advanced.",
    stages: stages.map((stage) => ({ title: stage.title, steps: (stage.steps.length ? stage.steps : (stage.flat ?? [stage.title]).map((title) => ({ title, notes: [] }))).map((step, index) => {
      const key = `s${count += 1}`;
      const needs = index > 0 && previous ? [previous] : [];
      previous = key;
      return { key, document_id: "", title: step.title, notes: step.notes.join("\n"), why: "", needs };
    }) })).filter((stage) => stage.steps.length).slice(0, 12) };
  const tools = createProposalTools({ chatRequest: { ...body, conversation: body.conversation ?? { id: body.sourceDocumentId } }, snapshots: new Map() });
  const output = tools.run("propose_roadmap", args);
  steps.push({ ...describeProposalStep("propose_roadmap", args, output) });
  const total = args.stages.reduce((sum, stage) => sum + stage.steps.length, 0);
  return { steps, proposals: tools.list(), reply: output.ok
    ? `I laid out ${goal} as ${args.stages.length} stages and ${total} steps${link ? ", following the page's order" : ""}. None of your documents cover these topics yet, so each step gets a new document with the points to cover. Approve it below to add it.`
    : `I couldn't build the roadmap: ${output.error}` };
}

/**
 * A synthetic "Change this roadmap" run: the real revise_roadmap tool, fed the roadmap in the prompt with
 * its first step taken off, the last stage moved first, and a new stage named after the request. No model.
 */
function syntheticRoadmapRevise(body) {
  const prompt = String(body.messages?.at(-1)?.content ?? "");
  const request = /Change this roadmap: (.+)/u.exec(prompt)?.[1]?.trim();
  if (!request) return null;
  let roadmap = null;
  for (const part of prompt.split("\n\n")) if (part.startsWith("{\"title\":")) { try { roadmap = JSON.parse(part).roadmap; } catch { /* not it */ } }
  const stages = (roadmap?.stages ?? []).map((stage) => ({ title: stage.title, steps: stage.steps.map((step) => ({ step_id: step.step_id, document_id: "", title: "", notes: null, why: "", needs: step.needs })) }));
  if (stages[0]?.steps.length > 1) stages[0].steps.shift();
  if (stages.length > 1) stages.unshift(stages.pop());
  stages.push({ title: request.slice(0, 60), steps: [{ step_id: "new-1", document_id: "", title: request.slice(0, 80), notes: "- Key ideas\n- [A source](https://example.com)", why: "", needs: [] }] });
  const tools = createProposalTools({ chatRequest: { ...body, conversation: body.conversation ?? { id: body.sourceDocumentId } }, snapshots: new Map() });
  const args = { stages, summary: `Added “${request.slice(0, 60)}”, moved the last stage first, took off the first step` };
  const output = tools.run("revise_roadmap", args);
  return { steps: [describeProposalStep("revise_roadmap", args, output)], proposals: tools.list(), reply: output.ok ? "I changed the roadmap as you asked." : `I couldn't change the roadmap: ${output.error}` };
}

/**
 * Synthetic Ratchet replies: claims are the document's lines with a number or
 * "lifespan" in them; each claim with passages is judged in turn supported,
 * contradicted, unsupported, citing its first passage's longest line word for word.
 */
/**
 * The mini-story writer's steps, answered from a story that ships with the app. The first story it's
 * asked for comes back without translations, so the writer has to ask again.
 */
let storyAsks = 0;
function syntheticStoryReply(asked) {
  const story = germanStories[6];
  if (asked.includes("Plan a short original story")) return `Here is the plan:\n\n\`\`\`json\n${JSON.stringify({ title: story.a[0], titleTranslation: story.a[1], newWords: ["Fahrrad", "kaputt", "reparieren", "Werkstatt", "Kette", "Reifen", "schieben", "pünktlich"], outline: "A bike breaks on the way to work and gets fixed." })}\n\`\`\``;
  if (asked.includes("Write the story \\\"")) return storyAsks++ === 0 ? readStoryLines(story.a[2]).body : story.a[2];
  if (asked.includes("Retell this")) return story.b[2];
  if (asked.includes("questions and answers") && asked.includes("walk through this story")) return story.qa[2];
  if (asked.includes("for a learner at CEFR") && asked.includes("Rewrite this")) return "Lena hat eine Katze.\n\nDie Katze heißt Mimi. Mimi ist klein.";
  return null;
}

/** Language learning look-ups: a few Spanish words and their meanings, anything else translated in brackets. */
function syntheticLookupReply(messages) {
  let request = {};
  try { const user = messages.at(-1)?.content ?? ""; request = JSON.parse(user.slice(user.indexOf("{"))); } catch { /* A plain reply then. */ }
  const text = String(request.selected ?? "").trim();
  const words = { pesa: ["weighs", "pesar", "verb", "Here: the bag is heavier.", ["is heavy", "regrets"]], bolsa: ["bag", "", "noun", "", ["stock market", "purse"]],
    ligera: ["light", "ligero", "adjective", "Figurative here: she feels light, carefree.", ["light-hearted", "slight"]], mercado: ["market", "", "noun", "", []] };
  const known = words[text.toLowerCase()];
  const fromBase = /^(the|note|she|bag)\b/iu.test(text);
  const answer = known
    ? { from: "es", to: "en", meaning: known[0], lemma: known[1], partOfSpeech: known[2], note: known[3], others: known[4] }
    : fromBase ? { from: "en", to: "es", meaning: `[es] ${text}`, lemma: "", partOfSpeech: "phrase", note: "", others: [] }
    : { from: "es", to: "en", meaning: text.split(/\s+/u).length > 3 ? "When she gets home, the bag weighs more." : `[en] ${text}`, lemma: "", partOfSpeech: text.includes(" ") ? "phrase" : "word", note: "", others: [] };
  // The meaning first, as the real prompt asks, so a streamed reply shows it early.
  return JSON.stringify({ meaning: answer.meaning, sentenceTranslation: request.sentence ? `[${request.learnerLanguage?.code ?? "en"}] ${request.sentence}` : "", ...answer });
}

function syntheticRatchetReply(asked) {
  const prompt = (() => { try { return JSON.parse(asked).at(-1)?.content ?? ""; } catch { return ""; } })();
  const data = (() => { try { return JSON.parse(prompt.slice(prompt.lastIndexOf("\n\n") + 2)); } catch { return null; } })();
  if (!data) return null;
  if (prompt.startsWith("Find the checkable claims")) {
    const claims = String(data.lines ?? "").split("\n").map((line) => /^\[(\d+):(\d+)\] (.*)$/.exec(line)).filter(Boolean)
      .filter((match) => /\d|lifespan/i.test(match[3]) && !/^#/.test(match[3])).slice(0, 4)
      .map((match) => ({ from: `${match[1]}:${match[2]}`, to: `${match[1]}:${match[2]}`, span: match[3].replace(/^[-*]\s+/, ""), claim: match[3].replace(/^[-*]\s+/, "") }));
    return JSON.stringify({ claims });
  }
  const verdicts = [["supported", "supports"], ["contradicted", "contradicts"], ["unsupported", "related"]];
  let turn = 0;
  return JSON.stringify({ results: (data.claims ?? []).map((claim) => {
    const passage = claim.passages?.[0];
    if (!passage) return { claim: claim.id, verdict: "insufficient-evidence", evidence: [], reason: "Nothing to go on." };
    const [verdict, stance] = verdicts[turn++ % verdicts.length];
    const quote = passage.text.split("\n").sort((a, b) => b.length - a.length)[0].replace(/^[-*#>\s]+/, "");
    return { claim: claim.id, verdict, evidence: [{ passage: passage.id, quote, stance }], reason: `Synthetic: ${passage.document} says so.` };
  }) });
}
const interfaceRows = new Map();
const historyRows = new Map();
const database = {
  ready: async () => undefined,
  getHealth: () => ({ configured: true, ready: true, host: "isolated fixture" }),
  loadWorkspace: async () => null,
  listVaultAttachments: async () => [],
  getVaultProjectionRevision: async (userId) => projection.get(userId)?.revision ?? null,
  async projectVaultState(userId, state, revision, { force = false, attachments: originals = [], deletedAttachmentIds = [] } = {}) {
    const current = projection.get(userId)?.revision ?? -1;
    if (current > revision || (current === revision && !force)) return { projected: false, vaultRevision: current };
    for (const id of deletedAttachmentIds) attachments.delete(key(userId, id));
    for (const original of originals) await database.restoreVaultAttachment({ userId, ...original });
    projection.set(userId, { state, revision });
    return { projected: true, vaultRevision: revision };
  },
  async restoreVaultAttachment({ userId, attachment, bytes }) {
    const existing = attachments.get(key(userId, attachment.id));
    const record = { ...attachment, bytes: Buffer.from(bytes), status: existing?.status ?? "processing", error: existing?.error ?? null };
    attachments.set(key(userId, attachment.id), record);
    const { bytes: _, ...descriptor } = record;
    return descriptor;
  },
  getVaultAttachment: async ({ userId, documentId }) => attachments.get(key(userId, documentId)) ?? null,
  async failDocument({ userId, documentId, error }) {
    const record = attachments.get(key(userId, documentId));
    if (!record) return null;
    Object.assign(record, { status: "failed", error });
    return record;
  },
  deleteDocument: async ({ userId, documentId }) => attachments.delete(key(userId, documentId)),
  getCaptureToken: async () => null,
  // Flashcards, in memory, with the same rules as Postgres: newer cards win, reviews are added once.
  async saveFlashcardChanges({ userId, cards, reviews }) {
    for (const card of cards) {
      const stored = flashcardRows.cards.get(key(userId, card.id));
      if (!stored || stored.card.updatedAt < card.updatedAt) flashcardRows.cards.set(key(userId, card.id), { userId, card, seq: ++flashcardRows.seq });
    }
    for (const review of reviews) {
      if (!flashcardRows.reviews.has(key(userId, review.id))) flashcardRows.reviews.set(key(userId, review.id), { userId, review, seq: ++flashcardRows.seq });
    }
  },
  // Language terms, in memory: the newer copy of a term wins.
  async saveLanguageTerms({ userId, terms }) {
    for (const term of terms) {
      const id = key(userId, `${term.language}\n${term.key}`);
      const stored = languageTermRows.terms.get(id);
      if (!stored || stored.term.updatedAt < term.updatedAt) languageTermRows.terms.set(id, { userId, term, seq: ++languageTermRows.seq });
    }
  },
  async readLanguageTerms({ userId, since = 0, limit = 2000 }) {
    const rows = [...languageTermRows.terms.values()].filter((row) => row.userId === userId && row.seq > since).sort((a, b) => a.seq - b.seq).slice(0, limit);
    return { terms: rows.map((row) => row.term), cursor: rows.at(-1)?.seq ?? since, more: rows.length === limit };
  },
  async saveRatchetCheck({ userId, documentId, claims, run }) { ratchetRows.set(key(userId, documentId), { claims, run }); },
  async readRatchetCheck({ userId, documentId }) { return ratchetRows.get(key(userId, documentId)) ?? { claims: [], run: null }; },
  // Recently viewed, as the account keeps it: times only move forward, newest `keep` survive.
  async readDocumentHistory({ userId, limit }) {
    return Object.fromEntries(Object.entries(historyRows.get(userId) ?? {}).sort((a, b) => b[1] - a[1]).slice(0, limit));
  },
  async recordDocumentHistory({ userId, viewed, keep }) {
    const rows = { ...(historyRows.get(userId) ?? {}) };
    for (const [id, at] of Object.entries(viewed)) rows[id] = Math.max(rows[id] ?? 0, at);
    historyRows.set(userId, Object.fromEntries(Object.entries(rows).sort((a, b) => b[1] - a[1]).slice(0, keep)));
  },
  async readInterfaceSettings({ userId }) { return { ...(interfaceRows.get(userId) ?? {}) }; },
  async saveInterfaceSettings({ userId, changes }) {
    const next = { ...(interfaceRows.get(userId) ?? {}) };
    for (const [name, value] of Object.entries(changes)) value === null ? delete next[name] : next[name] = value;
    interfaceRows.set(userId, next);
    return { ...next };
  },
  async readFlashcardChanges({ userId, cardSince = 0, reviewSince = 0, limit = 2000 }) {
    const cards = [...flashcardRows.cards.values()].filter((row) => row.userId === userId && row.seq > cardSince).sort((a, b) => a.seq - b.seq).slice(0, limit);
    const reviews = [...flashcardRows.reviews.values()].filter((row) => row.userId === userId && row.seq > reviewSince).sort((a, b) => a.seq - b.seq).slice(0, limit);
    return {
      cards: cards.map((row) => row.card), reviews: reviews.map((row) => row.review),
      cardCursor: cards.at(-1)?.seq ?? cardSince, reviewCursor: reviews.at(-1)?.seq ?? reviewSince,
      more: cards.length === limit || reviews.length === limit,
    };
  },
};
// Language courses run on an in-process Postgres, so lessons and progress behave as they do in production.
let coursesDatabase = null;
async function coursesClient(userId) {
  coursesDatabase ??= (async () => {
    const pg = new PGlite({ extensions: { vector } });
    const client = { async query(sql, values) {
      const result = values === undefined && sql.includes(";") ? (await pg.exec(sql)).at(-1) : await pg.query(sql, values);
      return { ...result, rowCount: result.rows.length || result.affectedRows || 0 };
    } };
    await migrateDatabase(client, { migrations: await loadMigrations() });
    return client;
  })();
  const client = await coursesDatabase;
  if (userId) await client.query("insert into marginchat_users (id, email, password_hash, display_name) values ($1, $2, 'fixture', $1) on conflict do nothing", [userId, `${userId}@fixture.test`]);
  return client;
}
for (const name of Object.keys(languageCourseRepository)) {
  database[name] = async (args) => languageCourseRepository[name](await coursesClient(args?.userId), args);
}
for (const name of Object.keys(publicGraphRepository)) {
  database[name] = async (args) => publicGraphRepository[name](await coursesClient(args?.userId), args);
}
// Publish to web links, in the same in-process Postgres.
for (const name of Object.keys(publishedDocumentRepository)) {
  database[name] = async (args) => publishedDocumentRepository[name](await coursesClient(args?.userId), args);
}
// The shared public graph reads a small made-up Wikipedia instead of the network.
const fixtureWorld = {
  Longevity: ["Rapamycin", "Autophagy", "Senolytic", "Caloric restriction", "Epigenetic clock", "NAD+"],
  Rapamycin: ["MTOR", "Everolimus", "Immunosuppression", "Easter Island"],
  Autophagy: ["Lysosome", "MTOR", "Fasting"],
};
const fixtureId = (label) => `Q${[...label].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 9_000_000, 7) + 1000}`;
const fixtureTopic = (label) => ({ wikidataId: fixtureId(label), label, description: `Made-up article about ${label}` });
const allFixtureLabels = [...new Set([...Object.keys(fixtureWorld), ...Object.values(fixtureWorld).flat()])];
const fixtureSources = {
  async searchWikipedia(query) { return allFixtureLabels.filter((label) => label.toLowerCase().includes(query.toLowerCase())).slice(0, 8).map(fixtureTopic); },
  async describeTopic(id) { const label = allFixtureLabels.find((item) => fixtureId(item) === id); return label ? { ...fixtureTopic(label), hasArticle: true } : null; },
  async resolveTitles(titles) { return titles.map((title) => allFixtureLabels.includes(title) ? { asked: title, ...fixtureTopic(title) } : null); },
  async wikipediaChildren(topic) { return (fixtureWorld[topic.label] ?? []).map((label) => ({ ...fixtureTopic(label), relation: "" })); },
  async wikidataChildren(topic) { return [{ ...fixtureTopic("Fasting"), relation: "related to" }, { ...fixtureTopic("Lysosome"), relation: "has part" }].filter((item) => item.label !== topic.label); },
  async summarize(topic) { return `${topic.label} is a made-up article in the preview's small Wikipedia. It stands in for the real summary.`; },
};
const publicGraphService = createPublicGraphService({ database, sources: fixtureSources,
  executeChatReply: async ({ payload, operation }) => {
    const asked = JSON.parse(payload.messages.at(-1).content);
    if (operation === "public-graph-roadmap") {
      return { reply: JSON.stringify({ title: `Learn ${asked.goal}`.slice(0, 80), stages: [
        { title: "Foundations", lessons: [{ label: "Longevity", description: "What ageing research asks." }, { label: "Autophagy", description: "How cells recycle." }, { label: "Lysosome", description: "Where it happens.", optional: true }] },
        { title: "The drug", lessons: [{ label: "Rapamycin", description: "An mTOR inhibitor." }, { label: "MTOR", description: "The growth signal it blocks." }] },
        { title: "Open questions", lessons: [{ label: "Rapamycin dosing in healthy people", description: "How much and how often." }, { label: "Caloric restriction", description: "A comparison." }] },
      ] }) };
    }
    if (operation === "public-graph-lesson") {
      const label = asked.topic.label;
      return { reply: `${label} is a topic in the preview's made-up Wikipedia, used to show how a lesson reads.\n\n## Key ideas\n- **${label}** connects to longevity research.\n- It has mechanisms worth knowing.\n- People still debate parts of it.\n\n## Why it matters\nUnderstanding ${label} helps make sense of the next lessons in this roadmap, and of the questions researchers still ask about it.\n\n## Check yourself\n1. What is ${label}?\n2. Why does it matter for ageing?` };
    }
    const topic = asked.topic.label;
    return { reply: JSON.stringify({ topics: ["Mechanisms", "Open questions", "Human trials", "History", "Risks"].map((part) => ({ label: `${topic} ${part.toLowerCase()}`, relation: part.toLowerCase(), description: `${part} of ${topic}.` })).concat([{ label: "Autophagy", relation: "related to", description: "Cells recycle parts." }]) }) };
  } });
// PREVIEW_STORAGE_DELAY_MS models cloud storage latency per read (Vercel Blob is ~50-150 ms).
// PREVIEW_COLD=1 starts each request on a fresh vault service, like a cold serverless instance.
const storageDelayMs = Number(process.env.PREVIEW_STORAGE_DELAY_MS) || 0;
const fileStorage = createFileVaultStorage(directory);
const storageReads = { count: 0 };
const storage = storageDelayMs ? { ...fileStorage, async read(key) {
  storageReads.count += 1;
  await new Promise((done) => setTimeout(done, storageDelayMs));
  return fileStorage.read(key);
} } : fileStorage;
const newVaultService = () => createVaultService({ database, storage, env: {} });
let vaultService = newVaultService();
const documentService = createDocumentService({ database, vaultService, env: {} });
const authService = {
  getAuthContext: async () => ({ user: controls.signedIn ? user() : null, shouldClearSession: false }),
  login: async () => { controls.signedIn = true; return { user: user(), cookie: "preview-session=1; SameSite=Strict; Path=/" }; },
  logout: async () => { controls.signedIn = false; return { cookie: "preview-session=; Max-Age=0; Path=/" }; },
  buildClearedSessionCookie: () => "preview-session=; Max-Age=0; Path=/",
  updateProfile: async (_id, values) => ({ ...user(), ...values }),
};
// Deterministic test data only. This object never constructs the real semantic
// service, reads a key, or sends a request to a model provider.
const syntheticCategoryRules = [
  ["design", /\b(?:design(?:ing)?|ui|ux|layout|prototype|wireframe|typography)\b/iu],
  ["coding", /\b(?:code|coding|debug|api|typescript|javascript|react|software)\b/iu],
  ["research", /\b(?:research|evidence|study|compare|investigate|interview)\b/iu],
  ["writing", /\b(?:writing|write|draft|essay|newsletter|article|rewrite)\b/iu],
  ["planning", /\b(?:plan|planning|launch|roadmap|schedule|milestone|strategy)\b/iu],
  ["data", /\b(?:data|dataset|spreadsheet|metrics|chart|statistics|sql)\b/iu],
  ["personal", /\b(?:travel|family|recipe|workout|vacation|personal)\b/iu],
];
const fixtureIgnoredWords = new Set(["the", "and", "for", "with", "this", "that", "from", "into", "your", "how", "what", "chat", "note", "app", "project"]);
const fixtureWords = (value) => new Set(value.toLowerCase().match(/[a-z0-9]{3,}/gu)?.filter((word) => !fixtureIgnoredWords.has(word)) ?? []);
function syntheticCategory(item) {
  return syntheticCategoryRules.find(([, pattern]) => pattern.test(item.title))?.[0]
    ?? syntheticCategoryRules.find(([, pattern]) => pattern.test(item.content))?.[0]
    ?? "general";
}
const semanticService = {
  get configured() { return controls.jev; },
  async analyzeWorkspace({ payload, signal }) {
    requestCounts.jevWorkspace++;
    signal?.throwIfAborted();
    if (!controls.jev) return { available: false, categories: [], groupSuggestions: [], related: [], warning: "Synthetic Jev is disabled in this isolated fixture." };
    const { items, groups, current, categories, related } = validateWorkspaceAnalysis(payload);
    const categoryResults = categories ? items.map((item) => ({ id: item.id, categoryId: syntheticCategory(item), confidence: 0.98 })) : [];
    const groupSuggestions = items.filter((item) => item.content.trim()).flatMap((item) => {
      const words = fixtureWords(`${item.title} ${item.content}`);
      const matches = groups.map((group) => {
        const groupWords = fixtureWords(`${group.name} ${group.memberTitles.join(" ")}`);
        const score = [...groupWords].filter((word) => words.has(word)).length;
        return { group, score };
      }).filter(({ score }) => score > 0).sort((a, b) => b.score - a.score || a.group.id.localeCompare(b.group.id));
      if (!matches.length || matches[1]?.score === matches[0].score) return [];
      return [{ id: item.id, groupId: matches[0].group.id, confidence: 0.96 }];
    });
    const currentWords = fixtureWords(`${current.title} ${current.content}`);
    const relatedResults = related ? items.filter((item) => item.id !== current.id).flatMap((item) => {
      const overlap = [...fixtureWords(`${item.title} ${item.content}`)].filter((word) => currentWords.has(word)).length;
      return overlap >= 2 ? [{ id: item.id, score: Math.min(0.95, 0.6 + overlap * 0.03) }] : [];
    }).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id)).slice(0, 5) : [];
    return { available: true, model: "synthetic-jev-fixture", categories: categoryResults, groupSuggestions, related: relatedResults };
  },
};
const coldStart = process.env.PREVIEW_COLD === "1";
const currentVaultService = new Proxy({}, { get: (_, name) => vaultService[name] });
/**
 * Language lookups run the real service against made-up Wikimedia and Google answers, so no request
 * leaves the machine. `Und` and `Frühstück` test spelling, `macht` and `pesa` a form's dictionary form.
 */
const formOf = (lang, lemma, text) => `<span class="form-of-definition use-with-mention">${text} <span class="form-of-definition-link"><i class="Latn mention" lang="${lang}"><a href="/wiki/${lemma}#x" title="${lemma}">${lemma}</a></i></span></span>`;
const wiktionaryPages = {
  "Frühstück": { de: [{ partOfSpeech: "Noun", language: "German", definitions: [{ definition: '<a href="/wiki/breakfast">breakfast</a>', parsedExamples: [{ example: "Gewöhnlich essen sie ihr <b>Frühstück</b> im Bett.", translation: "They usually have their <b>breakfast</b> in bed." }] }] }] },
  und: { de: [{ partOfSpeech: "Conjunction", language: "German", definitions: [{ definition: '<a href="/wiki/and">and</a>' }] }] },
  macht: { de: [{ partOfSpeech: "Verb", language: "German", definitions: [{ definition: formOf("de", "machen", "inflection of") + ":" }] }] },
  machen: { de: [{ partOfSpeech: "Verb", language: "German", definitions: [{ definition: "to <a>make</a>, to <a>do</a>" }, { definition: "to <a>produce</a>, to <a>create</a>" }] }] },
  pesa: { es: [{ partOfSpeech: "Verb", language: "Spanish", definitions: [{ definition: formOf("es", "pesar", "third-person singular present indicative of") }] }] },
  pesar: { es: [{ partOfSpeech: "Verb", language: "Spanish", definitions: [{ definition: "to <a>weigh</a>" }, { definition: "to <a>grieve</a>, to cause <a>regret</a>" }] }] },
  bolsa: { es: [{ partOfSpeech: "Noun", language: "Spanish", definitions: [{ definition: '<a href="/wiki/bag">bag</a>', parsedExamples: [{ example: "Llevo una <b>bolsa</b> de tela.", translation: "I carry a cloth <b>bag</b>." }] }, { definition: "<a>stock exchange</a>" }, { definition: "<a>purse</a>, <a>handbag</a>" }] }] },
  mercado: { es: [{ partOfSpeech: "Noun", language: "Spanish", definitions: [{ definition: "<a>market</a>" }] }] },
};
const lookupCacheRows = new Map();
const lookupFetch = async (input, init = {}) => {
  const url = new URL(String(input));
  requestCounts.lookupOutbound = (requestCounts.lookupOutbound ?? 0) + 1;
  if (url.hostname === "translation.googleapis.com") {
    const { q, target } = JSON.parse(init.body);
    return Response.json({ data: { translations: q.map((text) => ({ translatedText: `[${target}] ${text}` })) } });
  }
  if (url.hostname === "en.wiktionary.org") {
    const page = wiktionaryPages[decodeURIComponent(url.pathname.split("/").at(-1))];
    return page ? Response.json(page) : new Response("{}", { status: 404 });
  }
  return new Response("", { status: 404 });
};
const languageLookupService = createLanguageLookupService({
  env: { GOOGLE_TRANSLATE_API_KEY: "fixture" }, fetchImpl: lookupFetch,
  database: {
    readLookupCache: async (key) => lookupCacheRows.get(JSON.stringify([key.source, key.srcLang, key.tgtLang, key.term])) ?? null,
    saveLookupCache: async ({ payload, fetchedAt, ...key }) => { lookupCacheRows.set(JSON.stringify([key.source, key.srcLang, key.tgtLang, key.term]), { payload, fetchedAt }); },
  },
});
const handler = createApiHandler({
  languageLookupService,
  publicGraphService,
  authService, database, documentService, vaultService: currentVaultService, semanticService,
  apiKeyService: { getDecryptedKeys: async () => ({}), getSummaries: async () => noKeys },
  captureService: { list: async () => ({ captures: [], nextCursor: null }) },
  billingService: {},
  chatService: { buildHealthPayload: (storage) => ({ storage, status: "ok" }) },
  // Language lessons from a link read a made-up article instead of the web.
  lessonPageReader: async (url) => ({ url, title: "El tiempo en Madrid", truncated: false,
    text: "# El tiempo en Madrid\n\nHoy hace sol en Madrid. La temperatura es de veinte grados.\n\n![mapa](https://example.com/mapa.png)\n\nMañana va a llover por la tarde." }),
  runtimeConfig: { host: "127.0.0.1", port: 0 },
});

// The large test library, once added: notes by title, for made-up map names and meaning vectors.
const library = { byTitle: new Map(), vectors: new Map() };
async function seedLibrary(userId, count) {
  const notes = buildLibraryVault(count);
  for (const note of notes) library.byTitle.set(note.title.toLowerCase(), note);
  const current = (await vaultService.snapshot(userId)).manifest;
  const fresh = notes.filter((note) => !current.files[note.path]);
  for (let at = 0; at < fresh.length; at += 500) {
    await vaultService.commit(userId, fresh.slice(at, at + 500).map((note) => ({ path: note.path, content: note.content, baseRevision: null })));
  }
  return { added: fresh.length, total: notes.length };
}
/** Meaning vectors for every document the app has sent us, from their words; as the real route returns them. */
function libraryTopics(userId) {
  const conversations = Object.values(projection.get(userId)?.state?.conversations ?? {});
  const embeddings = conversations.map((conversation) => {
    const text = `${conversation.title ?? ""}\n${(conversation.messages ?? []).map((message) => message.content ?? "").join("\n")}`.slice(0, 4000);
    let embedding = library.vectors.get(text);
    if (!embedding) {
      const values = fixtureEmbedding(text);
      const largest = values.reduce((most, value) => Math.max(most, Math.abs(value)), 0) || 1;
      embedding = Buffer.from(Int8Array.from(values, (value) => Math.round((value * 127) / largest)).buffer).toString("base64");
      library.vectors.set(text, embedding);
    }
    return { id: conversation.id, embedding };
  });
  return { model: "fixture-words", dimensions: 512, embeddings, neighbours: [], cursor: null, pending: 0, placements: [] };
}
/** Names a Map group the way a model would, from the library note its titles belong to. */
function libraryNames(kind, prompt) {
  const lines = String(prompt ?? "").split("\n");
  const noteIn = (line) => line.split(/[;:,|]|\s[-–]\s/u).map((part) => library.byTitle.get(part.trim().toLowerCase())).find(Boolean);
  const topics = new Map([...library.byTitle.values()].map((note) => [note.topic.toLowerCase(), note]));
  const reply = lines.flatMap((line) => {
    const code = /^\s*([CDTPB]\d+)\b/u.exec(line)?.[1];
    if (!code) return [];
    if (code.startsWith("T")) {
      const note = line.replace(/^[^:]*:\s*/u, "").split(/[;,]/u).map((part) => topics.get(part.trim().toLowerCase())).find(Boolean) ?? noteIn(line);
      return note ? [`${code}: ${note.theme} | Notes across ${note.theme.toLowerCase()}, from ${note.topic.toLowerCase()} onwards.`] : [];
    }
    const note = noteIn(line);
    if (!note) return [];
    if (code.startsWith("P")) return [`${code}: How ${note.topic.toLowerCase()} works, with ${note.block.toLowerCase()} and more.`];
    if (code.startsWith("B")) return [`${code}: ${note.block}`];
    return [`${code}: ${note.topic}`];
  }).join("\n");
  if (kind === "categories") return { categories: parseGeneratedCategories(reply) };
  if (kind === "document-categories") return { assignments: parseGeneratedDocumentCategories(reply) };
  return { levels: parseGeneratedMapLevels(reply) };
}

async function seed(userId) {
  const snapshot = await vaultService.snapshot(userId);
  if (snapshot.manifest.revision) return;
  await vaultService.commit(userId, [
    { path: "Notes/shared.md", content: "# Shared note\n\nThis Markdown is shared between preview devices.\n", baseRevision: null },
    { path: "Notes/second.md", content: "# Second note\n\nIndependent edits can sync without conflicts.\n", baseRevision: null },
  ]);
}
await seed(controls.userId);
const mimeTypes = { ".html": "text/html", ".js": "application/javascript", ".mjs": "application/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json", ".webmanifest": "application/manifest+json" };
const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, "http://127.0.0.1");
    if (url.pathname === "/api/fixture") {
      if (request.method === "POST") {
        if (request.headers["x-margin-test-fixture"] !== "1") return sendJson(response, 403, { error: "Fixture control header required" });
        const body = await readJsonBody(request);
        if (body.action === "remote") {
          const current = (await vaultService.snapshot(controls.userId)).manifest;
          await vaultService.commit(controls.userId, [{
            path: body.path, content: body.content, baseRevision: current.files[body.path]?.revision ?? null,
            ...(body.encoding === "base64" ? { encoding: "base64" } : {}), ...(typeof body.contentType === "string" ? { contentType: body.contentType } : {}),
          }]);
        } else if (body.action === "controls") {
          for (const field of ["offline", "signedIn", "free", "jev", "chat", "web", "emailVerified"]) if (typeof body[field] === "boolean") controls[field] = body[field];
          for (const field of ["delayMs", "authDelayMs", "chatDelayMs", "chatChunkMs"]) if (Number.isSafeInteger(body[field]) && body[field] >= 0 && body[field] <= 120000) controls[field] = body[field];
          if (typeof body.userId === "string" && /^preview-[a-z0-9_-]+$/u.test(body.userId)) controls.userId = body.userId;
          if (body.seed !== false) await seed(controls.userId);
        } else if (body.action === "library") {
          const count = Number.isSafeInteger(body.count) ? Math.max(100, Math.min(50000, body.count)) : 10000;
          return sendJson(response, 200, await seedLibrary(controls.userId, count));
        } else return sendJson(response, 400, { error: "Use action: controls, remote or library" });
      }
      const manifest = (await vaultService.snapshot(controls.userId)).manifest;
      return sendJson(response, 200, { controls, user: user(), manifest, activeApiRequests, requestCounts, lastChatRequest, projection: projection.get(controls.userId) ?? null, directory }, { "Cache-Control": "no-store" });
    }
    if (url.pathname.startsWith("/api/")) {
      activeApiRequests++;
      try {
        const delay = url.pathname === "/api/auth/session" ? controls.authDelayMs : controls.delayMs;
        if (delay) await new Promise((done) => setTimeout(done, delay));
        if (controls.offline) return sendJson(response, 503, { error: "The fixture is simulating an offline API." });
        if (url.pathname === "/api/auth/email/verification" && request.method === "POST") return sendJson(response, 200, { ok: true });
        if (url.pathname === "/api/dictation/transcribe" && request.method === "POST") {
          // Each piece of a recording comes back as a made-up Spanish line that says how large it was.
          let bytes = 0;
          for await (const chunk of request) bytes += chunk.length;
          requestCounts.dictation = (requestCounts.dictation ?? 0) + 1;
          return sendJson(response, 200, { text: `Esta es la parte número ${requestCounts.dictation}. Tiene ${Math.round(bytes / 32000)} segundos.`, model: "synthetic-transcribe" });
        }
        if (library.byTitle.size && url.pathname === "/api/vault/topics" && request.method === "POST") {
          await readJsonBody(request, 16 * 1024);
          return sendJson(response, 200, libraryTopics(controls.userId));
        }
        if (library.byTitle.size && url.pathname === "/api/chat/title" && request.method === "POST") {
          const body = await readJsonBody(request, 512 * 1024);
          if (["categories", "document-categories", "map-levels"].includes(body.kind)) return sendJson(response, 200, libraryNames(body.kind, body.prompt));
          // A cluster is named after the topic most of its known titles belong to.
          const counts = new Map();
          for (const line of String(body.prompt ?? "").split("\n")) for (const part of line.split(/[;:,|]|\s[-–]\s/u)) {
            const note = library.byTitle.get(part.trim().toLowerCase());
            if (note) counts.set(note.topic, (counts.get(note.topic) ?? 0) + 1);
          }
          return sendJson(response, 200, { title: [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "Mixed notes" });
        }
        if (url.pathname.startsWith("/api/chat")) {
          requestCounts.chat++;
          if (controls.chat && request.method === "POST") {
            if (!controls.signedIn) return sendJson(response, 401, { error: "Sign in to continue." });
            if (request.headers["x-margin-vault-user"] && request.headers["x-margin-vault-user"] !== controls.userId) return sendJson(response, 409, { error: "The fixture account changed." });
            const body = await readJsonBody(request, 512 * 1024);
            if (url.pathname.endsWith("/title")) return sendJson(response, 200, { title: "A thoughtful reading document" });
            lastChatRequest = { userId: controls.userId, body };
            syntheticReplyCount++;
            const metadata = { model: "synthetic-document-fixture", requestedModelId: body.modelId,
              requestedServiceId: body.serviceId, resolvedServiceId: body.serviceId, credentialSource: "personal" };
            // A diagram edit gets a changed diagram, wrapped in the kind of words the app must drop.
            const asked = JSON.stringify(body.messages ?? []);
            const ratchetReply = asked.includes("Find the checkable claims") || asked.includes("Check each claim against the passages") ? syntheticRatchetReply(JSON.stringify(body.messages ?? [])) : null;
            const lookupReply = asked.includes("concise bilingual dictionary") ? syntheticLookupReply(body.messages ?? []) : null;
            const lessonReply = asked.includes("Answer with the title on the first line")
              ? "Una mañana en el mercado\n\nAna se levanta temprano. Hoy va al mercado con su madre.\n\nEn el mercado hay mucha gente. Ana compra pan, fruta y queso. Su madre habla con la vendedora.\n\nDespués vuelven a casa y preparan la comida."
              : null;
            const storyReply = syntheticStoryReply(asked);
            const boardReply = asked.includes("2 or 3 short questions that would move") ? "For what project?\nWhat would you drop for it?\nWhen would you know it worked?"
              : asked.includes("Suggest 3 different next steps") ? "1. Write down one bad night\n2. Set a 9 pm phone alarm\n3. Skip coffee after lunch today"
              : asked.includes("Teach them what it is about") ? "Your body runs on a daily clock.\nLight in the morning sets it.\nCaffeine hides sleep pressure for hours.\nCheck: Why does late coffee hurt sleep?\nAnswer: It blocks the signal that builds up while you are awake."
              : asked.includes("single strongest case against") ? "One bad week is normal. Changing several habits at once could hide which one mattered."
              : asked.includes("Break that box into") ? "- Blue light delays melatonin\n- Scrolling keeps the mind busy\n- Phone within reach"
              : asked.includes("Say why that box is there") ? "Short sleep keeps stress hormones high into the evening, which makes the next night lighter."
              : asked.includes("one smallest next step") ? "Charge the phone in the kitchen tonight"
              : asked.includes("answered its question") ? "Partly right. You named caffeine, but not that it blocks the sleep signal."
              : asked.includes("finds it too much") ? "```mermaid\nflowchart TD\n  N[Short sleep] --> R[Worse days]\n```" : null;
            const reply = boardReply ? boardReply : storyReply ? storyReply : lessonReply ? lessonReply : lookupReply ? lookupReply : ratchetReply ? ratchetReply : asked.includes("The user wrote a note on a whiteboard")
              ? "```mermaid\nflowchart TD\n  N[Sleep under 6 hours] --> C[Higher cortisol]\n  N --> I[Worse insulin response]\n  C --> R[More belly fat]\n  I --> R\n  R --> Q{Fix sleep first?}\n```"
              : asked.includes("selected passage is a Mermaid diagram") || asked.includes("Help edit a Mermaid diagram")
              ? "Here is the updated diagram:\n\n```mermaid\nflowchart TD\n  A[Pack] --> S[Pack snacks]\n  S --> B{Rain?}\n  B -->|yes| C[Museum]\n  B -->|no| D[Beach]\n```\n\nI added a snack step."
              : asked.includes("Ask me one short question that tests this passage")
                ? "What human evidence shows a weekly dose avoids the immune effects, rather than mouse data?"
              : asked.includes("Summarize this document as a page I can keep")
                ? "This page argues that rapamycin \"extends lifespan in mice\" by blocking mTOR, and asks whether a weekly dose is safe for people.\n\n- **Mice live longer** on rapamycin, even when started late.\n- **mTOR is the lever:** blocking it slows cell growth and turns up autophagy.\n- **Dose is the risk:** the mouse benefit came at levels that suppress the immune system.\n\n**Open questions:** no human trial yet shows a weekly dose avoids the immune effects."
              : asked.includes("Answer the user's question about this note")
                ? "The note's main claim is that rapamycin \"extends lifespan in mice\" by blocking mTOR. The weak link is the step to people: \"a weekly dose should be safe\" rests on the mouse data alone.\n\n### Try next\n\n- What human trials have tested weekly dosing?\n- Which immune side effects matter most at that dose?\n- Add a line on what result would change your mind."
              : asked.includes("Write up to") && asked.includes("flashcards")
                ? "1. What does rapamycin block? :: mTOR\n\n2. Autophagy ::: The cell's recycling of its own parts\n\n3. Rapamycin {{c1::extends lifespan}} in {{c2::mice}}.\n\nThese cards cover the main claim."
              : asked.includes("so I can learn it. It is a step in my roadmap")
                ? "## What it is\n\nThis topic covers the rules a client and a server follow when they talk over the web: the client sends a request, the server sends back a response.\n\n## Why it matters here\n\nEvery route you write answers one kind of request, so knowing the parts of a request tells you what your code receives.\n\n## Key ideas\n\n- A request has a method, a path, headers and sometimes a body.\n- A response has a status code, headers and a body.\n- Status codes come in families: 2xx worked, 4xx the caller made a mistake, 5xx the server failed.\n\n## A small example\n\nA browser sends GET /items/3. The server finds item 3 and answers 200 with the item as JSON. If there is no item 3, it answers 404.\n\n## Check yourself\n\n1. Which part of a request says what to do with the resource?\n2. What does a 404 tell the caller?"
              : asked.includes("builds up in 3 to 5 stages")
                ? "```mermaid\nflowchart LR\n%% stage: The drug\n  R[Rapamycin] --> M[mTOR blocked]\n%% stage: What it changes\n  M --> G[Less cell growth]\n  M --> A[More autophagy]\n%% stage: The claim\n  A --> L[Longer life in mice]\n%% stage: The open question\n  L -.-> H{Same in humans?}\n```"
              : asked.includes("Stream a long answer")
                ? Array.from({ length: 24 }, (_, index) => `## Part ${index + 1}\n\nParagraph ${index + 1} of a long streamed answer. It keeps going so the page has to grow while the reader scrolls, edits and reads what has already arrived.${" More words.".repeat(index % 4 * 6)}\n\n- A point to remember\n- **Another** point, with \`code\``).join("\n\n")
              : `## A clearer next step ${syntheticReplyCount}\n\nUse a short weekly reflection to connect a saved passage with an action.\n\n### Try this\n\nWrite one sentence about what changed after reading it.`;
            // A roadmap request gets a synthetic agent run: the real propose_roadmap tool, fed an outline.
            const roadmapRun = asked.includes("propose_roadmap") ? await syntheticRoadmapRun(body) : asked.includes("revise_roadmap") ? syntheticRoadmapRevise(body) : null;
            if (roadmapRun) {
              response.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" });
              response.write(`${JSON.stringify({ type: "metadata", metadata })}\n`);
              const write = (event) => response.write(`${JSON.stringify(event)}\n`);
              const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
              write({ type: "activity", activity: "thinking", label: "Reading your request" });
              for (const piece of ["**Reading the page**\n\n", "The page lists sections with topics under each. ", "I'll keep its order: sections become stages, topics become steps."]) { write({ type: "thinking", delta: piece }); await pause(250); }
              for (const step of roadmapRun.steps.slice(0, -1)) { write({ type: "step", step }); await pause(300); }
              write({ type: "activity", activity: "tool", label: "Drafting the roadmap" });
              // The roadmap arrives a step at a time, as it does while a model writes the call.
              const stages = roadmapRun.proposals[0]?.stages ?? [];
              for (let stage = 0; stage < stages.length; stage += 1) for (let step = 1; step <= stages[stage].steps.length; step += 1) {
                write({ type: "roadmap", draft: { goal: roadmapRun.proposals[0].goal, stages: [...stages.slice(0, stage), { ...stages[stage], steps: stages[stage].steps.slice(0, step) }]
                  .map((item) => ({ title: item.title, steps: item.steps.map((entry) => ({ title: entry.title })) })) } });
                await pause(controls.chatDelayMs ? 120 : 30);
              }
              write({ type: "step", step: roadmapRun.steps.at(-1) });
              response.write(`${JSON.stringify({ type: "delta", delta: roadmapRun.reply })}\n`);
              response.end(`${JSON.stringify({ type: "done", metadata: { ...metadata, execution: { schemaVersion: 1, model: metadata.model, provider: "meta-api",
                agent: { steps: roadmapRun.steps, stopReason: "answered", proposals: roadmapRun.proposals } } } })}\n`);
              return;
            }
            response.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" });
            response.write(`${JSON.stringify({ type: "metadata", metadata })}\n`);
            // A slow model, to see what the page shows while it thinks.
            if (controls.chatDelayMs) await new Promise((resolve) => setTimeout(resolve, controls.chatDelayMs));
            for (let offset = 0; offset < reply.length; offset += 48) {
              if (response.destroyed) break;
              response.write(`${JSON.stringify({ type: "delta", delta: reply.slice(offset, offset + 48) })}\n`);
              await new Promise((resolve) => setTimeout(resolve, controls.chatChunkMs ?? 35));
            }
            // Board answers carry a made-up cost, to see it shown and added up.
            const priced = boardReply || asked.includes("note on a whiteboard") ? { metadata: { ...metadata, model: body.modelId, execution: { schemaVersion: 1, model: body.modelId, provider: body.serviceId, mode: "balanced", task: "chat", reason: "", profileVersion: "1", sources: [], truncated: false, fallbacks: [], warnings: [],
              usage: { inputTokens: 600, cachedInputTokens: 0, outputTokens: 300, reasoningTokens: 0, calls: 1, inputCostMicros: 2400, outputCostMicros: 6000 } } } } : {};
            if (!response.destroyed) response.end(`${JSON.stringify({ type: "done", ...priced })}\n`);
            return;
          }
          return sendJson(response, 503, { error: "Model calls are intentionally unavailable in this isolated preview." });
        }
        if (coldStart) vaultService = newVaultService();
        const started = Date.now(), reads = storageReads.count;
        if (storageDelayMs) response.once("finish", () => console.log(`${url.pathname} ${Date.now() - started} ms, ${storageReads.count - reads} storage reads`));
        return await handler(request, response);
      } finally { activeApiRequests--; }
    }
    const pathname = decodeURIComponent(url.pathname);
    const candidate = resolve(dist, `.${pathname}`);
    if (candidate !== dist && !candidate.startsWith(`${dist}${sep}`)) return sendJson(response, 400, { error: "Invalid path" });
    let path = candidate;
    try { if (!(await stat(path)).isFile()) path = join(dist, "index.html"); }
    catch { path = join(dist, "index.html"); }
    const bytes = await readFile(path);
    response.writeHead(200, {
      "Content-Type": `${mimeTypes[extname(path)] ?? "application/octet-stream"}; charset=utf-8`,
      "Cache-Control": "no-cache", "Content-Length": bytes.length,
    });
    response.end(bytes);
  } catch (error) {
    if (!response.headersSent) sendJson(response, error.statusCode ?? 500, { error: error.message });
    else response.end();
  }
});
const port = Number(process.argv[2] ?? 0);
server.listen(port, "127.0.0.1", () => {
  console.log(JSON.stringify({ url: `http://127.0.0.1:${server.address().port}`, directory, fixture: "/api/fixture" }));
});
process.on("SIGTERM", () => server.close(() => process.exit(0)));
process.on("SIGINT", () => server.close(() => process.exit(0)));
