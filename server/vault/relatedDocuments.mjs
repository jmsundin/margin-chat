/**
 * Documents close in meaning to one document (thread "Rethink search as a thinking and discovery
 * tool"): its passages are compared with every other passage in the vault, and each other document
 * is ranked by its closest pair, with a little extra when several of its passages match. The best
 * pair is kept, so the app can say why two notes are related ("your paragraph ↔ theirs").
 * No AI request: the passages' embeddings are already stored for search.
 */

/** A pair of passages at least this close counts toward a document (text-embedding-3-small, 512 dimensions). */
export const RELATED_MIN_SIMILARITY = 0.45;
/** Added for each further passage of this document that matches the same other document, up to RELATED_MAX_EXTRA. */
const EXTRA_PER_MATCH = 0.02;
const RELATED_MAX_EXTRA = 0.08;
const SNIPPET_CHARACTERS = 240;

/** A passage's text as one short line. */
export function relatedSnippet(text, maximum = SNIPPET_CHARACTERS) {
  const clean = String(text ?? "").replace(/\s+/gu, " ").trim();
  return clean.length <= maximum ? clean : `${clean.slice(0, maximum - 1).replace(/\s+\S*$/u, "")}…`;
}

/**
 * Pairs from nearDocumentPassages grouped into documents, best first. `exclude` holds IDs that
 * must not be suggested (the document itself, what it already links to).
 */
export function rankRelatedDocuments(pairs, { exclude = new Set(), limit = 12, minSimilarity = RELATED_MIN_SIMILARITY } = {}) {
  const byDocument = new Map();
  for (const pair of pairs) {
    if (!pair?.id || exclude.has(pair.id) || !Number.isFinite(pair.similarity) || pair.similarity < minSimilarity) continue;
    const key = `${pair.sourceKind}\n${pair.id}`;
    let entry = byDocument.get(key);
    if (!entry) byDocument.set(key, entry = { best: pair, mine: new Set() });
    else if (pair.similarity > entry.best.similarity) entry.best = pair;
    entry.mine.add(pair.mine?.passageIndex ?? 0);
  }
  return [...byDocument.values()].map(({ best, mine }) => ({
    id: best.id,
    sourceKind: best.sourceKind,
    kind: best.itemKind,
    title: best.title,
    updatedAt: best.updatedAt ?? null,
    similarity: Math.round(best.similarity * 1000) / 1000,
    matches: mine.size,
    score: best.similarity + Math.min(RELATED_MAX_EXTRA, EXTRA_PER_MATCH * (mine.size - 1)),
    mine: { snippet: relatedSnippet(best.mine?.content), heading: best.mine?.heading ?? null, blockId: best.mine?.blockId ?? null },
    theirs: { snippet: relatedSnippet(best.content), heading: best.heading ?? null, blockId: best.blockId ?? null, pageNumber: best.pageNumber ?? null },
  })).sort((a, b) => b.score - a.score || a.title.localeCompare(b.title)).slice(0, limit);
}
