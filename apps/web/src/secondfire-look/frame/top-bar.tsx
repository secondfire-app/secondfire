import { Plural, Trans, useLingui } from "@lingui/react/macro";
import type { Space } from "@secondfire/contracts";
import type { NeedsYou } from "@secondfire/core/secondfire-home";
import { Kbd } from "@secondfire/ui-web";
import { Search, WifiOff } from "lucide-react";
import { Link } from "react-router-dom";
import { WindowChrome } from "../../components/WindowChrome";
import { desktopBridge, windowChromeKind } from "../../lib/platform/desktop";
import { chordKeys, chordLabel, isApplePlatform } from "../../pages/shell/shell-shortcuts";
import { openSearch } from "../look-dialogs";
import { useOnline } from "../online";
import { SpaceMenu } from "./space-menu";

export function TopBar({
  spaces,
  currentSpaceId,
  canCreateSpace,
  waiting,
}: {
  spaces: readonly Space[];
  currentSpaceId: string | null;
  canCreateSpace: boolean;
  /** Set where the page itself does not already show who waits. */
  waiting: NeedsYou<unknown> | null;
}) {
  const { t } = useLingui();
  const online = useOnline();
  // The frame holds the window's own controls, so the pages inside show none.
  const chrome = windowChromeKind(desktopBridge(), false);
  const apple = isApplePlatform();
  return (
    <header className="look-top app-drag" data-chrome={chrome}>
      <div className="look-top-start">
        {chrome === "controls" ? <WindowChrome framed={false} /> : null}
        <SpaceMenu
          spaces={spaces}
          currentSpaceId={currentSpaceId}
          canCreateSpace={canCreateSpace}
        />
      </div>
      <button
        type="button"
        className="look-search app-no-drag"
        aria-label={t`Search or write to a bot`}
        aria-keyshortcuts={apple ? "Meta+K" : "Control+K"}
        onClick={openSearch}
      >
        <Search aria-hidden="true" />
        <span>
          <Trans>Search or write to a bot</Trans>
        </span>
        <Kbd aria-hidden="true">{chordLabel({ apple }, chordKeys({ apple }, "K"))}</Kbd>
      </button>
      <div className="look-top-end">
        {online ? null : (
          <span className="look-offline" role="status">
            <WifiOff aria-hidden="true" />
            <Trans>No connection</Trans>
          </span>
        )}
        {waiting && waiting.count > 0 ? (
          <Link
            // A bot stopped at a screen has no card, and Home is where it shows.
            to={waiting.cards.length > 0 ? "/app/dashboard" : "/app"}
            className="look-waiting app-no-drag"
          >
            <i className="look-dot" aria-hidden="true" />
            <span>
              <Trans context="cards waiting for the person">Needs you</Trans>
            </span>
            <b>
              {waiting.more ? <>{waiting.count}+</> : waiting.count}
              <span className="sr-only">
                {" "}
                <Plural value={waiting.count} one="request" other="requests" />
              </span>
            </b>
          </Link>
        ) : null}
      </div>
    </header>
  );
}
