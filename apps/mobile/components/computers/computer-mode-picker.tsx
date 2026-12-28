import { useLingui } from "@lingui/react/macro";
import type { ComputerMode } from "@secondfire/contracts";
import { BOT_COMPUTER_MODES } from "@secondfire/contracts";
import { Text, View } from "react-native";
import { native, useMobileTokens } from "../../lib/native/native";
import { NativeSegmentedControl } from "../native/native-segmented-control";
// SECONDFIRE: bot-computer-defaults
import { useConfirmComputerModeSwitch } from "./secondfire-computer-defaults";

export function ComputerModePicker({
  value,
  onChange,
  disabled = false,
  plain = false,
}: {
  value: ComputerMode | undefined;
  onChange: (mode: ComputerMode) => void;
  disabled?: boolean;
  plain?: boolean;
}) {
  const { t } = useLingui();
  const tokens = useMobileTokens();
  const confirmChange = useConfirmComputerModeSwitch(value, onChange); // SECONDFIRE: bot-computer-defaults
  return (
    <View
      style={
        plain
          ? { gap: 8 }
          : { marginTop: 16, padding: 16, borderRadius: 14, backgroundColor: native.fill }
      }
    >
      {!plain ? (
        <Text
          style={
            plain
              ? { color: tokens.mutedForeground, fontSize: 14 }
              : { color: tokens.foreground, marginBottom: 12, fontSize: 16, fontWeight: "600" }
          }
        >
          {t`Computer`}
        </Text>
      ) : null}
      <NativeSegmentedControl
        accessibilityLabel={t`Computer`}
        disabled={disabled}
        onChange={confirmChange} // SECONDFIRE: bot-computer-defaults
        options={BOT_COMPUTER_MODES.map((value) => ({
          value,
          label: value === "team" ? t`Team` : t`Private`,
        }))}
        value={value}
      />
    </View>
  );
}
