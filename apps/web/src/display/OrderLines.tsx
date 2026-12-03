import type { DisplayLine } from "@openkedai/sync";
import { useEffect, useRef } from "react";
import { t } from "../lib/i18n";
import { reducedMotion } from "./display";
import { quantityText } from "./quantity";
import { useMoney } from "./words";

/** Type that a customer reads from a metre away: about 23 px on a 1024×600 tablet, 35 px on a TV. */
const LINE_TEXT = "text-[clamp(1.1rem,2.4vmin+0.55rem,2.25rem)]";

/**
 * The order's lines as rung up, newest at the foot. The newest is marked and kept in view;
 * lines keep their places (keyed by id), so an update never redraws the list.
 */
export function OrderLines({
  lines,
  moreLines,
  className = "",
}: {
  lines: readonly DisplayLine[];
  moreLines: number | undefined;
  className?: string;
}) {
  const list = useRef<HTMLOListElement>(null);
  const newest = lines.at(-1);
  const newestKey = newest ? `${newest.id}:${newest.quantity}:${lines.length}` : "";
  // Scroll the newest line into view whenever one is added or changed.
  useEffect(() => {
    const box = list.current;
    if (!box || !newestKey) return;
    box.scrollTo({ top: box.scrollHeight, behavior: reducedMotion() ? "auto" : "smooth" });
  }, [newestKey]);
  // A tablet turned on its side keeps the newest line in view too.
  useEffect(() => {
    const keep = () => list.current?.scrollTo({ top: list.current.scrollHeight });
    window.addEventListener("resize", keep);
    return () => window.removeEventListener("resize", keep);
  }, []);

  return (
    <ol
      ref={list}
      data-testid="display-lines"
      className={`min-h-0 overflow-y-auto overscroll-contain px-[clamp(0.5rem,2vmin,2rem)] pb-3 [mask-image:linear-gradient(to_bottom,transparent,black_0.75rem)] ${LINE_TEXT} ${className}`}
    >
      {moreLines ? (
        <li className="px-3 py-2 text-[0.7em] text-quiet">
          {t("display.moreLines", { count: moreLines })}
        </li>
      ) : null}
      {lines.map((line) => (
        <Line key={line.id} line={line} newest={line === newest} />
      ))}
    </ol>
  );
}

function Line({ line, newest }: { line: DisplayLine; newest: boolean }) {
  const money = useMoney();
  // Counted items show "2 ×" in a column of their own; a weighed one ("0.345 kg") reads under
  // its name, so the names stay in one straight column.
  const counted = !line.unit && Number.isInteger(line.quantity) && line.quantity < 1000;
  return (
    <li
      data-testid="display-line"
      data-newest={newest || undefined}
      className={`grid grid-cols-[2.9em_minmax(0,1fr)_auto] items-baseline gap-x-[0.5em] rounded-xl border-l-4 py-[0.35em] pr-3 ${
        newest
          ? "border-focus bg-raised shadow-sm motion-safe:animate-[ok-arrive_700ms_ease-out]"
          : "border-transparent"
      }`}
    >
      <span className="text-right font-semibold whitespace-nowrap tabular-nums text-muted">
        {counted && (
          <>
            {quantityText(line)}
            <span className="ml-[0.2em] font-normal text-faint">×</span>
          </>
        )}
      </span>
      <span className="min-w-0 break-words font-medium leading-tight [overflow-wrap:anywhere]">
        {line.name}
        {!counted && (
          <span className="mt-0.5 block text-[0.75em] font-semibold tabular-nums text-muted">
            {quantityText(line)}
          </span>
        )}
        {line.options.length > 0 && (
          <span className="mt-0.5 block text-[0.68em] font-normal leading-snug text-muted">
            {line.options.join(" · ")}
          </span>
        )}
      </span>
      <span className="text-right font-semibold tabular-nums">{money(line.amount)}</span>
      {line.discount ? (
        <>
          <span />
          <span className="text-[0.75em] text-success">{t("display.discount")}</span>
          <span className="text-right text-[0.75em] tabular-nums text-success">
            {money(-line.discount)}
          </span>
        </>
      ) : null}
    </li>
  );
}
