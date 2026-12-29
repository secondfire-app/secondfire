import "./first-steps.css";
import { Trans, useLingui } from "@lingui/react/macro";
import type { Bot, OnboardingChecklistStepId } from "@secondfire/contracts";
import { modelCreditsUsd, summarizeOnboardingChecklist, usdToCredits } from "@secondfire/contracts";
import { formatCredits } from "@secondfire/i18n/billing";
import { SecondfireMark } from "@secondfire/secondfire-brand/web";
import { cn } from "@secondfire/ui-web";
import { useQuery } from "@tanstack/react-query";
import type { LucideIcon } from "lucide-react";
import { Check, MessageSquare, Plug, Repeat, Star, X } from "lucide-react";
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
import { rightPanelStorageKey, writeRightPanelState } from "../../pages/shell/right-panel-state";
import { useOpenPanel, useOpenSettings } from "../frame/open-settings";
import { openNewBot } from "../look-dialogs";
import { useLookQueries, useWindowSpaceId } from "../look-reads";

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
  const { completedCount: done, totalCount: total } = summarizeOnboardingChecklist(steps);
  const shown = enabled && !dismissed && done < total;
  useEffect(() => {
    if (shown) trackChecklist("viewed");
  }, [shown]);
  if (!shown) return null;
  const dismiss = () => {
    if (key) writeFlag(key, true);
    setDismissed(true);
    trackChecklist("dismissed");
  };
  return { steps, done, total, dismiss };
}

export function FirstSteps({
  bot,
  first: { steps, done, total, dismiss },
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
  const userId = useQueryUserId();
  const spaceId = useWindowSpaceId();
  const openChat = () => navigate(`/app/${bot.id}`);
  const what: Record<
    OnboardingChecklistStepId,
    { icon: LucideIcon; title: string; why: string; action: ReactNode; go: () => void }
  > = {
    first_message: {
      icon: MessageSquare,
      title: t`Write a message`,
      why: t`Ask for a first job`,
      action: <Trans context="starts a first step">Write</Trans>,
      go: openChat,
    },
    connect_app: {
      icon: Plug,
      title: t`Connect an app`,
      why: t`Email, calendar, files and more`,
      action: <Trans context="starts a first step">Connect</Trans>,
      go: () => openPanel({ kind: "integrations" }),
    },
    create_routine: {
      icon: Repeat,
      title: t`Create an automation`,
      why: t`A job that starts by itself`,
      action: <Trans context="starts a first step">Create</Trans>,
      go: () => {
        // The chat opens with the panel it last had, so this asks for its automations.
        if (userId && spaceId)
          writeRightPanelState(rightPanelStorageKey(userId, spaceId, "bot", bot.id), "routines");
        openChat();
      },
    },
    second_bot: {
      icon: Star,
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
          <X aria-hidden="true" />
        </button>
      </header>
      <ul>
        {steps
          .filter((step) => !brief || !step.completed)
          .map((step) => {
            const { icon, title, why, action, go } = what[step.id];
            const Icon = step.completed ? Check : icon;
            return (
              <li key={step.id} data-done={step.completed || undefined}>
                <i>
                  <Icon aria-hidden="true" />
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
                {step.completed ? null : (
                  <button
                    type="button"
                    className="look-button"
                    aria-label={title}
                    onClick={() => {
                      trackChecklist("step_clicked", step.id);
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
