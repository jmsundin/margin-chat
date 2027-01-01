import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { CaptureUpdateAction, Excalidraw, hashElementsVersion, serializeAsJSON } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI, ExcalidrawInitialDataState, ExcalidrawProps } from "@excalidraw/excalidraw/types";
import { drawingMarkdown, readDrawing } from "../lib/documentDrawing";
import {
  answersItself, boardAIMark, boardBoxAt, boardBoxWords, boardLinkedDocument, boardNoteAt, boardNotes, boardTurns, notesToAnswer, selectedNote,
  type BoardActions, type BoardElementLike, type BoardNote, type BoardTask, type BoardTurn, type Box,
} from "../lib/boardAI";
import { boardCompareModels, boardExtrasField, readBoardExtras, type BoardAISettings } from "../lib/boardAISettings";
import { boardRunner, BoardRunner, type BoardAnswerTask, type BoardJob, type BoardRunnerState, type BoardSurface } from "../lib/boardRunner";
import { blankShape, keepTurn, makeBoxMine, newTurnId, splitDuplicates, withoutTurns, type Piece, type Shape } from "../lib/boardShapes";
import { BoardAIMenu, BoardBoxMenu, BoardChoice, BoardTurnBar, turnCaption, type BarAction, type BoxAction } from "./BoardAIControls";
import "@excalidraw/excalidraw/index.css";
import "./DocumentDrawing.css";

Object.assign(window, { EXCALIDRAW_ASSET_PATH: "/excalidraw/" });

type BoardScene = Parameters<typeof serializeAsJSON>;
const BOARD_SAVE_DELAY_MS = 400;

/** What a save would change: the shapes, the images and the background. Panning and selecting don't count. */
function boardSceneKey(elements: BoardScene[0], appState: Pick<BoardScene[1], "viewBackgroundColor">, files: BoardScene[2]) {
  return `${hashElementsVersion(elements)}:${appState.viewBackgroundColor ?? ""}:${Object.keys(files ?? {}).length}`;
}

const BOARD_AI_DELAY_MS = 900;
const BOARD_AI_SETTING = "margin-chat:board-ai-diagrams";

function readBoardAISetting() {
  try { return window.localStorage.getItem(BOARD_AI_SETTING) !== "off"; } catch { return true; }
}

/** What the controls over the canvas follow: where the board is scrolled to, and what is picked on it. */
interface BoardView {
  scrollX: number; scrollY: number; zoom: number; width: number; height: number;
  /** Changes whenever a shape does. */
  key: string;
  /** The AI answer the selection is in, and the person's own note it is on. */
  turn: string | null; note: string | null;
  /** The AI box last clicked; the answer just drawn, whose bar shows until something else is clicked. */
  box: string | null; clickedTurn: string | null; fresh: string | null;
  /** The person's note last clicked, for when the selection is more than it: a group, or nothing with the hand tool. */
  clickedNote: string | null;
  /** Dragging, drawing or typing: the controls step aside. */
  busy: boolean;
}

