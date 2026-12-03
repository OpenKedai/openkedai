import { FIGURES } from "./Totals";
import { Label, useMoney } from "./words";

/** After paying: thanks, the amount paid and the change in cash, until the display goes idle. */
export function ThanksScreen({ thanks }: { thanks: { paid: number; change: number } }) {
  const money = useMoney();
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-[clamp(1rem,4vmin,3rem)] overflow-y-auto px-6 pb-[clamp(1.5rem,6vmin,4rem)] text-center">
      <span
        aria-hidden="true"
        className="flex size-[clamp(4rem,14vmin,9rem)] items-center justify-center rounded-full bg-success-solid text-on-success motion-safe:animate-[ok-rise_400ms_ease-out]"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="size-1/2"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="m5 12.5 4.5 4.5L19 7.5" />
        </svg>
      </span>
      <Label
        k="display.thanks"
        className="text-[clamp(2.25rem,9vmin,6rem)] font-bold leading-tight tracking-tight"
      />
      <Label
        k="display.paid"
        params={{ amount: money(thanks.paid) }}
        className="text-[clamp(1.25rem,3.4vmin+0.5rem,3rem)] font-medium tabular-nums text-ink-soft"
      />
      {thanks.change > 0 && (
        <div className="rounded-2xl bg-deep px-[clamp(1.25rem,4vmin,3rem)] py-[clamp(0.75rem,2.5vmin,2rem)] text-on-deep">
          <Label
            k="display.change"
            className="text-[clamp(1.1rem,2.4vmin+0.5rem,2rem)] font-semibold text-on-deep-muted"
          />
          <p
            data-testid="display-thanks-change"
            className={`mt-2 text-[clamp(2.75rem,9vmin,6.5rem)] text-on-deep-accent ${FIGURES}`}
          >
            {money(thanks.change)}
          </p>
        </div>
      )}
    </div>
  );
}
