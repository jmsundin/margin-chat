import { normalizeRoadmap } from "@margin-chat/workspace-contracts";
import type { AppState, Conversation, DocumentRelation, GraphNodeLayout, Roadmap, RoadmapNode } from "../types";
import { getDocumentBlockAuthorship, getEditableDocument, type DocumentBlock } from "./editableDocument";
import { conversationTextLinks, createDocumentLinkResolver } from "./documentRelations";
import { transferDocumentBlock } from "./documentBlockTransfer";
import { closeDocument } from "./documentWorkspace";
import { addChildConversation, deleteThread } from "./workspaceCommands";
import { buildRoadmapGraph, getRoadmap, roadmapEdges, roadmapNodeTitle } from "./roadmap";
import { addPageStep, demoteHeadingParts, headingOf, isPageStep, isStageDocumentId, PAGE_STEP_DEPTH, pageStepNoteBlocks, pageStepTitle,
  resolvePageHeadings, stageDocumentId } from "./roadmapPage";

/**
 * Steps and documents trading places.
 *
 * `makeStepDocument`: a step kept in the roadmap's page becomes a document of its own, when the
 * user asks (Make this a document, Explain, Dive deeper). Its notes move there and its heading
 * keeps a link.
 *
 * `planRoadmapFold` / `foldRoadmapLessons`: the other way, for roadmaps made before steps lived in
 * the page. A lesson document nobody wrote in is folded back: its text goes under a heading in
 * the roadmap's page, its step points at the heading, and the document is removed.
 * `unfoldRoadmapLessons` undoes one fold. Nothing is folded unless the user runs it, and anything
 * that might be theirs stays a document: see `keepReason` for the test.
 */

const linkTitle = (title: string) => title.replace(/[[\]|]/gu, " ").replace(/\s+/gu, " ").trim() || "Untitled";
const stepLink = (title: string) => `[[${linkTitle(title)}]]`;
const sameWords = (a: string, b: string) => a.replace(/\s+/gu, " ").trim().toLocaleLowerCase() === b.replace(/\s+/gu, " ").trim().toLocaleLowerCase();

function setRoadmap(state: AppState, roadmapId: string, change: (roadmap: Roadmap) => Roadmap, updatedAt: string): AppState {
  const conversation = state.conversations[roadmapId];
  const roadmap = conversation ? normalizeRoadmap(change(getRoadmap(conversation))) : undefined;
  return conversation && roadmap ? { ...state, conversations: { ...state.conversations, [roadmapId]: { ...conversation, roadmap, updatedAt } } } : state;
}

/** Whether anything outside a block's own text points at it: a margin note, a branch or a passage link. */
function isAnchored(state: AppState, conversation: Conversation, block: DocumentBlock): boolean {
  const snapshot = `document:${block.id}`;
  if ((conversation.notes ?? []).some((note) => note.sourceBlockId === block.id || note.sourceMessageId === snapshot)) return true;
  return Object.values(state.conversations).some((other) => {
    const anchor = other.branchAnchor;
    if (anchor?.sourceConversationId === conversation.id && (anchor.sourceBlockId === block.id || anchor.sourceMessageId === snapshot)) return true;
    return (other.document?.links ?? []).some((link) => link.targetConversationId === conversation.id && link.targetBlockId === block.id
      || other.id === conversation.id && (link.sourceBlockId === block.id || link.sourceMessageId === snapshot));
  });
}

/**
 * Turn a step kept in the roadmap's page into a document of its own, under the roadmap: its
 * notes move into the new document (with whatever was attached to them), the heading stays in
 * the page with a link to it, and the step points at the document. Its progress is untouched.
 * Returns null when the step isn't one kept in the page, or its notes can't be moved just now.
 */
