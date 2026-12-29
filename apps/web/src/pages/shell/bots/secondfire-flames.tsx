import { i18n } from "@lingui/core";
import { t } from "@lingui/core/macro";
import { flameGroups, flameLook, flames, flameValue } from "@secondfire/core";
import { Flame, Portrait } from "@secondfire/secondfire-brand/web";
import { BotAvatar, Dialog, DialogContent, DialogTitle, DialogTrigger } from "@secondfire/ui-web";
import { Button } from "@secondfire/ui-web/components/ui/button";
import { Portraits } from "@secondfire/ui-web/secondfire-avatar";
import { useContext } from "react";
import type { AvatarStudioPopoverProps } from "./avatar-studio-popover";

type PickerProps = Pick<AvatarStudioPopoverProps, "value" | "identity" | "onChange">;
export function FlamePicker({ value, identity, onChange }: PickerProps) {
  const { shape, color } = flameLook(value, identity);
  const work = useContext(Portraits) !== null;
  return (
    <div className="@container space-y-5">
      {flameGroups.map(({ label, start, items }) => (
        <fieldset
          key={label.id}
          className="grid min-w-0 grid-cols-4 @min-[308px]:grid-cols-6 gap-1 justify-items-center"
        >
          <legend className="mb-1 text-body-sm font-medium">{i18n._(label)}</legend>
          {items.map(({ shapeLabel }, index) => {
            const i = start + index;
            return (
              <Button
                type="button"
                key={shapeLabel.id}
                variant="ghost"
                size="xl"
                aria-label={i18n._(shapeLabel)}
                aria-pressed={i === shape}
                className="secondfire-choice aspect-square px-0 rounded-xl aria-pressed:ring-2 aria-pressed:ring-ring"
                onClick={() => onChange(flameValue(i, color))}
              >
                {work ? (
                  <Portrait
                    value={flameValue(i, color)}
                    identity={identity ?? ""}
                    size={32}
                    still
                  />
                ) : (
                  <Flame size={32} color={flameValue(i, color)} moving={false} paused />
                )}
              </Button>
            );
          })}
        </fieldset>
      ))}
      <fieldset className="grid min-w-0 grid-cols-4 @min-[308px]:grid-cols-6 gap-1 justify-items-center">
        <legend className="mb-1 text-body-sm font-medium">{t`Color`}</legend>
        {flames.map((c) => (
          <Button
            type="button"
            key={c.hex}
            variant="ghost"
            size="xl"
            aria-label={i18n._(c.colorLabel)}
            aria-pressed={c.hex === color}
            className="aspect-square px-0 rounded-full aria-pressed:ring-2 aria-pressed:ring-ring"
            onClick={() => onChange(flameValue(shape, c.hex))}
          >
            <span
              className="size-7 rounded-full border border-border"
              style={{ backgroundColor: c.fill }}
            />
          </Button>
        ))}
      </fieldset>
    </div>
  );
}
export function FlameEditor(props: AvatarStudioPopoverProps) {
  const { identity, status, size, disabled } = props;
  const portraits = useContext(Portraits);
  const bot = portraits?.get(identity ?? "");
  const value = bot?.source === props.value ? bot.value : props.value;
  return (
    <Dialog>
      <DialogTrigger
        disabled={disabled}
        aria-label={t`Customize bot avatar`}
        data-testid="avatar-studio-trigger"
        className="rounded-xl"
      >
        <BotAvatar
          color={value}
          identity={identity}
          status={status}
          size={portraits ? 150 : size}
        />
      </DialogTrigger>
      <DialogContent
        data-testid="avatar-studio"
        className="w-[380px] max-w-full sm:max-w-[380px] max-h-[90dvh] overflow-y-auto"
      >
        <DialogTitle>{t`Customize bot avatar`}</DialogTitle>
        <div className="flex justify-center py-3">
          <BotAvatar color={value} identity={identity} size={96} preview />
        </div>
        <FlamePicker {...props} value={value} />
      </DialogContent>
    </Dialog>
  );
}
