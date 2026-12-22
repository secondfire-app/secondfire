"""Stop on the bot computer: every click waits for the supervisor's go on the helper's own pipe."""
import contextlib
import io
import json
import queue
import sys
import threading
import time
import types
import unittest
from pathlib import Path
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
# Append, so the staged runtime the runner put first keeps precedence.
sys.path += [str(HERE.parent), str(HERE.parent.parent)]
SITE = "https://desk.example.test"


class Supervisor:
    """The supervisor's end of the pipe: what it reads on stderr and writes on stdin."""

    def __init__(self, answer=None):
        self.stdin = queue.SimpleQueue()
        self.presses = 0
        self.answer = answer
        self.closed = threading.Event()
        # Everything the helper does, in order, with "go" where it asks for the go.
        self.log = []

    def write(self, fd, data):
        if fd == 2 and data == b"\nSECONDFIRE-FREEFALL-PRESS\n":
            self.presses += 1
            self.log.append("go")
            answer = self.answer.pop(0) if isinstance(self.answer, list) else self.answer
            if answer is not None:
                self.stdin.put(answer)
        return len(data)

    def gate(self, page_host):
        return page_host.Gate(read=self.stdin.get, closed=self.closed.set).start()


def host():
    with patch.dict(sys.modules, {"input_guard": types.SimpleNamespace(input_guard=no_input)}):
        import page_host
    return page_host


class GateTest(unittest.TestCase):
    def setUp(self):
        self.host = host()

    def press(self, supervisor):
        clicked = []
        with patch.object(self.host.os, "write", supervisor.write):
            gate = supervisor.gate(self.host)
            with contextlib.suppress(ValueError), gate.pressing():
                clicked.append(True)
        return clicked

    def test_a_click_runs_only_after_the_supervisor_says_go(self):
        supervisor = Supervisor(b"go\n")
        self.assertEqual(self.press(supervisor), [True])
        self.assertEqual(supervisor.presses, 1)

    def test_a_stopped_session_gets_no_click(self):
        self.assertEqual(self.press(Supervisor(b"stop\n")), [])

    def test_a_lost_pipe_ends_the_helper_and_refuses_the_click(self):
        supervisor = Supervisor(b"")
        self.assertEqual(self.press(supervisor), [])
        self.assertTrue(supervisor.closed.wait(1))

    def test_the_pipe_closing_while_a_click_waits_refuses_it(self):
        supervisor = Supervisor()
        gate = supervisor.gate(self.host)
        clicked = []

        def click():
            with contextlib.suppress(ValueError), gate.pressing():
                clicked.append(True)

        with patch.object(self.host.os, "write", supervisor.write):
            waiting = threading.Thread(target=click)
            waiting.start()
            supervisor.stdin.put(b"")
            waiting.join(2)
        self.assertFalse(waiting.is_alive())
        self.assertEqual(clicked, [])

    def test_one_go_opens_one_click(self):
        supervisor = Supervisor([b"go\ngo", b""])
        with patch.object(self.host.os, "write", supervisor.write):
            gate = supervisor.gate(self.host)
            with gate.pressing():
                pass
            with self.assertRaises(ValueError), gate.pressing():
                self.fail("A partial line is not a go")


