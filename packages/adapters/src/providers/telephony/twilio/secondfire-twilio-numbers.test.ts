import { NoNumberBoughtError } from "@secondfire/adapter-kit";
import { describe, expect, it } from "vitest";
import { TwilioTelephonyProvider } from "./twilio-telephony.js";

const ACCOUNT = `AC${"0".repeat(32)}`;
const NUMBER = `PN${"b".repeat(32)}`;
const signal = new AbortController().signal;
const ON_SALE = [200, { available_phone_numbers: [{ phone_number: "+15550001111" }] }] as const;

function provider(replies: readonly (readonly [number, unknown])[]) {
  const urls: string[] = [];
  const twilio = new TwilioTelephonyProvider({
    accountId: ACCOUNT,
    apiKey: `SK${"0".repeat(32)}`,
    apiSecret: "api-secret",
    webhookSecret: "auth-token",
    fetch: async (url) => {
      const [status, body] = replies[urls.push(String(url)) - 1] ?? [500, {}];
      return new Response(JSON.stringify(body), { status });
    },
  });
  return { twilio, urls };
}

describe("phone numbers at Twilio", () => {
  it.each([
    ["nothing on sale", [[200, { available_phone_numbers: [] }]], true],
    ["a refused order", [ON_SALE, [400, { message: "Address required" }]], true],
    ["an order that timed out", [ON_SALE, [408, {}]], false],
    ["an order that broke on their side", [ON_SALE, [500, {}]], false],
    ["an order whose answer makes no sense", [ON_SALE, [201, { sid: 1 }]], false],
  ] as const)("knows whether a number was bought after %s", async (_name, replies, nothing) => {
    const { twilio } = provider(replies);
    const error = await twilio
      .buyNumber({ voiceUrl: "https://calls.example/inbound", name: "attempt-1" }, signal)
      .catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(Error);
    expect(error instanceof NoNumberBoughtError).toBe(nothing);
  });

  const LIST = `/2010-04-01/Accounts/${ACCOUNT}/IncomingPhoneNumbers.json`;
  const page = (friendly_name: string, next_page_uri: string | null) =>
    [
      200,
      {
        next_page_uri,
        incoming_phone_numbers: [{ sid: NUMBER, phone_number: "+15550001111", friendly_name }],
      },
    ] as const;

  it("reads every page of the account's numbers", async () => {
    const next = `${LIST}?FriendlyName=attempt-1&PageSize=20&Page=1&PageToken=token`;
    const { twilio, urls } = provider([page("attempt-10", next), page("attempt-1", null)]);
    await expect(twilio.numbersNamed("attempt-1", signal)).resolves.toHaveLength(1);
    expect(urls[1]).toBe(`https://api.twilio.com${next}`);
  });

  it.each([
    ["one page cannot be read", [page("other", `${LIST}?Page=1`), [500, {}]]],
    ["the pages go round in circles", [1, 2, 3].map(() => page("other", `${LIST}?Page=1`))],
    ["the next page is somewhere else", [page("other", "https://example.com/list.json?Page=1")]],
  ] as const)("does not take part of a list for all of it when %s", async (_name, replies) => {
    await expect(provider(replies).twilio.numbersNamed("attempt-1", signal)).rejects.toThrow();
  });

  it("lists only the numbers bought under one exact name", async () => {
    const owned = (friendly_name: string, phone_number: string) => ({
      sid: NUMBER,
      phone_number,
      friendly_name,
    });
    const { twilio, urls } = provider([
      [
        200,
        {
          incoming_phone_numbers: [
            owned("attempt-1", "+15550001111"),
            owned("attempt-10", "+15550003333"),
          ],
        },
      ],
    ]);
    await expect(twilio.numbersNamed("attempt-1", signal)).resolves.toEqual([
      { externalId: NUMBER, number: "+15550001111" },
    ]);
    expect(urls[0]).toBe(
      `https://api.twilio.com/2010-04-01/Accounts/${ACCOUNT}/IncomingPhoneNumbers.json?FriendlyName=attempt-1&PageSize=20`,
    );
  });
});
