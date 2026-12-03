import type { DisplayOrder } from "@openkedai/sync";
import { Label, rate, useMoney } from "./words";

/** Large amounts: bold tabular figures, so digits don't shift as they change. */
export const FIGURES = "font-bold leading-none tracking-tight tabular-nums";

/**
 * The bill as the receipt shows it: subtotal, discount, service charge, tax (or "includes" with
 * prices that include tax) and the total. Amounts are the till's, never computed here.
 */
export function Totals({ order }: { order: DisplayOrder }) {
  const money = useMoney();
  const exclusiveTaxes = order.pricesIncludeTax ? [] : order.taxes.filter((tax) => tax.tax > 0);
  const inclusiveTaxes = order.pricesIncludeTax ? order.taxes.filter((tax) => tax.tax > 0) : [];
  // The total is at least 44 px, about 51 px on a 1024×600 tablet.
  // The subtotal only means something when anything stands between it and the total.
  const showSubtotal =
    order.discountTotal > 0 || order.serviceCharge.amount > 0 || exclusiveTaxes.length > 0;
  return (
    <section
      data-testid="display-totals"
      className="flex flex-col justify-end gap-[clamp(0.5rem,1.6vmin,1.25rem)] bg-deep landscape:rounded-tl-[2rem] px-[clamp(1rem,3.5vmin,3rem)] py-[clamp(0.75rem,3vmin,2.5rem)] text-on-deep"
    >
      {showSubtotal && (
        <dl className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-[0.4em] text-[clamp(1rem,2vmin+0.45rem,1.75rem)] text-on-deep-muted">
          <Row label={<Label k="display.subtotal" />} amount={money(order.subtotal)} />
          {order.discountTotal > 0 && (
            <Row
              label={<Label k="display.discount" />}
              amount={money(-order.discountTotal)}
              className="text-on-deep-success"
            />
          )}
          {order.serviceCharge.amount > 0 && (
            <Row
              label={
                <Label
                  k="display.serviceCharge"
                  params={{ rate: rate(order.serviceCharge.rateBasisPoints) }}
                />
              }
              amount={money(order.serviceCharge.amount)}
            />
          )}
          {exclusiveTaxes.map((tax) => (
            <Row
              key={`${tax.code}-${tax.rateBasisPoints}`}
              label={
                <Label
                  k="display.tax"
                  params={{ code: tax.code, rate: rate(tax.rateBasisPoints) }}
                />
              }
              amount={money(tax.tax)}
            />
          ))}
        </dl>
      )}
      <div
        className={`flex flex-wrap items-end justify-between gap-x-4 gap-y-1 ${
          showSubtotal ? "border-t border-deep-line pt-[clamp(0.5rem,1.6vmin,1.25rem)]" : ""
        }`}
      >
        <Label
          k="display.total"
          className="text-[clamp(1.25rem,2.6vmin+0.5rem,2.25rem)] font-semibold text-on-deep-muted"
        />
        <span
          data-testid="display-total"
          className={`ml-auto text-[clamp(2.75rem,8.5vmin,6.5rem)] text-on-deep-accent ${FIGURES}`}
        >
          {money(order.total)}
        </span>
      </div>
      {inclusiveTaxes.map((tax) => (
        <p
          key={`${tax.code}-${tax.rateBasisPoints}`}
          className="text-right text-[clamp(0.9rem,1.4vmin+0.4rem,1.25rem)] text-on-deep-faint"
        >
          <Label k="display.includesTax" params={{ code: tax.code, amount: money(tax.tax) }} />
        </p>
      ))}
    </section>
  );
}

function Row({
  label,
  amount,
  className = "",
}: {
  label: React.ReactNode;
  amount: string;
  className?: string;
}) {
  return (
    <>
      <dt className={className}>{label}</dt>
      <dd className={`text-right font-medium tabular-nums ${className}`}>{amount}</dd>
    </>
  );
}
