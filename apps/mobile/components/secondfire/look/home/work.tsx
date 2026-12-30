import { useLingui } from "@lingui/react/macro";
import { portraitArt, portraitValue } from "@secondfire/core";
import type { HomeJob } from "@secondfire/core/secondfire-home";
import { endedText, jobResult, jobTitle, startText } from "@secondfire/i18n/secondfire-home";
import { useRouter } from "expo-router";
import { Pressable, Text, View } from "react-native";
import type { MobileBot } from "../../../../lib/api/mobile-types";
import { Glow } from "./deck";
import { Icon } from "./drawing";
import { Button, Face, Row, Tile } from "./parts";
import type { PhoneDay } from "./read";
import { type, useInk } from "./theme";

export type OpenChat = (botId: string, groupId?: string | null) => void;

export function BotWork({
  bot,
  day,
  open,
  ask,
}: {
  bot: MobileBot;
  day: PhoneDay;
  open: OpenChat;
  ask: () => void;
}) {
  const { t } = useLingui();
  const ink = useInk();
  const name = bot.name;
  const running = day.jobs.working.find((job) => job.run.botId === bot.id);
  const finished = day.jobs.finished.filter((job) => job.run.botId === bot.id && !job.run.groupId);
  const color = portraitArt(portraitValue(bot), bot.id).color;
  const label = t`Write to ${name}`;
  return (
    <View
      style={{
        marginTop: 12,
        paddingTop: 16,
        paddingHorizontal: 14,
        paddingBottom: 6,
        borderRadius: 22,
        overflow: "hidden",
        backgroundColor: ink.tileTop,
        borderColor: ink.line,
        borderWidth: 1,
      }}
    >
      <View style={{ position: "absolute", left: 0, right: 0, top: 0, height: 205, opacity: 0.2 }}>
        <Glow color={color} />
      </View>
      <Pressable
        onPress={() => open(bot.id)}
        accessibilityRole="button"
        style={{ flexDirection: "row", alignItems: "center", gap: 14 }}
      >
        <Face bot={bot} size={66} />
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={type("request", ink.text)}>{bot.name}</Text>
          {running || bot.description ? (
            <Text style={type("message", ink.textSoft)} numberOfLines={3}>
              {running ? jobTitle(running) : bot.description}
            </Text>
          ) : null}
        </View>
      </Pressable>
      <Pressable
        accessibilityLabel={label}
        accessibilityRole="button"
        onPress={ask}
        style={{
          flexDirection: "row",
          gap: 12,
          marginVertical: 10,
          alignItems: "center",
          paddingHorizontal: 14,
          paddingVertical: 10,
          minHeight: 50,
          backgroundColor: ink.raised,
          borderColor: ink.lineStrong,
          borderWidth: 1,
          borderRadius: 25,
        }}
      >
        <Text style={[type("message", ink.textSoft), { flex: 1 }]}>{label}</Text>
        <Icon name="edit" color={ink.text} size={18} />
      </Pressable>
      {finished.slice(0, 3).map((job) => (
        <Row
          key={job.run.runId}
          label={jobResult(job)}
          detail={endedText(job.run.updatedAt, day.now)}
          face={<Icon name="check" color={ink.done} size={18} />}
          action={() => open(bot.id)}
        />
      ))}
    </View>
  );
}

export function JobRows({
  jobs,
  bots,
  open,
  now,
}: {
  jobs: HomeJob[];
  bots: MobileBot[];
  open: OpenChat;
  now: Date;
}) {
  return jobs.map((job) => {
    const { run } = job;
    const bot = bots.find((b) => b.id === run.botId);
    const finished = run.status === "completed";
    return (
      <Row
        key={run.runId}
        face={bot ? <Face bot={bot} size={30} status={run.status} /> : null}
        action={() => open(run.botId, run.groupId)}
        label={finished ? jobResult(job) : jobTitle(job)}
        detail={[bot?.name, finished ? endedText(run.updatedAt, now) : null]
          .filter(Boolean)
          .join(" · ")}
      />
    );
  });
}

export function Automations({
  bots,
  day,
  create,
}: {
  bots: MobileBot[];
  day: PhoneDay;
  create: () => void;
}) {
  const { t } = useLingui();
  const router = useRouter();
  const ink = useInk();
  return (
    <>
      <Text
        accessibilityRole="header"
        style={[type("pageTitle", ink.text), { marginHorizontal: 6 }]}
      >{t`Automations`}</Text>
      {!bots.length ? (
        <View style={{ marginTop: 20 }}>
          <Button label={t`Create a bot`} action={create} />
        </View>
      ) : null}
      {day.routinesLoading ? (
        <Text style={[type("message", ink.textSoft), { marginTop: 18 }]}>{t`Loading…`}</Text>
      ) : null}
      {bots.map((bot) => {
        const list = day.routines.find((item) => item.botId === bot.id)?.routines ?? [];
        return (
          <Tile key={bot.id}>
            <Row
              face={<Face bot={bot} />}
              label={bot.name}
              icon="repeat"
              action={() =>
                router.push({ pathname: "/routines", params: { botId: bot.id, name: bot.name } })
              }
            />
            {list.map((routine) => (
              <Row
                key={routine.id}
                icon={routine.active ? "repeat" : "pause"}
                label={routine.name}
                detail={
                  !routine.active
                    ? t`Paused`
                    : routine.nextRunAt
                      ? startText(new Date(routine.nextRunAt), day.now)
                      : undefined
                }
                action={() =>
                  router.push({
                    pathname: "/routine",
                    params: {
                      botId: bot.id,
                      botName: bot.name,
                      routineId: routine.id,
                      origin: "profile",
                    },
                  })
                }
              />
            ))}
          </Tile>
        );
      })}
    </>
  );
}
