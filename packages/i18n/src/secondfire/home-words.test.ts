import { i18n } from "@lingui/core";
import type { DashboardCardItem, RunActivityRow } from "@secondfire/contracts";
import { AGENT_IMPORT_ASK_ACTION_ID } from "@secondfire/contracts";
import { STEERING_CONTINUATION_PROMPT } from "@secondfire/core";
import { beforeEach, describe, expect, it } from "vitest";
import {
  cardAction,
  cardInDay,
  cardSubject,
  cardTitle,
  jobResult,
  jobTitle,
  openingOffers,
} from "./home";

beforeEach(() => i18n.loadAndActivate({ locale: "en", messages: {} }));

const cardWith = (block: object, title = "") => ({ block, title }) as DashboardCardItem;
const ask = (values: object) => cardWith({ kind: "ask", text: "Send this with Gmail?", ...values });
const draft = (values: object) => ask({ outgoingDraft: { values } });

describe("a request on Home", () => {
  it("names everyone an email would reach, wherever the server says who they are", () => {
    const email = {
      kind: "email",
      to: "rita@example.com",
      cc: "paolo@example.com",
      bcc: "books@example.com",
      subject: "Quote 14",
      body: "Here is the quote.",
    };
    const written = draft(email);
    expect(cardTitle(written)).toBe(
      "Send the email to rita@example.com, paolo@example.com, books@example.com",
    );
    expect(cardSubject(written.block)).toMatchObject({
      title: "Quote 14",
      detail: "rita@example.com, paolo@example.com, books@example.com",
      text: "Here is the quote.",
    });
    // Beside the list of who receives it, and on the line of the day, it goes without them.
    expect(cardAction(written)).toBe("Send the email");
    expect(cardInDay(written)).toBe("Quote 14");
    const held = ask({
      emailEnvelope: { to: ["rita@example.com"], cc: ["paolo@example.com"] },
      detail: "Quote 14\n\nHere is the quote.",
    });
    expect(cardTitle(held)).toBe("Send the email to rita@example.com, paolo@example.com");
    expect(cardSubject(held.block)).toMatchObject({
      title: "Quote 14",
      text: "Here is the quote.",
    });
  });

  it("says what a draft is, which the server names only by its app", () => {
    const message = { kind: "message", to: "Rita Fontana", body: "The **handle** is here." };
    expect(cardTitle(draft(message))).toBe("Send the message to Rita Fontana");
    expect(cardSubject(draft(message).block)).toMatchObject({
      title: "The handle is here.",
      detail: "Rita Fontana",
    });
    expect(cardAction(draft(message))).toBe("Send the message");
    expect(cardInDay(draft(message))).toBe("Send the message to Rita Fontana");
    const post = { kind: "post", body: "New doors" };
    expect(cardTitle(draft(post))).toBe("Publish the post");
    expect(cardTitle(draft({ ...post, replyTo: "https://example.com/1" }))).toBe(
      "Publish the reply",
    );
  });

  it("asks in plain text, without the marks a bot writes with", () => {
    expect(cardTitle(ask({ text: "Do I **order** the `5530` hinges?" }))).toBe(
      "Do I order the 5530 hinges?",
    );
    expect(cardTitle(cardWith({ kind: "app_connect", name: "Gmail" }, "Gmail"))).toBe(
      "Connect Gmail",
    );
  });

  it("shows a cost with what it pays for, and never a command cut to one line", () => {
    const receipt = { amount: "€ 86.40", items: [{ name: "Hinges" }, { name: "Screws" }] };
    expect(cardSubject(ask({ receipt }).block)).toMatchObject({
      kind: "payment",
      title: "€ 86.40",
      detail: "Hinges, Screws",
    });
    const command = { detail: "rm -r drafts\nrm -r offers", detailFormat: "code" };
    expect(cardSubject(ask({ approvalEffectId: "effect", ...command }).block)).toBeNull();
  });

  it("offers the first jobs a new bot proposes, but not the page that imports another one", () => {
    const actions = [
      { id: "a", label: "Write a quote" },
      { id: AGENT_IMPORT_ASK_ACTION_ID, label: "Move from another assistant" },
    ];
    expect(openingOffers(ask({ actions }))).toEqual(["Write a quote"]);
  });
});

describe("a job on Home", () => {
  const job = (run: Partial<RunActivityRow>, lastWords = "") => ({
    run: { trigger: "user", promptSnippet: "", agentMessage: null, ...run } as RunActivityRow,
    routine: null,
    lastWords,
  });

  it("is called by what it was asked, else by the last words of its chat", () => {
    const asked = job({ promptSnippet: "Check the oak prices" }, "They went up by 4%.");
    expect(jobTitle(asked)).toBe("Check the oak prices");
    expect(jobResult(asked)).toBe("They went up by 4%.");
    const more = job({ promptSnippet: STEERING_CONTINUATION_PROMPT }, "Add the ash");
    expect(jobTitle(more)).toBe("Add the ash");
    const connected = 'The user just connected "Gmail" from the chat card. Continue any unfinis…';
    expect(jobTitle(job({ promptSnippet: connected }, "Which app?"))).toBe("Go on with Gmail");
    expect(jobResult(job({ promptSnippet: "Check the oak prices" }))).toBe("Check the oak prices");
  });

  it("says what another bot asked, and leaves the browser it uses to its chat", () => {
    const request = {
      trigger: "bot_message",
      browserEgressRoute: "cloud",
      agentMessage: { kind: "request", fromBotName: "Quotes", text: "Is the oak in stock?" },
    } as const;
    expect(jobTitle(job(request))).toBe("Quotes asked: Is the oak in stock?");
  });
});
