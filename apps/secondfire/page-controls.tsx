import { Button, FieldLabel, Input, OptionSelect, Textarea } from "@secondfire/ui-web";
import { useMutation } from "@tanstack/react-query";
import type { FormEvent, ReactNode } from "react";
import { useId } from "react";
import type { Named, PilotPage } from "./page-data.js";

export function Picker<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T | null;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <div className="grid gap-1">
      <FieldLabel htmlFor={id} className="text-sm font-medium">
        {label}
      </FieldLabel>
      <OptionSelect
        id={id}
        value={value}
        options={options}
        onValueChange={onChange}
        placeholder="Scegli"
      />
    </div>
  );
}

export const optionsOf = (items: readonly Named[]) =>
  items.map(({ id, name }) => ({ value: id, label: name }));

export function TextField({
  name,
  label,
  type = "text",
  required = true,
  maxLength = 160,
}: {
  name: string;
  label: string;
  type?: string;
  required?: boolean;
  maxLength?: number;
}) {
  return (
    <FieldLabel className="grid gap-1 text-sm font-medium">
      {label}
      <Input name={name} type={type} required={required} maxLength={maxLength} />
    </FieldLabel>
  );
}

export function BodyField({ label }: { label: string }) {
  const id = useId();
  return (
    <div className="grid gap-1">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Textarea id={id} name="body" required maxLength={8000} />
    </div>
  );
}

export function ActionForm({
  label,
  page,
  disabled,
  submit,
  children,
}: {
  label: string;
  page: PilotPage;
  disabled?: boolean;
  submit: (data: FormData, save: PilotPage["save"]) => Promise<unknown>;
  children: ReactNode;
}) {
  const action = useMutation({
    mutationFn: (data: FormData) => submit(data, page.save),
  });
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!action.isPending) {
      action.mutate(new FormData(form), { onSuccess: () => form.reset() });
    }
  }
  return (
    <form className="grid gap-3" onSubmit={onSubmit}>
      {children}
      <Button type="submit" className="justify-self-start" disabled={disabled || action.isPending}>
        {label}
      </Button>
      <Result pending={false} error={action.error} />
    </form>
  );
}

export function Result({ pending, error }: { pending: boolean; error: Error | null }) {
  if (pending)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Caricamento…
      </p>
    );
  if (error)
    return (
      <p role="alert" className="rounded-md border p-3 text-sm">
        {error.message}
      </p>
    );
  return null;
}
