import { savedTabKey } from "@margin-chat/capture-contracts";
import { clusterHistory, packCircles, readHistoryPages, siteName, type HistoryPage, type HistoryTopic } from "./history-clusters";
import { errorText } from "./network";
import {
  FORGOTTEN_DAY_CHOICES, TAB_PERMISSIONS, allTabsHeading, forgottenTabs, hasTabAccess, keepForgotten, localDay, readOpenTabs, readRemembered,
  readTabPreferences, savePages, saveTabPreferences, type OpenTab,
} from "./saved-tabs";
import { getSettings, trustedStorage, type ConnectionSettings } from "./storage";
import { syncExtensionPageTheme } from "./theme";

syncExtensionPageTheme(document);
const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const DAY_MS = 86_400_000;
const RANGE_KEY = "historyRangeDays";
const OFFLINE = "Could not reach Margin Chat. Your tabs are still open; try again when you're online.";
const MAX_SHOWN = 200;
const plural = (count: number, one: string) => `${count.toLocaleString()} ${count === 1 ? one : `${one}s`}`;
let settings: ConnectionSettings | null = null;
let documentId: string | null = null;
let topics: HistoryTopic[] = [];
let selected: string | null = null;
let days = 30;
let busy = false;

interface NoticeAction { label: string; run(): void | Promise<void> }
function notify(text: string, actions: NoticeAction[] = [], error = false) {
  el("notice").hidden = !text;
  el("notice").className = error ? "error" : "";
  el("notice-text").textContent = text;
  el("notice-actions").replaceChildren(...actions.map(({ label, run }) => {
    const button = document.createElement("button");
    button.type = "button"; button.textContent = label;
    button.addEventListener("click", () => { void Promise.resolve(run()).catch((failure) => notify(errorText(failure, OFFLINE), [], true)); });
    return button;
  }));
}
const openSettings = () => chrome.runtime.openOptionsPage();

function ago(time: number) {
  const elapsed = Math.round((Date.parse(localDay(Date.now())) - Date.parse(localDay(time))) / DAY_MS);
  return elapsed <= 0 ? "today" : elapsed === 1 ? "yesterday" : elapsed < 14 ? `${elapsed} days ago` : elapsed < 60 ? `${Math.round(elapsed / 7)} weeks ago` : `${Math.round(elapsed / 30)} months ago`;
}

function pageItem(page: { url: string; title: string }, detail: string, open?: () => void) {
  const item = document.createElement("li"), link = document.createElement("a"), icon = document.createElement("img"), title = document.createElement("strong"), line = document.createElement("span");
  link.href = page.url; link.target = "_blank"; link.rel = "noopener noreferrer"; link.title = page.title;
  icon.alt = ""; icon.loading = "lazy";
  icon.src = `${chrome.runtime.getURL("_favicon/")}?pageUrl=${encodeURIComponent(page.url)}&size=32`;
  title.textContent = page.title;
  line.textContent = `${siteName(new URL(page.url).hostname)} · ${detail}`;
  if (open) link.addEventListener("click", (event) => { if (!event.metaKey && !event.ctrlKey) { event.preventDefault(); open(); } });
  link.append(icon, title, line); item.append(link);
  return item;
}

function showTopic(id: string | null, focus = false) {
  selected = id;
  const topic = topics.find((item) => item.id === id);
  document.querySelectorAll(".topic").forEach((node) => node.setAttribute("aria-pressed", String((node as SVGElement).dataset.topic === id)));
  el("detail").hidden = !topic;
  el("come-back").hidden = !!topic;
  if (!topic) return;
  el("detail-title").textContent = topic.label;
  el("keep-topic").hidden = topic.kind === "rest";
  el("detail-pages").replaceChildren(...topic.pages.slice(0, MAX_SHOWN).map((page) => pageItem(page, `${plural(page.visits, "visit")} · ${ago(page.lastVisit)}`)));
  if (focus) el("detail-title").focus();
}

