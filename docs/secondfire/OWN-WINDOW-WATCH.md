# Watch a shared Mac window from the phone

Item 459. The person watches, from their phone, one window they shared on their own Mac. Watching the Mac from the phone is a separate feature from [sharing the phone's own screen](PHONE-SCREEN-SHARE.md). Each has its own permissions and its own Stop.

## What already exists

- Point and Ask live on the Mac shares exactly one window after an explicit dialog. It issues a random grant and ends it on Stop, a new selection or when the panel closes (`apps/desktop/src/main/point-ask/point-controller.ts`).
- With that grant the desktop sends base64 JPEG frames of that window only (`screenWatch` in `packages/adapters/src/computers/host/host-computer-protocol.ts`). The server reads them through the user device gateway. Today only the live voice call uses them (`packages/adapters/src/calls/live-screen.ts`).
- `apps/desktop/src/main/secondfire-window-watch/window-watch.ts` adds the rules for a watcher on another device: frames only while the grant lives, proposals confirmed on the Mac, one proposal acting at a time, and Stop or a locked screen that ends frames, questions and running input. Each watch carries the Space it started in. The account is the one the computer is paired with, because device requests reach only the requesting person's own computers.

## How it works

1. On the Mac, the person shares a window with Point and Ask live (Indica e chiedi).
2. On the phone, Settings › Computers › Watch a shared window lists the person's own connected Mac and Windows computers (`windowWatch/computers`). Choosing one opens the frame stream (`windowWatch/frames`).
3. The API sends `windowWatch` to that computer through the user device gateway, which reaches only the signed-in person's own devices. The request carries the caller's Space; the computer pins the watch to it and refuses frames, proposals and Stop from any other Space.
4. The Mac asks "Let your phone watch {app}?" with a parent window. Only after a yes does it send JPEG frames of that one window, read again whenever the window changes. The API relays only JPEG frames within the live-call limit and stores nothing.
5. A tap on the frame proposes a click at that point; two buttons propose scrolling. Each proposal is a fraction of the window, so the Mac maps it to its own pixels. The Mac asks for every proposal; only a yes acts, one proposal at a time.
6. Stop on the phone (header item) ends the watch on the Mac. Stop in Point and Ask, a new selection, or a locked screen ends frames, questions and running input on the Mac. Leaving the screen only disconnects, so the phone can come back to the same watch.
7. Starting, stopping and every answered proposal publish the content-free `windowWatch` signal on the person's preferences topic; the phone and web re-read the computer list on it.

The computer must have screen control set up and must be allowed to run requests for the account (the same switch as running bots on this computer); otherwise the phone sees an error.

## Still to test on devices

The run is planned in [OWN-WINDOW-WATCH-TEST-PLAN.md](OWN-WINDOW-WATCH-TEST-PLAN.md).

- Mac with the real screen driver: the frame and observation image sizes agree, so a tap lands where it was made; the lock signal fires on `lock-screen`; the question shows over the main window and closes when the phone stops.
- iPhone: frames render, the tap point, header Stop on iOS 26 and on earlier releases, reconnect after the app returns to the foreground.
- Android: the same flow; the Mac list shows only connected computers.
- A second API process: frames and proposals forwarded through the device gateway.

## Platform APIs checked on 18 December 2026

- **macOS.** ScreenCaptureKit offers a system window picker (`SCContentSharingPicker`, `singleWindow` mode, macOS 14 and later). The system draws the picker, so the app needs no Screen Recording permission for the chosen window. Without the picker, a content filter can include a single window, but that needs Screen Recording permission. The current helper uses Screen Recording permission. Moving to the system picker is a later choice.
- **iOS.** Capturing other apps needs a ReplayKit Broadcast Upload Extension. Starting a broadcast always needs the system picker; the app cannot start one in code. The extension can end it in code with [`finishBroadcastWithError(_:)`](https://developer.apple.com/documentation/replaykit/rpbroadcastsamplehandler/finishbroadcastwitherror(_:)), and the person can end it from the status bar. Apple marks [`RPSystemBroadcastPickerView`](https://developer.apple.com/documentation/replaykit/rpsystembroadcastpickerview) deprecated from iOS 12.0 through 27.0 and [`RPBroadcastSampleHandler`](https://developer.apple.com/documentation/replaykit/rpbroadcastsamplehandler) deprecated from iOS 10.0 through 27.0. The picker page points to `SCContentSharingPicker`; the sample handler page only says it is no longer supported. iOS has no public API to control other apps. Guidance on the iPhone screen can only observe it and show instructions.
- **Android.** MediaProjection asks for consent at every session (Android 14 and later) and requires a `mediaProjection` foreground service. Sharing a single app starts with Android 14 QPR2, not with every Android 14 release. Android 15 adds a status bar Stop chip and stops capture when the screen locks. Controlling other apps would need an accessibility service, which the product does not use for this.
- **Watching the Mac from the phone** uses none of these phone capture APIs, because the phone only displays images.

Sources: [singleWindow](https://developer.apple.com/documentation/screencapturekit/sccontentsharingpickermode/singlewindow), [What's new in ScreenCaptureKit](https://developer.apple.com/videos/play/wwdc2023/10136/), [ReplayKit](https://developer.apple.com/documentation/replaykit), [Live Screen Broadcast with ReplayKit](https://developer.apple.com/videos/play/wwdc2018/601/), [RPSystemBroadcastPickerView](https://developer.apple.com/documentation/replaykit/rpsystembroadcastpickerview), [RPBroadcastSampleHandler](https://developer.apple.com/documentation/replaykit/rpbroadcastsamplehandler), [App screen sharing](https://developer.android.com/about/versions/14/features/app-screen-sharing), [Media projection](https://developer.android.com/media/grow/media-projection), [Android 14 behavior changes](https://developer.android.com/about/versions/14/behavior-changes-14), [Android 15 features](https://developer.android.com/about/versions/15/features).
