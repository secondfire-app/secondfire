import { pilotSitesLabel } from "@secondfire/i18n/secondfire-pilot-turn";
import { useRouter } from "expo-router";
import { rpcQuery } from "../../lib/query/query";
import { useScreenQuery } from "../../lib/query/screen-query";
import { SettingsGroup, SettingsRow } from "./settings-group";

/** Opens the sites that know Pilot. Only when there is one. */
export function SecondfirePilotSitesRow({ botId }: { botId: string }) {
  const router = useRouter();
  const { data: sites } = useScreenQuery(rpcQuery("pilot/signIns", { botId }));
  if (!sites?.length) return null;
  return (
    <SettingsGroup>
      <SettingsRow
        title={pilotSitesLabel()}
        value={String(sites.length)}
        chevron="right"
        onPress={() => router.push({ pathname: "/secondfire-pilot-sites", params: { botId } })}
      />
    </SettingsGroup>
  );
}
