import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { CaptureUpdateAction, Excalidraw, hashElementsVersion, serializeAsJSON } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI, ExcalidrawInitialDataState, ExcalidrawProps } from "@excalidraw/excalidraw/types";
import { drawingMarkdown, readDrawing } from "../lib/documentDrawing";
import {
  answersItself, boardAIMark, boardBoxAt, boardBoxWords, boardLesson, boardLines, boardLinkedDocument, boardNotes, boardSentence, boardTurns, boardWords, boundsOf,
  nearbyNotes, notesToAnswer, selectedNote,
  type BoardActions, type BoardAnswer, type BoardAsk, type BoardElementLike, type BoardNote, type BoardTask, type BoardTurn, type BoardTurnInfo, type Box,
} from "../lib/boardAI";
import { addBoardSpend, boardCompareModels, boardExtrasField, readBoardExtras, type BoardAISettings, type BoardModel, type BoardRole } from "../lib/boardAISettings";
import { besideDiagram, columnShapes, diagramShapes, keepTurn, linkShapes, makeBoxMine, newTurnId, splitDuplicates, stickyShapes, withoutTurns, withPieces, type Piece, type Shape } from "../lib/boardShapes";
import { findMermaidFences, mermaidDiagramReply } from "../lib/mermaidDiagrams";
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
  /** Dragging, drawing or typing: the controls step aside. */
  busy: boolean;
}

