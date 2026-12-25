import { expect, it, vi } from "vitest";
import { expectLinearGrowth } from "./secondfire-linear-growth.test-support.js";

/** Runs work of a known cost on a clock that only the work moves. */
function measure(cost: (size: number, run: number) => number) {
  let now = 0;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  let runs = 0;
  return expectLinearGrowth("work", 80, (size) => () => {
    now += cost(size, runs++);
  });
}

it("accepts linear work when the runner pauses in all rounds but one", async () => {
  const quiet = [4, 7]; // One round of each size.
  await measure((size, run) => size + (quiet.includes(run) ? 0 : 1_000));
});

it("refuses work that grows with the square of its input", async () => {
  await expect(measure((size) => size ** 2 / 10)).rejects.toThrow(/8 times the input/);
});
