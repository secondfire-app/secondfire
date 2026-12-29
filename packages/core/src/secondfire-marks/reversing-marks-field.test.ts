import { describe, expect, it } from "vitest";
import { approvalMenuAnswers } from "../runs/action-approval.js";
import { emailApprovalContent } from "../runs/approval/settled-approval.js";
import {
  askHasReversingMarks,
  editMarkedField,
  hasReversingMarks,
  keepMarksSign,
  readableQuestionField,
  showReversingMarks,
  stripReversingMarks,
} from "./reversing-marks.js";

const RLO = "\u202E";
const LITERAL = "\\u{202e}";

describe("a field and the marks", () => {
  it("keeps the bytes of a field that holds a mark, whatever the control reports", () => {
    const stored = `a${RLO}${LITERAL}`;
    // Deleting one of two identical codes, pasting over one, an undo: none of them count.
    for (const incoming of [`a${LITERAL}`, "", showReversingMarks(stored), `x${RLO}`])
      expect(editMarkedField(stored, incoming)).toEqual({ value: stored, removed: false });
  });

  it("takes a plain field as it is, without pasted or dictated marks", () => {
    expect(editMarkedField("a", `a ${LITERAL}`)).toEqual({
      value: `a ${LITERAL}`,
      removed: false,
    });
    expect(editMarkedField("a", `a${RLO}b\u2066`)).toEqual({ value: "ab", removed: true });
    expect(editMarkedField("", "שלום\u200F")).toEqual({ value: "שלום\u200F", removed: false });
  });

  it("shows exactly what it sends, or is read-only, over many random operations", () => {
    let seed = 11;
    const random = (below: number) => {
      seed = (seed * 48_271) % 2_147_483_647;
      return seed % below;
    };
    const pieces = ["a", " ", "\\", "u{", "}", LITERAL, RLO, "\u2069", "\u200F", "é", "👩‍💻"];
    const draw = () => Array.from({ length: random(5) }, () => pieces[random(pieces.length)]!);
    for (let run = 0; run < 500; run++) {
      const original = draw().join("");
      let stored = original;
      const seen = [""];
      for (let step = 0; step < 30; step++) {
        const locked = hasReversingMarks(stored);
        const shown = locked ? showReversingMarks(stored) : stored;
        // What the field shows is what goes out, unless it is read-only.
        if (!locked) expect(shown).toBe(stored);
        else expect(stored).toBe(original);
        const operation = random(5);
        if (operation === 0) stored = locked ? stripReversingMarks(stored) : original;
        else {
          const at = random(shown.length + 1);
          const incoming =
            operation === 1
              ? seen[random(seen.length)]! // undo, redo or a late composition
              : shown.slice(0, at) + draw().join("") + shown.slice(at + random(4));
          seen.push(incoming);
          stored = editMarkedField(stored, incoming).value;
        }
      }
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

describe("shortened text", () => {
  it("keeps the sign of a mark that was cut off", () => {
    const full = `${"a".repeat(20)}${RLO}fdp`;
    expect(keepMarksSign(full, "aaaa…", 100)).toBe(`aaaa…${RLO}\u202C`);
    expect(keepMarksSign(full, full, 100)).toBe(full);
    expect(keepMarksSign("plain text", "plain…", 100)).toBe("plain…");
  });

  it("stays within the bound, the sign included, and splits no code or pair", () => {
    for (const full of [`${"a".repeat(10)}${RLO}`, `${"😀".repeat(6)}${RLO}`, `${LITERAL}${RLO}`])
      for (let max = 2; max <= full.length + 1; max++) {
        const cut = keepMarksSign(full, full, max);
        expect(cut.length).toBeLessThanOrEqual(max);
        expect(hasReversingMarks(cut)).toBe(true);
        expect(() => encodeURIComponent(cut)).not.toThrow();
        expect(cut.replace(LITERAL, "")).not.toContain("\\u{");
      }
  });

  it("never cuts a code in half", () => {
    const { body } = emailApprovalContent(`S\n\n${"a".repeat(598)}${LITERAL}Z`, false);
    expect(body).toBe(`${"a".repeat(598)}…`);
  });
});

it("shows the code beside a choice whose value alone holds a mark", () => {
  const field = readableQuestionField({
    label: "File",
    options: [
      { value: `a${RLO}`, label: "Report" },
      { value: "b", label: `Plan ${RLO}` },
    ],
  });
  expect(field.options.map((option) => option.label)).toEqual([
    `Report (a${LITERAL})`,
    `Plan ${LITERAL}`,
  ]);
  expect(field.options[0]!.value).toBe(`a${RLO}`);
});

it("keeps a standing answer about recipients out of the menu above them", () => {
  const actions = [{ id: "allow" }, { id: "always" }, { id: "deny" }];
  expect(approvalMenuAnswers({ emailEnvelope: {}, actions })).toEqual([]);
  expect(approvalMenuAnswers({ routineUpdate: {}, actions })).toEqual(["always"]);
});
