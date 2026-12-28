/**
 * A roadmap is an ordinary document with frontmatter `type: "roadmap"` whose
 * registry carries `roadmap: { version: 1, stages, nodes }`. Each node points at
 * vault content (a document, or one block of it) instead of copying it, so the
 * target stays the single source of its text. Per-node status lives here too,
 * so it syncs with the roadmap like other registry data: lists of objects with
 * an `id` merge item by item and field by field.
 *
 * A step can also live in the roadmap's own page: its target is then the roadmap
 * document itself and `blockId` names a heading there, with the step's notes on
 * the lines under it. A stage may name its own heading the same way (`blockId`).
 * Such a step keeps a `title`, so it still reads if its heading is lost.
 *
 * Prerequisites come from two places: `depends-on` relations between target
 * documents (derived, shared with every view) and a node's own `dependsOn`
 * (for block targets). This module only validates the stored shape; graph
 * computations live with the view.
 */

export const ROADMAP_NODE_TYPE = "roadmap";
export const ROADMAP_VERSION = 1;
export const ROADMAP_STATUSES = Object.freeze(["not-started", "learning", "done", "skipped"]);
const MAX_STAGES = 200;
const MAX_NODES = 2_000;
const ID = /^[A-Za-z0-9_:.-]{1,200}$/;

function isRecord(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function oneLine(value, max) {
    if (typeof value !== "string") return undefined;
    const text = value.replace(/\s+/g, " ").trim();
    return text ? text.slice(0, max) : undefined;
}

/** In the roadmap's own page, a stage is a level-2 heading and a step kept there a level-3 one. */
export const ROADMAP_PAGE_STAGE_DEPTH = 2;
export const ROADMAP_PAGE_STEP_DEPTH = 3;

/** The heading line a stage or a step gets in the roadmap's page. */
export function roadmapPageHeading(kind, title) {
    const text = typeof title === "string" ? title.replace(/\s+/g, " ").trim() : "";
    return `${"#".repeat(kind === "stage" ? ROADMAP_PAGE_STAGE_DEPTH : ROADMAP_PAGE_STEP_DEPTH)} ${text || "Untitled"}`;
}

/** The heading lines of some Markdown outside fenced code: their line numbers, and the shallowest depth among them. */
function headingLines(lines) {
    let fence = null;
    let shallowest = 7;
    const at = [];
    lines.forEach((line, index) => {
        const fenced = /^ {0,3}(`{3,}|~{3,})/.exec(line);
        if (fenced) { fence = fence === null ? fenced[1][0] : fenced[1][0] === fence ? null : fence; return; }
        if (fence !== null) return;
        const heading = /^ {0,3}(#{1,6})[ \t]+\S/.exec(line);
        if (heading) { at.push(index); shallowest = Math.min(shallowest, heading[1].length); }
    });
    return { at, shallowest };
}

/**
 * Notes kept under a step's heading must not hold a heading that would end the step's section,
 * so their headings are pushed below the step's own level, all by the same amount. Fenced code
 * is left alone. Each part is one block's Markdown; the parts come back in the same order.
 */
export function demoteRoadmapNoteHeadings(parts, floor = ROADMAP_PAGE_STEP_DEPTH + 1) {
    const split = parts.map((part) => part.split("\n"));
    const found = split.map(headingLines);
    const shift = floor - Math.min(7, ...found.map((item) => item.shallowest));
    if (shift <= 0 || !found.some((item) => item.at.length)) return parts;
    return split.map((lines, index) => {
        for (const at of found[index].at) {
            lines[at] = lines[at].replace(/^( {0,3})(#{1,6})/, (_, indent, marks) => `${indent}${"#".repeat(Math.min(6, marks.length + shift))}`);
        }
        return lines.join("\n");
    });
}

export function isRoadmapStatus(value) {
    return typeof value === "string" && ROADMAP_STATUSES.includes(value);
}

/**
 * Keep every valid stage and node in its saved order; drop malformed entries
 * rather than the roadmap, since status must never block opening a document.
 * A node whose stage is unknown keeps its stage id; the view shows it unstaged.
 */
export function normalizeRoadmap(input) {
    if (!isRecord(input) || input.version !== ROADMAP_VERSION) return undefined;
    const stages = [];
    const stageIds = new Set();
    for (const stage of Array.isArray(input.stages) ? input.stages : []) {
        if (stages.length >= MAX_STAGES) break;
        if (!isRecord(stage) || typeof stage.id !== "string" || !ID.test(stage.id) || stageIds.has(stage.id)) continue;
        stageIds.add(stage.id);
        stages.push({ id: stage.id, title: oneLine(stage.title, 200) ?? "Untitled stage",
            ...(typeof stage.blockId === "string" && ID.test(stage.blockId) ? { blockId: stage.blockId } : {}) });
    }
    const nodes = [];
    const nodeIds = new Set();
    for (const node of Array.isArray(input.nodes) ? input.nodes : []) {
        if (nodes.length >= MAX_NODES) break;
        if (!isRecord(node) || typeof node.id !== "string" || !ID.test(node.id) || nodeIds.has(node.id)) continue;
        const target = isRecord(node.target) ? node.target : null;
        if (!target || typeof target.docId !== "string" || !target.docId.trim()) continue;
        if (typeof node.stage !== "string" || !ID.test(node.stage)) continue;
        nodeIds.add(node.id);
        const title = oneLine(node.title, 200);
        const proof = oneLine(node.proof, 500);
        nodes.push({
            id: node.id,
            target: { docId: target.docId, ...(typeof target.blockId === "string" && ID.test(target.blockId) ? { blockId: target.blockId } : {}) },
            ...(title ? { title } : {}),
            stage: node.stage,
            order: Number.isFinite(node.order) ? node.order : nodes.length,
            ...(isRoadmapStatus(node.status) && node.status !== "not-started" ? { status: node.status } : {}),
            ...(proof ? { proof } : {}),
            ...(Array.isArray(node.dependsOn) ? { dependsOn: node.dependsOn } : {}),
            ...(node.optional === true ? { optional: true } : {}),
        });
    }
    for (const node of nodes) {
        if (!node.dependsOn) continue;
        const dependsOn = [...new Set(node.dependsOn.filter((id) => typeof id === "string" && id !== node.id && nodeIds.has(id)))];
        if (dependsOn.length) node.dependsOn = dependsOn;
        else delete node.dependsOn;
    }
    return { version: ROADMAP_VERSION, stages, nodes };
}

export function createEmptyRoadmap(stageId = "stage-1", title = "Stage 1") {
    return { version: ROADMAP_VERSION, stages: [{ id: stageId, title }], nodes: [] };
}

export function isRoadmapDocument(conversation) {
    return conversation?.nodeType === ROADMAP_NODE_TYPE;
}
