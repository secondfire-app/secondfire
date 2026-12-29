import "./frame.css";
import { Trans } from "@lingui/react/macro";
import { Button } from "@secondfire/ui-web";
import { Suspense } from "react";
import { ErrorBoundary } from "../../components/ErrorBoundary";
import { desktopBridge, windowChromeKind } from "../../lib/platform/desktop";
import { useQueryUserId } from "../../lib/query/query";
import { setNewLook } from "../look-choice";
import { LookFrame } from "../look-parts";

/** What the app's outermost box becomes in the new look. */
export function lookFrameProps() {
  return { className: "look-frame", "data-chrome": windowChromeKind(desktopBridge(), false) };
}

/** The bars around the page. The page beside them does not wait for them. */
export function LookFrameSlot() {
  return (
    <ErrorBoundary fallback={<LookFailed />}>
      <Suspense fallback={null}>
        <LookFrame />
      </Suspense>
    </ErrorBoundary>
  );
}

/** Its code did not arrive or broke. The look can still be turned off, without any of it. */
export function LookFailed() {
  const userId = useQueryUserId();
  return (
    <div className="look-failed" role="alert">
      <Trans>Could not load the new look</Trans>
      <Button size="sm" variant="secondary" onClick={() => window.location.reload()}>
        <Trans>Refresh</Trans>
      </Button>
      {userId ? (
        <Button size="sm" variant="ghost" onClick={() => setNewLook(userId, false)}>
          <Trans>Back to the current look</Trans>
        </Button>
      ) : null}
    </div>
  );
}
