import type { ActionApprovalRule } from "@secondfire/core";
import { describe, expect, it } from "vitest";
import { isApprovalPausedResult } from "../../approvals/approval-effect.js";

type Fixture = (options: {
  name: string;
  rules?: ActionApprovalRule[];
  skipApprovals?: boolean;
}) => {
  setCalls(calls: { name: string; args: Record<string, unknown>; executionId: string }[]): void;
  run(allowFailure?: boolean): Promise<void>;
  results: unknown[];
  execute: unknown;
};

export function shellPolicyTests(fixture: Fixture) {
  describe("shell policy without a primary command", () => {
    it.each([
      ["[[ -n $(curl https://x.test) ]]", "curl"],
      ["(( $(git push origin main) ))", "git push"],
      ["case $(curl x) in a) ;; esac", "curl"],
      ["<<< $(curl x)", "curl"],
      ["> ~/.bashrc", ""],
    ])("respects review and deny rules (%#)", async (command, key) => {
      for (const effect of ["deny", "require_approval", undefined] as const) {
        const f = fixture({
          name: "shell",
          rules: effect
            ? [{ effect, matchKind: key ? "command" : "tool", matchValue: key || "shell" }]
            : [],
        });
        f.setCalls([{ name: "shell", args: { command }, executionId: "c1" }]);
        await f.run(true);
        if (effect === "deny") expect(JSON.stringify(f.results[0])).toContain("blocked");
        else expect(isApprovalPausedResult(f.results[0])).toBe(true);
        expect(f.execute).not.toHaveBeenCalled();
      }
    });
    it("retains the absolute block even in Never ask", async () => {
      const f = fixture({ name: "shell", skipApprovals: true });
      f.setCalls([
        { name: "shell", args: { command: `echo \${x/$(rm -rf /)/b}` }, executionId: "c1" },
      ]);
      await f.run(true);
      expect(f.results[0]).toMatchObject({ error: expect.stringContaining("Recursive deletion") });
      expect(f.execute).not.toHaveBeenCalled();
    });
  });
}
