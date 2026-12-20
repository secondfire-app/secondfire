"""Offline boundary tests against the staged v0.3.0 server and hostile v1 transcripts."""
import base64
import json
import socket
import sys
import tempfile
import unittest
from io import BytesIO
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


class SessionTest(unittest.IsolatedAsyncioTestCase):
    async def test_real_private_session_does_not_listen_or_post_during_preview(self):
        with tempfile.TemporaryDirectory() as home:
            for label, decision in (("Apri scheda D14", "allow"), ("Apri pagamento", "confirm")):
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
                    dict(self.ask, cmd_id="other"), dict(self.ask, summary=self.ask["summary"][:20])):
            self.assertEqual(await self.rejected([self.confirm, ("confirm.request", ask)],
                                                 decision="confirm"), [])
        sent = await self.rejected([self.confirm, ("confirm.request", self.ask)],
                                   permission="grant", decision="confirm")
        self.assertIs(sent[0]["data"]["approved"], False)
        await self.rejected([self.allowed], decision="confirm")
        await self.rejected([self.confirm])
        await self.rejected([("computer.safety.finished", dict(cmd_id="step", outcome="block"))])

    async def test_one_ack_only_for_a_verified_effect(self):
        event = ("computer.commands", dict(cmds=[self.command]))
        replies = await self.rejected([self.allowed, event, event], calls=1)
        self.assertEqual(len(replies), 1)
        self.assertIs(replies[0]["data"]["results"][0]["ok"], True)
        replies = await self.rejected([self.allowed, event], calls=1, ok=False)
        self.assertIs(replies[0]["data"]["results"][0]["ok"], False)


if __name__ == "__main__":
    unittest.main()
