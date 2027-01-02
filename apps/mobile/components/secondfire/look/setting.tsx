import { useLingui } from "@lingui/react/macro";
import { useContext } from "react";
import { SettingsGroup, SettingsSwitch } from "../../settings/settings-group";
import { PhoneLookChoice } from "./context";

export function PhoneLookSetting() {
  const { t } = useLingui();
  const choice = useContext(PhoneLookChoice);
  return choice ? (
    <SettingsGroup>
      <SettingsSwitch label={t`New look`} value={choice.enabled} onChange={choice.change} />
    </SettingsGroup>
  ) : null;
}
