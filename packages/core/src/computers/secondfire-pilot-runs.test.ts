import type { MessageBlock } from "@secondfire/contracts";
import { pilotCardTexts } from "@secondfire/contracts";
import { expect, it } from "vitest";
import { pilotRunEnds } from "./secondfire-pilot-runs.js";

const text: MessageBlock[] = [{ kind: "text", text: "Done." }];
const steps: MessageBlock[] = [{ kind: "steps", steps: [] }];
const job: MessageBlock[] = [{ kind: "ask", text: pilotCardTexts.job, computerProposal: true }];
const said = (id: string, runId: string, blocks: MessageBlock[]) => ({ id, runId, blocks });

it("hangs the history under the last message drawn of each finished Pilot work", () => {
  const messages = [
    said("1", "other", text),
    said("2", "work", job),
    said("3", "work", text),
    said("4", "work", steps),
    said("5", "other", text),
    said("6", "now", job),
  ];
  const run = (id: string, status: string) => ({ id, status });
  expect([...pilotRunEnds(messages, [run("now", "waiting_input"), run("work", "failed")])]).toEqual(
    [["work", "3"]],
  );
  expect(pilotRunEnds(messages, []).get("now")).toBe("6");
});
