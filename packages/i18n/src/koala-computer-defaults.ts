import { t } from "@lingui/core/macro";
import type { ComputerDefaultScope, ComputerDefaultSetting, ComputerMode } from "@rakazo/contracts";
import { COMPUTER_LIMIT_REACHED, GUEST_COMPUTER_CHOICE_FORBIDDEN } from "@rakazo/contracts";
import { errorCode } from "@rakazo/core";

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
      label: scope === "space" ? t`Organization (${inherited})` : t`Server (${inherited})`,
    },
    { value: "team", label: team },
    { value: "dedicated", label: dedicated },
  ];
}

export function computerModeSwitchNotice() {
  return t`Files on the team computer stay there. Switching computers does not move files.`;
}

export function computerChoiceErrorText(error: unknown): string | undefined {
  switch (errorCode(error)) {
    case COMPUTER_LIMIT_REACHED:
      return t`The account has reached its computer limit. Use an existing team computer or free up a computer and try again.`;
    case GUEST_COMPUTER_CHOICE_FORBIDDEN:
      return t`Guests cannot change which computer a bot uses.`;
  }
}