const svg = (name: string, attributes: Record<string, string | number>) => {
  const node = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  return node;
};
const MAX_DOTS = 90;
/** Evenly spread places inside a circle, nearest the middle first, leaving the name in the middle clear. */
function dotPlaces(count: number, r: number, halfWidth: number, halfHeight: number) {
  for (let slots = count; ; slots += Math.max(1, Math.ceil(count / 10))) {
    const spread = r / Math.sqrt(slots), places: { x: number; y: number }[] = [];
    for (let index = 0; index < slots; index += 1) {
      const distance = spread * Math.sqrt(index + .5), angle = index * 2.39996;
      const x = Math.cos(angle) * distance, y = Math.sin(angle) * distance;
      // The page count under the name makes the clear space a little deeper below.
      if (Math.abs(x) > halfWidth || y < 6 - halfHeight || y > halfHeight + 6) places.push({ x, y });
    }
    if (places.length >= count || slots > 2000) return { spread, places: places.length >= count ? places : [...places, ...Array.from({ length: count - places.length }, () => ({ x: 0, y: r }))] };
  }
}
/** A dot for each page around the topic's name, the most visited nearest the middle. */
function drawTopic(topic: HistoryTopic, r: number, now: number) {
  const group = svg("g", { class: "topic", role: "button", tabindex: 0, "aria-pressed": "false", "aria-label": `${topic.label}, ${plural(topic.pages.length, "page")}` });
  (group as SVGElement).dataset.topic = topic.id;
  group.append(svg("circle", { r }));
  const lines = wrapLabel(topic.label, Math.max(9, Math.floor((r * 2 - 14) / 7.2)));
  const dots = topic.pages.slice(0, MAX_DOTS);
  const { places, spread } = dotPlaces(dots.length, r - 9, Math.max(8, ...lines.map((line) => line.length)) * 3.8 + 8, lines.length * 8 + 18);
  dots.forEach((page, index) => {
    const dot = svg("circle", { class: "dot", cx: places[index].x.toFixed(1), cy: places[index].y.toFixed(1),
      r: Math.min(6, spread * .6, 1.8 + Math.log2(1 + page.visits) * .7).toFixed(2), opacity: (.18 + .72 * Math.max(0, 1 - (now - page.lastVisit) / (Math.min(days, 45) * DAY_MS))).toFixed(2) });
    const title = svg("title", {}); title.textContent = page.title; dot.append(title); group.append(dot);
  });
  lines.forEach((line, index) => { const text = svg("text", { y: (index - (lines.length - 1) / 2) * 16 }); text.textContent = line; group.append(text); });
  const count = svg("text", { class: "count", y: ((lines.length - 1) / 2) * 16 + 16 }); count.textContent = plural(topic.pages.length, "page"); group.append(count);
  const choose = () => showTopic(selected === topic.id ? null : topic.id);
  group.addEventListener("click", choose);
  group.addEventListener("keydown", (event) => { if ((event as KeyboardEvent).key === "Enter" || (event as KeyboardEvent).key === " ") { event.preventDefault(); showTopic(topic.id, true); } });
  return group;
}
function wrapLabel(label: string, width: number): string[] {
  const lines: string[] = [];
  for (const word of label.split(" ")) {
    const last = lines.at(-1);
    if (last !== undefined && `${last} ${word}`.length <= width) lines[lines.length - 1] = `${last} ${word}`; else lines.push(word);
  }
  const shown = lines.slice(0, 3).map((line) => line.length > width + 2 ? `${line.slice(0, width)}…` : line);
  if (lines.length > 3) shown[2] = `${shown[2].replace(/,$/u, "")}…`;
  return shown;
}
function drawMap() {
  const now = Date.now(), space = el("topics");
  if (!topics.length) {
    const empty = document.createElement("p"); empty.className = "map-empty"; empty.textContent = "No browsing history in this time.";
    space.replaceChildren(empty); return;
  }
  const aspect = Math.min(2.2, Math.max(.7, space.clientWidth / Math.max(1, space.clientHeight)));
  const circles = packCircles(topics.map((topic) => Math.min(130, 34 + Math.sqrt(topic.pages.length) * 8)), aspect);
  const left = Math.min(...circles.map((c) => c.x - c.r)), right = Math.max(...circles.map((c) => c.x + c.r));
  const top = Math.min(...circles.map((c) => c.y - c.r)), bottom = Math.max(...circles.map((c) => c.y + c.r));
  const root = svg("svg", { viewBox: `${left - 8} ${top - 8} ${right - left + 16} ${bottom - top + 16}`, role: "group", "aria-label": "Topics in your history" });
  topics.forEach((topic, index) => { const group = drawTopic(topic, circles[index].r, now); group.setAttribute("transform", `translate(${circles[index].x.toFixed(1)} ${circles[index].y.toFixed(1)})`); root.append(group); });
  space.replaceChildren(root);
}

