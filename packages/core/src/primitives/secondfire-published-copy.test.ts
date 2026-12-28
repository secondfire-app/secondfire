import { expect, it } from "vitest";
import { secondfirePublishedCopy } from "./secondfire-published-copy.js";

it("recognizes the publisher in legal copy without renaming the integration or package", () => {
  const input =
    "<p>© Inbox Zero, Inc.</p><span>INBOX&nbsp;ZERO&nbsp;INC</span> | Inbox Zero | @rakazo/cli";
  expect(secondfirePublishedCopy(input)).toBe(
    "<p>© Koala Manager</p><span>Koala Manager</span> | Inbox Zero | @rakazo/cli",
  );
});

it("renames the product in published prose but preserves package and file references", () => {
  expect(secondfirePublishedCopy("Rakazo can now call you. Use @rakazo/cli or /Rakazo.md.")).toBe(
    "Secondfire can now call you. Use @rakazo/cli or /Rakazo.md.",
  );
});
