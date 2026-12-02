import { Trans, useLingui } from "@lingui/react/macro";
import type { KoalaPracticeChatDto } from "@rakazo/contracts";
import { Button, toast } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { RpcClient } from "../../lib/query/rpc";
import { practiceChatKey } from "./PracticeChat";

/**
 * Koala fork, chat di pratica, blocco D: for who manages the practice. «Invita il
 * commercialista» with the email, the invitations waiting, taking the accountant out (their
 * access closes at once) and the agent of the chat.
 */
export function PracticeChatManage({
  rpc,
  chat,
  onChanged,
}: {
  rpc: RpcClient;
  chat: KoalaPracticeChatDto;
  onChanged: () => void;
}) {
  const { t } = useLingui();
  const target = { practiceId: chat.practiceId };
  const invites = useQuery({
    queryKey: practiceChatKey(target, "invites"),
    queryFn: () => rpc.practiceChat.invites(target),
    retry: false,
  });
  const agents = useQuery({
    queryKey: practiceChatKey(target, "agents"),
    queryFn: () => rpc.practiceChat.agentChoices(target),
    retry: false,
  });
  const [email, setEmail] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const accountants = chat.people.filter((person) => person.side === "consultant");
  const run = (work: () => Promise<unknown>, done: string) => {
    setPending(true);
    void work()
      .then(async () => {
        await invites.refetch();
        onChanged();
        toast.success(done);
      })
      .catch((error: { message?: string }) => toast.error(error.message || t`Not allowed`))
      .finally(() => setPending(false));
  };
  return (
    <section className="flex flex-col gap-4" aria-label={t`Manage the chat`}>
      <h2 className="font-medium">
        <Trans>Manage the chat</Trans>
      </h2>
      <form
        className="flex flex-col gap-2"
        aria-label={t`Invite the accountant`}
        onSubmit={(event) => {
          event.preventDefault();
          const value = email.trim();
          if (!value) return;
          run(async () => {
            const result = await rpc.practiceChat.inviteConsultant({ ...target, email: value });
            setEmail("");
            setLink(result.url);
          }, t`Invitation ready`);
        }}
      >
        <label className="flex flex-col gap-1 text-body-sm">
          <Trans>Invite the accountant</Trans>
          <input
            type="email"
            className="rounded-md border bg-background px-3 py-1.5"
            value={email}
            placeholder={t`Email of the accountant`}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <div>
          <Button type="submit" size="sm" disabled={pending || !email.trim()}>
            <Trans>Invite</Trans>
          </Button>
        </div>
        {link ? (
          <p className="break-all text-body-sm">
            {t`Send this link to the accountant. It is personal and works for 7 days:`}{" "}
            <span className="font-mono text-label">{link}</span>
          </p>
        ) : null}
      </form>
      {invites.data?.invites.length ? (
        <ul className="flex flex-col gap-1" aria-label={t`Invitations waiting`}>
          {invites.data.invites.map((invite) => (
            <li key={invite.id} className="flex items-center justify-between gap-2 text-body-sm">
              <span className="truncate">{t`Waiting: ${invite.email}`}</span>
              <Button
                variant="ghost"
                size="sm"
                disabled={pending}
                onClick={() =>
                  run(
                    () => rpc.practiceChat.cancelInvite({ ...target, inviteId: invite.id }),
                    t`Invitation cancelled`,
                  )
                }
              >
                <Trans>Cancel</Trans>
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {accountants.length ? (
        <ul className="flex flex-col gap-1" aria-label={t`Accountants of the practice`}>
          {accountants.map((person) => (
            <li
              key={person.userId}
              className="flex items-center justify-between gap-2 text-body-sm"
            >
              <span className="truncate">{person.name}</span>
              <Button
                variant="ghost"
                size="sm"
                disabled={pending}
                onClick={() =>
                  run(
                    () =>
                      rpc.practices.removePerson({
                        practiceId: chat.practiceId,
                        userId: person.userId,
                      }),
                    t`The accountant no longer has access`,
                  )
                }
              >
                <Trans>Remove access</Trans>
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <label className="flex flex-col gap-1 text-body-sm">
        <Trans>Agent of the practice in the chat</Trans>
        <select
          className="rounded-md border bg-background px-2 py-1.5"
          disabled={pending || !agents.data}
          value=""
          onChange={(event) => {
            const botId = event.target.value === "none" ? null : event.target.value;
            run(() => rpc.practiceChat.setAgent({ ...target, botId }), t`Chat updated`);
          }}
        >
          <option value="">{chat.agent ? chat.agent.name : t`No agent`}</option>
          {chat.agent ? <option value="none">{t`Take the agent out`}</option> : null}
          {(agents.data?.agents ?? []).map((agent) => (
            <option key={agent.botId} value={agent.botId}>
              {agent.name}
            </option>
          ))}
        </select>
        <span className="text-label text-muted-foreground">
          <Trans>
            In this chat the agent reads only this practice, and only what the accountant may read
            too. The client company pays with the model it selected for practices.
          </Trans>
        </span>
      </label>
    </section>
  );
}
