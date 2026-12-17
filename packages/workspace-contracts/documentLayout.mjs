/** Narrowest a document's text column may be. */
export const DOCUMENT_MIN_WIDTH_PX = 320;
/**
 * Widest a saved document width may be. The window, not this number, is what really limits a document: a page
 * may grow to the room its canvas has, so a single document on a large screen can be dragged wider than a
 * reading column. This only keeps a corrupt or absurd saved width out of the layout.
 */
export const DOCUMENT_MAX_WIDTH_PX = 3840;

/** Optional display preferences must never prevent recovery of document content. */
export function normalizeDocumentLayout(input, rootId, conversations) {
  if (!input || typeof input !== "object" || Array.isArray(input)
    || !Array.isArray(input.order) || !Array.isArray(input.minimizedIds)
    || !Object.hasOwn(conversations, rootId) || conversations[rootId].parentId != null) return undefined;

  const membership = new Map([[rootId, true]]);
  function belongsToFamily(id) {
    const path = new Set();
    let current = id;
    while (typeof current === "string" && Object.hasOwn(conversations, current)
      && !membership.has(current) && !path.has(current)) {
      path.add(current);
      current = conversations[current].parentId;
    }
    const belongs = membership.get(current) === true;
    for (const visited of path) membership.set(visited, belongs);
    return belongs;
  }
  const normalizeIds = (ids) => [...new Set(ids.filter((id) => typeof id === "string" && belongsToFamily(id)))];
  const widthsById = input.widthsById && typeof input.widthsById === "object" && !Array.isArray(input.widthsById)
    ? Object.fromEntries(Object.entries(input.widthsById)
      .filter(([id, width]) => belongsToFamily(id) && typeof width === "number" && Number.isFinite(width))
      .map(([id, width]) => [id, Math.max(DOCUMENT_MIN_WIDTH_PX, Math.min(DOCUMENT_MAX_WIDTH_PX, width))]))
    : {};
  return {
    order: normalizeIds(input.order),
    minimizedIds: normalizeIds(input.minimizedIds),
    ...(Array.isArray(input.closedIds) ? { closedIds: normalizeIds(input.closedIds) } : {}),
    ...(Object.keys(widthsById).length ? { widthsById } : {}),
  };
}
