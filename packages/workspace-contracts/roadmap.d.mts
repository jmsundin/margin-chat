import type { Conversation, Roadmap, RoadmapStatus } from "./types.mjs";

export const ROADMAP_NODE_TYPE: "roadmap";
export const ROADMAP_VERSION: 1;
export const ROADMAP_STATUSES: readonly RoadmapStatus[];
/** In the roadmap's own page, a stage is a level-2 heading and a step kept there a level-3 one. */
export const ROADMAP_PAGE_STAGE_DEPTH: 2;
export const ROADMAP_PAGE_STEP_DEPTH: 3;
/** The heading line a stage or a step gets in the roadmap's page. */
export function roadmapPageHeading(kind: "stage" | "step", title: string): string;
/** Push the headings in a step's notes below the step's own level, all by the same amount; one entry per block. */
export function demoteRoadmapNoteHeadings(parts: string[], floor?: number): string[];
export function isRoadmapStatus(value: unknown): value is RoadmapStatus;
/** Valid stages and nodes in saved order; malformed entries are dropped, unknown versions return undefined. */
export function normalizeRoadmap(input: unknown): Roadmap | undefined;
export function createEmptyRoadmap(stageId?: string, title?: string): Roadmap;
export function isRoadmapDocument(conversation: Pick<Conversation, "nodeType"> | null | undefined): boolean;
