type PickerRead = {
  ok: boolean;
  value: { composerModelPicker: boolean | null } | null;
};

/**
 * A direct chat may start a backup only when the saved preference was read and says no to the
 * model selector. A failed read, a missing person, or an unset preference keeps the selector on.
 */
export function selectorBlocksBackup(read: PickerRead): boolean {
  return !read.ok || read.value == null || read.value.composerModelPicker !== false;
}
