import {
  embeddableScreenUrl,
  proxiedScreenCapability,
  SCREEN_FRAME_LOAD_TIMEOUT_MS,
  screenFrameMessage,
  screenIframeSandbox,
} from "../../lib/computers/computer-screen";

// The full computer already loads the shared frame policy. Keep it behind the same import.
export const previewFrame = {
  embeddableScreenUrl,
  proxiedScreenCapability,
  screenFrameMessage,
  screenIframeSandbox,
  loadTimeout: SCREEN_FRAME_LOAD_TIMEOUT_MS,
};
