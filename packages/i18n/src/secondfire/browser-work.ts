import { ph, t } from "@lingui/core/macro";

export function offersBrowserWork<T extends { id: string }>(
  actions: T[] | undefined,
  target?: string,
  browserWork?: boolean,
): actions is [T, T] {
  return (
    !!browserWork &&
    !target &&
    actions?.length === 2 &&
    actions[0]?.id === "allow" &&
    actions[1]?.id === "deny"
  );
}

export function browserQuestion(
  block: {
    text: string;
    status?: string;
    browserWork?: boolean;
    temporaryTarget?: string;
    actions?: { id: string }[];
  },
  canAnswer: boolean,
) {
  const match = /^Read the (title|headings|visible text) on (https:\/\/[a-z0-9.:-]+)\?$/.exec(
    block.text,
  );
  if (!match) return;
  const site = match[2]!;
  const body = match[1] === "visible text";
  const question = body
    ? t`Read the visible text on ${ph({ site })}?`
    : match[1] === "title"
      ? t`Read the title on ${ph({ site })}?`
      : t`Read the headings on ${ph({ site })}?`;
  if (
    !canAnswer ||
    block.status !== "pending" ||
    !offersBrowserWork(block.actions, block.temporaryTarget, block.browserWork)
  )
    return question;
  const scope = body
    ? t`Job permission covers repeated reads of visible text on this site until the job ends, for up to 30 minutes.`
    : t`Job permission covers repeated reads of the title and headings on this site until the job ends, for up to 30 minutes.`;
  return question + " " + scope;
}

export function browserRule(label: string) {
  return label === "title and headings" || label === "titolo e intestazioni"
    ? t`Reads for this job · title and headings`
    : label === "visible text" || label === "testo visibile"
      ? t`Reads for this job · visible text`
      : t`Reads for this job`;
}

export function browserRefusal(message: unknown) {
  if (message === "This temporary permission is no longer available.")
    return t`This temporary permission is no longer available.`;
  if (message === "Read stopped. Check the site before retrying.")
    return t`Read stopped. Check the site before retrying.`;
  if (message === "Permission for this job has ended. Ask again.")
    return t`Permission for this job has ended. Ask again.`;
}
