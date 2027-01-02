import { useLingui } from "@lingui/react/macro";
import { showReversingMarks } from "@secondfire/core";
import { useState } from "react";
import { Text, TextInput, View } from "react-native";
import type { MobileBot } from "../../../../lib/api/mobile-types";
import {
  composerDraftScope,
  readComposerDraft,
  writeComposerDraft,
} from "../../../../lib/composer/composer-draft";
import { presentMessageActionSheet } from "../../../../lib/messages/message-action-sheet";
import { useResolvedAppearance } from "../../../../lib/native/native";
import { Button, Face, Row } from "./parts";
import { type, useInk } from "./theme";

type EditorProps = {
  userId: string;
  bot: MobileBot;
  open: () => void;
  example?: string;
  dismissExample?: () => void;
  focus?: boolean;
};

/** Edit the same draft as the chat. An untouched example only becomes a draft on Continue. */
export function Draft({ userId, bot, open, example, dismissExample, focus }: EditorProps) {
  const { t } = useLingui();
  const ink = useInk();
  const name = showReversingMarks(bot.name);
  const [scope] = useState(() => composerDraftScope(userId, bot.id, undefined, bot.threadId));
  const [initial] = useState(() => readComposerDraft(scope));
  const [value, setValue] = useState<string | undefined>(initial.text || undefined);
  const proposal = value === undefined ? example : undefined;
  const text = value ?? proposal ?? "";
  const caption = proposal
    ? t`Your first task is ready. Change it as you like`
    : t`Write to ${name}`;
  function change(next: string) {
    dismissExample?.();
    setValue(next);
    if (scope) writeComposerDraft(scope, next, initial.bindings);
  }
  return (
    <View style={{ gap: 12 }}>
      <View
        style={{
          padding: 14,
          backgroundColor: ink.field,
          borderWidth: 1,
          borderColor: ink.lineStrong,
          borderRadius: 20,
          gap: 6,
        }}
      >
        <Text style={type("second", ink.textSoft)}>{caption}</Text>
        <TextInput
          autoFocus={focus}
          multiline
          value={text}
          onChangeText={change}
          accessibilityLabel={caption}
          placeholder={t`Message`}
          placeholderTextColor={ink.textFaint}
          style={[type("message", ink.text), { padding: 0, minHeight: 48, maxHeight: 170 }]}
        />
      </View>
      <Button
        disabled={!scope}
        label={t`Continue in chat`}
        action={() => {
          if (proposal) change(proposal);
          open();
        }}
      />
    </View>
  );
}

export function Ask({
  userId,
  selected,
  bots,
  open,
  create,
}: {
  userId: string;
  selected?: string;
  bots: MobileBot[];
  open: (botId: string) => void;
  create: () => void;
}) {
  const { t } = useLingui();
  const scheme = useResolvedAppearance();
  const [id, choose] = useState(selected ?? bots[0]?.id);
  const bot = bots.find((b) => b.id === id);
  if (!bots.length) return <Button label={t`Create a bot`} action={create} />;
  const pick = () =>
    presentMessageActionSheet({
      title: t`Choose a bot`,
      cancel: t`Cancel`,
      more: t`More`,
      colorScheme: scheme,
      actions: bots.map((item) => ({
        text: showReversingMarks(item.name),
        onPress: () => choose(item.id),
      })),
    });
  return (
    <>
      {bots.length > 1 || !bot ? (
        <Row
          label={bot?.name ?? t`Choose a bot`}
          face={bot ? <Face bot={bot} /> : null}
          action={pick}
        />
      ) : null}
      {bot ? (
        <Draft
          key={JSON.stringify([userId, bot.id, bot.threadId])}
          userId={userId}
          bot={bot}
          open={() => open(bot.id)}
          focus
        />
      ) : null}
    </>
  );
}
