import { useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  /** Red confirm button, for something that can't be undone. */
  danger?: boolean;
}

/** The app's own yes/no question, in place of the browser's confirm(): Enter confirms, Esc or a click outside cancels. */
function ConfirmDialog({ options, onAnswer }: { options: ConfirmOptions; onAnswer: (yes: boolean) => void }) {
  const confirmRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // Something that can't be undone starts on Cancel, so a stray Enter keeps things as they are.
    (options.danger ? cancelRef : confirmRef).current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); onAnswer(false); } };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [onAnswer, options.danger]);
  return (
    <div className="thread-dialog-backdrop" role="presentation" onClick={() => onAnswer(false)}>
      <section aria-labelledby="confirm-dialog-title" aria-describedby="confirm-dialog-copy" aria-modal="true" className="thread-dialog confirm-dialog"
        role="alertdialog" onClick={(event) => event.stopPropagation()}>
        <div className="thread-dialog-head"><div><h2 id="confirm-dialog-title">{options.title}</h2></div></div>
        <p className="thread-dialog-copy" id="confirm-dialog-copy">{options.message}</p>
        <div className="thread-dialog-actions">
          <button ref={cancelRef} className="thread-dialog-button" type="button" onClick={() => onAnswer(false)}>{options.cancelLabel ?? "Cancel"}</button>
          <button ref={confirmRef} className={`thread-dialog-button ${options.danger ? "is-danger" : "is-primary"}`} type="button" onClick={() => onAnswer(true)}>
            {options.confirmLabel}
          </button>
        </div>
      </section>
    </div>
  );
}

/** Asks a yes/no question in the app's own dialog; resolves true when confirmed. */
export function askConfirm(options: ConfirmOptions): Promise<boolean> {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  return new Promise((resolve) => {
    let answered = false;
    const answer = (yes: boolean) => {
      if (answered) return;
      answered = true;
      root.unmount();
      host.remove();
      if (previousFocus?.isConnected) previousFocus.focus();
      resolve(yes);
    };
    root.render(<ConfirmDialog options={options} onAnswer={answer} />);
  });
}
