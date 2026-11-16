import { Trans, useLingui } from "@lingui/react/macro";
import type { Bot, KoalaEffectiveAccess } from "@rakazo/contracts";
import { BotAvatar, Button } from "@rakazo/ui-web";
import { Check, ChevronRight, CircleDashed, Users, X } from "lucide-react";
import type { ComponentProps, ComponentType, ReactNode } from "react";
import { createContext, Suspense, useContext, useState } from "react";
import { lazyComponent } from "../lib/preload-recovery";
import { RoutineList } from "../pages/RoutineList";
import { KoalaChecksTab } from "../pages/shell/koala-check-tab";
import { KoalaAccessAgentView } from "./koala-access-agent";
import {
  useKoalaAccessActions,
  useKoalaAccessAgent,
  useKoalaAccessCompany,
} from "./koala-access-data";
import { useKoalaAccessPanelLink } from "./koala-access-email";
import { KOALA_ACCESS_NOTE, KoalaAccessPill } from "./koala-access-ui";

const KnowledgeSection = lazyComponent(() =>
  import("../pages/KnowledgeSection").then((module) => module.KnowledgeSection),
);
const ScratchpadSection = lazyComponent(() =>
  import("../pages/ScratchpadSection").then((module) => module.ScratchpadSection),
);
const PagesList = lazyComponent(() =>
  import("./pages/PagesList").then((module) => module.PagesList),
);
const AccessPanelContext = createContext<(() => void) | null>(null);
type PanelProps = {
  bot: Bot;
  onClose?: () => void;
  computer?: ReactNode;
  routines?: Omit<ComponentProps<typeof RoutineList>, "preview">;
  onExport: () => Promise<void>;
};

/** A small upstream hook mounts this beneath the name, only in shared companies managed by the viewer. */
export function KoalaAccessEntry() {
  const open = useContext(AccessPanelContext);
  if (!open) return null;
  return (
    <button
      type="button"
      className="mt-2.5 inline-flex h-[26px] items-center gap-1.5 rounded-full border border-border px-2.5 text-[12.5px] font-medium hover:bg-muted"
      onClick={open}
    >
      <Users size={13} />
      <Trans>Who can use it</Trans>
      <ChevronRight size={12} />
    </button>
  );
}

/** Members never mount the agent-editing component; full access is not a management role. */
export function koalaAccessBotSettings<P extends PanelProps>(Original: ComponentType<P>) {
  return function KoalaBotSettings(props: P) {
    const company = useKoalaAccessCompany();
    const agent = useKoalaAccessAgent(props.bot.id);
    const actions = useKoalaAccessActions();
    const [sharing, setSharing] = useState(false);
    const [accessRequest, setAccessRequest] = useState(0);
    useKoalaAccessPanelLink((id) => {
      if (id === props.bot.id) setAccessRequest((value) => value + 1);
    });
    const { t } = useLingui();
    if (!company.data || !agent.data || agent.isError || company.isError)
      return (
        <div data-testid="bot-settings">
          <div className="flex justify-end">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t`Close panel`}
              onClick={props.onClose}
            >
              <X size={16} />
            </Button>
          </div>
          <p className="text-body-sm text-muted-foreground" role="status">
            {agent.isError || company.isError ? (
              <Trans>This agent is unavailable. Close the panel and reopen it to try again.</Trans>
            ) : (
              <Trans>Loading access…</Trans>
            )}
          </p>
        </div>
      );
    if (!agent.data.canManage)
      return (
        <KoalaAccessMemberPanel
          key={`${props.bot.id}:${accessRequest}`}
          bot={props.bot}
          access={agent.data.access}
          onClose={props.onClose}
          onExport={props.onExport}
          computer={props.computer}
          memory={
            <>
              <KnowledgeSection botId={props.bot.id} />
              <ScratchpadSection botId={props.bot.id} />
            </>
          }
          activity={
            <>
              {props.routines ? <RoutineList {...props.routines} /> : null}
              <KoalaChecksTab botId={props.bot.id} botName={props.bot.name} />
            </>
          }
          pages={<PagesList botId={props.bot.id} />}
        />
      );
    if (sharing && company.data.me.shared)
      return (
        <div data-testid="bot-settings">
          <PanelClose onClose={props.onClose} />
          <AgentIdentity bot={props.bot} />
          <KoalaAccessAgentView
            bot={props.bot}
            agent={agent.data}
            company={company.data}
            {...actions}
            onBack={() => setSharing(false)}
          />
        </div>
      );
    return (
      <AccessPanelContext.Provider value={company.data.me.shared ? () => setSharing(true) : null}>
        <Original {...props} />
      </AccessPanelContext.Provider>
    );
  };
}

