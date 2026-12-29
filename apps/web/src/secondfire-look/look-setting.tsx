import { useLingui } from "@lingui/react/macro";
import { toast } from "@secondfire/ui-web";
import { Suspense, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { SettingsSwitchRow } from "../components/settings/SettingsRows";
import { useQueryUserId } from "../lib/query/query";
import { errorText } from "../lib/query/user-error";
import { lastChatPath } from "../lib/spaces/last-chat";
import { isHomeAddress } from "./look-address";
import { hasTwoLooks, setNewLook, useNewLook } from "./look-choice";
import { BarSetting, loadLook } from "./look-parts";
import { newLookShown } from "./look-shown";

/** The profile button opens the account's own name editor. */
export const profileRequested = () => newLookShown() && window.location.hash === "#profile";

/** The switch between the two looks, where there are two. */
export function LookSetting() {
  const userId = useQueryUserId();
  return userId && hasTwoLooks() ? <LookSwitch userId={userId} /> : null;
}

/** Only this window and this account change. */
function LookSwitch({ userId }: { userId: string }) {
  const { t } = useLingui();
  const on = useNewLook(userId);
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const change = async (next: boolean) => {
    if (!next) {
      setNewLook(userId, false);
      // Home exists only in the new look: the chat left last takes its place, settings still open.
      if (isHomeAddress(pathname, new URLSearchParams(search)))
        navigate(`${lastChatPath() ?? "/app"}${search}`, { replace: true });
      return;
    }
    setLoading(true);
    try {
      await loadLook();
      setNewLook(userId, true);
    } catch (error) {
      toast.error(errorText(error, t`Could not load the new look`));
    } finally {
      setLoading(false);
    }
  };
  return (
    <>
      <SettingsSwitchRow
        label={t`New look`}
        description={t`Adds a Home page and a bar with names. You can go back at any time.`}
        checked={on}
        disabled={loading}
        onCheckedChange={(next) => void change(next)}
        data-testid="new-look-switch"
      />
      {on ? (
        <Suspense fallback={null}>
          <BarSetting />
        </Suspense>
      ) : null}
    </>
  );
}
