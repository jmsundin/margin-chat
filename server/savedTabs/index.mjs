import { createHash } from "node:crypto";
import {
  SAVED_TABS_ID_PREFIX, SAVED_TABS_TITLE, normalizeSavedTabs, parseSavedTabs, savedTabKey, savedTabsSection,
} from "@margin-chat/capture-contracts";
import { renderFrontmatterEntry, setFrontmatterEntries } from "@margin-chat/workspace-contracts";
import { HttpError } from "../lib/errors.mjs";
import { appendToSource, readsAs } from "../mcp/writeTools.mjs";

/** 500 tabs with the longest links Chrome keeps would be 2 MB; real ones are a small fraction of this. */
export const SAVED_TABS_BODY_LIMIT = 2_500_000;
const ATTEMPTS = 3;
const ACTOR = { type: "agent", id: "extension:chrome", label: "Chrome extension" };
const INTRO = "Pages saved from Chrome, so none has to stay open to be remembered. Tick one off when you're done with it.";

/** One document per account, found again by its id after it is renamed or moved. */
export const savedTabsDocumentId = (userId) =>
  `${SAVED_TABS_ID_PREFIX}${createHash("sha256").update(String(userId)).digest("hex").slice(0, 24)}`;

/** Adds pages to the person's Saved tabs document; it only ever adds, like every other connected app. */
export function createSavedTabsService({ vault, now = () => new Date() }) {
  async function attempt(user, input, quotaBytes) {
    const id = savedTabsDocumentId(user.id);
    const entries = (await vault.index(user.id)).entries;
    const entry = entries.find((candidate) => candidate.id === id && candidate.type === "conversation");
    const stamp = now().toISOString();
    let path, source, baseRevision = null;
    let tabs = input.tabs;
    if (entry) {
      const file = await vault.readFile({ userId: user.id, path: entry.path, revision: entry.revision });
      const current = file.bytes.toString("utf8");
      if (input.onlyNew) {
        const known = new Set(parseSavedTabs(current).map((tab) => savedTabKey(tab.url)));
        tabs = tabs.filter((tab) => !known.has(savedTabKey(tab.url)));
        if (!tabs.length) return { ok: true, documentId: id, added: 0, alreadySaved: input.tabs.length };
      }
      const section = savedTabsSection({ heading: input.heading, tabs });
      const lastHeading = current.match(/^## .+$/gmu)?.at(-1)?.trim();
      // Saving again under the heading that is already last (this month's reminders) carries on its list.
      const addition = section.startsWith(`${lastHeading}\n`) ? section.slice(lastHeading.length).trim() : section;
      const appended = appendToSource(current, addition);
      if (appended === null) throw new HttpError(409, "Your Saved tabs document can't be added to. Rename or delete it, then save again.");
      path = entry.path;
      baseRevision = file.revision;
      source = setFrontmatterEntries(appended, { updated: renderFrontmatterEntry("updated", stamp) });
    } else {
      const taken = new Set(entries.map((candidate) => candidate.path.toLowerCase()));
      path = `${SAVED_TABS_TITLE}.md`;
      for (let copy = 2; taken.has(path.toLowerCase()); copy += 1) path = `${SAVED_TABS_TITLE} ${copy}.md`;
      const frontmatter = [
        renderFrontmatterEntry("margin-chat-id", id),
        renderFrontmatterEntry("title", SAVED_TABS_TITLE),
        renderFrontmatterEntry("created", stamp),
        renderFrontmatterEntry("updated", stamp),
        renderFrontmatterEntry("created-by", ACTOR.label),
      ];
      source = `---\n${frontmatter.join("\n")}\n---\n${INTRO}\n\n${savedTabsSection({ heading: input.heading, tabs })}`;
    }
    if (!readsAs(path, source, id)) throw new HttpError(422, "Those tabs couldn't be added without damaging your Saved tabs document.");
    await vault.commit(user.id, [{ path, content: source, baseRevision }], {
      quotaBytes, authorship: { wait: true, actor: ACTOR, source: "capture", authorFor: () => ACTOR },
    });
    return { ok: true, documentId: id, added: tabs.length, alreadySaved: input.tabs.length - tabs.length };
  }

  return {
    async save(user, body, { quotaBytes } = {}) {
      let input;
      try { input = normalizeSavedTabs(body); } catch (error) { throw new HttpError(400, error.message); }
      for (let tries = 1; ; tries += 1) {
        try {
          return await attempt(user, input, quotaBytes);
        } catch (error) {
          // Another device saved the document in between: read it again and add to that version.
          if (error instanceof HttpError && error.statusCode !== 409) throw error;
          if (error?.statusCode !== 409 || tries >= ATTEMPTS) throw error;
        }
      }
    },
  };
}
