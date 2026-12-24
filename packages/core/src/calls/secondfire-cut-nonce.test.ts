import { expect, it } from "vitest";
import { callClientNonce, callIdFromClientNonce, isLiveCallClientNonce } from "./call-nonce.js";
import { callTurnNonce, heardReplyOf, wordsHeard } from "./secondfire-cut-nonce.js";

const CALL = "11111111-1111-4111-8111-111111111111";
const cut = { messageId: "cmhello123", chars: 42 };

it("carries which reply was cut off, and how far it was heard, inside a call's own nonce", () => {
  const nonce = callTurnNonce(CALL, cut);
  expect(callIdFromClientNonce(nonce)).toBe(CALL);
  expect(isLiveCallClientNonce(nonce)).toBe(false);
  expect(heardReplyOf(nonce)).toEqual(cut);
  expect(callTurnNonce(CALL, cut)).not.toBe(nonce);
  // Message ids can hold dashes and digits of their own.
  const dashed = { messageId: "a-12-34", chars: 0 };
  expect(heardReplyOf(callTurnNonce(CALL, dashed))).toEqual(dashed);
  expect(nonce.length).toBeLessThanOrEqual(200);
});

it("points at no reply when none was cut off or it is not saved yet", () => {
  expect(heardReplyOf(callTurnNonce(CALL))).toBeUndefined();
  expect(heardReplyOf(callTurnNonce(CALL, { messageId: "progress:run-1", chars: 4 }))).toBe(
    undefined,
  );
  expect(heardReplyOf(callClientNonce(CALL, { live: true }))).toBeUndefined();
});

it.each([
  null,
  "cut-m1-4-11111111-1111-4111-8111-111111111111",
  `call:${CALL}:cut-m1-4`,
  `call:${CALL}:cut-m1-999999-11111111-1111-4111-8111-111111111111`,
  `call:${CALL}:cut-<b>-4-11111111-1111-4111-8111-111111111111`,
])("reads nothing from %s", (nonce) => {
  expect(heardReplyOf(nonce)).toBeUndefined();
});

it("counts a word as heard only when it was heard whole", () => {
  expect(wordsHeard("Friday is free.", 8)).toBe("Friday…");
  expect(wordsHeard("Friday is free.", 9)).toBe("Friday is…");
  expect(wordsHeard("Friday is free.", 90)).toBe("Friday is free…");
  expect(wordsHeard("Friday is free.", 3)).toBe("");
});
