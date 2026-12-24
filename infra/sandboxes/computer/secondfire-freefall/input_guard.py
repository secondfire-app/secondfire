"""Interrupt a managed gesture when someone uses this isolated bot display."""
import os
import re
from contextlib import contextmanager

from Xlib import X, display, error
from Xlib.ext import xinput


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


def front_window(port):
    """Whether the window in front is the managed browser's own, and no dialog over it."""
    connection = display.Display(os.environ["DISPLAY"])
    try:
        def read(window, name):
            found = window.get_full_property(connection.intern_atom(name), X.AnyPropertyType)
            return found.value[0] if found and len(found.value) else 0

        active = read(connection.screen().root, "_NET_ACTIVE_WINDOW")
        if not active:
            return False
        window = connection.create_resource_object("window", active)
        if window.get_wm_transient_for():
            return False
        # The process says which browser it is: another profile, or another program, is not this one.
        with open(f"/proc/{int(read(window, '_NET_WM_PID'))}/cmdline", "rb") as arguments:
            return f"--remote-debugging-port={port}".encode() in arguments.read().split(b"\0")
    except (OSError, error.XError):
        return False
    finally:
        connection.close()
