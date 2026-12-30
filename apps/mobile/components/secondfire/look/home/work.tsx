import { useLingui } from "@lingui/react/macro";
import { portraitArt, portraitValue, showReversingMarks } from "@secondfire/core";
import type { HomeJob } from "@secondfire/core/secondfire-home";
import {
  endedText,
  jobResult,
  jobTitle,
  startText,
  workDuration,
} from "@secondfire/i18n/secondfire-home";
import { useRouter } from "expo-router";
import { Pressable, Text, View } from "react-native";
import type { MobileBot } from "../../../../lib/api/mobile-types";
import { Glow } from "./deck";
import { Icon } from "./drawing";
import { Button, Face, Row, Tile } from "./parts";
import type { PhoneDay } from "./read";
import { type, useInk } from "./theme";

export type OpenChat = (botId: string, groupId?: string | null) => void;

function waits(day: PhoneDay, id: string) {
  return (
    day.needs?.cards.some((item) => item.botId === id) ||
    day.needs?.screens.some((screen) => screen.botId === id)
  );
}

export function Pair({ bots, day, open }: { bots: MobileBot[]; day: PhoneDay; open: OpenChat }) {
  const { t } = useLingui();
  const ink = useInk();
  return (
    <View style={{ flexDirection: "row", gap: 12, marginTop: 12 }}>
      {bots.map((bot) => {
        const job = day.jobs.working.find((entry) => entry.run.botId === bot.id);
        const duration = workDuration(job?.run.home?.startedAt, day.now);
        const waiting = !job && waits(day, bot.id);
        const latest =
          !job && !waiting
            ? day.jobs.finished.find((entry) => entry.run.botId === bot.id)
            : undefined;
        const detail = duration
          ? t`At work for ${duration}`
          : job
            ? t({ message: "At work", context: "a bot" })
            : waiting
              ? t({ message: "Waits for you", context: "a bot" })
              : latest
                ? jobResult(latest)
                : bot.description;
        const color = portraitArt(portraitValue(bot), bot.id).color;
        return (
          <Pressable
            key={bot.id}
            accessibilityRole="button"
            onPress={() => open(bot.id, (job ?? latest)?.run.groupId)}
            style={({ pressed }) => ({
              flex: 1,
              minHeight: 158,
              padding: 13,
              borderRadius: 22,
              borderWidth: 1,
              borderColor: ink.line,
              backgroundColor: pressed ? ink.raisedStrong : ink.tileTop,
              overflow: "hidden",
              alignItems: "flex-start",
            })}
          >
            <Glow color={color} place="pair" />
            <Face bot={bot} size={58} status={job?.run.status} />
            <Text
              style={{
                marginTop: "auto",
                paddingTop: 12,
                fontSize: 17,
                fontWeight: "600",
                lineHeight: 22,
                letterSpacing: -0.27,
                color: ink.text,
              }}
            >
              {showReversingMarks(bot.name)}
            </Text>
            {detail ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                {waiting ? (
                  <View
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: 4,
                      backgroundColor: ink.needsYouDot,
                    }}
                  />
                ) : null}
                <Text
                  style={[
                    type("second", waiting ? ink.needsYou : ink.textSoft),
                    { flexShrink: 1, lineHeight: 20 },
                  ]}
                  numberOfLines={3}
                >
                  {showReversingMarks(detail)}
                </Text>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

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
  const name = showReversingMarks(bot.name);
  const running = day.jobs.working.find((job) => job.run.botId === bot.id);
  const finished = day.jobs.finished.filter((job) => job.run.botId === bot.id);
  const color = portraitArt(portraitValue(bot), bot.id).color;
  const label = t`Write to ${name}`;
  const calm = !running && day.needs && day.workingKnown && !waits(day, bot.id);
  return (
    <View
      style={{
        marginTop: 12,
        paddingTop: calm ? 24 : 16,
        paddingHorizontal: 14,
        paddingBottom: 6,
        borderRadius: 22,
        overflow: "hidden",
        backgroundColor: ink.tileTop,
        borderColor: ink.line,
        borderWidth: 1,
      }}
    >
      <Glow color={color} place={calm ? "first" : "solo"} />
      <Pressable
        onPress={() => open(bot.id, running?.run.groupId)}
        accessibilityRole="button"
        style={{
          flexDirection: calm ? "column" : "row",
          alignItems: "center",
          gap: calm ? 12 : 16,
          paddingHorizontal: 2,
        }}
      >
        <Face bot={bot} size={calm ? 96 : 64} status={running?.run.status} />
        <View style={{ flex: calm ? undefined : 1, alignItems: calm ? "center" : "stretch" }}>
          <Text
            style={[
              type("request", ink.text),
              calm ? { fontSize: 22, lineHeight: 28, textAlign: "center" } : null,
            ]}
          >
            {name}
          </Text>
          {running || bot.description ? (
            <Text
              style={[
                type("message", ink.textSoft),
                { fontSize: 15, lineHeight: 20, textAlign: calm ? "center" : "left" },
              ]}
              numberOfLines={3}
            >
              {showReversingMarks(running ? jobTitle(running) : (bot.description ?? ""))}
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
          marginTop: 14,
          marginBottom: 6,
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
      {finished.slice(0, calm ? 3 : 2).map((job) => {
        const label = jobTitle(job);
        const result = jobResult(job);
        return (
          <Row
            key={job.run.runId}
            label={label}
            detail={result !== label ? result : undefined}
            time={endedText(job.run.updatedAt, day.now)}
            face={<Icon name="check" color={ink.done} size={18} />}
            action={() => open(bot.id, job.run.groupId)}
          />
        );
      })}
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
