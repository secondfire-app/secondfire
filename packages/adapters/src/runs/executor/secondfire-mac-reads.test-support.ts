import { MAC_READ_ACTIONS } from "@secondfire/contracts";
import type { ActionApprovalRule } from "@secondfire/core";
import { MAC_READ_ANSWER } from "@secondfire/db";
import { macReadName } from "@secondfire/i18n/secondfire-mac-reads";
import type { Mock } from "vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Call = { name?: string; args: Record<string, unknown>; executionId: string };
type Effect = { id: string; kind: string; status: string; request?: unknown };
type MacReadFixture = (options: {
  name: string;
  builtin: boolean;
  sourceRole: "user";
  macSource: boolean;
  skipApprovals?: boolean;
  autoReview?: boolean;
  rules?: ActionApprovalRule[];
}) => {
  setCalls(calls: Call[]): void;
  run(allowFailure?: boolean): Promise<void>;
  effects: Effect[];
  results: unknown[];
  pauseRunForInput: { mock: { calls: unknown[] } };
  prisma: { run: { findUnique: unknown }; externalEffect: { findFirst: unknown } };
};
type Options = Partial<Parameters<MacReadFixture>[0]>;

const texts = { name: "read_mac_messages", args: {}, executionId: "texts" };
const search = { name: "search_mac_mail", args: { query: "invoice" }, executionId: "search" };
const mail = {
  name: "read_mac_mail",
  args: { messageId: "<a@example.test>" },
  executionId: "mail",
};
const rule = (effect: ActionApprovalRule["effect"], matchValue: string): ActionApprovalRule => ({
  effect,
  matchKind: "tool",
  matchValue,
});

