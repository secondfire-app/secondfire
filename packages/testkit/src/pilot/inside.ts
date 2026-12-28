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

/** What each browser with a debugging port runs without, as [QUIC, connections opened ahead]. */
export const WITHOUT = `
import glob, json
found = []
for place in glob.glob("/proc/[0-9]*/cmdline"):
    try:
        # A running browser writes its own line again with spaces, and its pages repeat words of it.
        words = open(place).read().replace(chr(0), " ").split()
    except OSError:
        continue
    if any(word.startswith("--type=") for word in words):
        continue
    folder = [word.partition("=")[2] for word in words if word.startswith("--user-data-dir=")]
    if folder and any(word.startswith("--remote-debugging-port=") for word in words):
        kept = json.load(open(folder[-1] + "/Default/Preferences"))
        found.append(["--disable-quic" in words, kept.get("net", {}).get("network_prediction_options") == 2])
print(json.dumps(found))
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
/** Which of these places answer, asked all at once. */
export const REACHED = (places: Array<[string, number]>) => `
import concurrent.futures, socket
def reached(place):
    try:
        socket.create_connection(tuple(place), 3).close()
        return f"{place[0]}:{place[1]}"
    except OSError:
        return ""
with concurrent.futures.ThreadPoolExecutor(32) as pool:
    print(*filter(None, pool.map(reached, ${JSON.stringify(places)})))
`;
