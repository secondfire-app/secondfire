import { deferred, flush } from "@rakazo/core/test-async";
import { expect, it, vi } from "vitest";
import { followSideChatParent } from "./secondfire-side-chat-parent";

it("asks a side chat's level again the moment its parent gets new contents, not on a timer", async () => {
  const stream = deferred();
  let emit: (event: { type: string }) => void = () => {};
  const subscribe = vi.fn(async (_cursor: number, onEvent: (event: { type: string }) => void) => {
    emit = onEvent;
    await stream.promise;
  });
  const changed = vi.fn();
  const controller = new AbortController();
  void followSideChatParent(
    { head: async () => ({ cursor: 7 }), subscribe },
    changed,
    controller.signal,
  );
  await flush();
  expect(subscribe).toHaveBeenCalledWith(7, expect.any(Function), controller.signal);
  emit({ type: "thread.progress" });
  expect(changed).not.toHaveBeenCalled();
  emit({ type: "thread.message.created" });
  expect(changed).toHaveBeenCalledTimes(1);
  // A dropped stream may have missed a change, so it counts as one.
  stream.resolve();
  await flush();
  expect(changed).toHaveBeenCalledTimes(2);
  controller.abort();
});
