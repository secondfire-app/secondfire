"""The only way out of Pilot's browser: a SOCKS5 passage on this computer, in a process of its own.

Chromium sends a request again by itself when its connection breaks before the answer, and tells nobody. So while
something with a yes is on its way, the first connection that breaks shuts its site, name and port: nothing more goes
up to it, on a new connection or on one that is open already, until it is known how that ended. What is refused then
is never sent later. Answers still come in.

It opens a connection only to a public address, and to the very one it looked at: what a name says a moment later
changes nothing.

Whoever holds the browser speaks to it on the same port. When that one is gone without a word, nothing passes any more.
"""
import asyncio
import contextlib
import ipaddress
import os
import select
import socket
import struct

# What the holder says, one byte each, and hears back once it is done. `CUT` ends every connection there is.
HOLD, SEND, KNOWN, CUT, FREE = b"H", b"S", b"K", b"C", b"F"
# How long an address may take to answer, and the passage itself.
OPENS_S, ANSWERS_S = 10, 3
# In place of a destination: all of them.
ALL = None
REFUSED, OPENED = (struct.pack("!BBBBIH", 5, code, 0, 1, 0, 0) for code in (2, 0))
# An address of the old kind inside one of the new kind, and an Azure service that has a public address.
INSIDE, OUTSIDE = ipaddress.ip_network("64:ff9b::/96"), ipaddress.ip_network("2000::/3")
PROVIDER = {ipaddress.ip_address("168.63.129.16")}


def public(address):
    """Whether it is on the internet: not this computer, its server, their network or a service of the provider."""
    one = ipaddress.ip_address(address)
    if one.version == 6:
        one = ipaddress.IPv4Address(int(one) & 0xFFFFFFFF) if one in INSIDE else one.ipv4_mapped or one
    if one.version == 6 and one not in OUTSIDE:
        return False
    return one.is_global and not one.is_multicast and one not in PROVIDER


def ended(sock):
    """Whether the other side closed it, also when there is still something to read."""
    look = select.poll()
    look.register(sock, getattr(select, "POLLRDHUP", select.POLLHUP))
    return bool(look.poll(0))


def unread(sock):
    with contextlib.suppress(OSError):
        return bool(sock.recv(1, socket.MSG_PEEK))
    return False


class Tunnel:
    """One connection of the browser, and the one that goes on from it."""

    def __init__(self, client, born):
        self.client, self.server, self.key, self.task = client, None, None, None
        # What was shut as it came, and the send during which it last carried something up.
        self.born, self.turn = born, None

    def drop(self):
        """When it closes, what was not sent yet is not sent any more."""
        for sock in filter(None, (self.client, self.server)):
            with contextlib.suppress(OSError):
                sock.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, struct.pack("ii", 1, 0))

    def cut(self):
        self.drop()
        self.task.cancel()

    def close(self, *_):
        for sock in filter(None, (self.client, self.server)):
            sock.close()


