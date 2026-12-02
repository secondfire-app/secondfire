import type { Bot, KoalaChatSummary } from "@rakazo/contracts";
import { BOT_COLORS } from "@rakazo/contracts";
import { useQuery } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { SpaceQueries } from "../../lib/query/query";
import { queryClient } from "../../lib/query/query";
import type { RpcClient } from "../../lib/query/rpc";
import { koalaChatQueryKeyMatches } from "./koala-chats-rpc";

/** The chat whose Share sheet opens once the chat is open (see koalaShareChatWhenOpen). */
let pendingShare: string | null = null;
/** Koala fork, chat nella barra: «Condividi» from the sidebar, before the chat is open. */
export function koalaShareChatWhenOpen(threadId: string) {
  pendingShare = threadId;
}

export function useKoalaChats(input: {
  rpc: RpcClient;
  queries: SpaceQueries;
  enabled: boolean;
  botId?: string;
  threadId?: string;
  onSelect: (botId: string, threadId: string) => void;
  onExit: () => void;
  onRevoked: () => void;
}) {
  const { rpc, queries } = input;
  const list = useQuery(
    queries.koalaChats.list.queryOptions({ input: {}, enabled: input.enabled, staleTime: 0 }),
  );
  const guestNotices = useQuery(
    queries.koalaChats.guestNotices.queryOptions({
      input: {},
      enabled: input.enabled,
      staleTime: 0,
    }),
  );
  const sharing = useQuery(
    queries.koalaChats.sharing.queryOptions({
      input: { threadId: input.threadId ?? "" },
      enabled: input.enabled && Boolean(input.threadId),
      staleTime: 0,
      retry: false,
    }),
  );
  const traces = useQuery(
    queries.koalaChats.traces.queryOptions({
      input: { threadId: input.threadId ?? "" },
      enabled: input.enabled && Boolean(input.threadId),
      staleTime: 0,
      retry: false,
    }),
  );
  const [revoked, setRevoked] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const [notification, setNotification] = useState<KoalaChatSummary | null>(null);
  const known = useRef<Set<string> | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: queries.koalaChats.key() });
  useEffect(() => {
    const changed = () => {
      void refresh();
    };
    window.addEventListener("koala-access:changed", changed);
    return () => window.removeEventListener("koala-access:changed", changed);
  }, [queries]);
  // Koala fork, barra dell'owner (22/11/2026): a chat the person has just read is read again
  // from the server, so its unread mark and its row among the chats shared with them go.
  const listed = useRef(list.data);
  listed.current = list.data;
  useEffect(() => {
    const read = (event: Event) => {
      const threadId = (event as CustomEvent<{ threadId: string }>).detail.threadId;
      if (listed.current?.chats.some((chat) => chat.threadId === threadId && chat.unread))
        void refresh();
    };
    window.addEventListener("koala-chats:read", read);
    return () => window.removeEventListener("koala-chats:read", read);
  }, [queries]);
  useEffect(() => {
    if (!list.data) return;
    const fresh = list.data.chats.find(
      (chat) =>
        !chat.owned &&
        !chat.oversight &&
        chat.unread &&
        known.current &&
        !known.current.has(chat.threadId),
    );
    if (fresh) setNotification(fresh);
    known.current = new Set(list.data.chats.map((chat) => chat.threadId));
  }, [list.data]);
  useEffect(() => {
    setSheet(false);
  }, [input.threadId]);
  // Koala fork, chat nella barra: «Condividi» on a chat in the sidebar opens it, then its sheet.
  useEffect(() => {
    if (!input.threadId || pendingShare !== input.threadId) return;
    const listed = list.data?.chats.find((entry) => entry.threadId === input.threadId);
    if (!listed) return;
    pendingShare = null;
    if (listed.owned) setSheet(true);
  }, [input.threadId, list.data]);
  const chat =
    sharing.data?.chat ?? list.data?.chats.find((chat) => chat.threadId === input.threadId);
  const removed = Boolean(
    input.threadId &&
      (revoked === input.threadId ||
        (sharing.isError && "code" in sharing.error && sharing.error.code === "NOT_FOUND")),
  );
  useEffect(() => {
    const denied = (event: Event) => {
      const threadId = (event as CustomEvent<{ threadId: string }>).detail.threadId;
      queryClient.removeQueries({
        predicate: (query) => koalaChatQueryKeyMatches(query.queryKey, threadId),
      });
      if (threadId === input.threadId) setRevoked(threadId);
    };
    const proposal = (event: Event) => {
      if (
        (event as CustomEvent<{ threadId: string }>).detail.threadId === input.threadId &&
        chat?.owned
      )
        setSheet(true);
    };
    window.addEventListener("koala-chats:revoked", denied);
    window.addEventListener("koala-chats:share-proposal", proposal);
    return () => {
      window.removeEventListener("koala-chats:revoked", denied);
      window.removeEventListener("koala-chats:share-proposal", proposal);
    };
  }, [input.threadId, chat?.owned]);
  useEffect(() => {
    if (removed) {
      input.onRevoked();
      setSheet(false);
    }
  }, [removed]);

  // Koala fork, Officina (23/11/2026): a chat Johnny follows is a table, and a table is shown in
  // one place only, the section at the top of the sidebar. The list every other reader takes
  // (an agent's chats and their count, «Condivise con me», the pinned ones, the sections) is
  // split here, once: `list` without the tables, `tables` apart. An archived table stays in the
  // archive with the other chats. What happens above (the open chat, the unread marks, the
  // notice of a new shared chat) reads the whole list.
  const tables = useMemo(() => (list.data?.chats ?? []).filter(koalaShownAsTable), [list.data]);
  const others = useMemo(
    () =>
      list.data
        ? { ...list.data, chats: list.data.chats.filter((chat) => !koalaShownAsTable(chat)) }
        : undefined,
    [list.data],
  );
  return {
    ...input,
    list: { ...list, data: others } as typeof list,
    tables,
    guestNotices,
    sharing,
    traces,
    chat,
    removed,
    sheet,
    setSheet,
    notification,
    setNotification,
    refresh,
    create: async (botId: string) => {
      const chat = await rpc.koalaChats.create({ botId, clientNonce: crypto.randomUUID() });
      await refresh();
      input.onSelect(botId, chat.threadId);
    },
    select: (chat: KoalaChatSummary) => input.onSelect(chat.botId, chat.threadId),
    /** Koala fork, team: a new chat with a team, opened on its leader. */
    createTeamChat: async (teamId: string) => {
      const chat = await rpc.koalaChats.createTeamChat({
        teamId,
        clientNonce: crypto.randomUUID(),
      });
      await refresh();
      input.onSelect(chat.botId, chat.threadId);
    },
  };
}
/** A table has its own section; once archived it is in the archive, as any chat. */
export function koalaShownAsTable(chat: KoalaChatSummary): boolean {
  return chat.table === true && !chat.archived;
}

