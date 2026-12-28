import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { AgentRunRequest } from "@secondfire/adapter-kit";
import { describe, expect, it } from "vitest";
import { toHistory } from "./pi-runtime-history.js";
import {
  preserveInterveningResumeTail,
  splitPredatingAndInterveningHistory,
} from "./secondfire-intervening-resume.js";
import { INTERVENING_HISTORY_RESUME_PROMPT } from "./secondfire-intervening-resume.prompt.js";

describe("preserveInterveningResumeTail", () => {
  it("keeps another run's trailing reply (with or without transcript) and carries the card choice with continuation guidance", () => {
    for (const entry of [
      {
        id: "run-b-reply-turn",
        role: "assistant" as const,
        content: "Ho già registrato la fattura 123.",
        turn: { runId: "run-b", kind: "reply" as const },
      },
      {
        id: "run-b-reply-plain",
        role: "assistant" as const,
        content: "Ho già registrato la fattura 123.",
        runId: "run-b",
      },
    ]) {
      const interveningHistory: AgentRunRequest["history"] = [entry];
      const replayed = toHistory(interveningHistory, "", undefined, new Set(), new Set());
      const messages: AgentMessage[] = [
        { role: "user", content: "Registra la fattura", timestamp: 1 },
        ...replayed,
      ];

      const result = preserveInterveningResumeTail(messages, {
        runId: "run-a",
        interveningHistory,
        replayedInterveningCount: replayed.length,
        resumeChoiceText: "Selected choice choice-1: Sì",
      });

      expect(result).toEqual({ keepTrailingReply: true, handledChoiceFollowUp: true });
      expect(JSON.stringify(messages)).toContain("Ho già registrato la fattura 123.");
      expect(messages.at(-1)).toMatchObject({
        role: "user",
        content: `${INTERVENING_HISTORY_RESUME_PROMPT}\n\nSelected choice choice-1: Sì`,
      });
    }
  });

  it("appends continuation guidance even when the last intervening message is a user or system message, not a bot reply", () => {
    const interveningHistory: AgentRunRequest["history"] = [
      {
        id: "run-b-reply",
        role: "assistant",
        content: "Fattura 123 registrata dal riepilogo.",
        runId: "run-b",
      },
      {
        id: "peer-note",
        role: "user",
        content: "Aggiornamento ricevuto da un altro bot",
        runId: "run-c",
      },
      {
        id: "sys-note",
        role: "system",
        content: "Routine completed.",
        runId: "run-b",
      },
    ];
    const replayed = toHistory(interveningHistory, "", undefined, new Set(), new Set());
    const messages: AgentMessage[] = [
      { role: "user", content: "Registra la fattura", timestamp: 1 },
      ...replayed,
    ];

    const result = preserveInterveningResumeTail(messages, {
      runId: "run-a",
      interveningHistory,
      replayedInterveningCount: replayed.length,
    });

    expect(result).toEqual({ keepTrailingReply: true, handledChoiceFollowUp: false });
    expect(JSON.stringify(messages)).toContain("Fattura 123 registrata dal riepilogo.");
    expect(JSON.stringify(messages)).toContain("Aggiornamento ricevuto da un altro bot");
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
      const interveningHistory: AgentRunRequest["history"] = [entry];
      const replayed = toHistory(interveningHistory, "", undefined, new Set(), new Set());
      const messages: AgentMessage[] = [...replayed];

      const result = preserveInterveningResumeTail(messages, {
        runId: "run-a",
        interveningHistory,
        replayedInterveningCount: replayed.length,
        resumeChoiceText: "Selected choice choice-1",
      });

      expect(result).toEqual({ keepTrailingReply: false, handledChoiceFollowUp: false });
    }
  });
});

describe("splitPredatingAndInterveningHistory", () => {
  it("keeps messages written after an empty-history checkpoint in intervening order instead of unshifting them before the question", () => {
    const checkpointMessages = [{ timestamp: Date.parse("2026-12-22T14:41:00.000Z") }];
    const addedHistory: AgentRunRequest["history"] = [
      {
        id: "older-msg",
        role: "user",
        content: "Messaggio precedente al giro",
        createdAt: "2026-12-22T14:30:00.000Z",
      },
      {
        id: "later-user",
        role: "user",
        content: "Nuovo aggiornamento durante l'attesa",
        createdAt: "2026-12-22T14:46:00.000Z",
        runId: "run-b",
      },
      {
        id: "later-reply",
        role: "assistant",
        content: "Fattura 123 già registrata nel frattempo.",
        createdAt: "2026-12-22T14:46:10.000Z",
        runId: "run-b",
      },
    ];

    const split = splitPredatingAndInterveningHistory(addedHistory, [], checkpointMessages);
    expect(split.predating.map((entry) => entry.id)).toEqual(["older-msg"]);
    expect(split.intervening.map((entry) => entry.id)).toEqual(["later-user", "later-reply"]);
  });
});
