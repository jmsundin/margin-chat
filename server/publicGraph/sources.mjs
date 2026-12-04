/**
 * Where the shared public graph's children come from. Everything here runs on
 * the server, so a topic's children are whatever Wikipedia, Wikidata or the
 * server's own AI call said, never text a visitor sent.
 */

const QID = /^Q[1-9]\d*$/u;
const record = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const text = (value, maximum) => typeof value === "string" ? value.replace(/\s+/gu, " ").trim().slice(0, maximum) : "";
export const titleKey = (value) => value.normalize("NFKC").replace(/\s+/gu, " ").trim().toLocaleLowerCase("en-US");

export const MAX_CHILDREN = 8;
export const MIN_AI_CHILDREN = 5;
const USER_AGENT = "MarginChat/1.0 (https://www.marginchat.com)";

/** Relations Wikidata states about a topic, most useful for exploring first. */
const WIKIDATA_PROPERTIES = [
  "P279", // subclass of
  "P361", // part of
  "P527", // has part(s)
  "P1269", // facet of
  "P31", // instance of
  "P2283", // uses
  "P366", // has use
  "P1542", // has effect
  "P828", // has cause
  "P1552", // has characteristic
  "P737", // influenced by
  "P2579", // studied by
  "P61", // discoverer or inventor
  "P138", // named after
  "P1889", // different from
];
// Bookkeeping properties that say nothing worth exploring.
const SKIPPED_PROPERTIES = new Set(["P910", "P1343", "P5008", "P6104", "P1424", "P3709", "P373", "P8989", "P7084", "P1151", "P2184", "P1792", "P8402", "P5125", "P6366", "P3417", "P2671"]);
const SKIPPED_SECTIONS = /^(?:references|notes|citations|sources|external links|further reading|bibliography|footnotes|notes and references)$/iu;

export function createPublicGraphSources({ fetchImpl = globalThis.fetch, timeoutMs = 8_000, userAgent = USER_AGENT } = {}) {
  async function getJson(base, params, signal) {
    const url = new URL(base);
    url.search = new URLSearchParams({ format: "json", formatversion: "2", ...params }).toString();
    const combined = AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])]);
    const response = await fetchImpl(url, { signal: combined, headers: { Accept: "application/json", "User-Agent": userAgent } });
    if (!response.ok) throw Object.assign(new Error(`${url.hostname} answered ${response.status}`), { upstreamStatus: response.status });
    return response.json();
  }
  const wikipedia = (params, signal) => getJson("https://en.wikipedia.org/w/api.php", { action: "query", ...params }, signal);
  const wikidata = (params, signal) => getJson("https://www.wikidata.org/w/api.php", params, signal);

  /** Labels, descriptions and English article titles for up to 50 Wikidata items or properties. */
  async function describeEntities(ids, signal) {
    if (!ids.length) return new Map();
    const data = await wikidata({ action: "wbgetentities", ids: ids.join("|"), props: "labels|descriptions|sitelinks", languages: "en", sitefilter: "enwiki" }, signal);
    const out = new Map();
    for (const [id, entity] of Object.entries(record(data?.entities) ? data.entities : {})) {
      if (!record(entity) || "missing" in entity) continue;
      const label = text(entity.labels?.en?.value, 200);
      if (!label) continue;
      out.set(id, { id, label, description: text(entity.descriptions?.en?.value, 500), wikiTitle: text(entity.sitelinks?.enwiki?.title, 250) || null });
    }
    return out;
  }

  /**
   * Article titles to topics, keeping their order. Redirects and normalized
   * titles are followed; disambiguation pages and pages with no Wikidata item drop out.
   */
  async function resolveTitles(titles, signal) {
    const unique = [...new Map(titles.filter(Boolean).map((title) => [titleKey(title), title])).values()].slice(0, 50);
    if (!unique.length) return [];
    const data = await wikipedia({ titles: unique.join("|"), prop: "pageprops|description", ppprop: "wikibase_item|disambiguation", redirects: "1" }, signal);
    const query = record(data?.query) ? data.query : {};
    const rename = new Map();
    for (const step of [...(Array.isArray(query.normalized) ? query.normalized : []), ...(Array.isArray(query.redirects) ? query.redirects : [])]) {
      if (record(step) && typeof step.from === "string" && typeof step.to === "string") rename.set(step.from, step.to);
    }
    const pages = new Map((Array.isArray(query.pages) ? query.pages : []).filter(record).map((page) => [page.title, page]));
    return unique.map((title) => {
      let current = title;
      for (let hops = 0; hops < 4 && rename.has(current); hops++) current = rename.get(current);
      const page = pages.get(current);
      const props = record(page?.pageprops) ? page.pageprops : {};
      if (!page || page.missing || "disambiguation" in props || !QID.test(String(props.wikibase_item ?? ""))) return null;
      return { asked: title, wikidataId: props.wikibase_item, label: text(page.title, 200), description: text(page.description, 500) };
    });
  }

  /** Wikipedia's matches for what someone typed in the search box. */
  async function searchWikipedia(query, signal, limit = 8) {
    const data = await wikipedia({ generator: "search", gsrsearch: query, gsrlimit: String(limit), gsrnamespace: "0", prop: "pageprops|description", ppprop: "wikibase_item|disambiguation" }, signal);
    const pages = Array.isArray(data?.query?.pages) ? data.query.pages : [];
    return pages.filter(record).sort((a, b) => Number(a.index ?? 0) - Number(b.index ?? 0))
      .filter((page) => QID.test(String(page.pageprops?.wikibase_item ?? "")) && !("disambiguation" in (page.pageprops ?? {})))
      .map((page) => ({ wikidataId: page.pageprops.wikibase_item, label: text(page.title, 200), description: text(page.description, 500) }));
  }

  /** One Wikidata item, checked to exist, named as its English Wikipedia article when it has one. */
  async function describeTopic(wikidataId, signal) {
    const entity = (await describeEntities([wikidataId], signal)).get(wikidataId);
    if (!entity) return null;
    return { wikidataId, label: entity.wikiTitle || entity.label, description: entity.description, hasArticle: Boolean(entity.wikiTitle) };
  }

  /** The topics an article links to, in reading order: the lead first, reference sections left out. */
  async function wikipediaChildren(topic, signal) {
    let title = topic.wikidataId ? (await describeEntities([topic.wikidataId], signal)).get(topic.wikidataId)?.wikiTitle : null;
    title ||= topic.label;
    const data = await getJson("https://en.wikipedia.org/w/api.php", { action: "parse", page: title, prop: "wikitext", redirects: "1" }, signal);
    const wikitext = typeof data?.parse?.wikitext === "string" ? data.parse.wikitext.slice(0, 400_000) : "";
    const titles = articleLinks(wikitext).slice(0, 40);
    const resolved = (await resolveTitles(titles, signal)).filter(Boolean);
    return uniqueChildren(resolved.map((item) => ({ ...item, relation: "" })), topic).slice(0, MAX_CHILDREN);
  }

  /** What Wikidata states about the item, as linked items, most useful relations first. */
  async function wikidataChildren(topic, signal) {
    if (!topic.wikidataId) return [];
    const data = await wikidata({ action: "wbgetentities", ids: topic.wikidataId, props: "claims" }, signal);
    const claims = record(data?.entities?.[topic.wikidataId]?.claims) ? data.entities[topic.wikidataId].claims : {};
    const ordered = [...WIKIDATA_PROPERTIES.filter((property) => property in claims), ...Object.keys(claims).filter((property) => !WIKIDATA_PROPERTIES.includes(property) && !SKIPPED_PROPERTIES.has(property))];
    const picks = [];
    const seen = new Set([topic.wikidataId]);
    for (const property of ordered) {
      for (const claim of Array.isArray(claims[property]) ? claims[property] : []) {
        const value = claim?.mainsnak?.datavalue?.value;
        if (claim?.rank === "deprecated" || claim?.mainsnak?.datatype !== "wikibase-item" || !record(value) || !QID.test(String(value.id ?? "")) || seen.has(value.id)) continue;
        seen.add(value.id);
        picks.push({ property, id: value.id });
        if (picks.length >= MAX_CHILDREN * 2) break;
      }
      if (picks.length >= MAX_CHILDREN * 2) break;
    }
    const entities = await describeEntities([...new Set([...picks.map((pick) => pick.id), ...picks.map((pick) => pick.property)])].slice(0, 50), signal);
    return uniqueChildren(picks.map((pick) => {
      const entity = entities.get(pick.id);
      return entity ? { wikidataId: pick.id, label: entity.wikiTitle || entity.label, description: entity.description, relation: entities.get(pick.property)?.label ?? "" } : null;
    }).filter(Boolean), topic).slice(0, MAX_CHILDREN);
  }

  /** The opening sentences of a topic's English Wikipedia article, as plain text ("" when it has none). */
  async function summarize(topic, signal) {
    if (!topic?.label) return "";
    const data = await wikipedia({ titles: topic.label, prop: "extracts", exintro: "1", explaintext: "1", exsentences: "4", redirects: "1" }, signal);
    const page = Array.isArray(data?.query?.pages) ? data.query.pages.find(record) : null;
    if (!page || page.missing) return "";
    const extract = text(page.extract, 2000);
    if (extract.length <= 1000) return extract;
    const cut = extract.slice(0, 1000);
    return `${cut.slice(0, Math.max(cut.lastIndexOf(". ") + 1, 600))}`.trim();
  }

  return { searchWikipedia, describeTopic, resolveTitles, wikipediaChildren, wikidataChildren, summarize };
}

