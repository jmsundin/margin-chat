import { CAPTURE_LIMITS, type CaptureKind } from "@margin-chat/capture-contracts";
import { captureTextAnchor, resolveTextAnchor, type TextAnchor } from "./anchors";
import { extractArticle, extractSelection } from "./extraction";
import type { SelectionDraft } from "./storage";
import { isLayout, type Layout } from "./overlay-types";
import { followPageTheme, hostThemeCss } from "./theme";

export interface PageContext {
  title: string;
  sourceUrl: string;
  kind: CaptureKind;
  content: string;
  revision: number;
  selectionText?: string;
  anchor?: TextAnchor;
}
/** Layouts drawn inside the page; side by side lives in Chrome's own side panel. */
type PageLayout = Exclude<Layout, "split">;
type Send = (message: Record<string, unknown>) => Promise<any>;

export const DOCK_WIDTH = { default: 520, min: 320, step: 24 };
export interface WorkspaceHostOptions {
  /** Called once a drag or key press settles on a new docked width. */
  onDockResize?(width: number): void;
  /** Called when the header is collapsed to a thin strip or expanded again. */
  onHeaderCollapse?(collapsed: boolean): void;
  /** Called when the reader picks a layout from the view options menu. */
  onLayoutChange?(layout: Layout): void;
  /** Called when the reader picks Side by side: Chrome's side panel narrows the page itself. */
  onSidePanel?(): void;
}

