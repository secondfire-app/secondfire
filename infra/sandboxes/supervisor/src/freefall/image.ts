// Ship the page helper and the engine it invokes in the same build context.
export const browserImageFiles = [
  "rakazo-page-browser",
  "page_secrets.py",
  "install-agent-browser.sh",
  "rakazo-browser.desktop",
  "secondfire-freefall/stage.py",
  "secondfire-freefall/bridge.py",
  "secondfire-freefall/input_guard.py",
  "secondfire-freefall/page_host.py",
  "secondfire-freefall/target.js",
] as const;
