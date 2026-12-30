import { useLingui } from "@lingui/react/macro";
import type { DashboardCardItem } from "@secondfire/contracts";
import { reversingMarksWarning, showReversingMarks } from "@secondfire/core";
import { requestDrawing } from "@secondfire/core/secondfire-home";
import { cardSubject, cardTitle } from "@secondfire/i18n/secondfire-home";
import type { ReactNode } from "react";
import { useId } from "react";
import { StyleSheet, Text, View } from "react-native";
import Svg, { Defs, RadialGradient, Rect, Stop } from "react-native-svg";
import type { MobileBot } from "../../../../lib/api/mobile-types";
import { BotAvatar } from "../../../bots/bot-avatar";
import { Badge, Icon } from "./drawing";
import { Button, Face } from "./parts";
import type { PhoneDay } from "./read";
import { markedRequest } from "./request-words";
import { type, useInk } from "./theme";

export function Glow({ color, center }: { color: string; center?: boolean }) {
  const id = useId().replaceAll(":", "");
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg width="100%" height="100%" accessible={false}>
        <Defs>
          <RadialGradient
            id={id}
            cx={center ? "50%" : "16%"}
            cy={center ? "23%" : "-4%"}
            rx="92%"
            ry="91%"
          >
            <Stop offset="0" stopColor={color} />
            <Stop offset="1" stopColor={color} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

function Pile({ children, count }: { children: ReactNode; count: number }) {
  const ink = useInk();
  return (
    <View style={{ marginTop: 15, marginBottom: count > 1 ? 14 : 0 }}>
      {[3, 2]
        .filter((layer) => count >= layer)
        .map((layer) => (
          <View
            key={layer}
            style={{
              position: "absolute",
              left: layer === 2 ? 11 : 23,
              right: layer === 2 ? 11 : 23,
              bottom: layer === 2 ? -8 : -15,
              height: 40,
              borderBottomLeftRadius: 20,
              borderBottomRightRadius: 20,
              backgroundColor: layer === 2 ? ink.tileTop : ink.tile,
              borderColor: ink.line,
              borderWidth: 1,
            }}
          />
        ))}
      <View
        style={{
          backgroundColor: ink.tileTop,
          borderRadius: 24,
          borderColor: ink.needsYouEdge,
          borderWidth: 1,
          overflow: "hidden",
          paddingHorizontal: 12,
          paddingTop: 14,
          paddingBottom: 12,
          gap: 12,
        }}
      >
        <Glow color={ink.needsYouGlow} />
        {children}
      </View>
    </View>
  );
}

export function CardFace({ card, size = 38 }: { card: DashboardCardItem; size?: number }) {
  const mark = requestDrawing(card.block, cardSubject(card.block)?.kind);
  return (
    <View style={{ width: size, height: size, marginTop: 2 }}>
      <BotAvatar
        identity={card.botId}
        color={card.botAvatarColor}
        size={size}
        status={card.runStatus ?? undefined}
      />
      {mark ? <Badge name={mark} /> : null}
    </View>
  );
}

export function RequestDeck({
  day,
  bots,
  space,
  open,
  review,
}: {
  day: PhoneDay;
  bots: MobileBot[];
  space?: string;
  open: (botId: string, groupId?: string | null) => void;
  review: (card: DashboardCardItem) => void;
}) {
  const ink = useInk();
  const { t, i18n } = useLingui();
  const needs = day.needs;
  if (!needs) return null;
  const screen = needs.screens[0];
  const bot = screen && bots.find((item) => item.id === screen.botId);
  const card = needs.cards[0];
  if (screen)
    return (
      <Pile count={needs.count}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 18 }}>
          {bot ? <Face bot={bot} size={38} /> : <Icon name="screen" color={ink.text} />}
          <View style={{ flex: 1 }}>
            <Text style={type("tileTitle", ink.text)}>{bot && showReversingMarks(bot.name)}</Text>
            <Text style={type("message", ink.textSoft)}>{t`Needs you at the computer`}</Text>
          </View>
        </View>
        <Button secondary label={t`Open chat`} action={() => open(screen.botId, screen.groupId)} />
      </Pile>
    );
  if (!card)
    return bots.length > 2 ? (
      <View style={{ marginTop: 15, padding: 18, borderRadius: 24, backgroundColor: ink.tileTop }}>
        <Text style={type("tileTitle", ink.text)}>{t`Nothing to confirm`}</Text>
      </View>
    ) : null;
  const subject = cardSubject(card.block);
  const marked = markedRequest(card, space);
  return (
    <Pile count={needs.count}>
      <View
        style={{ flexDirection: "row", alignItems: "flex-start", gap: 18, paddingHorizontal: 2 }}
      >
        <CardFace card={card} />
        <View style={{ flex: 1, gap: 2 }}>
          {marked ? (
            <Text style={type("second", ink.text)}>{reversingMarksWarning(i18n.locale)}</Text>
          ) : null}
          <Text style={[type("request", ink.text), { fontSize: 17.5, lineHeight: 22 }]}>
            {cardTitle(card)}
          </Text>
          {subject?.title ? (
            <Text numberOfLines={2} style={type("second", ink.textSoft)}>
              {subject.title}
            </Text>
          ) : null}
          {subject?.detail ? (
            <Text numberOfLines={2} style={type("second", ink.textSoft)}>
              {subject.detail}
            </Text>
          ) : null}
        </View>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 5 }}>
        <Icon name="layers" size={16} color={ink.textSoft} />
        <Text style={[type("second", ink.textSoft), { flex: 1 }]}>
          {showReversingMarks(space ? `${space} · ${card.botName}` : card.botName)}
        </Text>
      </View>
      <Button secondary action={() => review(card)} label={t`Read and decide`} />
    </Pile>
  );
}
