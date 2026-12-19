import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { SlashCommand } from "../lib/slashCommands";
import "./WikiLinkMenu.css";
import "./SlashCommandMenu.css";

export interface SlashMenuState {
  /** Where the `/` is and where the caret is, in the editor's own positions. */
  from: number;
  to: number;
  query: string;
  items: SlashCommand[];
  index: number;
  top: number;
  left: number;
  /** Shown above the line when there's no room below it, as with a phone keyboard open. */
  above: boolean;
  /** The room it has on that side, so the screen's edge never cuts it off. */
  maxHeight?: number;
  /** False until its place under the `/` is measured. */
  placed: boolean;
}

/** The list that opens after `/`: commands to search, then pick with Enter, Tab or a click or tap. */
export default function SlashCommandMenu({ menu, onPick, onHover }: {
  menu: SlashMenuState;
  onPick: (command: SlashCommand) => void;
  onHover: (index: number) => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [menu.index, menu.items]);
  // Group headings only on the full list; a search shows matches best first.
  const grouped = !menu.query;
  return floatOverWindow(<div ref={listRef} className={`wiki-link-menu slash-command-menu${menu.above ? " is-above" : ""}`} role="listbox" aria-label="Commands"
    style={{ top: menu.top, left: menu.left, maxHeight: menu.maxHeight, visibility: menu.placed ? undefined : "hidden" }}
    // Keeps the caret, and a phone's keyboard, in the document while you pick.
    onPointerDown={(event) => event.preventDefault()} onMouseDown={(event) => event.preventDefault()}>
    {menu.items.map((command, index) => <div key={command.id}>
      {grouped && command.group !== menu.items[index - 1]?.group ? <div className="slash-command-group" aria-hidden="true">{command.group}</div> : null}
      <div role="option" aria-selected={index === menu.index} className="wiki-link-option slash-command-option" data-slash-command={command.id}
        onPointerMove={() => { if (index !== menu.index) onHover(index); }}
        onClick={() => onPick(command)}>
        <span className="wiki-link-option-title">{command.label}</span>
        <span className="wiki-link-option-detail">{command.hint}</span>
      </div>
    </div>)}
  </div>);
}

/**
 * Caret menus are drawn over the whole window, not inside the editor, so an editor in a small box,
 * such as a margin note, never cuts them off. Their `top` and `left` are window positions.
 */
export function floatOverWindow(menu: ReactNode) {
  return typeof document === "undefined" ? menu : createPortal(menu, document.body);
}
