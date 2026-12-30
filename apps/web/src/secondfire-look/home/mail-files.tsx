import { ph } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import type { DashboardCardItem, HomeMail, ThreadMessage } from "@secondfire/contracts";
import {
  attachmentExtensionForMimeType,
  deadlineSignal,
  // SECONDFIRE: reversing-marks
  hasReversingMarks,
  // SECONDFIRE: reversing-marks
  showReversingMarks,
  withAbort,
} from "@secondfire/core";
import { skipToken, useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useMemo, useState } from "react";
import type { AskCardProps } from "../../components/messages/AskCard";
import { ReversingMarksNotice } from "../../components/messages/secondfire-marks-notice"; // SECONDFIRE: reversing-marks
import { decodeArtifactBase64 } from "../../lib/pages/artifact-open";
import { useObjectUrl } from "../../lib/pages/use-object-url";
import { Icon } from "../icons";
import { cardsQuery, useLookQueries } from "../look-reads";
import { HomeDialog } from "./home-dialog";
import { Dot, PaperIcon } from "./parts";
import "./mail-files.css";

type File = HomeMail["attachments"][number];
type Preview = NonNullable<File["preview"]>;

/** Only an expanded request can ask for more. A server without this read leaves the card intact. */
export function useReviewedMail(
  card: DashboardCardItem,
  preview?: number,
  mode: "read" | "observe" = "read",
) {
  const { botId, threadId, messageId, blockIndex, runId, block } = card;
  const queries = useLookQueries();
  const input =
    card.canAnswer &&
    !card.groupId &&
    card.status === "pending" &&
    runId &&
    block.kind === "ask" &&
    block.approvalEffectId &&
    !block.outgoingDraft &&
    block.detailFormat === "text" &&
    block.detail
      ? {
          botId,
          threadId,
          messageId,
          blockIndex,
          runId,
          approvalEffectId: block.approvalEffectId,
          preview,
        }
      : skipToken;
  const read = useQuery({
    ...queries.dashboard.homeMail.queryOptions({ input }),
    queryFn:
      input === skipToken
        ? skipToken
        : ({ signal }) => {
            const until = deadlineSignal(30_000, signal);
            return withAbort(queries.dashboard.homeMail.call(input, { signal: until }), until);
          },
    enabled: mode === "read" && input !== skipToken,
    refetchOnWindowFocus: true,
    retry: false,
    staleTime: 0,
    gcTime: 0,
  });
  return {
    mail: input !== skipToken && read.isSuccess ? read.data : null,
    loading: read.isLoading,
  };
}

/** A local URL tied to the exact bytes of this proposal. Nothing is fetched by name. */
function Document({
  source,
  name,
  small = false,
}: {
  source: Preview;
  name: string;
  small?: boolean;
}) {
  const bytes = useMemo(() => decodeArtifactBase64(source.base64), [source.base64]);
  const url = useObjectUrl(bytes, source.type);
  if (!url) return null;
  if (source.type !== "application/pdf") return <img alt={name} src={url} />;
  return (
    <iframe
      title={name}
      tabIndex={small ? -1 : undefined}
      src={small ? `${url}#page=1&toolbar=0&navpanes=0&scrollbar=0&view=FitH` : url}
    />
  );
}

function ReadFile({
  card,
  index,
  name,
  close,
}: {
  card: DashboardCardItem;
  index: number;
  name: string;
  close: () => void;
}) {
  const { mail, loading } = useReviewedMail(card, index);
  const file = mail?.attachments[index];
  const shown = showReversingMarks(name); // SECONDFIRE: reversing-marks
  return (
    // SECONDFIRE: reversing-marks
    <HomeDialog className="look-file-dialog" title={shown} onClose={close}>
      {/* SECONDFIRE: reversing-marks */}
      <ReversingMarksNotice show={hasReversingMarks(name)} />
      {file?.preview && file.name === name ? (
        // SECONDFIRE: reversing-marks
        <Document name={shown} source={file.preview} />
      ) : (
        <p role="status">
          {loading ? (
            <Trans>Opening the attachment…</Trans>
          ) : (
            <Trans>Preview unavailable. Open the request to check the file.</Trans>
          )}
        </p>
      )}
    </HomeDialog>
  );
}

