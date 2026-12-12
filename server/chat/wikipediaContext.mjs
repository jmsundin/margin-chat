/**
 * Wikipedia articles for an answer from search, so what the user's vault lacks
 * can come from a public source, cited as [Wiki N]. Runs on the server: only
 * the question's key words go to Wikipedia, never vault text.
 */

const USER_AGENT = "MarginChat/1.0 (https://www.marginchat.com)";
const API = "https://en.wikipedia.org/w/api.php";
/** Articles given to one answer. */
export const WIKIPEDIA_ARTICLES = 3;
/** Characters of each article's opening section. */
const EXTRACT_CHARACTERS = 1_800;
const QUERY_WORDS = 8;
const TIMEOUT_MS = 5_000;

const STOPWORDS = new Set(("a an the and or but of to in on at by for with from into about as is are was were be been being do does did "
  + "how why what which who whom whose when where can could would should will shall may might must has have had having "
  + "i me my mine we our you your he she it its they them their this that these those there here than then so if not no "
  + "any some all more most much many very just also only tell explain describe give show please know find get "
  + "between vs versus does doing done make makes made use used using work works").split(" "));

const clean = (value, maximum) => typeof value === "string" ? value.replace(/\s+/gu, " ").trim().slice(0, maximum) : "";

/** The question's key words for Wikipedia's search box, in order, without question words or filler. */
export function wikipediaQuery(question) {
  const words = String(question ?? "").replace(/[^\p{L}\p{N}'\- ]+/gu, " ").split(/\s+/u)
    .map((word) => word.replace(/^['-]+|['-]+$/gu, ""))
    .filter((word) => word.length > 1 && !STOPWORDS.has(word.toLocaleLowerCase("en-US")));
  return [...new Map(words.map((word) => [word.toLocaleLowerCase("en-US"), word])).values()].slice(0, QUERY_WORDS).join(" ");
}

/** The longest few words of a query, for a second try when every word together finds nothing. */
const shorterQuery = (query) => query.split(" ").map((word, index) => ({ word, index })).sort((a, b) => b.word.length - a.word.length)
  .slice(0, 3).sort((a, b) => a.index - b.index).map(({ word }) => word).join(" ");

export const wikipediaUrl = (title) => `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /gu, "_"))}`;

/**
 * Up to `limit` articles for `question`: each one's title, address and opening
 * section as plain text. An empty list when nothing matches; throws only when
 * Wikipedia can't be reached, which callers treat as "no articles".
 */
export async function findWikipediaArticles({ question, signal, fetchImpl = globalThis.fetch, limit = WIKIPEDIA_ARTICLES }) {
  const query = wikipediaQuery(question);
  if (!query) return [];
  const combined = signal ? AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]) : AbortSignal.timeout(TIMEOUT_MS);
  const get = async (params) => {
    const url = new URL(API);
    url.search = new URLSearchParams({ format: "json", formatversion: "2", action: "query", ...params }).toString();
    const response = await fetchImpl(url, { signal: combined, headers: { Accept: "application/json", "User-Agent": USER_AGENT } });
    if (!response.ok) throw new Error(`Wikipedia answered ${response.status}`);
    return response.json();
  };
  const search = async (text) => {
    const data = await get({ list: "search", srsearch: text, srlimit: String(limit), srnamespace: "0", srprop: "" });
    return (Array.isArray(data?.query?.search) ? data.query.search : []).map((hit) => clean(hit?.title, 250)).filter(Boolean);
  };
  let titles = await search(query);
  const fewer = shorterQuery(query);
  if (!titles.length && fewer && fewer !== query) titles = await search(fewer);
  if (!titles.length) return [];
  const data = await get({ prop: "extracts|pageprops", titles: titles.join("|"), exintro: "1", explaintext: "1",
    exchars: String(EXTRACT_CHARACTERS), exlimit: String(titles.length), ppprop: "disambiguation", redirects: "1" });
  const pages = new Map((Array.isArray(data?.query?.pages) ? data.query.pages : []).map((page) => [page?.title, page]));
  return titles.map((title) => pages.get(title)).filter((page) => page && !page.missing && !("disambiguation" in (page.pageprops ?? {})))
    .map((page) => ({ title: clean(page.title, 250), url: wikipediaUrl(clean(page.title, 250)), text: clean(page.extract, EXTRACT_CHARACTERS) }))
    .filter((article) => article.text.length >= 80);
}
