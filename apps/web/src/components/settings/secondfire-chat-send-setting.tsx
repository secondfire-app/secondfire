import { useLingui } from "@lingui/react/macro";
import { SecondfirePreferencesContext } from "@secondfire/secondfire-brand/preferences";
import { ToggleGroup, ToggleGroupItem, toast } from "@secondfire/ui-web";
import { useContext, useId } from "react";
import { SettingsRow } from "./SettingsRows";

/** What a message sent while the bot works does: wait in the queue, or go into the running turn. */
export function SecondfireChatSendSetting() {
  const { t } = useLingui();
  const labelId = useId();
  const preferences = useContext(SecondfirePreferencesContext);
  if (!preferences) return null;
  const value = preferences.data?.chatSend ?? "queue";
  return (
    <SettingsRow
      label={<span id={labelId}>{t`While the bot is working`}</span>}
      description={t`Cmd or Ctrl+Enter does the other one.`}
      control={
        <ToggleGroup
          aria-labelledby={labelId}
          data-testid="koala-chat-send-select"
          value={[value]}
          onValueChange={([next]) => {
            if (next !== "queue" && next !== "steer") return;
            void preferences
              .save({ chatSend: next })
              .catch(() => toast.error(t`Could not save the setting`));
          }}
          spacing={1}
          variant="segmented"
          className="grid min-w-0 grid-cols-2"
        >
          <ToggleGroupItem value="queue">{t`Queue`}</ToggleGroupItem>
          <ToggleGroupItem value="steer">{t`Send now`}</ToggleGroupItem>
        </ToggleGroup>
      }
    />
  );
}
