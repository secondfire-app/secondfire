import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import type { Bot, KoalaEffectiveAccess } from "@rakazo/contracts";
import { BotAvatar, Button } from "@rakazo/ui-web";
import { BookOpen, Check, ChevronRight, CircleDashed, ScrollText, Users, X } from "lucide-react";
import type { ComponentProps, ComponentType, ReactNode } from "react";
import { Suspense, useContext, useState } from "react";
import { lazyComponent } from "../lib/platform/preload-recovery";
import { RoutineList } from "../pages/routines/RoutineList";
import {
  KoalaCardBack,
  KoalaCardName,
  KoalaCardRows,
  useKoalaCardKoala,
} from "../pages/shell/koala-card";
import { KoalaChecksTab, koalaComputersOff } from "../pages/shell/koala-check-tab";
import { KoalaHead } from "../pages/shell/koala-look";
import { KoalaAccessAgentView } from "./koala-access-agent";
import { koalaBoundaryFacts } from "./koala-access-boundaries";
import {
  useKoalaAccessActions,
  useKoalaAccessAgent,
  useKoalaAccessCompany,
} from "./koala-access-data";
import {
  koalaTakeAccessViewRequest,
  useKoalaAccessPanelLink,
  useKoalaAccessViewRequest,
} from "./koala-access-email";
import { KoalaAccessOpenContext, KoalaAccessValueContext } from "./koala-access-row";
import { KOALA_ACCESS_NOTE, KoalaAccessPill } from "./koala-access-ui";

const KnowledgeSection = lazyComponent(() =>
  import("../pages/space/KnowledgeSection").then((module) => module.KnowledgeSection),
);
const ScratchpadSection = lazyComponent(() =>
  import("../pages/space/ScratchpadSection").then((module) => module.ScratchpadSection),
);
const PagesList = lazyComponent(() =>
  import("./pages/PagesList").then((module) => module.PagesList),
);
const AccessPanelContext = KoalaAccessOpenContext;
const AccessValueContext = KoalaAccessValueContext;
type PanelProps = {
  bot: Bot;
  /** The tab of the management panel; the pill under the name lives only in "settings". */
  view?: string;
  onClose?: () => void;
  computer?: ReactNode;
  routines?: Omit<ComponentProps<typeof RoutineList>, "preview">;
  onExport: () => Promise<void>;
};

/** A small upstream hook mounts this beneath the name, only in shared companies managed by the viewer. */
export function KoalaAccessEntry({ bar = false }: { bar?: boolean }) {
  const open = useContext(AccessPanelContext);
  if (!open) return null;
  // On the tabs without the koala the pill has its own row, right under the tabs.
  if (bar)
    return (
      <div data-testid="koala-access-entry-bar" className="koala-panel-access">
        <AccessEntryPill className="" onClick={open} />
      </div>
    );
  return <AccessEntryPill className="mt-2.5" onClick={open} />;
}

function AccessEntryPill({ className, onClick }: { className: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className={`inline-flex h-[26px] items-center gap-1.5 rounded-full border border-border px-2.5 text-body-sm font-medium hover:bg-muted ${className}`}
      data-koala-touch
      onClick={onClick}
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
          <PanelHead name={props.bot.name} onClose={props.onClose} />
          <p className="pt-4 text-body-sm text-muted-foreground" role="status">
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
          routines={props.routines ? <RoutineList {...props.routines} /> : null}
          routinesActive={
            props.routines
              ? props.routines.routines.filter((routine) => routine.active).length
              : undefined
          }
          checks={<KoalaChecksTab botId={props.bot.id} botName={props.bot.name} />}
          pages={<PagesList botId={props.bot.id} />}
          initialView={accessRequest ? "access" : null}
        />
      );
    if (sharing && company.data.me.shared)
      return (
        <div data-testid="bot-settings">
          <PanelHead name={props.bot.name} onClose={props.onClose} />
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
    const shared = company.data.me.shared;
    // With computers off on the server the Computer tab is not offered: a panel that was last
    // left on it reopens on the profile instead.
    const view =
      props.view === "computer" && koalaComputersOff(props.computer) ? "settings" : props.view;
    // The value on the row's right, from the grants the manager already reads in the access
    // view: the whole company, the one team or person, how many teams and people, or nobody
    // beyond the owner and the administrators.
    const grants = agent.data.grants;
    const only = grants.length === 1 ? grants[0] : undefined;
    const accessValue = grants.some((grant) => grant.recipient === "everyone")
      ? t`Everyone in the company`
      : !grants.length
        ? t`Owner and administrators`
        : only?.recipient === "team"
          ? (company.data.teams.find((team) => team.id === only.teamId)?.name ?? null)
          : only?.recipient === "user"
            ? (company.data.people.find((person) => person.userId === only.userId)?.name ?? null)
            : plural(grants.length, { one: "# team or person", other: "# teams and people" });
    return (
      <AccessValueContext.Provider value={shared ? accessValue : null}>
        <AccessPanelContext.Provider value={shared ? () => setSharing(true) : null}>
          {/* One pill only: the panel draws it under its tabs (`KoalaAccessEntry bar`), or under
            the koala on the tab that shows it. */}
          <Original {...props} view={view} />
        </AccessPanelContext.Provider>
      </AccessValueContext.Provider>
    );
  };
}

