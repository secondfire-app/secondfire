import type { IconName } from "@secondfire/secondfire-brand/look-icons";
import { Icon } from "../icons";
import "./first-steps.css";
import { Trans, useLingui } from "@lingui/react/macro";
import type { Bot, OnboardingChecklistStepId } from "@secondfire/contracts";
import { modelCreditsUsd, summarizeOnboardingChecklist, usdToCredits } from "@secondfire/contracts";
import { formatCredits } from "@secondfire/i18n/billing";
import { SecondfireMark } from "@secondfire/secondfire-brand/web";
import { cn } from "@secondfire/ui-web";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useEffect, useId, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  DISMISSED_PREFIX,
  readFlag,
  trackChecklist,
  writeFlag,
} from "../../components/account/OnboardingChecklist";
import { useBilling } from "../../components/billing/SubscriptionGate";
import { useQueryUserId } from "../../lib/query/query";
import { isOnboardingChecklistIncomplete } from "../../lib/query/space-changes";
import { botPanelPath } from "../bot-panel";
import { useOpenPanel, useOpenSettings } from "../frame/open-settings";
import { openNewBot } from "../look-dialogs";
import { useLookQueries } from "../look-reads";
import { useFirstConnections } from "./first-connections";

type Steps = NonNullable<ReturnType<typeof useFirstSteps>>;

/**
 * The steps the app already keeps for a new account. Whoever hides them in the chats finds them
 * hidden here too, and the other way round. Null when there is nothing left to do.
 */
export function useFirstSteps(enabled: boolean) {
  const userId = useQueryUserId();
  const queries = useLookQueries();
  const key = userId ? `${DISMISSED_PREFIX}${userId}` : null;
  const [dismissed, setDismissed] = useState(() => key !== null && readFlag(key));
  const read = useQuery({
    ...queries.onboarding.checklist.queryOptions(),
    enabled: enabled && !dismissed,
    refetchOnWindowFocus: ({ state }) =>
      isOnboardingChecklistIncomplete(state.data) ? "always" : false,
    refetchOnReconnect: ({ state }) =>
      isOnboardingChecklistIncomplete(state.data) ? "always" : false,
  });
  const steps = read.data?.eligible ? read.data.steps : [];
  const { completedCount, totalCount } = summarizeOnboardingChecklist(steps);
  const shown = enabled && !dismissed && completedCount < totalCount;
  useEffect(() => {
    if (shown) trackChecklist("viewed");
  }, [shown]);
  if (!shown) return null;
  const dismiss = () => {
    if (key) writeFlag(key, true);
    setDismissed(true);
    trackChecklist("dismissed");
  };
  return { steps, dismiss };
}

export function FirstSteps({
  bot,
  first: { steps, dismiss },
  brief,
}: {
  bot: Bot;
  first: Steps;
  /** Beside a bot that already works, only what is left to do. */
  brief: boolean;
}) {
  const { t } = useLingui();
  const id = useId();
  const navigate = useNavigate();
  const openPanel = useOpenPanel();

  // Account rewards belong to the original steps, even when a mailbox is already available.
  const setup = useFirstConnections(bot, !brief && steps.every((step) => !step.rewardCents));
  type Step = OnboardingChecklistStepId | "mail" | "calendar";
  const rows = steps.map((step): { id: Step; completed: boolean; rewardCents: number } => {
    if (step.id === "first_message" && setup.address) {
      return { id: "mail", completed: true, rewardCents: 0 };
    }
    if (step.id === "connect_app" && setup.connected !== undefined) {
      return { id: "calendar", completed: setup.connected, rewardCents: 0 };
    }
    return step;
  });
  const done = rows.filter((step) => step.completed).length;
  const total = rows.length;
  const openChat = () => navigate(`/app/${bot.id}`);
  const what: Record<
    Step,
    { icon: IconName; title: string; why: string; action?: ReactNode; go?: () => void }
  > = {
    mail: {
      icon: "mail",
      title: t({ message: "Mail connected", context: "first steps on Home" }),
      why: setup.address ?? "",
    },
    calendar: {
      icon: "calendar",
      title: setup.connected
        ? t({ message: "Calendar connected", context: "first steps on Home" })
        : t({ message: "Connect your calendar", context: "first steps on Home" }),
      why: t`Choose which meetings your bot joins`,
      action: <Trans context="starts a first step">Connect</Trans>,
      go: setup.open,
    },
    first_message: {
      icon: "chat",
      title: t`Write a message`,
      why: t`Ask for a first job`,
      action: <Trans context="starts a first step">Write</Trans>,
      go: openChat,
    },
    connect_app: {
      icon: "plug",
      title: t`Connect an app`,
      why: t`Email, calendar, files and more`,
      action: <Trans context="starts a first step">Connect</Trans>,
      go: () => openPanel({ kind: "integrations" }),
    },
    create_routine: {
      icon: "repeat",
      title: t`Create an automation`,
      why: t`A job that starts by itself`,
      action: <Trans context="starts a first step">Create</Trans>,
      go: () => navigate(botPanelPath(bot.id, "automations")),
    },
    second_bot: {
      icon: "star",
      title: t`Add a second bot`,
      why: t`One for each trade`,
      action: <Trans context="starts a first step">Add</Trans>,
      go: openNewBot,
    },
  };
  return (
    <section
      className={cn("look-tile look-steps", brief && "look-steps-brief")}
      aria-labelledby={id}
      data-testid="look-first-steps"
    >
      <header>
        <h2 id={id}>
          <Trans>To get started</Trans>
        </h2>
        <b>
          <Trans context="first steps done, out of how many">
            {done} of {total}
          </Trans>
        </b>
        <button
          type="button"
          aria-label={t`Do not show the first steps again`}
          title={t`Do not show again`}
          onClick={dismiss}
        >
          <Icon name="close" />
        </button>
      </header>
      <ul>
        {rows
          .filter((step) => !brief || !step.completed)
          .map((step) => {
            const { icon, title, why, action, go } = what[step.id];
            const drawing = step.completed ? "check" : icon;
            return (
              <li key={step.id} data-done={step.completed || undefined}>
                <i>
                  <Icon name={drawing} size={17} />
                </i>
                <span>
                  <b>
                    {title}
                    {step.completed ? (
                      <span className="sr-only">
                        , <Trans context="a first step">done</Trans>
                      </span>
                    ) : null}
                  </b>
                  <span>{step.rewardCents > 0 ? t`+${step.rewardCents} credits` : why}</span>
                </span>
                {step.completed || !go ? null : (
                  <button
                    type="button"
                    className="look-button"
                    aria-label={title}
                    onClick={() => {
                      if (step.id !== "calendar" && step.id !== "mail") {
                        trackChecklist("step_clicked", step.id);
                      }
                      go();
                    }}
                  >
                    {action}
                  </button>
                )}
              </li>
            );
          })}
      </ul>
      {brief ? null : <StartingCredits />}
      {setup.dialog}
    </section>
  );
}

/** What a new account can spend, where the install sells credits. */
function StartingCredits() {
  const { i18n } = useLingui();
  const openSettings = useOpenSettings();
  const credits = usdToCredits(modelCreditsUsd(useBilling().status) ?? 0);
  if (credits === 0) return null;
  return (
    <p className="look-credits">
      <SecondfireMark size={15} />
      <span>
        <Trans>
          <b>{formatCredits(credits, i18n.locale)}</b> to start with
        </Trans>
      </span>
      <button
        type="button"
        className="look-button"
        data-tone="quiet"
        onClick={() => openSettings("usage")}
      >
        <Trans>How they are used</Trans>
      </button>
    </p>
  );
}
