import { MenuView } from "@expo/ui/community/menu";
import { useLingui } from "@lingui/react/macro";
import type { MessageBlock } from "@secondfire/contracts";
import {
  isValidOutgoingDraftValues,
  outgoingDraftAnswer,
  outgoingDraftPresentation,
} from "@secondfire/contracts";
import {
  askHasReversingMarks,
  hasReversingMarks,
  reversingMarksWarning,
  showReversingMarks,
} from "@secondfire/core"; // SECONDFIRE: reversing-marks // SECONDFIRE: reversing-marks
import { typeScale } from "@secondfire/ui-tokens";
import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { errorText } from "../../lib/api/user-error";
import type { MobileArtifactTarget } from "../../lib/artifacts/artifact-open";
import { useMobileTokens, useResolvedAppearance } from "../../lib/native/native";
import { openExternalUrl } from "../../lib/platform/open-url";
import { useSave } from "../../lib/query/query";
import { useThreadReadOnly } from "../../lib/thread/thread-read-only";
import { NativeActionButton } from "../native/native-action-button";
import { NativeSymbol } from "../native/native-symbol";
import { MarkedField, ReversingMarksNotice } from "./secondfire-marks-notice"; // SECONDFIRE: reversing-marks
import { ThreadCard, ThreadCardActions } from "./ThreadCard";

