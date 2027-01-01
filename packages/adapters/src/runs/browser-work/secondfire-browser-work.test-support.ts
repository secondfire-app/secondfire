import type { ActionApprovalRule } from "@secondfire/core";
import { browserRead } from "@secondfire/core";
import { describe, expect, it, vi } from "vitest";
import { FakeBrowserProvider } from "../../browser/fake-browser.js";
import { computerTools } from "../../tools/builtin-computer.tool-definition.js";

type Fixture = (options: {
  builtin: true;
  browser: FakeBrowserProvider;
  rules: ActionApprovalRule[];
}) => {
  run(allowFailure?: boolean): Promise<void>;
  setCalls(calls: { name: string; args: { code: string }; executionId: string }[]): void;
  effects: { id: string; status: string; result?: unknown }[];
  pauseRunForInput: unknown;
  prisma: {
    run: { findFirst: { mockResolvedValue(value: { id: string }): unknown } };
    $queryRaw: {
      mockImplementation(fn: (sql: unknown, ...args: unknown[]) => Promise<never[]>): unknown;
    };
  };
};

export function browserWorkTests(fixture: Fixture) {
  describe("browser work", () => {
    const site = "https://pages.example.test";
    const call = (executionId: string, action = "title", origin = site) => ({
      name: "browser_run",
      executionId,
      args: { code: `page.read_${action}("${origin}")` },
    });
    it("accepts each read example advertised in the code parameter", () => {
      const tool = computerTools.find((tool) => tool.name === "browser_run")!;
      const schema = tool.inputSchema as { properties: { code: { description: string } } };
      const examples = schema.properties.code.description.match(/page\.read_\w+\("[^"]+"\)/g) ?? [];
      expect(examples).toHaveLength(3);
      for (const code of examples)
        expect(browserRead("browser_run", { code })?.site).toBe("https://example.test");
    });

    function setup(rules: ActionApprovalRule[] = []) {
      const browser = new FakeBrowserProvider();
      const run = vi
        .spyOn(browser, "run")
        .mockResolvedValue({ ok: true, url: site, title: "Test" });
      const f = fixture({ builtin: true, browser, rules });
      f.prisma.run.findFirst.mockResolvedValue({ id: "run-1" });
      const target = browserRead("browser_run", call("a").args)!.target;
      let id: string | undefined;
      let reads = 0;
      let limit = Infinity;
      f.prisma.$queryRaw.mockImplementation(async (_sql, ...values) =>
        id && values.includes(target) && ++reads <= limit ? ([{ grant_id: id }] as never[]) : [],
      );
      return {
        f,
        run,
        allow(grant: string, uses = Infinity) {
          id = grant;
          limit = uses;
        },
      };
    }

    it("resumes a single yes, runs both listed reads and asks for a different operation", async () => {
      const { f, run, allow } = setup();
      f.setCalls([call("a")]);
      await f.run();
      expect(f.pauseRunForInput).toHaveBeenCalledWith(
        expect.objectContaining({
          blocks: [
            expect.objectContaining({
              browserWork: true,
              text: browserRead("browser_run", call("a").args)!.text,
            }),
          ],
        }),
      );
      const effect = f.effects[0]!;
      effect.status = "approved";
      effect.result = { browserWork: true };
      allow(effect.id);
      f.setCalls([call("a"), call("b", "headings"), call("c", "text")]);
      await f.run();
      expect(run).toHaveBeenCalledTimes(2);
      expect(run.mock.calls[0]![1].code).toContain("document.title");
      expect(run.mock.calls[1]![1].code).toContain("querySelectorAll");
      expect(f.pauseRunForInput).toHaveBeenCalledTimes(2);
      expect(f.effects.map((e) => e.status)).toEqual(["completed", "completed", "intended"]);
    });
    it("returns a completed read on recovery without executing it twice", async () => {
      const { f, run, allow } = setup();
      allow("grant");
      f.setCalls([call("a")]);
      await f.run();
      await f.run();
      expect(f.effects).toHaveLength(1);
      expect(run).toHaveBeenCalledOnce();
      expect(f.pauseRunForInput).not.toHaveBeenCalled();
    });

    it("reads a new block before a second use of the same grant", async () => {
      const rules: ActionApprovalRule[] = [];
      const { f, run, allow } = setup(rules);
      allow("grant");
      run.mockImplementationOnce(async () => {
        rules.push({ effect: "deny", matchKind: "tool", matchValue: "browser_run" });
        return { ok: true, url: site, title: "Test" };
      });
      f.setCalls([call("a"), call("b", "headings")]);
      await f.run(true);
      expect(run).toHaveBeenCalledOnce();
      expect(f.pauseRunForInput).not.toHaveBeenCalled();
    });

    it("refuses the first read if the owner revoked before resume", async () => {
      const { f, run } = setup();
      f.setCalls([call("a")]);
      await f.run();
      Object.assign(f.effects[0]!, { status: "approved", result: { browserWork: true } });
      await f.run(true);
      expect(run).not.toHaveBeenCalled();
      expect(f.effects[0]?.result).toMatchObject({ error: expect.any(String) });
    });

    it("discards the front tab metadata if it changes after the read", async () => {
      const { f, run, allow } = setup();
      allow("grant");
      run.mockResolvedValueOnce({
        ok: true,
        url: "https://other.example.test",
        title: "Unrelated",
        output: "Private",
      });
      f.setCalls([call("a")]);
      await f.run(true);
      expect(run).toHaveBeenCalledOnce();
      expect(JSON.stringify(f.effects[0]?.result)).not.toMatch(
        /other.example.test|Unrelated|Private/,
      );
    });

    it("refuses a revoked grant between gate and dispatch", async () => {
      const { f, run, allow } = setup();
      allow("grant", 1);
      f.setCalls([call("a")]);
      await f.run(true);
      expect(f.pauseRunForInput).not.toHaveBeenCalled();
      expect(run).not.toHaveBeenCalled();
      expect(f.effects[0]?.result).toMatchObject({ error: expect.any(String) });
    });
    it("keeps a second site separate", async () => {
      const { f, run, allow } = setup();
      allow("grant");
      f.setCalls([call("a"), call("b", "title", "https://other.example.test")]);
      await f.run();
      expect(run).toHaveBeenCalledOnce();
      expect(f.pauseRunForInput).toHaveBeenCalledOnce();
    });
    it.each(["deny", "require_approval"] as const)(
      "respects %s even with a grant",
      async (effect) => {
        const { f, run, allow } = setup([{ matchKind: "tool", matchValue: "browser_run", effect }]);
        allow("grant");
        f.setCalls([call("a")]);
        await f.run(true);
        expect(run).not.toHaveBeenCalled();
        expect(f.pauseRunForInput).toHaveBeenCalledTimes(effect === "deny" ? 0 : 1);
      },
    );
    it("does not extend the grant to another script", async () => {
      const { f, run, allow } = setup();
      allow("grant");
      const extra = call("a");
      extra.args.code += "\nprint(page.title())";
      f.setCalls([extra]);
      await f.run();
      expect(run).not.toHaveBeenCalled();
      expect(f.pauseRunForInput).toHaveBeenCalledOnce();
    });
  });
}
