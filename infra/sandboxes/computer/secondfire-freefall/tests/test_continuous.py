"""Offline protocol tests. The HTTP fixture represents an image-capable model endpoint."""
import asyncio
import base64
import json
import socket
import tempfile
import unittest
from io import BytesIO
from unittest.mock import patch

import continuous
from PIL import Image


class SessionTest(unittest.IsolatedAsyncioTestCase):
    token = "fixture-token"
    check_delay = risk = 0

    async def session(self, lines, verify=True, screen=False, labels=("Alpha", "Beta")):
        self.presses = []
        self.captures = 0
        self.plans = self.decisions = 0
        output = BytesIO()
        Image.new("RGB", (160, 40), "white").save(output, "JPEG")
        image = base64.b64encode(output.getvalue()).decode()

        def request(**data):
            if data["status"] == "capture":
                self.captures += 1
                return dict(frames=[image, "7" if screen else image])
            if screen:
                self.presses.append((data["gesture"], data["revision"]))
                return dict(done=True) if len(self.presses) == 2 else dict(verified=True)
            self.presses.append(data["index"])
            return dict(verified=verify)

        async def respond(reader, writer):
            try:
                headers = (await reader.readuntil(b"\r\n\r\n")).decode().lower()
                size = int(headers.split("content-length: ")[1].split("\r")[0])
                body = json.loads(await reader.readexactly(size))
            except asyncio.IncompleteReadError:
                writer.close()
                return
            self.assertIn(f"authorization: bearer {self.token}\r\n", headers)
            prompt = body["messages"][-1]["content"]
            self.assertTrue(any(part["type"] == "image_url" for part in prompt))
            writer.write(b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n")
            if body["messages"][0]["content"].startswith("Evaluate each question"):
                self.decisions += 1
                await asyncio.sleep(self.check_delay)
                questions = json.loads(prompt[-1]["text"])["questions"]
                chunks = [json.dumps({"answers":[dict(name=q["name"], probability=0, score=self.risk) for q in questions]})]
            else:
                self.plans += 1
                chunks = lines
            for chunk in chunks:
                event = dict(choices=[dict(delta=dict(content=chunk))])
                writer.write(b"data: " + json.dumps(event).encode() + b"\n\n")
                await writer.drain()
            writer.write(b"data: [DONE]\n\n")
            writer.close()

        async with await asyncio.start_server(respond, "localhost", 0, family=socket.AF_INET) as server:
            port = server.sockets[0].getsockname()[1]
            with (tempfile.TemporaryDirectory() as home, patch.dict(continuous.os.environ),
                  patch.object(continuous.Controls, "request", staticmethod(request))):
                config = dict(endpoint=f"http://localhost:{port}/v1", model="fixture",
                              labels=list(labels), order=[1, 2], task="Visit Alpha then Beta")
                config["screen"] = screen
                if self.token:
                    config["token"] = self.token
                await asyncio.wait_for(continuous.run(config, home), 8)

    async def test_screen_commands(self):
        await self.session(["click 40 20\npress down\n"], screen=True)
        self.assertEqual(self.presses, [(dict(kind="click", x=40, y=20), 7), (dict(kind="press", key="down"), 7)])

    async def test_never_calls_a_model_without_the_bridge(self):
        self.token = None
        with self.assertRaises(KeyError):
            await self.session(["press #1\n"])
        self.assertEqual((self.presses, self.plans, self.decisions), ([], 0, 0))

    async def test_a_slow_check_still_decides(self):
        self.check_delay, self.risk = 2.7, 4
        with self.assertRaises(ValueError):
            await self.session(["press #1\n"])
        self.assertEqual(self.presses, [])

    async def test_real_planner_and_structured_safety(self):
        await self.session(["press #", "1\npress #2\n"])
        self.assertEqual(self.presses, [0, 1])
        self.assertEqual(self.plans, 1)
        self.assertGreaterEqual(self.decisions, 2)
        self.assertGreaterEqual(self.captures, 2)

    async def test_wrong_order_and_lost_ack_discard_the_tail(self):
        with self.assertRaises(ValueError):
            await self.session(["press #2\npress #1\n"])
        self.assertEqual(self.presses, [])
        with self.assertRaises(ValueError):
            await self.session(["press #1\npress #2\n"], verify=False)
        self.assertEqual(self.presses, [0])

    async def test_refused_lines_stop_after_three_turns(self):
        with self.assertRaises(ValueError):
            await self.session(["press cmd+space\n"], screen=True)
        self.assertEqual((self.presses, self.plans), ([], 3))

    async def test_a_purchase_section_never_runs_without_a_fresh_yes(self):
        with self.assertRaises(ValueError):
            await self.session(["press #1\npress #2\n"], labels=("Acquisti", "Beta"))
        self.assertEqual(self.presses, [])
