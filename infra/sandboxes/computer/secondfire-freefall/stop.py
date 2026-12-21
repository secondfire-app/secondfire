"""Stop for one screen lease, shared by the supervisor and the page helper.

The supervisor runs this file as root and leaves a stop marker in the sticky /tmp, which
the bot's user cannot remove. Before each click the helper raises its own press marker
and only then reads the stop marker. Either the helper sees Stop and does not click, or
Stop sees the press marker and reports that a command had already started.
"""
import contextlib
import json
import os
import re
import sys

ROOT = "/tmp"


def _paths(key):
    if not isinstance(key, str) or not re.fullmatch(r"[0-9a-f]{64}", key):
        raise ValueError("Stop unavailable")
    return (os.path.join(ROOT, f"secondfire-freefall-stop-{key}"),
            os.path.join(ROOT, f"secondfire-freefall-press-{key}"))


def _mark(path):
    """Create the marker without following a planted link. Report whether it is new."""
    try:
        os.close(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o644))
        return True
    except FileExistsError:
        return False


def stop(key):
    stopped, pressing = _paths(key)
    _mark(stopped)
    return dict(ok=True, stopped=True, started=os.path.lexists(pressing))


class Guard:
    def __init__(self, key):
        self.stopped, self.press = _paths(key)

    def check(self):
        if os.path.lexists(self.stopped):
            raise ValueError("Stopped")

    @contextlib.contextmanager
    def pressing(self):
        created = _mark(self.press)
        if os.path.lexists(self.stopped):
            if created:
                os.unlink(self.press)
            raise ValueError("Stopped")
        yield
        # Keep the marker after a failure: the click may have reached the page.
        os.unlink(self.press)


if __name__ == "__main__":
    try:
        print(json.dumps(stop(sys.argv[1])))
    except (IndexError, OSError, ValueError):
        print(json.dumps(dict(ok=False)))
        sys.exit(1)
