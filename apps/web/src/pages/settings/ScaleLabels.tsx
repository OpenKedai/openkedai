import {
  formatMeasure,
  formatQuantity,
  formatUnitPrice,
  type Money,
  SCALE_LAYOUTS,
  SCALE_PREFIXES,
  type ScaleRule,
  scaleRulesProblem,
} from "@openkedai/core";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { money } from "../../lib/format";
import { t } from "../../lib/i18n";
import { menuQuery } from "../../lib/menu";
import {
  exampleValue,
  layoutParts,
  maxDecimals,
  nextRule,
  readSample,
  type SampleReading,
  withEmbedded,
} from "../../lib/scale";
import { Button, Field, Select, TextInput } from "../../ui/controls";
import { Card } from "../../ui/layout";

/** A rule set's problem in words, or undefined (ADR 0039; the hub checks the same). */
export function scaleProblemText(rules: readonly ScaleRule[]): string | undefined {
  const problem = scaleRulesProblem(rules);
  return problem && t("office.scale.error.title", { problem: t(`office.scale.error.${problem}`) });
}

/**
 * Shop settings' scale labels (ADR 0039): a rule per start (20 to 29) the shop's scales print,
 * saved with the rest of the page, and a line that reads a sample label with the rules on screen.
 * No rules: off, which is the default.
 */
export function ScaleLabels({
  rules,
  dirty,
  onChange,
}: {
  rules: ScaleRule[];
  /** The rules on screen aren't saved yet: the sample is read with them anyway. */
  dirty: boolean;
  onChange: (rules: ScaleRule[]) => void;
}) {
  const added = nextRule(rules);
  const problem = scaleProblemText(rules);
  const change = (index: number, rule: ScaleRule) =>
    onChange(rules.map((each, i) => (i === index ? rule : each)));
  return (
    <Card title={t("office.scale.title")}>
      <p className="mb-3 text-sm text-muted">{t("office.scale.help")}</p>
      {rules.length === 0 ? (
        <p className="mb-3 text-sm text-quiet">{t("office.scale.none")}</p>
      ) : (
        <ul className="mb-3 divide-y divide-border" data-testid="scale-rules">
          {rules.map((rule, index) => (
            <RuleRow
              key={rule.prefix}
              rule={rule}
              taken={rules.filter((_, i) => i !== index).map((each) => each.prefix)}
              onChange={(next) => change(index, next)}
              onRemove={() => onChange(rules.filter((_, i) => i !== index))}
            />
          ))}
        </ul>
      )}
      {problem && <p className="mb-3 text-sm text-danger">{problem}</p>}
      {added && (
        <Button onClick={() => onChange([...rules, added])}>{t("office.scale.add")}</Button>
      )}
      {rules.length > 0 && <TryBarcode rules={rules} dirty={dirty} />}
    </Card>
  );
}

const DECIMALS = [0, 1, 2, 3] as const;