async function showHistory() {
  document.querySelectorAll<HTMLButtonElement>("[data-days]").forEach((button) => button.setAttribute("aria-pressed", String(Number(button.dataset.days) === days)));
  const wanted = days;
  const items = await chrome.history.search({ text: "", startTime: Date.now() - days * DAY_MS, maxResults: 10_000 });
  if (wanted !== days) return;
  const pages: HistoryPage[] = readHistoryPages(items);
  topics = clusterHistory(pages);
  el("map-summary").textContent = `${plural(topics.reduce((sum, topic) => sum + topic.pages.length, 0), "page")} in ${plural(topics.filter((topic) => topic.kind !== "rest").length, "topic")}. Grouped on this computer.`;
  drawMap();
  showTopic(null);
}

async function showComeBack() {
  const { days: waiting } = await readTabPreferences();
  const open = await readOpenTabs();
  const entries = new Map<string, { at: number; node: () => HTMLElement }>();
  for (const tab of forgottenTabs(open, waiting)) {
    entries.set(savedTabKey(tab.url), { at: tab.lastAccessed, node: () => pageItem(tab, `open tab · last opened ${ago(tab.lastAccessed)}`, () => {
      void chrome.tabs.update(tab.id, { active: true }).then((shown) => shown && chrome.windows.update(shown.windowId, { focused: true }));
    }) });
  }
  if (settings) for (const page of (await readRemembered(settings.connectionId)).slice(0, 60)) {
    const key = savedTabKey(page.url);
    // Opened again since, or still an open tab in use: no reminder needed.
    if (entries.has(key) || open.some((tab) => savedTabKey(tab.url) === key)) continue;
    const visits = await chrome.history.getVisits({ url: page.url });
    const seen = Math.max(page.lastOpened ? Date.parse(`${page.lastOpened}T12:00:00`) : page.savedAt, ...visits.map((visit) => visit.visitTime ?? 0));
    if (Date.now() - seen < waiting * DAY_MS) continue;
    entries.set(key, { at: seen, node: () => pageItem(page, `saved · last opened ${ago(seen)}`) });
  }
  const shown = [...entries.values()].sort((a, b) => b.at - a.at).slice(0, 8);
  el("come-back-pages").replaceChildren(...shown.map((entry) => entry.node()));
  el("come-back-empty").hidden = shown.length > 0;
}

async function showSaveCount() {
  const count = (await readOpenTabs()).length;
  el("save-all").textContent = count ? `Save all ${plural(count, "tab")}` : "No tabs to save";
  el<HTMLButtonElement>("save-all").disabled = busy || !count;
}

async function save(run: (account: ConnectionSettings) => Promise<void>) {
  if (busy) return;
  settings = await getSettings();
  if (!settings) { notify("Sign in to Margin Chat to save pages to your vault.", [{ label: "Sign in", run: openSettings }]); return; }
  busy = true;
  el<HTMLButtonElement>("save-all").disabled = el<HTMLButtonElement>("keep-topic").disabled = true;
  notify("Saving…");
  try { await run(settings); }
  catch (failure) { notify(errorText(failure, OFFLINE), /sign in|session/iu.test(String(failure)) ? [{ label: "Settings", run: openSettings }] : [], true); }
  finally { busy = false; el<HTMLButtonElement>("keep-topic").disabled = false; await showSaveCount(); }
}
function openSaved() {
  if (settings && documentId) void chrome.tabs.create({ url: `${settings.serverUrl}/?document=${encodeURIComponent(documentId)}` });
}
async function rememberDocument(id: string) {
  documentId = id;
  el("open-saved").hidden = false;
  if (settings) await chrome.storage.local.set({ [`savedTabsDocument:${settings.connectionId}`]: id });
}

const saveAll = () => save(async (account) => {
  const tabs = await readOpenTabs();
  if (!tabs.length) { notify("There are no web pages open to save."); return; }
  const receipt = await savePages(account, tabs, `${allTabsHeading()} · ${plural(new Set(tabs.map((tab) => savedTabKey(tab.url))).size, "tab")}`);
  await rememberDocument(receipt.documentId);
  const closable = tabs.filter((tab) => !tab.pinned);
  notify(`${plural(receipt.added, "tab")} saved to your Saved tabs document.`,
    closable.length ? [{ label: `Close ${closable.length === 1 ? "that tab" : `those ${closable.length} tabs`}`, run: () => closeTabs(closable) }] : []);
});

