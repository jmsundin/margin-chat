/**
 * How the vault steers a walk through Wikipedia, read only (Explore's walk, piece 5).
 * Two things, and nothing else, come from the vault:
 *  - the names of the map's topic groups, which AI may use to lean toward what the person
 *    already keeps notes on (a switch; never note text, never a group holding a note hidden from AI);
 *  - which walked articles sit near a saved note, shown as a mark on the explore map.
 * Neither writes to the vault. The marks live on this device beside the explore map.
 */

/** A topic group as the map shows it: its name and the documents in it. */
export interface MapTopicGroup { name: string; documentIds: readonly string[] }

export const MAX_TOPIC_GROUP_NAMES = 40;
const NAME_LIMIT = 80;
/** Names the map gives a box that holds leftovers, or a topic it could not name. */
const PLACEHOLDERS = new Set(["topic", "unfiled", "unlinked", "not sorted", "no group", "untitled", "new chat"]);

/**
 * The names that may go to AI: biggest groups first, without repeats, at most 40. A group that
 * holds a document hidden from AI is left out whole, since its name may come from that document.
 */
export function topicGroupNames(groups: readonly MapTopicGroup[], isHidden: (documentId: string) => boolean, limit = MAX_TOPIC_GROUP_NAMES): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  const bySize = [...groups].sort((a, b) => b.documentIds.length - a.documentIds.length);
  for (const group of bySize) {
    const name = String(group.name ?? "").replace(/\s+/g, " ").trim().slice(0, NAME_LIMIT);
    const key = name.toLowerCase();
    if (!name || PLACEHOLDERS.has(key) || seen.has(key) || !group.documentIds.length || group.documentIds.some(isHidden)) continue;
    seen.add(key);
    names.push(name);
    if (names.length >= limit) break;
  }
  return names;
}

/** True when two lists of names are the same, so a re-render does not count as a change. */
export function sameNames(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((name, index) => name === b[index]);
}

/** The saved note nearest to a topic on the explore map. */
export interface NearNote { id: string; title: string; similarity: number }
/** Explore item id to the note it is near. */
export type NearNotes = Record<string, NearNote>;

export const MAX_NEAR_NOTES = 600;
export const nearNotesKey = (explorerKey: string) => `${explorerKey}:near`;

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);

export function isNearNote(value: unknown): value is NearNote {
  return record(value) && typeof value.id === "string" && value.id.length > 0 && value.id.length <= 300
    && typeof value.title === "string" && value.title.length <= 300 && typeof value.similarity === "number" && Number.isFinite(value.similarity);
}

/** Marks as stored, with anything malformed dropped. */
export function parseNearNotes(value: unknown): NearNotes {
  if (!record(value)) return {};
  const marks: NearNotes = {};
  for (const [id, note] of Object.entries(value).slice(0, MAX_NEAR_NOTES)) if (id.length <= 120 && isNearNote(note)) marks[id] = { id: note.id, title: note.title, similarity: note.similarity };
  return marks;
}

export function readNearNotes(storage: Pick<Storage, "getItem"> | null | undefined, key: string): NearNotes {
  try { return parseNearNotes(JSON.parse(storage?.getItem(key) ?? "null")); } catch { return {}; }
}

/**
 * Marks that still hold: the topic is still on the explore map and the note still exists and is
 * not hidden from AI. Returns the same object when nothing fell away.
 */
export function liveNearNotes(marks: NearNotes, hasItem: (itemId: string) => boolean, hasNote: (noteId: string) => boolean): NearNotes {
  const entries = Object.entries(marks).filter(([id, note]) => hasItem(id) && hasNote(note.id));
  return entries.length === Object.keys(marks).length ? marks : Object.fromEntries(entries);
}

/** A topic as it is sent to be compared: its name and Wikipedia's one line about it. */
export interface NearNoteTopic { id: string; label: string; description: string }

/** How many near-notes requests a walk of this many articles makes (40 topics each). */
export const NEAR_NOTES_BATCH = 40;
export function nearNoteBatches<T>(topics: readonly T[], size = NEAR_NOTES_BATCH): T[][] {
  const batches: T[][] = [];
  for (let index = 0; index < topics.length; index += size) batches.push(topics.slice(index, index + size));
  return batches;
}

/** "3 of them are near your notes." for the line a walk ends on; empty when none are. */
export function nearNotesLine(count: number): string {
  return count <= 0 ? "" : count === 1 ? "1 of them is near your notes." : `${count} of them are near your notes.`;
}