class PageHostStopTest(unittest.TestCase):
    """A screen click: the page reviews first, and the go comes right before the event."""

    def setUp(self):
        self.host = host()
        self.operations = []
        self.log = []

    def screen_call(self, _client, _session, _world, operation, _spec):
        self.operations.append(operation)
        self.log.append(operation)
        return {"age": 0, "ready": True}.get(operation, {"done": True})

    def front_tab(self, _port):
        self.log.append("front_tab")
        return ("tab", SITE + "/")

    def run_screen(self, supervisor):
        supervisor.log = self.log
        browser = types.SimpleNamespace(front_tab=self.front_tab, cdp_port=lambda: 0)
        client = types.SimpleNamespace(context_id=1, close=lambda: None)
        frame = {"url": SITE + "/", "securityOrigin": SITE}
        request = {
            "site": SITE, "permission": "once", "screen": {"gesture": {"kind": "click", "x": 1, "y": 1}},
            "proposal": {"verdict": "confirm", "record": "canvas"},
        }
        output = io.StringIO()
        with patch.dict(sys.modules, {"input_guard": types.SimpleNamespace(input_guard=no_input)}), \
                patch.object(self.host.page_secrets, "connect", return_value=client), \
                patch.object(self.host.page_secrets, "attach", return_value="session"), \
                patch.object(self.host.page_secrets, "main_frame", return_value=frame), \
                patch.object(self.host, "screen_call", side_effect=self.screen_call), \
                patch.object(self.host.os, "write", supervisor.write), \
                contextlib.redirect_stdout(output):
            self.host.run(browser, json.dumps(request), supervisor.gate(self.host))
        return json.loads(output.getvalue())

    def test_stop_before_the_go_leaves_the_page_untouched(self):
        result = self.run_screen(Supervisor(b"stop\n"))
        self.assertEqual(self.operations, ["age", "ready"])
        self.assertEqual(result["error"], "freefall_stopped")

    def test_the_go_dispatches_the_reviewed_gesture(self):
        result = self.run_screen(Supervisor(b"go\n"))
        self.assertEqual(self.operations, ["age", "ready", "execute"])
        self.assertTrue(result["verified"])

    def test_nothing_but_the_gesture_follows_the_go(self):
        self.run_screen(Supervisor(b"go\n"))
        self.assertEqual(self.log[self.log.index("go") + 1], "execute")


class LoginStopTest(unittest.TestCase):
    """A login: the click only submits placeholders the browser holds; the go comes right
    before the real values leave."""

    def setUp(self):
        self.host = host()

    def submit(self, supervisor):
        log = supervisor.log
        client = object.__new__(self.host.LoginClient)
        client.paused = []
        client.call = lambda method, params=None, session_id=None: log.append(method) or {}
        body = "username=U&password=P"
        events = iter([
            {"requestId": "post", "frameId": "frame", "resourceType": "Document",
             "request": {"method": "POST", "url": SITE + "/session", "postData": body}},
            {"requestId": "post", "responseStatusCode": 200},
        ])
        client.next_request = lambda _session, _timeout: next(events)

        def click():
            log.append("click")
            return {"body": body, "markers": {"username": "U", "password": "P"}}

        check_input = self.host.Input(lambda _age: None, supervisor.gate(self.host))
        with patch.object(self.host.os, "write", supervisor.write):
            return client.submit("session", "frame", SITE + "/session", {"username": "a", "password": "b"},
                                 time.time() * 1000 + 60_000, check_input, click)

    def test_the_click_and_the_values_each_wait_for_their_go(self):
        supervisor = Supervisor(b"go\n")
        self.assertTrue(self.submit(supervisor))
        log = supervisor.log
        self.assertEqual(log.count("go"), 2)
        self.assertEqual(log[log.index("go") + 1], "click")
        last = len(log) - 1 - log[::-1].index("go")
        self.assertEqual(log[last + 1], "Fetch.continueRequest")

    def test_a_stopped_login_never_clicks(self):
        supervisor = Supervisor(b"stop\n")
        with self.assertRaises(ValueError):
            self.submit(supervisor)
        self.assertNotIn("click", supervisor.log)
        self.assertNotIn("Fetch.continueRequest", supervisor.log)

    def test_a_login_stopped_after_its_click_never_sends_its_values(self):
        supervisor = Supervisor([b"go\n", b"stop\n"])
        with self.assertRaises(ValueError):
            self.submit(supervisor)
        self.assertIn("click", supervisor.log)
        self.assertNotIn("Fetch.continueRequest", supervisor.log)
        self.assertIn("Fetch.failRequest", supervisor.log)


@contextlib.contextmanager
def no_input():
    yield lambda _age: None


if __name__ == "__main__":
    unittest.main()
