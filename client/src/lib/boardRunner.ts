import { exportToSvg, getCommonBounds, serializeAsJSON } from "@excalidraw/excalidraw";
import type { BinaryFiles } from "@excalidraw/excalidraw/types";
import { drawingMarkdown, readDrawing } from "./documentDrawing";
import {
  boardAIMark, boardLesson, boardLines, boardNotes, boardSentence, boardTurns, boardWords, boundsOf, finishedLines, nearbyNotes, partialMermaid,
  type BoardActions, type BoardAnswer, type BoardAsk, type BoardTask, type BoardTurnInfo, type Box,
} from "./boardAI";
import { addBoardSpend, boardExtrasField, readBoardExtras, type BoardExtras, type BoardLook, type BoardRole } from "./boardAISettings";
import { besideDiagram, blankShape, columnShapes, diagramShapes, linkShapes, newTurnId, stickyShapes, withPieces, type Piece, type Shape } from "./boardShapes";
import { findMermaidFences, mermaidDiagramReply } from "./mermaidDiagrams";

/** The canvas an open board gives its AI work. Without one, answers go into the saved document. */
export interface BoardSurface {
  scene(): readonly Shape[];
  extras(): BoardExtras;
  /** The person is dragging, drawing or typing: an answer waits until they let go. */
  busy(): boolean;
  commit(change: { elements?: Shape[]; files?: BinaryFiles; extras?: BoardExtras }): void;
  drew(turns: string[]): void;
  /** Brings an area into sight when part of it isn't; `fit` zooms out for it too. */
  show(area: Box, fit: boolean): void;
}

/** Where an answer goes: beside a note or one AI box, or over the answer it replaces. */
export interface BoardPlace {
  id: string; kind: "note" | "box";
  /** Used when the note or box is gone. */
  fallback?: Box;
  arrange?: "row" | "column"; replace?: ReadonlySet<string>; at?: Box; from?: string;
}

export interface BoardWork {
  task: BoardTask;
  /** The note, box or answer it is about. */
  about: string;
  label: string;
  place: BoardPlace;
  /** Room kept for it until its real size is known. */
  size: { width: number; height: number };
  /** Bring its place into sight as it starts; "fit" zooms out to hold all of it. Never again after that: the person may be elsewhere. */
  show?: "pan" | "fit";
  /** What to say when there is nothing to put on the board. */
  nothing?: string;
  run: (work: { signal: AbortSignal; draft: (build: Draft) => void; note: (text: string) => void }) => Promise<Piece[]>;
}
type Draft = () => Piece[] | Promise<Piece[]>;

export interface BoardJob { id: string; label: string; about: string }
/** An answer being written, as far as it has got. It isn't on the board yet, so it is never saved or undone. */
export interface BoardPreview { id: string; label: string; area: Box; svg: SVGSVGElement | null; /** The answer underneath that it will replace. */ over?: Box }
export interface BoardNotice { text: string; error: boolean; retry?: () => void }
export interface BoardRunnerState { jobs: readonly BoardJob[]; previews: readonly BoardPreview[]; notice: BoardNotice | null }

interface Running { job: BoardJob; work: BoardWork; controller: AbortController; near: Box | null; draft: Draft | null; drawing: boolean; fresh: boolean; done: boolean; reserved: Box | null }

const DRAFT_PAUSE_MS = 180;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * One board's AI work. It lives outside the board's component, so closing the board or opening
 * another document doesn't stop an answer: it lands on the canvas if the board is open by then,
 * and otherwise in the saved document, added to whatever is there at that moment.
 */
export class BoardRunner {
  private state: BoardRunnerState = { jobs: [], previews: [], notice: null };
  private readonly listeners = new Set<() => void>();
  private readonly running = new Map<string, Running>();
  private surface: BoardSurface | null = null;
  /** Spent but not yet added to the board's month. */
  private owed = 0;
  /** The newest the app passed; they read current state, so they work after the board has closed. */
  actions: BoardActions | null = null;

  getState = () => this.state;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private set(change: Partial<BoardRunnerState>) { this.state = { ...this.state, ...change }; for (const listener of this.listeners) listener(); }
  setNotice(notice: BoardNotice | null) { this.set({ notice }); }

