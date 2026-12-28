import { useLingui } from "@lingui/react/macro";
import { formatSpeechRate, nextSpeechRate } from "@secondfire/core";
import { Button } from "@secondfire/ui-web";
import { speechRate } from "../../lib/calls/speech-rate-preference";

export function SpeechRateButton() {
  const { t } = useLingui();
  const label = formatSpeechRate(speechRate.use());
  return (
    <Button
      variant="ghost"
      size="sm"
      className="rounded-full tabular-nums text-muted-foreground"
      aria-label={t`Playback speed: ${label}`}
      onClick={() => speechRate.set(nextSpeechRate(speechRate.get()))}
    >
      {label}
    </Button>
  );
}
