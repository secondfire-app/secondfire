import { get } from "node:http";
import type { SecondfireDesktopOAuthCallback } from "@secondfire/contracts";
import { expect, it } from "vitest";
import { openBrowserAuth } from "./browser-auth.js";
import { oauthCallbackFrom } from "./oauth-callback.js";

const callback = "code=code-fake&state=state-fake";

/** What the app hands over once the browser has called each address in turn, and the answers. */
async function received(port: number, ...queries: string[]) {
  const controller = new AbortController();
  const redirect = `http://127.0.0.1:${port}/auth/callback`;
  const statuses: (number | undefined)[] = [];
  const visit = (query: string) =>
    new Promise<void>((resolve, reject) => {
      get(`${redirect}?${query}`, (response) => {
        statuses.push(response.statusCode);
        response.resume().once("end", resolve);
      }).on("error", reject);
    });
  try {
    const value = await new Promise<SecondfireDesktopOAuthCallback>((resolve, reject) => {
      openBrowserAuth(
        `https://auth.example.com/authorize?${new URLSearchParams({ redirect_uri: redirect, state: "state-fake" })}`,
        {
          signal: controller.signal,
          openExternal: async () => {
            for (const query of queries) await visit(query);
          },
          onCallback: resolve,
        },
      ).catch(reject);
    });
    return { value, statuses };
  } finally {
    controller.abort();
  }
}

it.each([
  ["passes on the registration a provider issues", "&client_id=app-fake", { clientId: "app-fake" }],
  ["hands over a repeated sign-in that names none", "", {}],
])("%s", async (_name, registration, extra) => {
  const query = `${callback}${registration}`;
  const expected = { code: "code-fake", state: "state-fake", ...extra };
  expect(oauthCallbackFrom(`http://127.0.0.1:1455/auth/callback?${query}`)).toEqual(expected);
  expect((await received(41_455, query)).value).toEqual(expected);
});

it("refuses an address that names two registrations and keeps waiting for the real one", async () => {
  const doubled = `${callback}&client_id=app-fake&client_id=app-other`;
  expect(oauthCallbackFrom(`http://127.0.0.1:1455/auth/callback?${doubled}`)).toBeUndefined();
  const { value, statuses } = await received(41_456, doubled, `${callback}&client_id=app-fake`);
  expect(statuses[0]).toBe(400);
  expect(value).toMatchObject({ clientId: "app-fake" });
});
