import { useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { Text } from "react-native";

export function KoalaThreadNotice({
  children,
  showReview,
  color,
}: {
  children: ReactNode;
  showReview: boolean;
  color: string;
}) {
  const { t } = useLingui();
  return (
    <>
      {showReview && (
        <Text accessibilityLiveRegion="polite" style={{ color, marginVertical: 8 }}>
          {t`Johnny può leggere questa chat per la revisione sperimentale.`}
        </Text>
      )}
      {children}
    </>
  );
}
