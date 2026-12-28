import type { SpaceSetting } from "@secondfire/contracts";
import {
  isMacRead,
  isMacReadRule,
  MAC_DEVICE_PREFIX,
  MAC_READ_ACTIONS,
} from "@secondfire/contracts";
import type { Prisma, PrismaClient } from "../database/client.js";
import { currentDbContext, runAsSystemInTransaction } from "../database/row-security.js";

/**
 * The approval of a Mac read, kept on the approved request itself. "chat" covers later reads by
 * the same person, bot, chat and Mac sign-in; "once" covers only the call it was asked for.
 */
export const MAC_READ_ANSWER = "macReadAnswer";
type MacReadAnswer = "chat" | "once";

type Store = Pick<PrismaClient, "run" | "externalEffect">;
type Sql = Pick<Prisma.TransactionClient, "$queryRaw">;

const answered = (answer: MacReadAnswer) => ({
  request: { path: [MAC_READ_ANSWER], equals: answer },
});

/**
 * Whether the owner said yes to reading Messages and Mail in this run's chat. The yes is found
 * through the message it was asked for, so clearing the chat ends it, and through the app sign-in
 * that sent the message, so another Mac or a new sign-in asks again. "unavailable": the run did
 * not start from a message written in the Mac app, so there is no Mac to ask about.
 */
export async function macReadConsent(
  store: Store,
  runId: string,
): Promise<"given" | "needed" | "unavailable"> {
  const run = await store.run.findUnique({
    where: { id: runId },
    select: {
      spaceId: true,
      userId: true,
      botId: true,
      threadId: true,
      sourceMessage: {
        select: { nativeCalendarSessionId: true, nativeCalendarDeviceDigest: true },
      },
    },
  });
  const sessionId = run?.sourceMessage?.nativeCalendarSessionId;
  if (!sessionId || !run.sourceMessage?.nativeCalendarDeviceDigest?.startsWith(MAC_DEVICE_PREFIX))
    return "unavailable";
  const { spaceId, userId, botId, threadId } = run;
  const yes = await store.externalEffect.findFirst({
    where: {
      kind: { in: [...MAC_READ_ACTIONS] },
      ...answered("chat"),
      spaceId,
      status: { in: ["approved", "executing", "completed", "uncertain"] },
      run: { userId, botId, threadId, sourceMessage: { nativeCalendarSessionId: sessionId } },
    },
    select: { id: true },
  });
  return yes ? "given" : "needed";
}

/** The last check before a read reaches the Mac, whichever way the call came. */
export async function macReadAllowed(
  store: Store,
  runId: string,
  action: string,
): Promise<boolean> {
  const once = await store.externalEffect.findFirst({
    where: { kind: action, ...answered("once"), runId, status: "executing" },
    select: { id: true },
  });
  return Boolean(once) || (await macReadConsent(store, runId)) === "given";
}

/** Ends every yes of a person, or for a bot. The next read asks again. */
async function endMacReads(
  tx: Sql,
  owner: { userId: string; spaceId?: string } | { botId: string },
) {
  const [userId, spaceId, botId] =
    "botId" in owner ? [null, null, owner.botId] : [owner.userId, owner.spaceId ?? null, null];
  const end = () => tx.$queryRaw`
    UPDATE external_effects AS effect
    SET request = effect.request - ${MAC_READ_ANSWER}::text
    FROM runs AS run
    WHERE run.id = effect."runId"
      AND effect.kind = ANY(${[...MAC_READ_ACTIONS]}::text[])
      AND (${userId}::text IS NULL OR run."userId" = ${userId})
      AND (${spaceId}::text IS NULL OR run."spaceId" = ${spaceId})
      AND (${botId}::text IS NULL OR run."botId" = ${botId})
      AND jsonb_exists(effect.request, ${MAC_READ_ANSWER})
    RETURNING effect.id`;
  // An account rule covers every Space of the person, beyond the one this request is in.
  await (currentDbContext()?.kind === "tenant"
    ? runAsSystemInTransaction(tx, "end Mac read approvals", end)
    : end());
}

/** A saved Block or Always ask takes the yes back, so removing that rule later asks again. */
export async function endMacReadsForRule(
  tx: Sql,
  scope: { userId: string; spaceId: string },
  account: boolean,
  rule: { effect: string; matchKind: string; matchValue: string },
) {
  if (rule.effect === "always_allow" || !isMacReadRule(rule)) return;
  await endMacReads(tx, account ? { userId: scope.userId } : scope);
}

/** Moving a Space between its own rules and the account's changes what applies, so it asks again. */
export async function endMacReadsForSpace(
  tx: Sql,
  scope: { userId: string; spaceId: string },
  setting: SpaceSetting,
) {
  if (setting === "confirmations") await endMacReads(tx, scope);
}

/**
 * Turning one of these tools off for a bot takes back every yes given to that bot. Call it in the
 * transaction that saves the bot, before the save and after the checks that may refuse it.
 */
export async function endMacReadsForBot(
  tx: Sql & Pick<Prisma.TransactionClient, "bot">,
  botId: string,
  disabled: Prisma.BotUncheckedUpdateInput["disabledBuiltinTools"],
) {
  const list = Array.isArray(disabled) ? disabled : (disabled?.push ?? disabled?.set);
  const off = [list ?? []].flat().filter(isMacRead);
  if (!off.length) return;
  const bot = await tx.bot.findUnique({
    where: { id: botId },
    select: { disabledBuiltinTools: true },
  });
  if (off.some((tool) => !bot?.disabledBuiltinTools.includes(tool)))
    await endMacReads(tx, { botId });
}
