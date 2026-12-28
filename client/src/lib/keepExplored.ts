import type { AppState } from "../types";
import { normalizePublicTopicId } from "@margin-chat/workspace-contracts";
import { addMapChildNote, createMapNote, setPersonalMapConnection } from "./graphWorkspaceEdits";
import { connectPublicTopics, findSavedPublicTopic, savePublicTopic } from "./publicTopicWorkspace";
import { saveUrlMapNode, urlMapConversationId, type UrlMapNode } from "./urlMap";
import type { ExploredItem, MapExploration } from "./mapExploration";

/**
 * The previews to keep, with the preview parents that lead to them, parents
 * first. Keeping a preview brings along the chain that connects it to the map.
 */
export function keepOrder(exploration: MapExploration, ids: Iterable<string>): ExploredItem[] {
  const ordered: ExploredItem[] = [];
  const added = new Set<string>();
  const visit = (id: string, path: Set<string>) => {
    const item = exploration.items[id];
    if (!item || added.has(id) || path.has(id)) return;
    path.add(id);
    if (item.parent?.kind === "item") visit(item.parent.id, path);
    added.add(id);
    ordered.push(item);
  };
  for (const id of ids) visit(id, new Set());
  return ordered;
}

/** The workspace document an explored item already became, if any. */
export function savedConversationFor(state: Pick<AppState, "conversations">, item: ExploredItem): string | null {
  if (item.source.kind === "topic") return findSavedPublicTopic(state.conversations, item.source.topic)?.id ?? null;
  if (item.source.kind === "page") {
    const id = urlMapConversationId({ id: item.source.nodeId } as UrlMapNode);
    return state.conversations[id] ? id : null;
  }
  return null;
}

export const answerNoteContent = (question: string, answer: string) =>
  `> AI answer to “${question.replace(/\s+/g, " ")}”. Review before relying on it.\n\n${answer}`;

/**
 * Puts explored items into the workspace as notes, each connected to the
 * document or kept preview it hangs off. Returns the new state and the note
 * each item became. Applying it twice to the same state gives the same notes.
 */
export function keepExploredItems(state: AppState, exploration: MapExploration, ids: Iterable<string>, options: {
  createdAt: string;
  /** Identities for notes made from AI answers. */
  newNote(itemId: string): { id: string; noteId: string };
  /** Items kept on their own, without connecting them to the document they came from. */
  detached?: Iterable<string>;
}): { state: AppState; kept: Record<string, string> } {
  const kept: Record<string, string> = {};
  const detached = new Set(options.detached);
  let next = state;
  for (const item of keepOrder(exploration, ids)) {
    const parentId = detached.has(item.id) ? null
      : item.parent?.kind === "document" ? (next.conversations[item.parent.id] ? item.parent.id : null)
      : item.parent?.kind === "item" ? kept[item.parent.id] ?? savedConversationForParent(next, exploration, item.parent.id) : null;
    const fromAnswer = item.parent?.kind === "item" && exploration.items[item.parent.id]?.source.kind === "answer";
    const source = item.source;
    if (source.kind === "topic" && !normalizePublicTopicId(source.topic.id)) {
      // A topic AI named that has no Wikipedia article: a plain note with what AI said it is.
      const { id, noteId } = options.newNote(item.id);
      if (next.conversations[id]) { kept[item.id] = id; continue; }
      const note = { id, noteId, createdAt: options.createdAt, title: source.topic.label.slice(0, 100), content: source.topic.description || item.detail };
      next = parentId ? addMapChildNote(next, { ...note, parentId, activate: false }) : createMapNote(next, note);
      if (next.conversations[id]) kept[item.id] = id;
    } else if (source.kind === "topic") {
      if (parentId) {
        next = connectPublicTopics(next, parentId, [{ topic: source.topic, kind: item.connection?.kind ?? "related", note: item.connection?.label }],
          { createdAt: options.createdAt, origin: fromAnswer ? "ai" : "import" }).state;
      } else {
        try { next = savePublicTopic(next, source.topic).state; } catch { continue; }
      }
      const id = findSavedPublicTopic(next.conversations, source.topic)?.id;
      if (id) kept[item.id] = id;
    } else if (source.kind === "page") {
      const graph = exploration.pages[source.url];
      const node = graph?.nodes.find((candidate) => candidate.id === source.nodeId);
      if (!graph || !node) continue;
      next = saveUrlMapNode(next, graph, node.id);
      const id = urlMapConversationId(node);
      if (!next.conversations[id]) continue;
      if (parentId) next = setPersonalMapConnection(next, parentId, id, true, options.createdAt);
      kept[item.id] = id;
    } else {
      const { id, noteId } = options.newNote(item.id);
      if (next.conversations[id]) { kept[item.id] = id; continue; }
      const note = { id, noteId, createdAt: options.createdAt, title: source.answer.question.slice(0, 100), content: answerNoteContent(source.answer.question, source.answer.answer) };
      next = parentId ? addMapChildNote(next, { ...note, parentId, activate: false }) : createMapNote(next, note);
      if (next.conversations[id]) kept[item.id] = id;
    }
  }
  return { state: next, kept };
}

