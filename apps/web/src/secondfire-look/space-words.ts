import { i18n } from "@lingui/core";
import { t } from "@lingui/core/macro";
import { spaceLabel } from "@secondfire/secondfire-brand/look";
import { newLookShown } from "./look-shown";

/** Italian keeps the product name unchanged in the plural. */
export function spaceSettingsLabel(original: string) {
  return newLookShown() && i18n.locale === "it" ? spaceLabel : original;
}

/** The frame opens the existing creation dialog. Leave its original wording in the old look. */
export function newSpaceWords() {
  if (!newLookShown()) return null;
  return {
    title: t`New ${spaceLabel}`,
    create: t`Create ${spaceLabel}`,
    items: t`What can this ${spaceLabel} use?`,
    failed: t`Could not create ${spaceLabel}`,
  };
}
