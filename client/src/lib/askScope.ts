import { writeSyncedSetting } from "./interfaceSettings";

/**
 * What the Ask panel at the right answers from: the open document, or the whole vault
 * (thread "Add vault-wide or document Ask AI toggle"). The last one chosen is remembered
 * on the account, so ⌘J opens Ask the way it was last used.
 */
export type AskScope = "note" | "vault";
const ASK_SCOPE_SETTING = "margin-chat:ask-scope" as const;

export function readAskScope(): AskScope {
  let value: string | null = null;
  try { value = localStorage.getItem(ASK_SCOPE_SETTING); } catch { /* Private windows start on the document. */ }
  return value === "vault" ? "vault" : "note";
}

export function writeAskScope(scope: AskScope) {
  writeSyncedSetting(ASK_SCOPE_SETTING, scope);
}

/**
 * Which scope ⌘J opens: the remembered one when it can be used, else the other one,
 * or null when neither can (no document to ask about and no cloud vault to search).
 */
export function askScopeToOpen(remembered: AskScope, can: { note: boolean; vault: boolean }): AskScope | null {
  if (can[remembered]) return remembered;
  const other: AskScope = remembered === "note" ? "vault" : "note";
  return can[other] ? other : null;
}
