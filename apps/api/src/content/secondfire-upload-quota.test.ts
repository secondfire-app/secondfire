import { expect, it } from "vitest";
import { agreedPartSize, closeBodyBytes, MAX_CHUNKED_PARTS } from "./secondfire-upload-quota.js";

it("fits the close body and still allows a 250 MiB file in 16 MiB pieces", () => {
  expect(closeBodyBytes(1000)).toBeGreaterThan(256 * 1024);
  expect(closeBodyBytes(MAX_CHUNKED_PARTS)).toBeLessThanOrEqual(256 * 1024);
  expect(closeBodyBytes(MAX_CHUNKED_PARTS + 1)).toBeGreaterThan(256 * 1024);
  expect(MAX_CHUNKED_PARTS).toBeGreaterThanOrEqual(16);
});

it("binds every part, including the last, to the agreed size", () => {
  const session = { size: 10, chunkSize: 4, partCount: 3 };
  expect(agreedPartSize(session, 1)).toBe(4);
  expect(agreedPartSize(session, 2)).toBe(4);
  expect(agreedPartSize(session, 3)).toBe(2);
});
