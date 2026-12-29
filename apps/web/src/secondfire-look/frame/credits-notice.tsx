import { Trans, useLingui } from "@lingui/react/macro";
import { TriangleAlert, X } from "lucide-react";
import { useState } from "react";
import { useCreditsOut } from "../credits";
import { useOpenSettings } from "./open-settings";

/**
 * Below the page, that the credits are over. The chats say it above their message box, so there
 * this one is silent, and stays closed for who closed it before.
 */
export function CreditsNotice({ silent }: { silent: boolean }) {
  const { t } = useLingui();
  const openSettings = useOpenSettings();
  const credits = useCreditsOut();
  const [closed, setClosed] = useState(false);
  // The next time they run out it is news again.
  if (closed && !credits) setClosed(false);
  if (!credits || closed || silent) return null;
  const plan = credits.what === "plan";
  return (
    <section className="look-notice" role="status" data-testid="look-credits-notice">
      <TriangleAlert aria-hidden="true" />
      <b>
        {plan
          ? t`You're out of this month's included AI usage.`
          : t`You're out of Secondfire credits.`}
      </b>
      <span>
        <button type="button" className="look-button" onClick={() => openSettings("usage")}>
          <Trans>See usage</Trans>
        </button>
        {credits.canAdd ? (
          <button
            type="button"
            className="look-button"
            data-tone="decide"
            onClick={() => openSettings("billing")}
          >
            {plan ? t`Manage billing` : t`Add credits`}
          </button>
        ) : null}
      </span>
      <button
        type="button"
        aria-label={t`Dismiss notice`}
        title={t`Dismiss notice`}
        onClick={() => setClosed(true)}
      >
        <X aria-hidden="true" />
      </button>
    </section>
  );
}