  attach(surface: BoardSurface) {
    this.surface = surface;
    for (const item of this.running.values()) { this.reserve(item); item.fresh = Boolean(item.draft); void this.draw(item); }
  }
  detach(surface: BoardSurface) { if (this.surface === surface) this.surface = null; }

  /** Stops everything; nothing half-written is put on the board. */
  stop() {
    for (const item of this.running.values()) { item.done = true; item.controller.abort(); }
    this.running.clear();
    this.set({ jobs: [], previews: [], notice: null });
  }

  private target(): Pick<BoardSurface, "scene" | "extras" | "commit"> | null {
    if (this.surface) return this.surface;
    const markdown = this.actions?.readBoard();
    if (!markdown) return null;
    const saved = readDrawing(markdown), extras = readBoardExtras(markdown);
    return {
      scene: () => (saved.elements ?? []) as readonly Shape[], extras: () => extras,
      commit: (change) => this.actions?.writeBoard(drawingMarkdown(
        serializeAsJSON(change.elements ?? (saved.elements ?? []) as Shape[], saved.appState ?? {}, { ...saved.files, ...change.files }, "local"),
        boardExtrasField(change.extras ?? extras))),
    };
  }

  /** Runs one piece of AI work; a failure offers Try again. */
  async start(work: BoardWork) {
    const item: Running = { job: { id: crypto.randomUUID(), label: work.label, about: work.about }, work, controller: new AbortController(), near: null, draft: null, drawing: false, fresh: false, done: false, reserved: null };
    const { signal } = item.controller;
    this.running.set(item.job.id, item);
    this.set({ jobs: [...this.state.jobs, item.job], notice: null });
    this.reserve(item);
    if (work.show && item.reserved) this.surface?.show(item.near ? boundsOf([item.near, item.reserved]) : item.reserved, work.show === "fit");
    try {
      let said = "";
      const pieces = await work.run({ signal, note: (text) => { said = text; }, draft: (build) => { item.draft = build; item.fresh = true; void this.draw(item); } });
      signal.throwIfAborted();
      while (pieces.length && this.surface?.busy()) { await wait(150); signal.throwIfAborted(); }
      item.done = true;
      if (pieces.length) this.put(item, pieces);
      const text = pieces.length ? said : work.nothing;
      if (text) this.set({ notice: { error: false, text } });
    } catch (error) {
      if (!signal.aborted) this.set({ notice: { error: true, text: error instanceof Error && error.message ? error.message : "The AI couldn't answer just now.", retry: () => void this.start(work) } });
    } finally {
      item.done = true;
      this.running.delete(item.job.id);
      this.set({ jobs: this.state.jobs.filter((job) => job.id !== item.job.id), previews: this.state.previews.filter((preview) => preview.id !== item.job.id) });
      this.settle();
    }
  }

  /** Adds what was spent on an answer that never reached the board. */
  private settle() {
    if (!this.owed) return;
    try { const target = this.target(); target?.commit({ extras: this.extras(target.extras()) }); } catch { /* the board can't be read: its total stays as it was */ }
  }
  private extras(now: BoardExtras): BoardExtras {
    const owed = this.owed;
    this.owed = 0;
    return owed ? { ...now, spend: addBoardSpend(now.spend, owed) } : now;
  }

  /** Where pieces go on the board as it is now. The note may have moved, or been deleted, while the AI was thinking. */
  private layout(item: Running, scene: readonly Shape[], pieces: Piece[], look: BoardLook, arrows = true) {
    const { place } = item.work;
    const box = place.kind === "box" ? scene.find((shape) => shape.id === place.id && !shape.isDeleted) : undefined;
    const near = place.kind === "note" ? boardNotes(scene).find((note) => note.id === place.id) : box;
    if (!near && !place.fallback) return null;
    const turn = box ? boardTurns(scene).get(boardAIMark(box)?.turn ?? "") : undefined;
    const others = turn ? scene.filter((shape) => turn.ids.includes(shape.id) && shape.id !== place.id && shape.type !== "text" && shape.type !== "arrow") : [];
    const beside = turn && box ? besideDiagram(box, turn.bounds, others) : undefined;
    const still = near && item.near && near.x === item.near.x && near.y === item.near.y;
    item.near ??= near ? { x: near.x, y: near.y, width: near.width, height: near.height } : null;
    const avoid = [...this.running.values()].flatMap((other) => other !== item && other.reserved && !other.done ? [other.reserved] : []);
    const made = withPieces(scene, pieces, { answers: place.id, near: near ?? place.fallback!, ...beside, look, arrange: place.arrange, replace: place.replace, from: arrows ? place.from : undefined, avoid,
      // Where its draft has been showing, unless the note moved. On the left side it grows away from the box, so it is placed anew.
      at: place.at ?? (still && beside?.side !== "left" && item.reserved ? item.reserved : undefined) });
    const added = new Set(made.turns);
    return { ...made, shapes: made.scene.filter((shape) => !shape.isDeleted && added.has(boardAIMark(shape)?.turn ?? "")) };
  }

