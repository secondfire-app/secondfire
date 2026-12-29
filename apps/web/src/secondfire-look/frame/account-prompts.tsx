import { useQuery } from "@tanstack/react-query";
import type { SpaceQueries } from "../../lib/query/query";
import { rpc } from "../../lib/query/rpc";
import { HostComputerPrompt } from "../../pages/shell/host-computer-prompt";
import { TimezonePrompt, withSavedTimezone } from "../../pages/shell/timezone-prompt";
import { useReportedUiLocale } from "../../pages/shell/use-reported-ui-locale";
import { updateMe } from "../look-reads";

/**
 * What the chats settle with an account wherever they are open: its language, its time zone and
 * the computer its bots run on. A person who stays on the other pages is asked the same.
 */
export function AccountPrompts({ queries }: { queries: SpaceQueries }) {
  const read = useQuery(queries.me.queryOptions());
  // The chats keep the answers in a copy of their own, so what was read before them may be old.
  const me = read.isSuccess && read.isFetchedAfterMount ? read.data : undefined;
  useReportedUiLocale(rpc, me?.locale);
  if (!me) return null;
  return (
    <>
      <HostComputerPrompt initialMe={me} onMeUpdated={(update) => updateMe(queries, update)} />
      <TimezonePrompt
        key={me.userId}
        userId={me.userId}
        timezone={me.timezone}
        onSaved={(saved, adopted) =>
          updateMe(queries, (current) => withSavedTimezone(current, saved, adopted))
        }
      />
    </>
  );
}
