import type {
  CompanyRequestCursor,
  CompanyRequestLink,
  CompanyRequestsPage,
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
