import type { GuestMenu } from "@openkedai/sync";
import { useState } from "react";
import { t } from "../lib/i18n";
import { type CartLine, cartLineAmount, groupComplete } from "./cart";
import { Sheet, Stepper } from "./Sheet";

/** One item: its choices (with each group's rules), how many, and a note for the kitchen. */
export function ItemSheet({
  menu,
  product,
  money,
  onClose,
  onAdd,
}: {
  menu: GuestMenu;
  product: GuestMenu["products"][number];
  money: (amount: number) => string;
  onClose: () => void;
  onAdd: (line: CartLine) => void;
}) {
  const groups = product.modifierGroupIds
    .map((id) => menu.modifierGroups.find((group) => group.id === id))
    .filter((group) => group !== undefined);
  const [picked, setPicked] = useState<string[]>([]);
  const [quantity, setQuantity] = useState(1);
  const [note, setNote] = useState("");
  const modifiers = groups
    .flatMap((group) => group.modifiers)
    .filter((modifier) => picked.includes(modifier.id));
  const line: CartLine = {
    productId: product.id,
    name: product.name,
    price: product.price,
    modifiers,
    quantity,
    note: note.trim(),
  };
  const complete = groups.every((group) => groupComplete(group, picked));

  const toggle = (group: (typeof groups)[number], id: string) => {
    const inGroup = new Set(group.modifiers.map((modifier) => modifier.id));
    setPicked((current) => {
      if (current.includes(id)) return current.filter((other) => other !== id);
      // A group of one choice swaps it; otherwise add while there's room.
      if (group.maxSelect === 1) return [...current.filter((other) => !inGroup.has(other)), id];
      const count = current.filter((other) => inGroup.has(other)).length;
      return count < group.maxSelect ? [...current, id] : current;
    });
  };

  const rule = (group: (typeof groups)[number]) =>
    group.minSelect > 0 && group.minSelect === group.maxSelect
      ? t("guest.required", { count: group.minSelect })
      : group.minSelect > 0
        ? t("guest.between", { min: group.minSelect, max: group.maxSelect })
        : t("guest.upTo", { count: group.maxSelect });

  return (
    <Sheet
      title={product.name}
      onClose={onClose}
      footer={
        <button
          type="button"
          disabled={!complete}
          onClick={() => onAdd(line)}
          className="w-full rounded-xl bg-primary py-3 text-lg font-semibold text-on-primary disabled:bg-control"
        >
          {t("guest.addToOrder", { amount: money(cartLineAmount(line)) })}
        </button>
      }
    >
      {groups.map((group) => (
        <fieldset key={group.id} className="mb-5">
          <legend className="mb-2 flex w-full items-baseline justify-between gap-2">
            <span className="font-semibold">{group.name}</span>
            <span
              className={`text-sm ${groupComplete(group, picked) ? "text-quiet" : "text-warn"}`}
            >
              {rule(group)}
            </span>
          </legend>
          <div className="space-y-2">
            {group.modifiers.map((modifier) => (
              <label
                key={modifier.id}
                className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-border px-3 py-3"
              >
                <span className="flex items-center gap-3">
                  <input
                    type={group.maxSelect === 1 ? "radio" : "checkbox"}
                    name={group.id}
                    checked={picked.includes(modifier.id)}
                    onChange={() => toggle(group, modifier.id)}
                    className="h-5 w-5 accent-primary"
                  />
                  {modifier.name}
                </span>
                {modifier.price !== 0 && (
                  <span className="text-sm text-muted">+{money(modifier.price)}</span>
                )}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <label className="block">
        <span className="font-semibold">{t("guest.note")}</span>
        <input
          value={note}
          maxLength={menu.limits.note}
          placeholder={t("guest.notePlaceholder")}
          onChange={(event) => setNote(event.target.value)}
          className="mt-2 block w-full rounded-lg border border-control px-3 py-3"
        />
      </label>
      <div className="mt-5 flex items-center justify-between">
        <span className="font-semibold">{t("guest.quantity")}</span>
        <Stepper value={quantity} min={1} max={menu.limits.quantity} onChange={setQuantity} />
      </div>
    </Sheet>
  );
}
