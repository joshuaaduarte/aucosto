// The arrow on a folded section: put it inside a <summary> whose <details>
// has the `group` class and it turns when the section opens.

export function FoldChevron({ className = "" }: { className?: string }) {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 11 11"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={`inline-block shrink-0 align-[-1px] transition-transform group-open:rotate-180 ${className}`}
    >
      <path d="m3 4 2.5 2.5L8 4" />
    </svg>
  );
}
