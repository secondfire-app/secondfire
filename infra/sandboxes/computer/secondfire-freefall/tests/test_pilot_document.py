"""Normal frame navigation on an invented site, including a slow response."""
import unittest

from test_pilot import HEAD, PageTest
from pilot_event_order import browser_event_order

MEASURE = HEAD + """<button id=go>Apri</button><iframe id=box src=/still></iframe>
<script>go.onclick = () => {
  const other = 'http://127.0.0.1:' + location.port;
  if (way === 'same' || way === 'two') box.src='/next';
  if (way === 'cross') box.src=other+'/next';
  if (way === 'remove') { box.src=other+'/next'; setTimeout(() => box.remove(), 100); }
  if (way === 'insert') { const next = document.createElement('iframe'); next.src='/next'; document.body.append(next); }
  if (way === 'empty') box.src='/nothing';
  if (way === 'blank') box.src='about:blank';
  if (way === 'background') opener.postMessage('next', '*');
}</script>"""

PAGES = {
    "/measure": MEASURE,
    "/background": MEASURE + "<script>onmessage = () => { box.src='/next'; }</script>",
    "/still": HEAD,
    "/next": HEAD + "<p>Magazzino</p>",
    "/two": MEASURE.replace("src=/still", "src=/before").replace("box.src='/next'", "box.src='/after'", 1),
    "/before": HEAD + """<script>addEventListener('pagehide', () => fetch('/leaving',
      { method: 'POST', keepalive: true, body: 'x' }));</script>""",
    "/after": HEAD + """<script>fetch('http://127.0.0.1:' + location.port + '/measurement',
      { method: 'POST', mode: 'no-cors', body: 'x' });</script>""",
}


class DocumentTest(PageTest):
    pages = PAGES

    def go(self, way, page="/measure"):
        if way == "background":
            self.look("/background")
            self.lab.show_in_front(page)
        else:
            self.look(page)
        self.lab.js(f"void (window.way = '{way}')")
        return self.press("#go")

    def test_normal_frames_leave_nothing_to_classify(self):
        for way in ("none", "same", "cross", "insert", "empty", "remove", "blank", "background"):
            with self.subTest(way), browser_event_order():
                reply = self.go(way)
                self.assertEqual((reply["ok"], reply.get("done"), self.sent()), (True, "done", []), reply)
                self.assertEqual(self.lab.end(), {"sure": True})

    def test_a_valid_slow_frame_finishes_loading(self):
        self.lab.slow["/next"] = 3.6
        self.addCleanup(self.lab.slow.pop, "/next")
        with browser_event_order():
            reply = self.go("same")
            self.assertEqual((reply["ok"], reply.get("done"), self.sent()), (True, "done", []), reply)
            self.assertEqual(self.lab.js("box.contentDocument.body.textContent"), "Magazzino")
            self.assertEqual(self.lab.end(), {"sure": True})

    def test_the_new_document_does_not_answer_for_the_old_one(self):
        with browser_event_order():
            reply = self.go("two", "/two")
            self.assertEqual((reply["ok"], reply.get("done"), self.sent()), (True, "held", []), reply)
            self.assertEqual(reply.get("aside"), [self.lab.other])
            self.closes()


if __name__ == "__main__":
    unittest.main()
