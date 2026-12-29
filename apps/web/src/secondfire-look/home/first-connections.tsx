import type { Bot, HomeSources } from "@secondfire/contracts";
import { suggestedTrade } from "@secondfire/core";
import { skipToken, useQuery } from "@tanstack/react-query";
import { Suspense, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { lazyOverlay } from "../../components/ErrorBoundary";
import { useLab } from "../../lib/use-lab";
import { useLookQueries } from "../look-reads";

const MeetingsDialog = lazyOverlay(() =>
  import("../../pages/shell/meetings/meetings-dialog").then((module) => module.default),
);

const refresh = {
  retry: false,
  refetchOnWindowFocus: "always",
  refetchOnReconnect: "always",
} as const;
const addressSchema = z.email();

/** Only local setup. The first visit must not fetch events, messages or a provider catalog. */
export function useFirstConnections(bot: Bot | undefined, checklist: boolean, first: boolean) {
  const queries = useLookQueries();
  const trade = bot && first ? suggestedTrade(bot.name, bot.description) : undefined;
  const usesMail = trade === "envelope" || trade === "calculator" || trade === "price-tag";
  const checkApps = usesMail || trade === "calendar";
  const mail = useLab("mail") && (checklist || usesMail);
  const calendar = useLab("calendar") && checklist;
  const [dialog, show] = useState<"calendar" | "meetings" | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const previous = useRef(false);
  useEffect(() => {
    if (previous.current && !dialog) (title.current ?? panel.current)?.focus();
    previous.current = !!dialog;
  }, [dialog]);
  const boxes = useQuery({
    ...queries.mail.mailboxes.queryOptions(),
    ...refresh,
    enabled: mail,
  });
  const status = useQuery({
    ...queries.meetingCalendar.status.queryOptions({
      input: bot ? { botId: bot.id, includeConnection: true } : skipToken,
    }),
    ...refresh,
    enabled: calendar,
  });
  const apps = useQuery({
    ...queries.dashboard.homeSources.queryOptions({ input: bot ? { botId: bot.id } : skipToken }),
    ...refresh,
    enabled: checkApps,
  });
  // Keep the last confirmed row through a failed refresh. An explicit disconnection replaces it.
  const address =
    mail && bot
      ? addressSchema.safeParse(boxes.data?.find((box) => box.botId === bot.id)?.address).data
      : undefined;
  const connected = calendar && status.data?.available ? status.data.connected : undefined;
  const waiting = (mail && boxes.isLoading) || (calendar && status.isLoading);
  const sources: HomeSources | null =
    (usesMail && mail && boxes.isLoading) || (checkApps && apps.isLoading)
      ? null
      : {
          mail: !!address || !!(checkApps && apps.data?.mail),
          // A meeting invitation connection cannot read the person's appointments.
          calendar: !!(checkApps && apps.data?.calendar),
          invoices: !!(checkApps && apps.data?.invoices),
        };
  return {
    address: checklist ? address : undefined,
    connected,
    sources,
    waiting: checklist && waiting,
    panel,
    title,
    open: () => show(connected ? "meetings" : "calendar"),
    dialog:
      dialog && bot ? (
        <Suspense fallback={null}>
          <MeetingsDialog
            bot={bot}
            showCalendar={dialog === "calendar"}
            onToggleCalendar={() => show(dialog === "calendar" ? "meetings" : "calendar")}
            onClose={() => {
              show(null);
              void status.refetch();
            }}
          />
        </Suspense>
      ) : null,
  };
}
