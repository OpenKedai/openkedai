import type { GuestMenu } from "@openkedai/sync";
import { useState } from "react";
import { t } from "../lib/i18n";

/** The menu by category: chips to jump between them, then each item with its price. */
export function MenuList({
  menu,
  money,
  onOpen,
}: {
  menu: GuestMenu;
  money: (amount: number) => string;
  onOpen: (productId: string) => void;
}) {
  const [category, setCategory] = useState<string | null>(null);
  const used = menu.categories.filter((c) => menu.products.some((p) => p.categoryId === c.id));
  const shown = menu.products.filter(
    (product) => category === null || product.categoryId === category,
  );
  const chip = (selected: boolean) =>
    `shrink-0 rounded-full px-4 py-2 text-sm font-medium transition-colors ${
      selected ? "bg-inverse text-on-inverse" : "bg-fill text-label hover:bg-chip"
    }`;
  return (
    <section className="pt-2">
      {used.length > 1 && (
        <nav className="flex gap-2 overflow-x-auto px-4 py-2">
          <button
            type="button"
            aria-pressed={category === null}
            className={chip(category === null)}
            onClick={() => setCategory(null)}
          >
            {t("guest.all")}
          </button>
          {used.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={category === c.id}
              className={chip(category === c.id)}
              onClick={() => setCategory(c.id)}
            >
              {c.name}
            </button>
          ))}
        </nav>
      )}
      <ul className="divide-y divide-border-soft">
        {shown.map((product) => (
          <li key={product.id}>
            <button
              type="button"
              data-testid="guest-item"
              onClick={() => onOpen(product.id)}
              className="flex w-full items-center justify-between gap-4 px-4 py-4 text-left transition-colors hover:bg-hover active:bg-hover-strong"
            >
              <span className="font-medium">{product.name}</span>
              <span className="flex shrink-0 items-center gap-3">
                <span className="text-ink-soft tabular-nums">{money(product.price)}</span>
                <span className="rounded-full bg-primary-tint px-3 py-1 text-sm font-semibold text-primary-strong">
                  {t("guest.add")}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
