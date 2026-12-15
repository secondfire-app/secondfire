import { i18n } from "@lingui/core";
import { t } from "@lingui/core/macro";
import { morbideColors, morbideLook, morbideNames, morbideValue } from "@rakazo/core";
import { Morbide } from "@rakazo/koala-brand/web";
import { BotAvatar, Dialog, DialogContent, DialogTitle, DialogTrigger } from "@rakazo/ui-web";
import { Button } from "@rakazo/ui-web/components/ui/button";
import type { AvatarStudioPopoverProps } from "./avatar-studio-popover";

type PickerProps = Pick<AvatarStudioPopoverProps, "value" | "identity" | "onChange">;
export function MorbidePicker({ value, identity, onChange }: PickerProps) {
  const { shape, color } = morbideLook(value, identity);
  return (
    <div className="space-y-4">
      <fieldset aria-label={t`Shape`} className="grid grid-cols-6 gap-2 justify-items-center">
        {morbideNames.map((name, i) => (
          <Button
            type="button"
            key={name}
            variant="ghost"
            size="icon-lg"
            aria-label={name}
            aria-pressed={i === shape}
            className="rounded-xl aria-pressed:ring-2 aria-pressed:ring-ring"
            onClick={() => onChange(morbideValue(i, color))}
          >
            <Morbide size={32} color={morbideValue(i, color)} moving={false} paused />
          </Button>
        ))}
      </fieldset>
      <fieldset aria-label={t`Color`} className="grid grid-cols-6 gap-2 justify-items-center">
        {morbideColors.map((c) => (
          <Button
            type="button"
            key={c.id}
            variant="ghost"
            size="icon-lg"
            aria-label={i18n._(c.label)}
            aria-pressed={c.hex === color}
            className="rounded-full aria-pressed:ring-2 aria-pressed:ring-ring"
            onClick={() => onChange(morbideValue(shape, c.hex))}
          >
            <span
              className="size-7 rounded-full border border-border"
              style={{ backgroundColor: c.hex }}
            />
          </Button>
        ))}
      </fieldset>
    </div>
  );
}
export function MorbideEditor(props: AvatarStudioPopoverProps) {
  const { identity, status, value, size, disabled } = props;
  return (
    <Dialog>
      <DialogTrigger
        disabled={disabled}
        aria-label={t`Customize bot avatar`}
        data-testid="avatar-studio-trigger"
        className="rounded-xl"
      >
        <BotAvatar color={value} identity={identity} status={status} size={size} />
      </DialogTrigger>
      <DialogContent
        data-testid="avatar-studio"
        className="w-[380px] max-w-full sm:max-w-[380px] max-h-[90dvh] overflow-y-auto"
      >
        <DialogTitle>{t`Customize bot avatar`}</DialogTitle>
        <div className="flex justify-center py-3">
          <BotAvatar color={value} identity={identity} size={96} preview />
        </div>
        <MorbidePicker {...props} />
      </DialogContent>
    </Dialog>
  );
}
