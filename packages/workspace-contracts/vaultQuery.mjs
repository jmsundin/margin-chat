/**
 * Vault search queries, written the way Obsidian's search reads them.
 *
 *   meeting work          both words, anywhere in the document (not the same line)
 *   meeting OR work       either word
 *   "star wars"           the exact phrase
 *   meeting -work         meeting, but not work
 *   (a OR b) c            parentheses group
 *   /\d{4}-\d{2}/         a JavaScript regular expression
 *   file:  path:  content:  tag:  line:  block:  section:  task:  task-todo:  task-done:
 *   match-case:  ignore-case:  [property]  [property:value]  [property:>5]
 *
 * Words match any part of a word ("cat" finds "category"), ignoring case and
 * accents ("cafe" finds "Café") unless Match case is on. A plain word matches the document's name or its text.
 * Shared by the browser and the server so both read a query the same way.
 */

const FIELD_OPERATORS = new Set(["file", "path", "content", "tag"]);
const SCOPE_OPERATORS = new Set(["line", "block", "section", "task", "task-todo", "task-done"]);
const CASE_OPERATORS = new Set(["match-case", "ignore-case"]);
const MAX_LENGTH = 2000;
const MAX_RANGES = 500;

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");

const foldedChars = new Map();
/**
 * Lowercase without accents, one character for one, so a place in the folded
 * text is the same place in the original.
 */
export function foldVaultText(text) {
  if (!text) return "";
  // Plain ASCII, the common case, folds by lowercasing alone.
  if (!/[^\u0000-\u007f]/u.test(text)) return text.toLowerCase();
  let folded = "";
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    let value = foldedChars.get(char);
    if (value === undefined) {
      const plain = char.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
      value = plain.length === 1 ? plain : char.toLowerCase().length === 1 ? char.toLowerCase() : char;
      foldedChars.set(char, value);
    }
    folded += value;
  }
  return folded;
}
const ALL = Object.freeze({ type: "all" });

