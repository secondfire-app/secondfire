import type { MessageBlock, SecondfireFreefallAllowRule } from "@secondfire/contracts";
import type { BrowserRead } from "@secondfire/core";
import { browserRead, browserWorkLabels, ClientError } from "@secondfire/core";
import type { Prisma } from "../database/client.js";
import { organizationPolicyForSpace } from "../spaces/organization-policy.js";
import { freefallChannelThread, freefallStandingRun } from "./secondfire-freefall-rules.js";

type Tx = Prisma.TransactionClient;
type WorkRun = Parameters<typeof freefallStandingRun>[1];
type Card = Extract<MessageBlock, { kind: "ask" }>;
type Effect = { kind: string; request: unknown; id: string };

export async function browserWorkEligible(db: Tx, run: WorkRun) {
  return (
    !run.routineId &&
    (await freefallStandingRun(db, run)) &&
    !(await freefallChannelThread(db, run.threadId)) &&
    (await organizationPolicyForSpace(db, run.spaceId)).allowPermanentApprovals
  );
}

export function browserWorkAnswer(card: Card, effect: Effect) {
  const read = browserRead(effect.kind, effect.request);
  if (
    !read ||
    !card.browserWork ||
    card.text !== read.text ||
    card.computerProposal ||
    card.approvalEffectId !== effect.id ||
    card.actions?.length !== 2 ||
    card.actions[0]?.id !== "allow" ||
    card.actions[1]?.id !== "deny"
  )
    return;
  return read;
}

// The waiting run and its intended effect have already been claimed in this transaction.
// Keep the grant id on the approved effect until the first read replaces it with its result.
export async function saveBrowserWork(tx: Tx, run: WorkRun, effect: Effect, card: Card) {
  const read = browserWorkAnswer(card, effect);
  if (!read || !(await browserWorkEligible(tx, run))) {
    throw new ClientError("CONFLICT", "This temporary permission is no longer available.");
  }
  await tx.$executeRaw`
    INSERT INTO secondfire_freefall_temporary(space_id,user_id,bot_id,run_id,grant_id,target)
    VALUES (${run.spaceId},${run.userId},${run.botId},${run.id},${effect.id},${read.target})
    ON CONFLICT(space_id,user_id,bot_id,run_id,target)
    DO UPDATE SET grant_id=EXCLUDED.grant_id, created_at=EXCLUDED.created_at
  `;
  await tx.externalEffect.update({
    where: { id: effect.id },
    data: { result: { browserWork: true } },
  });
}

// Never cache a positive result across calls. A resumed worker must hold the current lease.
export async function browserWorkGrant(
  db: Tx,
  run: WorkRun,
  read: BrowserRead,
  worker: { workerId: string; fence: number },
) {
  const rows = await db.$queryRaw<{ grant_id: string }[]>`
    SELECT g.grant_id FROM secondfire_freefall_temporary g
    JOIN runs r ON r.id=g.run_id AND r."userId"=g.user_id AND r."spaceId"=g.space_id AND r."botId"=g.bot_id
    JOIN spaces s ON s.id=g.space_id JOIN organization o ON o.id=s."organizationId"
    WHERE g.space_id=${run.spaceId} AND g.user_id=${run.userId} AND g.bot_id=${run.botId}
      AND g.run_id=${run.id} AND g.target=${read.target} AND o."allowPermanentApprovals"
      AND r.status='running' AND r."completedAt" IS NULL AND r."leaseOwner"=${worker.workerId}
      AND r."leaseFence"=${worker.fence} AND r."leaseExpiresAt" > clock_timestamp()
      AND g.created_at + interval '30 minutes' > clock_timestamp()
  `;
  return rows[0]?.grant_id;
}

export async function browserWorkList(
  db: Pick<Tx, "$queryRaw">,
  scope: { spaceId: string; userId: string; botId?: string },
): Promise<SecondfireFreefallAllowRule[]> {
  const rows = await db.$queryRaw<
    {
      bot_id: string;
      bot_name: string;
      grant_id: string;
      target: string;
      created_at: Date;
      expires_at: Date;
    }[]
  >`
    SELECT g.*, b.name AS bot_name, g.created_at + interval '30 minutes' AS expires_at
    FROM secondfire_freefall_temporary g JOIN bots b ON b.id=g.bot_id
    JOIN runs r ON r.id=g.run_id AND r."userId"=g.user_id AND r."spaceId"=g.space_id AND r."botId"=g.bot_id
    WHERE g.space_id=${scope.spaceId} AND g.user_id=${scope.userId}
      AND (${scope.botId ?? null}::text IS NULL OR g.bot_id=${scope.botId ?? null})
      AND g.target LIKE 'https://%#browser-work-v1-%' AND r."completedAt" IS NULL
      AND r.status IN ('running','waiting_input','queued','leased')
      AND g.created_at + interval '30 minutes' > clock_timestamp()
  `;
  return rows.flatMap((row) => {
    const [site, group] = row.target.split("#browser-work-v1-");
    if (group !== "text" && group !== "outline") return [];
    return [
      {
        botId: row.bot_id,
        botName: row.bot_name,
        grantId: row.grant_id,
        site,
        actionKind: "browser_act" as const,
        browserWork: browserWorkLabels[group],
        createdAt: row.created_at.toISOString(),
        expiresAt: row.expires_at.toISOString(),
      },
    ];
  });
}

export async function revokeBrowserWork(
  db: Pick<Tx, "$executeRaw">,
  scope: { spaceId: string; userId: string; botId: string },
  grantId: string,
) {
  return db.$executeRaw`
    DELETE FROM secondfire_freefall_temporary WHERE grant_id=${grantId}
      AND space_id=${scope.spaceId} AND user_id=${scope.userId} AND bot_id=${scope.botId}
      AND target LIKE 'https://%#browser-work-v1-%'
  `;
}
