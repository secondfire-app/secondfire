import { useLingui } from "@lingui/react/macro";
import { useState } from "react";
import {
  SettingsGroup,
  SettingsInputRow,
  SettingsRow,
  SettingsSwitch,
} from "../settings/settings-group";
import { pilotRequest, usePilotRead } from "./api";
import { PilotStatus, usePilotAction } from "./controls";

export function KoalaOrganizationMemorySettings({ spaceId }: { spaceId: string }) {
  const { t } = useLingui();
  const path = "organization-memory";
  const connection = usePilotRead<{ enabled: boolean; baseUrl: string | null }>(spaceId, path);
  const action = usePilotAction();
  const [connecting, setConnecting] = useState(false);
  const [baseUrl, setBaseUrl] = useState("");
  const [key, setKey] = useState("");
  if (!connection.data) return null;
  const { enabled, baseUrl: savedUrl } = connection.data;
  const change = (operation: "connect" | "enable" | "disable" | "rotate") =>
    action.run(async () => {
      await pilotRequest(
        spaceId,
        path,
        "POST",
        operation === "connect" ? { action: operation, baseUrl, key } : { action: operation },
      );
      setKey("");
      setConnecting(false);
      await connection.refetch();
    });
  return (
    <SettingsGroup>
      <SettingsSwitch
        label={t`Arkbrain`}
        value={enabled || connecting}
        disabled={action.pending}
        onChange={(checked) => {
          if (savedUrl) void change(checked ? "enable" : "disable");
          else setConnecting(checked);
        }}
      />
      {connecting && (
        <>
          <SettingsInputRow
            accessibilityLabel={t`Arkbrain HTTPS address`}
            placeholder={t`Arkbrain HTTPS address`}
            autoCapitalize="none"
            keyboardType="url"
            value={baseUrl}
            onChangeText={setBaseUrl}
          />
          <SettingsInputRow
            accessibilityLabel={t`Arkbrain administrator key`}
            placeholder={t`Arkbrain administrator key`}
            autoCapitalize="none"
            secureTextEntry
            value={key}
            onChangeText={setKey}
          />
          <SettingsRow
            title={t`Connect Arkbrain`}
            disabled={action.pending || !baseUrl || !key}
            onPress={() => void change("connect")}
          />
        </>
      )}
      {enabled && (
        <SettingsRow
          title={t`Rotate Arkbrain administrator key`}
          disabled={action.pending}
          onPress={() => void change("rotate")}
        />
      )}
    </SettingsGroup>
  );
}

export function KoalaConnectedMemory({ space }: { space: string | null }) {
  const { t } = useLingui();
  const visible = usePilotRead<{ enabled: boolean }>(space, "organization-memory/visible");
  if (!visible.data?.enabled)
    return <PilotStatus pending={visible.isPending} error={visible.error} />;
  return (
    <SettingsGroup>
      <SettingsRow title={t`Arkbrain is connected. Memory is read-only.`} />
    </SettingsGroup>
  );
}
