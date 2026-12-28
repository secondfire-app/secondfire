import { ALLOW_ANY_SITE_ANSWER } from "@secondfire/contracts";
import { describe, expect, it, vi } from "vitest";
import { OrganizationApprovalError } from "../bots/approval-settings.js";
import {
  actionKindForEffect,
  hasFreefallAllowRule,
  listFreefallAllowRules,
  removeFreefallAllowRule,
  saveFreefallAllowRule,
  validEngineAnswer,
} from "./secondfire-freefall-rules.js";

it("rejects late, delegated or standing answers to a mandatory engine confirmation", () => {
  const site = "https://records.example.test";
  const request = {
    freefallSite: site,
    freefallEngine: { site, expiresAt: 60_000, verdict: "confirm" },
  };
  expect(validEngineAnswer(request, "allow", true, 59_999)).toBe(true);
  expect(validEngineAnswer(request, "allow", false, 1)).toBe(false);
  expect(validEngineAnswer(request, "allow", true, 60_000)).toBe(false);
  expect(validEngineAnswer(request, "always", true, 1)).toBe(false);
  expect(validEngineAnswer(request, "ten_minutes", true, 1)).toBe(false);
  expect(validEngineAnswer(request, "deny", true, 60_001)).toBe(true);
  request.freefallEngine.verdict = "allow";
  expect(validEngineAnswer(request, ALLOW_ANY_SITE_ANSWER, true, 1)).toBe(false);
});

it("refuses reusable answers for a delicate button, even on an old card", () => {
  const site = "https://records.example.test";
  const valid = (label: unknown, answer: string) => {
    const plan = { site, label, record: "D14", expiresAt: 60_000, verdict: "allow" };
    return validEngineAnswer({ freefallSite: site, freefallEngine: plan }, answer, true, 1);
  };
  for (const label of ["Invia", "Firma D14", "Salva", "Apri scheda D15", "", undefined]) {
    expect(valid(label, "always")).toBe(false);
    expect(valid(label, "ten_minutes")).toBe(false);
    expect(valid(label, "allow")).toBe(true);
  }
  expect(valid("Apri scheda D14", "always")).toBe(true);
  expect(valid("Apri scheda D14", "ten_minutes")).toBe(true);
});

function createFakeDb(allowPermanentApprovals = true) {
  const rows = new Map<
    string,
    {
      space_id: string;
      user_id: string;
      bot_id: string;
      bot_name: string;
      action_kind: string;
      created_at: Date;
    }
  >();
  const botNames = new Map([
    ["bot-1", "Ada"],
    ["bot-2", "Bruno"],
  ]);
  const keyOf = (spaceId: string, userId: string, botId: string, actionKind: string) =>
    `${spaceId}:${userId}:${botId}:${actionKind}`;

  const db = {
    space: {
      findUniqueOrThrow: vi.fn(async () => ({
        organization: {
          allowPermanentApprovals,
          allowNeverAsk: true,
          allowGuests: true,
          allowPersonalMcp: true,
          allowCustomApis: true,
          allowPersonalPlugins: true,
          allowPersonalModels: true,
        },
      })),
    },
    $executeRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join("?");
      if (sql.includes("INSERT INTO secondfire_freefall_allow_rules")) {
        const [spaceId, userId, botId, actionKind] = values.map(String);
        const key = keyOf(spaceId!, userId!, botId!, actionKind!);
        if (!rows.has(key)) {
          rows.set(key, {
            space_id: spaceId!,
            user_id: userId!,
            bot_id: botId!,
            bot_name: botNames.get(botId!) ?? "Bot",
            action_kind: actionKind!,
            created_at: new Date("2026-12-19T20:00:00Z"),
          });
        }
        return 1;
      }
      if (sql.includes("DELETE FROM secondfire_freefall_allow_rules")) {
        const [spaceId, userId, botId, actionKind] = values.map(String);
        const key = keyOf(spaceId!, userId!, botId!, actionKind!);
        return rows.delete(key) ? 1 : 0;
      }
      return 0;
    }),
    $queryRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join("?");
      if (sql.includes("SELECT 1 AS found")) {
        const [spaceId, userId, botId, actionKind] = values.map(String);
        return rows.has(keyOf(spaceId!, userId!, botId!, actionKind!)) ? [{ found: 1 }] : [];
      }
      if (sql.includes("FROM secondfire_freefall_allow_rules r")) {
        const [spaceId, userId, botId] = values.map(String);
        return [...rows.values()].filter(
          (row) =>
            row.space_id === spaceId && row.user_id === userId && (!botId || row.bot_id === botId),
        );
      }
      return [];
    }),
  };
  return { db, rows };
}

