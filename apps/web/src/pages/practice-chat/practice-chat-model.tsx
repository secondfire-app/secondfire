import { Trans, useLingui } from "@lingui/react/macro";
import { Button, toast } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { RpcClient } from "../../lib/query/rpc";

/**
 * Koala fork, chat di pratica, blocco C: the accountant connects a model of their own account,
 * with their own key. The company never pays for their questions.
 */
export function PracticeConnectModel({
  rpc,
  onConnected,
}: {
  rpc: RpcClient;
  onConnected: () => void;
}) {
  const { t } = useLingui();
  const status = useQuery({
    queryKey: ["practice-chat", "model"],
    queryFn: () => rpc.practiceChat.model(),
  });
  const choices = status.data?.choices ?? [];
  const subscriptions = status.data?.subscriptions ?? [];
  // Koala fork: a saved model Koala Gateway no longer admits is named as unavailable, with the
  // admitted ones to connect instead.
  const unavailableModel =
    status.data?.model?.available === false ? status.data.model.modelId : null;
  if (status.data?.model && !unavailableModel)
    return (
      <p className="text-body-sm">
        {t`Your model: ${status.data.model.modelId} (${status.data.model.label}).`}
      </p>
    );
  const gone = unavailableModel ? (
    <p role="status" className="text-body-sm">
      {t`${unavailableModel} is unavailable. Choose a model to continue.`}
    </p>
  ) : null;
  if (!choices.length && !subscriptions.length)
    return (
      <div className="flex flex-col gap-2">
        {gone}
        {gone && status.data?.side === "company" ? null : (
          <p className="text-body-sm text-muted-foreground">
            <Trans>No model can be connected on this installation yet. Ask the company.</Trans>
          </p>
        )}
      </div>
    );
  const connected = async () => {
    await status.refetch();
    toast.success(t`Model connected to your account`);
    onConnected();
  };
  return (
    <div className="flex flex-col gap-4">
      {gone}
      {subscriptions.length ? (
        <PracticeSubscriptionSignIn
          rpc={rpc}
          subscriptions={subscriptions}
          onConnected={() => void connected()}
        />
      ) : null}
      {choices.length ? (
        <ApiKeyForm rpc={rpc} choices={choices} onConnected={() => connected()} />
      ) : null}
    </div>
  );
}

/** A key of the accountant's own, for a provider Koala Gateway admits by key. */
function ApiKeyForm({
  rpc,
  choices,
  onConnected,
}: {
  rpc: RpcClient;
  choices: Array<{ provider: string; models: string[] }>;
  onConnected: () => Promise<void>;
}) {
  const { t } = useLingui();
  const [provider, setProvider] = useState("");
  const [modelId, setModelId] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [pending, setPending] = useState(false);
  const models = choices.find((choice) => choice.provider === provider)?.models ?? [];
  return (
    <form
      className="flex flex-col gap-2"
      aria-label={t`Connect your model`}
      onSubmit={(event) => {
        event.preventDefault();
        if (!provider || !modelId || !apiKey.trim()) return;
        setPending(true);
        void rpc.practiceChat
          .connectModel({ provider, modelId, apiKey: apiKey.trim() })
          .then(async () => {
            setApiKey("");
            await onConnected();
          })
          .catch(() => toast.error(t`The key was not accepted.`))
          .finally(() => setPending(false));
      }}
    >
      <p className="font-medium text-body-sm">
        <Trans>Connect your model</Trans>
      </p>
      <p className="text-body-sm text-muted-foreground">
        <Trans>
          The key stays in your account. Your questions to the agent use only your model.
        </Trans>
      </p>
      <div className="flex flex-wrap gap-2">
        <select
          aria-label={t`Provider`}
          className="rounded-md border bg-background px-2 py-1 text-body-sm"
          value={provider}
          onChange={(event) => {
            setProvider(event.target.value);
            setModelId("");
          }}
        >
          <option value="">{t`Choose the provider`}</option>
          {choices.map((choice) => (
            <option key={choice.provider} value={choice.provider}>
              {choice.provider}
            </option>
          ))}
        </select>
        <select
          aria-label={t`Model`}
          className="rounded-md border bg-background px-2 py-1 text-body-sm"
          value={modelId}
          disabled={!provider}
          onChange={(event) => setModelId(event.target.value)}
        >
          <option value="">{t`Choose the model`}</option>
          {models.map((id) => (
            <option key={id} value={id}>
              {id}
            </option>
          ))}
        </select>
      </div>
      <input
        type="password"
        autoComplete="off"
        aria-label={t`Your API key`}
        placeholder={t`Your API key`}
        className="rounded-md border bg-background px-3 py-2 text-body-sm"
        value={apiKey}
        onChange={(event) => setApiKey(event.target.value)}
      />
      <div>
        <Button
          type="submit"
          size="sm"
          disabled={pending || !provider || !modelId || !apiKey.trim()}
        >
          <Trans>Connect your model</Trans>
        </Button>
      </div>
    </form>
  );
}

