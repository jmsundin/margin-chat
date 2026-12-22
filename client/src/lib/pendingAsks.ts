import type { AppState, Conversation, SelectionDraft } from "../types";
import type { DocumentAIRequest } from "./documentAI";
import { removeDocumentPrompt } from "./documentVersions";

/**
 * Questions sent to the AI that haven't been answered yet, kept on this device from the moment they are sent.
 *
 * The workspace is saved a moment after it changes, and saving takes time. When the page is closed by the
 * browser in that gap (a phone out of memory, a crash) nothing else has the question, so it is written here
 * synchronously first. The next start shows any question whose answer never arrived, to ask again or copy.
 */
export interface PendingAsk {
  id: string;
  /** The page load that sent it, so a second tab doesn't report a question the first is still answering. */
  tab: string;
  sentAt: number;
  /** Where it was asked, and that document's title then, to name it if the document is gone. */
  documentId: string;
  documentTitle: string;
  /** The document or chat the answer is written into; one the question itself creates may never have been saved. */
  targetId: string;
  /** The question's own message in the target. */
  messageId: string;
  prompt: string;
  quote?: string;
  /** Asked in a document: where the answer goes. */
  request?: Pick<DocumentAIRequest, "blockId" | "from" | "to" | "quote" | "destination" | "replaceSelection" | "title" | "agent" | "visualize">;
  /** Asked about a passage outside a document's own text (a PDF page, a chat message): the passage. */
  branch?: Pick<SelectionDraft, "conversationId" | "messageId" | "quote" | "startOffset" | "endOffset" | "sourceKind" | "sourceNoteId">;
}

export const MAX_PENDING_ASKS = 20;
export const MAX_PENDING_PROMPT = 20_000;
/** Older than this, a question is forgotten rather than brought up again. */
export const PENDING_ASK_MAX_AGE_MS = 14 * 24 * 60 * 60_000;
const key = (userId: string) => `margin-chat:pending-asks:${userId}`;
const tabLock = (tab: string) => `margin-chat:tab:${tab}`;

function storage(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}

export function parsePendingAsks(raw: string | null, now = Date.now()): PendingAsk[] {
  let value: unknown = null;
  try { value = raw ? JSON.parse(raw) : null; } catch { value = null; }
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap((item): PendingAsk[] => {
    if (!item || typeof item !== "object") return [];
    const ask = item as Partial<PendingAsk>;
    if (typeof ask.id !== "string" || !ask.id || seen.has(ask.id) || typeof ask.tab !== "string" || typeof ask.sentAt !== "number"
      || typeof ask.documentId !== "string" || typeof ask.targetId !== "string" || typeof ask.messageId !== "string"
      || typeof ask.prompt !== "string" || !ask.prompt.trim() || now - ask.sentAt > PENDING_ASK_MAX_AGE_MS) return [];
    seen.add(ask.id);
    return [{ ...ask, documentTitle: typeof ask.documentTitle === "string" ? ask.documentTitle : "" } as PendingAsk];
  }).slice(-MAX_PENDING_ASKS);
}

export function readPendingAsks(userId: string, now = Date.now()): PendingAsk[] {
  return parsePendingAsks(storage()?.getItem(key(userId)) ?? null, now);
}

function write(userId: string, asks: PendingAsk[]): boolean {
  try {
    if (asks.length) storage()?.setItem(key(userId), JSON.stringify(asks.slice(-MAX_PENDING_ASKS)));
    else storage()?.removeItem(key(userId));
    return true;
  } catch {
    // Storage refused (private window, full): the question still goes to the AI.
    return false;
  }
}

/** Synchronous, so the question is on the device before anything else happens with it. */
export function recordPendingAsk(userId: string, ask: PendingAsk): boolean {
  holdTabLock(ask.tab);
  return write(userId, [...readPendingAsks(userId).filter((item) => item.id !== ask.id), { ...ask, prompt: ask.prompt.slice(0, MAX_PENDING_PROMPT) }]);
}

export function settlePendingAsks(userId: string, ids: readonly string[]): void {
  if (!ids.length) return;
  const all = readPendingAsks(userId);
  const kept = all.filter((ask) => !ids.includes(ask.id));
  if (kept.length !== all.length) write(userId, kept);
}

const heldTabs = new Set<string>();
/** A lock this page keeps for as long as it lives; the browser lets it go when the page dies, however it dies. */
function holdTabLock(tab: string) {
  if (heldTabs.has(tab)) return;
  heldTabs.add(tab);
  try { void navigator.locks?.request(tabLock(tab), () => new Promise<void>(() => undefined)).catch(() => undefined); } catch { /* no locks here */ }
}

