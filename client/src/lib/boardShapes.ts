/**
 * Turns the AI's answers into Excalidraw shapes and puts them on a board. Loaded with the board's
 * canvas only, since it needs Excalidraw itself.
 */
import { convertToExcalidrawElements } from "@excalidraw/excalidraw";
import type { BinaryFiles } from "@excalidraw/excalidraw/types";
import { BOARD_AI_COLOR, BOARD_AI_FILL, BOARD_AI_INK, BOARD_USER_COLOR, boardAIMark, boundsOf, overlaps, placeBeside, type BoardAIMark, type BoardElementLike, type BoardLink, type BoardTurnInfo, type Box } from "./boardAI";
import type { BoardLook } from "./boardAISettings";

export type Shape = ReturnType<typeof convertToExcalidrawElements>[number];
type Skeletons = NonNullable<Parameters<typeof convertToExcalidrawElements>[0]>;

// Excalidraw's own font ids: Excalifont (hand-drawn) and Nunito.
const FONT = { drawn: 5, clean: 6 } as const;
const ROUGHNESS = { drawn: 1, clean: 0 } as const;
const BOX_WIDTH = 220;

/** One answer before it is placed: its shapes, and what the board remembers about it. */
export interface Piece { shapes: Shape[]; info: BoardTurnInfo; files?: BinaryFiles; check?: { question: string; answer: string } }

export async function diagramShapes(source: string, look: BoardLook): Promise<{ shapes: Shape[]; files?: BinaryFiles }> {
  // Comes with @excalidraw/excalidraw (its own Mermaid import uses it), loaded only when a note is answered.
  const { parseMermaidToExcalidraw } = await import("@excalidraw/mermaid-to-excalidraw");
  const diagram = await parseMermaidToExcalidraw(source, { themeVariables: { fontSize: "16px" } });
  const styled = (diagram.elements as Array<Record<string, unknown>>).map((element) => ({ ...element, roughness: ROUGHNESS[look],
    ...(element.label ? { label: { ...(element.label as object), fontFamily: FONT[look] } } : {}) }));
  return { shapes: convertToExcalidrawElements(styled as unknown as Skeletons, { regenerateIds: true }), files: diagram.files };
}

/** A box with words: outlined like a diagram's, or a filled sticky. */
function boxShapes(text: string, look: BoardLook, options: { sticky?: boolean; link?: string; x?: number; y?: number } = {}): Shape[] {
  return convertToExcalidrawElements([{
    type: "rectangle", x: options.x ?? 0, y: options.y ?? 0, width: BOX_WIDTH, height: 52, roughness: ROUGHNESS[look], link: options.link ?? null,
    strokeColor: BOARD_AI_COLOR, backgroundColor: options.sticky ? BOARD_AI_FILL : "transparent", fillStyle: "solid", roundness: { type: 3 },
    label: { text, fontSize: 16, fontFamily: FONT[look], strokeColor: options.sticky ? BOARD_AI_INK : BOARD_AI_COLOR },
  }] as unknown as Skeletons, { regenerateIds: true });
}

/** An unseen shape that holds a place. */
export const blankShape = (size: { width: number; height: number }): Shape =>
  convertToExcalidrawElements([{ type: "rectangle", x: 0, y: 0, ...size, opacity: 0 }] as unknown as Skeletons, { regenerateIds: true })[0];

