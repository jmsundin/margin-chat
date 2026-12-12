import type { AppState, Conversation, Message } from "../types";
import { normalizeDocumentDock } from "@margin-chat/workspace-contracts";
import { buildBranchGraphNodeLayout, buildRootGraphNodeLayout, normalizeGraphLayouts } from "./graphLayout";
import { assignConversationToGroup, getConversationGroupId, removeConversationsFromGroups } from "./conversationGroups";
import { buildThreadSummaries } from "./conversationSearch";
import { collectConversationTreeIds, getConversationRootId } from "./tree";
import { upsertStandaloneNoteContextMessage } from "./standaloneNotes";
import { focusDocument, placeDocumentAfterParent } from "./documentWorkspace";

/** Commands receive identities/timestamps from the caller and have no UI side effects. */
export function addRootConversation(state: AppState, conversation: Conversation): AppState {
  if (conversation.parentId !== null || state.conversations[conversation.id]) return state;
  return {
    ...state,
    activeConversationId: conversation.id,
    rootId: conversation.id,
    conversations: { ...state.conversations, [conversation.id]: conversation },
    graphLayouts: {
      ...state.graphLayouts,
      [conversation.id]: buildRootGraphNodeLayout(state.conversations, normalizeGraphLayouts(state.conversations, state.graphLayouts)),
    },
  };
}

export function addChildConversation(state: AppState, child: Conversation, options: {
  activate?: boolean;
  groupSourceId?: string;
  sourceNoteId?: string;
} = {}): AppState {
  const parent = child.parentId ? state.conversations[child.parentId] : null;
  if (!parent || state.conversations[child.id]) return state;
  const note = options.sourceNoteId
    ? parent.notes?.find((item) => item.id === options.sourceNoteId && item.kind === "standalone")
    : undefined;
  const groupId = getConversationGroupId(state.groups, options.groupSourceId ?? parent.id);
  return placeDocumentAfterParent({
    ...state,
    ...(options.activate ? {
      activeConversationId: child.id,
      railOpen: false,
      rootId: getConversationRootId(state.conversations, parent.id) ?? state.rootId,
    } : {}),
    conversations: {
      ...state.conversations,
      [parent.id]: {
        ...parent,
        childIds: [...parent.childIds, child.id],
        messages: note ? upsertStandaloneNoteContextMessage(parent.messages, note, child.createdAt) : parent.messages,
        updatedAt: child.createdAt,
      },
      [child.id]: parent.grouping === "manual" ? { ...child, grouping: "manual" } : child,
    },
    graphLayouts: {
      ...state.graphLayouts,
      [child.id]: buildBranchGraphNodeLayout({
        conversations: state.conversations,
        graphLayouts: normalizeGraphLayouts(state.conversations, state.graphLayouts),
        parentConversationId: parent.id,
      }),
    },
    groups: groupId ? assignConversationToGroup(state.groups, child.id, groupId) : state.groups,
  }, child.id);
}

export function deleteThread(state: AppState, id: string, replacement: Conversation): AppState {
  if (!state.conversations[id]) return state;
  const removed = new Set(collectConversationTreeIds(state.conversations, id));
  const conversations = Object.fromEntries(Object.entries(state.conversations).filter(([key]) => !removed.has(key)));
  for (const [key, conversation] of Object.entries(conversations)) {
    const childIds = conversation.childIds.filter((childId) => !removed.has(childId));
    const linkedConversationIds = conversation.linkedConversationIds?.filter((linkedId) => !removed.has(linkedId));
    const relations = conversation.relations?.filter((relation) => !relation.targetConversationId || !removed.has(relation.targetConversationId));
    const widthsById = Object.fromEntries(Object.entries(conversation.documentLayout?.widthsById ?? {})
      .filter(([documentId]) => !removed.has(documentId)));
    const documentLayout = conversation.documentLayout && {
      ...(conversation.documentLayout.closedIds ? { closedIds: conversation.documentLayout.closedIds.filter((documentId) => !removed.has(documentId)) } : {}),
      order: conversation.documentLayout.order.filter((documentId) => !removed.has(documentId)),
      minimizedIds: conversation.documentLayout.minimizedIds.filter((documentId) => !removed.has(documentId)),
      ...(Object.keys(widthsById).length ? { widthsById } : {}),
    };
    const layoutChanged = documentLayout && (
      documentLayout.closedIds?.length !== conversation.documentLayout!.closedIds?.length ||
      documentLayout.order.length !== conversation.documentLayout!.order.length ||
      documentLayout.minimizedIds.length !== conversation.documentLayout!.minimizedIds.length ||
      Object.keys(widthsById).length !== Object.keys(conversation.documentLayout!.widthsById ?? {}).length
    );
    if (childIds.length !== conversation.childIds.length || layoutChanged ||
      linkedConversationIds?.length !== conversation.linkedConversationIds?.length ||
      relations?.length !== conversation.relations?.length) {
      conversations[key] = { ...conversation, childIds,
        ...(linkedConversationIds ? { linkedConversationIds } : {}),
        ...(relations ? { relations } : {}),
        ...(documentLayout ? { documentLayout } : {}),
      };
    }
  }
  const graphLayouts = Object.fromEntries(Object.entries(state.graphLayouts).filter(([key]) => !removed.has(key)));
  // Decide against the latest state, including threads created since deletion was requested.
  if (!Object.keys(conversations).length) {
    conversations[replacement.id] = replacement;
    graphLayouts[replacement.id] = buildRootGraphNodeLayout(conversations, graphLayouts);
  }
  const parentId = state.conversations[id].parentId;
  const fallback = (parentId && conversations[parentId] ? parentId : null)
    ?? buildThreadSummaries(conversations)[0]?.id ?? replacement.id;
  const next = {
    ...state,
    ...(state.documentDock ? { documentDock: normalizeDocumentDock(state.documentDock, conversations) } : {}),
    conversations,
    graphLayouts,
    rootId: removed.has(state.rootId) ? getConversationRootId(conversations, fallback) ?? fallback : state.rootId,
    activeConversationId: removed.has(state.activeConversationId) ? fallback : state.activeConversationId,
    pinnedThreadIds: state.pinnedThreadIds.filter((key) => !removed.has(key)),
    groups: removeConversationsFromGroups(state.groups, removed),
  };
  return removed.has(state.activeConversationId) ? focusDocument(next, fallback) : next;
}

