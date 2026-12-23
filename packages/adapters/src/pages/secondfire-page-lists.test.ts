import { afterEach, describe, expect, it, vi } from "vitest";
import type { RunContext } from "../runs/assembly/run-context.js";
import { pageListProblem } from "../runs/tools/run-tools-page-lists.js";

afterEach(() => vi.unstubAllEnvs());

const deals = {
  id: "deals",
  name: "Deals",
  memberUserId: null,
  spaceId: "space-1",
  archivedAt: null,
  fields: [{ id: "title", name: "Name", type: "text", primary: true }],
};

/** A run for a person whose current role in the Space makes them an insider or a guest. */
const run = (insider: boolean) =>
  ({
    deps: {
      prisma: {
        collection: { findFirst: async () => deals },
        $queryRaw: async (sql: TemplateStringsArray) =>
          sql.join("?").includes("_pilot_insider(") ? [{ allowed: insider }] : [],
      },
    },
    bot: { id: "bot-1" },
    run: { spaceId: "space-1", userId: "user-1" },
    privateMemberUserId: null,
  }) as unknown as RunContext;

const withList = `/* page-sources {"deals":{"collection":"deals"}} */\nexport default () => null;`;
const withoutList = "export default () => null;";

describe("a guest's bot and page lists", () => {
  it("cannot connect a page to a list, while a member's bot still can", async () => {
    vi.stubEnv("SECONDFIRE_PILOT", "1");
    expect(await pageListProblem(run(false), withList)).toContain("Guests can't connect");
    expect(await pageListProblem(run(false), withoutList)).toBeUndefined();
    expect(await pageListProblem(run(true), withList)).toBeUndefined();
  });
});
