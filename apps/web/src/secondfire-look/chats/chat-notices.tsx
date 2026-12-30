import type { Bot, Me } from "@secondfire/contracts";
import { Suspense } from "react";
import { useNavigate } from "react-router-dom";
import { PasskeyOffer } from "../../components/account/PasskeyOffer";
import { ErrorBoundary, SectionLoadFailed } from "../../components/ErrorBoundary";
import { lazyComponent } from "../../lib/platform/preload-recovery";
import { rpcForSpace } from "../../lib/query/rpc";
import { lastChatPath } from "../../lib/spaces/last-chat";
import { botPanelPath } from "../bot-panel";
import { useOpenPanel, useOpenSettings } from "../frame/open-settings";
import { openNewBot } from "../look-dialogs";
import { updateMe, useLookQueries } from "../look-reads";

const OnboardingChecklist = lazyComponent(() =>
  import("../../components/account/OnboardingChecklist").then((m) => m.OnboardingChecklist),
);
const ProductChangelogCard = lazyComponent(() =>
  import("../../components/account/ProductChangelogCard").then((m) => m.ProductChangelogCard),
);

/**
 * What the chats' sidebar used to announce at its foot. Each card goes once the person has
 * dealt with it, so nothing here stays.
 */
export function ChatNotices({ me, bots }: { me: Me | undefined; bots: readonly Bot[] }) {
  const queries = useLookQueries();
  const navigate = useNavigate();
  const openPanel = useOpenPanel();
  const openSettings = useOpenSettings();
  const integrations = () => {
    if (!me?.webAliasRestricted) openPanel({ kind: "integrations" });
  };
  const routines = () => {
    if (bots[0]) navigate(botPanelPath(bots[0].id, "automations"));
  };
  return (
    <div className="look-chats-notices">
      <ErrorBoundary fallback={<SectionLoadFailed />}>
        <Suspense>
          <OnboardingChecklist
            onWriteMessage={() => navigate(lastChatPath() ?? "/app")}
            onOpenIntegrations={integrations}
            onOpenRoutines={routines}
            onCreateBot={openNewBot}
          />
        </Suspense>
      </ErrorBoundary>
      <PasskeyOffer />
      {me ? (
        <Suspense fallback={null}>
          <ProductChangelogCard
            me={me}
            rpc={rpcForSpace(me.spaceId)}
            onMeUpdated={(next) => updateMe(queries, () => next)}
            onOpenSettings={openSettings}
            onOpenIntegrations={integrations}
            onOpenSkills={() => openPanel({ kind: "skills" })}
            onOpenTemplates={() => openPanel({ kind: "templates" })}
            onCreateBot={openNewBot}
            onOpenRoutines={routines}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
