import type { MessageBlock } from "@secondfire/contracts";
import { describe, expect, it } from "vitest";
import {
  askHasReversingMarks,
  editedWithMarks,
  hasReversingMarks,
  readableAsk,
  reversingMarksWarning,
  showReversingMarks,
} from "./reversing-marks.js";

const RLO = "\u202E";

describe("reversing marks", () => {
  it("draws only embeddings, overrides and isolates", () => {
    for (const code of [0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069]) {
      expect(showReversingMarks(`a${String.fromCharCode(code)}b`)).toBe(
        `a\\u{${code.toString(16)}}b`,
      );
    }
    for (const ordinary of ["שלום\u200F!", "مرحبا\u061C 12", "abc\u200E.", "👩\u200D💻"]) {
      expect(showReversingMarks(ordinary)).toBe(ordinary);
      expect(hasReversingMarks(ordinary)).toBe(false);
    }
  });

  it("sees marks a server already drew on an approval, but not ones a person typed", () => {
    const card = { approvalEffectId: "e", detail: "file\\u{202e}fdp.exe" };
    expect(askHasReversingMarks(card)).toBe(true);
    expect(askHasReversingMarks({ ...card, detail: "file\\u{5c}u{202e}" })).toBe(false);
    expect(hasReversingMarks(card.detail)).toBe(false);
  });

  it("keeps the bytes of an edited field", () => {
    const stored = `Fattura ${RLO}fdp.exe`;
    expect(editedWithMarks(stored, showReversingMarks(stored))).toBe(stored);
    expect(editedWithMarks(stored, `${showReversingMarks(stored)}!`)).toBe(`${stored}!`);
    expect(editedWithMarks("plain", "typed \\u{202e}")).toBe("typed \\u{202e}");
  });

  it("copies a card for display and leaves what is sent back alone", () => {
    const block: MessageBlock = {
      kind: "ask",
      text: `Send email to a${RLO}@example.com?`,
      detail: `Subject${RLO}`,
      emailEnvelope: { to: [`a${RLO}@example.com`], cc: [] },
      emailRecipients: [`a${RLO}@example.com`],
      approvalEffectId: "effect-1",
      instructionUpdate: { botId: "bot-1", before: RLO, after: RLO, reason: "r" },
    };
    const before = structuredClone(block);
    const shown = readableAsk(block) as Extract<MessageBlock, { kind: "ask" }>;

    expect(block).toEqual(before);
    expect(shown.detail).toBe("Subject\\u{202e}");
    expect(shown.emailEnvelope?.to).toEqual(shown.emailRecipients);
    expect(shown.instructionUpdate).toBe(block.instructionUpdate);
    expect(askHasReversingMarks(block)).toBe(true);
    const clean: MessageBlock = { kind: "ask", text: "שלום\u200F" };
    expect(readableAsk(clean)).toBe(clean);
    expect(askHasReversingMarks(clean)).toBe(false);
  });

  it("warns in Italian or English", () => {
    expect(reversingMarksWarning("it")).toMatch(/^Attenzione/);
    expect(reversingMarksWarning("fr")).toMatch(/^Warning/);
  });
});
