import { expect, it } from "vitest";
import { desktopDocumentUrl } from "./secondfire-document-url.js";

it("opens only the shared public root at the app route", () => {
  const origin = "https://secondfire.app";
  expect(desktopDocumentUrl(origin)).toBe(`${origin}/app`);
  expect(desktopDocumentUrl(`${origin}/`)).toBe(`${origin}/app`);
  for (const url of [
    `${origin}/app/thread`,
    `${origin}.example`,
    "https://saved.example",
    "http://localhost:3000",
  ]) {
    expect(desktopDocumentUrl(url)).toBe(url);
  }
});
