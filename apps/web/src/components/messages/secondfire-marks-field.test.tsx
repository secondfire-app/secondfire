// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import type { MessageBlock } from "@secondfire/contracts";
import { showReversingMarks } from "@secondfire/core";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

const sent = vi.hoisted(() => [] as string[]);
const saved = vi.hoisted(() => [] as unknown[]);
vi.mock("@secondfire/chat-ui/web", () => ({
  ChatMarkdown: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  useLinkFavicon: () => ({ icon: null, unusable: () => undefined }),
}));
vi.mock("../../lib/query/query", () => ({
  useSave: ({ save }: { save: (input: never, rpc: unknown) => unknown }) => ({
    pending: false,
    error: null,
    run: (input: never) => {
      saved.push(input);
      void save(input, { threads: { answerToolQuestion: async () => undefined } });
    },
  }),
}));

import { AskCard } from "./AskCard";
import { OutgoingDraftCard } from "./OutgoingDraftCard";
import { ToolQuestionCard } from "./ToolQuestionCard";

const RLO = "\u202E";
const LITERAL = "\\u{202e}";
const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;

beforeAll(() => {
  i18n.load("en", {});
  i18n.activate("en");
});
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  document.body.append(container);
  root = createRoot(container);
  sent.length = 0;
});
afterEach(() => act(() => root.unmount()));

const render = (node: ReactNode) => act(async () => root.render(node));
const buttons = (name: string) =>
  [...container.querySelectorAll("button")].filter((b) => b.textContent === name);
