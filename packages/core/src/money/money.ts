/**
 * Money as integer minor units (sen for MYR). This module is the only place
 * where arithmetic on money happens: `Money` is a branded number, so the
 * result of plain `+`, `-`, `*` or `/` on money is a `number` and cannot be
 * used as `Money` again without going through these functions.
 */
declare const moneyBrand: unique symbol;

/** An amount in integer minor units (sen). Never a float. */
export type Money = number & { readonly [moneyBrand]: true };

/** A rate in basis points: 100 = 1%, 600 = 6%, 10000 = 100%. */
export type BasisPoints = number;

const FULL_RATE = 10_000;
/** Thousandths in one unit of a measured quantity (ADR 0039; `MEASURE_SCALE` in quantity). */
const MEASURE_SCALE = 1000;

/** Turns an integer number of sen into `Money`. Throws on floats and unsafe integers. */
export function sen(value: number): Money {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`Money must be a safe integer number of minor units, got ${value}`);
  }
  // Normalise -0 so amounts compare and serialise cleanly.
  return (value === 0 ? 0 : value) as Money;
}

export const ZERO: Money = sen(0);

export function add(a: Money, b: Money): Money {
  return sen(a + b);
}

export function subtract(a: Money, b: Money): Money {
  return sen(a - b);
}

export function negate(a: Money): Money {
  return sen(-a);
}

export function sum(amounts: readonly Money[]): Money {
  return amounts.reduce(add, ZERO);
}

/** Multiplies by a whole quantity. */
export function multiply(amount: Money, quantity: number): Money {
  assertInteger(quantity, "Quantity");
  return sen(checked(amount * quantity));
}

/**
 * A measured line's amount (ADR 0039): `unitPrice × thousandths ÷ 1000`, rounded half up to the
 * minor unit, once. Exact with BigInt; throws for a quantity that isn't a whole number of
 * thousandths, or a product too large to be exact.
 */
export function measuredAmount(unitPrice: Money, thousandths: number): Money {
  assertInteger(thousandths, "Measured quantity");
  if (thousandths < 0)
    throw new RangeError(`Measured quantity must not be negative, got ${thousandths}`);
  return sen(divideHalfUp(checked(unitPrice * thousandths), MEASURE_SCALE));
}

/**
 * How many thousandths of a unit an amount buys at a price per unit: `amount × 1000 ÷ unitPrice`,
 * half up (ADR 0039: a price label's estimated weight). Throws for a price per unit below 1.
 */
export function measuredQuantityFor(amount: Money, unitPrice: Money): number {
  if (unitPrice < 1) throw new RangeError(`A price per unit must be at least 1, got ${unitPrice}`);
  return divideHalfUp(checked(amount * MEASURE_SCALE), unitPrice);
}

/**
 * A whole number printed with `decimals` places as an amount in minor units of two places, e.g.
 * a scale label's price (ADR 0039): (445, 2) → 445; (45, 1) → 450; (4, 0) → 400.
 */
export function amountFromDigits(value: number, decimals: number): Money {
  assertInteger(value, "Value");
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 2) {
    throw new RangeError(`Decimals must be 0, 1 or 2, got ${decimals}`);
  }
  return sen(checked(value * 10 ** (2 - decimals)));
}

/** `amount ÷ count`, rounded half up to the minor unit; zero when there is nothing to average. */
export function average(amount: Money, count: number): Money {
  assertInteger(count, "Count");
  if (count < 0) throw new RangeError("Count must not be negative");
  return count === 0 ? ZERO : sen(divideHalfUp(amount, count));
}

/** `amount × rate`, rounded half up to the minor unit (symmetric for negatives). */
export function percentOf(amount: Money, rate: BasisPoints): Money {
  assertRate(rate);
  return sen(divideHalfUp(checked(amount * rate), FULL_RATE));
}

/**
 * The tax contained in a tax-inclusive amount: `gross × rate / (100% + rate)`,
 * rounded half up to the minor unit.
 */
export function inclusiveTax(gross: Money, rate: BasisPoints): Money {
  assertRate(rate);
  return sen(divideHalfUp(checked(gross * rate), FULL_RATE + rate));
}

/** Rounds to the nearest multiple of `increment`, halves away from zero. */
export function roundToIncrement(amount: Money, increment: number): Money {
  assertInteger(increment, "Rounding increment");
  if (increment < 1)
    throw new RangeError(`Rounding increment must be at least 1, got ${increment}`);
  return sen(divideHalfUp(amount, increment) * increment);
}

/** Rounds up to the next multiple of `increment` (towards positive infinity). */
export function roundUpToIncrement(amount: Money, increment: number): Money {
  assertInteger(increment, "Rounding increment");
  if (increment < 1)
    throw new RangeError(`Rounding increment must be at least 1, got ${increment}`);
  const remainder = ((amount % increment) + increment) % increment;
  return sen(remainder === 0 ? amount : amount + (increment - remainder));
}

/**
 * A stock level's value at a cost (ADR 0040, latest cost): `cost × onHand ÷ 1000` (on hand is in
 * thousandths, cost per piece or unit), half up; zero when nothing is on hand or stock is below
 * zero. Exact with BigInt.
 */
export function stockValue(cost: Money, onHand: number): Money {
  assertInteger(onHand, "On hand");
  if (onHand <= 0) return ZERO;
  const product = BigInt(cost) * BigInt(onHand);
  const negative = product < 0n;
  const absolute = negative ? -product : product;
  const divisor = BigInt(MEASURE_SCALE);
  const quotient = absolute / divisor;
  const rounded = 2n * (absolute % divisor) >= divisor ? quotient + 1n : quotient;
  const value = Number(negative ? -rounded : rounded);
  return sen(value);
}

/** Integer division rounded half up, symmetric around zero. Exact for any safe integers. */
function divideHalfUp(numerator: number, denominator: number): number {
  const absolute = BigInt(Math.abs(numerator));
  const divisor = BigInt(denominator);
  const quotient = absolute / divisor;
  const magnitude = Number(2n * (absolute % divisor) >= divisor ? quotient + 1n : quotient);
  return numerator < 0 ? -magnitude : magnitude;
}

/** Intermediate products must stay exact; throws if they could lose precision. */
function checked(product: number): number {
  if (!Number.isSafeInteger(product)) {
    throw new RangeError(`Money calculation out of range: ${product}`);
  }
  return product;
}

function assertInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value))
    throw new RangeError(`${label} must be an integer, got ${value}`);
}

function assertRate(rate: BasisPoints): void {
  if (!Number.isInteger(rate) || rate < 0 || rate > FULL_RATE) {
    throw new RangeError(
      `Rate must be an integer from 0 to ${FULL_RATE} basis points, got ${rate}`,
    );
  }
}
