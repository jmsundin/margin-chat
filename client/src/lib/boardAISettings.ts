/**
 * How the AI joins in on one board: the menu under "AI diagrams on" (2027-01-01). Kept in the
 * drawing itself, in a `marginChat` field Excalidraw ignores, so it follows the board between
 * devices. Turning the AI on or off stays a choice of this device.
 */
import type { BackendServiceId } from "../types";
import { BACKEND_SERVICE_OPTIONS, isBackendServiceId, isBackendServiceModelId } from "./services";
import { getModelListPrice } from "@margin-chat/workspace-contracts/modelPrices";
import { readDrawing } from "./documentDrawing";

export type BoardWhen = "new" | "ask" | "questions";
export type BoardKind = "auto" | "flow" | "mind" | "causes" | "options" | "timeline";
export type BoardSize = "s" | "m" | "l";
export type BoardRole = "map" | "question" | "steps" | "teach" | "sources" | "counter";
export type BoardReads = "note" | "nearby" | "board" | "vault";
export type BoardLook = "drawn" | "clean";
export interface BoardModel { serviceId: BackendServiceId; modelId: string }

export interface BoardAISettings {
  when: BoardWhen;
  /** null: the document's own model. */
  model: BoardModel | null;
  kind: BoardKind;
  size: BoardSize;
  roles: BoardRole[];
  reads: BoardReads;
  look: BoardLook;
  /** Draw each diagram with three models and keep one. */
  compare: boolean;
  compareModels: BoardModel[];
}

export const DEFAULT_BOARD_AI: BoardAISettings = { when: "new", model: null, kind: "auto", size: "m", roles: ["map"], reads: "nearby", look: "drawn", compare: false, compareModels: [] };

type Choice<T> = { id: T; label: string; hint?: string };
export const BOARD_WHENS: Choice<BoardWhen>[] = [{ id: "new", label: "Every new note" }, { id: "ask", label: "Only when I ask" }, { id: "questions", label: "Questions only", hint: "Notes that end with a question mark" }];
export const BOARD_KINDS: Choice<BoardKind>[] = [{ id: "auto", label: "Let AI pick" }, { id: "flow", label: "Flow" }, { id: "mind", label: "Mind map" }, { id: "causes", label: "Causes" }, { id: "options", label: "Options" }, { id: "timeline", label: "Timeline" }];
export const BOARD_SIZES: Choice<BoardSize>[] = [{ id: "s", label: "Small · 6", hint: "Up to 6 boxes" }, { id: "m", label: "Medium · 12", hint: "Up to 12 boxes" }, { id: "l", label: "Large · 20", hint: "Up to 20 boxes" }];
export const BOARD_ROLES: Array<Choice<BoardRole> & { hint: string }> = [
  { id: "map", label: "Maps it out", hint: "A diagram beside the note" },
  { id: "question", label: "Questions it", hint: "2 or 3 questions on what's missing" },
  { id: "steps", label: "Suggests next steps", hint: "Three small steps, dashed; keep one" },
  { id: "teach", label: "Teaches it", hint: "Step by step, then Check me" },
  { id: "sources", label: "Adds sources", hint: "Your notes and Wikipedia, as links" },
  { id: "counter", label: "Argues the other side", hint: "The strongest objection, once" },
];
export const BOARD_READS: Choice<BoardReads>[] = [{ id: "note", label: "Just the note" }, { id: "nearby", label: "Notes nearby" }, { id: "board", label: "Whole board" }, { id: "vault", label: "Board and my vault" }];
export const BOARD_LOOKS: Choice<BoardLook>[] = [{ id: "drawn", label: "Hand-drawn" }, { id: "clean", label: "Clean" }];

const record = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const oneOf = <T,>(choices: Choice<T>[], value: unknown, fallback: T): T => choices.find((choice) => choice.id === value)?.id ?? fallback;

export const sameModel = (a: BoardModel | null | undefined, b: BoardModel | null | undefined) => a?.serviceId === b?.serviceId && a?.modelId === b?.modelId;

/** A model this app still offers, or null: a retired one falls back to the document's. */
export function readBoardModel(value: unknown): BoardModel | null {
  if (!record(value) || !isBackendServiceId(value.serviceId) || typeof value.modelId !== "string" || !isBackendServiceModelId(value.serviceId, value.modelId)) return null;
  return { serviceId: value.serviceId, modelId: value.modelId };
}