export function makeStepDocument(state: AppState, roadmapId: string, nodeId: string, ids: { conversation: string; block: string }, at: string): { state: AppState; documentId: string } | null {
  const parent = state.conversations[roadmapId];
  if (!parent || state.conversations[ids.conversation]) return null;
  const roadmap = getRoadmap(parent);
  const node = roadmap.nodes.find((item) => item.id === nodeId);
  if (!node || !isPageStep(node, roadmapId)) return null;
  const title = pageStepTitle(parent, roadmap, node);
  const headingId = resolvePageHeadings(parent, roadmap).steps.get(nodeId);
  const notes = pageStepNoteBlocks(parent, roadmap, nodeId).filter((block) => block.content.trim());
  // Plain lines move as they are; a line something points at (a margin note, a branch, AI's record of
  // writing it) moves the way dragging it to another document does, which keeps those attached.
  const plainIds = new Set(notes.filter((block) => !block.sourceMessageId && !block.generationId && !isAnchored(state, parent, block)).map((block) => block.id));
  const child: Conversation = {
    id: ids.conversation, kind: "chat", title, parentId: roadmapId,
    serviceId: parent.serviceId, modelId: parent.modelId, ...(parent.ai ? { ai: structuredClone(parent.ai) } : {}),
    branchAnchor: null, childIds: [], documents: [], messages: [], notes: [], createdAt: at, updatedAt: at,
    document: { schemaVersion: 1, blocks: [{ id: ids.block, kind: "markdown", content: "", createdAt: at, updatedAt: at, authorship: "user" }], prompts: [], generations: [] },
  };
  let next = closeDocument(addChildConversation(state, child, { activate: false }), child.id);
  if (!next.conversations[child.id]) return null;
  // Adding a child stamps the parent with the child's time; a later edit of the parent must not go back in time.
  if (Date.parse(parent.updatedAt) > Date.parse(at)) next = { ...next, conversations: { ...next.conversations, [roadmapId]: { ...next.conversations[roadmapId], updatedAt: parent.updatedAt } } };
  notes.forEach((block, index) => {
    if (!next.conversations[child.id]) return;
    if (plainIds.has(block.id)) {
      const source = next.conversations[roadmapId];
      const target = next.conversations[child.id];
      const targetDocument = getEditableDocument(target);
      const blocks = targetDocument.blocks.length === 1 && !targetDocument.blocks[0].content ? [block] : [...targetDocument.blocks, block];
      next = { ...next, conversations: { ...next.conversations,
        [roadmapId]: { ...source, document: { ...getEditableDocument(source), blocks: getEditableDocument(source).blocks.filter((item) => item.id !== block.id) }, updatedAt: at },
        [child.id]: { ...target, document: { ...targetDocument, blocks }, updatedAt: at } } };
      return;
    }
    const moved = transferDocumentBlock(next, roadmapId, block.id, child.id, null, at, `${ids.block}:m${index}`);
    // A line that can't move (AI is still writing it) stops the whole change, so no step is left half moved.
    if (moved === next) next = state; else next = moved;
  });
  if (next === state || !next.conversations[child.id]) return null;
  // The heading keeps a link to the document the step became.
  const page = next.conversations[roadmapId];
  const pageBlocks = getEditableDocument(page).blocks;
  const at0 = headingId ? pageBlocks.findIndex((block) => block.id === headingId) : -1;
  const link: DocumentBlock = { id: `${ids.block}:link`, kind: "markdown", content: stepLink(title), createdAt: at, updatedAt: at, authorship: "ai" };
  const withLink = at0 >= 0 && !pageBlocks.some((block) => block.id === link.id) ? [...pageBlocks.slice(0, at0 + 1), link, ...pageBlocks.slice(at0 + 1)] : pageBlocks;
  next = { ...next, conversations: { ...next.conversations, [roadmapId]: { ...page, document: { ...getEditableDocument(page), blocks: withLink }, updatedAt: at } } };
  next = setRoadmap(next, roadmapId, (current) => ({ ...current, nodes: current.nodes.map((item) => {
    if (item.id !== nodeId) return item;
    // The document carries the step's name from here on.
    const { title: _title, ...rest } = item;
    return { ...rest, target: { docId: child.id } };
  }) }), at);
  return { state: next, documentId: child.id };
}

