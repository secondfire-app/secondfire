import { MenuView } from "@expo/ui/community/menu";
import { useLingui } from "@lingui/react/macro";
import type { SecondfireFreefallAllowRule } from "@rakazo/contracts";
import { displayName } from "@rakazo/core";
import { freefallActionLabel } from "@rakazo/i18n/secondfire-freefall-actions";
import { useQuery } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { Alert } from "react-native";
import { errorText } from "../../lib/api/user-error";
import { useResolvedAppearance } from "../../lib/native/native";
import { queryClient, rpcQuery, useSave } from "../../lib/query/query";
import { SettingsGroup, SettingsRow } from "./settings-group";

/** Per-bot Freefall standing approvals in the current Space, with native menu revocation. */
export function SecondfireFreefallRules() {
  const { t } = useLingui();
  const colorScheme = useResolvedAppearance();
  const listRead = rpcQuery("freefallRules/list", {});
  const rulesQuery = useQuery(listRead, queryClient);
  const rules = rulesQuery.data ?? [];
  const { refetch } = rulesQuery;

  useFocusEffect(
    useCallback(() => {
      void refetch();
    }, [refetch]),
  );

  const remove = useSave({
    save: async (rule: SecondfireFreefallAllowRule, send) => {
      await queryClient.cancelQueries({ queryKey: listRead.queryKey });
      await send("freefallRules/remove", {
        botId: rule.botId,
        actionKind: rule.actionKind,
        site: rule.site,
      });
      queryClient.setQueryData(listRead.queryKey, (current) =>
        current?.filter(
          (other) =>
            !(
              other.botId === rule.botId &&
              other.actionKind === rule.actionKind &&
              other.site === rule.site
            ),
        ),
      );
    },
    onFailed: (error) => {
      Alert.alert(t`Could not remove rule`, errorText(error, t`Please try again.`));
    },
  });

  if (rules.length === 0) return null;

  return (
    <SettingsGroup
      label={t({ message: "Bot computer actions", context: "computer command preview" })}
    >
      {rules.map((rule) => {
        const title = freefallActionLabel(rule.actionKind);
        const detail = [displayName(rule.botName, t`Bot`), rule.site].filter(Boolean).join("\n");
        return (
          <MenuView
            key={`${rule.botId}:${rule.actionKind}:${rule.site ?? ""}`}
            actions={[
              {
                id: "remove",
                title: t`Remove`,
                image: "trash",
                attributes: { destructive: true },
              },
            ]}
            colorScheme={colorScheme}
            onPressAction={(event) => {
              if (event.nativeEvent.event === "remove") remove.run(rule);
            }}
            title={title}
          >
            <SettingsRow
              accessible
              accessibilityRole="button"
              dimmed={remove.pending}
              title={title}
              detail={detail}
            />
          </MenuView>
        );
      })}
    </SettingsGroup>
  );
}
