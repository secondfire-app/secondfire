import { useLingui } from "@lingui/react/macro";
import { useModelSignIn } from "@secondfire/chat-ui/model-sign-in";
import type { ModelOAuthBegin, ThinkingLevel } from "@secondfire/contracts";
import { signInReturnsToBrowserHost } from "@secondfire/contracts"; // SECONDFIRE: chatgpt-app-access
import { clampCatalogThinkingLevel } from "@secondfire/core";
import * as Clipboard from "expo-clipboard";
import type { RefObject } from "react";
import { useCallback, useRef } from "react";
import type { rpc as apiRpc } from "../api/api";
import type { MobileModel, MobileModelCredential } from "../api/mobile-types";
import { errorText } from "../api/user-error";
import { waitForModelOAuth } from "../models/model-auth";
import { analyticsClient } from "../native/analytics-surface";
import { openExternalUrl, openProviderPage } from "../platform/open-url"; // SECONDFIRE: chatgpt-app-access
import type { SettingsTarget } from "../query/settings-target";

type SubscriptionSignInOptions = {
  rpc: typeof apiRpc;
  selected: MobileModel | undefined;
  modelPicked: boolean; // SECONDFIRE: chatgpt-app-access
  thinkingLevel: ThinkingLevel | null;
  makeDefault: boolean;
  scope: SettingsTarget["scope"];
  credentialIdRef: RefObject<string | null>;
  setCredentialId: (id: string) => void;
  onSaved?: (credential: MobileModelCredential) => void;
  modelId: string;
  load: (preferred: { modelId?: string }) => Promise<unknown>;
  finishConnecting: (connectedModelId: string, connectedCredentialId: string) => Promise<boolean>;
  publishFeedback: (
    anchor: "connection",
    next: { error?: string | null; notice?: string | null },
  ) => void;
  clearFeedback: () => void;
};

/** Signing in to a model subscription in the browser, by link or by pasted code. */
export function useSubscriptionSignIn({
  rpc,
  selected,
  modelPicked, // SECONDFIRE: chatgpt-app-access
  thinkingLevel,
  makeDefault,
  scope,
  credentialIdRef,
  setCredentialId,
  onSaved,
  modelId,
  load,
  finishConnecting,
  publishFeedback,
  clearFeedback,
}: SubscriptionSignInOptions) {
  const { t } = useLingui();
  const openingLoginIdRef = useRef<string | null>(null);

  const {
    start,
    isCurrent,
    reportSignInStep,
    cancelOAuthAttempt: cancelOAuth,
    ...signIn
  } = useModelSignIn({
    cancel: (loginId, reason) => rpc("models/cancelOAuth", { loginId, reason }),
    report: (loginId, step) => rpc("analytics/modelSignInStep", { loginId, step }),
    submit: (loginId, code, signal) => rpc("models/submitOAuthCode", { loginId, code }, { signal }),
    async finish(login, signal) {
      await waitForModelOAuth(login, signal, rpc);
      if (signal.aborted) return;
      return rpc("models/finishOAuth", { loginId: login.loginId }, { signal });
    },
    open: openSignInPage,
    clearError: clearFeedback,
    onExpired: () => publishFeedback("connection", { error: t`This code expired. Start again.` }),
    onError: (err, phase) =>
      publishFeedback("connection", {
        error: errorText(
          err,
          phase === "start" ? t`Could not start sign-in` : t`Could not finish sign-in`,
        ),
      }),
    async onFinished(controller, saved) {
      credentialIdRef.current = saved.id;
      setCredentialId(saved.id);
      onSaved?.(saved);
      // A new subscription can save a stronger model than the one the form showed.
      const savedModelId = saved.modelId ?? selected?.id ?? modelId;
      // SECONDFIRE: chatgpt-app-access
      if (saved.signInModelUnavailable) {
        await load({});
        return;
      }
      if (await finishConnecting(savedModelId, saved.id)) return;
      await load({ modelId: savedModelId });
      if (controller.signal.aborted) return;
      publishFeedback("connection", { notice: t`Subscription connected.` });
    },
  });
  const leaveSignIn = useCallback(() => cancelOAuth("left"), [cancelOAuth]);
  async function openSignInPage(login: ModelOAuthBegin) {
    const { loginId } = login;
    if (!isCurrent(loginId) || openingLoginIdRef.current === loginId) return;
    openingLoginIdRef.current = loginId;
    clearFeedback();
    let error = t`Could not copy the code. Try again.`;
    try {
      // Finish copying while Secondfire is still in the foreground, before switching apps.
      if (login.mode === "device-code") {
        const copied = await Clipboard.setStringAsync(login.userCode);
        if (!isCurrent(loginId)) return;
        if (!copied) {
          publishFeedback("connection", { error });
          return;
        }
        reportSignInStep("code_copied", loginId);
      }
      error = t`Could not open the sign-in page. Try again.`;
      // SECONDFIRE: chatgpt-app-access
      if (signInReturnsToBrowserHost(login.verificationUri)) {
        // The person copies the last page's address, which only the full browser shows.
        await openExternalUrl(login.verificationUri);
        reportSignInStep("page_opened", loginId);
        return;
      }
      await openProviderPage(login.verificationUri);
      reportSignInStep("page_opened", loginId);
    } catch {
      if (isCurrent(loginId)) publishFeedback("connection", { error });
    } finally {
      if (openingLoginIdRef.current === loginId) openingLoginIdRef.current = null;
    }
  }

  async function startSubscriptionSignIn() {
    if (!selected) return;
    return start((signal) =>
      rpc(
        "models/beginOAuth",
        {
          provider: selected.provider,
          modelId: selected.id,
          modelPicked, // SECONDFIRE: chatgpt-app-access
          thinkingLevel: clampCatalogThinkingLevel(
            thinkingLevel,
            selected.thinkingLevels,
          ) as ThinkingLevel | null,
          makeDefault,
          scope,
          label: selected.providerName ?? selected.provider,
          credentialId: credentialIdRef.current,
          codePage: true,
          ...analyticsClient(),
        },
        { signal },
      ),
    );
  }
  return {
    ...signIn,
    cancelOAuth,
    leaveSignIn,
    openSignInPage,
    startSubscriptionSignIn,
  };
}
