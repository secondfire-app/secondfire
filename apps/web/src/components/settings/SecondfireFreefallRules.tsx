import { useLingui } from "@lingui/react/macro";
import { useNow } from "@rakazo/chat-ui/hooks";
import type { SecondfireFreefallAllowRule } from "@rakazo/contracts";
import { displayName } from "@rakazo/core";
import { writeSaved } from "@rakazo/core/query";
import {
  freefallActionLabel,
  launchBrowserLabel,
  remainingTime,
  stopPermissionLabel,
} from "@rakazo/i18n/secondfire-freefall-actions";
import { Button, toast } from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { errorText } from "../../lib/query/user-error";
import { SettingsGroup, SettingsRow } from "./SettingsRows";

/** Per-bot Freefall standing approvals in the current Space, with one-click revocation. */
export function SecondfireFreefallRules() {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const listEndpoint = queries.freefallRules?.list;
  const rulesQuery = useQuery(
    listEndpoint
      ? listEndpoint.queryOptions({ input: { includeTemporary: true } })
      : { queryKey: ["freefallRules", "list"] as const, queryFn: async () => [], enabled: false },
  );
  const allRules = rulesQuery.data ?? [];
  const now = useNow(
    allRules.some((r) => r.expiresAt && Date.parse(r.expiresAt) > Date.now()) ? 1000 : null,
  );
  const rules = allRules.filter((r) => !r.expiresAt || Date.parse(r.expiresAt) > now);
  const remove = useSave({
    onFailed: (error) => toast.error(errorText(error, t`Could not remove rule`)),
    save: async (rule: SecondfireFreefallAllowRule, rpc) => {
      await rpc.freefallRules.remove({
        botId: rule.botId,
        actionKind: rule.actionKind,
        site: rule.site,
        grantId: rule.grantId,
      });
      if (!listEndpoint) return;
      await writeSaved(
        queryClient,
        listEndpoint.queryKey({ input: { includeTemporary: true } }),
        (current) =>
          (current ?? []).filter(
            (other) =>
              !(
                other.botId === rule.botId &&
                other.actionKind === rule.actionKind &&
                other.grantId === rule.grantId &&
                other.site === rule.site
              ),
          ),
      );
    },
  });

  if (rules.length === 0) return null;

  return (
    <SettingsGroup
      title={t({ message: "Bot computer actions", context: "computer command preview" })}
      data-testid="secondfire-freefall-rules"
    >
      {rules.map((rule) => {
        const actionLabel =
          rule.grantId && rule.actionKind === "launch_app"
            ? launchBrowserLabel()
            : freefallActionLabel(rule.actionKind);

        const botLabel = displayName(rule.botName, t`Bot`);
        const removeLabel = `${actionLabel} (${botLabel}${rule.site ? `, ${rule.site}` : ""})`;
        return (
          <SettingsRow
            key={rule.grantId ?? `${rule.botId}:${rule.actionKind}:${rule.site ?? ""}`}
            label={actionLabel}
            control={
              <Button
                variant="destructive-ghost"
                size={rule.grantId ? "sm" : "icon"}
                aria-label={t`Remove ${removeLabel}`}
                disabled={remove.pending}
                onClick={() => remove.run(rule)}
              >
                {rule.grantId ? stopPermissionLabel() : <Trash2 />}
              </Button>
            }
          >
            <p className="text-body-sm text-muted-foreground">{botLabel}</p>
            {rule.expiresAt ? (
              <p className="text-body-sm text-muted-foreground">
                {remainingTime(rule.expiresAt, now)}
              </p>
            ) : null}
            {rule.site ? (
              <p className="break-all text-body-sm text-muted-foreground">{rule.site}</p>
            ) : null}
          </SettingsRow>
        );
      })}
    </SettingsGroup>
  );
}
