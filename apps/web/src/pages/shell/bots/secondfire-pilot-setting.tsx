import { Trans, useLingui } from "@lingui/react/macro";
import type { Bot } from "@rakazo/contracts";
import {
  pilotDetail,
  pilotLabel,
  pilotNotice,
  pilotProviderName,
} from "@rakazo/i18n/secondfire-pilot";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useState } from "react";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { showPilotStop } from "../../../components/computers/secondfire-pilot";
import { useSave, useSpaceQueries } from "../../../lib/query/query";
import { useMemberLimits } from "../../../lib/spaces/space-policy";
import { SwitchRow } from "./bot-settings-sections";

/** Pilot's switch in a bot's settings, for whoever manages the bot where Pilot is offered. */
export function SecondfirePilotSetting({ bot }: { bot: Bot }) {
  const { t } = useLingui();
  const id = useId();
  const [asking, setAsking] = useState(false);
  const queries = useSpaceQueries();
  const read = queries.pilot.get.queryOptions({ input: { botId: bot.id } });
  const { data: pilot, refetch } = useQuery(read);
  const locked = useMemberLimits().model;
  const provider = pilotProviderName({
    bot,
    locked,
    me: useQuery(queries.me.queryOptions()).data,
    catalog: useQuery(queries.models.list.queryOptions()).data,
    credentials: useQuery(queries.models.credentials.queryOptions()).data,
  });
  // The computer Pilot needs is chosen in the same settings.
  useEffect(() => {
    void refetch();
  }, [bot.updatedAt, refetch]);
  const change = useSave({
    save: (on: boolean, rpc) => rpc.pilot.set({ botId: bot.id, on }),
    stale: [read.queryKey],
    failed: t`Could not change Pilot`,
    onSaved: ({ stop }) => showPilotStop(stop),
  });
  if (!pilot || !(pilot.admitted || pilot.on)) return null;
  return (
    <>
      <SwitchRow
        id={id}
        label={
          <span>
            {pilotLabel()}
            <span className="block text-body-sm text-muted-foreground">
              {pilotDetail(pilot, bot.computerMode === "dedicated")}
            </span>
          </span>
        }
        checked={pilot.on}
        disabled={change.pending || (!pilot.on && !(pilot.admitted && pilot.ownComputer))}
        onChange={(on) => (on ? setAsking(true) : change.run(false))}
      />
      {asking ? (
        <ConfirmDialog
          variant="default"
          title={<Trans>Turn on Pilot?</Trans>}
          description={pilotNotice(provider)}
          confirmLabel={<Trans>Turn on</Trans>}
          onCancel={() => setAsking(false)}
          onConfirm={() => {
            setAsking(false);
            change.run(true);
          }}
        />
      ) : null}
    </>
  );
}
