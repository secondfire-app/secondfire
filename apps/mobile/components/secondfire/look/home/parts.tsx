import { showReversingMarks } from "@secondfire/core";
import { lookHeight } from "@secondfire/secondfire-brand/look";
import type { IconName } from "@secondfire/secondfire-brand/look-icons";
import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import type { MobileBot } from "../../../../lib/api/mobile-types";
import { BotAvatar } from "../../../bots/bot-avatar";
import { Icon } from "./drawing";
import { type, useInk } from "./theme";

export function Face({
  bot,
  size = 36,
  status,
}: {
  bot: MobileBot;
  size?: number;
  status?: string;
}) {
  return (
    <BotAvatar
      identity={bot.id}
      color={bot.color}
      size={size}
      status={status ?? bot.status}
      avatarSet={bot.avatarSet}
    />
  );
}

export function Button({
  label,
  action,
  secondary,
  disabled,
}: {
  label: string;
  action: () => void;
  secondary?: boolean;
  disabled?: boolean;
}) {
  const ink = useInk();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={action}
      style={({ pressed }) => ({
        minHeight: lookHeight.phone.button,
        borderRadius: 24,
        justifyContent: "center",
        alignItems: "center",
        paddingVertical: 8,
        paddingHorizontal: 15,
        backgroundColor: secondary ? ink.raisedStrong : ink.decide,
        opacity: disabled ? 0.5 : pressed ? 0.75 : 1,
      })}
    >
      <Text
        style={[type("button", secondary ? ink.text : ink.decideText), { textAlign: "center" }]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function Row({
  label: title,
  detail: subtitle,
  state,
  time,
  icon,
  face,
  action,
  selected,
}: {
  label: string;
  detail?: string;
  state?: string;
  time?: string;
  icon?: IconName;
  face?: ReactNode;
  action: () => void;
  selected?: boolean;
}) {
  const ink = useInk();
  const label = showReversingMarks(title);
  const detail = subtitle && showReversingMarks(subtitle);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={selected === undefined ? undefined : { selected }}
      accessibilityLabel={[label, detail, state, time].filter(Boolean).join(". ")}
      onPress={action}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        minHeight: lookHeight.phone.row,
        paddingHorizontal: 9,
        paddingVertical: 7,
        gap: 13,
        borderRadius: 14,
        backgroundColor: pressed ? ink.raisedStrong : undefined,
      })}
    >
      {face ?? (icon ? <Icon name={icon} size={21} color={ink.textSoft} /> : null)}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={type("row", ink.text)} numberOfLines={2}>
          {label}
        </Text>
        {detail || state ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 8 }}>
            {detail ? (
              <Text style={type("second", ink.textSoft)} numberOfLines={2}>
                {detail}
              </Text>
            ) : null}
            {state ? <Text style={type("second", ink.textSoft)}>{state}</Text> : null}
          </View>
        ) : null}
      </View>
      {time ? (
        <Text style={type("second", ink.textSoft)}>{time}</Text>
      ) : (
        <Icon name={selected ? "check" : "nextSmall"} size={18} color={ink.textFaint} />
      )}
    </Pressable>
  );
}

export function Tile({ title, children }: { title?: string; children: ReactNode }) {
  const ink = useInk();
  return (
    <View
      style={{
        marginTop: 12,
        padding: 6,
        borderRadius: 22,
        borderWidth: 1,
        borderColor: ink.line,
        backgroundColor: ink.tile,
      }}
    >
      {title ? (
        <Text
          accessibilityRole="header"
          style={[
            type("tileTitle", ink.text),
            { marginHorizontal: 9, marginTop: 7, marginBottom: 3 },
          ]}
        >
          {title}
        </Text>
      ) : null}
      {children}
    </View>
  );
}
