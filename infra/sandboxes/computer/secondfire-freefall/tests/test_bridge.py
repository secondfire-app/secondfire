"""Offline boundary tests against the staged official server and hostile v1 transcripts."""
import base64
import importlib.metadata
import json
import socket
import sys
import tempfile
import unittest
from io import BytesIO
from pathlib import Path
from unittest.mock import Mock, patch

# The runner supplies the exact staged runtime directory, even from a source checkout.
import bridge

from PIL import Image, ImageDraw


class Wire:
    def __init__(self, events):
        self.events = iter(events)
        self.sent = []

    async def recv(self):
        kind, data = next(self.events)
        return json.dumps(dict(type=kind, session="test", data=data))

    async def send(self, raw):
        self.sent.append(json.loads(raw))


class NoticeTest(unittest.TestCase):
    def test_notices_cover_the_runtime_that_will_run(self):
        root = Path(bridge.__file__).resolve().parent
        notice = (root / "THIRD-PARTY-NOTICES.txt").read_text(encoding="utf-8")
        mit = (root / "Freefall-LICENSE.txt").read_text(encoding="utf-8")
        self.assertIn("Copyright (c) 2026 Freefall contributors", mit)
        self.assertIn(mit, notice)
        packages = list(importlib.metadata.distributions(path=[str(root / "vendor")]))
        self.assertEqual(len(packages), 10)
        for package in packages:
            self.assertIn(f"{package.name} {package.version}", notice)
            texts = [path for path in package.files if path.name.lower().startswith("license")]
            self.assertTrue(texts, package.name)
            for path in texts:
                self.assertIn(path.read_text(encoding="utf-8"), notice)
        if (root / "python").is_dir():
            self.assertIn("CPython 3.13", notice)
            self.assertIn("openssl-3", notice)
            license_file = next((root / "python").rglob("LICENSE.txt"))
            self.assertIn(license_file.read_text(encoding="utf-8"), notice)
            self.assertFalse(any((root / "python").rglob("_tkinter.*")))
            self.assertFalse(any((root / "python").rglob("_dbm.*")))
        else:
            for name in ("python3-gi", "python3-xlib", "at-spi2-core", "xinput", "libxau6", "libxcb1"):
                self.assertIn(f"/usr/share/doc/{name}/copyright", notice)


