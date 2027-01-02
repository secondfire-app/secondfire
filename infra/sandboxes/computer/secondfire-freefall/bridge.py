"""One private Freefall v1 session. The parent owns both policy and the only input backend."""
import asyncio
from contextlib import asynccontextmanager
import base64
import hmac
import json
import logging
import os
import secrets
import socket
import struct
import sys
import tempfile
import time
from io import BytesIO
from pathlib import Path

# The engine of this image, unless the worker names a newer release that passed its trial (release.py).
ENGINE = Path(os.environ.get("SECONDFIRE_FREEFALL_ENGINE") or Path(__file__).resolve().parent)
sys.path.insert(0, str(ENGINE / "vendor"))

from PIL import Image
from websockets.asyncio.client import connect
from websockets.asyncio.server import Server, ServerConnection, ServerProtocol

import freefall


def check_version():
    version = ENGINE / "VERSION"
    if version.exists():
        expected = version.read_text(encoding="ascii").strip()
    else:
        from stage import VERSION as expected
    if freefall.__version__ != expected:
        raise ValueError("Unexpected Freefall release")


APP = "Secondfire"
ROUTINE = "show record"
MODE = "background"
PLATFORM = {"linux": "linux", "win32": "windows", "darwin": "macos"}
MAX_FRAME = 512 * 1024
# The engine names these in the question. Any other wording stops the session.
ALWAYS_ASKS = ("credentials", "signature", "payment")
# Why it asks about a name its word lists cannot clear, right after the button.
UNCLEARED = ("in a language the offline check cannot read", "which empties a bin")


def require(condition):
    if not condition:
        raise ValueError("Invalid Freefall session")


def read_message(limit):
    line = sys.stdin.buffer.readline(limit)
    require(line.endswith(b"\n"))
    return json.loads(line)


def report(**data):
    print(json.dumps(data, separators=(",", ":")), flush=True)


class PrivateServer(Server):
    """The serve handler gets exactly one connected socket. There is no listening port or MCP."""

    def is_serving(self):
        return True


async def send(ws, kind, **data):
    await ws.send(json.dumps(dict(type=kind, data=data)))


