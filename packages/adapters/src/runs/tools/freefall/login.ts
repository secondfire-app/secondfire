import type { FreefallLogin, FreefallPlan } from "@rakazo/contracts";
import {
  BotSecretAuth,
  BotSecretName,
  decodeLoginSecret,
  FreefallPlanSchema,
} from "@rakazo/contracts";
import { isRecord } from "@rakazo/core";
import { usableVaultFields } from "../../../secrets/vault/vault-access.js";
import {
  loginFillRedactions,
  passwordRedactionForms,
} from "../../../secrets/vault/vault-redaction.js";
import { openVaultValue } from "../../../secrets/vault/vault-values.js";
import type { RunContext } from "../../assembly/run-context.js";

export function loginFill(args: Record<string, unknown>) {
  if (!Array.isArray(args.actions) || args.actions.length !== 1) return;
  const [action] = args.actions;
  if (
    !isRecord(action) ||
    action.kind !== "fill_secret" ||
    Object.keys(action).some((key) => !["kind", "ref", "secret", "field"].includes(key)) ||
    typeof action.ref !== "string" ||
    typeof action.secret !== "string" ||
    !BotSecretName.safeParse(action.secret).success
  )
    return;
  const step = typeof action.field === "string" ? action.field.toLowerCase() : "";
  if (step !== "username" && step !== "password") return;
  return { ref: action.ref, name: action.secret, step } as const;
}

// A saved login is always read from the current vault. Neither a run-only login
// of the same name nor a secondary origin can take the approved item's place.
async function savedLogin(ctx: RunContext, site: string, name: string, pinned?: FreefallLogin) {
  if (!site.startsWith("https://")) return;
  const { prisma } = ctx.deps;
  // Freefall needs an explicit choice in this space, even for an account-wide item.
  const { botId, spaceId, userId } = ctx.run;
  const row = await prisma.vaultCredential.findFirst({
    where: {
      ...(await usableVaultFields(prisma, ctx.run)),
      limits: { some: { spaceId, userId } },
      bots: { some: { spaceId, userId, botId } },
      name,
      origin: site,
      ...(pinned && { AND: { id: pinned.credentialId, updatedAt: new Date(pinned.savedAt) } }),
    },
  });
  if (
    !row ||
    row.origin !== site ||
    row.name !== name ||
    row.userId !== ctx.run.userId ||
    !["allow", "ask"].includes(row.policy) ||
    BotSecretAuth.safeParse(row.auth).data?.type !== "login" ||
    (pinned && (row.id !== pinned.credentialId || row.updatedAt.toISOString() !== pinned.savedAt))
  )
    return;
  return row;
}

// The screen can outlive a worker. Only the last verified step in this run
// may authorize the next one, and the isolated browser world checks it too.
export async function planLogin(ctx: RunContext, site: string, fill: ReturnType<typeof loginFill>) {
  if (fill?.step === "username") {
    const row = await savedLogin(ctx, site, fill.name);
    if (!row) return false;
    return {
      step: fill.step,
      name: row.name,
      title: row.title || row.name,
      credentialId: row.id,
      savedAt: row.updatedAt.toISOString(),
    };
  }
  const last = await ctx.deps.prisma.externalEffect.findFirst({
    where: { runId: ctx.runId, spaceId: ctx.run.spaceId, kind: "browser_act", status: "completed" },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    select: { request: true, result: true },
  });
  const prior = isRecord(last?.request)
    ? FreefallPlanSchema.safeParse(last.request.freefallEngine).data
    : undefined;
  const login = prior?.login;
  if (!login || login.step === "submit") return fill ? false : undefined;
  if (
    !isRecord(last?.result) ||
    last.result.verified !== true ||
    last.result.ok !== true ||
    !prior ||
    prior.site !== site ||
    prior.expiresAt <= Date.now() ||
    (fill ? login.step !== "username" || fill.name !== login.name : login.step !== "password") ||
    !(await savedLogin(ctx, site, login.name, login))
  )
    return false;
  return { ...login, step: fill ? "password" : "submit" } as const;
}

export async function loginExecution(ctx: RunContext, plan: FreefallPlan, login: FreefallLogin) {
  const row = await savedLogin(ctx, plan.site, login.name, login);
  if (!row) return;
  const command = { step: login.step, session: plan.binding };
  if (login.step !== "submit") return { command };
  const { fields } = decodeLoginSecret(
    await openVaultValue(ctx.deps.prisma, ctx.deps.secretStore, row, ctx.context.signal),
  );
  const username = fields.find((field) => !field.hidden)?.value;
  const password = fields.find((field) => field.hidden)?.value;
  if (fields.length !== 2 || !username || !password || username === password) return;
  // The approval gate also builds cards before run assembly has loaded.
  const { addRunSecrets, recordVaultUse } = await import("../../assembly/run-context.js");
  addRunSecrets(ctx, [...loginFillRedactions(fields), ...passwordRedactionForms(password)]);
  if (!(await savedLogin(ctx, plan.site, login.name, login))) return;
  return {
    command: { ...command, values: { username, password } },
    recordUse: () =>
      recordVaultUse(
        ctx,
        "browser_act",
        {
          id: row.id,
          name: row.name,
          spaceId: row.spaceId,
          kind: "login",
        },
        plan.site,
      ),
  };
}
