// @vitest-environment jsdom
import type { HomeMail } from "@secondfire/contracts";
import { deferred } from "@secondfire/core/test-async";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  bot,
  card,
  endWindow,
  openApp,
  part,
  press,
  shows,
  standInServer,
  startWindow,
  text,
} from "../look.test-support";

beforeEach(() => {
  startWindow();
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(1300);
});
afterEach(() => {
  endWindow();
  vi.restoreAllMocks();
});

const author = bot("mail", "Mail");
function request(detail: string, many = false, botName = author.name) {
  const item = card(author, "Review", {
    botName,
    block: {
      kind: "ask",
      status: "pending",
      text: "Review",
      detailFormat: "text",
      approvalEffectId: "send",
      detail,
      actions: [
        { id: "allow", label: "Send invoice" },
        { id: "deny", label: "Keep draft" },
      ],
    },
  });
  return standInServer({
    bots: many ? [author, bot("a", "One"), bot("b", "Two")] : [author],
    cards: [item],
  });
}
const message: HomeMail = {
  to: "office@example.test",
  cc: "",
  bcc: "",
  subject: "Quote",
  body: "For the office",
  html: false,
  reply: false,
  attachments: [{ name: "quote.pdf" }],
};
const unsafe = /[\u202a-\u202e\u2066-\u2069]/u;

it("flags a reported PDF behind a different extension but accepts a matching name or alias", async () => {
  const server = request("Review the files");
  server.answers["dashboard/homeMail"] = () => ({
    ...message,
    attachments: [
      { name: "invoice.pdf.exe", mimeType: "application/pdf" },
      { name: "invoice.exe", mimeType: "application/pdf" },
      { name: "invoice.PDF", mimeType: "application/pdf" },
      { name: "scan.jpeg", mimeType: "image/jpeg" },
    ],
  });
  await openApp("/app");
  await shows("invoice.pdf.exe", "scan.jpeg");
  const files = Array.from(document.querySelectorAll(".look-attachments .look-subject"));
  const warnings = files.filter((file) => file.textContent?.includes("Check the extension"));
  expect(warnings.map((file) => file.querySelector<HTMLElement>(".look-file-name")?.title)).toEqual(
    ["invoice.pdf.exe", "invoice.exe"],
  );
});

it("shows a direction change in the name of the bot that asks in the greeting", async () => {
  request("An estimate", false, "Ma\u202eil");
  await openApp("/app");
  await shows("Read and decide");
  const heading = document.querySelector(".look-head h1")!;
  expect(heading.textContent).toContain("Ma\\u{202e}il");
  expect(text()).not.toMatch(unsafe);
});

it("warns exactly once before the subject and body even when the file name is clean", async () => {
  const server = request("An estimate");
  server.answers["dashboard/homeMail"] = () => ({
    ...message,
    subject: "Estimate \u202efdp.exe",
    body: "Open \u2066here\u2069",
  });
  await openApp("/app");
  await shows("Estimate \\u{202e}fdp.exe", "Open \\u{2066}here\\u{2069}", "quote.pdf");
  const article = document.querySelector("article")!;
  expect(article.querySelectorAll('[role="note"]')).toHaveLength(1);
  expect(article.textContent!.indexOf("invisible characters")).toBeLessThan(
    article.textContent!.indexOf("Estimate"),
  );
  expect(article.textContent).toContain("invisible characters");
  expect(text()).not.toMatch(unsafe);
});

it("protects the first read of a detail even while an email is loading or unavailable", async () => {
  const server = request("File: invoice\u202efdp.exe");
  const read = deferred<HomeMail | null>();
  server.answers["dashboard/homeMail"] = () => read.promise;
  await openApp("/app");
  await shows("invisible characters", "invoice\\u{202e}fdp.exe");
  expect(text()).not.toMatch(unsafe);
  read.resolve(null);
  await shows("Read and decide", "invoice\\u{202e}fdp.exe");
  expect(document.querySelectorAll('[role="note"]')).toHaveLength(1);
  expect(text()).not.toMatch(unsafe);
});

it("protects recipients in the short card and the subject in the full list", async () => {
  const server = request("Envelope", true);
  server.answers["dashboard/homeMail"] = () => ({
    ...message,
    to: "\u2067office@example.test",
    cc: "\u202bcopy@example.test",
    bcc: "\u2068other@example.test",
    subject: "Q\u202euote",
  });
  await openApp("/app");
  await shows(
    "\\u{2067}office@example.test",
    "\\u{202b}copy@example.test",
    "\\u{2068}other@example.test",
  );
  expect(text()).not.toMatch(unsafe);
  press("All requests");
  const list = await part("home-list-requests");
  expect(list.querySelector("a")?.textContent).toContain("Q\\u{202e}uote");
  expect(list.querySelector("a")?.textContent).toMatch(/Invisible characters.*Q/s);
  expect(list.textContent).not.toMatch(unsafe);
});

it("retains normal Arabic and Hebrew punctuation without a warning", async () => {
  const subject = "חשבונית\u200f";
  const body = "\u061cفاتورة\u200e";
  const server = request(subject);
  server.answers["dashboard/homeMail"] = () => ({
    ...message,
    subject,
    body,
    attachments: [{ name: `${subject}.pdf` }],
  });
  await openApp("/app");
  await shows(subject, body, `${subject}.pdf`);
  expect(document.querySelector('[role="note"]')).toBeNull();
  expect(text()).not.toContain("\\u{");
});

it("places a file-only warning before the controls and reveals the whole detail on the card", async () => {
  const end = "End of the attachment list";
  const server = request("Review the estimate\n".repeat(48) + end);
  const name = `${"Estimate \u202e".repeat(16)}quote.pdf.exe`;
  server.answers["dashboard/homeMail"] = () => ({
    ...message,
    attachments: [{ name, previewable: true, mimeType: "image/png" }],
  });
  await openApp("/app");
  await shows("invisible characters", "quote.pdf.exe");
  expect(document.querySelector(".look-file-name bdi span:last-child")?.textContent).toBe(
    ".pdf.exe",
  );
  press("Read and decide");
  const question = await part("dashboard-active-card");
  await shows("invisible characters", end);
  const notices = question.querySelectorAll('[role="note"]');
  expect(notices).toHaveLength(1);
  expect(question.querySelector("[data-ask-detail-toggle]")).toBeNull();
  const button = question.querySelector("button")!;
  expect(
    notices[0]!.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(button.getAttribute("aria-describedby")).toContain(notices[0]!.id);
  expect(question.textContent).not.toContain(name);
});

it("warns before codes drawn by the server", async () => {
  request("Visible \\u{202e}code");
  await openApp("/app");
  await shows("Visible \\u{202e}code");
  expect(document.querySelector("article [role=note]")).not.toBeNull();
});
