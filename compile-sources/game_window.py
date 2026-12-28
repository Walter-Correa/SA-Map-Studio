# SPDX-License-Identifier: MPL-2.0
"""The GTA San Andreas a test opens in a window: in front, for the user ("Open in a window"), or out of sight, for the AI alone (the background test).

Nothing is written in the folder of the game: what changes is the memory of the game that was opened, and only the gta_sa.exe 1.0 US is known well enough for
it. The game is stopped at its first instruction, with its DLLs already in place; there it gets the changes, and the samp.dll in the Multiplayer. In the
background test it also
  - has a window that never comes to the front, takes no click and is not in the taskbar, in the last pixel of the screen (it only draws while a part of it is on one);
  - hears nothing of the user: their mouse, keyboard and joystick stay with them, and the buttons and keys it sees are the ones of the page (PAD, KEYS);
  - makes no sound. The mute of Windows is not used: Windows keeps it for the program, and the game of the user would stay mute if the computer went off in the middle;
  - opens no box on the screen: what a message of it says is kept (words), as an error of the test;
  - closes with the editor, even when that one is closed by force (a job of Windows).
take_over() gives all of it back, and the game goes on in front, as one the user opened; put_away() takes it out of sight again, when the user gives it back.

What the AI sees of it is read from its memory, the same in the Singleplayer and in the Multiplayer (see), and from its window, covered as it is (picture). For
a view of a place, the game itself does what a script would (_run): the camera goes there (look_from), and the player with it, for the map around to be there (put).
"""
import ctypes
import contextlib
import filecmp
import json
import math
import os
import re
import shutil
import struct
import subprocess
import sys
import threading
import time

BAD_EXE = "O gta_sa.exe dessa pasta não é o 1.0 US, o único que abre em janela ou em segundo plano."
TEST_MOD = "SA Map Studio test"  # modloader/SA Map Studio test/: the mod of a test out of sight, apart from the installed ones
ASIDE = " (before the test of SA Map Studio)"  # next to the cache of the models of the SA-MP: what was in it before the test (keep_files)
NOT_READY = "Não consegui preparar o jogo para abrir em janela."

# What the 1.0 US has at each place, and what goes there. The size of the window is written apart (SIZE_AT)
SIZE_AT = {0x619612: 640, 0x61961C: 480}
WINDOW = {0x74629A: (b"\x75", b"\xEB"), 0x8D6220: (b"\xFF" * 4, b"\0" * 4),                       # the first video mode, which is the one in a window
          0x745C70: (b"\x8B", b"\xC3"),                                                            # and the menu does not change it
          0x748C7C: (b"\x20\x62\x8D\0", b"\x20\x68\xBA\0")}                                       # what gta_sa.set says of it stays there for the next time
NO_PAUSE = 0x53BC78                                                                                # 1: it opens its pause menu when it is not the window in front any more
UNSEEN = {0x747FB6: (b"\0", b"\1"), 0x74805A: (b"\0", b"\1"), NO_PAUSE: (b"\1", b"\0"),            # goes on without being the window in front
          0x53F3C0: (b"\x83", b"\xC3"),                                                            # does not read the mouse
          0x5909AB: (b"\xC8", b"\1"), 0x590A1E: (b"\x32", b"\1"), 0x590908: (b"\x32", b"\1"),        # each title is 300 pictures long, and out of sight a picture
          0x590370: (b"\x83", b"\xC3")}                                                            # takes longer: one is enough, and none of the loading screen
VOLUMES = (0x4D7E10, 0x4EECF7, 0x4EEDC5, 0x4EEE43, 0x4F1094, 0x4F1DBA, 0x4F214E)                   # each one: call FTOL, before IDirectSoundBuffer::SetVolume
FTOL = 0x821B40
PAD_AT, PAD_WAS, PAD_BACK = 0x541C49, b"\x8D\xAB\xA8\0\0\0\x55", 0x541C50                          # in CPad::Update: lea ebp, [ebx+A8h]; push ebp
MENU_AT, TITLE = 0x748C9A, 0x590990                                                                # in WinMain, just before the menu: call the last title
PAD0 = 0xB73458                                                                                    # the pad of the player
IN_FRONT, MENU_NEXT, MENU = 0x8D621C, 0xBA677B, 0xBA67A4                                           # is its window the one in front? (0: it stands still); its pause menu opens; is open
CREATE_WINDOW, TIME_NOW, SLEEP = 0x8582E8, 0x858310, 0x8580C4                                      # its imports: CreateWindowExA, timeGetTime, Sleep
WINDOW_PTR = 0xC17054                                                                              # -> its window
STATE, PLAYER, PICTURES = 0xC8D4C0, 0xB6F5F0, 0xB7CB4C                                             # 9: playing; the ped of the player; how many pictures it drew
CAMERA, CAM_PLACE, CAM_AIM, CAM_BACK = 0xB6F028, 0x50BEC0, 0x50C8B0, 0x50BAB0                      # its camera; what the script commands 015F, 0160 and 02EB call
TELEPORT, LOAD_COLLISION, LOAD_SCENE = 0x5E4110, 0x40ED80, 0x40EB70                                # CPed::Teleport; CStreaming::LoadSceneCollision and LoadScene
SIGHT, NOT_THIS = 0x56BA00, 0xB7CD68                                                                # CWorld::ProcessLineOfSight, and the thing it does not see
LOADING, INTERIOR, DRAWN_BY = 0x8E4CB8, 0xB72914, 0xC1703C                                         # models it still waits for; the interior in sight; the camera of RenderWare
HUDS = (0x58FAE0, 0x58D490)                                                                        # CHud::Draw and DrawAfterFade: what is over the map on the screen

# The page of ours in the memory of the game
PAD, PAD_ON, FRAME_MS, LAST, SONGS, RUN, BOXES, REAL, FAULT, KEYS = 0x00, 0x40, 0x44, 0x48, 0x4C, 0x50, 0x54, 0x80, 0xA0, 0x100
FAULT_MS = 700                                                                                     # how long a crash waits (serve.py looks every 250 ms)
CODE, SONG_CODE, HOOKS, RUN_CODE, RUN_DATA, ANSWERS, BOX = 0x200, 0xA00, 0xA80, 0xB00, 0xE00, 0xF00, 0x1000
PAGE, BOX_SIZE = 0x2000, 0x400
RAYS, RAY = 600, 0x4C               # lines in one time (lines), and the bytes of each: from, to, the thing it met, where, and the thing it goes through
FRAME, FRAME_SLOW = 33, 250         # ms: 30 pictures a second, and 4 while another game has the screen
SIZES = ((1600, 900), (1280, 720), (1024, 576), (800, 600))
WINDOWS = sys.platform == "win32"



def alike(a, b):
    """Are two small pictures of _taken the same one, but for what moves by itself (who stands there breathes, the water, the clouds)?"""
    return bool(a and b and len(a) == len(b)) and sum(abs(x - y) for x, y in zip(a[54:], b[54:])) < 3 * (len(a) - 54)


class GameError(Exception):
    """The game cannot be opened this way (the text is for the user)."""


def _api():
    from ctypes import wintypes as w
    k, u, p, nt = ctypes.WinDLL("kernel32", use_last_error=True), ctypes.WinDLL("user32"), ctypes.WinDLL("psapi"), ctypes.WinDLL("ntdll")
    ptr, size = ctypes.c_void_p, ctypes.c_size_t
    k.VirtualAllocEx.restype, k.VirtualAllocEx.argtypes = ptr, (w.HANDLE, ptr, size, w.DWORD, w.DWORD)
    k.VirtualProtectEx.argtypes = (w.HANDLE, ptr, size, w.DWORD, ctypes.POINTER(w.DWORD))
    k.WriteProcessMemory.argtypes = k.ReadProcessMemory.argtypes = (w.HANDLE, ptr, ptr, size, ptr)
    k.CreateRemoteThread.restype, k.CreateRemoteThread.argtypes = w.HANDLE, (w.HANDLE, ptr, size, ptr, ptr, w.DWORD, ptr)
    k.WaitForSingleObject.argtypes, k.GetExitCodeThread.argtypes = (w.HANDLE, w.DWORD), (w.HANDLE, ctypes.POINTER(w.DWORD))
    k.CreateToolhelp32Snapshot.restype, k.OpenThread.restype, k.CreateJobObjectW.restype = w.HANDLE, w.HANDLE, w.HANDLE
    k.CreateJobObjectW.argtypes = (ptr, w.LPCWSTR)
    k.AssignProcessToJobObject.argtypes, k.SetInformationJobObject.argtypes = (w.HANDLE, w.HANDLE), (w.HANDLE, ctypes.c_int, ptr, w.DWORD)
    for f in (k.Thread32First, k.Thread32Next, k.Wow64GetThreadContext):
        f.argtypes = (w.HANDLE, ptr)
    for f in (k.CloseHandle, k.SuspendThread, k.ResumeThread, nt.NtSuspendProcess, nt.NtResumeProcess):
        f.argtypes = (w.HANDLE,)
    k.SetPriorityClass.argtypes = (w.HANDLE, w.DWORD)
    p.EnumProcessModulesEx.argtypes = (w.HANDLE, ptr, w.DWORD, ctypes.POINTER(w.DWORD), w.DWORD)
    p.GetModuleBaseNameW.argtypes = (w.HANDLE, ptr, w.LPWSTR, w.DWORD)
    u.SetWindowPos.argtypes = (w.HWND, w.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, w.UINT)
    u.PostMessageW.argtypes = (w.HWND, w.UINT, w.WPARAM, w.LPARAM)
    u.GetForegroundWindow.restype = w.HWND
    return k, u, p, nt


