import { describe, expect, it } from "vitest";
import { traceChatSendDb } from "./chat-send-db-trace.test-support.js";

const databaseUrl = process.env.DATABASE_URL;
const describePostgres =
  process.env.VERIFY_DATABASE === "1" && databaseUrl ? describe : describe.skip;

// SECONDFIRE: tests
/** Our own reads: the message queue once, and Pilot's consent before each model is used. */
const OWN_COMMANDS = 4;
const ownCommands = ({ commands }: Awaited<ReturnType<typeof traceChatSendDb>>) =>
  commands.filter(({ sql }) => /\bsecondfire_/.test(sql)).length;
const ownDuplicates = ({ duplicates }: Awaited<ReturnType<typeof traceChatSendDb>>) =>
  duplicates
    .filter(({ sql }) => /\bsecondfire_/.test(sql))
    .reduce((sum, { count }) => sum + count - 1, 0);

// Regression ceiling for SQL commands executed between sendAsUser and the first LLM HTTP fetch.
// Tighten these ceilings as duplicate reads, IN (NULL) includes, and serial credit queries are removed.
describePostgres("chat send to fetch DB query budget (PostgreSQL)", () => {
  it("stays within the SQL command budget for credit-funded sends", async () => {
    const result = await traceChatSendDb({
      databaseUrl: databaseUrl!,
      mode: "credits",
      messageCount: 10,
    });

    expect(result.totalCommands).toBeGreaterThan(0);
    // SECONDFIRE: tests
    expect(ownCommands(result)).toBeLessThanOrEqual(OWN_COMMANDS);
    expect(result.totalCommands - ownCommands(result)).toBeLessThanOrEqual(100);
    expect(result.duplicateExtraCommands - ownDuplicates(result)).toBeLessThanOrEqual(5);
    expect(result.emptyRelationCommands).toBe(0);
  });

  it("stays within the SQL command budget for personal-key sends", async () => {
    const result = await traceChatSendDb({
      databaseUrl: databaseUrl!,
      mode: "personal",
      messageCount: 10,
    });

    expect(result.totalCommands).toBeGreaterThan(0);
    // SECONDFIRE: tests
    expect(ownCommands(result)).toBeLessThanOrEqual(OWN_COMMANDS);
    expect(result.totalCommands - ownCommands(result)).toBeLessThanOrEqual(98);
    expect(result.duplicateExtraCommands - ownDuplicates(result)).toBeLessThanOrEqual(6);
    expect(result.emptyRelationCommands).toBe(0);
  });
});
