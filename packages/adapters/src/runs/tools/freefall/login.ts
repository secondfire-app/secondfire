import type { FreefallLogin, FreefallPlan } from "@rakazo/contracts";
import { BotSecretAuth, BotSecretName, decodeLoginSecret } from "@rakazo/contracts";
import { containsSecret, isRecord } from "@rakazo/core";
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
    Object.keys(action).some((key) => !["kind", "secret", "field", "site"].includes(key)) ||
    action.field !== "login" ||
    typeof action.secret !== "string" ||
    !BotSecretName.safeParse(action.secret).success ||
    (action.site !== undefined && typeof action.site !== "string")
  )
    return;
  return { name: action.secret, site: action.site };
}

// A saved login is always read from the current vault. Neither a run-only login
// of the same name nor a secondary origin can take the approved item's place.
async function savedLogin(
  ctx: RunContext,
  site: string,
  name: string,
  pinned?: Pick<FreefallLogin, "credentialId" | "savedAt">,
) {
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

async function readLogin(
  ctx: RunContext,
  row: NonNullable<Awaited<ReturnType<typeof savedLogin>>>,
) {
  const { fields } = decodeLoginSecret(
    await openVaultValue(ctx.deps.prisma, ctx.deps.secretStore, row, ctx.context.signal),
  );
  const username = fields.find((field) => !field.hidden)?.value;
  const password = fields.find((field) => field.hidden)?.value;
  if (
    fields.length !== 2 ||
    !username ||
    !password ||
    containsSecret([username, row.name, row.title], passwordRedactionForms(password))
  )
    return;
  return { fields, username, password };
}

export async function planLogin(ctx: RunContext, site: string, name: string, entry: string) {
  const row = await savedLogin(ctx, site, name);
  if (!row) return;
  const values = await readLogin(ctx, row);
  if (!values || !(await savedLogin(ctx, site, name, rowPin(row)))) return;
  const { addRunSecrets } = await import("../../assembly/run-context.js");
  addRunSecrets(ctx, passwordRedactionForms(values.password));
  return {
    entry,
    name: row.name,
    title: row.title || row.name,
    username: values.username,
    ...rowPin(row),
  };
}

function rowPin(row: { id: string; updatedAt: Date }) {
  return { credentialId: row.id, savedAt: row.updatedAt.toISOString() };
}

export async function loginExecution(ctx: RunContext, plan: FreefallPlan, login: FreefallLogin) {
  const row = await savedLogin(ctx, plan.site, login.name, login);
  if (!row) return;
  const values = await readLogin(ctx, row);
  if (!values || values.username !== login.username) return;
  const { fields, username, password } = values;
  const command = { entry: login.entry, session: plan.binding };
  // The approval gate also builds cards before run assembly has loaded.
  const { addRunSecrets, recordVaultUse } = await import("../../assembly/run-context.js");
  addRunSecrets(ctx, passwordRedactionForms(password));
  if (!(await savedLogin(ctx, plan.site, login.name, login))) return;
  return {
    command: { ...command, values: { username, password } },
    recordUse: () => {
      // Only a dispatched form can echo the visible account in a later snapshot.
      addRunSecrets(ctx, loginFillRedactions(fields));
      return recordVaultUse(
        ctx,
        "browser_act",
        {
          id: row.id,
          name: row.name,
          spaceId: row.spaceId,
          kind: "login",
        },
        plan.site,
      );
    },
  };
}
