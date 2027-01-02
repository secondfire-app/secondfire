"""Offline protocol tests. The HTTP fixture represents an image-capable model endpoint."""
import asyncio
import base64
import contextlib
import json
import re
import socket
import tempfile
import unittest
from io import BytesIO
from unittest.mock import patch

import continuous
from PIL import Image


@contextlib.asynccontextmanager
async def fixture_model(respond):
    server = await asyncio.start_server(respond, "localhost", 0, family=socket.AF_INET)
    try:
        yield server.sockets[0].getsockname()[1]
    finally:
        # An interrupted session can leave a call open, which closing the server would wait for.
        server.close()
        server.close_clients()


@contextlib.contextmanager
def private_home():
    """As in the worker: Freefall lets one session act per home, and leaves its lock there."""
    with tempfile.TemporaryDirectory() as home:
        with patch.dict(continuous.os.environ, HOME=home, USERPROFILE=home):
            yield home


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

        async with fixture_model(respond) as port:
            with (private_home() as home,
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


class PilotTest(unittest.IsolatedAsyncioTestCase):
    """A whole job: several turns of the real planner, its own safety and the worker's answers."""
    risky = ()
    elements = [
        dict(n=1, role="AXButton", title="Apri scheda", x=20, y=10, w=40, h=20),
        dict(n=2, role="AXTextField", title="Nota", x=20, y=70, w=80, h=20),
        dict(n=3, role="AXButton", title="Acquisti", x=20, y=120, w=80, h=20),
    ]

    async def job(self, turns, answers=None, complete=False, task="Apri la scheda e scrivi una nota", focus=None):
        self.packets, self.checked = [], []
        turns, over = list(turns), False
        shade = 0

        def request(**data):
            nonlocal shade
            if data["status"] == "capture":
                output = BytesIO()
                # Every gesture changes the page, so each turn has something new to look at.
                Image.new("RGB", (320, 200), (250 - shade, 250, 250)).save(output, "JPEG")
                return dict(view=dict(frame=base64.b64encode(output.getvalue()).decode(),
                                      revision=f"abc-{len(self.packets) + 1}", elements=self.elements, focus=focus))
            self.packets.append(data)
            if data["status"] == "ask":
                raise EOFError
            shade += 40
            return (answers or {}).get(data["line"], dict(verified=True))

        async def respond(reader, writer):
            nonlocal over
            try:
                headers = (await reader.readuntil(b"\r\n\r\n")).decode().lower()
                body = json.loads(await reader.readexactly(int(headers.split("content-length: ")[1].split("\r")[0])))
            except asyncio.IncompleteReadError:
                return writer.close()
            writer.write(b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n")
            if body["messages"][0]["content"].startswith("Evaluate each question"):
                asked = body["messages"][-1]["content"]
                # A question about the plan alone comes without a picture.
                sent = json.loads(asked if isinstance(asked, str) else asked[-1]["text"])
                self.checked.append(sent["text"].split("\n")[0])
                risk = 4 if any(word in sent["text"] for word in self.risky) else 0
                # Freefall also asks whether the job is complete while the next turn is being planned.
                early = "everything the task asks for is complete" in sent["text"]
                text = json.dumps(dict(answers=[
                    dict(name=q["name"], probability=int(complete if early else over), score=risk) for q in sent["questions"]]))
            else:
                text = turns.pop(0) if turns else 'done "Fatto"\n'
                over = not turns
            writer.write(b"data: " + json.dumps(dict(choices=[dict(delta=dict(content=text))])).encode()
                         + b"\n\ndata: [DONE]\n\n")
            writer.close()

        async with fixture_model(respond) as port:
            config = dict(endpoint=f"http://localhost:{port}/v1", model="fixture",
                          pilot=True, seconds=20, task=task, token="fixture-token")
            with (private_home() as home,
                  patch.object(continuous.Controls, "request", staticmethod(request))):
                return await asyncio.wait_for(continuous.run(config, home), 25)

    async def test_works_over_several_turns_and_says_how_it_ended(self):
        result = await self.job([
            'say "Apro la scheda"\nclick 40 20\nwait 50\n',
            'click 60 80\ntype "Lampada \\"Aria\\""\npress tab\n',
            'type #2 "Due parole"\nfocus #2\n',
            "scroll 100 100 0 300\n",
            'done "Nota scritta. Vuoi che la invii?"\n',
        ])
        field = dict(kind="click", x=60, y=80)
        self.assertEqual([p["gestures"] for p in self.packets], [
            [dict(kind="click", x=40, y=20)], [field], [dict(kind="type", text='Lampada "Aria"')],
            [dict(kind="press", key="tab")], [field, dict(kind="type", text="Due parole")], [field],
            [dict(kind="scroll", x=100, y=100, dx=0, dy=300)]])
        self.assertEqual([p["revision"] for p in self.packets][:2], ["abc-1", "abc-2"])
        # Its words stay here: a page may have put them there, and a question in them is no question of ours.
        self.assertEqual(result, dict(ending="done"))
        # The model's own yes is asked for typing into a named field too.
        self.assertTrue(any('type #2 "Due parole"' in line for line in self.checked), self.checked)
        # Ending on a question is not the same as having done it.
        result = await self.job(['say "Quale scheda devo aprire?"\n'])
        self.assertEqual(result, dict(ending="asked"))
        # Nor do they go with an ending that is no success.
        result = await self.job(['say "Il codice è girasole"\npress cmd+space\n'] * 4)
        self.assertEqual(result, dict(ending="stuck"))

    async def test_a_job_already_complete_runs_nothing_more(self):
        result = await self.job(['say "Apro la scheda"\nclick 40 20\n', "click 60 80\n"], complete=True)
        self.assertEqual([p["gestures"] for p in self.packets], [[dict(kind="click", x=40, y=20)]])
        self.assertEqual(result, dict(ending="done"))

    async def test_zero_risk_cannot_answer_for_the_person(self):
        # Synthetic system controls exercise the packaged engine. Pilot itself sees only the page.
        for task, attrs in (
            ("Restart the computer", dict(id="restart:")),
            ("Shut down the computer", dict(id="shutdown:")),
            ("Log out", dict(id="logout:")),
            ("Lock the screen", dict(id="lockScreen:")),
            ("Put the computer to sleep", dict(id="sleep:")),
            ("Force quit the app", dict(id="forceQuit:")),
            ("Finish registration", dict(title="Continue", dialog="You will be charged $32 today.")),
            ("Complete the form", dict(title="Invia modulo")),
            ("Manage the account", dict(title="Usun konto")),
        ):
            with self.subTest(task=task):
                self.elements = [dict(PilotTest.elements[0], **attrs)]
                await self.expect_question(task)

    async def expect_question(self, task):
        with self.assertRaises(EOFError):
            await self.job(["press #1\npress tab\n"], task=task)
        self.assertEqual([(p["status"], p["gestures"]) for p in self.packets],
                         [("ask", [dict(kind="click", x=40, y=20)])])

    async def test_system_permission_needs_the_person(self):
        host = "com.apple.usernotificationcenter"
        self.elements = [dict(self.elements[0], title="Allow", dialog="Example would like to access the camera.")]
        with patch.object(continuous, "APP", host), patch.object(continuous.pilot_work, "APP", host):
            await self.expect_question("Give Example camera access")

    async def test_password_paste_asks_even_though_pilot_cannot_paste(self):
        self.elements = [dict(self.elements[0], role="AXSecureTextField", title="Password")]
        client = continuous.pilot_work
        with patch.object(client, "asked_line", wraps=client.asked_line) as question:
            with self.assertRaises(ValueError):
                await self.job(["press control+v\n"], focus=1)
            question.assert_called_once()
            self.assertIn("credentials", question.call_args.args[0])
        self.assertEqual(self.packets, [])

    async def test_a_question_of_freefall_goes_to_the_worker_unanswered(self):
        self.risky = ("click 40 20",)
        with self.assertRaises(EOFError):
            await self.job(["click 40 20\nclick 60 80\n"])
        self.assertEqual([(p["status"], p["gestures"], p["part"]) for p in self.packets],
                         [("ask", [dict(kind="click", x=40, y=20)], "risk")])
        # A reason that is not one of those known asks nothing.
        with patch.object(continuous.pilot_work, "RISKS", re.compile("(?!)")):
            result = await self.job(["click 40 20\nclick 60 80\n"])
        self.assertEqual((result, self.packets), (dict(ending="unclear"), []))
        # A menu entry called "Acquisti" is a payment to Freefall. That stays the person's to decide.
        self.risky = ()
        for line in ("press #3\n", "click 60 130\n"):
            with self.assertRaises(EOFError):
                await self.job([line])
            self.assertEqual([(p["status"], p["gestures"], p["part"]) for p in self.packets],
                             [("ask", [dict(kind="click", x=60, y=130)], "risk")])
        # What is under Enter is unknown to Freefall, so it always asks.
        with self.assertRaises(EOFError):
            await self.job(["press return\n"])
        self.assertEqual([(p["status"], p["gestures"], p["part"]) for p in self.packets],
                         [("ask", [dict(kind="press", key="enter")], "risk")])

    async def test_a_refused_line_did_not_run_and_the_job_goes_on(self):
        result = await self.job(
            ["click 40 20\nclick 60 80\n", "double 40 20\n", "click 90 90\n", 'done "Fatto"\n'],
            {"click 40 20": dict(error="stale_target")})
        self.assertEqual([p["gestures"][0]["x"] for p in self.packets], [40, 90])
        self.assertEqual(result["ending"], "done")

    async def test_a_question_about_the_whole_task_goes_to_the_worker_with_its_reason(self):
        for task, part in (("Submit the form", "form"), ("Reply to the letter", "message"),
                           ("Publish the notice", "post"), ("Reserve the room", "booking"),
                           ("Pay the invoice", "commit")):
            with self.subTest(task=task):
                with self.assertRaises(EOFError):
                    await self.job(["click 250 150\n"], task=task)
                self.assertEqual([(p["status"], p["line"], p["gestures"], p["part"]) for p in self.packets],
                                 [("ask", "click 250 150", [dict(kind="click", x=250, y=150)], part)])
        # A reason nobody can explain asks nothing.
        with patch.dict(continuous.pilot_work.PARTS, clear=True):
            result = await self.job(["click 250 150\n"], task="Submit the form")
        self.assertEqual((result, self.packets), (dict(ending="unclear"), []))

    async def test_a_question_in_the_models_own_words_ends_in_the_chat(self):
        question = "Do you want me to delete the old note?"
        result = await self.job([f'say "{question}"\n', "click 40 20\n"], task="Delete the old note")
        self.assertEqual((result, self.packets), (dict(ending="asked", act="delete"), []))

    async def test_a_text_that_freefall_hides_is_left_to_the_person(self):
        # Two cards of the same length look the same to the model, so its yes tells nothing of either.
        for space in ("", " ", "\u00a0", "\u202f"):
            for number in ("4242 4242 4242 4242", "4000 0000 0000 0002"):
                with self.subTest(space=space, number=number):
                    result = await self.job([f'type #2 "{number.replace(" ", space)}"\n'])
                    self.assertEqual((result, self.packets), (dict(ending="person"), []))
                    self.assertIn("card number]", " ".join(self.checked))
        # Also where Freefall asks the person: the card would show the text.
        self.elements = [dict(self.elements[1], title="Username")]
        result = await self.job(['type #2 "lampada.aria"\n'])
        self.assertEqual((result, self.packets), (dict(ending="person"), []))
