import { useLingui } from "@lingui/react/macro";
import type { WindowWatchOutcome, WindowWatchProposal } from "@secondfire/contracts";
import { Stack } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Button, Image, Pressable, ScrollView, Text, View } from "react-native";
import { glassHeaderOptions } from "../../../components/native/glass-title";
import { SettingsGroup, SettingsRow } from "../../../components/settings/settings-group";
import { useSpaceChanges } from "../../../lib/api/roster-signals";
import { errorText } from "../../../lib/api/user-error";
import { tapPoint } from "../../../lib/computers/secondfire-window-point";
import {
  proposeOnWindow,
  stopWindowWatch,
  watchWindow,
} from "../../../lib/computers/secondfire-window-watch";
import { native, useMobileTokens } from "../../../lib/native/native";
import { iosAtLeast } from "../../../lib/native/native-controls";
import { rpcQuery } from "../../../lib/query/query";
import { useScreenQuery } from "../../../lib/query/screen-query";

/** Watches the one window shared on the person's own computer. Input is only ever proposed. */
export default function SecondfireWindowWatch() {
  const { t } = useLingui();
  const tokens = useMobileTokens();
  const { data, refetch } = useScreenQuery(rpcQuery("windowWatch/computers"));
  const [deviceId, setDeviceId] = useState<string>();
  const [frame, setFrame] = useState<string>();
  const [shown, setShown] = useState({ width: 0, height: 0 });
  const [image, setImage] = useState({ width: 16, height: 10 });
  const [status, setStatus] = useState<string>();
  const watching = useRef<AbortController | undefined>(undefined);
  useSpaceChanges("windowWatch", () => refetch(), !deviceId);
  // Leaving the screen only disconnects; the watch ends on Stop here or on the computer.
  useEffect(() => () => watching.current?.abort(), []);

  const outcomes: Record<WindowWatchOutcome, string> = {
    applied: t`Done on your computer.`,
    declined: t`Declined on your computer.`,
    cancelled: t`Proposal cancelled.`,
    superseded: t`Replaced by your newer proposal.`,
    stopped: t`Watching has stopped.`,
  };

  function start(id: string) {
    watching.current?.abort();
    const controller = new AbortController();
    watching.current = controller;
    setDeviceId(id);
    setFrame(undefined);
    setStatus(undefined);
    void watchWindow(id, setFrame, controller.signal)
      .then(() => {
        if (!controller.signal.aborted) setStatus(outcomes.stopped);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setStatus(errorText(error, t`Could not watch this window.`));
      });
  }

  async function stop() {
    const id = deviceId;
    watching.current?.abort();
    setDeviceId(undefined);
    setFrame(undefined);
    setStatus(undefined);
    if (id) await stopWindowWatch(id).catch(() => undefined);
    void refetch();
  }

  async function propose(proposal: WindowWatchProposal) {
    if (!deviceId) return;
    setStatus(t`Waiting for a yes on your computer…`);
    try {
      setStatus(outcomes[await proposeOnWindow(deviceId, proposal)]);
    } catch (error) {
      setStatus(errorText(error, t`Could not send that proposal.`));
    }
  }

  const header = !deviceId
    ? {}
    : iosAtLeast(26)
      ? {
          unstable_headerRightItems: () => [
            { type: "button" as const, label: t`Stop`, onPress: () => void stop() },
          ],
        }
      : { headerRight: () => <Button title={t`Stop`} onPress={() => void stop()} /> };

  return (
    <>
      <Stack.Screen
        options={{
          ...glassHeaderOptions(t`Watch your computer`),
          contentStyle: { backgroundColor: native.groupedPage },
          ...header,
        }}
      />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ padding: 18, gap: 14 }}
      >
        {!deviceId && data && !data.computers.length && (
          <Text style={{ color: tokens.mutedForeground }}>
            {t`No computer is connected. Open the app on your computer first.`}
          </Text>
        )}
        {!deviceId && !!data?.computers.length && (
          <SettingsGroup label={t`Your computers`}>
            {data.computers.map((computer) => (
              <SettingsRow
                key={computer.deviceId}
                title={computer.name}
                accessibilityRole="button"
                onPress={() => start(computer.deviceId)}
              />
            ))}
          </SettingsGroup>
        )}
        {deviceId && !frame && !status && (
          <Text style={{ color: tokens.mutedForeground }}>
            {t`Confirm on your computer to start watching.`}
          </Text>
        )}
        {deviceId && frame && (
          <Pressable
            accessibilityRole="image"
            accessibilityLabel={t`Shared window`}
            accessibilityHint={t`Tap to propose a click there. Your computer asks before doing it.`}
            onLayout={(event) => setShown(event.nativeEvent.layout)}
            onPress={(event) => {
              const point = tapPoint(
                { x: event.nativeEvent.locationX, y: event.nativeEvent.locationY },
                shown,
                image,
              );
              if (point) void propose({ kind: "click", ...point });
            }}
          >
            <Image
              source={{ uri: `data:image/jpeg;base64,${frame}` }}
              onLoad={(event) => {
                const { width, height } = event.nativeEvent.source;
                if (width > 0 && height > 0) setImage({ width, height });
              }}
              style={{ width: "100%", aspectRatio: image.width / image.height, borderRadius: 10 }}
              resizeMode="contain"
            />
          </Pressable>
        )}
        {deviceId && frame && (
          <View style={{ flexDirection: "row", justifyContent: "center", gap: 24 }}>
            <Button
              title={t`Scroll up`}
              onPress={() => void propose({ kind: "scroll", direction: "up", x: 0.5, y: 0.5 })}
            />
            <Button
              title={t`Scroll down`}
              onPress={() => void propose({ kind: "scroll", direction: "down", x: 0.5, y: 0.5 })}
            />
          </View>
        )}
        {status && (
          <Text style={{ color: tokens.mutedForeground }} accessibilityLiveRegion="polite">
            {status}
          </Text>
        )}
      </ScrollView>
    </>
  );
}
