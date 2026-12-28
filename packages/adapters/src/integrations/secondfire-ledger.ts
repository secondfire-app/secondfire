import { createHash } from "node:crypto";
import type {
  AdapterContext,
  ConnectorCall,
  ConnectorEvent,
  ConnectorTool,
} from "@secondfire/adapter-kit";
import { ConnectionSetupError } from "@secondfire/contracts";
import { cancelResponseBody, freefallUserRun, isRecord } from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import { freefallAccess, freefallChannelThread, organizationPolicyForSpace } from "@secondfire/db";
import { z } from "zod";
import type { RemoteTransportDependencies, RemoteUrlPolicy } from "../mcp/remote-mcp.js";
import { createSafeRemoteFetch } from "../mcp/remote-mcp.js";
import { readBoundedText } from "./connector-http.js";
import { combineSignals, redactConnectorPayload } from "./connector-safety.js";
import {
  ledgerOperation,
  ledgerQuery,
  ledgerRow,
  ledgerTool,
} from "./secondfire-ledger.tool-definition.js";

// Bump the consent version whenever the server's allowed reads or projections change.
const definition = z.strictObject({
  consent: z.literal("read-only-ledger-v1"),
  botId: z.string().min(1).max(128),
  company: z.string().regex(/^[A-Za-z0-9_-]{1,32}$/),
  revision: z.string().regex(/^[A-Za-z0-9._-]{1,64}$/),
  operations: z
    .array(ledgerOperation)
    .min(1)
    .max(2)
    .refine((items) => new Set(items).size === items.length),
});
const settings = z.strictObject({ ledger: definition });
type Definition = z.infer<typeof definition>;
type Remote = RemoteTransportDependencies & RemoteUrlPolicy;
export type InstalledRow = {
  kind: string;
  name: string;
  id: string;
  source: string;
  config: unknown;
  secretId: string | null;
  userId?: string | null;
  spaceId?: string | null;
};
type Owner = { userId: string; spaceId: string };
export function isLedgerConfig(config: unknown) {
  return isRecord(config) && Object.hasOwn(config, "ledger");
}

function fingerprint(owner: Owner, source: string, secretId: string, ledger: Definition) {
  // Field order is reconstructed by the schema after a JSONB round trip.
  return createHash("sha256")
    .update(JSON.stringify([owner.spaceId, owner.userId, source, secretId, ledger]))
    .digest("hex");
}

// Only the authenticated installation path can grant access. A reinstall gets a fresh secret ID.
export function bindLedger(owner: Owner, source: string, secretId: string, config: unknown) {
  const { ledger } = settings.parse(config);
  return { ledger, grant: fingerprint(owner, source, secretId, ledger) };
}

async function request(
  source: string,
  ledger: Definition,
  credential: string,
  remote: Remote,
  signal: AbortSignal | undefined,
  query: Record<string, string>,
) {
  const url = new URL(source);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash)
    throw new Error("Invalid ledger endpoint");
  url.search = new URLSearchParams({
    company: ledger.company,
    revision: ledger.revision,
    ...query,
  }).toString();
  const send = createSafeRemoteFetch(remote.fetch, remote.resolveHostname, {
    allowPrivateEndpoint: remote.allowPrivateEndpoint,
  });
  try {
    const response = await send(url, {
      method: "GET",
      headers: { accept: "application/json", authorization: `Bearer ${credential}` },
      signal: combineSignals(signal, AbortSignal.timeout(15_000)),
    });
    if (
      response.status !== 200 ||
      !/^application\/json(?:;|$)/i.test(response.headers.get("content-type") ?? "")
    ) {
      cancelResponseBody(response);
      throw new Error("Ledger request refused");
    }
    const { text, truncated } = await readBoundedText(response, 128 * 1024);
    if (truncated) throw new Error("Ledger response too large");
    return JSON.parse(text) as unknown;
  } finally {
    await send.close();
  }
}

function identity(ledger: Definition) {
  return {
    company: z.literal(ledger.company),
    revision: z.literal(ledger.revision),
    scope: z.literal("read-only"),
  };
}

