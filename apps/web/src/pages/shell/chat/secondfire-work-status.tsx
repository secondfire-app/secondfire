import { useLingui } from "@lingui/react/macro";
import { pickWorkStatus } from "@secondfire/secondfire-brand/work-continuity";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { DependencyList, RefObject } from "react";
import { useEffect, useEffectEvent, useLayoutEffect, useRef } from "react";
import { useSpaceQueries } from "../../../lib/query/query";
import { useChatFileLayout } from "../../../secondfire-look/chat-files";

type WorkStatusProps = {
  botId: string;
  revision: string;
  threadId: string;
};

function useWorkStatusLabel({ botId, revision, threadId }: WorkStatusProps) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const list = queries.scratchpad.list.queryOptions({ input: { botId } });
  const items = useQuery(list).data;
  const queryKey = useRef(list.queryKey);
  queryKey.current = list.queryKey;
  useEffect(() => {
    void queryClient.invalidateQueries({ queryKey: queryKey.current });
  }, [botId, queryClient, revision]);
  const status = pickWorkStatus(items ?? [], threadId);
  if (!status) return null;
  // Keep these templates in this function. A helper that receives `t` compiles to an empty string.
  const title = status.title;
  const name = status.phase === "waiting_bot" ? status.peer : "";
  return status.phase === "in_progress"
    ? status.stopReason
      ? t`Paused at limit: ${title}`
      : t`At work: ${title}`
    : status.phase === "waiting_user"
      ? t`Waiting for you`
      : name
        ? t`Waiting for ${name}`
        : t`Waiting for another agent`;
}

/** Leave the live region mounted between updates without reserving space for an empty status. */
export function SecondfireWorkStatus(props: WorkStatusProps) {
  const label = useWorkStatusLabel(props);
  return (
    <p
      role="status"
      aria-live="polite"
      data-testid="work-status"
      title={label ?? undefined}
      className="mx-auto -mt-2 mb-2 line-clamp-2 w-full max-w-[60rem] shrink-0 px-3 text-center text-label font-medium text-balance wrap-anywhere text-muted-foreground empty:sr-only md:-mt-3 md:mb-3 print:hidden"
    >
      {label}
    </p>
  );
}

/** Runs the transcript's own alignment as its layout effect, and again when the footer resizes it. */
export function useSecondfireAlignedTranscript(
  scrollRef: RefObject<HTMLElement | null>,
  align: () => void,
  deps: DependencyList,
) {
  useLayoutEffect(align, deps);
  useSecondfireWorkViewport(scrollRef, align);
  useChatFileLayout(scrollRef, align);
}

/** The footer can appear or wrap without a new message. Keep the transcript's own follow rules. */
function useSecondfireWorkViewport(scrollRef: RefObject<HTMLElement | null>, align: () => void) {
  const realign = useEffectEvent(align);
  useLayoutEffect(() => {
    const list = scrollRef.current;
    const column = list?.closest("main");
    if (!list || !column || typeof ResizeObserver === "undefined") return;
    let height = list.clientHeight;
    let hadStatus = false;
    const observer = new ResizeObserver(() => {
      const visible = Boolean(
        column.querySelector(':scope > [data-testid="work-status"]:not(:empty)'),
      );
      if ((visible || hadStatus) && list.clientHeight !== height) realign();
      hadStatus = visible;
      height = list.clientHeight;
    });
    observer.observe(list);
    return () => observer.disconnect();
  }, [scrollRef]);
}
