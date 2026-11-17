import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import type { BotAvatarSet, KoalaAppearance } from "@rakazo/contracts";
import {
  BOT_COLOR_LIST,
  KOALA_EARS,
  KOALA_NOSES,
  koalaAppearanceForIndex,
} from "@rakazo/contracts";
import { botLookState } from "@rakazo/core";
import { koalaAppearanceLabels } from "@rakazo/i18n/koala-appearance";
import { LogoAvatar } from "@rakazo/ui-web";

/** Each tile previews one replacement with the other current choices intact. */
export function BotLookPicker({
  value,
  identity,
  koalaAppearance = koalaAppearanceForIndex(0),
  onAppearanceChange,
  onChange,
  photoSelected = false,
}: {
  value: string;
  photoSelected?: boolean;
  identity?: string;
  koalaAppearance?: KoalaAppearance;
  onAppearanceChange?: (appearance: KoalaAppearance) => void;
  avatarSet?: BotAvatarSet;
  organicIdentities?: readonly string[];
  onChange: (value: string, identity?: string) => void;
}) {
  const { photo, color } = botLookState(value);
  const labels = koalaAppearanceLabels();
  return (
    <div className="space-y-6">
      {onAppearanceChange ? (
        <>
          <fieldset>
            <legend className="mb-3 text-body font-semibold">
              <Trans>Ears</Trans>
            </legend>
            <div className="flex flex-wrap gap-2">
              {KOALA_EARS.map((ears) => (
                <ShapeChoice
                  key={ears}
                  label={labels.ears[ears]}
                  selected={ears === koalaAppearance.ears}
                  onClick={() => onAppearanceChange({ ...koalaAppearance, ears })}
                >
                  <LogoAvatar
                    avatarValue={color}
                    identity={identity}
                    koalaAppearance={{ ...koalaAppearance, ears }}
                    size={38}
                    motion={false}
                  />
                </ShapeChoice>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-3 text-body font-semibold">
              <Trans>Nose</Trans>
            </legend>
            <div className="flex flex-wrap gap-2">
              {KOALA_NOSES.map((nose) => (
                <ShapeChoice
                  key={nose}
                  label={labels.noses[nose]}
                  selected={nose === koalaAppearance.nose}
                  onClick={() => onAppearanceChange({ ...koalaAppearance, nose })}
                >
                  <LogoAvatar
                    avatarValue={color}
                    identity={identity}
                    koalaAppearance={{ ...koalaAppearance, nose }}
                    size={38}
                    motion={false}
                  />
                </ShapeChoice>
              ))}
            </div>
          </fieldset>
        </>
      ) : null}
      <fieldset data-koala-colors="">
        <legend className="mb-3 text-body font-semibold">
          <Trans>Color</Trans>
        </legend>
        <div data-koala-swatches="" className="flex flex-wrap gap-[10px]">
          {BOT_COLOR_LIST.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-label={labels.colors[option.id] ?? t`Color`}
              aria-pressed={
                !photoSelected && !photo && color.toLowerCase() === option.hex.toLowerCase()
              }
              onClick={() => onChange(option.hex)}
              data-koala-swatch=""
              className="size-[26px] rounded-full border border-black/15 outline-offset-[2.5px] aria-pressed:outline-[1.5px] aria-pressed:outline-foreground focus-visible:ring-2 focus-visible:ring-ring"
              style={{ backgroundColor: option.hex }}
            />
          ))}
        </div>
      </fieldset>
    </div>
  );
}

function ShapeChoice({
  label,
  selected,
  onClick,
  children,
}: {
  label: string;
  selected: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  // off-scale: the approved appearance tiles specify 11.5 px captions.
  const captionClass = "text-[11.5px] leading-4";
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={selected}
      onClick={onClick}
      className="flex w-[58px] flex-col items-center gap-1.5 text-center focus-visible:outline-2 focus-visible:outline-offset-4"
    >
      <span
        className={`flex size-[58px] items-center justify-center rounded-[14px] border ${selected ? "border-[1.5px] border-foreground" : "border-border"}`}
      >
        {children}
      </span>
      <span
        className={`${captionClass} ${selected ? "font-medium text-foreground" : "text-muted-foreground"}`}
      >
        {label}
      </span>
    </button>
  );
}
