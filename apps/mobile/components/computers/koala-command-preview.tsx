import { useLingui } from "@lingui/react/macro";
import type { PreviewEvent, PreviewSession } from "@rakazo/chat-ui/command-preview";
import { commandPreview, syncCommandPreview } from "@rakazo/chat-ui/command-preview";
import type { ComputerStatus } from "@rakazo/contracts";
import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { errorText } from "../../lib/api/user-error";
import { useMobileTokens } from "../../lib/native/native";
import { NativeActionButton } from "../native/native-action-button";

function isReadOnlyScreenUrl(url: string | null): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url, "https://app.local");
    if (parsed.pathname.startsWith("/novnc/session/control/")) return false;
    if (parsed.pathname.startsWith("/novnc/session/view/")) return true;
    return parsed.searchParams.get("view_only") !== "false";
  } catch {
    return false;
  }
}

function isControlScreenUrl(url: string | null): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url, "https://app.local");
    return (
      parsed.pathname.startsWith("/novnc/session/control/") ||
      parsed.searchParams.get("view_only") === "false"
    );
  } catch {
    return false;
  }
}

// This component has no reference to the WebView, control takeover or raw input transport.
export function MobileCommandPreview({
  active,
  computer,
  botId,
  url,
  hasControl,
  frameKey,
  onConfirm,
}: {
  active: boolean;
  computer: ComputerStatus | null;
  botId: string;
  url: string | null;
  hasControl: boolean;
  frameKey?: string;
  onConfirm?: (signal: AbortSignal) => Promise<void>;
}) {
  const { t } = useLingui();
  const tokens = useMobileTokens();
  const computerId = computer && computer.botId === botId ? (computer.computerId ?? null) : null;
  const inControl =
    hasControl ||
    Boolean(computer && computer.botId === botId && computer.controlHolder !== "none") ||
    isControlScreenUrl(url);
  const visible =
    active &&
    Boolean(computer?.commandPreviewLab) &&
    Boolean(computerId) &&
    !computer?.runsOnUserMachine &&
    computer?.controlHolder === "none" &&
    !computer.busyBotName &&
    !computer.takeoverRequested &&
    isReadOnlyScreenUrl(url);
  const [session, setSession] = useState<PreviewSession>(() => ({
    botId,
    computerId,
    frameKey,
    state: "ready",
  }));
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const current = syncCommandPreview(session, { botId, computerId, frameKey, inControl, visible });
  if (current !== session) {
    setSession(current);
    if (error !== null) setError(null);
  }
  useEffect(() => {
    if (current.state !== "running" && abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  }, [current.state]);
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);
  if (!visible) {
    return null;
  }

  const dispatch = (event: PreviewEvent) => {
    setSession((prev) => {
      const synced = syncCommandPreview(prev, { botId, computerId, frameKey, inControl, visible });
      const nextState = commandPreview(synced.state, event);
      return nextState === synced.state ? synced : { ...synced, state: nextState };
    });
  };
  const stop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setError(null);
    dispatch("stop");
  };
  const confirm = () => {
    if (!onConfirm || current.state !== "proposed") return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setError(null);
    dispatch("confirm");
    void onConfirm(controller.signal).then(
      () => {
        if (abortRef.current === controller) {
          abortRef.current = null;
          dispatch("complete");
        }
      },
      (err: unknown) => {
        if (abortRef.current === controller) {
          abortRef.current = null;
          if (!controller.signal.aborted) {
            setError(errorText(err, t`Could not run command`));
          }
          dispatch("complete");
        }
      },
    );
  };
  const { state } = current;
  return (
    <View
      testID="command-preview-bar"
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        borderBottomWidth: 1,
        borderBottomColor: tokens.border,
        paddingHorizontal: 14,
        paddingVertical: 8,
      }}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        {state === "proposed" || state === "running" ? (
          <>
            <Text style={{ color: tokens.mutedForeground, fontSize: 12 }}>
              {t`Proposed action`}
            </Text>
            <Text style={{ color: tokens.foreground, fontSize: 14, fontWeight: "500" }}>
              {t`Scroll down one screen`}
            </Text>
          </>
        ) : state === "stopped" ? (
          <Text style={{ color: tokens.foreground, fontSize: 14, fontWeight: "500" }}>
            {t`Proposal cancelled`}
          </Text>
        ) : (
          <Text style={{ color: tokens.foreground, fontSize: 14, fontWeight: "500" }}>
            {t`Test command`}
          </Text>
        )}
        {error ? (
          <Text style={{ color: tokens.destructive, fontSize: 12, marginTop: 2 }}>{error}</Text>
        ) : null}
      </View>
      {state === "ready" ? (
        <NativeActionButton
          label={t`Scroll down`}
          prominence="secondary"
          fill={false}
          onPress={() => {
            setError(null);
            dispatch("propose");
          }}
        />
      ) : state === "proposed" || state === "running" ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          {state === "proposed" && onConfirm ? (
            <NativeActionButton
              label={t({ message: "Confirm", context: "computer command preview" })}
              prominence="primary"
              fill={false}
              onPress={confirm}
            />
          ) : null}
          <NativeActionButton
            label={t({ message: "Stop", context: "computer command preview" })}
            prominence="secondary"
            fill={false}
            onPress={stop}
          />
        </View>
      ) : null}
    </View>
  );
}
