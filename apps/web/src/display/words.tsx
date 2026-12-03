import { type BasisPoints, formatRate } from "@openkedai/core";
import {
  createTranslator,
  type Locale,
  type MessageKey,
  type Params,
  type Translate,
} from "@openkedai/i18n";
import type { DisplayFeed } from "@openkedai/sync";
import { createContext, useContext, useSyncExternalStore } from "react";
import { money } from "../lib/format";
import { t } from "../lib/i18n";

/**
 * The language a customer picked with the language button, for their own order only: kept in
 * memory and cleared at idle (ADR 0041). Null: the shop's receipt language.
 */
let picked: Locale | null = null;
const listeners = new Set<() => void>();

export function pickLanguage(next: Locale | null): void {
  if (next === picked) return;
  picked = next;
  for (const listener of listeners) listener();
}

export function usePickedLanguage(): Locale | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => picked,
  );
}

type Words = {
  /** The receipt's second language under each label, unless the customer picked one. */
  second: { locale: Locale; t: Translate } | null;
  feed: DisplayFeed;
};

const WordsContext = createContext<Words | null>(null);

export function WordsProvider({
  feed,
  second,
  children,
}: {
  feed: DisplayFeed;
  second: Locale | null;
  children: React.ReactNode;
}) {
  const value: Words = {
    feed,
    second: second ? { locale: second, t: createTranslator(second) } : null,
  };
  return <WordsContext.Provider value={value}>{children}</WordsContext.Provider>;
}

function useWords(): Words {
  const words = useContext(WordsContext);
  if (!words) throw new Error("Display words used outside WordsProvider");
  return words;
}

/** Money in the shop's currency, e.g. `RM12.90` (formatted by core's money module). */
export function useMoney(): (amount: number) => string {
  const { feed } = useWords();
  return (amount) => money(amount, { code: "", ...feed.currency });
}

/** A rate in basis points as people read it: 600 → `6%`. */
export const rate = (basisPoints: number): string => formatRate(basisPoints as BasisPoints);

/**
 * A label in the shown language, with the receipt's second language beneath it in smaller
 * type (ADR 0021), so the screen reads like the receipt.
 */
export function Label({
  k,
  params,
  className = "",
  secondClassName = "",
}: {
  k: MessageKey;
  params?: Params;
  className?: string;
  secondClassName?: string;
}) {
  const { second } = useWords();
  const text = t(k, params);
  // Words that read the same in both ("SR6 6%") aren't said twice.
  const below = second?.t(k, params);
  return (
    <span className={`block ${className}`}>
      {text}
      {second && below !== text && (
        <span
          lang={second.locale}
          className={`block text-[0.7em] font-normal leading-snug opacity-80 ${secondClassName}`}
        >
          {below}
        </span>
      )}
    </span>
  );
}