/** Parses a query. Never throws: a broken regular expression becomes plain text. */
export function parseVaultQuery(text, { matchCase = false } = {}) {
  const source = typeof text === "string" ? text.slice(0, MAX_LENGTH) : "";
  let at = 0;
  const peek = () => source[at];
  const atEnd = () => at >= source.length;
  const skipSpace = () => { while (!atEnd() && /\s/u.test(source[at])) at++; };
  const isBoundary = (index) => index >= source.length || /[\s()]/u.test(source[index]);

  const leaf = (field, value, options, kind) => {
    const caseSensitive = options.caseSensitive ?? matchCase;
    if (kind === "regex") {
      try {
        return { type: "text", field, text: value, regex: true, caseSensitive, pattern: new RegExp(value, caseSensitive ? "u" : "iu") };
      } catch {
        try { return { type: "text", field, text: value, regex: true, caseSensitive, pattern: new RegExp(value, caseSensitive ? "" : "i") }; } catch { /* plain text below */ }
        value = `/${value}/`;
      }
    }
    if (!value) return ALL;
    return { type: "text", field, text: value, phrase: kind === "phrase", caseSensitive,
      pattern: new RegExp(escapeRegExp(value), caseSensitive ? "u" : "iu"), folded: caseSensitive ? null : foldVaultText(value) };
  };

  function readQuoted() {
    at++; // opening quote
    let value = "";
    while (!atEnd() && peek() !== "\"") {
      if (peek() === "\\" && (source[at + 1] === "\"" || source[at + 1] === "\\")) { value += source[at + 1]; at += 2; continue; }
      value += source[at++];
    }
    if (peek() === "\"") at++;
    return value;
  }

  /** `/…/` when a closing slash ends a token; otherwise null and nothing is read. */
  function readRegex() {
    for (let index = at + 1; index < source.length; index++) {
      if (source[index] === "\\") { index++; continue; }
      if (source[index] === "/") {
        if (index === at + 1 || !isBoundary(index + 1)) return null;
        const value = source.slice(at + 1, index);
        at = index + 1;
        return value;
      }
    }
    return null;
  }

  function readWord() {
    const start = at;
    while (!atEnd() && !/[\s()]/u.test(peek())) at++;
    return source.slice(start, at);
  }

  /** What follows an operator: a group, a phrase, a regex or a word. */
  function readValue(field, options) {
    if (peek() === "(") {
      at++;
      const node = parseOr(field, options);
      if (peek() === ")") at++;
      return node;
    }
    if (peek() === "\"") return leaf(field, readQuoted(), options, "phrase");
    if (peek() === "/") {
      const regex = readRegex();
      if (regex !== null) return leaf(field, regex, options, "regex");
    }
    if (atEnd() || /\s/u.test(peek())) return ALL;
    return leaf(field, readWord(), options, "word");
  }

  function readProperty() {
    // `[name]`, `[name:value]`, `[name:null]`, `[name:>5]`; quotes may hold a `]`.
    const start = ++at;
    let depth = 0;
    let quoted = false;
    for (; !atEnd(); at++) {
      const char = peek();
      if (char === "\\" && quoted) { at++; continue; }
      if (char === "\"") quoted = !quoted;
      else if (!quoted && char === "[") depth++;
      else if (!quoted && char === "]") { if (depth === 0) break; depth--; }
    }
    const inner = source.slice(start, at).trim();
    if (peek() === "]") at++;
    const colon = inner.indexOf(":");
    const name = (colon < 0 ? inner : inner.slice(0, colon)).trim().replace(/^"|"$/gu, "");
    if (!name) return ALL;
    if (colon < 0) return { type: "property", name: name.toLowerCase(), value: null };
    const raw = inner.slice(colon + 1).trim();
    if (!raw) return { type: "property", name: name.toLowerCase(), value: null };
    if (raw === "null") return { type: "property", name: name.toLowerCase(), value: { type: "null" } };
    const compare = /^(<=|>=|<|>)\s*(-?\d+(?:\.\d+)?)$/u.exec(raw);
    if (compare) return { type: "property", name: name.toLowerCase(), value: { type: "compare", op: compare[1], number: Number(compare[2]) } };
    return { type: "property", name: name.toLowerCase(), value: parseVaultQuery(raw, { matchCase }).node };
  }

  function parsePrimary(field, options) {
    const char = peek();
    if (char === "(") {
      at++;
      const node = parseOr(field, options);
      if (peek() === ")") at++;
      return node;
    }
    if (char === "\"") return leaf(field, readQuoted(), options, "phrase");
    if (char === "[" && field === "any") return readProperty();
    if (char === "/") {
      const regex = readRegex();
      if (regex !== null) return leaf(field, regex, options, "regex");
    }
    const operator = /^([a-z][a-z-]*):/iu.exec(source.slice(at, at + 16));
    if (operator) {
      const name = operator[1].toLowerCase();
      if (FIELD_OPERATORS.has(name) || SCOPE_OPERATORS.has(name) || CASE_OPERATORS.has(name)) {
        at += operator[0].length;
        if (CASE_OPERATORS.has(name)) return readValue(field, { ...options, caseSensitive: name === "match-case" });
        if (FIELD_OPERATORS.has(name)) return readValue(name, options);
        const item = readValue("content", options);
        return item === ALL ? ALL : { type: "scope", scope: name, item };
      }
    }
    return leaf(field, readWord(), options, "word");
  }

  function parseUnary(field, options) {
    if (peek() === "-" && at + 1 < source.length && !/\s/u.test(source[at + 1])) {
      at++;
      const item = parseUnary(field, options);
      return item === ALL ? ALL : { type: "not", item };
    }
    return parsePrimary(field, options);
  }

  const isOr = () => source.startsWith("OR", at) && isBoundary(at + 2) && (at === 0 || /[\s)]/u.test(source[at - 1]));

  function parseAnd(field, options) {
    const items = [];
    for (;;) {
      skipSpace();
      if (atEnd() || peek() === ")" || isOr()) break;
      const before = at;
      const item = parseUnary(field, options);
      if (at === before) at++; // never stall on a stray character
      if (item !== ALL) items.push(item);
    }
    return items.length === 0 ? ALL : items.length === 1 ? items[0] : { type: "and", items };
  }

  function parseOr(field, options) {
    const branches = [parseAnd(field, options)];
    while (isOr()) {
      at += 2;
      branches.push(parseAnd(field, options));
    }
    const kept = branches.filter((branch) => branch !== ALL);
    // "a OR" while typing reads as "a".
    return kept.length === 0 ? ALL : kept.length === 1 ? kept[0] : { type: "or", items: kept };
  }

  let node = ALL;
  const parts = [];
  // A stray ")" at the top level is skipped rather than ending the query.
  while (!atEnd()) {
    parts.push(parseOr("any", {}));
    if (peek() === ")") at++;
    skipSpace();
  }
  const kept = parts.filter((part) => part !== ALL);
  node = kept.length === 0 ? ALL : kept.length === 1 ? kept[0] : { type: "and", items: kept };
  return { text: source, node, empty: node === ALL };
}

