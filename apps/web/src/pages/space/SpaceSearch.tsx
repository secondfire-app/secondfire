import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import type { Bot, SearchHit } from "@rakazo/contracts";
import { searchHitListKey } from "@rakazo/core";
import { BotAvatar, Button, ContextMenuTrigger } from "@rakazo/ui-web";
import { Fragment } from "react";
import type { ChatMenuState, ChatMenuTarget } from "../shell/chat/chat-context-menu";
import { ChatMenu } from "../shell/chat/chat-context-menu";

export function SpaceSearchResults({
  hits,
  loading,
  error,
  onRetry,
  onSelect,
  chatMenu,
  bots,
}: {
  hits: SearchHit[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onSelect: (hit: SearchHit) => void;
  /** Gives bot and group results the roster's right-click menu. */
  chatMenu?: ChatMenuState;
  /** Koala: the space's agents, so a result shows its agent's koala (comparison, point 7). */
  bots?: Bot[];
}) {
  // Loading and empty share one status region, so its text change is announced.
  if (loading) {
    return (
      <div role="status" className="px-3 py-4 text-body text-muted-foreground">
        <Trans>Searching…</Trans>
      </div>
    );
  }
  if (error) {
    return (
      <div className="px-3 py-4">
        <p role="alert" className="text-body text-destructive">
          {error}
        </p>
        <Button type="button" variant="secondary" size="sm" className="mt-2" onClick={onRetry}>
          <Trans>Try again</Trans>
        </Button>
      </div>
    );
  }
  if (!hits.length) {
    return (
      <div role="status" className="px-3 py-4 text-body text-muted-foreground">
        <Trans>No results</Trans>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-0.5">
      {hits.map((hit) => {
        const key = searchHitListKey(hit);
        const bot =
          hit.botId && !hit.groupId ? bots?.find((entry) => entry.id === hit.botId) : undefined;
        // Koala, comparison v3 ritocco 22: before the words found, «You:» when the person wrote
        // them; the chat's name only where the title does not already say it.
        const place = hit.groupName ?? hit.botName;
        const from = hit.fromYou ? t`You:` : place && place !== hit.title ? place : null;
        const row = (
          <button
            type="button"
            onClick={() => onSelect(hit)}
            data-koala-search-hit=""
            className="flex items-center gap-3 rounded-xl px-2.5 py-[11px] text-start hover:bg-sidebar-accent"
          >
            {bot ? (
              <BotAvatar
                avatarSet={bot.avatarSet}
                koalaAppearance={bot.koalaAppearance}
                color={bot.color}
                identity={bot.id}
                size={36}
              />
            ) : null}
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate text-body-lg font-medium text-foreground" dir="auto">
                  {hit.title}
                </span>
                <span
                  data-koala-search-kind=""
                  className="shrink-0 text-label uppercase tracking-wide text-muted-foreground/80"
                >
                  {searchKindLabel(hit)}
                </span>
              </div>
              <div
                className="mt-0.5 flex min-w-0 gap-2 text-body-sm text-muted-foreground"
                dir="auto"
              >
                {from ? (
                  <span
                    data-koala-search-from=""
                    className="max-w-[40%] shrink-0 truncate text-foreground/75"
                  >
                    {from}
                  </span>
                ) : null}
                <span className="truncate">{hit.snippet}</span>
              </div>
            </div>
          </button>
        );
        const chat = searchHitChat(hit);
        if (!chatMenu || !chat || !chatMenu.has(chat)) return <Fragment key={key}>{row}</Fragment>;
        return (
          <ChatMenu key={key} target={chat} state={chatMenu}>
            <ContextMenuTrigger
              render={row}
              // Focus the result so closing the menu returns focus here.
              onContextMenu={(event) => event.currentTarget.focus()}
            />
          </ChatMenu>
        );
      })}
    </div>
  );
}

function searchHitChat(hit: SearchHit): ChatMenuTarget | null {
  if (hit.kind !== "conversation") return null;
  if (hit.groupId) return { kind: "group", id: hit.groupId };
  return hit.botId ? { kind: "bot", id: hit.botId } : null;
}

function searchKindLabel(hit: SearchHit): string {
  switch (hit.kind) {
    case "conversation":
      return hit.groupId ? t`Group` : t`Bot`;
    case "message":
      return t`Message`;
    case "file":
      return t`File`;
    case "link":
      return t`Link`;
    case "routine":
      return t`Routine`;
  }
}