export function OutgoingDraftCard({
  block,
  messageId,
  runId,
  target,
  canAnswer,
}: {
  block: Extract<MessageBlock, { kind: "ask" }>;
  messageId: string;
  runId?: string | null;
  target: MobileArtifactTarget;
  canAnswer: boolean;
}) {
  const draft = block.outgoingDraft!;
  // SECONDFIRE: reversing-marks
  const initial: Partial<Record<"to" | "cc" | "bcc" | "subject" | "body", string>> = draft.values;
  const { i18n, t } = useLingui();
  const tokens = useMobileTokens();
  const appearance = useResolvedAppearance();
  const readOnly = useThreadReadOnly();
  const [values, setValues] = useState(draft.values);
  const answer = useSave({
    save: (input: { runId: string; answer: string }, send) =>
      send("threads/answer", { ...target, messageId, ...input }),
  });
  const { status, open, shown, isEmail, isPost, isReply, showCc, showBcc, hasAlways } =
    outgoingDraftPresentation(
      block,
      draft.values,
      values,
      canAnswer && Boolean(runId) && !readOnly,
      !answer.pending && !answer.error ? answer.input?.answer : undefined,
    );
  const valid = isValidOutgoingDraftValues(draft, values);
  // SECONDFIRE: reversing-marks
  const marked =
    hasReversingMarks([open ? values : shown, draft.source]) || askHasReversingMarks(block);
  const read = showReversingMarks; // SECONDFIRE: reversing-marks
  const source = read(draft.source); // SECONDFIRE: reversing-marks
  const toLabel = t`To`;
  const caption = [typeScale.caption, { color: tokens.mutedForeground }];
  const body = [typeScale.body, { color: tokens.foreground }];
  const subjectStyle = [typeScale.headline, { color: tokens.foreground }];
  const editable = Boolean(open && !answer.pending);
  const replyLink = isPost ? draft.replyLink : undefined;

  return (
    <ThreadCard surface="fill" gap={10}>
      {/* SECONDFIRE: reversing-marks */}
      <ReversingMarksNotice show={marked} />
      <View style={styles.header}>
        <NativeSymbol
          ios={isEmail ? "envelope" : isPost ? "globe" : "bubble.left"}
          android={isEmail ? "mail-outline" : isPost ? "globe-outline" : "chatbubble-outline"}
          size={15}
          color={tokens.mutedForeground}
        />
        <Text style={[caption, styles.headerLabel]}>
          {/* SECONDFIRE: reversing-marks */}
          {isReply ? t`${source} reply` : t`${source} draft`}
        </Text>
        {replyLink ? (
          <Pressable
            accessibilityRole="link"
            onPress={() => void openExternalUrl(replyLink)}
            hitSlop={8}
            style={({ pressed }) => [styles.replyLink, pressed && styles.pressed]}
          >
            <Text style={caption}>{t`View post`}</Text>
            <NativeSymbol
              ios="arrow.up.right"
              android="open-outline"
              size={12}
              color={tokens.mutedForeground}
            />
          </Pressable>
        ) : open && runId && hasAlways ? (
          <View style={styles.menuWrap}>
            <MenuView
              // A native menu opens away from the card.
              // SECONDFIRE: reversing-marks
              title={marked ? reversingMarksWarning(i18n.locale) : undefined}
              actions={[{ id: "always", title: t`Allow recipients for this bot` }]}
              colorScheme={appearance}
              onPressAction={({ nativeEvent }) => {
                if (nativeEvent.event === "always" && valid && !answer.pending) {
                  answer.run({ runId, answer: outgoingDraftAnswer(values, { always: true }) });
                }
              }}
            >
              <View
                accessible
                accessibilityRole="button"
                accessibilityLabel={t`More approval options`}
                accessibilityHint={marked ? reversingMarksWarning(i18n.locale) : undefined} // SECONDFIRE: reversing-marks
                style={styles.menuButton}
              >
                <NativeSymbol
                  ios="ellipsis"
                  android="ellipsis-horizontal"
                  size={18}
                  color={tokens.mutedForeground}
                />
              </View>
            </MenuView>
          </View>
        ) : null}
      </View>
      {open && block.detail ? (
        <Text
          style={[styles.warning, { borderStartColor: tokens.warning, color: tokens.foreground }]}
        >
          {/* SECONDFIRE: reversing-marks */}
          {read(block.detail)}
        </Text>
      ) : null}
      {shown.kind === "email" ? (
        open && values.kind === "email" ? (
          // SECONDFIRE: reversing-marks
          <MarkedField
            value={values.subject}
            original={initial.subject ?? ""}
            editable={editable}
            onChange={(subject) => setValues({ ...values, subject })}
          >
            {(input) => (
              <TextInput
                accessibilityLabel={t`Subject`}
                placeholder={t`Subject`}
                placeholderTextColor={tokens.mutedForeground}
                {...input}
                style={[styles.input, ...subjectStyle]}
              />
            )}
          </MarkedField>
        ) : shown.subject ? (
          <Text style={subjectStyle}>
            {/* SECONDFIRE: reversing-marks */}
            {read(shown.subject)}
          </Text>
        ) : null
      ) : null}
      {shown.kind === "post" || values.kind === "post" ? null : (
        <View style={[styles.recipients, { borderBottomColor: tokens.border }]}>
          <View style={styles.recipientRow}>
            <Text style={caption}>{toLabel}</Text>
            {open ? (
              // SECONDFIRE: reversing-marks
              <MarkedField
                value={values.to}
                original={initial.to ?? ""}
                editable={editable}
                onChange={(to) => setValues({ ...values, to })}
              >
                {(input) => (
                  <TextInput
                    accessibilityLabel={toLabel}
                    keyboardType={isEmail ? "email-address" : "default"}
                    autoCapitalize="none"
                    autoCorrect={false}
                    multiline
                    {...input}
                    style={[styles.input, styles.recipientValue, ...body]}
                  />
                )}
              </MarkedField>
            ) : (
              <Text style={[styles.recipientValue, ...body]}>
                {/* SECONDFIRE: reversing-marks */}
                {read(shown.to)}
              </Text>
            )}
          </View>
          {showCc && shown.kind === "email" && values.kind === "email" ? (
            <View style={styles.recipientRow}>
              <Text style={caption}>{t`Cc`}</Text>
              {open ? (
                // SECONDFIRE: reversing-marks
                <MarkedField
                  value={values.cc ?? ""}
                  original={initial.cc ?? ""}
                  editable={editable}
                  onChange={(cc) => setValues({ ...values, cc })}
                >
                  {(input) => (
                    <TextInput
                      accessibilityLabel={t`Cc`}
                      keyboardType="email-address"
                      autoCapitalize="none"
                      autoCorrect={false}
                      multiline
                      {...input}
                      style={[styles.input, styles.recipientValue, ...body]}
                    />
                  )}
                </MarkedField>
              ) : (
                <Text style={[styles.recipientValue, ...body]}>
                  {/* SECONDFIRE: reversing-marks */}
                  {read(shown.cc ?? "")}
                </Text>
              )}
            </View>
          ) : null}
          {showBcc && shown.kind === "email" && values.kind === "email" ? (
            <View style={styles.recipientRow}>
              <Text style={caption}>{t`Bcc`}</Text>
              {open ? (
                // SECONDFIRE: reversing-marks
                <MarkedField
                  value={values.bcc ?? ""}
                  original={initial.bcc ?? ""}
                  editable={editable}
                  onChange={(bcc) => setValues({ ...values, bcc })}
                >
                  {(input) => (
                    <TextInput
                      accessibilityLabel={t`Bcc`}
                      keyboardType="email-address"
                      autoCapitalize="none"
                      autoCorrect={false}
                      multiline
                      {...input}
                      style={[styles.input, styles.recipientValue, ...body]}
                    />
                  )}
                </MarkedField>
              ) : (
                <Text style={[styles.recipientValue, ...body]}>
                  {/* SECONDFIRE: reversing-marks */}
                  {read(shown.bcc ?? "")}
                </Text>
              )}
            </View>
          ) : null}
        </View>
      )}
      {open ? (
        // SECONDFIRE: reversing-marks
        <MarkedField
          value={values.body}
          original={initial.body ?? ""}
          editable={editable}
          onChange={(body) => setValues({ ...values, body })}
        >
          {(input) => (
            <TextInput
              accessibilityLabel={t`Message`}
              placeholder={t`Message`}
              placeholderTextColor={tokens.mutedForeground}
              {...input}
              style={[styles.input, isPost ? styles.postMessage : styles.emailMessage, ...body]}
              multiline
            />
          )}
        </MarkedField>
      ) : (
        <Text style={body}>
          {/* SECONDFIRE: reversing-marks */}
          {read(shown.body)}
        </Text>
      )}
      {open && runId ? (
        <ThreadCardActions>
          <NativeActionButton
            label={isPost ? t`Post` : t`Send`}
            fill={false}
            busy={answer.pending && answer.input?.answer !== "deny"}
            disabled={answer.pending || !valid}
            onPress={() => answer.run({ runId, answer: outgoingDraftAnswer(values) })}
          />
          <NativeActionButton
            label={t`Discard`}
            prominence="secondary"
            disabled={answer.pending}
            onPress={() => answer.run({ runId, answer: "deny" })}
          />
        </ThreadCardActions>
      ) : (
        <Text style={caption}>
          {status === "expired"
            ? t`Expired`
            : status === "discarded"
              ? t`Discarded`
              : status === "approved"
                ? t`Approved`
                : t`No longer active`}
        </Text>
      )}
      {answer.error ? (
        <Text accessibilityRole="alert" style={{ color: tokens.destructive }}>
          {errorText(answer.error, t`Couldn’t submit the draft`)}
        </Text>
      ) : null}
    </ThreadCard>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: 6 },
  headerLabel: { fontWeight: "500" },
  replyLink: { marginStart: "auto", flexDirection: "row", alignItems: "center", gap: 3 },
  menuWrap: { marginStart: "auto" },
  menuButton: {
    alignItems: "center",
    justifyContent: "center",
    minWidth: 36,
    minHeight: 36,
    marginVertical: -10,
    marginEnd: -10,
  },
  pressed: { opacity: 0.6 },
  warning: { ...typeScale.secondary, borderStartWidth: 2, paddingStart: 10 },
  input: { padding: 0 },
  recipients: {
    gap: 6,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  recipientRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 10,
  },
  recipientValue: { flex: 1 },
  emailMessage: { minHeight: 72, textAlignVertical: "top" },
  postMessage: { minHeight: 24, textAlignVertical: "top" },
});
