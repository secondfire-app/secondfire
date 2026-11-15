// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ success: true })),
  );
});
afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

it.each([null, "en", "es"] as const)(
  "sends only the explicit app choice to auth (%s)",
  async (locale) => {
    const { setUiLocaleUser, setUiLocale } = await import("./i18n");
    await setUiLocaleUser("test-user");
    if (locale) await setUiLocale(locale);
    const { authClient } = await import("./auth");
    await authClient.emailOtp.sendVerificationOtp({ email: "prova@example.test", type: "sign-in" });
    const calls = vi.mocked(fetch).mock.calls;
    expect(calls).toHaveLength(1);
    expect(new Headers(calls[0]?.[1]?.headers).get("x-koala-ui-locale")).toBe(locale);
  },
);