/** An arrow tied to the shapes at its ends, so it follows when either moves. */
function joinShapes(from: BoardElementLike, to: BoardElementLike, look: BoardLook, side: "left" | "right" | "below"): Shape {
  const start = side === "left" ? { x: from.x - 4, y: from.y + from.height / 2 } : side === "right" ? { x: from.x + from.width + 4, y: from.y + from.height / 2 } : { x: from.x + from.width / 2, y: from.y + from.height + 4 };
  const end = side === "left" ? { x: to.x + to.width + 4, y: to.y + to.height / 2 } : side === "right" ? { x: to.x - 4, y: to.y + to.height / 2 } : { x: to.x + to.width / 2, y: to.y - 4 };
  const [arrow] = convertToExcalidrawElements([{ type: "arrow", x: start.x, y: start.y, width: Math.abs(end.x - start.x), height: Math.abs(end.y - start.y),
    points: [[0, 0], [end.x - start.x, end.y - start.y]], strokeColor: BOARD_AI_COLOR, roughness: ROUGHNESS[look], endArrowhead: "arrow" }] as unknown as Skeletons, { regenerateIds: true });
  return { ...arrow, startBinding: { elementId: from.id, focus: 0, gap: 4 }, endBinding: { elementId: to.id, focus: 0, gap: 4 } } as Shape;
}

const boxOf = (shapes: Shape[]) => shapes.find((shape) => shape.type !== "text" && shape.type !== "arrow")!;
const tiedTo = <T extends BoardElementLike>(element: T, arrowIds: string[]): T => arrowIds.length
  ? { ...element, boundElements: [...((element as { boundElements?: readonly unknown[] | null }).boundElements ?? []), ...arrowIds.map((id) => ({ id, type: "arrow" }))] } : element;

/** Boxes one under another, joined by arrows when they are steps. */
export function columnShapes(items: ReadonlyArray<{ text: string; sticky?: boolean; link?: string; joined?: boolean }>, look: BoardLook): Shape[] {
  const shapes: Shape[] = [];
  let y = 0, previous: Shape | null = null;
  for (const item of items) {
    if (item.joined && previous) y += 24;
    const made = boxShapes(item.text, look, { sticky: item.sticky, link: item.link, y });
    const box = boxOf(made);
    if (item.joined && previous) {
      const arrow = joinShapes(previous, box, look, "below"), before = previous;
      const at = shapes.findIndex((shape) => shape.id === before.id);
      shapes[at] = tiedTo(shapes[at], [arrow.id]);
      made[made.indexOf(box)] = tiedTo(box, [arrow.id]);
      shapes.push(arrow);
    }
    shapes.push(...made);
    previous = box;
    y = box.y + box.height + 20;
  }
  return shapes;
}

export const stickyShapes = (texts: string[], look: BoardLook) => columnShapes(texts.map((text) => ({ text, sticky: true })), look);
export const linkShapes = (links: BoardLink[], look: BoardLook) => columnShapes(links.map((link) => ({ text: link.title, link: link.url })), look);

const GHOST_OPACITY = 75;
export const newTurnId = () => `board-ai-${crypto.randomUUID()}`;

function stamp(piece: Piece, answers: string, dx: number, dy: number): Shape[] {
  const turn = newTurnId();
  return piece.shapes.map((shape, index) => {
    const mark: BoardAIMark = { author: "ai", turn, answers, ...(index === 0 ? { info: piece.info } : {}),
      ...(piece.info.ghost && shape.strokeStyle !== "solid" ? { line: shape.strokeStyle } : {}) };
    return { ...shape, x: shape.x + dx, y: shape.y + dy,
      strokeColor: shape.type === "text" && shape.strokeColor === BOARD_AI_INK ? BOARD_AI_INK : BOARD_AI_COLOR,
      ...(piece.info.ghost && shape.opacity !== 0 ? { strokeStyle: "dashed", opacity: GHOST_OPACITY } : {}),
      groupIds: [...shape.groupIds, turn], customData: { ...shape.customData, marginChat: mark } } as Shape;
  });
}

/**
 * The board with these answers on it. They go beside `near`, side by side or stacked, covering
 * nothing already there; or exactly where an answer being redrawn was, when there is room.
 */
