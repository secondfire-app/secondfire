"""The passage by itself, against sites that break a connection when a test says so. No browser."""
import asyncio
import contextlib
import errno
import itertools
import os
import socket
import struct
import subprocess
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).parents[1]))
import pilot_passage  # noqa: E402
from pilot_passage import FREE, HOLD, KNOWN, NEXT, SEND, Passage, public  # noqa: E402

HERE = Path(pilot_passage.__file__)


class Site:
    """Writes down what reaches it, by address."""

    def __init__(self):
        self.got, self.lines = [], []
        # It reads nothing of what comes while this is not set.
        self.reads = asyncio.Event()
        self.reads.set()

    async def open(self, *addresses, port=0):
        for address in addresses:
            server = await asyncio.start_server(self.serve, address, port)
            port = port or server.sockets[0].getsockname()[1]
        return port

    async def serve(self, reader, writer):
        self.lines.append(writer)
        with contextlib.suppress(OSError):
            while await self.reads.wait() and (data := await reader.read(65536)):
                self.got.append(data.decode())

    def breaks(self):
        self.lines[0].transport.abort()


class PassageTest(unittest.IsolatedAsyncioTestCase):
    names = {"site.test": "127.0.0.1", "other.test": "127.0.0.1"}

    async def asyncSetUp(self):
        self.site, self.open = Site(), []
        self.port = await self.site.open("127.0.0.1")
        self.way = await self.passage(allows=lambda _address: True, finds=self.finds)

    async def asyncTearDown(self):
        for line in self.open:
            line.close()

    async def passage(self, **how):
        way = Passage(socket.create_server(("127.0.0.1", 0)), **how)
        task = asyncio.create_task(way.run())
        self.addCleanup(task.cancel)
        return way

    async def finds(self, host, port):
        return [(socket.AF_INET, (self.names[host], port))]

    async def raw(self, way=None):
        line = socket.create_connection((way or self.way).listener.getsockname())
        line.setblocking(False)
        self.open.append(line)
        return line

    async def hears(self, line, size):
        with contextlib.suppress(TimeoutError, OSError):
            async with asyncio.timeout(3):
                return await asyncio.get_running_loop().sock_recv(line, size)
        return None

    async def ask(self, host="site.test", port=None, way=None):
        """A connection as Chromium asks for it, or None when it is refused."""
        line = await self.raw(way)
        line.sendall(b"\5\1\0")
        await self.hears(line, 2)
        line.sendall(b"\5\1\0\3" + bytes([len(host)]) + host.encode() + struct.pack("!H", port or self.port))
        said = await self.hears(line, 10)
        return line if said and said[1] == 0 else None

    async def hold(self):
        self.holder = await self.raw()
        await self.say(HOLD)

    async def say(self, word):
        self.holder.sendall(word)
        self.assertEqual(await self.hears(self.holder, 1), word)

    async def reached(self, *words):
        await asyncio.sleep(0.1)
        self.assertEqual(self.site.got, list(words))

    async def message(self):
        """A message with a yes is on its way, and another connection to the site is open."""
        await self.hold()
        line, kept = await self.ask(), await self.ask()
        await self.say(SEND)
        line.sendall(b"message")
        await self.reached("message")
        return line, kept

    async def test_once_a_connection_broke_nothing_goes_to_that_site_not_even_where_one_was_open(self):
        line, kept = await self.message()
        self.site.breaks()
        self.assertFalse(await self.hears(line, 1))
        kept.sendall(b"copy")
        self.assertIsNone(await self.ask())
        await self.reached("message")

    async def test_the_browser_that_ends_it_counts_as_well(self):
        """Both are there to be read at the same moment, so the copy may be read first."""
        line, kept = await self.message()
        line.close()
        kept.sendall(b"copy")
        await self.reached("message")
        self.assertIsNone(await self.ask())

    async def test_another_address_of_the_same_site_is_the_same_site(self):
        await self.message()
        self.site.breaks()
        await asyncio.sleep(0.05)
        self.way.finds = lambda host, port: asyncio.sleep(0, [(socket.AF_INET, ("127.0.0.1", self.second))])
        self.second = await self.site.open("127.0.0.1")
        self.assertIsNone(await self.ask("SITE.test."))
        self.assertIsNotNone(await self.ask("other.test"))

    async def test_what_is_shut_stays_shut_until_there_is_an_answer(self):
        """On a connection that was open, on one that only began, and on one nobody took yet. A second yes opens nothing."""
        _, kept = await self.message()
        began = await self.raw()
        await asyncio.sleep(0.05)
        self.site.breaks()
        await asyncio.sleep(0.05)
        await self.say(SEND)
        reached = len(self.site.lines)
        for line in (began, await self.raw()):
            line.sendall(b"\5\1\0" + b"\5\1\0\3\x09site.test" + struct.pack("!H", self.port) + b"copy")
        kept.sendall(b"copy")
        self.assertIsNone(await self.ask())
        await self.reached("message")
        # Nor does the site hear that anybody asked for it.
        self.assertEqual(len(self.site.lines), reached)
        self.assertIsNotNone(await self.ask("other.test"))
        await self.say(FREE)
        await self.hold()
        self.assertIsNone(await self.ask())
        await self.say(KNOWN)
        (await self.ask()).sendall(b"next")
        await self.reached("message", "next")

    async def test_what_is_about_to_open_or_to_be_written_ends_with_it(self):
        _, kept = await self.message()
        finds, late = self.way.finds, asyncio.Event()

        async def slow(*to):
            await late.wait()
            return await finds(*to)
        self.way.finds = slow
        opening = asyncio.create_task(self.ask())
        # More than the lines take in one go, to a site that does not read.
        self.site.reads.clear()
        kept.setblocking(True)
        kept.settimeout(3)
        copy = asyncio.create_task(asyncio.to_thread(kept.sendall, b"." * 20_000_000 + b"copy"))
        await asyncio.sleep(0.3)
        self.site.breaks()
        with self.assertRaises(OSError):
            await copy
        await asyncio.sleep(0.05)
        self.assertEqual([one for one in self.way.tunnels if one.key], [])
        late.set()
        # Whatever is told in between, neither goes on.
        await self.say(KNOWN)
        self.assertIsNone(await opening)
        self.site.reads.set()
        await asyncio.sleep(0.2)
        self.assertNotIn("copy", "".join(self.site.got))
        self.assertEqual(len(self.site.lines), 2)

    async def test_what_waited_while_it_was_shut_never_goes(self):
        """In a connection that was open, in one that did not say yet where it goes, and in one nobody took yet."""
        opens = self.way.opens
        for word, where in itertools.product((KNOWN, NEXT), ("open", "began", "waits")):
            with self.subTest(word=word, where=where):
                self.site.got.clear()
                self.site.lines.clear()
                line, kept = await self.message()
                old, copy = kept, b"copy"
                if where != "open":
                    kept.close()
                    copy = b"\5\1\0\3\x09site.test" + struct.pack("!H", self.port) + b"copy"
                if where == "began":
                    old = await self.raw()
                    old.sendall(b"\5\1\0")
                    self.assertEqual(await self.hears(old, 2), b"\5\0")
                self.site.breaks()
                self.assertFalse(await self.hears(line, 1))
                if where == "waits":
                    copy, come = b"\5\1\0" + copy, []

                    async def late():
                        come.append(await self.raw())
                        await opens()
                    self.way.opens = late
                # All in one moment, before anybody at the passage reads a word.
                self.holder.sendall(word)
                if where == "open":
                    old.sendall(copy)
                self.assertEqual(await self.hears(self.holder, 1), word)
                if where == "waits":
                    old, self.way.opens = come[0], opens
                with contextlib.suppress(OSError):
                    old.sendall(copy)
                await self.reached("message")
                self.assertEqual(self.way.shut, set())
                (await self.ask()).sendall(b"next")
                await self.reached("message", "next")
                # The step that an answer led to is watched like the first one.
                self.site.lines[-1].transport.abort()
                await asyncio.sleep(0.05)
                self.assertEqual(await self.ask() is None, word == NEXT)
                await self.say(KNOWN)
                await self.say(FREE)
                await asyncio.sleep(0.05)

    async def test_nothing_passes_any_more_when_what_is_old_does_not_close(self):
        _, kept = await self.message()
        self.site.breaks()
        await asyncio.sleep(0.05)
        self.way.closes = lambda _tunnel: None
        self.holder.sendall(KNOWN)
        await asyncio.sleep(pilot_passage.CLOSES_S + 0.2)
        self.assertNotEqual(await self.hears(self.holder, 1), KNOWN)
        self.assertIsNone(await self.ask("other.test"))

    async def test_one_that_is_closing_already_is_waited_for(self):
        """The answer is there right when a connection from before ended, and only its ends are still open."""
        line, kept = await self.message()
        kept.close()
        await asyncio.sleep(0.05)
        closes, found = self.way.closes, []

        async def opens(tunnel):
            await self.way.opens()
            found.extend((tunnel.client.fileno(), tunnel.server.fileno()))

        def closing(tunnel):
            self.way.closes = closes
            closes(tunnel)
            # In the next turn of the loop, before the one in which they close.
            self.answer = asyncio.create_task(opens(tunnel))
        self.way.closes = closing
        line.close()
        await asyncio.sleep(0.1)
        self.assertEqual((found, self.way.shut, self.way.tunnels), ([-1, -1], set(), set()))

    async def test_one_that_never_ends_closing_counts_too(self):
        carry, ends = self.way.carry, asyncio.Event()

        async def stays(source, sink, up=None):
            if up:
                return await carry(source, sink, up)
            while not ends.is_set():
                with contextlib.suppress(asyncio.CancelledError):
                    await ends.wait()
        self.way.carry = stays
        line, kept = await self.message()
        kept.close()
        line.close()
        await asyncio.sleep(0.05)
        self.holder.sendall(KNOWN)
        await asyncio.sleep(pilot_passage.CLOSES_S + 0.2)
        said = await self.hears(self.holder, 1)
        ends.set()
        self.assertNotEqual(said, KNOWN)
        self.assertIsNone(await self.ask("other.test"))

    async def test_nothing_passes_any_more_when_what_waits_cannot_be_taken(self):
        await self.message()
        self.site.breaks()
        await asyncio.sleep(0.05)
        listener = self.way.listener
        self.way.listener = mock.Mock(wraps=listener, accept=mock.Mock(side_effect=OSError(errno.EMFILE, "")))
        self.holder.sendall(KNOWN)
        self.assertNotEqual(await self.hears(self.holder, 1), KNOWN)
        self.way.listener = listener
        self.assertIsNone(await self.ask("other.test"))

    async def test_a_site_whose_connections_hold_goes_on(self):
        line, kept = await self.message()
        kept.sendall(b"chat")
        await self.reached("message", "chat")
        await self.say(KNOWN)
        line.close()
        kept.sendall(b"more")
        await self.reached("message", "chat", "more")

    async def test_nothing_passes_once_the_one_that_holds_it_is_gone(self):
        _, kept = await self.message()
        self.holder.close()
        await asyncio.sleep(0.05)
        with contextlib.suppress(OSError):
            kept.sendall(b"copy")
        self.assertIsNone(await self.ask())
        again = await self.raw()
        again.sendall(HOLD)
        self.assertFalse(await self.hears(again, 1))
        await self.reached("message")

    async def test_it_is_free_again_when_the_job_ended_well(self):
        await self.hold()
        await self.say(FREE)
        self.assertIsNotNone(await self.ask())
        await self.hold()

    async def test_only_public_addresses(self):
        for address in """127.0.0.1 0.0.0.0 10.1.1.1 172.17.0.1 192.168.1.1 100.64.0.1 169.254.169.254 169.254.170.2
                100.100.100.200 168.63.129.16 192.0.0.192 224.0.0.1 255.255.255.255 ::1 :: fe80::1 fe80::1%lo0 fc00::1
                fd00:ec2::254 ff02::1 fec0::1 ::ffff:10.0.0.1 ::ffff:127.0.0.1 ::127.0.0.1 64:ff9b::10.0.0.1
                64:ff9b:1::1 2002:7f00:1:: 2001:0:1::1""".split():
            self.assertFalse(public(address), address)
        for address in "93.184.215.14 2606:4700::1111 ::ffff:93.184.215.14 64:ff9b::93.184.215.14".split():
            self.assertTrue(public(address), address)

    async def test_no_name_leads_inside_however_it_is_written_and_whatever_it_says_later(self):
        inside = await self.passage()
        for host in ("127.0.0.1", "localhost", "127.1", "0x7f000001", "[::1]", "[::ffff:127.0.0.1]"):
            self.assertIsNone(await self.ask(host, way=inside), host)
        said = [[(socket.AF_INET, ("93.184.215.14", self.port))], [(socket.AF_INET, ("127.0.0.1", self.port))]]
        asked, reached = [], []

        async def finds(*_):
            asked.append(1)
            return said[min(len(asked), 2) - 1]

        async def connects(_sock, place):
            reached.append(place[0])
        moving = await self.passage(finds=finds)
        await asyncio.sleep(0.05)
        moving.loop = type("Loop", (), dict(__getattr__=lambda _, name: getattr(asyncio.get_running_loop(), name),
                                            sock_connect=staticmethod(connects)))()
        await self.ask("moves.test", way=moving)
        self.assertIsNone(await self.ask("moves.test", way=moving))
        self.assertEqual(reached, ["93.184.215.14"])

    @unittest.skipUnless(hasattr(os, "pidfd_open"), "Only where the computers run")
    async def test_it_ends_with_its_browser_and_started_again_it_is_another_one(self):
        """The browser goes on asking at the port of the one that is gone."""
        def start():
            browser = subprocess.Popen([sys.executable, "-c", "input()"], stdin=subprocess.PIPE, stderr=subprocess.DEVNULL)
            self.addCleanup(browser.wait)
            self.addCleanup(browser.stdin.close)
            said = subprocess.run([sys.executable, "-I", "-S", "-B", str(HERE), str(browser.pid)], capture_output=True, check=True, timeout=10)
            return browser, int(said.stdout)
        (first, port), (_, other) = await asyncio.to_thread(start), await asyncio.to_thread(start)
        lines = [socket.create_connection(("127.0.0.1", one), timeout=3) for one in (port, other)]
        first.stdin.close()
        self.assertEqual(lines[0].recv(1), b"")
        with self.assertRaises(OSError):
            socket.create_connection(("127.0.0.1", port), timeout=3)
        lines[1].sendall(HOLD)
        self.assertEqual(lines[1].recv(1), HOLD)
        for line in lines:
            line.close()


if __name__ == "__main__":
    unittest.main()
