import type { Space } from "@secondfire/contracts";
import { waitsFor } from "@secondfire/core/secondfire-home";
import { sidebarGroupsForSpaces } from "../../pages/shell/sidebar/space-sidebar";
import type { ChatFilter } from "./chat-list-state";

export type ChatRow = (
  | { kind: "bot"; chat: Space["bots"][number] }
  | { kind: "group"; chat: Space["groups"][number] }
) & { key: string; space: string | null; waiting: boolean };

type ChatSection = {
  key: string;
  /** A saved section's own name; the two others are named by the list. */
  title: string | null;
  kind: "pinned" | "section" | "latest";
  rows: ChatRow[];
};

/**
 * The chats as the list shows them: the pinned ones, each saved section, then the others with the
 * latest first. A filter or a search gives one flat list.
 */
export function chatSections({
  spaces,
  query,
  filter,
  currentSpaceId,
  cardChats,
  now,
}: {
  spaces: readonly Space[];
  query: string;
  filter: ChatFilter;
  currentSpaceId: string | null;
  /** The bots and groups with a card this person can answer. */
  cardChats: ReadonlySet<string>;
  now: number;
}): ChatSection[] {
  const byId = new Map(spaces.map((space) => [space.id, space]));
  const seen = new Set<string>();
  const sections: ChatSection[] = [];
  const pinned: ChatRow[] = [];
  const latest: ChatRow[] = [];
  for (const group of sidebarGroupsForSpaces(spaces, query.trim(), undefined, now)) {
    const space = byId.get(group.spaceId);
    const rows: ChatRow[] = [];
    for (const item of group.bots) {
      const key = `${item.kind}:${item.chat.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const waiting =
        cardChats.has(item.chat.id) ||
        (item.kind === "bot" && waitsFor(item.chat, space) === "you");
      rows.push({
        ...item,
        key,
        space: spaces.length > 1 && group.spaceId !== currentSpaceId ? (space?.name ?? null) : null,
        waiting,
      } as ChatRow);
    }
    if (group.tiles) pinned.push(...rows);
    else if (group.sectionId) {
      const name = space?.botSections.find(({ id }) => id === group.sectionId)?.name ?? null;
      sections.push({ key: group.sectionId, title: name, kind: "section", rows });
    } else latest.push(...rows);
  }
  latest.sort((a, b) => Date.parse(b.chat.updatedAt) - Date.parse(a.chat.updatedAt));
  const all: ChatSection[] = [
    { key: "pinned", title: null, kind: "pinned", rows: pinned },
    ...sections,
    { key: "latest", title: null, kind: "latest", rows: latest },
  ];
  if (!filter && !query.trim()) return all.filter(({ rows }) => rows.length > 0);
  const kept = all
    .flatMap(({ rows }) => rows)
    .filter((row) =>
      filter === "waiting"
        ? row.waiting
        : filter === "unread"
          ? row.chat.unread
          : filter === "groups"
            ? row.kind === "group"
            : true,
    );
  return kept.length > 0 ? [{ key: "found", title: null, kind: "latest", rows: kept }] : [];
}
