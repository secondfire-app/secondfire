"""Private client for the unmodified Freefall capturer, planner and safety gate."""
import asyncio
import base64
import hmac
import ipaddress
import json
import logging
import os
import re
import secrets
import struct
import sys
import tempfile
import threading
import time
from io import BytesIO
from pathlib import Path
from urllib.parse import urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bridge
import pilot_work
from bridge import APP, MODE, require, send
from PIL import Image


class Controls:
    """The worker exposes only the enrolled controls. No desktop or input device."""
    name = "navigation"

    def __init__(self, labels):
        self.lock = threading.Lock()
        self.labels = labels
        self.revisions = {}
        # A Pilot job sees a whole page and may last as long as its permission.
        self.pilot = False
        self.last = None
        self.elements = []
        self.failed = False

    def request(self, **data):
        with self.lock:
            require(not self.failed)
            try:
                bridge.report(**data)
                return bridge.read_message(512 * 1024)
            except Exception:
                self.failed = True
                raise

    def grab(self, display, max_edge):
        try:
            after = self.last
            reply = self.request(status="capture")
            if self.pilot:
                view = reply["view"]
                image = pilot_work.picture(view["frame"], max_edge)
                self.revision = dict(revision=view["revision"], size=image.size, after=after,
                                     elements=view["elements"], focus=view.get("focus"))
                return image
            crops = reply["frames"]
            if self.labels is None:
                crop, revision = crops
                image = Image.open(BytesIO(base64.b64decode(crop, validate=True)), formats=["JPEG"])
                require(0 < image.width <= max_edge and 0 < image.height <= max_edge)
                self.revision = int(revision)
                return image.convert("RGB")
            images, elements = [], []
            height = 0
            for n, (label, crop) in enumerate(zip(self.labels, crops, strict=True), 1):
                image = Image.open(BytesIO(base64.b64decode(crop, validate=True)), formats=["JPEG"])
                require(8 <= image.width <= max_edge and 8 <= image.height <= 256)
                elements.append(dict(n=n, role="AXLink", title=label, x=0, y=height,
                                     w=image.width, h=image.height))
                height += image.height
                images.append(image)
            require(height <= max_edge and (not self.elements or self.elements == elements))
            self.elements = elements
            result = Image.new("RGB", (max(i.width for i in images), height), "white")
            for image, element in zip(images, elements):
                result.paste(image, (0, element["y"]))
            return result
        except Exception:
            self.failed = True
            raise


async def publish(ws, frame, controls):
    await ws.send(struct.pack(">BdI", 1, time.monotonic(), frame.seq) + frame.jpeg)
    await send(ws, "media.frame.meta", seq=frame.seq, width=frame.width, height=frame.height,
               display=1, scale=1)
    if controls.pilot:
        await pilot_work.publish(ws, frame, controls)
    elif controls.labels is not None:
        await send(ws, "ax.elements", table="navigation", frame_seq=frame.seq,
                   frame=[frame.width, frame.height], elements=controls.elements)


def screen_command(data, pending, controls):
    command, = data["cmds"]
    seq = command["frame_seq"]
    line = command["line"]
    expected = dict(cmd_id=pending["cmd_id"], line=line, seq=seq, frame_seq=seq, mode=MODE)
    click = re.fullmatch(r"click ([0-9]{1,4}) ([0-9]{1,4})(?: left)?", line)
    if click:
        x, y = map(int, click.groups())
        expected["target"] = dict(display=1, x=x, y=y)
        require(pending["target"] == expected["target"] and pending["frame_seq"] == seq)
        gesture = dict(kind="click", x=x, y=y)
    else:
        require("target" not in pending and re.fullmatch(r"press (left|right|up|down|home|end|pageup|pagedown|tab|esc)", line))
        gesture = dict(kind="press", key=line.split()[1])
    require(command == expected and seq in controls.revisions)
    return dict(status="gesture", gesture=gesture, revision=controls.revisions[seq])


