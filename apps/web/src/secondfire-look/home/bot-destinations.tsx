import { Trans } from "@lingui/react/macro";
import { botPanelPath } from "../bot-panel";
import { useOpenSettings } from "../frame/open-settings";
import { Icon } from "../icons";
import { openNewBot } from "../look-dialogs";
import { Bones, BotFace, NotFresh, Row } from "./parts";
import type { HomeModel } from "./use-home";

export function BotDestinations({
  home,
  section,
}: {
  home: HomeModel;
  section: "computers" | "automations";
}) {
  const { bots, me, readings } = home;
  const openSettings = useOpenSettings();
  if (readings.roster.missing === "waiting") return <Bones rows={3} />;
  if (readings.roster.missing) return <NotFresh reading={readings.roster} />;
  const computers = section === "computers";
  return (
    <>
      {computers && me?.computerSettingsEnabled ? (
        <button type="button" className="look-button" onClick={() => openSettings("computer")}>
          <Icon name="settings" size={16} />
          <Trans>Computer settings</Trans>
        </button>
      ) : null}
      {!bots.length ? (
        <p className="look-quiet">
          <Trans>No bots yet</Trans>{" "}
          {me && !me.webAliasRestricted ? (
            <button type="button" className="look-button" onClick={openNewBot}>
              <Trans>New bot</Trans>
            </button>
          ) : null}
        </p>
      ) : (
        <ul>
          {bots.map((bot) => (
            <Row
              key={bot.id}
              to={botPanelPath(bot.id, section)}
              face={<BotFace bot={bot} size={30} />}
              title={bot.name}
              detail={
                computers ? (
                  <Trans>Open the bot's computer settings</Trans>
                ) : (
                  <Trans>Manage or create automations</Trans>
                )
              }
              end={<Icon name="nextSmall" size={16} />}
            />
          ))}
        </ul>
      )}
    </>
  );
}
