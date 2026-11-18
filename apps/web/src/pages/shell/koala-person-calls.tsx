import { useLingui } from "@lingui/react/macro";
import type { PersonCall, PersonCallChat, ThreadSnapshot } from "@rakazo/contracts";
import type { ComposerMention } from "@rakazo/core";
import type { UseQueryResult } from "@tanstack/react-query";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ComponentProps, ReactNode } from "react";
import { createContext, useCallback, useContext, useEffect, useMemo } from "react";
import type { RpcClient } from "../../lib/query/rpc";
import { rpcForSpace } from "../../lib/query/rpc";
import { personCallIndexKey } from "./koala-person-call-cache";
import {
  COMPOSER_PEOPLE_KEY,
  PersonCallIndicator,
  PersonCallText,
  setComposerPeopleScope,
} from "./koala-person-call-view";
import type { SidebarRoster } from "./sidebar/sidebar-roster";

export function useComposerPeople(rpc: RpcClient, spaceId?: string | null, userId?: string) {
  const { t } = useLingui();
  const client = useQueryClient();
  const queryKey = [COMPOSER_PEOPLE_KEY, userId, spaceId];
  const queryFn = () => rpc.spaces.members.list({ spaceId: spaceId! });
  const membersQuery = useQuery({
    queryKey,
    enabled: false,
    queryFn,
    staleTime: 300_000,
  });
  // The `@` menu reports a failed load of these people only, not of another company's.
  useEffect(() => setComposerPeopleScope(userId, spaceId), [userId, spaceId]);
  const members = membersQuery.isError ? undefined : membersQuery.data?.members;
  const people = useMemo(
    () =>
      (members ?? []).map((person) => ({
        ...person,
        name: person.name.trim() || t({ id: "koala.person", message: "Person" }),
      })),
    [members, t],
  );
  const loadPeople = useCallback(async () => {
    if (!userId || !spaceId) return;
    await client
      .fetchQuery({
        queryKey: [COMPOSER_PEOPLE_KEY, userId, spaceId],
        queryFn: () => rpc.spaces.members.list({ spaceId }),
        staleTime: 300_000,
      })
      .catch((error) =>
        console.warn("Could not load space members. Will retry the next time @ is opened.", error),
      );
  }, [client, rpc, spaceId, userId]);
  return { people, loadPeople };
}

export function PersonMentionAvatar({ mention, size }: { mention: ComposerMention; size: number }) {
  return mention.image ? (
    <img
      src={mention.image}
      alt=""
      className="shrink-0 rounded-full object-cover"
      style={{ width: size, height: size }}
    />
  ) : (
    <span
      aria-hidden
      // leading-none: the inherited line height is taller than a small disc and pushed the letter off its centre.
      className="inline-grid shrink-0 place-items-center overflow-hidden rounded-full bg-accent text-center font-medium leading-none text-foreground"
      style={{ width: size, height: size, fontSize: size < 16 ? 8 : Math.max(9, size - 5) }}
    >
      {mention.name.slice(0, 1).toUpperCase()}
    </span>
  );
}

export const PersonCallsContext = createContext<{ calls: PersonCall[]; unread: Set<string> }>({
  calls: [],
  unread: new Set(),
});
const chatKey = (spaceId: string, kind: string, id: string) => `${spaceId}:${kind}:${id}`;

type PersonCallsValue = { calls: PersonCall[]; unread: Set<string> };

const combineCalls = (rows: UseQueryResult<PersonCall[]>[]) =>
  rows.flatMap((row) => row.data ?? []);

/** One index per space; only chats with saved calls load decorations. Refreshes come only from the roster stream, never shell renders or timers. */
export function usePersonCallsData({
  userId,
  spaceId,
  snapshot,
  roster,
}: {
  userId?: string;
  spaceId: string | null;
  snapshot: ThreadSnapshot | null;
  roster: ComponentProps<typeof SidebarRoster>["sidebarGroups"];
}): PersonCallsValue {
  const spacesKey = JSON.stringify(
    [
      ...new Set([...roster.map((section) => section.spaceId), ...(spaceId ? [spaceId] : [])]),
    ].sort(),
  );
  const spaces = useMemo(() => JSON.parse(spacesKey) as string[], [spacesKey]);
  const combineIndex = useCallback(
    (rows: UseQueryResult<PersonCallChat[]>[]) =>
      rows.flatMap((row, index) =>
        (row.data ?? []).map((chat) => ({ ...chat, spaceId: spaces[index]! })),
      ),
    [spaces],
  );
  const index = useQueries({
    queries: spaces.map((id) => ({
      queryKey: personCallIndexKey(userId, id),
      enabled: Boolean(userId),
      queryFn: () => rpcForSpace(id).personCalls.unread({}),
      staleTime: Infinity,
    })),
    combine: combineIndex,
  });
  const current = index.find(
    (chat) => chat.spaceId === spaceId && chat.threadId === snapshot?.threadId,
  );
  const ids = current
    ? snapshot!.messages.filter((message) => message.role === "user").map((message) => message.id)
    : [];
  const chunks: string[][] = [];
  for (let offset = 0; offset < ids.length; offset += 200)
    chunks.push(ids.slice(offset, offset + 200));
  const calls = useQueries({
    queries: chunks.map((messageIds) => ({
      queryKey: [
        "koala-person-calls",
        userId,
        spaceId,
        current!.threadId,
        current!.revision,
        messageIds,
      ],
      enabled: Boolean(userId),
      staleTime: Infinity,
      queryFn: () =>
        rpcForSpace(spaceId!).personCalls.list({ threadId: current!.threadId, messageIds }),
    })),
    combine: combineCalls,
  });
  const unreadChats = new Set(
    roster.flatMap((section) =>
      section.bots
        .filter((item) => item.chat.unread)
        .map((item) => chatKey(section.spaceId, item.kind, item.chat.id)),
    ),
  );
  const unreadKey = JSON.stringify(
    index
      .filter((chat) => chat.unread)
      .map((chat) =>
        chatKey(chat.spaceId, chat.groupId ? "group" : "bot", (chat.groupId ?? chat.botId)!),
      )
      .filter((key) => unreadChats.has(key))
      .sort(),
  );
  const unread = useMemo(() => new Set<string>(JSON.parse(unreadKey)), [unreadKey]);
  return useMemo(() => ({ calls, unread }), [calls, unread]);
}

export function PersonCallsProvider({
  value,
  children,
}: {
  value: PersonCallsValue;
  children: ReactNode;
}) {
  return <PersonCallsContext.Provider value={value}>{children}</PersonCallsContext.Provider>;
}

export function SavedPersonCallText({
  messageId,
  ...props
}: Omit<ComponentProps<typeof PersonCallText>, "calls"> & { messageId: string }) {
  const { calls } = useContext(PersonCallsContext);
  return <PersonCallText {...props} calls={calls.filter((call) => call.messageId === messageId)} />;
}

export function SavedPersonCallIndicator({
  spaceId,
  kind,
  id,
  children,
  ...props
}: Omit<ComponentProps<typeof PersonCallIndicator>, "hasCall"> & {
  spaceId: string;
  kind: string;
  id: string;
  children?: ReactNode;
}) {
  const { unread } = useContext(PersonCallsContext);
  if (!props.unread) return null;
  return unread.has(chatKey(spaceId, kind, id)) ? (
    <PersonCallIndicator {...props} hasCall />
  ) : (
    (children ?? null)
  );
}