export function withPieces(scene: readonly Shape[], pieces: Piece[], options: {
  answers: string; near: Box; arrange?: "row" | "column"; replace?: ReadonlySet<string>; at?: { x: number; y: number };
  /** Draw an arrow from this box to each piece's first box. */
  from?: string; look: BoardLook;
  /** Which side of `near` to draw on when the right is taken by the rest of a diagram. */
  side?: "left" | "right";
  /** Spots kept for answers still being written. */
  avoid?: readonly Box[];
}): { scene: Shape[]; turns: string[] } {
  const kept = options.replace ? withoutTurns(scene, options.replace) : [...scene];
  const taken = [...kept, ...(options.avoid ?? []).map((box, index): BoardElementLike => ({ ...box, id: `avoid-${index}`, type: "rectangle" }))];
  const gap = options.arrange === "row" ? 90 : 28;
  let along = 0, across = 0;
  const spots = pieces.map((piece) => {
    const box = boundsOf(piece.shapes);
    const spot = options.arrange === "row" ? { box, x: along, y: 0 } : { box, x: 0, y: along };
    along += (options.arrange === "row" ? box.width : box.height) + gap;
    across = Math.max(across, options.arrange === "row" ? box.height : box.width);
    return spot;
  });
  const size = options.arrange === "row" ? { width: along - gap, height: across } : { width: across, height: along - gap };
  // Arrows don't count: the ones to its neighbours touch the edge of an answer being drawn again.
  const clear = (at: { x: number; y: number }) => !taken.some((shape) => !shape.isDeleted && shape.type !== "arrow" && shape.type !== "line" && overlaps({ x: at.x, y: at.y, ...size }, shape, 0));
  const origin = options.at && clear(options.at) ? options.at : placeBeside(options.near, size, taken, options.side);
  const added: Shape[] = [];
  const turns: string[] = [];
  const arrows: string[] = [];
  const source = options.from ? kept.find((shape) => shape.id === options.from) : undefined;
  pieces.forEach((piece, index) => {
    const { box, x, y } = spots[index];
    let shapes = stamp(piece, options.answers, origin.x + x - box.x, origin.y + y - box.y);
    const first = boardAIMark(shapes[0])!;
    if (source) {
      const targets = shapes.filter((shape) => shape.type !== "text" && shape.type !== "arrow");
      const joins = targets.map((target) => joinShapes(source, target, options.look, target.x + target.width < source.x ? "left" : "right"));
      arrows.push(...joins.map((arrow) => arrow.id));
      shapes = shapes.map((shape) => { const at = targets.indexOf(shape); return at < 0 ? shape : tiedTo(shape, [joins[at].id]); });
      shapes.push(...joins.map((arrow) => ({ ...arrow, ...(piece.info.ghost ? { strokeStyle: "dashed" as const, opacity: GHOST_OPACITY } : {}),
        groupIds: [...arrow.groupIds, first.turn], customData: { marginChat: { author: "ai", turn: first.turn, answers: options.answers } satisfies BoardAIMark } } as Shape)));
    }
    if (piece.check) {
      const last = shapes.filter((shape) => shape.type !== "text" && shape.type !== "arrow").at(-1);
      shapes = shapes.map((shape) => shape === last ? { ...shape, customData: { ...shape.customData, marginChat: { ...boardAIMark(shape)!, check: piece.check } } } : shape);
    }
    added.push(...shapes);
    turns.push(first.turn);
  });
  const base = source && arrows.length ? kept.map((shape) => shape.id === source.id ? changed(shape, tiedTo(shape, arrows)) : shape) : kept;
  return { scene: [...base, ...added], turns };
}

/** A changed copy of a shape already on the board, with the version bump that makes Excalidraw save and sync it. */
function changed(shape: Shape, next: Partial<Shape>): Shape {
  return { ...shape, ...next, version: shape.version + 1, versionNonce: Math.floor(Math.random() * 2 ** 31), updated: Date.now() } as Shape;
}

export function withoutTurns(scene: readonly Shape[], turns: ReadonlySet<string>): Shape[] {
  return scene.map((shape) => { const mark = boardAIMark(shape); return mark && turns.has(mark.turn) && !shape.isDeleted ? changed(shape, { isDeleted: true }) : shape; });
}