export type ApiInstallInput = {
  source: string;
  credential?: string;
  config: Record<string, unknown>;
  signal?: AbortSignal;
  remote?: RemoteTransportDependencies;
  /** Loopback / LAN endpoint escape: operator-configured instance flag. */
  allowPrivateEndpoint?: boolean;
  ledgerOwner?: { actor: Owner; prisma: PrismaClient };
};
export async function prepareLedger(input: ApiInstallInput) {
  try {
    const { ledger } = settings.parse(input.config);
    const owner = input.ledgerOwner;
    if (
      !owner ||
      !input.credential ||
      !freefallAccess.enabledForBot({ spaceId: owner.actor.spaceId, botId: ledger.botId })
    )
      throw new Error("Missing ledger access");
    const {
      prisma,
      actor: { userId, spaceId },
    } = owner;
    const policy = await organizationPolicyForSpace(prisma, spaceId);
    if (
      !policy.allowPermanentApprovals ||
      !policy.allowCustomApis ||
      !(await prisma.bot.findFirst({
        where: { id: ledger.botId, spaceId, userId },
        select: { id: true },
      }))
    )
      throw new Error("Ledger not allowed");
    const raw = await request(
      input.source,
      ledger,
      input.credential,
      { ...input.remote, allowPrivateEndpoint: input.allowPrivateEndpoint },
      input.signal,
      { operation: "describe" },
    );
    const available = z
      .strictObject({ ...identity(ledger), operations: definition.shape.operations })
      .parse(raw);
    if (ledger.operations.some((op) => !available.operations.includes(op)))
      throw new Error("Unsupported operation");
    return { source: input.source, config: { ledger }, operationCount: ledger.operations.length };
  } catch {
    input.signal?.throwIfAborted();
    throw new ConnectionSetupError(
      "Check ledger consent, bot, company, revision and dedicated read-only access.",
    );
  }
}

async function authorizedLedger(db: PrismaClient, install: InstalledRow, context: AdapterContext) {
  const { spaceId, userId, botId, threadId, runId } = context;
  if (
    !runId ||
    !botId ||
    !freefallAccess.enabledForBot({ spaceId, botId }) ||
    !threadId ||
    context.privateMemberUserId ||
    !install.secretId ||
    install.userId !== userId ||
    install.spaceId !== spaceId
  )
    return;
  const parsed = settings.extend({ grant: z.string() }).safeParse(install.config);
  if (!parsed.success) return;
  const { ledger, grant } = parsed.data;
  if (
    ledger.botId !== botId ||
    grant !== fingerprint(context, install.source, install.secretId, ledger)
  )
    return;
  const [run, policy, channel] = await Promise.all([
    db.run.findFirst({
      where: {
        id: runId,
        userId,
        spaceId,
        botId,
        threadId,
        routineId: null,
        status: "running",
        bot: { userId, spaceId },
        thread: { userId, spaceId, botId, groupId: null, externalConversationId: null },
      },
      select: {
        trigger: true,
        thread: { select: { groupId: true, externalConversationId: true } },
        sourceMessage: { select: { role: true, authorUserId: true } },
      },
    }),
    organizationPolicyForSpace(db, spaceId),
    freefallChannelThread(db, threadId),
  ]);
  if (!run || !policy.allowCustomApis || !policy.allowPermanentApprovals || channel) return;
  const ownMessage =
    run.sourceMessage?.role === "user" && run.sourceMessage.authorUserId === userId;
  if (!ownMessage || !freefallUserRun(run.trigger, ownMessage, run.thread)) return;
  return { ledger, grant };
}

export async function ledgerTools(
  db: PrismaClient,
  install: InstalledRow,
  context: AdapterContext,
  group: string,
): Promise<ConnectorTool[]> {
  const scope = await authorizedLedger(db, install, context);
  return scope
    ? scope.ledger.operations.map((op) => ledgerTool(op, install.id, scope.grant, group))
    : [];
}

export async function executeLedger(
  db: PrismaClient,
  install: InstalledRow,
  context: AdapterContext,
  call: ConnectorCall,
  remote: Remote,
  load: () => Promise<string | undefined>,
): Promise<ConnectorEvent> {
  try {
    const scope = await authorizedLedger(db, install, context);
    const route = call.route;
    if (
      !scope ||
      route?.connectorId !== "installed" ||
      route.resourceId !== install.id ||
      route.resourceRevision !== scope.grant ||
      call.connectionId ||
      route.connectionId
    )
      throw new Error("Ledger consent changed");
    const operation = ledgerOperation.parse(route.toolName);
    const { ledger } = scope;
    if (!ledger.operations.includes(operation)) throw new Error("Operation not granted");
    const query = ledgerQuery(operation, call.args);
    const credential = await load();
    if (!credential) throw new Error("Ledger not connected");
    const raw = await request(install.source, ledger, credential, remote, context.signal, {
      operation,
      from: query.from,
      to: query.to,
      limit: "100",
    });
    const { rows } = z
      .strictObject({
        ...identity(ledger),
        operation: z.literal(operation),
        complete: z.literal(true),
        rows: z.array(ledgerRow).max(100),
      })
      .parse(raw);
    return { type: "result", data: redactConnectorPayload(query.result(rows), [credential]) };
  } catch {
    context.signal.throwIfAborted();
    return {
      type: "error",
      message:
        "Ledger read refused or incomplete. Check access, revision, dates and unique references. Limit the period to 31 days and 100 rows.",
    };
  }
}
