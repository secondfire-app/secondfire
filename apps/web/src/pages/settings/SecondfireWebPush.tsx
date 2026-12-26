import { webPushCopy } from "@rakazo/i18n/web-push";
import { Button } from "@rakazo/ui-web";
import { useEffect, useState } from "react";
import { SettingsGroup, SettingsRow } from "../../components/settings/SettingsRows";
import { changePush, inspectPush, needsHome } from "../../lib/platform/secondfire-web-push";

export function SecondfireWebPush({ locale }: { locale: string }) {
  const [state, setState] = useState<Awaited<ReturnType<typeof inspectPush>>>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let mounted = true;
    void inspectPush()
      .then((status) => {
        if (mounted) setState(status);
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
  }, []);
  if (!state?.publicKey) return null;
  const copy = webPushCopy(locale);
  const home = needsHome();
  const denied = !home && Notification.permission === "denied";
  const key = state.publicKey;
  async function run(action: "enable" | "disable" | "test") {
    setBusy(true);
    setFailed(false);
    try {
      const next = await changePush(action, key);
      setState(next);
      setFailed(next?.sent === false);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <SettingsGroup title={copy.heading}>
      <SettingsRow
        label={state.active && !denied ? copy.active : copy.label}
        description={
          home
            ? copy.home
            : denied
              ? copy.denied
              : failed
                ? copy.error
                : state.sent
                  ? copy.sent
                  : undefined
        }
        control={
          home || (denied && !state.active) ? undefined : (
            <Button
              size="sm"
              variant={state.active ? "outline" : "default"}
              disabled={busy}
              onClick={() => void run(state.active ? "disable" : "enable")}
            >
              {state.active ? copy.disable : copy.enable}
            </Button>
          )
        }
      >
        {state.active && !denied ? (
          <Button variant="link" disabled={busy} onClick={() => void run("test")}>
            {copy.send}
          </Button>
        ) : null}
      </SettingsRow>
    </SettingsGroup>
  );
}
