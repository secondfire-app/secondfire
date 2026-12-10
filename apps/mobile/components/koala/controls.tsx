import { useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { useRef, useState } from "react";
import { ActivityIndicator, Alert, Text, View } from "react-native";
import { useMobileTokens } from "../../lib/native/native";
import { NativeMenuPicker } from "../native/native-menu-picker";
import { SettingsGroup, SettingsInputRow, SettingsRow } from "../settings/settings-group";
import type { Named } from "./api";

export function PilotPicker({
  label,
  items,
  value,
  onChange,
}: {
  label: string;
  items: readonly Named[];
  value: string;
  onChange: (value: string) => void;
}) {
  const { t } = useLingui();
  const choices = items.map(({ id, name }) => ({ key: id, label: name }));
  if (value === "" && !choices.some(({ key }) => key === "")) {
    choices.unshift({ key: "", label: t`Scegli` });
  }
  return (
    <SettingsRow
      title={label}
      trailing={
        <NativeMenuPicker label={label} choices={choices} value={value} onChange={onChange} />
      }
    />
  );
}

export function PilotStatus({
  pending,
  error,
  errorText,
}: {
  pending: boolean;
  error?: Error | null;
  errorText?: (error: unknown) => string | undefined;
}) {
  const tokens = useMobileTokens();
  if (pending) return <ActivityIndicator />;
  return error ? (
    <Text accessibilityRole="alert" style={{ color: tokens.foreground }}>
      {errorText?.(error) ?? error.message}
    </Text>
  ) : null;
}

export function usePilotAction(errorText?: (error: unknown) => string | undefined) {
  const { t } = useLingui();
  const lock = useRef(false);
  const [pending, setPending] = useState(false);
  async function run(action: () => Promise<unknown>) {
    if (lock.current) return;
    lock.current = true;
    setPending(true);
    try {
      await action();
    } catch (error) {
      Alert.alert(
        errorText?.(error) ??
          (error instanceof Error ? error.message : t`Operazione non riuscita.`),
      );
    } finally {
      lock.current = false;
      setPending(false);
    }
  }
  return { run, pending };
}

export function PilotDisclosure({ title, children }: { title: string; children: ReactNode }) {
  const [shown, show] = useState(false);
  return (
    <View style={{ gap: 8 }}>
      <SettingsGroup>
        <SettingsRow
          title={title}
          chevron={shown ? "down" : "right"}
          accessibilityState={{ expanded: shown }}
          onPress={() => show(!shown)}
        />
      </SettingsGroup>
      {shown && children}
    </View>
  );
}

export function PilotTextAction({
  label,
  action,
  field,
  multiline,
  maxLength,
  email,
}: {
  label: string;
  field: string;
  action: (text: string) => Promise<unknown>;
  multiline?: boolean;
  maxLength: number;
  email?: boolean;
}) {
  const [text, setText] = useState("");
  const { run, pending } = usePilotAction();
  return (
    <SettingsGroup>
      <SettingsInputRow
        accessibilityLabel={field}
        placeholder={field}
        value={text}
        multiline={multiline}
        maxLength={maxLength}
        keyboardType={email ? "email-address" : "default"}
        autoCapitalize={email ? "none" : "sentences"}
        onChangeText={setText}
      />
      <SettingsRow
        title={label}
        disabled={pending || !text.trim()}
        onPress={() =>
          void run(async () => {
            await action(text.trim());
            setText("");
          })
        }
      />
    </SettingsGroup>
  );
}
