import { Trans, useLingui } from "@lingui/react/macro";
import type { MessageBlock } from "@secondfire/contracts";
import {
  isValidOutgoingDraftValues,
  outgoingDraftAnswer,
  outgoingDraftPresentation,
} from "@secondfire/contracts";
import { editedWithMarks, hasReversingMarks, showReversingMarks } from "@secondfire/core"; // SECONDFIRE: reversing-marks
import {
  Button,
  buttonVariants,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
  Label,
  Textarea,
  toast,
  writeClipboard,
} from "@secondfire/ui-web";
import { ArrowUpRight, Copy, Globe, Mail, MessageSquare, MoreHorizontal } from "lucide-react";
import { useId, useState } from "react";
import { useSave } from "../../lib/query/query";
import type { RpcClient } from "../../lib/query/rpc";
import { errorText } from "../../lib/query/user-error";
import { Notice } from "../Notice";
import { ChatCard, ChatCardActions, ChatCardHeader } from "./ChatCard";
import { ChatCardStatus } from "./ChatCardStatus";
import { ReversingMarksNotice } from "./secondfire-marks-notice"; // SECONDFIRE: reversing-marks

export function OutgoingDraftCard({
  block,
  onAnswer,
  canAnswer,
}: {
  block: Extract<MessageBlock, { kind: "ask" }>;
  onAnswer: (answer: string, rpc: RpcClient) => Promise<unknown>;
  canAnswer: boolean;
}) {
  const draft = block.outgoingDraft!;
  const { t } = useLingui();
  const id = useId();
  const source = showReversingMarks(draft.source); // SECONDFIRE: reversing-marks
  const [values, setValues] = useState(draft.values);
  const answer = useSave({ save: onAnswer });
  const { status, open, shown, isEmail, isPost, isReply, showCc, showBcc, hasAlways } =
    outgoingDraftPresentation(
      block,
      draft.values,
      values,
      canAnswer,
      !answer.pending && !answer.error ? answer.input : undefined,
    );
  const valid = isValidOutgoingDraftValues(draft, values);
  // SECONDFIRE: reversing-marks
  const marked = hasReversingMarks([open ? values : shown, block.detail, draft.source]);
  const read = showReversingMarks; // SECONDFIRE: reversing-marks
  const toLabel = t`To`;
  const Icon = isEmail ? Mail : isPost ? Globe : MessageSquare;
  const [copying, setCopying] = useState(false);
  async function copyDraft() {
    if (values.kind !== "email" || copying) return;
    setCopying(true);
    try {
      const text = [
        `${t`To`}: ${values.to}`,
        ...(values.cc?.trim() ? [`${t`Cc`}: ${values.cc.trim()}`] : []),
        ...(values.bcc?.trim() ? [`${t`Bcc`}: ${values.bcc.trim()}`] : []),
        `${t`Subject`}: ${values.subject}`,
        "",
        values.body,
      ].join("\n");
      if (await writeClipboard(text)) toast.success(t`Draft copied`);
      else toast.error(t`Couldn’t copy the draft`);
    } finally {
      setCopying(false);
    }
  }
  const inlineField = "rounded-sm border-transparent px-0 py-0 shadow-none dark:bg-transparent";

  return (
    <ChatCard data-testid="outgoing-draft-card" size={isEmail ? "lg" : "xl"}>
      {/* SECONDFIRE: reversing-marks */}
      <ReversingMarksNotice show={marked} id={`${id}-marks`} />
      <ChatCardHeader
        icon={<Icon aria-hidden="true" className="size-4 shrink-0" />}
        label={isReply ? t`${source} reply` : t`${source} draft`} // SECONDFIRE: reversing-marks
        action={
          isPost && draft.replyLink ? (
            <a
              href={draft.replyLink}
              target="_blank"
              rel="noreferrer"
              className={`${buttonVariants({ variant: "ghost", size: "xs" })} -me-2 font-normal text-muted-foreground hover:text-foreground`}
            >
              <Trans>View post</Trans>
              <ArrowUpRight aria-hidden="true" className="size-3.5" />
            </a>
          ) : open && hasAlways ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label={t`More approval options`}
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="-me-2 -my-1 shrink-0 text-muted-foreground"
                    disabled={answer.pending}
                  />
                }
              >
                <MoreHorizontal aria-hidden="true" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  disabled={answer.pending || !valid}
                  onClick={() => answer.run(outgoingDraftAnswer(values, { always: true }))}
                >
                  <Trans>Allow recipients for this bot</Trans>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null
        }
      />
      {open && block.detail ? (
        <p className="mt-3 whitespace-pre-wrap break-words border-s-2 border-warning ps-3 text-body-sm">
          {/* SECONDFIRE: reversing-marks */}
          {read(block.detail)}
        </p>
      ) : null}
      <fieldset disabled={answer.pending} className="mt-3 min-w-0">
        {shown.kind === "email" ? (
          open && values.kind === "email" ? (
            <Input
              aria-label={t`Subject`}
              placeholder={t`Subject`}
              className={`${inlineField} mb-1 font-semibold text-heading3 md:text-heading3`}
              value={read(values.subject)} // SECONDFIRE: reversing-marks
              onChange={(event) =>
                // SECONDFIRE: reversing-marks
                setValues({
                  ...values,
                  subject: editedWithMarks(values.subject, event.target.value),
                })
              }
            />
          ) : shown.subject ? (
            <p className="mb-1 break-words py-1 text-body-lg font-semibold">
              {/* SECONDFIRE: reversing-marks */}
              {read(shown.subject)}
            </p>
          ) : null
        ) : null}
        {shown.kind === "post" || values.kind === "post" ? null : (
          <div className="space-y-1.5 border-b border-border pb-2">
            <div className="flex min-w-0 items-baseline gap-3">
              {open ? (
                <Label
                  htmlFor={`${id}-to`}
                  className="shrink-0 text-body-sm font-normal text-muted-foreground"
                >
                  {toLabel}
                </Label>
              ) : (
                <span className="shrink-0 text-body-sm text-muted-foreground">{toLabel}</span>
              )}
              {open ? (
                <Textarea
                  id={`${id}-to`}
                  rows={1}
                  inputMode={isEmail ? "email" : "text"}
                  spellCheck={false}
                  autoCapitalize="none"
                  className={`${inlineField} min-h-0 resize-none break-all`}
                  value={read(values.to)} // SECONDFIRE: reversing-marks
                  onChange={(event) =>
                    // SECONDFIRE: reversing-marks
                    setValues({ ...values, to: editedWithMarks(values.to, event.target.value) })
                  }
                />
              ) : (
                <p className="min-w-0 break-all text-body">
                  {/* SECONDFIRE: reversing-marks */}
                  {read(shown.to)}
                </p>
              )}
            </div>
            {showCc && shown.kind === "email" && values.kind === "email" ? (
              <div className="flex min-w-0 items-baseline gap-3">
                {open ? (
                  <Label
                    htmlFor={`${id}-cc`}
                    className="shrink-0 text-body-sm font-normal text-muted-foreground"
                  >
                    <Trans>Cc</Trans>
                  </Label>
                ) : (
                  <span className="shrink-0 text-body-sm text-muted-foreground">
                    <Trans>Cc</Trans>
                  </span>
                )}
                {open ? (
                  <Textarea
                    id={`${id}-cc`}
                    rows={1}
                    inputMode="email"
                    spellCheck={false}
                    autoCapitalize="none"
                    className={`${inlineField} min-h-0 resize-none break-all`}
                    value={read(values.cc ?? "")} // SECONDFIRE: reversing-marks
                    onChange={(event) =>
                      // SECONDFIRE: reversing-marks
                      setValues({
                        ...values,
                        cc: editedWithMarks(values.cc ?? "", event.target.value),
                      })
                    }
                  />
                ) : (
                  <p className="min-w-0 break-all text-body">
                    {/* SECONDFIRE: reversing-marks */}
                    {read(shown.cc ?? "")}
                  </p>
                )}
              </div>
            ) : null}
            {showBcc && shown.kind === "email" && values.kind === "email" ? (
              <div className="flex min-w-0 items-baseline gap-3">
                {open ? (
                  <Label
                    htmlFor={`${id}-bcc`}
                    className="shrink-0 text-body-sm font-normal text-muted-foreground"
                  >
                    <Trans>Bcc</Trans>
                  </Label>
                ) : (
                  <span className="shrink-0 text-body-sm text-muted-foreground">
                    <Trans>Bcc</Trans>
                  </span>
                )}
                {open ? (
                  <Textarea
                    id={`${id}-bcc`}
                    rows={1}
                    inputMode="email"
                    spellCheck={false}
                    autoCapitalize="none"
                    className={`${inlineField} min-h-0 resize-none break-all`}
                    value={read(values.bcc ?? "")} // SECONDFIRE: reversing-marks
                    onChange={(event) =>
                      // SECONDFIRE: reversing-marks
                      setValues({
                        ...values,
                        bcc: editedWithMarks(values.bcc ?? "", event.target.value),
                      })
                    }
                  />
                ) : (
                  <p className="min-w-0 break-all text-body">
                    {/* SECONDFIRE: reversing-marks */}
                    {read(shown.bcc ?? "")}
                  </p>
                )}
              </div>
            ) : null}
          </div>
        )}
        <div className={isEmail ? "mt-3" : "mt-1"}>
          {open ? (
            <Textarea
              aria-label={t`Message`}
              placeholder={t`Message`}
              rows={isPost ? 1 : 3}
              className={`${inlineField} ${isPost ? "field-sizing-content min-h-6" : "min-h-20"} resize-none leading-relaxed`}
              value={read(values.body)} // SECONDFIRE: reversing-marks
              onChange={(event) =>
                // SECONDFIRE: reversing-marks
                setValues({ ...values, body: editedWithMarks(values.body, event.target.value) })
              }
            />
          ) : (
            <p className="whitespace-pre-wrap break-words text-body leading-relaxed">
              {/* SECONDFIRE: reversing-marks */}
              {read(shown.body)}
            </p>
          )}
        </div>
      </fieldset>
      {open ? (
        <ChatCardActions>
          <Button
            type="button"
            disabled={answer.pending || !valid}
            aria-describedby={marked ? `${id}-marks` : undefined} // SECONDFIRE: reversing-marks
            onClick={() => answer.run(outgoingDraftAnswer(values))}
          >
            {isPost ? <Trans>Post</Trans> : <Trans>Send</Trans>}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={answer.pending}
            onClick={() => answer.run("deny")}
          >
            <Trans>Discard</Trans>
          </Button>
          {isEmail ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="ms-auto text-muted-foreground"
              disabled={answer.pending || copying}
              onClick={() => void copyDraft()}
            >
              <Copy aria-hidden="true" data-icon="inline-start" />
              <Trans>Copy</Trans>
            </Button>
          ) : null}
        </ChatCardActions>
      ) : (
        <ChatCardStatus checked={status === "approved"}>
          {status === "expired"
            ? t`Expired`
            : status === "discarded"
              ? t`Discarded`
              : status === "approved"
                ? t`Approved`
                : t`No longer active`}
        </ChatCardStatus>
      )}
      {answer.error ? (
        <Notice tone="error" className="mt-3">
          {errorText(answer.error, t`Couldn’t submit the draft`)}
        </Notice>
      ) : null}
    </ChatCard>
  );
}
