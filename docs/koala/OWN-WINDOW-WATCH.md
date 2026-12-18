# Watch a shared Mac window from the phone

Item 459. The person watches, from their phone, one window they shared on their own Mac. Watching the Mac from the phone is a separate feature from guidance on the phone's own screen. Each has its own permissions and its own Stop.

## What already exists

- Point and Ask live on the Mac shares exactly one window after an explicit dialog. It issues a random grant and ends it on Stop, a new selection or when the panel closes (`apps/desktop/src/main/point-ask/point-controller.ts`).
- With that grant the desktop sends base64 JPEG frames of that window only (`screenWatch` in `packages/adapters/src/computers/host/host-computer-protocol.ts`). The server reads them through the user device gateway. Today only the live voice call uses them (`packages/adapters/src/calls/live-screen.ts`).
- `apps/desktop/src/main/koala-window-watch/window-watch.ts` adds the rules for a watcher on another device: frames only while the grant lives, proposals confirmed on the Mac, newest proposal only, and Stop that drops everything.

## First supported phone path

1. On the Mac, the person shares a window with Point and Ask live and then chooses to watch it from the phone. A separate confirmation names the window and the phone.
2. The API relays the frames that `screenWatch` already produces, only to the same account's signed-in phone, for as long as the grant lives. Frames stay in memory and are never stored.
3. The phone shows the frames in the existing read-only computer viewer, marked as a preview. Stop is available on both devices.
4. A phone proposal travels to the Mac and waits for the person there to confirm it. The phone never sends raw input.

Still to build: the API relay and its narrow notification topic, the Mac confirmation and wiring in `main.ts`, and the phone viewer screen. Each needs a test on its own surface.

## Platform APIs checked on 18 December 2026

- **macOS.** ScreenCaptureKit offers a system window picker (`SCContentSharingPicker`, `singleWindow` mode, macOS 14 and later). The system draws the picker, so the app needs no Screen Recording permission for the chosen window. Without the picker, a content filter can include a single window, but that needs Screen Recording permission. The current helper uses Screen Recording permission. Moving to the system picker is a later choice.
- **iOS.** Capturing other apps needs a ReplayKit Broadcast Upload Extension. The person starts and stops it from the system picker (`RPSystemBroadcastPickerView`). The app cannot start or stop it in code. iOS has no public API to control other apps. Guidance on the iPhone screen can only observe it and show instructions.
- **Android.** MediaProjection asks for consent at every session (Android 14 and later), requires a `mediaProjection` foreground service and can share a single app. Android 15 adds a status bar Stop chip and stops capture when the screen locks. Controlling other apps would need an accessibility service, which the product does not use for this.
- **Watching the Mac from the phone** uses none of these phone capture APIs, because the phone only displays images.

Sources: [singleWindow](https://developer.apple.com/documentation/screencapturekit/sccontentsharingpickermode/singlewindow), [What's new in ScreenCaptureKit](https://developer.apple.com/videos/play/wwdc2023/10136/), [ReplayKit](https://developer.apple.com/documentation/replaykit), [Live Screen Broadcast with ReplayKit](https://developer.apple.com/videos/play/wwdc2018/601/), [Media projection](https://developer.android.com/media/grow/media-projection), [Android 14 behavior changes](https://developer.android.com/about/versions/14/behavior-changes-14), [Android 15 features](https://developer.android.com/about/versions/15/features).
