# Watch a shared Mac window: device test plan

Plan for the first run with the real screen driver ([OWN-WINDOW-WATCH.md](OWN-WINDOW-WATCH.md)). Run it only when the Mac is free: no other simulator, build or install may run at the same time. Everything uses a local stack, two fake test accounts and windows with fake text. No real data, no paid service.

## 1. What runs on this Mac

- **Local stack.** `pnpm dev` with a fresh local database and two fake accounts, A and B, each with its own Space.
- **Desktop.** The dev desktop app (`pnpm --filter @secondfire/desktop dev`), signed in to the local stack as account A, with screen control on and requests allowed for the account.
- **Second computer.** A second dev desktop instance with its own data folder (`RAKAZO_PERFORMANCE_USER_DATA=<temporary folder>`), signed in as account B, so it pairs as a separate computer. It shares a second test window with different fake text.
- **Test window.** A local HTML page in its own Chrome window. It holds only fake text, a 10 × 10 labelled grid, five 20 × 20 px buttons (centre and near each corner) and a 5000 px tall list for long scrolls. It prints the last click position in page pixels and as a fraction of the page, which button was hit, and the scroll position. Nothing else is open in that window.
- **iPhone.** One iOS simulator with the development build (`pnpm --filter @secondfire/mobile ios`), signed in to the local stack as account A. Shut it down right after the run: the simulator has loaded this Mac heavily before.
- **Android.** The SDK and emulator are installed, but there is no system image and no virtual device. Downloading one is a separate step that needs approval, so Android waits for a physical phone or a later run.

## 2. Checks

1. **Taps land where made.** Share the test window with Point and Ask live. On the phone, open Settings › Computers › Watch a shared window and pick the Mac. Tap the centre and the four corner cells of the grid, then a point on the bars around the frame. Expected: the Mac asks before each click, and the page reports each click within one cell of the tap. The tap on the bars proposes nothing. Then tap the centre of each 20 × 20 px button. Expected: every tap hits its button, and the printed click is at most 5 px from the button centre in window pixels. Record each offset. Repeat after resizing the window to a tall shape.
2. **Scroll.** Scroll up and Scroll down move the page after a yes, and do nothing after a no.
3. **Lock stops everything.** Leave a proposal question open on the Mac and lock the screen. Expected: the frames stop, the question closes, no click happens, and the phone shows that watching has stopped.
4. **Stop closes the Mac question.** Leave a question open, then press Stop on the phone. Expected: the question closes on the Mac and frames end. Repeat with Stop in Point and Ask on the Mac.
5. **Lock and Stop during running input.** Make one input run long: send repeated Scroll down proposals on the long list, say yes on the Mac to each, and lock the screen while the list is still moving. Note the scroll position before the lock and after unlocking. Expected: the list stops at once, with no further movement after the lock and no queued proposal acting after unlocking. Repeat with Stop on the phone and with Stop in Point and Ask during a running scroll, and once during a click right after the yes.
6. **Replaced proposals.** Send two taps quickly. Expected: the first question closes and the phone shows "Replaced by your newer proposal."; only the second can act.
7. **Reconnect.** Leave the screen on the phone and come back, then send the simulator app to the background and bring it back. Expected: frames resume without a new question on the Mac. After a new share on the Mac, the Mac asks again.
8. **Space.** Switch the phone to another Space of account A. Expected: frames and proposals are refused there.
9. **Accounts.** With both computers connected and both sharing, sign the simulator in as A. Expected: the computer list shows only A's computer; calling `windowWatch/frames`, `windowWatch/propose` and `windowWatch/stop` with B's computer id, from the phone or with A's session from a script, is refused and B's Mac shows no question. Sign in as B and repeat the reverse against A's computer. A's watch keeps running untouched during B's attempts.

Record the result of each check, with one screenshot per check from the simulator and the Mac. Store them in a local folder, not in the repository.

## 3. Human clicks

- **Screen Recording and Accessibility for the dev app.** macOS asks for these once per app bundle. Before the run, open both panes with `open "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture"` and `open "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility"`. The person turns on the switch for the dev Electron app in each pane in one visit, then the app restarts once. If both switches are already on, nothing is needed.
- **Unlocking after the lock check.** A command starts the lock, but unlocking needs the password, so the person unlocks after each lock: twice, for checks 3 and 5.
- **Product questions on the Mac.** The share dialog and the watch and proposal questions are part of the test. The agent answers them through the accessibility tree. A person is needed only if that fails.

The permissions belong to the dev app only. Revoke nothing afterwards unless the person asks.
