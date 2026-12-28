import { modelApiKeyAdvice } from "@secondfire/i18n/model-provider";
import { FieldDescription } from "@secondfire/ui-web";

export function ModelApiKeyAdvice({ id, show = true }: { id: string; show?: boolean }) {
  return (
    <FieldDescription id={id} aria-live="polite" className="empty:sr-only">
      {show ? modelApiKeyAdvice() : null}
    </FieldDescription>
  );
}
