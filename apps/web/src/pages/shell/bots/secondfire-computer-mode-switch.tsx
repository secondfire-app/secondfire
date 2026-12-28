import { Trans } from "@lingui/react/macro";
import { computerModeSwitchNotice } from "@secondfire/i18n/secondfire-computer-defaults";
import { useState } from "react";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { SwitchRow } from "./bot-settings-sections";

export function SecondfireComputerModeSwitch({
  id,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  const [next, setNext] = useState<boolean | null>(null);
  return (
    <>
      <SwitchRow
        id={id}
        label={<Trans>Own computer</Trans>}
        checked={checked}
        disabled={disabled}
        onChange={setNext}
      />
      {next !== null ? (
        <ConfirmDialog
          variant="default"
          title={<Trans>Switch computer</Trans>}
          description={computerModeSwitchNotice()}
          confirmLabel={<Trans>Continue</Trans>}
          onCancel={() => setNext(null)}
          onConfirm={() => {
            setNext(null);
            onChange(next);
          }}
        />
      ) : null}
    </>
  );
}