type Subscription = { provider: string; label: string; models: string[] };
type SignIn =
  | { mode: "device-code"; loginId: string; verificationUri: string; userCode: string }
  | { mode: "auth-url"; loginId: string; verificationUri: string };

/**
 * Koala fork, chat di pratica: «Accedi con Claude / ChatGPT / Grok» for the accountant (owner's
 * decision of 20/11). The provider's page opens; the connection is saved in their own account.
 */
function PracticeSubscriptionSignIn({
  rpc,
  subscriptions,
  onConnected,
}: {
  rpc: RpcClient;
  subscriptions: Subscription[];
  onConnected: () => void;
}) {
  const { t } = useLingui();
  const [chosen, setChosen] = useState<Subscription | null>(null);
  const [modelId, setModelId] = useState("");
  const [signIn, setSignIn] = useState<SignIn | null>(null);
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!signIn) return;
    let stopped = false;
    const timer = setInterval(() => {
      void rpc.practiceChat
        .completeOAuth({ loginId: signIn.loginId })
        .then(async (state) => {
          if (stopped) return;
          if (state.status === "error") {
            stopped = true;
            setError(state.error);
            setSignIn(null);
          } else if (state.status === "ready") {
            stopped = true;
            await rpc.practiceChat.finishOAuth({ loginId: signIn.loginId });
            setSignIn(null);
            onConnected();
          }
        })
        .catch(() => undefined);
    }, 2_000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [signIn?.loginId]);
  const begin = () => {
    if (!chosen) return;
    setPending(true);
    setError(null);
    void rpc.practiceChat
      .beginOAuth({
        provider: chosen.provider,
        modelId: modelId || chosen.models[0]!,
        codePage: true,
      })
      .then((started) => setSignIn(started as SignIn))
      .catch(() => setError(t`The sign-in could not start. Try again.`))
      .finally(() => setPending(false));
  };
  return (
    <section className="flex flex-col gap-2" aria-label={t`Sign in with your subscription`}>
      <p className="font-medium text-body-sm">
        <Trans>Sign in with your subscription</Trans>
      </p>
      <div className="flex flex-wrap gap-2">
        {subscriptions.map((subscription) => (
          <Button
            key={subscription.provider}
            type="button"
            size="sm"
            variant={chosen?.provider === subscription.provider ? "default" : "outline"}
            disabled={pending || Boolean(signIn)}
            onClick={() => {
              setChosen(subscription);
              setModelId(subscription.models[0] ?? "");
            }}
          >
            {t`Sign in with ${subscription.label}`}
          </Button>
        ))}
      </div>
      {chosen && !signIn ? (
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label={t`Model`}
            className="rounded-md border bg-background px-2 py-1 text-body-sm"
            value={modelId}
            onChange={(event) => setModelId(event.target.value)}
          >
            {chosen.models.map((id) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </select>
          <Button type="button" size="sm" disabled={pending} onClick={begin}>
            <Trans>Continue</Trans>
          </Button>
        </div>
      ) : null}
      {signIn ? (
        <div className="flex flex-col gap-2 rounded-xl border p-3 text-body-sm">
          <a
            className="underline"
            href={signIn.verificationUri}
            target="_blank"
            rel="noreferrer noopener"
          >
            {t`Open the ${chosen?.label ?? ""} sign-in page`}
          </a>
          {signIn.mode === "device-code" ? (
            <p>
              {t`Enter this code there:`} <strong className="font-mono">{signIn.userCode}</strong>
            </p>
          ) : (
            <form
              className="flex flex-wrap gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                if (!code.trim()) return;
                setPending(true);
                void rpc.practiceChat
                  .submitOAuthCode({ loginId: signIn.loginId, code: code.trim() })
                  .then(() => setCode(""))
                  .catch(() => setError(t`The code was not accepted.`))
                  .finally(() => setPending(false));
              }}
            >
              <input
                className="min-w-0 flex-1 rounded-md border bg-background px-3 py-1.5"
                value={code}
                placeholder={t`Paste the code the page shows`}
                aria-label={t`Code from the sign-in page`}
                onChange={(event) => setCode(event.target.value)}
              />
              <Button type="submit" size="sm" disabled={pending || !code.trim()}>
                <Trans>Confirm</Trans>
              </Button>
            </form>
          )}
          <p className="text-muted-foreground">
            <Trans>
              The subscription stays in your account: the company does not pay and its connections
              are never used.
            </Trans>
          </p>
          <div>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                void rpc.practiceChat
                  .cancelOAuth({ loginId: signIn.loginId })
                  .catch(() => undefined);
                setSignIn(null);
              }}
            >
              <Trans>Cancel</Trans>
            </Button>
          </div>
        </div>
      ) : null}
      {error ? (
        <p className="text-body-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
