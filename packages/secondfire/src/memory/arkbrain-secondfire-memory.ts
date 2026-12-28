import type { AdapterContext, AgentRunModel } from "@secondfire/adapter-kit";
import { ClientError, isSecondfirePilot } from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import { runAsSystem } from "@secondfire/db";
import type { Entry, EntryBody } from "./entries.js";
import type { AgentMemoryScope } from "./search-service.js";

type OrganizationMemoryDocument = {
  id: string;
  scope_id: string;
  audience: "team" | "person";
  author_id: string | null;
  parent_id: string | null;
  title: string;
  labels: string[];
  metadata: Record<string, unknown>;
  sensitivity: number;
  content_hash: string;
  state: Entry["state"];
  revision: number;
  created_at: string;
  masked: boolean;
};

export type OrganizationDocuments = {
  groupScope: string;
  personScope: string;
  remoteSpaceId: string;
  personId: string;
  manager: boolean;
  list(filters: Record<string, string>): Promise<OrganizationMemoryDocument[]>;
  get(id: string): Promise<(OrganizationMemoryDocument & { body: string }) | undefined>;
  history(id: string, before?: number): Promise<(OrganizationMemoryDocument & { body: string })[]>;
  write(
    path: string,
    body: Record<string, unknown>,
    method?: "PUT" | "POST",
  ): Promise<{
    id: string;
    revision?: number;
    readable: boolean;
    masked: boolean;
  }>;
  archive(id: string, revision: number): Promise<unknown>;
  search(
    query: string,
    label: string,
  ): Promise<{ id: string; title: string; text: string; sensitivity: number }[]>;
};

export type OrganizationMemoryResolver = <T>(
  context: AdapterContext,
  operation: (documents: OrganizationDocuments) => Promise<T>,
  writing?: boolean,
) => Promise<{ value: T } | undefined>;

export type OrganizationMemoryRuntime = {
  documents: OrganizationMemoryResolver;
  permitRestrictedModel: (
    actor: { spaceId: string; userId: string },
    model: AgentRunModel,
    turnLocation: AdapterContext["modelLocation"],
  ) => Promise<boolean>;
};

export async function organizationMemoryPageVisible(
  prisma: Pick<PrismaClient, "$queryRaw">,
  actor: { spaceId: string; userId: string },
) {
  if (!isSecondfirePilot() || !prisma.$queryRaw) return false;
  return runAsSystem("read organization memory access for an internal Space member", async () => {
    const [row] = await prisma.$queryRaw<{ enabled: boolean }[]>`
      SELECT EXISTS (
        SELECT FROM spaces s
        JOIN secondfire_organization_memory_connections c ON c.organization_id = s."organizationId"
        WHERE s.id = ${actor.spaceId} AND c.status = 'active'
          AND secondfire_memory_role(s.id, ${actor.userId}) IN ('manager', 'member')
      ) AS enabled
    `;
    return row?.enabled === true;
  });
}

const entryLabel = "secondfire-entry";
const proposalLabel = "secondfire-team-learning";

function inSpace(store: OrganizationDocuments, row: OrganizationMemoryDocument, spaceId: string) {
  return row.scope_id === store.groupScope && row.metadata.spaceId === spaceId;
}

export function asMemoryEntry(
  store: OrganizationDocuments,
  row: OrganizationMemoryDocument & { body?: string },
): Entry {
  return {
    id: row.id,
    revisionId: row.id,
    revision: row.revision,
    title: row.title,
    body: row.body ?? "",
    kind: row.labels.includes("secondfire-rule") ? "rule" : "sheet",
    exceptionOf: row.parent_id,
    state: row.state,
    canEdit: store.manager || row.author_id === store.personId,
  };
}

export async function listSecondfireEntries(store: OrganizationDocuments, spaceId: string) {
  const filters = { scope_id: store.groupScope };
  const [active, archived, review, proposals] = await Promise.all([
    store.list({ ...filters, label: entryLabel }),
    store.list({ ...filters, label: entryLabel, state: "archived" }),
    store.list({ ...filters, label: entryLabel, state: "review" }),
    store.list({ ...filters, label: proposalLabel, state: "review" }),
  ]);
  const entries: Entry[] = [];
  for (const row of [...active, ...archived, ...review, ...proposals]) {
    if (!inSpace(store, row, spaceId)) continue;
    const doc =
      row.state === "review"
        ? (await store.history(row.id, row.revision + 1)).find(
            ({ revision }) => revision === row.revision,
          )
        : await store.get(row.id);
    if (!doc || doc.revision !== row.revision) continue;
    entries.push(asMemoryEntry(store, doc));
  }
  return entries;
}