/** Closes only tabs still showing the page that was saved; this page stays, so the window does too. */
async function closeTabs(saved: readonly OpenTab[]) {
  const wanted = new Map(saved.map((tab) => [tab.id, tab.url]));
  const closing = (await readOpenTabs()).filter((tab) => wanted.get(tab.id) === tab.url && !tab.pinned);
  await chrome.tabs.remove(closing.map((tab) => tab.id));
  await showSaveCount();
  notify(`${plural(closing.length, "tab")} closed. They're in your Saved tabs document.`, [{ label: "Open them again", run: async () => {
    for (const tab of closing) await chrome.tabs.create({ url: tab.url, active: false });
    notify(""); await showSaveCount();
  } }]);
}

const keepTopic = () => save(async (account) => {
  const topic = topics.find((item) => item.id === selected);
  if (!topic) { notify(""); return; }
  const pages = topic.pages.slice(0, MAX_SHOWN).map((page) => ({ url: page.url, title: page.title, lastOpened: localDay(page.lastVisit) }));
  const receipt = await savePages(account, pages, topic.label, true);
  await rememberDocument(receipt.documentId);
  notify(receipt.added ? `${plural(receipt.added, "page")} about ${topic.label} saved to your Saved tabs document.` : "Those pages are already in your Saved tabs document.");
});

async function showPreferences() {
  const preferences = await readTabPreferences();
  el<HTMLInputElement>("keep").checked = preferences.keepForgotten;
  el<HTMLInputElement>("bring-back").checked = preferences.bringBack;
  const choice = el<HTMLSelectElement>("days");
  choice.replaceChildren(...FORGOTTEN_DAY_CHOICES.map((value) => new Option(plural(value, "day"), String(value), false, value === preferences.days)));
}
async function changePreferences() {
  await saveTabPreferences({ keepForgotten: el<HTMLInputElement>("keep").checked, bringBack: el<HTMLInputElement>("bring-back").checked, days: Number(el<HTMLSelectElement>("days").value) });
  await showComeBack();
}

async function initialize(saveNow = false) {
  await trustedStorage();
  settings = await getSettings();
  const allowed = await hasTabAccess();
  el("ask").hidden = allowed; el("view").hidden = !allowed; el("save-all").hidden = !allowed;
  if (!allowed) return;
  if (settings) {
    const key = `savedTabsDocument:${settings.connectionId}`;
    documentId = (await chrome.storage.local.get(key))[key] as string | undefined ?? null;
    el("open-saved").hidden = !documentId;
  }
  const stored = (await chrome.storage.local.get(RANGE_KEY))[RANGE_KEY];
  if ([7, 30, 90].includes(stored as number)) days = stored as number;
  await Promise.all([showSaveCount(), showPreferences(), showComeBack(), showHistory()]);
  if (saveNow) await saveAll();
}

const run = (task: Promise<unknown>) => { void task.catch((failure) => notify(errorText(failure, OFFLINE), [], true)); };
el("settings").addEventListener("click", () => run(openSettings()));
el("open-saved").addEventListener("click", openSaved);
el("save-all").addEventListener("click", () => run(saveAll()));
el("keep-topic").addEventListener("click", () => run(keepTopic()));
el("back").addEventListener("click", () => showTopic(null));
for (const id of ["keep", "bring-back", "days"]) el(id).addEventListener("change", () => run(changePreferences()));
document.querySelectorAll<HTMLButtonElement>("[data-days]").forEach((button) => button.addEventListener("click", () => {
  days = Number(button.dataset.days);
  run(chrome.storage.local.set({ [RANGE_KEY]: days }).then(showHistory));
}));
const wantsSave = new URLSearchParams(location.search).get("save") === "1";
if (wantsSave) history.replaceState(null, "", location.pathname);
el("turn-on").addEventListener("click", () => {
  // Chrome shows its question only during the click, so ask before anything else.
  run(chrome.permissions.request({ permissions: TAB_PERMISSIONS }).then(async (allowed) => {
    if (!allowed) { notify("Margin Chat needs Chrome's permission to see your tabs and history."); return; }
    const preferences = await readTabPreferences();
    await saveTabPreferences({ ...preferences, keepForgotten: el<HTMLInputElement>("ask-keep").checked, bringBack: el<HTMLInputElement>("ask-back").checked });
    notify("");
    await initialize(wantsSave);
    await keepForgotten().catch(() => undefined);
    await showComeBack();
  }));
});
let resizing = 0;
addEventListener("resize", () => { clearTimeout(resizing); resizing = window.setTimeout(() => { if (!el("view").hidden) { drawMap(); showTopic(selected); } }, 200); });
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && !el("view").hidden) run(Promise.all([showSaveCount(), showComeBack()])); });
run(initialize(wantsSave));
