"""Whether a gesture did nothing but open the page of a link, as the browser itself tells of it.

Most pages want to send something by themselves as soon as they are there. When that is all that was stopped, the
page did open, and only parts of it may be missing. What the page of the link wanted to send may have been the work
itself. So each point has to be seen: whatever is not leaves the outcome uncertain.
"""


class Opened:
    """The page behind the pressed link. `link` is its whole address, or None for any gesture but a click that needed
    no yes. `first`: the browser was empty before, so whatever is stopped is of the page that was opened."""

    def __init__(self, link=None, first=False):
        self.link, self.first = link, first
        # What is still missing of each page that was asked for at this address, by its loader.
        self.pages, self.tabs = {}, {}
        # New tabs that the page of the link can reach into, and those where only the new page is at work.
        self.tied, self.landed = set(), set()
        # Something was stopped that may not be of the new page.
        self.others = False

    def hear(self, method, params, tab):
        """`tab`: the one that says so itself, not a part of its page."""
        if self.link is None:
            return
        number = params.get("requestId")
        if method == "Network.requestWillBeSent":
            asked = params["request"]
            if (tab and params.get("type") == "Document" and number == params["loaderId"] and params.get("frameId") == tab
                    and not params.get("redirectResponse") and (asked["method"], asked["url"]) == ("GET", self.link)):
                self.pages[number], self.tabs[number] = {"answer", "end", "page", "load"}, tab
        elif method == "Network.responseReceived" and number in self.pages:
            if params["response"]["status"] in range(200, 300):
                self.pages[number].discard("answer")
            else:
                del self.pages[number]
        elif method == "Network.loadingFinished" and number in self.pages:
            self.pages[number].discard("end")
        elif method == "Network.loadingFailed":
            self.pages.pop(number, None)
        elif method == "Page.frameNavigated" and tab and not params["frame"].get("parentId"):
            frame = params["frame"]
            if not frame["url"].startswith("http"):
                return
            for loader in [loader for loader in self.pages if self.tabs[loader] == tab]:
                if loader != frame["loaderId"]:
                    del self.pages[loader]
                    continue
                self.pages[loader].discard("page")
                if tab not in self.tied:
                    self.landed.add(tab)
        elif method == "Page.loadEventFired" and tab:
            for loader, missing in self.pages.items():
                if self.tabs[loader] == tab and "page" not in missing:
                    missing.discard("load")

    @property
    def coming(self):
        """Whether the page of the link is on its way, or not all there yet."""
        return any(self.pages.values())

    def surely(self, tabs):
        """Whether all of it was seen. `tabs`: every one where another page came of the gesture."""
        if self.first:
            return True
        there = [self.tabs[loader] for loader, missing in self.pages.items() if not missing]
        return not self.others and there == [*tabs] and self.landed.issuperset(there)