/** True for a query of plain words and phrases only: no operators, OR, exclusions or regex. */
export function isPlainVaultQuery(query) {
  const plain = (node) => node.type === "all" || (node.type === "text" && node.field === "any" && !node.regex)
    || (node.type === "and" && node.items.every(plain));
  return plain(query.node);
}

/** Words every match must contain somewhere in its text or name, lowercased; for a quick first pass such as SQL LIKE. */
export function requiredVaultWords(query) {
  const words = [];
  const walk = (node) => {
    if (node.type === "and") node.items.forEach(walk);
    else if (node.type === "scope") walk(node.item);
    else if (node.type === "text" && !node.regex && (node.field === "any" || node.field === "content")) words.push(node.text.toLowerCase());
  };
  walk(query.node);
  return [...new Set(words)];
}

// Folded texts are kept for the documents searched most recently.
let foldCache = new Map();
function folded(value) {
  let result = foldCache.get(value);
  if (result === undefined) {
    result = foldVaultText(value);
    if (foldCache.size > 20000) foldCache = new Map();
    foldCache.set(value, result);
  }
  return result;
}

function test(leaf, value) {
  if (!value) return false;
  if (leaf.folded) return folded(value).includes(leaf.folded);
  return leaf.pattern.test(value);
}

// Lines, blocks, sections and tasks of a text are read once per text.
const unitCache = new Map();
function unitsOf(text, scope) {
  const key = `${scope}\u0000${text}`;
  let units = unitCache.get(key);
  if (units) return units;
  if (scope === "line") units = text.split(/\r?\n/u);
  else if (scope === "block") units = text.split(/\r?\n[ \t]*\r?\n/u);
  else if (scope === "section") {
    units = [];
    let current = [];
    for (const line of text.split(/\r?\n/u)) {
      if (/^\s{0,3}#{1,6}\s/u.test(line) && current.length) { units.push(current.join("\n")); current = []; }
      current.push(line);
    }
    units.push(current.join("\n"));
  } else {
    units = [];
    for (const line of text.split(/\r?\n/u)) {
      const task = /^\s*(?:[-*+]|\d+[.)])\s+\[(.)\]\s?(.*)$/u.exec(line);
      if (!task) continue;
      const done = task[1] !== " ";
      if (scope === "task" || (scope === "task-done") === done) units.push(task[2]);
    }
  }
  if (unitCache.size > 2000) unitCache.clear();
  // Only long texts are worth keeping; short ones split faster than they look up.
  if (text.length > 400) unitCache.set(key, units);
  return units;
}

