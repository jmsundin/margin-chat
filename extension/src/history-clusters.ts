import { savedTabKey, savedTabUrl } from "@margin-chat/capture-contracts";

/**
 * Browsing history as topics. Everything here runs in the extension on this computer: pages are
 * compared by the words in their titles and addresses, so no history is sent anywhere to be grouped.
 */
export interface HistoryPage {
  url: string;
  title: string;
  host: string;
  visits: number;
  lastVisit: number;
}
export interface HistoryTopic {
  id: string;
  label: string;
  /** A topic found by meaning, one site's pages, or what fitted neither. */
  kind: "topic" | "site" | "rest";
  /** Most visited first. */
  pages: HistoryPage[];
}

const DAY_MS = 86_400_000;
/** Comparing more than this many pages would make the page slow to open. */
const MAX_PAGES = 1500;
const MAX_TOPICS = 36;
const MIN_TOPIC = 3;
/** How alike two pages (then two groups) must be to join, as a cosine of word weights. */
const JOIN = 0.24;
const ATTACH = 0.18;
/** A word on most of a site's pages is the site's name, not what a page is about. */
const BOILERPLATE_SHARE = 0.6;

const TRACKING = /^(utm_.+|fbclid|gclid|gbraid|wbraid|msclkid|mc_[ce]id|igshid|si|ref|ref_src|spm|_hs.+)$/iu;
const SEARCH_HOSTS = /^(www\.)?(google\.[a-z.]+|bing\.com|duckduckgo\.com|search\.brave\.com|kagi\.com|ecosia\.org|search\.yahoo\.com)$/iu;
const STOP = new Set(("the and for with from your you our are was were has have had not but all any can how what when where which who why will "
  + "this that these those its into out about over under than then them they their there here just more most new now get got use using used one two "
  + "via per off may might should would could does did doing done been being also very only own same such too com org net www http https html htm php "
  + "index home page pages login sign welcome official site website online free best top search google results untitled loading pull request issue comment "
  + "que los las una por para con del como más der die das und ist les des une est pour dans sur").split(" "));

const stem = (word: string) => word.length > 5 && word.endsWith("ies") ? `${word.slice(0, -3)}y`
  : word.length > 3 && word.endsWith("s") && !/(ss|us|is|os)$/u.test(word) ? word.slice(0, -1) : word;

