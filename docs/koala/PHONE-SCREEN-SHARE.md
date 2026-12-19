# Share the phone's own screen

Item 459, guide only; nothing is built yet. This is separate from [watching a shared Mac window](OWN-WINDOW-WATCH.md): there the phone only shows images, while here the phone captures itself. Each needs its own permission, and each has its own Stop.

## What the product may do

- Observe the phone screen after the person starts sharing in the system's own prompt, and show guidance next to it.
- Never drive other apps on the phone. Neither iOS nor this product offers that, so no proposal reaches the phone's other apps.
- Stop when the person stops sharing in the system, when the screen locks, or when they press Stop in the app.

## iOS

1. Add a Broadcast Upload Extension (ReplayKit). Its sample handler receives the screen frames and sends them to the server over the same signed-in session.
2. Start only from the system picker. Today that is `RPSystemBroadcastPickerView` with `preferredExtension` set to our extension; the app cannot start a broadcast in code.
3. The person ends the broadcast from the status bar or Control Center. The extension can also end it with `finishBroadcastWithError(_:)`, for example when the app's Stop is pressed.
4. Apple marks [`RPSystemBroadcastPickerView`](https://developer.apple.com/documentation/replaykit/rpsystembroadcastpickerview) deprecated from iOS 12.0 through 27.0 and [`RPBroadcastSampleHandler`](https://developer.apple.com/documentation/replaykit/rpbroadcastsamplehandler) deprecated from iOS 10.0 through 27.0. The picker page points to `SCContentSharingPicker`, so build on that picker; the sample handler page only says it is no longer supported, and [`finishBroadcastWithError(_:)`](https://developer.apple.com/documentation/replaykit/rpbroadcastsamplehandler/finishbroadcastwitherror(_:)) is still documented.
5. The extension has a tight memory limit, so scale and compress frames inside it before sending.

## Android

1. Ask with `MediaProjectionManager.createScreenCaptureIntent()` every time: apps targeting Android 14 or later get a single-use grant per capture session.
2. Run the capture in a foreground service of type `mediaProjection` with the `FOREGROUND_SERVICE_MEDIA_PROJECTION` permission, started after the person accepts.
3. Register `MediaProjection.Callback.onStop` and release the virtual display there. Android 15 adds a status bar chip that stops sharing and stops it when the screen locks.
4. From Android 14 QPR2 the system prompt lets the person share a single app instead of the whole screen. Older releases share the whole screen only.
5. No accessibility service: the product does not control other apps on the phone.

## Tests on a device

- iOS: start from the system picker, see frames arrive, stop from Control Center and from the app, lock the phone.
- Android 14 QPR2 or later: share one app, then the whole screen; stop from the status bar chip and from the app; lock the phone.

Sources: [ReplayKit](https://developer.apple.com/documentation/replaykit), [Live Screen Broadcast with ReplayKit](https://developer.apple.com/videos/play/wwdc2018/601/), [RPSystemBroadcastPickerView](https://developer.apple.com/documentation/replaykit/rpsystembroadcastpickerview), [RPBroadcastSampleHandler](https://developer.apple.com/documentation/replaykit/rpbroadcastsamplehandler), [Media projection](https://developer.android.com/media/grow/media-projection), [App screen sharing](https://developer.android.com/about/versions/14/features/app-screen-sharing), [Android 15 features](https://developer.android.com/about/versions/15/features).
