// Ship the page helper and the engine it invokes in the same build context.
export const browserImageFiles = [
  "secondfire-freefall/install.sh",
  "secondfire-freefall/stage.py",
  "secondfire-freefall/bridge.py",
  "secondfire-freefall/continuous.py",
  "secondfire-freefall/input_guard.py",
  "secondfire-freefall/page_host.py",
  "secondfire-freefall/stop.py",
  "secondfire-freefall/navigation.js",
  "secondfire-freefall/screen.js",
  "secondfire-freefall/login.js",
  "secondfire-freefall/target.js",
] as const;