/**
 * Undo for deleteThread: puts the deleted document and everything under it back as they were in `before`,
 * with the links, pins and groups that pointed at them, and keeps every change made since.
 */
export function restoreDeletedThread(state: AppState, before: AppState, id: string): AppState {
  if (!before.conversations[id] || state.conversations[id]) return state;
  const restored = new Set(collectConversationTreeIds(before.conversations, id));
  const conversations = { ...state.conversations };
  for (const key of restored) conversations[key] = before.conversations[key];
  // Links and relations from documents that still exist point at the restored ones again.
  for (const [key, conversation] of Object.entries(conversations)) {
    const old = before.conversations[key];
    if (!old || restored.has(key)) continue;
    const childIds = [...conversation.childIds, ...old.childIds.filter((childId) => restored.has(childId) && !conversation.childIds.includes(childId))];
    const linked = old.linkedConversationIds?.filter((linkedId) => restored.has(linkedId) && !conversation.linkedConversationIds?.includes(linkedId)) ?? [];
    const relations = old.relations?.filter((relation) => relation.targetConversationId && restored.has(relation.targetConversationId)
      && !conversation.relations?.some((item) => item.type === relation.type && item.targetConversationId === relation.targetConversationId && item.targetBlockId === relation.targetBlockId)) ?? [];
    if (childIds.length !== conversation.childIds.length || linked.length || relations.length) {
      conversations[key] = { ...conversation, childIds,
        ...(linked.length ? { linkedConversationIds: [...conversation.linkedConversationIds ?? [], ...linked] } : {}),
        ...(relations.length ? { relations: [...conversation.relations ?? [], ...relations] } : {}) };
    }
  }
  const graphLayouts = { ...state.graphLayouts };
  for (const key of restored) if (before.graphLayouts[key]) graphLayouts[key] = before.graphLayouts[key];
  const groups = Object.fromEntries(Object.entries(state.groups).map(([groupId, group]) => {
    const back = before.groups[groupId]?.conversationIds.filter((conversationId) => restored.has(conversationId) && !group.conversationIds.includes(conversationId)) ?? [];
    return [groupId, back.length ? { ...group, conversationIds: [...group.conversationIds, ...back] } : group];
  }));
  const pinnedThreadIds = [...state.pinnedThreadIds, ...before.pinnedThreadIds.filter((key) => restored.has(key) && !state.pinnedThreadIds.includes(key))];
  const rootId = getConversationRootId(conversations, id) ?? id;
  return focusDocument({ ...state, conversations, graphLayouts, groups, pinnedThreadIds, rootId, activeConversationId: id }, id);
}

export function appendMessage(state: AppState, conversationId: string, message: Message): AppState {
  const conversation = state.conversations[conversationId];
  if (!conversation) return state;
  return { ...state, conversations: { ...state.conversations, [conversationId]: {
    ...conversation, messages: [...conversation.messages, message], updatedAt: message.createdAt,
  } } };
}

/** Detaching an attachment must not delete its original or another chat's reference. */
export function removeConversationDocument(state: AppState, conversationId: string, documentId: string, updatedAt: string): AppState {
  const conversation = state.conversations[conversationId];
  if (!conversation?.documents?.some((document) => document.id === documentId)) return state;
  return {
    ...state,
    conversations: {
      ...state.conversations,
      [conversationId]: {
        ...conversation,
        documents: conversation.documents.filter((document) => document.id !== documentId),
        updatedAt,
      },
    },
  };
}

/** Removes `text` from the end of a streamed message, and the message itself once nothing is left. */
export function retractMessageText(state: AppState, conversationId: string, messageId: string, text: string): AppState {
  const conversation = state.conversations[conversationId];
  const index = conversation?.messages.findIndex((message) => message.id === messageId) ?? -1;
  if (index < 0 || !text || !conversation.messages[index].content.endsWith(text)) return state;
  const content = conversation.messages[index].content.slice(0, -text.length);
  const messages = content ? conversation.messages.map((message, at) => at === index ? { ...message, content } : message)
    : conversation.messages.filter((_message, at) => at !== index);
  return { ...state, conversations: { ...state.conversations, [conversationId]: { ...conversation, messages } } };
}

export function appendMessageDelta(state: AppState, conversationId: string, messageId: string, delta: string, createdAt: string): AppState {
  const conversation = state.conversations[conversationId];
  if (!conversation || !delta) return state;
  const index = conversation.messages.findIndex((message) => message.id === messageId);
  if (index < 0) return appendMessage(state, conversationId, { id: messageId, role: "assistant", content: delta, createdAt });
  const messages = [...conversation.messages];
  messages[index] = { ...messages[index], content: messages[index].content + delta };
  return { ...state, conversations: { ...state.conversations, [conversationId]: { ...conversation, messages, updatedAt: createdAt } } };
}
