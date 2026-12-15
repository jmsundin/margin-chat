import type { AIRetrievalPassage, AIRetrievalRecord, AISettings, AIWebPassage, Conversation, DocumentRelation, Message } from "../types";
import type { DocumentBlock } from "./editableDocument";
import { splitDocumentMarkdown } from "./editableDocument";
import { normalizeAISettings } from "@margin-chat/workspace-contracts";
import { excerpt } from "./tree";

/**
 * "Answer from my vault": a short answer to a search, from the user's own vault
 * first. What the vault doesn't cover comes from Wikipedia, then the model's
 * general knowledge, each part labelled. The user can save it as a document
 * linked to its sources.
 */

/** How the answer must be written. The question itself goes in as the user's message, so the vault is searched by it. */
export const VAULT_ANSWER_INSTRUCTION = [
  "Answer the user's question, using the passages of their own vault that come with this request first and citing every claim from them as [Vault N].",
  "If one passage's document already answers the question on its own, say so in the first line, citing it.",
  "For what the vault doesn't cover, follow the instructions that come with the Wikipedia articles: cite those as [Wiki N], and say plainly what comes from general knowledge.",
  "Keep it short: a direct answer first, then a few lines or bullets of support. Use Markdown. Do not repeat the question as a heading.",
].join(" ");

/** One citation: "[Vault 2]", "[Wiki 1]", or several kinds and numbers as "[Vault 1, 3, Wiki 2]". */
const CITATION = /\[((?:Vault|Wiki) \d+(?:\s*,\s*(?:(?:Vault|Wiki) )?\d+)*)\]/gu;
/** A citation with the space before it, so one that can't be linked leaves no gap behind. */
const SPACED_CITATION = /[ \t]?\[((?:Vault|Wiki) \d+(?:\s*,\s*(?:(?:Vault|Wiki) )?\d+)*)\]/gu;

/** The labels one citation names: "Vault 1, 3, Wiki 2" → Vault 1, Vault 3, Wiki 2. */
export function citationLabels(inside: string): string[] {
  let kind = "Vault";
  return inside.split(",").map((part) => {
    const match = /^\s*(?:(Vault|Wiki) )?(\d+)\s*$/u.exec(part);
    if (!match) return null;
    if (match[1]) kind = match[1];
    return `${kind} ${Number(match[2])}`;
  }).filter((label): label is string => !!label);
}

/** Most passages search sends with one reply ("thorough" sends 10). */
const ANSWER_MODE = "thorough" as const;

/** Search my workspace, no agent: the server adds the vault's best passages as [Vault N]. */
export function vaultAnswerSettings(ai: AISettings | undefined): AISettings {
  const base = normalizeAISettings(ai);
  return { ...base, mode: ANSWER_MODE, contextScope: "workspace", agent: false, agentAuto: false, selectedConversationIds: [], outsideSources: true };
}

/**
 * The request for one question. Earlier questions and answers in the same Ask go first so a
 * follow-up ("and in 2024?") is read against them; their [Vault N] marks are dropped, because
 * the numbers belong to the passages sent with that earlier answer, not this one.
 */
export function vaultAnswerMessages(question: string, now = new Date().toISOString(), createId: (prefix: string) => string,
  earlier: ReadonlyArray<{ question: string; answer: string }> = []): Message[] {
  return [
    { id: createId("message"), role: "system", content: VAULT_ANSWER_INSTRUCTION, createdAt: now },
    ...earlier.slice(-4).flatMap((turn): Message[] => [
      { id: createId("message"), role: "user", content: turn.question.trim(), createdAt: now },
      { id: createId("message"), role: "assistant", content: turn.answer.replace(SPACED_CITATION, "").trim(), createdAt: now },
    ]),
    { id: createId("message"), role: "user", content: question.trim(), createdAt: now },
  ];
}

/** Marks the passages and articles `answer` cites as [Vault N] or [Wiki N] (also "[Vault 1, 3]"), as the server does once the reply is done. */
export function markCitedPassages(retrieval: AIRetrievalRecord | null | undefined, answer: string): AIRetrievalRecord | null {
  if (!retrieval) return null;
  const cited = new Set<string>();
  for (const match of answer.matchAll(CITATION)) for (const label of citationLabels(match[1])) cited.add(label);
  const mark = <T extends { label?: string }>(item: T): T => ({ ...item, ...(item.label && cited.has(item.label) ? { cited: true } : {}) });
  return { ...retrieval, passages: retrieval.passages.map(mark), ...(retrieval.web ? { web: retrieval.web.map(mark) } : {}) };
}

