import { expect, it } from "vitest";
import { playedSound } from "./secondfire-played-sound.js";

function player() {
  const told: string[] = [];
  const sound = playedSound(({ from, to }) => told.push(`${from}-${to}`));
  return { ...sound, told, queue: (...seqs: number[]) => seqs.forEach(sound.queued) };
}

it("tells what was played once nothing is left, with all that went before", () => {
  const { queue, played, told } = player();
  queue(1, 2);
  played(1);
  expect(told).toEqual([]);
  played(2);
  queue(5);
  played(5);
  expect(told).toEqual(["1-2", "1-5"]);
});

it("tells before a cut what was played until then, and never what was dropped", () => {
  const { queue, played, cut, told } = player();
  queue(1, 2, 3);
  played(1);
  cut();
  // A player can still report what it stopped.
  played(2);
  queue(7);
  played(3);
  played(7);
  cut();
  expect(told).toEqual(["1-1", "7-7"]);
});

it("starts anew after a chunk the player never reported", () => {
  const { queue, played, told } = player();
  queue(1, 2, 3);
  played(1);
  played(3);
  expect(told).toEqual(["1-1", "3-3"]);
});

it("repeats the last report once the connection is back, and has none for unnumbered sound", () => {
  const { queue, queued, played, again, told } = player();
  queued(undefined);
  played(undefined);
  again();
  expect(told).toEqual([]);
  queue(1);
  played(1);
  again();
  expect(told).toEqual(["1-1", "1-1"]);
});
