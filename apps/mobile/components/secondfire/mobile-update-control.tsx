import { useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import {
  checkForManualUpdate,
  restartForManualUpdate,
  showManualUpdateControl,
} from "../../lib/api/secondfire-mobile-update";
import { native, useMobileTokens, useThemedStyles } from "../../lib/native/native";
import { NativeActionButton } from "../native/native-action-button";

type UpdateUiState =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "up-to-date" }
  | { kind: "ready" }
  | { kind: "restarting" }
  | { kind: "error"; reason: "signature" | "network" | "reload" };

export function SecondfireMobileUpdateControl() {
  const { t } = useLingui();
  const tokens = useMobileTokens();
  const styles = useThemedStyles(createStyles);
  const [state, setState] = useState<UpdateUiState>({ kind: "idle" });

  if (!showManualUpdateControl()) return null;

  const busy = state.kind === "checking" || state.kind === "restarting";
  const ready = state.kind === "ready" || state.kind === "restarting";

  const handlePress = async () => {
    if (busy) return;
    if (ready) {
      setState({ kind: "restarting" });
      const reloaded = await restartForManualUpdate();
      if (!reloaded) setState({ kind: "error", reason: "reload" });
      return;
    }
    setState({ kind: "checking" });
    const result = await checkForManualUpdate();
    if (result.status === "ready") setState({ kind: "ready" });
    else if (result.status === "up-to-date") setState({ kind: "up-to-date" });
    else setState({ kind: "error", reason: result.reason });
  };

  let statusText: string | null = null;
  let isError = false;
  if (state.kind === "checking") {
    statusText = t({ message: "Checking…", context: "mobile update" });
  } else if (state.kind === "up-to-date") {
    statusText = t`Up to date`;
  } else if (state.kind === "error") {
    isError = true;
    if (state.reason === "signature") {
      statusText = t`Update rejected: invalid signature.`;
    } else if (state.reason === "reload") {
      statusText = t`Could not restart. Close and reopen the app.`;
    } else {
      statusText = t`Could not check for updates. Try again later.`;
    }
  }

  return (
    <View style={styles.container}>
      <NativeActionButton
        disabled={busy}
        // Keep intrinsic width when switching to primary prominence; default fill=true with
        // alignSelf:"center" collapses the iOS SwiftUI Host horizontally into a tall vertical bar.
        fill={false}
        label={ready ? t`Restart to update` : t`Update`}
        onPress={() => void handlePress()}
        prominence={ready ? "primary" : "secondary"}
        size="compact"
        style={styles.button}
      />
      {statusText ? (
        <Text
          accessibilityLiveRegion="polite"
          accessibilityRole={isError ? "alert" : "text"}
          style={[styles.status, isError && { color: tokens.destructive }]}
        >
          {statusText}
        </Text>
      ) : null}
    </View>
  );
}

function createStyles() {
  return StyleSheet.create({
    container: {
      alignItems: "center",
      gap: 8,
    },
    button: {
      alignSelf: "center",
    },
    status: {
      color: native.secondaryLabel,
      fontSize: 13,
      textAlign: "center",
    },
  });
}
