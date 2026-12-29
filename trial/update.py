"""Signed update rehearsal on a disposable Mac. No UI recognition."""
import glob, json, os, re, subprocess, sys, time, urllib.request, threading
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from functools import partial
T=Path(os.environ["RUNNER_TEMP"])
D=Path.home()/".trial"
R=T/"results"
APP="/Applications/Secondfire.app"
OLD,NEW="0.44.1","0.47.0"
results={}
pages={}
downloads=[]
errors=[]
class Site(SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
    def do_POST(self):
        body=self.rfile.read(int(self.headers.get("Content-Length",0)))
        if self.path=="/seen":
            row=json.loads(body)
            pages[row["version"]]=row["profile"]
        if self.path=="/error":
            errors.append(1)
            print("page error",flush=True)
        self.send_response(200)
        self.send_header("Content-Type","application/json")
        self.end_headers()
        self.wfile.write(b'{"json":{"ok":true,"version":"0.47.0"}}')
class Feed(SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
    def do_GET(self):
        downloads.append(self.path.split("?")[0])
        super().do_GET()
def serve(port,handler,directory):
    server=ThreadingHTTPServer(("127.0.0.1",port),partial(handler,directory=str(directory)))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    return server
def sh(*a,t=120):
    r=subprocess.run(a,capture_output=True,text=True,timeout=t)
    return r.returncode,(r.stdout+r.stderr).strip()
def call(p,t=10):
    try:
        with urllib.request.urlopen("http://127.0.0.1:8399"+p,timeout=t) as r: return json.loads(r.read())
    except Exception: return {}
def state():
    s=call("/state",2)
    return s if isinstance(s,dict) else {}
def disk(): return sh("/usr/libexec/PlistBuddy","-c","Print :CFBundleShortVersionString",APP+"/Contents/Info.plist")[1]
def pids(): return sh("pgrep","-x","Secondfire")[1].split()
def events(): return (D/"app.log").read_text()
def pid(v): return re.findall(re.escape(v)+r" start pid=(\d+)",events())[-1]
def check(name,fn):
    try:
        results[name]=bool(fn())
        print("PASS" if results[name] else "FAIL",name,flush=True)
    except Exception as e:
        print("ERROR",name,type(e).__name__,flush=True)
        results[name]=False
    return results[name]
def until(f,secs):
    end=time.monotonic()+secs
    while time.monotonic()<end:
        try:
            if f(): return True
        except Exception: pass
        time.sleep(1)
    return False
def shot(label):
    check("screen-"+label,lambda:sh("screencapture","-x",str(R/(label+".png")),t=8)[0]==0)
def signature(): return sh("codesign","--verify","--deep","--strict",APP)[0]==0
def inspect():
    check("disk-version",lambda:disk()==NEW)
    check("same-location",lambda:Path(APP).is_dir() and pid(NEW) in pids())
    check("signature-after",signature)
    check("new-process-alive",lambda:pid(NEW)!=pid(OLD) and sh("kill","-0",pid(NEW))[0]==0)
    check("old-process-closed",lambda:pid(OLD) not in pids())
    check("app-version",lambda:state().get("version")==NEW)
    check("profile-file",lambda:NEW+" start pid="+pid(NEW)+" profile=true" in events())
    check("profile-page",lambda:pages.get(NEW)=="Alba")
    check("page-no-errors",lambda:not errors and NEW in pages)
    check("feed-zip",lambda:any(p.endswith(".zip") for p in downloads))
def exercise():
    check("old-version",lambda:disk()==OLD)
    check("signature-before",signature)
    check("open",lambda:sh("open",APP)[0]==0)
    check("old-running",lambda:until(lambda:state().get("version")==OLD,60))
    time.sleep(3)
    shot("01-start")
    check("old-page",lambda:pages.get(OLD)=="Alba")
    check("check-request",lambda:isinstance(call("/check",60).get("phase"),str))
    ready=check("ready",lambda:until(lambda:state().get("update",{}).get("phase")=="ready",150))
    time.sleep(1)
    shot("02-ready")
    if ready:
        check("install-request",lambda:call("/install",20).get("phase")=="installing")
        start=time.monotonic()
        for delay in [2,8,15,30]:
            time.sleep(max(0,start+delay-time.monotonic()))
            shot("03-after-%02ds"%delay)
        if not check("restart-within-30s",lambda:pid(NEW) in pids()):
            until(lambda:pid(NEW) in pids(),120)
            shot("04-late")
def main():
    D.mkdir(exist_ok=True)
    servers=[]
    try:
        servers.append(serve(5181,Site,T/"site"))
        servers.append(serve(8361,Feed,T/"out"/NEW))
        check("extract",lambda:sh("ditto","-xk",str(next((T/"out"/OLD).glob("*.zip"))),"/Applications")[0]==0)
        exercise()
    except Exception as e: print("ERROR rehearsal",type(e).__name__)
    finally:
        inspect()
        shot("05-final")
        if (D/"app.log").exists(): (R/"app.log").write_text(events())
        call("/quit",3)
        until(lambda:not pids(),15)
        pages.clear()
        errors.clear()
        target=T/"fresh"
        target.mkdir()
        check("fresh-extract",lambda:sh("ditto","-xk",str(next((T/"out"/NEW).glob("*.zip"))),str(target))[0]==0)
        exe=target/"Secondfire.app/Contents/MacOS/Secondfire"
        (T/"empty"/"session").mkdir(parents=True)
        proc=subprocess.Popen([str(exe),"--user-data-dir="+str(T/"empty")],env=dict(os.environ,RAKAZO_PERFORMANCE_USER_DATA=str(T/"empty")),stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        try:
            check("fresh-window",lambda:until(lambda:NEW in pages and pages[NEW] is None and state().get("pid")==proc.pid,45))
            shot("06-fresh")
            check("fresh-no-errors",lambda:not errors)
            call("/quit",3)
            check("fresh-exit",lambda:proc.wait(timeout=10)==0)
        finally:
            if proc.poll() is None: proc.terminate()
        for s in servers:s.shutdown()
    return all(results.get(k) for k in ("fresh-window","disk-version","same-location","signature-after","new-process-alive","profile-file","profile-page"))
if __name__=="__main__":sys.exit(not main())
