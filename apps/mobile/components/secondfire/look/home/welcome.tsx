import { useLingui } from "@lingui/react/macro";
import { portraitArt, portraitValue, showReversingMarks } from "@secondfire/core";
import { cardTitle, firstJobDraft } from "@secondfire/i18n/secondfire-home";
import { useIsFocused, useRouter } from "expo-router";
import { useContext } from "react";
import { Text, View } from "react-native";
import type { MobileBot } from "../../../../lib/api/mobile-types";
import { useSpaceChanges } from "../../../../lib/api/roster-signals";
import { refreshRpcQueriesAfterInFlight, rpcQuery } from "../../../../lib/query/query";
import { useScreenQuery } from "../../../../lib/query/screen-query";
import { PhonePortraits } from "../context";
import { Draft } from "./compose";
import { Glow } from "./deck";
import { Face, Row, Tile } from "./parts";
import type { PhoneDay } from "./read";
import { requestPreview } from "./request-words";
import type { PhoneFrameProps } from "./tabs";
import { type, useInk } from "./theme";

export function Welcome({
  bot,
  day,
  userId,
  open,
  off,
  dismiss,
}: {
  bot: MobileBot;
  day: PhoneDay;
  userId: string;
  open: () => void;
  off: boolean;
  dismiss: () => void;
}) {
  const opening = day.needs?.cards[0];
  const ink = useInk();
  const portrait = useContext(PhonePortraits)?.get(bot.id)?.value ?? portraitValue(bot);
  const tint = portraitArt(portrait, bot.id).color;
  const focused = useIsFocused();
  const enabled = focused && !off && !opening && !!day.needs;
  const source = useScreenQuery(
    rpcQuery("dashboard/homeSources", { botId: bot.id }, undefined, { timeoutMs: 30_000 }),
    { enabled },
  );
  const refresh = () => refreshRpcQueriesAfterInFlight("dashboard/homeSources");
  useSpaceChanges("integrations", refresh, enabled);
  useSpaceChanges("capabilities", refresh, enabled);
  const example =
    enabled && source.isSuccess
      ? firstJobDraft({ name: bot.name, description: bot.description ?? "" }, source.data)
      : undefined;
  return (
    <View
      style={{
        marginTop: 12,
        padding: 14,
        paddingTop: 24,
        gap: 12,
        borderRadius: 22,
        borderWidth: 1,
        borderColor: ink.line,
        backgroundColor: ink.tileTop,
        overflow: "hidden",
      }}
    >
      <Glow place="first" color={tint} />
      <View style={{ alignItems: "center" }}>
        <Face bot={bot} size={104} />
        <Text
          style={[
            type("request", ink.text),
            { marginTop: 12, fontSize: 22, lineHeight: 28, textAlign: "center" },
          ]}
        >
          {showReversingMarks(bot.name)}
        </Text>
        {bot.description ? (
          <Text
            style={[
              type("second", ink.textSoft),
              { textAlign: "center", fontSize: 15.5, lineHeight: 21 },
            ]}
          >
            {showReversingMarks(bot.description)}
          </Text>
        ) : null}
        {opening ? (
          <Text style={[type("message", ink.text), { marginTop: 8, textAlign: "center" }]}>
            {requestPreview(opening, cardTitle(opening))}
          </Text>
        ) : null}
      </View>
      <Draft userId={userId} bot={bot} open={open} example={example} dismissExample={dismiss} />
    </View>
  );
}

export function Steps({
  checklist,
  ask,
  create,
  automate,
}: {
  checklist: PhoneFrameProps["checklist"];
  ask: () => void;
  create: () => void;
  automate: () => void;
}) {
  const { t } = useLingui();
  const router = useRouter();
  const ink = useInk();
  const steps = checklist.data?.steps;
  if (!checklist.visible || !steps?.length || steps.every((step) => step.completed)) return null;
  const tasks = {
    first_message: { name: t`Write a message`, action: ask, icon: "chat" },
    connect_app: {
      name: t`Connect an app`,
      action: () => router.push("/integrations"),
      icon: "plug",
    },
    create_routine: { name: t`Create an automation`, action: automate, icon: "repeat" },
    second_bot: { name: t`Create a second bot`, action: create, icon: "plus" },
  } as const;
  const count = steps.filter((step) => step.completed).length;
  const total = steps.length;
  return (
    <Tile>
      <View
        style={{
          padding: 9,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <Text accessibilityRole="header" style={type("tileTitle", ink.text)}>
          {t({ message: "Get started", context: "phone Home" })}
        </Text>
        <Text style={type("second", ink.textSoft)}>{t`${count} of ${total}`}</Text>
      </View>
      {steps.map((step) => (
        <Row
          key={step.id}
          label={tasks[step.id].name}
          icon={step.completed ? "check" : tasks[step.id].icon}
          detail={step.completed ? t`Done` : undefined}
          action={tasks[step.id].action}
        />
      ))}
      <Row label={t`Hide these steps`} icon="close" action={checklist.dismiss} />
    </Tile>
  );
}