const tagPattern = /(?:^|[\s(,;])#([\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*)/gu;
/** `#tags` written in text outside code, without the `#`. */
export function inlineVaultTags(text) {
  if (!text || !text.includes("#")) return [];
  const tags = new Set();
  let fence = null;
  for (const line of text.split(/\r?\n/u)) {
    const marker = /^\s{0,3}(`{3,}|~{3,})/u.exec(line);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length) fence = null;
      continue;
    }
    if (fence || !line.includes("#")) continue;
    for (const match of line.replace(/`[^`]*`/gu, " ").matchAll(tagPattern)) tags.add(match[1]);
  }
  return [...tags];
}

function matchTag(leaf, tags) {
  const wanted = leaf.regex ? null : leaf.text.replace(/^#/u, "").toLowerCase();
  return tags.some((tag) => {
    const value = String(tag).replace(/^#/u, "");
    if (wanted === null) return leaf.pattern.test(value);
    const folded = value.toLowerCase();
    return folded === wanted || folded.startsWith(`${wanted}/`);
  });
}

function propertyValues(value) {
  if (value === null || value === undefined) return [];
  if (Array.isArray(value)) return value.flatMap(propertyValues);
  if (typeof value === "object") return [JSON.stringify(value)];
  return [String(value)];
}

function evaluate(node, doc) {
  switch (node.type) {
    case "all": return true;
    case "and": return node.items.every((item) => evaluate(item, doc));
    case "or": return node.items.some((item) => evaluate(item, doc));
    case "not": return !evaluate(node.item, doc);
    case "scope": return unitsOf(doc.content ?? "", node.scope).some((unit) => evaluate(node.item, { content: unit, tags: doc.tags, properties: doc.properties, title: doc.title, path: doc.path, inUnit: true }));
    case "property": {
      const properties = doc.properties ?? {};
      if (!Object.hasOwn(properties, node.name)) return false;
      const values = propertyValues(properties[node.name]);
      if (node.value === null) return true;
      if (node.value.type === "null") return values.length === 0 || values.every((value) => value === "");
      if (node.value.type === "compare") return values.some((value) => {
        const number = Number(value);
        if (!Number.isFinite(number)) return false;
        const { op, number: limit } = node.value;
        return op === "<" ? number < limit : op === ">" ? number > limit : op === "<=" ? number <= limit : number >= limit;
      });
      return values.some((value) => evaluate(node.value, { content: value, inUnit: true }));
    }
    case "text": {
      switch (node.field) {
        case "file": return test(node, doc.title);
        case "path": return test(node, doc.path ?? doc.title);
        case "content": return test(node, doc.content);
        case "tag": return matchTag(node, doc.tags ?? []);
        // A plain word looks in the name and the text; `path:` reaches the folders or family above.
        default: return doc.inUnit ? test(node, doc.content) : test(node, doc.title) || test(node, doc.content);
      }
    }
    default: return false;
  }
}

/**
 * Whether a document matches. `doc` is `{ title, path?, content, tags?, properties? }`:
 * path is where it sits ("Parent/Child/Title"), tags its frontmatter and inline tags,
 * properties its frontmatter by lowercased name.
 */
export function matchVaultQuery(query, doc) {
  if (query.empty) return true;
  return evaluate(query.node, doc);
}

function positiveLeaves(query, fields) {
  const found = [];
  const walk = (node, negated) => {
    if (node.type === "and" || node.type === "or") node.items.forEach((item) => walk(item, negated));
    else if (node.type === "not") walk(node.item, !negated);
    else if (node.type === "scope") walk(node.item, negated);
    else if (node.type === "text" && !negated && fields.includes(node.field)) found.push(node);
  };
  walk(query.node, false);
  return found;
}

function rangesOf(leaves, text, limit) {
  const ranges = [];
  if (!text) return ranges;
  for (const leaf of leaves) {
    if (leaf.folded) {
      const haystack = folded(text);
      for (let index = haystack.indexOf(leaf.folded); index >= 0 && ranges.length < limit; index = haystack.indexOf(leaf.folded, index + leaf.folded.length)) {
        ranges.push({ start: index, end: index + leaf.folded.length });
      }
      continue;
    }
    const pattern = new RegExp(leaf.pattern.source, leaf.pattern.flags.includes("g") ? leaf.pattern.flags : `${leaf.pattern.flags}g`);
    for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
      if (match[0].length === 0) { pattern.lastIndex++; continue; }
      ranges.push({ start: match.index, end: match.index + match[0].length });
      if (ranges.length >= limit) break;
    }
  }
  ranges.sort((a, b) => a.start - b.start || b.end - a.end);
  // Overlapping matches ("cat" inside "category") read as one.
  const merged = [];
  for (const range of ranges) {
    const last = merged.at(-1);
    if (last && range.start <= last.end) last.end = Math.max(last.end, range.end);
    else merged.push({ ...range });
  }
  return merged;
}

/** Where the query's wanted words sit in a document's text, merged and in order. */
export function vaultQueryTextRanges(query, text, limit = MAX_RANGES) {
  if (query.empty) return [];
  return rangesOf(positiveLeaves(query, ["any", "content"]), text, limit);
}

/** Where the query's wanted words sit in a document's name. */
export function vaultQueryTitleRanges(query, title) {
  if (query.empty) return [];
  return rangesOf(positiveLeaves(query, ["any", "file", "path"]), title, 50);
}

/** The plain words and phrases to light in a preview. */
export function vaultQueryHighlightWords(query) {
  return [...new Set(positiveLeaves(query, ["any", "content", "file", "path"]).filter((leaf) => !leaf.regex).map((leaf) => leaf.text))];
}

const FIELD_WORDS = { any: "", file: "in the name ", path: "in the path ", content: "in the text ", tag: "" };
const SCOPE_WORDS = { line: "on one line", block: "in one block", section: "in one section", task: "in one task", "task-todo": "in one open task", "task-done": "in one done task" };

function explainNode(node, inScope = false) {
  const part = (item) => item.type === "and" || item.type === "or" ? `(${explainNode(item, inScope)})` : explainNode(item, inScope);
  switch (node.type) {
    case "all": return "everything";
    case "text": {
      if (node.field === "tag") return `tag #${node.text.replace(/^#/u, "")}`;
      const what = node.regex ? `text matching /${node.text}/` : node.phrase ? `the exact phrase “${node.text}”` : `“${node.text}”`;
      return `${what} ${inScope ? "" : FIELD_WORDS[node.field] ?? ""}${node.caseSensitive ? "(same capitals) " : ""}`.trim();
    }
    case "and": return node.items.map((item) => item.type === "or" ? `(${explainNode(item, inScope)})` : explainNode(item, inScope)).join(" and ");
    case "or": return node.items.map((item) => item.type === "and" ? `(${explainNode(item, inScope)})` : explainNode(item, inScope)).join(" or ");
    case "not": return `not ${part(node.item)}`;
    case "scope": return `${node.item.type === "text" ? explainNode(node.item, true) : `(${explainNode(node.item, true)})`} ${SCOPE_WORDS[node.scope]}`;
    case "property": {
      if (node.value === null) return `a “${node.name}” property`;
      if (node.value.type === "null") return `an empty “${node.name}” property`;
      if (node.value.type === "compare") return `“${node.name}” ${node.value.op} ${node.value.number}`;
      return `“${node.name}” property with ${explainNode(node.value, true)}`;
    }
    default: return "";
  }
}

/** A plain-English reading of the query, like Obsidian's "Explain search term". */
export function explainVaultQuery(query) {
  if (query.empty) return "";
  return `Documents with ${explainNode(query.node)}.`;
}
