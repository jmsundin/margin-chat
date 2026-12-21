import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getSelectionTooltipLayout } from "../lib/selectionTooltip";
import { typingAreaBottom } from "../lib/typingArea";
import { copySelection } from "../lib/selectionMenu";
import { useVisualViewport } from "../lib/useVisualViewport";
import type { DocumentCaretMenu } from "./DocumentPanel";
import { SelectionIcon, SelectionToolbarRow, type SelectionIconName } from "./SelectionToolbar";
import "./MobileSelectionActions.css";

type CaretActionsProps = {
  menu: DocumentCaretMenu;
  mobile: boolean;
  /** Note, side document and link act on the paragraph around the caret. */
  onNote: () => void;
  onSideDocument: () => void;
  onLink: () => void;
  onFindRelated: () => void;
  onClose: () => void;
  marginNoteLabel?: string;
};

const VIEWPORT_MARGIN = 12;
/** Space kept between the bar and the floating +/keyboard stack, and the narrowest the bar gets beside it. */
const DOCK_GAP = 8;
const MINIMUM_WIDTH_BESIDE_DOCK = 240;

function floatingDockRect() {
  const dock = typeof document === "undefined" ? null : document.querySelector<HTMLElement>("[data-mobile-dock]");
  if (!dock || getComputedStyle(dock).visibility === "hidden") return null;
  const rect = dock.getBoundingClientRect();
  return rect.width && rect.height ? rect : null;
}

export const PASTE_BLOCKED_HINT = "The browser didn't share the clipboard. Allow clipboard access, or use the keyboard's own paste.";

/**
 * The selection toolbar's twin for when nothing is selected: the same row at the caret, with
 * Paste and Select in place of Copy and Highlight. Note and Link use the paragraph.
 */
