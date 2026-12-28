import { ChatMarkdown } from "@secondfire/chat-ui/native";
import { guide } from "@secondfire/secondfire-brand/guide";
import { Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { glassHeaderOptions } from "../../../components/native/glass-title";
import { SettingsGroup, SettingsRow } from "../../../components/settings/settings-group";
import { fetchAuthenticatedAccountJson } from "../../../lib/api/api";
import { useMobileTokens } from "../../../lib/native/native";

type News = { key: string; title: string; summary: string; text: string; howTo?: string };

export default function SecondfireInfo() {
  const { page } = useLocalSearchParams<{ page?: string }>();
  const news = page === "news";
  const title = news ? "Novità" : "Guida";
  const tokens = useMobileTokens();
  const [section, select] = useState<string>();
  const [entries, setEntries] = useState<News[]>();
  const [error, setError] = useState(false);
  useFocusEffect(
    useCallback(() => {
      if (!news) return;
      let active = true;
      setError(false);
      void fetchAuthenticatedAccountJson<{ entries: News[] } | null>(
        "/api/secondfire/news",
        { method: "GET" },
        null,
      )
        .then(({ response, body }) => {
          if (!response.ok || !body) throw new Error("Novità non disponibili.");
          if (active) setEntries(body.entries);
        })
        .catch(() => {
          if (active) setError(true);
        });
      return () => {
        active = false;
      };
    }, [news]),
  );
  const rows = news
    ? entries?.map(
        ({ key, title, summary, text, howTo }) =>
          [key, title, [summary, text, howTo].filter(Boolean).join("\n\n")] as const,
      )
    : guide;
  return (
    <>
      <Stack.Screen options={glassHeaderOptions(title)} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ padding: 18, gap: 14 }}
      >
        {news && !rows?.length && (
          <Text style={{ color: tokens.mutedForeground }} accessibilityRole="text">
            {error
              ? "Novità non disponibili."
              : entries
                ? "Nessuna novità pubblicata."
                : "Caricamento…"}
          </Text>
        )}
        {rows?.map(([id, label, body]) => (
          <View key={id}>
            <SettingsGroup>
              <SettingsRow
                title={label}
                accessibilityRole="button"
                onPress={() => select(section === id ? undefined : id)}
              />
            </SettingsGroup>
            {section === id && (
              <View style={{ padding: 12 }}>
                <ChatMarkdown>{body}</ChatMarkdown>
              </View>
            )}
          </View>
        ))}
      </ScrollView>
    </>
  );
}
