import { formatMeasure, formatQuantity, type MeasureUnit } from "@openkedai/core";
import { useEffect, useState } from "react";
import { readWeight } from "../pos/weight";
import { weightProblem } from "../register/weight-text";
import { usePos } from "../state/pos-provider";
import { Field } from "../ui/components";

/** What typed text refunds: its thousandths when it is a weight no more than what's left. */
function refunded(text: string, left: number): number {
  const read = readWeight(text, { tare: 0, gross: false });
  return read.ok && read.quantity <= left ? read.quantity : 0;
}

/**
 * How much of a line sold by weight or length to refund (ADR 0039): a weight in its unit, at
 * most what is left (the screen's All chip sets it to that). Core apportions the line's net, tax and service charge to it.
 */
export function RefundWeight({
  value,
  left,
  unit,
  onChange,
}: {
  /** Thousandths chosen; 0 for none. */
  value: number;
  left: number;
  unit: MeasureUnit;
  onChange: (quantity: number) => void;
}) {
  const { t } = usePos();
  const [text, setText] = useState(value > 0 ? formatMeasure(value) : "");
  // "Everything" sets the value from outside: show it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: follows the value only
  useEffect(() => {
    if (refunded(text, left) !== value) setText(value > 0 ? formatMeasure(value) : "");
  }, [value]);

  const read = readWeight(text, { tare: 0, gross: false });
  const error =
    text.trim() === ""
      ? null
      : read.ok && read.quantity > left
        ? t("refund.tooMuch", { quantity: formatQuantity(left, unit) })
        : weightProblem(t, read, unit);

  return (
    <Field
      label={t("refund.howMuch", { unit })}
      value={text}
      onChangeText={(next) => {
        setText(next);
        onChange(refunded(next, left));
      }}
      keyboardType="decimal-pad"
      error={error}
      testID="refund-weight"
    />
  );
}
