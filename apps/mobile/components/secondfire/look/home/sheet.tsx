import { useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, Text, View } from "react-native";
import { useSecondfireMotion } from "../../../../lib/bots/secondfire-motion";
import { useSheetPadding } from "../../../../lib/layout/side-insets";
import { Icon } from "./drawing";
import { type, useInk } from "./theme";

export function Sheet({
  title,
  children,
  visible,
  close,
  onDismiss,
}: {
  title: string;
  children: ReactNode;
  visible: boolean;
  close: () => void;
  onDismiss: () => void;
}) {
  const { t } = useLingui();
  const ink = useInk();
  const move = useSecondfireMotion();
  const padding = useSheetPadding();
  return (
    <Modal
      visible={visible}
      presentationStyle="pageSheet"
      animationType={move ? "slide" : "none"}
      allowSwipeDismissal
      onDismiss={onDismiss}
      onRequestClose={close}
    >
      <KeyboardAvoidingView
        behavior="padding"
        style={{ flex: 1, backgroundColor: ink.page, ...padding }}
      >
        <View style={{ padding: 14, flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Text accessibilityRole="header" style={[type("request", ink.text), { flex: 1 }]}>
            {title}
          </Text>
          <Pressable
            onPress={close}
            accessibilityRole="button"
            accessibilityLabel={t`Close`}
            style={{
              width: 44,
              height: 44,
              borderRadius: 22,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: ink.raised,
            }}
          >
            <Icon name="close" color={ink.text} />
          </Pressable>
        </View>
        <ScrollView
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 16 }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
        >
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}
