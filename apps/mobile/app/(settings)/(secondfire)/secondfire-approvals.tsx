import { useLingui } from "@lingui/react/macro";
import { deliveriesLabel } from "@secondfire/secondfire-brand/menu";
import { Stack, useRouter } from "expo-router";
import { glassHeaderOptions } from "../../../components/native/glass-title";
import { PixelRow } from "../../../components/secondfire/menu";
import {
  ApprovalModeRow,
  ApprovalRulesRow,
} from "../../../components/settings/approval-settings-rows";
import { SecondfireFreefallRules } from "../../../components/settings/secondfire-freefall-rules"; // SECONDFIRE: command-lab
import { SettingsGroup } from "../../../components/settings/settings-group";
import { SettingsScreen } from "../../../components/settings/settings-screen";
import { ACCOUNT_SETTINGS } from "../../../lib/query/settings-target";
import { useApprovalSettings } from "../../../lib/settings/approval-settings";

export default function PixelApprovals() {
  const { t } = useLingui();
  const router = useRouter();
  const approvals = useApprovalSettings(ACCOUNT_SETTINGS);
  return (
    <SettingsScreen>
      <Stack.Screen options={glassHeaderOptions(t`Approvals`)} />
      <SettingsGroup>
        <PixelRow page="koala-permissions" label={deliveriesLabel} />
      </SettingsGroup>
      <SettingsGroup>
        <ApprovalModeRow approvals={approvals} />
        {approvals.ruleCount > 0 && (
          <ApprovalRulesRow count={approvals.ruleCount} onPress={() => router.push("/approvals")} />
        )}
      </SettingsGroup>
      {/* SECONDFIRE: command-lab */}
      <SecondfireFreefallRules />
    </SettingsScreen>
  );
}