/** The person keeps an answer: a dashed one turns solid, and the other choices beside it go. */
export function keepTurn(scene: readonly Shape[], turn: string): Shape[] {
  const choice = scene.map((shape) => boardAIMark(shape)).find((mark) => mark?.turn === turn && mark.info)?.info?.choice;
  const others = new Set(choice ? scene.flatMap((shape) => { const mark = boardAIMark(shape); return mark?.info?.choice === choice && mark.turn !== turn ? [mark.turn] : []; }) : []);
  return withoutTurns(scene, others).map((shape) => {
    const mark = boardAIMark(shape);
    if (mark?.turn !== turn || shape.isDeleted) return shape;
    const { line, info, ...rest } = mark;
    const wasGhost = shape.opacity === GHOST_OPACITY && shape.strokeStyle === "dashed";
    const keptInfo = info ? { ...info, kept: true } : undefined;
    if (keptInfo) { delete keptInfo.ghost; delete keptInfo.choice; }
    return changed(shape, { ...(wasGhost ? { strokeStyle: (line ?? "solid") as Shape["strokeStyle"], opacity: 100 } : {}),
      customData: { ...shape.customData, marginChat: { ...rest, ...(keptInfo ? { info: keptInfo } : {}) } } });
  });
}

/** One AI box becomes the person's own: their ink, out of the diagram's group, and never changed by the AI again. */
export function makeBoxMine(scene: readonly Shape[], boxId: string): Shape[] {
  const box = scene.find((shape) => shape.id === boxId);
  const mark = box ? boardAIMark(box) : null;
  if (!mark) return [...scene];
  const mine = (shape: Shape) => shape.id === boxId || (shape.type === "text" && shape.containerId === boxId);
  // What the board knows about the diagram sits on its first shape; if that one leaves, the next carries it.
  const info = scene.filter(mine).map((shape) => boardAIMark(shape)?.info).find(Boolean);
  const heir = info ? scene.find((shape) => !mine(shape) && !shape.isDeleted && boardAIMark(shape)?.turn === mark.turn) : undefined;
  return scene.map((shape) => {
    if (mine(shape)) {
      const { marginChat: _mark, ...customData } = shape.customData ?? {};
      return changed(shape, { strokeColor: BOARD_USER_COLOR, opacity: 100, strokeStyle: "solid", groupIds: shape.groupIds.filter((id) => id !== mark.turn), customData });
    }
    return shape === heir ? changed(shape, { customData: { ...shape.customData, marginChat: { ...boardAIMark(shape)!, info } } }) : shape;
  });
}

/** Copies of an AI answer are an answer of their own, so removing or keeping one leaves the other. */
export function splitDuplicates(next: readonly Shape[], previous: readonly Shape[]): Shape[] {
  const had = new Set(previous.map((shape) => shape.id));
  const renamed = new Map<string, string>();
  return next.map((shape) => {
    const mark = had.has(shape.id) ? null : boardAIMark(shape);
    if (!mark) return shape;
    const turn = renamed.get(mark.turn) ?? newTurnId();
    renamed.set(mark.turn, turn);
    return { ...shape, customData: { ...shape.customData, marginChat: { ...mark, turn } } } as Shape;
  });
}

/**
 * Where an answer about one box goes: beside its whole diagram, level with the box, on the
 * side the box has open, so its arrow doesn't cross the other boxes.
 */
export function besideDiagram(box: Box, diagram: Box, others: readonly Box[]): { near: Box; side: "left" | "right" } {
  const level = others.filter((other) => other.y < box.y + box.height && other.y + other.height > box.y);
  const side = level.some((other) => other.x >= box.x + box.width) && !level.some((other) => other.x + other.width <= box.x) ? "left" : "right";
  return { near: { x: diagram.x, y: box.y, width: diagram.width, height: box.height }, side };
}
