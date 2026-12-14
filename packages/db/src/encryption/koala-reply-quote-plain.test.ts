import { randomBytes } from "node:crypto";
import { expect, it } from "vitest";
import type { DataKey } from "./content-crypto.js";
import { decryptText, encryptText, openJson, sealJson } from "./content-crypto.js";
import { ENCRYPTED_MODELS } from "./content-encryption.js";

const key: DataKey = { id: "key-1", spaceId: "space-1", version: 1, key: randomBytes(32) };
const location = { table: "messages", column: "replyQuotes", rowId: "row-1", owner: "thread-1" };

it("keeps a quote message id queryable while the quote text stays sealed", () => {
  const plainKeys = ENCRYPTED_MODELS.Message?.fields.replyQuotes?.plainKeys;
  expect(plainKeys?.has("messageId")).toBe(true);
  const quotes = [{ messageId: "msg-1", quote: "WISTERIA sample quote" }];
  const sealed = sealJson(quotes, plainKeys ?? new Set(), (plaintext) =>
    encryptText(key, location, plaintext),
  ) as Array<Record<string, unknown>>;
  expect(sealed[0]).toMatchObject({ messageId: "msg-1" });
  expect(JSON.stringify(sealed)).not.toContain("WISTERIA");
  expect(openJson(sealed, (value) => decryptText(key, location, value))).toEqual(quotes);
});
