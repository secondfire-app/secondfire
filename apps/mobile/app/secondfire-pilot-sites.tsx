import { useLingui } from "@lingui/react/macro";
import { pilotSite } from "@secondfire/contracts";
import { pilotSitesLabel } from "@secondfire/i18n/secondfire-pilot-turn";
import { Stack, useLocalSearchParams } from "expo-router";
import { Alert } from "react-native";
import { glassHeaderOptions } from "../components/native/glass-title";
import { NativeActionButton } from "../components/native/native-action-button";
import { SettingsGroup, SettingsRow } from "../components/settings/settings-group";
import { SettingsScreen } from "../components/settings/settings-screen";
import { errorText } from "../lib/api/user-error";
import { rpcQuery, useSave } from "../lib/query/query";
import { useScreenQuery } from "../lib/query/screen-query";

/** The sites that know Pilot from an earlier job for this person, each with its way out. */
export default function SecondfirePilotSites() {
  const { t } = useLingui();
  const { botId = "" } = useLocalSearchParams<{ botId: string }>();
  const read = rpcQuery("pilot/signIns", { botId });
  const { data: sites } = useScreenQuery(read, { enabled: Boolean(botId) });
  const leave = useSave({
    save: (site: string, send) => send("pilot/leave", { botId, site }),
    stale: [read.queryKey],
    onFailed: (error) => Alert.alert(errorText(error)),
  });
  return (
    <SettingsScreen>
      <Stack.Screen options={glassHeaderOptions(pilotSitesLabel())} />
      {sites?.length ? (
        <SettingsGroup>
          {sites.map(({ site }) => (
            <SettingsRow
              key={site}
              title={pilotSite(site)}
              trailing={
                <NativeActionButton
                  label={t`Sign out`}
                  accessibilityLabel={`${t`Sign out`}, ${pilotSite(site)}`}
                  prominence="secondary"
                  size="compact"
                  fill={false}
                  disabled={leave.pending}
                  onPress={() => leave.run(site)}
                />
              }
            />
          ))}
        </SettingsGroup>
      ) : null}
    </SettingsScreen>
  );
}
