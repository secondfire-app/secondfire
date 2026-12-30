"""One Pilot job in one Freefall session: the engine plans, the worker looks and does each gesture.

This client never answers a question of Freefall's own: it hands it over and the session ends there.
"""
import asyncio
import base64
import json
import re
import time
from io import BytesIO

from bridge import APP, MODE, require, send
from PIL import Image

LOCAL = ("say", "note", "task", "inspect", "move")
QUIET = ("computer.label.updated", "clock.report", "ink.draw", "live.state")
# Freefall names Backspace "delete" and Delete "forwarddelete", as a Mac keyboard does.
KEYS = {
    ("return",): "enter", ("space",): "space", ("tab",): "tab", ("shift", "tab"): "shift+tab",
    ("esc",): "escape", ("escape",): "escape", ("delete",): "backspace", ("forwarddelete",): "delete",
    ("control", "a"): "control+a",
    **{(key,): key for key in ("up", "down", "left", "right", "home", "end", "pageup", "pagedown")},
}
FIELDS = ("AXTextField", "AXTextArea", "AXSecureTextField")
# Why a line did not run, in the codes Freefall explains to its planner before another try.
UNKNOWN_KEY, NO_OPEN, OTHER_GESTURE = "no_target_app", "open_not_found", "off_target_element"


def picture(data, max_edge):
    image = Image.open(BytesIO(base64.b64decode(data, validate=True)), formats=["JPEG"])
    require(0 < image.width <= max_edge and 0 < image.height <= max_edge)
    return image.convert("RGB")


class Table(dict):
    """The controls one picture showed, as Freefall's own reader of lines expects them."""
    table = "page"


def parse(line, view):
    from freefall.commands import Command, parse_line

    command = parse_line(line, width=view["size"][0], height=view["size"][1],
                         elements=Table({entry["n"]: entry for entry in view["elements"]}))
    require(isinstance(command, Command))
    return command