export function CaretActions({ menu, mobile, onNote, onSideDocument, onLink, onFindRelated, onClose, marginNoteLabel = "Margin note" }: CaretActionsProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [moreOpen, setMoreOpen] = useState(false);
  const viewport = useVisualViewport(true);
  const paragraph = Boolean(menu.paragraph);
  const run = (action: () => void) => () => { onClose(); action(); };
  /** Set when the browser wouldn't hand over the clipboard, so the menu says what to do instead. */
  const [pasteBlocked, setPasteBlocked] = useState(false);
  // The menu stays up while the clipboard is read: iOS may first ask with its own Paste bubble.
  /** Set while the clipboard is read. iOS asks with its own Paste bubble then, so this bar steps out
   *  of sight rather than show a second Paste under it; it comes back only if the paste fails. */
  const [pasting, setPasting] = useState(false);
  const paste = () => {
    setPasting(true);
    void menu.paste().then((done) => { if (done) onClose(); else { setPasting(false); setPasteBlocked(true); } },
      () => { setPasting(false); setPasteBlocked(true); });
  };
  const link = menu.link;
  const [linkCopied, setLinkCopied] = useState(false);
  /** A web address copies as itself; a [[link]] as the link, ready to paste into another note. */
  const copyLink = () => {
    if (!link) return;
    void copySelection(link.kind === "web" ? link.address : `[[${link.address}]]`).then((done) => {
      setLinkCopied(done);
      if (done) window.setTimeout(onClose, 600);
    });
  };
  const hint = pasteBlocked ? <p className="caret-actions-hint" role="status">{PASTE_BLOCKED_HINT}</p> : null;

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setSize((current) => current.width === element.offsetWidth && current.height === element.offsetHeight
      ? current : { width: element.offsetWidth, height: element.offsetHeight });
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [mobile]);

  useEffect(() => {
    const outside = (event: PointerEvent) => { if (!ref.current?.contains(event.target as Node)) onClose(); };
    // Typing goes on writing at the caret; the menu steps aside.
    const key = (event: KeyboardEvent) => {
      if (ref.current?.contains(event.target as Node)) { if (event.key === "Escape") onClose(); return; }
      onClose();
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", key, true);
    // Only a turn of the phone moves the page under the menu; iOS's toolbars resize the window height as they slide.
    let width = window.innerWidth;
    const resize = () => { if (window.innerWidth !== width) onClose(); width = window.innerWidth; };
    window.addEventListener("resize", resize);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", key, true);
      window.removeEventListener("resize", resize);
    };
  }, [onClose]);

  if (!mobile) {
    const layout = getSelectionTooltipLayout({ rect: menu.rect, tooltipWidth: size.width, tooltipHeight: size.height,
      viewportHeight: viewport.height, viewportTop: viewport.top, viewportMargin: VIEWPORT_MARGIN, viewportWidth: window.innerWidth });
    return createPortal(<div ref={ref} className="selection-tooltip is-toolbar caret-actions" data-testid="caret-actions"
      style={{ left: layout.left, top: layout.top, maxHeight: layout.maxHeight }}>
      <SelectionToolbarRow
        label="Actions at the cursor"
        actions={link ? [
          { icon: "open", label: "Open", ariaLabel: `Open ${link.label || link.address}`, onSelect: run(link.open) },
          ...(link.edit ? [{ icon: "rewrite" as const, label: "Edit", ariaLabel: "Edit this link", onSelect: run(link.edit) }] : []),
          { icon: "copy", label: linkCopied ? "Copied" : "Copy link", onSelect: copyLink },
        ] : [
          { icon: "paste", label: "Paste", ariaLabel: "Paste at the cursor", onSelect: paste },
          ...(paragraph ? [
            { icon: "note" as const, label: "Note", ariaLabel: marginNoteLabel === "Margin note" ? "Add a margin note to this paragraph" : "Create a side note on this paragraph", onSelect: run(onNote) },
            { icon: "side" as const, label: "Side doc", ariaLabel: "Create a side document from this paragraph", onSelect: run(onSideDocument) },
            { icon: "link" as const, label: "Link", ariaLabel: "Link this paragraph to an existing document or block", onSelect: run(onLink) },
          ] : []),
        ]}
        more={[
          ...(link ? [{ icon: "paste" as const, label: "Paste", onSelect: paste }] : []),
          { icon: "select", label: "Select paragraph", onSelect: run(menu.selectParagraph) },
          ...(paragraph ? [{ icon: "find" as const, label: "Find related", onSelect: run(onFindRelated) }] : []),
        ]}
        ask={{ icon: "ai", label: "Ask AI", ariaLabel: "Ask AI here", onSelect: run(menu.askAI) }}
      />
      {hint}
    </div>, document.body);
  }

  let width = Math.min(380, Math.max(0, viewport.width - VIEWPORT_MARGIN * 2));
  const height = size.height || 64;
  const below = menu.rect.top + menu.rect.height + 16;
  // The writing bar and programming keys ride on the keyboard; the menu stays above them, never over them.
  const maximumTop = Math.min(viewport.top + viewport.height, typingAreaBottom()) - VIEWPORT_MARGIN - height;
  const top = Math.max(viewport.top + VIEWPORT_MARGIN, below <= maximumTop ? below : menu.rect.top - 16 - height);
  const minimumLeft = viewport.left + VIEWPORT_MARGIN;
  let left = viewport.left + Math.max(VIEWPORT_MARGIN, Math.min(menu.rect.left - width / 2, viewport.width - VIEWPORT_MARGIN - width));
  // Low on the page the bar reached into the floating +/keyboard stack and hid half of it. The bar
  // ends short of the stack instead, so both stay whole (the keyboard button is how typing starts).
  const dock = floatingDockRect();
  if (dock && top < dock.bottom && top + height > dock.top && left + width > dock.left - DOCK_GAP) {
    const room = dock.left - DOCK_GAP - minimumLeft;
    if (room >= MINIMUM_WIDTH_BESIDE_DOCK) {
      width = Math.min(width, room);
      left = Math.max(minimumLeft, Math.min(left, dock.left - DOCK_GAP - width));
    }
  }
  const item = (icon: SelectionIconName, label: string, onClick: () => void, options: { ariaLabel?: string; ai?: boolean } = {}) =>
    <button type="button" key={label} className={options.ai ? "is-ai" : undefined} aria-label={options.ariaLabel} onClick={onClick}>
      <SelectionIcon name={icon} /><span>{label}</span>
    </button>;
  return createPortal(<div ref={ref} className="mobile-selection-actions caret-actions" data-testid="caret-actions" role="group" aria-label="Actions at the cursor"
    data-pasting={pasting || undefined}
    style={{ top, left, width, visibility: pasting ? "hidden" : undefined }} onMouseDown={(event) => event.preventDefault()}>
    {link ? <p className="caret-actions-link-address" title={link.address}>{link.kind === "web" ? link.address.replace(/^https?:\/\/(www\.)?/i, "") : link.address}</p> : null}
    {link ? <div className="mobile-selection-actions-row">
      {item("open", "Open", run(link.open), { ariaLabel: `Open ${link.label || link.address}` })}
      {link.edit ? item("rewrite", "Edit", run(link.edit), { ariaLabel: "Edit this link" }) : null}
      {item("copy", linkCopied ? "Copied" : "Copy link", copyLink)}
      {item("ai", "Ask AI", run(menu.askAI), { ariaLabel: "Ask AI here", ai: true })}
      <button type="button" aria-label="More actions at the cursor" aria-expanded={moreOpen} onClick={() => setMoreOpen((open) => !open)}>
        <SelectionIcon name="more" /><span>More</span>
      </button>
    </div> : <div className="mobile-selection-actions-row">
      {item("paste", "Paste", paste, { ariaLabel: "Paste at the cursor" })}
      {paragraph ? item("note", "Note", run(onNote), { ariaLabel: marginNoteLabel === "Margin note" ? "Add a margin note to this paragraph" : "Create a side note on this paragraph" }) : null}
      {/* A hold opens this menu instead of selecting a word, so Select is one tap away. */}
      {item("select", "Select", run(menu.selectWord ?? menu.selectParagraph), { ariaLabel: menu.selectWord ? "Select the word here" : "Select paragraph" })}
      {paragraph ? item("link", "Link", run(onLink), { ariaLabel: "Link this paragraph to an existing document or block" }) : null}
      {item("ai", "Ask AI", run(menu.askAI), { ariaLabel: "Ask AI here", ai: true })}
      <button type="button" aria-label="More actions at the cursor" aria-expanded={moreOpen} onClick={() => setMoreOpen((open) => !open)}>
        <SelectionIcon name="more" /><span>More</span>
      </button>
    </div>}
    {hint}
    {moreOpen ? <div className="mobile-selection-actions-more" role="group" aria-label="More actions at the cursor">
      {link ? item("paste", "Paste", paste, { ariaLabel: "Paste at the cursor" }) : null}
      {link && paragraph ? item("note", "Note", run(onNote), { ariaLabel: "Add a margin note to this paragraph" }) : null}
      {paragraph ? item("side", "Side doc", run(onSideDocument), { ariaLabel: "Create a side document from this paragraph" }) : null}
      {menu.selectWord ? item("select", "Paragraph", run(menu.selectParagraph), { ariaLabel: "Select paragraph" }) : null}
      {paragraph ? item("find", "Find related", run(onFindRelated)) : null}
      <button type="button" aria-label="Dismiss actions" onClick={onClose}>
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><path d="m5 5 8 8M13 5l-8 8" /></svg><span>Close</span>
      </button>
    </div> : null}
  </div>, document.body);
}
