import { pageDotWindow } from "../lib/pageDots";

/** Where you are among the documents in the sideways row (phone header, under the title). */
export function PageDots({ count, index }: { count: number; index: number }) {
  if (count < 2) return null;
  const { start, shown, before, after } = pageDotWindow(count, index);
  return (
    <span className="page-dots" role="img" aria-label={`Document ${index + 1} of ${count}`} data-testid="page-dots">
      {before ? <span className="page-dots-more">+{before}</span> : null}
      {Array.from({ length: shown }, (_, offset) => {
        const dot = start + offset;
        return <span key={dot} className={`page-dot${dot === index ? " is-current" : ""}`} />;
      })}
      {after ? <span className="page-dots-more">+{after}</span> : null}
    </span>
  );
}