async def start(ws, token, frame, label):
    from freefall.server import OWNER_APP_ROLE, OWNER_BRAIN_ROLE, owner_proof

    with Image.open(BytesIO(frame), formats=["JPEG"]) as image:
        width, height = image.size
        require(8 <= width <= 1280 and 8 <= height <= 256)
        image.verify()

    nonce = secrets.token_hex(32)
    await send(
        ws, "session.create", client=APP, capture="app", platform=PLATFORM[sys.platform],
        target_app=APP, modes=[MODE], mode=MODE, capabilities=["ax.elements", "routines"],
        confirmations=True, app_notes=False, owner_nonce=nonce,
        owner_proof=owner_proof(token, OWNER_APP_ROLE, nonce),
        displays=[dict(id=1, width_pt=width, height_pt=height, scale=1, origin=[0, 0])],
    )
    event = json.loads(await ws.recv())
    data = event["data"]
    require(event["type"] == "session.created" and data["routines"] is True)
    require((data["provider"], data["decider"], data["stt"]) == ("fake:demo", "local", "off"))
    require(hmac.compare_digest(data["owner_proof"], owner_proof(token, OWNER_BRAIN_ROLE, nonce)))
    require(event["session"] and event["session"] == data["session"])

    # Only the approved button's crop and accessible name leave the parent. Routines resolve
    # a named target against this frame without ever asking a hosted or scripted planner to act.
    await ws.send(struct.pack(">BdI", 1, time.monotonic(), 1) + frame)
    await send(ws, "media.frame.meta", seq=1, width=width, height=height, display=1, scale=1)
    point = dict(x=width // 2, y=height // 2)
    await send(ws, "client.state", held=[], pointer=point, frontmost_app=APP)
    button = dict(n=1, role="AXButton", title=label, x=0, y=0, w=width, h=height)
    await send(ws, "ax.elements", table="focus", frame_seq=1, frame=[width, height], elements=[button])
    step = dict(action="press", role="AXButton", label=label)
    plan = dict(request=ROUTINE, target=APP, steps=[step])
    await send(ws, "routines.set", routines=[dict(name=ROUTINE, plan=plan)])
    await send(ws, "input.text.append", text=f"run {ROUTINE}", routine_only=True)
    return event["session"], dict(display=1, **point)


async def stop(ws, cmd_id):
    await send(ws, "computer.input.nack", scope="escape", cmd_ids=[cmd_id], released=[])


async def exchange(ws, session, target, label, permission, expected, execute):
    """A proposal stops the first session. A new, revalidated session may post exactly once."""
    cmd_id = task_id = verdict = None
    confirmed = posted = verified = stopping = False
    while True:
        event = json.loads(await ws.recv())
        require(event["session"] == session)
        kind, data = event["type"], event["data"]
        if kind in ("computer.label.updated", "clock.report"):
            continue
        if kind == "task.updated":
            if data["state"] == "active":
                require(task_id is None and data["task_id"])
                task_id = data["task_id"]
                continue
            require(task_id and data["task_id"] == task_id)
            if stopping and data["state"] == "stopped":
                return dict(status="proposal", verdict=verdict)
            require(data["state"] == "done" and verified and posted and not stopping)
            return dict(status="verified")
        if stopping and kind == "computer.safety.finished" and data == {"cmd_id": cmd_id, "withdrawn": True}:
            continue
        require(task_id and not posted and not stopping)
        if kind == "computer.safety.started":
            require(cmd_id is None and data["cmd_id"] and data["frame_seq"] == 1 and data["target"] == target)
            cmd_id = data["cmd_id"]
        elif kind == "computer.safety.finished":
            require(cmd_id and cmd_id == data["cmd_id"] and verdict is None)
            verdict = data["outcome"]
            require(verdict in ("allow", "confirm") and not data.get("withdrawn"))
            require(permission == "preview" or verdict == expected)
        elif kind == "confirm.request":
            require(verdict == "confirm" and not confirmed and cmd_id == data["cmd_id"])
            button = f'button "{label}"'
            require(data["summary"] in [f"press #1 ({button})", *(
                f"press #1 ({button}, {why})" for why in UNCLEARED), *(
                f"press #1 ({button}) (always asks: {kind}: {button})" for kind in ALWAYS_ASKS)])
            # The card uses the pinned release's 60 s ceiling, starting before capture.
            require(data["confirm_id"] and data["countdown_s"] == 60)
            if permission == "preview":
                stopping = True
                await stop(ws, cmd_id)
                continue
            confirmed = permission == "once"
            await send(ws, "confirm.reply", confirm_id=data["confirm_id"], approved=confirmed)
            require(confirmed)
        elif kind == "computer.commands":
            require(verdict == "allow" or (verdict == "confirm" and confirmed))
            command = dict(cmd_id=cmd_id, line="press #1", seq=1, frame_seq=1, mode=MODE,
                           target=target, element=dict(table="focus", n=1))
            if confirmed:
                command["confirmed"] = True
            require(data == {"cmds": [command]})
            if permission == "preview":
                stopping = True
                await stop(ws, cmd_id)
                continue
            require(permission in ("once", "grant"))
            posted = True
            verified = execute() is True
            reply = dict(cmd_id=cmd_id, ok=verified, at=time.monotonic())
            if not verified:
                reply["error"] = "stale_target"
            await send(ws, "computer.command.results", results=[reply])
            require(verified)
        else:
            raise ValueError("Unexpected Freefall event")


async def run(request, home, execute):
    # Config resolves Path.home at import time. The child has no inherited user profile.
    from freefall.config import Config

    label = request["label"]
    check_version()
    require(isinstance(label, str))
    require(0 < len(label) <= 80 and label.isprintable() and label.strip() == label and '"' not in label)
    frame = base64.b64decode(request["jpeg"], validate=True)
    require(0 < len(frame) <= MAX_FRAME)
    cfg = Config(provider="fake:demo", decider="local", data_dir=home, runs_dir=home,
                 stt="off", pointer="", app_notes=False, log_sessions=False, confirmations=True)
    async with private_session(cfg) as (ws, token):
        session, target = await start(ws, token, frame, label)
        return await exchange(ws, session, target, label, request["permission"],
                              request.get("expected"), execute)


@asynccontextmanager
async def private_session(cfg):
    from freefall.server import Hub

    # Only the selected model and the line protocol checked by the worker may run.
    require(not cfg.escalate_model and cfg.planner_tools == "off")

    token = secrets.token_hex(32)
    server = PrivateServer(Hub(cfg, owner_token=token).websocket, open_timeout=2)
    a, b = socket.socketpair()
    with a, b:
        transport, _ = await asyncio.get_running_loop().connect_accepted_socket(
            lambda: ServerConnection(ServerProtocol(origins=[None]), server, close_timeout=1), a)
        try:
            async with connect("ws://localhost/v1/session", sock=b, proxy=None,
                               compression=None, open_timeout=2, close_timeout=1) as ws:
                yield ws, token
        finally:
            transport.close()
            await asyncio.gather(*list(server.handlers.values()))


def ask_executor():
    report(status="execute")
    return read_message(128) == {"verified": True}


async def main():
    logging.disable(logging.CRITICAL)
    with tempfile.TemporaryDirectory(prefix="secondfire-") as home:
        os.environ.update(HOME=home, USERPROFILE=home)
        async with asyncio.timeout(15):
            return await run(read_message(MAX_FRAME * 2), home, ask_executor)


if __name__ == "__main__":
    try:
        report(**asyncio.run(main()))
    except Exception:
        # Never put the image, command, application content or WebSocket data in diagnostics.
        report(status="stopped")
        sys.exit(1)
