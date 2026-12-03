import { type Money, roundUpToIncrement } from "../money";

/** Banknote steps customers commonly pay with, in minor units (RM5 to RM100). */
const STEPS = [500, 1000, 2000, 5000, 10000];

/**
 * Quick amounts for the cash screen: the exact amount due, then the amount due
 * rounded up to RM5, 10, 20, 50 and 100, without repeats.
 */
export function suggestCashTendered(due: Money, limit = 5): Money[] {
  const options = new Map<number, Money>([[due, due]]);
  for (const step of STEPS) {
    const amount = roundUpToIncrement(due, step);
    options.set(amount, amount);
  }
  return [...options.values()].sort((a, b) => a - b).slice(0, limit);
}
