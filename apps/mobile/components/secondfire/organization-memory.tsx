import { useLingui } from "@lingui/react/macro";
import {
  secondfireMemoryErrorText,
  secondfireMemoryMoveStopped,
  secondfireMemoryReviewKind,
  secondfireMemoryReviewProblem,
} from "@secondfire/i18n/secondfire-memory-errors";
import { useState } from "react";
import { Alert } from "react-native";
import {
  SettingsGroup,
  SettingsInputRow,
  SettingsRow,
  SettingsSwitch,
} from "../settings/settings-group";
import { pilotRequest, usePilotRead, usePilotRefresh } from "./api";
import { usePilotAction } from "./controls";

export { SecondfireMemoryDocuments as SecondfireConnectedMemory } from "./memory";

type Migration = {
  direction: "to_arkbrain" | "to_base";
  phase: "running" | "stopped" | "done";
  reason: string | null;
  total: number;
  done: number;
  review: { kind: string; title: string; space: string | null; code: string }[];
};
type Connection = {
  status: "off" | "active" | "migrating" | "migrating_back";
  baseUrl: string | null;
  migration: Migration | null;
  restore: boolean;
  syncDelayed?: boolean;
  skipped?: number;
};
type Operation = "connect" | "enable" | "return" | "cancel" | "restore" | "rotate" | "disconnect";

export function SecondfireOrganizationMemorySettings({ spaceId }: { spaceId: string }) {
  const { t } = useLingui();
  const path = "organization-memory";
  const connection = usePilotRead<Connection>(spaceId, path);
  usePilotRefresh(spaceId, false);
  const action = usePilotAction(secondfireMemoryErrorText);
  const [connecting, setConnecting] = useState(false);
  const [baseUrl, setBaseUrl] = useState("");
  const [key, setKey] = useState("");
  if (!connection.data) return null;
  const { status, baseUrl: savedUrl, migration, restore, syncDelayed } = connection.data;
  const moving = status === "migrating" || status === "migrating_back";
  const change = (operation: Operation) =>
    action.run(async () => {
      const result = await pilotRequest<Connection>(
        spaceId,
        path,
        "POST",
        operation === "connect"
          ? { action: operation, baseUrl, key }
          : operation === "disconnect"
            ? { action: operation, confirm: "disconnect" }
            : { action: operation },
      );
      setKey("");
      setConnecting(false);
      await connection.refetch();
      const skipped = result?.skipped;
      if (skipped)
        Alert.alert(t`${skipped} items belonged to deleted spaces or bots and were left out.`);
    });
  const bringBack = () =>
    Alert.alert(
      t`Bring notes back to Secondfire and disconnect?`,
      t`Memory changes wait until every note is back in Secondfire.`,
      [
        { text: t`Cancel`, style: "cancel" },
        { text: t`Bring notes back`, onPress: () => void change("return") },
      ],
    );
  const disconnectCold = () =>
    Alert.alert(
      t`Disconnect without copying notes back?`,
      t`Use this only if the Arkbrain server is gone. Secondfire starts with empty memory, and you can restore it from the encrypted archive.`,
      [
        { text: t`Cancel`, style: "cancel" },
        {
          text: t`Continue`,
          style: "destructive",
          onPress: () =>
            Alert.alert(
              t`Disconnect Arkbrain now?`,
              t`Notes written since the move to Arkbrain are not in the archive.`,
              [
                { text: t`Cancel`, style: "cancel" },
                {
                  text: t`Disconnect cold`,
                  style: "destructive",
                  onPress: () => void change("disconnect"),
                },
              ],
            ),
        },
      ],
    );
  return (
    <SettingsGroup>
      <SettingsSwitch
        label={t`Arkbrain`}
        detail={syncDelayed ? t`Arkbrain synchronization is delayed.` : undefined}
        value={status !== "off" || connecting}
        disabled={action.pending || moving}
        onChange={(checked) => {
          if (!checked) bringBack();
          else if (savedUrl) void change("enable");
          else setConnecting(true);
        }}
      />
      {migration?.phase === "running" && (
        <SettingsRow
          title={
            migration.direction === "to_arkbrain"
              ? t`Moving memory to Arkbrain`
              : t`Bringing notes back to Secondfire`
          }
          detail={
            migration.total
              ? t`${migration.done} of ${migration.total} documents. Memory changes wait until it ends.`
              : t`Memory changes wait until it ends.`
          }
        />
      )}
      {migration?.phase === "running" && (
        <SettingsRow
          title={t`Cancel`}
          disabled={action.pending}
          onPress={() => void change("cancel")}
        />
      )}
      {migration?.phase === "stopped" && (
        <>
          <SettingsRow
            title={
              migration.review.length
                ? migration.direction === "to_arkbrain"
                  ? t`Review these documents in Secondfire, then try again. Memory stays in Secondfire.`
                  : t`Review these documents, then try again. Memory stays in Arkbrain.`
                : secondfireMemoryMoveStopped(migration.reason)
            }
          />
          {migration.review.map((item, index) => (
            <SettingsRow
              key={index}
              title={item.title}
              detail={[item.space, secondfireMemoryReviewProblem(item.code)]
                .filter(Boolean)
                .join("\n")}
              value={secondfireMemoryReviewKind(item.kind)}
            />
          ))}
          <SettingsRow
            title={t`Try again`}
            disabled={action.pending}
            onPress={() => void change(migration.direction === "to_arkbrain" ? "enable" : "return")}
          />
        </>
      )}
      {connecting && (
        <>
          <SettingsInputRow
            accessibilityLabel={t`Arkbrain address`}
            placeholder={t`Arkbrain address`}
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
      {status === "active" && (
        <SettingsRow
          title={t`Rotate Arkbrain administrator key`}
          disabled={action.pending}
          onPress={() => void change("rotate")}
        />
      )}
      {restore && (
        <SettingsRow
          title={t`Restore memory`}
          detail={t`Encrypted archive`}
          disabled={action.pending}
          onPress={() => void change("restore")}
        />
      )}
      {(status === "active" || status === "migrating_back") && (
        <SettingsRow
          title={t`Disconnect cold`}
          detail={t`Arkbrain server lost`}
          destructive
          disabled={action.pending}
          onPress={disconnectCold}
        />
      )}
    </SettingsGroup>
  );
}
