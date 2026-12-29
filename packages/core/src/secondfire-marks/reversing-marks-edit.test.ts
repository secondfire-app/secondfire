import { describe, expect, it } from "vitest";
import { emailApprovalContent } from "../runs/approval/settled-approval.js";
import {
  askHasReversingMarks,
  editedWithMarks,
  hasReversingMarks,
  showReversingMarks,
} from "./reversing-marks.js";

const RLO = "\u202E";
const LITERAL = "\\u{202e}";

/** What a text field reports: the selection before the edit and the caret after it. */
function type(stored: string, start: number, end: number, inserted: string) {
  const shown = showReversingMarks(stored);
  const next = shown.slice(0, start) + inserted + shown.slice(end);
  return editedWithMarks(stored, next, { start, end }, start + inserted.length);
}

describe("editing a field that shows marks", () => {
  it("leaves a typed code as text next to a real mark", () => {
    const stored = `a${RLO}b ${LITERAL}`;
    const length = showReversingMarks(stored).length;
    expect(type(stored, length, length, "!")).toBe(`${stored}!`);
    // Without any selection from the field.
    expect(editedWithMarks(stored, `${showReversingMarks(stored)}!`)).toBe(`${stored}!`);
  });

  it("keeps what is pasted as it was pasted", () => {
    expect(type(`${RLO}x`, 9, 9, LITERAL)).toBe(`${RLO}x${LITERAL}`);
    expect(type(`${RLO}x`, 9, 9, RLO)).toBe(`${RLO}x${RLO}`);
    expect(type(`${RLO}x`, 0, 8, LITERAL)).toBe(`${LITERAL}x`);
  });

  it("removes a whole mark when any of its code is deleted", () => {
    const shown = showReversingMarks(`a${RLO}b`);
    // Backspace over the closing brace, caret left where it was.
    expect(editedWithMarks(`a${RLO}b`, `${shown.slice(0, 8)}b`, { start: 9, end: 9 }, 8)).toBe(
      "ab",
    );
  });

  it("tells which of two identical codes was deleted", () => {
    const stored = `${RLO}${LITERAL}`;
    expect(type(stored, 0, 8, "")).toBe(LITERAL);
    expect(type(stored, 8, 16, "")).toBe(RLO);
  });

  it("never turns an untouched mark into text when the field reports its cursor late", () => {
    const stored = `a${RLO}b ${LITERAL}`;
    const shown = showReversingMarks(stored);
    const late = { start: 3, end: 3 };
    expect(editedWithMarks(stored, `!!${shown}`, late)).toBe(`!!${stored}`);
  });

  it("changes only the edited span over many random edits", () => {
    let seed = 7;
    const random = (below: number) => {
      seed = (seed * 48_271) % 2_147_483_647;
      return seed % below;
    };
    const pieces = ["a", " ", "\\", "u", "{", "}", "2", LITERAL, RLO, "\u2066", "\u200F"];
    const draw = (most: number) =>
      Array.from({ length: random(most + 1) }, () => pieces[random(pieces.length)]!).join("");
    for (let run = 0; run < 3_000; run++) {
      const stored = draw(12);
      // Edges between stored characters, in the positions of the field.
      const edges = [0];
      for (const character of stored)
        edges.push(edges.at(-1)! + showReversingMarks(character).length);
      const [from, to] = [random(edges.length), random(edges.length)].sort((a, b) => a - b) as [
        number,
        number,
      ];
      const inserted = draw(4);
      const expected = stored.slice(0, from) + inserted + stored.slice(to);
      const actual = type(stored, edges[from]!, edges[to]!, inserted);
      expect(actual, JSON.stringify({ stored, from, to, inserted })).toBe(expected);
    }
  });
});

describe("when to warn", () => {
  it("does not warn for a code somebody wrote", () => {
    expect(hasReversingMarks(LITERAL)).toBe(false);
    expect(askHasReversingMarks({ kind: "ask", text: LITERAL })).toBe(false);
    // The server draws real marks on approval cards, and typed codes with their backslash marked.
    expect(askHasReversingMarks({ approvalEffectId: "e", text: LITERAL })).toBe(true);
    expect(askHasReversingMarks({ approvalEffectId: "e", text: `\\u{5c}u{202e}` })).toBe(false);
  });
});

describe("previews", () => {
  it("never cut a code in half", () => {
    const { body } = emailApprovalContent(`S\n\n${"a".repeat(598)}${LITERAL}Z`, false);
    expect(body).toBe(`${"a".repeat(598)}…`);
  });
});
