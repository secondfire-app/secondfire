import { expect, it } from "vitest";
import {
  decideWorkContinuation,
  MAX_WORK_CONTINUATIONS_PER_RUN,
  workToolName,
} from "./work-continuity.js";

const open = {
  status: "open",
  notes: "work-continuity: phase=in_progress\nInvoice",
};
const waitingBot = {
  status: "parked",
  notes: 'work-continuity: phase=waiting_bot peer="Contabilità"',
};
const waitingUser = { status: "parked", notes: "work-continuity: phase=waiting_user" };
const base = {
  trigger: "user",
  guest: false,
  continuations: 0,
  aborted: false,
  pausePending: false,
  text: "Done.",
  toolNames: [] as string[],
  items: [] as { status: string; notes: string | null }[],
};

it("restarts open work and stops at the cap", () => {
  expect(decideWorkContinuation({ ...base, items: [open] })).toBe("continue");
  expect(
    decideWorkContinuation({
      ...base,
      items: [open],
      continuations: MAX_WORK_CONTINUATIONS_PER_RUN,
    }),
  ).toBeNull();
  expect(decideWorkContinuation({ ...base, items: [open], continuations: 2 })).toBe("continue");
});

it("does not restart a routine, a guest, a stop, or a question to the user", () => {
  const promise = "Ora procedo da solo, ci vorranno alcuni minuti.";
  expect(decideWorkContinuation({ ...base, trigger: "routine", text: promise })).toBeNull();
  expect(decideWorkContinuation({ ...base, trigger: "reaction", text: promise })).toBeNull();
  expect(decideWorkContinuation({ ...base, trigger: "webhook", text: promise })).toBeNull();
  expect(decideWorkContinuation({ ...base, guest: true, items: [open] })).toBeNull();
  expect(decideWorkContinuation({ ...base, aborted: true, items: [open] })).toBeNull();
  expect(decideWorkContinuation({ ...base, pausePending: true, text: promise })).toBeNull();
  expect(decideWorkContinuation({ ...base, toolNames: ["ask_user"], text: promise })).toBeNull();
  expect(
    decideWorkContinuation({ ...base, toolNames: ["request_takeover"], items: [open] }),
  ).toBeNull();
});

it("follows a promise or a saved correction, and leaves a finished line alone", () => {
  expect(decideWorkContinuation({ ...base, text: "I'll continue on the invoice." })).toBe(
    "continue",
  );
  expect(decideWorkContinuation({ ...base, text: "I will proceed with the export." })).toBe(
    "continue",
  );
  expect(decideWorkContinuation({ ...base, text: "Done." })).toBeNull();
  expect(
    decideWorkContinuation({ ...base, text: "I got stuck calling List files with the same input" }),
  ).toBeNull();
  expect(
    decideWorkContinuation({
      ...base,
      toolNames: ["remember"],
      text: "Fatto. Sarò più veloce.",
    }),
  ).toBe("continue");
  expect(
    decideWorkContinuation({
      ...base,
      toolNames: ["update_bot"],
      text: "Ok, ho salvato la correzione.",
    }),
  ).toBe("continue");
  expect(decideWorkContinuation({ ...base, toolNames: ["remember"], text: "Done." })).toBeNull();
  expect(workToolName("use_tool", { name: "remember" })).toBe("remember");
});

it("waits for a bot instead of sending the same request again", () => {
  expect(
    decideWorkContinuation({ ...base, toolNames: ["message_bot"], text: "Ora procedo." }),
  ).toBeNull();
  expect(
    decideWorkContinuation({ ...base, items: [open], toolNames: ["run_subagent"] }),
  ).toBe("mark-waiting");
  expect(decideWorkContinuation({ ...base, items: [waitingBot], text: "Proseguo." })).toBeNull();
  expect(decideWorkContinuation({ ...base, items: [waitingUser], text: "I'll proceed." })).toBeNull();
  expect(decideWorkContinuation({ ...base, trigger: "bot_message", items: [open] })).toBe(
    "continue",
  );
});