function createView() {
  let value: BoardView = { scrollX: 0, scrollY: 0, zoom: 1, width: 0, height: 0, key: "", turn: null, note: null, box: null, clickedTurn: null, fresh: null, busy: false };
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

interface Job { id: string; label: string; about: string }
interface Notice { text: string; error: boolean; retry?: () => void }

const WORKING: Record<BoardTask, string> = {
  map: "Drawing a diagram for your note…", question: "Thinking of questions…", steps: "Finding small next steps…", teach: "Writing a short lesson…",
  sources: "Looking for notes and articles…", counter: "Thinking about the other side…", expand: "Breaking the box into parts…", why: "Finding the reason…",
  step: "Finding the smallest next step…", notes: "Looking through your notes…", check: "Checking…",
};

/**
 * A board document's canvas, full page. Changes are saved into the document's
 * drawing block a moment after they stop, and at once when the board closes or
 * the page is hidden. A newer copy from another device replaces the scene shown.
 *
 * With AI diagrams on, each new note is answered beside it, in green, the way the
 * board's menu says: with which model, as what, how big, and only when asked if the
 * person prefers. Each answer is one step Undo removes, and has a bar to draw it
 * again, keep it or take it away. The AI never changes the person's shapes.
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
  const [jobs, setJobs] = useState<Job[]>([]);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [view] = useState(createView);
  // Notes on the board when it opened (or arrived from another device) are never answered on their own.
  const knownNotes = useRef<Set<string> | null>(null);
  const askedNotes = useRef(new Set<string>());
  const running = useRef(new Set<AbortController>());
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

  /** Runs one piece of AI work with its line in the status pill; a failure offers Try again. */
  async function work(task: BoardTask, about: string, run: (signal: AbortSignal) => Promise<void>, label = WORKING[task]) {
    const controller = new AbortController();
    const job: Job = { id: crypto.randomUUID(), label, about };
    running.current.add(controller);
    setNotice(null);
    setJobs((current) => [...current, job]);
    try { await run(controller.signal); }
    catch (error) {
      if (!controller.signal.aborted) {
        setNotice({ error: true, text: error instanceof Error && error.message ? error.message : "The AI couldn't answer just now.",
          retry: () => void work(task, about, run, label) });
      }
    } finally {
      running.current.delete(controller);
      setJobs((current) => current.filter((item) => item.id !== job.id));
    }
  }

  async function ask(request: Omit<BoardAsk, "reads" | "nearby" | "board"> & { near: Box & { id: string } }): Promise<BoardAnswer> {
    const { near, ...rest } = request;
    const elements = latest.current.elements;
    const { reads, model } = extrasRef.current.ai;
    const answer = await app.current!.ask({ model, ...rest, reads,
      nearby: nearbyNotes(elements, { ...near, text: "" }), ...(reads === "board" || reads === "vault" ? { board: boardWords(elements, near.id) } : {}) });
    if (answer.costMicros) saveExtras({ ...extrasRef.current, spend: addBoardSpend(extrasRef.current.spend, answer.costMicros) });
    return answer;
  }

  const credit = (answer: BoardAnswer): Partial<BoardTurnInfo> => ({ model: answer.model, modelLabel: answer.modelLabel, ...(answer.costMicros ? { costMicros: answer.costMicros } : {}) });

  async function diagramPiece(request: Parameters<typeof ask>[0], more: Partial<BoardTurnInfo> = {}): Promise<Piece> {
    const answer = await ask(request);
    const source = findMermaidFences(mermaidDiagramReply(answer.reply))[0]?.source.trim();
    if (!source) throw new Error("The AI didn't send back a diagram. Try again, or pick another model.");
    const made = await diagramShapes(source, extrasRef.current.ai.look);
    if (!made.shapes.length) throw new Error("The AI's diagram was empty. Try again, or pick another model.");
    return { ...made, info: { task: "map", about: request.note, kind: request.kind, size: request.size, source, ...credit(answer), ...more } };
  }

  /** Every kind of answer but a diagram, as shapes. */
  async function answerPieces(task: Exclude<BoardRole, "map"> | "why" | "step" | "expand", request: Parameters<typeof ask>[0]): Promise<Piece[]> {
    const look = extrasRef.current.ai.look;
    if (task === "sources") {
      const [notes, articles] = await Promise.all([app.current!.findNotes(request.note, request.signal).catch(() => []), app.current!.findArticles(request.note, request.signal).catch(() => [])]);
      const links = [...notes.slice(0, 3), ...articles.slice(0, 2)];
      return links.length ? [{ shapes: linkShapes(links, look), info: { task, about: request.note } }] : [];
    }
    const answer = await ask(request);
    const info = { task, about: request.note, ...credit(answer) };
    const empty = () => new Error("The AI's answer was empty. Try again, or pick another model.");
    if (task === "teach") {
      const lesson = boardLesson(answer.reply);
      if (!lesson.steps.length) throw empty();
      return [{ info, shapes: columnShapes([...lesson.steps.map((text) => ({ text, joined: true })), ...(lesson.check ? [{ text: lesson.check.question, sticky: true }] : [])], look),
        ...(lesson.check ? { check: lesson.check } : {}) }];
    }
    if (task === "counter" || task === "why") {
      const text = boardSentence(answer.reply);
      if (!text) throw empty();
      return [{ info, shapes: stickyShapes([text], look) }];
    }
    const lines = boardLines(answer.reply, task === "step" ? 1 : task === "expand" ? 4 : 3);
    if (!lines.length) throw empty();
    if (task === "question") return [{ info, shapes: stickyShapes(lines, look) }];
    if (task === "steps") {
      const choice = lines.length > 1 ? newTurnId() : undefined;
      // The one request's cost is shown once, on the first step.
      return lines.map((text, index) => ({ shapes: columnShapes([{ text }], look), info: { ...info, ...(index ? { costMicros: undefined } : {}), ghost: true, choice } }));
    }
    return [{ info: { ...info, ghost: true }, shapes: columnShapes(lines.map((text) => ({ text })), look) }];
  }

  /** Puts answers on the board, beside the note or box they are about, if it is still there. */
  function put(pieces: Piece[], about: { id: string; kind: "note" | "box"; fallback?: Box }, options: { arrange?: "row" | "column"; replace?: ReadonlySet<string>; at?: { x: number; y: number }; from?: string } = {}) {
    const board = api.current;
    if (!board || !pieces.length) return;
    const scene = board.getSceneElementsIncludingDeleted();
    // The note may have moved, or been deleted, while the AI was thinking.
    const near = about.kind === "note" ? boardNotes(scene).find((note) => note.id === about.id) : scene.find((shape) => shape.id === about.id && !shape.isDeleted);
    if (!near && !about.fallback) return;
    for (const piece of pieces) if (piece.files) board.addFiles(Object.values(piece.files));
    const box = about.kind === "box" ? scene.find((shape) => shape.id === about.id && !shape.isDeleted) : undefined;
    const turn = box ? boardTurns(scene).get(boardAIMark(box)?.turn ?? "") : undefined;
    const others = turn ? scene.filter((shape) => turn.ids.includes(shape.id) && shape.id !== about.id && shape.type !== "text" && shape.type !== "arrow") : [];
    const made = withPieces(scene, pieces, { answers: about.id, near: near ?? about.fallback!, ...(turn && box ? besideDiagram(box, turn.bounds, others) : {}), look: extrasRef.current.ai.look, ...options });
    board.updateScene({ elements: made.scene, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
    view.set({ fresh: made.turns.at(-1) ?? null, box: null, clickedTurn: null });
    if (!box) return;
    // Asked for on one box, so it must be seen: the board moves only when part of the answer is out of sight.
    const added = new Set(made.turns), now = view.get();
    const shapes = made.scene.filter((shape) => !shape.isDeleted && added.has(boardAIMark(shape)?.turn ?? ""));
    const area = boundsOf(shapes);
    const left = (area.x + now.scrollX) * now.zoom, top = (area.y + now.scrollY) * now.zoom;
    if (left < 0 || top < 60 || left + area.width * now.zoom > now.width || top + area.height * now.zoom > now.height - 60) board.scrollToContent([box, ...shapes], { animate: true });
  }

  function answerNote(note: BoardNote) {
    if (!app.current) return;
    askedNotes.current.add(note.id);
    const { roles, kind, size, compare, model } = extrasRef.current.ai;
    for (const role of roles) {
      const request = { task: role, note: note.text, near: note };
      if (role === "map" && compare) {
        const models = boardCompareModels({ ...extrasRef.current.ai }, model ?? app.current.documentModel);
        void work("map", note.id, async (signal) => {
          const drawn = await Promise.allSettled(models.map((item) => diagramPiece({ ...request, kind, size, model: item, signal })));
          signal.throwIfAborted();
          const pieces = drawn.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
          const failed = drawn.find((result) => result.status === "rejected");
          if (!pieces.length) throw failed?.reason;
          const choice = newTurnId();
          put(pieces.length > 1 ? pieces.map((piece) => ({ ...piece, info: { ...piece.info, ghost: true, choice } })) : pieces, { id: note.id, kind: "note" }, { arrange: "row" });
          // Three diagrams in a row rarely fit beside a note; a comparison is only one when all are in sight.
          const drawnTurns = new Set([...boardTurns(api.current?.getSceneElements() ?? []).values()].filter((turn) => turn.info?.choice === choice).map((turn) => turn.id));
          const drawnShapes = (api.current?.getSceneElements() ?? []).filter((shape) => shape.id === note.id || drawnTurns.has(boardAIMark(shape)?.turn ?? ""));
          if (drawnTurns.size) api.current?.scrollToContent(drawnShapes, { fitToViewport: true, viewportZoomFactor: 0.9, maxZoom: 1, animate: true,
            // Clear of the open properties panel, which covers the left of a wide board.
            ...(view.get().width > 900 ? { canvasOffsets: { left: 230 } } : {}) });
          if (failed) setNotice({ error: false, text: `${pieces.length} of ${models.length} models drew it. ${failed.reason instanceof Error ? failed.reason.message : ""}`.trim() });
        }, "Three models are drawing…");
      } else if (role === "map") {
        void work("map", note.id, async (signal) => { const piece = await diagramPiece({ ...request, kind, size, signal }); signal.throwIfAborted(); put([piece], { id: note.id, kind: "note" }); });
      } else {
        void work(role, note.id, async (signal) => {
          const pieces = await answerPieces(role, { ...request, signal });
          signal.throwIfAborted();
          if (!pieces.length) { setNotice({ error: false, text: "No notes or articles found for this." }); return; }
          put(pieces, { id: note.id, kind: "note" });
        });
      }
    }
  }

  function redraw(turn: BoardTurn, action: Extract<BarAction, { type: "redraw" }>) {
    const info = turn.info;
    if (!info) return;
    // A suggestion drawn again replaces the whole set it was one of.
    const replace = new Set([...boardTurns(latest.current.elements).values()].filter((item) => item.id === turn.id || (info.choice && item.info?.choice === info.choice)).map((item) => item.id));
    const model = action.model ?? info.model ?? null;
    const near = { ...turn.bounds, id: turn.answers };
    const fallback = { x: turn.bounds.x - 80, y: turn.bounds.y, width: 0, height: 0 };
    const kind: "note" | "box" = boardNotes(latest.current.elements).some((note) => note.id === turn.answers) ? "note" : "box";
    const from = kind === "box" ? turn.answers : undefined;
    void work(info.task, turn.id, async (signal) => {
      const request = { task: info.task, note: info.about, near, model, signal, ...(from ? { diagram: diagramWords(turn.answers) } : {}) };
      const pieces = info.task === "map"
        ? [await diagramPiece({ ...request, kind: action.kind ?? info.kind ?? "auto", size: info.size ?? "m", redraw: { change: action.change, source: info.source ?? turn.words.join("\n") } })]
        : await answerPieces(info.task as Parameters<typeof answerPieces>[0], request);
      signal.throwIfAborted();
      put(pieces, { id: turn.answers, kind, fallback }, { replace, at: turn.bounds, from });
    }, info.task === "map" ? "Drawing it again…" : WORKING[info.task]);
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
    if (action === "notes") {
      void work("notes", box.id, async (signal) => {
        const links = (await app.current!.findNotes(words, signal)).slice(0, 3);
        signal.throwIfAborted();
        if (!links.length) { setNotice({ error: false, text: "None of your notes match this box." }); return; }
        put([{ shapes: linkShapes(links, extrasRef.current.ai.look), info: { task: "notes", about: words } }], { id: box.id, kind: "box" }, { from: box.id });
      });
    } else {
      void work(action, box.id, async (signal) => {
        const pieces = await answerPieces(action, { task: action, note: words, near, diagram: diagramWords(box.id), signal });
        signal.throwIfAborted();
        put(pieces, { id: box.id, kind: "box" }, { from: box.id });
      });
    }
    focusBoard();
  }

  async function checkAnswer(box: Shape, check: { question: string; answer: string }, reply: string) {
    const about = boardTurns(latest.current.elements).get(boardAIMark(box)?.turn ?? "")?.info?.about ?? check.question;
    const answer = await ask({ task: "check", note: about, near: box, check: { ...check, reply } });
    return boardSentence(answer.reply) || "The AI's answer was empty. Try again.";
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
    const controllers = running.current;
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", leave);
    return () => {
      document.removeEventListener("visibilitychange", hide); window.removeEventListener("pagehide", leave);
      window.clearTimeout(aiTimer.current);
      for (const controller of controllers) controller.abort();
      flush.current();
    };
  }, []);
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
    else { for (const controller of running.current) controller.abort(); running.current.clear(); setNotice(null); setMenuOpen(false); }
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
      const box = tool.type === "selection" || tool.type === "hand" ? boardBoxAt(latest.current.elements, pointer.origin.x, pointer.origin.y) : null;
      view.set({ box: box?.id ?? null, clickedTurn: box ? boardAIMark(box)?.turn ?? null : null, fresh: null });
    },
    onLinkOpen: (element, event) => {
      const documentId = boardLinkedDocument(element.link);
      if (!documentId) return;
      event.preventDefault();
      app.current?.openDocument(documentId);
    },
    onDuplicate: (next, previous) => splitDuplicates(next as readonly Shape[], previous as readonly Shape[]),
  }), [readOnly, view]);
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
    {aiEnabled && actions ? <BoardOverlay view={view} elements={() => latest.current.elements} actions={actions} jobs={jobs} asked={askedNotes.current}
      onBar={onBar} onBox={onBox} onCheck={checkAnswer} onAskNote={(note) => { answerNote(note); focusBoard(); }} /> : null}
    {menuOpen && aiEnabled && actions ? <MenuPlace root={root}><BoardAIMenu settings={extras.ai} spend={extras.spend} actions={actions} onChange={changeSettings} onClose={() => setMenuOpen(false)} /></MenuPlace> : null}
    {notice || jobs.length ? <div className={`board-ai-status${notice?.error ? " is-error" : ""}`} role={notice?.error ? "alert" : "status"}>
      {jobs.length ? <span>{jobs.at(-1)!.label}{jobs.length > 1 ? ` (${jobs.length})` : ""}</span> : <>
        <span>{notice!.text}</span>
        {notice!.retry ? <button type="button" onClick={() => { const retry = notice!.retry; setNotice(null); retry?.(); }}>Try again</button> : null}
        <button type="button" aria-label="Dismiss" onClick={() => setNotice(null)}>×</button>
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

/** The bars and buttons that float over the canvas, redrawn as it moves without redrawing the canvas itself. */
function BoardOverlay({ view, elements, actions, jobs, asked, onBar, onBox, onCheck, onAskNote }: {
  view: ReturnType<typeof createView>; elements: () => readonly Shape[]; actions: BoardActions; jobs: Job[]; asked: ReadonlySet<string>;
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
  const clicked = turn && now.box ? scene.find((shape) => shape.id === now.box && !shape.isDeleted && boardAIMark(shape)?.turn === turn.id) : undefined;
  const box = clicked && !turn?.info?.ghost ? clicked : undefined;
  const boxRect = box ? place(box) : null;
  const choices = [...turns.values()].filter((item) => item.info?.choice);
  const note = now.note ? boardNotes(scene).find((item) => item.id === now.note) : undefined;
  const answered = note ? [...turns.values()].some((item) => item.answers === note.id) || (asked.has(note.id) && jobs.some((job) => job.about === note.id)) : true;
  const noteRect = note && !answered ? place(note) : null;
  return <div className="board-ai-overlay">
    {choices.map((item) => { const at = place(item.bounds); return onScreen(at) ? <BoardChoice key={item.id} turn={item} rect={at} small={item.info?.task !== "map"}
      onKeep={() => onBar(item, { type: "keep" })} onRemove={() => onBar(item, { type: "remove" })} /> : null; })}
    {turn?.info && !turn.info.choice && rect && onScreen(rect) ? <>
      <BoardTurnBar key={turn.id} turn={turn} rect={rect} board={board} busy={jobs.some((job) => job.about === turn.id)} actions={actions} onAction={(action) => onBar(turn, action)} />
      {turnCaption(turn) ? <div className="board-ai-caption" style={{ left: Math.max(8, rect.x), top: rect.y + rect.height + 8 }}>{turnCaption(turn)}</div> : null}
    </> : null}
    {box && boxRect && onScreen(boxRect) ? <>
      <div className="board-ai-outline" style={{ left: boxRect.x - 5, top: boxRect.y - 5, width: boxRect.width + 10, height: boxRect.height + 10 }} />
      <BoardBoxMenu key={box.id} rect={boxRect} board={board} link={box.link} check={boardAIMark(box)?.check} onAction={(action) => onBox(box, action)} onCheck={(reply) => onCheck(box, boardAIMark(box)!.check!, reply)} />
    </> : null}
    {note && noteRect && onScreen(noteRect) ? <button type="button" className="board-ai-pill is-note" style={{ left: Math.max(8, noteRect.x + noteRect.width / 2), top: Math.min(now.height - 110, noteRect.y + noteRect.height + 14) }}
      onClick={() => onAskNote(note)}>Ask AI</button> : null}
  </div>;
}
