import { Trans, useLingui } from "@lingui/react/macro";
import type { Bot } from "@secondfire/contracts";
import { suggestedFlame } from "@secondfire/core";
import { Portrait } from "@secondfire/secondfire-brand/web";
import { useId, useState } from "react";
import { readFlag, writeFlag } from "../../components/account/OnboardingChecklist";
import { Icon } from "../icons";
import { suggestNewBot } from "../look-dialogs";

/** Beside the first bot, offer a different trade in the regular new-bot dialog. */
export function OtherJobs({ bot, userId }: { bot: Bot; userId: string }) {
  const { t } = useLingui();
  const heading = useId();
  const key = `secondfire.hideBotSuggestions.${userId}.${bot.spaceId}`;
  const [hidden, setHidden] = useState(() => readFlag(key));
  if (hidden) return null;
  const current = suggestedFlame(bot.name, bot.description);
  const ideas = [
    {
      name: t({ message: "Accounting", context: "name of a suggested bot" }),
      job: t({ message: "Records invoices", context: "example job for a bot" }),
    },
    {
      name: t({ message: "Calendar", context: "name of a suggested bot" }),
      job: t({ message: "Schedules site visits", context: "example job for a bot" }),
    },
    {
      name: t({ message: "Quotes", context: "name of a suggested bot" }),
      job: t({ message: "Prepares quotes", context: "example job for a bot" }),
    },
  ].flatMap((idea) => {
    const value = suggestedFlame(idea.name);
    return value && value !== current ? [{ ...idea, value }] : [];
  });
  if (!ideas.length) return null;
  return (
    <section className="look-tile look-ideas" aria-labelledby={heading}>
      <header>
        <h2 id={heading}>
          <Trans context="ideas for a second bot">Another trade?</Trans>
        </h2>
        <button
          type="button"
          aria-label={t`Hide these suggestions`}
          title={t`Hide these suggestions`}
          onClick={() => {
            setHidden(true);
            writeFlag(key, true);
          }}
        >
          <Icon name="close" size={15} />
        </button>
      </header>
      {ideas.slice(0, 2).map(({ name, job, value }) => (
        <button key={value} type="button" className="look-row" onClick={() => suggestNewBot(name)}>
          <Portrait value={value} identity={value} size={30} still />
          <span className="look-row-text">
            <b>{name}</b>
            <span>{job}</span>
          </span>
          <Icon name="plus" size={16} />
        </button>
      ))}
    </section>
  );
}
