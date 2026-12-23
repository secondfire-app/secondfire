import { useLingui } from "@lingui/react/macro";
import { lazy, Suspense } from "react";
import { View } from "react-native";
import { AppMark } from "../ui/app-mark";
import { LoadingIndicator } from "../ui/loading-indicator";

const SecondfireLoading = lazy(() => import("../ui/secondfire-loading"));

export function SignInMark({ ready }: { ready: boolean }) {
  const { t } = useLingui();
  if ((process.env.EXPO_PUBLIC_SECONDFIRE_PILOT || process.env.EXPO_PUBLIC_KOALA_PILOT) !== "1") {
    return ready ? null : <LoadingIndicator accessibilityLabel={t`Loading…`} />;
  }
  if (!ready) {
    return (
      <Suspense fallback={<AppMark />}>
        <SecondfireLoading label={t`Loading…`} />
      </Suspense>
    );
  }
  return (
    <View style={{ marginBottom: 24 }}>
      <AppMark />
    </View>
  );
}
