import { expect, it } from "vitest";
import { koalaPublishedCopy } from "./koala-published-copy.js";

it("recognizes the publisher in legal copy without renaming the integration or package", () => {
  const input =
    "<p>© Inbox Zero, Inc.</p><span>INBOX&nbsp;ZERO&nbsp;INC</span> | Inbox Zero | @rakazo/cli";
  expect(koalaPublishedCopy(input)).toBe(
    "<p>© Koala Manager</p><span>Koala Manager</span> | Inbox Zero | @rakazo/cli",
  );
});