/** Questions sent by pages that are gone. One sent by a tab that is still open is left for that tab. */
export async function pendingAsksFromClosedPages(userId: string, ownTab: string): Promise<PendingAsk[]> {
  const asks = readPendingAsks(userId).filter((ask) => ask.tab !== ownTab);
  if (!asks.length) return [];
  let open = new Set<string>();
  try { open = new Set(((await navigator.locks?.query())?.held ?? []).map((lock) => lock.name ?? "")); } catch { /* treat every other page as closed */ }
  return asks.filter((ask) => !open.has(tabLock(ask.tab)));
}

/**
 * What became of a question, going by the workspace as it was saved:
 * `answered` (an answer, an error or a stop was saved with it), `stuck` (the question was saved, its answer
 * never finished) or `missing` (the question itself never reached the saved workspace).
 */
export function pendingAskOutcome(state: AppState, ask: PendingAsk): "answered" | "stuck" | "missing" {
  const target = state.conversations[ask.targetId];
  const index = target?.messages.findIndex((message) => message.id === ask.messageId) ?? -1;
  if (!target || index < 0) return "missing";
  const prompt = target.document?.prompts.find((item) => item.sourceMessageId === ask.messageId);
  if (prompt) {
    const generations = target.document!.generations.filter((generation) => generation.promptId === prompt.id);
    return generations.some((generation) => generation.status !== "streaming") ? "answered" : "stuck";
  }
  const reply = target.messages.slice(index + 1).find((message) => message.role === "assistant");
  if (!reply) return "stuck";
  const status = reply.execution?.status;
  return status === "streaming" || (!status && !reply.content.trim()) ? "stuck" : "answered";
}

const hasText = (conversation: Conversation) => Boolean(conversation.document?.blocks.some((block) => block.content.trim()))
  || conversation.messages.some((message) => message.role === "assistant" && message.content.trim());

/**
 * Takes a question whose answer never finished back out of its document, so asking again doesn't leave two of
 * it: the prompt, its unfinished answer's record and the empty line waiting for the answer. Words the AI had
 * already written stay where they are.
 */
export function withoutStuckAsk(state: AppState, ask: PendingAsk, updatedAt = new Date().toISOString()): AppState {
  const target = state.conversations[ask.targetId];
  if (!target || pendingAskOutcome(state, ask) !== "stuck") return state;
  const prompt = target.document?.prompts.find((item) => item.sourceMessageId === ask.messageId);
  let next: Conversation = target;
  const replyIds = new Set<string>();
  if (prompt && target.document) {
    const stuck = target.document.generations.filter((generation) => generation.promptId === prompt.id);
    const stuckIds = new Set(stuck.map((generation) => generation.id));
    for (const generation of stuck) replyIds.add(generation.messageId);
    const emptied = new Set(target.document.blocks.filter((block) => block.generationId && stuckIds.has(block.generationId) && !block.content.trim()).map((block) => block.id));
    const stopped: Conversation = { ...target, document: { ...target.document,
      blocks: target.document.blocks.filter((block) => !emptied.has(block.id)),
      generations: target.document.generations.map((generation) => stuckIds.has(generation.id)
        ? { ...generation, status: "failed" as const, blockIds: generation.blockIds.filter((id) => !emptied.has(id)) } : generation) } };
    next = removeDocumentPrompt(stopped, prompt.id, updatedAt);
  } else {
    const index = target.messages.findIndex((message) => message.id === ask.messageId);
    const reply = target.messages.slice(index + 1).find((message) => message.role === "assistant");
    if (reply && !reply.content.trim()) replyIds.add(reply.id);
  }
  next = { ...next, updatedAt, messages: next.messages.filter((message) => message.id !== ask.messageId
    && !(replyIds.has(message.id) && !message.content.trim())) };
  return { ...state, conversations: { ...state.conversations, [target.id]: next } };
}

/** A document the question itself made (a side document, a margin question) that holds nothing but the unanswered question. */
export function isEmptyAskDocument(state: AppState, ask: PendingAsk): boolean {
  const target = state.conversations[ask.targetId];
  if (!target || ask.targetId === ask.documentId || pendingAskOutcome(state, ask) !== "stuck") return false;
  return !hasText(target) && !target.childIds.length && target.messages.filter((message) => message.role === "user").length <= 1;
}
