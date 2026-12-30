import { useLingui } from "@lingui/react/macro";
import type { BlockChange, BlockRow } from "@secondfire/i18n/blocked-numbers";
import { blockCopy, blockRows, changesFor, visibleBlocks } from "@secondfire/i18n/blocked-numbers";
import { useQuery } from "@tanstack/react-query";
import { Redirect, Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Alert, Button } from "react-native";
import { glassHeaderOptions } from "../../../components/native/glass-title";
import { NativeActionButton } from "../../../components/native/native-action-button";
import {
  SettingsGroup,
  SettingsInputRow,
  SettingsRow,
} from "../../../components/settings/settings-group";
import { SettingsScreen } from "../../../components/settings/settings-screen";
import { ListSearchInput } from "../../../components/ui/list-search-input";
import { queryClient, rpcQuery, useSave } from "../../../lib/query/query";

export default function BlockedNumbers() {
  const { spaceId } = useLocalSearchParams<{ spaceId: string }>();
  return typeof spaceId === "string" && spaceId ? (
    <Page key={spaceId} spaceId={spaceId} />
  ) : (
    <Redirect href="/spaces" />
  );
}
function Page({ spaceId }: { spaceId: string }) {
  const { i18n } = useLingui();
  const c = blockCopy(i18n.locale);
  const read = rpcQuery("spaceSettings/blockedNumbers", undefined, spaceId);
  const { data, error, refetch } = useQuery({ ...read, gcTime: 0 }, queryClient);
  const [query, search] = useState("");
  const [adding, add] = useState(false);
  const [number, setNumber] = useState("");
  const [name, setName] = useState("");
  function clear() {
    add(false);
    setName("");
    setNumber("");
  }
  const change = useSave({
    sensitive: true,
    target: { scope: "space", spaceId },
    stale: [read.queryKey],
    save: (input: BlockChange, send) => send("spaceSettings/changeBlock", input),
    onSaved: (result) => {
      if (result !== "changed") Alert.alert(c.title, c[result]);
      if (result !== "invalid" && result !== "prefix") {
        clear();
        search("");
      }
    },
    onFailed: () => Alert.alert(c.title, c.failed),
  });
  function confirm(input: BlockChange, display: string) {
    const action = c.actionLabel(input);
    Alert.alert(`${action} ${display}?`, c.confirmation(input), [
      { text: c.cancel, style: "cancel" },
      { text: action, style: "destructive", onPress: () => change.run(input) },
    ]);
  }
  function decide(row: BlockRow) {
    const [first, ...others] = changesFor(row);
    if (!others.length) return confirm(first!, row.display);
    Alert.alert(row.display, c.reread, [
      { text: c.cancel, style: "cancel" },
      ...changesFor(row).map((input) => ({
        text: c.actionLabel(input),
        onPress: () => confirm(input, row.display),
      })),
    ]);
  }
  const rows = data ? blockRows(data) : [];
  const { items, searchable } = visibleBlocks(rows, query);
  return (
    <SettingsScreen
      contentContainerStyle={{ padding: 20, gap: 20 }}
      keyboardShouldPersistTaps="handled"
    >
      <Stack.Screen
        options={{
          ...glassHeaderOptions(c.title),
          headerRight: () =>
            data?.manage ? (
              <NativeActionButton
                prominence="quiet"
                variant="text"
                size="compact"
                fill={false}
                label={adding ? c.cancel : c.add}
                onPress={() => (adding ? clear() : add(true))}
              />
            ) : null,
        }}
      />
      {error ? (
        <Button title={c.retry} onPress={() => void refetch()} />
      ) : data === undefined ? (
        <SettingsRow title={c.loading} />
      ) : (
        data && (
          <>
            {data.manage && adding && (
              <SettingsGroup>
                <SettingsInputRow
                  keyboardType="phone-pad"
                  maxLength={48}
                  accessibilityLabel={c.number}
                  placeholder={c.number}
                  value={number}
                  onChangeText={setNumber}
                />
                <SettingsInputRow
                  maxLength={120}
                  accessibilityLabel={c.name}
                  placeholder={c.name}
                  value={name}
                  onChangeText={setName}
                />
                <SettingsRow
                  tinted
                  title={c.block}
                  disabled={!number.trim() || change.pending}
                  onPress={() =>
                    confirm(
                      { action: "add", name: name.trim() || null, number: number.trim() },
                      number.trim(),
                    )
                  }
                />
              </SettingsGroup>
            )}
            {searchable && (
              <ListSearchInput query={query} setQuery={search} placeholder={c.search} />
            )}
            <SettingsGroup footer={c.scope(data.spaceName)}>
              {items.length ? (
                items.map((row) => (
                  <SettingsRow
                    key={row.version}
                    title={row.name || row.display}
                    detail={(row.name ? `${row.display}\n` : "") + c.detail(row)}
                    trailing={
                      data.manage ? (
                        <NativeActionButton
                          prominence="quiet"
                          variant="text"
                          size="compact"
                          fill={false}
                          accessibilityLabel={`${row.origin === "check" ? c.decide : c.remove} ${row.display}`}
                          label={row.origin === "check" ? c.decide : c.remove}
                          disabled={change.pending}
                          onPress={() => decide(row)}
                        />
                      ) : undefined
                    }
                  />
                ))
              ) : (
                <SettingsRow title={rows.length ? c.none : c.empty} />
              )}
            </SettingsGroup>
          </>
        )
      )}
    </SettingsScreen>
  );
}
