import type { ActionApprovalRule } from "@secondfire/core";
import { describe, expect, it, vi } from "vitest";

type MacMessageFixture = (options: {
  name: string;
  builtin: boolean;
  sourceRole: "user";
  macSource: boolean;
  skipApprovals?: boolean;
  autoReview?: boolean;
  rules?: ActionApprovalRule[];
}) => {
  setCalls(calls: { args: Record<string, unknown>; executionId: string }[]): void;
  run(allowFailure?: boolean): Promise<void>;
  effects: { status: string }[];
  pauseRunForInput: { mock: { calls: unknown[] } };
};

const name = "send_mac_message";
const saved: ActionApprovalRule[] = [
  { effect: "always_allow", matchKind: "tool", matchValue: name },
];
const text = `${"a".repeat(3_990)} last word`;

export function macMessageTests(fixture: MacMessageFixture) {
  describe("text sent as the owner from their Mac", () => {
    it.each([
      ["Ask", {}],
      ["Auto", { autoReview: true }],
      ["Never ask", { skipApprovals: true }],
    ])("shows the exact text every time in %s, whatever rule is saved", async (_mode, options) => {
      vi.stubEnv("SECONDFIRE_COMPUTER_LAB", "");
      try {
        for (const rules of [undefined, saved]) {
          const f = fixture({
            name,
            builtin: true,
            sourceRole: "user",
            macSource: true,
            rules,
            ...options,
          });
          f.setCalls([{ args: { chat: "x".repeat(512), text }, executionId: "call-1" }]);
          await f.run(true);
          const [paused] = f.pauseRunForInput.mock.calls as unknown as [
            { blocks: { actions: { id: string }[]; detail: string }[] },
          ][];
          const card = paused![0].blocks[0]!;
          expect(card.actions.map((action) => action.id)).toEqual(["allow", "deny"]);
          expect(card.detail).toContain(text);
          expect(f.effects[0]?.status).toBe("intended");
        }
      } finally {
        vi.unstubAllEnvs();
      }
    });
  });
}
