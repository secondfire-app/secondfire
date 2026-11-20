import { appContract } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import {
  consultantHttpAllowed,
  consultantRpcAllowed,
  KOALA_PRACTICE_CHAT_CONSULTANT_PATHS,
} from "./consultant-access.js";

function contractPaths(node: object, prefix: string[] = []): string[][] {
  if ("~orpc" in node) return [prefix];
  return Object.entries(node).flatMap(([key, value]) =>
    value && typeof value === "object" ? contractPaths(value, [...prefix, key]) : [],
  );
}

const allowed = [
  "consultant/status",
  "consultant/profile",
  "consultant/companies",
  "consultant/documents",
  "consultant/document",
  "consultant/comments",
  "consultant/comment",
  "consultant/removeComment",
  "consultant/markRead",
  "consultant/previewInvite",
  "consultant/acceptInvite",
  ...KOALA_PRACTICE_CHAT_CONSULTANT_PATHS,
];

describe("consultant deny-by-default boundary", () => {
  it.each(contractPaths(appContract).map((path) => [path.join("/"), path] as const))(
    "checks the contract procedure %s",
    (name, path) => {
      expect(consultantRpcAllowed(path)).toBe(allowed.includes(name));
    },
  );
  it.each(allowed)("allows exactly the consultant procedure %s", (path) => {
    expect(consultantRpcAllowed(path.split("/"))).toBe(true);
  });
  it("opens only the practice chat, not the practices themselves or their memory", () => {
    for (const path of [
      "practices/list",
      "practiceSources/list",
      "practiceFacts/list",
      "threads/list",
    ])
      expect(consultantRpcAllowed(path.split("/"))).toBe(false);
    expect(
      KOALA_PRACTICE_CHAT_CONSULTANT_PATHS.every((path) => path.startsWith("practiceChat/")),
    ).toBe(true);
  });
  it("denies new upstream procedures by default", () => {
    expect(consultantRpcAllowed(["consultant", "runAgent"])).toBe(false);
    expect(consultantRpcAllowed(["future", "get"])).toBe(false);
  });
  it.each([
    ["GET", "/api/devices"],
    ["POST", "/api/devices/register"],
    ["GET", "/api/account/export"],
    ["GET", "/api/v1/artifacts/file"],
    ["POST", "/api/auth/update-user"],
    ["POST", "/api/auth/organization/create"],
    ["GET", "/api/future"],
    ["POST", "/api/auth/get-session"],
    ["GET", "/api/auth/list-sessions"],
    ["POST", "/api/auth/revoke-session"],
    ["POST", "/api/auth/revoke-sessions"],
  ])("denies non-RPC %s %s", (method, path) => {
    expect(consultantHttpAllowed(method!, path!)).toBe(false);
  });
  it.each([
    ["GET", "/api/v1/assets/page-runtime.js"],
    ["GET", "/api/auth/get-session"],
    ["POST", "/api/auth/sign-out"],
    ["POST", "/api/auth/change-password"],
    ["POST", "/api/auth/revoke-other-sessions"],
  ])("allows session and exit: %s %s", (method, path) => {
    expect(consultantHttpAllowed(method!, path!)).toBe(true);
  });
});