/** The panel's head, the same in every view: close on the left, the agent's name in the middle. */
function PanelHead({ name, onClose }: { name: string; onClose?: () => void }) {
  const { t } = useLingui();
  return (
    <KoalaHead
      start={
        <Button variant="ghost" size="icon-sm" aria-label={t`Close panel`} onClick={onClose}>
          <X size={16} />
        </Button>
      }
      title={<h2 className="koala-head-title">{name}</h2>}
    />
  );
}

function AgentIdentity({ bot, limited = false }: { bot: Bot; limited?: boolean }) {
  return (
    <div className="flex flex-col items-center gap-3 pt-4 pb-5 text-center">
      <BotAvatar
        avatarSet={bot.avatarSet}
        koalaAppearance={bot.koalaAppearance}
        color={bot.color}
        identity={bot.id}
        status={bot.status}
        size={64}
      />
      {limited ? (
        <KoalaAccessPill>
          <Trans>Limited access</Trans>
        </KoalaAccessPill>
      ) : null}
    </div>
  );
}

/**
 * The agent's card for someone who uses the agent without managing it (second look, item 7):
 * the same card as the manager's, with only the rows their access allows today. Each row opens
 * what this panel already showed in a tab; «What it does for me» opens the access view itself.
 */
export function KoalaAccessMemberPanel({
  bot,
  access,
  onClose,
  onExport,
  memory,
  routines,
  routinesActive,
  checks,
  computer,
  pages,
  initialView = null,
}: {
  bot: Bot;
  access: KoalaEffectiveAccess;
  onClose?: () => void;
  onExport?: () => Promise<void>;
  memory?: ReactNode;
  routines?: ReactNode;
  routinesActive?: number;
  checks?: ReactNode;
  computer?: ReactNode;
  pages?: ReactNode;
  /** The view to open on: the access view after «What it does for me», else the card's home. */
  initialView?: string | null;
}) {
  const { t } = useLingui();
  const [chosen, setChosen] = useState<string | null>(() =>
    koalaTakeAccessViewRequest(bot.id) ? "access" : initialView,
  );
  // Already open, the card follows a later «What it does for me» too.
  useKoalaAccessViewRequest(bot.id, () => setChosen("access"));
  const [exportError, setExportError] = useState(false);
  const koala = useKoalaCardKoala();
  const full = access.level === "full";
  const allowed = access.boundaries;
  const canComputer = Boolean(
    (full || (allowed.mode === "act" && allowed.computer)) &&
      computer &&
      !koalaComputersOff(computer),
  );
  const canActivity = full || allowed.activity;
  // The views this access allows: the same rules that chose the tabs before the second look.
  const views = [
    ...(!full ? ["access"] : []),
    ...(full || allowed.instructions ? ["instructions"] : []),
    ...(full || allowed.memory ? ["shared-memory"] : []),
    ...(canActivity ? ["routines", "checks"] : []),
    ...(canComputer ? ["computer"] : []),
    ...(pages ? ["pages"] : []),
  ];
  const view = chosen && views.includes(chosen) ? chosen : null;
  const limitedPill = !full ? (
    <KoalaAccessPill>
      <Trans>Limited access</Trans>
    </KoalaAccessPill>
  ) : null;
  if (!view)
    return (
      <div data-testid="bot-settings" data-koala-card-view="home" data-koala-member-card="">
        <KoalaHead
          start={
            <Button variant="ghost" size="icon-sm" aria-label={t`Close panel`} onClick={onClose}>
              <X size={16} />
            </Button>
          }
          title={null}
        />
        <div data-koala-card-home="">
          <div data-koala-card-head="" className="flex flex-col items-center pb-5 text-center">
            <BotAvatar
              avatarSet={bot.avatarSet}
              koalaAppearance={bot.koalaAppearance}
              color={bot.color}
              identity={bot.id}
              size={koala}
            />
            <KoalaCardName
              name={<h2 className="koala-head-title">{bot.name}</h2>}
              duty={bot.description}
              role={bot.koalaRole}
              status={bot.status}
              extra={limitedPill}
            />
          </div>
          <KoalaCardRows
            bot={bot}
            access={
              full ? null : { label: t`Access`, value: t`Limited`, open: () => setChosen("access") }
            }
            more={[
              ...(views.includes("instructions")
                ? [
                    {
                      id: "instructions",
                      icon: <ScrollText aria-hidden="true" />,
                      label: t`Instructions`,
                      onOpen: () => setChosen("instructions"),
                    },
                  ]
                : []),
              ...(views.includes("shared-memory")
                ? [
                    {
                      id: "shared-memory",
                      icon: <BookOpen aria-hidden="true" />,
                      label: t`Shared memory`,
                      onOpen: () => setChosen("shared-memory"),
                    },
                  ]
                : []),
            ]}
            computer={canComputer ? computer : null}
            routinesActive={canActivity && routines ? (routinesActive ?? null) : undefined}
            // The member's card asks nothing new: the checks' name without their count.
            checksLabel={canActivity ? t`Checks` : undefined}
            // The agent's model, only as a value (a member does not change the agent), for who
            // uses it in full; a limited access keeps the rows its screens have (17, 28).
            model={full ? { label: bot.modelId ?? t`Space default` } : null}
            pages={Boolean(pages)}
            onView={setChosen}
            onLeave={() => onClose?.()}
          />
        </div>
      </div>
    );
  return (
    <div data-testid="bot-settings" data-koala-card-view="inner" data-koala-member-card="">
      <KoalaHead
        start={
          <span data-koala-card-keys="">
            <KoalaCardBack onBack={() => setChosen(null)} />
            <Button variant="ghost" size="icon-sm" aria-label={t`Close panel`} onClick={onClose}>
              <X size={16} />
            </Button>
          </span>
        }
        title={<h2 className="koala-head-title">{bot.name}</h2>}
      />
      <Suspense
        fallback={
          <p role="status" className="text-body-sm text-muted-foreground">
            <Trans>Loading…</Trans>
          </p>
        }
      >
        {view === "access" ? (
          <>
            <div className="flex justify-center pt-2 pb-4">{limitedPill}</div>
            <KoalaAccessCapabilities botName={bot.name} access={access} />
          </>
        ) : null}
        {view === "instructions" ? (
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
        {view === "shared-memory" ? <div className="space-y-6">{memory}</div> : null}
        {view === "routines" ? <div className="space-y-6">{routines}</div> : null}
        {view === "checks" ? <div className="space-y-6">{checks}</div> : null}
        {view === "computer" ? computer : null}
        {view === "pages" ? pages : null}
      </Suspense>
    </div>
  );
}

function Capability({ allowed, children }: { allowed: boolean; children: ReactNode }) {
  return (
    <li
      data-allowed={allowed}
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
  const facts = koalaBoundaryFacts(access.boundaries);
  const names =
    [...new Set(access.sources.map((source) => source.decidedByName).filter(Boolean))].join(", ") ||
    t`a company administrator`;
  // What is allowed comes first, then what is not, in both lists.
  const does = [
    {
      id: "email",
      allowed: facts.email,
      label: facts.email ? (
        <Trans>Sends email</Trans>
      ) : (
        <Trans>Does not send email: send the draft yourself</Trans>
      ),
    },
    {
      id: "files",
      allowed: facts.files,
      label: facts.files ? (
        <Trans>Modifies files</Trans>
      ) : (
        <Trans>Does not modify files: prepares the changes for you to apply</Trans>
      ),
    },
    {
      id: "computer",
      allowed: facts.computer,
      label: facts.computer ? (
        <Trans>Uses the computer</Trans>
      ) : (
        <Trans>Does not use the computer: gives you the steps to follow</Trans>
      ),
    },
  ];
  const sees = [
    {
      id: "instructions",
      allowed: facts.instructions,
      label: facts.instructions ? (
        <Trans>You see its instructions</Trans>
      ) : (
        <Trans>No instructions: ask a company administrator if you need them</Trans>
      ),
    },
    {
      id: "memory",
      allowed: facts.memory,
      label: facts.memory ? (
        <Trans>You see its memory</Trans>
      ) : (
        <Trans>No memory: ask a company administrator if you need it</Trans>
      ),
    },
    {
      id: "activity",
      allowed: facts.activity,
      label: facts.activity ? (
        <Trans>You see its activity</Trans>
      ) : (
        <Trans>No activity: ask a company administrator if you need it</Trans>
      ),
    },
  ];
  const ordered = (rows: typeof does) => [
    ...rows.filter((row) => row.allowed),
    ...rows.filter((row) => !row.allowed),
  ];
  return (
    <div data-testid="koala-access-capabilities" className="space-y-5">
      <section>
        <h3 className="mb-2 text-body font-semibold">
          <Trans>What {botName} does for you</Trans>
        </h3>
        <ul data-access-list="does">
          <Capability allowed>
            <Trans>Answers and prepares drafts</Trans>
          </Capability>
          {ordered(does).map((row) => (
            <Capability key={row.id} allowed={row.allowed}>
              {row.label}
            </Capability>
          ))}
          <Capability allowed={false}>
            <Trans>Does not make purchases: ask a company administrator</Trans>
          </Capability>
        </ul>
      </section>
      <section>
        <h3 className="mb-2 text-body font-semibold">
          <Trans>What you can see</Trans>
        </h3>
        <ul data-access-list="sees">
          {ordered(sees).map((row) => (
            <Capability key={row.id} allowed={row.allowed}>
              {row.label}
            </Capability>
          ))}
        </ul>
      </section>
      <p className={KOALA_ACCESS_NOTE}>
        <Trans>These boundaries were set by {names}. Ask them if you need to do more.</Trans>
      </p>
    </div>
  );
}
