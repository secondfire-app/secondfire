import { useLingui } from "@lingui/react/macro";
import { blockCopy } from "@secondfire/i18n/blocked-numbers";
import { useQuery } from "@tanstack/react-query";
import { Alert } from "react-native";
import { queryClient, rpcQuery, useSave } from "../../lib/query/query";
import { SettingsGroup, SettingsRow } from "./settings-group";

/** Shown only to whoever tried to buy a number, once nobody could tell whether it was bought. */
export function NumberPurchase({ spaceId }: { spaceId: string }) {
  const { i18n } = useLingui();
  const c = blockCopy(i18n.locale);
  const read = rpcQuery("spaceSettings/numberPurchase", undefined, spaceId);
  const { data } = useQuery(read, queryClient);
  const declare = useSave({
    sensitive: true,
    target: { scope: "space", spaceId },
    stale: [read.queryKey],
    save: (id: string, send) => send("spaceSettings/declareNumberAbsent", { id }),
    onSaved: (result) => {
      if (result !== "closed") Alert.alert(c.purchase, c[result]);
    },
    onFailed: () => Alert.alert(c.purchase, c.failed),
  });
  if (!data) return null;
  return (
    <SettingsGroup footer={c.look(data)}>
      <SettingsRow title={c.purchase} />
      <SettingsRow
        tinted
        title={c.absent}
        disabled={declare.pending}
        onPress={() =>
          Alert.alert(`${c.absent}?`, c.twice, [
            { text: c.cancel, style: "cancel" },
            { text: c.absent, style: "destructive", onPress: () => declare.run(data.id) },
          ])
        }
      />
    </SettingsGroup>
  );
}
