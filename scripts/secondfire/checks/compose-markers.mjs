// YAML serialization drops the feature markers that identify the standalone overlay.
export function standaloneMarkers(yaml) {
  const markers = {
    SECONDFIRE_PILOT_COMPUTERS: "freefall-engine",
    WEB_PUSH_PUBLIC_KEY: "web-push",
    TELEPHONY_ALLOWED_COUNTRIES: "phone-destinations",
    SECONDFIRE_PHONE_CALLBACKS: "phone-callbacks",
    SECONDFIRE_PHONE_AGENT_VOICES: "phone-agent-voices",
  };
  return yaml.replace(/^ {6}([A-Z_]+):/gm, (line, key) =>
    Object.hasOwn(markers, key) ? `      # SECONDFIRE: ${markers[key]}\n${line}` : line,
  );
}
