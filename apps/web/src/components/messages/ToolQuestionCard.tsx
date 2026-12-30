import { Trans, useLingui } from "@lingui/react/macro";
import type { ToolAnswer } from "@secondfire/chat-ui/tool-question";
import { useToolQuestion } from "@secondfire/chat-ui/tool-question";
import type { ThreadMessage, ToolQuestionDraft, ToolQuestionField } from "@secondfire/contracts";
import { toolApprovalText } from "@secondfire/contracts";
import {
  hasReversingMarks,
  readableQuestionField,
  showReversingMarks,
  showReversingMarksIn,
} from "@secondfire/core"; // SECONDFIRE: reversing-marks
import { toolApprovalLabel, toolApprovalSource } from "@secondfire/i18n/approval-action";
import {
  Button,
  Checkbox,
  Field,
  FieldDescription,
  FieldLabel,
  Input,
  OptionSelect,
} from "@secondfire/ui-web";
import { useId } from "react";
import type { ArtifactTarget } from "../../lib/pages/artifact-open";
import { useSave } from "../../lib/query/query";
import { errorText } from "../../lib/query/user-error";
import { Notice } from "../Notice";
import { ChatCard, ChatCardActions, ChatCardHeader } from "./ChatCard";
import { ChatCardStatus } from "./ChatCardStatus";
import { MarkedField, ReversingMarksNotice } from "./secondfire-marks-notice"; // SECONDFIRE: reversing-marks

type ToolQuestionBlock = Extract<ThreadMessage["blocks"][number], { kind: "tool_question" }>;

const INPUT_TYPES = { email: "email", uri: "url", date: "date", "date-time": "datetime-local" };

function QuestionField({
  field,
  value,
  disabled,
  initial, // SECONDFIRE: reversing-marks
  onChange,
}: {
  field: ToolQuestionField;
  value: ToolQuestionDraft[string];
  disabled: boolean;
  initial: string; // SECONDFIRE: reversing-marks
  onChange: (value: ToolQuestionDraft[string]) => void;
}) {
  const { t } = useLingui();
  const id = useId();
  const description = field.description ? (
    <FieldDescription>{field.description}</FieldDescription>
  ) : null;
  if (field.type === "boolean")
    return (
      <Field orientation="horizontal" className="items-start gap-3">
        <Checkbox
          id={id}
          checked={value === true}
          disabled={disabled}
          onCheckedChange={(checked) => onChange(checked === true)}
        />
        <div className="flex flex-col gap-0.5">
          <FieldLabel htmlFor={id}>{field.label}</FieldLabel>
          {description}
        </div>
      </Field>
    );
  return (
    <Field>
      <FieldLabel htmlFor={id}>{field.label}</FieldLabel>
      {field.type === "choice" ? (
        <OptionSelect
          id={id}
          value={typeof value === "string" ? value : null}
          // An optional choice can go back to no answer.
          options={
            field.required ? field.options : [{ value: "", label: t`None` }, ...field.options]
          }
          disabled={disabled}
          required={field.required}
          onValueChange={onChange}
        />
      ) : (
        // SECONDFIRE: reversing-marks
        <MarkedField
          value={String(value ?? "")}
          original={initial}
          disabled={disabled}
          onChange={onChange}
        >
          {/* SECONDFIRE: reversing-marks */}
          {(input) => (
            <Input
              id={id}
              type={
                field.type === "number"
                  ? "number"
                  : field.format
                    ? INPUT_TYPES[field.format]
                    : "text"
              }
              required={field.required}
              disabled={disabled}
              {...input}
              // SECONDFIRE: reversing-marks
              value={
                field.type === "text" && field.format === "date-time" && !input.readOnly
                  ? localDateTime(input.value)
                  : input.value
              }
              {...(field.type === "number"
                ? {
                    // The browser counts steps from min, so whole numbers need a whole step base.
                    min:
                      field.integer && field.minimum !== undefined
                        ? Math.ceil(field.minimum)
                        : field.minimum,
                    max: field.maximum,
                    step: field.integer ? 1 : "any",
                  }
                : { minLength: field.minLength, maxLength: field.maxLength })}
            />
          )}
        </MarkedField>
      )}
      {description}
    </Field>
  );
}

/**
 * A question a tool's server asked while its call waits. Every word of it is the server's: it is
 * shown as inert text, including the emphasized parts of approval prompts.
 */