/** The Wikipedia articles an answer was given, cited ones first. */
export function vaultAnswerWebSources(retrieval: AIRetrievalRecord | null | undefined): AIWebPassage[] {
  const web = retrieval?.web ?? [];
  return [...web.filter((article) => article.cited), ...web.filter((article) => !article.cited)];
}

/** The passages an answer drew on, cited ones first, one per document. */
export function vaultAnswerSources(retrieval: AIRetrievalRecord | null | undefined): AIRetrievalPassage[] {
  if (!retrieval?.passages?.length) return [];
  const seen = new Set<string>();
  const ordered = [...retrieval.passages.filter((passage) => passage.cited), ...retrieval.passages.filter((passage) => !passage.cited)];
  return ordered.filter((passage) => {
    const key = passage.openId ?? passage.id;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const capitalize = (text: string) => text.charAt(0).toLocaleUpperCase() + text.slice(1);
const wikiTitle = (title: string) => title.replace(/[[\]|#^\n]/gu, " ").replace(/\s+/gu, " ").trim() || "Untitled";

/**
 * The answer as a document's Markdown: each [Vault N] becomes a [[link]] to the
 * document it came from, and a Sources list links every cited document, so the
 * Map draws the answer among them.
 */
export function vaultAnswerMarkdown(answer: string, retrieval: AIRetrievalRecord | null | undefined): string {
  const passages = retrieval?.passages ?? [];
  const byLabel = new Map(passages.flatMap((passage) => passage.label ? [[passage.label, passage] as const] : []));
  const articles = new Map((retrieval?.web ?? []).flatMap((article) => article.label ? [[article.label, article] as const] : []));
  const cited: AIRetrievalPassage[] = [];
  const citedArticles: AIWebPassage[] = [];
  const body = answer.replace(SPACED_CITATION, (_match, inside: string) => {
    const links = [...new Set(citationLabels(inside).map((label) => {
      const article = articles.get(label);
      if (article) {
        if (!citedArticles.some((item) => item.url === article.url)) citedArticles.push(article);
        return `[${markdownLinkText(article.title)}](${article.url})`;
      }
      const passage = byLabel.get(label);
      if (!passage) return null;
      if (!cited.some((item) => (item.openId ?? item.id) === (passage.openId ?? passage.id))) cited.push(passage);
      return `[[${wikiTitle(passage.title)}]]`;
    }).filter((link): link is string => !!link))];
    return links.length ? ` (${links.join(", ")})` : "";
  }).trim();
  const sources = cited.length ? cited : vaultAnswerSources(retrieval).filter((passage) => passage.cited);
  const web = citedArticles.length ? citedArticles : (retrieval?.web ?? []).filter((article) => article.cited);
  if (!sources.length && !web.length) return body;
  const list = [
    ...sources.map((passage) => `- [[${wikiTitle(passage.title)}]]${passage.heading ? ` · ${passage.heading.replace(/\n/gu, " ")}` : ""}`),
    ...web.map((article) => `- [${markdownLinkText(article.title)}](${article.url}) · Wikipedia`),
  ];
  return `${body}\n\n## Sources\n\n${list.join("\n")}`;
}

const markdownLinkText = (title: string) => title.replace(/[[\]\n]/gu, " ").replace(/\s+/gu, " ").trim() || "Wikipedia";

/**
 * A new top-level document holding the question and the answer. The answer's
 * blocks come from the assistant message, so line authorship credits them to AI.
 */
export function createVaultAnswerDocument(args: {
  question: string;
  answer: string;
  retrieval: AIRetrievalRecord | null | undefined;
  serviceId: Conversation["serviceId"];
  modelId: string;
  ai?: AISettings;
  createId: (prefix: string) => string;
  now?: string;
}): Conversation {
  const now = args.now ?? new Date().toISOString();
  const markdown = vaultAnswerMarkdown(args.answer, args.retrieval);
  const question: Message = { id: args.createId("message"), role: "user", content: args.question.trim(), createdAt: now };
  const reply: Message = { id: args.createId("message"), role: "assistant", content: markdown, createdAt: now };
  const blocks = answerBlocks(markdown, reply.id, args.createId("block"), now);
  return {
    nodeType: ANSWER_NODE_TYPE, relations: citesRelations(markCitedPassages(args.retrieval, args.answer), now),
    id: args.createId("conversation"), kind: "chat", title: capitalize(excerpt(args.question.trim().replace(/\?+$/u, ""), 80)) || "Answer",
    parentId: null, serviceId: args.serviceId, modelId: args.modelId, ...(args.ai ? { ai: structuredClone(args.ai) } : {}),
    branchAnchor: null, childIds: [], documents: [], messages: [question, reply], notes: [], createdAt: now, updatedAt: now,
    document: { schemaVersion: 1, blocks, prompts: [], generations: [] },
  };
}

/** Saved answers carry `type: answer`, so they can be told apart and refreshed. */
export const ANSWER_NODE_TYPE = "answer";

export const isVaultAnswer = (conversation: Conversation | undefined | null) => conversation?.nodeType === ANSWER_NODE_TYPE;

function answerBlocks(markdown: string, messageId: string, blockBase: string, now: string): DocumentBlock[] {
  let offset = 0;
  return splitDocumentMarkdown(markdown).map((content, index): DocumentBlock => {
    const block: DocumentBlock = { id: index ? `${blockBase}:part:${offset}` : blockBase, kind: "markdown", content, createdAt: now, updatedAt: now,
      sourceMessageId: messageId, authorship: "ai" };
    offset += content.length;
    return block;
  });
}

/**
 * A "cites" relation to each document the answer cites, dated now: the Map draws
 * them, and a source edited after that date marks the answer as worth refreshing.
 */
export function citesRelations(retrieval: AIRetrievalRecord | null | undefined, now: string): DocumentRelation[] {
  const seen = new Set<string>();
  return vaultAnswerSources(retrieval).filter((passage) => passage.cited).flatMap((passage): DocumentRelation[] => {
    const target = passage.openId ?? passage.id;
    if (seen.has(target)) return [];
    seen.add(target);
    return [{ type: "cites", targetConversationId: target, ...(passage.kind === "document" && passage.blockId ? { targetBlockId: passage.blockId } : {}),
      origin: "ai", createdAt: now }];
  });
}

const words = (text: string) => new Set(text.normalize("NFKD").replace(/\p{M}/gu, "").toLocaleLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 2));

/** How alike two questions are, by the words they share (0 to 1). */
export function questionSimilarity(left: string, right: string) {
  const a = words(left), b = words(right);
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const word of a) if (b.has(word)) shared++;
  return shared / (a.size + b.size - shared);
}

const SAME_QUESTION = 0.75;

/** A saved answer to (nearly) the same question, so the user can update it instead of saving a second copy. */
export function findSavedAnswer(conversations: Record<string, Conversation>, question: string): Conversation | null {
  let best: Conversation | null = null;
  let bestScore = SAME_QUESTION;
  for (const conversation of Object.values(conversations)) {
    if (!isVaultAnswer(conversation) || !conversation.document) continue;
    const score = questionSimilarity(conversation.title, question);
    if (score >= bestScore) { best = conversation; bestScore = score; }
  }
  return best;
}

/** The cited documents edited since the answer cited them. */
export function changedAnswerSources(conversations: Record<string, Conversation>, answer: Conversation): Conversation[] {
  if (!isVaultAnswer(answer)) return [];
  const changed = new Map<string, Conversation>();
  for (const relation of answer.relations ?? []) {
    if (relation.type !== "cites" || !relation.targetConversationId || !relation.createdAt) continue;
    const target = conversations[relation.targetConversationId];
    if (target && Date.parse(target.updatedAt) > Date.parse(relation.createdAt) + 1000) changed.set(target.id, target);
  }
  return [...changed.values()];
}

/**
 * A saved answer updated with a new one. When every line is still the AI's, the
 * new answer replaces it; when the user wrote in it, their lines stay and the new
 * answer is added under an "Updated" heading. Its "cites" relations are renewed.
 */
export function updateVaultAnswerDocument(existing: Conversation, args: {
  answer: string; retrieval: AIRetrievalRecord | null | undefined; createId: (prefix: string) => string; now?: string;
}): Conversation {
  const now = args.now ?? new Date().toISOString();
  const blocks = existing.document?.blocks ?? [];
  const untouched = blocks.every((block) => block.authorship === "ai" || !block.content.trim());
  const day = now.slice(0, 10);
  const markdown = untouched ? vaultAnswerMarkdown(args.answer, args.retrieval) : `## Updated answer, ${day}\n\n${vaultAnswerMarkdown(args.answer, args.retrieval)}`;
  const reply: Message = { id: args.createId("message"), role: "assistant", content: markdown, createdAt: now };
  const added = answerBlocks(markdown, reply.id, args.createId("block"), now);
  const cites = citesRelations(markCitedPassages(args.retrieval, args.answer), now);
  const kept = (existing.relations ?? []).filter((relation) => relation.type !== "cites"
    || (!untouched && !cites.some((cite) => cite.targetConversationId === relation.targetConversationId)));
  return {
    ...existing, nodeType: ANSWER_NODE_TYPE, relations: [...kept, ...cites], messages: [...existing.messages, reply], updatedAt: now,
    document: { schemaVersion: 1, prompts: [], generations: [], ...existing.document, blocks: untouched ? added : [...blocks, ...added] },
  };
}
