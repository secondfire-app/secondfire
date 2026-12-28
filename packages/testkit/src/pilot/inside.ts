/** Kills what holds the browser for Pilot, and says which process this computer would end first without memory. */
export const KILL_HOLD = `
import glob, json, os, signal
def found(words):
    all_of_them = []
    for place in glob.glob("/proc/[0-9]*/cmdline"):
        pid = int(place.split("/")[2])
        try:
            if pid != os.getpid() and words in open(place).read().replace(chr(0), " "):
                all_of_them.append(pid)
        except OSError:
            pass
    return all_of_them
def score(pids):
    return max(int(open(f"/proc/{pid}/oom_score").read()) for pid in pids)
hold, guard = found("page-browser freefall"), found("pilot_guard.py")
said = dict(hold=score(hold), guard=score(guard), page=score(found("--type=renderer")))
for pid in hold:
    os.kill(pid, signal.SIGKILL)
print(json.dumps(said))
`;

/** What a command of the bot can do to a browser: end every one it finds, and all that serves it. */
export const KILL_ALL = `
import glob, os, signal
for place in glob.glob("/proc/[0-9]*/cmdline"):
    pid = int(place.split("/")[2])
    try:
        words = open(place).read()
        if pid not in (1, os.getpid()) and any(one in words for one in ("chrom", "page-browser", "pilot_", "brave")):
            os.kill(pid, signal.SIGKILL)
    except OSError:
        pass
`;
/** Twenty programs that together want more memory than the computer has: the browser's pages are the first to go. */
export const FILL = `
import os, signal, time
def hold():
    kept = b"x" * (150 << 20)
    time.sleep(60)
    os._exit(len(kept) & 1)
children = []
for _ in range(20):
    child = os.fork()
    children.append(child) if child else hold()
time.sleep(8)
ended = sum(os.waitpid(child, os.WNOHANG)[0] != 0 for child in children)
for child in children:
    try:
        os.kill(child, signal.SIGKILL)
    except ProcessLookupError:
        pass
print(ended)
`;
/** The ports something listens on in there, on every address. */
export const PORTS = `
import glob
found = set()
for name in ("/proc/net/tcp", "/proc/net/tcp6"):
    for line in open(name).read().splitlines()[1:]:
        fields = line.split()
        if fields[3] == "0A":
            found.add(int(fields[1].rsplit(":", 1)[1], 16))
print(*sorted(found))
`;
/** Which of these places answer, asked all at once: straight from there, or the way a page of the browser has to go. */
export const REACHED = (places: Array<[string, number]>, asPage = false) => `
import concurrent.futures, glob, re, socket
def reached(place):
    try:
        if not ways:
            socket.create_connection(tuple(place), 3).close()
        else:
            with socket.create_connection(("127.0.0.1", int(ways[0])), 3) as line:
                host = place[0].encode()
                line.sendall(b"\\5\\1\\0" + b"\\5\\1\\0\\3" + bytes([len(host)]) + host + place[1].to_bytes(2, "big"))
                said = line.makefile("rb").read(12)
                if len(said) < 12 or said[3] != 0:
                    return ""
        return f"{place[0]}:{place[1]}"
    except OSError:
        return ""
ways = []
for name in glob.glob("/proc/[0-9]*/cmdline") if ${asPage ? "True" : "False"} else []:
    try:
        ways += re.findall("--proxy-server=socks5://127.0.0.1:([0-9]+)", open(name).read())
    except OSError:
        pass
assert ways or ${asPage ? "False" : "True"}
with concurrent.futures.ThreadPoolExecutor(32) as pool:
    print(*filter(None, pool.map(reached, ${JSON.stringify(places)})))
`;