export type FoldKeepReason =
  /** The user wrote in it, asked AI in it, or it has notes, chats or documents of its own. */
  | "written"
  /** Something else points at it: a link, a connection, another roadmap, a space or a pin. */
  | "linked"
  /** It wasn't made for this roadmap: a document of the user's that a step points at, or a roadmap of its own. */
  | "own";

export interface FoldPlan {
  roadmapId: string;
  /** Lessons that were never written in, in the roadmap's order: each folds into a heading. */
  lessons: { nodeId: string; documentId: string; title: string }[];
  /** Stage index documents that were never written in: they are removed, since the page lists the stage itself. */
  stageDocuments: string[];
  /** How many of the roadmap's steps are documents now. */
  documents: number;
  /** Why each other document stays one. */
  kept: Record<string, FoldKeepReason>;
}

const GENERATED_STAGE_LINE = /^(?:Stage \d+ of \d+ in \[\[[^\]]*\]\] · \d+ of \d+ done|- \[\[[^\]]+\]\](?: \(optional\))?(?:: .*)?)$/u;

/** Everything in the vault that names a document from outside it: who points at whom. */
function incomingReferences(state: AppState): Map<string, { sourceId: string; blockId?: string; prerequisite?: true }[]> {
  const incoming = new Map<string, { sourceId: string; blockId?: string; prerequisite?: true }[]>();
  const add = (targetId: string | null | undefined, reference: { sourceId: string; blockId?: string; prerequisite?: true }) => {
    if (!targetId || targetId === reference.sourceId || !state.conversations[targetId]) return;
    incoming.set(targetId, [...(incoming.get(targetId) ?? []), reference]);
  };
  const resolve = createDocumentLinkResolver(state.conversations);
  for (const conversation of Object.values(state.conversations)) {
    for (const id of conversation.linkedConversationIds ?? []) { add(id, { sourceId: conversation.id }); add(conversation.id, { sourceId: id }); }
    for (const relation of conversation.relations ?? []) {
      add(relation.targetConversationId, { sourceId: conversation.id,
        ...(relation.type === "depends-on" && !relation.targetBlockId && !relation.sourceBlockId ? { prerequisite: true as const } : {}) });
    }
    for (const link of conversationTextLinks(conversation)) add(resolve(link.target), { sourceId: conversation.id, ...(link.sourceBlockId ? { blockId: link.sourceBlockId } : {}) });
    for (const link of conversation.document?.links ?? []) add(link.targetConversationId, { sourceId: conversation.id });
    if (conversation.branchAnchor && conversation.branchAnchor.sourceConversationId !== conversation.parentId) add(conversation.branchAnchor.sourceConversationId, { sourceId: conversation.id });
  }
  return incoming;
}

const mentions = (value: unknown, id: string) => value !== undefined && JSON.stringify(value).includes(JSON.stringify(id));

/**
 * Why a document under a roadmap stays a document, or null when nothing in it or about it is the
 * user's. The test is the careful one: any sign that the user wrote in it, asked AI in it, opened a
 * chat or note on it, set something on it, pinned it or put it in a space keeps it. Links from other
 * documents are checked by the caller, which knows what else is being folded.
 */
