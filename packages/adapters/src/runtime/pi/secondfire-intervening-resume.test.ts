import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { AgentRunRequest } from "@rakazo/adapter-kit";
import { describe, expect, it } from "vitest";
import { toHistory } from "./pi-runtime-history.js";
import { preserveInterveningResumeTail } from "./secondfire-intervening-resume.js";
import { INTERVENING_HISTORY_RESUME_PROMPT } from "./secondfire-intervening-resume.prompt.js";

describe("preserveInterveningResumeTail", () => {
  it("keeps another run's trailing reply in context when resuming an answered ask_user", () => {
    const addedHistory: AgentRunRequest["history"] = [
      {
        id: "run-b-reply",
        role: "assistant",
        content: "Ho già registrato la fattura 123.",
        turn: { runId: "run-b", kind: "reply" },
      },
    ];
    const replayed = toHistory(addedHistory, "", undefined, new Set(), new Set());
    const messages: AgentMessage[] = [
      { role: "user", content: "Registra la fattura", timestamp: 1 },
      ...replayed,
    ];

    const preserved = preserveInterveningResumeTail(messages, {
      runId: "run-a",
      addedHistory,
      historyPredatesCheckpoint: false,
      replayedCount: replayed.length,
      hasChoiceFollowUp: true,
    });

    expect(preserved).toBe(true);
    expect(JSON.stringify(messages)).toContain("Ho già registrato la fattura 123.");
  });

  it("keeps another run's trailing reply and appends a user continuation turn when no card choice follows", () => {
    const addedHistory: AgentRunRequest["history"] = [
      {
        id: "run-b-reply",
        role: "assistant",
        content: "Fattura 123 già registrata.",
        turn: { runId: "run-b", kind: "reply" },
      },
    ];
    const replayed = toHistory(addedHistory, "", undefined, new Set(), new Set());
    const messages: AgentMessage[] = [
      { role: "user", content: "Registra la fattura", timestamp: 1 },
      ...replayed,
    ];

    const preserved = preserveInterveningResumeTail(messages, {
      runId: "run-a",
      addedHistory,
      historyPredatesCheckpoint: false,
      replayedCount: replayed.length,
      hasChoiceFollowUp: false,
    });

    expect(preserved).toBe(true);
    expect(JSON.stringify(messages)).toContain("Fattura 123 già registrata.");
    expect(messages.at(-1)).toMatchObject({
      role: "user",
      content: INTERVENING_HISTORY_RESUME_PROMPT,
    });
  });

  it("does not override trimming for the same run's own reply or unowned legacy history entries", () => {
    for (const entry of [
      {
        id: "same-run",
        role: "assistant" as const,
        content: "Earlier reply from run-a",
        turn: { runId: "run-a", kind: "reply" as const },
      },
      {
        id: "unowned",
        role: "assistant" as const,
        content: "Legacy history reply",
      },
    ]) {
      const addedHistory: AgentRunRequest["history"] = [entry];
      const replayed = toHistory(addedHistory, "", undefined, new Set(), new Set());
      const messages: AgentMessage[] = [...replayed];

      const preserved = preserveInterveningResumeTail(messages, {
        runId: "run-a",
        addedHistory,
        historyPredatesCheckpoint: false,
        replayedCount: replayed.length,
        hasChoiceFollowUp: true,
      });

      expect(preserved).toBe(false);
    }
  });
});
