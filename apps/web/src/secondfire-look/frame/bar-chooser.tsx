import { Trans, useLingui } from "@lingui/react/macro";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  FieldLabel,
  Switch,
} from "@secondfire/ui-web";
import { useIsMobile } from "@secondfire/ui-web/hooks/use-mobile";
import { useId, useState } from "react";
import { SettingsRow, SettingsSwitchRow } from "../../components/settings/SettingsRows";
import { Icon } from "../icons";
import { watchScrollEdges } from "../scroll-edges";
import { arrangeSections, changePin, MAX_SECTIONS } from "./section";
import type { Section } from "./use-sections";
import { useSections } from "./use-sections";
import "./bar-chooser.css";

export function BarSetting() {
  const { t } = useLingui();
  const [choosing, setChoosing] = useState(false);
  const { saved, preference, ready } = useSections(false);
  const mobile = useIsMobile();
  if (mobile || !ready) return null;
  return (
    <>
      <SettingsSwitchRow
        label={t`Symbols only`}
        description={t`Point to the bar or use the keyboard to see the names.`}
        checked={saved.symbols ?? false}
        onCheckedChange={(symbols) => preference.set({ ...saved, symbols })}
        data-testid="bar-symbols"
      />
      <SettingsRow
        label={<Trans>The bar on the left</Trans>}
        control={
          <Button size="sm" variant="secondary" onClick={() => setChoosing(true)}>
            <Trans>Choose sections for the bar</Trans>
          </Button>
        }
      />
      {choosing ? <BarChooser onClose={() => setChoosing(false)} /> : null}
    </>
  );
}

export function BarChooser({ onClose }: { onClose: () => void }) {
  const { sections, count, saved, preference } = useSections(true);
  const { fixed } = arrangeSections(
    sections.map(({ id }) => id),
    "",
    count,
    saved,
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        overlayClassName="look-dialog-veil"
        className="look-dialog look-bar-chooser"
        showCloseButton={false}
      >
        <DialogTitle>
          <Trans>Sections in the bar</Trans>
        </DialogTitle>
        <DialogDescription>
          <Trans>Up to eight. The others stay in More.</Trans>
        </DialogDescription>
        <div className="look-choices" ref={watchScrollEdges}>
          {sections
            .filter(({ id }) => id !== "home")
            .map((item) => (
              <Choice
                key={item.id}
                item={item}
                checked={fixed.includes(item.id)}
                full={fixed.length >= MAX_SECTIONS}
                toggle={() => preference.set({ ...saved, chosen: changePin(fixed, item.id) })}
              />
            ))}
        </div>
        <footer>
          <button
            type="button"
            className="look-button"
            onClick={() => {
              preference.set({ ...saved, chosen: undefined });
              onClose();
            }}
          >
            <Trans context="restore automatic bar">As before</Trans>
          </button>
          <button type="button" className="look-button" data-tone="decide" onClick={onClose}>
            <Trans>Done</Trans>
          </button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}

function Choice({
  item,
  checked,
  full,
  toggle,
}: {
  item: Section;
  checked: boolean;
  full: boolean;
  toggle: () => void;
}) {
  const name = useId();
  const line = useId();
  const input = useId();
  const canChoose = checked || !full;
  return (
    <div className="look-choice">
      <Icon name={item.icon} size={19} />
      <div>
        {canChoose ? (
          <FieldLabel id={name} htmlFor={input}>
            {item.name}
          </FieldLabel>
        ) : (
          <b>{item.name}</b>
        )}
        <span id={line}>{item.line}</span>
      </div>
      {canChoose ? (
        <Switch
          id={input}
          checked={checked}
          aria-labelledby={name}
          aria-describedby={line}
          onCheckedChange={toggle}
        />
      ) : (
        <span>
          <Trans>Bar full</Trans>
        </span>
      )}
    </div>
  );
}