function keepReason(state: AppState, roadmapId: string, conversation: Conversation, options: { stageIndex?: boolean } = {}): FoldKeepReason | null {
  if (conversation.parentId !== roadmapId) return "own";
  if (conversation.nodeType || conversation.roadmap || conversation.vaultFile || conversation.publicTopic) return "own";
  if (conversation.childIds.length || Object.values(state.conversations).some((other) => other.parentId === conversation.id)) return "written";
  if (conversation.messages.length || conversation.documents?.length) return "written";
  if (conversation.tags?.length || conversation.aiInstruction || conversation.languageLearning || conversation.hiddenFromAI || conversation.agentEdit
    || conversation.noteChat || conversation.branchAnchor) return "written";
  if (conversation.linkedConversationIds?.length) return "linked";
  if (options.stageIndex) {
    // A stage's index is untouched while it is still the note it was made as, holding only the lines the app writes there.
    const note = conversation.notes?.length === 1 && conversation.notes[0].kind === "standalone" ? conversation.notes[0] : null;
    if (conversation.document || !note) return "written";
    if (!note.content.split(/\r?\n/u).every((line) => !line.trim() || GENERATED_STAGE_LINE.test(line.trim()))) return "written";
    if (conversation.relations?.length) return "linked";
  } else {
    if (conversation.notes?.length) return "written";
    const document = getEditableDocument(conversation);
    if (document.prompts.length || document.generations.length || document.links?.length || document.marginNote) return "written";
    if (document.blocks.some((block) => block.content.trim() && getDocumentBlockAuthorship(block, conversation.messages) !== "ai")) return "written";
  }
  if (state.pinnedThreadIds.includes(conversation.id)) return "linked";
  if (Object.values(state.sessions?.items ?? {}).some((session) => session.documentIds.includes(conversation.id) || session.activeDocumentId === conversation.id
    || mentions(session.documentDock, conversation.id))) return "linked";
  if (mentions(state.documentDock, conversation.id) || mentions(state.sessions?.home, conversation.id)) return "linked";
  return null;
}

/**
 * What Fold lessons back in would do to one roadmap, without doing it: which lesson documents were
 * never written in (and so fold into headings), which stage indexes go, and why each other one stays.
 */
export function planRoadmapFold(state: AppState, roadmapId: string): FoldPlan {
  const plan: FoldPlan = { roadmapId, lessons: [], stageDocuments: [], documents: 0, kept: {} };
  const parent = state.conversations[roadmapId];
  if (!parent || parent.nodeType !== "roadmap") return plan;
  const roadmap = getRoadmap(parent);
  const graph = buildRoadmapGraph(roadmap, state.conversations, roadmapId);
  const ordered = graph.stages.flatMap((stage) => stage.rows.flatMap((row) => row.nodeIds)).map((id) => graph.nodesById.get(id)!);
  const lessons = ordered.filter((node) => !isPageStep(node, roadmapId) && !node.target.blockId && state.conversations[node.target.docId]);
  plan.documents = new Set(lessons.map((node) => node.target.docId)).size;
  const targets = new Map<string, number>();
  for (const node of roadmap.nodes) targets.set(node.target.docId, (targets.get(node.target.docId) ?? 0) + 1);
  const elsewhere = new Set<string>();
  for (const other of Object.values(state.conversations)) {
    if (other.id !== roadmapId && other.roadmap) for (const node of other.roadmap.nodes ?? []) if (node?.target?.docId) elsewhere.add(node.target.docId);
  }
  const candidates = new Map<string, RoadmapNode>();
  for (const node of lessons) {
    const id = node.target.docId;
    if (candidates.has(id) || plan.kept[id]) continue;
    const reason = (targets.get(id) ?? 0) > 1 || elsewhere.has(id) ? "linked" : keepReason(state, roadmapId, state.conversations[id]);
    if (reason) plan.kept[id] = reason; else candidates.set(id, node);
  }
  const stageDocuments = new Set<string>();
  for (const child of Object.values(state.conversations)) {
    if (child.parentId !== roadmapId || !isStageDocumentId(child.id) || !roadmap.stages.some((stage) => stageDocumentId(roadmapId, stage.id) === child.id)) continue;
    const reason = targets.has(child.id) || elsewhere.has(child.id) ? "linked" : keepReason(state, roadmapId, child, { stageIndex: true });
    if (reason) plan.kept[child.id] = reason; else stageDocuments.add(child.id);
  }
  // A lesson that a remaining document links to stays, so no link is left pointing at nothing. Dropping one
  // lesson can keep another that it links to, so this runs until nothing changes.
  const incoming = incomingReferences(state);
  const lessonDocuments = new Set(lessons.map((node) => node.target.docId));
  const promoted = promotedLinkBlocks(parent, roadmap);
  for (let changed = true; changed;) {
    changed = false;
    for (const id of [...candidates.keys(), ...stageDocuments]) {
      const held = (incoming.get(id) ?? []).some((reference) => {
        if (candidates.has(reference.sourceId) || stageDocuments.has(reference.sourceId)) return false;
        // A prerequisite between two lessons moves onto the roadmap.
        if (reference.prerequisite && lessonDocuments.has(reference.sourceId) && lessonDocuments.has(id)) return false;
        // The link a step left in the page when it became this document goes when the document folds back.
        if (reference.sourceId === roadmapId && reference.blockId && promoted.has(reference.blockId)) return false;
        return true;
      });
      if (!held) continue;
      plan.kept[id] = "linked";
      candidates.delete(id); stageDocuments.delete(id);
      changed = true;
    }
  }
  plan.lessons = lessons.filter((node) => candidates.get(node.target.docId) === node)
    .map((node) => ({ nodeId: node.id, documentId: node.target.docId, title: roadmapNodeTitle(node, state.conversations) }));
  plan.stageDocuments = [...stageDocuments];
  return plan;
}

