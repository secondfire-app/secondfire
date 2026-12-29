import { useLingui } from "@lingui/react/macro";
import { reversingMarksWarning } from "@secondfire/core";
import { typeScale } from "@secondfire/ui-tokens";
import { Text } from "react-native";
import { useMobileTokens } from "../../lib/native/native";

/** Stands above what it warns about, so it is read before the text and the buttons. */
export function ReversingMarksNotice({ show }: { show: boolean }) {
  const { i18n } = useLingui();
  const tokens = useMobileTokens();
  return show ? (
    <Text
      testID="reversing-marks-notice"
      style={{
        ...typeScale.secondary,
        color: tokens.foreground,
        borderStartColor: tokens.warning,
        borderStartWidth: 2,
        paddingStart: 10,
        marginBottom: 8,
      }}
    >
      {reversingMarksWarning(i18n.locale)}
    </Text>
  ) : null;
}
