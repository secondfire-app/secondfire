import { useLingui } from "@lingui/react/macro";
import { showReversingMarks } from "@secondfire/core";
import { firstName, initials } from "@secondfire/core/secondfire-home";
import { dateText, greetingText, startText } from "@secondfire/i18n/secondfire-home";
import { useRouter } from "expo-router";
import { Pressable, Text, View } from "react-native";
import type { MobileMe } from "../../../../lib/api/mobile-types";
import { activeOrganization, useOrganizations } from "../../../../lib/spaces/organizations";
import { Icon, Mark } from "./drawing";
import type { PhoneDay } from "./read";
import { type, useInk } from "./theme";

export function Heading({
  me,
  now,
  space,
  spaces,
  second,
}: {
  me: MobileMe;
  now: Date;
  space?: string;
  spaces: () => void;
  second: string;
}) {
  const { t } = useLingui();
  const ink = useInk();
  const router = useRouter();
  const name = firstName(me.name);
  const person = initials(me.name);
  const company = activeOrganization(useOrganizations().data)?.name;
  return (
    <>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 6,
          marginLeft: 5,
          marginBottom: 8,
          minHeight: 44,
        }}
      >
        <Pressable
          onPress={spaces}
          accessibilityRole="button"
          accessibilityLabel={
            [company, space].filter(Boolean).join(", ") ||
            t({ message: "Spaces", context: "phone Home" })
          }
          style={{ flex: 1, minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8 }}
        >
          <Mark />
          {company && company !== space ? (
            <Text
              numberOfLines={1}
              style={[type("second", ink.text), { flexShrink: 1, fontWeight: "600" }]}
            >
              {company}
            </Text>
          ) : null}
          <Text numberOfLines={1} style={[type("second", ink.textSoft), { flexShrink: 1 }]}>
            {space || t({ message: "Spaces", context: "phone Home" })}
          </Text>
          <Icon name="downSmall" size={15} color={ink.textSoft} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t`Account`}
          onPress={() => router.push("/account")}
          hitSlop={6}
          style={{
            width: 36,
            height: 36,
            borderRadius: 18,
            backgroundColor: ink.raisedStrong,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {person ? (
            <Text style={type("barName", ink.text)} numberOfLines={1} adjustsFontSizeToFit>
              {person}
            </Text>
          ) : (
            <Icon name="person" color={ink.text} />
          )}
        </Pressable>
      </View>
      <View accessibilityRole="header" style={{ marginHorizontal: 6 }}>
        <Text style={type("greeting", ink.text)}>{greetingText(now, name)}</Text>
        <Text style={type("greeting", ink.textFaint)}>{second}</Text>
      </View>
    </>
  );
}

export function useNextWords(day: PhoneDay, firstName?: string) {
  const { t } = useLingui();
  if (day.first && firstName) return t`Here is ${firstName}.`;
  const bot = showReversingMarks(day.needs?.cards[0]?.botName ?? "");
  if (bot && day.needs?.count === 1) return t`${bot} is waiting for your answer.`;
  const next = day.starts.today[0];
  if (next) {
    const time = startText(new Date(next.at), day.now);
    return t`Next automation ${time}.`;
  }
  return dateText(day.now);
}

export function Counts({
  day,
  requests,
  working,
}: {
  day: PhoneDay;
  requests: () => void;
  working: () => void;
}) {
  const { t } = useLingui();
  const ink = useInk();
  const count = day.needs?.count;
  const active = day.jobs.working.length;
  return (
    <View
      style={{
        marginHorizontal: 6,
        marginTop: 1,
        marginBottom: -8,
        flexDirection: "row",
        columnGap: 17,
        flexWrap: "wrap",
        alignItems: "center",
      }}
    >
      {count !== undefined ? (
        <Pressable
          onPress={requests}
          accessibilityRole="button"
          style={{ minHeight: 44, flexDirection: "row", gap: 6, alignItems: "center" }}
        >
          {count ? (
            <View
              style={{ height: 7, width: 7, borderRadius: 4, backgroundColor: ink.needsYouDot }}
            />
          ) : null}
          <Text style={type("second", ink.textSoft)}>
            {count === 0
              ? t`Nothing to confirm`
              : count === 1
                ? t`1 waiting for you`
                : t`${count} waiting for you`}
          </Text>
        </Pressable>
      ) : null}
      {day.workingKnown ? (
        <Pressable
          onPress={working}
          accessibilityRole="button"
          style={{ minHeight: 44, flexDirection: "row", gap: 6, alignItems: "center" }}
        >
          <View
            style={{
              height: 11,
              width: 11,
              borderRadius: 6,
              borderWidth: 3,
              borderColor: ink.raisedStrong,
              backgroundColor: ink.text,
            }}
          />
          <Text style={type("second", ink.textSoft)}>{t`${active} at work`}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
