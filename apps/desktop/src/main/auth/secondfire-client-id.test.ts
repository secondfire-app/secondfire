import { request } from "node:http";
import { expect, it } from "vitest";
import { openBrowserAuth } from "./browser-auth.js";
import { oauthCallbackFrom } from "./oauth-callback.js";

const callback = "code=code-fake&state=state-fake&client_id=app-fake";
const expected = { code: "code-fake", state: "state-fake", clientId: "app-fake" };

it("passes on the registration a provider issues during sign-in", async () => {
  expect(oauthCallbackFrom(`http://127.0.0.1:1455/auth/callback?${callback}`)).toEqual(expected);
  const controller = new AbortController();
  const port = 41_455;
  const redirect = `http://127.0.0.1:${port}/auth/callback`;
  const received = await new Promise((resolve, reject) => {
    openBrowserAuth(
      `https://auth.example.com/authorize?${new URLSearchParams({ redirect_uri: redirect, state: "state-fake" })}`,
      {
        signal: controller.signal,
        openExternal: async () => {
          request(`${redirect}?${callback}`).on("error", reject).end();
        },
        onCallback: resolve,
      },
    ).catch(reject);
  });
  controller.abort();
  expect(received).toEqual(expected);
});
