import { describe, expect, it } from "vitest";
import { emailHtmlFromMarkdown } from "../messages/email-markdown.js";

const RLO = "\u202E";
const send = (markdown: string) =>
  emailHtmlFromMarkdown(markdown, { redact: (value) => value, maxChars: 10_000 })!;
const marks = /[\u202A-\u202E\u2066-\u2069]|%E2%80%A[A-E]|%E2%81%A[6-9]/;

describe("a formatted email and marks written as references", () => {
  it.each([
    ["Open &#x202e;fdp.exe", "&#x202e;"],
    ["Open &#8238;fdp.exe", "&#8238;"],
    ["# Open &#X2066;fdp", "&#X2066;"],
    ["**bold &#x202E;**\n\n| a |\n|---|\n| &#8294; |", "&#x202E;"],
    ["[Open](https://example.com/&#x202e;fdp)", "Open"],
  ])("sends the text the person confirmed: %s", (markdown, written) => {
    const { html, visibleText } = send(markdown);
    expect(html).not.toMatch(marks);
    expect(visibleText).not.toMatch(marks);
    expect(visibleText).toContain(written);
  });

  it("sends a mark that was shown and confirmed, and code as written", () => {
    expect(send(`a ${RLO} b`).html).toContain(RLO);
    expect(send("`&#x202e;`").visibleText.trim()).toBe("&#x202e;");
    expect(send("<https://example.com/&#x202e;>").html).not.toContain("amp;amp;");
  });
});
