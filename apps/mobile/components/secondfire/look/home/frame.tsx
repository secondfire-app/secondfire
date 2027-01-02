import { useLingui } from "@lingui/react/macro";
import type { DashboardCardItem } from "@secondfire/contracts";
import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { selectedSpaceId } from "../../../../lib/api/api";
import { currentSessionGeneration } from "../../../../lib/api/session";
import { DayList, Requests } from "./activity";
import { PhoneBar } from "./bar";
import { Ask } from "./compose";
import { RequestDeck } from "./deck";
import { FewDay } from "./few-day";
import { More } from "./more";
import { PageFade } from "./page-fade";
import { Button, Row, Tile } from "./parts";
import { usePhoneDay } from "./read";
import { Sheet } from "./sheet";
import { Counts, Heading, useNextWords } from "./summary";
import type { PhoneFrameProps } from "./tabs";
import { type, useInk } from "./theme";
import { Today } from "./today";
import { Steps, Welcome } from "./welcome";
import type { OpenChat } from "./work";
import { Automations, BotWork, JobRows, Pair } from "./work";

type Panel = "ask" | "spaces" | "requests" | "work" | "today";
type Opening = { panel: Panel; botId?: string };

export function PhoneHome(props: PhoneFrameProps) {
  const { t } = useLingui();
  const ink = useInk();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { inbox, tab, switchTo, checklist, create, select } = props;
  const { me, bots, spaces } = inbox;
  const day = usePhoneDay(inbox);
  const space = spaces.find((item) => item.id === me?.spaceId);
  const [sheet, show] = useState<Opening | null>(null);
  const after = useRef<(() => void) | null>(null);
  const [dismissed, dismiss] = useState<ReadonlySet<string>>(() => new Set());
  const titles: Record<Panel, string> = {
    ask: t({ message: "Ask", context: "phone Home" }),
    spaces: t({ message: "Spaces", context: "phone Home" }),
    requests: t`Waiting for you`,
    work: t`At work`,
    today: t`Today`,
  };
  const next = useNextWords(day, bots);
  const open = (action: () => void) => {
    if (!sheet) {
      action();
      return;
    }
    const session = currentSessionGeneration();
    const selected = selectedSpaceId();
    after.current = () => {
      if (session === currentSessionGeneration() && selected === selectedSpaceId()) action();
    };
    show(null);
  };
  const onDismiss = () => {
    const action = after.current;
    after.current = null;
    if (day.ready) action?.();
  };
  const chat: OpenChat = (botId, groupId) =>
    open(() => {
      if (groupId)
        router.push({ pathname: "/group-thread", params: { groupId, spaceId: me?.spaceId } });
      else router.push({ pathname: "/thread", params: { botId, spaceId: me?.spaceId } });
    });
  const newBot = () => open(() => create(me?.spaceId));
  const review = (card: DashboardCardItem) =>
    open(() => router.push({ pathname: "/dashboard", params: { homeCard: card.id } }));
  const ask = (botId?: string) => show({ panel: "ask", botId });
  const many = bots.length > 2;
  const first = day.first ? bots[0] : undefined;
  const activity = { day, bots, open: chat, review };
  const section = () => {
    if (!me || !day.ready)
      return day.failed ? (
        <Button label={t`Try again`} action={() => void inbox.refreshBots()} />
      ) : (
        <ActivityIndicator />
      );
    if (tab === "more")
      return <More me={me} space={space?.name} spaces={() => show({ panel: "spaces" })} />;
    if (tab === "automations") return <Automations bots={bots} day={day} create={newBot} />;
    return (
      <>
        <Heading
          me={me}
          now={day.now}
          space={space?.name}
          spaces={() => show({ panel: "spaces" })}
          second={next}
        />
        {many ? (
          <Counts
            day={day}
            requests={() => show({ panel: "requests" })}
            working={() => show({ panel: "work" })}
          />
        ) : null}
        {day.requestsLoading ? <ActivityIndicator accessibilityLabel={t`Loading…`} /> : null}
        {day.failed ? (
          <View style={{ marginTop: 12 }}>
            <Button
              secondary
              label={t`Cannot refresh Home. Try again`}
              action={() => void day.refresh()}
            />
          </View>
        ) : null}
        {first ? (
          <Welcome
            key={first.threadId}
            bot={first}
            userId={me.userId}
            day={day}
            open={() => chat(first.id)}
            off={dismissed.has(first.threadId)}
            dismiss={() => dismiss((keys) => new Set([...keys, first.threadId]))}
          />
        ) : (
          <RequestDeck {...activity} space={space?.name} />
        )}
        {!many && !first && day.needs && day.needs.count > 1 ? (
          <Row label={t`All requests`} icon="layers" action={() => show({ panel: "requests" })} />
        ) : null}
        {!bots.length ? (
          <View style={{ marginTop: 20 }}>
            <Button label={t`Create a bot`} action={newBot} />
          </View>
        ) : null}
        {bots.length === 2 ? (
          <Pair bots={bots} day={day} open={chat} />
        ) : bots.length === 1 && !first && bots[0] ? (
          <BotWork bot={bots[0]} day={day} open={chat} ask={() => ask(bots[0]?.id)} />
        ) : null}
        {bots.length === 1 ? (
          <Steps
            checklist={checklist}
            ask={() => ask()}
            create={newBot}
            automate={() => switchTo("automations")}
          />
        ) : null}
        {many ? (
          <Today day={day} bots={bots} open={() => show({ panel: "today" })} />
        ) : !first ? (
          <FewDay
            day={day}
            bots={bots}
            open={() => show({ panel: "today" })}
            automations={() => switchTo("automations")}
          />
        ) : null}
        {many && day.jobs.working.length ? (
          <Tile title={t`At work`}>
            <JobRows jobs={day.jobs.working} bots={bots} open={chat} now={day.now} />
          </Tile>
        ) : null}
        {day.jobsKnown && day.jobs.failed.length ? (
          <Tile title={t`Failed`}>
            <JobRows jobs={day.jobs.failed} bots={bots} open={chat} now={day.now} />
          </Tile>
        ) : null}
        {many && day.jobsKnown && day.jobs.finished.length ? (
          <Tile title={t`Recently completed chats`}>
            <JobRows jobs={day.jobs.finished.slice(0, 4)} bots={bots} open={chat} now={day.now} />
          </Tile>
        ) : null}
      </>
    );
  };
  return (
    <View style={{ flex: 1, backgroundColor: ink.page }}>
      {tab === "chat" ? (
        props.chat
      ) : (
        <ScrollView
          key={tab}
          style={{ flex: 1 }}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            paddingTop: insets.top + 7,
            paddingBottom: insets.bottom + 88,
            paddingLeft: insets.left + 16,
            paddingRight: insets.right + 16,
          }}
          refreshControl={
            day.ready ? (
              <RefreshControl refreshing={day.refreshing} onRefresh={() => void day.refresh()} />
            ) : undefined
          }
        >
          {section()}
        </ScrollView>
      )}
      {tab !== "chat" ? <PageFade /> : null}
      <PhoneBar
        current={tab}
        go={switchTo}
        ask={() => ask()}
        count={day.ready ? day.needs?.count : undefined}
      />
      <Sheet
        title={sheet ? titles[sheet.panel] : ""}
        visible={day.ready && !!sheet}
        close={() => show(null)}
        onDismiss={onDismiss}
      >
        {day.ready && sheet?.panel === "spaces" ? (
          <>
            {spaces
              .filter((item) => !item.paused)
              .map((item) => (
                <Row
                  key={item.id}
                  icon={item.shared ? "layers" : "lock"}
                  label={item.name}
                  selected={item.id === me?.spaceId}
                  action={() =>
                    open(() => {
                      if (item.id !== me?.spaceId) void select(item.id);
                    })
                  }
                />
              ))}
            {me?.labsAvailable && !me.webAliasRestricted ? (
              <Row
                icon="settings"
                label={t`Manage Spaces`}
                action={() => open(() => router.push("/spaces"))}
              />
            ) : null}
          </>
        ) : null}
        {day.ready && me && sheet?.panel === "ask" ? (
          <Ask selected={sheet.botId} userId={me.userId} bots={bots} open={chat} create={newBot} />
        ) : null}
        {day.ready && sheet?.panel === "work" ? (
          day.jobs.working.length ? (
            <JobRows jobs={day.jobs.working} bots={bots} open={chat} now={day.now} />
          ) : (
            <Text style={type("message", ink.textSoft)}>{t`No bots at work`}</Text>
          )
        ) : null}
        {day.ready && sheet?.panel === "requests" ? <Requests {...activity} /> : null}
        {day.ready && sheet?.panel === "today" ? <DayList {...activity} /> : null}
      </Sheet>
    </View>
  );
}
