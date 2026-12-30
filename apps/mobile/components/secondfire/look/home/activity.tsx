import { useLingui } from "@lingui/react/macro";
import type { DashboardCardItem } from "@secondfire/contracts";
import { showReversingMarks } from "@secondfire/core";
import { orderedDay } from "@secondfire/core/secondfire-home";
import { cardTitle, clockText } from "@secondfire/i18n/secondfire-home";
import { Text, View } from "react-native";
import type { MobileBot } from "../../../../lib/api/mobile-types";
import { CardFace } from "./deck";
import { Face, Row } from "./parts";
import type { PhoneDay } from "./read";
import { requestPreview } from "./request-words";
import { type, useInk } from "./theme";
import type { OpenChat } from "./work";

type ActivityProps = {
  day: PhoneDay;
  bots: MobileBot[];
  open: OpenChat;
  review: (card: DashboardCardItem) => void;
};
export function Requests({ day, bots, open, review }: ActivityProps) {
  const { t } = useLingui();
  const ink = useInk();
  if (!day.needs) return null;
  if (!day.needs.count)
    return <Text style={type("message", ink.text)}>{t`Nothing to confirm`}</Text>;
  return (
    <>
      {day.needs.screens.map((screen) => {
        const bot = bots.find((b) => b.id === screen.botId);
        return (
          <Row
            key={screen.threadId}
            label={t`Needs you at the computer`}
            detail={bot && showReversingMarks(bot.name)}
            icon="screen"
            face={bot ? <Face bot={bot} /> : null}
            action={() => open(screen.botId, screen.groupId)}
          />
        );
      })}
      {day.needs.cards.map((card) => (
        <Row
          key={card.id}
          label={requestPreview(card, cardTitle(card))}
          detail={showReversingMarks(card.botName)}
          face={
            <View style={{ marginRight: 6 }}>
              <CardFace card={card} size={32} />
            </View>
          }
          action={() => review(card)}
        />
      ))}
    </>
  );
}

export function DayList({ day, bots, open, review }: ActivityProps) {
  const { t } = useLingui();
  const labels = {
    done: t`Finished`,
    ran: t`Started`,
    waiting: t`Waiting for you`,
    running: t`At work`,
    failed: t`Failed`,
    planned: t`Scheduled`,
  };
  return orderedDay(day.day, day.now.getHours() * 60 + day.now.getMinutes()).map((mark) => {
    const bot = bots.find((b) => b.id === mark.botId);
    if (!bot) return null;
    const at = new Date(day.now);
    if (mark.from !== null) at.setHours(0, mark.from, 0, 0);
    const request = day.needs?.cards.find((card) => card.id === mark.id);
    const job = [...day.jobs.working, ...day.jobs.finished, ...day.jobs.failed].find(
      (job) => job.run.runId === mark.id,
    );
    return (
      <Row
        key={mark.id}
        face={<Face bot={bot} size={32} />}
        label={mark.label}
        detail={[
          showReversingMarks(bot.name),
          labels[mark.kind],
          mark.from !== null ? clockText(at) : "",
        ]
          .filter(Boolean)
          .join(" · ")}
        action={() => (request ? review(request) : open(bot.id, job?.run.groupId))}
      />
    );
  });
}