/**
 * Headings in the page whose step became a document: a heading no step owns, followed by one line
 * that only links to a document under the roadmap with the heading's name. By the link line's block id.
 */
function promotedLinkBlocks(parent: Conversation, roadmap: Roadmap): Map<string, string> {
  const found = new Map<string, string>();
  const blocks = getEditableDocument(parent).blocks;
  const { owners } = resolvePageHeadings(parent, roadmap);
  blocks.forEach((block, index) => {
    const heading = owners.has(block.id) ? null : headingOf(block.content);
    const next = blocks[index + 1];
    if (!heading || heading.depth !== PAGE_STEP_DEPTH || !next || next.content.trim() !== stepLink(heading.text)) return;
    found.set(next.id, heading.text);
  });
  return found;
}

export interface FoldRecord {
  roadmapId: string;
  /** Each removed document as it was, with where it sat. */
  documents: { conversation: Conversation; childIndex: number; layout?: GraphNodeLayout; groupIds: string[] }[];
  /** Each folded step as it was, and the heading it points at now. */
  nodes: { before: RoadmapNode; headingId: string; addedNeeds: string[] }[];
  /** Blocks the fold put in the page, as it wrote them. */
  blocks: { id: string; content: string }[];
  /** The link line under a heading that the fold replaced with the lesson's text. */
  replaced: { headingId: string; block: DocumentBlock }[];
  /** Stage headings the fold added, and prerequisites it moved from documents onto the roadmap. */
  stageHeadings: { stageId: string; blockId: string }[];
  relations: { sourceId: string; relation: DocumentRelation; nodeId: string; prerequisiteId: string }[];
}

/**
 * Fold a roadmap's untouched lessons back into its page, as `plan` lists them (made from this same
 * state). Each lesson's text goes under a heading in its stage, its step points at the heading and
 * keeps its progress, a prerequisite saved between two lesson documents moves onto the roadmap, and
 * the lesson's document is removed, along with untouched stage indexes. Nothing else is changed.
 * Returns the new state and a record that `unfoldRoadmapLessons` puts back, or null when there is nothing to fold.
 */
