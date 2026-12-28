import { t } from "@lingui/core/macro";
import type {
  ComputerDefaultScope,
  ComputerDefaultSetting,
  ComputerMode,
} from "@secondfire/contracts";
import { COMPUTER_LIMIT_REACHED, GUEST_COMPUTER_CHOICE_FORBIDDEN } from "@secondfire/contracts";
import { errorCode } from "@secondfire/core";

export function computerDefaultOptions(
  scope: ComputerDefaultScope,
  { inheritedMode }: ComputerDefaultSetting,
): { value: ComputerMode | "inherit"; label: string }[] {
  const team = t`Team computer`;
  const dedicated = t`Private per bot`;
  const inherited = inheritedMode === "team" ? team : t`Private`;
  return [
    {
      value: "inherit",
      label: scope === "space" ? t`Organization (${inherited})` : t`Default (${inherited})`,
    },
    { value: "team", label: team },
    { value: "dedicated", label: dedicated },
  ];
}

export function computerModeSwitchNotice() {
  return t`Files stay on the computer where they were saved. Switching computers does not move them.`;
}

export function computerChoiceErrorText(error: unknown): string | undefined {
  switch (errorCode(error)) {
    case COMPUTER_LIMIT_REACHED:
      return t`The account has reached its computer limit. Switch a bot to the team computer or archive it, then try again.`;
    case GUEST_COMPUTER_CHOICE_FORBIDDEN:
      return t`Guests cannot change which computer a bot uses.`;
  }
}
