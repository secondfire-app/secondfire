// @vitest-environment jsdom
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useModelOAuthSignIn } from "./use-model-oauth-signin";

const models = vi.hoisted(() => ({ beginOAuth: vi.fn(), cancelOAuth: vi.fn() }));
const analytics = vi.hoisted(() => ({ modelSignInStep: vi.fn() }));
const desktop = vi.hoisted(() => ({ bridge: undefined as unknown }));
vi.mock("../query/space-rpc", () => ({ useSpaceRpc: () => ({ models, analytics }) }));
vi.mock("../platform/desktop", () => ({
  analyticsSurface: () => "web",
  desktopBridge: () => desktop.bridge,
  oauthStateOf: () => undefined,
  onDesktopOAuthCallback: vi.fn(),
}));
const waitForModelOAuth = vi.hoisted(() =>
  vi.fn(
    (_login: unknown, signal: AbortSignal) =>
      new Promise<void>((resolve) =>
        signal.addEventListener("abort", () => resolve(), { once: true }),
      ),
  ),
);
vi.mock("./model-auth", () => ({ waitForModelOAuth }));

const verificationUri = "https://example.test/device";
let latest: ReturnType<typeof useModelOAuthSignIn>;
let root: Root;
let container: HTMLDivElement;
const onError = vi.fn();
function Harness() {
  latest = useModelOAuthSignIn({ onFinished: vi.fn(), onError });
  return null;
}
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(window, "open").mockReturnValue(null);
  models.beginOAuth.mockResolvedValue({
    mode: "device-code",
    loginId: "login",
    verificationUri,
    userCode: "ABCD-1234",
    expiresInSeconds: 300,
  });
  models.cancelOAuth.mockResolvedValue(undefined);
  analytics.modelSignInStep.mockResolvedValue({ ok: true });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(<Harness />));
});
afterEach(() => {
  desktop.bridge = undefined;
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("keeps Koala's link sign-in and exposes a blocked popup", async () => {
  models.beginOAuth.mockResolvedValue({
    mode: "auth-url",
    loginId: "login",
    verificationUri,
    expiresInSeconds: 300,
  });
  const open = vi.spyOn(window, "open");
  await act(async () => {
    void latest.startSubscriptionSignIn({ provider: "subscription" });
  });
  expect(open).toHaveBeenCalledWith("about:blank", "_blank");
  expect(latest.popupBlocked).toBe(true);
  expect(latest.oauth).toMatchObject({ mode: "auth-url", verificationUri });
  expect(onError).not.toHaveBeenCalled();
  expect(models.beginOAuth.mock.calls[0]?.[0]).toMatchObject({ surface: "web", codePage: true });
  expect(analytics.modelSignInStep).not.toHaveBeenCalled();
});

it("keeps Koala's desktop callback mode when a desktop bridge is present", async () => {
  desktop.bridge = { oauth: { onCallback: () => () => undefined } };
  await act(async () => {
    void latest.startSubscriptionSignIn({ provider: "subscription" });
  });
  expect(models.beginOAuth.mock.calls[0]?.[0]).toMatchObject({ codePage: false });
});

it("keeps the device code available when Koala cannot open its page", async () => {
  const open = vi.spyOn(window, "open");
  await act(async () => {
    void latest.startSubscriptionSignIn({ provider: "subscription" });
  });
  expect(open).toHaveBeenCalledWith("about:blank", "_blank");
  expect(latest.popupBlocked).toBe(true);
  expect(latest.oauth).toMatchObject({ userCode: "ABCD-1234", verificationUri });
  expect(onError).not.toHaveBeenCalled();
  expect(analytics.modelSignInStep).not.toHaveBeenCalled();

  expect(latest.oauth?.loginId).toBe("login");
  expect(analytics.modelSignInStep).not.toHaveBeenCalled();
});

it("keeps Koala's paste workflow under the person's control and retains the server lifetime", async () => {
  vi.useFakeTimers();
  try {
    models.beginOAuth.mockResolvedValue({
      mode: "auth-url",
      loginId: "login",
      verificationUri,
      expiresInSeconds: 300,
    });
    vi.spyOn(window, "open").mockReturnValue(null);
    await act(async () => {
      void latest.startSubscriptionSignIn({ provider: "subscription" });
    });
    expect(latest.oauth).toMatchObject({ mode: "auth-url" });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(299_999);
    });
    expect(onError).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });

    expect(onError).not.toHaveBeenCalled();
    expect(latest.oauth).toMatchObject({ mode: "auth-url", expiresInSeconds: 300 });
    act(() => latest.cancelOAuthAttempt());
    expect(latest.oauth).toBeNull();
    expect(models.cancelOAuth).toHaveBeenCalledExactlyOnceWith({ loginId: "login" });
  } finally {
    vi.useRealTimers();
  }
});

it("cancels each Koala attempt with the existing cancellation payload", async () => {
  await act(async () => {
    void latest.startSubscriptionSignIn({ provider: "subscription" });
  });
  act(() => latest.cancelOAuthAttempt());
  expect(latest.oauth).toBeNull();

  await act(async () => {
    void latest.startSubscriptionSignIn({ provider: "subscription" });
  });
  act(() => latest.cancelOAuthAttempt());

  await act(async () => {
    void latest.startSubscriptionSignIn({ provider: "subscription" });
  });
  act(() => root.unmount());
  root = createRoot(container);

  expect(models.cancelOAuth.mock.calls).toEqual([
    [{ loginId: "login" }],
    [{ loginId: "login" }],
    [{ loginId: "login" }],
  ]);
});

it("reports a failed Koala sign-in and cancels its server attempt", async () => {
  waitForModelOAuth.mockRejectedValueOnce(new Error("Sign-in timed out"));
  await act(async () => {
    await latest.startSubscriptionSignIn({ provider: "subscription" });
  });

  expect(onError).toHaveBeenCalledWith("Sign-in timed out");
  expect(models.cancelOAuth.mock.calls).toEqual([[{ loginId: "login" }]]);
});
