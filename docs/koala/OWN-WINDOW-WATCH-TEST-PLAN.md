# Watch a shared Mac window: device test plan

Plan for the first run with the real screen driver ([OWN-WINDOW-WATCH.md](OWN-WINDOW-WATCH.md)). Run it only when the Mac is free: no other simulator, build or install may run at the same time. Everything uses a local stack, a fake test account and a window with fake text. No real data, no paid service.

## 1. What runs on this Mac

- **Local stack.** `pnpm dev` with a fresh local database and one fake test account and Space.
- **Desktop.** The dev desktop app (`pnpm --filter @rakazo/desktop dev`), signed in to the local stack as the test account, with screen control on and requests allowed for the account.
- **Test window.** A local HTML page in its own Chrome window. It holds only fake text and a 10 × 10 labelled grid, and prints the last click position, in page pixels and as a fraction of the page. Nothing else is open in that window.
- **iPhone.** One iOS simulator with the development build (`pnpm --filter @rakazo/mobile ios`), signed in to the local stack as the same account. Shut it down right after the run: the simulator has loaded this Mac heavily before.
- **Android.** The SDK and emulator are installed, but there is no system image and no virtual device. Downloading one is a separate step that needs approval, so Android waits for a physical phone or a later run.

## 2. Checks

1. **Taps land where made.** Share the test window with Point and Ask live. On the phone, open Settings › Computers › Watch a shared window and pick the Mac. Tap the centre and the four corner cells of the grid, then a point on the bars around the frame. Expected: the Mac asks before each click, and the page reports each click within one cell of the tap. The tap on the bars proposes nothing. Repeat after resizing the window to a tall shape.
2. **Scroll.** Scroll up and Scroll down move the page after a yes, and do nothing after a no.
3. **Lock stops everything.** Leave a proposal question open on the Mac and lock the screen. Expected: the frames stop, the question closes, no click happens, and the phone shows that watching has stopped.
4. **Stop closes the Mac question.** Leave a question open, then press Stop on the phone. Expected: the question closes on the Mac and frames end. Repeat with Stop in Point and Ask on the Mac.
5. **Replaced proposals.** Send two taps quickly. Expected: the first question closes and the phone shows "Replaced by your newer proposal."; only the second can act.
6. **Reconnect.** Leave the screen on the phone and come back, then send the simulator app to the background and bring it back. Expected: frames resume without a new question on the Mac. After a new share on the Mac, the Mac asks again.
7. **Space.** Switch the phone to another Space of the test account. Expected: frames and proposals are refused there.

Record the result of each check, with one screenshot per check from the simulator and the Mac. Store them in a local folder, not in the repository.

## 3. Human clicks

- **Screen Recording and Accessibility for the dev app.** macOS asks for these once per app bundle. Before the run, open both panes with `open "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture"` and `open "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility"`. The person turns on the switch for the dev Electron app in each pane in one visit, then the app restarts once. If both switches are already on, nothing is needed.
- **Unlocking after the lock check.** A command starts the lock, but unlocking needs the password, so the person unlocks once.
- **Product questions on the Mac.** The share dialog and the watch and proposal questions are part of the test. The agent answers them through the accessibility tree. A person is needed only if that fails.

The permissions belong to the dev app only. Revoke nothing afterwards unless the person asks.