function PanelClose({ onClose }: { onClose?: () => void }) {
  const { t } = useLingui();
  return (
    <div className="mb-2 flex justify-end">
      <Button variant="ghost" size="icon-sm" aria-label={t`Close panel`} onClick={onClose}>
        <X size={16} />
      </Button>
    </div>
  );
}

function AgentIdentity({ bot, limited = false }: { bot: Bot; limited?: boolean }) {
  return (
    <div className="flex flex-col items-center gap-3 pb-5 text-center">
      <BotAvatar
        avatarSet={bot.avatarSet}
        koalaAppearance={bot.koalaAppearance}
        color={bot.color}
        identity={bot.id}
        status={bot.status}
        size={64}
      />
      <h2 className="text-heading2 font-semibold">{bot.name}</h2>
      {limited ? (
        <KoalaAccessPill>
          <Trans>Limited access</Trans>
        </KoalaAccessPill>
      ) : null}
    </div>
  );
}

export function KoalaAccessMemberPanel({
  bot,
  access,
  onClose,
  onExport,
  memory,
  activity,
  computer,
  pages,
}: {
  bot: Bot;
  access: KoalaEffectiveAccess;
  onClose?: () => void;
  onExport?: () => Promise<void>;
  memory?: ReactNode;
  activity?: ReactNode;
  computer?: ReactNode;
  pages?: ReactNode;
}) {
  const { t } = useLingui();
  const [chosen, setChosen] = useState("access");
  const [exportError, setExportError] = useState(false);
  const full = access.level === "full";
  const allowed = access.boundaries;
  const tabs = [
    ...(!full ? [{ id: "access", label: t`Access` }] : []),
    ...(full || allowed.instructions ? [{ id: "instructions", label: t`Instructions` }] : []),
    ...(full || allowed.memory ? [{ id: "memory", label: t`Memory` }] : []),
    ...(full || allowed.activity ? [{ id: "activity", label: t`Activity` }] : []),
    ...((full || (allowed.mode === "act" && allowed.computer)) && computer
      ? [{ id: "computer", label: t`Computer` }]
      : []),
    ...(pages ? [{ id: "pages", label: t`Pages` }] : []),
  ];
  const tab = tabs.some((item) => item.id === chosen) ? chosen : tabs[0]?.id;
  return (
    <div data-testid="bot-settings">
      <PanelClose onClose={onClose} />
      <AgentIdentity bot={bot} limited={!full} />
      <div
        role="tablist"
        aria-label={t`Agent panel`}
        className="mb-5 flex gap-1 overflow-x-auto rounded-lg bg-muted p-1"
      >
        {tabs.map((item) => (
          <button
            type="button"
            role="tab"
            data-access-tab={item.id}
            key={item.id}
            aria-selected={tab === item.id}
            className={`min-h-[34px] flex-1 rounded-md px-2 text-body-sm font-medium focus-visible:outline-ring ${tab === item.id ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"}`}
            onClick={() => setChosen(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <Suspense
        fallback={
          <p role="status" className="text-body-sm text-muted-foreground">
            <Trans>Loading…</Trans>
          </p>
        }
      >
        {tab === "access" ? <KoalaAccessCapabilities botName={bot.name} access={access} /> : null}
        {tab === "instructions" ? (
          <section className="space-y-4">
            <h3 className="text-body font-semibold">
              <Trans>Instructions</Trans>
            </h3>
            <p className="whitespace-pre-wrap break-words text-body leading-relaxed">
              {bot.instructions || t`No instructions yet.`}
            </p>
            {full && onExport ? (
              <Button
                variant="outline"
                className="rounded-full"
                onClick={() => {
                  setExportError(false);
                  void onExport().catch(() => setExportError(true));
                }}
              >
                <Trans>Export</Trans>
              </Button>
            ) : null}
            {exportError ? (
              <p role="alert" className="text-body-sm text-destructive">
                <Trans>Could not export this agent.</Trans>
              </p>
            ) : null}
          </section>
        ) : null}
        {tab === "memory" ? <div className="space-y-6">{memory}</div> : null}
        {tab === "activity" ? <div className="space-y-6">{activity}</div> : null}
        {tab === "computer" ? computer : null}
        {tab === "pages" ? pages : null}
      </Suspense>
    </div>
  );
}

function Capability({ allowed, children }: { allowed: boolean; children: ReactNode }) {
  return (
    <li
      className={`flex items-start gap-3 py-2 text-body ${allowed ? "text-foreground" : "text-muted-foreground"}`}
    >
      {allowed ? (
        <Check size={17} className="mt-0.5 shrink-0" />
      ) : (
        <CircleDashed size={17} className="mt-0.5 shrink-0" />
      )}
      <span>{children}</span>
    </li>
  );
}

function KoalaAccessCapabilities({
  botName,
  access,
}: {
  botName: string;
  access: KoalaEffectiveAccess;
}) {
  const { t } = useLingui();
  const limits = access.boundaries;
  const acts = limits.mode === "act";
  const names =
    [...new Set(access.sources.map((source) => source.decidedByName).filter(Boolean))].join(", ") ||
    t`a company administrator`;
  return (
    <div data-testid="koala-access-capabilities" className="space-y-5">
      <section>
        <h3 className="mb-2 text-body font-semibold">
          <Trans>What {botName} does for you</Trans>
        </h3>
        <ul>
          <Capability allowed>
            <Trans>Answers and prepares drafts</Trans>
          </Capability>
          <Capability allowed={acts && limits.email}>
            {acts && limits.email ? (
              <Trans>Sends email</Trans>
            ) : (
              <Trans>Does not send email: send the draft yourself</Trans>
            )}
          </Capability>
          <Capability allowed={acts && limits.files}>
            {acts && limits.files ? (
              <Trans>Modifies files</Trans>
            ) : (
              <Trans>Does not modify files: prepares the changes for you to apply</Trans>
            )}
          </Capability>
          <Capability allowed={acts && limits.computer}>
            {acts && limits.computer ? (
              <Trans>Uses the computer</Trans>
            ) : (
              <Trans>Does not use the computer: gives you the steps to follow</Trans>
            )}
          </Capability>
          <Capability allowed={false}>
            <Trans>Does not make purchases: ask a company administrator</Trans>
          </Capability>
        </ul>
      </section>
      <section>
        <h3 className="mb-2 text-body font-semibold">
          <Trans>What you can see</Trans>
        </h3>
        <ul>
          <Capability allowed={limits.instructions}>
            {limits.instructions ? (
              <Trans>Instructions</Trans>
            ) : (
              <Trans>No instructions: ask a company administrator if you need them</Trans>
            )}
          </Capability>
          <Capability allowed={limits.memory}>
            {limits.memory ? (
              <Trans>Memory</Trans>
            ) : (
              <Trans>No memory: ask a company administrator if you need it</Trans>
            )}
          </Capability>
          <Capability allowed={limits.activity}>
            {limits.activity ? (
              <Trans>Activity</Trans>
            ) : (
              <Trans>No activity: ask a company administrator if you need it</Trans>
            )}
          </Capability>
        </ul>
      </section>
      <p className={KOALA_ACCESS_NOTE}>
        <Trans>These boundaries were set by {names}. Ask them if you need to do more.</Trans>
      </p>
    </div>
  );
}