class SessionTest(unittest.IsolatedAsyncioTestCase):
    async def test_private_session_rejects_alternate_planners_and_native_batches(self):
        from freefall.config import Config

        for options in (dict(escalate_model="openai-compatible:other"), dict(planner_tools="auto"),
                        dict(planner_tools="on")):
            with self.subTest(options=options), self.assertRaises(ValueError):
                async with bridge.private_session(Config(provider="fake:demo", **options)):
                    self.fail("An unapproved planner configuration opened a session")

    async def test_real_private_session_does_not_listen_or_post_during_preview(self):
        with tempfile.TemporaryDirectory() as home:
            for label, decision in (("Apri scheda D14", "allow"), ("Apri pagamento", "confirm"),
                                    ("Delete record", "confirm"), ("Sign document", "confirm"),
                                    ("Log in", "confirm"), ("Invia modulo", "confirm"),
                                    ("Usuń", "confirm"), ("Usun konto", "confirm"), ("Empty Trash", "confirm")):
                image = Image.new("RGB", (240, 48), "white")
                ImageDraw.Draw(image).text((40, 10), label, fill="black")
                buffer = BytesIO()
                image.save(buffer, "JPEG")
                request = dict(label=label, jpeg=base64.b64encode(buffer.getvalue()), permission="preview")
                post = Mock(return_value=True)
                # Winsock implements its private socket pair with a temporary listener.
                real_listen = socket.socket.listen if sys.platform == "win32" else Mock(side_effect=AssertionError)
                with patch.object(socket.socket, "listen", new=real_listen):
                    result = await bridge.run(request, home, post)
                self.assertEqual(result, dict(status="proposal", verdict=decision))
                post.assert_not_called()
                request.update(permission="once", expected=decision)
                self.assertEqual(await bridge.run(request, home, post), dict(status="verified"))
                post.assert_called_once_with()

    def setUp(self):
        self.target = dict(x=120, y=24, display=1)
        self.command = dict(cmd_id="step", seq=1, frame_seq=1, line="press #1", mode="background",
                            element=dict(n=1, table="focus"), target=self.target)
        self.start = [
            ("task.updated", dict(state="active", task_id=1)),
            ("computer.safety.started", dict(cmd_id="step", frame_seq=1, target=self.target)),
        ]
        self.allowed = ("computer.safety.finished", dict(cmd_id="step", outcome="allow"))
        self.confirm = ("computer.safety.finished", dict(cmd_id="step", outcome="confirm"))
        self.ask = dict(cmd_id="step", summary='press #1 (button "Apri pagamento")',
                        confirm_id="question", countdown_s=60)

    async def rejected(self, events, calls=0, permission="once", decision="allow", ok=True):
        wire = Wire(self.start + events)
        post = Mock(return_value=ok)
        with self.assertRaises(ValueError):
            await bridge.exchange(wire, "test", self.target, "Apri pagamento", permission, decision, post)
        self.assertEqual(post.call_count, calls)
        return wire.sent

    async def test_no_batch_coordinate_replacement_or_other_frame(self):
        for commands in (
            [], [self.command, self.command], [dict(self.command, line="click 120 24")],
            [dict(self.command, frame_seq=2)], [dict(self.command, mode="drive")],
            [dict(self.command, cmd_id="other")], [dict(self.command, element=dict(n=1, table="other"))],
            [dict(self.command, target=dict(x=121, y=24, display=1))],
        ):
            await self.rejected([self.allowed, ("computer.commands", dict(cmds=commands))])

    async def test_no_summary_only_approval_grant_or_downgrade(self):
        for ask in (dict(self.ask, summary="press #1"), dict(self.ask, countdown_s=0),
                    dict(self.ask, countdown_s=10), dict(self.ask, countdown_s=61),
                    dict(self.ask, summary=self.ask["summary"] + " (always asks: other: button \"Apri pagamento\")"),
                    dict(self.ask, summary=self.ask["summary"] + " (always asks: payment: button \"Pay\")"),
                    dict(self.ask, summary='press #1 (button "Apri pagamento", for another reason)'),
                    dict(self.ask, cmd_id="other"), dict(self.ask, summary=self.ask["summary"][:20])):
            self.assertEqual(await self.rejected([self.confirm, ("confirm.request", ask)],
                                                 decision="confirm"), [])
        sent = await self.rejected([self.confirm, ("confirm.request", self.ask)],
                                   permission="grant", decision="confirm")
        self.assertIs(sent[0]["data"]["approved"], False)
        await self.rejected([self.allowed], decision="confirm")
        await self.rejected([self.confirm])
        await self.rejected([("computer.safety.finished", dict(cmd_id="step", outcome="block"))])

    async def test_approval_mark_must_match_the_reply(self):
        ask = ("confirm.request", self.ask)
        marked = dict(self.command, confirmed=True)
        await self.rejected([self.allowed, ("computer.commands", dict(cmds=[marked]))])
        sent = await self.rejected([self.confirm, ask, ("computer.commands", dict(cmds=[self.command]))],
                                   decision="confirm")
        self.assertEqual([event["type"] for event in sent], ["confirm.reply"])
        await self.rejected([self.confirm, ask, ("computer.commands", dict(cmds=[marked]))],
                            decision="confirm", calls=1, ok=False)

    async def test_one_ack_only_for_a_verified_effect(self):
        event = ("computer.commands", dict(cmds=[self.command]))
        replies = await self.rejected([self.allowed, event, event], calls=1)
        self.assertEqual(len(replies), 1)
        self.assertIs(replies[0]["data"]["results"][0]["ok"], True)
        replies = await self.rejected([self.allowed, event], calls=1, ok=False)
        self.assertIs(replies[0]["data"]["results"][0]["ok"], False)


if __name__ == "__main__":
    unittest.main()
