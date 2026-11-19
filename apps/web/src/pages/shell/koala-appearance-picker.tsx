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
  surpriseKoalaLook,
} from "@rakazo/contracts";
import { botLookState } from "@rakazo/core";
import { koalaAppearanceLabels } from "@rakazo/i18n/koala-appearance";
import { LogoAvatar } from "@rakazo/ui-web";
import { Dices } from "lucide-react";

/**
 * The content of the choice: ears, nose, fur and color. Each tile previews one replacement
 * with the other current choices intact. The frame around it belongs to the dialogs.
 * Koala fork (19/11/2026): the color is the fur's, the nose is dark for everyone, so every
 * color goes with both furs and each preview is the colored koala, without a tile.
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
  // A look this version does not know is shown, and saved, as the starting koala.
  const shown = koalaAppearanceForColor(convertKoalaAppearance(koalaAppearance), color);
  const choose = (appearance: KoalaAppearance) => {
    onAppearanceChange?.(koalaAppearanceForColor(appearance, color));
  };
  const tile = (appearance: KoalaAppearance) => (
    <LogoAvatar
      avatarValue={color}
      identity={identity}
      koalaAppearance={appearance}
      size={48}
      motion={false}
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
                onClick={() => choose({ ...shown, fur })}
              >
                {tile({ ...shown, fur })}
              </ShapeChoice>
            ))}
          </Row>
        </>
      ) : null}
      <Row legend={<Trans>Color</Trans>}>
        {BOT_COLOR_LIST.map((option) => {
          const name = labels.colors[option.id] ?? t`Color`;
          return (
            <button
              key={option.id}
              type="button"
              aria-label={t`Color: ${name}`}
              aria-pressed={
                !photoSelected && !photo && color.toLowerCase() === option.hex.toLowerCase()
              }
              title={name}
              onClick={() => onChange(option.hex)}
              className="group flex size-11 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ring"
            >
              <span
                className="size-8 rounded-full border border-black/15 outline-offset-[3px] group-aria-pressed:outline-2 group-aria-pressed:outline-foreground"
                style={{ backgroundColor: option.hex }}
              />
            </button>
          );
        })}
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