/** Only this non-private shell and page-derived text enter the host document. */
export function createWorkspaceFrameHost(doc: Document, send: Send, frameUrl: string, options: WorkspaceHostOptions = {}) {
  const win = doc.defaultView!;
  const host = doc.createElement("div");
  host.dataset.marginOverlay = "workspace";
  // The closed shadow conceals the frame nonce and controls. The independent
  // extension origin protects private workspace data and user input.
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `<style>
    :host{all:initial!important;position:fixed!important;inset:0!important;z-index:2147483647!important;pointer-events:none!important}${hostThemeCss()}
    *{box-sizing:border-box}button{font:inherit;cursor:pointer;border:1px solid var(--mc-line-strong);background:var(--mc-raised);color:var(--mc-ink);border-radius:7px;padding:6px 8px}button:hover,button[aria-pressed=true]{background:var(--mc-hover);border-color:var(--mc-hover-line)}button:focus-visible{outline:3px solid var(--mc-sage);outline-offset:2px}
    [hidden]{display:none!important}.panel{pointer-events:auto;position:fixed;right:12px;top:12px;width:min(520px,calc(100vw - 24px));height:calc(100vh - 24px);background:var(--mc-bg);border:1px solid var(--mc-line-strong);border-radius:14px;box-shadow:0 14px 55px var(--mc-shadow);display:flex;flex-direction:column;overflow:hidden;font:12px system-ui,sans-serif;color:var(--mc-ink)}
    header{position:relative;display:flex;align-items:center;gap:4px;padding:5px 6px 5px 12px;border-bottom:1px solid var(--mc-line);flex-shrink:0;background:var(--mc-head);touch-action:none}strong{font-size:13px;margin-right:auto}
    .icon{display:grid;place-items:center;width:28px;height:28px;padding:0;border-color:transparent;background:transparent;font-size:18px;line-height:1;border-radius:8px}.icon:hover,.icon[aria-expanded=true]{background:var(--mc-hover);border-color:transparent}.close{font-size:20px}
    .menu{position:absolute;z-index:1;top:calc(100% - 2px);right:36px;min-width:176px;padding:4px;display:grid;gap:1px;background:var(--mc-raised);border:1px solid var(--mc-line-strong);border-radius:10px;box-shadow:0 10px 30px var(--mc-shadow)}
    .menu button{display:flex;align-items:center;gap:8px;width:100%;text-align:left;border-color:transparent;background:transparent;padding:7px 10px 7px 8px;border-radius:7px}.menu button:hover,.menu button:focus-visible{background:var(--mc-hover);border-color:transparent}
    .menu [aria-checked]::before{content:"";width:12px;flex:none;text-align:center;font-size:12px}.menu [aria-checked=true]::before{content:"✓"}.menu .peek::before,.menu .side::before,.menu .tabs::before{content:"";width:12px;flex:none}
    .menu hr{margin:3px 4px;border:0;border-top:1px solid var(--mc-line)}
    .panel[data-layout=floating]{resize:both;min-width:320px;min-height:280px;max-width:calc(100vw - 12px);max-height:calc(100vh - 12px)}.panel[data-layout=floating] header{cursor:move}
    iframe{border:0;display:block;width:100%;flex:1;min-height:0;background:var(--mc-bg)}.status{padding:24px;font-size:14px;line-height:1.6}.notice{margin:0;padding:8px 12px;font-size:12px;line-height:1.45;background:var(--mc-hover);border-bottom:1px solid var(--mc-line)}.status button{margin-top:12px;display:block}
    .grip{position:absolute;z-index:2;left:0;top:0;bottom:0;width:10px;cursor:ew-resize;touch-action:none;display:grid;place-items:center;outline:none}.panel:not([data-layout=docked]) .grip{display:none}
    .grip::after{content:"";width:4px;height:44px;border-radius:4px;background:var(--mc-line-strong);transition:background .15s,height .15s}.grip:hover::after,.grip:focus-visible::after,.resizing .grip::after{background:var(--mc-sage);height:64px}.grip:focus-visible{box-shadow:inset 3px 0 0 var(--mc-sage)}
    .reveal,.return{position:fixed;pointer-events:auto;box-shadow:0 3px 20px var(--mc-shadow)}.reveal{left:12px;top:50%;writing-mode:vertical-rl;padding:15px 10px}.return{right:18px;bottom:18px;padding:13px 18px}.dragging iframe,.resizing iframe{pointer-events:none}.resizing{user-select:none}
    .expand{display:none}.collapsed header{justify-content:center;height:12px;padding:0}.collapsed header>*{display:none!important}
    .collapsed header>.expand{display:grid!important;place-items:center;width:56px;height:12px;padding:0;border:0;border-radius:0 0 7px 7px;background:transparent;color:var(--mc-muted);font-size:10px;line-height:1}.collapsed header>.expand:hover,.collapsed header>.expand:focus-visible{background:var(--mc-hover)}
    @media(max-width:650px){strong{font-size:12px}}
  </style><section class="panel" data-layout="docked" role="complementary" aria-label="Margin Chat workspace" hidden>
    <div class="grip" role="separator" aria-orientation="vertical" aria-label="Resize Margin Chat" tabindex="0" title="Drag to resize. Double-click to reset."></div>
    <header><strong>Margin Chat</strong>
      <button class="icon collapse" type="button" title="Hide header" aria-label="Hide header for more room">⌃</button>
      <button class="expand" type="button" title="Show header" aria-label="Show Margin Chat header">⌄</button>
      <button class="icon more" type="button" title="View options" aria-label="View options" aria-haspopup="menu" aria-expanded="false">⋮</button>
      <div class="menu" role="menu" aria-label="View options" hidden>
        <button type="button" role="menuitemradio" data-layout="docked" aria-checked="true">Docked</button>
        <button type="button" role="menuitem" class="side" title="Open in Chrome's side panel so the page narrows beside it">Side by side</button>
        <button type="button" role="menuitemradio" data-layout="floating" aria-checked="false">Floating</button>
        <button type="button" role="menuitemradio" data-layout="expanded" aria-checked="false">Expanded</button>
        <hr role="separator"><button type="button" role="menuitem" class="tabs">Tabs and history</button>
        <button type="button" role="menuitem" class="peek">Peek at page</button>
      </div>
      <button class="icon close" type="button" aria-label="Close Margin Chat">×</button></header>
    <div class="status" role="status">Opening your workspace…</div><p class="notice" role="status" hidden></p><iframe title="Private Margin Chat workspace" referrerpolicy="no-referrer" hidden></iframe>
  </section><button class="reveal" hidden>Uncover page</button><button class="return" hidden>Return to Margin</button>`;
  doc.documentElement.append(host);
  const panel = root.querySelector<HTMLElement>(".panel")!;
  const frame = root.querySelector<HTMLIFrameElement>("iframe")!;
  const status = root.querySelector<HTMLElement>(".status")!;
  const notice = root.querySelector<HTMLElement>(".notice")!;
  const reveal = root.querySelector<HTMLButtonElement>(".reveal")!;
  const returnButton = root.querySelector<HTMLButtonElement>(".return")!;
  const header = root.querySelector<HTMLElement>("header")!;
  const grip = root.querySelector<HTMLElement>(".grip")!;
  const theme = followPageTheme(win, [host]);
  let layout: PageLayout = "docked";
  let headerCollapsed = false;
  let active = false;
  let peeking = false;
  let session = "";
  let revision = 0;
  let context = bookmark();
  let floating = { left: Math.max(6, win.innerWidth - 640), top: 55, width: 590, height: Math.min(680, win.innerHeight - 70) };
  let drag: { x: number; y: number; left: number; top: number } | undefined;
  let dockWidth = DOCK_WIDTH.default;
  let resize: { x: number; width: number } | undefined;
  let starting: Promise<void> | undefined;
  let anchors: TextAnchor[] = [];
  function bookmark(): PageContext { return { title: doc.title.slice(0, CAPTURE_LIMITS.title), sourceUrl: win.location.href, kind: "bookmark", content: "", revision: ++revision }; }
  function captureSelection(draft?: SelectionDraft) {
    const anchor = captureTextAnchor(win.getSelection(), doc);
    const text = draft?.sourceUrl === win.location.href ? draft.text : anchor?.exact;
    if (!text?.trim()) return;
    if (context.sourceUrl === win.location.href && context.kind === "selection" && context.selectionText === text) return;
    try {
      context = { title: doc.title.slice(0, CAPTURE_LIMITS.title), sourceUrl: win.location.href, kind: "selection", content: extractSelection(text), selectionText: text, revision: ++revision, ...(anchor?.exact === text ? { anchor } : {}) };
    } catch { /* Oversized/private selections never replace an existing draft. */ }
  }
  async function changedPage() {
    if (context.sourceUrl === win.location.href) return;
    context = bookmark(); anchors = []; paintHighlights();
    if (session) await send({ type: "overlay:page", session });
  }
  function render() {
    panel.hidden = !active || peeking;
    reveal.hidden = !active || peeking || layout !== "expanded";
    returnButton.hidden = !active || !peeking;
    panel.dataset.layout = layout;
    panel.classList.toggle("collapsed", headerCollapsed);
    root.querySelectorAll<HTMLButtonElement>("button[data-layout]").forEach((button) => button.setAttribute("aria-checked", String(button.dataset.layout === layout)));
    if (layout === "floating") {
      Object.assign(panel.style, { left: `${Math.max(6, Math.min(win.innerWidth - 326, floating.left))}px`, top: `${Math.max(6, Math.min(win.innerHeight - 100, floating.top))}px`, right: "auto", width: `${floating.width}px`, height: `${floating.height}px` });
    } else if (layout === "expanded") {
      Object.assign(panel.style, { left: `${Math.min(88, Math.max(46, win.innerWidth * 0.075))}px`, right: "12px", top: "12px", width: "auto", height: "calc(100vh - 24px)" });
    } else {
      Object.assign(panel.style, { left: "auto", right: "12px", top: "12px", width: `${shownDockWidth()}px`, height: "calc(100vh - 24px)" });
      grip.setAttribute("aria-valuemin", String(DOCK_WIDTH.min)); grip.setAttribute("aria-valuemax", String(maxDockWidth())); grip.setAttribute("aria-valuenow", String(shownDockWidth()));
    }
  }
  const maxDockWidth = () => Math.max(DOCK_WIDTH.min, win.innerWidth - 24);
  const clampDock = (width: number) => Math.round(Math.max(DOCK_WIDTH.min, Math.min(maxDockWidth(), width)));
  /** The remembered width survives a narrow window; it is only clamped for display. */
  const shownDockWidth = () => Math.min(clampDock(dockWidth), win.innerWidth - 24);
  function setDockWidth(width: number, persist = false) {
    if (!Number.isFinite(width)) return;
    dockWidth = clampDock(width); render();
    if (persist) options.onDockResize?.(dockWidth);
  }
  /** A collapsed header leaves a thin strip so the document gets the room. */
  function setHeaderCollapsed(collapsed: boolean, persist = false) {
    if (collapsed) closeMenu(false);
    headerCollapsed = collapsed; render();
    if (persist) options.onHeaderCollapse?.(collapsed);
  }
  function setLayout(next: PageLayout, persist = false) {
    if (layout === "floating") { const rect = panel.getBoundingClientRect(); floating = { left: rect.left, top: rect.top, width: rect.width || floating.width, height: rect.height || floating.height }; }
    layout = next; peeking = false; render();
    if (persist) options.onLayoutChange?.(next);
  }
  /** Register this page's session without showing any panel. The nonce is stable for the page. */
  async function register(): Promise<{ tabId: number; session: string }> {
    const response = await send({ type: "overlay:frame" });
    if (response?.error || !response?.session || !Number.isInteger(response.tabId)) throw new Error(response?.error || "Unable to open Margin Chat. Reload the page and try again.");
    session = response.session;
    return { tabId: response.tabId, session };
  }
  async function connect() {
    const previous = session;
    const { tabId, session: current } = await register();
    if (previous !== current || !frame.src) {
      const url = new URL(frameUrl); url.searchParams.set("tab", String(tabId)); url.searchParams.set("session", current);
      frame.src = url.href;
    }
    frame.hidden = false; status.hidden = true;
  }
  async function open(draft?: SelectionDraft) {
    await changedPage(); captureSelection(draft); active = true; peeking = false; render();
    if (!starting) starting = connect().catch((error) => {
      status.hidden = false; frame.hidden = true; status.textContent = error instanceof Error ? error.message : "Unable to open Margin Chat.";
      const retry = doc.createElement("button"); retry.textContent = "Try again"; retry.onclick = () => { void open(); }; status.append(retry);
    }).finally(() => { starting = undefined; });
    await starting;
  }
  function close() { closeMenu(false); notice.hidden = true; active = false; peeking = false; render(); }
  /** A one-line note above the workspace, cleared when the panel closes. */
  function notify(text: string) { notice.textContent = text; notice.hidden = false; }
  function paintHighlights(focus?: Range) {
    const css = (win as unknown as { CSS?: { highlights?: Map<string, unknown> } }).CSS;
    const Highlight = (win as unknown as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight;
    if (!css?.highlights || !Highlight) return;
    const ranges = anchors.map((anchor) => resolveTextAnchor(doc, anchor)).filter((range): range is Range => Boolean(range));
    if (focus) ranges.push(focus);
    css.highlights.set("margin-workspace-passages", new Highlight(...ranges));
    if (!doc.querySelector("style[data-margin-workspace-highlights]")) {
      const style = doc.createElement("style"); style.dataset.marginWorkspaceHighlights = "true";
      style.textContent = "::highlight(margin-workspace-passages){background-color:#e7db82a6;color:inherit}"; doc.documentElement.append(style);
    }
  }
  async function handleMessage(message: Record<string, unknown>) {
    if (!session || message.session !== session) throw new Error("This workspace session has expired. Reopen Margin Chat.");
    await changedPage();
    if (message.type === "margin:page-context") {
      const kind = message.kind ?? "current";
      if (kind === "current") return context;
      if (kind === "selection") { captureSelection(); if (context.kind !== "selection") throw new Error("Select a passage on the page first."); return context; }
      if (kind === "article") { context = { ...extractArticle(doc), sourceUrl: win.location.href, kind, revision: ++revision }; return context; }
      if (kind === "bookmark") { context = bookmark(); return context; }
      throw new Error("Unsupported page context.");
    }
    if (message.type === "margin:page-close") { close(); return { ok: true }; }
    if (message.type === "margin:page-highlights") { anchors = message.anchors as TextAnchor[]; paintHighlights(); return { ok: true }; }
    if (message.type === "margin:page-locate") {
      const range = resolveTextAnchor(doc, message.anchor as TextAnchor);
      if (!range) return { located: false };
      paintHighlights(range);
      const element = range.startContainer.nodeType === 1 ? range.startContainer as Element : range.startContainer.parentElement;
      element?.scrollIntoView?.({ behavior: "smooth", block: "center" });
      if (layout === "expanded") { peeking = true; render(); }
      return { located: true };
    }
    throw new Error("Unsupported page action.");
  }
  // The view options live in a menu so the header stays one slim row.
  const more = root.querySelector<HTMLButtonElement>(".more")!;
  const menu = root.querySelector<HTMLElement>(".menu")!;
  const items = () => [...menu.querySelectorAll<HTMLButtonElement>("button")];
  function openMenu(focus: "checked" | "first" | "last" = "checked") {
    menu.hidden = false; more.setAttribute("aria-expanded", "true");
    const list = items();
    (focus === "first" ? list[0] : focus === "last" ? list[list.length - 1] : list.find((item) => item.getAttribute("aria-checked") === "true") ?? list[0])?.focus();
  }
  function closeMenu(restoreFocus = true) {
    if (menu.hidden) return;
    menu.hidden = true; more.setAttribute("aria-expanded", "false");
    if (restoreFocus) more.focus();
  }
  more.onclick = () => { if (menu.hidden) openMenu(); else closeMenu(); };
  more.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); openMenu(event.key === "ArrowDown" ? "first" : "last"); }
  });
  menu.addEventListener("keydown", (event) => {
    const list = items(); const index = list.indexOf(root.activeElement as HTMLButtonElement);
    const move = (to: number) => { event.preventDefault(); list[(to + list.length) % list.length]?.focus(); };
    if (event.key === "ArrowDown") move(index + 1);
    else if (event.key === "ArrowUp") move(index - 1);
    else if (event.key === "Home") move(0);
    else if (event.key === "End") move(list.length - 1);
    else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closeMenu(); }
    else if (event.key === "Tab") closeMenu(false);
  });
  menu.querySelectorAll<HTMLButtonElement>("button[data-layout]").forEach((button) => button.onclick = () => { setLayout(button.dataset.layout as PageLayout, true); closeMenu(); });
  // The click is the user gesture Chrome needs to open its side panel, so hand off right away.
  root.querySelector<HTMLButtonElement>(".side")!.onclick = () => { close(); options.onSidePanel?.(); };
  const peek = () => { closeMenu(false); peeking = true; render(); returnButton.focus(); };
  root.querySelector<HTMLButtonElement>(".peek")!.onclick = peek;
  root.querySelector<HTMLButtonElement>(".tabs")!.onclick = () => { closeMenu(false); void send({ type: "overlay:tabs" }).catch(() => undefined); };
  reveal.onclick = peek;
  // A click anywhere else, on the page or in the panel, dismisses the menu.
  const outsideMenu = (event: Event) => {
    if (menu.hidden) return;
    const path = event.composedPath();
    if (!path.includes(menu) && !path.includes(more)) closeMenu(false);
  };
  root.addEventListener("pointerdown", outsideMenu);
  // Seen from the page, the closed shadow hides the menu from the event path, so a press on a
  // menu item would look like a press outside and hide the menu before its click lands.
  // Presses inside the shell are left to the listener above.
  const pagePress = (event: Event) => { if (!event.composedPath().includes(host)) closeMenu(false); };
  doc.addEventListener("pointerdown", pagePress, true);
  root.querySelector<HTMLButtonElement>(".close")!.onclick = close;
  const collapseButton = root.querySelector<HTMLButtonElement>(".collapse")!;
  const expandButton = root.querySelector<HTMLButtonElement>(".expand")!;
  collapseButton.onclick = () => { setHeaderCollapsed(true, true); expandButton.focus(); };
  expandButton.onclick = () => { setHeaderCollapsed(false, true); collapseButton.focus(); };
  returnButton.onclick = () => { peeking = false; render(); };
  header.addEventListener("pointerdown", (event) => {
    if (layout !== "floating" || event.button !== 0 || (event.target as Element).closest("button,.menu")) return;
    const rect = panel.getBoundingClientRect(); drag = { x: event.clientX, y: event.clientY, left: rect.left, top: rect.top };
    header.setPointerCapture?.(event.pointerId); panel.classList.add("dragging"); event.preventDefault();
  });
  header.addEventListener("pointermove", (event) => { if (!drag) return;
    panel.style.left = `${Math.max(6, Math.min(win.innerWidth - panel.offsetWidth - 6, drag.left + event.clientX - drag.x))}px`;
    panel.style.top = `${Math.max(6, Math.min(win.innerHeight - 70, drag.top + event.clientY - drag.y))}px`;
  });
  for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) header.addEventListener(event, () => { drag = undefined; panel.classList.remove("dragging"); });
  // The docked panel's left edge is a resize handle; the chosen width is remembered.
  grip.addEventListener("pointerdown", (event) => {
    if (layout !== "docked" || event.button !== 0) return;
    resize = { x: event.clientX, width: panel.getBoundingClientRect().width || shownDockWidth() };
    grip.setPointerCapture?.(event.pointerId); panel.classList.add("resizing"); event.preventDefault();
  });
  grip.addEventListener("pointermove", (event) => { if (resize) setDockWidth(resize.width + resize.x - event.clientX); });
  const endResize = () => { if (!resize) return; resize = undefined; panel.classList.remove("resizing"); options.onDockResize?.(dockWidth); };
  for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) grip.addEventListener(event, endResize);
  grip.addEventListener("dblclick", () => setDockWidth(DOCK_WIDTH.default, true));
  grip.addEventListener("keydown", (event) => {
    const step = event.shiftKey ? DOCK_WIDTH.step * 4 : DOCK_WIDTH.step;
    const next = event.key === "ArrowLeft" ? shownDockWidth() + step : event.key === "ArrowRight" ? shownDockWidth() - step
      : event.key === "Home" ? maxDockWidth() : event.key === "End" ? DOCK_WIDTH.min : event.key === "Enter" ? DOCK_WIDTH.default : undefined;
    if (next === undefined) return;
    event.preventDefault(); setDockWidth(next, true);
  });
  const selectionChanged = (event: Event) => { if (!event.composedPath().includes(host)) captureSelection(); };
  doc.addEventListener("mouseup", selectionChanged); doc.addEventListener("keyup", selectionChanged);
  const resized = () => { if (layout === "floating") { const rect = panel.getBoundingClientRect(); floating = { left: rect.left, top: rect.top, width: rect.width, height: rect.height }; } render(); };
  win.addEventListener("resize", resized);
  const navigationCheck = win.setInterval(() => { void changedPage().catch(() => undefined); }, 500);
  return { open, close, notify, register, toggle: () => active ? close() : void open(), handleMessage, setDockWidth: (width: number) => setDockWidth(width),
    setHeaderCollapsed: (collapsed: boolean) => setHeaderCollapsed(collapsed),
    setLayout: (next: unknown) => { if (isLayout(next) && next !== "split") setLayout(next); }, setTheme: theme.set,
    destroy() { theme.destroy(); win.clearInterval(navigationCheck); doc.removeEventListener("pointerdown", pagePress, true); doc.removeEventListener("mouseup", selectionChanged); doc.removeEventListener("keyup", selectionChanged); win.removeEventListener("resize", resized); host.remove(); },
  };
}