export function readBoardAISettings(value: unknown): BoardAISettings {
  if (!record(value)) return DEFAULT_BOARD_AI;
  const roles = Array.isArray(value.roles) ? BOARD_ROLES.map((role) => role.id).filter((id) => (value.roles as unknown[]).includes(id)) : [];
  return {
    when: oneOf(BOARD_WHENS, value.when, "new"), model: readBoardModel(value.model),
    kind: oneOf(BOARD_KINDS, value.kind, "auto"), size: oneOf(BOARD_SIZES, value.size, "m"),
    roles: roles.length ? roles : DEFAULT_BOARD_AI.roles,
    reads: oneOf(BOARD_READS, value.reads, "nearby"), look: oneOf(BOARD_LOOKS, value.look, "drawn"),
    compare: value.compare === true,
    compareModels: Array.isArray(value.compareModels) ? value.compareModels.map(readBoardModel).filter((model): model is BoardModel => Boolean(model)).slice(0, 3) : [],
  };
}

/** What AI on this board cost in one month, at list prices. */
export interface BoardSpend { month: string; micros: number }
export interface BoardExtras { ai: BoardAISettings; spend: BoardSpend | null }

/** The board's AI settings and spending, from its drawing. */
export function readBoardExtras(markdown: string): BoardExtras {
  try {
    const saved = (readDrawing(markdown) as unknown as Record<string, unknown>).marginChat;
    if (!record(saved)) return { ai: DEFAULT_BOARD_AI, spend: null };
    const spend = record(saved.spend) && typeof saved.spend.month === "string" && typeof saved.spend.micros === "number" && saved.spend.micros >= 0
      ? { month: saved.spend.month, micros: saved.spend.micros } : null;
    return { ai: readBoardAISettings(saved.ai), spend };
  } catch { return { ai: DEFAULT_BOARD_AI, spend: null }; }
}

/** The field saved with the drawing; nothing for a board nobody has changed, so its file stays as it was. */
export function boardExtrasField({ ai, spend }: BoardExtras): Record<string, unknown> | undefined {
  const changed = JSON.stringify(ai) !== JSON.stringify(DEFAULT_BOARD_AI);
  return changed || spend ? { marginChat: { ...(changed ? { ai } : {}), ...(spend ? { spend } : {}) } } : undefined;
}

export const boardMonth = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
export function addBoardSpend(spend: BoardSpend | null, micros: number, now = new Date()): BoardSpend {
  const month = boardMonth(now);
  return { month, micros: (spend?.month === month ? spend.micros : 0) + micros };
}

export interface BoardModelChoice extends BoardModel { label: string; note: string }

const SPEEDS: Record<string, string> = { FAST: "fastest", BALANCED: "balanced", FLAGSHIP: "most careful" };

/** "$" to "$$$" from what a model's answers cost per token, or "" with no price on record. */
function priceTier(serviceId: BackendServiceId, modelId: string): string {
  const price = getModelListPrice(serviceId, modelId);
  if (!price) return "";
  const dollars = price.output / 1_000_000;
  return dollars <= 6 ? "$" : dollars <= 18 ? "$$" : "$$$";
}

/**
 * The few models the board's menu lists: Claude's fast, balanced and flagship, and OpenAI's and
 * Google's flagships. Read from the app's own list, so the weekly model refresh keeps it current.
 */
export function boardModelChoices(): BoardModelChoice[] {
  const pick = (serviceId: BackendServiceId, badge: string) => {
    const service = BACKEND_SERVICE_OPTIONS.find((option) => option.id === serviceId);
    const model = service?.models.find((item) => item.badgeLabel === badge);
    if (!service || !model) return [];
    const lead = serviceId === "anthropic-api" ? SPEEDS[badge] : service.provider;
    return [{ serviceId, modelId: model.id, label: model.label, note: [lead, priceTier(serviceId, model.id)].filter(Boolean).join(" · ") }];
  };
  return [...pick("anthropic-api", "FAST"), ...pick("anthropic-api", "BALANCED"), ...pick("anthropic-api", "FLAGSHIP"), ...pick("openai-api", "FLAGSHIP"), ...pick("gemini-api", "FLAGSHIP")];
}

/** The three models a comparison draws with: the chosen ones, filled up with the board's own and the menu's. */
export function boardCompareModels(settings: BoardAISettings, documentModel: BoardModel): BoardModel[] {
  const choices = boardModelChoices();
  const other = choices.filter((choice) => choice.serviceId !== "anthropic-api");
  const all = [...settings.compareModels, settings.model ?? documentModel, choices[0], other[0], ...choices].filter(Boolean);
  const unique: BoardModel[] = [];
  for (const { serviceId, modelId } of all) if (!unique.some((model) => sameModel(model, { serviceId, modelId }))) unique.push({ serviceId, modelId });
  return unique.slice(0, 3);
}
