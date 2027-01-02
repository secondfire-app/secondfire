/** Both files still run in the DOM project, with a fresh window and module graph. */
export const isolatedDomTests = new Set([
  // The overlay installs window keyboard listeners that live until the window closes.
  "apps/desktop/src/point-overlay-renderer/point-overlay.test.ts",
  // A failed query in an unrelated screen changes the cursor used to reconnect notifications.
  "apps/web/src/pages/shell/use-browser-notifications.test.tsx",
]);
