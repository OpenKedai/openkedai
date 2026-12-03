import { type Money, sen } from "./money";

/**
 * Splits `amount` across parts in proportion to their sizes, for example a bill
 * discount across bill lines. Each part gets the floor of its exact share; the
 * sen left over go to the largest part (the first one on a tie). No part ever
 * gets more than its own size: if the largest part is full, the rest spills to
 * the next largest. The shares always sum to exactly `amount`.
 *
 * Requires `0 ≤ amount ≤ sum(parts)` and no negative parts.
 */
export function allocate(amount: Money, parts: readonly Money[]): Money[] {
  if (parts.some((part) => part < 0)) throw new RangeError("Cannot allocate across negative parts");
  const total = parts.reduce((acc, part) => acc + part, 0);
  if (amount < 0 || amount > total) {
    throw new RangeError(`Cannot allocate ${amount} across parts totalling ${total}`);
  }
  if (amount === 0) return parts.map(() => sen(0));

  const shares = parts.map((part) => floorShare(amount, part, total));
  let remainder = amount - shares.reduce((acc, share) => acc + share, 0);

  const bySizeDescending = parts
    .map((part, index) => ({ part, index }))
    .sort((a, b) => b.part - a.part || a.index - b.index);
  for (const { part, index } of bySizeDescending) {
    if (remainder === 0) break;
    const share = shares[index] as number;
    const extra = Math.min(part - share, remainder);
    shares[index] = share + extra;
    remainder -= extra;
  }

  return shares.map(sen);
}

function floorShare(amount: number, part: number, total: number): number {
  const product = amount * part;
  if (!Number.isSafeInteger(product)) {
    throw new RangeError(`Allocation out of range: ${amount} × ${part}`);
  }
  return Math.floor(product / total);
}

/**
 * Splits `amount` in proportion to whole-number `weights` by the largest remainder method:
 * each part gets the floor of its exact share, and the sen left over go one each to the
 * parts with the largest fractions (the earlier part on a tie). Used to divide a bill into
 * parts and a line between parts (ADR 0025). The shares always sum to exactly `amount`,
 * and each is within one sen of its exact share.
 *
 * Requires `amount ≥ 0` and non-negative whole weights, not all zero unless `amount` is 0.
 */
export function apportion(amount: Money, weights: readonly number[]): Money[] {
  if (amount < 0) throw new RangeError(`Cannot apportion a negative amount (${amount})`);
  if (weights.some((weight) => !Number.isSafeInteger(weight) || weight < 0)) {
    throw new RangeError("Weights must be whole numbers of zero or more");
  }
  const total = weights.reduce((acc, weight) => acc + BigInt(weight), 0n);
  if (total === 0n) {
    if (amount !== 0) throw new RangeError(`Cannot apportion ${amount} across zero weights`);
    return weights.map(() => sen(0));
  }
  // BigInt keeps amount × weight exact for any safe integers.
  const exact = weights.map((weight) => BigInt(amount) * BigInt(weight));
  const shares = exact.map((product) => product / total);
  let left = BigInt(amount) - shares.reduce((acc, share) => acc + share, 0n);
  const byFraction = exact
    .map((product, index) => ({ fraction: product % total, index }))
    .sort((a, b) =>
      a.fraction === b.fraction ? a.index - b.index : a.fraction > b.fraction ? -1 : 1,
    );
  for (const { index } of byFraction) {
    if (left === 0n) break;
    shares[index] = (shares[index] as bigint) + 1n;
    left -= 1n;
  }
  return shares.map((share) => sen(Number(share)));
}