describe("secondfire-freefall-rules", () => {
  it("saves, checks, lists, and revokes rules scoped to space, user, bot, and action kind", async () => {
    const { db } = createFakeDb(true);
    await saveFreefallAllowRule(db as never, {
      spaceId: "space-1",
      userId: "user-1",
      botId: "bot-1",
      actionKind: "open_path",
    });

    expect(
      await hasFreefallAllowRule(db as never, {
        spaceId: "space-1",
        userId: "user-1",
        botId: "bot-1",
        actionKind: "open_path",
      }),
    ).toBe(true);
    expect(
      await hasFreefallAllowRule(db as never, {
        spaceId: "space-1",
        userId: "user-1",
        botId: "bot-2",
        actionKind: "open_path",
      }),
    ).toBe(false);
    expect(
      await hasFreefallAllowRule(db as never, {
        spaceId: "space-1",
        userId: "user-2",
        botId: "bot-1",
        actionKind: "open_path",
      }),
    ).toBe(false);

    const listed = await listFreefallAllowRules(db as never, {
      spaceId: "space-1",
      userId: "user-1",
    });
    expect(listed).toEqual([
      {
        botId: "bot-1",
        botName: "Ada",
        actionKind: "open_path",
        createdAt: "2026-12-19T20:00:00.000Z",
      },
    ]);

    await removeFreefallAllowRule(db as never, {
      spaceId: "space-1",
      userId: "user-1",
      botId: "bot-1",
      actionKind: "open_path",
    });
    expect(
      await hasFreefallAllowRule(db as never, {
        spaceId: "space-1",
        userId: "user-1",
        botId: "bot-1",
        actionKind: "open_path",
      }),
    ).toBe(false);
  });

  it("refuses saving and hides rules when organization disables allowPermanentApprovals", async () => {
    const { db } = createFakeDb(false);
    await expect(
      saveFreefallAllowRule(db as never, {
        spaceId: "space-1",
        userId: "user-1",
        botId: "bot-1",
        actionKind: "shell",
      }),
    ).rejects.toBeInstanceOf(OrganizationApprovalError);
    expect(
      await hasFreefallAllowRule(db as never, {
        spaceId: "space-1",
        userId: "user-1",
        botId: "bot-1",
        actionKind: "shell",
      }),
    ).toBe(false);
    expect(
      await listFreefallAllowRules(db as never, { spaceId: "space-1", userId: "user-1" }),
    ).toEqual([]);
  });

  const run = {
    trigger: "follow_up",
    sourceMessage: { role: "user" },
    thread: { groupId: null },
  };
  it("rechecks the run and thread when answering a pending card from an older server", () => {
    const shell = { kind: "shell", request: { command: "ls" } };
    expect(actionKindForEffect(run, shell)).toBe("shell");
    expect(actionKindForEffect({ ...run, sourceMessage: { role: "bot" } }, shell)).toBeNull();
    expect(actionKindForEffect({ ...run, thread: { groupId: "group" } }, shell)).toBeNull();
    expect(
      actionKindForEffect(
        { ...run, thread: { groupId: null, externalConversationId: "linked" } },
        shell,
      ),
    ).toBeNull();
    expect(actionKindForEffect({ ...run, trigger: "routine" }, shell)).toBeNull();
    expect(actionKindForEffect({ ...run, trigger: "call_end" }, shell)).toBeNull();
  });

  it("only persists browser permission when the card matches the recorded origin", () => {
    const click = {
      kind: "browser_act",
      request: { actions: [{ kind: "click", ref: "e1" }], freefallSite: "https://example.test" },
    };
    expect(actionKindForEffect(run, click)).toBeNull();
    expect(actionKindForEffect(run, click, "https://other.test")).toBeNull();
    expect(actionKindForEffect(run, click, "https://example.test")).toBe("browser_act");
    const open = { kind: "browser_navigate", request: { url: "https://EXAMPLE.test:443/account" } };
    expect(actionKindForEffect(run, open, "https://example.test")).toBe("browser_navigate");
    expect(actionKindForEffect(run, open, "https://example.test:444")).toBeNull();
  });

  it("excludes recurring command schedules from standing Freefall action kinds", () => {
    expect(
      actionKindForEffect(run, {
        kind: "schedule_create",
        request: { watch: { kind: "command", command: "df -h", everyMinutes: 10 } },
      }),
    ).toBeNull();
  });
});
