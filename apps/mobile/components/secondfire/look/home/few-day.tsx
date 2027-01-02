import { useLingui } from "@lingui/react/macro";
import { showReversingMarks } from "@secondfire/core";
import type { DayMark } from "@secondfire/core/secondfire-home";
import { orderedDay } from "@secondfire/core/secondfire-home";
import { clockText, minuteText } from "@secondfire/i18n/secondfire-home";
import { Pressable, Text, useWindowDimensions, View } from "react-native";
import type { MobileBot } from "../../../../lib/api/mobile-types";
import { Icon } from "./drawing";
import { Face } from "./parts";
import type { PhoneDay } from "./read";
import { dayTextScale, type, useInk } from "./theme";

function Entry({
  bot,
  time,
  title,
  detail,
  kind,
}: {
  bot: MobileBot;
  time?: string;
  title: string;
  detail?: string;
  kind: DayMark["kind"];
}) {
  const ink = useInk();
  const { fontScale } = useWindowDimensions();
  const ended = kind === "done" || kind === "ran";
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "flex-start",
        gap: 10,
        minHeight: 40,
        paddingHorizontal: 6,
        paddingVertical: 7,
      }}
    >
      <Text
        style={{
          width: 60 * dayTextScale(fontScale),
          textAlign: "right",
          fontSize: 15,
          lineHeight: 21,
          fontVariant: ["tabular-nums"],
          color: ink.textSoft,
        }}
      >
        {time}
      </Text>
      <Face bot={bot} size={22} />
      <View style={{ flex: 1 }}>
        <Text style={[type("row", ended ? ink.textSoft : ink.text), { fontSize: 16 }]}>
          {showReversingMarks(title)}
        </Text>
        {!!detail && (
          <Text style={type("second", kind === "waiting" ? ink.needsYou : ink.textSoft)}>
            {detail}
          </Text>
        )}
      </View>
    </View>
  );
}

export function FewDay({
  day,
  bots,
  open,
  automations,
}: {
  day: PhoneDay;
  bots: MobileBot[];
  open: () => void;
  automations: () => void;
}) {
  const { t } = useLingui();
  const ink = useInk();
  const current = day.now.getHours() * 60 + day.now.getMinutes();
  const rows = orderedDay(day.day, current);
  const tomorrow = day.starts.tomorrow;
  if (!rows.length && !tomorrow.length) return null;
  const later = rows.findIndex((mark) => mark.from !== null && mark.from > current);
  const split = later < 0 ? rows.length : later;
  const words = {
    done: undefined,
    ran: t`Started`,
    failed: t`Failed`,
    running: t`At work`,
    waiting: t`Waiting for you`,
    planned: t({ message: "Scheduled", context: "job on Home" }),
  };
  function entry(mark: (typeof rows)[number]) {
    const bot = bots.find((b) => b.id === mark.botId);
    if (!bot) return null;
    return (
      <Entry
        key={mark.id}
        bot={bot}
        time={mark.from === null ? undefined : minuteText(mark.from)}
        kind={mark.kind}
        title={mark.label}
        detail={words[mark.kind]}
      />
    );
  }
  return (
    <View
      style={{
        marginTop: 12,
        paddingTop: 4,
        paddingHorizontal: 8,
        paddingBottom: 10,
        borderRadius: 22,
        borderWidth: 1,
        borderColor: ink.line,
        backgroundColor: ink.tileTop,
      }}
    >
      {!!rows.length && (
        <Pressable
          onPress={open}
          accessibilityRole="button"
          style={({ pressed }) => ({ opacity: pressed ? 0.65 : 1 })}
        >
          <View
            style={{
              paddingHorizontal: 7,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              minHeight: 40,
            }}
          >
            <Text style={type("tileTitle", ink.text)}>{t`Today`}</Text>
            <Icon name="nextSmall" color={ink.textSoft} size={18} />
          </View>
          {rows.slice(0, split).map(entry)}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginVertical: 6 }}>
            <Text
              style={{
                backgroundColor: ink.text,
                color: ink.tileTop,
                paddingHorizontal: 9,
                borderRadius: 13,
                overflow: "hidden",
                fontWeight: "600",
                fontSize: 14,
                lineHeight: 24,
                fontVariant: ["tabular-nums"],
              }}
            >
              {clockText(day.now)}
            </Text>
            <View style={{ flex: 1, height: 1, backgroundColor: ink.text }} />
          </View>
          {rows.slice(split).map(entry)}
        </Pressable>
      )}
      {!!tomorrow.length && (
        <Pressable
          onPress={automations}
          accessibilityRole="button"
          style={({ pressed }) => ({ opacity: pressed ? 0.65 : 1, paddingTop: 10 })}
        >
          <Text
            style={[type("tileTitle", ink.textSoft), { marginHorizontal: 6 }]}
          >{t`Tomorrow`}</Text>
          {tomorrow.map(({ routine, botId, at }) => {
            const bot = bots.find((b) => b.id === botId);
            return bot ? (
              <Entry
                key={routine.id}
                bot={bot}
                title={routine.name}
                time={clockText(new Date(at))}
                kind="planned"
                detail={words.planned}
              />
            ) : null;
          })}
        </Pressable>
      )}
    </View>
  );
}
