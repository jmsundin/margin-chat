import type { Conversation, DocumentLayout } from "./types.mjs";

/** Narrowest a document's text column may be. */
export declare const DOCUMENT_MIN_WIDTH_PX: number;
/** Widest a saved document width may be; the canvas is what really limits a document on screen. */
export declare const DOCUMENT_MAX_WIDTH_PX: number;

/** Retain family members in their supplied order and clamp saved widths; malformed optional layouts are omitted. */
export function normalizeDocumentLayout(
  input: unknown,
  rootId: string,
  conversations: Record<string, Pick<Conversation, "parentId">>,
): DocumentLayout | undefined;