function createView() {
  let value: BoardView = { scrollX: 0, scrollY: 0, zoom: 1, width: 0, height: 0, key: "", turn: null, note: null, box: null, clickedTurn: null, fresh: null, clickedNote: null, busy: false };
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(change: Partial<BoardView>) {
      if ((Object.keys(change) as Array<keyof BoardView>).every((name) => Object.is(value[name], change[name]))) return;
      value = { ...value, ...change };
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}

const WORKING: Record<BoardTask, string> = {
  map: "Drawing a diagram for your note…", question: "Thinking of questions…", steps: "Finding small next steps…", teach: "Writing a short lesson…",
  sources: "Looking for notes and articles…", counter: "Thinking about the other side…", expand: "Breaking the box into parts…", why: "Finding the reason…",
  step: "Finding the smallest next step…", notes: "Looking through your notes…", check: "Checking…",
};

/** Room kept for an answer until its real size is known. */
const ROOM: Record<BoardTask, { width: number; height: number }> = {
  map: { width: 420, height: 380 }, question: { width: 220, height: 220 }, steps: { width: 220, height: 220 }, teach: { width: 220, height: 400 }, sources: { width: 220, height: 200 },
  counter: { width: 220, height: 110 }, expand: { width: 220, height: 220 }, why: { width: 220, height: 110 }, step: { width: 220, height: 60 }, notes: { width: 220, height: 130 }, check: { width: 0, height: 0 },
};
const NO_RUNNER = new BoardRunner();

/**
 * A board document's canvas, full page. Changes are saved into the document's
 * drawing block a moment after they stop, and at once when the board closes or
 * the page is hidden. A newer copy from another device replaces the scene shown.
 *
 * With AI diagrams on, each new note is answered beside it, in green, the way the
 * board's menu says: with which model, as what, how big, and only when asked if the
 * person prefers. Each answer is one step Undo removes, and has a bar to draw it
 * again, keep it or take it away. The AI never changes the person's shapes.
 * The work itself is the board's runner's, which goes on when this closes.
 */
export default function BoardCanvas({ markdown, theme, readOnly = false, onChange, actions }: {
  markdown: string; theme: "light" | "dark"; readOnly?: boolean; onChange: (markdown: string) => void;
  /** Model calls, searches and navigation; absent where a board has no AI. */
  actions?: BoardActions;
}) {
  // Read once per board; later outside changes reach the canvas through updateScene below.
  const [parsed] = useState(() => {
    try { return { scene: readDrawing(markdown) }; }
    catch (error) { return { error: error instanceof Error ? error.message : "The board could not be opened." }; }
  });
  const root = useRef<HTMLDivElement>(null);
  const api = useRef<ExcalidrawImperativeAPI | null>(null);
  const saved = useRef(markdown);
  const savedKey = useRef<string | null>(null);
  const pending = useRef<BoardScene | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const save = useRef(onChange);
  save.current = onChange;
  const [aiOn, setAIOn] = useState(readBoardAISetting);
  const [extras, setExtras] = useState(() => readBoardExtras(markdown));
  const extrasRef = useRef(extras);
  const [menuOpen, setMenuOpen] = useState(false);
  const runner = actions ? boardRunner(actions.boardId) : NO_RUNNER;
  if (actions) runner.actions = actions;
  const { jobs, previews, notice } = useSyncExternalStore(runner.subscribe, runner.getState);
  const [view] = useState(createView);
  // Notes on the board when it opened (or arrived from another device) are never answered on their own.
  const knownNotes = useRef<Set<string> | null>(null);
  const askedNotes = useRef(new Set<string>());
  const surface = useRef<BoardSurface | null>(null);
  const latest = useRef<{ elements: readonly Shape[]; editingId: string | null }>({ elements: [], editingId: null });
  const aiTimer = useRef<number | undefined>(undefined);
  const app = useRef(actions);
  app.current = actions;
  const hasActions = Boolean(actions);
  const aiEnabled = aiOn && hasActions && !readOnly;
  const aiEnabledRef = useRef(aiEnabled);
  aiEnabledRef.current = aiEnabled;

  const flush = useRef(() => {
    window.clearTimeout(timer.current);
    const scene = pending.current;
    pending.current = null;
    if (!scene) return;
    const next = drawingMarkdown(serializeAsJSON(...scene), boardExtrasField(extrasRef.current));
    if (next === saved.current) return;
    saved.current = next;
    save.current(next);
  });

  function saveExtras(next: typeof extras) {
    extrasRef.current = next;
    setExtras(next);
    const board = api.current;
    if (!board) return;
    pending.current = [board.getSceneElementsIncludingDeleted(), board.getAppState(), board.getFiles(), "local"];
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => flush.current(), BOARD_SAVE_DELAY_MS);
  }

  /** Notes already written stay as they are when the AI is turned on or told to answer more by itself. */
  function leaveWrittenNotes() {
    for (const note of boardNotes(latest.current.elements)) knownNotes.current?.add(note.id);
  }

  function changeSettings(change: Partial<BoardAISettings>) {
    if (change.when) leaveWrittenNotes();
    saveExtras({ ...extrasRef.current, ai: { ...extrasRef.current.ai, ...change } });
  }

  /** After a button over the canvas, the keyboard goes back to it, so Undo works at once. */
  const focusBoard = () => root.current?.querySelector<HTMLElement>(".excalidraw")?.focus({ preventScroll: true });

  function updateBoard(change: (scene: readonly Shape[]) => Shape[]) {
    const board = api.current;
    if (!board) return;
    // Recorded as one step, so a single Undo takes the whole change back.
    board.updateScene({ elements: change(board.getSceneElementsIncludingDeleted()), captureUpdate: CaptureUpdateAction.IMMEDIATELY });
  }

  const makeSurface = (): BoardSurface => ({
    scene: () => api.current?.getSceneElementsIncludingDeleted() ?? [],
    extras: () => extrasRef.current,
    busy: () => view.get().busy,
    commit: ({ elements, files, extras: next }) => {
      if (files) api.current?.addFiles(Object.values(files));
      if (elements) updateBoard(() => elements);
      if (next && next !== extrasRef.current) saveExtras(next);
    },
    drew: (turns) => view.set({ fresh: turns.at(-1) ?? null }),
    show: (area, fit) => {
      const now = view.get();
      const left = (area.x + now.scrollX) * now.zoom, top = (area.y + now.scrollY) * now.zoom;
      if (left >= 0 && top >= 60 && left + area.width * now.zoom <= now.width && top + area.height * now.zoom <= now.height - 60) return;
      api.current?.scrollToContent({ ...blankShape(area), x: area.x, y: area.y }, fit ? { fitToViewport: true, viewportZoomFactor: 0.9, maxZoom: 1, animate: true,
        // Clear of the open properties panel, which covers the left of a wide board.
        ...(now.width > 900 ? { canvasOffsets: { left: 230 } } : {}) } : { animate: true });
    },
  });

  /** Each answer is one more beside the note: asking again never replaces what is there. */
  function answerNote(note: BoardNote, pressed = false) {
    if (!app.current) return;
    askedNotes.current.add(note.id);
    const { roles, kind, size, compare, model, look } = extrasRef.current.ai;
    for (const role of roles) {
      const request = { task: role, note: note.text, near: note };
      const work = { task: role, about: note.id, label: WORKING[role], place: { id: note.id, kind: "note" as const }, size: ROOM[role], ...(pressed ? { show: "pan" as const } : {}) };
      if (role === "map" && compare) {
        const models = boardCompareModels(extrasRef.current.ai, model ?? app.current.documentModel);
        const gap = 90;
        // Three diagrams in a row rarely fit beside a note; a comparison is only one when all are in sight.
        void runner.start({ ...work, label: "Three models are drawing…", place: { ...work.place, arrange: "row" }, show: "fit", size: { width: ROOM.map.width * models.length + gap * (models.length - 1), height: ROOM.map.height },
          run: async ({ signal, draft, note: say }) => {
            const choice = newTurnId(), ghost = { ghost: true, choice };
            // Each keeps its own place in the row while the others catch up.
            const empty = (): Piece => ({ shapes: [blankShape(ROOM.map)], info: { task: "map", about: note.text } });
            const parts: Array<() => Promise<Piece>> = models.map(() => async () => empty());
            const last: Array<Piece | null> = models.map(() => null);
            const drawn = await Promise.allSettled(models.map((item, index) => runner.diagram({ ...request, kind, size, model: item, signal }, look, ghost, (build) => {
              parts[index] = build;
              draft(() => Promise.all(parts.map(async (part, at) => (last[at] = await part().catch(() => last[at] ?? empty())))));
            })));
            const pieces = drawn.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
            const failed = drawn.find((result) => result.status === "rejected");
            if (!pieces.length) throw failed?.reason;
            if (failed) say(`${pieces.length} of ${models.length} models drew it. ${failed.reason instanceof Error ? failed.reason.message : ""}`.trim());
            // One alone is no choice: it lands like any other answer.
            return pieces.length > 1 ? pieces : pieces.map(({ info: { ghost: _ghost, choice: _choice, ...info }, ...piece }) => ({ ...piece, info }));
          } });
      } else if (role === "map") {
        void runner.start({ ...work, run: async ({ signal, draft }) => [await runner.diagram({ ...request, kind, size, signal }, look, {}, (build) => draft(async () => [await build()]))] });
      } else {
        void runner.start({ ...work, nothing: "No notes or articles found for this.", run: ({ signal, draft }) => runner.answer(role, { ...request, signal }, look, draft) });
      }
    }
  }

  function redraw(turn: BoardTurn, action: Extract<BarAction, { type: "redraw" }>) {
    const info = turn.info;
    if (!info) return;
    // A suggestion drawn again replaces the whole set it was one of.
    const replace = new Set([...boardTurns(latest.current.elements).values()].filter((item) => item.id === turn.id || (info.choice && item.info?.choice === info.choice)).map((item) => item.id));
    const near = { ...turn.bounds, id: turn.answers };
    const fallback = { x: turn.bounds.x - 80, y: turn.bounds.y, width: 0, height: 0 };
    const kind: "note" | "box" = boardNotes(latest.current.elements).some((note) => note.id === turn.answers) ? "note" : "box";
    const from = kind === "box" ? turn.answers : undefined;
    const { look } = extrasRef.current.ai;
    const request = { task: info.task, note: info.about, near, model: action.model ?? info.model ?? null, ...(from ? { diagram: diagramWords(turn.answers) } : {}) };
    void runner.start({ task: info.task, about: turn.id, label: info.task === "map" ? "Drawing it again…" : WORKING[info.task], size: turn.bounds, place: { id: turn.answers, kind, fallback, replace, at: turn.bounds, from },
      run: async ({ signal, draft }) => info.task === "map"
        ? [await runner.diagram({ ...request, signal, kind: action.kind ?? info.kind ?? "auto", size: info.size ?? "m", redraw: { change: action.change, source: info.source ?? turn.words.join("\n") } }, look, {}, (build) => draft(async () => [await build()]))]
        : runner.answer(info.task as BoardAnswerTask, { ...request, signal }, look, draft) });
  }

  /** The words of the diagram a box is in. */
  function diagramWords(boxId: string): string[] {
    const box = latest.current.elements.find((shape) => shape.id === boxId);
    const mark = box ? boardAIMark(box) : null;
    return mark ? boardTurns(latest.current.elements).get(mark.turn)?.words ?? [] : [];
  }

  function onBar(turn: BoardTurn, action: BarAction) {
    if (action.type === "redraw") redraw(turn, action);
    else if (action.type === "keep") { updateBoard((scene) => keepTurn(scene, turn.id)); view.set({ fresh: null }); }
    else { updateBoard((scene) => withoutTurns(scene, new Set([turn.id]))); view.set({ fresh: null, box: null, clickedTurn: null }); }
    focusBoard();
  }

  function openLink(link: string) {
    const documentId = boardLinkedDocument(link);
    if (documentId) app.current?.openDocument(documentId);
    else if (/^https?:/u.test(link)) window.open(link, "_blank", "noopener,noreferrer");
  }

  function onBox(box: Shape, action: BoxAction) {
    const words = boardBoxWords(latest.current.elements, box.id);
    const near = { x: box.x, y: box.y, width: box.width, height: box.height, id: box.id };
    if (action === "open" || action === "ask") view.set({ box: null });
    if (action === "open") { if (box.link) openLink(box.link); return; }
    if (action === "ask") {
      const diagram = diagramWords(box.id).filter((text) => text !== words).join("; ");
      app.current?.askAbout(`About “${words}” on my board${diagram ? ` (in a diagram with: ${diagram})` : ""}: `);
      return;
    }
    if (action === "mine") {
      // It is a finished thought, not a new note waiting for an answer.
      for (const shape of latest.current.elements) if (shape.type === "text" && shape.containerId === box.id) knownNotes.current?.add(shape.id);
      updateBoard((scene) => makeBoxMine(scene, box.id));
      view.set({ box: null, clickedTurn: null, fresh: null });
      focusBoard();
      return;
    }
    const request = { task: action, note: words, near, ...(action === "notes" ? {} : { diagram: diagramWords(box.id) }) };
    const { look } = extrasRef.current.ai;
    view.set({ box: null });
    void runner.start({ task: action, about: box.id, label: WORKING[action], size: ROOM[action], show: "pan", place: { id: box.id, kind: "box", from: box.id }, nothing: "None of your notes match this box.",
      run: ({ signal, draft }) => runner.answer(action, { ...request, signal }, look, draft) });
    focusBoard();
  }

  async function checkAnswer(box: Shape, check: { question: string; answer: string }, reply: string) {
    const about = boardTurns(latest.current.elements).get(boardAIMark(box)?.turn ?? "")?.info?.about ?? check.question;
    return runner.check({ task: "check", note: about, near: box, check: { ...check, reply } });
  }

  const check = useRef(() => undefined as void);
  check.current = () => {
    window.clearTimeout(aiTimer.current);
    if (!aiEnabledRef.current || !knownNotes.current) return;
    const { elements, editingId } = latest.current;
    for (const note of notesToAnswer(elements, { known: knownNotes.current, editingId, asked: askedNotes.current })) {
      if (answersItself(note, extrasRef.current.ai)) answerNote(note);
    }
  };

  useEffect(() => {
    const hide = () => { if (document.visibilityState === "hidden") flush.current(); };
    const leave = () => flush.current();
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", leave);
    return () => {
      document.removeEventListener("visibilitychange", hide); window.removeEventListener("pagehide", leave);
      // A note written just before leaving is asked about all the same.
      check.current();
      flush.current();
      // What the AI is still writing goes on, and lands in the saved board.
      if (surface.current) runner.detach(surface.current);
      surface.current = null;
    };
  }, [runner]);
  useEffect(() => {
    if (markdown === saved.current) return;
    // Another device, or an undo in the document's text, changed the scene: show that one.
    saved.current = markdown;
    savedKey.current = null;
    pending.current = null;
    window.clearTimeout(timer.current);
    let scene: ExcalidrawInitialDataState;
    try { scene = readDrawing(markdown); } catch { return; }
    extrasRef.current = readBoardExtras(markdown);
    setExtras(extrasRef.current);
    // Notes written on another device were answered there, if at all.
    for (const note of boardNotes((scene.elements ?? []) as readonly BoardElementLike[])) knownNotes.current?.add(note.id);
    if (scene.files) api.current?.addFiles(Object.values(scene.files));
    api.current?.updateScene({ elements: scene.elements ?? [] });
  }, [markdown]);

  function toggleAI() {
    const next = !aiOn;
    setAIOn(next);
    try { window.localStorage.setItem(BOARD_AI_SETTING, next ? "on" : "off"); } catch { /* the choice lasts this visit */ }
    if (next) leaveWrittenNotes();
    else { runner.stop(); setMenuOpen(false); }
  }
  const toggle = useRef(toggleAI);
  toggle.current = toggleAI;

  // Excalidraw draws again only when its props change, so these stay the same from one render to the next.
  const initialData = useMemo(() => "scene" in parsed ? { ...parsed.scene, scrollToContent: true } : null, [parsed]);
  const handlers = useMemo<Pick<ExcalidrawProps, "excalidrawAPI" | "onChange" | "onPointerDown" | "onLinkOpen" | "onDuplicate">>(() => ({
    excalidrawAPI: (value) => { api.current = value; },
    onChange: (elements, appState, files) => {
      if (knownNotes.current === null) knownNotes.current = new Set(boardNotes(elements).map((note) => note.id));
      latest.current = { elements, editingId: appState.editingTextElement?.id ?? null };
      if (!surface.current && !readOnly) { surface.current = makeSurface(); runner.attach(surface.current); }
      if (aiEnabledRef.current) { window.clearTimeout(aiTimer.current); aiTimer.current = window.setTimeout(() => check.current(), BOARD_AI_DELAY_MS); }
      const key = boardSceneKey(elements, appState, files);
      const selected = elements.filter((element) => appState.selectedElementIds[element.id] && !element.isDeleted);
      const turns = new Set(selected.map((element) => boardAIMark(element)?.turn ?? null));
      view.set({
        scrollX: appState.scrollX, scrollY: appState.scrollY, zoom: appState.zoom.value, width: appState.width, height: appState.height, key,
        turn: turns.size === 1 ? [...turns][0] : null,
        note: selected.length ? selectedNote(elements, appState.selectedElementIds)?.id ?? null : null,
        busy: Boolean(appState.selectedElementsAreBeingDragged || appState.resizingElement || appState.isResizing || appState.newElement || appState.editingTextElement || appState.selectionElement),
      });
      // The first call reports the scene as opened (or as replaced from outside): nothing to save.
      if (savedKey.current === null) { savedKey.current = key; return; }
      if (readOnly || key === savedKey.current) return;
      savedKey.current = key;
      pending.current = [elements, appState, files, "local"];
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => flush.current(), BOARD_SAVE_DELAY_MS);
    },
    onPointerDown: (tool, pointer) => {
      // With the hand as well as the arrow: looking around a board is when you ask about a box.
      const looking = tool.type === "selection" || tool.type === "hand", { x, y } = pointer.origin;
      const box = looking ? boardBoxAt(latest.current.elements, x, y) : null;
      view.set({ box: box?.id ?? null, clickedTurn: box ? boardAIMark(box)?.turn ?? null : null, fresh: null,
        clickedNote: looking && !box ? boardNoteAt(latest.current.elements, x, y)?.id ?? null : null });
    },
    onLinkOpen: (element, event) => {
      const documentId = boardLinkedDocument(element.link);
      if (!documentId) return;
      event.preventDefault();
      app.current?.openDocument(documentId);
    },
    onDuplicate: (next, previous) => splitDuplicates(next as readonly Shape[], previous as readonly Shape[]),
  }), [readOnly, runner, view]); // eslint-disable-line react-hooks/exhaustive-deps
  const aiButton = useMemo(() => hasActions && !readOnly ? <div className="board-ai-toggle" data-on={aiOn}>
    <button type="button" aria-pressed={aiOn} onClick={() => toggle.current()}
      title={aiOn ? "On: the AI answers your notes on this board. Click to turn off." : "Off: notes stay yours alone. Click to have the AI answer new notes."}>
      <span className="board-ai-dot" aria-hidden="true" />AI diagrams {aiOn ? "on" : "off"}</button>
    {aiOn ? <button type="button" className="board-ai-more" aria-label="AI diagram options" aria-haspopup="dialog" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)}>
      <svg aria-hidden="true" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.4"><path d="m6 9 6 6 6-6" /></svg></button> : null}
  </div> : null, [aiOn, hasActions, menuOpen, readOnly]);
  // On a phone Excalidraw puts this at the far end of the scrolling tools, out of sight; the board shows its own under them.
  const topRight = useMemo(() => aiButton ? (isMobile: boolean) => isMobile ? null : aiButton : undefined, [aiButton]);
  const uiOptions = useMemo(() => ({ canvasActions: { loadScene: true, saveToActiveFile: false, export: false as const, toggleTheme: false } }), []);

  if ("error" in parsed) return <div className="document-board is-broken" role="alert"><p>{parsed.error}</p>
    <p>Turn off Board in the document menu to see and fix the drawing's source.</p></div>;
  return <div className="document-board" aria-label="Board" ref={root}>
    <Excalidraw initialData={initialData} theme={theme} viewModeEnabled={readOnly} handleKeyboardGlobally={false}
      renderTopRightUI={topRight} UIOptions={uiOptions} {...handlers} />
    {aiButton ? <div className="board-ai-phone">{aiButton}</div> : null}
    {previews.length ? <BoardPreviews view={view} previews={previews} dark={theme === "dark"} /> : null}
    {aiEnabled && actions ? <BoardOverlay view={view} elements={() => latest.current.elements} actions={actions} jobs={jobs}
      onBar={onBar} onBox={onBox} onCheck={checkAnswer} onAskNote={(note) => { answerNote(note, true); focusBoard(); }} /> : null}
    {menuOpen && aiEnabled && actions ? <MenuPlace root={root}><BoardAIMenu settings={extras.ai} spend={extras.spend} actions={actions} onChange={changeSettings} onClose={() => setMenuOpen(false)} /></MenuPlace> : null}
    {notice || jobs.length ? <div className={`board-ai-status${notice?.error ? " is-error" : ""}`} role={notice?.error ? "alert" : "status"}>
      {jobs.length ? <><span>{jobs.at(-1)!.label}{jobs.length > 1 ? ` (${jobs.length})` : ""}</span><button type="button" onClick={() => runner.stop()}>Stop</button></> : <>
        <span>{notice!.text}</span>
        {notice!.retry ? <button type="button" onClick={() => { const retry = notice!.retry; runner.setNotice(null); retry?.(); }}>Try again</button> : null}
        <button type="button" aria-label="Dismiss" onClick={() => runner.setNotice(null)}>×</button>
      </>}
    </div> : null}
  </div>;
}

