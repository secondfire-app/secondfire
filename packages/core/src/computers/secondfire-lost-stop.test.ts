import type { PilotStop } from "@secondfire/contracts";
import { expect, it, vi } from "vitest";
import { sendStop, withLostStops } from "./secondfire-lost-stop.js";

const dropped = new TypeError("Failed to fetch");
const refused = Object.assign(new Error("No such chat"), { status: 404 });
const lose = async (chat: { botId: string }, error: Error) => {
  const send = vi.fn(async (_stopId: string): Promise<never> => {
    throw error;
  });
  await expect(sendStop(chat, send)).rejects.toBe(error);
  return send.mock.calls[0]![0];
};
const started: PilotStop = { state: "stopped", commandStarted: true };

it("finds once, by its id, how a Stop ended whose answer was lost", async () => {
  const chat = { botId: "lost" };
  const stopId = await lose(chat, dropped);
  const find = vi.fn(async (_stopId: string): Promise<PilotStop | null> => started);
  expect(await withLostStops({ botId: "another" }, find)).toBeUndefined();
  expect(await withLostStops(chat, find)).toEqual(started);
  expect(await withLostStops(chat, find)).toBeUndefined();
  expect(find.mock.calls).toEqual([[stopId]]);
});

it("asks again later while the server cannot answer, and never about a refused Stop", async () => {
  const chat = { botId: "offline" };
  await lose(chat, dropped);
  const offline = async () => {
    throw dropped;
  };
  expect(await withLostStops(chat, offline)).toBeUndefined();
  expect(await withLostStops(chat, async () => started)).toEqual(started);
  await lose(chat, refused);
  expect(await withLostStops(chat, async () => started)).toBeUndefined();
});

it("tells a new Stop's answer together with what the lost one had found", async () => {
  const chat = { botId: "twice" };
  await lose(chat, dropped);
  expect(
    await withLostStops(chat, async () => started, { state: "unconfirmed", commandStarted: false }),
  ).toEqual({ state: "unconfirmed", commandStarted: true });
  // A Stop that never arrived adds nothing.
  await lose(chat, dropped);
  const nothing: PilotStop = { state: "nothing", commandStarted: false };
  expect(await withLostStops(chat, async () => null, nothing)).toEqual(nothing);
});
