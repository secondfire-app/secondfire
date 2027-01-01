import { Platform } from "react-native";

/** Phone facts dictation uses when it chooses an on-device engine. */
export type DictationPlatformFacts = {
  OS: string;
  Version: string | number;
};

/**
 * The operating system dictation reads. A test replaces this module so it can
 * cover engine choice without mocking react-native.
 */
export function dictationPlatform(): DictationPlatformFacts {
  return Platform;
}