/** Keep the end of the name in view. Only the leading part may ellipsize. */
function FileName({ name }: { name: string }) {
  const title = showReversingMarks(name);
  const last = title.lastIndexOf(".");
  const previous = title.lastIndexOf(".", last - 1);
  const split = previous > 0 && last - previous <= 6 ? previous : last;
  return (
    <b className="look-file-name" title={title}>
      {split > 0 ? (
        <>
          <span className="sr-only">{title}</span>
          <bdi aria-hidden="true">
            <span>{title.slice(0, split)}</span>
            <span>{title.slice(split)}</span>
          </bdi>
        </>
      ) : (
        <bdi>{title}</bdi>
      )}
    </b>
  );
}

function FileLabel({ file: { name, mimeType, pages } }: { file: File }) {
  const { t } = useLingui();
  const type =
    mimeType && attachmentExtensionForMimeType(mimeType).replace(/^\./, "").toUpperCase();
  const length = pages === 1 ? t`1 page` : pages && t`${ph({ pages })} pages`;
  return (
    <>
      <PaperIcon />
      <span className="look-row-text">
        <FileName name={name} />
        {type || length ? (
          <span>
            {type}
            {type && length ? (
              <>
                {" "}
                <Dot />{" "}
              </>
            ) : null}
            {length}
          </span>
        ) : null}
      </span>
    </>
  );
}

// A browser without an inline PDF reader may download an embedded document on its own.
const canDisplay = (file: File) =>
  file.previewable && (file.mimeType !== "application/pdf" || navigator.pdfViewerEnabled !== false);

export function MailFiles({ mail, card }: { mail: HomeMail; card: DashboardCardItem }) {
  const { t } = useLingui();
  const [selected, select] = useState<number | null>(null);
  const current = selected === null ? null : mail.attachments[selected];
  const first = mail.attachments[0];
  // SECONDFIRE: reversing-marks
  const label = (stored: string) => {
    const name = showReversingMarks(stored);
    return t`Preview ${ph({ name })}`;
  };
  return (
    <>
      <div className="look-attachments">
        {mail.attachments.map((file, index) =>
          canDisplay(file) ? (
            <button
              type="button"
              className="look-subject"
              key={index}
              onClick={() => select(index)}
              title={label(file.name)}
            >
              <span className="sr-only">
                <Trans context="open an attachment">Preview</Trans>{" "}
              </span>
              <FileLabel file={file} />
              <Icon name="eye" />
            </button>
          ) : (
            <div className="look-subject" key={index}>
              <FileLabel file={file} />
            </div>
          ),
        )}
      </div>
      {first?.preview && canDisplay(first) ? (
        <div className="look-preview">
          <div inert>
            {/* SECONDFIRE: reversing-marks */}
            <Document source={first.preview} name={showReversingMarks(first.name)} small />
          </div>
          <button
            type="button"
            aria-label={label(first.name)}
            title={label(first.name)}
            onClick={() => select(0)}
          />
        </div>
      ) : null}
      {selected !== null && current?.previewable ? (
        <ReadFile card={card} index={selected} name={current.name} close={() => select(null)} />
      ) : null}
    </>
  );
}

/** Let the queue warn before the question, even for marks found only in a file name. */
export function ReviewFiles({
  card,
  onReady,
  children,
}: {
  card: DashboardCardItem;
  onReady?: (node: HTMLElement | null) => void;
  children?: (review?: AskCardProps["review"]) => ReactNode;
}) {
  const { mail } = useReviewedMail(card);
  if (!mail?.attachments.length) return children?.() ?? null;
  const marked = mail.attachments.some((file) => hasReversingMarks(file.name));
  const files = (
    <div
      className={children ? "look-file-review look-queue-files" : "look-file-review"}
      ref={onReady}
    >
      {children ? null : <ReversingMarksNotice show={marked} />}
      <MailFiles key={card.id} mail={mail} card={card} />
    </div>
  );
  return children ? children({ files, marked }) : files;
}

/** The transcript may omit tool blocks. Use the index from the exact pending card in this Space. */
export function MessageFiles({
  message,
  effect,
  detail,
  onReady,
}: {
  message: ThreadMessage;
  effect: string;
  detail: string;
  onReady: (node: HTMLElement | null) => void;
}) {
  const queries = useLookQueries();
  const queue = useQuery({ ...cardsQuery(queries), enabled: false });
  const card =
    queue.isSuccess &&
    queue.data.items.find(
      (item) =>
        item.messageId === message.id &&
        item.threadId === message.threadId &&
        item.runId === message.runId &&
        item.block.kind === "ask" &&
        item.block.approvalEffectId === effect &&
        item.block.detail === detail,
    );
  return card ? <ReviewFiles card={card} onReady={onReady} /> : null;
}
