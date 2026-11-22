import { Trans, useLingui } from "@lingui/react/macro";
import { Button, Checkbox, Dialog, DialogContent, DialogTitle, Input } from "@rakazo/ui-web";
import { Building2, ChevronDown, Search, Users, X } from "lucide-react";
import type { ReactNode } from "react";
import { useId, useState } from "react";
import { errorText } from "../lib/query/user-error";

export const KOALA_ACCESS_CARD =
  "divide-y divide-border overflow-hidden rounded-[14px] border border-border";
export const KOALA_ACCESS_ROW = "flex min-h-13 items-center gap-3 px-4 py-3";
export const KOALA_ACCESS_NOTE =
  "rounded-xl bg-muted p-4 text-body-sm leading-relaxed text-muted-foreground";
/** One bordered command style for the short actions beside a row or a heading. */
export const KOALA_ACCESS_ROW_ACTION = "h-8 shrink-0 rounded-full px-3 text-body-sm";

export function KoalaAccessSearch({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="relative">
      <Search
        size={15}
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        className="pl-9"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-label={label}
        placeholder={label}
      />
    </div>
  );
}

export function KoalaAccessAvatar({
  name,
  kind = "user",
  small = false,
}: {
  name: string;
  kind?: "user" | "team" | "everyone";
  small?: boolean;
}) {
  return (
    <span
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center bg-muted text-muted-foreground ${small ? "size-7" : "size-9"} ${kind === "user" ? "rounded-full" : "rounded-[10px]"}`}
    >
      {kind === "user" ? (
        name.trim().slice(0, 1).toLocaleUpperCase()
      ) : kind === "everyone" ? (
        <Building2 size={17} />
      ) : (
        <Users size={17} />
      )}
    </span>
  );
}

export function KoalaAccessPill({
  children,
  onClick,
  label,
}: {
  children: ReactNode;
  onClick?: () => void;
  label?: string;
}) {
  const className =
    "inline-flex h-[26px] shrink-0 items-center gap-1 rounded-full border border-border px-2.5 text-body-sm font-medium";
  return onClick ? (
    <button
      type="button"
      className={`${className} hover:bg-muted focus-visible:outline-ring`}
      data-koala-touch
      aria-label={label}
      onClick={onClick}
    >
      {children}
      <ChevronDown size={12} aria-hidden="true" />
    </button>
  ) : (
    <span className={className}>{children}</span>
  );
}

export function KoalaAccessChoice({
  name,
  value,
  checked,
  onChange,
  title,
  description,
}: {
  name: string;
  value: string;
  checked: boolean;
  onChange: () => void;
  title: ReactNode;
  description?: ReactNode;
}) {
  return (
    <label
      className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 ${checked ? "border-foreground ring-[0.5px] ring-foreground" : "border-border"}`}
    >
      <input
        type="radio"
        className="mt-1 size-4 shrink-0 accent-foreground"
        name={name}
        value={value}
        checked={checked}
        onChange={onChange}
      />
      <span className="min-w-0">
        <span className="block text-body font-medium">{title}</span>
        {description ? (
          <span className="mt-1 block text-body-sm leading-relaxed text-muted-foreground">
            {description}
          </span>
        ) : null}
      </span>
    </label>
  );
}

export function KoalaAccessCheck({
  checked,
  onChange,
  children,
  description,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  children: ReactNode;
  description?: ReactNode;
}) {
  const id = useId();
  return (
    <label htmlFor={id} className="flex cursor-pointer items-start gap-3 py-2 text-body">
      <Checkbox
        id={id}
        className="mt-0.5"
        checked={checked}
        onCheckedChange={(value) => onChange(value)}
      />
      <span className="min-w-0">
        {children}
        {description ? (
          <span className="mt-1 block text-body-sm leading-relaxed text-muted-foreground">
            {description}
          </span>
        ) : null}
      </span>
    </label>
  );
}

export function useKoalaAccessMutation() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return {
    busy,
    error,
    run: async (action: () => Promise<unknown>) => {
      if (busy) return false;
      setBusy(true);
      setError(null);
      try {
        await action();
        return true;
      } catch (cause) {
        setError(errorText(cause));
        return false;
      } finally {
        setBusy(false);
      }
    },
  };
}

/** The same accessible dialog becomes a bottom sheet on phones, or a full page for boundaries. */
export function KoalaAccessDialog({
  title,
  children,
  onClose,
  footer,
  busy = false,
  error,
  fullOnPhone = false,
  touchRows = false,
}: {
  title: ReactNode;
  children: ReactNode;
  onClose: () => void;
  footer?: ReactNode;
  busy?: boolean;
  error?: string | null;
  fullOnPhone?: boolean;
  /** Keep chat-sheet actions finger-sized using the shared phone stylesheet. */
  touchRows?: boolean;
}) {
  const { t } = useLingui();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        // Opened from the settings window it is a nested dialog: the veil must still cover that page.
        overlayForceRender
        // On a phone it rises from the bottom: with the keyboard up it stays above it
        // (koala-chat-viewport.css).
        data-koala-window-sheet=""
        className={`top-auto bottom-0 left-0 flex max-h-[92dvh] w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-b-none rounded-t-2xl bg-popover p-0 sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:max-h-[calc(100dvh-4rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl ${fullOnPhone ? "h-dvh max-h-dvh rounded-none sm:h-auto sm:max-w-[520px]" : "sm:max-w-[480px]"}`}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-5 py-4">
          <DialogTitle className="text-body-lg font-semibold">{title}</DialogTitle>
          <Button
            variant="ghost"
            size="icon-sm"
            disabled={busy}
            onClick={onClose}
            aria-label={t`Close`}
          >
            <X size={16} />
          </Button>
        </div>
        <div className="min-h-0 overflow-y-auto">
          <fieldset disabled={busy} className="min-w-0 space-y-4 px-5 py-5">
            {children}
            {error ? (
              <p role="alert" className="text-body-sm text-destructive">
                {error}
              </p>
            ) : null}
          </fieldset>
        </div>
        {footer ? (
          <div
            data-koala-window-foot=""
            data-koala-touch-rows={touchRows || undefined}
            className="flex shrink-0 justify-end gap-2 border-t border-border px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
          >
            {footer}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export function KoalaAccessFooter({
  onCancel,
  onSave,
  busy,
  disabled = false,
  label,
  hint,
}: {
  onCancel: () => void;
  onSave: () => void;
  busy: boolean;
  disabled?: boolean;
  label?: ReactNode;
  /** Why Save is still grey, when the reason is not on screen. */
  hint?: ReactNode;
}) {
  return (
    <>
      {hint ? (
        <p
          role="status"
          data-testid="koala-access-save-hint"
          className="mr-auto min-w-0 self-center text-body-sm text-muted-foreground"
        >
          {hint}
        </p>
      ) : null}
      <Button
        variant="outline"
        className="rounded-full max-md:pointer-coarse:min-h-11 max-md:pointer-coarse:px-4"
        disabled={busy}
        onClick={onCancel}
      >
        <Trans>Cancel</Trans>
      </Button>
      <Button
        className="rounded-full max-md:pointer-coarse:min-h-11 max-md:pointer-coarse:px-4"
        disabled={busy || disabled}
        onClick={onSave}
      >
        {label ?? <Trans>Save</Trans>}
      </Button>
    </>
  );
}