function words(text: string): [string, string][] {
  return (text.match(/[\p{L}\p{N}][\p{L}\p{N}+#'’-]*/gu) ?? []).flatMap((raw): [string, string][] => {
    const word = raw.replace(/['’]s$/u, "").replace(/^[-'’]+|[-'’]+$/gu, "");
    const lower = word.toLocaleLowerCase();
    if (lower.length < 2 || lower.length > 30 || STOP.has(lower) || /^\d+$/u.test(lower) || (lower.length < 3 && !/^(ai|ui|ux|vr|c#|go)$/u.test(lower))) return [];
    // Ids in addresses ("a8f3c1…") say nothing about the page.
    if (/\d/u.test(lower) && lower.length > 8) return [];
    return [[stem(lower), word]];
  });
}

/** The same page reached through different campaign links is one page. */
export function cleanHistoryUrl(value: unknown): string | null {
  const saved = savedTabUrl(value);
  if (!saved) return null;
  const url = new URL(saved);
  for (const name of [...url.searchParams.keys()]) if (TRACKING.test(name)) url.searchParams.delete(name);
  return savedTabUrl(savedTabKey(url.href));
}

export const siteName = (host: string) => host.replace(/^www\./u, "");
export const isSearchPage = (url: string) => { const { host, pathname } = new URL(url); return SEARCH_HOSTS.test(host) && /^\/(search|$)/u.test(pathname); };

export function readHistoryPages(items: readonly { url?: string; title?: string; visitCount?: number; lastVisitTime?: number }[]): HistoryPage[] {
  const pages = new Map<string, HistoryPage>();
  for (const item of items) {
    const url = cleanHistoryUrl(item.url);
    if (!url) continue;
    const host = new URL(url).hostname;
    const title = (item.title ?? "").replace(/\s+/gu, " ").trim();
    // Web apps give every view its own address but one title; list those once.
    const key = title ? `${host}\n${title}` : url;
    const page = { url, title: title || siteName(host) + new URL(url).pathname.replace(/\/$/u, ""), host, visits: Math.max(1, item.visitCount ?? 1), lastVisit: item.lastVisitTime ?? 0 };
    const known = pages.get(key);
    if (!known) pages.set(key, page);
    else pages.set(key, { ...(page.lastVisit > known.lastVisit ? page : known), visits: known.visits + page.visits });
  }
  return [...pages.values()];
}

interface Group { pages: number[]; sum: Map<string, number>; norm: number }
const normOf = (weights: Map<string, number>) => { let sum = 0; for (const value of weights.values()) sum += value * value; return Math.sqrt(sum); };
function cosine(left: Group, right: Group) {
  if (!left.norm || !right.norm) return 0;
  const [small, large] = left.sum.size < right.sum.size ? [left, right] : [right, left];
  let dot = 0;
  for (const [term, value] of small.sum) dot += value * (large.sum.get(term) ?? 0);
  return dot / (left.norm * right.norm);
}
function merge(left: Group, right: Group): Group {
  const sum = new Map(left.sum);
  for (const [term, value] of right.sum) sum.set(term, (sum.get(term) ?? 0) + value);
  return { pages: [...left.pages, ...right.pages], sum, norm: normOf(sum) };
}

export function clusterHistory(all: readonly HistoryPage[], now = Date.now()): HistoryTopic[] {
  const strength = (page: HistoryPage) => Math.log2(1 + page.visits) + Math.max(0, 1 - (now - page.lastVisit) / (90 * DAY_MS));
  const pages = [...all].sort((a, b) => strength(b) - strength(a) || a.url.localeCompare(b.url)).slice(0, MAX_PAGES);
  const shown = new Map<string, Map<string, number>>();
  const hostPages = new Map<string, number>();
  const hostTerms = new Map<string, number>();
  const frequency = new Map<string, number>();
  const counts = pages.map((page) => {
    const url = new URL(page.url);
    const path = decodeURIComponentSafe(url.pathname).replace(/[-_/.]+/gu, " ");
    const title = isSearchPage(page.url) ? page.title.replace(/\s[-–|]\s[^-–|]*$/u, "") : page.title;
    const found = new Map<string, number>();
    for (const [term, word] of words(title)) {
      found.set(term, (found.get(term) ?? 0) + 1);
      const forms = shown.get(term) ?? new Map<string, number>();
      forms.set(word, (forms.get(word) ?? 0) + 1);
      shown.set(term, forms);
    }
    // Words only in the address help match pages with short titles, at a lower weight.
    for (const [term] of words(path)) if (!found.has(term)) found.set(term, 0.4);
    hostPages.set(page.host, (hostPages.get(page.host) ?? 0) + 1);
    for (const term of found.keys()) {
      frequency.set(term, (frequency.get(term) ?? 0) + 1);
      hostTerms.set(`${page.host}\n${term}`, (hostTerms.get(`${page.host}\n${term}`) ?? 0) + 1);
    }
    return found;
  });
  const singles: Group[] = counts.map((found, index) => {
    const { host } = pages[index];
    const onHost = hostPages.get(host)!;
    const sum = new Map<string, number>();
    for (const [term, count] of found) {
      const seen = frequency.get(term)!;
      if (seen < 2) continue;
      const boilerplate = onHost >= 4 && hostTerms.get(`${host}\n${term}`)! / onHost >= BOILERPLATE_SHARE;
      sum.set(term, Math.min(2, count) * Math.log(1 + pages.length / seen) * (boilerplate ? 0.12 : 1));
    }
    const norm = normOf(sum);
    // Being on the same site is a weak hint, never enough by itself.
    if (norm) sum.set(`site:${host}`, norm * 0.3);
    return { pages: [index], sum, norm: normOf(sum) };
  });

  // Closest pairs first; two groups join only while their middles stay close, so topics don't chain.
  const byTerm = new Map<string, number[]>();
  singles.forEach((single, index) => { for (const term of single.sum.keys()) {
    if (term.startsWith("site:") || frequency.get(term)! > Math.max(40, pages.length * 0.12)) continue;
    byTerm.set(term, [...(byTerm.get(term) ?? []), index]);
  } });
  const compared = new Set<number>();
  const pairs: [number, number, number][] = [];
  for (const members of byTerm.values()) for (let i = 0; i < members.length; i += 1) for (let j = i + 1; j < members.length; j += 1) {
    const id = members[i] * pages.length + members[j];
    if (compared.has(id)) continue;
    compared.add(id);
    const score = cosine(singles[members[i]], singles[members[j]]);
    if (score >= JOIN) pairs.push([score, members[i], members[j]]);
  }
  pairs.sort((a, b) => b[0] - a[0] || a[1] - b[1] || a[2] - b[2]);
  const groupOf = singles.slice();
  for (const [, left, right] of pairs) {
    const a = groupOf[left], b = groupOf[right];
    if (a === b || cosine(a, b) < JOIN) continue;
    const joined = merge(a, b);
    for (const index of joined.pages) groupOf[index] = joined;
  }

  let topics = [...new Set(groupOf)].filter((group) => group.pages.length >= MIN_TOPIC);
  const loose: number[] = [];
  const joining = new Map<Group, number[]>();
  for (const [index, group] of groupOf.entries()) {
    if (group.pages.length >= MIN_TOPIC) continue;
    let best: Group | null = null, score = ATTACH;
    for (const topic of topics) { const next = cosine(singles[index], topic); if (next > score) { best = topic; score = next; } }
    if (best) joining.set(best, [...(joining.get(best) ?? []), index]); else loose.push(index);
  }
  topics = topics.map((topic) => (joining.get(topic) ?? []).reduce((group, index) => merge(group, singles[index]), topic));

  const weight = (indexes: readonly number[]) => indexes.reduce((sum, index) => sum + strength(pages[index]), 0);
  const listed = (indexes: readonly number[]) => indexes.map((index) => pages[index]).sort((a, b) => b.visits - a.visits || b.lastVisit - a.lastVisit);
  const sites = new Map<string, number[]>();
  for (const index of loose) sites.set(pages[index].host, [...(sites.get(pages[index].host) ?? []), index]);
  const found: { topic: HistoryTopic; indexes: number[] }[] = topics.map((group) => ({
    indexes: group.pages, topic: { id: "", label: labelOf(group, pages, shown), kind: "topic", pages: listed(group.pages) },
  }));
  const rest: number[] = [];
  for (const [host, indexes] of sites) {
    if (indexes.length < MIN_TOPIC) rest.push(...indexes);
    else found.push({ indexes, topic: { id: "", label: siteName(host), kind: "site", pages: listed(indexes) } });
  }
  found.sort((a, b) => weight(b.indexes) - weight(a.indexes) || a.topic.label.localeCompare(b.topic.label));
  for (const extra of found.splice(MAX_TOPICS)) rest.push(...extra.indexes);
  const result = found.map(({ topic }, index) => ({ ...topic, id: `topic-${index}` }));
  if (rest.length) result.push({ id: "rest", label: "Everything else", kind: "rest", pages: listed(rest) });
  return result;
}

function labelOf(group: Group, pages: readonly HistoryPage[], shown: ReadonlyMap<string, Map<string, number>>): string {
  const inGroup = (term: string) => group.pages.reduce((count, index) => count + (words(pages[index].title).some(([item]) => item === term) ? 1 : 0), 0);
  const ranked = [...group.sum].filter(([term]) => shown.has(term)).sort((a, b) => b[1] - a[1]).slice(0, 12)
    .map(([term, value]) => [term, value * inGroup(term) / group.pages.length] as const).sort((a, b) => b[1] - a[1]);
  const top = ranked.filter(([, value], index) => index === 0 || value >= ranked[0][1] * 0.35).slice(0, 3).map(([term]) => term);
  const named = (term: string) => {
    const word = [...shown.get(term)!].sort((a, b) => b[1] - a[1])[0][0];
    return word === word.toLocaleLowerCase() ? word.charAt(0).toLocaleUpperCase() + word.slice(1) : word;
  };
  // Words that mostly come together are one name: "Claude Code", not "Claude, Code".
  const together = (first: string, second: string) => group.pages.filter((index) => {
    const terms = words(pages[index].title).map(([term]) => term);
    return terms.some((term, at) => term === first && terms[at + 1] === second);
  }).length * 2 >= group.pages.length;
  const [first, second, ...others] = top;
  if (second) {
    const pair = together(first, second) ? [first, second] : together(second, first) ? [second, first] : null;
    if (pair) return [pair.map(named).join(" "), ...others.map(named)].join(", ");
  }
  if (first) return top.map(named).join(", ");
  return siteName(pages[group.pages[0]].host);
}

function decodeURIComponentSafe(value: string) { try { return decodeURIComponent(value); } catch { return value; } }

export interface Circle { x: number; y: number; r: number }
/** Circles placed largest first, each as near the middle as it fits; `aspect` widens the result to suit the space. */
export function packCircles(radii: readonly number[], aspect = 1.5, gap = 8): Circle[] {
  const order = radii.map((r, index) => ({ r, index })).sort((a, b) => b.r - a.r || a.index - b.index);
  const placed: Circle[] = [];
  const result: Circle[] = new Array(radii.length);
  for (const { r, index } of order) {
    let circle: Circle = { x: 0, y: 0, r };
    for (let step = 0; placed.some((other) => Math.hypot(other.x - circle.x, other.y - circle.y) < other.r + r + gap); step += 1) {
      const angle = step * 0.35, distance = 3 * angle;
      circle = { x: Math.cos(angle) * distance * aspect, y: Math.sin(angle) * distance, r };
    }
    placed.push(circle);
    result[index] = circle;
  }
  return result;
}

const PRIVATE_WORDS = /(^|[\/._-])(log-?in|sign-?in|sign-?up|logout|auth|oauth2?|sso|password|checkout|payment|billing|bank(ing)?|verify|reset)([\/._-]|$)/iu;
const SECRET_PARAMETER = /(token|secret|password|passwd|signature|session|api_?key|auth|otp|^code$|^sig$|^key$)/iu;
/** Pages never saved without being asked: sign-in, payment and account steps, links holding a key, local servers. */
export function isPrivatePage(value: string): boolean {
  const url = new URL(value);
  if (PRIVATE_WORDS.test(url.hostname) || PRIVATE_WORDS.test(url.pathname)) return true;
  if ([...url.searchParams.keys(), ...new URLSearchParams(url.hash.slice(1)).keys()].some((name) => SECRET_PARAMETER.test(name))) return true;
  return !url.hostname.includes(".") || /^(\d+\.){3}\d+$/u.test(url.hostname) || /\.(local|internal|lan)$/u.test(url.hostname) || url.hostname.startsWith("[");
}

/** Quiet for this long before a page counts as forgotten. */
export const FORGOTTEN_AFTER_DAYS = 7;
/** Pages worth bringing back, best first: read more than once, then left alone. Front pages and searches are habits, not reading. */
export function forgottenPages(pages: readonly HistoryPage[], now = Date.now()): HistoryPage[] {
  return pages.filter((page) => page.visits >= 3 && now - page.lastVisit >= FORGOTTEN_AFTER_DAYS * DAY_MS
    && new URL(page.url).pathname.length > 1 && !isSearchPage(page.url) && !isPrivatePage(page.url))
    .sort((a, b) => b.visits - a.visits || b.lastVisit - a.lastVisit);
}
