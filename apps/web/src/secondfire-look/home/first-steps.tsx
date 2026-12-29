import type { IconName } from "@secondfire/secondfire-brand/look-icons";
import { Icon } from "../icons";
import "./first-steps.css";
import { Trans, useLingui } from "@lingui/react/macro";
import type { Bot, OnboardingChecklistStepId } from "@secondfire/contracts";
import { modelCreditsUsd, usdToCredits } from "@secondfire/contracts";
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

type Step = OnboardingChecklistStepId | "mail" | "calendar";
type Steps = NonNullable<ReturnType<typeof useFirstSteps>["checklist"]>;

/**
 * The steps the app already keeps for a new account. Whoever hides them in the chats finds them
 * hidden here too, and the other way round. Null when there is nothing left to do.
 */
export function useFirstSteps(enabled: boolean, bot: Bot | undefined, first: boolean) {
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
  const eligible = enabled && !dismissed;
  // Account rewards still follow exactly the original tasks.
  const setup = useFirstConnections(
    bot,
    eligible && steps.length > 0 && steps.every((step) => !step.rewardCents),
    enabled && first,
  );
  const rows: { id: Step; completed: boolean; rewardCents: number }[] = steps.map((step) => {
    if (
      step.id === "connect_app" &&
      setup.connected !== undefined &&
      (!step.completed || setup.connected)
    ) {
      return { id: "calendar", completed: setup.connected, rewardCents: 0 };
    }
    return step;
  });
  if (setup.address && rows.length) rows.unshift({ id: "mail", completed: true, rewardCents: 0 });
  const done = rows.filter((row) => row.completed).length;
  const total = rows.length;
  const lastConnection =
    setup.waiting && steps.every((step) => step.completed || step.id === "connect_app");
  const shown = eligible && done < total && !lastConnection;
  const ready = shown && !setup.waiting;
  useEffect(() => {
    if (ready) trackChecklist("viewed");
  }, [ready]);
  const dismiss = () => {
    if (key) writeFlag(key, true);
    setDismissed(true);
    trackChecklist("dismissed");
  };
  return {
    setup,
    sources: setup.sources,
    checklist: shown ? { rows, done, total, dismiss, setup } : null,
  };
}

export function FirstSteps({
  bot,
  first: { rows, done, total, dismiss, setup },
  brief,
}: {
  bot: Bot;
  first: Steps;
  /** The same steps fit alongside the day after a first job. */
  brief: boolean;
}) {
  const { t } = useLingui();
  const id = useId();
  const navigate = useNavigate();
  const openPanel = useOpenPanel();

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
      why: setup.connected
        ? t({ message: "Meeting invitations", context: "first steps on Home" })
        : t`Choose which meetings your bot joins`,
      action: setup.connected ? (
        <Trans context="first steps on Home">Meetings</Trans>
      ) : (
        <Trans context="starts a first step">Connect</Trans>
      ),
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
      aria-busy={setup.waiting || undefined}
      data-testid="look-first-steps"
    >
      <header>
        <h2 ref={setup.title} tabIndex={-1} id={id}>
          <Trans>To get started</Trans>
        </h2>
        {!setup.waiting && (
          <b>
            <Trans context="first steps done, out of how many">
              {done} of {total}
            </Trans>
          </b>
        )}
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
        {rows.map((step) => {
          if (setup.waiting)
            return (
              <li key={step.id} aria-hidden="true">
                <i />
                <span className="look-step-placeholder" />
              </li>
            );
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
              {(step.completed && step.id !== "calendar") || !go ? null : (
                <button
                  type="button"
                  className="look-button"
                  aria-label={
                    step.id === "calendar" && step.completed
                      ? t({ message: "Open meetings", context: "connected calendar on Home" })
                      : title
                  }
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
