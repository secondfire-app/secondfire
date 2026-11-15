import { useLingui } from "@lingui/react/macro";
import type { PersonCall, ThreadSnapshot } from "@rakazo/contracts";
import type { ComposerMention } from "@rakazo/core";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ComponentProps, ReactNode } from "react";
import { createContext, useContext, useEffect, useMemo, useRef } from "react";
import type { RpcClient } from "../../lib/rpc";
import { rpcForSpace } from "../../lib/rpc";
import { PersonCallIndicator, PersonCallText } from "./koala-person-call-view";
import type { SidebarRoster } from "./sidebar-roster";

export function useComposerPeople(rpc: RpcClient, spaceId?: string | null, userId?: string) {
  const { t } = useLingui();
  const members = useQuery({
    queryKey: ["koala-composer-people", userId, spaceId],
    enabled: Boolean(userId && spaceId),
    queryFn: () => rpc.spaces.members.list({ spaceId: spaceId! }),
    staleTime: 30_000,
  }).data?.members;
  return useMemo(
    () =>
      (members ?? []).map((person) => ({
        ...person,
        name: person.name.trim() || t({ id: "koala.person", message: "Persona" }),
      })),
    [members, t],
  );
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
      className="inline-grid shrink-0 place-items-center rounded-full bg-accent text-foreground"
      style={{ width: size, height: size, fontSize: Math.max(9, size - 5) }}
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

/** Realtime roster timestamps change only the corresponding chat's unread query. No polling. */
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
  const queryClient = useQueryClient();
  const ids =
    snapshot?.messages.filter((message) => message.role === "user").map((message) => message.id) ??
    [];
  const chunks: string[][] = [];
  for (let index = 0; index < ids.length; index += 200) chunks.push(ids.slice(index, index + 200));
  const rows = useQueries({
    queries: chunks.map((messageIds) => ({
      queryKey: ["koala-person-calls", userId, spaceId, snapshot?.threadId, messageIds],
      enabled: Boolean(userId && spaceId && snapshot),
      queryFn: () =>
        rpcForSpace(spaceId!).personCalls.list({ threadId: snapshot!.threadId, messageIds }),
    })),
  });
  const chats = roster.flatMap((section) =>
    section.bots
      .filter((item) => item.chat.unread)
      .map((item) => ({
        spaceId: section.spaceId,
        kind: item.kind,
        id: item.chat.id,
        updatedAt: item.chat.updatedAt,
      })),
  );
  const unread = useQueries({
    queries: chats.map((chat) => ({
      queryKey: [
        "koala-person-call-unread",
        userId,
        chat.spaceId,
        chat.kind,
        chat.id,
        chat.updatedAt,
      ],
      enabled: Boolean(userId),
      queryFn: () =>
        rpcForSpace(chat.spaceId).personCalls.unread({ target: { kind: chat.kind, id: chat.id } }),
    })),
  });
  const previous = useRef<typeof chats>([]);
  useEffect(() => {
    const current = new Set(chats.map((chat) => chatKey(chat.spaceId, chat.kind, chat.id)));
    for (const chat of previous.current) {
      if (!current.has(chatKey(chat.spaceId, chat.kind, chat.id)))
        queryClient.removeQueries({
          queryKey: ["koala-person-call-unread", userId, chat.spaceId, chat.kind, chat.id],
        });
    }
    previous.current = chats;
  }, [chats, queryClient, userId]);
  return {
    calls: rows.flatMap((row) => row.data ?? []),
    unread: new Set(
      unread.flatMap((row, index) =>
        row.data?.length
          ? [chatKey(chats[index]!.spaceId, chats[index]!.kind, chats[index]!.id)]
          : [],
      ),
    ),
  };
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
  ...props
}: Omit<ComponentProps<typeof PersonCallIndicator>, "hasCall"> & {
  spaceId: string;
  kind: string;
  id: string;
}) {
  const { unread } = useContext(PersonCallsContext);
  return <PersonCallIndicator {...props} hasCall={unread.has(chatKey(spaceId, kind, id))} />;
}
