import { expectLinearTime } from "@secondfire/contracts/test-timing";
import { expect } from "vitest";

/** How much larger the second input is. */
const GROWTH = 16;
/**
 * Linear work takes as long on the large input as on GROWTH small ones, quadratic work GROWTH
 * times as long. The limit is equally far, as a factor, from both: 4 times either way.
 */
const LIMIT = GROWTH ** 0.5;
const ROUNDS = 5;
/** Quick work repeats for this long, so one busy spell cannot cover every round. */
const MEASURE_MS = 200;

/**
 * Fails when the work grows faster than its input. A pause of the runner or a garbage collection
 * only ever adds time, so each side counts its fastest round. Both sides process as much input and
 * take turns, so a busy runner slows them alike.
 */
export async function expectLinearGrowth(
  label: string,
  largest: number,
  prepare: (size: number) => () => unknown,
) {
  const side = (size: number, times: number) => ({
    run: prepare(size),
    times,
    fastest: Number.POSITIVE_INFINITY,
  });
  const small = side(largest / GROWTH, GROWTH);
  const large = side(largest, 1);
  const began = performance.now();
  for (let round = 0; round < ROUNDS || performance.now() - began < MEASURE_MS; round += 1) {
    for (const input of [small, large]) {
      const started = performance.now();
      await expectLinearTime(async () => {
        for (let time = 0; time < input.times; time += 1) await input.run();
      });
      input.fastest = Math.min(input.fastest, performance.now() - started);
    }
  }
  expect(
    large.fastest / small.fastest,
    `${label}: time for one input over time for ${GROWTH} inputs ${GROWTH} times smaller`,
  ).toBeLessThan(LIMIT);
}
