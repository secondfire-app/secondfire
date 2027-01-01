import { expect, it } from "vitest";
import {
  agreedPartSize,
  closeBodyBytes,
  inflightBytes,
  MAX_CHUNKED_PARTS,
  partFitsCap,
  uploadPartCleanupKeys,
} from "./secondfire-upload-quota.js";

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

it("counts live bytes for one person and one space before another part is written", () => {
  const now = new Date("2026-12-06T00:00:00.000Z");
  const parts = [
    {
      uploadId: "upload-1",
      partNumber: 1,
      userId: "user-1",
      spaceId: "space-1",
      size: 4,
      expiresAt: new Date("2026-12-06T02:00:00.000Z"),
    },
    {
      uploadId: "upload-1",
      partNumber: 2,
      userId: "user-1",
      spaceId: "space-1",
      size: 4,
      expiresAt: new Date("2026-12-06T02:00:00.000Z"),
    },
  ];
  const except = { uploadId: "upload-1", partNumber: 1 };
  expect(inflightBytes(parts, { userId: "user-1" }, now, except)).toBe(4);
  expect(inflightBytes(parts, { spaceId: "space-1" }, now, except)).toBe(4);
  expect(partFitsCap(4, 4, 4, 6)).toBe(false);
  expect(partFitsCap(4, 4, 4, 8)).toBe(true);
});

it("does not ask storage to remove a reservation, and still removes a replaced pointer", () => {
  expect(uploadPartCleanupKeys({ storageKey: "pending:abc", replacedStorageKey: null })).toEqual(
    [],
  );
  expect(uploadPartCleanupKeys({ storageKey: "real", replacedStorageKey: "old" })).toEqual([
    "real",
    "old",
  ]);
});
