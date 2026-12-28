import { useHeaderHeight } from "expo-router/react-navigation";
import { useContext, useLayoutEffect, useMemo, useState } from "react";
import { I18nManager, Platform } from "react-native";
import { useAnimatedStyle } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CallKeyboardContext } from "../../lib/calls/call-keyboard-context";
import { useCallSession } from "../../lib/calls/call-session";
import { readableGutters } from "../../lib/layout/adaptive-layout";
import {
  ThreadDockHeightContext,
  useContentBottomInset,
} from "../../lib/layout/content-bottom-inset";
import { useSplitView } from "../../lib/layout/split-view";
import {
  threadColumnPadding,
  threadHeaderClearance,
  threadHeaderFloats,
} from "../../lib/thread/scroll/thread-edges";
import { useThreadKeyboard } from "../../lib/thread/scroll/thread-keyboard";

export function useThreadViewport() {
  // Beside the chat list on a wide window, the chat has only the width the list leaves.
  const { inboxShown, contentWidth: windowWidth } = useSplitView();
  const nativeHeaderHeight = useHeaderHeight();
  const headerHeight = threadHeaderFloats() ? nativeHeaderHeight : 0;
  const call = useCallSession();
  const headerClearance = threadHeaderClearance(
    headerHeight + (call && Platform.OS === "ios" ? 88 : 0),
  );
  const insets = useSafeAreaInsets();
  const paneInsets = {
    left: inboxShown && !I18nManager.isRTL ? 0 : insets.left,
    right: inboxShown && I18nManager.isRTL ? 0 : insets.right,
  };
  // An unfolded or tablet window keeps messages and the composer in a centred reading column.
  const columnInsets = readableGutters(windowWidth, paneInsets);
  const columnWidth = windowWidth - columnInsets.left - columnInsets.right;
  const columnLayout = useMemo(
    () => ({ columnWidth, insets: paneInsets }),
    [columnWidth, paneInsets.left, paneInsets.right],
  );
  const columnPadding = useMemo(
    () => threadColumnPadding(columnInsets, I18nManager.isRTL),
    [columnInsets.left, columnInsets.right],
  );
  return { headerHeight, call, headerClearance, columnWidth, columnLayout, columnPadding };
}

export function useThreadDock(focused: boolean, readOnly: boolean) {
  const rootAvoidsKeyboard = useContext(CallKeyboardContext);
  const contentBottomInset = useContentBottomInset();
  // The composer floats over the list, which scrolls underneath; this keeps the newest message
  // clear of it. A read-only chat has no composer.
  const [dockHeight, setDockHeight] = useState(0);
  // SECONDFIRE: work-continuity
  const [statusHeight, setStatusHeight] = useState(0);
  const statusInset = rootAvoidsKeyboard ? 0 : Math.max(contentBottomInset, 8);
  const controlsHeight = dockHeight + (statusHeight ? statusHeight + statusInset : 0);
  const activeDockHeight = useContext(ThreadDockHeightContext);
  useLayoutEffect(() => {
    if (!focused || !activeDockHeight) return;
    activeDockHeight.value = controlsHeight; // SECONDFIRE: work-continuity
    return () => {
      activeDockHeight.value = 0;
    };
  }, [activeDockHeight, controlsHeight, focused]); // SECONDFIRE: work-continuity
  const keyboard = useThreadKeyboard({ restoreOnFocus: Platform.OS === "android" });
  const keyboardPadding = useAnimatedStyle(() => ({
    paddingBottom: rootAvoidsKeyboard ? 0 : keyboard.height.value,
  }));
  const bottomInset = Math.max(dockHeight, readOnly && !statusHeight ? contentBottomInset : 0); // SECONDFIRE: work-continuity
  return { setDockHeight, setStatusHeight, statusInset, keyboard, keyboardPadding, bottomInset };
}