/** Article links in reading order, with templates, references and reference sections removed. */
export function articleLinks(wikitext) {
  let body = String(wikitext ?? "").replace(/<!--[\s\S]*?-->/gu, "").replace(/<ref[^>]*\/>/giu, "").replace(/<ref[\s\S]*?<\/ref>/giu, "");
  for (let pass = 0; pass < 8; pass++) {
    const next = body.replace(/\{\{[^{}]*\}\}/gu, "");
    if (next === body) break;
    body = next;
  }
  body = body.replace(/\{\|[\s\S]*?\|\}/gu, "");
  const kept = [];
  let skipping = false;
  for (const line of body.split("\n")) {
    const heading = /^==+\s*(.+?)\s*==+\s*$/u.exec(line);
    if (heading) skipping = SKIPPED_SECTIONS.test(heading[1]);
    if (!skipping) kept.push(line);
  }
  const titles = [];
  for (const match of kept.join("\n").matchAll(/\[\[([^\]|#[\n]+)(?:#[^\]|\n]*)?(?:\|[^\]\n]*)?\]\]/gu)) {
    const title = match[1].trim().replace(/_/gu, " ");
    if (!title || title.includes(":")) continue;
    titles.push(title[0].toLocaleUpperCase("en-US") + title.slice(1));
  }
  return [...new Map(titles.map((title) => [titleKey(title), title])).values()];
}

function uniqueChildren(children, topic) {
  const seenIds = new Set(topic.wikidataId ? [topic.wikidataId] : []);
  const seenLabels = new Set([titleKey(topic.label)]);
  return children.filter((child) => {
    const key = titleKey(child.label);
    if ((child.wikidataId && seenIds.has(child.wikidataId)) || seenLabels.has(key)) return false;
    if (child.wikidataId) seenIds.add(child.wikidataId);
    seenLabels.add(key);
    return true;
  });
}
