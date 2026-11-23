import { FLEET_TOOL_NAMES } from "@rakazo/contracts";
import { describe, expect, it, vi } from "vitest";
import { koalaCompanyDisabledTools, koalaCompanyToolRefusal } from "./koala-access-tools.js";
import { applyTool } from "./runs/tools/run-tools.js";

const run = { userId: "invented-person", spaceId: "invented-company" };
const db = (role: string | null) => ({ $queryRaw: vi.fn(async () => [{ role }]) });
describe("company roles at the executor boundary", () => {
  it.each(["member", "teamLeader", null])(
    "removes every fleet and agent-management tool for %s",
    async (role) => {
      const disabled = await koalaCompanyDisabledTools(db(role) as never, run);
      expect(disabled).toEqual(
        expect.arrayContaining([
          ...FLEET_TOOL_NAMES,
          "spawn_bot",
          "update_bot",
          "archive_bot",
          "connect_agent",
          "respond_agent_connection",
        ]),
      );
    },
  );
  it.each(["owner", "companyAdmin"])("keeps management tools for %s", async (role) => {
    expect(await koalaCompanyDisabledTools(db(role) as never, run)).toEqual([]);
  });
  it("checks the current role again before a forced tool call", async () => {
    const prisma = db("companyAdmin");
    expect(await koalaCompanyDisabledTools(prisma as never, run)).toEqual([]);
    prisma.$queryRaw.mockResolvedValue([{ role: "member" }]);
    const ctx = {
      deps: { prisma },
      run,
      runId: "invented-run",
      bot: { id: "invented-agent" },
      thread: { id: "invented-thread" },
      context: { signal: new AbortController().signal },
      tools: { disabled: new Set(), offered: [], connector: new Map() },
      state: {},
      source: { ownerComputerRoutine: false },
      secrets: [],
    };
    for (const name of [
      ...FLEET_TOOL_NAMES,
      "spawn_bot",
      "update_bot",
      "archive_bot",
      "connect_agent",
      "respond_agent_connection",
    ])
      expect(await applyTool(ctx as never, name, {}, "forced-call")).toMatchObject({
        error: expect.stringContaining("company administrators"),
      });
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(FLEET_TOOL_NAMES.length + 6);
  });
  it("does not confuse ordinary agent use with agent management", async () => {
    const prisma = db("member");
    expect(await koalaCompanyToolRefusal(prisma as never, run, "read_file")).toBeNull();
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });
});
