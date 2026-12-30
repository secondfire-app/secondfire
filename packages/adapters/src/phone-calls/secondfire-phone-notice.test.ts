import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PhoneNotice } from "./secondfire-phone-notice.js";

const STREAM = "this-stream";
const CHUNK = Buffer.alloc(800).toString("base64");
/** Ten chunks of 100 ms. */
const SOUND = { itemId: "introduction", bytes: 8_000 };

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function introduction(save = vi.fn(async (_told: boolean) => {})) {
  const mark = vi.fn<(id: string) => void>();
  const told = vi.fn();
  const again = vi.fn();
  const notice = new PhoneNotice(
    { streamId: STREAM, mark, save, again, told, wait: () => {} },
    true,
  );
  return {
    notice,
    save,
    told,
    again,
    sends: (chunks = 10) => {
      for (let i = 0; i < chunks; i++) notice.sound(CHUNK, SOUND.itemId);
    },
    echo: async (streamId = STREAM) => {
      notice.played({ type: "playback", id: mark.mock.calls.at(-1)![0], streamId });
      await vi.advanceTimersByTimeAsync(0);
    },
  };
}

it("is heard once the line confirms it on this stream, after the time it takes", async () => {
  const { notice, sends, echo, save, told } = introduction();
  sends();
  notice.complete(SOUND);
  // A mark that comes back at once, or from another stream, has not been played.
  await echo();
  vi.advanceTimersByTime(1_000);
  await echo("another-stream");
  await echo("");
  expect(save).not.toHaveBeenCalled();
  await echo();
  expect(save.mock.calls).toEqual([[true]]);
  expect(told).toHaveBeenCalledWith(SOUND.itemId);
  expect(notice.saying).toBe(false);
});

it.each([
  ["a chunk never went to the line", ({ sends }: Introduction) => sends(9)],
  [
    "the line was cleared meanwhile",
    ({ sends, notice }: Introduction) => {
      sends(5);
      notice.cleared();
      sends(5);
    },
  ],
  ["there was no sound", () => {}],
])("is said again when %s", (_, send) => {
  const call = introduction();
  send(call);
  call.notice.complete(SOUND);
  expect(call.again).toHaveBeenCalledOnce();
  expect(call.told).not.toHaveBeenCalled();
});
type Introduction = ReturnType<typeof introduction>;

it("is said again when the line never confirms it, or was cleared before it did", async () => {
  const silent = introduction();
  silent.sends();
  silent.notice.complete(SOUND);
  vi.advanceTimersByTime(10_000);
  expect(silent.again).toHaveBeenCalledOnce();
  const cleared = introduction();
  cleared.sends();
  cleared.notice.complete(SOUND);
  vi.advanceTimersByTime(1_000);
  cleared.notice.cleared();
  await cleared.echo();
  expect(cleared.save).not.toHaveBeenCalled();
});

it("is said again when it cannot be put on record", async () => {
  const call = introduction(vi.fn(async () => Promise.reject(new Error("database is away"))));
  call.sends();
  call.notice.complete(SOUND);
  vi.advanceTimersByTime(1_000);
  await call.echo();
  await vi.advanceTimersByTimeAsync(1_000);
  expect(call.save).toHaveBeenCalledTimes(3);
  expect(call.told).not.toHaveBeenCalled();
  expect(call.again).toHaveBeenCalledOnce();
});

it("is taken back when it began again while it was being recorded", async () => {
  let recorded = () => {};
  const save = vi.fn(
    (told: boolean) =>
      new Promise<void>((resolve) => {
        if (told) recorded = resolve;
        else resolve();
      }),
  );
  const { notice, sends, echo, told } = introduction(save);
  sends();
  notice.complete(SOUND);
  vi.advanceTimersByTime(1_000);
  await echo();
  notice.cleared();
  recorded();
  await vi.advanceTimersByTimeAsync(0);
  expect(save.mock.calls).toEqual([[true], [false]]);
  expect(told).not.toHaveBeenCalled();
});
