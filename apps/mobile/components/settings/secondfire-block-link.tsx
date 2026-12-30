import { useLingui } from "@lingui/react/macro";
import { blockCopy } from "@secondfire/i18n/blocked-numbers";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { queryClient, rpcQuery } from "../../lib/query/query";
import { NumberPurchase } from "./secondfire-number-purchase";
import { SettingsGroup, SettingsRow } from "./settings-group";

export function BlockLink({ spaceId }: { spaceId: string }) {
  const { i18n } = useLingui();
  const router = useRouter();
  const access = useQuery(rpcQuery("spaceSettings/blockAccess", undefined, spaceId), queryClient);
  return (
    <>
      <NumberPurchase key={spaceId} spaceId={spaceId} />
      {access.data ? (
        <SettingsGroup>
          <SettingsRow
            title={blockCopy(i18n.locale).title}
            chevron="right"
            onPress={() =>
              router.push({ pathname: "/secondfire-blocked-numbers", params: { spaceId } })
            }
          />
        </SettingsGroup>
      ) : null}
    </>
  );
}
