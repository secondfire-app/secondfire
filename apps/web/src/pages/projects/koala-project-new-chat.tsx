import { Trans, useLingui } from "@lingui/react/macro";
import type { Bot } from "@rakazo/contracts";
import { BotAvatar, cn, GroupAvatar, toast } from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUp, ChevronLeft, Folder } from "lucide-react";
import { useState } from "react";
import { useSpaceQueries } from "../../lib/query/query";
import { useSpaceRpc } from "../../lib/query/space-rpc";

type Choice = { kind: "agent" | "team"; id: string; name: string };

/**
 * Koala fork, progetti (21/11/2026), bozza 4 di Leonardo: a new chat inside a project. The person
 * chooses who to talk to among the project's agents and teams (one team, or one or more agents);
 * a line says that they see the project's files and memory folder.
 */
export function KoalaProjectNewChat({
  practiceId,
  onBack,
  onOpenChat,
}: {
  practiceId: string;
  onBack: () => void;
  onOpenChat: (botId: string, threadId: string) => void;
}) {
  const { t } = useLingui();
  const rpc = useSpaceRpc();
  const queries = useSpaceQueries();
  const client = useQueryClient();
  const page = useQuery(queries.practices.project.queryOptions({ input: { practiceId } }));
  const usable = useQuery(queries.koalaChats.list.queryOptions({ input: {} }));
  const bots = useQuery(queries.bots.list.queryOptions());
  const teams = useQuery(queries.koalaTeams.list.queryOptions());
  const [picked, setPicked] = useState<Choice[] | null>(null);
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);
  const project = page.data?.project;
  const byId = new Map((bots.data ?? []).map((bot: Bot) => [bot.id, bot]));
  // The project's own agents and teams; a project without them offers every agent the person uses.
  const choices: Choice[] = project?.agents.length
    ? project.agents.map((agent) => ({ kind: agent.kind, id: agent.id, name: agent.name }))
    : (usable.data?.agents ?? [])
        .filter((agent) => agent.canCreate)
        .map((agent) => ({ kind: "agent" as const, id: agent.id, name: agent.name }));
  const chosen = picked ?? choices.slice(0, 1);
  const toggle = (choice: Choice) =>
    setPicked(() => {
      if (choice.kind === "team") return [choice];
      const agents = chosen.filter((item) => item.kind === "agent");
      const has = agents.some((item) => item.id === choice.id);
      const next = has ? agents.filter((item) => item.id !== choice.id) : [...agents, choice];
      return next.length ? next : [choice];
    });
  const first = chosen[0];
  const names = chosen.map((item) => item.name).join(", ");
  const projectName = project?.title ?? "";
  const ready = Boolean(first && text.trim() && !pending && project);
  const send = () => {
    if (!ready || !first || !project) return;
    setPending(true);
    void rpc.practices
      .createChat({
        practiceId: project.id,
        ...(first.kind === "team"
          ? { teamId: first.id }
          : { botIds: chosen.map((item) => item.id) }),
        clientNonce: crypto.randomUUID(),
      })
      .then(async (chat) => {
        await rpc.threads.send({
          botId: chat.botId,
          threadId: chat.threadId,
          text: text.trim(),
          clientNonce: crypto.randomUUID(),
        });
        await client.invalidateQueries({ queryKey: queries.practices.key() });
        onOpenChat(chat.botId, chat.threadId);
      })
      .catch(() => toast.error(t`Could not start the chat.`))
      .finally(() => setPending(false));
  };
  const face = (choice: Choice) => {
    if (choice.kind === "agent") {
      const bot = byId.get(choice.id);
      return bot ? (
        <BotAvatar
          color={bot.color}
          koalaAppearance={bot.koalaAppearance}
          identity={bot.id}
          size={24}
        />
      ) : null;
    }
    const team = teams.data?.teams.find((row) => row.id === choice.id);
    return (
      <GroupAvatar
        size={24}
        members={(team?.members ?? []).flatMap((member) => {
          const bot = byId.get(member.id);
          return bot
            ? [
                {
                  botId: bot.id,
                  name: bot.name,
                  color: bot.color,
                  koalaAppearance: bot.koalaAppearance,
                },
              ]
            : [];
        })}
      />
    );
  };
  return (
    <section data-koala-project-new-chat="" className="flex min-h-0 flex-1 flex-col bg-background">
      <header className="flex flex-col items-center gap-2 px-4 pt-3">
        <div className="grid w-full grid-cols-[44px_minmax(0,1fr)_44px] items-center gap-2">
          <button
            type="button"
            aria-label={t`Back`}
            onClick={onBack}
            className="grid size-11 place-items-center rounded-full bg-background shadow-sm ring-1 ring-border"
          >
            <ChevronLeft size={22} aria-hidden="true" />
          </button>
          <h1 className="mx-auto rounded-full bg-background px-5 py-2.5 font-semibold shadow-sm ring-1 ring-border">
            <Trans>New chat</Trans>
          </h1>
          <span />
        </div>
        {project ? (
          <span className="flex max-w-full items-center gap-1.5 rounded-lg border px-2.5 py-1 font-semibold text-body-sm text-muted-foreground">
            <Folder size={14} strokeWidth={1.8} aria-hidden="true" />
            <span className="truncate">{project.title}</span>
          </span>
        ) : null}
      </header>
      <div className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 overflow-auto px-4 pt-10">
        <p className="text-center text-muted-foreground">
          <Trans>Who do you want to talk to?</Trans>
        </p>
        {/* biome-ignore lint/a11y/useSemanticElements: groups the choices, not form fields. */}
        <div
          role="group"
          aria-label={t`Who do you want to talk to?`}
          className="flex flex-wrap justify-center gap-2"
        >
          {choices.map((choice) => {
            const on = chosen.some((item) => item.kind === choice.kind && item.id === choice.id);
            return (
              <button
                key={`${choice.kind}:${choice.id}`}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(choice)}
                className={cn(
                  "flex min-h-11 max-w-full items-center gap-2 rounded-full px-4 font-semibold",
                  on ? "bg-background ring-2 ring-foreground" : "bg-muted",
                )}
              >
                {face(choice)}
                <span className="truncate">{choice.name}</span>
              </button>
            );
          })}
        </div>
        {first ? (
          <p className="flex gap-3 rounded-2xl bg-muted px-4 py-3 text-muted-foreground">
            <Folder size={18} strokeWidth={1.7} aria-hidden="true" className="mt-0.5 shrink-0" />
            <span>
              {chosen.length > 1 ? (
                <Trans>
                  {names} see the files and the memory folder of the project{" "}
                  <strong className="text-foreground">{projectName}</strong>. The chat stays in the
                  project.
                </Trans>
              ) : (
                <Trans>
                  {names} sees the files and the memory folder of the project{" "}
                  <strong className="text-foreground">{projectName}</strong>. The chat stays in the
                  project.
                </Trans>
              )}
            </span>
          </p>
        ) : null}
      </div>
      <form
        className="mx-auto mb-4 flex w-full max-w-xl items-end gap-2 px-4"
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <div className="flex min-h-14 flex-1 items-center gap-2 rounded-[28px] bg-background px-4 shadow-sm ring-1 ring-border">
          <textarea
            aria-label={first ? t`Write to ${first.name}` : t`Write`}
            placeholder={first ? t`Write to ${first.name}` : ""}
            rows={1}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                send();
              }
            }}
            className="max-h-40 min-w-0 flex-1 resize-none bg-transparent py-3 outline-none"
          />
          <button
            type="submit"
            aria-label={t`Send`}
            disabled={!ready}
            className="grid size-11 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground disabled:opacity-50"
          >
            <ArrowUp size={20} aria-hidden="true" />
          </button>
        </div>
      </form>
    </section>
  );
}