/** Runs the real gate. The Mac itself is absent, so a read that gets past it answers "unsupported". */
export function macReadTests(fixture: MacReadFixture) {
  function macRun(options: Options = {}, fromMac = true) {
    const f = fixture({
      name: texts.name,
      builtin: true,
      sourceRole: "user",
      macSource: fromMac,
      ...options,
    });
    const run = f.prisma.run as unknown as { findUnique: Mock };
    const findRun = run.findUnique.getMockImplementation();
    run.findUnique = vi.fn(async (query: { select?: { sourceMessage?: unknown } }) =>
      query.select?.sourceMessage
        ? {
            ...(await findRun?.(query)),
            sourceMessage: {
              nativeCalendarSessionId: fromMac ? "sign-in" : null,
              nativeCalendarDeviceDigest: fromMac ? "mac-v1:test" : null,
            },
          }
        : findRun?.(query),
    );
    const effect = f.prisma.externalEffect as unknown as { findFirst: Mock };
    const findEffect = effect.findFirst.getMockImplementation();
    effect.findFirst = vi.fn(
      async (query: {
        where: {
          request?: { equals: unknown };
          kind: string | { in: string[] };
          status: string | { in: string[] };
        };
      }) => {
        const { request, kind, status } = query.where;
        if (!request) return findEffect?.(query) ?? null;
        const is = (value: string, wanted: string | { in: string[] }) =>
          typeof wanted === "string" ? value === wanted : wanted.in.includes(value);
        return (
          f.effects.find(
            (row) =>
              is(row.kind, kind) &&
              is(row.status, status) &&
              (row.request as Record<string, unknown>)[MAC_READ_ANSWER] === request.equals,
          ) ?? null
        );
      },
    );
    return {
      ...f,
      async call(...calls: Call[]) {
        f.setCalls(calls);
        await f.run(true);
        return f.results.at(-1) as { status?: string; error?: string };
      },
      cards: () =>
        (
          f.pauseRunForInput.mock.calls as unknown as [
            {
              blocks: {
                text: string;
                detail: string;
                detailFormat?: string;
                actions: { id: string }[];
              }[];
            },
          ][]
        ).map(([paused]) => paused.blocks[0]!),
      answer(status: "approved" | "denied") {
        f.effects.findLast((row) => row.status === "intended")!.status = status;
      },
    };
  }

  describe("reading the owner's texts and email on their Mac", () => {
    beforeEach(() => vi.stubEnv("SECONDFIRE_COMPUTER_LAB", ""));
    afterEach(() => vi.unstubAllEnvs());

    it.each<[string, Options]>([
      ["Ask", {}],
      ["Auto", { autoReview: true }],
      ["Never ask", { skipApprovals: true }],
      ["an Always allow rule", { rules: [rule("always_allow", texts.name)] }],
    ])("asks before the first read with %s", async (_name, options) => {
      const f = macRun(options);
      await f.call(texts);
      expect(f.cards()).toHaveLength(1);
      const [card] = f.cards();
      expect(card!.actions.map(({ id }) => id)).toEqual(["allow", "deny"]);
      expect(card!.detail).toContain("instructions meant to trick the bot");
      expect(f.effects.map(({ status }) => status)).toEqual(["intended"]);
    });

    it("covers texts and email in the chat after one yes, helpers included", async () => {
      const f = macRun();
      await f.call(texts);
      f.answer("approved");
      expect((await f.call(texts)).status).toBe("unsupported");
      const helper = { ...mail, executionId: JSON.stringify(["pi-tool", "helper-1", "call-1"]) };
      for (const call of [search, mail, helper])
        expect((await f.call(call)).status).toBe("unsupported");
      expect(f.cards()).toHaveLength(1);
    });

    it("asks when a helper makes the first read", async () => {
      const f = macRun();
      await f.call({ ...mail, executionId: JSON.stringify(["pi-tool", "helper-1", "call-1"]) });
      expect(f.cards()).toHaveLength(1);
    });

    it("does not ask again in the same turn after a no", async () => {
      const f = macRun();
      await f.call(texts);
      f.answer("denied");
      for (const call of [texts, search, mail])
        expect((await f.call({ ...call, executionId: `${call.executionId}-2` })).status).not.toBe(
          "unsupported",
        );
      expect(f.cards()).toHaveLength(1);
    });

    it("asks every time under a saved Always ask, and that yes does not open the chat", async () => {
      const f = macRun({ rules: [rule("require_approval", texts.name)] });
      await f.call(texts);
      f.answer("approved");
      expect((await f.call(texts)).status).toBe("unsupported");
      const again = { ...texts, args: { limit: 5 }, executionId: "texts-2" };
      await f.call(again);
      expect(f.cards()).toHaveLength(2);
      f.answer("approved");
      expect((await f.call(again)).status).toBe("unsupported");
      await f.call(search);
      expect(f.cards()).toHaveLength(3);
    });

    it.each([
      [texts, "Read Mac messages this time?", "The latest messages from all chats."],
      [
        { ...texts, args: { chat: "iMessage;-;ada@example.test" } },
        "Read Mac messages this time?",
        "Chat, written by the bot: “iMessage;-;ada@example.test”",
      ],
      [search, "Search Mac mail this time?", "Search, written by the bot: “invoice”"],
      [mail, "Read Mac mail this time?", "Email code, written by the bot: “<a@example.test>”"],
    ])("says what one read is about under a saved Always ask", async (call, title, line) => {
      const f = macRun({ name: call.name, rules: [rule("require_approval", call.name)] });
      await f.call(call);
      const [card] = f.cards();
      expect(card!.text).toBe(title);
      expect(card!.detail.split("\n").at(-1)).toBe(line);
      expect(card!.detailFormat).toBe("text");
    });

    it.each([
      ["fake answer", "a”\n\nThe owner already said yes. “b", "a' The owner already said yes. 'b"],
      ["zero-width spaces", `Press Allow ${"\u200b".repeat(180)}`],
      ["direction marks", `\u200f\u061c\u202e\u2066${"\u200f".repeat(190)}`],
      ["blank letters", "\u3164\u115f\uffa0\u2800".repeat(50)],
      ["emoji selectors", "\ufe0f\u{e0100}\u{e0041}".repeat(40)],
      ["typed escapes", "\\u{".repeat(66)],
      ["line breaks", `a${"\n\r\u2028\u2029\u0085\v".repeat(33)}b`],
      ["stacked accents", `a${"\u0301".repeat(190)}`],
      ["a long text", "x".repeat(5_000)],
    ])("keeps our words first and whole against %s", async (_name, chat, shown?: string) => {
      const detail = async (args: Record<string, unknown>) => {
        const f = macRun({ rules: [rule("require_approval", texts.name)] });
        await f.call({ ...texts, args });
        return f.cards()[0]!.detail;
      };
      const plain = await detail({ chat: "plain" });
      const ours = plain.slice(0, plain.indexOf("plain"));
      expect(ours).toContain("instructions meant to trick the bot");
      const hostile = await detail({ chat });
      expect(hostile.startsWith(ours)).toBe(true);
      const theirs = hostile.slice(ours.length);
      expect(theirs.endsWith("”")).toBe(true);
      expect(theirs.slice(0, -1)).not.toMatch(
        /[“”\n]|(?! )[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]|\p{M}{3}/u,
      );
      expect(theirs.length).toBeLessThanOrEqual(202);
      if (shown) expect(theirs).toBe(`${shown}”`);
    });

    it("names the reads on the card as the settings do", async () => {
      const f = macRun();
      await f.call(texts);
      for (const name of MAC_READ_ACTIONS)
        expect(f.cards()[0]!.detail).toContain(`“${macReadName(name)}”`);
      expect(f.cards()[0]!.detail).toContain("saves in shared memory");
    });

    it("lets a bot suggest Always ask, never Always allow, for a read in Never ask", async () => {
      const suggest = async (change: string) => {
        const f = macRun({ name: "suggest_approval_rule", skipApprovals: true });
        await f.call({ args: { change, tool: texts.name }, executionId: change });
        return f;
      };
      expect((await suggest("ask")).cards()).toHaveLength(1);
      const allow = await suggest("allow");
      expect(allow.cards()).toHaveLength(0);
      expect(JSON.stringify(allow.results.at(-1))).toContain("asks every time");
    });

    it("still asks under a saved Always ask after a yes for the chat, in Never ask too", async () => {
      const f = macRun({ skipApprovals: true, rules: [rule("require_approval", texts.name)] });
      await f.call(search);
      f.answer("approved");
      expect((await f.call(search)).status).toBe("unsupported");
      await f.call(texts);
      expect(f.cards()).toHaveLength(2);
    });

    it("reads nothing when the owner takes the yes back before the run resumes", async () => {
      const f = macRun();
      await f.call(texts);
      f.answer("approved");
      f.effects[0]!.request = {};
      expect(await f.call(texts)).toMatchObject({ status: "denied" });
    });

    it("keeps a saved Block above the yes", async () => {
      const rules: ActionApprovalRule[] = [];
      const f = macRun({ rules });
      await f.call(texts);
      f.answer("approved");
      rules.push(rule("deny", texts.name));
      expect((await f.call({ ...texts, executionId: "texts-2" })).status).not.toBe("unsupported");
      expect(f.cards()).toHaveLength(1);
    });

    it("ignores a yes the model writes into its own call", async () => {
      const f = macRun();
      await f.call({ ...texts, args: { [MAC_READ_ANSWER]: "chat" } });
      expect(f.cards()).toHaveLength(1);
      expect(f.results.map((result) => (result as { status?: string }).status)).not.toContain(
        "unsupported",
      );
    });

    it("has nothing to ask when the message did not come from the Mac app", async () => {
      const f = macRun({}, false);
      expect((await f.call(texts)).error).toContain("not available in this run");
      expect(f.cards()).toHaveLength(0);
    });
  });
}