const press = (name: string) => act(async () => buttons(name)[0]!.click());
const fields = () => [...container.querySelectorAll<HTMLInputElement>("input, textarea")];
/** What typing, pasting, undo or dictation do: the control takes a value and reports it. */
function put(field: HTMLInputElement, value: string) {
  const prototype = Object.getPrototypeOf(field);
  return act(async () => {
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const keys = ["subject", "to", "cc", "bcc", "body"] as const;
const clean = {
  kind: "email" as const,
  to: "a@example.com",
  cc: "c@example.com",
  bcc: "b@example.com",
  subject: "Invoice",
  body: "See",
};
const draft = (values: typeof clean, always = false) => (
  <OutgoingDraftCard
    block={{
      kind: "ask",
      text: "Mail",
      status: "pending",
      actions: always ? [{ id: "always", label: "Allow recipients for this bot" }] : undefined,
      outgoingDraft: {
        source: "Mail",
        values,
        keys: { to: "to", cc: "cc", bcc: "bcc", subject: "subject", body: "text" },
      },
    }}
    canAnswer
    onAnswer={async (answer) => void sent.push(answer)}
  />
);
const sentValues = () => JSON.parse(sent.at(-1)!).outgoingDraft;

it.each(keys.map((key, index) => [key, index] as const))(
  "keeps a marked %s read-only until asked, and sends what the field holds",
  async (key, index) => {
    const marked = `${clean[key]}${RLO}${LITERAL}`;
    await render(draft({ ...clean, [key]: marked }));
    const field = () => fields()[index]!;
    expect(field().readOnly).toBe(true);
    expect(field().value).toBe(`${clean[key]}${LITERAL}${LITERAL}`);
    // A read-only field ignores even a value forced into it.
    await put(field(), "something else");
    expect(field().value).toBe(`${clean[key]}${LITERAL}${LITERAL}`);

    await press("Remove the marks and edit");
    expect(field().readOnly).toBe(false);
    expect(field().value).toBe(`${clean[key]}${LITERAL}`);
    await press("Undo the edit");
    expect(field().readOnly).toBe(true);
    expect(field().value).toBe(`${clean[key]}${LITERAL}${LITERAL}`);

    await press("Remove the marks and edit");
    await put(field(), `${clean[key]}${RLO}`);
    expect(field().value).toBe(clean[key]);
    expect(container.textContent).toContain(
      "An invisible character that reverses text was removed.",
    );
    if (!buttons("Send")[0]!.disabled) {
      await press("Send");
      expect(sentValues()[key]).toBe(clean[key]);
    }
  },
);

it("sends an untouched marked draft byte for byte", async () => {
  const values = { ...clean, subject: `Invoice ${RLO}fdp.exe`, body: `See ${RLO}txt` };
  await render(draft(values));
  await press("Send");
  expect(sentValues()).toEqual(values);
});

it("shows what it sends, or is read-only, over random input in every field", async () => {
  let seed = 5;
  const random = (below: number) => {
    seed = (seed * 48_271) % 2_147_483_647;
    return seed % below;
  };
  const pieces = ["a", " ", "\\", "u{", "}", LITERAL, RLO, "\u2066", "é"];
  const draw = () =>
    Array.from({ length: random(4) }, () => pieces[random(pieces.length)]).join("");
  const values = { ...clean, to: `a@example.com${RLO}`, subject: `x${RLO}`, body: `y${RLO}` };
  await render(draft(values));
  for (let step = 0; step < 150; step++) {
    const index = random(keys.length);
    const field = fields()[index]!;
    if (!field.readOnly) {
      const at = random(field.value.length + 1);
      // Recipients only take what keeps them sendable: a mark, or one more address.
      const address = keys[index] !== "subject" && keys[index] !== "body";
      const next = address
        ? random(2)
          ? field.value.slice(0, at) + [RLO, "\u2066"][random(2)] + field.value.slice(at)
          : `${field.value}, d@example.com`
        : field.value.slice(0, at) + draw() + field.value.slice(at + random(3));
      // A single-line input drops line breaks, never anything typed here.
      await put(field, next);
    } else if (random(3) === 0) await press("Remove the marks and edit");
    for (const [at, each] of fields().entries()) {
      if (!each.readOnly) expect(each.value).not.toContain(RLO);
      else expect(each.value).toContain(LITERAL);
      if (step % 10 === 9 && at === 0 && !buttons("Send")[0]!.disabled) {
        await press("Send");
        for (const [i, key] of keys.entries()) {
          const shown = fields()[i]!;
          if (shown.readOnly) expect(sentValues()[key]).toBe(values[key]);
          else expect(sentValues()[key]).toBe(shown.value);
        }
      }
    }
  }
  expect(sent.length).toBeGreaterThan(3);
});

const props = {
  canAnswer: true,
  canDismiss: true,
  onDismiss: async () => undefined,
};

it("keeps marked instructions read-only, and Cancel goes back to them", async () => {
  const after = `Be kind ${RLO}txt. Write ${LITERAL}.`;
  const block: Extract<MessageBlock, { kind: "ask" }> = {
    kind: "ask",
    text: "Update instructions?",
    status: "pending",
    approvalEffectId: "effect-1",
    instructionUpdate: { botId: "bot-1", before: "Be", after, reason: "r" },
    actions: [{ id: "allow", label: "Allow once" }],
  };
  const card = (key: string) => (
    <AskCard key={key} block={block} {...props} onAnswer={async (a) => void sent.push(String(a))} />
  );
  await render(card("apply"));
  await press("Edit");
  expect(fields()[0]!.readOnly).toBe(true);
  expect(fields()[0]!.value).toBe(`Be kind ${LITERAL}txt. Write ${LITERAL}.`);
  await press("Apply");
  expect(JSON.parse(sent[0]!)).toEqual({ instructions: after });

  // An applied card is answered, so the edit and cancel path takes a new one.
  await render(card("cancel"));
  await press("Edit");
  await press("Remove the marks and edit");
  expect(fields()[0]!.readOnly).toBe(false);
  await put(fields()[0]!, "Other");
  await press("Cancel");
  await press("Edit");
  expect(fields()[0]!.value).toBe(`Be kind ${LITERAL}txt. Write ${LITERAL}.`);
});

it("treats a value a tool filled in the same way", async () => {
  const value = `report ${RLO}fdp.exe`;
  await render(
    <ToolQuestionCard
      messageId="m"
      target={{ botId: "b" }}
      canAnswer
      block={
        {
          kind: "tool_question",
          status: "pending",
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
          question: {
            source: "Tool",
            message: "Which file?",
            fields: [
              { name: "file", label: "File", type: "text", required: true, default: value },
              {
                name: "kind",
                label: "Kind",
                type: "choice",
                required: true,
                options: [{ value: `v${RLO}`, label: `Label ${RLO}fdp` }],
                default: `v${RLO}`,
              },
            ],
          },
        } as Extract<MessageBlock, { kind: "tool_question" }>
      }
    />,
  );
  const field = fields()[0]!;
  expect(field.value).toBe(`report ${LITERAL}fdp.exe`);
  expect(field.readOnly).toBe(true);
  expect(container.textContent).toContain(`Label ${LITERAL}fdp`);
  expect(container.textContent).not.toContain(RLO);
  expect(buttons("Remove the marks and edit")).toHaveLength(1);
});

it.each(["ask", "secret"])("draws a mark written as a reference on a %s card", async (kind) => {
  await render(
    <AskCard
      block={{
        kind: "ask",
        text: "Open &#x202e;fdp.exe?",
        status: "pending",
        ...(kind === "secret" ? { input: "secret" as const, purpose: "password" as const } : {}),
      }}
      {...props}
      onAnswer={async () => undefined}
    />,
  );
  await vi.waitFor(() => expect(container.textContent).toContain(`Open ${LITERAL}fdp.exe?`));
  expect(container.querySelector('[data-testid="reversing-marks-notice"]')).not.toBeNull();
});

const emailAsk = (detail: string): Extract<MessageBlock, { kind: "ask" }> => ({
  kind: "ask",
  text: "Send email?",
  status: "pending",
  approvalEffectId: "effect-1",
  detail,
  emailEnvelope: {
    to: Array.from({ length: 30 }, (_, at) => `person${at}@example.com`),
    cc: ["last@example.com"],
  },
  actions: [
    { id: "allow", label: "Allow once" },
    { id: "always", label: "Allow recipients for this bot" },
    { id: "deny", label: "Deny" },
  ],
});
const ask = (block: Extract<MessageBlock, { kind: "ask" }>) => (
  <AskCard block={block} {...props} onAnswer={async (a) => void sent.push(String(a))} />
);
const follows = (before: string, control: Element) =>
  Boolean(
    [...container.querySelectorAll("*")]
      .find((node) => !node.childElementCount && node.textContent?.includes(before))!
      .compareDocumentPosition(control) & Node.DOCUMENT_POSITION_FOLLOWING,
  );
const standing = () =>
  [...container.querySelectorAll("button")].filter((b) =>
    /always|recipients/i.test(b.textContent!),
  );

it("puts a standing answer after a long list of recipients", async () => {
  await render(ask(emailAsk("Invoice\n\nSee")));
  expect(standing()).toHaveLength(1);
  expect(follows("last@example.com", standing()[0]!)).toBe(true);
  expect(follows("See", standing()[0]!)).toBe(true);
});

it("puts a draft's standing answer after its fields, sending what they show", async () => {
  await render(draft(clean, true));
  const [button] = standing();
  expect(fields().at(-1)!.compareDocumentPosition(button!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  await put(fields()[0]!, "Changed");
  await act(async () => button!.click());
  expect(sentValues().subject).toBe("Changed");
});

it("hides none of a warned card's text behind a button", async () => {
  const end = "the very end";
  await render(ask(emailAsk(`Invoice\n\n${"line\n".repeat(60)}${LITERAL} ${end}`)));
  expect(container.textContent).toContain(end);
  expect(buttons("Show more")).toHaveLength(0);
  const { emailEnvelope, ...plain } = emailAsk(`${"line\n".repeat(60)}${LITERAL} ${end}`);
  await render(ask({ ...plain, detailFormat: "text" }));
  expect(container.textContent).toContain(end);
  expect(buttons("Show all")).toHaveLength(0);
});

const toolForm = (value: string) => (
  <ToolQuestionCard
    messageId="m"
    target={{ botId: "b" }}
    canAnswer
    block={
      {
        kind: "tool_question",
        status: "pending",
        expiresAt: "2030-01-01T00:00:00Z",
        question: {
          source: "Tool",
          message: "Which file?",
          fields: [{ name: "file", label: "File", type: "text", required: true, default: value }],
        },
      } as Extract<MessageBlock, { kind: "tool_question" }>
    }
  />
);
const instructions = (after: string): Extract<MessageBlock, { kind: "ask" }> => ({
  kind: "ask",
  text: "Update instructions?",
  status: "pending",
  approvalEffectId: "effect-1",
  instructionUpdate: { botId: "bot-1", before: "Be", after, reason: "r" },
  actions: [{ id: "allow", label: "Allow once" }],
});

it.each([
  ["a draft", (value: string) => draft({ ...clean, subject: value }), async () => undefined],
  ["a tool form", toolForm, async () => undefined],
  ["instructions", (value: string) => ask(instructions(value)), () => press("Edit")],
])(
  "starts again when %s is replaced while open, and keeps typing otherwise",
  async (_, card, open) => {
    await render(card("first"));
    await open();
    const field = () => fields()[0]!;
    await put(field(), "typed");
    await render(card("first"));
    expect(field().value).toBe("typed");
    await render(card(`second${RLO}`));
    expect(field().value).toBe(`second${LITERAL}`);
    expect(field().readOnly).toBe(true);
  },
);

// One rule over every kind of request: what is read, in a field or on the card, is what leaves.
const mail = `Report ${RLO}fdp.exe`;
it.each([
  {
    kind: "a draft",
    card: () => draft({ ...clean, subject: mail }),
    steps: ["Send"],
    shown: () => fields()[0]!.value,
    left: () => sentValues().subject,
  },
  {
    kind: "a tool form",
    card: () => toolForm(mail),
    steps: ["Accept"],
    shown: () => fields()[0]!.value,
    left: () => (saved[0] as { values: { file: string } }).values.file,
  },
  {
    kind: "instructions",
    card: () => ask(instructions(mail)),
    steps: ["Edit", "Apply"],
    shown: () => fields()[0]!.value,
    left: () => JSON.parse(sent[0]!).instructions,
  },
])("shows what leaves for $kind", async ({ card, steps, shown, left }) => {
  saved.length = 0;
  await render(card());
  for (const step of steps.slice(0, -1)) await press(step);
  const read = shown();
  await press(steps.at(-1)!);
  expect(left()).toBe(mail);
  expect(read).toBe(showReversingMarks(left()));
});
