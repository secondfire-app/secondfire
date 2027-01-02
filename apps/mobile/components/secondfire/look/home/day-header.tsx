import { useLingui } from "@lingui/react/macro";
import { hourText } from "@secondfire/i18n/secondfire-home";
import { useState } from "react";
import { Text, View } from "react-native";
import { Icon } from "./drawing";
import { arrowInset, arrowSize, hourPositions } from "./hours";
import { type, useInk } from "./theme";

const steps = [1, 2, 3, 4];

export function DayHeader({
  current,
  firstHour,
  time,
}: {
  current: number;
  firstHour: number;
  time: string;
}) {
  const { t } = useLingui();
  const ink = useInk();
  const [width, setWidth] = useState(0);
  const [title, setTitle] = useState(0);
  const [clock, setClock] = useState(0);
  const [ticks, setTicks] = useState(() => steps.map(() => 0));
  const { line, clockLeft, tickLeft, stacked } = hourPositions(current, {
    width,
    title,
    clock,
    ticks,
  });
  const ready = width > 0 && title > 0 && clock > 0;
  return (
    <View aria-hidden onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          minHeight: 34,
          paddingVertical: 6,
          paddingRight: arrowInset,
        }}
      >
        <Text
          onLayout={(event) => setTitle(event.nativeEvent.layout.width)}
          style={[type("tileTitle", ink.text), { flexShrink: 1 }]}
        >{t`Today`}</Text>
        <Icon name="nextSmall" color={ink.textSoft} size={arrowSize} />
      </View>
      <View
        style={[
          { justifyContent: "center", alignItems: "flex-start", opacity: ready ? 1 : 0 },
          ready && stacked
            ? { minHeight: 34, paddingVertical: 6 }
            : { position: "absolute", left: 0, right: 0, top: 0, bottom: 0 },
        ]}
      >
        <View
          style={{
            position: "absolute",
            left: line - 1,
            width: 2,
            bottom: 0,
            height: "50%",
            backgroundColor: ink.text,
          }}
        />
        {steps.map((step, index) => {
          const left = tickLeft[index];
          return (
            <Text
              key={step}
              onLayout={(event) => {
                const next = event.nativeEvent.layout.width;
                setTicks((previous) =>
                  previous[index] === next
                    ? previous
                    : previous.map((size, i) => (i === index ? next : size)),
                );
              }}
              style={[
                type("barName", ink.textSoft),
                {
                  position: "absolute",
                  left: 0,
                  fontVariant: ["tabular-nums"],
                  fontWeight: "400",
                  opacity: left == null ? 0 : 1,
                  transform: [{ translateX: left ?? 0 }],
                },
              ]}
            >
              {hourText(firstHour + step, "compact")}
            </Text>
          );
        })}
        <View
          onLayout={(event) => setClock(event.nativeEvent.layout.width)}
          style={{
            transform: [{ translateX: clockLeft }],
            backgroundColor: ink.decide,
            borderRadius: 7,
            paddingHorizontal: 8,
            paddingVertical: 3,
          }}
        >
          <Text style={[type("barName", ink.decideText), { fontVariant: ["tabular-nums"] }]}>
            {time}
          </Text>
        </View>
      </View>
    </View>
  );
}
