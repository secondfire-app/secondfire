import { speechRatePreference } from "@secondfire/core";
import { createDevicePreference } from "../preferences/device-preference";

export const {
  get: speechRate,
  load: loadSpeechRate,
  set: saveSpeechRate,
  subscribe: subscribeSpeechRate,
} = createDevicePreference(speechRatePreference);
