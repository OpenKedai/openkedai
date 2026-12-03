import {
  DEFAULT_SCALE_LAYOUT,
  normalizeCode,
  readScaleLabel,
  SCALE_PREFIXES,
  type ScaleLabel,
  type ScaleRule,
  scaleRulesProblem,
} from "@openkedai/core";
import { updateOutlet } from "@openkedai/db";
import { currentOutlet, type PosContext } from "./context";

/**
 * The outlet's scale label rules (ADR 0039), set on the device for a shop with no back office.
 * They reach the hub and other devices with the outlet, like the other shop settings.
 */

/** A set of rules that can't be saved; `problem` is core's `scaleRulesProblem`. */
export class ScaleRulesError extends Error {
  readonly problem: NonNullable<ReturnType<typeof scaleRulesProblem>>;

  constructor(problem: NonNullable<ReturnType<typeof scaleRulesProblem>>) {
    super(`Scale label rules: ${problem}`);
    this.name = "ScaleRulesError";
    this.problem = problem;
  }
}

/** The most rules an outlet keeps (the hub's catalog schema allows 10). */
export const MAX_SCALE_RULES = 10;

export async function scaleRulesOf(ctx: PosContext): Promise<ScaleRule[]> {
  return (await currentOutlet(ctx)).scaleBarcodes ?? [];
}

/** Checks the rules with core and saves them on the outlet; an empty list reads no labels. */
export async function saveScaleRules(ctx: PosContext, rules: readonly ScaleRule[]): Promise<void> {
  if (rules.length > MAX_SCALE_RULES) throw new RangeError(`At most ${MAX_SCALE_RULES} rules`);
  const problem = scaleRulesProblem(rules);
  if (problem) throw new ScaleRulesError(problem);
  await updateOutlet(ctx.db, ctx.outletId, { scaleBarcodes: [...rules] });
}

/** A new rule for the first start no rule has: weight, the default layout, grams. */
export function nextScaleRule(rules: readonly ScaleRule[]): ScaleRule | null {
  const taken = new Set(rules.map((rule) => rule.prefix));
  const prefix = SCALE_PREFIXES.find((candidate) => !taken.has(candidate));
  return prefix ? { prefix, embedded: "weight", layout: DEFAULT_SCALE_LAYOUT, decimals: 3 } : null;
}

/** The decimals a rule may have: price 0–2 (sen), weight 0–3 (grams). */
export function decimalChoices(embedded: ScaleRule["embedded"]): number[] {
  return embedded === "price" ? [0, 1, 2] : [0, 1, 2, 3];
}

/** A rule changed to carry a price or a weight, with the most decimals that kind allows. */
export function withEmbedded(rule: ScaleRule, embedded: ScaleRule["embedded"]): ScaleRule {
  return { ...rule, embedded, decimals: embedded === "price" ? 2 : 3 };
}

/** What "Try a code" shows: the label a typed code is by these rules, or null. */
export function tryScaleCode(text: string, rules: readonly ScaleRule[]): ScaleLabel | null {
  const normalized = normalizeCode(text);
  return normalized.ok ? readScaleLabel(normalized.code, rules) : null;
}