def gestures(command):
    """What a line does on the page, in order, or the reason Pilot has nothing for it."""
    verb, args = command.verb, command.args
    if verb in ("el_press", "el_type", "el_focus"):
        element = args["element"]
        press = dict(kind="click", x=element["x"] + element["w"] // 2, y=element["y"] + element["h"] // 2)
        if verb == "el_type":
            return [press, dict(kind="type", text=args["text"])]
        # Pressing is the only way to give the keyboard, and only a field takes it without more.
        return [press] if verb == "el_press" or element["role"] in FIELDS else OTHER_GESTURE
    one = gesture(verb, args)
    return [one] if isinstance(one, dict) else one


def gesture(verb, args):
    if verb == "click" and args["button"] == "left" and args["count"] == 1:
        return dict(kind="click", x=args["x"], y=args["y"])
    if verb == "scroll":
        return dict(kind="scroll", x=args["x"], y=args["y"],
                    **{key: max(-4000, min(4000, args[key])) for key in ("dx", "dy")})
    if verb == "type":
        return dict(kind="type", text=args["text"])
    if verb == "press":
        key = KEYS.get(tuple(args["keys"]))
        return dict(kind="press", key=key) if key else UNKNOWN_KEY
    return NO_OPEN if verb == "open" else OTHER_GESTURE


def asked_line(summary):
    """The line Freefall asks about, without the reason it adds after it."""
    text = re.match(r"""type\s*(?:#\d+\s*)?(["'])(?:\\.|(?!\1).)*\1""", summary, re.S)
    found = text or re.match(r"(?:click|double|drag|scroll|press|hold|open)\b[^(]*", summary)
    require(found)
    return found[0].strip()


def held_line(summary, pending):
    """The line of a question. One about the whole task names no line, only the click it holds back."""
    from freefall.brain.loop import TASK_COMMIT_ASK

    if summary.startswith(TASK_COMMIT_ASK):
        return "click {x} {y}".format(**pending["target"])
    return asked_line(summary)


# What the click may be part of, in the words of Freefall's own question. The card says it in ours.
PARTS = {"send a message": "message", "send a reply": "message", "forward a message": "message",
         "submit a form": "form", "post it": "post", "make a booking": "booking"}
BLIND = "this click may press Send, Submit or Pay"


def part_of(reason):
    """Why Freefall asks about a click it cannot name. None when it says something else; "" when it is unknown."""
    from freefall.brain.loop import TASK_COMMIT_ASK

    if reason.startswith(TASK_COMMIT_ASK):
        return PARTS.get(reason.removeprefix(TASK_COMMIT_ASK).partition(". ")[0], "")
    return "commit" if BLIND in reason else None


def hides(line, wanted):
    """Whether Freefall showed the model this text only as what kind of secret it is."""
    from freefall.typed_text import scrub_secrets

    return any(one["kind"] == "type" for one in wanted) and scrub_secrets(line) != line


async def publish(ws, frame, controls):
    """The controls of this picture, and the one that has the keyboard."""
    view = controls.revisions[frame.seq]
    await send(ws, "ax.elements", table=Table.table, frame_seq=frame.seq, frame=[frame.width, frame.height],
               elements=view["elements"])
    state = dict(held=[], pointer=dict(x=0, y=0), frontmost_app=APP)
    focus = next((entry for entry in view["elements"] if entry["n"] == view.get("focus")), None)
    if focus:
        state["ax_focus"] = dict(role=focus["role"], title=focus["title"], after_cmd=view["after"])
    await send(ws, "client.state", **state)


async def drive(ws, session, controls):
    from freefall.brain.say_turn import SAID_CONFIRM, act_kinds

    active = pending = outcome = why = None
    said, problem, question = [], None, None
    while True:
        event = json.loads(await ws.recv())
        require(event["session"] == session and not controls.failed)
        kind, data = event["type"], event["data"]
        if kind in QUIET:
            continue
        if kind == "task.updated":
            if active is None:
                require(data["state"] == "active" and data["task_id"])
                active = data["task_id"]
            elif data["task_id"] == active and data["state"] in ("done", "stopped"):
                # A turn that only speaks ends the task as done too: its words are then the last note.
                asked = question is not None and data["notes"][-1:] == [question]
                ending = problem or ("stopped" if data["state"] == "stopped" else "asked" if asked else "done")
                return dict(ending=str(ending)[:40], said=" ".join(said)[-2000:])
            continue
        if kind == "say":
            # Freefall shows some lines only as the run ends, after they came as commands.
            question = data["text"]
            if question[:1000] not in said:
                said.append(question[:1000])
            continue
        if kind == "error":
            problem = data["code"]
            continue
        require(active)
        if kind == "computer.safety.started":
            pending, outcome = data, None
        elif kind == "computer.safety.finished":
            if not pending and question and data["reason"] == SAID_CONFIRM + question:
                # The model asks in its own words before any line: that is a question for the chat, not a gesture.
                require(data["outcome"] == "confirm")
                acts = act_kinds(question)
                return dict(ending="asked", said=" ".join(said)[-2000:], **(dict(act=min(acts)) if len(acts) == 1 else {}))
            require(pending and pending["cmd_id"] == data["cmd_id"])
            if not data.get("withdrawn"):
                require(outcome is None)
                outcome, why = data["outcome"], data["reason"]
        elif kind == "confirm.request":
            require(pending and outcome == "confirm" and data["cmd_id"] == pending["cmd_id"])
            line = held_line(data["summary"], pending)
            view = controls.revisions[pending.get("frame_seq", controls.latest)]
            wanted = gestures(parse(line, view))
            require(isinstance(wanted, list))
            if hides(line, wanted):
                return dict(ending="person", said="")
            part = part_of(why)
            if part == "":
                return dict(ending="unclear", said="")
            if "target" in pending:
                require((pending["target"]["x"], pending["target"]["y"]) == (wanted[0]["x"], wanted[0]["y"]))
            await asyncio.to_thread(controls.request, status="ask", gestures=wanted, line=line,
                                    revision=view["revision"], **(dict(part=part) if part else {}))
            raise ValueError("The worker asks the person, never this session")
        elif kind == "computer.commands":
            require(pending and outcome == "allow")
            item, = data["cmds"]
            require(item["cmd_id"] == pending["cmd_id"] and item["mode"] == MODE and not item.get("confirmed"))
            view = controls.revisions[item["frame_seq"]]
            command = parse(item["line"], view)
            error = None
            if command.verb == "wait":
                await asyncio.sleep(min(command.args["ms"], 3000) / 1000)
            elif command.verb in ("say", "done"):
                # A turn that also acts tells its words only here.
                text = command.args["text"]
                question = text if command.verb == "say" else None
                if said[-1:] != [text[:1000]]:
                    said.append(text[:1000])
            elif command.verb not in LOCAL:
                wanted = gestures(command)
                if isinstance(wanted, str):
                    error = wanted
                elif hides(item["line"], wanted):
                    # The model said yes to a kind of text, not to this one. The person writes it.
                    return dict(ending="person", said="")
                else:
                    reply = await asyncio.to_thread(
                        controls.request, status="gesture", gestures=wanted, line=item["line"],
                        revision=view["revision"])
                    error = reply.get("error")
                    require(error or reply == {"verified": True})
            result = dict(cmd_id=item["cmd_id"], ok=error is None, at=time.monotonic())
            if error:
                result["error"] = error
            await send(ws, "computer.command.results", results=[result])
            controls.last = item["cmd_id"]
            pending = outcome = None
        else:
            raise ValueError("Unexpected event")
