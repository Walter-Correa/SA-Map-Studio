# SPDX-License-Identifier: MPL-2.0
"""The laboratory of resource_check.py: an editor of its own (serve.py on a free port with a data folder of its own) open in a
headless Edge or Chrome, and what is needed to run code in the page and to read the memory and the CPU it uses.

Only the standard library of Python 3.8 is used: the browser is driven by its DevTools protocol through a small WebSocket client.
Nothing of the user is touched: another port, another data folder, another browser profile; only the processes started here are closed.
"""
import base64
import ctypes
import http.cookiejar
import json
import os
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
WORK = os.path.join(tempfile.gettempdir(), "samap-resource-check")   # (the pictures made from the game stay here between two runs)
MB = 1048576.0

# Same switches as the window of the program (open_window in serve.py), so that the page can collect its garbage and count its memory
JS_FLAGS = "--js-flags=--max-old-space-size=512,--expose-gc"
NO_WINDOW = 0x08000000 if os.name == "nt" else 0


# ---------------------------------------------------------------------------  the DevTools protocol

class Cdp:
    """One WebSocket to the browser. Every call waits for its answer; the events that matter are kept in `events`."""

    def __init__(self, url):
        host, path = url[len("ws://"):].split("/", 1)
        name, port = host.split(":")
        self.sock = socket.create_connection((name, int(port)), timeout=30)
        key = base64.b64encode(os.urandom(16)).decode()
        self.sock.sendall(("GET /%s HTTP/1.1\r\nHost: %s\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                           "Sec-WebSocket-Key: %s\r\nSec-WebSocket-Version: 13\r\n\r\n" % (path, host, key)).encode())
        head = b""
        while b"\r\n\r\n" not in head:
            part = self.sock.recv(1)
            if not part:
                raise RuntimeError("the browser closed the connection")
            head += part
        if b" 101 " not in head.split(b"\r\n", 1)[0]:
            raise RuntimeError("the browser refused the connection")
        self.sock.settimeout(None)
        self.lock = threading.Lock()
        self.next_id = 0
        self.answers = {}
        self.events = []
        self.asked = {}                 # the requests on the way: id -> address
        self.lost = []                  # the ones that failed: (time, address, the reason the browser gives)
        self.ready = threading.Condition()
        self.closed = False
        threading.Thread(target=self._read, daemon=True).start()

    def _exact(self, n):
        out = bytearray()
        while len(out) < n:
            part = self.sock.recv(min(65536, n - len(out)))
            if not part:
                raise OSError("closed")
            out += part
        return bytes(out)

    def _read(self):
        try:
            whole = b""
            while True:
                a, b = self._exact(2)
                size = b & 127
                if size == 126:
                    size = struct.unpack(">H", self._exact(2))[0]
                elif size == 127:
                    size = struct.unpack(">Q", self._exact(8))[0]
                data = self._exact(size)
                kind = a & 15
                if kind == 8:
                    break
                if kind == 9:
                    self._send(data, 10)
                    continue
                whole += data
                if not a & 128:
                    continue
                msg, whole = json.loads(whole.decode("utf-8")), b""
                with self.ready:
                    if "id" in msg:
                        self.answers[msg["id"]] = msg
                    elif msg.get("method") in ("Runtime.exceptionThrown", "Runtime.consoleAPICalled", "Inspector.targetCrashed"):
                        self.events.append(msg)
                    elif str(msg.get("method")).startswith("Network."):
                        self._request(msg["method"][8:], msg["params"])
                    self.ready.notify_all()
        except (OSError, ValueError):
            pass
        with self.ready:
            self.closed = True
            self.ready.notify_all()

    def _request(self, what, about):
        if what == "requestWillBeSent":
            self.asked[about["requestId"]] = "%s %s" % (about["request"]["method"], about["request"]["url"][:200])
        elif what in ("loadingFinished", "loadingFailed"):
            address = self.asked.pop(about["requestId"], "?")
            if what == "loadingFailed" and not about.get("canceled"):
                self.lost.append((time.strftime("%H:%M:%S"), address, about.get("errorText")))

    def _send(self, data, kind=1):
        mask = os.urandom(4)
        n = len(data)
        head = bytes([128 | kind])
        head += bytes([128 | n]) if n < 126 else bytes([254]) + struct.pack(">H", n) if n < 65536 else bytes([255]) + struct.pack(">Q", n)
        body = bytearray(data)
        for i in range(4):
            body[i::4] = bytes(x ^ mask[i] for x in body[i::4])
        with self.lock:
            self.sock.sendall(head + mask + bytes(body))

    def call(self, method, params=None, session=None, timeout=60):
        with self.ready:
            self.next_id += 1
            me = self.next_id
        msg = {"id": me, "method": method, "params": params or {}}
        if session:
            msg["sessionId"] = session
        self._send(json.dumps(msg).encode("utf-8"))
        until = time.time() + timeout
        with self.ready:
            while me not in self.answers:
                left = until - time.time()
                if self.closed:
                    raise RuntimeError("the browser closed")
                if left <= 0:
                    raise RuntimeError("no answer to %s in %d s" % (method, timeout))
                self.ready.wait(left)
            got = self.answers.pop(me)
        if "error" in got:
            raise RuntimeError("%s: %s" % (method, got["error"].get("message")))
        return got["result"]

    def close(self):
        try:
            self.sock.close()
        except OSError:
            pass


# ---------------------------------------------------------------------------  the processes (Windows)

class _Memory(ctypes.Structure):
    _fields_ = [("cb", ctypes.c_uint32), ("faults", ctypes.c_uint32)] + [(n, ctypes.c_size_t) for n in (
        "peak_working", "working", "peak_paged", "paged", "peak_nonpaged", "nonpaged", "pagefile", "peak_pagefile", "private")]


_job = None


def end_with_us(p):
    """The program ends when this one does, also when a test fails in the middle or is stopped by force: nothing of a test stays open in the computer.
    (Windows: a job that ends its programs when its last handle closes; the ones a program opens are in it too)"""
    global _job
    if os.name != "nt":
        return p
    try:
        k = ctypes.WinDLL("kernel32", use_last_error=True)
        k.CreateJobObjectW.restype = ctypes.c_void_p
        if _job is None:
            _job = k.CreateJobObjectW(None, None)
            info = (ctypes.c_byte * 144)()                               # JOBOBJECT_EXTENDED_LIMIT_INFORMATION: LimitFlags is at 16
            ctypes.c_uint32.from_buffer(info, 16).value = 0x2000         # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
            k.SetInformationJobObject(ctypes.c_void_p(_job), 9, info, ctypes.sizeof(info))
        k.AssignProcessToJobObject(ctypes.c_void_p(_job), ctypes.c_void_p(int(p._handle)))
    except (OSError, AttributeError):
        pass
    return p


def process_use(pid):
    """(private MB, handles, CPU seconds) of a process, or None when it is gone or this is not Windows."""
    if os.name != "nt":
        return None
    k = ctypes.WinDLL("kernel32", use_last_error=True)
    k.OpenProcess.restype = ctypes.c_void_p
    k.CloseHandle.argtypes = [ctypes.c_void_p]
    k.K32GetProcessMemoryInfo.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_uint32]
    k.GetProcessHandleCount.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
    k.GetProcessTimes.argtypes = [ctypes.c_void_p] + [ctypes.c_void_p] * 4
    h = k.OpenProcess(0x1000, False, pid)
    if not h:
        return None
    try:
        m = _Memory()
        m.cb = ctypes.sizeof(m)
        n = ctypes.c_uint32()
        t = [ctypes.c_uint64() for _ in range(4)]
        if not k.K32GetProcessMemoryInfo(h, ctypes.byref(m), m.cb):
            return None
        k.GetProcessHandleCount(h, ctypes.byref(n))
        k.GetProcessTimes(h, *[ctypes.byref(x) for x in t])
        return m.private / MB, n.value, (t[2].value + t[3].value) / 1e7
    finally:
        k.CloseHandle(h)


def running(name):
    """Is a program with this name open (GTA, for example)."""
    if os.name != "nt":
        return False
    out = subprocess.run(["tasklist", "/fi", "imagename eq " + name, "/nh", "/fo", "csv"], stdout=subprocess.PIPE, creationflags=NO_WINDOW).stdout
    return name.lower().encode() in out.lower()


class _Process(ctypes.Structure):
    _fields_ = [("size", ctypes.c_uint32), ("usage", ctypes.c_uint32), ("pid", ctypes.c_uint32), ("heap", ctypes.c_size_t), ("module", ctypes.c_uint32),
                ("threads", ctypes.c_uint32), ("parent", ctypes.c_uint32), ("base", ctypes.c_long), ("flags", ctypes.c_uint32), ("exe", ctypes.c_wchar * 260)]


def programs():
    """{pid: name of the .exe} of everything that is open."""
    if os.name != "nt":
        return {}
    k = ctypes.WinDLL("kernel32", use_last_error=True)
    k.CreateToolhelp32Snapshot.restype = ctypes.c_void_p
    k.Process32FirstW.argtypes = k.Process32NextW.argtypes = [ctypes.c_void_p, ctypes.POINTER(_Process)]
    k.CloseHandle.argtypes = [ctypes.c_void_p]
    out, e = {}, _Process()
    e.size = ctypes.sizeof(e)
    snap = k.CreateToolhelp32Snapshot(2, 0)
    if not snap or snap == ctypes.c_void_p(-1).value:
        return out
    more = k.Process32FirstW(snap, ctypes.byref(e))
    while more:
        out[e.pid] = e.exe
        more = k.Process32NextW(snap, ctypes.byref(e))
    k.CloseHandle(snap)
    return out


# Games the user may have open: this one, the names the big engines give, and any other big program that fills a whole screen
GAMES = ("gta_sa.exe", "gta-sa.exe", "samp.exe")
GAME_ENDS = ("-win64-shipping.exe", "-win32-shipping.exe", "-wingdk-shipping.exe")
# (they have the name of a game and are only the overlay of a store, open together with the store)
OVERLAYS = ("eosoverlayrenderer-",)
# (these fill the screen too: the desktop, a video, a presentation, a call)
NOT_GAMES = ("explorer.exe", "lockapp.exe", "searchhost.exe", "applicationframehost.exe", "shellexperiencehost.exe", "chrome.exe", "msedge.exe", "firefox.exe", "brave.exe",
             "opera.exe", "vivaldi.exe", "discord.exe", "code.exe", "claude.exe", "vlc.exe", "mpv.exe", "mpc-hc.exe", "mpc-hc64.exe", "mpc-be64.exe", "potplayermini64.exe",
             "microsoft.media.player.exe", "video.ui.exe", "powerpnt.exe", "obs64.exe", "teams.exe", "ms-teams.exe", "zoom.exe", "sa map studio.exe", "sa-map-studio.exe")


def is_game(name, fills=False, mb=0):
    """By its name, or because it fills the screen (fills) and is big (mb): a small one, as the one that takes a picture of the screen, only does it for a moment."""
    low = name.lower()
    if low.startswith(OVERLAYS):
        return False
    return low in GAMES or low.endswith(GAME_ENDS) or (fills and mb > 300 and low not in NOT_GAMES)


def in_front():
    """(pid, does it fill its whole screen, the task bar too) of the window in front. A maximized one is not taken as filling it, though it does where the
    task bar hides itself: it is a program like any other, and a game in full screen is not maximized."""
    u = ctypes.WinDLL("user32", use_last_error=True)
    u.GetForegroundWindow.restype = u.MonitorFromWindow.restype = ctypes.c_void_p
    u.GetWindowRect.argtypes = u.GetMonitorInfoW.argtypes = u.GetWindowThreadProcessId.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
    u.MonitorFromWindow.argtypes = [ctypes.c_void_p, ctypes.c_uint32]
    u.IsZoomed.argtypes = [ctypes.c_void_p]
    w = u.GetForegroundWindow()
    box, screen, pid = (ctypes.c_long * 4)(), (ctypes.c_long * 10)(40), ctypes.c_uint32()
    if not w or not u.GetWindowRect(w, box) or not u.GetMonitorInfoW(u.MonitorFromWindow(w, 2), screen):
        return 0, False
    u.GetWindowThreadProcessId(w, ctypes.byref(pid))
    return pid.value, not u.IsZoomed(w) and box[0] <= screen[1] and box[1] <= screen[2] and box[2] >= screen[3] and box[3] >= screen[4]


def game_open():
    """The game that is open now, or ''. With one open nothing is measured: it takes the processor and the card, and the test takes them from it."""
    if os.name != "nt":
        return ""
    open_now = programs()
    for name in open_now.values():
        if is_game(name):
            return name
    pid, fills = in_front()
    name = open_now.get(pid, "")
    return name if fills and name and is_game(name, True, (process_use(pid) or (1000,))[0]) else ""


def find_browser(path=None):
    """The browser that opens the page: Edge has the same engine as the window of the program (WebView2)."""
    if path:
        return path
    for var in ("ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"):
        for tail in (r"Microsoft\Edge\Application\msedge.exe", r"Google\Chrome\Application\chrome.exe"):
            full = os.path.join(os.environ.get(var) or "", tail)
            if os.path.isfile(full):
                return full
    raise SystemExit("No Edge or Chrome found: give the path with --browser.")


def folder_size(path):
    """(MB, files) of a folder."""
    size = files = 0
    for base, _dirs, names in os.walk(path):
        for n in names:
            try:
                size += os.path.getsize(os.path.join(base, n))
                files += 1
            except OSError:
                pass
    return size / MB, files


# ---------------------------------------------------------------------------  what counts in the page

# Runs before the code of the editor: counts what is started and not ended, and how often the page asks for a frame
COUNTERS = r"""
(() => {
  const L = window.__lab = { intervals: new Map(), workers: new Set(), urls: new Set(), audio: new Set(), frames: 0, ticks: 0, draws: 0, errors: [] };
  const where = () => (new Error().stack || '').split('\n').slice(2, 5).map(s => (s.match(/js\/[^)]*/) || [''])[0]).filter(Boolean).join(' < ');
  const si = window.setInterval, ci = window.clearInterval, ct = window.clearTimeout, raf = window.requestAnimationFrame;
  window.setInterval = function (f, ms, ...a) { const id = si.call(window, typeof f === 'function' ? (...x) => { L.ticks++; return f(...x); } : f, ms, ...a); L.intervals.set(id, ms + ' ms ' + where()); return id; };
  window.clearInterval = function (id) { L.intervals.delete(id); return ci.call(window, id); };
  window.clearTimeout = function (id) { L.intervals.delete(id); return ct.call(window, id); };
  window.requestAnimationFrame = function (f) { return raf.call(window, (t) => { L.frames++; return f(t); }); };
  const W = window.Worker;
  window.Worker = class extends W { constructor(...a) { super(...a); L.workers.add(this); this.__from = where(); } terminate() { L.workers.delete(this); return super.terminate(); } };
  const cu = URL.createObjectURL, ru = URL.revokeObjectURL;
  URL.createObjectURL = function (b) { const u = cu.call(URL, b); L.urls.add(u); return u; };
  URL.revokeObjectURL = function (u) { L.urls.delete(u); return ru.call(URL, u); };
  const A = window.AudioContext;
  if (A) window.AudioContext = class extends A { constructor(...a) { super(...a); L.audio.add(this); } close() { L.audio.delete(this); return super.close(); } };
  window.addEventListener('error', (e) => L.errors.push(String(e.message)));
  window.addEventListener('unhandledrejection', (e) => L.errors.push(String(e.reason?.message || e.reason)));
})();
"""


class Lab:
    """The editor open in a browser of its own. mode: 'mp' or 'sp'."""

    def __init__(self, mode="mp", gta=None, browser=None, port=0, size=(1280, 800), software=False, log=None):
        self.mode, self.gta, self.size = mode, gta, size
        self.exe = find_browser(browser)
        self.software = software
        self.log = log or (lambda *_: None)
        self.base = os.path.join(WORK, "sa-map-studio")
        self.user_dir = os.path.join(WORK, "browser-%d" % os.getpid())
        self.server = self.browser = self.cdp = None
        self.pids = set()
        self.game, self.over = "", threading.Event()
        self.port = port or self._free_port()
        self.url = "http://127.0.0.1:%d/" % self.port
        self.web = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))   # (the page gives the cookie the API asks for)

    @staticmethod
    def _free_port():
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            return s.getsockname()[1]

    # -- the server
    def start_server(self, projects=()):
        """serve.py with only the projects given: [(name, data)]. The pictures made from the game are kept from the last run."""
        data = os.path.join(self.base, "data")
        for d in ("projects", "exported", "singleplayer"):
            shutil.rmtree(os.path.join(self.base, d), ignore_errors=True)
        for n in (os.listdir(data) if os.path.isdir(data) else []):
            if n != "cache":
                full = os.path.join(data, n)
                shutil.rmtree(full, ignore_errors=True) if os.path.isdir(full) else os.remove(full)
        folder = os.path.join(self.base, "projects", "singleplayer" if self.mode == "sp" else "multiplayer")
        os.makedirs(folder, exist_ok=True)
        for name, project in projects:
            with open(os.path.join(folder, name + ".json"), "w", encoding="utf-8") as f:
                json.dump(dict(project, name=name), f, ensure_ascii=False)
        env = dict(os.environ, SAMAP_BASE_DIR=self.base, SAMAP_TEST_BIND="127.0.0.1", SAMAP_UPDATE_API="http://127.0.0.1:9/", PYTHONIOENCODING="utf-8")
        self.server_log = open(os.path.join(WORK, "server.log"), "wb")
        self.server = end_with_us(subprocess.Popen([sys.executable, os.path.join(ROOT, "serve.py"), "--no-browser", "--port", str(self.port)] + (["--gta", self.gta] if self.gta else []),
                                                   cwd=ROOT, env=env, stdout=self.server_log, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, creationflags=NO_WINDOW))
        until = time.time() + 30
        cfg = None
        while cfg is None:
            if self.server.poll() is not None or time.time() > until:
                raise RuntimeError("serve.py did not start: see " + os.path.join(WORK, "server.log"))
            try:
                self.web.open(self.url, timeout=5).read()
                cfg = self.api("/api/config")
            except OSError:
                time.sleep(0.1)
        if os.path.normcase(os.path.abspath(cfg["folders"]["data"])) != os.path.normcase(os.path.abspath(data)):
            raise RuntimeError("the port answers with the data folder of another editor")   # (never test on the editor of the user)
        gta = self.gta or cfg.get("detectedPath") or ""
        got = self.api("/api/config", {"gtaPath": gta})
        if not got.get("ok"):
            raise SystemExit("GTA San Andreas not found (%s): give its folder with --gta." % gta)
        self.gta = gta

    def api(self, path, body=None, method=None, timeout=30):
        data = None if body is None else body if isinstance(body, bytes) else json.dumps(body).encode("utf-8")
        req = urllib.request.Request(self.url.rstrip("/") + path, data=data, method=method or ("POST" if data is not None else "GET"),
                                     headers={"Content-Type": "application/json", "Origin": self.url.rstrip("/")})
        try:
            with self.web.open(req, timeout=timeout) as r:
                raw = r.read()
        except urllib.error.HTTPError as e:
            raw = e.read()
        try:
            return json.loads(raw.decode("utf-8"))
        except ValueError:
            return raw

    # -- the browser
    def start_browser(self):
        shutil.rmtree(self.user_dir, ignore_errors=True)
        for n in os.listdir(WORK):                                       # (the folder of a test that was stopped by force)
            if n.startswith("browser-") and n[8:].isdigit() and not process_use(int(n[8:])):
                shutil.rmtree(os.path.join(WORK, n), ignore_errors=True)
        os.makedirs(self.user_dir)
        args = [self.exe, "--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + self.user_dir, "--window-size=%d,%d" % self.size,
                JS_FLAGS, "--enable-precise-memory-info", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync",
                "--disable-background-networking", "--disable-component-update", "--mute-audio", "--hide-scrollbars",
                "--disable-features=Translate,MediaRouter,OptimizationHints,msEdgeSidebarV2", "--disk-cache-size=104857600"]
        args += ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] if self.software else ["--use-angle=d3d11", "--ignore-gpu-blocklist"]
        self.browser = end_with_us(subprocess.Popen(args + ["about:blank"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL, creationflags=NO_WINDOW))
        note = os.path.join(self.user_dir, "DevToolsActivePort")
        until = time.time() + 30
        while True:
            try:
                with open(note) as f:
                    port, path = f.read().split("\n")[:2]
                break
            except (OSError, ValueError):
                if time.time() > until:
                    raise RuntimeError("the browser did not open")
                time.sleep(0.1)
        self.cdp = Cdp("ws://127.0.0.1:%s%s" % (port, path))
        target = [t for t in self.cdp.call("Target.getTargets")["targetInfos"] if t["type"] == "page"][0]["targetId"]
        self.tab = self.cdp.call("Target.attachToTarget", {"targetId": target, "flatten": True})["sessionId"]
        for d in ("Page", "Runtime", "Performance", "HeapProfiler"):
            self.page(d + ".enable")
        self.page("Network.enable", {"maxTotalBufferSize": 0, "maxResourceBufferSize": 0})      # (only to know why a request failed: see lost_requests)
        self.page("Page.addScriptToEvaluateOnNewDocument", {"source": COUNTERS})
        self.cdp.call("Browser.setDownloadBehavior", {"behavior": "deny"})            # (the photos of the test are not saved anywhere)
        self.note_pids()

    def page(self, method, params=None, timeout=60):
        return self.cdp.call(method, params, self.tab, timeout)

    def minimize(self, away=True):
        """The window minimized as the user does it (the page knows it: document.hidden), or back."""
        w = self.page("Browser.getWindowForTarget")["windowId"]
        self.cdp.call("Browser.setWindowBounds", {"windowId": w, "bounds": {"windowState": "minimized" if away else "normal"}})
        time.sleep(1.0)

    def js(self, code, timeout=60):
        """Runs code in the page (the body of an async function) and gives what it returns."""
        got = self.page("Runtime.evaluate", {"expression": "(async () => {%s\n})()" % code, "awaitPromise": True, "returnByValue": True, "userGesture": True}, timeout)
        if "exceptionDetails" in got:
            d = got["exceptionDetails"]
            raise RuntimeError((d.get("exception") or {}).get("description") or d.get("text"))
        return got["result"].get("value")

    def wait(self, test, timeout=60, every=0.05, stop=False):
        """Waits for a JavaScript expression to be true; gives the seconds it took."""
        t0 = time.time()
        while not self.js("try { return !!(%s); } catch { return false; }" % test):
            wrong = [e["params"]["exceptionDetails"] for e in self.cdp.events if e["method"] == "Runtime.exceptionThrown"]
            if wrong and stop:                          # (an error in a module: the editor will never open)
                raise RuntimeError("%s (%s:%d)" % ((wrong[0].get("exception") or {}).get("description") or wrong[0]["text"], wrong[0].get("url"), wrong[0]["lineNumber"] + 1))
            if time.time() - t0 > timeout:
                raise RuntimeError("waited %d s for: %s" % (timeout, test))
            time.sleep(every)
        return time.time() - t0

    def open_editor(self, project=None):
        """Opens the page and enters the mode; gives the seconds until the editor is ready (the choice of the mode taken off)."""
        t0 = time.time()
        self.page("Page.navigate", {"url": self.url})
        self.wait("document.querySelector('#modeSelect') && !document.querySelector('#modeSelect').hidden && document.querySelector('#modeSelect [data-mode]').onclick", 60, stop=True)
        first = time.time() - t0
        if project:
            self.js("for (const k of ['lastProject', 'lastProjectSp']) localStorage.setItem('samap.' + k, JSON.stringify(%s));" % json.dumps(project))
        t0 = time.time()
        self.js("document.querySelector('#modeSelect [data-mode=\"%s\"]').click();" % self.mode)
        self.wait("window.samap && document.querySelector('#overlay').hidden", 600, stop=True)
        ready = time.time() - t0
        self.js(HELPERS)
        self.note_pids()
        return first, ready

    # -- the measures
    def note_pids(self):
        for p in self.cdp.call("SystemInfo.getProcessInfo")["processInfo"]:
            self.pids.add(p["id"])

    def processes(self):
        """{type: (private MB, CPU seconds)} of the browser (renderer: the page; GPU: the card) and of serve.py."""
        out = {}
        for p in self.cdp.call("SystemInfo.getProcessInfo")["processInfo"]:
            self.pids.add(p["id"])
            use = process_use(p["id"])
            kind = {"browser": "browser", "renderer": "page", "GPU": "gpu"}.get(p["type"], "other")
            mb, cpu = out.get(kind, (0.0, 0.0))
            out[kind] = (mb + (use[0] if use else 0), cpu + p["cpuTime"])
        use = process_use(self.server.pid)
        if use:
            out["server"] = (use[0], use[2])
        return out

    def collect(self):
        for _ in range(2):
            self.page("HeapProfiler.collectGarbage", timeout=120)
            time.sleep(0.08)

    def counts(self):
        """What is alive after the garbage was collected."""
        self.collect()
        heap = self.page("Runtime.getHeapUsage")
        m = {x["name"]: x["value"] for x in self.page("Performance.getMetrics")["metrics"]}
        c = self.js("const r = app.vp.renderer, L = window.__lab; return { geometries: r.info.memory.geometries, textures: r.info.memory.textures, programs: r.info.programs.length, "
                    "dom: document.getElementsByTagName('*').length, timers: L.intervals.size, workers: L.workers.size, urls: L.urls.size, audio: L.audio.size, models: app.editor.models.ready.size };")
        c.update(js=heap["usedSize"] / MB, buffers=(heap.get("backingStorageSize") or 0) / MB, listeners=m.get("JSEventListeners", 0), nodes=m.get("Nodes", 0))
        return c

    def cpu(self, seconds):
        """The share of one core used by each process in the next seconds, with the frames and the draws of the page."""
        look = "const L = window.__lab, r = app.vp.renderer; return [L.frames, L.ticks, r.info.render.frame, performance.now()];"
        m0 = {x["name"]: x["value"] for x in self.page("Performance.getMetrics")["metrics"]}
        a, fa = self.processes(), self.js(look)
        time.sleep(seconds)
        b, fb = self.processes(), self.js(look)
        m1 = {x["name"]: x["value"] for x in self.page("Performance.getMetrics")["metrics"]}
        dt = (fb[3] - fa[3]) / 1000.0
        out = {k: round((b[k][1] - a[k][1]) / dt * 100, 1) for k in b if k in a}
        out["total"] = round(sum(out.values()), 1)
        out["draws"] = round((fb[2] - fa[2]) / dt, 1)
        out["frames"] = round((fb[0] - fa[0]) / dt, 1)
        out["ticks"] = round((fb[1] - fa[1]) / dt, 1)
        out["script"] = round((m1["ScriptDuration"] - m0["ScriptDuration"]) / dt * 100, 1)
        return out

    def profile(self, seconds, top=25):
        """Where the CPU of the page goes: [(share of one core in %, function, file:line)], the ones that take most first."""
        self.page("Profiler.enable")
        self.page("Profiler.setSamplingInterval", {"interval": 250})
        self.page("Profiler.start")
        time.sleep(seconds)
        got = self.page("Profiler.stop", timeout=120)["profile"]
        nodes = {n["id"]: n for n in got["nodes"]}
        own, span = {}, got["endTime"] - got["startTime"]
        for i, us in zip(got["samples"], got["timeDeltas"]):
            own[i] = own.get(i, 0) + us
        up = {c: n["id"] for n in got["nodes"] for c in n.get("children", ())}
        name = lambda i: (nodes[i]["callFrame"]["functionName"] or "(anonymous)", "%s:%d" % (nodes[i]["callFrame"]["url"].split("/js/")[-1], nodes[i]["callFrame"]["lineNumber"] + 1))
        alone, whole = {}, {}
        for i, us in own.items():
            alone[name(i)] = alone.get(name(i), 0) + us
            seen = set()
            while i is not None:                       # (what a function calls counts for it too, once)
                if name(i) not in seen:
                    seen.add(name(i))
                    whole[name(i)] = whole.get(name(i), 0) + us
                i = up.get(i)
        rows = lambda d: [(round(us * 100.0 / span, 2),) + k for k, us in sorted(d.items(), key=lambda x: -x[1])[:top]]
        return rows(alone), rows(whole)

    def errors(self):
        return self.js("return window.__lab.errors.splice(0);")

    def lost_requests(self):
        """What is known about the requests that failed: the reason of the browser, and how the server is."""
        out = ["%s  %s  %s" % x for x in self.cdp.lost[-5:]] or ["the browser tells of no request that failed"]
        if self.server.poll() is not None:
            out.append("the server closed with the code %s" % self.server.returncode)
        else:
            t0 = time.time()
            try:
                self.api("/api/config")
                out.append("the server is answering now (%d ms)" % ((time.time() - t0) * 1000))
            except OSError as e:
                out.append("the server does not answer: %r" % e)
        try:
            table = subprocess.run(["netstat", "-an"], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, creationflags=NO_WINDOW, timeout=20).stdout
            out.append("%d connections waiting to end" % table.count(b"TIME_WAIT"))
        except (OSError, subprocess.SubprocessError):
            pass
        with open(os.path.join(WORK, "server.log"), "rb") as f:
            out += ["log: " + x for x in f.read().decode("utf-8", "replace").splitlines()[-6:] if x.startswith("[") or "rror" in x or "arning" in x]
        return out

    # -- the end
    def watch(self, every=15):
        """Looks for a game that opens in the middle of the test, and then ends the browser and the server at once: `game` has its name."""
        def look():
            while not self.over.wait(every):
                self.game = self.game or game_open()
                if self.game:
                    for p in (self.browser, self.server):
                        if p:
                            p.kill()
                    return
        self.over.clear()
        threading.Thread(target=look, daemon=True).start()

    def close(self):
        self.over.set()
        try:
            if self.cdp:
                self.note_pids()
                self.cdp.call("Browser.close", timeout=5)
        except (RuntimeError, OSError):
            pass
        if self.cdp:
            self.cdp.close()
        for p in (self.browser, self.server):
            if p and p is self.server:
                p.terminate()
            try:
                if p:
                    p.wait(8)
            except subprocess.TimeoutExpired:
                p.kill()
        # (a child of the browser that stayed: only the ones that said they were of this browser, and still are)
        if os.name == "nt":
            for pid in self.pids:
                got = subprocess.run(["tasklist", "/fi", "pid eq %d" % pid, "/nh", "/fo", "csv"], stdout=subprocess.PIPE, creationflags=NO_WINDOW).stdout.lower() if process_use(pid) else b""
                if os.path.basename(self.exe).lower().encode() in got:
                    subprocess.run(["taskkill", "/f", "/pid", str(pid)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=NO_WINDOW)
        if getattr(self, "server_log", None):
            self.server_log.close()
        for _ in range(20):
            shutil.rmtree(self.user_dir, ignore_errors=True)
            if not os.path.isdir(self.user_dir):
                break
            time.sleep(0.25)
        self.server = self.browser = self.cdp = None


# Small tools of the tests in the page
HELPERS = r"""
window.lab = {
  wait: (ms) => new Promise(r => setTimeout(r, ms)),
  $: (s) => document.querySelector(s), $$: (s) => [...document.querySelectorAll(s)],
  async until(f, ms = 20000) { const t0 = performance.now(); while (!f()) { if (performance.now() - t0 > ms) throw new Error('waited too long: ' + String(f).slice(0, 120)); await this.wait(30); } },
  async press(id, ms = 250) { const b = this.$(id); if (!b) throw new Error('no ' + id); b.click(); await this.wait(ms); },
  shut() { for (const d of this.$$('dialog[open]')) d.close(); },
  // everything around the camera has been read
  async still(ms = 20000) { const s = app.streamer, m = app.models; let ok = 0; const t0 = performance.now(); while (ok < 4) { ok = !s.loading && !(s.stats.pending > 0) && !m.uploads.length ? ok + 1 : 0; if (performance.now() - t0 > ms) return false; await this.wait(100); } return true; },
  async cam(x, y, z, yaw = 0, pitch = -0.3) { const V = app.vp.camera.position.constructor; app.vp.fly.setPose(new V(x, y, z), yaw, pitch); app.streamer.invalidate(); app.vp.requestRender(); await this.wait(60); },
};
return true;
"""
