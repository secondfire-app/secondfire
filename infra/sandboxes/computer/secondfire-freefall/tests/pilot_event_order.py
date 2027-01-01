"""Show the order of browser events when a local navigation test fails."""
import contextlib
import json
import sys
import time
from collections import defaultdict, deque
from unittest.mock import patch

from pilot_client import PilotClient
from pilot_gate import Gate


class EventOrder:
    def __init__(self):
        self.started = time.monotonic()
        self.events = deque(maxlen=200)
        self.ids = defaultdict(dict)

    def number(self, kind, value):
        if value is None:
            return "-"
        names = self.ids[kind]
        return names.setdefault(value, len(names) + 1)

    def add(self, event, **fields):
        ms = round((time.monotonic() - self.started) * 1000)
        self.events.append(f"{ms:>6} ms {event} " + " ".join(f"{key}={value}" for key, value in fields.items()))

    def hear(self, gate, method, params, session):
        if method in ("Network.requestWillBeSent", "Fetch.requestPaused"):
            request = params["request"]
            network = params["requestId"] if method == "Network.requestWillBeSent" else params.get("networkId")
            self.add(method, session=self.number("session", session),
                     frame=self.number("frame", params.get("frameId")),
                     loader=self.number("loader", params.get("loaderId")),
                     network=self.number("network", network),
                     pause=self.number("pause", params["requestId"] if method == "Fetch.requestPaused" else None),
                     kind="document" if params.get("type", params.get("resourceType")) == "Document" else "other",
                     way="read" if request["method"] in ("GET", "HEAD", "OPTIONS") else "write",
                     marker=request["url"].startswith("chrome-extension:") and
                     (request.get("postData") or "").startswith(gate.token + "-"))
        elif method in ("Network.loadingFinished", "Network.loadingFailed", "Network.responseReceived"):
            self.add(method, session=self.number("session", session), network=self.number("network", params["requestId"]),
                     empty=params.get("response", {}).get("status") in (204, 205),
                     canceled=bool(params.get("canceled")), blocked=bool(params.get("blockedReason")))
        elif method == "Page.frameNavigated":
            frame = params["frame"]
            self.add(method, session=self.number("session", session), frame=self.number("frame", frame["id"]),
                     loader=self.number("loader", frame["loaderId"]))
        elif method == "Page.frameDetached":
            reason = params.get("reason")
            self.add(method, session=self.number("session", session), frame=self.number("frame", params["frameId"]),
                     reason=reason if reason in ("swap", "remove") else "other")
        elif method in ("Target.attachedToTarget", "Target.detachedFromTarget"):
            self.add(method, parent=self.number("session", session), session=self.number("session", params["sessionId"]))
        elif method == "Runtime.executionContextCreated" and params["context"]["name"] == gate.token:
            context = params["context"]
            self.add(method, session=self.number("session", session),
                     context=self.number("context", (session, context["id"])),
                     frame=self.number("frame", context.get("auxData", {}).get("frameId")))
        elif method == "Runtime.bindingCalled" and params["name"] == gate.token:
            word, page = json.loads(params["payload"])
            self.add(method, session=self.number("session", session), document=self.number("document", page),
                     context=self.number("context", (session, params["executionContextId"])),
                     word=word if word in ("gone", "later") else "here")


@contextlib.contextmanager
def browser_event_order():
    """Track only test-local event kinds and anonymous correlation numbers, without logging page content."""
    trace = EventOrder()
    hear, outcome, post = Gate.hear, Gate.outcome, PilotClient.post

    def observe(gate, method, params, session):
        trace.hear(gate, method, params, session)
        return hear(gate, method, params, session)

    def answer(client, method, params, session, then=None, by=None):
        if method in ("Fetch.continueRequest", "Fetch.failRequest"):
            trace.add(method, session=trace.number("session", session),
                      pause=trace.number("pause", params["requestId"]))
        return post(client, method, params, session, then, by)

    def verdict(gate, done, sure=True):
        trace.add("outcome.begin")
        result = outcome(gate, done, sure)
        trace.add("outcome.end", done=result["done"], held=len(gate.held),
                  coming=len(gate.coming), waiting=len(gate.waiting))
        return result

    with (patch.object(Gate, "hear", observe), patch.object(Gate, "outcome", verdict),
          patch.object(PilotClient, "post", answer)):
        try:
            yield trace
        except Exception:
            print("Pilot browser events (last 200):\n" + "\n".join(trace.events), file=sys.stderr, flush=True)
            raise
