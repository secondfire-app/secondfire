import { useLingui } from "@lingui/react/macro";
import { editedWithMarks, reversingMarksWarning, showReversingMarks } from "@secondfire/core";
import { typeScale } from "@secondfire/ui-tokens";
import { useRef } from "react";
import type { TextInputSelectionChangeEvent } from "react-native";
import { Text } from "react-native";
import { useMobileTokens } from "../../lib/native/native";

/** Value and handlers for a field that shows marks as codes while keeping the stored characters. */
export function useMarkedField() {
  const selection = useRef<{ start: number; end: number }>(undefined);
  return (stored: string, change: (value: string) => void) => ({
    value: showReversingMarks(stored),
    onSelectionChange: (event: TextInputSelectionChangeEvent) => {
      const { start, end = start } = event.nativeEvent.selection;
      selection.current = { start, end };
    },
    onChangeText: (next: string) => change(editedWithMarks(stored, next, selection.current)),
  });
}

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
