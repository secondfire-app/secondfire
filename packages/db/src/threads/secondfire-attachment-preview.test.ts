import { previewSnippet } from "@secondfire/core";
import { expect, it } from "vitest";
import { previewFromBlocks } from "./thread-listing.js";

const file = {
  kind: "file",
  name: "ordine_505.xml",
  mimeType: "application/xml",
  artifactId: "a1",
  size: 176,
};

it("shows the first attachment in the chat list when there is no caption", () => {
  const preview = previewFromBlocks([file]);
  expect(preview).toBe("📎 ordine_505.xml");
  expect(previewSnippet(preview, 40)).toBe(preview);
  expect(previewFromBlocks([file, { ...file, name: "second.xml" }])).toBe(preview);
  expect(
    previewFromBlocks([
      { kind: "text", text: " " },
      { kind: "image", name: "scan.png" },
    ]),
  ).toBe("📎 scan.png");
});

it("keeps captions and hidden deliveries ahead of the attachment fallback", () => {
  expect(previewFromBlocks([file, { kind: "text", text: "**Invoice**" }])).toBe("Invoice");
  expect(previewFromBlocks([{ kind: "delivery" }, file])).toBe("");
  expect(
    previewFromBlocks([null, { kind: "file", name: 7 }, { kind: "tool", name: "internal" }]),
  ).toBe("");
});
