/** The OpenKedai mark: a shopfront with an awning, in the current text colour (from the website). */
export function Mark({ className = "" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 32 32"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path d="M3 4h26v7a3.25 3.25 0 0 1-6.5 0 3.25 3.25 0 0 1-6.5 0 3.25 3.25 0 0 1-6.5 0 3.25 3.25 0 0 1-6.5 0z" />
      <path fillRule="evenodd" d="M5 16h22v12H5zm8 4h6v8h-6z" />
    </svg>
  );
}

/** The name, which isn't translated. */
const OPEN = "Open";
const KEDAI = "Kedai";

/** "Open" in ink and "Kedai" in amber beside the mark, until there's a designed logo. */
export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-bold tracking-tight ${className}`}>
      <Mark className="size-[1.4em] text-primary" />
      <span lang="en">
        <span className="text-ink">{OPEN}</span>
        <span className="text-primary">{KEDAI}</span>
      </span>
    </span>
  );
}
