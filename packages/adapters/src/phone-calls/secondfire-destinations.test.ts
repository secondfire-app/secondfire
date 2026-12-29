import { afterEach, expect, it, vi } from "vitest";
import { canonicalPlaceCall } from "./phone-call-request.js";
import { PhoneCallService } from "./phone-call-service.js";

afterEach(() => vi.unstubAllEnvs());
function request(to: string, countries?: string) {
  vi.stubEnv("TELEPHONY_ALLOWED_COUNTRIES", countries);
  return canonicalPlaceCall({ to, name: "Example", goal: "Requested callback" });
}
it("keeps the existing default and enables Italian geographic and mobile numbers only by choice", () => {
  expect(request("+39 02 0000 0000")).toHaveProperty("error");
  expect(request("+39 02 0000 0000", "IT")).toMatchObject({ to: "+390200000000" });
  expect(request("+39 333 000 0000", "US, CA, it")).toMatchObject({ to: "+393330000000" });
  expect(request("+39 333 000 0000", "IT,unknown")).toHaveProperty("error");
});
it("separates US and Canadian destinations despite their shared calling code", () => {
  expect(request("3125550100", "IT,US")).toHaveProperty("error");
  expect(request("+1 416 555 0123", "US")).toHaveProperty("error");
  expect(request("+1 212 555 0100", "CA")).toHaveProperty("error");
  expect(request("+1 416 555 0123", "CA")).toMatchObject({ to: "+14165550123" });
  expect(request("+1 212 555 0100", "US")).toMatchObject({ to: "+12125550100" });
});
it("restricts even valid numbers when an installation allows only Italian callbacks", () => {
  for (const to of [
    "+12125550100",
    "00390200000000",
    "3330000000",
    "+39112",
    "+39118",
    "+39899000000",
    "+39800000000",
    "+39199000000",
    "+395500000000",
    "+394300000000",
    "+390669800000",
    "+398810000000",
    "+881600000000",
    "+393330000000#",
    "+39+3330000000",
    "+3902",
  ])
    expect(request(to, "IT"), to).toHaveProperty("error");
});
it("rechecks a changed country policy before acquiring a line", async () => {
  const input = request("+12125550100", "US");
  if ("error" in input) throw new Error(input.error);
  vi.stubEnv("TELEPHONY_ALLOWED_COUNTRIES", "IT");
  const calls = new PhoneCallService({
    prisma: { phoneCall: { findUnique: async () => null } },
  } as never);
  expect(
    await calls.place(
      { id: "run", botId: "bot", threadId: "thread", userId: "owner", spaceId: "space" },
      input,
      "effect",
      {},
    ),
  ).toHaveProperty("error");
});
it("excludes the San Marino geographic range and explains international input", () => {
  expect(request("+39 0549 000000", "IT")).toHaveProperty("error");
  expect(request("02/00000000", "IT")).toEqual({ error: expect.stringContaining("+39") });
});
it("keeps North American toll-free numbers when US is enabled", () => {
  expect(request("+18005550199", "US,IT")).toMatchObject({ to: "+18005550199" });
  expect(request("+18005550199", "IT")).toHaveProperty("error");
});
it("checks the number type when a premium service shares the landline prefix", () => {
  expect(request("+39 0878 00000", "IT")).toHaveProperty("error");
});
it("also rejects a valid premium number at the metadata check alone", async () => {
  const { ordinaryItalianNumber } = await import("./secondfire-destinations.js");
  expect(ordinaryItalianNumber("+39087800000")).toBe(false);
  expect(ordinaryItalianNumber("+390200000000")).toBe(true);
});
