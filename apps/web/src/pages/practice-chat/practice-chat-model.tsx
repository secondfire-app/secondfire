import { Trans, useLingui } from "@lingui/react/macro";
import { Button, toast } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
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
  const [provider, setProvider] = useState("");
  const [modelId, setModelId] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [pending, setPending] = useState(false);
  const models = choices.find((choice) => choice.provider === provider)?.models ?? [];
  if (status.data?.model)
    return (
      <p className="text-body-sm">
        {t`Your model: ${status.data.model.modelId} (${status.data.model.label}).`}
      </p>
    );
  if (!choices.length)
    return (
      <p className="text-body-sm text-muted-foreground">
        <Trans>No model can be connected on this installation yet. Ask the company.</Trans>
      </p>
    );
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
            await status.refetch();
            toast.success(t`Model connected to your account`);
            onConnected();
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
