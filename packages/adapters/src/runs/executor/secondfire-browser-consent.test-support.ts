import type { ActionApprovalRule } from "@secondfire/core";
import { describe, expect, it, vi } from "vitest";
import { browserConsentTitle } from "../../approvals/secondfire-browser-consent.js";
import { FakeBrowserProvider } from "../../browser/fake-browser.js";

type ApprovalFixture = (options: {
  builtin: true;
  browser: FakeBrowserProvider;
  rules: ActionApprovalRule[];
}) => {
  run(): Promise<void>;
  setCalls(calls: { name: string; args: { code: string }; executionId: string }[]): void;
  effects: { status: string }[];
  pauseRunForInput: unknown;
};

export function browserConsentCases(fixture: ApprovalFixture) {
  describe("browser consent", () => {
    const call = (executionId: string, code = "import statistics") => ({
      name: "browser_run",
      args: { code },
      executionId,
    });
    function setup(tool?: string) {
      const rules = tool
        ? [{ effect: "always_allow" as const, matchKind: "tool" as const, matchValue: tool }]
        : [];
      const browser = new FakeBrowserProvider();
      const run = vi.spyOn(browser, "run").mockResolvedValue({
        ok: true,
        url: "https://example.test",
        title: "Test",
      });
      const f = fixture({ builtin: true, browser, rules });
      return { f, run, rules };
    }

    it("keeps standing approval available when a rule asks about a page read", async () => {
      const f = fixture({
        builtin: true,
        browser: new FakeBrowserProvider(),
        rules: [{ effect: "require_approval", matchKind: "tool", matchValue: "browser_run" }],
      });
      f.setCalls([call("a", "print(page.title())")]);
      await f.run();
      expect(f.pauseRunForInput).toHaveBeenCalledWith(
        expect.objectContaining({
          blocks: [
            expect.objectContaining({
              text: expect.not.stringContaining(browserConsentTitle),
              actions: expect.arrayContaining([expect.objectContaining({ id: "always" })]),
            }),
          ],
        }),
      );
    });

    it("reads a saved tool grant for both calls", async () => {
      const { f, run } = setup("browser_run");
      f.setCalls([call("a"), call("b", "import decimal")]);
      await f.run();
      expect(run).toHaveBeenCalledTimes(2);
      expect(f.pauseRunForInput).not.toHaveBeenCalled();
    });

    it("reads a revocation before the second call", async () => {
      const { f, run, rules } = setup("browser_run");
      run.mockImplementationOnce(async () => {
        rules.length = 0;
        return { ok: true, url: "https://example.test", title: "Test" };
      });
      f.setCalls([call("a"), call("b", "import decimal")]);
      await f.run();
      expect(run).toHaveBeenCalledOnce();
      expect(f.pauseRunForInput).toHaveBeenCalledOnce();
    });

    it("does not apply a different tool's grant", async () => {
      const { f, run } = setup("browser_snapshot");
      f.setCalls([call("a")]);
      await f.run();
      expect(run).not.toHaveBeenCalled();
      expect(f.pauseRunForInput).toHaveBeenCalledWith(
        expect.objectContaining({
          blocks: [
            expect.objectContaining({
              text: browserConsentTitle,
              detail: expect.stringContaining("import statistics"),
              actions: [
                expect.objectContaining({ id: "allow" }),
                expect.objectContaining({ id: "deny" }),
              ],
            }),
          ],
        }),
      );
    });

    it.each(["import decimal", "import statistics"])(
      "replays once and asks for another execution of %s",
      async (code) => {
        const { f, run } = setup();
        f.setCalls([call("a")]);
        await f.run();
        f.effects[0]!.status = "approved";
        f.setCalls([call("a"), call("b", code)]);
        await f.run();
        expect(run).toHaveBeenCalledOnce();
        expect(f.pauseRunForInput).toHaveBeenCalledTimes(2);
        expect(f.effects).toHaveLength(2);
      },
    );
  });
}
