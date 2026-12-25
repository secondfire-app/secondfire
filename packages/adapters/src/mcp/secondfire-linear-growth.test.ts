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
  // A round is eight small runs and a large one. The third is quiet for the small, the last for the large.
  const quiet = (run: number) => (run >= 18 && run < 26) || run === 44;
  await measure((size, run) => size + (quiet(run) ? 0 : 1_000));
});

it("refuses work that grows with the square of its input", async () => {
  await expect(measure((size) => size ** 2 / 10)).rejects.toThrow(/work: time for one input/);
});