export type KoalaChatsState = ReturnType<typeof useKoalaChats>;
export const KoalaChatsContext = createContext<KoalaChatsState | null>(null);
export const useKoalaChatsContext = () => useContext(KoalaChatsContext);

export function koalaRetainedSelectedBot(
  state: KoalaChatsState,
  spaceId: string | null,
  botId?: string,
) {
  const agent = state.list.data?.agents.find((agent) => agent.id === botId && !agent.canCreate);
  const chat = state.list.data?.chats.find((chat) => chat.botId === agent?.id && chat.owned);
  return agent && chat && spaceId ? koalaRetainedChatBot(agent, chat, spaceId) : undefined;
}

/** A lost agent contributes only its name and the owner's retained chat to the old shell shape. */
export function koalaRetainedChatBot(
  agent: { id: string; name: string },
  chat: KoalaChatSummary,
  spaceId: string,
): Bot {
  return {
    id: agent.id,
    spaceId,
    name: agent.name,
    title: "",
    description: "",
    instructions: "",
    color: BOT_COLORS[0]!,
    notifyOnFinish: false,
    pinned: false,
    sectionId: null,
    archivedAt: null,
    unread: chat.unread,
    parentBotId: null,
    memoryScope: null,
    threadId: chat.threadId,
    preview: "",
    status: "idle",
    runErrorId: null,
    computerMode: "team",
    updatedAt: chat.updatedAt,
    createdAt: chat.updatedAt,
    voiceId: null,
    autoSpeak: false,
    modelProvider: null,
    modelId: null,
    thinkingLevel: null,
    teamChatAmbientEnabled: false,
    teamChatRules: "",
    fleetManagement: false,
    replyMode: "chat",
    disabledBuiltinTools: [],
    webhookConfigured: false,
    spawnKey: null,
  };
}
