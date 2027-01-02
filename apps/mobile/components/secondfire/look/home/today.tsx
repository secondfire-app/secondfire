import { useLingui } from "@lingui/react/macro";
import { showReversingMarks } from "@secondfire/core";
import { clockText } from "@secondfire/i18n/secondfire-home";
import { Pressable, Text, useWindowDimensions, View } from "react-native";
import type { MobileBot } from "../../../../lib/api/mobile-types";
import { DayHeader } from "./day-header";
import { phoneHours, portraitWidth } from "./hours";
import { Face } from "./parts";
import type { PhoneDay } from "./read";
import { dayTextScale, type, useInk } from "./theme";

const pct = (value: number): `${number}%` => `${value}%`;
const lines = [0, 1, 2, 3, 4];
export function Today({ day, bots, open }: { day: PhoneDay; bots: MobileBot[]; open: () => void }) {
  const ink = useInk();
  const { t } = useLingui();
  const { fontScale } = useWindowDimensions();
  const { firstHour, lanes, current } = phoneHours(day.day, day.now);
  if (!day.day.length) return null;
  const time = clockText(day.now);
  const minHeight = 33 * dayTextScale(fontScale);
  const rows = lanes.map(({ botId, nearest, spans }) => {
    const bot = bots.find((item) => item.id === botId);
    const waiting = nearest.mark.kind === "waiting";
    const label = waiting ? t`Waiting for you` : showReversingMarks(nearest.mark.label);
    return { bot, botId, label, nearest, spans, waiting };
  });
  const descriptions = rows.map(({ bot, label }) =>
    bot ? `${showReversingMarks(bot.name)}, ${label}` : label,
  );
  return (
    <Pressable
      onPress={open}
      accessibilityRole="button"
      accessibilityLabel={[t`Today. Open the full list`, time, ...descriptions].join(". ")}
      style={({ pressed }) => ({
        marginTop: 12,
        paddingTop: 5,
        paddingLeft: 14,
        borderRadius: 22,
        borderWidth: 1,
        borderColor: ink.line,
        backgroundColor: pressed ? ink.tileTop : ink.tile,
        overflow: "hidden",
      })}
    >
      <DayHeader firstHour={firstHour} current={current} time={time} />
      {rows.map(({ bot, botId, label, nearest, spans, waiting }) => {
        const right = current <= 60;
        // When the label goes on the left, clear the start of short spans in the right half.
        const labelEnd = nearest.open && nearest.left >= 50 ? nearest.left : current;
        return (
          <View
            key={botId}
            style={{
              flexDirection: "row",
              alignItems: "center",
              borderTopColor: ink.lineSoft,
              borderTopWidth: 1,
            }}
          >
            <View style={{ width: portraitWidth }}>
              {bot ? <Face bot={bot} size={22} /> : null}
            </View>
            <View style={{ flex: 1, minHeight, justifyContent: "center" }}>
              {lines.map((i) => (
                <View
                  key={i}
                  style={{
                    position: "absolute",
                    top: 0,
                    bottom: 0,
                    width: 1,
                    left: pct(i * 20),
                    backgroundColor: ink.lineSoft,
                  }}
                />
              ))}
              <View
                style={{
                  position: "absolute",
                  top: 0,
                  bottom: 0,
                  left: pct(current),
                  right: 0,
                  backgroundColor: ink.hatch,
                }}
              />
              {spans.map(({ mark, left, width }) => (
                <View
                  key={mark.id}
                  style={{
                    position: "absolute",
                    left: pct(Math.min(99, left)),
                    width: width === 0 ? 3 : pct(width),
                    height: 21,
                    borderRadius: 6,
                    borderWidth: 1,
                    borderColor:
                      mark.kind === "waiting"
                        ? ink.needsYouEdge
                        : mark.kind === "running"
                          ? ink.focus
                          : ink.lineStrong,
                    backgroundColor:
                      mark.kind === "waiting"
                        ? ink.needsYouFill
                        : mark.kind === "running"
                          ? ink.bubble
                          : ink.raised,
                  }}
                />
              ))}
              <View
                style={{
                  position: "absolute",
                  top: -1,
                  bottom: 0,
                  left: pct(current),
                  width: 2,
                  marginLeft: -1,
                  backgroundColor: ink.text,
                }}
              />
              <Text
                numberOfLines={waiting ? undefined : 1}
                style={[
                  type("day", waiting ? ink.needsYou : ink.text),
                  { paddingHorizontal: 6, paddingVertical: 5 },
                  right
                    ? { marginLeft: pct(current), marginRight: 4 }
                    : { marginRight: pct(100 - labelEnd), textAlign: "right" },
                ]}
              >
                {label}
              </Text>
            </View>
          </View>
        );
      })}
    </Pressable>
  );
}
