"""How a step ended: every mix of what can go well, wrong or unknown, against the one rule that names it."""
import itertools
import unittest
from types import SimpleNamespace

from test_pilot import HEAD  # noqa: F401  The paths of the modules under test.

from pilot_draft import Draft
from pilot_gate import Gate
from pilot_send import Login


def draft(found, after):
    wire = object.__new__(Draft)
    wire.found, wire.after, wire.request, wire.bare = found, after, "1", False
    return wire


def ended(done, sure, answer, wire, held, *, lost=False, astray=False, closes=True, slips=False, spoke=False, sent=False,
          unheard=False, late=None):
    """A gate at the end of a step, as each of its parts left it. `late`: what comes as somebody listens for the
    last time, with the page closed."""
    gate = object.__new__(Gate)
    lines = SimpleNamespace(slipped=lambda: bool(late and gate.over and late(gate)) or slips, spoke={1} if spoke else set(), unheard=unheard, talks=False)
    gate.__dict__.update(yes=True, stopped=False, wire=wire, lines=lines, held=held[:], aside=[], sent=sent, lost=lost, astray=astray,
                         answers={} if answer == "nothing" else {"1": answer}, seen={}, paused=set(), frames=0, shutdown=None)
    gate.over = False

    def end():
        gate.over = True
        return closes

    gate.end = end
    return gate.outcome(done, sure)


class OutcomeTest(unittest.TestCase):
    def test_one_part_in_doubt_is_a_doubt_about_all_of_it(self):
        flags = ("lost", "astray", "closes", "slips", "spoke", "sent", "unheard")
        mixes = 0
        for done, sure, answer, message, held in itertools.product(
                ("done", "held", "part"), (True, False), ("nothing", None, "failed", 200, 302, 403, 500),
                (None, (False, False), (True, False), (True, True)), ([], ["https://a.example"])):
            for values in itertools.product((False, True), repeat=len(flags)):
                now = dict(zip(flags, values))
                found, after = message or (False, False)
                doubt = (done == "part" or not sure or answer in (None, "failed", 500) or now["lost"] or now["slips"] or not now["closes"]
                         or message and now["astray"] or after or (held or done == "held") and (now["sent"] or now["spoke"] or found))
                told = ended(done, sure, answer, draft(found, after) if message else object.__new__(Login), held, **now)
                mixes += 1
                self.assertEqual(told["done"], "part" if doubt else "held" if held else done, (now, done, sure, answer, message, held))
                # What is said along with it never says the opposite, and what nobody could hear is always told.
                self.assertTrue(told["done"] == "part" or "halfway" not in told, told)
                self.assertTrue(told["done"] == "done" or "refused" not in told, told)
                self.assertEqual(("sent" in told or "refused" in told, "unheard" in told), (found, now["unheard"]))
        self.assertGreater(mixes, 40_000)

    def test_what_comes_while_somebody_listens_for_the_last_time_counts(self):
        """Found by a review: one part of the outcome was read before it came, and the other one after."""
        def more(gate):
            gate.wire.after = True

        def fails(gate):
            gate.answers["2"] = "failed"

        for late, halfway in ((more, True), (fails, None)):
            told = ended("done", True, 200, draft(True, False), [], late=late)
            self.assertEqual((told["done"], told["sent"], told.get("halfway")), ("part", True, halfway))


if __name__ == "__main__":
    unittest.main()
