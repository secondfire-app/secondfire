import { useLingui } from "@lingui/react/macro";
import { clockText, hourText } from "@secondfire/i18n/secondfire-home";
import { Pressable, Text, useWindowDimensions, View } from "react-native";
import type { MobileBot } from "../../../../lib/api/mobile-types";
import { Icon } from "./drawing";
import { phoneHours } from "./hours";
import { Face } from "./parts";
import type { PhoneDay } from "./read";
import { type, useInk } from "./theme";

const pct = (value: number): `${number}%` => `${value}%`;
const lines = [0, 1, 2, 3, 4];
export function Today({ day, bots, open }: { day: PhoneDay; bots: MobileBot[]; open: () => void }) {
  const ink = useInk();
  const { t } = useLingui();
  const { fontScale } = useWindowDimensions();
  const { firstHour, lanes, current } = phoneHours(day.day, day.now);
  if (!day.day.length) return null;
  const height = 33 * Math.max(1, fontScale);
  return (
    <Pressable
      onPress={open}
      accessibilityRole="button"
      accessibilityLabel={t`Today. Open the full list`}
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
      <View style={{ flexDirection: "row", alignItems: "center", minHeight: 34 }}>
        <Text style={type("tileTitle", ink.text)}>{t`Today`}</Text>
        <View style={{ flex: 1, minHeight: 26, justifyContent: "center" }}>
          {[1, 2, 3, 4]
            .filter((i) => Math.abs(current - 20 * i) > (fontScale > 1.15 ? 19 : 14))
            .map((i) => (
              <Text
                key={i}
                style={[
                  type("barName", ink.textSoft),
                  { position: "absolute", left: pct(20 * i - 3) },
                ]}
              >
                {hourText(firstHour + i)}
              </Text>
            ))}
          <Text
            style={[
              type("barName", ink.decideText),
              {
                alignSelf: "flex-start",
                left: pct(Math.min(77, Math.max(0, current - 10))),
                backgroundColor: ink.decide,
                borderRadius: 9,
                paddingHorizontal: 7,
                paddingVertical: 2,
                fontVariant: ["tabular-nums"],
              },
            ]}
          >
            {clockText(day.now)}
          </Text>
        </View>
        <View style={{ marginRight: 11 }}>
          <Icon name="nextSmall" color={ink.textSoft} size={16} />
        </View>
      </View>
      {lanes.map(({ botId, spans, nearest }) => {
        const bot = bots.find((b) => b.id === botId);
        const right = current <= 60;
        return (
          <View
            key={botId}
            style={{
              flexDirection: "row",
              height,
              alignItems: "center",
              borderTopColor: ink.lineSoft,
              borderTopWidth: 1,
            }}
          >
            <View style={{ width: 36 }}>{bot ? <Face bot={bot} size={22} /> : null}</View>
            <View style={{ flex: 1, height, justifyContent: "center" }}>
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
                  top: 0,
                  bottom: 0,
                  left: pct(current),
                  width: 1.5,
                  backgroundColor: ink.text,
                }}
              />
              <Text
                numberOfLines={1}
                style={[
                  type("day", nearest.mark.kind === "waiting" ? ink.needsYou : ink.text),
                  {
                    position: "absolute",
                    top: Math.max(4, (height - 19 * fontScale) / 2),
                    paddingHorizontal: 6,
                  },
                  right
                    ? { left: pct(current), right: 4 }
                    : { left: 0, right: pct(100 - current), textAlign: "right" },
                ]}
              >
                {nearest.mark.kind === "waiting" ? t`Waiting for you` : nearest.mark.label}
              </Text>
            </View>
          </View>
        );
      })}
    </Pressable>
  );
}