function savedConversationForParent(state: AppState, exploration: MapExploration, itemId: string) {
  const parent = exploration.items[itemId];
  return parent ? savedConversationFor(state, parent) : null;
}

/** The opening text a document kept from a public topic gets, and where to read more. */
export interface TopicIntro { conversationId: string; label: string; content: string; wikipediaUrl?: string }

function topicSourceLine(label: string, wikipediaUrl?: string) {
  return wikipediaUrl ? `\n\nSource: [${label.replace(/[[\]]/g, "")} on Wikipedia](${wikipediaUrl})\n` : "\n";
}

/**
 * A short line saying what each newly kept topic is, for the documents that are still empty, so a
 * topic kept from Explore opens with context instead of a blank page.
 */
export function topicIntros(state: Pick<AppState, "conversations">, exploration: MapExploration, kept: Record<string, string>): TopicIntro[] {
  const intros: TopicIntro[] = [];
  const seen = new Set<string>();
  for (const [itemId, conversationId] of Object.entries(kept)) {
    const item = exploration.items[itemId];
    const conversation = state.conversations[conversationId];
    if (!item || item.source.kind !== "topic" || !conversation || seen.has(conversationId)) continue;
    const note = conversation.notes?.[0];
    if (!note || note.content.trim()) continue;
    seen.add(conversationId);
    const topic = item.source.topic;
    const label = topic.label || item.label;
    const about = (topic.description || item.detail || "").replace(/\s+/gu, " ").trim().replace(/\.$/u, "");
    // The title already names it; the body says what it is, as Wikipedia or AI described it.
    const line = about ? `${about.charAt(0).toLocaleUpperCase()}${about.slice(1)}.` : `${label}, kept from Explore.`;
    intros.push({ conversationId, label, content: `${line}${topicSourceLine(label, topic.wikipediaUrl)}`, ...(topic.wikipediaUrl ? { wikipediaUrl: topic.wikipediaUrl } : {}) });
  }
  return intros;
}

/** The kept topic documents with their intro, where they are still empty. */
export function fillTopicIntros(state: AppState, intros: TopicIntro[]): AppState {
  let next = state;
  for (const intro of intros) next = replaceTopicIntro(next, intro.conversationId, "", intro.content);
  return next;
}

/** Replaces a topic document's text only while it is still `expected`, so nothing the person wrote is lost. */
export function replaceTopicIntro(state: AppState, conversationId: string, expected: string, content: string): AppState {
  const conversation = state.conversations[conversationId];
  const note = conversation?.notes?.[0];
  if (!note || note.content.trim() !== expected.trim() || note.content === content) return state;
  return { ...state, conversations: { ...state.conversations, [conversationId]: { ...conversation, notes: [{ ...note, content }, ...conversation.notes!.slice(1)] } } };
}

/** Wikipedia's summary cut to its first paragraph (a few sentences), with the source line. */
export function topicSummaryIntro(extract: string, intro: Pick<TopicIntro, "label" | "wikipediaUrl">): string | null {
  const paragraph = extract.split(/\n+/u).map((part) => part.trim()).find(Boolean) ?? "";
  if (paragraph.length < 20) return null;
  let text = paragraph;
  if (text.length > 600) {
    const sentences = text.match(/[^.!?]+[.!?]+(\s|$)/gu) ?? [text];
    text = "";
    for (const sentence of sentences) { if (text && (text + sentence).length > 600) break; text += sentence; }
    text = text.trim() || paragraph.slice(0, 600).trim() + "…";
  }
  return `${text}${topicSourceLine(intro.label, intro.wikipediaUrl)}`;
}
