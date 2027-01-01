import { MenuView } from "@expo/ui/community/menu";
import { useLingui } from "@lingui/react/macro";
import { useCurrentFreefallRules, withoutFreefallRule } from "@secondfire/chat-ui/command-preview";
import type { SecondfireFreefallAllowRule } from "@secondfire/contracts";
import { displayName } from "@secondfire/core";
import {
  freefallRuleLabel,
  remainingTime,
  stopPermissionLabel,
} from "@secondfire/i18n/secondfire-freefall-actions";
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
  const listRead = rpcQuery("freefallRules/list", {
    includeTemporary: true,
    includeBrowserWork: true,
  });
  const rulesQuery = useQuery(listRead, queryClient);
  const { rules, now } = useCurrentFreefallRules(rulesQuery.data ?? []);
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
        grantId: rule.grantId,
      });
      queryClient.setQueryData(listRead.queryKey, (current) => withoutFreefallRule(current, rule));
    },
    onFailed: (error) => {
      Alert.alert(t`Could not remove rule`, errorText(error, t`Please try again.`));
      // What was shown may be gone already, or another one may have taken its place.
      void refetch();
    },
  });

  if (rules.length === 0) return null;

  return (
    <SettingsGroup
      label={t({ message: "Bot computer actions", context: "computer command preview" })}
    >
      {rules.map((rule) => {
        const title = freefallRuleLabel(rule);

        const detail = [
          displayName(rule.botName, t`Bot`),
          rule.site,
          rule.expiresAt ? remainingTime(rule.expiresAt, now) : undefined,
        ]
          .filter(Boolean)
          .join("\n");
        return (
          <MenuView
            key={rule.grantId ?? `${rule.botId}:${rule.actionKind}:${rule.site ?? ""}`}
            actions={[
              {
                id: "remove",
                title: rule.grantId ? stopPermissionLabel() : t`Remove`,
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
