import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { hasReversingMarks, readablePreview, showReversingMarks } from "@secondfire/core";
import type { OtherRequest } from "@secondfire/core/secondfire-home";
import { waitText } from "@secondfire/i18n/secondfire-home";
import { BotFace, chatPath } from "../home/parts";
import type { HomeModel } from "../home/use-home";
import { cardPath } from "../look-address";
import { useOpenSpace } from "../open-space";

type Queue = HomeModel["company"];

export function CompanyStatus({ company }: { company: Queue }) {
  if (company.pending)
    return (
      <span role="status">
        <Trans>Checking other Spaces…</Trans>
      </span>
    );
  if (!company.failed) return null;
  return (
    <button type="button" onClick={company.retry}>
      <Trans>Other Spaces unavailable. Try again</Trans>
    </button>
  );
}

export function OtherRequestsButton({ company, open }: { company: Queue; open: () => void }) {
  const amount = company.links.length;
  if (!amount) return <CompanyStatus company={company} />;
  return (
    <button type="button" onClick={open}>
      <i className="look-dot" aria-hidden="true" />
      <span>
        <Plural
          value={amount}
          one="# request in another Space"
          other="# requests in other Spaces"
        />
      </span>
    </button>
  );
}

export function otherBot(company: Queue, link: OtherRequest) {
  return company.allowed.get(link.spaceId)?.bots.find((bot) => bot.id === link.botId);
}

export function OtherRequestRow({
  company,
  link,
  now,
}: {
  company: Queue;
  link: OtherRequest;
  now: Date;
}) {
  const openSpace = useOpenSpace();
  const { t } = useLingui();
  const bot = otherBot(company, link);
  const path = link.kind === "card" ? cardPath(link.id) : chatPath(link);
  const name = link.kind === "card" && link.title;
  const text =
    link.kind === "screen"
      ? t`Needs you at its computer`
      : name
        ? link.connect
          ? t({ message: `Connect ${name}`, context: "a request on Home" })
          : name
        : t`Review the request`;
  const source = showReversingMarks(link.spaceName);
  const preview = readablePreview(
    { title: text, body: "" },
    (link.kind === "card" && link.marked) || hasReversingMarks([link.spaceName, text, bot?.name]),
  );
  return (
    <button type="button" className="look-ask-row" onClick={() => openSpace(link.spaceId, path)}>
      <BotFace bot={bot} activity="waiting" size={28} />
      <span className="look-row-text">
        <b>
          {preview.body ? <span role="note">{preview.body} </span> : null}
          <bdi>{preview.title}</bdi>
        </b>
        {bot && (
          <span>
            <bdi>{showReversingMarks(bot.name)}</bdi>
          </span>
        )}
      </span>
      <span className="look-request-source">
        {link.kind === "card" && (
          <time dateTime={link.createdAt}>{waitText(link.createdAt, now)}</time>
        )}
        <bdi title={source}>{source}</bdi>
      </span>
    </button>
  );
}
