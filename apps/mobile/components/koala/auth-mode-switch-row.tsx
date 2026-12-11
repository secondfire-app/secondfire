import type { ViewProps } from "react-native";
import { View } from "react-native";

export function AuthModeSwitchRow({ hidden, ...props }: ViewProps & { hidden: boolean }) {
  return hidden ? null : <View {...props} />;
}
