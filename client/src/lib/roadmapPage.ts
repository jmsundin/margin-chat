import { demoteRoadmapNoteHeadings, normalizeRoadmap, ROADMAP_PAGE_STAGE_DEPTH, ROADMAP_PAGE_STEP_DEPTH } from "@margin-chat/workspace-contracts";
import type { Conversation, Roadmap, RoadmapNode } from "../types";
import { getDocumentBlockAuthorship, getEditableDocument, splitDocumentMarkdown, type DocumentBlock } from "./editableDocument";

/**
 * The roadmap as one page. A step can live in the roadmap's own document: a heading
 * there (`### Step`), with its notes on the lines under it, instead of a document of
 * its own. Its node points at the heading (`target: { docId: <the roadmap>, blockId }`).
 * A stage has a heading too (`## Stage`), named by `stage.blockId`.
 *
 * A step's section runs from its heading to the next stage or step heading. Stages,
 * order, progress and prerequisites stay on the roadmap, as for every other step.
 *
 * On the map such a step still needs an id of its own, since the views there go by
 * document: `pageStepId` makes one from the roadmap's id and the step's, and
 * `withPageStepDocuments` gives the map a stand-in document for each, under its stage.
 */

export const PAGE_STAGE_DEPTH = ROADMAP_PAGE_STAGE_DEPTH;
export const PAGE_STEP_DEPTH = ROADMAP_PAGE_STEP_DEPTH;

const STEP_MARK = ".step.";
const STAGE_MARK = ".stage.";

/** The id a step in the roadmap's page goes by on the map and in a path. Never a document in the vault. */
export function pageStepId(roadmapId: string, nodeId: string) {
  return `${roadmapId}${STEP_MARK}${nodeId}`;
}

export function isPageStepId(id: string | null | undefined): id is string {
  return typeof id === "string" && id.includes(STEP_MARK);
}

/** The roadmap and step a page step id names, or null for any other id. */
export function readPageStepId(id: string | null | undefined): { roadmapId: string; nodeId: string } | null {
  if (!isPageStepId(id)) return null;
  const at = id.lastIndexOf(STEP_MARK);
  const roadmapId = id.slice(0, at), nodeId = id.slice(at + STEP_MARK.length);
  return roadmapId && nodeId ? { roadmapId, nodeId } : null;
}

/** A stage's id as a document: the roadmap's, then the stage's. Older roadmaps have a real index document under it. */
export function stageDocumentId(pathId: string, stageId: string) {
  return `${pathId}${STAGE_MARK}${stageId}`.slice(0, 200);
}

export function isStageDocumentId(id: string) {
  return id.includes(STAGE_MARK);
}

/** The roadmap and stage a stage id names. */
export function readStageDocumentId(id: string | null | undefined): { roadmapId: string; stageId: string } | null {
  if (typeof id !== "string" || !id.includes(STAGE_MARK)) return null;
  const at = id.lastIndexOf(STAGE_MARK);
  const roadmapId = id.slice(0, at), stageId = id.slice(at + STAGE_MARK.length);
  return roadmapId && stageId ? { roadmapId, stageId } : null;
}

/** A step that lives in the roadmap's own page. */
export function isPageStep(node: Pick<RoadmapNode, "target">, roadmapId: string) {
  return node.target.docId === roadmapId;
}

/** Plain text only: previews never render a target's HTML or interactive Markdown. */
export function plainPreview(content: string): string {
  return content
    .replace(/^\s*(`{3,}|~{3,}).*$/gm, "")
    .replace(/!?\[\[([^\]|#]*)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]/g, (_, target: string, label?: string) => label || target)
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]*>/g, "")
    .replace(/^\s*(?:#{1,6}\s+|>\s*|[-+*]\s+|\d+[.)]\s+)+/gm, "")
    .replace(/[*`~]+/g, "")
    .replace(/\s+/g, " ").trim();
}

