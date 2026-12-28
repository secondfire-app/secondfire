import { activeThreadRuns, pilotRunEnds } from "@secondfire/core";
import { pilotHistoryLine, pilotHistoryTitle } from "@secondfire/i18n/secondfire-pilot-history";
import { fontWeight, typeScale } from "@secondfire/ui-tokens";
import type { ReactNode } from "react";
import { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { MobileSnapshot } from "../../lib/api/mobile-types";
import { useSpaceChanges } from "../../lib/api/roster-signals";
import { useMobileTokens } from "../../lib/native/native";
import { rpcQuery } from "../../lib/query/query";
import { useScreenQuery } from "../../lib/query/screen-query";
import { NativeSymbol } from "../native/native-symbol";

type Chat = { botId?: string; groupId?: string; sideThreadId?: string };

const styles = StyleSheet.create({
  card: { marginTop: 8, borderRadius: 18, maxWidth: 576 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  lines: { paddingHorizontal: 16, paddingBottom: 4 },
  line: {
    flexDirection: "row",
    gap: 10,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  time: { ...typeScale.secondary, fontVariant: ["tabular-nums"], minWidth: 42 },
  what: { flex: 1 },
  where: { flexDirection: "row", flexWrap: "wrap", columnGap: 12 },
  result: { ...typeScale.secondary, maxWidth: 110, textAlign: "right" },
});

/** What Pilot did in one piece of work: one line under its last message, open on a tap. */
export function PilotHistory({ chat, runId }: { chat: Chat; runId: string }) {
  const tokens = useMobileTokens();
  const [open, setOpen] = useState(false);
  const { data, refetch } = useScreenQuery(rpcQuery("pilot/history", { ...chat, runId }));
  useSpaceChanges("runs", refetch, true);
  if (!data?.length) return null;
  const quiet = { color: tokens.mutedForeground };
  return (
    <View testID="pilot-history" style={[styles.card, { backgroundColor: tokens.card }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((shown) => !shown)}
        style={styles.header}
      >
        <Text
          style={{ ...typeScale.body, color: tokens.foreground, fontWeight: fontWeight.medium }}
        >
          {pilotHistoryTitle(data.length)}
        </Text>
        <NativeSymbol
          ios={open ? "chevron.up" : "chevron.down"}
          android={open ? "chevron-up" : "chevron-down"}
          size={14}
          color={tokens.mutedForeground}
        />
      </Pressable>
      {open ? (
        <View style={styles.lines}>
          {data.map((entry) => {
            const line = pilotHistoryLine(entry);
            return (
              <View key={entry.id} accessible style={[styles.line, { borderColor: tokens.border }]}>
                <Text style={[styles.time, quiet]}>{line.time}</Text>
                <View style={styles.what}>
                  <Text style={{ ...typeScale.body, color: tokens.foreground }}>{line.action}</Text>
                  <View style={styles.where}>
                    <Text style={{ ...typeScale.secondary, ...quiet }}>{line.site}</Text>
                    {line.answer ? (
                      <Text style={{ ...typeScale.secondary, ...quiet }}>{line.answer}</Text>
                    ) : null}
                  </View>
                </View>
                <Text
                  style={[
                    styles.result,
                    line.uncertain
                      ? { color: tokens.warning, fontWeight: fontWeight.medium }
                      : quiet,
                  ]}
                >
                  {line.result}
                </Text>
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

/** Adds the history of each finished Pilot work to what a chat shows under its messages. */
export function usePilotHistories(
  { botId, groupId, sideThreadId }: Chat,
  snapshot: MobileSnapshot | null,
  under: ReadonlyMap<string, ReactNode[]>,
) {
  return useMemo(() => {
    if (!snapshot) return under;
    const ends = pilotRunEnds(snapshot.messages, activeThreadRuns(snapshot));
    if (!ends.size) return under;
    const rows = new Map(under);
    const chat = { botId, groupId, sideThreadId };
    for (const [runId, messageId] of ends)
      rows.set(messageId, [
        <PilotHistory key={`pilot-${runId}`} chat={chat} runId={runId} />,
        ...(rows.get(messageId) ?? []),
      ]);
    return rows;
  }, [snapshot, under, botId, groupId, sideThreadId]);
}