export function ToolQuestionCard({
  block,
  messageId,
  target,
  canAnswer,
  onDone,
}: {
  block: ToolQuestionBlock;
  messageId: string;
  target: ArtifactTarget;
  canAnswer: boolean;
  onDone?: () => void | Promise<void>;
}) {
  const { t } = useLingui();
  // SECONDFIRE: reversing-marks
  const question = showReversingMarksIn({ ...block.question, fields: undefined });
  const answer = useSave({
    save: (input: ToolAnswer, rpc) =>
      rpc.threads.answerToolQuestion({ ...target, messageId, ...input }),
    onSaved: () => {
      void onDone?.();
    },
  });
  const { approval, receipt, status, accept, decline, fieldProps } = useToolQuestion(block, answer);
  const open = status === "pending" && canAnswer;
  return (
    <ChatCard data-testid="tool-question-card">
      <ChatCardHeader
        label={
          approval ? toolApprovalSource(question.source, question.requestedBy) : question.source
        }
        className="font-normal"
      />
      {/* SECONDFIRE: reversing-marks */}
      <ReversingMarksNotice show={hasReversingMarks(block.question)} />
      <p className="mt-1 whitespace-pre-wrap break-words text-body-lg leading-[1.5] text-foreground">
        {approval
          ? toolApprovalText(question.message).map((part, i) =>
              part.strong ? (
                <strong className="font-semibold" key={i}>
                  {part.text}
                </strong>
              ) : (
                part.text
              ),
            )
          : question.message}
      </p>
      {open ? (
        <>
          {approval ? (
            <div className="mt-3 flex flex-col gap-2">
              {approval.label || approval.description ? (
                <div className="break-words text-body text-muted-foreground">
                  {/* SECONDFIRE: reversing-marks */}
                  {showReversingMarks(approval.label ?? "")}
                  {/* SECONDFIRE: reversing-marks */}
                  {approval.description ? <p>{showReversingMarks(approval.description)}</p> : null}
                </div>
              ) : null}
              {approval.actions.map((option) => (
                <Button
                  key={option.value}
                  type="button"
                  className="h-auto min-h-9 whitespace-normal break-words py-2"
                  variant={option.primary ? "default" : "secondary"}
                  disabled={answer.pending}
                  onClick={() => accept(option.values)}
                >
                  {toolApprovalLabel(option.value)}
                </Button>
              ))}
            </div>
          ) : (
            <form
              className="mt-3 space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                accept();
              }}
            >
              {block.question.fields.map((field) => (
                <QuestionField
                  key={field.name}
                  {...fieldProps(field)}
                  initial={String(field.default ?? "")} // SECONDFIRE: reversing-marks
                  field={readableQuestionField(field)} // SECONDFIRE: reversing-marks
                />
              ))}
              <ChatCardActions className="mt-0">
                <Button type="submit" disabled={answer.pending}>
                  <Trans>Accept</Trans>
                </Button>
                <Button type="button" variant="outline" disabled={answer.pending} onClick={decline}>
                  <Trans>Decline</Trans>
                </Button>
              </ChatCardActions>
            </form>
          )}
          {answer.error ? (
            <Notice tone="error">{errorText(answer.error, t`Could not submit this answer`)}</Notice>
          ) : null}
        </>
      ) : status === "pending" ? null : (
        <ChatCardStatus checked={receipt === "approved"}>
          {receipt === "approved"
            ? t`Approved`
            : receipt === "answered"
              ? t`Answered`
              : receipt === "declined"
                ? t`Declined`
                : t`Expired`}
        </ChatCardStatus>
      )}
    </ChatCard>
  );
}

/** A date-time as the browser's local picker shows it; a default with an offset shows too. */
export function localDateTime(value: string | boolean | undefined): string {
  if (typeof value !== "string" || value === "") return "";
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return value;
  // Read in local parts, never by shifting the instant: a date at the edge of the range must
  // show as empty, not throw while the chat renders.
  const time = new Date(value);
  const year = time.getFullYear();
  if (Number.isNaN(year) || year < 1 || year > 9999) return "";
  const two = (part: number) => String(part).padStart(2, "0");
  return `${String(year).padStart(4, "0")}-${two(time.getMonth() + 1)}-${two(time.getDate())}T${two(time.getHours())}:${two(time.getMinutes())}`;
}