export function foldRoadmapLessons(state: AppState, plan: FoldPlan, at: string, createId: (prefix: string) => string): { state: AppState; record: FoldRecord } | null {
  const { roadmapId } = plan;
  const parent = state.conversations[roadmapId];
  if (!parent || (!plan.lessons.length && !plan.stageDocuments.length)) return null;
  const before = getRoadmap(parent);
  const record: FoldRecord = { roadmapId, documents: [], nodes: [], blocks: [], replaced: [], stageHeadings: [], relations: [] };
  const folding = new Map(plan.lessons.map((lesson) => [lesson.nodeId, lesson]));
  // Prerequisites saved as depends-on between lesson documents: any that touches a folded lesson moves onto the roadmap.
  const needs = new Map<string, string[]>();
  for (const edge of roadmapEdges(before, state.conversations)) {
    if (edge.source !== "relation" || (!folding.has(edge.from) && !folding.has(edge.to))) continue;
    needs.set(edge.from, [...(needs.get(edge.from) ?? []), edge.to]);
  }
  let next = state;
  for (const lesson of plan.lessons) {
    const page = next.conversations[roadmapId];
    const roadmap = getRoadmap(page);
    const node = roadmap.nodes.find((item) => item.id === lesson.nodeId);
    const document = next.conversations[lesson.documentId];
    if (!node || !document || node.target.docId !== lesson.documentId) continue;
    const source = getEditableDocument(document).blocks.filter((block) => block.content.trim());
    // A first line that only repeats the lesson's name is the heading itself.
    const body = source.length && headingOf(source[0].content) && sameWords(headingOf(source[0].content)!.text, lesson.title) ? source.slice(1) : source;
    const contents = demoteHeadingParts(body.map((block) => block.content.replace(/\s+$/u, "")));
    const pageBlocks = getEditableDocument(page).blocks;
    const taken = new Set(pageBlocks.map((block) => block.id));
    const headingBase = createId("block");
    const text: DocumentBlock[] = body.map((block, index) => {
      let id = `${headingBase}:f${index}`;
      for (let extra = 2; taken.has(id); extra += 1) id = `${headingBase}:f${index}:${extra}`;
      taken.add(id);
      return { id, kind: "markdown", content: contents[index], createdAt: block.createdAt, updatedAt: block.updatedAt, authorship: "ai", ...(block.origin ? { origin: block.origin } : {}) };
    });
    const addedNeeds = (needs.get(node.id) ?? []).filter((id) => !node.dependsOn?.includes(id));
    const dependsOn = [...(node.dependsOn ?? []), ...addedNeeds];
    // The heading a step left behind when it became this document takes the lesson back.
    const promoted = promotedLinkBlocks(page, roadmap);
    const linkBlock = pageBlocks.find((block) => promoted.has(block.id) && sameWords(promoted.get(block.id)!, lesson.title));
    const stagesBefore = roadmap.stages;
    let folded: Conversation | null;
    let headingId: string;
    if (linkBlock) {
      const linkAt = pageBlocks.indexOf(linkBlock);
      headingId = pageBlocks[linkAt - 1].id;
      record.replaced.push({ headingId, block: linkBlock });
      const nodes = roadmap.nodes.map((item) => item.id === node.id ? { ...item, target: { docId: roadmapId, blockId: headingId }, title: lesson.title, ...(dependsOn.length ? { dependsOn } : {}) } : item);
      folded = { ...page, document: { ...getEditableDocument(page), blocks: [...pageBlocks.slice(0, linkAt), ...text, ...pageBlocks.slice(linkAt + 1)] }, roadmap: { ...roadmap, nodes }, updatedAt: at };
    } else {
      folded = addPageStep(page, roadmap, { nodeId: node.id, stageId: node.stage, title: lesson.title, blocks: text, blockId: headingBase, stageBlockId: createId("block"),
        order: node.order, authorship: "ai", dependsOn }, at);
      headingId = folded?.roadmap?.nodes.find((item) => item.id === node.id)?.target.blockId ?? "";
    }
    const checked = folded ? normalizeRoadmap(folded.roadmap) : undefined;
    if (!folded || !checked || !headingId) continue;
    const after = getEditableDocument(folded).blocks;
    const heading = after.find((block) => block.id === headingId)!;
    if (!linkBlock) record.blocks.push({ id: heading.id, content: heading.content });
    for (const block of text) record.blocks.push({ id: block.id, content: block.content });
    for (const stage of checked.stages) {
      const was = stagesBefore.find((item) => item.id === stage.id);
      const made = stage.blockId && stage.blockId !== was?.blockId ? after.find((block) => block.id === stage.blockId) : undefined;
      if (made) { record.stageHeadings.push({ stageId: stage.id, blockId: made.id }); record.blocks.push({ id: made.id, content: made.content }); }
    }
    record.nodes.push({ before: node, headingId, addedNeeds });
    next = { ...next, conversations: { ...next.conversations, [roadmapId]: { ...folded, roadmap: checked } } };
  }
  const foldedNodes = new Set(record.nodes.map((item) => item.before.id));
  const foldedDocuments = new Set(record.nodes.map((item) => item.before.target.docId));
  // A lesson that stays a document and needed a folded one: its depends-on relation becomes a need kept on the roadmap.
  for (const [from, list] of needs) {
    if (foldedNodes.has(from)) continue;
    const node = before.nodes.find((item) => item.id === from);
    const source = node ? next.conversations[node.target.docId] : undefined;
    if (!node || !source) continue;
    for (const to of list) {
      const prerequisite = before.nodes.find((item) => item.id === to);
      if (!prerequisite || !foldedNodes.has(to)) continue;
      const relation = source.relations?.find((item) => item.type === "depends-on" && item.targetConversationId === prerequisite.target.docId && !item.targetBlockId);
      if (!relation) continue;
      record.relations.push({ sourceId: source.id, relation, nodeId: from, prerequisiteId: to });
      const relations = next.conversations[source.id].relations!.filter((item) => item !== relation);
      const { relations: _relations, ...rest } = next.conversations[source.id];
      next = { ...next, conversations: { ...next.conversations, [source.id]: { ...rest, ...(relations.length ? { relations } : {}), updatedAt: at } } };
      next = setRoadmap(next, roadmapId, (roadmap) => ({ ...roadmap, nodes: roadmap.nodes.map((item) => item.id === from && !item.dependsOn?.includes(to)
        ? { ...item, dependsOn: [...(item.dependsOn ?? []), to] } : item) }), at);
    }
  }
  // The documents go last, each remembered whole so one Undo brings every one back.
  for (const id of [...foldedDocuments, ...plan.stageDocuments]) {
    const conversation = state.conversations[id];
    if (!conversation || !next.conversations[id]) continue;
    record.documents.push({ conversation, childIndex: parent.childIds.indexOf(id), ...(state.graphLayouts[id] ? { layout: state.graphLayouts[id] } : {}),
      groupIds: Object.values(state.groups).filter((group) => group.conversationIds.includes(id)).map((group) => group.id) });
    next = deleteThread(next, id, next.conversations[roadmapId]);
  }
  return record.nodes.length || record.documents.length ? { state: next, record } : null;
}

