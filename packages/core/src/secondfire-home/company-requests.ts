import type {
  CompanyRequestCursor,
  CompanyRequestLink,
  CompanyRequestsPage,
  Space,
} from "@secondfire/contracts";

export type OtherRequest = CompanyRequestLink & { spaceId: string; spaceName: string };

/** Publish one complete set. Never combine a revoked first page with later data. */
export async function otherRequests(
  read: (cursor?: CompanyRequestCursor) => Promise<CompanyRequestsPage | null>,
): Promise<OtherRequest[] | null> {
  const links = new Map<string, OtherRequest>();
  let cursor: CompanyRequestCursor | undefined;
  do {
    const page = await read(cursor);
    if (!page) return null;
    for (const { spaceId, name, requests } of page.sources) {
      for (const item of requests) {
        const key =
          item.kind === "card"
            ? [spaceId, item.kind, item.id]
            : [spaceId, item.kind, item.threadId, item.botId];
        links.set(JSON.stringify(key), { ...item, spaceId, spaceName: name });
      }
    }
    cursor = page.next;
  } while (cursor);
  return [...links.values()].sort((a, b) => {
    if (a.kind === "screen") return b.kind === "screen" ? 0 : -1;
    if (b.kind === "screen") return 1;
    return Date.parse(b.createdAt) - Date.parse(a.createdAt);
  });
}

/** Candidate Spaces from this inbox. The server alone can associate a guest membership
 * with a company when the roster has no organization id for it. */
export function otherSpaces(spaceId: string | undefined, spaces: readonly Space[]) {
  const here = spaces.find((space) => space.id === spaceId);
  if (!here || here.paused) return [];
  return spaces.filter(
    (space) =>
      space.id !== here.id &&
      !space.paused &&
      (!here.inboxOrganizationId ||
        !space.inboxOrganizationId ||
        space.inboxOrganizationId === here.inboxOrganizationId),
  );
}

/** Use the current listing once. Never infer the company of a guest from its label. */
export function companyBotCount({
  current,
  spaces,
}: {
  current: { id: string; bots: readonly unknown[] };
  spaces: readonly Space[];
}) {
  const local = current.bots.length;
  const here = spaces.find((space) => space.id === current.id);
  if (!here?.inboxOrganizationId || here.paused) return local;
  return spaces.reduce(
    (total, space) =>
      space.id !== current.id &&
      !space.paused &&
      space.inboxOrganizationId === here.inboxOrganizationId
        ? total + space.bots.length
        : total,
    local,
  );
}

const empty: OtherRequest[] = [];

export function visibleRequests(
  others: readonly Space[],
  active: boolean,
  query: {
    data?: OtherRequest[] | null;
    isError: boolean;
    isPending: boolean;
    fetchStatus: string;
  },
) {
  const allowed = new Map(others.map((space) => [space.id, space]));
  const links =
    active && !query.isError && query.data
      ? query.data.filter((link) => allowed.has(link.spaceId))
      : empty;
  const pending = active && query.isPending && query.fetchStatus !== "paused";
  const failed =
    active && !pending && (query.isError || !query.data || links.length !== query.data.length);
  return { allowed, links, pending, failed };
}