  /** Marks the spot an answer is coming to. */
  private reserve(item: Running) {
    if (!this.surface || item.done || item.reserved) return;
    const spot = this.layout(item, this.surface.scene(), [{ shapes: [blankShape(item.work.size)], info: { task: item.work.task, about: "" } }], "drawn", false);
    if (!spot) return;
    item.reserved = boundsOf(spot.shapes);
    this.showDraft(item, item.reserved, null);
  }
  private showDraft(item: Running, area: Box, svg: SVGSVGElement | null) {
    const preview: BoardPreview = { id: item.job.id, label: item.job.label, area, svg, over: item.work.place.at };
    const at = this.state.previews.findIndex((other) => other.id === preview.id);
    this.set({ previews: at < 0 ? [...this.state.previews, preview] : this.state.previews.map((other, index) => index === at ? preview : other) });
  }

  /** Draws the answer as far as it is written, then again while more has arrived. */
  private async draw(item: Running) {
    if (item.drawing) return;
    item.drawing = true;
    while (item.fresh && !item.done && this.surface) {
      item.fresh = false;
      try {
        const pieces = await item.draft!();
        const surface = this.surface as BoardSurface | null;
        if (item.done || !surface) break;
        const spot = pieces.length ? this.layout(item, surface.scene(), pieces, surface.extras().ai.look) : null;
        if (spot?.shapes.length) {
          const shapes = spot.shapes.filter((shape) => shape.opacity !== 0);
          const [left, top, right, bottom] = getCommonBounds(shapes);
          const svg = await exportToSvg({ elements: shapes as Parameters<typeof exportToSvg>[0]["elements"], appState: { exportBackground: false }, files: Object.assign({}, ...pieces.map((piece) => piece.files)), exportPadding: 0, skipInliningFonts: true });
          if (item.done) break;
          const area = { x: left, y: top, width: right - left, height: bottom - top };
          const answer = boundsOf(shapes.filter((shape) => shape.type !== "arrow"));
          item.reserved = { x: answer.x, y: answer.y, width: Math.max(answer.width, item.work.size.width), height: Math.max(answer.height, item.work.size.height) };
          this.showDraft(item, area, svg);
        }
      } catch { /* not enough of it to draw yet: what is shown stays */ }
      await wait(DRAFT_PAUSE_MS);
    }
    item.drawing = false;
  }

  /** Puts a finished answer on the board, as one step Undo removes. */
  private put(item: Running, pieces: Piece[]) {
    const target = this.target();
    if (!target) return;
    const extras = target.extras();
    const made = this.layout(item, target.scene(), pieces, extras.ai.look);
    if (!made) return;
    target.commit({ elements: made.scene, files: Object.assign({}, ...pieces.map((piece) => piece.files)), extras: this.extras(extras) });
    this.surface?.drew(made.turns);
  }

  async ask(request: Omit<BoardAsk, "reads" | "nearby" | "board"> & { near: Box & { id: string } }): Promise<BoardAnswer> {
    const { near, ...rest } = request;
    const target = this.target();
    if (!target || !this.actions) throw new Error("This board is no longer open.");
    const scene = target.scene(), { reads, model } = target.extras().ai;
    const answer = await this.actions.ask({ model, ...rest, reads,
      nearby: nearbyNotes(scene, { ...near, text: "" }), ...(reads === "board" || reads === "vault" ? { board: boardWords(scene, near.id) } : {}) });
    this.owed += answer.costMicros ?? 0;
    return answer;
  }

  /** A reply to "Check me", as one sentence. */
  async check(request: Parameters<BoardRunner["ask"]>[0]): Promise<string> {
    const answer = await this.ask(request);
    this.settle();
    return boardSentence(answer.reply) || "The AI's answer was empty. Try again.";
  }

