import { useLingui } from "@lingui/react/macro";
import {
  editMarkedField,
  hasReversingMarks,
  markedFieldWords,
  reversingMarksWarning,
  showReversingMarks,
  stripReversingMarks,
} from "@secondfire/core";
import { typeScale } from "@secondfire/ui-tokens";
import type { ReactNode } from "react";
import { Fragment, useState } from "react";
import { Text, View } from "react-native";
import { useMobileTokens } from "../../lib/native/native";
import { NativeActionButton } from "../native/native-action-button";

type MarkedFieldProps = {
  value: string;
  editable: boolean;
  autoFocus: boolean;
  onChangeText: (next: string) => void;
};

/**
 * A field that may hold marks. With one it is read-only and shows codes, until the person asks to
 * remove them. `value` is what will be sent and `original` what the field started from.
 */
export function MarkedField({
  value,
  original,
  onChange,
  editable = true,
  children,
}: {
  value: string;
  original: string;
  onChange: (value: string) => void;
  editable?: boolean;
  children: (field: MarkedFieldProps) => ReactNode;
}) {
  const { i18n } = useLingui();
  const tokens = useMobileTokens();
  const words = markedFieldWords(i18n.locale);
  const [removed, setRemoved] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const locked = hasReversingMarks(value);
  return (
    <View style={{ alignSelf: "stretch", flexGrow: 1, flexShrink: 1, gap: 4 }}>
      {/* A new control per mode, so undo cannot reach back into what the other one showed. */}
      <Fragment key={locked ? "locked" : "open"}>
        {children({
          value: locked ? showReversingMarks(value) : value,
          editable: editable && !locked,
          autoFocus: unlocked && !locked,
          onChangeText: (incoming) => {
            const next = editMarkedField(value, incoming);
            if (next.removed) setRemoved(true);
            onChange(next.value);
          },
        })}
      </Fragment>
      {removed ? (
        <Text
          accessibilityLiveRegion="polite"
          style={{ ...typeScale.secondary, color: tokens.foreground }}
        >
          {words.removed}
        </Text>
      ) : null}
      {editable && (locked || (hasReversingMarks(original) && value !== original)) ? (
        <NativeActionButton
          label={locked ? words.unlock : words.restore}
          prominence="secondary"
          fill={false}
          onPress={() => {
            setRemoved(false);
            setUnlocked(locked);
            onChange(locked ? stripReversingMarks(value) : original);
          }}
        />
      ) : null}
    </View>
  );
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