# Programs that fill the screen and are no game: Windows itself, the browsers, the players of videos, the slides
NOT_GAMES = {"explorer", "searchhost", "startmenuexperiencehost", "shellexperiencehost", "lockapp", "logonui", "applicationframehost", "snippingtool", "screenclippinghost", "screensketch", "chrome",
             "msedge", "msedgewebview2", "firefox", "opera", "brave", "vivaldi", "iexplore", "vlc", "mpc-hc", "mpc-hc64", "mpc-be", "mpc-be64", "potplayer", "potplayermini64", "mpv", "wmplayer",
             "powerpnt", "obs64", "claude", "code"}


def program_of(pid):
    """The name of the program of a process, without its folder ('': it closed, or Windows does not tell)."""
    from ctypes import wintypes as w
    k, name, size = ctypes.WinDLL("kernel32"), ctypes.create_unicode_buffer(600), w.DWORD(600)
    k.OpenProcess.restype = w.HANDLE
    h = k.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
    if h:
        try:
            k.QueryFullProcessImageNameW(w.HANDLE(h), 0, name, ctypes.byref(size))
        finally:
            k.CloseHandle(w.HANDLE(h))
    return os.path.basename(name.value).lower()


def programs():
    """The pids of what is running now, and nothing else of it."""
    pids, n = (ctypes.c_uint32 * 4096)(), ctypes.c_uint32()
    return set(pids[:n.value // 4]) if ctypes.WinDLL("kernel32").K32EnumProcesses(pids, ctypes.sizeof(pids), ctypes.byref(n)) else set()


def full_screen():
    """Does another game have the whole screen? Only the size of the window in use and the name of its program are looked at."""
    from ctypes import wintypes as w
    u = ctypes.WinDLL("user32")
    u.GetForegroundWindow.restype, u.MonitorFromWindow.restype = w.HWND, w.HANDLE
    hwnd, r, info, pid = u.GetForegroundWindow(), w.RECT(), (w.DWORD * 10)(40), w.DWORD()
    if not hwnd or u.IsZoomed(w.HWND(hwnd)) or not u.GetWindowRect(w.HWND(hwnd), ctypes.byref(r)) or not u.GetMonitorInfoW(w.HANDLE(u.MonitorFromWindow(w.HWND(hwnd), 2)), info):
        return False
    left, top, right, bottom = struct.unpack("<4i", bytes(info)[4:20])
    if r.left > left or r.top > top or r.right < right or r.bottom < bottom:
        return False
    u.GetWindowThreadProcessId(w.HWND(hwnd), ctypes.byref(pid))
    name = program_of(pid.value)
    return bool(name) and pid.value != os.getpid() and os.path.splitext(name)[0] not in NOT_GAMES


def ask_box(title, text, answers=True):
    """A question of Windows over everything, for the user who is not looking at the editor: True (yes), False (no) or None (neither). answers False: only a notice."""
    n = ctypes.WinDLL("user32").MessageBoxW(None, text, title, (0x23 if answers else 0x40) | 0x50000)  # YESNOCANCEL + question, or OK + information; SETFOREGROUND, TOPMOST
    return {6: True, 7: False}.get(n)


def pe32_export(path, func):
    """Address (RVA) of an exported function of a 32-bit DLL file, or the "DLL.Function" text when it is forwarded."""
    with open(path, "rb") as f:
        data = f.read()
    pe = struct.unpack_from("<I", data, 0x3C)[0]
    if data[pe:pe + 4] != b"PE\0\0" or struct.unpack_from("<H", data, pe + 4)[0] != 0x14C:
        raise ValueError("not a 32-bit DLL: " + path)
    nsect, opt_size = struct.unpack_from("<H", data, pe + 6)[0], struct.unpack_from("<H", data, pe + 20)[0]
    opt = pe + 24
    exp_rva, exp_size = struct.unpack_from("<II", data, opt + 96)  # first data directory of a PE32 optional header
    sects = [struct.unpack_from("<IIII", data, opt + opt_size + 40 * i + 8) for i in range(nsect)]

    def off(rva):
        for vsize, va, rawsize, raw in sects:
            if va <= rva < va + max(vsize, rawsize):
                return rva - va + raw
        raise ValueError("bad RVA")

    def text(rva):
        o = off(rva)
        return data[o:data.index(b"\0", o)].decode("ascii", "replace")
    d = off(exp_rva)
    _, nnames, afuncs, anames, aords = struct.unpack_from("<IIIII", data, d + 20)
    for i in range(nnames):
        if text(struct.unpack_from("<I", data, off(anames) + 4 * i)[0]) == func:
            ordinal = struct.unpack_from("<H", data, off(aords) + 2 * i)[0]
            rva = struct.unpack_from("<I", data, off(afuncs) + 4 * ordinal)[0]
            return text(rva) if exp_rva <= rva < exp_rva + exp_size else rva
    raise ValueError("%s not exported by %s" % (func, path))


def exe_entry(exe):
    """The address of the first instruction of a 32-bit program file (0: it is not one)."""
    try:
        with open(exe, "rb") as f:
            head = f.read(0x1000)
        pe = struct.unpack_from("<I", head, 0x3C)[0]
        if head[pe:pe + 4] != b"PE\0\0" or struct.unpack_from("<HH", head, pe + 4)[0] != 0x14C:
            return 0
        entry, base = struct.unpack_from("<I", head, pe + 24 + 16)[0], struct.unpack_from("<I", head, pe + 24 + 28)[0]
        return base + entry if base == 0x400000 else 0
    except (OSError, struct.error):
        return 0


def _dword(v):
    return struct.pack("<I", v & 0xFFFFFFFF)


def _jump(at, to, op=b"\xE9"):
    return op + struct.pack("<i", to - (at + 5))


class Game:
    """One gta_sa.exe opened in a window. behind: out of sight, for the AI alone. samp: the samp.dll to load (Multiplayer)."""

    def __init__(self, args, env=None, behind=False, samp=""):
        if not WINDOWS:
            raise GameError(BAD_EXE)
        self.k, self.u, self.p, self.nt = _api()
        self.behind, self.page, self.rays, self.undo, self.job, self.hwnd = behind, 0, 0, [], None, 0
        self.asked = self.hurry = False  # was it closed by the editor?; the user waits for it
        self.side = threading.Lock()  # which side its window is on: behind, or taken over by the user
        self.redo, self.bare = [], None  # what take_over() undid, and how its window was: put_away() does it again
        self.woke = -99.0  # when its window was last taken into the screen (_wake)
        self.folder, self.songs, self.lock, self.words, self.boxes = os.path.dirname(args[0]), False, threading.RLock(), [], 0
        entry = exe_entry(args[0])
        if not entry:
            raise GameError(BAD_EXE)
        self.logs = {f: _start(f) for f in user_files(self.folder) if f.lower().endswith(".log")} if behind else {}
        # (out of sight, no box of Windows when it crashes: a program has the error mode of the one that opens it)
        mode = self.k.SetErrorMode(3) if behind else 0  # SEM_FAILCRITICALERRORS, SEM_NOGPFAULTERRORBOX
        try:
            self.proc = subprocess.Popen(args, cwd=self.folder, env=env, creationflags=4)  # CREATE_SUSPENDED (an OSError is of the caller)
        finally:
            if behind:
                self.k.SetErrorMode(mode)
        self.h = int(self.proc._handle)
        try:
            self._prepare(entry, samp)
        except BaseException:
            self.kill()
            raise
        threading.Thread(target=self._place, args=(not samp,), daemon=True).start()

    # -----------------------------------------------------------------------  memory
    def peek(self, at, n):
        b = ctypes.create_string_buffer(n)
        return b.raw if self.k.ReadProcessMemory(self.h, at, b, n, None) else b""

    def number(self, at, fmt="<I"):
        b = self.peek(at, struct.calcsize(fmt))
        return struct.unpack(fmt, b)[0] if b else 0

    def poke(self, at, data):
        from ctypes import wintypes
        old = wintypes.DWORD()
        self.k.VirtualProtectEx(self.h, at, len(data), 0x40, ctypes.byref(old))
        if not self.k.WriteProcessMemory(self.h, at, bytes(data), len(data), None):
            raise GameError(NOT_READY)

    def change(self, at, data, back=True):
        """Writes over what is there; back: take_over() puts it back."""
        if back:
            self.undo.append((at, self.peek(at, len(data))))
        self.poke(at, data)

    def modules(self):
        from ctypes import wintypes
        arr, need, buf, out = (ctypes.c_void_p * 1024)(), wintypes.DWORD(), ctypes.create_unicode_buffer(260), {}
        if self.p.EnumProcessModulesEx(self.h, arr, ctypes.sizeof(arr), ctypes.byref(need), 1):  # LIST_MODULES_32BIT
            for m in arr[:min(1024, need.value // ctypes.sizeof(ctypes.c_void_p))]:
                if m and self.p.GetModuleBaseNameW(self.h, m, buf, 260):
                    out[buf.value.lower()] = m
        return out

    def export(self, dll, func, file="", hops=2):
        """The address of a function of a DLL in the game (0: it is not there)."""
        base = self.modules().get(dll)
        if not base:
            return 0
        root = os.environ.get("SystemRoot") or r"C:\Windows"
        for path in ([file] if file else [os.path.join(root, d, dll) for d in ("SysWOW64", "System32")]):
            try:
                rva = pe32_export(path, func)
            except (OSError, ValueError):
                continue
            if isinstance(rva, str):
                target, _, name = rva.partition(".")
                return self.export(target.lower() + ".dll", name, "", hops - 1) if hops else 0
            return base + rva
        return 0

    def call(self, func, arg=0, wait=15000):
        """Runs a function of one argument in the game, in a thread of its own; gives what it returned (None: it did not end)."""
        from ctypes import wintypes
        th = self.k.CreateRemoteThread(self.h, None, 0, func, arg, 0, None)
        if not th:
            return None
        try:
            code = wintypes.DWORD()
            if self.k.WaitForSingleObject(th, wait) or not self.k.GetExitCodeThread(th, ctypes.byref(code)):
                return None
            return code.value
        finally:
            self.k.CloseHandle(th)

    # -----------------------------------------------------------------------  before its first instruction
    def _thread(self):
        s = self.k.CreateToolhelp32Snapshot(4, 0)  # TH32CS_SNAPTHREAD
        e = (ctypes.c_uint32 * 7)()
        e[0] = 28
        try:
            more = self.k.Thread32First(s, e)
            while more:
                if e[3] == self.proc.pid:
                    return e[2]
                more = self.k.Thread32Next(s, e)
        finally:
            self.k.CloseHandle(s)
        return 0

    def _at(self, thread):
        """Where the thread is (its instruction)."""
        t = self.k.OpenThread(0x5A, False, thread)  # suspend and resume, get context, query
        if not t:
            return 0
        try:
            c = ctypes.create_string_buffer(716)  # WOW64_CONTEXT
            struct.pack_into("<I", c, 0, 0x10001)  # CONTEXT_CONTROL
            self.k.SuspendThread(t)
            ok = self.k.Wow64GetThreadContext(t, c)
            self.k.ResumeThread(t)
            return struct.unpack_from("<I", c, 184)[0] if ok else 0
        finally:
            self.k.CloseHandle(t)

    def _known(self):
        """Is it the 1.0 US, with nothing else in the places this changes?"""
        places = {at: was for at, (was, _now) in {**WINDOW, **UNSEEN}.items()}
        places.update({at: _dword(v) for at, v in SIZE_AT.items()})
        places.update({at: _jump(at, FTOL, b"\xE8") for at in VOLUMES})
        places[PAD_AT] = PAD_WAS
        places[MENU_AT] = _jump(MENU_AT, TITLE, b"\xE8")
        return all(self.peek(at, len(was)) == was for at, was in places.items())

    def _prepare(self, entry, samp):
        if not self._known():
            raise GameError(BAD_EXE)
        for at, v in zip(SIZE_AT, self._size()):
            self.change(at, _dword(v), False)
        for at, (_was, now) in WINDOW.items():
            self.change(at, now, False)
        if self.behind:
            self.job = self._tie()
        first = self.peek(entry, 2)
        self.poke(entry, b"\xEB\xFE")  # it waits there, going nowhere
        thread, end = self._thread(), time.time() + 20
        self.nt.NtResumeProcess(self.h)
        while self._at(thread) != entry:
            if time.time() > end or self.proc.poll() is not None:
                raise GameError(NOT_READY)
            time.sleep(0.002)
        if samp:
            self._load(samp)
        if self.behind:
            self._hide(bool(samp))
            self._silence()
            if samp:
                self._songs(os.path.basename(samp).lower())
        self.poke(entry, first)

    def _load(self, dll):
        start = self.export("kernel32.dll", "LoadLibraryW")
        path = os.path.abspath(dll).encode("utf-16-le") + b"\0\0"
        mem = self.k.VirtualAllocEx(self.h, None, len(path), 0x3000, 0x04)
        if not start or not mem:
            raise GameError("Não consegui carregar essa versão do SA-MP no jogo.")
        self.poke(mem, path)
        if not self.call(start, mem):
            raise GameError("Não consegui carregar essa versão do SA-MP no jogo.")

    def _tie(self):
        """A job of Windows that ends the game when the editor ends, however it ends."""
        job = self.k.CreateJobObjectW(None, None)
        if job and self._limit(job, 0x2000) and self.k.AssignProcessToJobObject(job, self.h):  # KILL_ON_JOB_CLOSE
            return job
        return None

    def _limit(self, job, flags):
        info = ctypes.create_string_buffer(144 if ctypes.sizeof(ctypes.c_void_p) == 8 else 112)  # JOBOBJECT_EXTENDED_LIMIT_INFORMATION
        struct.pack_into("<I", info, 16, flags)
        return self.k.SetInformationJobObject(job, 9, info, len(info))

    def _hide(self, samp=False):
        """The window out of sight, the user out of the game, and the pause that keeps it at 30 pictures a second."""
        page = self.page = self.k.VirtualAllocEx(self.h, None, PAGE, 0x3000, 0x40)
        if not page:
            raise GameError(NOT_READY)
        ref = lambda n: _dword(page + n)
        code, where = bytearray(), {}

        def add(name, data):
            where[name] = page + CODE + len(code)
            code.extend(data)
            code.extend(b"\xCC" * (-len(code) % 16))

        def one(n):  # does nothing, and says it was done (n: its arguments)
            return b"\xB8\1\0\0\0\xC2" + struct.pack("<H", n * 4)
        metrics = self.export("user32.dll", "GetSystemMetrics")
        real = {f: self.export("user32.dll", f) for f in ("SetWindowPos", "ShowWindow")}
        if not metrics or not all(real.values()):
            raise GameError(NOT_READY)
        for i, at in enumerate((self.number(CREATE_WINDOW), 0, 0, metrics)):
            self.poke(page + REAL + 4 * i, _dword(at))
        # It is made hidden, not in the taskbar (WS_EX_TOOLWINDOW) and not one that comes to the front (WS_EX_NOACTIVATE)
        add("create", b"\x81\x4C\x24\x04" + _dword(0x08000080) + b"\x81\x64\x24\x10" + _dword(0xEFFFFFFF) + b"\xFF\x25" + ref(REAL))
        # Shown behind all the others, from the last pixel of the screen on (GetSystemMetrics: the left and the width, the top and the height of all of them)
        last = lambda a, b: (b"\x6A" + bytes([a]) + b"\xFF\x15" + ref(REAL + 12) + b"\x8B\xF0" + b"\x6A" + bytes([b]) + b"\xFF\x15" + ref(REAL + 12) + b"\x8D\x44\x06\xFF")
        show = b"\x56\x57" + last(77, 79) + b"\x8B\xF8" + last(76, 78) + b"\x6A\x51\x6A\0\x6A\0\x57\x50\x6A\1\xFF\x74\x24\x24\xFF\x15" + ref(REAL + 4) + b"\x5F\x5E\xB8\1\0\0\0\xC2\x08\0"
        add("ShowWindow", b"\x83\x7C\x24\x08\0\x74" + bytes([len(show)]) + show + b"\xFF\x25" + ref(REAL + 8))
        # Whoever moves it: it stays behind, where it is, and nobody comes to the front
        add("SetWindowPos", b"\xC7\x44\x24\x08\1\0\0\0\x83\x4C\x24\x1C\x12\x83\x64\x24\x1C\xFB\xFF\x25" + ref(REAL + 4))
        key = b"\x8B\x44\x24\x04\x0F\xB6\xC0\x0F\xB6\x80" + ref(KEYS) + b"\xC1\xE0\x08\xC2\x04\0"
        for name, n in (("SetForegroundWindow", 1), ("SetActiveWindow", 1), ("SetFocus", 1), ("BringWindowToTop", 1), ("SwitchToThisWindow", 2), ("SetCursorPos", 2), ("ClipCursor", 1), ("SetCapture", 1)):
            add(name, one(n))
        add("GetAsyncKeyState", key)
        add("GetKeyState", key)
        add("GetKeyboardState", b"\x56\x57\x8B\x7C\x24\x0C\xBE" + ref(KEYS) + b"\xB9\x40\0\0\0\xF3\xA5\x5F\x5E" + one(1))
        # (the scripts of the CLEO only read a key when the game is the window in front)
        add("GetForegroundWindow", b"\xA1" + _dword(WINDOW_PTR) + b"\x85\xC0\x74\x02\x8B\0\xC3")
        # The pad of the player, once at each picture: waits until its time is over, and puts the buttons of the page in the place of the ones of the joystick
        wait = (b"\x60\x8B\x3D" + ref(FRAME_MS) + b"\x85\xFF\x74\x24\xFF\x15" + _dword(TIME_NOW) + b"\x2B\x05" + ref(LAST) + b"\x3B\xC7\x73\x09\x2B\xF8\x57\xFF\x15" + _dword(SLEEP)
                + b"\xFF\x15" + _dword(TIME_NOW) + b"\xA3" + ref(LAST) + b"\x61")
        mix = b"\x83\x3D" + ref(PAD_ON) + b"\0\x74\x12\xBE" + ref(PAD) + b"\x8D\xBB\xA8\0\0\0\xB9\x0C\0\0\0\xF3\xA5"
        # (and does what _run() asks, once)
        run = b"\x83\x3D" + ref(RUN) + b"\0\x74\x0F\x60\xFF\x15" + ref(RUN) + b"\x61\x83\x25" + ref(RUN) + b"\0"
        body = b"\x81\xFB" + _dword(PAD0) + b"\x75" + bytes([len(wait + run + mix)]) + wait + run + mix + PAD_WAS
        add("pad", body + _jump(page + CODE + len(code) + len(body), PAD_BACK))
        # Before the menu, the SA-MP has to say that its game begins: it looks for this moment every 5 ms, and the last title screen, which gave it the time,
        # is short here. If the menu came first, the game would stay paused under the SA-MP for good. (At most 200 looks)
        at = page + CODE + len(code)
        add("menu", _jump(at, TITLE, b"\xE8") + b"\x56\xBE\xC8\0\0\0" + b"\x83\x3D" + _dword(STATE) + b"\x07\x75\x0B\x6A\x05\xFF\x15" + _dword(SLEEP) + b"\x4E\x75\xEC"
            + b"\x6A\x14\xFF\x15" + _dword(SLEEP) + b"\x5E\xC3")
        # A message box: what it says is kept, and it is answered as if there was nothing to decide. A window that asks something is never shown
        self.poke(page + ANSWERS, bytes((1, 1, 5, 7, 7, 2, 11, 1)))  # of each kind of box: OK, OK, Ignore, No, No, Cancel, Continue
        for name, n, wide in (("MessageBoxA", 4, 0), ("MessageBoxW", 4, 1), ("MessageBoxExA", 5, 0), ("MessageBoxExW", 5, 1)):
            copy = (b"\x66\xAD\x66\x85\xC0\x74\x04\x66\xAB\xE2\xF5" if wide else b"\xAC\x84\xC0\x74\x03\xAA\xE2\xF8")
            add(name, b"\x56\x57\x8B\x74\x24\x10\xA1" + ref(BOXES) + b"\x83\xE0\x03\xC1\xE0\x0A\x8D\xB8" + ref(BOX) + b"\xB8" + _dword(1 + wide) + b"\xAB\xB9"
                + _dword((BOX_SIZE - 8) // (1 + wide)) + b"\x85\xF6\x74" + bytes([len(copy)]) + copy + b"\x33\xC0\x66\xAB\xF0\xFF\x05" + ref(BOXES)
                + b"\x5F\x5E\x8B\x4C\x24\x10\x83\xE1\x07\x0F\xB6\x81" + ref(ANSWERS) + b"\xC2" + struct.pack("<H", n * 4))
        for name in ("DialogBoxParamA", "DialogBoxParamW", "DialogBoxIndirectParamA", "DialogBoxIndirectParamW"):
            add(name, one(5))
        # A crash: its code, where, and what it was reaching for, with some time to be read; then it goes on to who looked after it before (_guard)
        add("crash", b"\x8B\x44\x24\x04\x8B\0\x8B\x08\x89\x0D" + ref(FAULT) + b"\x8B\x48\x0C\x89\x0D" + ref(FAULT + 4) + b"\x8B\x48\x18\x89\x0D" + ref(FAULT + 8)
            + b"\xA1" + ref(FAULT + 16) + b"\x85\xC0\x74\x07\x68" + _dword(FAULT_MS) + b"\xFF\xD0"
            + b"\xA1" + ref(FAULT + 12) + b"\x85\xC0\x74\x02\xFF\xE0\x33\xC0\xC2\x04\0")
        add("quiet", b"\xCC" * 16)  # (_silence writes it)
        if CODE + len(code) > SONG_CODE:
            raise GameError(NOT_READY)  # (never: the code is always the same)
        self.where, self.free = where, HOOKS
        self.poke(page + CODE, code)
        self.poke(page + PAD_ON, _dword(1))
        for at, (_was, now) in UNSEEN.items():
            self.change(at, now)
        self.change(PAD_AT, _jump(PAD_AT, where["pad"]) + b"\x90\x90")
        if samp:
            self.change(MENU_AT, _jump(MENU_AT, where["menu"], b"\xE8"))
        self.change(CREATE_WINDOW, _dword(where["create"]))
        for i, name in ((1, "SetWindowPos"), (2, "ShowWindow")):
            self.poke(page + REAL + 4 * i, _dword(self._hook(real[name], where[name])))
        for name in where:
            if name not in real and name[0].isupper():
                at = self.export("user32.dll", name)
                if at:
                    self.change(at, _jump(at, where[name]))
        self._work(True)

    def _hook(self, at, to):
        """The calls to `at` go to `to`; gives the address that still does what `at` did."""
        was = self.peek(at, 8)
        # (its first instructions, when they mean the same at another address)
        n = 6 if was[:2] == b"\xFF\x25" else 5 if was[:5] == b"\x8B\xFF\x55\x8B\xEC" else 0
        if not n:
            raise GameError(NOT_READY)
        copy = self.page + self.free
        self.free += 16
        self.poke(copy, was[:n] + _jump(copy + n, at + n))
        self.change(at, _jump(at, to))
        return copy

    def _silence(self):
        """No sound: every volume the game gives to one is the lowest."""
        at = self.where["quiet"]
        self.poke(at, _jump(at, FTOL, b"\xE8") + b"\xB8" + _dword(-10000) + b"\xC3")
        for v in VOLUMES:
            self.change(v, _jump(v, at, b"\xE8"))

    def _songs(self, user=""):
        """The songs and radios of the SA-MP and of the CLEO, which come from bass.dll: no volume either. user: the DLL that gives them the volume of the
        radio of the game now and then; what it asks for is kept, for take_over(). False: bass.dll is not there."""
        with self.lock:
            real = self.export("bass.dll", "BASS_SetConfig", os.path.join(self.folder, "bass.dll")) if self.behind else 0
            if not real:
                return False
            at = self.page + SONG_CODE
            give = b"\xFF\x74\x24\x04\x6A\x05"  # BASS_SetConfig(5, the volume): BASS_CONFIG_GVOL_STREAM
            self.poke(at, give + _jump(at + len(give), real, b"\xE8") + b"\xC2\4\0")
            self.poke(self.page + SONGS, _dword(10000))
            if user:
                base, wrap = self.modules().get(user, 0), at + 0x18
                keep = b"\x83\x7C\x24\4\5\x75\x0E\x8B\x44\x24\x08\xA3" + _dword(self.page + SONGS) + b"\x83\x64\x24\x08\0"
                self.poke(wrap, keep + _jump(wrap + len(keep), real))
                row = base + self.number(base + self.number(base + 0x3C) + 24 + 96 + 8)  # its imports: 20 bytes for each DLL
                while self.number(row + 12):
                    slot = base + self.number(row + 16)
                    while self.number(slot):
                        if self.number(slot) == real:
                            self.change(slot, _dword(wrap))
                        slot += 4
                    row += 20
            self.songs = self.call(at, 0) is not None
            return True

    def _work(self, behind):
        """Behind, it gives way to the other programs, but Windows does not slow it down for having no window in sight."""
        self.k.SetPriorityClass(self.h, 0x4000 if behind else 0x20)  # BELOW_NORMAL, NORMAL
        state = struct.pack("<3I", 1, 1 if behind else 0, 0)  # PROCESS_POWER_THROTTLING_EXECUTION_SPEED: off, or as Windows wants
        try:
            self.k.SetProcessInformation(ctypes.c_void_p(self.h), 4, state, len(state))
        except (AttributeError, OSError):
            pass  # before Windows 10

    # -----------------------------------------------------------------------  its window
    def _size(self):
        if self.behind:
            return SIZES[1]
        from ctypes import wintypes
        r = wintypes.RECT()
        with self._scale(-1):  # (the game knows nothing of the scale of the screen)
            self.u.SystemParametersInfoW(0x30, 0, ctypes.byref(r), 0)  # SPI_GETWORKAREA
        return next((s for s in SIZES if s[0] <= r.right - r.left - 40 and s[1] <= r.bottom - r.top - 60), SIZES[-1])

    def find(self):
        """The window of the game (0: none yet)."""
        from ctypes import wintypes
        found = []

        @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
        def each(hwnd, _):
            pid, name = wintypes.DWORD(), ctypes.create_unicode_buffer(64)
            self.u.GetWindowThreadProcessId(wintypes.HWND(hwnd), ctypes.byref(pid))
            if pid.value == self.proc.pid:
                self.u.GetClassNameW(wintypes.HWND(hwnd), name, 64)
                if name.value.lower().startswith("grand theft auto"):
                    found.append(hwnd)
            return True
        self.u.EnumWindows(each, 0)
        return found[0] if found else 0

    @contextlib.contextmanager
    def _scale(self, context):
        """The positions and the sizes of the screen as a program of that DPI context sees them (Windows 10 on; before, as this one does)."""
        call = getattr(self.u, "SetThreadDpiAwarenessContext", None)
        if call:
            call.argtypes, call.restype = (ctypes.c_void_p,), ctypes.c_void_p
        was = call(ctypes.c_void_p(context)) if call and context else None
        try:
            yield
        finally:
            if was:
                call(ctypes.c_void_p(was))

    def _place(self, songs):
        """The window, once it is there. songs: bass.dll may still come (a plugin brings it)."""
        end = time.time() + 60
        while time.time() < end and self.alive():
            self.hwnd = self.find()
            if self.hwnd and self.u.IsWindowVisible(ctypes.c_void_p(self.hwnd)):
                break
            time.sleep(0.05)
        for _ in range(10):  # (it still changes as the game prepares the picture)
            if not self.alive() or self._fit(not self.behind):
                break
            time.sleep(0.3)
        while songs and time.time() < end and self.alive() and self.behind and not self._songs():
            time.sleep(0.1)

    def _fit(self, center):
        """The game takes the frame from its window and stretches the picture to where the frame was: makes the inside of the window the size of the picture.
        center: for the user, in the middle of the screen, and with the title bar, to move, minimize and close it. True: it was so already."""
        from ctypes import wintypes
        u, hwnd, size = self.u, ctypes.c_void_p(self.hwnd), (self.number(min(SIZE_AT)), self.number(max(SIZE_AT)))
        context = getattr(u, "GetWindowDpiAwarenessContext", None)
        if context:
            context.argtypes, context.restype = (ctypes.c_void_p,), ctypes.c_void_p
        with self._scale(context and context(hwnd)):
            now, out, area = wintypes.RECT(), wintypes.RECT(), wintypes.RECT()
            style = u.GetWindowLongW(hwnd, -16)
            framed = not center or style & 0xCA0000 == 0xCA0000
            if not framed:
                u.SetWindowLongW(hwnd, -16, style | 0xCA0000)  # WS_CAPTION, WS_SYSMENU, WS_MINIMIZEBOX
            u.SetWindowPos(self.hwnd, None, 0, 0, 0, 0, 0x37)  # NOSIZE, NOMOVE, NOZORDER, NOACTIVATE, FRAMECHANGED: the frame is as the style says
            u.GetClientRect(hwnd, ctypes.byref(now))
            u.GetWindowRect(hwnd, ctypes.byref(out))
            u.SystemParametersInfoW(0x30, 0, ctypes.byref(area), 0)
            fits = (now.right, now.bottom) == size
            w, h = (n + b - a - c for n, a, b, c in ((size[0], out.left, out.right, now.right), (size[1], out.top, out.bottom, now.bottom)))
            x, y = (max(a, a + (b - a - n) // 2) for a, b, n in ((area.left, area.right, w), (area.top, area.bottom, h)))
            if center or not fits:
                u.SetWindowPos(self.hwnd, None, x, y, w, h, 0x14 if center else 0x16)  # NOZORDER, NOACTIVATE; NOMOVE
        return fits and framed

    def in_front(self):
        from ctypes import wintypes
        pid = wintypes.DWORD()
        self.u.GetWindowThreadProcessId(wintypes.HWND(self.u.GetForegroundWindow()), ctypes.byref(pid))
        return pid.value == self.proc.pid

    # -----------------------------------------------------------------------  while it is open
    def alive(self):
        return self.proc.poll() is None

    def playing(self):
        """Is the player in the world?"""
        return self.number(STATE) == 9 and self.number(PLAYER) != 0

    def drawn(self):
        """How many pictures it drew: it stands still when the game does."""
        return self.number(PICTURES)

    def rest(self):
        """The map is open: from here on 30 pictures a second are enough."""
        if self.page and self.alive():
            self.poke(self.page + FRAME_MS, _dword(FRAME))
            self._guard()

    def slow(self, on):
        """Another game has the screen of the user: this one leaves the computer to it (on), or goes on as before."""
        if self.page and self.behind and self.alive():
            self.poke(self.page + FRAME_MS, _dword(FRAME_SLOW if on else FRAME))
            self.k.SetPriorityClass(self.h, 0x40 if on else 0x4000)  # IDLE, BELOW_NORMAL

    def push_back(self):
        """Something else brought its window to the front: it goes behind all the others again, and Windows gives the keyboard back to the window that had it."""
        h = ctypes.c_void_p(self.hwnd)
        with self.side:
            if self.behind:                              # (the user may have taken it over meanwhile)
                self.u.ShowWindow(h, 0)
                self.u.SetWindowPos(self.hwnd, 1, 0, 0, 0, 0, 0x53)  # HWND_BOTTOM; NOSIZE, NOMOVE, NOACTIVATE, SHOWWINDOW
                self._give_front()

    def _give_front(self):
        """The next window of the user is the one in front, and not this one: hidden or behind the others, it would still have their keyboard. Windows lets only
        the program in front choose another, and for that moment this thread speaks for it."""
        from ctypes import wintypes
        u, ptr = self.u, ctypes.c_void_p
        if not self.in_front():
            return
        for f in (u.GetTopWindow, u.GetWindow, u.GetShellWindow):
            f.restype = ptr
        h, cloaked, pid = u.GetTopWindow(None), ctypes.c_uint32(), wintypes.DWORD()
        while h:
            u.GetWindowThreadProcessId(ptr(h), ctypes.byref(pid))
            if pid.value != self.proc.pid and u.IsWindowVisible(ptr(h)) and not u.IsIconic(ptr(h)) and u.GetWindowTextLengthW(ptr(h)) and not u.GetWindowLongW(ptr(h), -20) & 0x080000A8:
                ctypes.WinDLL("dwmapi").DwmGetWindowAttribute(ptr(h), 14, ctypes.byref(cloaked), 4)  # (of another desktop, or of an app that is asleep)
                if not cloaked.value:
                    break
            h = u.GetWindow(ptr(h), 2)  # GW_HWNDNEXT
        me, its = self.k.GetCurrentThreadId(), u.GetWindowThreadProcessId(ptr(u.GetForegroundWindow()), None)
        tied = u.AttachThreadInput(me, its, True)
        try:
            u.SetForegroundWindow(ptr(h or u.GetShellWindow()))
        finally:
            if tied:
                u.AttachThreadInput(me, its, False)

    def _guard(self):
        """The place of a crash is written down first, whoever looks after them (now that the mods and the SA-MP are all in)."""
        put = self.export("kernel32.dll", "SetUnhandledExceptionFilter")
        if put and self.behind:
            self.poke(self.page + FAULT + 16, _dword(self.export("kernel32.dll", "Sleep") or 0))
            was = self.call(put, self.where["crash"]) or 0
            if was != self.where["crash"]:  # (it was there already, when the game came back from the user)
                self.poke(self.page + FAULT + 12, _dword(was))

    def hear(self):
        """The boxes that it wanted to show since the last time, into words."""
        if not self.behind or not self.page:
            return
        n = self.number(self.page + BOXES)
        for i in range(max(self.boxes, n - 4), n):
            raw = self.peek(self.page + BOX + (i & 3) * BOX_SIZE, BOX_SIZE)
            text = raw[4:].decode("utf-16-le", "replace").split("\0")[0] if raw[:1] == b"\2" else raw[4:].split(b"\0")[0].decode("cp1252", "replace")
            if text.strip() and text not in self.words and len(self.words) < 20:
                self.words.append(text.strip())
        self.boxes = n

    def fault(self):
        """Where it crashed: (code, address, what it was reaching for); None: it did not, or not yet in the map. Only while it is open."""
        if not self.behind or not self.page:
            return None
        code, at, on = struct.unpack("<3I", self.peek(self.page + FAULT, 12) or bytes(12))
        return (code, at, on) if code else None

    # -----------------------------------------------------------------------  what the AI sees
    def _text(self, at, n):
        """A text on the screen, without the marks of its colors and keys."""
        return re.sub(r"~[^~]{0,20}~", " ", self.peek(at, n).split(b"\0")[0].decode("cp1252", "replace")).strip()

    def see(self):
        """The player, the hour and the weather, and the words on the screen. Empty while nobody is in the world."""
        ped = self.number(PLAYER)
        if not self.playing():
            return {}
        real = lambda at: self.number(at, "<f")
        part = lambda at: round(real(at), 1) if math.isfinite(real(at)) else None  # (the god mode of the test server gives him no end of health)
        spot = lambda at: [round(v, 2) for v in struct.unpack("<3f", self.peek(self.number(at + 0x14) + 0x30, 12) or bytes(12))]
        fast = lambda at: round(sum(v * v for v in struct.unpack("<3f", self.peek(at + 0x44, 12) or bytes(12))) ** 0.5 * 50, 1)  # m/s
        if not all(map(math.isfinite, spot(ped))):
            return {}  # (he is being put somewhere)
        flags, body, what = self.number(ped + 0x46C), self.number(ped + 0x530), self.number(ped + 0x40)
        car, slot = self.number(ped + 0x58C) if flags & 0x100 else 0, min(12, self.number(ped + 0x718, "<B"))
        gun, wanted = ped + 0x5A0 + 0x1C * slot, self.number(self.number(ped + 0x480))
        big = [self._text(0xBAACC0 + 0x80 * i, 0x80) for i in range(7)]
        return {"pos": spot(ped), "heading": round(math.degrees(real(ped + 0x558)) % 360, 1), "interior": self.number(INTERIOR), "speed": fast(car or ped),
                "how": "dead" if body in (54, 55) else "vehicle" if car else "water" if what & 0x100 else "ground" if flags & 1 else "air",
                "health": part(ped + 0x540), "armour": part(ped + 0x548), "money": self.number(0xB7CE50, "<i"),
                "stars": self.number(wanted + 0x2C) if wanted else 0, "gun": self.number(gun), "ammo": self.number(gun + 0xC), "skin": self.number(ped + 0x22, "<H"),
                "car": {"model": self.number(car + 0x22, "<H"), "health": part(car + 0x4C0)} if car else None,
                "hour": self.number(0xB70153, "<B"), "minute": self.number(0xB70152, "<B"), "weather": self.number(0xC81320, "<H"),
                "paused": bool(self.number(0xB7CB48, "<H")), "loading": self.number(LOADING),
                "screen": [x for x in [self._text(0xBAB040, 400), self._text(0xBAA7A0, 400) if self.number(0xBAA474) else ""] + big if x]}

    def lens(self):
        """The camera of the picture on the screen: where it is, where it looks, what is up, and how much it sees to each side (tangents of half of the angles)."""
        cam = self.number(DRAWN_BY)
        m = struct.unpack("<16f", self.peek(self.number(cam + 4) + 0x50, 64) or bytes(64)) if cam else (0,) * 16
        return {"eye": m[12:15], "front": m[8:11], "up": m[4:7], "wide": struct.unpack("<2f", self.peek(cam + 0x68, 8) or bytes(8))}

    def picture(self, width):
        """The picture on its window, as wide as asked (a BMP file). None: there is none to take."""
        out = self._taken(width)
        if out and self.behind and max(out[54::61], default=0) < 4 and time.monotonic() - self.woke > 10 and self.playing():
            self.woke = time.monotonic()
            with self.lock:                              # (nobody takes the game over in the middle of it)
                if self.behind and self._wake():
                    out = self._taken(width) or out
        return out

    def _wake(self):
        """In some openings Windows takes nothing of what the game draws to a window that was never inside the screen: its picture stays black for good. After it
        has been inside once, all goes well. It goes there and back behind all the others and cloaked (made, but not shown), so that nobody sees it."""
        cloak, hwnd, area = self.export("dwmapi.dll", "DwmSetWindowAttribute"), ctypes.c_void_p(self.hwnd), (ctypes.c_long * 4)()
        cloaked, was = ctypes.c_uint32(), (ctypes.c_long * 4)()
        if not cloak or not self._run([(cloak, (self.hwnd, 13, self.page + RUN_DATA, 4), None)], _dword(1)):  # DWMWA_CLOAK
            return False
        try:
            ctypes.WinDLL("dwmapi").DwmGetWindowAttribute(hwnd, 14, ctypes.byref(cloaked), 4)
            if not cloaked.value:
                return False
            self.u.GetWindowRect(hwnd, was)
            self.u.SystemParametersInfoW(0x30, 0, area, 0)
            self.u.SetWindowPos(self.hwnd, 1, area[0] + 40, area[1] + 40, 0, 0, 0x11)  # HWND_BOTTOM; NOSIZE, NOACTIVATE
            time.sleep(0.3)
            self.u.SetWindowPos(self.hwnd, 1, was[0], was[1], 0, 0, 0x11)
            time.sleep(0.1)
            return True
        finally:
            self._run([(cloak, (self.hwnd, 13, self.page + RUN_DATA, 4), None)], _dword(0))

    def _taken(self, width):
        from ctypes import wintypes as w
        u, g, ptr = self.u, ctypes.WinDLL("gdi32"), ctypes.c_void_p
        u.GetDC.restype = g.CreateCompatibleDC.restype = g.CreateCompatibleBitmap.restype = g.SelectObject.restype = ptr
        u.PrintWindow.argtypes, u.ReleaseDC.argtypes = (ptr, ptr, w.UINT), (ptr, ptr)
        g.CreateCompatibleDC.argtypes = g.DeleteObject.argtypes = g.DeleteDC.argtypes = (ptr,)
        g.CreateCompatibleBitmap.argtypes, g.SelectObject.argtypes = (ptr, ctypes.c_int, ctypes.c_int), (ptr, ptr)
        g.SetStretchBltMode.argtypes = (ptr, ctypes.c_int)
        g.StretchBlt.argtypes = (ptr,) + (ctypes.c_int,) * 4 + (ptr,) + (ctypes.c_int,) * 4 + (w.DWORD,)
        g.GetDIBits.argtypes = (ptr, ptr, w.UINT, w.UINT, ptr, ptr, w.UINT)
        hwnd = self.hwnd
        if not hwnd or not self.alive():
            return None
        full, small, r = [None, None], [None, None], w.RECT()
        context = getattr(u, "GetWindowDpiAwarenessContext", None)
        with self._scale(context and context(ptr(hwnd))):
            u.GetClientRect(ptr(hwnd), ctypes.byref(r))
            if r.right < 1 or r.bottom < 1:
                return None
            width = max(64, min(int(width), r.right))
            height, screen = max(1, round(r.bottom * width / r.right)), u.GetDC(None)
            try:
                for d, a, b in ((full, r.right, r.bottom), (small, width, height)):
                    d[0], d[1] = g.CreateCompatibleDC(screen), g.CreateCompatibleBitmap(screen, a, b)
                    d.append(g.SelectObject(d[0], d[1]))
                if not u.PrintWindow(hwnd, full[0], 3):  # PW_CLIENTONLY, PW_RENDERFULLCONTENT: what it draws, also when it is covered
                    return None
                g.SetStretchBltMode(small[0], 4)  # HALFTONE
                g.StretchBlt(small[0], 0, 0, width, height, full[0], 0, 0, r.right, r.bottom, 0xCC0020)  # SRCCOPY
                g.SelectObject(small[0], small[2])
                row = (width * 3 + 3) & ~3
                head = struct.pack("<IiiHHIIiiII", 40, width, height, 1, 24, 0, row * height, 0, 0, 0, 0)
                info, bits = ctypes.create_string_buffer(head, 64), ctypes.create_string_buffer(row * height)
                if g.GetDIBits(small[0], small[1], 0, height, bits, info, 0) != height:
                    return None
                return struct.pack("<2sIHHI", b"BM", 54 + row * height, 0, 0, 54) + head + bits.raw
            finally:
                for d in (full, small):
                    if len(d) > 2:
                        g.SelectObject(d[0], d[2])
                    g.DeleteObject(d[1])
                    g.DeleteDC(d[0])
                u.ReleaseDC(None, screen)

    # -----------------------------------------------------------------------  what the game does for the AI
    def _run(self, calls, data=b"", wait=20):
        """The functions of the game that `calls` lists, called by itself between two pictures: (function, arguments, its object or None). data: what the
        arguments point to, at page + RUN_DATA. False: it was not done."""
        code = b"\x55\x8B\xEC"  # push ebp; mov ebp, esp: whatever is left on the stack goes with the leave
        for func, args, this in calls:
            code += b"".join(b"\x68" + (struct.pack("<f", a) if isinstance(a, float) else _dword(a)) for a in reversed(args))
            code += (b"\xB9" + _dword(this) if this is not None else b"") + b"\xB8" + _dword(func) + b"\xFF\xD0"
        with self.lock:
            if not self.behind or not self.page or not self.playing() or len(code) + 2 > RUN_DATA - RUN_CODE:
                return False
            self.poke(self.page + RUN_DATA, data)
            self.poke(self.page + RUN_CODE, code + b"\xC9\xC3")
            return self._call(self.page + RUN_CODE, wait)

    def _call(self, code, wait):
        self.poke(self.page + RUN, _dword(code))
        end = time.time() + wait
        while self.number(self.page + RUN):
            if time.time() > end or not self.alive():
                return False
            time.sleep(0.005)
        return self.alive()

    def lines(self, asked):
        """What the first thing in the way of each line is, from a point to another, with the bodies the map has in the game now (they are there only near the
        player). asked: [(from, to, a thing it goes through or 0)]; for each, (where, the thing), or None. None at all: it was not done."""
        if not self.rays:
            self.rays = self.k.VirtualAllocEx(self.h, None, RAYS * RAY + 0x100, 0x3000, 0x40) or 0
        if not self.rays or len(asked) > RAYS:
            return None
        rows = self.rays + 0x100
        code = (b"\x56\x57\xBE" + _dword(rows) + b"\xBF" + _dword(len(asked))                          # push esi; push edi; mov esi, rows; mov edi, how many
                + b"\x8B\x46\x48\xA3" + _dword(NOT_THIS)                                             # each: mov eax, [esi+48h]; mov [NOT_THIS], eax
                + b"\x6A\0" * 3 + b"\x6A\1" * 2 + b"\x6A\0" * 2 + b"\x6A\1"                          # buildings, objects and dummies; no vehicles and no people
                + b"\x8D\x46\x18\x50\x8D\x46\x1C\x50\x8D\x46\x0C\x50\x56\xB8" + _dword(SIGHT) + b"\xFF\xD0\x83\xC4\x30"
                + b"\x84\xC0\x75\x04\x83\x66\x18\0"                                                  # test al, al; jnz +4; and dword [esi+18h], 0
                + b"\x83\xC6" + bytes([RAY]) + b"\x4F\x75")                                         # add esi, RAY; dec edi; jnz each
        code += bytes([(12 - len(code) - 1) & 0xFF]) + b"\x83\x25" + _dword(NOT_THIS) + b"\0\x5F\x5E\xC3"
        with self.lock:
            if not self.behind or not self.page or not self.playing():
                return None
            self.poke(self.rays, code)
            self.poke(rows, b"".join(struct.pack("<6f", *a, *b).ljust(RAY - 4, b"\0") + _dword(but) for a, b, but in asked))
            if not self._call(self.rays, 20):
                return None
            raw = self.peek(rows, len(asked) * RAY) or b""
        out = []
        for i in range(len(raw) // RAY):
            thing = struct.unpack_from("<I", raw, i * RAY + 0x18)[0]
            out.append((struct.unpack_from("<3f", raw, i * RAY + 0x1C), thing) if thing else None)
        return out

    def look_from(self, eye, at):
        """The camera stays at `eye` and looks at `at`, until look_back()."""
        data = struct.pack("<9f", *eye, 0, 0, 0, *at)
        here = self.page + RUN_DATA
        return self._run([(CAM_PLACE, (here, here + 12), CAMERA), (CAM_AIM, (here + 24, 2, 1), CAMERA)], data)  # 2: at once; 1: as a script does it

    def look_back(self):
        return self._run([(CAM_BACK, (), CAMERA)])

    def put(self, pos, interior):
        """The player goes to pos, with the map around it already there."""
        ped, here = self.number(PLAYER), self.page + RUN_DATA
        self.poke(INTERIOR, _dword(interior))
        self.poke(ped + 0x2F, bytes([interior & 0xFF]))
        go = lambda: self._run([(LOAD_COLLISION, (here,), None), (LOAD_SCENE, (here,), None), (TELEPORT, (*map(float, pos), 0), ped)], struct.pack("<3f", *pos))
        if not self._carried(ped):
            return go()
        # (the SA-MP keeps who stands on a vehicle or on an object on it, in each picture, and takes him back there: only who walks is let go)
        try:
            self.poke(self.page + PAD, struct.pack("<2h", 0, -128))
            time.sleep(0.12)
            done = go()
            time.sleep(0.12)
        finally:
            self.poke(self.page + PAD, bytes(48))
        # (and for some 2 s it still gives him the speed of what he left: he stays at the place until that is over)
        end, still = time.time() + 3, time.time()
        while done and time.time() < end and time.time() - still < 0.5:
            at = self._where(ped)
            if at and math.dist(at[:2], pos[:2]) > 0.3:
                done, still = self._run([(TELEPORT, (*map(float, pos), 0), ped)]), time.time()
            time.sleep(0.05)
        return done

    def _where(self, e):
        raw = self.peek(self.number(e + 0x14) + 0x30, 12)
        return struct.unpack("<3f", raw) if raw else None

    def _carried(self, ped):
        """Does the player stand on a vehicle, or on an object (which may move)?"""
        on = 0 if self.number(ped + 0x46C) & 0x100 else self.number(ped + 0x584)       # (0x584: what he touches; it stays after he left it)
        kind = (self.peek(on + 0x36, 1) or b"\0")[0] & 7 if on else 0                  # 2: vehicle, 4: object
        if kind not in (2, 4):
            return False
        a, b = self._where(ped), self._where(on)
        return bool(a and b) and math.dist(a, b) < (12 if kind == 2 else 200)

    def view(self, width, eye, at, stand=None, interior=0, slow=False):
        """A picture of a place, without what the game shows over the map: the camera at `eye`, looking at `at`. The player waits at `stand` meanwhile (far from
        him the map is not there), and goes back after it. slow: the objects come from a server, which gives them only when he is there.
        (picture, lens, was all of it loaded?), or None."""
        with self.lock:
            was, huds = self.see(), [self.peek(at, 1) for at in HUDS]
            if not was or (stand and was["how"] == "vehicle"):
                return None
            before = self._taken(64)
            try:
                for place in HUDS:
                    self.poke(place, b"\xC3")
                if stand and not self.put(stand, interior) or not self.look_from(eye, at):
                    return None
                done = self._settle(stand, 2.5 if stand and slow else 0.8)
                # (the game gives the camera back to the player when a script of its own ends, as the one of the start: it goes there again)
                for _ in range(3):
                    lens = self.lens()
                    if lens and math.dist(lens["eye"], eye) < 1:
                        break
                    if not self.look_from(eye, at):
                        return None
                    done = self._settle(stand, 0.8)
                # (Windows hands over an old picture of the window now and then: the one from before the camera went there)
                for _ in range(4):
                    if not alike(before, self._taken(64)):
                        break
                    time.sleep(0.3)
                return self.picture(width), self.lens(), done
            finally:
                if self.alive():
                    if stand:
                        self.put(was["pos"], was["interior"])
                    self.look_back()
                    for place, byte in zip(HUDS, huds):
                        self.poke(place, byte)

    def _settle(self, stand, least, most=10):
        """Waits for the map in sight to be loaded. The player at `stand` is put back there when the ground under him was not there yet."""
        start = time.time()
        still = start
        while time.time() - start < most and self.alive() and not self.hurry:
            time.sleep(0.05)
            if self.number(LOADING):
                still = time.time()
            if stand and self.number(self.number(self.number(PLAYER) + 0x14) + 0x38, "<f") < stand[2] - 1.5:
                self._run([(TELEPORT, (*map(float, stand), 0), self.number(PLAYER))])
            if time.time() - start > least and time.time() - still > 0.4:
                return True
        return False

    def take_over(self):
        """The background test becomes a game of the user: in front, with sound, mouse and keyboard. It stays open when the editor closes."""
        if not self.behind or not self.alive():
            return False
        self.hwnd, self.hurry = self.hwnd or self.find(), True
        with self.lock:
            with self.side:
                self.behind = False
            self.nt.NtSuspendProcess(self.h)
            try:
                self.redo = [(at, self.peek(at, len(was))) for at, was in self.undo]
                pause = [(at, was) for at, was in self.undo if at == NO_PAUSE]  # (the window goes away and comes back below: only then may it pause)
                for at, was in reversed(self.undo):
                    if at != NO_PAUSE:
                        self.poke(at, was)
                self.undo = []
                self.poke(self.page + PAD_ON, _dword(0))
                self.poke(self.page + FRAME_MS, _dword(0))
            finally:
                self.nt.NtResumeProcess(self.h)
            if self.songs:
                self.call(self.page + SONG_CODE, self.number(self.page + SONGS))
        self._work(False)
        if self.job:
            self._limit(self.job, 0)
        hwnd = ctypes.c_void_p(self.hwnd)
        self.u.ShowWindow(hwnd, 0)
        style, self.bare = self.u.GetWindowLongW(hwnd, -20), self.u.GetWindowLongW(hwnd, -16)
        self.u.SetWindowLongW(hwnd, -20, style & ~0x08000080)
        self._fit(True)
        self.u.ShowWindow(hwnd, 5)
        self.u.SetForegroundWindow(hwnd)
        end = time.time() + 1.5
        while time.time() < end and self.u.GetForegroundWindow() != self.hwnd and self.alive():
            time.sleep(0.05)
        self.u.SendMessageTimeoutW(hwnd, 0, None, None, 2, 500, None)  # (WM_NULL: it has seen all that came before)
        try:
            for at, was in pause:
                self.poke(at, was)
        except GameError:  # (it closed in the meantime)
            pass
        return True

    def put_away(self):
        """The user gives back the game they took over: out of sight again, as it is, for the AI to go on in it. False: it is closed."""
        if self.behind or not self.page or not self.alive():
            return False
        self.hwnd = self.find() or self.hwnd
        with self.lock:
            self.nt.NtSuspendProcess(self.h)
            try:
                for at, now in self.redo:
                    self.change(at, now)
                self.redo = []
                self.poke(self.page + PAD, bytes(PAD_ON - PAD))
                self.poke(self.page + KEYS, bytes(256))
                self.poke(self.page + PAD_ON, _dword(1))
                self.poke(self.page + FRAME_MS, _dword(FRAME))
                self.poke(MENU_NEXT, b"\0")
                self.poke(IN_FRONT, _dword(1))  # (it was told already that it is not, if another window is in front)
            finally:
                self.nt.NtResumeProcess(self.h)
            if self.songs:
                self.call(self.page + SONG_CODE, 0)
            with self.side:
                self.behind, self.hurry = True, False
                self._give_front()
                self._out_of_sight()
        self._work(True)
        if self.job:
            self._limit(self.job, 0x2000)
        self._leave_menu()
        return True

    def _out_of_sight(self):
        """Its window as the game made it (_hide): without the frame, not in the taskbar, behind all the others, and in the last pixel of the screen."""
        from ctypes import wintypes
        u, hwnd = self.u, ctypes.c_void_p(self.hwnd)
        context = getattr(u, "GetWindowDpiAwarenessContext", None)
        if context:
            context.argtypes, context.restype = (ctypes.c_void_p,), ctypes.c_void_p
        with self._scale(context and context(hwnd)):
            x, y = (u.GetSystemMetrics(a) + u.GetSystemMetrics(b) - 1 for a, b in ((76, 78), (77, 79)))
            small = u.IsIconic(hwnd)
            u.ShowWindow(hwnd, 0)
            u.SetWindowLongW(hwnd, -20, u.GetWindowLongW(hwnd, -20) | 0x08000080)
            u.SetWindowLongW(hwnd, -16, u.GetWindowLongW(hwnd, -16) & ~0xCA0000 | (self.bare or 0) & 0xCA0000)
            size = [self.number(at) for at in (min(SIZE_AT), max(SIZE_AT))]
            if small:  # (minimized: it is opened again right there)
                place = struct.pack("<11I", 44, 0, 4, 0, 0, 0, 0, x & 0xFFFFFFFF, y & 0xFFFFFFFF, x + size[0] & 0xFFFFFFFF, y + size[1] & 0xFFFFFFFF)  # WINDOWPLACEMENT, SW_SHOWNOACTIVATE
                u.SetWindowPlacement(hwnd, place)
            u.SetWindowPos(self.hwnd, 1, x, y, 0, 0, 0x71)  # HWND_BOTTOM; NOSIZE, NOACTIVATE, FRAMECHANGED, SHOWWINDOW
            now = wintypes.RECT()
            u.GetClientRect(hwnd, ctypes.byref(now))
            if (now.right, now.bottom) != tuple(size):
                out = wintypes.RECT()
                u.GetWindowRect(hwnd, ctypes.byref(out))
                u.SetWindowPos(self.hwnd, 1, x, y, size[0] + out.right - out.left - now.right, size[1] + out.bottom - out.top - now.bottom, 0x10)

    def _leave_menu(self):
        """The pause menu closes, when the user left it open (it opens by itself when they go to another window): each Esc goes a page back in it."""
        end = time.time() + 6
        while self.alive() and self.number(MENU, "<B") and time.time() < end:
            self.u.PostMessageW(self.hwnd, 0x100, 0x1B, 0x10001)
            time.sleep(0.15)
            self.u.PostMessageW(self.hwnd, 0x101, 0x1B, 0xC0010001)
            time.sleep(0.35)

    def close(self, wait=8):
        """Asks the game to close, as its X does, and ends it when it does not."""
        self.asked = True
        if self.alive():
            hwnd = self.hwnd or self.find()
            if hwnd:
                self.u.PostMessageW(hwnd, 0x10, 0, 0)  # WM_CLOSE
                try:
                    self.proc.wait(wait)
                except subprocess.TimeoutExpired:
                    pass
        self.kill()

    def kill(self):
        if self.alive():
            self.proc.kill()
            try:
                self.proc.wait(5)
            except subprocess.TimeoutExpired:
                pass
        if self.job:
            self.k.CloseHandle(self.job)
            self.job = None


    def written(self):
        """What the logs of the game folder got since it opened: [(file, text)]."""
        out = []
        for path in user_files(self.folder):
            if not path.lower().endswith(".log"):
                continue
            head, size = self.logs.get(path) or (b"", 0)
            now, end = _start(path)
            if (now, end) == (head, size):
                continue
            try:
                with open(path, "rb") as f:
                    f.seek(max(size if size and end > size and now == head else 0, end - (1 << 18)))  # (one that grows, or one written again)
                    out.append((path, f.read().decode("utf-8", "replace")))
            except OSError:
                pass
        return out


def _start(path):
    """The beginning and the size of a file: whether it only grew is seen by them."""
    try:
        with open(path, "rb") as f:
            return f.read(64), os.path.getsize(path)
    except OSError:
        return b"", 0


# ---------------------------------------------------------------------------  the files of the user the game writes again each time it opens
def user_files(game_folder):
    """The settings of the game and of the SA-MP, the chat log, and the logs that the mods of the game folder keep."""
    buf = ctypes.create_unicode_buffer(600)
    ctypes.windll.shell32.SHGetFolderPathW(None, 5, None, 0, buf)  # CSIDL_PERSONAL, where the game looks
    docs = os.path.join(buf.value, "GTA San Andreas User Files") if buf.value else ""
    out = [os.path.join(docs, *p) for p in (("gta_sa.set",), ("SAMP", "sa-mp.cfg"), ("SAMP", "chatlog.txt"))] if docs else []
    logs = []
    try:
        for folder in [game_folder] + [e.path for e in os.scandir(game_folder) if e.is_dir()]:
            try:
                logs += [e.path for e in os.scandir(folder) if e.is_file() and e.name.lower().endswith(".log") and e.stat().st_size < 4 << 20]
            except OSError:
                pass
    except OSError:
        pass
    return out + logs[:60]


def game_there():
    """Is a GTA San Andreas open, whatever the name of its exe? Each one takes this event when it opens, and closes at once when another one has it."""
    if not WINDOWS:
        return False
    k = ctypes.windll.kernel32
    k.OpenEventW.restype = ctypes.c_void_p
    h = k.OpenEventW(0x100000, False, "Grand theft auto San Andreas")  # SYNCHRONIZE
    if h:
        k.CloseHandle(ctypes.c_void_p(h))
    return bool(h)


def models_cache(port):
    """The folder where the SA-MP 0.3.DL keeps the models it got from the server of this computer at that port."""
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\SAMP") as key:
            root = str(winreg.QueryValueEx(key, "model_cache")[0]).strip()
    except (ImportError, OSError):
        root = ""
    if not os.path.isabs(root):
        buf = ctypes.create_unicode_buffer(600)
        ctypes.windll.shell32.SHGetFolderPathW(None, 5, None, 0, buf)
        root = os.path.join(buf.value, "GTA San Andreas User Files", "SAMP", "cache") if buf.value else ""
    return os.path.join(root, "127.0.0.1.%d" % port) if root else ""


def after_game(pid, mod):
    """Waits for a game that goes on without the editor (the user took it over from the AI) to close, and takes the mod of the test out of its folder."""
    if os.path.basename(mod) != TEST_MOD or os.path.basename(os.path.dirname(mod)).lower() != "modloader":
        return
    k = ctypes.windll.kernel32
    k.OpenProcess.restype, k.WaitForSingleObject.argtypes = ctypes.c_void_p, (ctypes.c_void_p, ctypes.c_uint32)
    h = k.OpenProcess(0x100000, False, pid)  # SYNCHRONIZE
    if h:
        k.WaitForSingleObject(h, 0xFFFFFFFF)
    for _ in range(12):
        shutil.rmtree(mod, ignore_errors=True)
        if not os.path.isdir(mod):
            break
        time.sleep(0.25)


def _copy(path, to):
    """The content and the date of a file, without its other marks (a read-only copy could not be deleted later)."""
    shutil.copyfile(path, to)
    os.utime(to, (os.path.getatime(path), os.path.getmtime(path)))


def files_watched(store):
    """The game of the test is open now: what is written in the files up to here is of it, and what is written later is of the user (give_back)."""
    try:
        os.utime(os.path.join(store, "files.json"))
    except OSError:
        pass


def _names(folder):
    try:
        return [e.name for e in os.scandir(folder) if e.is_file()]
    except OSError:
        return []


def _bring_back(row, until=None):
    """The files of a folder that keep_files set aside come back. until: what the test wrote there up to then goes away (without it, it all stays)."""
    folder, aside = row["folder"], row["folder"] + ASIDE
    away, own = {n.lower() for n in _names(aside)}, {n.lower() for n in row["names"]}
    for name in _names(folder) if until else []:
        path = os.path.join(folder, name)
        if (name.lower() in away or name.lower() not in own) and os.path.getmtime(path) <= until:  # (the other ones came back already)
            os.remove(path)
    for name in _names(aside):
        if os.path.exists(os.path.join(folder, name)):
            os.remove(os.path.join(aside, name))
        else:
            os.makedirs(folder, exist_ok=True)
            os.replace(os.path.join(aside, name), os.path.join(folder, name))
    for empty in [aside] + ([] if row["there"] else [folder]):
        if os.path.isdir(empty) and not os.listdir(empty):
            os.rmdir(empty)


def leave_files(store):
    """The game of the test is of the user from now on: what it wrote stays, and only what was set aside comes back."""
    try:
        with open(os.path.join(store, "files.json"), encoding="utf-8") as f:
            rows = [r for r in json.load(f) if "folder" in r]
    except (OSError, ValueError):
        rows = []
    for row in rows:
        try:
            _bring_back(row)
        except OSError:
            pass
    shutil.rmtree(store, ignore_errors=True)


def keep_files(store, files, cache=""):
    """Copies the files into the folder `store`, with a list of where each one goes back to. What an earlier test left there goes back first.
    cache: a folder whose files, which can be many and big, are set aside in one next to it instead of copied."""
    if not give_back(store):
        raise GameError("Não consegui guardar as configurações do jogo antes do teste.")
    rows = []
    os.makedirs(store, exist_ok=True)
    try:
        for i, path in enumerate(files):
            there = os.path.isfile(path)
            if there:
                _copy(path, os.path.join(store, str(i)))
            rows.append({"path": path, "there": there})
        if cache:
            rows.append({"folder": cache, "there": os.path.isdir(cache), "names": _names(cache)})
        with open(os.path.join(store, "files.json.new"), "w", encoding="utf-8") as f:
            json.dump(rows, f)
        os.replace(os.path.join(store, "files.json.new"), os.path.join(store, "files.json"))
        for name in rows[-1]["names"] if cache else []:  # (the list is written already: whatever stops this in the middle, they come back)
            os.makedirs(cache + ASIDE, exist_ok=True)
            try:
                os.replace(os.path.join(cache, name), os.path.join(cache + ASIDE, name))
            except OSError:                              # (a file that a program holds stays where it is)
                pass
    except OSError as err:
        shutil.rmtree(store, ignore_errors=True)
        raise GameError("Não consegui guardar as configurações do jogo antes do teste.") from err


def give_back(store):
    """Puts the files back as they were (after the game closed; or at the next start, when the editor did not get to it). What the user changed after that
    game stays as it is. False: some could not go back, and stay kept for the next time."""
    record = os.path.join(store, "files.json")
    if not os.path.isfile(record):
        shutil.rmtree(store, ignore_errors=True)
        return True
    try:
        with open(record, encoding="utf-8") as f:
            rows = json.load(f)
        until = os.path.getmtime(record) + 5
    except (OSError, ValueError):
        return False
    ok = True
    for i, row in enumerate(rows):
        copy, path = os.path.join(store, str(i)), row.get("path", "")
        for turn in range(6):
            try:
                if "folder" in row:
                    _bring_back(row, until)
                    break
                if os.path.isfile(path) and os.path.getmtime(path) > until:
                    pass
                elif not row["there"]:
                    if os.path.isfile(path):
                        os.remove(path)
                elif os.path.isfile(copy) and os.path.isdir(os.path.dirname(path)) and not (os.path.isfile(path) and filecmp.cmp(copy, path, False)):
                    _copy(copy, path)
                if os.path.isfile(copy):
                    os.remove(copy)                      # (done: it does not go back a second time)
                row["there"] = True
                break
            except OSError:
                if turn == 5 and not path.lower().endswith(".log"):  # (a log that another program holds keeps nothing from going on)
                    ok = False
                time.sleep(0.25)
    if ok:
        shutil.rmtree(store, ignore_errors=True)
        return True
    try:
        with open(record, "r+", encoding="utf-8") as f:  # (the date of the record stays)
            json.dump(rows, f)
            f.truncate()
        os.utime(record, (until - 5, until - 5))
    except OSError:
        pass
    return False
