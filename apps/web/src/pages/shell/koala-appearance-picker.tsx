import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import type { BotAvatarSet, KoalaAppearance, KoalaRosterLook } from "@rakazo/contracts";
import {
  BOT_COLOR_LIST,
  convertKoalaAppearance,
  DEFAULT_KOALA_APPEARANCE,
  KOALA_EARS,
  KOALA_FURS,
  KOALA_NOSES,
  koalaAppearanceForColor,
  koalaFurAllowsColor,
  surpriseKoalaLook,
} from "@rakazo/contracts";
import { botLookState } from "@rakazo/core";
import { koalaAppearanceLabels } from "@rakazo/i18n/koala-appearance";
import { LogoAvatar } from "@rakazo/ui-web";
import { Dices } from "lucide-react";
import { useId, useState } from "react";

/**
 * The content of the choice: ears, nose, fur and color. Each tile previews one replacement
 * with the other current choices intact. The frame around it belongs to the dialogs.
 */
export function BotLookPicker({
  value,
  identity,
  koalaAppearance = DEFAULT_KOALA_APPEARANCE,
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
  const reasonId = useId();
  // Shown after asking for medium fur with a color it does not allow; any other choice clears it.
  const [furRefused, setFurRefused] = useState(false);
  // A look this version does not know is shown, and saved, as the starting koala.
  const shown = koalaAppearanceForColor(convertKoalaAppearance(koalaAppearance), color);
  const choose = (appearance: KoalaAppearance) => {
    const allowed = koalaAppearanceForColor(appearance, color);
    setFurRefused(allowed !== appearance);
    onAppearanceChange?.(allowed);
  };
  const tile = (appearance: KoalaAppearance) => (
    <LogoAvatar
      avatarValue={color}
      identity={identity}
      koalaAppearance={appearance}
      size={48}
      motion={false}
      tile
    />
  );
  return (
    <div className="space-y-5" data-testid="koala-look-rows">
      {onAppearanceChange ? (
        <>
          <Row legend={<Trans>Ears</Trans>}>
            {KOALA_EARS.map((ears) => (
              <ShapeChoice
                key={ears}
                label={t`Ears: ${labels.ears[ears]}`}
                selected={ears === shown.ears}
                onClick={() => choose({ ...shown, ears })}
              >
                {tile({ ...shown, ears })}
              </ShapeChoice>
            ))}
          </Row>
          <Row legend={<Trans>Nose</Trans>}>
            {KOALA_NOSES.map((nose) => (
              <ShapeChoice
                key={nose}
                label={t`Nose: ${labels.noses[nose]}`}
                selected={nose === shown.nose}
                onClick={() => choose({ ...shown, nose })}
              >
                {tile({ ...shown, nose })}
              </ShapeChoice>
            ))}
          </Row>
          <Row legend={<Trans>Fur</Trans>}>
            {KOALA_FURS.map((fur) => (
              <ShapeChoice
                key={fur}
                label={t`Fur: ${labels.furs[fur]}`}
                selected={fur === shown.fur}
                onClick={() => choose({ ...koalaAppearance, fur })}
              >
                {/* The tile shows the fur asked for even when the color will refuse it. */}
                <LogoAvatar
                  avatarValue={koalaFurAllowsColor(fur, color) ? color : undefined}
                  identity={koalaFurAllowsColor(fur, color) ? identity : undefined}
                  koalaAppearance={{ ...shown, fur }}
                  size={48}
                  motion={false}
                  tile
                />
              </ShapeChoice>
            ))}
            {furRefused ? (
              <p role="status" className="basis-full text-label text-muted-foreground">
                <Trans>
                  Medium fur is not available with this color, so the fur is light again.
                </Trans>
              </p>
            ) : null}
          </Row>
        </>
      ) : null}
      <Row legend={<Trans>Color</Trans>}>
        {BOT_COLOR_LIST.map((option) => {
          const name = labels.colors[option.id] ?? t`Color`;
          const blocked =
            Boolean(onAppearanceChange) && !koalaFurAllowsColor(shown.fur, option.hex);
          return (
            <button
              key={option.id}
              type="button"
              aria-label={t`Color: ${name}`}
              aria-pressed={
                !photoSelected && !photo && color.toLowerCase() === option.hex.toLowerCase()
              }
              aria-disabled={blocked || undefined}
              aria-describedby={blocked ? reasonId : undefined}
              title={blocked ? t`Not available on medium fur` : name}
              onClick={() => {
                if (blocked) return;
                setFurRefused(false);
                onChange(option.hex);
              }}
              className="group flex size-11 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ring aria-disabled:cursor-not-allowed"
            >
              <span
                className="size-8 rounded-full border border-black/15 outline-offset-[3px] group-aria-pressed:outline-2 group-aria-pressed:outline-foreground group-aria-disabled:opacity-[0.22]"
                style={{ backgroundColor: option.hex }}
              />
            </button>
          );
        })}
        {onAppearanceChange && shown.fur === "medio" ? (
          <p id={reasonId} className="basis-full px-1 text-label text-muted-foreground">
            <Trans>Colors turned off are not available on medium fur.</Trans>
          </p>
        ) : null}
      </Row>
    </div>
  );
}

/** «A sorpresa»: a look and a color nobody in the company wears yet. */
export function KoalaSurpriseButton({
  roster,
  onPick,
  disabled = false,
}: {
  roster: readonly KoalaRosterLook[];
  onPick: (look: { color: string; koalaAppearance: KoalaAppearance }) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      data-testid="koala-surprise"
      onClick={() => onPick(surpriseKoalaLook(roster, Math.random))}
      className="inline-flex min-h-11 items-center gap-2 rounded-full bg-secondary px-4 text-body-sm font-semibold text-foreground hover:bg-secondary/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50"
    >
      <Dices size={16} strokeWidth={1.8} aria-hidden="true" />
      <Trans>Surprise me</Trans>
    </button>
  );
}

function Row({ legend, children }: { legend: React.ReactNode; children: React.ReactNode }) {
  return (
    <fieldset>
      <legend className="mb-2 px-1 text-label text-muted-foreground">{legend}</legend>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </fieldset>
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
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={selected}
      title={label}
      onClick={onClick}
      className="flex size-[60px] items-center justify-center rounded-[18px] border border-border bg-card outline-offset-2 aria-pressed:border-foreground aria-pressed:outline-2 aria-pressed:outline-foreground focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
    </button>
  );
}