  async diagram(request: Parameters<BoardRunner["ask"]>[0], look: BoardLook, more: Partial<BoardTurnInfo>, draft: (build: () => Promise<Piece>) => void): Promise<Piece> {
    const info: BoardTurnInfo = { task: "map", about: request.note, kind: request.kind, size: request.size, ...more };
    let drawn = "";
    const answer = await this.ask({ ...request, onText: (reply) => {
      const source = partialMermaid(reply);
      if (!source || source === drawn) return;
      drawn = source;
      draft(async () => ({ ...await diagramShapes(source, look), info }));
    } });
    const source = findMermaidFences(mermaidDiagramReply(answer.reply))[0]?.source.trim();
    if (!source) throw new Error("The AI didn't send back a diagram. Try again, or pick another model.");
    const made = await diagramShapes(source, look);
    if (!made.shapes.length) throw new Error("The AI's diagram was empty. Try again, or pick another model.");
    return { ...made, info: { ...info, source, ...credit(answer) } };
  }

  async answer(task: BoardAnswerTask, request: Parameters<BoardRunner["ask"]>[0], look: BoardLook, draft: (build: Draft) => void): Promise<Piece[]> {
    if (task === "sources" || task === "notes") {
      const [notes, articles] = await Promise.all([task === "notes" ? this.actions!.findNotes(request.note, request.signal) : this.actions!.findNotes(request.note, request.signal).catch(() => []),
        task === "notes" ? [] : this.actions!.findArticles(request.note, request.signal).catch(() => [])]);
      const links = [...notes.slice(0, 3), ...articles.slice(0, 2)];
      return links.length ? [{ shapes: linkShapes(links, look), info: { task, about: request.note } }] : [];
    }
    const info = { task, about: request.note };
    const answer = await this.ask({ ...request, onText: (reply) => draft(() => answerPieces(task, task === "why" || task === "counter" ? reply : finishedLines(reply), info, look)) });
    const pieces = answerPieces(task, answer.reply, { ...info, ...credit(answer) }, look);
    if (!pieces.length) throw new Error("The AI's answer was empty. Try again, or pick another model.");
    return pieces;
  }
}

export type BoardAnswerTask = Exclude<BoardRole, "map"> | "why" | "step" | "expand" | "notes";

const credit = (answer: BoardAnswer): Partial<BoardTurnInfo> => ({ model: answer.model, modelLabel: answer.modelLabel, ...(answer.costMicros ? { costMicros: answer.costMicros } : {}) });

/** Every kind of written answer but a diagram, as shapes; none while there is nothing to show. */
function answerPieces(task: Exclude<BoardAnswerTask, "sources" | "notes">, reply: string, info: BoardTurnInfo, look: BoardLook): Piece[] {
  if (task === "teach") {
    const lesson = boardLesson(reply);
    return lesson.steps.length ? [{ info, shapes: columnShapes([...lesson.steps.map((text) => ({ text, joined: true })), ...(lesson.check ? [{ text: lesson.check.question, sticky: true }] : [])], look),
      ...(lesson.check ? { check: lesson.check } : {}) }] : [];
  }
  if (task === "counter" || task === "why") {
    const text = boardSentence(reply);
    return text ? [{ info, shapes: stickyShapes([text], look) }] : [];
  }
  const lines = boardLines(reply, task === "step" ? 1 : task === "expand" ? 4 : 3);
  if (!lines.length) return [];
  if (task === "question") return [{ info, shapes: stickyShapes(lines, look) }];
  if (task === "steps") {
    const choice = lines.length > 1 ? newTurnId() : undefined;
    // The one request's cost is shown once, on the first step.
    return lines.map((text, index) => ({ shapes: columnShapes([{ text }], look), info: { ...info, ...(index ? { costMicros: undefined } : {}), ghost: true, choice } }));
  }
  return [{ info: { ...info, ghost: true }, shapes: columnShapes(lines.map((text) => ({ text })), look) }];
}

const runners = new Map<string, BoardRunner>();
/** The one runner of a board, whichever component shows it and whether or not one does. */
export function boardRunner(boardId: string): BoardRunner {
  const runner = runners.get(boardId) ?? new BoardRunner();
  runners.set(boardId, runner);
  return runner;
}
