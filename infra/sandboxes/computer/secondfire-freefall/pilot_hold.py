"""The process that holds what the bot's browser sends, from the first page of a job to its end.

Each step of a job is a short process of its own. This one stays: it does the gestures, keeps the request that waits
for a yes, and between them stops whatever a page tries. Steps reach it through a socket that only this user can
open. Chromium lets go of all that is on hold as soon as nobody holds it, so nothing here ends before the pages
where something was stopped are closed, and another process stands beside this one: see pilot_guard.
"""
import contextlib
import json
import os
import select
import signal
import socket
import stat
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import page_secrets
import pilot_client
import pilot_gate
import pilot_guard
import pilot_page

HERE = Path(__file__).resolve().parent
# Those that need the browser held, and the word that ends it.
GESTURES = (*pilot_page.GESTURES, "start", "send", "end")
# How long it may take to be there, how much longer than its job it stays, and how often it says that it is alive.
STARTS_S, MORE_S, BEAT_S = 10, 60, 0.5
# How long the screen may go without a look at who touches it.
LOOK_S = 0.2
MOST = 8 * 1024 * 1024


# What a step hears when nothing of it was done.
STOPPED = dict(ok=False, stopped=True, uncertain=False, error="freefall_stopped")
# How a job ended whose holder is not there to say it.
GONE = dict(sure=False, why=["holder"])


class Alone(Exception):
    """Nobody would clean up after this process any more, so nothing is pressed."""


def folder():
    """Where the socket and the last word of a hold are: of this user only, and no link to anywhere else."""
    place = Path("/dev/shm" if os.path.isdir("/dev/shm") else tempfile.gettempdir()) / f"secondfire-hold-{os.getuid()}"
    with contextlib.suppress(FileExistsError):
        place.mkdir(mode=0o700)
    found = place.lstat()
    if not stat.S_ISDIR(found.st_mode) or found.st_uid != os.getuid() or stat.S_IMODE(found.st_mode) != 0o700:
        raise PermissionError("Not a folder of its own")
    return place


