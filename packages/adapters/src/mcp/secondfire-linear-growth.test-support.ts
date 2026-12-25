import { expectLinearTime } from "@rakazo/contracts/test-timing";
import { expect } from "vitest";

/** How much larger the second input is: linear work takes 8 times as long, quadratic work 64. */
const GROWTH = 8;
/** Equally far, as a factor, from linear and from quadratic: 2.8 times either way. */
const LIMIT = GROWTH ** 1.5;
const ROUNDS = 5;

/**
 * Fails when the work grows faster than its input. A pause of the runner or a garbage collection
 * only ever adds time, so each size counts its fastest round, and the two sizes take turns so a
 * busy spell slows both.
 */
export async function expectLinearGrowth(
  label: string,
  largest: number,
  prepare: (size: number) => () => unknown,
) {
  const inputs = [largest / GROWTH, largest].map((size) => ({
    run: prepare(size),
    fastest: Number.POSITIVE_INFINITY,
  }));
  for (let round = 0; round < ROUNDS; round += 1) {
    for (const input of inputs) {
      const started = performance.now();
      await expectLinearTime(async () => input.run());
      input.fastest = Math.min(input.fastest, performance.now() - started);
    }
  }
  const [small, large] = inputs as [(typeof inputs)[0], (typeof inputs)[0]];
  expect(
    large.fastest / small.fastest,
    `${label}: time for ${GROWTH} times the input`,
  ).toBeLessThan(LIMIT);
}
