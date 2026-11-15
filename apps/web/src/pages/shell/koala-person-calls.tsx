import { useLingui } from "@lingui/react/macro";
import type { PersonCall, ThreadSnapshot } from "@rakazo/contracts";
import type { ComposerMention } from "@rakazo/core";
import { useQueries, useQuery } from "@tanstack/react-query";
import type { ComponentProps, ReactNode } from "react";
import { createContext, useContext, useEffect, useMemo } from "react";
import { queryClient } from "../../lib/query";
import type { RpcClient } from "../../lib/rpc";
import { rpcForSpace } from "../../lib/rpc";
import { PersonCallIndicator, PersonCallText } from "./koala-person-call-view";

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

/** One batch per visible message page and per space; cache keys include the signed-in identity. */
export function PersonCallsProvider({
  userId,
  spaceId,
  snapshot,
  spaces,
  revision,
  children,
}: {
  userId?: string;
  spaceId: string | null;
  snapshot: ThreadSnapshot | null;
  spaces: string[];
  revision: string;
  children: ReactNode;
}) {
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
  const spaceIds = [...new Set(spaces)].sort();
  const unread = useQueries({
    queries: spaceIds.map((id) => ({
      queryKey: ["koala-person-calls", userId, id, "unread"],
      enabled: Boolean(userId),
      queryFn: () => rpcForSpace(id).personCalls.unread(),
      refetchInterval: 30_000,
    })),
  });
  useEffect(() => {
    void queryClient.invalidateQueries({ queryKey: ["koala-person-calls", userId] });
  }, [userId, revision]);
  const value = {
    calls: rows.flatMap((row) => row.data ?? []),
    unread: new Set(
      unread.flatMap((row, index) =>
        (row.data ?? []).map((call) =>
          chatKey(spaceIds[index]!, call.groupId ? "group" : "bot", (call.groupId ?? call.botId)!),
        ),
      ),
    ),
  };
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
