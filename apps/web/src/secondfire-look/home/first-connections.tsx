import type { Bot } from "@secondfire/contracts";
import { useQuery } from "@tanstack/react-query";
import { Suspense, useState } from "react";
import { lazyOverlay } from "../../components/ErrorBoundary";
import { useLab } from "../../lib/use-lab";
import { useLookQueries } from "../look-reads";

const MeetingsDialog = lazyOverlay(() =>
  import("../../pages/shell/meetings/meetings-dialog").then((module) => module.default),
);

/** Check local setup only. Loading a provider's events needs an explicit calendar visit. */
export function useFirstConnections(bot: Bot, enabled: boolean) {
  const queries = useLookQueries();
  const mail = useLab("mail");
  const calendar = useLab("calendar");
  const [dialog, show] = useState<"calendar" | "meetings" | null>(null);
  const boxes = useQuery({
    ...queries.mail.mailboxes.queryOptions(),
    enabled: enabled && mail,
    retry: false,
    refetchOnWindowFocus: "always",
  });
  const status = useQuery({
    ...queries.meetingCalendar.status.queryOptions({
      input: { botId: bot.id, includeConnection: true },
    }),
    enabled: enabled && calendar,
    retry: false,
    refetchOnWindowFocus: "always",
  });
  const address =
    enabled && mail && boxes.isSuccess
      ? boxes.data.find((box) => box.botId === bot.id)?.address
      : undefined;
  const connected =
    enabled && calendar && status.isSuccess && status.data.available
      ? status.data.connected
      : undefined;
  return {
    address,
    connected,
    open: () => show("calendar"),
    dialog:
      dialog && connected !== undefined ? (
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
