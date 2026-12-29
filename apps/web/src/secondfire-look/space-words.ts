import { t } from "@lingui/core/macro";
import { spaceLabel } from "@secondfire/secondfire-brand/look";
import { newLookShown } from "./look-shown";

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