def leave_word(place, job, word):
    """How the hold of this job ended, for whoever asks once it is gone."""
    fresh = place / "ended.new"
    with contextlib.suppress(FileNotFoundError):
        fresh.unlink()
    with open(os.open(fresh, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as file:
        json.dump(dict(job=job, word=word), file)
    fresh.rename(place / "ended")


def last_word(place, job):
    with contextlib.suppress(OSError, ValueError):
        found = json.loads((place / "ended").read_text())
        return found["word"] if found["job"] == job else None


class Hold:
    """What is held, and what a step may do with it."""

    def __init__(self, browser, port, client):
        self.browser, self.port, self.client, self.gate = browser, port, client, pilot_gate.Gate(client)
        self.until = 0

    def step(self, args, check_input):
        gate = self.gate
        self.until = max(self.until, args["expiresAt"] / 1000)
        gate.active = True
        try:
            reply = pilot_page.step(self.browser, self.port, args, check_input, gate)
        finally:
            gate.active = False
            if args["op"] == "send":
                gate.drop("moved")
        if gate.hand:
            self.until = max(self.until, gate.hand.expires)
        return {**reply, **gate.told_before()} if reply["ok"] else reply

    def turn(self, seconds):
        self.gate.turn(seconds)

    def end(self):
        """What was closed, what never left, and whether all of that is sure."""
        if not self.gate.opened_once:
            return dict(sure=True)
        try:
            word = self.gate.finish()
        except (RuntimeError, TimeoutError, OSError) as error:
            word = dict(sure=self.gate.doubt("closing" if isinstance(error, RuntimeError) else "silent"))
        word = {**word, **self.gate.between(), **(dict(unsent=self.gate.void) if self.gate.void else {})}
        why = [*self.gate.escapes, *self.gate.doubts]
        # A sure end of a job that lost nothing on its way has none to tell.
        return {**word, **(dict(why=why) if why and (self.gate.escapes or not word["sure"]) else {})}


class Guarded:
    """The guard, which has the same line to the browser as this process, and hears that it is alive."""

    def __init__(self, port, client, place, job):
        line = client._sock.fileno()
        self.process = subprocess.Popen(
            [sys.executable, "-B", str(HERE / "pilot_guard.py"), str(port), str(line), str(os.getpid()), str(place), job],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, pass_fds=[line], start_new_session=True)
        self.last, self.over = 0, False
        if not select.select([self.process.stdout], [], [], STARTS_S)[0] or os.read(self.process.stdout.fileno(), 1) != b"r":
            self.process.kill()
            raise Alone()

    def beat(self):
        if self.over or time.monotonic() < self.last + BEAT_S:
            return
        self.last = time.monotonic()
        try:
            os.write(self.process.stdin.fileno(), b".")
        except OSError:
            self.over = True
            raise Alone() from None

    def dismiss(self):
        """All is closed: there is nothing left to clean up."""
        self.over = True
        with contextlib.suppress(OSError):
            os.write(self.process.stdin.fileno(), b"x")
        with contextlib.suppress(subprocess.TimeoutExpired):
            self.process.wait(timeout=5)


def serve(browser, args):
    """The life of the process: one job, one step at a time."""
    # Stop asks every process to end at once. This one must still be there when the browser is not.
    for name in (signal.SIGTERM, signal.SIGHUP):
        signal.signal(name, signal.SIG_IGN)
    from input_guard import front_window, input_guard
    from page_host import browser_process

    job, port, place = args["job"], browser.cdp_port(), folder()
    asking = None

    def beat():
        beside.beat()
        # Whoever asked for this step does not wait for it any more: that is how a Stop reaches here.
        if asking and select.select([asking], [], [], 0)[0] and not asking.recv(1, socket.MSG_PEEK):
            pilot_client.STOP.set()

    with contextlib.closing(socket.socket(socket.AF_UNIX)) as server, contextlib.closing(
            pilot_client.PilotClient(page_secrets.discover_ws_url(port))) as client:
        with contextlib.suppress(FileNotFoundError):
            (place / "ended").unlink()
        client.connect()
        beside = Guarded(port, client, place, job)
        client.beat = beat
        hold, process = Hold(browser, port, client), browser_process(port)
        server.bind(str(place / "hold.new"))
        server.listen(2)
        # From here a page may be opened and pressed. Should nobody be left to say how that ended, this is what is known.
        leave_word(place, job, GONE)
        (place / "hold.new").rename(place / "hold")
        answers = []
        try:
            with input_guard() as idle:
                def check_input(age_ms):
                    if beside.process.poll() is not None:
                        raise Alone()
                    idle(age_ms)
                    if not front_window(process, alone=pilot_page.lone(asked)):
                        raise pilot_page.OtherWindow()

                hold.until, looked = time.time() + STARTS_S, 0
                while time.time() < hold.until + MORE_S and not (beside.over or pilot_client.STOP.is_set()):
                    if select.select([server, client._sock], [], [], 0.05 if hold.gate.restless else LOOK_S)[0] or hold.gate.restless:
                        hold.turn(0)
                    beside.beat()
                    if time.monotonic() >= looked + LOOK_S:
                        # A person at the screen has the page from here on.
                        idle(0)
                        looked = time.monotonic()
                    if not select.select([server], [], [], 0)[0]:
                        continue
                    asking, _ = server.accept()
                    asked = read(asking)
                    if asked is None:
                        # They were stopped before they could say what they wanted.
                        break
                    if asked["op"] == "known":
                        write(asking, sorted(hold.gate.secrets))
                        asking.close()
                    elif asked["job"] != job:
                        write(asking, STOPPED)
                        asking.close()
                    elif asked["op"] == "end":
                        answers.append(asking)
                        break
                    else:
                        reply = attempt(hold, asked, check_input)
                        write(asking, reply)
                        asking.close()
                    asking = None
                    if not hold.gate.holding:
                        break
        except Exception:  # noqa: BLE001 - whatever it was, what is on hold is put away first.
            pass
        asking = None
        gone_well = hold.end()
        if not gone_well["sure"]:
            # The guard does it the hard way, and leaves its own word.
            beside.process.stdin.close()
            if beside.process.wait() != 0:
                # It was gone already.
                pilot_guard.put_away(port, process)
            leave_word(place, job, dict(sure=False, why=gone_well.get("why", [])))
        else:
            if hold.gate.holding:
                leave_word(place, job, gone_well)
            else:
                (place / "ended").unlink()
            beside.dismiss()
        client.close()
        with contextlib.suppress(FileNotFoundError):
            (place / "hold").unlink()
        # The files of the job may be called like something that only the browser may have.
        word = dict(ok=True, ended=last_word(place, job) or gone_well, known=sorted(hold.gate.secrets))
        for line in answers:
            write(line, word)
            line.close()
        # Whoever came while the pages were being closed has waited for this.
        while select.select([server], [], [], 0)[0]:
            line, _ = server.accept()
            asked = read(line)
            write(line, word if asked and asked.get("job") == job and asked["op"] == "end" else STOPPED)
            line.close()


def attempt(hold, args, check_input):
    try:
        return hold.step(args, check_input)
    except Exception:  # noqa: BLE001
        # Before the first event reached the page nothing happened, and that can be said.
        return dict(ok=False, stopped=True, uncertain=bool(args.get("started")), error="freefall_stopped")


def read(line):
    line.settimeout(5)
    data = b""
    with contextlib.suppress(OSError, ValueError):
        while not data.endswith(b"\n") and len(data) < MOST:
            more = line.recv(65536)
            if not more:
                return None
            data += more
        return json.loads(data)


def write(line, reply):
    with contextlib.suppress(OSError):
        line.sendall(json.dumps(reply).encode() + b"\n")


def reach(place):
    """The hold there is, if there is one."""
    line = socket.socket(socket.AF_UNIX)
    try:
        line.connect(str(place / "hold"))
        return line
    except OSError:
        line.close()


def launch(browser, job, place):
    """Start it on its own: it outlives the step that needed it first."""
    kept = {key: value for key, value in os.environ.items() if key not in ("RAKAZO_BROWSER_WATCH_STDIN", "LD_PRELOAD")}
    started = subprocess.Popen([sys.executable, "-B", browser.__file__, "freefall"], env=dict(kept, RAKAZO_BROWSER_ARGS_STDIN="1"),
                               stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    started.stdin.write(json.dumps(dict(command="freefall_hold", job=job)).encode() + b"\n")
    started.stdin.close()
    end = time.monotonic() + STARTS_S
    while time.monotonic() < end and started.poll() is None:
        line = reach(place)
        if line:
            return line
        time.sleep(0.02)
    raise RuntimeError("Nothing holds the browser")


def known():
    """What the sites of the job gave its browser alone, for a look that is about to tell what it saw. Once there was a
    hold, only that one knows: without its answer nothing is told."""
    place = folder()
    line = reach(place)
    if not line and not (place / "ended").exists():
        return set()
    if not line:
        raise RuntimeError("Nothing holds the browser")
    with contextlib.closing(line):
        write(line, dict(op="known"))
        line.settimeout(5)
        with line.makefile("rb") as heard:
            found = json.loads(heard.readline())
    if not isinstance(found, list):
        raise RuntimeError("Nothing holds the browser")
    return set(found)


def ask(browser, args, stops):
    """One step, by the process that holds the browser. `stops` gets what makes it end early."""
    place, job = folder(), args["job"]
    line = reach(place)
    ends = args["op"] == "end"
    if not line:
        word = last_word(place, job)
        if ends:
            return dict(ok=True, ended=word or dict(sure=True, none=True))
        if word or args["op"] == "send":
            # What this job was at is closed. It never goes on as if nothing had happened.
            return STOPPED
        try:
            line = launch(browser, job, place)
        except (RuntimeError, OSError):
            # Without somebody to hold the browser, and to clean up after them, nothing is pressed.
            return STOPPED
    with contextlib.closing(line):
        stops(lambda: line.shutdown(socket.SHUT_WR))
        write(line, args)
        line.settimeout(None)
        with line.makefile("rb") as heard:
            reply = heard.readline()
    if reply:
        return json.loads(reply)
    if ends:
        return dict(ok=True, ended=last_word(place, job) or GONE)
    return dict(ok=False, stopped=True, uncertain=True, error="freefall_stopped")