/** A block that is one heading line: its depth and its words. */
export function headingOf(content: string): { depth: number; text: string } | null {
  const lines = content.trim().split(/\r?\n/u);
  if (lines.length !== 1) return null;
  const match = /^ {0,3}(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/u.exec(lines[0]);
  if (!match) return null;
  const text = plainPreview(match[2]);
  return text ? { depth: match[1].length, text } : null;
}

const oneLine = (value: string) => value.replace(/\s+/gu, " ").trim();
const headingLine = (depth: number, title: string) => `${"#".repeat(depth)} ${oneLine(title) || "Untitled"}`;
const sameTitle = (a: string, b: string) => oneLine(a).toLocaleLowerCase() === oneLine(b).toLocaleLowerCase();

export interface PageHeadings {
  /** Each stage's heading block, by stage id. */
  stages: Map<string, string>;
  /** Each page step's heading block, by node id. */
  steps: Map<string, string>;
  /** What a heading block starts, by block id. */
  owners: Map<string, { kind: "stage" | "step"; id: string }>;
}

const headingCache = new WeakMap<Conversation, { roadmap: Roadmap | undefined; headings: PageHeadings }>();

/**
 * Which block is each stage's and each page step's heading. A saved block id wins; a heading
 * that lost its id (the file was edited in another app) is found again by its words, as long as
 * no other stage or step claims it.
 */
export function resolvePageHeadings(conversation: Conversation, roadmap: Roadmap): PageHeadings {
  const cached = headingCache.get(conversation);
  if (cached && cached.roadmap === roadmap) return cached.headings;
  const blocks = getEditableDocument(conversation).blocks;
  const byId = new Map(blocks.map((block) => [block.id, block]));
  const headings: PageHeadings = { stages: new Map(), steps: new Map(), owners: new Map() };
  const claim = (kind: "stage" | "step", id: string, blockId: string) => {
    (kind === "stage" ? headings.stages : headings.steps).set(id, blockId);
    headings.owners.set(blockId, { kind, id });
  };
  const pageSteps = roadmap.nodes.filter((node) => isPageStep(node, conversation.id));
  for (const stage of roadmap.stages) if (stage.blockId && byId.has(stage.blockId) && !headings.owners.has(stage.blockId)) claim("stage", stage.id, stage.blockId);
  for (const node of pageSteps) if (node.target.blockId && byId.has(node.target.blockId) && !headings.owners.has(node.target.blockId)) claim("step", node.id, node.target.blockId);
  const lostStages = roadmap.stages.filter((stage) => stage.blockId && !headings.stages.has(stage.id));
  const lostSteps = pageSteps.filter((node) => !headings.steps.has(node.id) && node.title);
  if (lostStages.length || lostSteps.length) {
    for (const block of blocks) {
      if (headings.owners.has(block.id)) continue;
      const heading = headingOf(block.content);
      if (!heading) continue;
      const stage = heading.depth === PAGE_STAGE_DEPTH ? lostStages.find((item) => !headings.stages.has(item.id) && sameTitle(item.title, heading.text)) : undefined;
      if (stage) { claim("stage", stage.id, block.id); continue; }
      const step = heading.depth === PAGE_STEP_DEPTH ? lostSteps.find((item) => !headings.steps.has(item.id) && sameTitle(item.title!, heading.text)) : undefined;
      if (step) claim("step", step.id, block.id);
    }
  }
  headingCache.set(conversation, { roadmap, headings });
  return headings;
}

/** A page step's name: its heading's words, else the name saved on the roadmap. */
export function pageStepTitle(conversation: Conversation, roadmap: Roadmap, node: RoadmapNode): string {
  const blockId = resolvePageHeadings(conversation, roadmap).steps.get(node.id);
  const block = blockId ? getEditableDocument(conversation).blocks.find((item) => item.id === blockId) : undefined;
  return (block ? headingOf(block.content)?.text : undefined) || node.title || "Untitled step";
}

export interface PageSegment {
  kind: "intro" | "stage" | "step";
  /** The stage or node id; empty for the page's opening lines. */
  id: string;
  /** The heading and everything under it up to the next stage or step heading. */
  blocks: DocumentBlock[];
}

/** The page cut at every stage and step heading, in page order. The first segment is what comes before any of them. */
export function pageSegments(conversation: Conversation, roadmap: Roadmap): PageSegment[] {
  const { owners } = resolvePageHeadings(conversation, roadmap);
  const segments: PageSegment[] = [{ kind: "intro", id: "", blocks: [] }];
  for (const block of getEditableDocument(conversation).blocks) {
    const owner = owners.get(block.id);
    if (owner) segments.push({ kind: owner.kind, id: owner.id, blocks: [block] });
    else segments.at(-1)!.blocks.push(block);
  }
  return segments;
}

/**
 * A page step's notes: the blocks under its heading, up to the next stage or step heading or
 * to a heading of its own level or above that the user added (which starts something else).
 */
export function pageStepNoteBlocks(conversation: Conversation, roadmap: Roadmap, nodeId: string): DocumentBlock[] {
  const segment = pageSegments(conversation, roadmap).find((item) => item.kind === "step" && item.id === nodeId);
  if (!segment) return [];
  const own = headingOf(segment.blocks[0].content)?.depth ?? PAGE_STEP_DEPTH;
  const notes: DocumentBlock[] = [];
  for (const block of segment.blocks.slice(1)) {
    const heading = headingOf(block.content);
    if (heading && heading.depth <= own) break;
    notes.push(block);
  }
  return notes;
}

/** A page step's notes as Markdown. */
export function pageStepNotes(conversation: Conversation, roadmap: Roadmap, nodeId: string): string {
  return pageStepNoteBlocks(conversation, roadmap, nodeId).map((block) => block.content.trim()).filter(Boolean).join("\n\n");
}

/**
 * Notes kept under a step's heading must not hold a heading that would end the step's section,
 * so their headings are pushed below the step's own level, all by the same amount. Fenced code
 * is left alone. Each part is one block's Markdown; the parts come back in the same order.
 */
export function demoteHeadingParts(parts: string[], floor = PAGE_STEP_DEPTH + 1): string[] {
  return demoteRoadmapNoteHeadings(parts, floor);
}

export function demoteHeadings(markdown: string, floor = PAGE_STEP_DEPTH + 1): string {
  return demoteHeadingParts([markdown], floor)[0];
}

type Authorship = "ai" | "user";
const newBlock = (id: string, content: string, at: string, authorship: Authorship): DocumentBlock =>
  ({ id, kind: "markdown", content, createdAt: at, updatedAt: at, authorship });

/** Notes as blocks to put under a step's heading: one per top-level Markdown unit. */
export function noteBlocks(notes: string, baseId: string, at: string, authorship: Authorship, taken: ReadonlySet<string> = new Set()): DocumentBlock[] {
  const text = demoteHeadings(notes.trim());
  if (!text) return [];
  const used = new Set(taken);
  return splitDocumentMarkdown(text).map((part) => part.replace(/\s+$/u, "")).filter(Boolean).map((part, index) => {
    let id = `${baseId}:n${index}`;
    for (let extra = 2; used.has(id); extra += 1) id = `${baseId}:n${index}:${extra}`;
    used.add(id);
    return newBlock(id, part, at, authorship);
  });
}

function saved(conversation: Conversation, blocks: DocumentBlock[], roadmap: Roadmap, at: string): Conversation {
  const document = getEditableDocument(conversation);
  return { ...conversation, document: { ...document, blocks }, roadmap, updatedAt: at };
}

const freeId = (wanted: string, blocks: DocumentBlock[]) => {
  const ids = new Set(blocks.map((item) => item.id));
  let id = wanted;
  for (let extra = 2; ids.has(id); extra += 1) id = `${wanted}:${extra}`;
  return id;
};

/** Where a stage's part of the page ends: before the next stage's heading, or at the page's end. */
function stageEnd(conversation: Conversation, roadmap: Roadmap, stageId: string): number | null {
  const blocks = getEditableDocument(conversation).blocks;
  const headings = resolvePageHeadings(conversation, roadmap);
  const headingId = headings.stages.get(stageId);
  const start = headingId ? blocks.findIndex((item) => item.id === headingId) : -1;
  if (start < 0) return null;
  for (let index = start + 1; index < blocks.length; index += 1) {
    if (headings.owners.get(blocks[index].id)?.kind === "stage") return index;
  }
  return blocks.length;
}

/** Give a stage its heading at the end of the page, unless it has one. */
export function withStageHeading(conversation: Conversation, roadmap: Roadmap, stageId: string,
  options: { blockId: string; at: string; authorship?: Authorship }): Conversation {
  const stage = roadmap.stages.find((item) => item.id === stageId);
  if (!stage || resolvePageHeadings(conversation, roadmap).stages.has(stageId)) return conversation;
  const blocks = getEditableDocument(conversation).blocks;
  const id = freeId(options.blockId, blocks);
  const next: Roadmap = { ...roadmap, stages: roadmap.stages.map((item) => item.id === stageId ? { ...item, blockId: id } : item) };
  return saved(conversation, [...blocks, newBlock(id, headingLine(PAGE_STAGE_DEPTH, stage.title), options.at, options.authorship ?? "ai")], next, options.at);
}

export interface PageStepInput {
  nodeId: string;
  stageId: string;
  title: string;
  notes?: string;
  /** Ready-made blocks to put under the heading instead of `notes` (a lesson folded back in). */
  blocks?: DocumentBlock[];
  /** The heading's block id, and the id for the stage's heading should it need one. */
  blockId: string;
  stageBlockId: string;
  order?: number;
  /** Who the heading and notes are credited to: AI for a draft, the user for a step they typed. */
  authorship?: Authorship;
  status?: RoadmapNode["status"];
  proof?: string;
  optional?: boolean;
  dependsOn?: string[];
}

/**
 * Write a step into the roadmap's page: its heading at the end of its stage's part, its notes
 * under it, and a node pointing at the heading. A node with this id already on the roadmap is
 * re-pointed at the heading and keeps its progress. Returns null when the stage is unknown.
 */
export function addPageStep(conversation: Conversation, roadmap: Roadmap, input: PageStepInput, at: string): Conversation | null {
  if (!roadmap.stages.some((stage) => stage.id === input.stageId)) return null;
  const authorship = input.authorship ?? "ai";
  const page = withStageHeading(conversation, roadmap, input.stageId, { blockId: input.stageBlockId, at, authorship });
  const current: Roadmap = page === conversation ? roadmap : page.roadmap!;
  const blocks = getEditableDocument(page).blocks;
  const end = stageEnd(page, current, input.stageId) ?? blocks.length;
  const headingId = freeId(input.blockId, blocks);
  const taken = new Set(blocks.map((item) => item.id));
  taken.add(headingId);
  const under = input.blocks ?? noteBlocks(input.notes ?? "", headingId, at, authorship, taken);
  const title = oneLine(input.title).slice(0, 200) || "Untitled step";
  const existing = current.nodes.find((node) => node.id === input.nodeId);
  const order = input.order ?? Math.max(-1, ...current.nodes.filter((node) => node.stage === input.stageId && node.id !== input.nodeId).map((node) => node.order)) + 1;
  const node: RoadmapNode = { ...(existing ?? {}), id: input.nodeId, target: { docId: conversation.id, blockId: headingId }, title, stage: input.stageId, order,
    ...(input.status ? { status: input.status } : {}), ...(input.proof ? { proof: input.proof } : {}),
    ...(input.optional ? { optional: true as const } : {}), ...(input.dependsOn?.length ? { dependsOn: input.dependsOn } : {}) };
  const nodes = existing ? current.nodes.map((item) => item.id === input.nodeId ? node : item) : [...current.nodes, node];
  return saved(page, [...blocks.slice(0, end), newBlock(headingId, headingLine(PAGE_STEP_DEPTH, title), at, authorship), ...under, ...blocks.slice(end)], { ...current, nodes }, at);
}

/** Rename a page step in the page too: its heading's words follow. */
export function renamePageHeading(conversation: Conversation, roadmap: Roadmap, kind: "stage" | "step", id: string, title: string, at: string): Conversation {
  const headings = resolvePageHeadings(conversation, roadmap);
  const blockId = (kind === "stage" ? headings.stages : headings.steps).get(id);
  if (!blockId || !oneLine(title)) return conversation;
  const blocks = getEditableDocument(conversation).blocks;
  const target = blocks.find((item) => item.id === blockId);
  const depth = target ? headingOf(target.content)?.depth ?? (kind === "stage" ? PAGE_STAGE_DEPTH : PAGE_STEP_DEPTH) : 0;
  const content = headingLine(depth, title);
  if (!target || target.content.trim() === content) return conversation;
  return saved(conversation, blocks.map((item) => item.id === blockId ? { ...item, content, updatedAt: at } : item), roadmap, at);
}

/**
 * Take a removed page step's section out of the page, when nothing in it was written by the
 * user: a section holding any line of theirs stays in the page as ordinary text.
 */
export function withoutPageStepSection(conversation: Conversation, roadmap: Roadmap, nodeId: string, at: string): Conversation {
  const headingId = resolvePageHeadings(conversation, roadmap).steps.get(nodeId);
  if (!headingId) return conversation;
  const notes = pageStepNoteBlocks(conversation, roadmap, nodeId);
  if (notes.some((item) => item.content.trim() && getDocumentBlockAuthorship(item, conversation.messages) !== "ai")) return conversation;
  const gone = new Set([headingId, ...notes.map((item) => item.id)]);
  const blocks = getEditableDocument(conversation).blocks.filter((item) => !gone.has(item.id));
  return saved(conversation, blocks.length ? blocks : [newBlock(`empty:${conversation.id}`, "", at, "user")], roadmap, at);
}

/**
 * Put the page in the roadmap's order: each stage's heading, then its steps' sections in the
 * order given. Only whole sections move, and only when they are out of order; text before the
 * first heading stays first, and a section the order doesn't name keeps its place after the
 * section it followed. The blocks themselves are never changed.
 */
export function arrangeRoadmapPage(conversation: Conversation, roadmap: Roadmap, order: { stageId: string; nodeIds: string[] }[], at: string): Conversation {
  const segments = pageSegments(conversation, roadmap);
  if (segments.length < 3) return conversation;
  const wanted: string[] = [];
  for (const stage of order) {
    wanted.push(`stage:${stage.stageId}`);
    for (const nodeId of stage.nodeIds) wanted.push(`step:${nodeId}`);
  }
  const rank = new Map(wanted.map((key, index) => [key, index]));
  const [intro, ...rest] = segments;
  const keyed = rest.map((segment, index) => ({ segment, index, rank: rank.get(`${segment.kind}:${segment.id}`) }));
  // A section the order doesn't name travels with the named one before it.
  let last = -1;
  const placed = keyed.map((item) => {
    if (item.rank !== undefined) last = item.rank;
    return { ...item, rank: item.rank ?? last };
  });
  const sorted = [...placed].sort((a, b) => a.rank - b.rank || a.index - b.index);
  if (sorted.every((item, index) => item === placed[index])) return conversation;
  const blocks = [...intro.blocks, ...sorted.flatMap((item) => item.segment.blocks)];
  const before = getEditableDocument(conversation).blocks;
  if (blocks.length !== before.length || new Set(blocks).size !== before.length) return conversation;
  return saved(conversation, blocks, roadmap, at);
}

const standInCache = new WeakMap<Conversation, { real: string; made: Conversation[] }>();
const derivedCache = new WeakMap<Record<string, Conversation>, Record<string, Conversation>>();
const standInDocuments = new WeakSet<Conversation>();

/** Whether a document the map holds is a stand-in for a step or stage kept in a roadmap's page, not a document in the vault. */
export function isStandInDocument(conversation: Conversation | null | undefined): boolean {
  return Boolean(conversation && standInDocuments.has(conversation));
}

function standIns(roadmapDocument: Conversation, conversations: Record<string, Conversation>): Conversation[] {
  const roadmap = normalizeRoadmap(roadmapDocument.roadmap);
  // Which stages already have a real index document decides where their steps hang.
  const real = (roadmap?.stages ?? []).filter((stage) => Object.hasOwn(conversations, stageDocumentId(roadmapDocument.id, stage.id))).map((stage) => stage.id).join("\0");
  const cached = standInCache.get(roadmapDocument);
  if (cached && cached.real === real) return cached.made;
  const pageSteps = roadmap?.nodes.filter((node) => isPageStep(node, roadmapDocument.id)) ?? [];
  const made: Conversation[] = [];
  if (roadmap && pageSteps.length) {
    const base = { kind: "chat" as const, serviceId: roadmapDocument.serviceId, modelId: roadmapDocument.modelId, branchAnchor: null,
      documents: [], messages: [], notes: [], ...(roadmapDocument.hiddenFromAI ? { hiddenFromAI: true } : {}) };
    const stageIds = new Map<string, string>();
    for (const stage of roadmap.stages) {
      const steps = pageSteps.filter((node) => node.stage === stage.id).sort((a, b) => a.order - b.order);
      if (!steps.length) continue;
      const stageId = stageDocumentId(roadmapDocument.id, stage.id);
      stageIds.set(stage.id, stageId);
      // An older roadmap may hold a real index document for this stage: its steps then sit under that.
      if (conversations[stageId]) continue;
      made.push({ ...base, id: stageId, title: stage.title, parentId: roadmapDocument.id, childIds: steps.map((node) => pageStepId(roadmapDocument.id, node.id)),
        createdAt: roadmapDocument.createdAt, updatedAt: roadmapDocument.updatedAt,
        document: { schemaVersion: 1, blocks: [newBlock(`${stageId}:list`, steps.map((node) => `- ${pageStepTitle(roadmapDocument, roadmap, node)}`).join("\n"), roadmapDocument.createdAt, "ai")], prompts: [], generations: [] } });
    }
    for (const node of pageSteps) {
      const id = pageStepId(roadmapDocument.id, node.id);
      const notes = pageStepNoteBlocks(roadmapDocument, roadmap, node.id);
      const updatedAt = notes.reduce((latest, item) => item.updatedAt > latest ? item.updatedAt : latest, roadmapDocument.createdAt);
      made.push({ ...base, id, title: pageStepTitle(roadmapDocument, roadmap, node), parentId: stageIds.get(node.stage) ?? roadmapDocument.id, childIds: [],
        createdAt: notes[0]?.createdAt ?? roadmapDocument.createdAt, updatedAt,
        document: { schemaVersion: 1, blocks: notes.length ? notes : [newBlock(`${id}:empty`, "", roadmapDocument.createdAt, "ai")], prompts: [], generations: [] } });
    }
  }
  for (const item of made) standInDocuments.add(item);
  standInCache.set(roadmapDocument, { real, made });
  return made;
}

/**
 * The vault as the map draws it: every document, plus a stand-in for each step that lives in a
 * roadmap's page and for its stage, so every layout shows the roadmap, then its stages, then
 * its steps. Stand-ins are never saved; opening one opens the roadmap's page at its heading.
 * Returns the same object when no roadmap has such a step.
 */
export function withPageStepDocuments(conversations: Record<string, Conversation>): Record<string, Conversation> {
  const cached = derivedCache.get(conversations);
  if (cached) return cached;
  let derived: Record<string, Conversation> | null = null;
  for (const conversation of Object.values(conversations)) {
    if (conversation.nodeType !== "roadmap" || !conversation.roadmap?.nodes.some((node) => node.target.docId === conversation.id)) continue;
    const made = standIns(conversation, conversations);
    if (!made.length) continue;
    derived ??= { ...conversations };
    const children = new Map<string, string[]>();
    for (const item of made) {
      derived[item.id] = item;
      if (item.parentId) children.set(item.parentId, [...(children.get(item.parentId) ?? []), item.id]);
    }
    for (const [parentId, ids] of children) {
      const parent = derived[parentId];
      // A stand-in stage already lists its steps; a real document gains them.
      if (parent && conversations[parentId]) derived[parentId] = { ...parent, childIds: [...parent.childIds, ...ids.filter((id) => !parent.childIds.includes(id))] };
    }
  }
  const result = derived ?? conversations;
  derivedCache.set(conversations, result);
  return result;
}

/** Whether an id on the map is a stand-in for a step or stage in a roadmap's page, not a document. */
export function isPageStandIn(id: string, conversations: Record<string, Conversation>): boolean {
  if (Object.hasOwn(conversations, id)) return false;
  return Boolean(readPageStepId(id) ?? readStageDocumentId(id));
}

/**
 * What an id on the map opens: the document itself, or, for a step or stage that lives in a
 * roadmap's page, that page and the heading to bring into view.
 */
export function resolveMapTarget(id: string, conversations: Record<string, Conversation>): { id: string; blockId?: string } {
  if (Object.hasOwn(conversations, id)) return { id };
  const step = readPageStepId(id);
  const stage = step ? null : readStageDocumentId(id);
  const roadmapId = step?.roadmapId ?? stage?.roadmapId;
  const conversation = roadmapId ? conversations[roadmapId] : undefined;
  const roadmap = conversation ? normalizeRoadmap(conversation.roadmap) : undefined;
  if (!conversation || !roadmap) return { id };
  const headings = resolvePageHeadings(conversation, roadmap);
  const blockId = step ? headings.steps.get(step.nodeId) : headings.stages.get(stage!.stageId);
  return { id: conversation.id, ...(blockId ? { blockId } : {}) };
}