export async function getSecondfireEntry(
  store: OrganizationDocuments,
  spaceId: string,
  id: string,
) {
  const doc = await store.get(id);
  if (!doc || !inSpace(store, doc, spaceId) || !doc.labels.includes(entryLabel))
    throw new ClientError("NOT_FOUND", "Memory entry is unavailable.");
  return doc;
}

export async function createSecondfireEntry(
  store: OrganizationDocuments,
  spaceId: string,
  input: EntryBody & { kind: Entry["kind"]; exceptionOf?: string },
  idempotencyKey?: string,
) {
  if (input.exceptionOf) {
    const parent = await getSecondfireEntry(store, spaceId, input.exceptionOf);
    if (
      input.kind !== "rule" ||
      !parent.labels.includes("secondfire-rule") ||
      parent.parent_id ||
      parent.state !== "active"
    )
      throw new ClientError("BAD_REQUEST", "Choose an active shared rule.");
    if (asMemoryEntry(store, parent).canEdit)
      throw new ClientError("BAD_REQUEST", "You can update this rule directly.");
    const entries = await store.list({
      scope_id: store.groupScope,
      label: "secondfire-rule",
      audience: "person",
    });
    if (
      entries.some((entry) => entry.parent_id === parent.id && entry.author_id === store.personId)
    )
      throw new ClientError("CONFLICT", "You already have an exception for this rule.");
  }
  const saved = await store.write("", {
    title: input.title,
    body: input.body,
    path: `memory/${input.kind}.md`,
    scope_id: store.groupScope,
    space_id: store.remoteSpaceId,
    audience: input.exceptionOf ? "person" : "team",
    parent_id: input.exceptionOf,
    sensitivity: 1,
    sensitivity_ceiling: 1,
    editable_by: "author",
    labels: [entryLabel, `secondfire-${input.kind}`],
    metadata: { spaceId },
    idempotency_key: idempotencyKey,
  });
  return { ...saved, revisionId: saved.id };
}

export async function reviewDuplicates(store: OrganizationDocuments, spaceId: string) {
  const rows = await store.list({ scope_id: store.groupScope, label: "secondfire-sheet" });
  const seen = new Set<string>();
  let review = 0;
  for (const row of rows.reverse()) {
    if (!inSpace(store, row, spaceId)) continue;
    if (seen.has(row.content_hash)) {
      const current = await getSecondfireEntry(store, spaceId, row.id);
      if (current.revision !== row.revision) continue;
      await store.write(row.id, {
        expected_revision: row.revision,
        body: current.body,
        title: current.title,
        labels: current.labels,
        metadata: { ...current.metadata, reviewKind: "archive" },
        sensitivity_ceiling: 1,
        state: "review",
        idempotency_key: `koala-keeper:${row.id}:${row.revision}`,
      });
      review++;
    }
    seen.add(row.content_hash);
  }
  return { review };
}

export async function arkbrainRules(store: OrganizationDocuments, context: AdapterContext) {
  const rows = (await store.list({ scope_id: store.groupScope, label: "secondfire-rule" })).filter(
    (row) =>
      inSpace(store, row, context.spaceId) &&
      (row.audience === "team" || context.privateMemberUserId === context.userId),
  );
  const exceptions = new Set(rows.map(({ parent_id }) => parent_id));
  const documents = await Promise.all(
    rows
      .filter(({ id }) => !exceptions.has(id))
      .slice(0, 30)
      .map(({ id }) => store.get(id)),
  );
  return documents.flatMap((doc) => (doc ? [`${doc.title}\n${doc.body}`] : [])).join("\n\n");
}

export function arkbrainSearchScope(
  context: AdapterContext,
  resolve: OrganizationMemoryResolver,
): Pick<AgentMemoryScope, "organizationMemory"> {
  return { organizationMemory: { context, resolve } };
}

export function organizationDocumentLevel(sensitivity: number) {
  return sensitivity === 3 ? "riservato" : sensitivity === 0 ? "pubblico" : "privato";
}