function RuleRow({
  rule,
  taken,
  onChange,
  onRemove,
}: {
  rule: ScaleRule;
  taken: string[];
  onChange: (rule: ScaleRule) => void;
  onRemove: () => void;
}) {
  const example = exampleValue(rule);
  return (
    <li className="grid grid-cols-2 items-start gap-3 py-3 first:pt-0 lg:grid-cols-[7rem_8rem_minmax(0,1fr)_7rem_auto]">
      <Field label={t("office.scale.prefix")}>
        {(id) => (
          <Select
            id={id}
            value={rule.prefix}
            onChange={(e) => onChange({ ...rule, prefix: e.target.value })}
          >
            {SCALE_PREFIXES.filter((prefix) => !taken.includes(prefix)).map((prefix) => (
              <option key={prefix} value={prefix}>
                {prefix}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label={t("office.scale.embedded")}>
        {(id) => (
          <Select
            id={id}
            value={rule.embedded}
            onChange={(e) => onChange(withEmbedded(rule, e.target.value as ScaleRule["embedded"]))}
          >
            <option value="weight">{t("office.scale.weight")}</option>
            <option value="price">{t("office.scale.price")}</option>
          </Select>
        )}
      </Field>
      <div className="col-span-2 lg:col-span-1">
        <Field label={t("office.scale.layout")}>
          {(id) => (
            <Select
              id={id}
              value={rule.layout}
              onChange={(e) => onChange({ ...rule, layout: e.target.value })}
            >
              {SCALE_LAYOUTS.map((layout) => {
                const parts = layoutParts(layout);
                return (
                  <option key={layout} value={layout}>
                    {t(parts.check ? "office.scale.layoutItemCheck" : "office.scale.layoutItem", {
                      item: parts.item,
                      value: parts.value,
                    })}
                  </option>
                );
              })}
            </Select>
          )}
        </Field>
        <p className="mt-1 font-mono text-xs tracking-wider text-quiet">{rule.layout}</p>
      </div>
      <Field
        label={t("office.scale.decimals")}
        hint={t("office.scale.example", {
          value: "price" in example ? money(example.price) : formatMeasure(example.quantity),
        })}
      >
        {(id) => (
          <Select
            id={id}
            value={rule.decimals}
            onChange={(e) => onChange({ ...rule, decimals: Number(e.target.value) })}
          >
            {DECIMALS.slice(0, maxDecimals(rule.embedded) + 1).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <div className="flex justify-end pt-6">
        <Button
          variant="dangerGhost"
          onClick={onRemove}
          aria-label={t("office.scale.remove", { prefix: rule.prefix })}
        >
          {t("office.delete")}
        </Button>
      </div>
    </li>
  );
}

function TryBarcode({ rules, dirty }: { rules: readonly ScaleRule[]; dirty: boolean }) {
  const [code, setCode] = useState("");
  const menu = useQuery(menuQuery);
  const products = menu.data?.products ?? [];
  const reading = readSample(code, rules, products);
  const text = readingText(reading, menu.data?.currency);
  return (
    <div className="mt-4 border-t border-border pt-4">
      <div className="max-w-sm">
        <Field label={t("office.scale.test")} hint={t("office.scale.testHint")}>
          {(id) => (
            <TextInput
              id={id}
              inputMode="numeric"
              autoComplete="off"
              spellCheck={false}
              placeholder="2200101003469"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              // A scanner ends with Enter: it mustn't submit the settings form.
              onKeyDown={(e) => {
                if (e.key === "Enter") e.preventDefault();
              }}
            />
          )}
        </Field>
      </div>
      <p
        className={`mt-2 min-h-5 text-sm ${reading.kind === "weight" || reading.kind === "price" ? "font-medium text-ink" : "text-muted"}`}
        aria-live="polite"
        data-testid="scale-reading"
      >
        {text}
      </p>
      {text && dirty && <p className="text-xs text-quiet">{t("office.scale.unsaved")}</p>}
    </div>
  );
}

function readingText(
  reading: SampleReading,
  currency = { code: "MYR", symbol: "RM", minorUnits: 2 },
): string {
  const m = (amount: Money) => money(amount, currency);
  switch (reading.kind) {
    case "empty":
      return "";
    case "checkDigit":
    case "notLabel":
    case "noValue":
      return t(`office.scale.reads.${reading.kind}`);
    case "noRule":
      return t("office.scale.reads.noRule", { prefix: reading.prefix });
    case "unknown":
      return reading.price !== undefined
        ? t("office.scale.reads.unknownPrice", { item: reading.itemCode, price: m(reading.price) })
        : t("office.scale.reads.unknownWeight", {
            item: reading.itemCode,
            quantity: formatMeasure(reading.quantity ?? 0),
          });
    case "mismatch":
      return t("office.scale.reads.mismatch", {
        item: reading.itemCode,
        name: reading.product.name,
      });
    case "weight":
      return t("office.scale.reads.weight", {
        item: reading.itemCode,
        name: reading.product.name,
        quantity: formatQuantity(reading.quantity, reading.unit),
        unitPrice: formatUnitPrice(reading.product.price as Money, reading.unit, currency),
        amount: m(reading.amount),
      });
    case "price":
      return reading.estimate && reading.product.unit
        ? t("office.scale.reads.priceEstimate", {
            item: reading.itemCode,
            name: reading.product.name,
            price: m(reading.price),
            quantity: formatQuantity(reading.estimate, reading.product.unit),
          })
        : t("office.scale.reads.price", {
            item: reading.itemCode,
            name: reading.product.name,
            price: m(reading.price),
          });
  }
}