/**
 * Undo one fold on whatever the vault is now: every removed document comes back as it was, each
 * step points at its document again, prerequisites return to where they were saved, and the text
 * the fold wrote leaves the page. A folded line the user has changed since stays in the page as
 * ordinary text, so nothing typed after the fold is lost.
 */
export function unfoldRoadmapLessons(state: AppState, record: FoldRecord, at: string): AppState {
  const { roadmapId } = record;
  if (!state.conversations[roadmapId]) return state;
  const conversations = { ...state.conversations };
  const graphLayouts = { ...state.graphLayouts };
  let groups = state.groups;
  const restored = new Set<string>();
  for (const item of [...record.documents].sort((a, b) => a.childIndex - b.childIndex)) {
    const { conversation } = item;
    if (conversations[conversation.id]) continue;
    conversations[conversation.id] = conversation;
    restored.add(conversation.id);
    const parent = conversations[roadmapId];
    const childIds = parent.childIds.filter((id) => id !== conversation.id);
    childIds.splice(Math.max(0, Math.min(item.childIndex < 0 ? childIds.length : item.childIndex, childIds.length)), 0, conversation.id);
    conversations[roadmapId] = { ...parent, childIds };
    if (item.layout) graphLayouts[conversation.id] = item.layout;
    for (const groupId of item.groupIds) {
      const group = groups[groupId];
      if (group && !group.conversationIds.includes(conversation.id)) groups = { ...groups, [groupId]: { ...group, conversationIds: [...group.conversationIds, conversation.id] } };
    }
  }
  const page = conversations[roadmapId];
  const roadmap = getRoadmap(page);
  // Steps go back to their documents, where those are back and the step still points at the heading the fold made.
  const repointed = new Set<string>();
  let nodes = roadmap.nodes.map((node) => {
    const item = record.nodes.find((entry) => entry.before.id === node.id);
    if (!item || !conversations[item.before.target.docId] || node.target.docId !== roadmapId || node.target.blockId !== item.headingId) return node;
    repointed.add(item.headingId);
    const { title: _title, dependsOn, ...rest } = node;
    const needs = (dependsOn ?? []).filter((id) => !item.addedNeeds.includes(id));
    return { ...rest, target: item.before.target, ...(item.before.title ? { title: item.before.title } : {}), ...(needs.length ? { dependsOn: needs } : {}) };
  });
  for (const item of record.relations) {
    const source = conversations[item.sourceId];
    const target = item.relation.targetConversationId;
    if (!source || !target || !conversations[target]) continue;
    if (!source.relations?.some((relation) => relation.type === item.relation.type && relation.targetConversationId === target)) {
      conversations[source.id] = { ...source, relations: [...(source.relations ?? []), item.relation], updatedAt: at };
    }
    nodes = nodes.map((node) => node.id === item.nodeId && node.dependsOn?.includes(item.prerequisiteId)
      ? (({ dependsOn, ...rest }) => { const kept = dependsOn!.filter((id) => id !== item.prerequisiteId); return kept.length ? { ...rest, dependsOn: kept } : rest; })(node) : node);
  }
  // The page gives back what the fold wrote, as long as it still reads as the fold wrote it.
  const written = new Map(record.blocks.map((block) => [block.id, block.content]));
  const stageHeadingIds = new Set(record.stageHeadings.map((item) => item.blockId));
  const blocks = getEditableDocument(page).blocks;
  const owners = resolvePageHeadings(page, roadmap).owners;
  const sectionOf = new Map<string, string>();
  let section = "";
  for (const block of blocks) {
    if (owners.get(block.id)?.kind === "step") section = block.id;
    else if (owners.has(block.id)) section = "";
    sectionOf.set(block.id, section);
  }
  const leaving = new Set(blocks.filter((block) => {
    if (written.get(block.id) !== block.content || stageHeadingIds.has(block.id)) return false;
    const heading = repointed.has(block.id) ? block.id : sectionOf.get(block.id) ?? "";
    return repointed.has(heading);
  }).map((block) => block.id));
  // A heading stays while a changed line is still under it, so that line keeps its place and name.
  for (const headingId of repointed) {
    if (!leaving.has(headingId)) continue;
    if (blocks.some((block) => block.id !== headingId && sectionOf.get(block.id) === headingId && !leaving.has(block.id) && block.content.trim())) leaving.delete(headingId);
  }
  let kept = blocks.filter((block) => !leaving.has(block.id));
  for (const item of record.replaced) {
    const at0 = kept.findIndex((block) => block.id === item.headingId);
    if (at0 >= 0 && repointed.has(item.headingId) && !kept.some((block) => block.id === item.block.id)) kept = [...kept.slice(0, at0 + 1), item.block, ...kept.slice(at0 + 1)];
  }
  // A stage heading the fold added goes too, once nothing is left under it.
  let stages = roadmap.stages;
  for (const item of record.stageHeadings) {
    const index = kept.findIndex((block) => block.id === item.blockId);
    if (index < 0 || written.get(item.blockId) !== kept[index].content) continue;
    const following = kept[index + 1];
    const stillOwned = following ? owners.get(following.id) : undefined;
    const empty = !following || (stillOwned && !(stillOwned.kind === "step" && nodes.some((node) => node.id === stillOwned.id && node.stage === item.stageId && node.target.docId === roadmapId)));
    if (!empty) continue;
    kept = kept.filter((block) => block.id !== item.blockId);
    stages = stages.map((stage) => stage.id === item.stageId ? (({ blockId: _blockId, ...rest }) => rest)(stage) : stage);
  }
  if (!kept.length) kept = [{ id: `empty:${roadmapId}`, kind: "markdown", content: "", createdAt: at, updatedAt: at, authorship: "user" }];
  const checked = normalizeRoadmap({ ...roadmap, stages, nodes });
  if (!checked) return state;
  conversations[roadmapId] = { ...conversations[roadmapId], document: { ...getEditableDocument(page), blocks: kept }, roadmap: checked, updatedAt: at };
  return { ...state, conversations, graphLayouts, groups };
}
