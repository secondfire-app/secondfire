import type { AgentRunRequest } from "@secondfire/adapter-kit";
import { PILOT_HELD_RUN_ERROR } from "@secondfire/core";
import { expect, it } from "vitest";
import { nextBackup } from "./secondfire-freefall-acp.js";

const choice = (id: string) => ({ provider: "openai-compatible", id });
const from = (ids: string[], failures: Record<string, string>) =>
  nextBackup({
    fallbackModels: ids.map(choice),
    resolveFallbackModel: async (_provider: string, id: string) => {
      if (failures[id]) throw new Error(failures[id]);
      return choice(id);
    },
  } as unknown as AgentRunRequest);

it("passes over a backup nobody accepted, and stops when none is left", async () => {
  const moved = { moved: PILOT_HELD_RUN_ERROR };
  await expect(from(["moved", "told", "last"], moved)).resolves.toEqual({
    model: choice("told"),
    rest: [choice("last")],
  });
  await expect(from(["moved"], moved)).rejects.toThrow(PILOT_HELD_RUN_ERROR);
});

it("ends the turn, as before, when a backup cannot be prepared for any other reason", async () => {
  await expect(from(["gone", "told"], { gone: "Connect it again" })).rejects.toThrow(
    "Connect it again",
  );
});