async def drive(ws, session, controls, capture, order):
    active = pending = None
    allowed = False
    seen = set()
    for n in order if order else range(32):
        if order:
            element = controls.elements[n - 1]
            point = dict(display=1, x=element["w"] // 2, y=element["y"] + element["h"] // 2)
        while True:
            event = json.loads(await ws.recv())
            require(event["session"] == session and not controls.failed)
            kind, data = event["type"], event["data"]
            if kind in ("computer.label.updated", "clock.report"):
                continue
            if kind == "task.updated":
                require(not active and data["state"] == "active" and data["task_id"])
                active = data["task_id"]
                continue
            require(active)
            if kind == "computer.safety.started":
                require(not pending and data["cmd_id"] and data["cmd_id"] not in seen)
                if order:
                    require(data["target"] == point and 1 <= data["frame_seq"] <= capture.ring.seq)
                pending = data
                seen.add(data["cmd_id"])
            elif kind == "computer.safety.finished":
                require(pending and pending["cmd_id"] == data["cmd_id"] and not allowed)
                # A summary alone cannot authorize an unknown command. Close on confirm or deny.
                require(data["outcome"] == "allow" and not data.get("withdrawn"))
                allowed = True
            elif kind == "computer.commands":
                require(allowed and pending)
                if order:
                    seq = pending["frame_seq"]
                    command = dict(cmd_id=pending["cmd_id"], line=f"press #{n}", seq=seq,
                                   frame_seq=seq, mode=MODE, target=point, element=dict(table="navigation", n=n))
                    require(data == {"cmds": [command]})
                    packet = dict(status="press", index=n-1)
                else:
                    packet = screen_command(data, pending, controls)
                reply = await asyncio.to_thread(controls.request, **packet)
                if not order and reply == {"done": True}:
                    return
                require(reply == {"verified": True})
                await send(ws, "computer.command.results", results=[
                    dict(cmd_id=pending["cmd_id"], ok=True, at=time.monotonic())])
                pending, allowed = None, False
                break
            else:
                raise ValueError("Unexpected event")
    # The worker has verified the entire requested route. Discard any further model output.
    require(order)
    await bridge.stop(ws, command["cmd_id"])


async def run(request, home):
    from freefall.capture.capturer import Capturer
    from freefall.clock import SessionClock
    from freefall.config import Config
    from freefall.server import OWNER_APP_ROLE, OWNER_BRAIN_ROLE, owner_proof
    from freefall.types import DisplayGeometry

    bridge.check_version()
    endpoint = urlsplit(request["endpoint"])
    require(endpoint.scheme in ("http", "https") and endpoint.hostname)
    require(endpoint.hostname == "localhost" or ipaddress.ip_address(endpoint.hostname).is_loopback)
    require(not endpoint.username and not endpoint.password and not endpoint.query and not endpoint.fragment)
    provider = "openai-compatible:" + request["model"]
    cfg = Config(provider=provider, decider="structured:" + provider, stt="off", pointer="",
                 data_dir=home, runs_dir=home, app_notes=False, log_sessions=False, confirmations=True)
    cfg.base_urls["openai-compatible"] = request["endpoint"]
    # Only the worker's bridge has a token. It ends the session before this limit, past which
    # Freefall would guess a safety answer.
    require(isinstance(request["token"], str) and request["token"])
    os.environ["PILOT_BRIDGE_TOKEN"] = request["token"]
    cfg.set_key_env("openai-compatible", "PILOT_BRIDGE_TOKEN")
    cfg.risk_timeout_s = 40
    pilot = request.get("pilot") is True
    screen = pilot or request.get("screen") is True
    if pilot:
        # The worker ends the job at its own limits: these only have to come after them.
        cfg.max_turns, cfg.max_seconds, cfg.fps = 60, request["seconds"], 2
        # Freefall would type into a named field without asking the model. Here every line needs its yes.
        cfg.risk_fast_path = False
    controls = Controls(None if screen else request["labels"])
    controls.pilot = pilot
    order = None if screen else request["order"]
    if not screen:
        require(0 < len(order) <= 8 and all(1 <= n <= len(controls.labels) for n in order))
    async with bridge.private_session(cfg) as (ws, token):
        capture = Capturer(controls, DisplayGeometry(1, 0, 0, 1280, 1280, 1), SessionClock(), fps=cfg.fps)
        first = await asyncio.to_thread(capture.capture_once)
        nonce = secrets.token_hex(32)
        await send(ws, "session.create", client=APP, capture="app", platform="linux", target_app=APP,
                   modes=[MODE], mode=MODE, capabilities=[] if screen and not pilot else ["ax.elements"], confirmations=True,
                   app_notes=False, owner_nonce=nonce, owner_proof=owner_proof(token, OWNER_APP_ROLE, nonce),
                   displays=[dict(id=1, width_pt=first.width, height_pt=first.height, scale=1, origin=[0,0])])
        event = json.loads(await ws.recv())
        session, data = event["session"], event["data"]
        require(event["type"] == "session.created" and session and data["session"] == session)
        require((data["provider"], data["decider"], data["stt"]) == (provider, cfg.decider, "off"))
        require(hmac.compare_digest(data["owner_proof"], owner_proof(token, OWNER_BRAIN_ROLE, nonce)))
        if screen:
            controls.revisions[first.seq] = controls.revision
            controls.latest = first.seq
        await publish(ws, first, controls)
        await send(ws, "client.state", held=[], pointer=dict(x=0, y=0), frontmost_app=APP)
        await send(ws, "input.text.append", text=request["task"])
        loop = asyncio.get_running_loop()
        lost = asyncio.Event()
        frames = asyncio.Queue()
        def received(frame):
            if screen:
                controls.revisions[frame.seq] = controls.revision
                controls.latest = frame.seq
            loop.call_soon_threadsafe(frames.put_nowait, frame)
        capture.on_frame = received
        capture.on_capture_lost = lambda: loop.call_soon_threadsafe(lost.set)

        async def feed():
            while True:
                await publish(ws, await frames.get(), controls)

        capture.start()
        driver = asyncio.create_task(pilot_work.drive(ws, session, controls) if pilot
                                     else drive(ws, session, controls, capture, order))
        tasks = [driver, asyncio.create_task(feed()), asyncio.create_task(lost.wait())]
        try:
            done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            require(done == {driver})
            return await driver
        finally:
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
            await asyncio.to_thread(capture.stop)


async def main():
    logging.disable(logging.CRITICAL)
    with tempfile.TemporaryDirectory(prefix="secondfire-") as home:
        os.environ.update(HOME=home, USERPROFILE=home)
        request = bridge.read_message(16384)
        async with asyncio.timeout(request["seconds"] + 5 if request.get("pilot") is True else 90):
            return await run(request, home)


if __name__ == "__main__":
    try:
        bridge.report(status="finished", **(asyncio.run(main()) or {}))
    except Exception:
        bridge.report(status="stopped")
        sys.exit(1)
