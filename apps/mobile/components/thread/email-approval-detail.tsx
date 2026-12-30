import { useLingui } from "@lingui/react/macro";
import type { MessageBlock } from "@secondfire/contracts";
// SECONDFIRE: reversing-marks
import { askHasReversingMarks, emailApprovalContent } from "@secondfire/core";
import { fontWeight, typeScale } from "@secondfire/ui-tokens";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useMobileTokens } from "../../lib/native/native";

export function EmailApprovalDetail({ block }: { block: Extract<MessageBlock, { kind: "ask" }> }) {
  const { t } = useLingui();
  const tokens = useMobileTokens();
  const [open, setOpen] = useState(false);
  // A warned card hides none of its text behind a button.
  // SECONDFIRE: reversing-marks
  const marked = askHasReversingMarks(block);
  const email = emailApprovalContent(block.detail ?? "", open || marked); // SECONDFIRE: reversing-marks
  return (
    <View style={{ gap: 6, marginTop: 8 }}>
      {(["to", "cc"] as const).map((field) =>
        block.emailEnvelope?.[field].length ? (
          <View key={field} style={{ flexDirection: "row", gap: 12 }}>
            <Text style={{ ...typeScale.body, color: tokens.mutedForeground, width: 30 }}>
              {field === "to" ? t`To` : t`Cc`}
            </Text>
            <View style={{ flex: 1 }}>
              {block.emailEnvelope[field].map((address, index) => (
                <Text
                  key={`${address}-${index}`}
                  style={{ ...typeScale.body, color: tokens.foreground }}
                >
                  {address}
                  {block.emailRecipients?.includes(address) ? (
                    <Text style={{ color: tokens.mutedForeground }}> {t`New`}</Text>
                  ) : null}
                </Text>
              ))}
            </View>
          </View>
        ) : null,
      )}
      {email.subject ? (
        <Text
          style={{
            ...typeScale.body,
            color: tokens.foreground,
            fontWeight: fontWeight.medium,
            marginTop: 8,
          }}
        >
          {email.subject}
        </Text>
      ) : null}
      <Text style={{ ...typeScale.body, color: tokens.foreground }}>{email.body}</Text>
      {/* SECONDFIRE: reversing-marks */}
      {email.long && !marked ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          onPress={() => setOpen(!open)}
        >
          <Text style={{ ...typeScale.body, color: tokens.mutedForeground }}>
            {open ? t`Show less` : t`Show more`}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
