import { expect, it } from "vitest";
import { koalaCanonicalPolicy } from "./koala-policy-text.test-support.js";

const threadFirst = `(( SELECT app_rls_bypass() AS app_rls_bypass) OR (true AND (("threadId" IS NULL) OR ("threadId" IN ( SELECT koala_chats_writable_threads() AS koala_chats_writable_threads))) AND (("sourceMessageId" IS NULL) OR (EXISTS ( SELECT 1
   FROM messages parent
  WHERE ((parent.id = runs."sourceMessageId") AND (parent."threadId" IN ( SELECT koala_chats_writable_threads() AS koala_chats_writable_threads))))))))`;
const sourceFirst = `(( SELECT app_rls_bypass() AS app_rls_bypass) OR (true AND (("sourceMessageId" IS NULL) OR (EXISTS ( SELECT 1
   FROM messages parent
  WHERE ((parent.id = runs."sourceMessageId") AND (parent."threadId" IN ( SELECT koala_chats_writable_threads() AS koala_chats_writable_threads)))))) AND (("threadId" IS NULL) OR ("threadId" IN ( SELECT koala_chats_writable_threads() AS koala_chats_writable_threads)))))`;

it("treats the two orders the chat barrier migration can print as the same policy", () => {
  expect(koalaCanonicalPolicy(threadFirst)).toBe(koalaCanonicalPolicy(sourceFirst));
});

it("keeps every other difference: operands, OR chains, quoted text", () => {
  expect(koalaCanonicalPolicy("(true AND (a) AND (b))")).not.toBe(
    koalaCanonicalPolicy("(true AND (a) AND (c))"),
  );
  // An OR chain is not reordered, and an AND beside an OR is left as it is.
  expect(koalaCanonicalPolicy("((a) OR (b))")).not.toBe(koalaCanonicalPolicy("((b) OR (a))"));
  expect(koalaCanonicalPolicy("((b) AND (a) OR (c))")).toBe("((b) AND (a) OR (c))");
  expect(koalaCanonicalPolicy("(x = 'b AND a')")).toBe("(x = 'b AND a')");
  expect(koalaCanonicalPolicy(null)).toBeNull();
});
