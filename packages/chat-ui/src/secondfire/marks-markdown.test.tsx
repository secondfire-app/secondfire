import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import { describe, expect, it } from "vitest";
import { markdownAskHasMarks, readableMarkdownAsk } from "./marks-markdown.js";

const RLO = "\u202E";
const render = (source: string) => renderToStaticMarkup(createElement(ReactMarkdown, null, source));
const ask = (text: string) => ({ kind: "ask" as const, text });

describe("marks written as character references", () => {
  it.each([
    "Open &#x202e;fdp.exe",
    "Open &#8238;fdp.exe",
    "# Open &#X0202E;fdp.exe",
    "**a `b` &#x2066;c**",
    "[Open &#x202e;fdp](https://example.com/a)",
    "` unmatched &#x202e;",
  ])("never reach the screen as characters: %s", (source) => {
    const html = render(readableMarkdownAsk(ask(source)).text);
    expect(html).not.toMatch(/[\u202A-\u202E\u2066-\u2069]|%E2%80%AE/);
    expect(markdownAskHasMarks(ask(source))).toBe(true);
  });

  it.each(["`&#x202e;`", "```\n&#x202e;\n```", "\\&#x202e;", "&#x200f; &amp; \\u{202e}"])(
    "stay as written where Markdown shows them so: %s",
    (source) => {
      expect(readableMarkdownAsk(ask(source)).text).toBe(source);
      expect(markdownAskHasMarks(ask(source))).toBe(false);
      expect(render(source)).not.toContain(RLO);
    },
  );
});

it.each([
  "[Open](https://example.com/&#x202e;fdp)",
  '![Chart](https://example.com/&#8238;.png "title")',
  "<https://example.com/&#x202e;>",
  "[Open][ref]\n\n[ref]: https://example.com/&#x202e;",
])("leaves a link going where it went: %s", (source) => {
  const shown = readableMarkdownAsk(ask(source)).text;
  expect(shown).toBe(source);
  expect(render(shown)).toBe(render(source));
});