/** The menu hangs under its button, wherever Excalidraw puts that on this screen size. */
function MenuPlace({ root, children }: { root: React.RefObject<HTMLDivElement | null>; children: React.ReactNode }) {
  const [place, setPlace] = useState<React.CSSProperties>({ visibility: "hidden" });
  useLayoutEffect(() => {
    const measure = () => {
      const board = root.current?.getBoundingClientRect(), button = [...root.current?.querySelectorAll(".board-ai-toggle") ?? []].map((item) => item.getBoundingClientRect()).find((rect) => rect.width);
      if (!board || !button) return;
      const below = button.top - board.top < board.height / 2;
      setPlace({ right: Math.max(8, Math.min(board.right - button.right, board.width - 388)),
        ...(below ? { top: button.bottom - board.top + 8, maxHeight: board.bottom - button.bottom - 16 } : { bottom: board.bottom - button.top + 8, maxHeight: button.top - board.top - 16 }) });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [root]);
  return <div className="board-ai-menu-place" style={place}>{children}</div>;
}

/** Answers still being written, drawn over the board where they will land. They stay put while the person goes on working. */
function BoardPreviews({ view, previews, dark }: { view: ReturnType<typeof createView>; previews: BoardRunnerState["previews"]; dark: boolean }) {
  const { scrollX, scrollY, zoom } = useSyncExternalStore(view.subscribe, view.get);
  const at = (box: Box) => ({ left: (box.x + scrollX) * zoom, top: (box.y + scrollY) * zoom, width: box.width * zoom, height: box.height * zoom });
  return <div className="board-ai-overlay">{previews.map((preview) => <div key={preview.id}>
    {preview.over ? <div className="board-ai-draft-over" style={at({ x: preview.over.x - 10, y: preview.over.y - 10, width: Math.max(preview.over.width, preview.area.width) + 20, height: Math.max(preview.over.height, preview.area.height) + 20 })} /> : null}
    {preview.svg ? <BoardDraft svg={preview.svg} style={{ ...at(preview.area), ...(dark ? { filter: "invert(93%) hue-rotate(180deg)" } : {}) }} />
      : <div className="board-ai-draft-room" style={at(preview.area)}><span>{preview.label}</span></div>}
  </div>)}</div>;
}

function BoardDraft({ svg, style }: { svg: SVGSVGElement; style: React.CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    svg.setAttribute("width", "100%"); svg.setAttribute("height", "100%");
    ref.current?.replaceChildren(svg);
  }, [svg]);
  return <div ref={ref} className="board-ai-draft" aria-hidden="true" style={style} />;
}

/** The bars and buttons that float over the canvas, redrawn as it moves without redrawing the canvas itself. */
function BoardOverlay({ view, elements, actions, jobs, onBar, onBox, onCheck, onAskNote }: {
  view: ReturnType<typeof createView>; elements: () => readonly Shape[]; actions: BoardActions; jobs: readonly BoardJob[];
  onBar: (turn: BoardTurn, action: BarAction) => void; onBox: (box: Shape, action: BoxAction) => void;
  onCheck: (box: Shape, check: { question: string; answer: string }, reply: string) => Promise<string>; onAskNote: (note: BoardNote) => void;
}) {
  const now = useSyncExternalStore(view.subscribe, view.get);
  const turns = useMemo(() => boardTurns(elements()), [elements, now.key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (now.busy || !now.width) return null;
  const scene = elements();
  const place = (box: Box): Box => ({ x: (box.x + now.scrollX) * now.zoom, y: (box.y + now.scrollY) * now.zoom, width: box.width * now.zoom, height: box.height * now.zoom });
  const onScreen = (rect: Box) => rect.x < now.width - 24 && rect.x + rect.width > 24 && rect.y < now.height - 24 && rect.y + rect.height > 24;
  const board = { width: now.width, height: now.height };
  const turn = turns.get(now.turn ?? now.clickedTurn ?? now.fresh ?? "");
  const rect = turn ? place(turn.bounds) : null;
  const box = turn && now.box ? scene.find((shape) => shape.id === now.box && !shape.isDeleted && boardAIMark(shape)?.turn === turn.id) : undefined;
  const boxRect = box ? place(box) : null;
  const choices = [...turns.values()].filter((item) => item.info?.choice);
  // Ask AI goes right under a box. Under the lowest one, that is where the caption or a choice's Keep button would be.
  const lowest = Boolean(rect && boxRect && boxRect.y + boxRect.height > rect.y + rect.height - 12);
  const noteId = now.note ?? now.clickedNote;
  const note = noteId ? boardNotes(scene).find((item) => item.id === noteId) : undefined;
  // Also on a note that has answers: asking again adds another. It steps aside only while one is on its way.
  const noteRect = note && !jobs.some((job) => job.about === note.id) ? place(note) : null;
  return <div className="board-ai-overlay">
    {choices.map((item) => { const at = place(item.bounds); return onScreen(at) ? <BoardChoice key={item.id} turn={item} rect={at} small={item.info?.task !== "map"}
      onKeep={() => onBar(item, { type: "keep" })} onRemove={() => onBar(item, { type: "remove" })} /> : null; })}
    {turn?.info && !turn.info.choice && rect && onScreen(rect) ? <>
      <BoardTurnBar key={turn.id} turn={turn} rect={rect} board={board} busy={jobs.some((job) => job.about === turn.id)} actions={actions} onAction={(action) => onBar(turn, action)} />
      {turnCaption(turn) ? <div className="board-ai-caption" style={{ left: Math.max(8, rect.x), top: rect.y + rect.height + (lowest ? 54 : 8) }}>{turnCaption(turn)}</div> : null}
    </> : null}
    {box && boxRect && onScreen(boxRect) ? <>
      <div className="board-ai-outline" style={{ left: boxRect.x - 5, top: boxRect.y - 5, width: boxRect.width + 10, height: boxRect.height + 10 }} />
      <BoardBoxMenu key={box.id} rect={boxRect} gap={lowest && turn?.info?.choice && turn.info.task === "map" ? 58 : 14} board={board} link={box.link} check={boardAIMark(box)?.check} onAction={(action) => onBox(box, action)} onCheck={(reply) => onCheck(box, boardAIMark(box)!.check!, reply)} />
    </> : null}
    {note && noteRect && onScreen(noteRect) ? <button type="button" className="board-ai-pill is-note" style={{ left: Math.max(8, noteRect.x + noteRect.width / 2), top: noteRect.y + noteRect.height + 46 > now.height - 64 ? Math.max(64, noteRect.y - 58) : noteRect.y + noteRect.height + 14 }}
      onClick={() => onAskNote(note)}>Ask AI</button> : null}
  </div>;
}
