import { Trans, useLingui } from "@lingui/react/macro";
import type { Bot, SecondfirePilot } from "@secondfire/contracts";
import { errorCode } from "@secondfire/core";
import { pilotDetail, pilotLabel, pilotNotice } from "@secondfire/i18n/secondfire-pilot";
import { Field, FieldDescription, FieldLabel, Switch } from "@secondfire/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useState } from "react";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import {
  PilotRestart,
  PilotUntold,
  showPilotStop,
} from "../../../components/computers/secondfire-pilot";
import { useSave, useSpaceQueries } from "../../../lib/query/query";

/** Pilot's switch in a bot's settings, for whoever manages the bot where Pilot is offered. */
export function SecondfirePilotSetting({
  bot,
  saved,
}: {
  bot: Bot;
  /** Settles once the panel's own changes, the model's included, are stored. */
  saved: () => Promise<void>;
}) {
  const { t } = useLingui();
  const id = useId();
  const [asking, setAsking] = useState<SecondfirePilot["receivers"] | null>(null);
  const read = useSpaceQueries().pilot.get.queryOptions({ input: { botId: bot.id } });
  const { data: pilot, refetch } = useQuery(read);
  // The computer Pilot needs and the model it uses are chosen in the same settings.
  useEffect(() => {
    void refetch();
  }, [bot.updatedAt, refetch]);
  const failed = t`Could not change Pilot`;
  // The notice names who the stored models reach, so a pending choice is stored first.
  const ask = useSave({
    save: async (_, rpc) => {
      await saved();
      return rpc.pilot.get({ botId: bot.id });
    },
    failed,
    onSaved: ({ receivers }) => setAsking(receivers),
  });
  const change = useSave({
    save: (receivers: SecondfirePilot["receivers"] | null, rpc) =>
      rpc.pilot.set({
        botId: bot.id,
        on: receivers !== null,
        ...(receivers && { receivers: receivers.map(({ key }) => key) }),
      }),
    stale: [read.queryKey],
    failed,
    onSaved: ({ stop }) => showPilotStop(stop),
    onFailed: (error) => {
      if (errorCode(error) === "secondfire_pilot_receivers") ask.run();
    },
  });
  if (!pilot || !(pilot.admitted || pilot.on || pilot.unconfirmedComputerId)) return null;
  const { unconfirmedComputerId: computerId } = pilot;
  return (
    <>
      <Field orientation="horizontal" className="min-h-12 justify-between gap-3 py-2">
        <div className="min-w-0">
          <FieldLabel htmlFor={id} className="cursor-pointer font-normal text-foreground">
            {pilotLabel()}
          </FieldLabel>
          <FieldDescription id={`${id}-detail`} className="mt-0.5 text-body-sm">
            {pilotDetail(pilot, bot.computerMode === "dedicated")}
          </FieldDescription>
        </div>
        <Switch
          id={id}
          aria-describedby={`${id}-detail`}
          checked={pilot.on}
          disabled={
            ask.pending || change.pending || (!pilot.on && !(pilot.admitted && pilot.ownComputer))
          }
          onCheckedChange={(on) => (on ? ask.run() : change.run(null))}
        />
      </Field>
      {computerId ? (
        <div className="pb-3">
          <PilotRestart botId={bot.id} name={bot.name} computerId={computerId} />
        </div>
      ) : null}
      {pilot.on && pilot.receivers.some(({ told }) => !told) ? (
        <div className="pb-3">
          <PilotUntold botId={bot.id} name={bot.name} manager receivers={pilot.receivers} />
        </div>
      ) : null}
      {asking ? (
        <ConfirmDialog
          variant="default"
          title={<Trans>Turn on Pilot?</Trans>}
          description={pilotNotice(asking)}
          confirmLabel={<Trans>Turn on</Trans>}
          onCancel={() => setAsking(null)}
          onConfirm={() => {
            setAsking(null);
            change.run(asking);
          }}
        />
      ) : null}
    </>
  );
}
