import type { AskScope } from "../lib/askScope";

export interface AskScopeSwitchProps {
  scope: AskScope;
  onChange: (scope: AskScope) => void;
  /** Why a side can't be picked now; a side with a reason is shown but can't be chosen. */
  noteUnavailable?: string;
  vaultUnavailable?: string;
}

/** The Ask panel's switch between asking about the open document and asking the whole vault. */
export default function AskScopeSwitch({ scope, onChange, noteUnavailable, vaultUnavailable }: AskScopeSwitchProps) {
  const option = (value: AskScope, label: string, hint: string, unavailable?: string) =>
    <button type="button" aria-pressed={scope === value} disabled={Boolean(unavailable) && scope !== value}
      title={unavailable ?? `${hint} (⌘J opens Ask this way)`} onClick={() => { if (scope !== value) onChange(value); }}>{label}</button>;
  return <div className="ask-scope-switch" role="group" aria-label="Ask about">
    {option("note", "This document", "Answers from the open document", noteUnavailable)}
    {option("vault", "Whole vault", "Answers from every note in your vault, then Wikipedia", vaultUnavailable)}
  </div>;
}