class Passage:
    def __init__(self, listener, allows=public, finds=None):
        self.listener, self.allows, self.finds = listener, allows, finds or self.addresses
        self.holder, self.tunnels = None, set()
        # `sends`: something with a yes is on its way. `shut`: where nothing goes any more, anew for each send.
        self.sends, self.shut = False, set()

    async def run(self):
        self.listener.setblocking(False)
        self.loop = asyncio.get_running_loop()
        while True:
            try:
                client, _ = await self.loop.sock_accept(self.listener)
            except OSError:
                await asyncio.sleep(0.05)
                continue
            self.take(client)

    def take(self, client):
        client.setblocking(False)
        client.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        tunnel = Tunnel(client, self.shut)
        self.tunnels.add(tunnel)
        tunnel.task = self.loop.create_task(self.serve(tunnel))

    async def serve(self, tunnel):
        down = None
        try:
            first = await self.read(tunnel.client, 1)
            if first == HOLD:
                self.tunnels.discard(tunnel)
                await self.obey(tunnel.client)
            elif first == b"\5" and await self.open(tunnel):
                down = self.loop.create_task(self.carry(tunnel.server, tunnel.client))
                down.add_done_callback(lambda _: (self.breaks(tunnel), tunnel.task.cancel()))
                await self.carry(tunnel.client, tunnel.server, tunnel)
        except (OSError, ValueError, EOFError):
            pass
        finally:
            self.breaks(tunnel)
            self.tunnels.discard(tunnel)
            if down:
                # Not before the loop let go of them: another connection could get the same number.
                down.add_done_callback(tunnel.close)
                down.cancel()
            else:
                tunnel.close()

    async def read(self, sock, size):
        data = b""
        while len(data) < size:
            more = await self.loop.sock_recv(sock, size - len(data))
            if not more:
                raise EOFError
            data += more
        return data

    # ------------------------------------------------------------------------------------ one connection
    async def open(self, tunnel):
        """Whether it goes on from here."""
        client = tunnel.client
        await self.read(client, (await self.read(client, 1))[0])
        await self.loop.sock_sendall(client, b"\5\0")
        _, wants, _, kind = await self.read(client, 4)
        size = {1: 4, 4: 16}.get(kind) or (await self.read(client, 1))[0]
        name = await self.read(client, size)
        host = name.decode("ascii").lower().strip("[]").rstrip(".") if kind == 3 else str(ipaddress.ip_address(name))
        tunnel.key = host, int.from_bytes(await self.read(client, 2))
        # Looked at last: it may be shut while the site answers.
        opens = wants == 1 and await self.reach(tunnel) and not self.barred(tunnel)
        tunnel.born = frozenset()
        await self.loop.sock_sendall(client, OPENED if opens else REFUSED)
        return opens

    async def addresses(self, host, port):
        return [(family, place) for family, _, _, _, place in
                await self.loop.getaddrinfo(host, port, type=socket.SOCK_STREAM)]

    async def reach(self, tunnel):
        with contextlib.suppress(TimeoutError, OSError):
            async with asyncio.timeout(OPENS_S):
                for family, place in await self.finds(*tunnel.key):
                    if not self.allows(place[0]):
                        continue
                    tunnel.server = socket.socket(family, socket.SOCK_STREAM)
                    tunnel.server.setblocking(False)
                    try:
                        async with asyncio.timeout(OPENS_S / 2):
                            await self.loop.sock_connect(tunnel.server, place)
                        tunnel.server.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
                        return True
                    except (TimeoutError, OSError):
                        tunnel.server.close()
                        tunnel.server = None
        return False

    async def carry(self, source, sink, up=None):
        while data := await self.loop.sock_recv(source, 65536):
            if up and not self.passes(up):
                return up.drop()
            await self.loop.sock_sendall(sink, data)

    # ------------------------------------------------------------------------------------ the rule
    def barred(self, tunnel):
        # The browser may have closed one a moment ago, and that was not read yet.
        for other in [one for one in self.tunnels if self.sends and one.key == tunnel.key and one is not tunnel]:
            if ended(other.client) and (other.turn is self.shut or unread(other.client)):
                self.shut.add(other.key)
        return not {ALL, tunnel.key}.isdisjoint(self.shut | tunnel.born)

    def passes(self, tunnel):
        """Whether what it has goes up to the site."""
        if self.barred(tunnel):
            return False
        if self.sends:
            tunnel.turn = self.shut
        return True

    def breaks(self, tunnel):
        """It is over, whoever ended it. Told to nobody before this."""
        if tunnel.turn is self.shut:
            self.shut.add(tunnel.key)

    def known(self):
        """How the send ended is known. What came for a shut site meanwhile, and was not read yet, stays here too."""
        shut, self.sends = self.shut, False
        with contextlib.suppress(OSError):
            while True:
                self.take(self.listener.accept()[0])
        self.shut = set()
        for tunnel in list(self.tunnels) if shut else ():
            if not tunnel.key:
                tunnel.born = shut
            elif not shut.isdisjoint({ALL, tunnel.key}) and unread(tunnel.client):
                tunnel.cut()

    async def cut(self):
        self.shut.add(ALL)
        tasks = [tunnel.task for tunnel in self.tunnels]
        for tunnel in list(self.tunnels):
            tunnel.cut()
        if tasks:
            await asyncio.wait(tasks)

    async def obey(self, holder):
        """What the holder says. A second one, or one after it was lost, hears nothing."""
        if self.holder or ALL in self.shut:
            return
        self.holder, word = holder, HOLD
        try:
            while word and word != FREE:
                if word == SEND:
                    self.sends, self.shut = True, set()
                elif word == KNOWN:
                    self.known()
                elif word == CUT:
                    await self.cut()
                await self.loop.sock_sendall(holder, word)
                word = await self.loop.sock_recv(holder, 1)
        except OSError:
            word = b""
        if word:
            self.known()
            self.holder = None
            await self.loop.sock_sendall(holder, word)
        else:
            # For good: the holder stays, though it is gone.
            await self.cut()


class Holder:
    """The one that says what is on its way. Any failure is an OSError, and then it can not be asked again."""

    def __init__(self, port):
        self.line = socket.create_connection(("127.0.0.1", port), timeout=ANSWERS_S)
        self.say(HOLD)

    def say(self, word):
        try:
            self.line.sendall(word)
            if self.line.recv(1) != word:
                raise ConnectionError("The passage is gone")
        except OSError:
            self.line.close()
            raise


def main():
    """Says its port once it is there. Each start has another one, so no browser finds a second passage by itself."""
    listener = socket.create_server(("127.0.0.1", 0), backlog=512)
    if os.fork():
        print(listener.getsockname()[1], flush=True)
        return
    os.setsid()
    nothing = os.open(os.devnull, os.O_RDWR)
    for one in (0, 1, 2):
        os.dup2(nothing, one)
    asyncio.run(Passage(listener).run())


if __name__ == "__main__":
    main()
