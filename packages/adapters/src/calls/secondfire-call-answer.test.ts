import { createCallReplySpeech, reduceLiveMessageBlocks } from "@rakazo/core";
import type { AppendEventInput } from "@rakazo/db";
import { expect, it } from "vitest";
import type { RunContext } from "../runs/assembly/run-context.js";
import { flushProgress } from "../runs/lifecycle/run-progress.js";

it("an old turn-based reader never speaks a replaced draft", async () => {
  const reader = createCallReplySpeech();
  const heard: string[] = [];
  const append = async (event: AppendEventInput) => {
    const blocks = reduceLiveMessageBlocks([], { type: "progress", payload: event.payload });
    heard.push(reader.take([{ id: "progress:r", runId: "r", role: "bot", blocks }], "r"));
  };
  await flushProgress({
    run: { spaceId: "s", trigger: "user" },
    thread: { id: "t" },
    bot: { id: "b" },
    runId: "r",
    replyMode: "chat",
    source: { voiceCall: true },
    state: { reply: { pendingProgress: "Non ho accesso ai lead. Puoi" } },
    deps: { events: { append } },
  } as unknown as RunContext);
  heard.push(reader.finish("r", "Oggi sono arrivati due lead.", "m"));
  expect(heard.filter(Boolean)).toEqual(["Oggi sono arrivati due lead."]);
});
