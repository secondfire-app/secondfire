// @vitest-environment jsdom
import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { IDENTITY_CONFIRMATION_REQUIRED } from "@rakazo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setWebAliasRestricted } from "../../lib/auth/koala-web-alias-ui";

const changeEmailMock = vi.fn();
const confirmIdentityMock = vi.fn();
const fetchAccountSecurityMock = vi.fn();

vi.mock("../../lib/auth/auth", () => ({
  authClient: {
    changeEmail: (...args: unknown[]) => changeEmailMock(...args),
    signIn: { social: vi.fn() },
  },
}));

vi.mock("../../lib/auth/account-security", () => ({
  confirmIdentity: (...args: unknown[]) => confirmIdentityMock(...args),
  fetchAccountSecurity: (...args: unknown[]) => fetchAccountSecurityMock(...args),
  requestIdentityCode: vi.fn(async () => undefined),
}));

import { KoalaChangeEmailRow } from "./koala-change-email-row";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("KoalaChangeEmailRow", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    i18n.load("en", {});
    i18n.activate("en");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    setWebAliasRestricted(false);
    changeEmailMock.mockReset();
    confirmIdentityMock.mockReset();
    fetchAccountSecurityMock.mockReset();
    fetchAccountSecurityMock.mockResolvedValue({
      hasPassword: true,
      passwordChangeEnabled: true,
      freshOidcAuth: false,
      ssoLinked: false,
      emailDeletion: true,
      emailChangeEnabled: true,
      sso: null,
    });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    setWebAliasRestricted(false);
  });

  function renderRow(props: { email?: string | null; enabled: boolean }) {
    const queryClient = new QueryClient();
    return act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <I18nProvider i18n={i18n}>
            <KoalaChangeEmailRow {...props} />
          </I18nProvider>
        </QueryClientProvider>,
      );
    });
  }

  it("stays hidden when disabled or on the restricted web alias", async () => {
    await renderRow({ email: "alice@example.test", enabled: false });
    expect(container.querySelector("[data-testid='change-email-button']")).toBeNull();

    setWebAliasRestricted(true);
    await renderRow({ email: "alice@example.test", enabled: true });
    expect(container.querySelector("[data-testid='change-email-button']")).toBeNull();
  });

  it("prompts for identity confirmation on server refusal and retries changeEmail once", async () => {
    changeEmailMock
      .mockResolvedValueOnce({
        data: null,
        error: { code: IDENTITY_CONFIRMATION_REQUIRED, message: "Confirm your identity" },
      })
      .mockResolvedValueOnce({ data: { status: true }, error: null });
    confirmIdentityMock.mockResolvedValueOnce(undefined);

    await renderRow({ email: "alice@example.test", enabled: true });

    const openBtn = container.querySelector<HTMLButtonElement>(
      "[data-testid='change-email-button']",
    );
    expect(openBtn).not.toBeNull();
    await act(async () => openBtn!.click());

    const emailInput = container.querySelector<HTMLInputElement>("input[type='email']");
    expect(emailInput).not.toBeNull();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(emailInput, "alice-new@example.test");
      emailInput!.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const form = container.querySelector("form")!;
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    // Server refused without confirmation -> ConfirmIdentityDialog opened.
    const passwordInput = document.querySelector<HTMLInputElement>("#confirm-identity-password");
    expect(passwordInput).not.toBeNull();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(passwordInput, "TestPassword123!");
      passwordInput!.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const confirmForm = passwordInput!.closest("form")!;
    await act(async () => {
      confirmForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(confirmIdentityMock).toHaveBeenCalledWith({ password: "TestPassword123!" });
    expect(changeEmailMock).toHaveBeenCalledTimes(2);
    expect(changeEmailMock).toHaveBeenLastCalledWith({
      newEmail: "alice-new@example.test",
      callbackURL: `${window.location.origin}/?settings=general`,
    });
    expect(container.textContent).toContain("alice-new@example.test");
  });
});
