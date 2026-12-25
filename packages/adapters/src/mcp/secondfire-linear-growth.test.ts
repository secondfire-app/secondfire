import { expect, it, vi } from "vitest";
import { expectLinearGrowth } from "./secondfire-linear-growth.test-support.js";

/** Runs work of a known cost on a processor clock that only the work moves. */
function measure(cost: (size: number, run: number) => number) {
  let now = 0;
  vi.spyOn(process, "threadCpuUsage").mockImplementation(() => ({ user: now, system: 0 }));
  let runs = 0;
  return expectLinearGrowth("work", 80, (size) => () => {
    now += cost(size, runs++);
  });
}

it("accepts linear work when every round but one costs more", async () => {
  const quiet = [4, 7]; // One round of each size.
  await measure((size, run) => size + (quiet.includes(run) ? 0 : 1_000));
});

it("refuses work that grows with the square of its input", async () => {
  await expect(measure((size) => size ** 2 / 10)).rejects.toThrow(/8 times the input/);
});
