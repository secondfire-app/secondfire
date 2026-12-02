import { useLingui } from "@lingui/react/macro";
import type { OrganizationModelConnectInput } from "@rakazo/contracts";
import {
  OPENAI_COMPATIBLE_PROVIDER_ID,
  ORGANIZATION_MODEL_API_KEY_MIN_LENGTH,
  organizationModelProviders,
} from "@rakazo/contracts";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Field,
  FieldGroup,
  FieldLabel,
  Input,
  OptionSelect,
} from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { errorText } from "../../lib/query/user-error";
import type { ConnectableProvider } from "./role-model-picker";

type Change =
  | { kind: "select"; id: string | null; modelId?: string }
  | { kind: "practice"; id: string | null }
  | { kind: "remove"; id: string }
  | { kind: "create"; input: OrganizationModelConnectInput };

export function OrganizationModelSettings({ providers }: { providers: ConnectableProvider[] }) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const procedures = queries.models.organizationConnections;
  const read = useQuery(procedures.available.queryOptions());
  const field = useId();
  const [removing, setRemoving] = useState<{ id: string; label: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const [provider, setProvider] = useState<string | null>(null);
  const save = useSave({
    save: async (change: Change, rpc) => {
      const actions = rpc.models.organizationConnections;
      if (change.kind === "select")
        await actions.select({ id: change.id, modelId: change.modelId });
      else if (change.kind === "practice") await actions.selectForPractices({ id: change.id });
      else if (change.kind === "remove") await actions.remove({ id: change.id });
      else await actions.create(change.input);
    },
    stale: [procedures.available.key(), queries.me.key()],
    onSaved: (_, change) => {
      if (change.kind === "create") setAdding(false);
      if (change.kind === "remove") setRemoving(null);
    },
  });
  const view = read.data;
  if (
    !view ||
    (!view.connections.length && !view.selectedId && !view.canManage && !view.canSelectPractice)
  )
    return null;
  const modelOptions = (view.modelOptions ?? view.connections).map((entry) => ({
    ...entry,
    value: JSON.stringify([entry.id, entry.modelId]),
  }));
  const selected = view.selectedId
    ? JSON.stringify([
        view.selectedId,
        view.selectedModelId ??
          modelOptions.find((option) => option.id === view.selectedId)?.modelId,
      ])
    : "";
  const options = [{ value: "", label: "Nessun modello aziendale selezionato" }, ...modelOptions];
  if (selected && !options.some((option) => option.value === selected))
    options.push({ value: selected, label: t`Unavailable organization model` });
  return (
    <FieldGroup className="mb-6">
      {view.canManage || view.canSelectPractice ? (
        <Field>
          <FieldLabel htmlFor={field + "-practice"}>Modello aziendale per le pratiche</FieldLabel>
          <OptionSelect
            id={field + "-practice"}
            value={view.practiceModelId ?? ""}
            disabled={save.pending}
            options={[
              { value: "", label: "Nessun modello" },
              ...(view.practiceOptions ?? view.connections).map((item) => ({
                value: item.id,
                label: item.label,
              })),
            ]}
            onValueChange={(id) => save.run({ kind: "practice", id: id || null })}
          />
          {view.practiceModelNotice ? (
            <p role="alert">
              Una domanda del commercialista si è fermata senza addebiti. Scegli un modello
              aziendale disponibile per le pratiche.
            </p>
          ) : null}
        </Field>
      ) : null}
      {view.connections.length || view.selectedId ? (
        <Field>
          <FieldLabel htmlFor={field}>{"Modello aziendale per questo spazio"}</FieldLabel>
          <OptionSelect
            id={field}
            options={options}
            value={selected}
            disabled={save.pending}
            onValueChange={(value) => {
              const option = modelOptions.find((item) => item.value === value);
              save.run({ kind: "select", id: option?.id ?? null, modelId: option?.modelId });
            }}
          />
        </Field>
      ) : null}
      {view.canManage && !adding ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button size="sm" variant="ghost" className="self-start" disabled={save.pending} />
            }
          >
            {t`Manage organization models`}
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem onClick={() => setAdding(true)}>
              {t`Add organization model`}
            </DropdownMenuItem>
            {view.connections.map((entry) => (
              <DropdownMenuItem key={entry.id} onClick={() => setRemoving(entry)}>
                {t`Remove ${entry.label}`}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {view.canManage && adding ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!provider) return;
            const data = new FormData(event.currentTarget);
            save.run({
              kind: "create",
              input: {
                provider,
                modelId: String(data.get("modelId")),
                label: String(data.get("label")),
                apiKey: String(data.get("apiKey")),
                baseUrl: String(data.get("baseUrl") ?? "") || undefined,
              },
            });
          }}
        >
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor={`${field}-provider`}>{t`Provider`}</FieldLabel>
              <OptionSelect
                id={`${field}-provider`}
                value={provider}
                onValueChange={setProvider}
                options={organizationModelProviders(providers).map((item) => ({
                  value: item.id,
                  label: item.name,
                }))}
              />
            </Field>
            {provider === OPENAI_COMPATIBLE_PROVIDER_ID ? (
              <Field>
                <FieldLabel htmlFor={`${field}-url`}>{t`Base URL`}</FieldLabel>
                <Input id={`${field}-url`} name="baseUrl" type="url" required />
              </Field>
            ) : null}
            <Field>
              <FieldLabel htmlFor={`${field}-model`}>{t`Model ID`}</FieldLabel>
              <Input id={`${field}-model`} name="modelId" required />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${field}-name`}>{t`Connection name`}</FieldLabel>
              <Input id={`${field}-name`} name="label" required />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${field}-key`}>{t`API key`}</FieldLabel>
              <Input
                id={`${field}-key`}
                name="apiKey"
                type="password"
                minLength={ORGANIZATION_MODEL_API_KEY_MIN_LENGTH}
                required
              />
            </Field>
            <div className="flex gap-2">
              <Button
                type="submit"
                disabled={save.pending || !provider}
              >{t`Add organization model`}</Button>
              <Button
                type="button"
                variant="ghost"
                disabled={save.pending}
                onClick={() => {
                  save.reset();
                  setAdding(false);
                }}
              >{t`Cancel`}</Button>
            </div>
          </FieldGroup>
        </form>
      ) : null}
      {removing && view.canManage ? (
        <ConfirmDialog
          title={t`Remove ${removing.label} for everyone in the organization?`}
          confirmLabel={t`Remove`}
          busy={save.pending}
          onCancel={() => setRemoving(null)}
          onConfirm={() => save.run({ kind: "remove", id: removing.id })}
        />
      ) : null}
      {save.error ? (
        <p role="alert" className="text-destructive">
          {errorText(save.error, t`Could not save organization model`)}
        </p>
      ) : null}
    </FieldGroup>
  );
}
