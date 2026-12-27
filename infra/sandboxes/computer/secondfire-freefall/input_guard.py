"""Interrupt a managed gesture when someone uses this isolated bot display."""
import os
import re
import time
from contextlib import contextmanager

from Xlib import X, display, error
from Xlib.ext import xinput
from Xlib.protocol import event

# How long the window of a browser that just started may take to be in front.
FRONT_S = 3


@contextmanager
def input_guard():
    # Keep one connection only while preparing or executing, never in the background.
    name = os.environ.get("DISPLAY", "")
    if not re.fullmatch(r":[0-9]+(?:\.[0-9]+)?", name):
        raise ValueError("A local display is required")
    connection = display.Display(name)
    try:
        failed = False

        def abort(*_):
            nonlocal failed
            failed = True

        connection.set_error_handler(abort)
        if connection.xinput_query_version().major_version < 2:
            raise ValueError("XInput2 is required")
        root = connection.screen().root
        mask = xinput.RawKeyPressMask | xinput.RawButtonPressMask | xinput.RawMotionMask
        root.xinput_select_events([(xinput.AllMasterDevices, mask)])

        def check(age_ms):
            # The idle counter covers the interval between the two private sessions.
            # Only inspect the event count. Never read or save a key, button or position.
            info = root.screensaver_query_info()
            if (not isinstance(age_ms, int) or age_ms < 0 or info.idle < age_ms
                    or info.state == 1 or connection.pending_events() or failed):
                raise ValueError("Screen interrupted")

        check(0)
        yield check
    finally:
        connection.close()


def read(connection, window, name):
    found = window.get_full_property(connection.intern_atom(name), X.AnyPropertyType)
    return list(found.value) if found else []


def front_window(browser):
    """Whether the window in front is the one of this process, and no dialog over it."""
    connection = display.Display(os.environ["DISPLAY"])
    try:
        active = read(connection, connection.screen().root, "_NET_ACTIVE_WINDOW")[:1]
        if not any(active):
            return False
        window = connection.create_resource_object("window", active[0])
        return not window.get_wm_transient_for() and read(connection, window, "_NET_WM_PID")[:1] == [browser]
    except error.XError:
        return False
    finally:
        connection.close()


def bring_in_front(browser):
    """On a screen that just came up the window of the browser may be there before the window manager, which then puts
    none in front. Asks for it, only while no window at all is in front and that one is alone, desktop and panels aside.
    False when another came while it asked: its own then covers what somebody or something just opened."""
    until, asked = time.monotonic() + FRONT_S, False
    connection = display.Display(os.environ["DISPLAY"])
    try:
        root = connection.screen().root
        furniture = {connection.intern_atom(f"_NET_WM_WINDOW_TYPE_{kind}") for kind in ("DESKTOP", "DOCK")}

        def alone():
            windows = [connection.create_resource_object("window", one) for one in read(connection, root, "_NET_CLIENT_LIST")]
            shown = [window for window in windows if not furniture & {*read(connection, window, "_NET_WM_WINDOW_TYPE")}]
            return shown[0] if len(shown) == 1 and read(connection, shown[0], "_NET_WM_PID")[:1] == [browser] else None

        while not any(read(connection, root, "_NET_ACTIVE_WINDOW")) and time.monotonic() < until:
            own = alone()
            if own:
                asks = event.ClientMessage(window=own, client_type=connection.intern_atom("_NET_ACTIVE_WINDOW"),
                                           data=(32, [2, X.CurrentTime, 0, 0, 0]))
                root.send_event(asks, event_mask=X.SubstructureRedirectMask | X.SubstructureNotifyMask)
                connection.flush()
                asked = True
            time.sleep(0.05)
        # The window manager takes one thing after the other: what came before the request is in its list by now.
        return not asked or alone() is not None
    except error.XError:
        # A window that went meanwhile. Whether the right one is in front is asked before anything is done.
        return True
    finally:
        connection.close()
