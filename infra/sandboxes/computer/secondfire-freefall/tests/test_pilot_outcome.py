"""How a step ended: every mix of what can go well, wrong or unknown, against the one rule that names it."""
import itertools
import re
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from test_pilot import HEAD  # noqa: F401  The paths of the modules under test.

import pilot_end
from pilot_draft import Draft
from pilot_gate import Gate
from pilot_hand import Hand
from pilot_passage import KNOWN
from pilot_send import Login


def message(kind, found):
    wire = object.__new__(kind)
    wire.found, wire.request, wire.bare = found, "1", False
    return wire


def login(refused=False):
    wire = object.__new__(Login)
    wire.refused = refused
    return wire


def ended(done, sure, answer, wire, held, *, lost=False, rest=None, astray=False, slips=False, spoke=False, sent=False,
          hand=None, stopped=False, late=None, opens=False, after=False, again=False):
    """A gate at the end of a step, as each of its parts left it. `late`: what comes as somebody listens for the
    last time. `rest`: what is still missing of an answer that began. `hand`: a request waits for a yes, or its page gave it up. `opens`: only the page of a link was stopped.
    The gate, and what it said."""
    gate = object.__new__(Gate)
    lines = SimpleNamespace(slipped=lambda: bool(late and late(gate)) or slips, spoke={1} if spoke else set(), talks=False)
    gate.__dict__.update(yes=True, after=after, again=again, stopped=stopped, wire=wire, lines=lines, held=held[:], aside=[], sent=sent, lost=lost, astray=astray,
                         answers={} if answer == "nothing" else {"1": answer}, seen={},
                         secrets=set(), readers=set(), root={}, at={}, workers=set(), next=SimpleNamespace(),
                         arriving={"1"} if rest == "arriving" else set(), torn={"1"} if rest == "torn" else set(), paused=set(), frames=0, main="page", marked=[],
                         hand=SimpleNamespace(over="moved" if hand == "over" else None, site="https://a.example") if hand else None)
    gate.only_opened = lambda: opens
    gate.mark = lambda session, frame=None: gate.marked.append(session)

    def drop(_why):
        gate.hand = None

    gate.drop = drop
    return gate, gate.outcome(done, sure)


class OutcomeTest(unittest.TestCase):
    def test_one_part_in_doubt_is_a_doubt_about_all_of_it(self):
        flags = ("lost", "again", "astray", "slips", "spoke", "sent", "stopped", "opens")
        mixes = 0
        for done, sure, answer, left, held, hand in itertools.product(
                ("done", "held", "part"), (True, False), ("nothing", None, "failed", 200, 302, 403, 500),
                (None, (Draft, False, False), (Draft, True, False), (Draft, True, True), (Hand, True, False), (Hand, True, True)), ([], ["https://a.example"]), (None, "waits", "over")):
            for values in itertools.product((False, True), repeat=len(flags)):
                now = dict(zip(flags, values))
                kind, found, after = left or (Login, False, False)
                stays = held or hand == "waits"
                doubt = (done == "part" or not sure or answer in (None, "failed", 500) or now["lost"] or now["again"] or now["slips"]
                         or left and now["astray"] or after or (stays or done == "held") and (now["sent"] or now["spoke"] or found))
                gate, told = ended(done, sure, answer, message(kind, found) if left else login(), held, hand=hand, after=after, **now)
                mixes += 1
                at = (now, done, sure, answer, left, held, hand)
                self.assertEqual(told["done"], "part" if doubt else "held" if stays else done, at)
                # What is said along with it never says the opposite.
                self.assertTrue(told["done"] == "part" or "halfway" not in told, told)
                self.assertEqual(("sent" in told, "refused" in told), (found and answer != 403, found and answer == 403), at)
                if not left:
                    # What the site said for certain of a login stays, whatever else is in doubt.
                    refused = ended(done, sure, answer, login(True), held, hand=hand, after=after, **now)[1]
                    self.assertEqual(refused, dict(told, refused=True), at)
                # In doubt nobody is asked and the page is closed in the end. What was stopped is always told.
                self.assertEqual((bool(gate.hand), bool(gate.marked)), (hand == "waits" and not doubt, bool(doubt)), at)
                kept = now["stopped"] and done == "done" and not stays
                self.assertEqual(("kept" in told, "opened" in told), (kept, kept and now["opens"]), at)
        self.assertGreater(mixes, 40_000)

    def test_an_answer_that_began_well_and_is_not_all_there_is_a_doubt(self):
        for rest, done in ((None, "done"), ("arriving", "part"), ("torn", "part")):
            self.assertEqual(ended("done", True, 200, message(Hand, True), [], rest=rest)[1]["done"], done)

    def test_an_empty_answer_is_all_there_whatever_the_browser_says_first(self):
        failed, said = ("Network.loadingFailed", dict(requestId="1")), ("Network.responseReceivedExtraInfo", dict(requestId="1", statusCode=204, headers={}))
        for order, done in (((failed, said), "done"), ((said, failed), "done"), ((failed,), "part")):
            gate, _ = ended("done", True, None, message(Hand, True), [], rest="arriving")
            told = []
            gate.lines.hear = gate.next.hear = lambda *_: None
            gate.__dict__.update(out={"1"}, coming={}, passage=SimpleNamespace(say=told.append))
            for method, params in order:
                gate.hear(method, params, "page")
            self.assertEqual((gate.outcome("done")["done"], told), (done, [KNOWN] * (done == "done")))

    def test_what_comes_while_somebody_listens_for_the_last_time_counts(self):
        """Found by a review: one part of the outcome was read before it came, and the other one after."""
        def more(gate):
            gate.after = True

        def fails(gate):
            gate.answers["2"] = "failed"

        for late, halfway in ((more, True), (fails, None)):
            _, told = ended("done", True, 200, message(Hand, True), [], late=late)
            self.assertEqual((told["done"], told["sent"], told.get("halfway")), ("part", True, halfway))

    def test_a_request_counts_as_gone_only_once_the_browser_had_time_to_ask_about_it(self):
        """Chromium says that a page sends something a moment before it asks whether that may leave."""
        for asks, gone in ((True, False), (False, True)):
            with self.subTest(asks=asks), patch.object(pilot_end, "ASKED_S", 0.1):
                gate, _ = ended("done", True, "nothing", login(), [])

                def call(_method):
                    # The page never stops: of the next one only this much is known by now.
                    if asks:
                        gate.paused |= {"1"}
                    gate.seen["2"] = "https://a.example"

                gate.__dict__.update(holding=True, leaked=False, escapes={}, seen={"1": "https://a.example"}, client=SimpleNamespace(call=call))
                gate.lines.leaked = lambda: False
                self.assertEqual(gate.outcome("done")["done"], "part" if gone else "done")
                gate.seen.pop("2", None)
                gate.paused.clear()
                gate.leaks()
                self.assertEqual((gate.leaked, [*gate.escapes], gate.seen), (gone, ["unasked"] * gone, {"2": "https://a.example"}))
                # What was said meanwhile is not forgotten: nobody ever asks about that one.
                gate.leaks()
                self.assertTrue(gate.leaked)

    def test_the_server_reads_every_word_that_says_why_an_end_is_not_sure(self):
        contract = Path(__file__).resolve().parents[5] / "packages/contracts/src/computers/secondfire-pilot-page.ts"
        words = re.search(r"const PILOT_DOUBTS = \[(.*?)\]", contract.read_text(), re.S)[1]
        self.assertEqual(tuple(re.findall(r'"(\w+)"', words)), pilot_end.DOUBTS)


if __name__ == "__main__":
    unittest.main()
