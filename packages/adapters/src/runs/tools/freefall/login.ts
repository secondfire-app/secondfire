import { createHash } from "node:crypto";
import type { SecretStore } from "@rakazo/adapter-kit";
import type { FreefallLogin, FreefallPlan } from "@rakazo/contracts";
import { BotSecretAuth, BotSecretName, decodeLoginSecret } from "@rakazo/contracts";
import { containsSecret, isRecord } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { usableVaultFields, vaultFields } from "../../../secrets/vault/vault-access.js";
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

type Owner = { userId: string; spaceId: string; botId: string };
type LoginSource = {
  run: Owner;
  deps: { prisma: PrismaClient; secretStore: Pick<SecretStore, "load"> };
  context: { signal?: AbortSignal };
};

export async function loginRefusal(ctx: RunContext, site: string, name: string) {
  const { prisma } = ctx.deps;
  // Only test for existence inside the requesting person's active vault. Do
  // not read any unassigned credential, even to construct the error message.
  const item = await prisma.vaultCredential.findFirst({
    where: { ...(await vaultFields(prisma, ctx.run)), name, origin: site },
    select: { id: true },
  });
  const user = await prisma.user.findUnique({
    where: { id: ctx.run.userId },
    select: { locale: true },
  });
  const { default: catalog } = await import("@rakazo/i18n/secondfire-catalog", {
    with: { type: "json" },
  });
  const locale = user?.locale ?? "en";
  const languages: Record<string, Record<string, { translation: string }>> = catalog;
  const messages = languages[locale] ?? languages[locale.split("-")[0] ?? "en"];
  return item
    ? {
        code: "freefall_login_unavailable",
        message: messages?.kt4gTh?.translation ?? catalog.en.kt4gTh.translation,
      }
    : {
        code: "freefall_login_missing",
        message: messages?.TOfDT6?.translation ?? catalog.en.TOfDT6.translation,
      };
}

// A saved login is always read from the current vault. Neither a run-only login
// of the same name nor a secondary origin can take the approved item's place.
export async function savedLogin(
  ctx: LoginSource,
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
  ctx: LoginSource,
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
    username.length > 256 ||
    /[\p{C}\p{Zl}\p{Zp}]/u.test(username) ||
    !password ||
    containsSecret([username, row.name, row.title], passwordRedactionForms(password))
  )
    return;
  return { fields, username, password };
}

export async function planLogin(
  ctx: RunContext,
  site: string,
  name: string,
  entry: string,
  pinned?: Pick<FreefallLogin, "credentialId" | "savedAt">,
) {
  const row = await savedLogin(ctx, site, name, pinned);
  if (!row) return;
  const values = await readLogin(ctx, row);
  if (
    !values ||
    containsSecret(values.username, ctx.secrets) ||
    !(await savedLogin(ctx, site, name, rowPin(row)))
  )
    return;
  const { addRunSecrets } = await import("../../assembly/run-context.js");
  addRunSecrets(ctx, passwordRedactionForms(values.password));
  return {
    entry,
    name: row.name,
    title: row.title && !row.title.includes(values.username) ? row.title : row.name,
    accountFingerprint: accountFingerprint(row.id, values.username),
    ...rowPin(row),
  };
}

function accountFingerprint(id: string, username: string) {
  return createHash("sha256")
    .update(JSON.stringify([id, username]))
    .digest("hex");
}

export async function pendingUsername(
  prisma: PrismaClient,
  secretStore: Pick<SecretStore, "load">,
  owner: Owner,
  site: string,
  login: FreefallLogin,
) {
  const source = { deps: { prisma, secretStore }, run: owner, context: {} };
  const row = await savedLogin(source, site, login.name, login);
  if (!row) return;
  const values = await readLogin(source, row);
  if (
    !values ||
    accountFingerprint(row.id, values.username) !== login.accountFingerprint ||
    !(await savedLogin(source, site, login.name, login))
  )
    return;
  return values.username;
}

function rowPin(row: { id: string; updatedAt: Date }) {
  return { credentialId: row.id, savedAt: row.updatedAt.toISOString() };
}

export async function loginExecution(ctx: RunContext, plan: FreefallPlan, login: FreefallLogin) {
  const row = await savedLogin(ctx, plan.site, login.name, login);
  if (!row) return;
  const values = await readLogin(ctx, row);
  if (!values || accountFingerprint(row.id, values.username) !== login.accountFingerprint) return;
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
