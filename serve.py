#!/usr/bin/env python3
# SPDX-License-Identifier: MPL-2.0
import sys
import os

sys.dont_write_bytecode = True
os.environ["PYTHONDONTWRITEBYTECODE"] = "1"

"""SA Map Studio - servidor local.

Serves the editor and reads the files of the GTA San Andreas folder.
Uses only the Python standard library (3.8 or newer); the optional pywebview package
opens the editor in its own window (this is what the .exe uses).

Usage:
    python serve.py                      (detects the GTA folder by itself)
    python serve.py --gta "D:\\Jogos\\GTA San Andreas"
    python serve.py --port 8777 --no-browser
    python serve.py --browser            (opens in the browser even with pywebview installed)
    python serve.py --ai                 (started by an AI program: the link with the editor that is open, compile-sources/ai_link.py)

Folders (inside sa-map-studio):
    projects/     saved projects (.json)
    exported/     generated .pwn / .ipl files
    data/         settings, texture and thumbnail cache, window data and logs
    test-server/  open.mp/SA-MP server used by "Test in game"
    system/       internal files, runtime, libraries and 3D models
"""
import argparse
import base64
import gzip
import hashlib
import hmac
import json
import math
import re
import secrets
import shutil
import socket
import struct
import sqlite3
import stat
import subprocess
import tempfile
import threading
import time
import webbrowser
import zlib
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import quote, unquote, urlparse, parse_qs

VERSION = "4.9.0"
FROZEN = getattr(sys, "frozen", False)
# Root folder where the .exe lives (or the repository root in development)
if FROZEN:
    exe_dir = os.path.dirname(os.path.abspath(sys.executable))
    # If the system executable is inside sa-map-studio\system\
    if os.path.basename(exe_dir).lower() == "system" and os.path.basename(os.path.dirname(exe_dir)).lower() == "sa-map-studio":
        BASE_DIR = os.path.dirname(exe_dir)
        ROOT_DIR = os.path.dirname(BASE_DIR)
    else:
        ROOT_DIR = exe_dir
        BASE_DIR = os.path.join(ROOT_DIR, "sa-map-studio")
    APP_DIR = getattr(sys, "_MEIPASS", None) or exe_dir
else:
    ROOT_DIR = os.path.dirname(os.path.abspath(__file__))
    # (SAMAP_BASE_DIR: only for tests, which keep their projects, settings and pictures in a folder of their own)
    BASE_DIR = os.environ.get("SAMAP_BASE_DIR") or os.path.join(ROOT_DIR, "compiled", "SA Map Studio", "sa-map-studio")
    APP_DIR = getattr(sys, "_MEIPASS", None) or ROOT_DIR
    sys.path.append(os.path.join(ROOT_DIR, "compile-sources"))
import ai_claude  # noqa: E402
import ai_drafts  # noqa: E402
import ai_link  # noqa: E402
import ai_programs  # noqa: E402
import game_hands  # noqa: E402
import game_window  # noqa: E402

EDITOR_MUTEX = "Local\\SAMapStudio.Editor"


def editor_is_open():
    """Is there an open editor? (its window holds the mutex: single_instance)"""
    if os.name != "nt":
        return False
    import ctypes
    k = ctypes.windll.kernel32
    k.OpenMutexW.restype = ctypes.c_void_p
    h = k.OpenMutexW(0x00100000, False, EDITOR_MUTEX)  # SYNCHRONIZE
    if h:
        k.CloseHandle(ctypes.c_void_p(h))
    return bool(h)


# Started by an AI program (Create > Build > AI): it only passes its messages on to the editor that is open, and writes nothing
if __name__ == "__main__" and "--ai" in sys.argv[1:]:
    ai_link.run_bridge(BASE_DIR, VERSION, editor_is_open, sys.argv[1:])
    sys.exit(0)
# Started by the editor when it closes (sp_live_leave): the mod of a test goes when the game the user took over closes
if __name__ == "__main__" and "--after-game" in sys.argv[1:-2]:
    game_window.after_game(int(sys.argv[-2]), sys.argv[-1])
    sys.exit(0)


def _dir_writable(path):
    """Tests whether the folder can be written to (in Program Files, without administrator, it cannot)."""
    try:
        os.makedirs(path, exist_ok=True)
        probe = os.path.join(path, ".write-test-%d" % os.getpid())
        with open(probe, "w") as f:
            f.write("ok")
        os.remove(probe)
        return True
    except OSError:
        return False



def _in_protected_folder(path):
    """Folder that only the administrator can write to (Program Files or Windows). Writes nothing to test it,
    so the GTA folder is never touched."""
    full = os.path.normcase(os.path.abspath(path))
    for var in ("ProgramFiles", "ProgramFiles(x86)", "ProgramW6432", "SystemRoot"):
        base = os.environ.get(var)
        if base and full.startswith(os.path.normcase(os.path.abspath(base)) + os.sep):
            return True
    return False

# The editor writes everything to sa-map-studio. In a protected folder (like GTA's in Program
# Files) it reopens asking for administrator; in any other folder, it asks for nothing.
if getattr(sys, "frozen", False) and os.name == "nt" and not _dir_writable(BASE_DIR):
    try:
        import ctypes
        import subprocess as _sp
        if not ctypes.windll.shell32.IsUserAnAdmin():
            _r = ctypes.windll.shell32.ShellExecuteW(None, "runas", sys.executable, _sp.list2cmdline(sys.argv[1:]),
                                                     os.path.dirname(sys.executable), 1)
            if int(_r) > 32:
                sys.exit(0)
    except SystemExit:
        raise
    except Exception:
        pass

os.makedirs(BASE_DIR, exist_ok=True)
PROJECTS_DIR = os.path.join(BASE_DIR, "projects")
PROJECT_FOLDERS = {"mp": "multiplayer", "sp": "singleplayer"}
EXPORTS_DIR = os.path.join(BASE_DIR, "exported")
SP_DIR = os.path.join(BASE_DIR, "singleplayer")
DATA_DIR = os.path.join(BASE_DIR, "data")
PREFABS_DIR = os.path.join(DATA_DIR, "prefabs")   # sets of items the user saved to place again in any project
CONFIG_FILE = os.path.join(DATA_DIR, "config.json")
CACHE_DIR = os.path.join(DATA_DIR, "cache")
COMPILE_SOURCES_DIR = os.path.join(ROOT_DIR, "compile-sources")
COMPILE_CACHE_DIR = os.path.join(COMPILE_SOURCES_DIR, "cache")
COMPILE_MODELS_DIR = os.path.join(COMPILE_SOURCES_DIR, "models")
# CACHE_DIR is always the data folder (writing). In the source code, the files that ship ready in
# compile-sources/cache are read from there as a fallback, but nothing generated at runtime is written to the repository.
THUMBS_DIR = os.path.join(CACHE_DIR, "thumbnails") if os.path.isdir(os.path.join(CACHE_DIR, "thumbnails")) or not os.path.isdir(os.path.join(CACHE_DIR, "miniaturas")) else os.path.join(CACHE_DIR, "miniaturas")
ANIM_CACHE_DIR = os.path.join(CACHE_DIR, "animations") if os.path.isdir(os.path.join(CACHE_DIR, "animations")) or not os.path.isdir(os.path.join(CACHE_DIR, "animacoes")) else os.path.join(CACHE_DIR, "animacoes")
def resolve_webview_dir():
    """Resolves the browser data folder (WebView2).
    
    Microsoft Edge WebView2 explicitly forbids creating the User Data Folder
    inside 'Program Files', 'Program Files (x86)', 'Windows' or protected folders,
    because the sandboxed child processes run with restricted tokens. If the editor is
    in Program Files or writing fails, it falls back safely to %LOCALAPPDATA%.
    """
    cand = os.path.join(DATA_DIR, "browser")
    abs_cand = os.path.abspath(cand).lower()
    restricted_keywords = ["program files", "program files (x86)", "windows", "system32"]
    for env_var in ("ProgramFiles", "ProgramFiles(x86)", "ProgramW6432", "SystemRoot", "windir"):
        val = os.environ.get(env_var)
        if val:
            restricted_keywords.append(os.path.abspath(val).lower())
    is_restricted = any(kw in abs_cand for kw in restricted_keywords if kw)
    if not is_restricted:
        try:
            os.makedirs(cand, exist_ok=True)
            test_file = os.path.join(cand, ".perm_test")
            with open(test_file, "w") as f:
                f.write("1")
            os.remove(test_file)
            return cand
        except Exception:
            pass
    local_app = os.environ.get("LOCALAPPDATA") or os.environ.get("APPDATA")
    if local_app:
        fallback = os.path.join(local_app, "SA Map Studio", "browser")
    else:
        fallback = os.path.join(tempfile.gettempdir(), "SA Map Studio", "browser")
    try:
        os.makedirs(fallback, exist_ok=True)
        return fallback
    except Exception:
        fallback_tmp = os.path.join(tempfile.gettempdir(), "samapstudio_browser")
        os.makedirs(fallback_tmp, exist_ok=True)
        return fallback_tmp

WEBVIEW_DIR = resolve_webview_dir()
LOGS_DIR = os.path.join(DATA_DIR, "logs")
TEST_DIR = os.path.join(BASE_DIR, "test-server")
if FROZEN:
    MODELS_DIR = os.path.join(APP_DIR, "models")
    if not os.path.isdir(MODELS_DIR):
        alt_m = os.path.join(os.path.dirname(os.path.abspath(sys.executable)), "models")
        if os.path.isdir(alt_m):
            MODELS_DIR = alt_m
else:
    MODELS_DIR = os.path.join(COMPILE_SOURCES_DIR, "models")
IS_WINDOWS = os.name == "nt"


LOG_FILE_PATH = os.path.join(LOGS_DIR, "sa-map-studio.log")
LOG_MAX_BYTES = 5 * 1024 * 1024  # a bigger log is moved to sa-map-studio.log.1 (only one old copy is kept)
_LOG_LOCK = threading.Lock()


def rotate_log():
    """Keeps the log small: when it passes LOG_MAX_BYTES it becomes the .1 copy and a new one starts."""
    try:
        if os.path.getsize(LOG_FILE_PATH) > LOG_MAX_BYTES:
            os.replace(LOG_FILE_PATH, LOG_FILE_PATH + ".1")
    except OSError:
        pass  # missing, or held open by the windowed .exe (rotated again on the next start)


def read_log_tail(lines=300, max_bytes=512 * 1024):
    """The last lines of the log, reading only its end."""
    with open(LOG_FILE_PATH, "rb") as f:
        f.seek(0, os.SEEK_END)
        size = f.tell()
        f.seek(max(0, size - max_bytes))
        data = f.read()
    text = data.decode("utf-8", errors="replace").splitlines()
    if size > max_bytes and text:
        text = text[1:]  # the first line was cut in the middle
    return [line.rstrip() for line in text][-lines:]


def append_to_log(message, prefix="LOG"):
    """Writes a timestamped line to the sa-map-studio.log file."""
    now_str = time.strftime("[%Y-%m-%d %H:%M:%S]")
    line = f"{now_str} [{prefix}] {message}\n"
    try:
        os.makedirs(LOGS_DIR, exist_ok=True)
        with _LOG_LOCK:
            rotate_log()
            with open(LOG_FILE_PATH, "a", encoding="utf-8") as f:
                f.write(line)
    except Exception:
        pass

class TeeLogger:
    def __init__(self, filename, stream=None):
        self.filename = filename
        self.stream = stream

    def write(self, msg):
        if self.stream:
            try:
                self.stream.write(msg)
                self.stream.flush()
            except Exception:
                pass
        if msg and msg.strip():
            append_to_log(msg.strip(), "SYS")

    def flush(self):
        if self.stream:
            try:
                self.stream.flush()
            except Exception:
                pass


def setup_logging():
    """Sets up the redirection of the logs to the log file."""
    if sys.stdout is None or sys.stderr is None:
        try:
            os.makedirs(LOGS_DIR, exist_ok=True)
            rotate_log()  # before it is held open for the whole session
            _log = open(LOG_FILE_PATH, "a", encoding="utf-8", buffering=1)
        except OSError:
            _log = open(os.devnull, "w")
        sys.stdout = sys.stdout or _log
        sys.stderr = sys.stderr or _log
    elif not isinstance(sys.stdout, TeeLogger):
        sys.stdout = TeeLogger(LOG_FILE_PATH, sys.stdout)
        sys.stderr = TeeLogger(LOG_FILE_PATH, sys.stderr)



MIME = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
    ".bmp": "image/bmp",
    ".gif": "image/gif",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".ttf": "font/ttf",
    ".woff2": "font/woff2",
    ".txt": "text/plain; charset=utf-8",
    ".webm": "video/webm",
    ".wav": "audio/wav",
    ".ogg": "audio/ogg",
}


# ---------------------------------------------------------------------------
# Utilities
# ---------------------------------------------------------------------------
def resolve_ci(root, rel):
    """Resolves a relative path ignoring case (gta.dat uses mixed case)."""
    parts = [p for p in re.split(r"[\\/]+", rel) if p and p != "."]
    cur = root
    for part in parts:
        if part == ".." or ":" in part or "\0" in part:  # no going up, no drive letter (C:) and no stream (file:x)
            return None
        cand = os.path.join(cur, part)
        if os.path.exists(cand):
            cur = cand
            continue
        try:
            low = part.lower()
            match = next((n for n in os.listdir(cur) if n.lower() == low), None)
        except OSError:
            return None
        if match is None:
            return None
        cur = os.path.join(cur, match)
    return cur


def safe_join(base, rel):
    """base/rel only when it stays inside base (no "..", drive letter, UNC path or stream). None otherwise."""
    parts = [p for p in re.split(r"[\\/]+", str(rel or "")) if p and p != "."]
    if not parts or any(p == ".." or ":" in p or "\0" in p for p in parts):
        return None
    root = os.path.abspath(base)
    full = os.path.normpath(os.path.join(root, *parts))
    try:
        if os.path.commonpath([os.path.normcase(root), os.path.normcase(full)]) != os.path.normcase(root):
            return None
    except ValueError:
        return None
    return full


def replace_retry(src, dst, tries=40, delay=0.05):
    """os.replace that waits a moment when Windows holds the target open (another request reading it)."""
    for attempt in range(tries):
        try:
            return os.replace(src, dst)
        except PermissionError:
            if attempt == tries - 1:
                raise
            time.sleep(delay)


def has_files(folder):
    return any(names for _, _, names in os.walk(folder))


def drop_empty_dirs(folder):
    """Removes the empty folders of a folder, and itself when nothing is left in it."""
    for d, _, _ in os.walk(folder, topdown=False):
        try:
            os.rmdir(d)  # only when nothing is inside
        except OSError:
            pass


def move_dir(src, dst, first=(), last=(), keep=False):
    """Renames a folder. Windows refuses it while something is open anywhere inside it, even a window of File Explorer in one of its folders: what is in
    it then goes piece by piece, which such a window does not stop. dst may be there only without files. All or nothing: on an error everything goes back.
    first, last: names that go before and after the others; keep: the folders that could not be renamed stay in src, empty (for new files to come in)."""
    if os.path.exists(dst):
        if has_files(dst):
            raise FileExistsError(17, "The folder exists", dst)
    else:
        try:
            return replace_retry(src, dst, 8)
        except PermissionError:
            pass
    done = []

    def inside(a, b):
        os.makedirs(b, exist_ok=True)
        for n in sorted(os.listdir(a), key=lambda n: (n in last, n not in first)):
            x, y = os.path.join(a, n), os.path.join(b, n)
            if os.path.isdir(x):
                try:
                    if not keep and not os.path.exists(y):
                        replace_retry(x, y, 2)
                        done.append((x, y))
                        continue
                except PermissionError:
                    pass
                inside(x, y)
            else:
                replace_retry(x, y, 20)
                done.append((x, y))
    try:
        inside(src, dst)
    except OSError:
        for x, y in reversed(done):
            replace_retry(y, x)
        drop_empty_dirs(dst)
        raise
    if not keep:
        drop_empty_dirs(src)


GTA_EXES =("gta_sa.exe", "gta-sa.exe", "gta.exe", "samp.exe")


def get_canonical_default_gta():
    """Default install folder of GTA San Andreas on this machine (Windows Program Files (x86))."""
    pf86 = os.environ.get("ProgramFiles(x86)")
    if pf86:
        return os.path.join(pf86, "Rockstar Games", "GTA San Andreas")
    pf = os.environ.get("ProgramFiles") or r"C:\Program Files"
    return os.path.join(pf, "Rockstar Games", "GTA San Andreas")


def get_default_gta_candidates():
    """Default install folders, in priority order (x86 first, then Program Files)."""
    cands = [get_canonical_default_gta()]
    for env in ("ProgramFiles", "ProgramW6432"):
        base = os.environ.get(env)
        if base:
            cands.append(os.path.join(base, "Rockstar Games", "GTA San Andreas"))
    out = []
    for c in cands:
        if os.path.normcase(os.path.abspath(c)) not in [os.path.normcase(os.path.abspath(o)) for o in out]:
            out.append(c)
    return out


def has_gta_exe(path):
    return bool(path) and any(resolve_ci(path, exe) for exe in GTA_EXES)


def looks_like_gta_dir(path):
    """Folder that is a GTA install (has the game executable), even if it is incomplete."""
    if not path or not os.path.isdir(path) or not has_gta_exe(path):
        return False
    return bool(resolve_ci(path, "models") or resolve_ci(path, "data") or resolve_ci(path, "anim"))


def is_gta_dir(path):
    """Checks (read-only, changes nothing) whether the folder is a complete GTA San Andreas install."""
    if not path or not os.path.isdir(path):
        return False
    if not os.path.isfile(resolve_ci(path, "data/gta.dat") or ""):
        return False
    if not has_gta_exe(path):
        return False
    return bool(resolve_ci(path, "models/gta3.img") or resolve_ci(path, "models/gta_int.img"))


_CONFIG_LOCK = threading.RLock()  # requests at the start read and write config.json at the same time


def load_config():
    with _CONFIG_LOCK:
        try:
            with open(CONFIG_FILE, "r", encoding="utf-8") as f:
                return json.load(f)
        except (OSError, ValueError):
            return {}


def save_config(cfg):
    with _CONFIG_LOCK:
        os.makedirs(DATA_DIR, exist_ok=True)
        tmp = CONFIG_FILE + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(cfg, f, indent=2, ensure_ascii=False)
        replace_retry(tmp, CONFIG_FILE)


def update_config(**values):
    with _CONFIG_LOCK:
        cfg = load_config()
        cfg.update(values)
        save_config(cfg)


def gta_problem(path):
    """Explains why the folder is not usable (or returns "" if everything is fine)."""
    if not path or not os.path.isdir(path):
        return "Não encontrei os arquivos do GTA San Andreas nessa pasta. Escolha a pasta onde fica o gta_sa.exe."
    if is_gta_dir(path):
        return ""
    if os.path.isdir(resolve_ci(path, "Gameface") or "") or os.path.isdir(resolve_ci(path, "SanAndreas") or ""):
        return "Essa é a versão Definitive Edition. O editor precisa do GTA San Andreas original (o mesmo que roda o SA-MP)."
    if not has_gta_exe(path):
        return "Não encontrei os arquivos do GTA San Andreas nessa pasta. Escolha a pasta onde fica o gta_sa.exe."
    if not os.path.isfile(resolve_ci(path, "data/gta.dat") or ""):
        return "A instalação do GTA San Andreas nessa pasta está incompleta: falta o arquivo data/gta.dat."
    return "A instalação do GTA San Andreas nessa pasta está incompleta: falta o arquivo models/gta3.img."


def registry_candidates():
    """Known GTA paths in the Windows registry (SAMP, Rockstar Games, Steam and MTA)."""
    out = []
    if not IS_WINDOWS:
        return out
    try:
        import winreg
    except ImportError:
        return out

    reg_locations = [
        # SAMP
        (winreg.HKEY_CURRENT_USER, r"Software\SAMP", "gta_sa_exe", True),
        (winreg.HKEY_LOCAL_MACHINE, r"Software\SAMP", "gta_sa_exe", True),
        (winreg.HKEY_LOCAL_MACHINE, r"Software\WOW6432Node\SAMP", "gta_sa_exe", True),
        # Rockstar Games
        (winreg.HKEY_LOCAL_MACHINE, r"Software\Rockstar Games\GTA San Andreas\Installation", "ExePath", True),
        (winreg.HKEY_LOCAL_MACHINE, r"Software\WOW6432Node\Rockstar Games\GTA San Andreas\Installation", "ExePath", True),
        (winreg.HKEY_CURRENT_USER, r"Software\Rockstar Games\GTA San Andreas\Installation", "ExePath", True),
        (winreg.HKEY_LOCAL_MACHINE, r"Software\Rockstar Games\Grand Theft Auto San Andreas", "InstallFolder", False),
        (winreg.HKEY_LOCAL_MACHINE, r"Software\WOW6432Node\Rockstar Games\Grand Theft Auto San Andreas", "InstallFolder", False),
        # MTA San Andreas
        (winreg.HKEY_LOCAL_MACHINE, r"Software\Multi Theft Auto: San Andreas All\Common", "GTA:SA Path", False),
        (winreg.HKEY_LOCAL_MACHINE, r"Software\WOW6432Node\Multi Theft Auto: San Andreas All\Common", "GTA:SA Path", False),
        (winreg.HKEY_CURRENT_USER, r"Software\Multi Theft Auto: San Andreas All\Common", "GTA:SA Path", False),
    ]

    for root, key_path, val_name, is_exe in reg_locations:
        try:
            with winreg.OpenKey(root, key_path) as k:
                val, _ = winreg.QueryValueEx(k, val_name)
                if val:
                    val = str(val).strip().strip('"')
                    p = os.path.dirname(val) if is_exe else val
                    if p and p not in out and os.path.isdir(p):
                        out.append(p)
        except OSError:
            pass

    # Steam
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Valve\Steam") as k:
            steam, _ = winreg.QueryValueEx(k, "SteamPath")
            if steam:
                libs = [steam]
                vdf = os.path.join(steam, "steamapps", "libraryfolders.vdf")
                if os.path.isfile(vdf):
                    with open(vdf, "r", encoding="utf-8", errors="ignore") as f:
                        libs += re.findall(r'"path"\s+"([^"]+)"', f.read())
                for lib in libs:
                    for gta_name in ("Grand Theft Auto San Andreas", "GTA San Andreas"):
                        sp = os.path.join(lib.replace("\\\\", "\\"), "steamapps", "common", gta_name)
                        if sp not in out and os.path.isdir(sp):
                            out.append(sp)
    except OSError:
        pass

    return out


def get_other_gta_candidates():
    """Other possible locations of GTA San Andreas (outside the default folder), on any Windows machine."""
    out = []
    seen = {os.path.normcase(os.path.abspath(c)) for c in get_default_gta_candidates()}

    def add(p):
        if not p:
            return
        key = os.path.normcase(os.path.abspath(p))
        if key not in seen and os.path.isdir(p):
            seen.add(key)
            out.append(p)

    # 1. Windows registry (SA-MP, Rockstar Games, Steam and MTA)
    for p in registry_candidates():
        add(p)

    # 2. Common folders on all drives
    drives = []
    if IS_WINDOWS:
        import string
        drives = [f"{d}:\\" for d in string.ascii_uppercase if os.path.exists(f"{d}:\\")]
    common_bases = (
        r"Program Files (x86)\Rockstar Games\GTA San Andreas",
        r"Program Files\Rockstar Games\GTA San Andreas",
        r"Rockstar Games\GTA San Andreas",
        r"Games\GTA San Andreas",
        r"Jogos\GTA San Andreas",
        r"GTA San Andreas",
        r"SteamLibrary\steamapps\common\Grand Theft Auto San Andreas",
        r"Steam\steamapps\common\Grand Theft Auto San Andreas",
    )
    for drv in drives:
        for cb in common_bases:
            add(os.path.join(drv, cb))

    # 3. One level inside each drive's game folders (names with "gta" or "san andreas")
    scan_roots = ("Games", "Jogos", "Rockstar Games", r"SteamLibrary\steamapps\common", r"Steam\steamapps\common")
    for drv in drives:
        for sroot in scan_roots:
            pdir = os.path.join(drv, sroot)
            if not os.path.isdir(pdir):
                continue
            try:
                entries = sorted(os.listdir(pdir), key=str.lower)
            except OSError:
                continue
            for entry in entries:
                el = entry.lower()
                if "gta" in el or "san andreas" in el:
                    add(os.path.join(pdir, entry))
    return out


def detect_gta(saved_path=""):
    """Detects the GTA San Andreas folder (read-only, never changes the game folders):
    1. The saved path, if it is still valid.
    2. The default install folder, always first when it has the game files.
    3. If the default one does not exist or is incomplete: Windows registry and other drives.
    4. If nothing is found: returns the default folder as a suggestion (the error only shows when moving on).
    """
    if saved_path and is_gta_dir(saved_path):
        return saved_path
    for cand in get_default_gta_candidates():
        if is_gta_dir(cand):
            return cand
    for cand in get_other_gta_candidates():
        if is_gta_dir(cand):
            return cand
    return get_canonical_default_gta()


def browse_folder(initial="", title="Escolha uma pasta"):
    """Opens the Windows dialog to choose a folder."""
    if State.window is not None:
        try:
            import webview
            kind = getattr(getattr(webview, "FileDialog", None), "FOLDER", None) or webview.FOLDER_DIALOG
            res = State.window.create_file_dialog(kind, directory=initial or "")
            return (res[0] if isinstance(res, (list, tuple)) else res) or ""
        except Exception:
            pass
    result = {"path": ""}

    def run():
        try:
            import tkinter
            from tkinter import filedialog
            root = tkinter.Tk()
            root.withdraw()
            root.attributes("-topmost", True)
            result["path"] = filedialog.askdirectory(title=title, initialdir=initial or None, mustexist=True) or ""
            root.destroy()
        except Exception:
            result["path"] = ""
    t = threading.Thread(target=run)
    t.start()
    t.join()
    return os.path.normpath(result["path"]) if result["path"] else ""


def browse_file(initial="", title="Escolha um arquivo", kind=("DLL", "*.dll")):
    """Opens the Windows dialog to choose one file."""
    kinds = kind if isinstance(kind, list) else [kind]   # (one kind of file, or a list of them)
    if State.window is not None:
        try:
            import webview
            mode = getattr(getattr(webview, "FileDialog", None), "OPEN", None) or webview.OPEN_DIALOG
            res = State.window.create_file_dialog(mode, directory=initial or "", file_types=tuple("%s (%s)" % k for k in kinds))
            res = res[0] if isinstance(res, (list, tuple)) and res else res
            return os.path.normpath(res) if res else ""
        except Exception:
            pass
    result = {"path": ""}

    def run():
        try:
            import tkinter
            from tkinter import filedialog
            root = tkinter.Tk()
            root.withdraw()
            root.attributes("-topmost", True)
            result["path"] = filedialog.askopenfilename(title=title, initialdir=initial or None, filetypes=list(kinds)) or ""
            root.destroy()
        except Exception:
            result["path"] = ""
    t = threading.Thread(target=run)
    t.start()
    t.join()
    return os.path.normpath(result["path"]) if result["path"] else ""


def projects_dir(mode):
    return os.path.join(PROJECTS_DIR, PROJECT_FOLDERS.get(mode, PROJECT_FOLDERS["mp"]))


def migrate_projects():
    """Projects saved loose in projects/ (older versions) go to projects/multiplayer or projects/singleplayer."""
    if not os.path.isdir(PROJECTS_DIR):
        return
    for n in os.listdir(PROJECTS_DIR):
        src = os.path.join(PROJECTS_DIR, n)
        if not (os.path.isfile(src) and n.lower().endswith(".json")):
            continue
        mode = "mp"
        try:
            with open(src, "r", encoding="utf-8", errors="replace") as f:
                data = json.load(f)
            if isinstance(data, dict) and data.get("mode") == "sp":
                mode = "sp"
        except Exception:
            pass
        dst_dir = projects_dir(mode)
        os.makedirs(dst_dir, exist_ok=True)
        dst = os.path.join(dst_dir, n)
        if os.path.exists(dst):
            dst = os.path.join(dst_dir, "old-" + n)
        try:
            shutil.move(src, dst)
        except OSError:
            pass
    migrate_versions()
    migrate_models()


WINDOWS_RESERVED = {"con", "prn", "aux", "nul"} | {"com%d" % i for i in range(1, 10)} | {"lpt%d" % i for i in range(1, 10)}


def safe_name(name):
    name = re.sub(r"[^\w\-. ()]+", "_", name, flags=re.UNICODE).strip(" .")
    name = name[:80] or "sem_nome"
    if name.split(".", 1)[0].strip().lower() in WINDOWS_RESERVED:
        name = "_" + name  # CON, NUL, COM1... are devices on Windows, not files
    return name


# ---------------------------------------------------------------------------
# Singleplayer: mods for the Modloader (a folder of loose files, the game's own files are never changed)
# ---------------------------------------------------------------------------
SP_MAX_ASSET = 64 * 1024 * 1024
SP_MARK = ".samapstudio-mod"
SP_MAX_BYTES = 300 * 1024 * 1024
SP_TEMP = ".~"  # prefix of the folders an install uses while it swaps a mod (never listed as mods)
SP_OLD, SP_NEW, SP_GONE = SP_TEMP + "old-", SP_TEMP + "new-", SP_TEMP + "del-"  # the mod being replaced, the one taking its place, one being removed
# The only kinds of file the editor puts in a mod (scripts, models, collisions, textures, IDE/IPL, vehicle and weapon data, water, sky, game zones)
SP_FILE_EXTS = (".cs", ".dff", ".txd", ".col", ".ide", ".ipl")
SP_FILE_NAMES = tuple("nodes%d.dat" % i for i in range(64)) + ("roadblox.dat", "water.dat", "timecyc.dat", "handling.cfg", "weapon.dat", "object.dat", "readme.txt",
                                                         "info.zon", "map.zon", "popcycle.dat")


# The mod of the test of the AI (sp_live_start), made apart from the one of the project
SP_TEST_BUILD = os.path.join(DATA_DIR, "live-mod")


def sp_build_dir(name):
    return os.path.join(SP_DIR, safe_name(name), "modloader", safe_name(name))


OPEN_URLS = {
    "https://github.com/Walter-Correa/SA-Map-Studio",
    "https://claude.com/download",

    "https://github.com/cleolibrary/CLEO5/releases",
    "https://github.com/JuniorDjjr/CLEOPlus/releases",
    "https://github.com/ThirteenAG/Ultimate-ASI-Loader/releases",
    "https://www.mixmods.com.br/2026/05/modloader/",
}
SP_GROUP = "SA Map Studio"  # the folder of the editor's mods inside modloader: modloader/SA Map Studio/<project>/


def sp_group_dir():
    return os.path.join(State.gta_path, "modloader", SP_GROUP) if State.gta_path else ""


def sp_install_dir(name):
    return os.path.join(sp_group_dir(), safe_name(name)) if State.gta_path else ""


def sp_legacy_dir(name):
    """Where the first versions installed a mod: straight inside modloader."""
    return os.path.join(State.gta_path, "modloader", safe_name(name)) if State.gta_path else ""


SP_ID_RE = re.compile(r"[0-9a-f]{16}")


def sp_clean_id(value):
    """The permanent id of a project ('' when missing or malformed)."""
    value = str(value or "")
    return value if SP_ID_RE.fullmatch(value) else ""


def sp_mod_dirs():
    """Every installed mod folder of this editor, with its marker: [(folder, marker)]."""
    out = []
    for base in (sp_group_dir(), os.path.join(State.gta_path, "modloader") if State.gta_path else ""):
        if base and os.path.isdir(base):
            for n in sorted(os.listdir(base), key=str.lower):
                d = os.path.join(base, n)
                if not n.startswith(SP_TEMP) and n != SP_TEST_MOD and os.path.isfile(os.path.join(d, SP_MARK)):
                    out.append((d, sp_marker(d)))
    return out


def sp_find_id(mod_id):
    """The installed mod folder that carries this project id ('' if none)."""
    if not mod_id:
        return ""
    for d, m in sp_mod_dirs():
        if m.get("id") == mod_id:
            return d
    return ""


def sp_adopt(folder, name):
    """The project's mod sits under another folder name (the project was renamed, or an old version installed it
    straight inside modloader): it moves to the project's current name. Stays put when that name is taken or the
    folder cannot be moved (the game holds its files)."""
    dst = sp_install_dir(name)
    if not dst or os.path.normcase(os.path.abspath(folder)) == os.path.normcase(os.path.abspath(dst)):
        return folder
    if os.path.exists(dst) or sp_game_running(sp_game_exe()):  # (the scripts of a running game still look for the old name)
        return folder
    try:
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        move_dir(folder, dst, first=(SP_MARK,))
    except OSError:
        return folder
    mark = sp_marker(dst)
    if mark:
        mark["name"] = name
        try:
            with open(os.path.join(dst, SP_MARK), "w", encoding="utf-8") as f:
                json.dump(mark, f)
        except OSError:
            pass
    sp_tidy_group()
    return dst


def sp_installed_dir(name, mod_id=""):
    """The folder where this project's mod is installed now ('' if it is not). The permanent id wins over the name:
    a mod found by id is renamed to the project's current name. Mods without an id are still found by the name."""
    mod_id = sp_clean_id(mod_id)
    if mod_id:
        d = sp_find_id(mod_id)
        if d:
            return sp_adopt(d, name)
    for d in (sp_install_dir(name), sp_legacy_dir(name)):
        if d and os.path.isfile(os.path.join(d, SP_MARK)):
            other = sp_clean_id(sp_marker(d).get("id"))
            if not mod_id or not other or other == mod_id:
                return d
    return ""


def sp_project_ids():
    """Permanent id -> name of the Singleplayer projects (ids shared by two projects are left out)."""
    ids, seen = {}, set()
    pdir = projects_dir("sp")
    if os.path.isdir(pdir):
        for n in os.listdir(pdir):
            if not n.lower().endswith(".json"):
                continue
            try:
                with open(os.path.join(pdir, n), "r", encoding="utf-8", errors="replace") as f:
                    data = json.load(f)
            except Exception:
                continue
            mod_id = sp_clean_id(data.get("modId")) if isinstance(data, dict) else ""
            if not mod_id:
                continue
            if mod_id in seen:
                ids.pop(mod_id, None)
                continue
            seen.add(mod_id)
            ids[mod_id] = str(data.get("name") or n[:-5])
    return ids


def sp_tidy_group():
    """The editor's folder inside modloader exists only while it holds a mod of the editor."""
    g = sp_group_dir()
    if not g or not os.path.isdir(g):
        return
    if any(not n.startswith(SP_TEMP) and os.path.isfile(os.path.join(g, n, SP_MARK)) for n in os.listdir(g)):
        return
    sp_clear_temp(g)
    sp_live_sweep()
    try:
        os.rmdir(g)  # only when nothing else is inside
    except OSError:
        pass


def sp_game_exe():
    for n in ("gta_sa.exe", "gta-sa.exe", "gta.exe"):
        p = resolve_ci(State.gta_path, n) if State.gta_path else None
        if p and os.path.isfile(p):
            return p
    return ""


def sp_game_running(exe):
    if not exe:
        return False
    name = os.path.basename(exe).lower()
    if name == "gta_sa.exe" and game_window.game_there():  # (one with another name, or one that has not let go of everything yet: a new game would close at once)
        return True
    try:
        out = subprocess.run(["tasklist", "/FI", "IMAGENAME eq " + name, "/NH"], capture_output=True, text=True, errors="replace",
                             creationflags=0x08000000 if IS_WINDOWS else 0, timeout=10).stdout.lower()
        return name in out
    except Exception:
        return False


ASI_LOADERS = ("dinput8.dll", "vorbisfile.dll", "vorbishooked.dll", "d3d9.dll", "ddraw.dll")


def sp_has_modloader():
    gta = State.gta_path or ""
    return bool(gta and resolve_ci(gta, "modloader.asi") and resolve_ci(gta, "modloader/.data"))


def sp_has_asi_loader():
    gta = State.gta_path or ""
    return bool(gta) and any(resolve_ci(gta, n) for n in ASI_LOADERS)


def sp_has_cleo_plus():
    """The CLEO+ plugin, which the scripts need to keep the mod out of the saved games."""
    gta = State.gta_path or ""
    return bool(gta) and any(resolve_ci(gta, p) for p in ("cleo/CLEO+.cleo", "cleo/CLEOPlus.cleo", "cleo/cleo_plugins/CLEO+.cleo", "cleo/cleo_plugins/CLEOPlus.cleo"))


def sp_has_cleo5():
    """CLEO 5: the live test starts scripts from outside the game folder, which CLEO 4 does not do."""
    gta = State.gta_path or ""
    return bool(gta) and any(resolve_ci(gta, p) for p in ("cleo/.config/sa.json", "cleo/cleo_plugins/SA.MemoryOperations.cleo"))


def sp_has_limits():
    """A limit adjuster (Open Limit Adjuster, fastman92's...): without one the game has room for 16 new models only (see MODEL_ROOM in singleplayer.js)."""
    gta = State.gta_path or ""
    base = resolve_ci(gta, "modloader") if gta else None
    dirs = [gta] + [d for d in (resolve_ci(gta, n) for n in ("scripts", "plugins")) if d] if gta else []
    try:
        mods = [e.path for e in os.scandir(base) if e.is_dir() and not e.name.startswith(".")] if base else []
    except OSError:
        mods = []
    for d in mods:                                    # (the Modloader also loads the plugins that are inside a mod)
        dirs.append(d)
        try:
            dirs += [e.path for e in os.scandir(d) if e.is_dir()]
        except OSError:
            pass
    for d in dirs:
        try:
            if any(f.lower().endswith(".asi") and "limitadjuster" in re.sub(r"[ ._-]", "", f.lower()) for f in os.listdir(d)):
                return True
        except OSError:
            pass
    return False


def sp_sampfuncs():
    """SAMPFUNCS.asi in the game folder (it stops the scripts of the story of the game) while the user has not chosen to go on with it."""
    gta = State.gta_path or ""
    return bool(gta and resolve_ci(gta, "SAMPFUNCS.asi")) and not load_config().get("sampfuncs_continue")


def sp_missing():
    """What the game folder lacks to install and run a mod: the game itself, an ASI Loader and the Modloader."""
    out = []
    if not sp_game_exe():
        out.append("game")
    if not sp_has_asi_loader():
        out.append("asi")
    if not sp_has_modloader():
        out.append("modloader")
    return out


def sp_status(name, was="", mod_id=""):
    gta = State.gta_path or ""
    exe = sp_game_exe()
    built = sp_build_dir(name)
    inst = sp_installed_dir(name, mod_id)
    renamed = False
    if not inst and was and was != name:
        # The project was renamed after the mod was installed: the mod is still there with the old name
        inst = sp_installed_dir(was)
        renamed = bool(inst)
    inst = inst or sp_install_dir(name)
    return {
        "ok": True,
        "hasModloader": sp_has_modloader(), "asiLoader": sp_has_asi_loader(), "missing": sp_missing(), "hasCleo": bool(gta and resolve_ci(gta, "CLEO.asi")), "hasCleoPlus": sp_has_cleo_plus(), "hasCleo5": sp_has_cleo5(), "hasLimits": sp_has_limits(), "sampfuncs": sp_sampfuncs(),
        "built": os.path.isdir(built), "builtPath": built,
        "installed": bool(inst) and os.path.isfile(os.path.join(inst, SP_MARK)),
        "installPath": inst, "renamed": renamed,
        "builtHash": sp_marker(built).get("hash", ""), "installedHash": sp_marker(inst).get("hash", "") if inst else "",
        "gameFound": bool(exe), "gameRunning": bool(exe) and sp_game_running(exe), "testOpen": sp_live_open(),
    }


def sp_readme(name, info):
    info = info if isinstance(info, dict) else {}
    return "\r\n".join([
        "%s - mod made with SA Map Studio (Singleplayer)" % name,
        "",
        "Install: put this folder inside 'modloader' in the GTA San Andreas folder (the editor can do it for you).",
        "Remove: delete this folder. The original game files are never changed.",
    ] + (["Needs these other mods in the 'modloader' folder too (without them the game closes while it loads): " + ", ".join(str(x)[:80] for x in info["needs"][:50])]
         if isinstance(info.get("needs"), list) and info["needs"] else []) + (["Records of the races: the game writes one .ini file for each race, in the folder 'races'."] if info.get("races") else []) + [
    ] + (["Needs a limit adjuster in the game folder (Open Limit Adjuster, for example: https://github.com/GTAmodding/III.VC.SA.LimitAdjuster): the mod adds more new models than the game has room for, and without it the game closes while it loads."] if info.get("limits") else []) + (
        ["Sky and weather: the game's timecyc.dat is in the folder 'world', with the colors of %d hours changed. The game uses only one timecyc.dat: another mod with its own and a higher priority in modloader.ini wins over this one." % info["sky"]]
        if isinstance(info.get("sky"), int) and info["sky"] > 0 else []) + (
        ["Radar and map of the pause menu: %d of the game's radar pictures (radarNN.txd of gta3.img) are in the folder 'radar', drawn again with the changes of the map. Another radar mod with a higher priority in modloader.ini wins over this one." % info["radar"]]
        if isinstance(info.get("radar"), int) and info["radar"] > 0 else []) + [
        "",
        "New objects: %s, new parked vehicles: %s" % (info.get("objects", 0), info.get("vehicles", 0)),
        "Original objects removed (buried below the map): %s, IPL files patched: %s" % (info.get("buried", 0), info.get("patched", 0)),
        "",
        "Lines for the game's data files (the Modloader reads them from here and merges them into gta.dat):",
    ] + [str(x) for x in (info.get("dataLines") or []) if re.match(r"^(IPL|IDE) [A-Za-z0-9_ ./\\-]+$", str(x))] + [""])


def sp_marker(folder):
    """What the editor wrote in a mod folder when it built it ({} for an old or foreign folder)."""
    try:
        with open(os.path.join(folder, SP_MARK), "r", encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


# The records of the races (js/formats/cleoRaceStats.js): the game writes <script of the race>.ini beside the script, and <...>_old.ini for one it could
# not read. They are the player's: an install keeps the ones of the races that are still in the project, and the others go to the Recycle Bin
SP_RECORDS_RE = re.compile(r"samsp_.+\.ini", re.I)


def sp_records(folder):
    """The records of the races in a mod folder (full paths)."""
    d = os.path.join(folder, "races") if folder else ""
    if not d or not os.path.isdir(d):
        return []
    return [os.path.join(d, n) for n in sorted(os.listdir(d)) if SP_RECORDS_RE.fullmatch(n) and os.path.isfile(os.path.join(d, n))]


def sp_rmtree(folder):
    """Deletes a mod folder of this program. Windows does not delete a read-only file, so the files in it stop being it first
    (one left behind would stop the next installs)."""
    for root, _, names in os.walk(folder):
        for n in names:
            try:
                os.chmod(os.path.join(root, n), stat.S_IREAD | stat.S_IWRITE)
            except OSError:
                pass
    shutil.rmtree(folder, ignore_errors=True)


def sp_record_owner(path, races):
    """(the uid of the race a file of records belongs to, whether it is one the game put aside). The file tells it; one without it (changed by hand) goes by
    its name, with the races of the mod it is in."""
    stem = os.path.basename(path)[:-4]
    aside = stem.lower().endswith("_old")
    if aside:
        stem = stem[:-4]
    try:
        with open(path, "rb") as f:
            m = re.search(rb"^Id=([\w-]+)[ \t]*\r?$", f.read(4096), re.M)
        if m:
            return m.group(1).decode("ascii"), aside
    except (OSError, UnicodeDecodeError):
        pass
    return next((r["uid"] for r in races if r["file"].lower() == stem.lower()), ""), aside


def sp_races(value):
    """The races of a mod, as its marker tells them: [{uid, file, name}]."""
    out = []
    for r in value if isinstance(value, list) else []:
        if isinstance(r, dict) and re.fullmatch(r"[\w-]{1,40}", str(r.get("uid") or "")) and re.fullmatch(r"samsp_[\w-]{1,80}", str(r.get("file") or "")):
            out.append({"uid": str(r["uid"]), "file": str(r["file"]), "name": str(r.get("name") or "")})
    return out


def sp_record_rename(path, name):
    """The name of the race inside its records (the top of the file keeps its size: the game writes over it)."""
    try:
        with open(path, "r+b") as f:
            m = re.search(rb"^Name=([^\r\n]*)", f.read(4096), re.M)
            if not m:
                return
            new = name.encode("utf-8")[:len(m.group(1))].decode("utf-8", "ignore").encode("utf-8").ljust(len(m.group(1)))
            if new != m.group(1):
                f.seek(m.start(1))
                f.write(new)
    except OSError:
        pass  # only the name shown in it


def sp_carry_records(old_dirs, new):
    """Copies to the new mod (a folder not in use yet) the records of the races it still has, each with the name its race has now. Returns the names of
    the ones left out."""
    races = {r["uid"]: r for r in sp_races(sp_marker(new).get("races"))}
    found, left = {}, []
    for d in old_dirs:
        had = sp_races(sp_marker(d).get("races"))
        for path in sp_records(d):
            uid, aside = sp_record_owner(path, had)
            if uid in races:
                found.setdefault((uid, aside), []).append(path)
            else:
                left.append(path)
    for (uid, aside), paths in found.items():
        paths.sort(key=os.path.getmtime, reverse=True)  # two of one race (one given back from the Recycle Bin): the last one written
        left += paths[1:]
        dst = os.path.join(new, "races", races[uid]["file"] + ("_old" if aside else "") + ".ini")
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copy2(paths[0], dst)
        os.chmod(dst, stat.S_IREAD | stat.S_IWRITE)  # (one made read-only would stay behind, or stop the game from writing it)
        sp_record_rename(dst, races[uid]["name"] or races[uid]["file"])
    return left


def sp_recycle_records(paths, folder):
    """Sends records to the Recycle Bin from the folder of their mod: the place where the Recycle Bin gives them back."""
    for path in paths:
        if not os.path.isfile(path):
            continue
        d = os.path.join(folder, "races")
        os.makedirs(d, exist_ok=True)
        stem = os.path.basename(path)[:-4]
        here = next(p for p in (os.path.join(d, stem + (" (%d)" % n if n else "") + ".ini") for n in range(1000)) if not os.path.exists(p))
        shutil.move(path, here)
        try:
            recycle(here)
        except OSError as err:  # in use: it stays there, and the next install sends it
            print("Race records: %r" % err)


def sp_only_records(folder):
    """A folder without our marker that only has records (given back by the Recycle Bin after the mod was uninstalled), or nothing at all (one that
    was open in another program when its mod left)."""
    return sorted(os.path.join(r, f) for r, _, fs in os.walk(folder) for f in fs) == sorted(sp_records(folder))


def sp_list_installed():
    """The mods of this editor inside the game's modloader folder (the ones with its marker). A mod whose id belongs
    to a project is renamed to that project's current name first."""
    ids = sp_project_ids()
    for d, m in sp_mod_dirs():
        proj = ids.get(sp_clean_id(m.get("id")))
        if proj:
            sp_adopt(d, proj)
    out = []
    # the editor's folder, and (mods installed by the first versions) the folder of modloader itself
    for d, m in sp_mod_dirs():
        n = os.path.basename(d)
        if not any(o["folder"] == n for o in out):
            mod_id = sp_clean_id(m.get("id"))
            row = {"folder": n, "name": m.get("name") or n, "hash": m.get("hash") or "", "id": mod_id,
                   "project": ids.get(mod_id, ""), "raceRecords": len(sp_records(d)), "time": os.path.getmtime(os.path.join(d, SP_MARK))}
            if isinstance(m.get("npcs"), int):
                row.update({k: m.get(k) if isinstance(m.get(k), int) else 0 for k in ("npcs", "guards", "enemies")})
            else:
                # built before the marker told the NPCs: whether it has NPC scripts at all
                row["npcScripts"] = any(re.search(r"_(npcs|followers)\d+\.cs$", f, re.I)
                                        for _, _, fs in os.walk(d) for f in fs)
            out.append(row)
    return out


# --- the other mods of the player's Modloader folder: what is in each one, for the editor to show the game as it will be (js/world/gameMods.js) ---
MODS_MAX_FILES = 200000
MODS_KINDS = (".dff", ".txd", ".col", ".ifp", ".ipl", ".ide", ".img", ".dat", ".cfg", ".zon")  # the files the editor reads
MODS_OTHER = {"scripts": (".cs", ".csa", ".csi", ".scm", ".fxt"), "plugins": (".asi", ".cleo", ".dll", ".lua"), "sounds": (".mp3", ".wav", ".ogg", ".flac")}
MODS_DAT_RE = re.compile(r"^(?:IDE|IPL|IMG|CDIMAGE|COLFILE \d|TEXDICTION|MODELFILE|HIERFILE) [^\\/]+[\\/].*\.(?:IDE|IPL|ZON|IMG|COL|TXD|DFF)$", re.I)
_mods_sniffed = {}  # (path, size, time) -> what was read of the file (binary IPL or not, lines of gta.dat in a text)


def mods_ini(folder):
    """The profile in use of modloader.ini (and .profiles/*.ini): {section: [(key, value)]} of it and of its parents, nearest first.
    The sections and the keys are in lower case."""
    sections = {}

    def read(path):
        try:
            with open(path, "rb") as f:
                text = f.read().decode("utf-8-sig", "replace")
        except OSError:
            return
        new, cur = {}, None
        for line in text.splitlines():
            line = re.split(r"[;#]", line, maxsplit=1)[0].strip()
            if line.startswith("[") and line.endswith("]"):
                cur = new.setdefault(line[1:-1].strip().lower(), [])
            elif line and cur is not None:
                k, _, v = line.partition("=")
                cur.append((k.strip().lower().replace("/", "\\").strip("\\"), v.strip()))
        for k, v in new.items():
            sections.setdefault(k, v)  # (a profile of modloader.ini comes before one of the same name in .profiles)

    read(os.path.join(folder, "modloader.ini"))
    extra = os.path.join(folder, ".profiles")
    if os.path.isdir(extra):
        for n in sorted(os.listdir(extra), key=str.lower):
            if n.lower().endswith(".ini"):
                read(os.path.join(extra, n))
    main = dict(sections.get("folder.config") or [])
    name = main.get("profile") or "Default"

    def part(profile, what):
        return sections.get("profiles.%s.%s" % (profile.lower(), what)) or []

    parents = [p.strip() for p in dict(part(name, "config")).get("parents", "").split(",") if p.strip() and not p.strip().startswith("$")]
    chain = [name] + [p for p in parents if p.lower() != name.lower()]
    cfg = {}
    for p in reversed(chain):
        cfg.update(part(p, "config"))
    lists = {}
    for what in ("priority", "ignorefiles", "ignoremods", "includemods"):
        rows = {}
        for p in chain:
            for k, v in part(p, what):
                rows.setdefault(k, v)
        lists[what] = rows
    names = {k.split(".")[1] for k in sections if k.startswith("profiles.") and k.count(".") >= 2}
    other = {k for p in names - {c.lower() for c in chain} for k, _ in part(p, "exclusivemods")}
    yes = lambda k: str(cfg.get(k, "")).strip().lower() in ("1", "true", "yes", "on")
    try:
        limit = max(1, int(main.get("prioritylimit") or 100))
    except ValueError:
        limit = 100
    return {"profile": name, "limit": limit, "none": yes("ignoreallmods") or yes("ignoreallfiles"), "listed": yes("excludeallmods"),
            "exclusive": other - {k for p in chain for k, _ in part(p, "exclusivemods")}, **lists}


def mods_match(patterns, *names):
    """Whether one of the names fits one of the patterns (* and ?, as the Modloader reads them: * stays in its folder when the
    pattern already named one, ** does not)."""
    for p in patterns:
        out, sub, i = "", False, 0
        while i < len(p):
            c = p[i]
            if c == "*":
                two = p[i:i + 2] == "**"
                out += ".*" if two or not sub else r"[^\\]*"
                i += 2 if two else 1
                continue
            sub = sub or c == "\\"
            out += r"[^\\]" if c == "?" else re.escape(c)
            i += 1
        if any(re.fullmatch(out + r"\\?", n) for n in names):
            return True
    return False


def mods_sniff(path, st, kind):
    """What a file holds that its name does not tell: a binary IPL, or the lines of gta.dat written in a text."""
    key = (path, st.st_size, st.st_mtime_ns)
    if key not in _mods_sniffed:
        with open(path, "rb") as f:
            if kind == "ipl":
                found = f.read(4) == b"bnry"
            else:
                found = []
                for line in f.read().decode("cp1252", "replace").splitlines():
                    line = " ".join(re.split(r"[;#]", line, maxsplit=1)[0].replace(",", " ").split())
                    if MODS_DAT_RE.match(line):
                        found.append(line)
        if len(_mods_sniffed) > 50000:
            _mods_sniffed.clear()
        _mods_sniffed[key] = found
    return _mods_sniffed[key]


def mods_scan():
    """The folders of modloader as it reads them, without the mods of this editor: their place in the order, whether they are on (and why
    not), their files (path, size, time, 1 for the ones that go straight to the models of the game: binary IPL and path nodes) and
    the lines for gta.dat written in their texts."""
    base = resolve_ci(State.gta_path, "modloader") if State.gta_path else None
    out = {"ok": True, "folder": bool(base and os.path.isdir(base)), "plugin": sp_has_modloader(), "limits": sp_has_limits(), "mods": [], "own": 0, "loose": 0}
    if not out["folder"]:
        return out
    ini = mods_ini(base)
    order = {}
    for k, v in ini["priority"].items():
        try:
            order[k] = min(ini["limit"], max(0, int(v)))
        except ValueError:
            pass
    out.update(profile=ini["profile"], group={"name": SP_GROUP, "priority": order.get(SP_GROUP.lower(), 50), "files": []}, limit=ini["limit"])
    left = [MODS_MAX_FILES]

    def walk(folder, rel, mod, above):
        try:
            entries = sorted(os.scandir(folder), key=lambda e: e.name.lower())
        except OSError as e:
            mod["errors"].append([rel, e.strerror or str(e)])
            return
        if any(e.name == SP_MARK for e in entries):
            mod["own"] += 1
            if mod["folder"].lower() == SP_GROUP.lower():
                own_files(folder, rel)
            return
        for e in entries:
            if e.name.startswith(".") or (e.name == SP_TEST and mod["folder"].lower() == SP_GROUP.lower()):  # (the script of a test that is open)
                continue
            here = rel + e.name
            try:
                if e.is_dir():
                    real = os.path.normcase(os.path.realpath(e.path))
                    if real in above or len(above) > 40:  # (a link to a folder above: it would never end)
                        mod["errors"].append([here, "loop"])
                    else:
                        walk(e.path, here + "/", mod, above + (real,))
                    continue
                st = e.stat()
            except OSError as err:
                mod["errors"].append([here, err.strerror or str(err)])
                continue
            low = here.lower().replace("/", "\\")
            if mods_match(ini["ignorefiles"], low, low.rsplit("\\", 1)[-1]):
                mod["skipped"] += 1
                continue
            left[0] -= 1
            if left[0] < 0:
                mod["full"] = True
                return
            ext = os.path.splitext(low)[1]
            if ext in MODS_KINDS:
                flag = 0
                try:
                    if ext == ".ipl":
                        flag = int(mods_sniff(e.path, st, "ipl"))
                    elif ext == ".dat":
                        flag = int(bool(re.search(r"\.img\\nodes\d+\.dat$", low)))
                except OSError as err:
                    mod["errors"].append([here, err.strerror or str(err)])
                    continue
                mod["files"].append([here, st.st_size, int(st.st_mtime), flag])
                continue
            if ext == ".txt" and st.st_size <= 60000:
                try:
                    lines = mods_sniff(e.path, st, "txt")
                except OSError:
                    lines = []
                if lines:
                    mod["dat"].append([here, lines])
                    continue
            kind = next((k for k, v in MODS_OTHER.items() if ext in v), "other")
            mod["other"][kind] = mod["other"].get(kind, 0) + 1

    def own_files(folder, rel):  # the data files of the mods of this editor: they count in the order of the files with the same name
        for root, _, names in os.walk(folder):
            for n in names:
                path = os.path.join(root, n)
                try:
                    if os.path.splitext(n)[1].lower() in (".ide", ".ipl", ".dat", ".cfg") and not (n.lower().endswith(".ipl") and mods_sniff(path, os.stat(path), "ipl")):
                        out["group"]["files"].append([rel + os.path.relpath(path, folder).replace("\\", "/"), 0, 0, 0])
                except OSError:
                    pass

    for e in sorted(os.scandir(base), key=lambda e: e.name.lower()):
        if e.name.startswith(".") or e.name == SP_TEST_MOD:
            continue
        if not e.is_dir():
            out["loose"] += e.name.lower().endswith(MODS_KINDS[:7])
            continue
        low = e.name.lower()
        mod = {"folder": e.name, "priority": order.get(low, 50), "off": "", "files": [], "dat": [], "other": {}, "errors": [], "skipped": 0, "own": 0}
        if ini["none"]:
            mod["off"] = "all"
        elif mod["priority"] == 0:
            mod["off"] = "priority"
        elif ini["listed"] and not mods_match(ini["includemods"], low):
            mod["off"] = "unlisted"
        elif mods_match(ini["ignoremods"], low):
            mod["off"] = "ignored"
        elif mods_match(ini["exclusive"], low):
            mod["off"] = "profile"
        walk(e.path, "", mod, (os.path.normcase(os.path.realpath(e.path)),))
        out["own"] += mod["own"]
        if mod.pop("own") and not (mod["files"] or mod["dat"] or mod["other"]):
            continue
        out["mods"].append(mod)
    return out


def mods_priority(value):
    """Writes the place of the editor's folder in the order of the Modloader: one line of modloader.ini, the rest stays as it is."""
    base = resolve_ci(State.gta_path, "modloader") if State.gta_path else None
    path = os.path.join(base, "modloader.ini") if base else ""
    if not base or not os.path.isfile(path):
        raise ValueError("O arquivo modloader.ini não foi encontrado na pasta do jogo.")
    exe = sp_game_exe()
    if exe and sp_game_running(exe):
        raise ValueError("Feche o jogo antes: ele grava o modloader.ini quando está aberto.")
    ini = mods_ini(base)
    value = max(1, min(ini["limit"], int(value)))
    with open(path, "rb") as f:
        text = f.read().decode("latin-1")  # (byte by byte: the encoding of the file does not change)
    eol = "\r\n" if "\r\n" in text or "\n" not in text else "\n"
    lines = text.split(eol)
    head = "profiles.%s.priority" % ini["profile"].lower()
    row = "%s = %d" % (SP_GROUP, value)
    at = next((i for i, l in enumerate(lines) if l.strip().lower() == "[%s]" % head.encode("utf-8").decode("latin-1")), None)
    if at is None:
        while lines and not lines[-1].strip():
            lines.pop()
        lines += ["", "[Profiles.%s.Priority]" % ini["profile"].encode("utf-8").decode("latin-1"), row, ""]
    else:
        i = at + 1
        while i < len(lines) and not lines[i].strip().startswith("["):
            if lines[i].partition("=")[0].strip().lower() == SP_GROUP.lower():
                lines[i] = row
                break
            i += 1
        else:
            lines.insert(at + 1, row)
    tmp = path + ".tmp"
    with open(tmp, "wb") as f:
        f.write(eol.join(lines).encode("latin-1"))
    replace_retry(tmp, path)


def sp_write_files(root, files, meta=None):
    """Writes {relative path: base64} under root (previous content of the mod folder is replaced). files is emptied as it is written: a mod may
    have hundreds of MB, so only one file at a time is in memory twice."""
    total = 0
    clean = {}
    files = files or {}
    for rel, b64 in files.items():
        parts = [x for x in str(rel).replace("\\", "/").split("/") if x]
        if not parts or any(x in (".", "..") or ":" in x for x in parts):
            raise ValueError("Caminho inválido: " + str(rel))
        low = parts[-1].lower()
        if not (low.endswith(SP_FILE_EXTS) or low in SP_FILE_NAMES):
            raise ValueError("Caminho inválido: " + str(rel))
        total += len(base64.b64decode(b64 or ""))  # (a broken text raises here, before anything is deleted)
        if total > SP_MAX_BYTES:
            raise ValueError("Arquivos grandes demais")
        clean[os.path.join(root, *parts)] = rel
    # (only the files go first: the folders may be open in File Explorer, by the button of this window that shows them)
    for d, _, names in os.walk(root):
        for n in names:
            os.remove(os.path.join(d, n))
    os.makedirs(root, exist_ok=True)
    for full, rel in clean.items():
        os.makedirs(os.path.dirname(full), exist_ok=True)
        with open(full, "wb") as f:
            f.write(base64.b64decode(files.pop(rel) or ""))
    drop_empty_dirs(root)
    mark = {"app": "SA Map Studio", "note": "Created by SA Map Studio. Delete this folder to remove the mod.",
            "name": str((meta or {}).get("name") or ""), "hash": str((meta or {}).get("hash") or ""),
            "id": sp_clean_id((meta or {}).get("id"))}
    # how many NPCs (and enemies) the mod has: the editor adds them up with the other mods against the game's limit
    for k in ("npcs", "guards", "enemies"):
        if isinstance((meta or {}).get(k), int):
            mark[k] = meta[k]
    # which script is of which race: their records follow them when the mod is installed again
    races = sp_races((meta or {}).get("races"))
    if races:
        mark["races"] = races
    with open(os.path.join(root, SP_MARK), "w", encoding="utf-8") as f:
        json.dump(mark, f)
    return len(clean)


# ---------------------------------------------------------------------------
# The file of a project may be changed outside the editor while it is open. Each version of it has a mark (of what is inside): the
# editor tells the one it knows when it saves, and a file with another one is never written over without asking (ui/projects.js).
# ---------------------------------------------------------------------------
_PROJECT_REVS = {}  # path -> ((time, size), mark)


def file_sha(f):
    """SHA-256 of an open file, read in parts (hashlib.file_digest needs Python 3.11)."""
    h = hashlib.sha256()
    for part in iter(lambda: f.read(1 << 20), b""):
        h.update(part)
    return h.hexdigest()


def project_rev(path):
    st = os.stat(path)
    if _PROJECT_REVS.get(path, (None,))[0] != (st.st_mtime_ns, st.st_size):
        with open(path, "rb") as f:
            _PROJECT_REVS[path] = ((st.st_mtime_ns, st.st_size), file_sha(f)[:20])
    return _PROJECT_REVS[path][1]


def project_file_state(mode, name, rev, others=(), saving=False):
    """What happened to the file of an open project: "same", "changed" (with the mark it has now), "writing" (changed right now: the
    next look tells), "moved" (with the new name) or "gone". others: the names of the other open projects; saving: not a look, so a
    file still being written counts as changed."""
    pdir = projects_dir(mode)
    full = os.path.join(pdir, safe_name(name) + ".json")
    if os.path.isfile(full):
        now = project_rev(full)
        if now == rev:
            return {"state": "same"}
        fresh = not saving and abs(time.time() - os.path.getmtime(full)) < 1.5
        return {"state": "writing"} if fresh else {"state": "changed", "rev": now}
    taken = {safe_name(str(n)).lower() for n in others}
    for n in sorted(os.listdir(pdir)) if os.path.isdir(pdir) else []:
        if n.lower().endswith(".json") and n[:-5].lower() not in taken and project_rev(os.path.join(pdir, n)) == rev:
            clean = safe_name(n[:-5])  # a name with characters the editor does not use takes the one it would give
            if clean != n[:-5] and not os.path.exists(os.path.join(pdir, clean + ".json")):
                os.rename(os.path.join(pdir, n), os.path.join(pdir, clean + ".json"))
            return {"state": "moved", "name": clean}
    return {"state": "gone"}


# ---------------------------------------------------------------------------
# The example projects (compile-sources/examples/multiplayer.json and singleplayer.json, each one with its own models in
# examples/<mode>/models). Every version of the editor puts its own among the projects of the user, as "Example Project v<version>", in
# the place of the one of an older version: all of them have the same id in "example". One the user changed or renamed is not touched,
# and one the user deleted only comes back with another version.
# ---------------------------------------------------------------------------
EXAMPLE_NAME = "Example Project v%s" % VERSION
EXAMPLE_IDS = {"mp": "sa-map-studio-example-multiplayer", "sp": "sa-map-studio-example-singleplayer"}
EXAMPLE_DATA = os.path.join(DATA_DIR, "examples")  # each one as it was put there, to know whether the user changed it
EXAMPLE_SKIP = {"savedAt", "camera", "lastSelection", "modId", "installedAs"}  # what opening and closing a project changes


def file_json(data):
    """The text of a project file, as the editor writes it (fileJson in ui/common.js)."""
    text = json.dumps(data, ensure_ascii=False, indent="\t")
    return re.sub(r'(?m)^(\t*)("(?:[^"\\\n]|\\.)*"): ([{\[])$', r"\1\2:\n\1\3", text)


def example_same(a, b):
    """The same content (a: the example as it was given). An empty or a default value is the same as none, as a newer version writes
    fields that an older one did not know."""
    if isinstance(a, dict) and isinstance(b, dict):
        return all(example_same(a.get(k), b.get(k)) for k in set(a) | set(b))
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(example_same(x, y) for x, y in zip(a, b))
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return abs(a - b) < 1e-6
    return a == b or (not a and not b) or (a is None and b in (-1, "omp"))


def example_index():
    """mode -> {mark: the example already given, name: how it was called, was: the names of the ones it took the place of}."""
    try:
        with open(os.path.join(EXAMPLE_DATA, "index.json"), "r", encoding="utf-8") as f:
            return {k: v for k, v in json.load(f).items() if isinstance(v, dict)}
    except (OSError, ValueError, AttributeError):
        return {}


def update_examples():
    """At the start, once for each version (and each content, when it is made again)."""
    root = next((d for d in (os.path.join(APP_DIR, "examples"), os.path.join(COMPILE_SOURCES_DIR, "examples")) if os.path.isdir(d)), "")
    read = lambda *p: json.loads(open(os.path.join(*p), "rb").read().decode("utf-8-sig"))
    index = example_index()
    for mode, folder in PROJECT_FOLDERS.items():
        full = os.path.join(root, folder + ".json")
        if not root or not os.path.isfile(full):
            continue
        try:
            with open(full, "rb") as f:
                mark = "%s:%s" % (VERSION, hashlib.sha256(f.read()).hexdigest()[:12])
            last = index.get(mode, {})
            if last.get("mark") == mark:
                continue
            migrate_projects()
            pdir, was = projects_dir(mode), []
            os.makedirs(pdir, exist_ok=True)
            # the one before it: the copy kept here, or the one up to 4.3.0, which was called "Example Map" and had no id
            old = [(last.get("name"), os.path.join(EXAMPLE_DATA, mode + ".json")), ("Example Map", os.path.join(root, "old", folder + ".json")),
                   (EXAMPLE_NAME, full)]  # (the last one: the data folder was deleted)
            for name, kept in old:
                path = os.path.join(pdir, "%s.json" % name)
                if not name or not os.path.isfile(kept) or not os.path.isfile(path):
                    continue
                try:
                    a, b = read(kept), read(path)
                except ValueError:
                    continue
                if isinstance(b, dict) and b.get("example", "") in ("", EXAMPLE_IDS[mode]) and example_same(*({k: v for k, v in d.items() if k not in EXAMPLE_SKIP | {"example", "name"}} for d in (a, b))):
                    recycle(path)
                    lib_forget(mode, name)
                    was.append(name)
            name, n = EXAMPLE_NAME, 2
            while os.path.exists(os.path.join(pdir, name + ".json")):
                name, n = "%s (%d)" % (EXAMPLE_NAME, n), n + 1
            data = {**read(full), "name": name, "mode": mode, "example": EXAMPLE_IDS[mode], "modId": os.urandom(8).hex(), "installedAs": "",
                    "savedAt": time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime())}
            models = os.path.join(root, folder, "models")
            if os.path.isdir(models):
                shutil.copytree(models, lib_at([mode, name]).dir, dirs_exist_ok=True)
            os.makedirs(EXAMPLE_DATA, exist_ok=True)
            for path in (os.path.join(EXAMPLE_DATA, mode + ".json"), os.path.join(pdir, name + ".json")):
                with open(path + ".tmp", "w", encoding="utf-8", newline="\n") as f:
                    f.write(file_json(data))
                replace_retry(path + ".tmp", path)
            index[mode] = {"mark": mark, "name": name, "was": was}
            _lib_write(os.path.join(EXAMPLE_DATA, "index.json"), index)
        except Exception as err:  # it never keeps the editor from opening; tried again at the next start
            print("Example project (%s): %r" % (mode, err))


# ---------------------------------------------------------------------------
# The own models of the user. They are made and kept in the catalog (projects/models). A project does not use the catalog: the ones its
# map uses are copied to its own folder (projects/<mode>/models/<project>), so what is done to the catalog never reaches a
# project, and what is done to a model in a project stays in it. The prefabs keep copies too (data/prefabs/models).
# In each of these places a model is a folder with its name: <name>.dff, .txd and .col and a model.json with what the files do
# not say. The code in it stands for what the model is: copies have the same code, and one that is changed while another place has
# the same code gets a new one, with an AddSimpleModel id of its own (the maps of a server never dispute one).
# The folders can be changed by hand: each look (ModelLib.scan, asked for by the editor every few seconds) follows what is there.
# What is missing inside a model and can be made again is made by the editor, which knows the formats (ui/customModels.js).
# ---------------------------------------------------------------------------
LIB_DIR = os.path.join(PROJECTS_DIR, "models")
LIB_INDEX = os.path.join(DATA_DIR, "models-index.json")  # place -> folder -> its model.json, to bring it back when it is deleted
LIB_JSON = "model.json"
LIB_KINDS = ("dff", "txd", "col")
LIB_KEYS = ("code", "family", "id", "mpId", "kind", "baseId", "world", "drawDist", "textures", "sign", "collision", "surface", "flags", "timeOn", "timeOff", "shade", "ok")
# A shaded model (the light of the sky and its shadows painted in its vertices, ui/modelShade.js) keeps the DFF it had before in a file
# of its own folder, with this end: to go back to it, and to shade it again with other options
LIB_ORIGINAL = ".original.dff"
LIB_CODE = re.compile(r"[0-9a-f]{8,32}")
LIB_QUIET = 3.0      # seconds without changes before a folder is read (a copy may be going on)
LIB_EMPTY = 120.0    # an empty folder that never was a model is left alone this long (files may be on their way)
LIB_MP_FIRST, LIB_MP_LAST = -1000, -30000
_LIB_LOCK = threading.RLock()
_LIB_ANSWERS = 0
_LIBS = {}           # place -> ModelLib
_LIB_READ = {}       # path of a model.json -> (time of its last change, what it says)
_LIB_USES = {}       # path of a project or prefab -> (its time and size, the codes of the models it names)
# The changes made to the models in the editor can be undone and done again (the window of the models has its own Ctrl+Z). Each
# step keeps what the model was: before the change from the start, after it from the moment it is undone. The contents go to
# data/models-history, one file per content, emptied at every start. What is done by hand in the folders is not a step.
LIB_HIST = os.path.join(DATA_DIR, "models-history")
# The files a model made before 4.7.0 had before its light was updated (ModelLib.relight): one folder per place (catalog, or mode and
# project), and in it one folder per model. They stay there until the user deletes them.
OLD_LIGHT_DIR = os.path.join(DATA_DIR, "models-old-light")
LIB_STEPS, LIB_HIST_MAX = 50, 512 * 1024 * 1024
_LIB_UNDO, _LIB_REDO = [], []


def lib_name(name):
    """The name of a model, which is also the name of its folder and of its files."""
    name = safe_name(re.sub(r"\s+", " ", str(name or "")).strip())[:40].strip(" .")
    return name if name and name != "sem_nome" else "model"


def _lib_read_json(path):
    try:
        with open(path, "r", encoding="utf-8-sig") as f:
            d = json.load(f)
        return d if isinstance(d, dict) and LIB_CODE.fullmatch(str(d.get("code") or "")) else None
    except (OSError, ValueError):
        return None


def _lib_json_seen(path, when=None):
    """The same, read again only when the file changes (a failed reading is not kept: the file may have been in use)."""
    try:
        when = os.stat(path).st_mtime_ns if when is None else when
    except OSError:
        return None
    seen = _LIB_READ.get(path)
    if seen and seen[0] == when:
        return seen[1]
    d = _lib_read_json(path)
    if d:
        _LIB_READ[path] = (when, d)
    return d


def _lib_clean(d):
    num = lambda k, lo, hi, v: max(lo, min(hi, int(d[k]))) if isinstance(d.get(k), (int, float)) and not isinstance(d.get(k), bool) else v
    sign = d.get("sign") if isinstance(d.get("sign"), dict) else None
    code, family = str(d.get("code") or ""), str(d.get("family") or "")
    return {
        "code": code, "family": family if LIB_CODE.fullmatch(family) else code,  # family: the model this one is a version of
        "id": num("id", 0, 30000, 0), "mpId": num("mpId", LIB_MP_LAST, 0, 0),
        "kind": "picture" if d.get("kind") == "picture" else "model", "baseId": num("baseId", 0, 30000, 19477),
        "world": num("world", -1, 2 ** 31 - 1, -1), "drawDist": num("drawDist", 20, 3000, 300),
        "textures": [str(t)[:31] for t in d["textures"]][:64] if isinstance(d.get("textures"), list) else [],
        "sign": {"w": float(sign.get("w") or 0), "h": float(sign.get("h") or 0), "tex": str(sign.get("tex") or "")[:31]} if sign else None,
        "collision": d.get("collision") if d.get("collision") in ("mesh", "box", "none") else "",
        # what the collision the editor made is of, and how the Singleplayer mod shows the model (its line in the .ide: editor/ideFlags.js)
        "surface": num("surface", 0, 178, 0), "flags": num("flags", 0, 2 ** 31 - 1, 0), "timeOn": num("timeOn", -1, 23, -1), "timeOff": num("timeOff", -1, 23, -1),
        "shade": _lib_shade(d.get("shade")), "ok": str(d.get("ok") or "")[:200],
        # a model a tool of the editor made (a piece of a terrain, the model of a building): the fingerprint of its files and data as it was
        # made (_lib_built), which a restore point does not keep while they stay the same (version_recipes)
        **({"built": str(d["built"])} if re.fullmatch(r"[0-9a-f]{32}", str(d.get("built") or "")) else {}),
    }


# what tells a model a tool made from another one: its files and the data the game uses
_LIB_BUILT_KEYS = ("kind", "baseId", "world", "drawDist", "textures", "sign", "collision", "surface", "flags", "timeOn", "timeOff", "shade")
_LIB_BUILT_SEEN = {}  # path of the model.json -> (fingerprint of the folder, the model is still as it was made)


def _lib_built(blobs, info):
    """The fingerprint of a model: its files (kind -> bytes, "original" too) and its data (_lib_clean)."""
    h = hashlib.md5(json.dumps({k: info.get(k) for k in _LIB_BUILT_KEYS}, sort_keys=True).encode("utf-8"))
    for k in LIB_KINDS + ("original",):
        if blobs.get(k):
            h.update(("%s:%d:" % (k, len(blobs[k]))).encode("ascii"))
            h.update(blobs[k])
    return h.hexdigest()


def _lib_shade(s):
    """The options of the shading of a model (formats/shade.js shadeOptions), or None when it is not shaded."""
    if not isinstance(s, dict):
        return None
    num = lambda k, lo, hi, v: max(lo, min(hi, int(s[k]))) if isinstance(s.get(k), (int, float)) and not isinstance(s.get(k), bool) else v
    return {"strength": num("strength", 0, 100, 80), "sun": s.get("sun") is not False, "az": num("az", 0, 359, 120), "el": num("el", 5, 90, 35),
            "night": s.get("night") is not False, "split": s.get("split") is True}


def _lib_original(folder, names):
    """The file with the DFF a shaded model had before (see LIB_ORIGINAL) among the .dff of its folder, or ""."""
    return next((n for n in names[1:] if n.lower().endswith(LIB_ORIGINAL)), "") if names and names[0].lower() == (folder + ".dff").lower() else ""


def _lib_write(path, data):
    if isinstance(data, dict) and "shade" in data and data["shade"] is None:  # (a model not shaded keeps the model.json of before)
        data = {k: v for k, v in data.items() if k != "shade"}
    with open(path + ".tmp", "w", encoding="utf-8", newline="\n") as f:
        json.dump(data, f, ensure_ascii=False, indent="\t")
        f.write("\n")
    replace_retry(path + ".tmp", path)
    _LIB_READ.pop(path, None)  # (on a disk that keeps the time in steps of 2 seconds, a file written twice looks the same)


def _lib_index():
    try:
        with open(LIB_INDEX, "r", encoding="utf-8") as f:
            return {k: {n: d for n, d in v.items() if isinstance(d, dict)} for k, v in json.load(f).items() if isinstance(v, dict)}
    except (OSError, ValueError, AttributeError):
        return {}


def _lib_save_index(index):
    try:
        _lib_write(LIB_INDEX, {k: v for k, v in index.items() if v})
    except OSError:
        pass


def _lib_own(name):
    return name.lower() == LIB_JSON or name.lower().rsplit(".", 1)[-1] in LIB_KINDS


def _lib_rev(path):
    st = os.stat(path)
    return "%x-%x" % (st.st_mtime_ns, st.st_size)


def _lib_free(path):
    """OSError when a file of the folder is in use (Windows does not rename it then)."""
    os.rename(path, path + ".tmp")
    replace_retry(path + ".tmp", path)


def recycle(path):
    """Sends a folder to the Recycle Bin. Where there is none (a network or removable drive) it goes to data/removed-models:
    nothing is ever deleted for good. OSError when a file of it is in use (then nothing is moved)."""
    _lib_free(path)
    keep = os.environ.get("SAMAP_TRASH_DIR") or ""  # only for tests
    if not keep and IS_WINDOWS:
        try:
            import ctypes
            from ctypes import wintypes

            class FileOp(ctypes.Structure):
                _fields_ = [("hwnd", wintypes.HWND), ("func", wintypes.UINT), ("src", ctypes.c_void_p), ("dst", wintypes.LPCWSTR),
                            ("flags", ctypes.c_uint16), ("aborted", wintypes.BOOL), ("maps", ctypes.c_void_p), ("title", wintypes.LPCWSTR)]
            full = os.path.abspath(path)
            if ctypes.windll.kernel32.GetDriveTypeW(os.path.splitdrive(full)[0] + "\\") == 3:  # a fixed disk
                # delete, allowing undo, without windows; the list of paths ends with two zeros
                src = ctypes.create_unicode_buffer(full + "\0")
                op = FileOp(None, 3, ctypes.addressof(src), None, 0x0040 | 0x0010 | 0x0004 | 0x0400, False, None, None)
                if ctypes.windll.shell32.SHFileOperationW(ctypes.byref(op)) == 0 and not os.path.exists(full):
                    return
        except Exception as err:
            print("Recycle Bin: %r" % err)
    keep = keep or os.path.join(DATA_DIR, "removed-models")
    os.makedirs(keep, exist_ok=True)
    dest = os.path.join(keep, "%s %s" % (os.path.basename(path), time.strftime("%Y-%m-%d %H%M%S")))
    shutil.move(path, next(d for d in [dest] + ["%s-%d" % (dest, n) for n in range(2, 1000)] if not os.path.exists(d)))  # (it may be another drive)


def _lib_born(path, born):
    """Gives back to a folder the date it was made, which is the place of the model in the list."""
    if not IS_WINDOWS:
        return
    try:
        import ctypes
        from ctypes import wintypes
        k = ctypes.WinDLL("kernel32")
        k.CreateFileW.restype = wintypes.HANDLE
        h = wintypes.HANDLE(k.CreateFileW(os.path.abspath(path), 0x0100, 7, None, 3, 0x02000000, None))  # only its attributes
        when = ctypes.c_ulonglong(born // 100 + 116444736000000000)
        k.SetFileTime(h, ctypes.byref(when), None, None)
        k.CloseHandle(h)
    except Exception as err:
        print("Models: %r" % err)


class ModelLib:
    """A place with models, one folder per model: the catalog, a project or the prefabs (see lib_at)."""

    def __init__(self, key, path):
        self.key, self.dir = key, path
        self.seen = {}      # folder -> (what it held at the last look, since when it is like that)
        self.folders = {}   # code -> folder, at the last look
        self.aside = {}     # code of a model the map does not use anymore -> the name it left to another version of it

    def names(self):
        try:
            return sorted(e.name for e in os.scandir(self.dir) if e.is_dir() and not e.name.startswith("."))
        except OSError:
            return []

    def codes(self):
        """code -> (folder, AddSimpleModel id), as the disk says (a model.json is read again only when it changes)."""
        out = {}
        for n in self.names():
            path = os.path.join(self.dir, n, LIB_JSON)
            try:
                when = os.stat(path).st_mtime_ns
            except OSError:
                continue
            d = _lib_json_seen(path, when)
            if d:
                out.setdefault(d["code"], (n, _lib_clean(d)["mpId"]))
        return out

    def unique(self, name, skip=""):
        taken = {n.lower() for n in os.listdir(self.dir)} if os.path.isdir(self.dir) else set()
        taken.discard(skip.lower())
        out, n = name, 2
        while out.lower() in taken:
            out = "%s %d" % (name[:36].rstrip(" ."), n)
            n += 1
        return out

    def look(self, folder):
        """What a folder holds: files of each kind, the name of its model.json, other things, a fingerprint and the time of the last
        change."""
        full = os.path.join(self.dir, folder)
        files, info, other, mark, newest = {k: [] for k in LIB_KINDS}, "", [], [], os.stat(full).st_mtime
        for e in os.scandir(full):
            low = e.name.lower()
            if low in ("desktop.ini", "thumbs.db"):
                continue
            st = e.stat()
            newest = max(newest, st.st_mtime, st.st_ctime)
            mark.append((e.name, st.st_size, st.st_mtime_ns))
            if e.is_dir():
                other.append(e.name)
            elif low == LIB_JSON:
                info = e.name
            elif low.rsplit(".", 1)[-1] in LIB_KINDS:
                files[low.rsplit(".", 1)[-1]].append(e.name)
            elif not low.endswith(".tmp"):
                other.append(e.name)
        for k in LIB_KINDS:  # the one with the name of the folder is the model's; the others are left alone
            files[k].sort(key=lambda n: (n.lower() != folder.lower() + "." + k, n.lower()))
        return files, info, other, sorted(mark), newest

    def mark(self, folder, mark=None):
        """A fingerprint of a model (its name and its own files), None when it is gone."""
        return [folder] + [m for m in (mark or self.look(folder)[3]) if _lib_own(m[0])] if folder else None

    def touched(self, folder):
        """The editor itself wrote in a folder: there is nothing to wait for."""
        self.seen[folder] = (self.look(folder)[3], 0.0)

    def settled(self, folder):
        """The editor has put the model in order (or cannot do anything about it): it can be copied."""
        full = os.path.join(self.dir, folder)
        files, info, _, _, newest = self.look(folder)
        ok = (_lib_read_json(os.path.join(full, info)) or {}).get("ok") if info else ""
        return ok == "|".join(_lib_rev(os.path.join(full, files[k][0])) if files[k] else "" for k in LIB_KINDS) or time.time() - newest > 15

    def moved(self, code, old, new):
        """The editor itself put a model in order: that is not a change made by hand."""
        for s in _LIB_UNDO + _LIB_REDO:
            if s["lib"] == self.key and code in s["codes"]:
                s["marks"] = [new if m == old else m for m in s["marks"]]

    def scan(self):
        """The models here now. Follows what was changed by hand: a folder renamed (its files and its model take the new name), copied
        (the copy is another model), emptied or deleted (the model is gone; an empty folder is removed), a new one with a .dff (a new
        model), a model.json deleted (made again). A model without its .dff is in the list too: the editor makes it again or gives it
        up."""
        with _LIB_LOCK:
            return self._scan()

    def _scan(self):
        now, found, names = time.time(), [], self.names()
        everything = _lib_index()
        index = everything.get(self.key, {})
        for folder in names:
            full = os.path.join(self.dir, folder)
            try:
                files, info, other, mark, newest = self.look(folder)
                seen = self.seen.get(folder)
                since = seen[1] if seen and seen[0] == mark else (now if seen else min(now, newest))
                self.seen[folder] = (mark, since)
                quiet = now - since >= LIB_QUIET
                meta = _lib_json_seen(os.path.join(full, info)) if info else None
                known = index.get(folder)
                if not any(files.values()):
                    # nothing of a model here: the folder goes when it is empty (or has only the model.json)
                    if quiet and not other:
                        if info:
                            recycle(full)
                        elif known or now - since >= LIB_EMPTY:
                            os.rmdir(full)
                        self.seen.pop(folder, None)
                    continue
                if meta is None and not files["dff"] and not known:
                    continue  # loose files that never were a model
                if meta is None and not quiet:
                    continue
                found.append({"folder": folder, "files": files, "quiet": quiet, "info": info, "born": os.stat(full).st_ctime,
                              "mark": mark, "meta": _lib_clean(meta or known or {}), "disk": meta})
            except OSError as err:
                print("Models: %s: %s" % (folder, err))
        # each code, editor id and AddSimpleModel id belongs to one model: in a folder copied by hand the copy gets new ones
        home = {str(v.get("code")): k for k, v in index.items()}
        found.sort(key=lambda m: (home.get(m["meta"]["code"]) != m["folder"], m["born"], m["folder"].lower()))
        codes, ids, taken, others = set(), set(), set(), None
        mps = {m["meta"]["mpId"] for m in found}
        for m in found:
            d = m["meta"]
            if not LIB_CODE.fullmatch(d["code"]) or d["code"] in codes:
                code = os.urandom(8).hex()
                d.update(code=code, family=code, id=0, mpId=0)
            codes.add(d["code"])
            if d["id"] in ids:
                d["id"] = 0
            if d["id"]:
                ids.add(d["id"])
            if not LIB_MP_LAST <= d["mpId"] <= LIB_MP_FIRST or d["mpId"] in taken:
                others = lib_mp_ids() if others is None else others
                d["mpId"] = lib_free_mp(others | mps | taken)
            taken.add(d["mpId"])
        out, new_index = [], {}
        self.folders.clear()
        for m in found:
            folder, d = m["folder"], m["meta"]
            full = os.path.join(self.dir, folder)
            entry = {"name": folder, "quiet": m["quiet"], "files": {}, "born": round(m["born"])}
            try:
                changed = False
                if m["quiet"]:
                    for k in LIB_KINDS:  # the files take the name of the folder
                        if m["files"][k] and m["files"][k][0] != folder + "." + k:
                            os.rename(os.path.join(full, m["files"][k][0]), os.path.join(full, folder + "." + k))
                            m["files"][k][0] = folder + "." + k
                            changed = True
                    orig = next((n for n in m["files"]["dff"][1:] if n.lower().endswith(LIB_ORIGINAL)), "")
                    if orig and orig != folder + LIB_ORIGINAL and m["files"]["dff"][0] == folder + ".dff":
                        os.rename(os.path.join(full, orig), os.path.join(full, folder + LIB_ORIGINAL))
                        m["files"]["dff"][m["files"]["dff"].index(orig)] = folder + LIB_ORIGINAL
                        changed = True
                    if _lib_clean(m["disk"] or {}) != d:
                        _lib_write(os.path.join(full, m["info"] or LIB_JSON), d)
                        changed = True
                if changed:
                    self.seen[folder] = (self.look(folder)[3], now - LIB_QUIET)  # our own change: nothing to wait for
                    self.moved(d["code"], self.mark(folder, m["mark"]), self.mark(folder))
                for k in LIB_KINDS:
                    if m["files"][k]:
                        path = os.path.join(full, m["files"][k][0])
                        entry["files"][k] = {"size": os.path.getsize(path), "rev": _lib_rev(path)}
                orig = _lib_original(folder, m["files"]["dff"])
                if orig:
                    path = os.path.join(full, orig)
                    entry["original"] = {"size": os.path.getsize(path), "rev": _lib_rev(path)}
            except OSError as err:
                entry["quiet"] = False  # a file in use: looked at again in a moment
                print("Models: %s: %s" % (folder, err))
            entry.update(d)
            out.append(entry)
            new_index[folder] = d
            self.folders[d["code"]] = folder
        for folder in set(self.seen) - set(names):
            self.seen.pop(folder, None)
        for folder in names:  # a model whose files are all gone for the moment keeps its data until the folder is removed
            if folder in index and folder not in new_index and os.path.isdir(os.path.join(self.dir, folder)):
                new_index[folder] = index[folder]
        if new_index != index:
            everything[self.key] = new_index
            _lib_save_index(everything)
        out.sort(key=lambda e: (e["born"], e["name"].lower()))
        return out

    def rename(self, folder, name):
        """Gives a model another name, or the closest free one. Returns the name."""
        name = self.unique(name, skip=folder)
        for n in range(20):
            try:
                os.rename(os.path.join(self.dir, folder), os.path.join(self.dir, name))
                break
            except PermissionError:
                if n == 19:
                    raise
                time.sleep(0.05)
        everything = _lib_index()
        if folder in everything.get(self.key, {}):
            everything[self.key][name] = everything[self.key].pop(folder)
            _lib_save_index(everything)
        self.seen.pop(folder, None)
        return name

    def save(self, req, blobs, step=None):
        """Makes a model (no code in req) or changes one: its name (folder and files), its data and its files. blobs: kind -> bytes.
        step: what the user did, to be undone later ({what, detail, items}); without it the editor is only putting the model in order.
        Returns its code, another one when the model is changed and another place has a copy. LookupError when it is not there
        anymore."""
        with _LIB_LOCK:
            os.makedirs(self.dir, exist_ok=True)
            self._scan()
            code = str(req.get("code") or "")
            folder = self.folders.get(code) if code else None
            if code and not folder and not req.get("create"):
                raise LookupError("gone")
            was, before, now = self.mark(folder), self.keep(folder) if folder and step else None, code
            if folder is None:
                folder = self.unique(lib_name(req.get("name")))
                now = code = code or os.urandom(8).hex()
                temp = os.path.join(self.dir, ".new-" + os.urandom(4).hex())
                os.makedirs(temp)
                for k, data in blobs.items():
                    with open(os.path.join(temp, folder + (LIB_ORIGINAL if k == "original" else "." + k)), "wb") as f:
                        f.write(data)
                info = _lib_clean({**req, "code": code})
                info.pop("built", None)
                if req.get("made") is True:  # (made by a tool of the editor)
                    info["built"] = _lib_built(blobs, info)
                _lib_write(os.path.join(temp, LIB_JSON), info)
                os.rename(temp, os.path.join(self.dir, folder))
            else:
                full = os.path.join(self.dir, folder)
                files, info, _, _, _ = self.look(folder)
                old = _lib_clean(_lib_read_json(os.path.join(full, info or LIB_JSON)) or {"code": code})
                new = _lib_clean({**old, **{k: req[k] for k in LIB_KEYS if k in req}, "code": code, "family": old["family"]})
                data = bool(blobs) or any(new[k] != old[k] for k in ("kind", "baseId", "world", "drawDist", "sign", "surface", "flags", "timeOn", "timeOff", "shade"))
                # (a model that just came in is put in order once, and a file with another date may have the same inside)
                if (data and (step or old["ok"])) or (old["ok"] and new["ok"] != old["ok"] and not lib_same_files(code, self, folder)):
                    if self.key == "catalog":
                        lib_spread(code)
                    if lib_elsewhere(code, self):
                        now = os.urandom(8).hex()
                        new.update(code=now, id=0, mpId=lib_free_mp(lib_mp_ids()))
                for k, data in blobs.items():
                    if k == "original":
                        continue
                    path = os.path.join(full, files[k][0] if files[k] else folder + "." + k)
                    with open(path + ".tmp", "wb") as f:
                        f.write(data)
                    replace_retry(path + ".tmp", path)
                # the DFF of before a shading: written once, when the model is shaded, and taken away when it goes back to it
                orig = _lib_original(folder, files["dff"])
                if "original" in blobs:
                    path = os.path.join(full, orig or folder + LIB_ORIGINAL)
                    with open(path + ".tmp", "wb") as f:
                        f.write(blobs["original"])
                    replace_retry(path + ".tmp", path)
                elif orig and "shade" in req and not new["shade"]:
                    os.remove(os.path.join(full, orig))
                _lib_write(os.path.join(full, info or LIB_JSON), new)
                name = lib_name(req["name"]) if req.get("name") else folder
                if name == folder and not blobs and new == old and not (orig and "shade" in req and not new["shade"]):
                    step = None  # nothing changed
                if name != folder:
                    folder = self.rename(folder, name)
            self.touched(folder)
            if step and (before or not was):
                _hist_step(self, step, [code, now], before["name"] if before else folder, before, [was, self.mark(folder)])
            else:
                self.moved(code, was, self.mark(folder))
            return now

    def remove(self, code, step=None):
        """Sends the folder of a model to the Recycle Bin. step: as in save."""
        with _LIB_LOCK:
            self._scan()
            code = str(code or "")
            folder = self.folders.get(code)
            if folder:
                if self.key == "catalog":
                    lib_spread(code)
                was, before = self.mark(folder), self.keep(folder, everything=True) if step else None
                recycle(os.path.join(self.dir, folder))
                if before:
                    _hist_step(self, step, [code, code], folder, before, [was, None])
                self._scan()
            return bool(folder)

    def relight(self, code, blobs, info, was, where=None):
        """A model made before 4.7.0 gets the files the editor made again with the light of now (ui/modelBuild.js relitFiles): the same code,
        id, name and files, so what uses it goes on as it was. Its files of before go to OLD_LIGHT_DIR first, and the step can be undone.
        was: the SHA-256 of the DFF the editor read (LookupError "changed" when the file is not that one anymore); info: the textures and
        the flags of the model now. Returns the folder of the copy."""
        with _LIB_LOCK:
            self._scan()
            code = str(code or "")
            folder = self.folders.get(code)
            if not folder:
                raise LookupError("gone")
            full = os.path.join(self.dir, folder)
            files, info_name, _, _, _ = self.look(folder)
            old = _lib_read_json(os.path.join(full, info_name)) if info_name and files["dff"] else None
            if not old:
                raise LookupError("gone")
            with open(os.path.join(full, files["dff"][0]), "rb") as f:
                dff_now = f.read()
            if hashlib.sha256(dff_now).hexdigest() != was:
                raise LookupError("changed")
            revs = lambda: "|".join(_lib_rev(os.path.join(full, files[k][0])) if files[k] else "" for k in LIB_KINDS)
            in_order = old.get("ok") == revs()
            place = os.path.join(OLD_LIGHT_DIR, *(["catalog"] if not where else [safe_name(str(where[0])), safe_name(str(where[1]))]))
            copy, n = os.path.join(place, folder), 2
            while os.path.isdir(copy):
                kept = [x for x in os.listdir(copy) if x.lower().endswith(".dff")]
                if kept:
                    with open(os.path.join(copy, kept[0]), "rb") as f:
                        if f.read() == dff_now:
                            break                               # (undone and updated again: the copy is there already)
                copy, n = os.path.join(place, "%s %d" % (folder, n)), n + 1
            if not os.path.isdir(copy):
                os.makedirs(copy + ".tmp", exist_ok=True)
                for k in LIB_KINDS:
                    for name in files[k][:1]:
                        shutil.copy2(os.path.join(full, name), os.path.join(copy + ".tmp", name))
                shutil.copy2(os.path.join(full, info_name), os.path.join(copy + ".tmp", info_name))
                os.rename(copy + ".tmp", copy)
            was_mark, before = self.mark(folder), self.keep(folder)
            for k, data in blobs.items():
                path = os.path.join(full, files[k][0] if files[k] else folder + "." + k)
                with open(path + ".tmp", "wb") as f:
                    f.write(data)
                replace_retry(path + ".tmp", path)
                if not files[k]:
                    files[k] = [folder + "." + k]
            new = _lib_clean({**old, **{k: info[k] for k in ("textures", "flags") if k in info}, "code": code})
            if in_order:
                new["ok"] = revs()                              # (the editor made these files: nothing to put in order)
            _lib_write(os.path.join(full, info_name), new)
            self.touched(folder)
            if before:
                _hist_step(self, {"what": "light", "detail": ""}, [code, code], folder, before, [was_mark, self.mark(folder)])
            else:
                self.moved(code, was_mark, self.mark(folder))
            return copy

    def adopt(self, codes, force=False):
        """Copies here the models this place lacks, from wherever they are. False when one is still being put in order by the editor
        (then it is asked for again; force: copied as it is)."""
        with _LIB_LOCK:
            have, done = self.codes(), True
            for code in dict.fromkeys(str(c) for c in codes):
                if code in have or not LIB_CODE.fullmatch(code):
                    continue
                lib, folder = next(((l, l.codes()[code][0]) for l in lib_all() if l is not self and code in l.codes()), (None, ""))
                if not folder:
                    continue
                if not force and not lib.settled(folder):
                    done = False
                    continue
                os.makedirs(self.dir, exist_ok=True)
                temp, src = os.path.join(self.dir, ".new-" + os.urandom(4).hex()), os.path.join(lib.dir, folder)
                os.makedirs(temp)
                try:
                    for n in os.listdir(src):
                        if _lib_own(n):
                            shutil.copy2(os.path.join(src, n), os.path.join(temp, n))
                    self.make_room(folder, codes)
                    name = self.unique(folder)
                    os.rename(temp, os.path.join(self.dir, name))
                except OSError as err:
                    print("Models: %s: %s" % (folder, err))
                    shutil.rmtree(temp, ignore_errors=True)
                    done = False
                    continue
                self.touched(name)
            for code in [c for c in codes if c in self.aside and c in self.codes()]:  # back by an undo of the map: so is its name
                name, now = self.aside.pop(code), self.codes()[code][0]
                self.make_room(name, codes)
                if now != name and self.unique(name) == name:
                    self.call_it(code, now, name)
            return done

    def make_room(self, name, codes):
        """A version of a model that the map does not use anymore (kept for an undo of the map) leaves its name to the other one."""
        old = next((c for c, (n, _) in self.codes().items() if n.lower() == name.lower()), None)
        if old and old not in codes and self.key not in ("catalog", "prefabs"):
            self.call_it(old, self.codes()[old][0], self.unique(name))
            self.aside[old] = name

    def give_names(self, names, spare):
        """The models a tool of the editor made have the name of what they are of (names: code -> name), also when it is renamed or made
        again. The version of one that only an undo of the map still needs leaves the name to it and is called spare (with {0} for the
        name)."""
        with _LIB_LOCK:
            want = {str(c): lib_name(n) for c, n in names.items()}
            for code, name in want.items():
                have = self.codes()
                if code not in have or have[code][0] == name:
                    continue
                holder = next((c for c, (n, _) in have.items() if n.lower() == name.lower() and c != code), None)
                if holder:
                    if want.get(holder, "").lower() == name.lower():
                        continue  # (two of them with one name: the first one has it)
                    info = _lib_read_json(os.path.join(self.dir, have[holder][0], LIB_JSON)) or {}
                    if holder not in want and not info.get("built"):
                        continue  # a model of the user has this name
                    self.call_it(holder, have[holder][0], self.unique(lib_name(spare.replace("{0}", name[:28]))))
                if self.unique(name, skip=have[code][0]) == name:
                    self.call_it(code, have[code][0], name)

    def call_it(self, code, folder, name):
        """The editor itself gives a model another name: that is neither a step nor a change made by hand."""
        was = self.mark(folder)
        name = self.rename(folder, name)
        self.touched(name)
        self.moved(code, was, self.mark(name))

    def drop(self, code, folder):
        """A model leaves this place (to the Recycle Bin; one that another place has is just deleted). False when a file of it is in use."""
        full = os.path.join(self.dir, folder)
        try:
            if lib_elsewhere(code, self) and not self.look(folder)[2]:
                _lib_free(full)
                shutil.rmtree(full)
            else:
                recycle(full)
            return True
        except OSError as err:
            print("Models: %s: %s" % (folder, err))
            return False

    def as_built(self, code):
        """The model is as a tool of the editor made it: the same files and data (see _lib_built)."""
        with _LIB_LOCK:
            folder = self.codes().get(code, (None,))[0]
            if not folder:
                return False
            path = os.path.join(self.dir, folder, LIB_JSON)
            try:
                files, _, _, mark, _ = self.look(folder)
                if _LIB_BUILT_SEEN.get(path, (None,))[0] == mark:
                    return _LIB_BUILT_SEEN[path][1]
                info = _lib_clean(_lib_read_json(path) or {})
                blobs = {}
                for k, name in [(k, files[k][0]) for k in LIB_KINDS if files[k]] + [("original", folder + LIB_ORIGINAL)]:
                    if os.path.isfile(os.path.join(self.dir, folder, name)):
                        with open(os.path.join(self.dir, folder, name), "rb") as f:
                            blobs[k] = f.read()
                same = bool(info.get("built")) and info["built"] == _lib_built(blobs, info)
            except OSError:
                return False
            _LIB_BUILT_SEEN[path] = (mark, same)
            return same

    def prune(self, codes):
        """These models leave (a tool of the editor made them and nothing uses them anymore). Returns the ones that left."""
        with _LIB_LOCK:
            have = self.codes()
            return [c for c in codes if c in have and self.drop(c, have[c][0])]

    def tidy(self, codes):
        """The models that are not used here anymore leave."""
        with _LIB_LOCK:
            for code, (folder, _) in self.codes().items():
                if code not in codes:
                    self.drop(code, folder)
            for d in (self.dir, os.path.dirname(self.dir)) if self.key not in ("catalog", "prefabs") else ():
                try:
                    os.rmdir(d)  # only when nothing is left inside
                except OSError:
                    break

    def keep(self, folder, everything=False):
        """What a model is now: its name, when its folder was made and its files. everything: also what is not of the model, as when
        the folder goes away. None when it is too big to keep."""
        full = os.path.join(self.dir, folder)
        paths = [os.path.join(base, n) for base, _, names in os.walk(full) for n in names
                 if (everything or (base == full and _lib_own(n))) and n.lower() not in ("desktop.ini", "thumbs.db")]
        if sum(os.path.getsize(p) for p in paths) > LIB_HIST_MAX:
            return None
        os.makedirs(LIB_HIST, exist_ok=True)
        state = {"name": folder, "born": os.stat(full).st_ctime_ns, "files": {}}
        for p in paths:
            with open(p, "rb") as f:
                sha = file_sha(f)
            st, kept = os.stat(p), os.path.join(LIB_HIST, sha)
            if not os.path.isfile(kept):
                shutil.copyfile(p, kept + ".tmp")
                replace_retry(kept + ".tmp", kept)
            state["files"][os.path.relpath(p, full)] = (sha, st.st_mtime_ns, st.st_size)
        return state

    def put(self, folder, state):
        """Leaves a model as it was kept (folder: where it is now, None when it is gone). Returns its folder."""
        def write(dst, rel):
            sha, when, _ = state["files"][rel]
            path = os.path.join(dst, rel)
            os.makedirs(os.path.dirname(path), exist_ok=True)
            shutil.copyfile(os.path.join(LIB_HIST, sha), path + ".tmp")
            os.utime(path + ".tmp", ns=(when, when))
            replace_retry(path + ".tmp", path)
        if folder is None:
            temp = os.path.join(self.dir, ".new-" + os.urandom(4).hex())
            os.makedirs(temp)
            for rel in state["files"]:
                write(temp, rel)
            folder = self.unique(state["name"])
            os.rename(temp, os.path.join(self.dir, folder))
            _lib_born(os.path.join(self.dir, folder), state["born"])
        else:
            full = os.path.join(self.dir, folder)
            _lib_free(full)
            keep = {rel.lower() for rel in state["files"]}
            for n in os.listdir(full):
                if _lib_own(n) and n.lower() not in keep:
                    os.remove(os.path.join(full, n))
            for rel in state["files"]:
                if _lib_own(rel) and os.path.basename(rel) == rel:
                    write(full, rel)
            if state["name"] != folder:
                folder = self.rename(folder, state["name"])
        self.touched(folder)
        return folder


def lib_key(where):
    return "%s/%s" % (PROJECT_FOLDERS["sp" if where[0] == "sp" else "mp"], safe_name(str(where[1])).lower())


def models_dir(mode, name):
    """The own models of a project: projects/<mode>/models/<project>, all of a mode in one folder (as the restore points are in versions)"""
    return os.path.join(projects_dir(mode), "models", safe_name(name))


def migrate_models():
    """The own models of the projects of older versions, in projects/<mode>/<project>/models, go to projects/<mode>/models/<project>; the project's
    folder that is left empty goes away. One that is changing right now (a copy going on) waits for the next look."""
    for mode in PROJECT_FOLDERS:
        pdir = projects_dir(mode)
        try:
            names = os.listdir(pdir)
        except OSError:
            continue
        for n in names:
            old = os.path.join(pdir, n, "models")
            if n.lower() == "models" or not os.path.isdir(old):  # (a project called "models" has the same folder in both)
                continue
            try:
                if n.lower() == "versions" and not any(os.path.isfile(os.path.join(old, f, LIB_JSON)) for f in os.listdir(old)):
                    continue  # (the restore points of a project called "models")
                if any(time.time() - os.path.getmtime(d) < LIB_QUIET for d, _, _ in os.walk(old)):
                    continue
                new = models_dir(mode, n)
                with _LIB_LOCK:
                    if os.path.isdir(new) and has_files(new):  # (both: the ones of the old place that the new one does not have go along)
                        for f in os.listdir(old):
                            if not os.path.exists(os.path.join(new, f)):
                                move_dir(os.path.join(old, f), os.path.join(new, f))
                        if has_files(old):
                            recycle(old)
                    else:
                        os.makedirs(os.path.dirname(new), exist_ok=True)
                        move_dir(old, new)
                    _LIBS.pop(lib_key([mode, n]), None)
                    for d in (old, os.path.join(pdir, n)):
                        if os.path.isdir(d):
                            os.rmdir(d)
            except OSError:
                pass  # (still in use, or files of the user in it: next time)


def lib_at(where=None):
    """The models of a place: the catalog (nothing), "prefabs" or a project ([mode, name])."""
    if not where:
        key, path = "catalog", LIB_DIR
    elif where == "prefabs":
        key, path = "prefabs", os.path.join(PREFABS_DIR, "models")
    else:
        key, path = lib_key(where), models_dir("sp" if where[0] == "sp" else "mp", str(where[1]))
    if key not in _LIBS:
        _LIBS[key] = ModelLib(key, path)
    return _LIBS[key]


def lib_all():
    """Every place with models on the disk, the catalog first."""
    out = [lib_at(), lib_at("prefabs")]
    for mode in PROJECT_FOLDERS:
        root = os.path.join(projects_dir(mode), "models")
        out += [lib_at([mode, n]) for n in sorted(os.listdir(root)) if os.path.isdir(os.path.join(root, n))] if os.path.isdir(root) else []
    return out


def lib_elsewhere(code, here):
    return any(code in lib.codes() for lib in lib_all() if lib is not here)


def lib_same_files(code, here, folder):
    """The files of a model are the same as the ones of its copies in other places."""
    def files(lib, name):
        out = {}
        for k, names in lib.look(name)[0].items():
            if names:
                with open(os.path.join(lib.dir, name, names[0]), "rb") as f:
                    out[k] = file_sha(f)
        return out
    others = [(lib, lib.codes()[code][0]) for lib in lib_all() if lib is not here and code in lib.codes()]
    return all(files(lib, n) == files(here, folder) for lib, n in others)


def lib_mp_ids():
    return {mp for lib in lib_all() for _, mp in lib.codes().values()}


def lib_free_mp(taken):
    return next((i for i in range(LIB_MP_FIRST, LIB_MP_LAST - 1, -1) if i not in taken), LIB_MP_LAST)


def lib_file(code, name):
    """Path of a file of a model, by its code and the extension of `name` ("" when there is none). The name the editor asks for has
    the mark of the file ("~<mark>.dff"), so the place with that very file answers."""
    kind = str(name or "").lower().rsplit(".", 1)[-1]
    original = str(name or "").lower().endswith(LIB_ORIGINAL)  # the DFF of before a shading
    code, rev, best = str(code or ""), re.match(r"~([0-9a-f]+-[0-9a-f]+)\.", str(name or "")), ""
    if kind not in LIB_KINDS or not LIB_CODE.fullmatch(code):
        return ""
    with _LIB_LOCK:
        for known in (True, False):  # the places already looked at, then all of them
            for lib in list(_LIBS.values()) if known else lib_all():
                folder = lib.folders.get(code) if known else lib.codes().get(code, ("",))[0]
                if folder and os.path.isdir(os.path.join(lib.dir, folder)):
                    files = lib.look(folder)[0][kind]
                    if original:
                        files = [_lib_original(folder, files)] if _lib_original(folder, files) else []
                    path = os.path.join(lib.dir, folder, files[0]) if files else ""
                    if path and (not rev or _lib_rev(path) == rev.group(1)):
                        return path
                    best = best or path
            if best:
                return best
    return ""


def lib_usage(code):
    """The saved projects and prefabs that name a model: [[kind ("mp", "sp" or "prefab"), name]]."""
    out = []
    for kind, pdir in [(m, projects_dir(m)) for m in PROJECT_FOLDERS] + [("prefab", PREFABS_DIR)]:
        for n in sorted(os.listdir(pdir)) if os.path.isdir(pdir) else []:
            if n.lower().endswith(".json") and code in _lib_codes_in(os.path.join(pdir, n)):
                out.append([kind, n[:-5]])
    return out


def _lib_codes_in(path):
    """The codes of the models a project or prefab names (read again only when the file changes)."""
    try:
        st = os.stat(path)
        if _LIB_USES.get(path, (None,))[0] != (st.st_mtime_ns, st.st_size):
            with open(path, "r", encoding="utf-8", errors="replace") as f:
                _LIB_USES[path] = ((st.st_mtime_ns, st.st_size), set(re.findall(r'"asset"\s*:\s*"([0-9a-f]{8,32})"', f.read())))
        return _LIB_USES[path][1]
    except OSError:
        return set()


def lib_spread(code):
    """Before a model of the catalog changes or goes away: what names it and has no copy yet (a project that came from another
    computer, or was made by an older version and never opened) gets one."""
    for kind, name in lib_usage(code):
        lib_at("prefabs" if kind == "prefab" else [kind, name]).adopt([code], force=True)


def lib_prefabs():
    """The prefabs have copies of the models they name, and no other."""
    with _LIB_LOCK:
        used = set()
        for n in os.listdir(PREFABS_DIR) if os.path.isdir(PREFABS_DIR) else []:
            if n.lower().endswith(".json"):
                used |= _lib_codes_in(os.path.join(PREFABS_DIR, n))
        lib = lib_at("prefabs")
        lib.adopt(used)
        lib.tidy(used)


# ---------------------------------------------------------------------------  versions of the projects
#
# Restore points, in projects/<mode>/versions/<project>: each one is the project's file as it was at a moment (.json.gz, named after that moment), with
# an index of what the list shows. Saving keeps the file it takes the place of, at most one every VERSION_EVERY seconds (or when the project became
# much smaller, whatever the time); the ones the user names are never thinned out.

VERSION_EVERY = 600
VERSION_AUTO_MAX = 70
_VERSION_LOCK = threading.RLock()
_VERSION_ID = re.compile(r"^\d{8}-\d{6}-\d{3}$")


def versions_dir(mode, name):
    """The restore points of a project: projects/<mode>/versions/<project>, all of a mode in one folder"""
    return os.path.join(projects_dir(mode), "versions", safe_name(name))


def versions_tidy(d):
    """A project's folder of restore points that has none left goes away, and so does the folder of all of them when it is empty: nothing is left
    behind (a damaged file, which the list does not show, keeps the folder)"""
    with _VERSION_LOCK:
        try:
            names = os.listdir(d)
        except OSError:
            return
        if any(n.endswith(".json.gz") for n in names):
            return
        for n in names:
            if n in ("index.json", "index.json.tmp"):
                os.remove(os.path.join(d, n))
        for path in (d, os.path.dirname(d)):
            try:
                os.rmdir(path)
            except OSError:
                break


def migrate_versions():
    """Restore points of older versions, in projects/<mode>/<project>/versions, go to projects/<mode>/versions/<project>; the project's folder that
    is left empty goes away"""
    for mode in ("mp", "sp"):
        pdir = projects_dir(mode)
        try:
            names = os.listdir(pdir)
        except OSError:
            continue
        for n in names:
            old = os.path.join(pdir, n, "versions")
            if n.lower() == "versions" or not os.path.isdir(old):
                continue
            new = versions_dir(mode, n)
            try:
                with _VERSION_LOCK:
                    if os.path.exists(new):  # (both: the ones of the old place go along with the others)
                        for f in os.listdir(old):
                            if not os.path.exists(os.path.join(new, f)) and f != "index.json":
                                shutil.move(os.path.join(old, f), os.path.join(new, f))
                        shutil.rmtree(old, ignore_errors=True)
                    else:
                        os.makedirs(os.path.dirname(new), exist_ok=True)
                        move_dir(old, new)
                    os.rmdir(os.path.join(pdir, n))
            except OSError:
                pass  # (still in use, or files of the user in it: next time)


def version_content(data):
    """What tells two states of a project apart (where the camera is and what is selected do not)."""
    return hashlib.sha256(json.dumps({k: v for k, v in data.items() if k not in ("savedAt", "camera", "lastSelection", "name")},
                                     sort_keys=True).encode("utf-8")).hexdigest()[:20]


def version_recipes(data, lib):
    """The own models of a project that a tool of the editor made and can make again from what the project keeps of it (the grid of a terrain,
    the plan of a building, in params.build of its first piece: the codes it makes), still as they were made: a restore point does not keep
    them, and the editor makes them again when it is opened (ui/versionModels.js)."""
    out = set()
    for o in data.get("objects") if isinstance(data.get("objects"), list) else []:
        build = o
        for k in ("group", "gen", "params", "build"):
            build = build.get(k) if isinstance(build, dict) else None
        if isinstance(build, dict) and isinstance(build.get("codes"), list):
            out.update(str(c) for piece in build["codes"] if isinstance(piece, list) for c in piece if c)
    return {c for c in out if lib.as_built(c)}


def version_about(data, at, note="", remade=()):
    """What the list shows of a restore point, with the own models it keeps (models): all of them, but the ones the editor makes again
    (remade: see version_recipes)."""
    lists = [v for k, v in data.items() if isinstance(v, list) and k not in ("customModels", "recordings", "retex", "refImages")]
    models = [str(m["asset"]) for m in data.get("customModels") or [] if isinstance(m, dict) and m.get("asset") and str(m["asset"]) not in remade]
    return {"at": at, "note": note, "items": sum(len(v) for v in lists), "objects": len(data.get("objects") or []), "hash": version_content(data),
            "id": str(data.get("modId") or ""), **({"models": models} if models else {})}


def version_models(where):
    """The own models that only the restore points of a project use: they stay in its folder, for when one of them comes back."""
    if not isinstance(where, (list, tuple)) or len(where) != 2:
        return []
    with _VERSION_LOCK:
        return sorted({m for v in versions_index(versions_dir("sp" if where[0] == "sp" else "mp", str(where[1]))).values() for m in v.get("models") or []})


def version_new_project(mode, name, body):
    """A project is saved for the first time: restore points that are there are of another one with this name, deleted outside the editor."""
    d = versions_dir(mode, name)
    if not os.path.isdir(d):
        return
    try:
        with _VERSION_LOCK:
            ids, mine = {v.get("id") for v in versions_index(d).values()} - {"", None}, json.loads(body.decode("utf-8")).get("modId")
            if mine and ids and mine not in ids:
                recycle(d)
    except (OSError, ValueError, AttributeError) as err:
        print("Versions: %s: %s" % (name, err))


def version_read(full):
    with gzip.open(full, "rb") as f:
        return f.read()


def versions_index(d):
    """The restore points of a folder, id -> what the list shows. The files rule: one that left is forgotten, one that is not in the index is read."""
    try:
        with open(os.path.join(d, "index.json"), "r", encoding="utf-8") as f:
            index = json.load(f)
        index = index if isinstance(index, dict) else {}
    except (OSError, ValueError):
        index = {}
    out = {}
    for n in sorted(os.listdir(d)) if os.path.isdir(d) else []:
        key = n[:-8]
        if not n.endswith(".json.gz") or not _VERSION_ID.match(key):
            continue
        if isinstance(index.get(key), dict) and "at" in index[key]:
            out[key] = index[key]
            continue
        try:
            full = os.path.join(d, n)
            out[key] = version_about(json.loads(version_read(full).decode("utf-8")), os.path.getmtime(full))
        except (OSError, ValueError, EOFError, AttributeError):
            pass  # (damaged: it is not in the list, and stays in the folder)
    return out


def versions_save_index(d, index):
    if not index:
        return versions_tidy(d)
    path = os.path.join(d, "index.json")
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        json.dump(index, f, ensure_ascii=False, separators=(",", ":"))
    replace_retry(path + ".tmp", path)


def version_thin(index):
    """The automatic points that go away: all of the last 20 stay, then the last one of each day for 30 days, then the last one of each week."""
    autos = sorted((k for k, v in index.items() if not v.get("note")), reverse=True)
    stay, seen, now = set(autos[:20]), set(), time.time()
    for k in autos[20:]:
        at = index[k]["at"]
        slot = time.strftime("%Y%m%d", time.localtime(at)) if now - at < 30 * 86400 else "w%d" % (at // (7 * 86400))
        if slot not in seen and len(stay) < VERSION_AUTO_MAX:
            seen.add(slot)
            stay.add(k)
    return [k for k in autos if k not in stay]


def version_keep(mode, name, body, at, note="", smaller=False):
    """Makes a restore point of a project's file (body, as it was at `at`). Without a note it is an automatic one: only when it is time, and
    different from the last. Returns its id, or None."""
    data = json.loads(body.decode("utf-8"))
    if not isinstance(data, dict):
        return None
    remade = version_recipes(data, lib_at([mode, name]))  # (before the lock of the versions: this one takes the lock of the models)
    with _VERSION_LOCK:
        d = versions_dir(mode, name)
        index = versions_index(d)
        last = max(index, default=None)
        if not note and last and not smaller and time.time() - index[last].get("made", index[last]["at"]) < VERSION_EVERY:
            return None
        about = {**version_about(data, at, note, remade), "made": time.time()}
        if last and index[last]["hash"] == about["hash"]:
            if not note:  # it is there already
                return None
            if not index[last].get("note"):
                index[last]["note"] = note
                versions_save_index(d, index)
                return last
        if not note and not about["items"]:
            return None
        key = time.strftime("%Y%m%d-%H%M%S", time.localtime(at)) + "-%03d" % (at * 1000 % 1000)
        if key in index:
            return None
        os.makedirs(d, exist_ok=True)
        full = os.path.join(d, key + ".json.gz")
        with gzip.open(full + ".tmp", "wb", compresslevel=6) as f:
            f.write(body)
        replace_retry(full + ".tmp", full)
        index[key] = about
        for k in version_thin(index):
            try:
                os.remove(os.path.join(d, k + ".json.gz"))
                index.pop(k)
            except OSError:
                pass
        versions_save_index(d, index)
        return key


def version_before_save(mode, name, full, body):
    """A project is about to be written over: the file that leaves may become a restore point. Never gets in the way of saving."""
    if not load_config().get("versions_auto", True):  # (turned off by the user: only the versions they keep)
        return
    try:
        size = os.path.getsize(full)
        with _VERSION_LOCK:
            index = versions_index(versions_dir(mode, name))
            made = max((v.get("made", v["at"]) for v in index.values()), default=0)
        age, smaller = time.time() - made, size > 4000 and len(body) < size * 0.8
        if age < (60 if smaller else VERSION_EVERY):
            return
        with open(full, "rb") as f:
            version_keep(mode, name, f.read(), os.path.getmtime(full), smaller=smaller)
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as err:
        print("Versions: %s: %s" % (name, err))


def lib_move(mode, old, new, follow=False):
    """A project got another name: its models and its restore points go with it. What is there with the new name without a project is of one that
    was deleted outside the editor: it goes to the Recycle Bin. follow: the file has the new name already."""
    with _LIB_LOCK:
        old, new = str(old), str(new)
        pairs = [(where(mode, old), where(mode, new)) for where in (models_dir, versions_dir)]
        other = safe_name(old).lower() != safe_name(new).lower()
        there = [p for p in pairs if os.path.isdir(p[0])]
        if there and other and any(os.path.isdir(dst) for _, dst in pairs) and (follow or not os.path.isfile(os.path.join(projects_dir(mode), safe_name(new) + ".json"))):
            lib_forget(mode, safe_name(new))
        if not there or (other and any(os.path.exists(dst) for _, dst in there)):
            return False
        with _VERSION_LOCK:
            for src, dst in there:
                if other:
                    move_dir(src, dst)
                else:
                    os.rename(src, dst)
        a, b = lib_key([mode, old]), lib_key([mode, new])
        _LIBS.pop(a, None)
        _LIBS.pop(b, None)
        everything = _lib_index()
        if a in everything:
            everything[b] = everything.pop(a)
            _lib_save_index(everything)
        for s in _LIB_UNDO + _LIB_REDO:
            if s["lib"] == a:
                s["lib"], s["where"] = b, [mode, str(new)]
        return True


def lib_forget(mode, name):
    """A project was deleted: its models and its restore points go to the Recycle Bin."""
    with _LIB_LOCK:
        for path in (models_dir(mode, name), versions_dir(mode, name)):
            if not os.path.isdir(path):
                continue
            try:
                with _VERSION_LOCK:
                    recycle(path)
                os.rmdir(os.path.dirname(path))  # (the folder of all of them, when it is empty)
            except OSError as err:
                if os.path.isdir(path):
                    print("Models: %s: %s" % (name, err))
        # (what was kept of them in memory goes too)
        key, prefix = lib_key([mode, name]), models_dir(mode, name) + os.sep
        _LIBS.pop(key, None)
        for steps in (_LIB_UNDO, _LIB_REDO):
            steps[:] = [s for s in steps if s["lib"] != key]
        for seen in (_LIB_READ, _LIB_BUILT_SEEN):
            for path in [p for p in seen if p.startswith(prefix)]:
                seen.pop(path, None)


def lib_to_catalog(where, code, over=None, step=None):
    """Puts a project's model in the catalog: as a new one, or in the place of the model `over` of it. Returns its code there."""
    with _LIB_LOCK:
        lib, cat = lib_at(where), lib_at()
        lib.scan()
        cat.scan()
        src, dst = lib.folders.get(str(code)), cat.folders.get(str(over)) if over else None
        if not src or str(code) in cat.folders:
            raise LookupError("gone")
        os.makedirs(cat.dir, exist_ok=True)
        was, before = cat.mark(dst), cat.keep(dst) if dst else None
        if dst:
            lib_spread(str(over))
            state = lib.keep(src)
            if state is None:
                raise ValueError("size")
            # the files take the name they have there
            state = {**state, "name": dst, "files": {(dst + k[len(src):] if k.lower().startswith(src.lower() + ".") else k): v for k, v in state["files"].items()}}
            folder = cat.put(dst, state)
        else:
            cat.adopt([code], force=True)
            folder = cat.codes().get(str(code), ("",))[0]
            if not folder:
                raise PermissionError("busy")
        cat.scan()
        _hist_step(cat, step or {"what": "tocat"}, [str(over or code), str(code)], before["name"] if before else folder, before, [was, cat.mark(folder)])
        return str(code)


def _hist_same(a, b):
    flat = lambda s: s and (s["name"], {k.lower(): v[0] for k, v in s["files"].items() if _lib_own(k) and os.path.basename(k) == k})
    return flat(a) == flat(b)


def _hist_step(lib, step, codes, name, before, marks):
    """A change made in the editor. codes: of the model before and after it. The base models tried one after the other are one step."""
    last = _LIB_UNDO[-1] if _LIB_UNDO else None
    what, now = str(step.get("what") or "")[:20], time.time()
    if (last and not _LIB_REDO and what == last["what"] == "base" and lib.key == last["lib"] and codes[0] == last["codes"][1]
            and now - last["at"] < 1.5 and last["marks"][1] == marks[0]):
        last["marks"][1], last["codes"][1], last["at"] = marks[1], codes[1], now
    else:
        _LIB_REDO.clear()
        _LIB_UNDO.append({"lib": lib.key, "what": what, "detail": str(step.get("detail", ""))[:40], "items": step.get("items"), "codes": codes,
                          "name": name, "states": [before, None], "marks": marks, "at": now, "where": step.get("where")})
    _hist_trim()


def _hist_trim():
    used = lambda: {f[0]: f[2] for s in _LIB_UNDO + _LIB_REDO for st in s["states"] if st for f in st["files"].values()}
    while _LIB_UNDO + _LIB_REDO and (len(_LIB_UNDO) > LIB_STEPS or sum(used().values()) > LIB_HIST_MAX):
        (_LIB_UNDO or _LIB_REDO).pop(0)
    have = used()
    for n in os.listdir(LIB_HIST) if os.path.isdir(LIB_HIST) else []:
        if n not in have:
            try:
                os.remove(os.path.join(LIB_HIST, n))
            except OSError:
                pass


def _hist_last(steps, where):
    """The last step of the catalog or of the project that is open: the ones of other projects wait for them."""
    keys = {"catalog", lib_key(where) if where else ""}
    return next((s for s in reversed(steps) if s["lib"] in keys), None)


def lib_history(where=None):
    """What the next undo and the next redo are about."""
    with _LIB_LOCK:
        out = {}
        for k, steps in (("undo", _LIB_UNDO), ("redo", _LIB_REDO)):
            s = _hist_last(steps, where)
            out[k] = {**{x: s[x] for x in ("what", "detail", "name")}, "catalog": s["lib"] == "catalog"} if s else None
        return out


def lib_undo(redo=False, force=False, where=None):
    """Undoes the last change made in the editor to a model of the catalog or of the project `where`, or makes again the last one
    undone. Returns the step. LookupError: "none" when there is nothing to undo, "changed" when the folder was changed by hand after
    it (force goes on; that state is kept, so the opposite command brings it back)."""
    with _LIB_LOCK:
        src, dst, to = (_LIB_REDO, _LIB_UNDO, 1) if redo else (_LIB_UNDO, _LIB_REDO, 0)
        while True:
            s = _hist_last(src, where)
            if not s:
                raise LookupError("none")
            lib = lib_at(None if s["lib"] == "catalog" else where)
            lib.scan()
            if s["states"][to] is not None or s["codes"][1 - to] in lib.folders:
                break
            src.remove(s)  # a model that was to go away and is gone already
        goal, folder = s["states"][to], lib.folders.get(s["codes"][1 - to])
        if goal and not all(os.path.isfile(os.path.join(LIB_HIST, f[0])) for f in goal["files"].values()):
            _LIB_UNDO.clear()  # what was kept was deleted by hand
            _LIB_REDO.clear()
            raise LookupError("none")
        os.makedirs(lib.dir, exist_ok=True)
        now = lib.keep(folder, everything=goal is None) if folder else None
        kept = now is not None or not folder  # when not, the opposite command has nothing to go back to
        if not _hist_same(now, goal):
            if not force and lib.mark(folder) != s["marks"][1 - to]:
                raise LookupError("changed")
            if lib.key == "catalog" and folder:
                lib_spread(s["codes"][1 - to])
            if goal is None:
                recycle(os.path.join(lib.dir, folder))
                folder = None
            else:
                folder = lib.put(folder, goal)
        src.remove(s)
        if kept:
            dst.append(s)
        s["states"][1 - to] = now
        s["marks"][to] = lib.mark(folder)
        lib.scan()
        _hist_trim()
        return s


def lib_state(opened=None):
    """What the editor knows of the models: the catalog, the prefabs, each open project and what can be undone (in the first one).
    n: the order of the answers, as an older one may arrive later."""
    global _LIB_ANSWERS
    opened = [o for o in opened or [] if isinstance(o, list) and len(o) == 2]
    with _LIB_LOCK:
        _LIB_ANSWERS += 1
        return {"n": _LIB_ANSWERS, "catalog": lib_at().scan(), "prefabs": lib_at("prefabs").scan(), "projects": [lib_at(o).scan() for o in opened], "history": lib_history(opened[0] if opened else None)}


def lib_migrate():
    """The models older versions kept inside each mode (singleplayer/assets in 4.3.0) go to the catalog, with the names the projects
    gave them, and each project gets its copies. A folder that cannot be moved now is tried again at the next start."""
    shutil.rmtree(LIB_HIST, ignore_errors=True)
    migrate_models()
    for lib in lib_all():
        for n in os.listdir(lib.dir) if os.path.isdir(lib.dir) else []:
            if n.startswith(".new-"):  # a model that was being saved when the editor was closed
                shutil.rmtree(os.path.join(lib.dir, n), ignore_errors=True)
    roots = [os.path.join(projects_dir(m), "models") for m in PROJECT_FOLDERS] + [os.path.join(SP_DIR, "assets")]
    places = {}
    for root in roots:
        for n in sorted(os.listdir(root)) if os.path.isdir(root) else []:
            # (now the folder of each project is in there: a model of those versions is a folder called by its code, with the files right in it)
            if LIB_CODE.fullmatch(n) and os.path.isdir(os.path.join(root, n)) and any(e.is_file() for e in os.scandir(os.path.join(root, n))):
                places.setdefault(n, []).append(os.path.join(root, n))
    if places:
        migrate_projects()
        refs = {}
        for pdir, key in [(projects_dir(m), "customModels") for m in PROJECT_FOLDERS] + [(PREFABS_DIR, "models")]:
            for n in sorted(os.listdir(pdir)) if os.path.isdir(pdir) else []:
                if n.lower().endswith(".json"):
                    try:
                        with open(os.path.join(pdir, n), "r", encoding="utf-8", errors="replace") as f:
                            for r in json.load(f).get(key) or []:
                                refs.setdefault(str(r.get("asset")), []).append(r)
                    except (OSError, ValueError, AttributeError):
                        continue
        with _LIB_LOCK:
            cat = lib_at()
            cat.scan()
            for code, dirs in places.items():
                try:
                    if code not in cat.folders:
                        path = lambda n: next((os.path.join(d, n) for d in dirs if n and os.path.isfile(os.path.join(d, n))), "")
                        ref = max((r for r in refs.get(code, []) if path(safe_name(str(r.get("dff") or "")))),
                                  key=lambda r: os.path.getmtime(path(safe_name(str(r["dff"])))), default=None)
                        if ref is None:  # no project has it anymore: its newest files
                            all_files = sorted((os.path.join(d, n) for d in dirs for n in os.listdir(d)), key=os.path.getmtime)
                            ref = {k: os.path.basename(f) for f in all_files for k in LIB_KINDS if f.lower().endswith("." + k)}
                            ref["label"] = os.path.splitext(ref.get("dff", ""))[0]
                        blobs = {}
                        for k in LIB_KINDS:
                            src = path(safe_name(str(ref.get(k) or ""))) if ref.get(k) else ""
                            if src:
                                with open(src, "rb") as f:
                                    blobs[k] = f.read()
                        if blobs.get("dff"):
                            cat.save({**ref, "name": ref.get("label"), "code": code, "create": True}, blobs)
                            cat.scan()
                    for d in dirs:  # old versions of the files may be there too
                        recycle(d)
                except OSError as err:
                    print("The model %s could not be moved to the catalog now: %s" % (code, err))
    for folder in roots + [SP_DIR]:  # only when nothing else is inside
        try:
            os.rmdir(folder)
        except OSError:
            pass
    lib_prefabs()


def model_file_name(name):
    """The name of a Multiplayer model's files in a models folder (letters, digits and _), as the export writes it."""
    return re.sub(r"[^0-9a-z_]", "", str(name or "").lower())[:40]


def model_files_in(folder, name):
    return bool(name) and any(os.path.isfile(os.path.join(d, name + ext)) for d in (folder, os.path.join(folder, name)) for ext in (".dff", ".txd"))


TEST_MODELS = os.path.join(DATA_DIR, "test-models.json")  # the models the editor put in the models folder of the test server


def mirror_test_models(models):
    """The models folder of the test server has the models of the open project, each one in a folder with its name. The ones of
    the user's own are left alone. While the server runs it waits, as players may be loading them. True when there are models."""
    if State.test_proc is not None and State.test_proc.poll() is None:
        State.test_models = models
        return bool(models)
    State.test_models = None
    folder = os.path.join(TEST_DIR, "models")
    try:
        with open(TEST_MODELS, "r", encoding="utf-8") as f:
            old = [model_file_name(n) for n in json.load(f)]
    except (OSError, ValueError, TypeError):
        old = []
    names = write_model_files(folder, models)
    for n in old:
        if n not in names:
            remove_model_files(folder, n)
    if names != old:
        with open(TEST_MODELS, "w", encoding="utf-8") as f:
            json.dump(names, f)
    return bool(names)


def remove_model_files(folder, name):
    """Takes a model's files (name/name.dff and .txd, or without the folder, as older versions wrote them) and its AddSimpleModel line
    (artconfig.txt) out of a models folder. True when something of it was there."""
    if not name or not os.path.isdir(folder):
        return False
    found = False
    for d in (os.path.join(folder, name), folder):
        for ext in (".dff", ".txd"):
            full = os.path.join(d, name + ext)
            if os.path.isfile(full):
                os.remove(full)
                found = True
    try:
        os.rmdir(os.path.join(folder, name))  # only when nothing else is inside
    except OSError:
        pass
    art = os.path.join(folder, "artconfig.txt")
    if os.path.isfile(art):
        with open(art, "r", encoding="utf-8", errors="replace") as f:
            lines = [l.rstrip("\r\n") for l in f]
        keep = [l for l in lines if '"%s.dff"' % name not in l and '/%s.dff"' % name not in l]
        if len(keep) != len(lines):
            found = True
            if any(l.strip() for l in keep):
                with open(art, "w", encoding="utf-8", newline="\r\n") as f:
                    f.write("\n".join(l for l in keep if l.strip()) + "\n")
            else:
                os.remove(art)
    return found


def sp_zip(name):
    """The built mod as a .zip: one folder with the mod's name inside, ready to be dropped into the game's modloader folder."""
    src = sp_build_dir(name)
    if not os.path.isfile(os.path.join(src, SP_MARK)):
        raise ValueError("Gere o mod antes de instalar")
    top = safe_name(name)
    out = os.path.join(SP_DIR, top, top + ".zip")
    import zipfile
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for root, _dirs, files in os.walk(src):
            for f in files:
                full = os.path.join(root, f)
                z.write(full, os.path.join(top, os.path.relpath(full, src)))
    return out


def sp_same_mod(folder, mod_id):
    """The mod in folder may be replaced or removed by the project with this id: same id, or one of them has none (old mods)."""
    other = sp_clean_id(sp_marker(folder).get("id"))
    return not mod_id or not other or other == mod_id


def sp_check_game_closed():
    exe = sp_game_exe()
    if exe and sp_game_running(exe):
        raise ValueError("O jogo já está em execução. Feche-o antes de instalar ou desinstalar o mod.")


def sp_remove_dir(folder):
    """Removes a mod folder: it first moves to a temporary name (fails whole when a file is in use), so a mod is never
    left half deleted and without its marker. The records of its races go to the Recycle Bin."""
    if not os.path.isdir(folder):
        return
    trash = os.path.join(os.path.dirname(folder), SP_GONE + os.path.basename(folder))
    if os.path.isdir(trash):
        sp_drop_temp(trash)
    move_dir(folder, trash, last=(SP_MARK,))
    sp_drop_temp(trash)


def sp_drop_temp(trash):
    """Deletes a temporary folder; the records in it go to the Recycle Bin, as from the folder the mod was in."""
    base = os.path.basename(trash)
    records = sp_records(trash)
    if records and not base.startswith(SP_NEW):  # (the ones of a new folder are copies)
        home = os.path.join(os.path.dirname(trash), base[len(SP_OLD):])
        sp_recycle_records(records, home)
        for d in (os.path.join(home, "races"), home):
            try:
                os.rmdir(d)  # only when nothing else is inside
            except OSError:
                break
    sp_rmtree(trash)


def sp_clear_temp(group):
    """Temporary folders an interrupted install left behind. The mod it was replacing goes back to its place when the new one never got there."""
    if group and os.path.isdir(group):
        for n in os.listdir(group):
            if not n.startswith(SP_TEMP):
                continue
            full, home = os.path.join(group, n), os.path.join(group, n[len(SP_OLD):])
            if n.startswith(SP_OLD) and not has_files(home) and os.path.isfile(os.path.join(full, SP_MARK)):
                move_dir(full, home, first=(SP_MARK,))
            elif n.startswith(SP_OLD) and os.path.isdir(home):
                # the new mod is there, with the records of its races (the ones that did not get to it go now)
                races = sp_races(sp_marker(home).get("races"))
                had = sp_races(sp_marker(full).get("races")) or races
                has, there = {r["uid"] for r in races}, {sp_record_owner(p, races) for p in sp_records(home)}
                gone = []
                for p in sp_records(full):
                    owner = sp_record_owner(p, had)
                    if owner[0] not in has:
                        gone.append(p)
                    elif owner not in there:
                        os.makedirs(os.path.join(home, "races"), exist_ok=True)
                        replace_retry(p, os.path.join(home, "races", os.path.basename(p)))
                sp_recycle_records(gone, home)
                sp_rmtree(full)
            else:
                sp_drop_temp(full)


def sp_install(name, was="", mod_id=""):
    src = sp_build_dir(name)
    dst = sp_install_dir(name)
    if not dst:
        raise ValueError("Pasta do GTA não definida")
    if not os.path.isfile(os.path.join(src, SP_MARK)):
        raise ValueError("Gere o mod antes de instalar")
    sp_check_game_closed()
    mod_id = sp_clean_id(mod_id)
    cur = sp_installed_dir(name, mod_id)  # by id: a mod installed under an older name moves to this one
    if os.path.exists(dst) and not os.path.isfile(os.path.join(dst, SP_MARK)) and not sp_only_records(dst):
        raise ValueError("Já existe uma pasta do Modloader com esse nome que não foi criada por este programa")
    if os.path.isdir(dst) and not sp_same_mod(dst, mod_id):
        raise ValueError("Já existe um mod de outro projeto com esse nome no Modloader. Renomeie o projeto.")
    group = os.path.dirname(dst)
    os.makedirs(group, exist_ok=True)
    sp_clear_temp(group)
    # The folders this mod takes the place of: the one with its name, one of an older version straight inside modloader, and one with the name the project had
    legacy = sp_legacy_dir(name)
    if not (os.path.isfile(os.path.join(legacy, SP_MARK)) and sp_same_mod(legacy, mod_id)):
        legacy = ""
    if not cur or not os.path.isdir(cur):
        cur = sp_installed_dir(name, mod_id)  # (one that was just put back)
    old = cur if cur and os.path.isdir(cur) else (sp_installed_dir(was) if was and was != name else "")
    same = lambda a, b: os.path.normcase(os.path.abspath(a)) == os.path.normcase(os.path.abspath(b))
    if old and (same(old, dst) or (legacy and same(old, legacy)) or not sp_same_mod(old, mod_id)):
        old = ""
    # The new mod is copied beside the old one and only then swapped in, so a failure never leaves a broken mod
    tmp = os.path.join(group, SP_NEW + os.path.basename(dst))
    trash = os.path.join(group, SP_OLD + os.path.basename(dst))
    try:
        shutil.copytree(src, tmp)
        left = sp_carry_records([d for d in (dst, legacy, old) if d and os.path.isdir(d)], tmp)
        if os.path.isdir(dst):
            move_dir(dst, trash, last=(SP_MARK,), keep=True)
        try:
            move_dir(tmp, dst, first=(SP_MARK,))
        except OSError:
            if os.path.isdir(trash) and not has_files(dst):
                move_dir(trash, dst, first=(SP_MARK,))
            raise
        drop_empty_dirs(dst)  # (folders of the old mod that the new one does not have)
    finally:
        sp_rmtree(tmp)
    # The mod is in place, with the records of its races. The ones of the races that left the project go to the Recycle Bin (from the new folder), and only
    # then the old folders go: never both lost
    gone = [os.path.join(trash, os.path.relpath(p, dst)) if same(os.path.dirname(os.path.dirname(p)), dst) else p for p in left]
    sp_recycle_records(gone, dst)
    sp_rmtree(trash)
    for d in (legacy, old):
        if d:
            for p in sp_records(d):
                os.chmod(p, stat.S_IREAD | stat.S_IWRITE)
                os.remove(p)  # copied to the new folder
            sp_remove_dir(d)
    sp_tidy_group()
    return dst


def sp_uninstall(name, mod_id=""):
    dst = sp_installed_dir(name, mod_id)
    if not dst:
        raise ValueError("Esse mod não está instalado")
    sp_check_game_closed()
    sp_remove_dir(dst)
    sp_tidy_group()
    return dst


# ---------------------------------------------------------------------------
# Singleplayer: the game opened by "Test in game", linked to the editor
# ---------------------------------------------------------------------------
# The editor and the script of the test (js/formats/cleoLive.js) talk through a block of shared memory with a name of its own for each test. In the
# game folder there is only the file of that script, in a folder that is not of the mod: it ends at once without the block, which exists only while
# this program and the game it opened do, so a file left behind (the editor closed by force) does nothing. It is deleted when the game closes, and by
# the next test, install or start of the editor.
SP_TEST = "~test"                # modloader/SA Map Studio/~test/ (the Modloader does not look into a folder that starts with a dot)
SP_TEST_MOD = game_window.TEST_MOD  # the mod of a test out of sight (GameTest)
# The Modloader gives the game these empty files in the place of its opening videos: the player of videos of Windows closes the game now and then there
SP_MOVIES = ("Logo.mpg", "GTAtitles.mpg")
SP_LIVE_SIZE = 0x8000            # LIVE.size of cleoLive.js, and its fields
SP_LIVE_MAGIC = 0x4C534D53
SP_LIVE_REV, SP_LIVE_STATE, SP_LIVE_RUN, SP_LIVE_DIR, SP_LIVE_BUSY = 0x04, 0x80, 0x40, 0x7000, 0x118
SP_LIVE_GO, SP_LIVE_DONE, SP_LIVE_WENT = 0x10, 0x88, 0xA8
SP_LIVE_DIR_DATA = os.path.join(DATA_DIR, "live")  # the copies of the scripts of the mod that the test starts and replaces (<number>.cs)
SP_LIVE_NAME_RE = re.compile(r"Local\\SAMapStudio-[0-9a-f]{16}")
SP_END_SCRIPT = b"\x00\x00\x4e\x00"  # a script that only ends
GAME_STATE, GAME_MENU, GAME_US = 0xC8D4C0, 0xBA6748, 0x82457C  # gGameState, FrontEndMenuManager and a value that tells the version 1.0 US


class SpLive:
    """The game opened by the test (one at a time) and its block of shared memory."""
    lock = threading.RLock()
    proc = None      # the game
    mem = None       # the block
    name = ""        # of the block
    script = ""      # the file in the game folder
    last_run = 0     # the number of the last script file written


def sp_live_open():
    return SpLive.proc is not None and SpLive.proc.poll() is None


def sp_test_mod_dir():
    return os.path.join(State.gta_path, "modloader", SP_TEST_MOD) if State.gta_path else ""


def sp_live_sweep():
    """Takes away what a test left in the game folder (nothing while a game is open)."""
    g = sp_group_dir()
    left = [d for d in (os.path.join(g, SP_TEST) if g else "", sp_test_mod_dir(), SP_LIVE_DIR_DATA) if d and os.path.isdir(d)]
    if sp_live_open() or not left or sp_game_running(sp_game_exe()):
        return
    for folder in left:
        if os.path.isdir(folder):
            shutil.rmtree(folder, ignore_errors=True)
    if g and os.path.isdir(g) and not os.listdir(g):
        try:
            os.rmdir(g)
        except OSError:
            pass


def sp_live_gone(proc):
    """The game of the test ended: its block goes, and what it left in the game folder (Windows still lists a program for a moment after its end)."""
    for _ in range(20):
        if not sp_game_running(sp_game_exe()):
            break
        time.sleep(0.25)
    with SpLive.lock:
        if SpLive.proc is proc:
            sp_live_drop()
            sp_live_sweep()


def sp_live_leave():
    """The editor closes with the game of the test open: the game goes on without the link, and the file of the script is not needed any more. With the game
    closed, what the test left in the game folder goes (the test out of sight closes together with the editor)."""
    if not sp_live_open():
        with SpLive.lock:
            sp_live_sweep()
        return
    folder = os.path.dirname(SpLive.script)
    try:
        for f in ("samsp_test.cs",) + SP_MOVIES:
            if os.path.isfile(os.path.join(folder, f)):
                os.remove(os.path.join(folder, f))
        os.rmdir(folder)
    except OSError:
        pass  # the next start of the editor does it (sp_live_sweep)
    if os.path.isdir(sp_test_mod_dir()):  # (the test of the AI that the user took over: the game still reads its mod)
        try:
            subprocess.Popen([sys.executable] + ([] if FROZEN else [os.path.join(ROOT_DIR, "serve.py")]) + ["--after-game", str(SpLive.proc.pid), sp_test_mod_dir()],
                             cwd=os.path.dirname(sys.executable), env=dict(os.environ, PYINSTALLER_RESET_ENVIRONMENT="1"), creationflags=0x08000000, close_fds=True)
        except OSError:
            pass


def sp_ansi_path(path):
    """The path as the game reads it (bytes of the ANSI code page of Windows), its short form when it has other letters. None when there is none."""
    for p in (path, None):
        if p is None:
            import ctypes
            buf = ctypes.create_unicode_buffer(600)
            if not ctypes.windll.kernel32.GetShortPathNameW(path, buf, 600):
                return None
            p = buf.value
        try:
            raw = p.encode("mbcs", "strict")
            if len(raw) < 200:
                return raw
        except UnicodeEncodeError:
            pass
    return None


def sp_mod_args(mods):
    """The command line that has the Modloader load the mod of a test out of sight, and not the ones the user installed. mods: these too, as they are
    turned on in the Modloader (the other maps of this editor never are: the same place would have two of them)."""
    out = ["-mod", SP_TEST_MOD]
    for m in mods_scan()["mods"] if mods else []:
        if not m["off"] and m["folder"].lower() != SP_GROUP.lower() and "=" not in m["folder"]:
            out += ["-mod", "%s=%d" % (m["folder"], m["priority"])]
    return out


def sp_live_start(name, script, puts, runs, skip, way=None):
    """Opens the game with the script of the test. `puts`: what goes into the block first ([[offset, bytes]]); `runs`: the copies of the scripts of the
    mod to start. skip: goes into a new game by itself (the opening videos, the menu and the intro are passed with the keys a person would press).
    way: how the game opens (game_way); out of sight, the mod made for the test (SP_TEST_BUILD) goes in a folder of its own."""
    import mmap
    exe = sp_game_exe()
    if not exe:
        raise ValueError("Executável do jogo não encontrado")
    if not SP_LIVE_NAME_RE.fullmatch(name) or len(script) > 1 << 16:
        raise ValueError("JSON inválido")
    with SpLive.lock:
        if sp_game_running(exe):
            raise ValueError("O jogo já está em execução. Feche-o antes de testar.")
        sp_live_drop()
        sp_live_sweep()
        SpLive.mem = mmap.mmap(-1, SP_LIVE_SIZE, tagname=name)
        SpLive.name, SpLive.last_run = name, 0
        struct.pack_into("<i", SpLive.mem, 0, SP_LIVE_MAGIC)
        os.makedirs(SP_LIVE_DIR_DATA, exist_ok=True)
        raw = sp_ansi_path(os.path.abspath(SP_LIVE_DIR_DATA))
        if raw:
            SpLive.mem[SP_LIVE_DIR:SP_LIVE_DIR + len(raw)] = raw
        sp_live_put(name, puts, runs, [])
        behind = bool(way and way["behind"])
        folder = os.path.join(sp_test_mod_dir() if behind else sp_group_dir(), SP_TEST)
        if behind:
            if not os.path.isfile(os.path.join(SP_TEST_BUILD, SP_MARK)):
                raise ValueError("Gere o mod antes de instalar")
            shutil.copytree(SP_TEST_BUILD, sp_test_mod_dir(), ignore=shutil.ignore_patterns(SP_MARK), dirs_exist_ok=True)
            shutil.rmtree(SP_TEST_BUILD, ignore_errors=True)
        os.makedirs(folder, exist_ok=True)
        SpLive.script = os.path.join(folder, "samsp_test.cs")
        with open(SpLive.script, "wb") as f:
            f.write(script)
        for movie in SP_MOVIES if skip else ():
            open(os.path.join(folder, movie), "wb").close()
        try:
            if way:
                SpLive.proc = open_game([exe] + (sp_mod_args(way["mods"]) if behind else []), way, "sp").proc
            else:
                SpLive.proc = subprocess.Popen([exe], cwd=os.path.dirname(exe), env=_invoker_env(exe))
        except (OSError, game_window.GameError) as err:
            sp_live_drop()
            sp_live_sweep()
            raise ValueError(str(err) if isinstance(err, game_window.GameError) else "Não consegui abrir o gta_sa.exe.")
        threading.Thread(target=sp_live_watch, args=(SpLive.proc, SpLive.mem, skip), daemon=True).start()


def sp_live_drop():
    """The test is over: its block goes."""
    with SpLive.lock:
        if SpLive.mem is not None:
            SpLive.mem.close()
        SpLive.mem, SpLive.proc, SpLive.name = None, None, ""


def sp_live_put(name, puts, runs, retired):
    """Writes in the block of the test (the script takes the changes when the number at SP_LIVE_REV is even again). runs: script files to start, in
    order; retired: the numbers of older ones, which become scripts that only end (a saved game loaded later starts every file again)."""
    with SpLive.lock:
        mem = SpLive.mem
        if mem is None or name != SpLive.name:
            return False
        rev = struct.unpack_from("<i", mem, SP_LIVE_REV)[0]
        struct.pack_into("<i", mem, SP_LIVE_REV, rev | 1)
        try:
            for data in runs:
                SpLive.last_run += 1
                with open(os.path.join(SP_LIVE_DIR_DATA, "%d.cs" % SpLive.last_run), "wb") as f:
                    f.write(data)
            for n in retired:
                with open(os.path.join(SP_LIVE_DIR_DATA, "%d.cs" % int(n)), "wb") as f:
                    f.write(SP_END_SCRIPT)
            for at, data in puts:
                if at < 8 or at + len(data) > SP_LIVE_DIR:
                    raise ValueError("JSON inválido")
                mem[at:at + len(data)] = data
            struct.pack_into("<i", mem, SP_LIVE_RUN, SpLive.last_run)
        finally:
            struct.pack_into("<i", mem, SP_LIVE_REV, (rev | 1) + 1)
        return True


def sp_live_state(name=""):
    """How the test goes: `open` (the game), `linked` (it is the test the editor page asks about) and the fields the script writes."""
    with SpLive.lock:
        out = {"ok": True, "open": sp_live_open(), "linked": bool(name) and name == SpLive.name and SpLive.mem is not None}
        if out["open"] and out["linked"]:
            m = SpLive.mem
            state, tick, done = struct.unpack_from("<3i", m, SP_LIVE_STATE)
            x, y, z, rot = struct.unpack_from("<4f", m, SP_LIVE_STATE + 0x0C)
            area, made, failed, went = struct.unpack_from("<4i", m, SP_LIVE_STATE + 0x1C)
            out.update(state=state, tick=tick, done=done, rev=struct.unpack_from("<i", m, SP_LIVE_REV)[0], pos=[x, y, z, rot, area], made=made, failed=failed, went=went,
                       lastRun=SpLive.last_run)
        return out


def sp_live_window(proc):
    """The window of the game (other windows of the same program do not take its keys)."""
    import ctypes
    from ctypes import wintypes
    user = ctypes.WinDLL("user32")
    found = []

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def each(hwnd, _):
        pid = wintypes.DWORD()
        user.GetWindowThreadProcessId(wintypes.HWND(hwnd), ctypes.byref(pid))
        if pid.value == proc.pid:
            cls = ctypes.create_unicode_buffer(64)
            user.GetClassNameW(wintypes.HWND(hwnd), cls, 64)
            if cls.value.lower().startswith("grand theft auto"):
                found.append(hwnd)
        return True

    user.EnumWindows(each, 0)
    return found[0] if found else 0


def sp_live_key(hwnd, vk, scan, extended=0):
    """Presses a key in the window of the game, as the keyboard does (only that window gets it)."""
    import ctypes
    from ctypes import wintypes
    post = ctypes.WinDLL("user32").PostMessageW
    post.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
    bits = 1 | (scan << 16) | (extended << 24)
    post(hwnd, 0x100, vk, bits)
    time.sleep(0.15)
    post(hwnd, 0x101, vk, ctypes.c_long(bits | 0xC0000000).value)


class SpInput:
    """The mouse and the keyboard do nothing in the window of the game while the test takes it to a new game by itself: a click, a move over the menu
    or a key would choose something else. Only while that window is the one in front (Alt+Tab gives both back), and never after release(). The keys of
    the test itself go as messages to the window (sp_live_key), which do not pass here.
    The game reads the mouse with a hook of its own (DirectInput), and Windows asks the last one placed first: so these are placed again and again,
    to stay before the one the game places when it opens and each time it takes the mouse."""

    # Alt, the Windows keys, Print Screen and the sound keys go on; with Alt held also Tab, Esc and F4 (to leave the game or to close it)
    KEYS = {0x12, 0xA4, 0xA5, 0x5B, 0x5C, 0x2C, 0xAD, 0xAE, 0xAF, 0xB0, 0xB1, 0xB2, 0xB3}
    WITH_ALT = {0x09, 0x1B, 0x73}

    def __init__(self):
        self.hwnd, self.thread_id, self.ready, self.over = 0, 0, threading.Event(), False
        if sys.platform == "win32":
            threading.Thread(target=self.run, daemon=True).start()
            self.ready.wait(2)

    def run(self):
        import ctypes
        from ctypes import wintypes
        user, kernel = ctypes.WinDLL("user32"), ctypes.WinDLL("kernel32")
        kind = ctypes.WINFUNCTYPE(ctypes.c_ssize_t, ctypes.c_int, wintypes.WPARAM, wintypes.LPARAM)
        user.SetWindowsHookExW.argtypes = [ctypes.c_int, kind, wintypes.HMODULE, wintypes.DWORD]
        user.SetWindowsHookExW.restype = wintypes.HHOOK
        user.CallNextHookEx.argtypes = [wintypes.HHOOK, ctypes.c_int, wintypes.WPARAM, wintypes.LPARAM]
        user.CallNextHookEx.restype = ctypes.c_ssize_t
        user.UnhookWindowsHookEx.argtypes = [wintypes.HHOOK]
        user.GetForegroundWindow.restype = wintypes.HWND
        user.SetTimer.argtypes = [wintypes.HWND, ctypes.c_size_t, wintypes.UINT, ctypes.c_void_p]
        kernel.GetModuleHandleW.argtypes, kernel.GetModuleHandleW.restype = [wintypes.LPCWSTR], wintypes.HMODULE

        @kind
        def mouse(code, what, data):
            if code == 0 and self.hwnd and user.GetForegroundWindow() == self.hwnd:
                return 1
            return user.CallNextHookEx(None, code, what, data)

        @kind
        def keyboard(code, what, data):
            # (only the keys that go down: one held since before the game has to be let go)
            if code == 0 and what in (0x100, 0x104) and self.hwnd and user.GetForegroundWindow() == self.hwnd:
                key, _scan, flags = ctypes.cast(data, ctypes.POINTER(wintypes.DWORD))[0:3]  # KBDLLHOOKSTRUCT
                if key not in self.KEYS and not (flags & 0x20 and key in self.WITH_ALT):
                    return 1
            return user.CallNextHookEx(None, code, what, data)

        def place():  # WH_MOUSE_LL, WH_KEYBOARD_LL
            return [user.SetWindowsHookExW(which, each, kernel.GetModuleHandleW(None), 0) for which, each in ((14, mouse), (13, keyboard))]

        hooks = place()
        msg = wintypes.MSG()
        user.PeekMessageW(ctypes.byref(msg), None, 0, 0, 0)  # (the thread gets its queue, so release can write to it)
        user.SetTimer(None, 0, 100, None)
        self.thread_id = kernel.GetCurrentThreadId()
        self.ready.set()
        try:
            while not self.over and any(hooks) and user.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:
                if msg.message == 0x113 and self.hwnd:  # WM_TIMER
                    old, new = hooks, place()
                    hooks = [n or o for n, o in zip(new, old)]
                    for n, o in zip(new, old):
                        if n and o:
                            user.UnhookWindowsHookEx(o)
        finally:
            for hook in hooks:
                if hook:
                    user.UnhookWindowsHookEx(hook)

    def release(self):
        self.hwnd, self.over = 0, True  # (over: also when the thread is still starting and has no queue to write to)
        if self.thread_id:
            import ctypes
            ctypes.WinDLL("user32").PostThreadMessageW(self.thread_id, 0x12, 0, 0)  # WM_QUIT


def sp_live_watch(proc, mem, skip):
    """Takes the game from its opening videos to a new game (skip), and clears up when it closes."""
    if skip:
        hold = SpInput()
        try:
            if sp_live_enter(proc, mem, hold):
                sp_live_arrive(proc, mem)
        except Exception as err:  # the user goes on by himself from where it is
            print("Test: %r" % err)
        finally:
            hold.release()
    proc.wait()
    sp_live_gone(proc)


def sp_live_arrive(proc, mem):
    """Waits until the player is at the place of the test, with the project in the world (a few seconds after the intro)."""
    end = time.time() + 12
    while time.time() < end and proc.poll() is None and not State.stopping:
        with SpLive.lock:
            if SpLive.mem is not mem:
                return
            go, went, rev, done = (struct.unpack_from("<i", mem, at)[0] for at in (SP_LIVE_GO, SP_LIVE_WENT, SP_LIVE_REV, SP_LIVE_DONE))
        if go == went and rev == done:
            return
        time.sleep(0.2)


def sp_live_enter(proc, mem, hold):
    """Passes the videos, chooses Start Game > New Game in the menu and skips the scenes of the intro, looking (only looking) at where the game is.
    It stops when the player is in the game (True), or when someone opens another page of the menu. hold: the mouse and the keyboard held in the window of the game."""
    import ctypes
    read = ctypes.WinDLL("kernel32").ReadProcessMemory
    read.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_size_t, ctypes.c_void_p]
    buf = ctypes.create_string_buffer(4)

    def peek(at, fmt="<i"):
        return struct.unpack_from(fmt, buf)[0] if read(int(proc._handle), at, buf, 4, None) else None

    end, other = time.time() + 240, 0
    while time.time() < end and proc.poll() is None and not State.stopping:
        time.sleep(0.35)
        with SpLive.lock:
            if SpLive.mem is not mem:
                return
            script = struct.unpack_from("<i", mem, SP_LIVE_STATE)[0]
            busy = struct.unpack_from("<i", mem, SP_LIVE_BUSY)[0]
        hold.hwnd = hold.hwnd or sp_live_window(proc)
        game = peek(GAME_STATE)
        if script >= 3:
            return True
        if not game:
            continue
        if peek(GAME_US) != 0x94BF:
            return
        hwnd = hold.hwnd
        if not hwnd:
            continue
        # Enter passes the videos and the scenes of the intro; when the player has his control it would get him in and out of a vehicle (the
        # intro leaves him by a bike), so then nothing is pressed
        if game in (2, 4) or (game == 9 and script == 2 and busy):
            sp_live_key(hwnd, 0x0D, 0x1C)
        elif game == 7 and peek(GAME_MENU + 0x5C, "<B"):
            page, entry = peek(GAME_MENU + 0x15D, "<B"), peek(GAME_MENU + 0x54)
            if page == 0:
                continue
            want = {34: 0, 1: 0, 6: 2}.get(page)  # the main menu, Start Game, and the question of New Game
            if want is None:  # (while the menu opens it goes through another page for a moment: only one that stays is of the user)
                other = other or time.time()
                if time.time() - other > 2:
                    return
                continue
            other = 0
            if entry == want:
                sp_live_key(hwnd, 0x0D, 0x1C)
                time.sleep(0.4)
            else:
                sp_live_key(hwnd, *((0x26, 0x48) if entry > want else (0x28, 0x50)), extended=1)


def sp_live_stop(name):
    """Closes the game the test opened (no name: whichever it is, for a page opened after it)."""
    with SpLive.lock:
        proc = SpLive.proc if name in ("", SpLive.name) else None
    if proc is None or proc.poll() is not None:
        return
    import ctypes
    game = GameTest.game
    if game and game.proc.pid == proc.pid:
        game.asked = True  # (the test of the AI out of sight: it did not close by itself)
    hwnd = sp_live_window(proc)
    if hwnd:
        ctypes.windll.user32.PostMessageW(hwnd, 0x10, 0, 0)  # WM_CLOSE
    try:
        proc.wait(8)
    except subprocess.TimeoutExpired:
        proc.terminate()
        proc.wait(5)
    sp_live_gone(proc)


def sp_live_request(action, body):
    """The calls of the page of the test (ui/spLive.js): live_start, live_put, live_state and live_stop."""
    test = str(body.get("test") or "")

    def raw(text):
        return base64.b64decode(str(text or ""))

    puts = [(int(at), raw(data)) for at, data in body.get("puts") or []]
    runs = [raw(x) for x in body.get("runs") or []]
    if action == "live_start":
        if not body.get("behind"):
            game_test_over("user", server=False)  # (the user opens a test of their own: the one of the AI gives way)
        sp_live_start(test, raw(body.get("script")), puts, runs, bool(body.get("skip")), game_way(body))
    elif action == "live_put":
        sp_live_put(test, puts, runs, body.get("retired") or [])
    elif action == "live_stop":
        sp_live_stop(test)
    return sp_live_state(test)


_PROJECT_ROWS = {}  # path of a project -> (its time and size, its row in the Projects window): a big project takes a while to read
_GDI_FONTS = {}
_GDI_LOCK = threading.Lock()


def gdi_font_metrics(face, size, bold):
    """Font metrics the way the SA-MP client creates the one for SetObjectMaterialText
    (D3DXCreateFont with height = fontsize, weight 400/700, DEFAULT_CHARSET): line height,
    ascent, letter size and the width of each character (cp1252), already with Windows hinting."""
    face = str(face or "Arial")[:64]
    size = max(1, min(255, int(size)))
    key = (face.lower(), size, bool(bold))
    with _GDI_LOCK:
        if key in _GDI_FONTS:
            return _GDI_FONTS[key]
        out = {"ok": False}
        if os.name == "nt":
            try:
                import ctypes
                from ctypes import wintypes
                gdi = ctypes.windll.gdi32

                class TEXTMETRICW(ctypes.Structure):
                    _fields_ = [(n, ctypes.c_long) for n in ("height", "ascent", "descent", "intl", "extl", "avew", "maxw", "weight", "overhang", "dax", "day")] + [("rest", ctypes.c_byte * 8)]

                gdi.CreateCompatibleDC.restype = wintypes.HDC
                gdi.CreateCompatibleDC.argtypes = [wintypes.HDC]
                gdi.CreateFontW.restype = wintypes.HFONT
                gdi.CreateFontW.argtypes = [ctypes.c_int] * 5 + [wintypes.DWORD] * 8 + [wintypes.LPCWSTR]
                gdi.SelectObject.restype = wintypes.HGDIOBJ
                gdi.SelectObject.argtypes = [wintypes.HDC, wintypes.HGDIOBJ]
                gdi.DeleteObject.argtypes = [wintypes.HGDIOBJ]
                gdi.DeleteDC.argtypes = [wintypes.HDC]
                gdi.GetTextMetricsW.argtypes = [wintypes.HDC, ctypes.c_void_p]
                gdi.GetTextFaceW.argtypes = [wintypes.HDC, ctypes.c_int, ctypes.c_wchar_p]
                gdi.GetCharWidth32W.argtypes = [wintypes.HDC, wintypes.UINT, wintypes.UINT, ctypes.c_void_p]
                hdc = gdi.CreateCompatibleDC(None)
                font = gdi.CreateFontW(size, 0, 0, 0, 700 if bold else 400, 0, 0, 0, 1, 0, 0, 0, 0, face)
                old = gdi.SelectObject(hdc, font)
                try:
                    tm = TEXTMETRICW()
                    gdi.GetTextMetricsW(hdc, ctypes.byref(tm))
                    name = ctypes.create_unicode_buffer(64)
                    gdi.GetTextFaceW(hdc, 64, name)
                    widths = {}
                    w = ctypes.c_int()
                    for code in range(0x20, 0x100):
                        try:
                            ch = bytes([code]).decode("cp1252")
                        except UnicodeDecodeError:
                            continue
                        if gdi.GetCharWidth32W(hdc, ord(ch), ord(ch), ctypes.byref(w)):
                            widths[ch] = w.value
                    out = {"ok": True, "face": name.value or face, "height": tm.height, "ascent": tm.ascent,
                           "ppem": tm.height - tm.intl, "widths": widths}
                finally:
                    gdi.SelectObject(hdc, old)
                    gdi.DeleteObject(font)
                    gdi.DeleteDC(hdc)
            except Exception:
                out = {"ok": False}
        if len(_GDI_FONTS) > 500:
            _GDI_FONTS.clear()
        _GDI_FONTS[key] = out
        return out


_COL_INDEX = {"key": None, "spheres": {}}
_COL_LOCK = threading.Lock()


def _col_spheres_from(buf, out):
    """Reads the collision spheres (center and radius) of a .col file (COLL, COL2, COL3, COL4)."""
    pos = 0
    while pos + 48 <= len(buf):
        tag = buf[pos:pos + 4]
        if tag not in (b"COLL", b"COL2", b"COL3", b"COL4"):
            nxt = min([i for i in (buf.find(t, pos + 1) for t in (b"COLL", b"COL2", b"COL3", b"COL4")) if i > 0] or [-1])
            if nxt < 0:
                break
            pos = nxt
            continue
        size = struct.unpack_from("<I", buf, pos + 4)[0]
        name = buf[pos + 8:pos + 30].split(b"\0")[0].decode("latin-1").lower()
        if tag == b"COLL":
            r, cx, cy, cz = struct.unpack_from("<4f", buf, pos + 32)
        else:
            cx, cy, cz, r = struct.unpack_from("<4f", buf, pos + 56)
        if name and name not in out:
            out[name] = [round(cx, 4), round(cy, 4), round(cz, 4), round(r, 4)]
        pos += 8 + max(size, 24)


def _img_entries(path):
    entries = {}
    with open(path, "rb") as f:
        if f.read(4) != b"VER2":
            return entries
        count = struct.unpack("<I", f.read(4))[0]
        for _ in range(count):
            off, s1, s2, name = struct.unpack("<IHH24s", f.read(32))
            entries[name.split(b"\0")[0].decode("latin-1").lower()] = (off * 2048, (s1 or s2) * 2048)
    return entries


def col_sphere(model_name):
    """Collision sphere of a model (what SA-MP uses to frame the 3D model preview):
    looks in the .col files of the GTA and SA-MP IMGs and in models/coll; vehicles have the collision inside the DFF."""
    gta = State.gta_path
    if not gta:
        return None
    name = str(model_name or "").lower()
    imgs = ["models/gta3.img", "models/gta_int.img", "SAMP/SAMPCOL.img", "SAMP/SAMP.img"]
    with _COL_LOCK:
        key = gta
        if _COL_INDEX["key"] != key:
            spheres = {}
            for img in imgs[:3]:
                full = resolve_ci(gta, img)
                if not full or not os.path.isfile(full):
                    continue
                try:
                    with open(full, "rb") as f:
                        for ename, (off, size) in _img_entries(full).items():
                            if ename.endswith(".col") and size:
                                f.seek(off)
                                _col_spheres_from(f.read(size), spheres)
                except OSError:
                    pass
            for loose in ("models/coll/peds.col", "models/coll/vehicles.col", "models/coll/weapons.col"):
                full = resolve_ci(gta, loose)
                if full and os.path.isfile(full):
                    try:
                        with open(full, "rb") as f:
                            _col_spheres_from(f.read(), spheres)
                    except OSError:
                        pass
            _COL_INDEX["key"] = key
            _COL_INDEX["spheres"] = spheres
        found = _COL_INDEX["spheres"].get(name)
        if found:
            return found
    # Vehicles: the collision lives inside the DFF itself
    for img in imgs[:2] + imgs[3:]:
        full = resolve_ci(gta, img)
        if not full or not os.path.isfile(full):
            continue
        try:
            entry = _img_entries(full).get(name + ".dff")
            if not entry:
                continue
            with open(full, "rb") as f:
                f.seek(entry[0])
                buf = f.read(entry[1])
            out = {}
            for tag in (b"COL3", b"COL2", b"COL4", b"COLL"):
                i = buf.find(tag)
                if i >= 0:
                    _col_spheres_from(buf[i:], out)
                    if out:
                        return next(iter(out.values()))
        except OSError:
            pass
    return None


THUMB_CURRENT_WIDTH = 160   # object thumbnails narrower than this are the old low resolution ones and get drawn again


def webp_width(path):
    """Width in pixels of a WebP file reading only the header (0 if it cannot)."""
    try:
        with open(path, "rb") as f:
            b = f.read(32)
    except OSError:
        return 0
    if len(b) < 30 or b[:4] != b"RIFF" or b[8:12] != b"WEBP":
        return 0
    kind = b[12:16]
    if kind == b"VP8X":
        return 1 + int.from_bytes(b[24:27], "little")
    if kind == b"VP8 ":
        return int.from_bytes(b[26:28], "little") & 0x3FFF
    if kind == b"VP8L":
        return 1 + (int.from_bytes(b[21:25], "little") & 0x3FFF)
    return 0


SMEAR_FIX_NS = 1793337049 * 1_000_000_000          # 2026-10-30 (see thumbs_index)

def thumb_widths(files):
    """files: {id: (path, size, mtime_ns)} -> {id: width}. A cache file keeps the width of each
    thumbnail by size and date, so only new or changed files have the header read."""
    cache_file = os.path.join(DATA_DIR, "cache", "thumb-widths.json")
    try:
        with open(cache_file, "r", encoding="utf-8") as f:
            cache = json.load(f)
    except (OSError, ValueError):
        cache = {}
    out, fresh, changed = {}, {}, False
    for oid, (path, size, mtime) in files.items():
        hit = cache.get(path)
        if hit and hit[0] == size and hit[1] == mtime:
            width = hit[2]
        else:
            width = webp_width(path)
            changed = True
        fresh[path] = [size, mtime, width]
        out[oid] = width
    if changed or len(fresh) != len(cache):
        try:
            os.makedirs(os.path.dirname(cache_file), exist_ok=True)
            with open(cache_file + ".tmp", "w", encoding="utf-8") as f:
                json.dump(fresh, f)
            os.replace(cache_file + ".tmp", cache_file)
        except OSError:
            pass
    return out


# Images taken from the game files are not shipped with the editor: the first time it opens with a GTA folder it draws them and
# the editor posts each one here. kind -> accepted extension
ASSET_KINDS = {"sprites": ".png", "mapicons": ".png"}
# Raise it when the way these images are drawn changes: on the next start the old ones are thrown away and drawn again
ASSET_REV = 1


def asset_stamp():
    """What the images were made for: the drawing revision and the GTA folder they were taken from."""
    return {"rev": ASSET_REV, "gta": os.path.normcase(os.path.abspath(State.gta_path)) if State.gta_path else ""}


def asset_dirs(kind):
    return [os.path.join(d, kind) for d in (CACHE_DIR, COMPILE_CACHE_DIR, os.path.join(APP_DIR, "data", "cache"))]


def asset_status():
    """Which generated images already exist: sprites as "lib/name" and map icons as ids."""
    stamp_file = os.path.join(CACHE_DIR, "assets.json")
    try:
        with open(stamp_file, "r", encoding="utf-8") as f:
            saved = json.load(f)
    except (OSError, ValueError):
        saved = None
    if saved and saved.get("rev") != ASSET_REV:
        for kind in ASSET_KINDS:
            shutil.rmtree(os.path.join(CACHE_DIR, kind), ignore_errors=True)
    sprites, icons = set(), set()
    for d in asset_dirs("sprites"):
        if not os.path.isdir(d):
            continue
        for lib in os.listdir(d):
            sub = os.path.join(d, lib)
            if os.path.isdir(sub):
                for n in os.listdir(sub):
                    if n.lower().endswith(".png"):
                        sprites.add(lib.lower() + "/" + n[:-4].lower())
    for d in asset_dirs("mapicons"):
        if os.path.isdir(d):
            for n in os.listdir(d):
                m = re.fullmatch(r"icon(\d+)\.png", n.lower())
                if m:
                    icons.add(int(m.group(1)))
    return {"sprites": sorted(sprites), "mapicons": sorted(icons), "done": bool(saved and saved == asset_stamp())}


def asset_file(rel):
    """Where an image posted by the editor is saved (None when the path is not valid)."""
    parts = [x for x in rel.replace("\\", "/").split("/") if x]
    if not parts or parts[0] not in ASSET_KINDS or len(parts) > 3:
        return None
    if any(not re.fullmatch(r"[\w\-. ()]+", x) or x.startswith(".") for x in parts):
        return None
    if not parts[-1].lower().endswith(ASSET_KINDS[parts[0]]):
        return None
    return os.path.join(CACHE_DIR, *parts)


def thumb_file(kind, key):
    """Path of the thumbnail on disk. kind = obj | tex | mod; key = model id, "txd/texture" or 16 letters."""
    key = str(key).lower()
    if kind == "mod":  # a model of a mod of the Modloader (key made from its files, see js/editor/thumbs.js)
        return os.path.join(THUMBS_DIR, "mods", key + ".webp") if re.fullmatch(r"[0-9a-f]{16}", key) else None
    if kind in ("obj", "objects"):
        if not key.isdigit():
            return None
        p = os.path.join(THUMBS_DIR, "objects", key + ".webp")
        if not os.path.isfile(p):
            for alt in (
                os.path.join(COMPILE_CACHE_DIR, "thumbnails", "objects", key + ".webp"),
                os.path.join(DATA_DIR, "cache", "thumbnails", "objects", key + ".webp"),
                os.path.join(APP_DIR, "data", "cache", "thumbnails", "objects", key + ".webp"),
                os.path.join(THUMBS_DIR, "objetos", key + ".webp"),
                os.path.join(COMPILE_CACHE_DIR, "miniaturas", "objetos", key + ".webp"),
                os.path.join(DATA_DIR, "cache", "miniaturas", "objetos", key + ".webp"),
                os.path.join(APP_DIR, "data", "cache", "miniaturas", "objetos", key + ".webp"),
                os.path.join(APP_DIR, "Dados", "cache", "miniaturas", "objetos", key + ".webp")
            ):
                if os.path.isfile(alt):
                    return alt
        return p
    if kind in ("tex", "textures"):
        parts = key.split("/", 1)
        if len(parts) != 2 or not parts[0] or not parts[1] or parts[0] in (".", ".."):
            return None
        p = os.path.join(THUMBS_DIR, "textures", quote(parts[0], safe=""), quote(parts[1], safe="") + ".webp")
        if not os.path.isfile(p):
            for alt in (
                os.path.join(COMPILE_CACHE_DIR, "thumbnails", "textures", quote(parts[0], safe=""), quote(parts[1], safe="") + ".webp"),
                os.path.join(DATA_DIR, "cache", "thumbnails", "textures", quote(parts[0], safe=""), quote(parts[1], safe="") + ".webp"),
                os.path.join(APP_DIR, "data", "cache", "thumbnails", "textures", quote(parts[0], safe=""), quote(parts[1], safe="") + ".webp"),
                os.path.join(THUMBS_DIR, "texturas", quote(parts[0], safe=""), quote(parts[1], safe="") + ".webp"),
                os.path.join(COMPILE_CACHE_DIR, "miniaturas", "texturas", quote(parts[0], safe=""), quote(parts[1], safe="") + ".webp"),
                os.path.join(DATA_DIR, "cache", "miniaturas", "texturas", quote(parts[0], safe=""), quote(parts[1], safe="") + ".webp"),
                os.path.join(APP_DIR, "data", "cache", "miniaturas", "texturas", quote(parts[0], safe=""), quote(parts[1], safe="") + ".webp"),
                os.path.join(APP_DIR, "Dados", "cache", "miniaturas", "texturas", quote(parts[0], safe=""), quote(parts[1], safe="") + ".webp")
            ):
                if os.path.isfile(alt):
                    return alt
        return p
    return None


class State:
    gta_path = ""
    detected_gta = ""
    window = None
    lock = threading.Lock()
    last_ping = 0.0   # last heartbeat from the page open in the browser
    nodes_files = set()   # NODES*.DAT files opened by the traffic tool (the only ones it may write)
    nodes_dir = ""
    stopping = False  # True when the program is closing on purpose
    test_proc = None  # test server running
    test_game = None  # the game last opened by a test, as game_with gives it
    test_models = None  # models of the open project waiting for the test server to stop (mirror_test_models)
    window_full = False     # the window of the app is over the whole monitor (Test in editor)
    window_was_max = True
    close_ready = False     # projects already saved: the window may close
    closing_started = False  # save before closing in progress
    httpd = None             # the local server (closed by an update from inside the editor)
    seen_before = ""         # "?" when this computer used a version that did not write which one it was (4.3.0 or older)


def editor_gta_folder():
    """Folder of the GTA where SA Map Studio.exe was placed (or in a subfolder of it), or "".
    Returns the folder even if the install is incomplete; the caller checks it with is_gta_dir."""
    cur = os.path.abspath(ROOT_DIR)
    for _ in range(3):
        if looks_like_gta_dir(cur):
            return cur
        parent = os.path.dirname(cur)
        if not parent or parent == cur:
            break
        cur = parent
    return ""


def is_editor_inside_gta():
    """GTA path when the editor is in a complete game install (automatic setup)."""
    folder = editor_gta_folder()
    return folder if is_gta_dir(folder) else ""



def watch_browser(httpd, grace=300, timeout=180):
    """In the .exe without a console, shuts the server down when the browser tab is closed."""
    started = time.time()
    while True:
        time.sleep(5)
        now = time.time()
        if State.last_ping:
            if now - State.last_ping > timeout:
                break
        elif now - started > grace:
            break
    print("Page closed: shutting the server down.")
    State.stopping = True
    httpd.shutdown()


def samp_collision_chunk(path):
    """SA-MP (0.3.DL and the clients of open.mp) reads the collision of an AddSimpleModel model from a chunk 0x253F2FF in the extension of the
    DFF's clump; 0x253F2FA, the one of the game's vehicles (written by the editor before 4.7.0 and by other programs), is not read for them,
    and the players walked through the model. The copy of a model for a server gets the chunk of SA-MP, with the same size and date (so it
    is not copied again). Returns True when it changed the file."""
    try:
        with open(path, "rb") as f:
            data = bytearray(f.read())
    except OSError:
        return False
    def kids(start, end):
        while start + 12 <= end:
            kind, size = struct.unpack_from("<II", data, start)
            yield kind, start, min(end, start + 12 + size)
            start += 12 + size
    clump = next((c for c in kids(0, len(data)) if c[0] == 0x10), None)
    if not clump:
        return False
    old = None
    for kind, at, end in kids(clump[1] + 12, clump[2]):
        if kind != 0x03:
            continue
        for k2, a2, _ in kids(at + 12, end):
            if k2 == 0x253F2FF:
                return False
            if k2 == 0x253F2FA and old is None:
                old = a2
    if old is None:
        return False
    struct.pack_into("<I", data, old, 0x253F2FF)
    st = os.stat(path)
    try:
        with open(path, "r+b") as f:
            f.write(data)
        os.utime(path, ns=(st.st_atime_ns, st.st_mtime_ns))
    except OSError:
        return False
    return True


def write_model_files(folder, models):
    """The files of a project's own models (AddSimpleModel) in a models folder, each model in a folder with its name, with their
    lines in its artconfig.txt (lines of other models already there are kept). Returns their names."""
    done = []
    for m in models[:500]:
        name, line = model_file_name(m.get("name")), str(m.get("line") or "")
        if not name or not re.fullmatch(r'AddSimpleModel\(-?\d+, \d+, -\d+, "%s/%s\.dff", "%s/%s\.txd"\);' % ((name,) * 4), line):
            continue
        files = [(kind, lib_file(m.get("asset"), str(m.get(kind) or "." + kind))) for kind in ("dff", "txd")]
        os.makedirs(os.path.join(folder, name), exist_ok=True)
        for kind, src in files:
            dst = os.path.join(folder, name, name + "." + kind)
            given = base64.b64decode((m.get("files") or {}).get(kind) or "")  # of a draft of the AI: only in the memory of the page
            if given:
                with open(dst, "wb") as f:
                    f.write(given)
            elif src and not (os.path.isfile(dst) and _lib_rev(dst) == _lib_rev(src)):
                shutil.copy2(src, dst)
            if kind == "dff":
                samp_collision_chunk(dst)
            if os.path.isfile(os.path.join(folder, name + "." + kind)):  # where older versions wrote it
                os.remove(os.path.join(folder, name + "." + kind))
        done.append((name, line))
    if not done:
        return []
    art, keep, lines = os.path.join(folder, "artconfig.txt"), [], []
    if os.path.isfile(art):
        # a line of the same file, or of the same AddSimpleModel id (a model of another project tested or exported before would
        # take the id twice and the server would refuse it)
        names = {'%s%s.dff"' % (q, n) for n, _ in done for q in '"/'}
        ids = {m.group(1) for _, line in done for m in [re.match(r"AddSimpleModel\(-?\d+, \d+, (-\d+),", line)] if m}
        with open(art, "r", encoding="utf-8", errors="replace") as f:
            lines = [l.rstrip("\r\n") for l in f]
        for l in lines:
            m = re.match(r"\s*AddSimpleModel\(\s*-?\d+\s*,\s*\d+\s*,\s*(-\d+)\s*,", l)
            if l.strip() and not any(n in l for n in names) and not (m and m.group(1) in ids):
                keep.append(l)
    now = keep + [line for _, line in done]
    if now != lines:
        with open(art, "w", encoding="utf-8", newline="\r\n") as f:
            f.write("\n".join(now) + "\n")
    return [name for name, _ in done]


def list_prefabs():
    """Every saved prefab (name, items, date), sorted by name."""
    out = []
    try:
        names = sorted(n for n in os.listdir(PREFABS_DIR) if n.lower().endswith(".json"))
    except OSError:
        return out
    for n in names[:500]:
        try:
            with open(os.path.join(PREFABS_DIR, n), "r", encoding="utf-8") as f:
                data = json.load(f)
            if isinstance(data, dict) and isinstance(data.get("items"), list):
                out.append({"name": str(data.get("name") or n[:-5])[:80], "items": data["items"], "made": str(data.get("made") or "")[:10],
                            "models": data["models"] if isinstance(data.get("models"), list) else []})
        except (OSError, ValueError):
            continue
    out.sort(key=lambda d: d["name"].lower())
    return out


def build_info():
    """Date and time of the build (written by build.bat to build-info.json)."""
    try:
        with open(os.path.join(APP_DIR, "build-info.json"), "r", encoding="utf-8-sig") as f:
            data = json.load(f)
        return {"builtAt": str(data.get("builtAt") or ""), "compiled": True}
    except (OSError, ValueError):
        pass
    # Running from source: uses the date of the editor's most recent file
    newest = 0
    for root, _dirs, files in os.walk(os.path.join(COMPILE_SOURCES_DIR, "js")):
        for n in files:
            try:
                newest = max(newest, os.path.getmtime(os.path.join(root, n)))
            except OSError:
                pass
    stamp = time.strftime("%d/%m/%Y %H:%M:%S", time.localtime(newest)) if newest else ""
    return {"builtAt": stamp, "compiled": False}


# ---------------------------------------------------------------------------
# Texture index: reads only the TXD headers (fast, without decoding images)
# ---------------------------------------------------------------------------
FMT_MASK, FMT_1555, FMT_4444, FMT_8888, FMT_888 = 0x0F00, 0x0100, 0x0300, 0x0500, 0x0600
FMT_PAL8, FMT_PAL4 = 0x2000, 0x4000


def txd_textures(data):
    out = []
    n = len(data)
    if n < 12 or struct.unpack_from("<I", data, 0)[0] != 0x16:
        return out
    end = min(12 + struct.unpack_from("<I", data, 4)[0], n)
    pos = 12
    while pos + 12 <= end:
        ctype, csize = struct.unpack_from("<II", data, pos)
        cstart = pos + 12
        cend = min(cstart + csize, end)
        if ctype == 0x15 and cstart + 12 + 88 <= n:
            stype = struct.unpack_from("<I", data, cstart)[0]
            p = cstart + 12
            if stype == 1:
                try:
                    platform = struct.unpack_from("<I", data, p)[0]
                    name = data[p + 8:p + 40].split(b"\0", 1)[0].decode("latin-1").lower()
                    raster = struct.unpack_from("<I", data, p + 72)[0]
                    fourcc = data[p + 76:p + 80]
                    w, h = struct.unpack_from("<HH", data, p + 80)
                    flags = data[p + 87]
                    comp = None
                    if platform == 9:
                        if fourcc.startswith(b"DXT"):
                            comp = fourcc.decode("latin-1")
                        alpha = bool(flags & 1)
                    elif platform == 8:
                        alpha = struct.unpack_from("<I", data, p + 76)[0] != 0
                        if flags:
                            comp = "DXT%d" % flags
                    else:
                        name = ""
                    if name:
                        fmt = raster & FMT_MASK
                        pal = raster & (FMT_PAL8 | FMT_PAL4)
                        if comp in ("DXT3", "DXT5"):
                            has_alpha = True
                        elif comp == "DXT1":
                            has_alpha = alpha
                        else:
                            has_alpha = fmt in (FMT_8888, FMT_1555, FMT_4444) or (bool(pal) and fmt != FMT_888 and alpha)
                        out.append([name, w, h, 1 if has_alpha else 0])
                except (struct.error, IndexError):
                    pass
        pos = cend
    return out


def texture_index(entries):
    result = []
    handles = {}
    last = None  # (a loose file, open only while it is read: there may be thousands)
    try:
        for e in entries:
            img = e.get("img") or ""
            if last:
                last.close()
                last = None
            if img not in handles:
                full = resolve_ci(State.gta_path, img)
                f = open(full, "rb") if full and os.path.isfile(full) else None
                if f and not img.lower().endswith(".img"):
                    last = f
                else:
                    handles[img] = f
            else:
                f = handles[img]
            if f is None:
                continue
            f.seek(int(e.get("offset") or 0))
            size = int(e.get("size") or 0)
            if size <= 0 and img.lower().endswith(".img"):
                continue  # empty entry inside a .img: does not read the whole file
            data = f.read(size) if size > 0 else f.read(64 << 20)
            tex = txd_textures(data)
            if tex:
                result.append({"txd": e.get("name"), "tex": tex})
    finally:
        for f in list(handles.values()) + [last]:
            if f:
                f.close()
    return result


# ---------------------------------------------------------------------------
# SQLite database import (maps saved by Texture Studio and similar)
# ---------------------------------------------------------------------------
def read_sqlite(data):
    fd, tmp = tempfile.mkstemp(suffix=".db")
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data)
        con = sqlite3.connect(tmp)
        try:
            tables = {}
            for (name,) in con.execute("SELECT name FROM sqlite_master WHERE type='table'"):
                try:
                    cur = con.execute('SELECT * FROM "%s" LIMIT 20000' % name.replace('"', '""'))
                    cols = [c[0] for c in cur.description]
                    rows = []
                    for r in cur.fetchall():
                        rows.append([v.decode("cp1252", "replace") if isinstance(v, bytes) else v for v in r])
                    tables[name] = {"columns": cols, "rows": rows}
                except sqlite3.Error:
                    continue
            return tables
        finally:
            con.close()
    finally:
        try:
            os.remove(tmp)
        except OSError:
            pass


# ---------------------------------------------------------------------------
# In-game map test: isolated SA-MP/open.mp server + the editor's gamemode
# ---------------------------------------------------------------------------
TEST_PORT = 7777
# Only for tests: "127.0.0.1" keeps the test server off the network, so Windows asks nothing about each new copy
TEST_BIND = os.environ.get("SAMAP_TEST_BIND") or ""
SERVER_EXES = ("omp-server.exe", "samp-server.exe", "omp-server", "samp03svr")


def server_exe_in(folder):
    if not folder or not os.path.isdir(folder):
        return None
    for n in SERVER_EXES:
        full = os.path.join(folder, n)
        if os.path.isfile(full):
            return full
    return None


def detect_servers():
    """Looks for server folders (omp-server.exe / samp-server.exe) in the user folders."""
    home = os.path.expanduser("~")
    roots = [os.path.join(home, d) for d in ("Documents", "Documentos", "Desktop", "Área de Trabalho", "Downloads")]
    roots += [r"C:\\", r"D:\\"] if IS_WINDOWS else []
    found = []
    seen = set()

    def walk(folder, depth):
        if depth < 0 or len(found) >= 12:
            return
        try:
            names = os.listdir(folder)
        except OSError:
            return
        if any(n.lower() in SERVER_EXES for n in names):
            exe = server_exe_in(folder)
            if exe and folder not in seen:
                seen.add(folder)
                found.append(folder)
            return
        for n in names:
            if n.startswith(".") or n.lower() in ("windows", "program files", "program files (x86)", "programdata", "appdata", "$recycle.bin", "node_modules"):
                continue
            full = os.path.join(folder, n)
            if os.path.isdir(full):
                walk(full, depth - 1)

    for r in roots:
        walk(r, 1 if r.endswith(":\\\\") or r.endswith(":\\") else 3)
    return found


_SAMP_REG = {"timer": None, "old": None}  # the user's own gta_sa_exe while the editor's change is waiting to be undone
_SAMP_REG_LOCK = threading.Lock()


def point_samp_to_game(client):
    """samp.exe starts the gta_sa.exe that the registry of SA-MP names (the value gta_sa_exe in HKCU Software SAMP), not the one that is beside it. So that the game that
    opens is the one of the same folder as the client we chose, the registry is pointed to it for a few seconds (the time the client takes to read it) and
    put back as it was. Returns True when it was changed."""
    if not IS_WINDOWS or not client:
        return False
    game = resolve_ci(os.path.dirname(client), "gta_sa.exe")
    if not game or not os.path.isfile(game):
        return False
    try:
        import winreg
        with _SAMP_REG_LOCK:
            with winreg.CreateKeyEx(winreg.HKEY_CURRENT_USER, r"Software\SAMP", 0, winreg.KEY_READ | winreg.KEY_SET_VALUE) as k:
                try:
                    cur = winreg.QueryValueEx(k, "gta_sa_exe")[0]
                except OSError:
                    cur = None
                pending = _SAMP_REG["timer"] is not None
                if not pending and cur and os.path.normcase(os.path.normpath(str(cur))) == os.path.normcase(os.path.normpath(game)):
                    return False
                # Two tests in a row: the value to put back is still the user's own one, not the one the first test wrote
                if not pending:
                    _SAMP_REG["old"] = cur
                winreg.SetValueEx(k, "gta_sa_exe", 0, winreg.REG_SZ, os.path.normpath(game))
            if pending:
                _SAMP_REG["timer"].cancel()

            def restore():
                with _SAMP_REG_LOCK:
                    if _SAMP_REG["timer"] is not timer:
                        return
                    _SAMP_REG["timer"] = None
                    old = _SAMP_REG["old"]
                    try:
                        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\SAMP", 0, winreg.KEY_SET_VALUE) as k2:
                            if old is None:
                                winreg.DeleteValue(k2, "gta_sa_exe")
                            else:
                                winreg.SetValueEx(k2, "gta_sa_exe", 0, winreg.REG_SZ, old)
                    except OSError:
                        pass
            timer = threading.Timer(12.0, restore)
            _SAMP_REG["timer"] = timer
            timer.start()
        return True
    except Exception:
        return False


def samp_installed_client():
    """samp.exe of the SA-MP installed on the computer (registry of SA-MP, the list of installed programs, the usual folders)."""
    folders = []
    if IS_WINDOWS:
        try:
            import winreg
            keys = [
                (winreg.HKEY_CURRENT_USER, r"Software\SAMP", "gta_sa_exe"),
                (winreg.HKEY_LOCAL_MACHINE, r"Software\SAMP", "gta_sa_exe"),
                (winreg.HKEY_LOCAL_MACHINE, r"Software\WOW6432Node\SAMP", "gta_sa_exe"),
            ]
            for root, path, name in keys:
                try:
                    with winreg.OpenKey(root, path) as k:
                        val, _ = winreg.QueryValueEx(k, name)
                        if val:
                            folders.append(os.path.dirname(str(val)))
                except OSError:
                    pass
            # the list of installed programs: SA-MP leaves its folder there
            for root in (winreg.HKEY_LOCAL_MACHINE, winreg.HKEY_CURRENT_USER):
                for path in (r"Software\Microsoft\Windows\CurrentVersion\Uninstall", r"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"):
                    try:
                        with winreg.OpenKey(root, path) as base:
                            for i in range(winreg.QueryInfoKey(base)[0]):
                                try:
                                    with winreg.OpenKey(base, winreg.EnumKey(base, i)) as app:
                                        title = str(winreg.QueryValueEx(app, "DisplayName")[0])
                                        if "sa-mp" in title.lower() or "san andreas multiplayer" in title.lower():
                                            for val in ("InstallLocation", "DisplayIcon"):
                                                try:
                                                    v = str(winreg.QueryValueEx(app, val)[0]).strip('"')
                                                    if v:
                                                        folders.append(v if os.path.isdir(v) else os.path.dirname(v))
                                                except OSError:
                                                    pass
                                except OSError:
                                    pass
                    except OSError:
                        pass
        except ImportError:
            pass
    for env in ("ProgramFiles(x86)", "ProgramFiles"):
        base = os.environ.get(env)
        if base:
            folders += [os.path.join(base, "Rockstar Games", "GTA San Andreas"), os.path.join(base, "SA-MP"), os.path.join(base, "GTA San Andreas")]
    for folder in folders:
        exe = resolve_ci(folder, "samp.exe") if folder and os.path.isdir(folder) else None
        if exe and os.path.isfile(exe):
            return exe
    return None


# samp.dll has no version resource: each release has its own entry point in the PE header. Checked against the samp.dll of each
# release that the open.mp launcher keeps on the computer; 0xCBCD0 (the first R4) comes from the public tables of the releases.
_SAMP_DLL_ENTRY = {
    0x31DF13: "0.3.7-R1", 0x3195DD: "0.3.7-R2", 0xCC490: "0.3.7-R3", 0xCC4D0: "0.3.7-R3-1",
    0xCBCD0: "0.3.7-R4", 0xCBCB0: "0.3.7-R4", 0xCBC90: "0.3.7-R5", 0xFDB60: "0.3.DL-R1",
}
_FILE_KIND_CACHE = {}  # (path, size, mtime, what is read) -> version of a samp.dll, kind or version of a server executable


def _cached_by_file(path, compute):
    try:
        st = os.stat(path)
    except OSError:
        return None
    key = (os.path.normcase(os.path.abspath(path)), st.st_size, st.st_mtime, compute.__qualname__)
    if key not in _FILE_KIND_CACHE:
        _FILE_KIND_CACHE[key] = compute(path)
    return _FILE_KIND_CACHE[key]


def samp_dll_version(folder):
    """Version of the SA-MP client of a folder ("0.3.7-R5", "0.3.DL-R1"...) read from its samp.dll: "?" for a release that is not known,
    "" without samp.dll. The file is only read, never changed."""
    dll = resolve_ci(folder, "samp.dll") if folder and os.path.isdir(folder) else None
    if not dll or not os.path.isfile(dll):
        return ""
    return samp_dll_file_version(dll)


def samp_dll_file_version(dll):
    """Version of one samp.dll file (whatever its name), "?" when it is not a known release. A file identical to one that comes
    with the editor takes its version (R4 and R4-2 share the entry point)."""
    def read(path):
        try:
            import hashlib
            with open(path, "rb") as f:
                data = f.read()
            pe = struct.unpack_from("<I", data, 0x3C)[0]
            if data[:2] != b"MZ" or data[pe:pe + 4] != b"PE\0\0":
                return "?"
            ver = _SAMP_DLL_ENTRY.get(struct.unpack_from("<I", data, pe + 40)[0], "?")
            if ver != "?":
                md5 = hashlib.md5(data).hexdigest()
                ver = next((c["version"] for c in embedded_samp_clients() if c["md5"] == md5), ver)
            return ver
        except (OSError, struct.error):
            return "?"
    return _cached_by_file(dll, read) or "?"


_SAMP_EMBEDDED = {}  # the index of the SA-MP versions that come with the editor, read once
_SAMP_EXTRACT_LOCK = threading.Lock()


def _bundled_file(name):
    for folder in (COMPILE_SOURCES_DIR, APP_DIR, BASE_DIR):
        path = os.path.join(folder, name)
        if os.path.isfile(path):
            return path
    return None


def embedded_samp_clients():
    """SA-MP client versions that come with the editor: their samp.dll are packed together in samp-clients.xz, and
    samp-clients.json says where each one is (offset and size in the unpacked data) and its MD5. Rebuilt from the SA-MP
    installers by compile-sources/samp_clients_pack.py."""
    if "list" not in _SAMP_EMBEDDED:
        clients = []
        index, packed = _bundled_file("samp-clients.json"), _bundled_file("samp-clients.xz")
        if index and packed:
            try:
                with open(index, "r", encoding="utf-8") as f:
                    clients = [c for c in json.load(f).get("clients", [])
                               if isinstance(c, dict) and c.get("version") and c.get("md5") and int(c.get("size", 0)) > 0]
            except (OSError, ValueError, TypeError):
                clients = []
        _SAMP_EMBEDDED["list"] = clients
    return _SAMP_EMBEDDED["list"]


def extract_embedded_samp(version):
    """Takes the samp.dll of a version that comes with the editor out of samp-clients.xz into the editor's versions folder
    (data/samp-versions/<version>), with its MD5 checked; a copy already there with the right MD5 is used again. Returns its
    path, or "" when it could not be done."""
    import hashlib
    import lzma
    c = next((x for x in embedded_samp_clients() if x["version"] == version), None)
    packed = _bundled_file("samp-clients.xz")
    if not c or not packed:
        return ""
    dst = os.path.join(SAMP_VERSIONS_DIR, version, "samp.dll")
    with _SAMP_EXTRACT_LOCK:
        try:
            with open(dst, "rb") as f:
                if hashlib.md5(f.read()).hexdigest() == c["md5"]:
                    return dst
        except OSError:
            pass
        start, end = int(c["offset"]), int(c["offset"]) + int(c["size"])
        out, dec = bytearray(), lzma.LZMADecompressor(format=lzma.FORMAT_XZ)
        try:
            with open(packed, "rb") as f:
                while len(out) < end and not dec.eof:  # one solid stream: only what comes before the file is unpacked
                    chunk = f.read(1 << 20)
                    if not chunk:
                        break
                    out += dec.decompress(chunk)
        except (OSError, lzma.LZMAError, EOFError) as err:
            print("[SA Map Studio] Could not unpack %s: %s" % (packed, err))
            return ""
        data = bytes(out[start:end])
        if len(data) != end - start or hashlib.md5(data).hexdigest() != c["md5"]:
            print("[SA Map Studio] The samp.dll of %s in %s does not match its MD5." % (version, packed))
            return ""
        try:
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            with open(dst + ".tmp", "wb") as f:
                f.write(data)
            replace_retry(dst + ".tmp", dst)
        except OSError:
            return ""
        return dst


def server_kind(exe):
    """"omp" for open.mp, "samp-dl" for the SA-MP 0.3.DL server, "samp" for the other SA-MP servers (0.3.7 and older)."""
    if not exe:
        return ""
    if os.path.basename(exe).lower().startswith("omp"):
        return "omp"

    def read(path):
        try:
            with open(path, "rb") as f:
                return "samp-dl" if b"0.3.DL" in f.read() else "samp"
        except OSError:
            return "samp"
    return _cached_by_file(exe, read) or "samp"


SAMP_VERSIONS_DIR = os.path.join(DATA_DIR, "samp-versions")  # SA-MP client versions the editor keeps: <version>/samp.dll
_SAMP_VERSION_ORDER = ("0.3.7-R1", "0.3.7-R2", "0.3.7-R3", "0.3.7-R3-1", "0.3.7-R4", "0.3.7-R4-2", "0.3.7-R5", "0.3.DL-R1")
# Files that a GTA folder with the SA-MP installed has (the same in every version): without them the chosen samp.dll cannot run there
_SAMP_SHARED_FILES = ("samp.saa", "bass.dll", "SAMP/SAMP.ide")


def samp_versions(clients=None):
    """SA-MP client versions the test can open, each with the samp.dll it uses: the ones in the editor's versions folder (added
    by the user, or already taken out of the editor), the ones that come with the editor ("path" empty until the first use)
    and the samp.dll of each GTA folder of the test. They are only read: none is ever copied into a GTA folder."""
    found = {}
    try:
        names = sorted(os.listdir(SAMP_VERSIONS_DIR))
    except OSError:
        names = []
    for n in names:
        dll = resolve_ci(os.path.join(SAMP_VERSIONS_DIR, n), "samp.dll")
        ver = samp_dll_file_version(dll) if dll and os.path.isfile(dll) else ""
        if ver and ver != "?" and ver not in found:
            found[ver] = {"version": ver, "path": dll, "source": "editor"}
    for c in embedded_samp_clients():
        if c["version"] not in found:
            found[c["version"]] = {"version": c["version"], "path": "", "source": "embedded"}
    for c in (test_clients() if clients is None else clients):
        ver = c.get("version")
        if ver and ver != "?" and ver not in found:
            found[ver] = {"version": ver, "path": resolve_ci(c["folder"], "samp.dll"), "source": c["id"]}
    order = {v: i for i, v in enumerate(_SAMP_VERSION_ORDER)}
    return sorted(found.values(), key=lambda v: (order.get(v["version"], 99), v["version"]))


def chosen_samp_version(client, versions):
    """The SA-MP version saved for the test, or "" for the one of the client's own folder (also when the saved one is gone)."""
    want = str(load_config().get("test_samp_version") or "")
    if not want or (client and want == client.get("version")):
        return ""
    return want if any(v["version"] == want for v in versions) else ""


def samp_for_project(models, server, versions, want=""):
    """The SA-MP version of a test of the AI: the newest one that joins this server (server_kind) and shows the whole project, a 0.3.DL when it has
    models of its own and a 0.3.7 when it has none. want: the one the user asked for."""
    def dl(v):
        return v["version"].upper().startswith("0.3.DL")
    join = [v for v in versions if server == "omp" or dl(v) == (server == "samp-dl")]
    if want:
        if not any(v["version"].lower() == want.lower() for v in join):
            raise ValueError("The test server has no SA-MP %s to join it with. There is: %s." % (want, ", ".join(v["version"] for v in join) or "none"))
        return next(v["version"] for v in join if v["version"].lower() == want.lower())
    fit = [v for v in join if dl(v) == bool(models)] or join
    return fit[-1]["version"] if fit else ""


def samp_version_file(version, versions=None):
    """samp.dll of a version for the test ("" when it cannot be had): the one already on the disk, or the one that comes with
    the editor, taken out the first time."""
    v = next((x for x in (samp_versions() if versions is None else versions) if x["version"] == version), None)
    if not v:
        return ""
    if v["path"] and os.path.isfile(v["path"]):
        return v["path"]
    return extract_embedded_samp(version)


def add_samp_version(path):
    """Keeps a copy of a samp.dll the user chose among the editor's versions (data/samp-versions/<version>) and chooses it.
    The chosen file is only read. Returns an error or ""."""
    path = os.path.normpath(path)
    if not os.path.isfile(path) or not path.lower().endswith(".dll"):
        return "Escolha o arquivo samp.dll de uma versão do SA-MP."
    ver = samp_dll_file_version(path)
    if not ver or ver == "?":
        return "Não reconheci a versão desse samp.dll."
    dst = os.path.join(SAMP_VERSIONS_DIR, ver, "samp.dll")
    try:
        if os.path.normcase(os.path.abspath(path)) != os.path.normcase(os.path.abspath(dst)):
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            shutil.copyfile(path, dst + ".tmp")
            replace_retry(dst + ".tmp", dst)
    except OSError:
        return "Não consegui guardar essa versão na pasta do editor."
    update_config(test_samp_version=ver)
    return ""


def samp_player_name():
    """Nickname saved by the SA-MP client (Software\\SAMP PlayerName); used when the test opens the game itself."""
    name = ""
    if IS_WINDOWS:
        try:
            import winreg
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\SAMP") as k:
                name = str(winreg.QueryValueEx(k, "PlayerName")[0] or "")
        except (OSError, ImportError):
            name = ""
    name = re.sub(r"[^0-9A-Za-z_\[\]\.@$=()]", "", name)[:20]
    return name if len(name) >= 3 else "SAMapStudio"


def load_dll_into(pid, dll, wait_module="vorbis", timeout=15.0):
    """Loads a DLL into a 32-bit process that has just started (LoadLibraryW run by a thread of the process itself): what the
    SA-MP client and the open.mp launcher do with samp.dll. Like the launcher, it waits for the game to load its own DLLs
    (vorbis) first. Returns "" or what went wrong (English, for the log)."""
    import ctypes
    from ctypes import wintypes
    k = _win_kernel32()
    k.VirtualAllocEx.restype = ctypes.c_void_p
    k.VirtualAllocEx.argtypes = (wintypes.HANDLE, ctypes.c_void_p, ctypes.c_size_t, wintypes.DWORD, wintypes.DWORD)
    k.VirtualFreeEx.argtypes = (wintypes.HANDLE, ctypes.c_void_p, ctypes.c_size_t, wintypes.DWORD)
    k.WriteProcessMemory.argtypes = (wintypes.HANDLE, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_size_t, ctypes.c_void_p)
    k.CreateRemoteThread.restype = wintypes.HANDLE
    k.CreateRemoteThread.argtypes = (wintypes.HANDLE, ctypes.c_void_p, ctypes.c_size_t, ctypes.c_void_p, ctypes.c_void_p,
                                     wintypes.DWORD, ctypes.c_void_p)
    k.GetExitCodeThread.argtypes = (wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD))
    psapi = ctypes.WinDLL("psapi", use_last_error=True)
    psapi.EnumProcessModulesEx.argtypes = (wintypes.HANDLE, ctypes.POINTER(ctypes.c_void_p), wintypes.DWORD,
                                           ctypes.POINTER(wintypes.DWORD), wintypes.DWORD)
    psapi.GetModuleBaseNameW.argtypes = (wintypes.HANDLE, ctypes.c_void_p, wintypes.LPWSTR, wintypes.DWORD)
    # create thread, VM operation/read/write, query information, synchronize
    h = k.OpenProcess(0x0002 | 0x0008 | 0x0010 | 0x0020 | 0x0400 | 0x00100000, False, int(pid))
    if not h:
        return "cannot open the process (error %d)" % ctypes.get_last_error()
    try:
        def modules():
            arr, need = (ctypes.c_void_p * 1024)(), wintypes.DWORD()
            if not psapi.EnumProcessModulesEx(h, arr, ctypes.sizeof(arr), ctypes.byref(need), 0x01):  # LIST_MODULES_32BIT
                return {}
            out, buf = {}, ctypes.create_unicode_buffer(260)
            for m in arr[:min(1024, need.value // ctypes.sizeof(ctypes.c_void_p))]:
                if m and psapi.GetModuleBaseNameW(h, m, buf, 260):
                    out[buf.value.lower()] = m
            return out
        mods, end = {}, time.time() + timeout
        while time.time() < end:
            if _handle_identity(k, h) is None:
                return "the process closed"
            mods = modules()
            if "kernel32.dll" in mods and (not wait_module or any(wait_module in n for n in mods)):
                break
            time.sleep(0.01)
        if "kernel32.dll" not in mods:
            return "the process did not load kernel32"
        root = os.environ.get("SystemRoot") or r"C:\Windows"

        def address(module, func, hops=2):
            base = mods.get(module)
            files = [p for p in (os.path.join(root, "SysWOW64", module), os.path.join(root, "System32", module)) if os.path.isfile(p)]
            if not base or not files:
                return None
            rva = game_window.pe32_export(files[0], func)
            if isinstance(rva, str):  # forwarded, like "KERNELBASE.LoadLibraryW"
                target, _, name = rva.partition(".")
                return address(target.lower() + ".dll", name, hops - 1) if hops else None
            return base + rva
        start = address("kernel32.dll", "LoadLibraryW")
        if not start:
            return "LoadLibraryW not found"
        path = ctypes.create_unicode_buffer(os.path.abspath(dll))
        mem = k.VirtualAllocEx(h, None, ctypes.sizeof(path), 0x3000, 0x04)  # commit + reserve, read/write
        if not mem:
            return "cannot allocate memory in the process (error %d)" % ctypes.get_last_error()
        free = True
        try:
            if not k.WriteProcessMemory(h, mem, path, ctypes.sizeof(path), None):
                return "cannot write to the process (error %d)" % ctypes.get_last_error()
            th = k.CreateRemoteThread(h, None, 0, start, mem, 0, None)
            if not th:
                return "cannot start the thread (error %d)" % ctypes.get_last_error()
            try:
                if k.WaitForSingleObject(th, int(timeout * 1000)) != 0:
                    free = False  # still loading: the path must stay where it is
                    return "the DLL took too long to load"
                code = wintypes.DWORD()
                if not k.GetExitCodeThread(th, ctypes.byref(code)) or not code.value:
                    return "LoadLibraryW failed (a file the DLL needs may be missing)"
                return ""
            finally:
                k.CloseHandle(th)
        finally:
            if free:
                k.VirtualFreeEx(h, mem, 0, 0x8000)  # MEM_RELEASE
    except Exception as err:
        return str(err)
    finally:
        k.CloseHandle(h)


def _invoker_env(exe):
    """The environment that opens an exe marked "run as administrator" in its compatibility settings without asking for
    it (the SA-MP launcher marks the gta_sa.exe of its folder like that): the same compatibility layers of the exe, with
    RunAsInvoker in place of RUNASADMIN. The game keeps its files in Documents, so it runs as the user."""
    layers, seen = [], set()
    try:
        import winreg
        full = os.path.normpath(os.path.abspath(exe))
        for root in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):
            try:
                with winreg.OpenKey(root, r"Software\Microsoft\Windows NT\CurrentVersion\AppCompatFlags\Layers") as key:
                    value = str(winreg.QueryValueEx(key, full)[0])
            except OSError:
                continue
            for word in value.split():
                if not word.strip("$~#!") or word.upper() in ("RUNASADMIN", "RUNASHIGHEST", "RUNASINVOKER"):
                    continue
                if word.lower() not in seen:
                    seen.add(word.lower())
                    layers.append(word)
    except Exception:
        pass
    env = dict(os.environ)
    env["__COMPAT_LAYER"] = " ".join(layers + ["RunAsInvoker"])
    return env


def _client_env(client):
    """The environment of a SA-MP client of a game folder (samp.exe), whose launcher marks it "run as administrator": RunAsInvoker
    with the compatibility layers of the client and of the gta_sa.exe of its folder. The game the client opens inherits this
    environment, so it runs as the user too (an elevated game takes no keys from the editor and closes only as administrator)."""
    words = []
    for exe in (client, resolve_ci(os.path.dirname(client), "gta_sa.exe")):
        if exe and os.path.isfile(exe):
            for w in _invoker_env(exe)["__COMPAT_LAYER"].split():
                if w.lower() != "runasinvoker" and w.lower() not in (x.lower() for x in words):
                    words.append(w)
    env = dict(os.environ)
    env["__COMPAT_LAYER"] = " ".join(words + ["RunAsInvoker"])
    return env


def wait_game_closed(seconds=6.0):
    """GTA San Andreas runs only once: a second gta_sa.exe closes at once, so no SA-MP could be loaded into it (the error the
    test showed, and that went away when the test was started again). True when no game is open, after waiting a few seconds
    for one that is still closing (the game of the last test)."""
    end = time.time() + seconds
    while sp_game_running("gta_sa.exe"):
        if time.time() >= end:
            return False
        time.sleep(0.5)
    return True


def open_game_with_samp(folder, dll, port, way=None):
    """Opens the gta_sa.exe of a GTA folder connecting to the test server, with the samp.dll of the chosen SA-MP version loaded
    from where it is kept (the editor's versions or another GTA folder). Nothing in the GTA folder is copied, replaced or deleted:
    the folder must already have the SA-MP installed. way: how the game opens (game_way). Returns "" or the error to show."""
    game = resolve_ci(folder, "gta_sa.exe") if folder else None
    if not game or not os.path.isfile(game):
        return "Não achei o gta_sa.exe na pasta do cliente."
    if any(not resolve_ci(folder, n) for n in _SAMP_SHARED_FILES):
        return "Essa pasta do GTA não tem os arquivos do SA-MP (samp.saa, bass.dll e a pasta SAMP). Instale o SA-MP nela."
    if not dll or not os.path.isfile(dll):
        return "Não achei o samp.dll dessa versão."
    args = [game, "-c", "-n", samp_player_name(), "-h", "127.0.0.1", "-p", str(port)]
    if way:
        # (out of sight, the Modloader of that folder loads nothing: there is no mod of the test there)
        try:
            open_game(args + (["-mod", SP_TEST_MOD] if way["behind"] and not way["mods"] else []), way, "mp", dll)
        except game_window.GameError as err:
            return str(err)
        except OSError:
            return "Não consegui abrir o gta_sa.exe."
        return ""
    try:
        proc = subprocess.Popen(args, cwd=os.path.dirname(game))
    except OSError as err:
        if getattr(err, "winerror", None) != 740:
            return "Não consegui abrir o gta_sa.exe."
        # error 740: the exe is marked to run as administrator (the SA-MP launcher does that in Program Files). It opens
        # as the user, with its other compatibility settings, so the editor can load the samp.dll into it
        try:
            proc = subprocess.Popen(args, cwd=os.path.dirname(game), env=_invoker_env(game))
        except OSError as err2:
            if getattr(err2, "winerror", None) == 740:
                return "O gta_sa.exe dessa pasta pede administrador: abra o editor como administrador para usar outra versão do SA-MP."
            return "Não consegui abrir o gta_sa.exe."
    error = load_dll_into(proc.pid, dll)
    if error:
        print("[SA Map Studio] Could not load %s into the game: %s" % (dll, error))
        try:
            proc.kill()  # without SA-MP the game would open in single player
        except OSError:
            pass
        if error == "the process closed" and sp_game_running(game):
            return "O jogo já está em execução. Feche-o antes de testar."  # a game opened in the meantime: this one closed at once
        return "Não consegui carregar essa versão do SA-MP no jogo."
    return ""


def game_with(folder, version):
    """The game of a folder with a SA-MP version, to tell whether the one that is open is still the one chosen."""
    return os.path.normcase(os.path.abspath(folder)), version


def game_of_test():
    """Is the game that is open the one of the test server? It goes back to it by itself when the server starts again. (Its command line has the
    address it was opened with.)"""
    import ctypes
    k, nt, Entry = _resource_calls()[:3]
    e, snap = Entry(size=ctypes.sizeof(Entry)), k.CreateToolhelp32Snapshot(2, 0)  # TH32CS_SNAPPROCESS
    if not snap or snap == ctypes.c_void_p(-1).value:
        return False
    try:
        more = k.Process32FirstW(snap, ctypes.byref(e))
        while more:
            h = k.OpenProcess(0x1000, False, e.pid) if e.exe.lower() == "gta_sa.exe" else None  # PROCESS_QUERY_LIMITED_INFORMATION
            if h:
                buf = ctypes.create_string_buffer(8192)
                got = nt.NtQueryInformationProcess(h, 60, buf, len(buf), None) == 0  # ProcessCommandLineInformation
                k.CloseHandle(h)
                if got and re.search(r"-h\s+127\.0\.0\.1\s+-p\s+%d\b" % TEST_PORT, buf.raw[16:].decode("utf-16-le", "replace")):
                    return True
            more = k.Process32NextW(snap, ctypes.byref(e))
    finally:
        k.CloseHandle(snap)
    return False


def test_clients():
    """Clients the test can open: the SA-MP of the GTA folder, the SA-MP installed on the computer and the other GTA folders the
    user added. Each one runs from its own folder: no samp.dll is ever copied or replaced."""
    out, seen = [], set()

    def add(cid, kind, folder):
        exe = resolve_ci(folder, "samp.exe") if folder and os.path.isdir(folder) else None
        if not exe or not os.path.isfile(exe):
            return
        where = os.path.dirname(exe)
        key = os.path.normcase(os.path.abspath(where))
        if key in seen:
            return
        seen.add(key)
        out.append({"id": cid, "kind": kind, "path": exe, "folder": where, "version": samp_dll_version(where)})
    add("game", "game", State.gta_path)
    installed = samp_installed_client()
    if installed and not out:       # the installed SA-MP only when the GTA folder has none: one of the two, never both
        add("installed", "installed", os.path.dirname(installed))
    for folder in load_config().get("test_client_folders") or []:
        add("dir:" + os.path.normpath(str(folder)), "folder", str(folder))
    return out


def chosen_test_client(clients=None):
    """The client saved in the config, or the first one found when it is gone."""
    clients = test_clients() if clients is None else clients
    want = load_config().get("test_client") or "game"
    return next((c for c in clients if c["id"] == want), None) or (clients[0] if clients else None)


def add_test_client_folder(folder):
    """Adds a GTA folder with its own SA-MP to the clients of the test and chooses it. Returns an error or ""."""
    folder = os.path.normpath(folder)
    exe = resolve_ci(folder, "samp.exe") if os.path.isdir(folder) else None
    if not exe or not os.path.isfile(exe):
        return "Não achei o samp.exe nessa pasta."
    folders = [f for f in (load_config().get("test_client_folders") or []) if os.path.normcase(str(f)) != os.path.normcase(folder)]
    update_config(test_client_folders=(folders + [folder])[-8:])
    key = os.path.normcase(os.path.abspath(os.path.dirname(exe)))
    cid = next((c["id"] for c in test_clients() if os.path.normcase(os.path.abspath(c["folder"])) == key), "")
    if cid:
        update_config(test_client=cid)
    return ""


# The test gamemode of each server: samapstudio.pwn compiled for open.mp, and again with SAMSP_SAMP=1 for the SA-MP servers (0.3.7
# and 0.3.DL), which lack some TextDraw functions of open.mp (a gamemode that calls one does not even start there)
TEST_GAMEMODES = {"omp": "samapstudio", "samp": "samapstudio_samp"}


def test_gamemode(exe):
    """The name of the test gamemode for the server `exe`."""
    return TEST_GAMEMODES["omp" if server_kind(exe) == "omp" else "samp"]


def find_samapstudio_amx(name="samapstudio"):
    """Locates the .amx of a test gamemode (TEST_GAMEMODES) in the build sources or the install."""
    for cand in (
        os.path.join(COMPILE_SOURCES_DIR, name + ".amx"),
        os.path.join(TEST_DIR, "gamemodes", name + ".amx"),
        os.path.join(APP_DIR, name + ".amx"),
        os.path.join(BASE_DIR, name + ".amx"),
    ):
        if os.path.isfile(cand):
            return cand
    return ""


_AMX_LOCK = threading.Lock()  # one on-demand compile of the test gamemode at a time


def ensure_samapstudio_amx(name="samapstudio"):
    """Returns (amx path or "", error or None, compiler log) of a test gamemode (TEST_GAMEMODES). The repository does not carry
    the compiled test gamemodes: running from source, compile-sources/samapstudio.pwn is compiled when the .amx is missing or
    older than the .pwn, with the compiler, flags and include folder of build.bat. Frozen builds use the packaged .amx."""
    src = os.path.join(COMPILE_SOURCES_DIR, "samapstudio.pwn")
    if FROZEN or not os.path.isfile(src):
        return find_samapstudio_amx(name), None, ""
    amx = os.path.join(COMPILE_SOURCES_DIR, name + ".amx")
    with _AMX_LOCK:
        try:
            if os.path.isfile(amx) and os.path.getmtime(amx) >= os.path.getmtime(src):
                return amx, None, ""
        except OSError:
            pass
        pawncc = os.path.join(ROOT_DIR, "omp-server-source", "pawno", "pawncc.exe")
        if not os.path.isfile(pawncc):
            return find_samapstudio_amx(name), None, ""
        print("[SA Map Studio] Compiling the test gamemode %s.amx..." % name)
        try:
            os.remove(amx)
        except OSError:
            pass
        # Same relative paths and flags as build.bat, run from the repository folder (the .amx comes out the same)
        args = [pawncc, os.path.join("compile-sources", "samapstudio.pwn"), "-o" + os.path.join("compile-sources", name + ".amx"),
                "-i" + os.path.join("omp-server-source", "pawno", "include"), "-d1", "-Z+"]
        if name == TEST_GAMEMODES["samp"]:
            args.append("SAMSP_SAMP=1")
        try:
            r = subprocess.run(args, cwd=ROOT_DIR, capture_output=True, text=True, errors="replace", timeout=300,
                               creationflags=0x08000000 if IS_WINDOWS else 0)
            out = (r.stdout or "") + (r.stderr or "")
            failed = r.returncode != 0 or not os.path.isfile(amx)
        except Exception as err:
            out, failed = str(err), True
        if failed:
            try:
                os.remove(amx)  # never leaves a half-written gamemode behind
            except OSError:
                pass
            errors = [l for l in out.splitlines() if " error " in l or "fatal error" in l]
            return "", "O gamemode de teste (samapstudio.pwn) não compilou.", "\n".join(errors[:12]) or out[-1500:]
        return amx, None, out


def test_info():
    cfg = load_config()
    server = cfg.get("server_path") or ""
    # The server the user chose (Browse) is the one tested; without one, a server already inside the program folder ("test-server")
    candidates = [
        TEST_DIR,
        os.path.join(ROOT_DIR, "compiled", "SA Map Studio", "sa-map-studio", "test-server"),
        os.path.join(BASE_DIR, "compiled", "SA Map Studio", "sa-map-studio", "test-server"),
        os.path.join(ROOT_DIR, "omp-server-source"),
        os.path.join(BASE_DIR, "omp-server-source"),
    ]
    for c in ([] if server_exe_in(server) else candidates):
        if server_exe_in(c):
            server = c
            break
    if not server_exe_in(server):
        found = detect_servers()
        server = found[0] if found else ""
        if server:
            update_config(server_path=server)
    exe = server_exe_in(server)
    amx = find_samapstudio_amx(test_gamemode(exe)) if exe else find_samapstudio_amx()
    running = State.test_proc is not None and State.test_proc.poll() is None
    clients = test_clients()
    client = chosen_test_client(clients)
    versions = samp_versions(clients)
    return {
        "serverPath": server, "serverExe": os.path.basename(exe) if exe else "", "serverKind": server_kind(exe),
        "client": client["path"] if client else "", "clientId": client["id"] if client else "", "clients": clients,
        "sampVersions": versions, "sampVersion": chosen_samp_version(client, versions),
        "running": running, "port": TEST_PORT,
        "gamemode": bool(amx), "log": tail_log(),
        "builtin": os.path.normcase(os.path.abspath(server)) == os.path.normcase(os.path.abspath(TEST_DIR)) if server else False,
        "testDir": TEST_DIR,
    }


def tail_log(lines=30):
    for name in ("log.txt", "server_log.txt"):
        full = os.path.join(TEST_DIR, name)
        if os.path.isfile(full):
            try:
                with open(full, "rb") as f:
                    f.seek(max(0, os.path.getsize(full) - 65536))  # (the log of a long test has many MB)
                    raw = f.readlines()[-lines:]
            except OSError:
                continue
            # The server writes UTF-8, the gamemode's own prints are ANSI (cp1252): each line in its encoding
            out = []
            for b in raw:
                try:
                    out.append(b.decode("utf-8"))
                except UnicodeDecodeError:
                    out.append(b.decode("cp1252", errors="replace"))
            return "".join(out).replace("\r\n", "\n")
    return ""


_TEST_PROC_KEY = "test_server_process"  # config: the running test server and the editor that opened it


def _win_kernel32():
    """kernel32 of its own (the argument types set here do not change the shared ctypes.windll used elsewhere)."""
    import ctypes
    from ctypes import wintypes
    k = ctypes.WinDLL("kernel32", use_last_error=True)
    k.OpenProcess.restype = wintypes.HANDLE
    k.OpenProcess.argtypes = (wintypes.DWORD, wintypes.BOOL, wintypes.DWORD)
    k.CloseHandle.argtypes = (wintypes.HANDLE,)
    k.QueryFullProcessImageNameW.argtypes = (wintypes.HANDLE, wintypes.DWORD, wintypes.LPWSTR, ctypes.POINTER(wintypes.DWORD))
    k.GetProcessTimes.argtypes = (wintypes.HANDLE,) + (ctypes.POINTER(wintypes.FILETIME),) * 4
    k.GetExitCodeProcess.argtypes = (wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD))
    k.TerminateProcess.argtypes = (wintypes.HANDLE, wintypes.UINT)
    k.WaitForSingleObject.argtypes = (wintypes.HANDLE, wintypes.DWORD)
    k.WaitForSingleObject.restype = wintypes.DWORD
    return k


def _handle_identity(k, h):
    """(executable path, start time) of an open process handle, or None when it already ended. The two together tell a process
    apart from a later one that got the same PID."""
    import ctypes
    from ctypes import wintypes
    code = wintypes.DWORD()
    if not k.GetExitCodeProcess(h, ctypes.byref(code)) or code.value != 259:  # STILL_ACTIVE
        return None
    buf = ctypes.create_unicode_buffer(32768)
    size = wintypes.DWORD(len(buf))
    if not k.QueryFullProcessImageNameW(h, 0, buf, ctypes.byref(size)):
        return None
    times = [wintypes.FILETIME() for _ in range(4)]
    if not k.GetProcessTimes(h, *[ctypes.byref(x) for x in times]):
        return None
    return os.path.normcase(os.path.normpath(buf.value)), (times[0].dwHighDateTime << 32) | times[0].dwLowDateTime


_CACHE_SIZE = [0.0, -1e9]  # MB of the cache on the disk, and when it was measured


def cache_size():
    """MB of the pictures and animations made from the game (measured at most every 10 minutes: they are thousands of files)."""
    if time.monotonic() - _CACHE_SIZE[1] > 600:
        size, todo = 0, [CACHE_DIR]
        while todo:
            try:
                for e in os.scandir(todo.pop()):
                    if e.is_dir(follow_symlinks=False):
                        todo.append(e.path)
                    else:
                        size += e.stat(follow_symlinks=False).st_size
            except OSError:
                pass
        _CACHE_SIZE[:] = [size / 1048576.0, time.monotonic()]
    return _CACHE_SIZE[0]


_RESOURCE_CALLS = []


def _resource_calls():
    """The functions and structures of Windows resource_use reads with. Made once: ctypes keeps every structure made for good, and
    made again at each reading they took 7 KB of memory each time."""
    if _RESOURCE_CALLS:
        return _RESOURCE_CALLS[0]
    import ctypes
    from ctypes import wintypes

    class Entry(ctypes.Structure):  # PROCESSENTRY32W
        _fields_ = [("size", wintypes.DWORD), ("usage", wintypes.DWORD), ("pid", wintypes.DWORD), ("heap", ctypes.c_size_t),
                    ("module", wintypes.DWORD), ("threads", wintypes.DWORD), ("parent", wintypes.DWORD), ("base", wintypes.LONG),
                    ("flags", wintypes.DWORD), ("exe", wintypes.WCHAR * 260)]

    class Memory(ctypes.Structure):  # PROCESS_MEMORY_COUNTERS_EX
        _fields_ = [("cb", wintypes.DWORD), ("faults", wintypes.DWORD)] + [(n, ctypes.c_size_t) for n in (
            "peak", "working", "a", "b", "c", "d", "pagefile", "peak_pagefile", "private")]

    class Ram(ctypes.Structure):  # MEMORYSTATUSEX
        _fields_ = [("size", wintypes.DWORD), ("load", wintypes.DWORD)] + [(n, ctypes.c_uint64) for n in (
            "total", "free", "a", "b", "c", "d", "e")]

    class Text(ctypes.Structure):  # UNICODE_STRING
        _fields_ = [("length", wintypes.USHORT), ("most", wintypes.USHORT), ("text", ctypes.c_void_p)]

    k, nt = _win_kernel32(), ctypes.WinDLL("ntdll")
    k.CreateToolhelp32Snapshot.restype = wintypes.HANDLE
    k.CreateToolhelp32Snapshot.argtypes = (wintypes.DWORD, wintypes.DWORD)
    k.Process32FirstW.argtypes = k.Process32NextW.argtypes = (wintypes.HANDLE, ctypes.POINTER(Entry))
    k.K32GetProcessMemoryInfo.argtypes = (wintypes.HANDLE, ctypes.c_void_p, wintypes.DWORD)
    nt.NtQueryInformationProcess.argtypes = (wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.ULONG, ctypes.c_void_p)
    _RESOURCE_CALLS.append((k, nt, Entry, Memory, Ram, Text))
    return _RESOURCE_CALLS[0]


def game_names():
    return {"gta_sa.exe", os.path.basename(sp_game_exe() or "gta_sa.exe").lower()}


def game_open():
    """Is the game open, by the editor or not? (The one the AI opened for itself, out of sight, does not count.)
    The names of the programs that are running are all that is looked at."""
    if not IS_WINDOWS or game_test_behind():
        return False
    import ctypes
    k, _nt, Entry = _resource_calls()[:3]
    names = game_names()
    e, snap = Entry(size=ctypes.sizeof(Entry)), k.CreateToolhelp32Snapshot(2, 0)  # TH32CS_SNAPPROCESS
    if not snap or snap == ctypes.c_void_p(-1).value:
        return False
    try:
        more = k.Process32FirstW(snap, ctypes.byref(e))
        while more:
            if e.exe.lower() in names:
                return True
            more = k.Process32NextW(snap, ctypes.byref(e))
        return False
    finally:
        k.CloseHandle(snap)


def resource_use():
    """What the editor uses now (Logs > Copy resource usage, js/ui/resourceUse.js). Only numbers: no name, no folder.
    parts: private memory (MB) and processor time (seconds since it started) of this process ("server") and of the ones of its window:
    "page", "card" (graphics) and "window" (the others together). ram: MB of the computer, and how much of it is free. cores: how many
    processors the time is spread over."""
    import ctypes
    from ctypes import wintypes
    out = {"version": VERSION, "parts": {}, "ram": None, "cores": os.cpu_count() or 1, "cache": round(cache_size()), "at": time.monotonic()}
    if not IS_WINDOWS:
        return out

    k, nt, Entry, Memory, Ram, Text = _resource_calls()
    ram = Ram(size=ctypes.sizeof(Ram))
    if k.GlobalMemoryStatusEx(ctypes.byref(ram)):
        out["ram"] = [round(ram.total / 1048576.0), round(ram.free / 1048576.0)]

    children, e = {}, Entry(size=ctypes.sizeof(Entry))
    snap = k.CreateToolhelp32Snapshot(2, 0)  # TH32CS_SNAPPROCESS
    if snap and snap != ctypes.c_void_p(-1).value:
        more = k.Process32FirstW(snap, ctypes.byref(e))
        while more:
            children.setdefault(e.parent, []).append((e.pid, e.exe.lower()))
            more = k.Process32NextW(snap, ctypes.byref(e))
        k.CloseHandle(snap)
    found, todo = [(os.getpid(), "server")], [os.getpid()]
    while todo:
        for pid, exe in children.pop(todo.pop(), []):
            if exe == "msedgewebview2.exe":  # (the test server and the game started from here are not the editor)
                found.append((pid, ""))
                todo.append(pid)
    for pid, part in found:
        h = k.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
        if not h:
            continue
        try:
            m, times = Memory(cb=ctypes.sizeof(Memory)), [wintypes.FILETIME() for _ in range(4)]
            if not k.K32GetProcessMemoryInfo(h, ctypes.byref(m), m.cb) or not k.GetProcessTimes(h, *[ctypes.byref(x) for x in times]):
                continue
            if not part:
                buf, line = ctypes.create_string_buffer(65536), ""
                if nt.NtQueryInformationProcess(h, 60, buf, len(buf), None) == 0:  # ProcessCommandLineInformation
                    u = Text.from_buffer(buf)
                    line = ctypes.wstring_at(u.text, u.length // 2) if u.text else ""
                part = "page" if "--type=renderer" in line else "card" if "--type=gpu-process" in line else "window"
            use = out["parts"].setdefault(part, {"mb": 0.0, "cpu": 0.0})
            use["mb"] += m.private / 1048576.0
            use["cpu"] += sum((x.dwHighDateTime << 32) | x.dwLowDateTime for x in times[2:]) / 1e7
        finally:
            k.CloseHandle(h)
    return out


def process_identity(pid):
    """(executable path, start time) of a running process, or None."""
    if not IS_WINDOWS or not pid:
        return None
    try:
        k = _win_kernel32()
        h = k.OpenProcess(0x1000, False, int(pid))  # PROCESS_QUERY_LIMITED_INFORMATION
        if not h:
            return None
        try:
            return _handle_identity(k, h)
        finally:
            k.CloseHandle(h)
    except Exception:
        return None


def remember_test_server(proc):
    """Saves in the config which process the test server is and which editor opened it: an editor that closes without stopping
    it (a crash, the process killed) leaves it running, and the next start closes it (close_orphan_test_server)."""
    server, editor = process_identity(proc.pid), process_identity(os.getpid())
    if not server or not editor:
        forget_test_server()
        return
    update_config(**{_TEST_PROC_KEY: {"pid": proc.pid, "exe": server[0], "started": server[1],
                                      "editorPid": os.getpid(), "editorExe": editor[0], "editorStarted": editor[1]}})


def forget_test_server(only_mine=True):
    """Erases the test server saved in the config (only_mine: only the one this editor opened)."""
    with _CONFIG_LOCK:
        cfg = load_config()
        rec = cfg.get(_TEST_PROC_KEY)
        if rec is None or (only_mine and isinstance(rec, dict) and rec.get("editorPid") not in (None, os.getpid())):
            return
        cfg.pop(_TEST_PROC_KEY, None)
        save_config(cfg)


def close_orphan_test_server():
    """At the start: closes the test server that an editor left running when it closed without stopping it. Only when the editor
    that opened it is no longer running and the PID is still that same process (same executable and start time), so a
    process that later got the same PID is never touched. The record is erased afterwards."""
    rec = load_config().get(_TEST_PROC_KEY)
    if rec is None:
        return
    try:
        editor = (os.path.normcase(os.path.normpath(str(rec["editorExe"]))), int(rec["editorStarted"]))
        if process_identity(rec["editorPid"]) == editor:
            return  # the editor that opened it is still running: the server belongs to it
        server = (os.path.normcase(os.path.normpath(str(rec["exe"]))), int(rec["started"]))
        k = _win_kernel32() if IS_WINDOWS else None
        h = k.OpenProcess(0x1000 | 0x0001 | 0x00100000, False, int(rec["pid"])) if k else None  # query, terminate, synchronize
        if h:
            try:
                # Checked on the same handle that ends it: the PID cannot change hands in between
                if _handle_identity(k, h) == server and k.TerminateProcess(h, 1):
                    k.WaitForSingleObject(h, 5000)
                    print("[SA Map Studio] Closed the test server left running by an editor that did not close normally (PID %s)." % rec["pid"])
            finally:
                k.CloseHandle(h)
    except Exception:
        pass
    forget_test_server(only_mine=False)


def stop_test():
    p = State.test_proc
    State.test_proc = None
    if p is not None and p.poll() is None:
        try:
            p.terminate()
            p.wait(timeout=5)
        except Exception:
            try:
                p.kill()
            except Exception:
                pass
    forget_test_server()
    if State.test_models is not None:
        try:
            mirror_test_models(State.test_models)
        except OSError as err:
            print("Models of the test server: %s" % err)


def copy_if_newer(src, dst):
    try:
        if os.path.normcase(os.path.abspath(src)) == os.path.normcase(os.path.abspath(dst)):
            return
        if os.path.exists(dst):
            a, b = os.stat(src), os.stat(dst)
            if a.st_size == b.st_size and int(a.st_mtime) <= int(b.st_mtime):
                return
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copy2(src, dst)
    except OSError:
        pass


def udp_ports():
    """The UDP ports in use on this computer, from the list Windows keeps (None: it could not be read)."""
    try:
        import ctypes
        get = ctypes.WinDLL("iphlpapi").GetUdpTable
        size = ctypes.c_ulong(0)
        buf = None
        for _ in range(5):  # the list may grow between the two calls
            res = get(buf, ctypes.byref(size), 0)
            if res != 122:  # ERROR_INSUFFICIENT_BUFFER
                break
            size.value += 1024
            buf = ctypes.create_string_buffer(size.value)
        if res or not buf:
            return None
        count = struct.unpack_from("<I", buf.raw)[0]  # then one row for each: address and port, in network order
        return {struct.unpack_from(">H", buf.raw, 8 + 8 * i)[0] for i in range(count)}
    except (OSError, AttributeError, ImportError, struct.error):
        return None


def port_free(port):
    """True if nobody is using the UDP port on this computer. On Windows the list of ports in use tells it: opening the port to
    every network just to try it made the firewall ask about the editor itself."""
    used = udp_ports() if IS_WINDOWS else None
    if used is not None:
        return port not in used
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        sock.bind(("0.0.0.0", port))
        return True
    except OSError:
        return False
    finally:
        sock.close()


def write_sqlite(tables):
    """A SQLite file made from {name: {columns: [[name, type]], rows: [[...]]}} (the .db of Texture Studio). A cell
    {"blob": base64} is written as bytes. Returns the bytes of the file."""
    fd, tmp = tempfile.mkstemp(suffix=".db")
    os.close(fd)
    try:
        con = sqlite3.connect(tmp)
        try:
            for name, t in tables.items():
                cols = [(str(c[0]), str(c[1]) if len(c) > 1 else "") for c in t.get("columns") or []]
                if not cols or not re.fullmatch(r"\w+", name) or any(not re.fullmatch(r"\w+", c) or not re.fullmatch(r"\w*", ty) for c, ty in cols):
                    raise ValueError("bad table %r" % name)
                con.execute("CREATE TABLE `%s` (%s)" % (name, ", ".join(("%s %s" % c).strip() for c in cols)))
                rows = []
                for r in t.get("rows") or []:
                    rows.append([base64.b64decode(v["blob"]) if isinstance(v, dict) and "blob" in v else v for v in r][:len(cols)])
                if rows:
                    con.executemany("INSERT INTO `%s` VALUES (%s)" % (name, ", ".join("?" * len(cols))), rows)
            con.commit()
        finally:
            con.close()
        with open(tmp, "rb") as f:
            return f.read()
    finally:
        try:
            os.remove(tmp)
        except OSError:
            pass


_PAWNCC_MSG = re.compile(r"^(.*?)\((\d+)(?:\s*--\s*(\d+))?\)\s*:\s*(fatal error|error|warning)\s+(\d+)\s*:\s*(.*)$")


def compile_export(content, ansi=True):
    """Compiles the code of the export window with the test server's compiler, in a folder of its own that is removed
    afterwards. Returns the messages of the compiler, each with its line in the code."""
    pawncc = find_pawncc()
    if not pawncc:
        return {"ok": False, "error": "Não achei o compilador do servidor de teste (pawno\\pawncc.exe)."}
    work = tempfile.mkdtemp(prefix="samap-pawn-")
    try:
        src = os.path.join(work, "map.pwn")
        with open(src, "w", encoding="cp1252" if ansi else "utf-8", errors="replace", newline="\r\n") as f:
            f.write(content)
        inc = os.path.join(os.path.dirname(pawncc), "include")
        try:
            r = subprocess.run([pawncc, "map.pwn", "-omap.amx", "-i" + inc, "-d0", "-Z+"], cwd=work, capture_output=True,
                               text=True, errors="replace", timeout=90, creationflags=0x08000000 if IS_WINDOWS else 0)
            out = (r.stdout or "") + (r.stderr or "")
        except Exception as err:
            return {"ok": False, "error": str(err)}
        messages = []
        for line in out.splitlines():
            m = _PAWNCC_MSG.match(line.strip())
            if m:
                messages.append({"file": os.path.basename(m.group(1)), "line": int(m.group(2)), "end": int(m.group(3) or m.group(2)),
                                 "kind": "error" if "error" in m.group(4) else "warning", "code": int(m.group(5)), "text": m.group(6).strip()})
        built = os.path.isfile(os.path.join(work, "map.amx"))
        return {"ok": True, "built": built and not any(x["kind"] == "error" for x in messages), "messages": messages[:200],
                "output": out[-3000:]}
    finally:
        shutil.rmtree(work, ignore_errors=True)


# ---------------------------------------------------------------- open.mp NPCs
# The NPCs of the test are the exported NPC code itself, compiled as a side script with the server's own compiler (pawno).
NPC_NODES_URL = "https://assets.open.mp/npc_nodes/NODES%d.DAT"
NPC_SCRIPT = "samapnpc"
GAME_SCRIPT = "samapgame"  # the races, entrances and areas of the project, as the editor exports them (editor/gameScripts.js)
# Before that script on a SA-MP server: the open.mp includes (which the test server has), then the code takes its <a_samp> way
SAMP_PROLOGUE = "#define SAMP_COMPAT\n#include <open.mp>\n#undef _INC_open_mp\n"


def game_tracks():
    """The rails of the game (data/Paths/tracks*.dat of the GTA folder): each file is a line of points (x y z flag) the trains follow.
    In the order the game numbers them: tracks.dat, tracks3.dat (the tram of San Fierro), tracks2.dat, tracks4.dat."""
    gta = State.detected_gta or detect_gta(load_config().get("gta_path") or "")
    out = []
    for i, name in enumerate(("tracks.dat", "tracks3.dat", "tracks2.dat", "tracks4.dat")):
        full = os.path.join(gta, "data", "Paths", name) if gta else ""
        pts = []
        if full and os.path.isfile(full):
            with open(full, "r", encoding="latin-1", errors="replace") as f:
                lines = f.read().split("\n")
            for line in lines[1:]:
                parts = line.split()
                if len(parts) >= 3:
                    try:
                        pts.extend(round(float(c), 3) for c in parts[:3])
                    except ValueError:
                        pass
        out.append({"id": i, "file": name, "tram": i == 1, "points": pts})
    return out


def find_pawncc():
    for c in (os.path.join(TEST_DIR, "pawno", "pawncc.exe"), os.path.join(APP_DIR, "pawno", "pawncc.exe"),
              os.path.join(ROOT_DIR, "omp-server-source", "pawno", "pawncc.exe"),
              os.path.join(BASE_DIR, "omp-server-source", "pawno", "pawncc.exe")):
        if os.path.isfile(c):
            return c
    return None


def npc_node_dirs():
    """Folders that may have the street nodes (NODES0.DAT to NODES63.DAT), in the order they are used: the test server's own,
    the open.mp server that comes with the source code, the ones the editor downloaded and data/Paths of the GTA folder (the
    open.mp files are the game's own, byte for byte). Nothing of the game goes with the editor: the test server takes them
    from the GTA folder of the user."""
    gta = State.detected_gta or detect_gta(load_config().get("gta_path") or "")
    dirs = [os.path.join(TEST_DIR, "scriptfiles", "NPCs", "nodes"),
            os.path.join(ROOT_DIR, "omp-server-source", "scriptfiles", "NPCs", "nodes"),
            os.path.join(BASE_DIR, "omp-server-source", "scriptfiles", "NPCs", "nodes"),
            os.path.join(CACHE_DIR, "npc_nodes")]
    if gta:
        dirs.append(os.path.join(gta, "data", "Paths"))
    return dirs


def npc_node_path(n, dirs=None):
    """Path of NODES<n>.DAT in the first folder that has it, or None."""
    for d in (npc_node_dirs() if dirs is None else dirs):
        full = resolve_ci(d, "NODES%d.DAT" % n) if os.path.isdir(d) else None
        if full and os.path.isfile(full) and os.path.getsize(full) > 20:
            return full
    return None


def fill_test_nodes(folder):
    """Puts the 64 street nodes in scriptfiles/NPCs/nodes of a test server. Without a file there, the open.mp NPC component
    downloads it when a script opens that area (NPC_OpenNode), and the download holds the whole server while it lasts: with
    no internet each file takes about 20 s to fail, and the NPCs of the editor open the 64 areas, so the server stopped
    for minutes (the player could not join and the NPCs stood still)."""
    dst_dir = os.path.join(folder, "scriptfiles", "NPCs", "nodes")
    dirs = [d for d in npc_node_dirs() if os.path.normcase(os.path.abspath(d)) != os.path.normcase(os.path.abspath(dst_dir))]
    missing = []
    for n in range(64):
        dst = os.path.join(dst_dir, "NODES%d.DAT" % n)
        if os.path.isfile(dst) and os.path.getsize(dst) > 20:
            continue
        src = npc_node_path(n, dirs)
        if src:
            copy_if_newer(src, dst)
        if not (os.path.isfile(dst) and os.path.getsize(dst) > 20):
            missing.append(n)
    if missing:
        print("[SA Map Studio] %d street node files (NODES*.DAT) are missing in the test server, the first one NODES%d.DAT." % (len(missing), missing[0]))
    return missing


# A NPC script that uses the street nodes (NPC_OpenNode, NPC_PlayNode...): with a node file missing, the server would download it
NPC_NODE_CALL = re.compile(r"\bNPC_\w*Node\w*\s*\(")


def nodes_missing_text(missing):
    """Why the test opened without the NPCs: which street node file is missing and where the editor looks for it."""
    gta = State.detected_gta or detect_gta(load_config().get("gta_path") or "")
    where = os.path.join(gta, "data", "Paths") if gta else os.path.join(TEST_DIR, "scriptfiles", "NPCs", "nodes")
    # one literal each: the interface translates the whole sentence (i18n_check reads it from here)
    one = "Falta o arquivo de ruas {0} na pasta {1}. O teste abriu sem os NPCs do open.mp, para o servidor não ficar parado tentando baixá-lo. Esse arquivo vem com o GTA San Andreas: copie-o de outra instalação do jogo e teste de novo."
    many = "Faltam {0} arquivos de ruas (o primeiro é {1}) na pasta {2}. O teste abriu sem os NPCs do open.mp, para o servidor não ficar parado tentando baixá-los. Esses arquivos vêm com o GTA San Andreas: copie-os de outra instalação do jogo e teste de novo."
    first = "NODES%d.DAT" % missing[0]
    return one.format(first, where) if len(missing) == 1 else many.format(len(missing), first, where)


def npc_node_file(n):
    """The street nodes of an area of the map (NODES<n>.DAT, 0 to 63): the open.mp files the NPC component uses."""
    name = "NODES%d.DAT" % n
    cache_dir = os.path.join(CACHE_DIR, "npc_nodes")
    full = npc_node_path(n)
    if full:
        with open(full, "rb") as f:
            return f.read()
    try:
        import urllib.request
        req = urllib.request.Request(NPC_NODES_URL % n, headers={"User-Agent": "SAMapStudio/" + VERSION})
        with urllib.request.urlopen(req, timeout=12) as resp:
            data = resp.read()
        if len(data) > 20:
            os.makedirs(cache_dir, exist_ok=True)
            with open(os.path.join(cache_dir, name), "wb") as f:
                f.write(data)
            return data
    except Exception as err:
        print(f"[SA Map Studio] NPC nodes {name}: {err}")
    return None


def compile_npc_script(script, name=NPC_SCRIPT):
    """Compiles a side script (the NPCs, or the races and entrances) in the test-server folder. Returns (amx path or None, compiler output)."""
    pawncc = find_pawncc()
    if not pawncc:
        return None, "Não achei o compilador do servidor de teste (pawno\\pawncc.exe)."
    fs = os.path.join(TEST_DIR, "filterscripts")
    os.makedirs(fs, exist_ok=True)
    src = os.path.join(fs, name + ".pwn")
    amx = os.path.join(fs, name + ".amx")
    with open(src, "w", encoding="cp1252", errors="replace", newline="\r\n") as f:
        f.write(script)
    try:
        os.remove(amx)
    except OSError:
        pass
    inc = os.path.join(os.path.dirname(pawncc), "include")
    flags = 0x08000000 if IS_WINDOWS else 0
    try:
        r = subprocess.run([pawncc, src, "-o" + amx, "-i" + inc, "-d0", "-Z+", "-;+", "-(+"], cwd=fs, capture_output=True,
                           text=True, errors="replace", timeout=60, creationflags=flags)
        out = (r.stdout or "") + (r.stderr or "")
    except Exception as err:
        return None, str(err)
    errors = [l for l in out.splitlines() if " error " in l or "fatal error" in l]
    if not os.path.isfile(amx) or errors:
        return None, "\n".join(errors[:12]) or out[-1500:]
    return amx, out


def test_recordings():
    """Recordings made in the test server (/gravar): scriptfiles/*.rec of the test-server folder."""
    out = []
    d = os.path.join(TEST_DIR, "scriptfiles")
    if os.path.isdir(d):
        for n in sorted(os.listdir(d)):
            full = os.path.join(d, n)
            if n.lower().endswith(".rec") and os.path.isfile(full) and os.path.getsize(full) <= 8 * 1024 * 1024:
                with open(full, "rb") as f:
                    out.append({"name": n[:-4], "size": os.path.getsize(full), "time": int(os.path.getmtime(full)),
                                "data": base64.b64encode(f.read()).decode("ascii")})
    return out


_TEST_LOCK = threading.Lock()  # one start or stop of the test server at a time (two quick clicks left one server running loose)


# ---------------------------------------------------------------------------
# The game in a window, and the test out of sight, for the AI alone (game_window.py)
# ---------------------------------------------------------------------------
GAME_FILES = os.path.join(DATA_DIR, "game-files")  # the settings of the game as they were before a test out of sight (game_window.keep_files)
GAME_OPENINGS = 6                                  # how many times the game may open in one test
GAME_MINUTES = (5, 60)
GAME_STUCK = 30                                    # s without a new picture: the game does not answer (three times that while it opens)
GAME_SPAWN = 5                                     # s from the player coming into the server to them standing on the map
GAME_LOW_RAM = 1200                                # MB: with less memory free than this, the user is told before
GAME_SLEPT = 20                                    # s between two looks at the clock: the computer was asleep


class GameTest:
    """The test of the AI in the game, out of sight: the user allows it once, with a time and a number of openings. It ends when the time does, when the AI
    or the user ends it, or when the game does something it should not."""
    lock = threading.RLock()
    id = ""          # the test the user allowed ('': none)
    until = 0.0      # time.monotonic() at its end
    left = 0         # how many times the game may still open
    kind = ""        # 'sp' or 'mp'
    server = None    # Multiplayer: the test server it started
    game = None      # game_window.Game
    hands = None     # game_hands.Hands: what plays in it
    why = ""         # why the last one ended: 'ai', 'user', 'time', 'front', 'taken', 'play', 'quiet', 'project'
    last = None      # the last game that closed without being asked (game_test_fell)
    early = 0        # how many of them closed as soon as they opened
    phase = ""       # of the game that is open: 'opening', 'playing'
    samp = ""        # Multiplayer: the SA-MP version of the game that is open
    joined = 0.0     # Multiplayer: when the server said that the player came in (0: not yet)
    play = "ask"     # the user opens the GTA during the test: 'ask' them, or 'end' the test
    full = "wait"    # another game takes the whole screen: the test waits, or goes on ('go')
    texts = {}       # what is said in a box of Windows, in the language of the editor (the page gives it)
    asking = False
    wanted = 0.0     # when the user last opened the GTA during the test
    away = False     # it waits for the other game to leave the screen
    slept = 0        # how many times the computer slept during the test
    clock = None     # who counts the time of this test (game_test_clock)
    watch = None     # who looks after the game that is open (game_test_watch)
    lent = None      # what goes on of the test whose game the user took over, for them to give it back: { id, game, hands, kind, samp, server, left }


def game_way(body):
    """How the page asks the game to open: None as always, in a window (window: true), or out of sight (behind: the test the user allowed; mods: with the
    mods they have in the Modloader)."""
    test = str(body.get("behind") or "")
    if not IS_WINDOWS or not (test or body.get("window")):
        return None
    if test:
        with GameTest.lock:
            if test != GameTest.id:
                raise ValueError("Este teste da IA já terminou.")
    return {"behind": test, "mods": bool(body.get("mods"))}


def open_game(args, way, kind, samp=""):
    """Opens the game in a window. Out of sight, it counts in the test the user allowed, and the files of the user it writes are kept first."""
    env = _invoker_env(args[0])
    if not way["behind"]:
        return game_window.Game(args, env, samp=samp)
    with GameTest.lock:
        if way["behind"] != GameTest.id or time.monotonic() >= GameTest.until:
            raise game_window.GameError("Este teste da IA já terminou.")
        if GameTest.left < 1:
            raise game_window.GameError("O jogo já abriu 6 vezes neste teste, que é o limite.")
        dl = kind == "mp" and samp_dll_file_version(samp).upper().startswith("0.3.DL")  # (the only one that gets models from the server)
        game_window.keep_files(GAME_FILES, game_window.user_files(os.path.dirname(args[0])), game_window.models_cache(TEST_PORT) if dl else "")
        try:
            game = game_window.Game(args, env, behind=True, samp=samp)
        except BaseException:
            game_window.give_back(GAME_FILES)
            raise
        GameTest.game, GameTest.kind, GameTest.phase, GameTest.last = game, kind, "opening", None
        GameTest.hands = game_hands.Hands(game, kind == "mp")
        GameTest.left -= 1
        game_test_look(game)
        return game


def game_test_look(game):
    GameTest.watch = threading.Thread(target=game_test_watch, args=(game, GameTest.id), daemon=True)
    GameTest.watch.start()


def game_test_behind():
    """Is a game of the AI open, out of sight?"""
    game = GameTest.game
    return game is not None and game.behind and game.alive()


def game_test_watch(game, test):
    """Looks after one game out of sight until it closes, and then puts back what it changed."""
    seen, moved, came, state, fault, turn, stuck = -1, time.monotonic(), 0, {}, None, 0, False
    fronts, full, last = [], 0, time.monotonic()
    born = last
    threading.Thread(target=game_test_others, args=(game, test), daemon=True).start()
    while game.alive() and game.behind:
        time.sleep(0.25)
        if not game.behind:
            break
        try:
            now, drawn = time.monotonic(), game.drawn()
            if drawn != seen or now - last > GAME_SLEPT:
                seen, moved = drawn, now
            last = now
            if game.in_front():
                fronts = [t for t in fronts if now - t < 10] + [now]
                if len(fronts) > 3 and now - GameTest.wanted > 10:
                    print("[SA Map Studio] The game of the test out of sight came to the front again and again, and was closed.")
                    game_test_over("front", test)
                    continue
                game.push_back()  # (nothing, when the user took it over just now)
            elif now - moved > (GAME_STUCK if came else GAME_STUCK * 3):
                stuck = True
                game.kill()
            game.hear()
            turn += 1
            if turn % 4 == 0:
                game_window.files_watched(GAME_FILES)
            if came and turn % 4 == 0:
                state = game.see() or state
                full = full + 1 if GameTest.full == "wait" and game_window.full_screen() else 0
                if GameTest.away != (full > 2):
                    GameTest.away = full > 2
                    game.slow(GameTest.away)
            fault = game.fault() or fault
            if not came and game.playing():
                came = now
                GameTest.phase = "playing"
            if came and now - came > 3:  # (what is around the player loads faster without the pause)
                came = float("inf")
                game.rest()
        except (game_window.GameError, OSError, struct.error):  # (it closed in the middle of this)
            continue
    GameTest.away = False
    if game.behind:
        if stuck or not game.asked:
            game_test_fell(game, "stuck" if stuck else "", fault, state, time.monotonic() - born < 10)
        game_test_closed(game)


def game_test_others(game, test):
    """Sees the user opening the GTA during the test. It opens once in a computer: the second one closes in a moment, and at most brings the window of the first
    one to the front, so the new programs are looked at many times a second (some 0.1 ms each time)."""
    names, known = game_names(), game_window.programs()
    while game.alive() and game.behind:
        time.sleep(0.05)
        now = game_window.programs()
        if any(p != game.proc.pid and game_window.program_of(p) in names for p in now - known):
            game_test_wanted(test)
        known = now


def game_test_wanted(test):
    """The user opened the GTA, and it did not open because the one of the AI is there: what they want, as they chose in the panel of the AI."""
    with GameTest.lock:
        GameTest.wanted = time.monotonic()
        if GameTest.asking or test != GameTest.id:
            return
        GameTest.asking = True
        play, texts = GameTest.play, dict(GameTest.texts)

    def ask():
        try:
            if play == "end":
                game_test_over("play", test)
                game_window.ask_box(texts.get("title", ""), texts.get("ended", ""), answers=False)
                return
            yes = game_window.ask_box(texts.get("title", ""), texts.get("ask", ""))
            if yes and test == GameTest.id:
                game_test_take()
            elif yes is False:
                game_test_over("play", test)
        finally:
            GameTest.asking = False
    threading.Thread(target=ask, daemon=True).start()


GAME_LOG_BAD = re.compile(r"error|exception|crash|fail|invalid|unable|could ?n.t|could not|cannot|not found|missing|unknown|corrupt|assert", re.I)


def game_test_logs(game):
    """What the logs of the game folder (CLEO, Modloader and others) say of problems since this game opened: [[file, lines]]."""
    out, told = [], set()
    for path, text in game.written():
        for folder, name in ((game.folder, "GTA"), (os.path.expanduser("~"), "~")):  # (no name of the user goes to the AI)
            text = text.replace(folder, name)
        bad = []
        for line in text.splitlines():
            what = re.sub(r"\[[^\]]*\d:\d[^\]]*\]|\d+:\d\d(:\d\d)?([.,]\d+)?", "", line).strip()                # (the same line at another time, or in another log of the same mod)
            if GAME_LOG_BAD.search(line) and what not in told:
                told.add(what)
                bad.append(line.strip()[:300])
        if bad:
            out.append([os.path.basename(path), bad[-12:]])
    return out


def game_test_fell(game, how, fault, state, early=False):
    """A game that nobody asked to close did: what is known of why, before its logs go back to what they were."""
    code = game.proc.returncode or 0
    # (it did not even begin: the map, which in the Multiplayer comes only later, has nothing to do with it. It does not count, unless that goes on. In the
    # Singleplayer a crash may be of a mod that could not begin, as the Modloader without its log: only the second one is of the map)
    if not how and not state and early and (GameTest.kind == "mp" or game_window.game_there() or not fault and not code or not GameTest.early):
        how = "early"
        if GameTest.early < 2:
            GameTest.early, GameTest.left = GameTest.early + 1, GameTest.left + 1
    GameTest.last = {"how": how or ("crash" if fault or code & 0xC0000000 == 0xC0000000 else "closed"), "code": "0x%08X" % (fault[0] if fault else code & 0xFFFFFFFF),
                     "at": "0x%08X" % fault[1] if fault else "", "on": "0x%08X" % fault[2] if fault else "", "said": game.words, "logs": game_test_logs(game), "seen": state}


def game_test_closed(game):
    """A game out of sight closed: what it wrote in the files of the user is undone."""
    for _ in range(20):
        if not sp_game_running("gta_sa.exe"):
            break
        time.sleep(0.25)
    with GameTest.lock:
        if GameTest.game is game:
            GameTest.game, GameTest.phase = None, ""
            game_window.files_watched(GAME_FILES)
            if not game_window.give_back(GAME_FILES):
                print("[SA Map Studio] Some settings of the game could not go back yet: the editor tries again when it opens.")


def game_test_clock(test, mine):
    """Ends the test when its time is over. The time does not count while the computer sleeps, nor while the test waits for another game."""
    last = time.monotonic()
    while True:
        with GameTest.lock:
            if GameTest.id != test or GameTest.clock is not mine:
                return
            now = time.monotonic()
            slept, last, gap = now - last > GAME_SLEPT, now, now - last
            if slept or GameTest.away:
                GameTest.until += gap
            GameTest.slept += slept
            rest = GameTest.until - now
        if rest <= 0:
            game_test_over("time", test)
            return
        time.sleep(min(rest, 1.0))


def game_test_ways(way):
    GameTest.play, GameTest.full = "end" if way.get("play") == "end" else "ask", "go" if way.get("full") == "go" else "wait"


def game_test_allow(minutes, way):
    """The user said yes: the test begins, and its time counts. way: what they chose in the panel of the AI, and the texts of the boxes."""
    for _ in range(40):  # (the game of the last test is still closing)
        if GameTest.id or not game_test_behind():
            break
        time.sleep(0.25)
    with GameTest.lock:
        if GameTest.id or game_test_behind():
            raise ValueError("Já há um teste da IA no jogo.")
        if game_open():
            raise ValueError("O jogo já está em execução. Feche-o antes de testar.")
        game_test_begin(secrets.token_hex(8), GAME_OPENINGS, minutes, way)


def game_test_begin(test, left, minutes, way):
    minutes = max(GAME_MINUTES[0], min(GAME_MINUTES[1], int(minutes)))
    GameTest.id, GameTest.until, GameTest.left, GameTest.why, GameTest.last, GameTest.lent = test, time.monotonic() + minutes * 60, left, "", None, None
    game_test_ways(way)
    GameTest.texts = {k: str(v)[:600] for k, v in way["texts"].items()} if isinstance(way.get("texts"), dict) else {}
    GameTest.slept, GameTest.away, GameTest.early, GameTest.clock = 0, False, 0, object()
    threading.Thread(target=game_test_clock, args=(test, GameTest.clock), daemon=True).start()


def game_test_lent():
    """The game of the AI that the user took over, while it is open."""
    if GameTest.lent and not GameTest.lent["game"].alive():
        GameTest.lent = None
    return GameTest.lent


def game_test_back(minutes, way):
    """The user gives back the game they took over: the same test goes on in it, from where it is, with a new time and the openings it still had."""
    if GameTest.watch and not GameTest.id:
        GameTest.watch.join(3)  # (they took it over just now)
    with GameTest.lock:
        lent = game_test_lent()
        if GameTest.id or not lent:
            raise ValueError("O jogo do teste já fechou.")
        game = lent["game"]
        game_window.keep_files(GAME_FILES, game_window.user_files(game.folder))
        try:
            if not game.put_away():
                raise ValueError("O jogo do teste já fechou.")
        except BaseException:
            game_window.leave_files(GAME_FILES)
            raise
        game_test_begin(lent["id"], lent["left"], minutes, way)
        GameTest.game, GameTest.hands, GameTest.kind, GameTest.samp, GameTest.phase = game, lent["hands"], lent["kind"], lent["samp"], "opening"
        if lent["kind"] == "mp" and not GameTest.joined and "[join]" in tail_log(5000):  # (the user started the server again, and nobody was looking)
            GameTest.joined = time.monotonic()
        GameTest.server = lent["server"] if lent["server"] is State.test_proc else None  # (one the user started meanwhile is theirs, and goes on after the test)
        game_test_look(game)


def game_test_over(why, test="", server=True):
    """Ends the test (test: only this one), with the game and, in the Multiplayer, its server."""
    with GameTest.lock:
        if not GameTest.id or (test and test != GameTest.id):
            return
        game, its = GameTest.game, GameTest.server
        GameTest.id, GameTest.why, GameTest.kind = "", why, ""
    if game is not None:
        game.close()
        game_test_closed(game)
    if server:
        with _TEST_LOCK:  # (only its own server: the user, or the next test of the AI, may have started another one meanwhile)
            if its is not None and its is State.test_proc:
                stop_test()
            if GameTest.server is its:
                GameTest.server = None


def game_test_take():
    """The user takes the game over: from here on it is as one they opened, and the test of the AI is over."""
    with GameTest.lock:
        game = GameTest.game
        if game is None or not GameTest.id:  # (the test is over, and it is closing)
            return False
        GameTest.hands.rest()
        if not game.take_over():
            return False
        State.test_game = game_with(game.folder, GameTest.samp) if GameTest.kind == "mp" else State.test_game
        GameTest.lent = {"id": GameTest.id, "game": game, "hands": GameTest.hands, "kind": GameTest.kind, "samp": GameTest.samp, "server": GameTest.server, "left": GameTest.left}
        GameTest.id, GameTest.why, GameTest.kind, GameTest.game, GameTest.phase, GameTest.server = "", "taken", "", None, "", None
        game_window.leave_files(GAME_FILES)  # (what the user changes in it from now on is to stay)
        return True


def game_test_phase():
    """'opening', 'joining' (Multiplayer: in the game, but not yet in the server, or back in it after it started again) or 'playing'."""
    if GameTest.kind != "mp" or GameTest.phase != "playing":
        return GameTest.phase
    if not GameTest.joined and "[join]" in tail_log(60):
        GameTest.joined = time.monotonic()
    return "playing" if GameTest.joined and time.monotonic() - GameTest.joined > GAME_SPAWN else "joining"


def game_test_state():
    with GameTest.lock:
        return {"ok": True, "id": GameTest.id, "open": game_test_behind(), "phase": game_test_phase(), "why": GameTest.why, "openings": GameTest.left,
                "fell": GameTest.last["how"] if GameTest.last else "", "away": GameTest.away, "slept": GameTest.slept,
                "left": max(0, int(GameTest.until - time.monotonic())) if GameTest.id else 0, "lent": (game_test_lent() or {}).get("id", "")}


def game_test_leave():
    """At the end of the editor, and at its start when the last one ended by force: nothing of a test out of sight stays."""
    game_test_over("user", server=False)
    shutil.rmtree(SP_TEST_BUILD, ignore_errors=True)  # (of a game that did not open)
    if os.path.isdir(GAME_FILES) and not sp_game_running("gta_sa.exe"):
        game_window.give_back(GAME_FILES)


def game_test_picture(body):
    """A picture of the game of the AI: what the player sees, or a place (view: { eye, at, stand, interior }), with the camera it was taken from."""
    game, view, width = GameTest.game, body.get("view"), int(body.get("width") or 800)
    if not game_test_behind() or not game.see():
        raise ValueError("The game is not on the map.")
    if view:
        eye, at, stand = (tuple(float(v) for v in view[k]) if view.get(k) else None for k in ("eye", "at", "stand"))
        if any(len(p) != 3 or not all(math.isfinite(v) for v in p) for p in (eye, at, stand) if p is not None) or not eye or not at:
            raise ValueError("JSON inválido")
        got = game.view(width, eye, at, stand, int(view.get("interior") or 0), GameTest.kind == "mp")
        if not got:
            raise ValueError("The game could not show that place." + (" The player is in a vehicle." if game.see().get("how") == "vehicle" else ""))
        image, lens, done = got
    else:
        for _ in range(12):  # (the player has just arrived, and the screen is still black)
            image, lens, done = game.picture(width), game.lens(), True
            if not image or image.count(0) < len(image) * 0.999:
                break
            time.sleep(0.25)
    if not image:
        raise ValueError("The game gave no picture." + ("" if game.alive() else " It is closed: test_map \"status\" tells how it ended."))
    return {"ok": True, "image": base64.b64encode(image).decode(), "lens": lens, "done": done, "seen": game.see()}


def game_test_play(body):
    """One step of the player of the game of the AI (js/ai/playGame.js): { step: { do, ... }, seconds }."""
    if not game_test_behind():
        return {"ok": True, "how": "gone"}
    try:
        return {"ok": True, **GameTest.hands.play(dict(body["step"]), float(body["seconds"]))}
    except (KeyError, TypeError, AttributeError) as err:
        raise ValueError("JSON inválido") from err


def game_test_things(body):
    """What of the map is in the game near some places (js/ai/gameChecks.js): { list: [{ at, r, of, models, most }] }."""
    if not game_test_behind() or not GameTest.game.see():
        return {"ok": True, "found": None}
    asked = [{"at": tuple(float(v) for v in a["at"][:3]), "r": min(float(a["r"]), 60), "of": [k for k in a["of"] if k in game_hands.POOLS],
              "models": set(a.get("models") or ()), "most": max(1, min(int(a.get("most") or 12), 400))} for a in body["list"][:400]]
    if any(not all(math.isfinite(v) for v in a["at"] + (a["r"],)) for a in asked):
        raise ValueError("JSON inválido")
    return {"ok": True, "found": GameTest.hands.things(asked)}


def game_test_sight(body):
    """What is in the way of some lines, in the game: { list: [[from, to, ref]] } (game_hands.py)."""
    if not game_test_behind() or not GameTest.game.see():
        return {"ok": True, "found": None}
    asked = [(tuple(float(v) for v in a[0]), tuple(float(v) for v in a[1]), int(a[2] or 0)) for a in body["list"][:game_window.RAYS]]
    if any(len(p) != 3 or not all(math.isfinite(v) for v in p) for a in asked for p in a[:2]):
        raise ValueError("JSON inválido")
    return {"ok": True, "found": GameTest.hands.sight(asked)}


def game_test_request(action, body):
    """The calls of the page (ui/gameTest.js)."""
    if action == "check":  # before the user is asked
        ram = resource_use()["ram"]
        folder = State.gta_path if body.get("mode") == "sp" else (chosen_test_client() or {}).get("folder")
        exe = resolve_ci(folder, "gta_sa.exe") if folder else None
        return {**game_test_state(), "game": game_open(), "exe": bool(exe and game_window.exe_entry(exe)), "low": ram[1] if ram and ram[1] < GAME_LOW_RAM else 0}
    if action == "allow":
        game_test_allow(body.get("minutes") or 15, body)
    elif action == "take":
        if not game_test_take():
            raise ValueError("O jogo do teste já fechou.")
    elif action == "back":
        try:
            game_test_back(body.get("minutes") or 15, body)
        except game_window.GameError as err:
            raise ValueError(str(err)) from err
    elif action == "end":
        game_test_over(body.get("by") if body.get("by") in ("ai", "quiet", "project", "play") else "user", str(body.get("test") or ""))
    elif action == "ways":  # the user chose another way in the panel, or goes on with the AI whatever has the screen
        game_test_ways(body)
    elif action == "see":  # how the game goes, or how the last one ended
        game = GameTest.game if game_test_behind() else None
        return {**game_test_state(), "seen": game.see() if game else {}, "dialog": GameTest.hands.dialog() if game else None, "said": game.words if game else [], "logs": game_test_logs(game) if game else [], "last": GameTest.last}
    elif action == "picture":
        return game_test_picture(body)
    elif action == "play":
        return game_test_play(body)
    elif action == "things":
        return game_test_things(body)
    elif action == "sight":
        return game_test_sight(body)
    elif action == "let":  # what it is doing ends now
        if GameTest.hands:
            GameTest.hands.stop()
    elif action == "shut":  # only the game: it opens again after this
        game = GameTest.game
        if game_test_behind():
            game.close()
            game_test_closed(game)
    return game_test_state()


def start_test(body):
    with _TEST_LOCK:
        try:
            return _start_test(body)
        except ValueError as err:
            return {"ok": False, "error": str(err)}


def _start_test(body):
    way = game_way(body)
    if not way or not way["behind"]:
        game_test_over("user", server=False)  # (the user opens a test of their own: the one of the AI gives way)
    info = test_info()
    exe = server_exe_in(info["serverPath"])
    if not exe:
        return {"ok": False, "error": "Escolha a pasta de um servidor (onde fica o executável do servidor)."}
    # The game of the AI opens with the SA-MP this map needs, and the choice of the user, for their own tests, stays as it is
    fitting = samp_for_project(body.get("models"), server_kind(exe), info["sampVersions"], str(body.get("samp") or "")) if way and way["behind"] else ""
    if fitting and game_test_behind() and GameTest.samp != fitting and GameTest.left < 1:
        raise ValueError("O jogo já abriu 6 vezes neste teste, que é o limite.")
    gamemode = test_gamemode(exe)
    amx, amx_error, amx_log = ensure_samapstudio_amx(gamemode)
    if amx_error:
        return {"ok": False, "error": amx_error, "log": amx_log}
    if not amx or not os.path.isfile(amx):
        return {"ok": False, "error": "O gamemode de teste não foi encontrado na instalação do editor."}
    stop_test()
    if not port_free(TEST_PORT):
        time.sleep(1.0)  # the previous test server may still be finishing closing
    if not port_free(TEST_PORT):
        return {"ok": False, "error": "A porta %d está em uso, provavelmente por outro servidor aberto "
                                      "no seu computador. Feche esse servidor e tente de novo." % TEST_PORT}
    src = os.path.dirname(exe)
    is_omp = os.path.basename(exe).lower().startswith("omp")
    os.makedirs(TEST_DIR, exist_ok=True)
    same = os.path.normcase(os.path.abspath(src)) == os.path.normcase(os.path.abspath(TEST_DIR))
    if not same:
        # Copies the server to the test-server folder (the user's server and gamemode are not touched)
        copy_if_newer(exe, os.path.join(TEST_DIR, os.path.basename(exe)))
        for n in os.listdir(src):
            full = os.path.join(src, n)
            if os.path.isfile(full) and n.lower().endswith(".dll"):
                copy_if_newer(full, os.path.join(TEST_DIR, n))
        comps = os.path.join(src, "components")
        if is_omp and os.path.isdir(comps):
            for n in os.listdir(comps):
                full = os.path.join(comps, n)
                if os.path.isfile(full) and not (TEST_BIND and n.lower().startswith("sampvoice")):
                    copy_if_newer(full, os.path.join(TEST_DIR, "components", n))
        plugs = os.path.join(src, "plugins")
        if os.path.isdir(plugs):
            for n in os.listdir(plugs):
                full = os.path.join(plugs, n)
                # The streamer stays the editor's own: the test gamemode is built for its version, and an older one
                # of the user's server left the map out of the test ("Run time error 19")
                if os.path.isfile(full) and n.lower() != "streamer.dll":
                    copy_if_newer(full, os.path.join(TEST_DIR, "plugins", n))
    if TEST_BIND:
        # (tests of the editor only) the voice chat opens a port of its own on every address, which the bind does not reach
        for n in ("sampvoice.dll", "sampvoice.pdb"):
            if os.path.isfile(os.path.join(TEST_DIR, "components", n)):
                os.remove(os.path.join(TEST_DIR, "components", n))
    for d in ("gamemodes", "filterscripts", "scriptfiles/samapstudio", "plugins"):
        os.makedirs(os.path.join(TEST_DIR, d), exist_ok=True)
    # Only the editor's own test-server folder is written: the server the user chose is just where the executable comes from
    target_dirs = {TEST_DIR}

    use_streamer = bool(body.get("streamer", False))
    streamer_src = None
    for cand in (
        os.path.join(BASE_DIR, "omp-server-source", "plugins", "streamer.dll"),
        os.path.join(TEST_DIR, "plugins", "streamer.dll"),
        os.path.join(APP_DIR, "plugins", "streamer.dll"),
        os.path.join(src, "plugins", "streamer.dll"),
        os.path.join(ROOT_DIR, "omp-server-source", "plugins", "streamer.dll"),
        os.path.join(ROOT_DIR, "compiled", "SA Map Studio", "sa-map-studio", "test-server", "plugins", "streamer.dll"),
        os.path.join(BASE_DIR, "compiled", "SA Map Studio", "sa-map-studio", "test-server", "plugins", "streamer.dll"),
    ):
        if os.path.isfile(cand):
            streamer_src = cand
            break

    rcon = base64.b32encode(os.urandom(10)).decode().lower()
    map_data = body.get("map", "")
    # open.mp NPCs: the exported code compiled as a side script; each NPC takes a player slot of its own (max_bots)
    npc_script = body.get("npcScript") or ""
    npc_count = max(0, min(900, int(body.get("npcCount") or 0)))
    npc_amx = None
    # The street nodes go to the test server before it opens, so the server never downloads them: a download holds the whole
    # server while it lasts (minutes without internet). With a file still missing, a script that uses them stays out of the test
    missing_nodes = fill_test_nodes(TEST_DIR) if is_omp else []
    npc_warning = ""
    if npc_script and npc_count and is_omp and missing_nodes and NPC_NODE_CALL.search(npc_script):
        print("[SA Map Studio] The NPC script opens street nodes and some are missing: the test opens without the NPCs.")
        npc_script, npc_warning = "", nodes_missing_text(missing_nodes)
    if npc_script and npc_count and is_omp:
        npc_amx, npc_log = compile_npc_script(npc_script)
        if not npc_amx:
            return {"ok": False, "error": "O código dos NPCs não compilou.", "log": npc_log}
    # Races, entrances and areas: the exported code as a side script too. For a SA-MP server it takes its <a_samp> way (SAMP_PROLOGUE):
    # the open.mp includes still give the functions their SA-MP names, and that way calls none that only open.mp has
    game_script = body.get("gameScript") or ""
    game_amx = None
    if game_script:
        game_amx, game_log = compile_npc_script(game_script if is_omp else SAMP_PROLOGUE + game_script, GAME_SCRIPT)
        if not game_amx:
            return {"ok": False, "error": "O código das corridas, das entradas e das áreas não compilou.", "log": game_log}
    recordings = body.get("recordings") or {}
    for td in target_dirs:
        try:
            os.makedirs(os.path.join(td, "gamemodes"), exist_ok=True)
            os.makedirs(os.path.join(td, "plugins"), exist_ok=True)
            os.makedirs(os.path.join(td, "scriptfiles", "samapstudio"), exist_ok=True)
            with open(os.path.join(td, "scriptfiles", "samapstudio", "map.txt"), "w", encoding="cp1252", errors="replace", newline="\r\n") as f:
                f.write(map_data)
            try:
                os.remove(os.path.join(td, "scriptfiles", "samapstudio", "mapa.txt"))  # the name used up to 4.3.0
            except OSError:
                pass
            dst_amx = os.path.join(td, "gamemodes", gamemode + ".amx")
            if amx and os.path.isfile(amx) and os.path.normcase(os.path.abspath(amx)) != os.path.normcase(os.path.abspath(dst_amx)):
                copy_if_newer(amx, dst_amx)
            if streamer_src:
                dst_streamer = os.path.join(td, "plugins", "streamer.dll")
                if os.path.normcase(os.path.abspath(streamer_src)) != os.path.normcase(os.path.abspath(dst_streamer)):
                    copy_if_newer(streamer_src, dst_streamer)
            load_streamer = bool(streamer_src or use_streamer)
            fs_amx = os.path.join(td, "filterscripts", NPC_SCRIPT + ".amx")
            if npc_amx:
                os.makedirs(os.path.dirname(fs_amx), exist_ok=True)
                if os.path.normcase(os.path.abspath(npc_amx)) != os.path.normcase(os.path.abspath(fs_amx)):
                    shutil.copy2(npc_amx, fs_amx)
                rec_dir = os.path.join(td, "npcmodes", "recordings")
                os.makedirs(rec_dir, exist_ok=True)
                for rname, rdata in recordings.items():
                    clean = re.sub(r"[^0-9A-Za-z_\-.]", "", str(rname))[:31]
                    if clean:
                        with open(os.path.join(rec_dir, clean + ".rec"), "wb") as f:
                            f.write(base64.b64decode(rdata))
            elif os.path.isfile(fs_amx):
                os.remove(fs_amx)
            game_dst = os.path.join(td, "filterscripts", GAME_SCRIPT + ".amx")
            if game_amx:
                os.makedirs(os.path.dirname(game_dst), exist_ok=True)
                if os.path.normcase(os.path.abspath(game_amx)) != os.path.normcase(os.path.abspath(game_dst)):
                    shutil.copy2(game_amx, game_dst)
            elif os.path.isfile(game_dst):
                os.remove(game_dst)
            # open.mp reads config.json; server.cfg is only written for a classic SA-MP server
            if not is_omp:
                plugins_line = "plugins streamer.dll\n" if load_streamer else "plugins\n"
                with open(os.path.join(td, "server.cfg"), "w", encoding="utf-8", newline="\r\n") as f:
                    f.write("echo Executing Server Config...\nlanmode 1\nrcon_password %s\nmaxplayers 10\nport %d\n"
                            "hostname SA Map Studio - Testing server\ngamemode0 %s 1\nfilterscripts%s\nannounce 0\n"
                            "%s"
                            "query 1\nchatlogging 0\nweburl localhost\nonfoot_rate 40\nincar_rate 40\nweapon_rate 40\n"
                            "stream_distance 300.0\nstream_rate 1000\nmaxnpc 0\nlogtimeformat [%%H:%%M:%%S]\nlanguage English\n"
                            % (rcon, TEST_PORT, gamemode, " " + GAME_SCRIPT if game_amx else "", plugins_line))
                    if body.get("models"):
                        f.write("useartwork 1\nartpath models\n")
                    if TEST_BIND:
                        f.write("bind %s\n" % TEST_BIND)
            cfg = {
                "name": "SA Map Studio - Testing server", "max_players": 10 + (npc_count if npc_amx else 0),
                "max_bots": npc_count if npc_amx else 0, "announce": False, "enable_query": True,
                "network": {"port": TEST_PORT, **({"bind": TEST_BIND} if TEST_BIND else {})},
                "pawn": {"main_scripts": [gamemode], "side_scripts": ["filterscripts/" + n for n, a in ((NPC_SCRIPT, npc_amx), (GAME_SCRIPT, game_amx)) if a],
                         "legacy_plugins": ["streamer"] if load_streamer else []},
                "rcon": {"enable": False, "password": rcon},
                "game": {"use_entry_exit_markers": False, "use_player_ped_anims": bool(body.get("pedAnims", True)), "use_all_animations": True},
            }
            if mirror_test_models(body.get("models") or []):
                cfg["artwork"] = {"enable": True, "models_path": "models"}
            with open(os.path.join(td, "config.json"), "w", encoding="utf-8") as f:
                json.dump(cfg, f, indent=2)
        except Exception as err:
            print(f"[SA Map Studio] Error preparing the test server in {td}: {err}")
    for name in ("log.txt", "server_log.txt"):
        try:
            os.remove(os.path.join(TEST_DIR, name))
        except OSError:
            pass
    flags = 0x08000000 if IS_WINDOWS else 0  # CREATE_NO_WINDOW
    try:
        State.test_proc = subprocess.Popen([os.path.join(TEST_DIR, os.path.basename(exe))], cwd=TEST_DIR,
                                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=flags)
    except OSError as err:
        return {"ok": False, "error": "Não consegui iniciar o servidor: %s" % err}
    remember_test_server(State.test_proc)
    GameTest.joined, GameTest.server = 0.0, State.test_proc if way and way["behind"] else None
    # Waits for the server to come up (the log says so) before opening the game
    started = False
    for _ in range(40):
        time.sleep(0.25)
        if State.test_proc.poll() is not None:
            forget_test_server()
            return {"ok": False, "error": "O servidor fechou logo depois de abrir. Veja o registro abaixo.", "log": tail_log()}
        log = tail_log(80)
        if "samapstudio" in log.lower() or "started server" in log.lower() or "objetos" in log.lower():
            started = True
            break
    chosen = chosen_test_client()
    warn = {"npcWarning": npc_warning} if npc_warning else {}  # the test opened without the NPCs (street nodes missing)
    launched = False
    if fitting and game_test_behind() and GameTest.samp != fitting:  # (the map got its first model of its own, or lost the last one)
        game = GameTest.game
        game.close()
        game_test_closed(game)
    versions = samp_versions()
    version = chosen_samp_version(chosen, versions) if chosen else ""
    if fitting and chosen:
        version = fitting if fitting != chosen.get("version") else ""
    asked = game_with(chosen["folder"], version or samp_dll_version(chosen["folder"])) if chosen else None
    if body.get("launch", True) and chosen and IS_WINDOWS and ((game_test_behind() and way) or not wait_game_closed()):
        # The game that is open connects again by itself (the server restarted); a second one would close at once
        again = game_of_test() and (game_test_behind() or State.test_game in (None, asked))
        return {"ok": True, "started": started, **warn, "launched": False, "again": again, "version": GameTest.samp if fitting else "", "address": "127.0.0.1:%d" % TEST_PORT, "log": tail_log(),
                **({} if again else {"launchError": "O jogo já está em execução. Feche-o antes de testar."})}
    if body.get("launch", True) and chosen:
        State.test_game = asked
    if body.get("launch", True) and chosen and (version or way) and IS_WINDOWS:
        # Another SA-MP version than the folder's own: the game of the folder opens with the samp.dll of that version loaded
        # from where it is kept, as the open.mp launcher does (the folder's samp.dll stays as it is). In a window, the game always opens like this
        dll = samp_version_file(version, versions) if version else resolve_ci(chosen["folder"], "samp.dll")
        error = open_game_with_samp(chosen["folder"], dll, TEST_PORT, way)
        version = version or samp_dll_version(chosen["folder"])
        if way and way["behind"]:
            GameTest.samp = version
        res = {"ok": True, "started": started, **warn, "launched": not error, "version": version, "address": "127.0.0.1:%d" % TEST_PORT,
               "log": tail_log()}
        if error:
            res["launchError"] = error
        return res
    client = chosen["path"] if chosen else None
    if body.get("launch", True) and client:
        point_samp_to_game(client)
        # The SA-MP client writes to the GTA folder: in a protected folder (Program Files) it
        # needs administrator. If the editor is not administrator, Windows opens the client
        # with its own prompt (UAC), as happened when the whole editor opened as administrator.
        needs_admin = False
        if IS_WINDOWS:
            try:
                import ctypes
                needs_admin = not ctypes.windll.shell32.IsUserAnAdmin() and _in_protected_folder(client)
            except Exception:
                needs_admin = False
        if needs_admin:
            try:
                import ctypes
                r = ctypes.windll.shell32.ShellExecuteW(None, "runas", client, "127.0.0.1:%d" % TEST_PORT,
                                                        os.path.dirname(client), 1)
                launched = int(r) > 32
            except Exception:
                launched = False
            return {"ok": True, "started": started, **warn, "launched": launched, "address": "127.0.0.1:%d" % TEST_PORT, "log": tail_log()}
        try:
            subprocess.Popen([client, "127.0.0.1:%d" % TEST_PORT], cwd=os.path.dirname(client),
                             env=_client_env(client) if IS_WINDOWS else None)
            launched = True
        except OSError as err:
            # samp.exe that still requires administrator (error 740): Windows opens it with its own prompt (UAC)
            launched = False
            if IS_WINDOWS and getattr(err, "winerror", None) == 740:
                try:
                    import ctypes
                    r = ctypes.windll.shell32.ShellExecuteW(None, "open", client, "127.0.0.1:%d" % TEST_PORT,
                                                            os.path.dirname(client), 1)
                    launched = int(r) > 32
                except Exception:
                    launched = False
    return {"ok": True, "started": started, **warn, "launched": launched, "address": "127.0.0.1:%d" % TEST_PORT, "log": tail_log()}


# ---------------------------------------------------------------------------
# Video and Animation Cache Management
# ---------------------------------------------------------------------------
# The animations the editor itself downloads in the background right after the first start (the ones most people look at first); the rest
# are downloaded when their preview is opened. lib/name pairs, nothing of the game is stored here.
_ANIM_STARTER = (
    "AIRPORT/thrw_barl_thrw,Attractors/Stepsit_in,Attractors/Stepsit_loop,Attractors/Stepsit_out,"
    "BAR/BARman_idle,BAR/Barcustom_get,BAR/Barcustom_loop,BAR/Barcustom_order,BAR/Barserve_bottle,"
    "BAR/Barserve_give,BAR/Barserve_glass,BAR/Barserve_in,BAR/Barserve_loop,BAR/Barserve_order,"
    "BAR/dnk_stndF_loop,BAR/dnk_stndM_loop,BASEBALL/BAT_PART,BASEBALL/Bat_1,BASEBALL/Bat_2,BASEBALL/Bat_3,"
    "BASEBALL/Bat_4,BASEBALL/Bat_Hit_1,BASEBALL/Bat_Hit_2,BASEBALL/Bat_Hit_3,BASEBALL/Bat_IDLE,"
    "BASEBALL/Bat_M,BASEBALL/Bat_block,BD_FIRE/BD_Fire1,BD_FIRE/BD_Fire2,BD_FIRE/BD_Fire3,"
    "BD_FIRE/BD_GF_Wave,BD_FIRE/BD_Panic_01,BD_FIRE/BD_Panic_02,BD_FIRE/BD_Panic_03,BD_FIRE/BD_Panic_04,"
    "BD_FIRE/BD_Panic_Loop,BD_FIRE/Grlfrd_Kiss_03,BD_FIRE/M_smklean_loop,BD_FIRE/Playa_Kiss_03,"
    "BD_FIRE/wash_up,BEACH/Lay_Bac_Loop,BEACH/ParkSit_M_loop,BEACH/ParkSit_W_loop,BEACH/SitnWait_loop_W,"
    "BEACH/bather,BENCHPRESS/gym_bp_celebrate,BENCHPRESS/gym_bp_down,BENCHPRESS/gym_bp_getoff,"
    "BENCHPRESS/gym_bp_geton,BENCHPRESS/gym_bp_up_A,BENCHPRESS/gym_bp_up_B,BENCHPRESS/gym_bp_up_smooth,"
    "BF_injection/BF_getin_LHS,BF_injection/BF_getin_RHS,BF_injection/BF_getout_LHS,"
    "BF_injection/BF_getout_RHS,BIKED/BIKEd_Back,BIKED/BIKEd_Fwd,BIKED/BIKEd_Left,BIKED/BIKEd_Ride,"
    "BIKED/BIKEd_Right,BIKED/BIKEd_Still,BIKED/BIKEd_drivebyFT,BIKED/BIKEd_drivebyLHS,"
    "BIKED/BIKEd_drivebyRHS,BIKED/BIKEd_getoffBACK,BIKED/BIKEd_getoffLHS,BIKED/BIKEd_getoffRHS,"
    "BIKED/BIKEd_hit,BIKED/BIKEd_jumponL,BIKED/BIKEd_jumponR,BIKED/BIKEd_kick,BIKED/BIKEd_passenger,"
    "BIKED/BIKEd_pushes,BIKED/BIKEd_shuffle,BIKEH/BIKEh_Back,BIKEH/BIKEh_Fwd,BIKEH/BIKEh_Left,"
    "BIKEH/BIKEh_Ride,BIKEH/BIKEh_Right,BIKEH/BIKEh_Still,BIKEH/BIKEh_drivebyFT,BIKEH/BIKEh_drivebyLHS,"
    "BIKEH/BIKEh_drivebyRHS,BIKEH/BIKEh_getoffBACK,BIKEH/BIKEh_getoffLHS,BIKEH/BIKEh_getoffRHS,"
    "BIKEH/BIKEh_hit,BIKEH/BIKEh_jumponL,BIKEH/BIKEh_jumponR,BIKEH/BIKEh_kick,BIKEH/BIKEh_passenger,"
    "BIKEH/BIKEh_pushes,BIKELEAP/bk_blnce_in,BIKELEAP/bk_blnce_out,BIKELEAP/bk_jmp,BIKELEAP/bk_rdy_in,"
    "BIKELEAP/bk_rdy_out,BIKELEAP/struggle_cesar,BIKELEAP/struggle_driver,BLOWJOBZ/BJ_Stand_Loop_P,"
    "COP_AMBIENT/Copbrowse_loop,COP_AMBIENT/Coplook_loop,DANCING/dance_loop,DEALER/DEALER_IDLE,"
    "GANGS/prtial_gngtlkA,MEDIC/CPR,ON_LOOKERS/wave_loop,PED/IDLE_armed,PED/IDLE_chat,PED/WALK_drunk,"
    "PED/cower,ROB_BANK/SHP_HandsUp_Scr,SMOKING/M_smklean_loop"
).split(",")


class AnimCacheManager:
    pool_lock = threading.Lock()
    file_locks = {}
    queue = []
    workers = 0
    offline_strikes = 0
    is_downloading = False
    stop_requested = False
    downloaded = 0
    total = 1872
    current = ""
    error = ""

    @classmethod
    def get_anim_list(cls):
        candidates = [
            os.path.join(COMPILE_SOURCES_DIR, "anim-list.json"),
            os.path.join(APP_DIR, "anim-list.json"),
            os.path.join(BASE_DIR, "anim-list.json"),
            os.path.join(APP_DIR, "anim_list.json"),
            os.path.join(BASE_DIR, "anim_list.json"),
            os.path.join(BASE_DIR, "scratch", "parsed_anims.json"),
        ]
        for c in candidates:
            if os.path.isfile(c):
                try:
                    with open(c, "r", encoding="utf-8") as f:
                        return json.load(f)
                except Exception:
                    pass
        return []

    @classmethod
    def count_cached(cls):
        names = set()
        for base in (ANIM_CACHE_DIR, os.path.join(COMPILE_CACHE_DIR, "animations")):
            for root, _, files in os.walk(base):
                for file in files:
                    if file.lower().endswith(".webm"):
                        names.add((os.path.basename(root).lower(), file.lower()))
        return len(names)

    @classmethod
    def fetch_video_bytes(cls, lib, name):
        import urllib.request
        candidates = [
            (lib, name),
            (lib.lower(), name),
            (lib.upper(), name),
            (lib, name.lower()),
            (lib.lower(), name.lower()),
            (lib.capitalize(), name)
        ]
        seen = set()
        for l, n in candidates:
            pair = (l, n)
            if pair in seen:
                continue
            seen.add(pair)
            url = f"https://assets.open.mp/assets/anims/{quote(l)}/{quote(n)}.webm"
            try:
                req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"})
                with urllib.request.urlopen(req, timeout=8) as resp:
                    if resp.status == 200:
                        return resp.read()
            except Exception:
                continue
        return None

    @classmethod
    def get_or_download(cls, lib, name):
        safe_l = re.sub(r'[^a-zA-Z0-9_\-]', '', lib)
        safe_n = re.sub(r'[^a-zA-Z0-9_\-]', '', name)
        if not safe_l or not safe_n:
            return None
        packaged = os.path.join(COMPILE_CACHE_DIR, "animations", safe_l, f"{safe_n}.webm")
        if os.path.isfile(packaged) and os.path.getsize(packaged) > 1000:
            return packaged
        folder = os.path.join(ANIM_CACHE_DIR, safe_l)
        os.makedirs(folder, exist_ok=True)
        file_path = os.path.join(folder, f"{safe_n}.webm")
        if os.path.isfile(file_path) and os.path.getsize(file_path) > 1000:
            return file_path
        # One download per file: a preview asked while the same animation is being fetched in the background just waits for it
        with cls.pool_lock:
            lock = cls.file_locks.setdefault(file_path, threading.Lock())
        with lock:
            if os.path.isfile(file_path) and os.path.getsize(file_path) > 1000:
                return file_path
            data = cls.fetch_video_bytes(lib, name)
            if data:
                try:
                    with open(file_path + ".tmp", "wb") as f:
                        f.write(data)
                    os.replace(file_path + ".tmp", file_path)
                    cls.offline_strikes = 0
                    return file_path
                except Exception:
                    pass
            else:
                cls.offline_strikes += 1
        return None

    @classmethod
    def prefetch(cls, pairs):
        """Downloads these animations in the background (3 at a time), stopping for a while when the network is down."""
        with cls.pool_lock:
            for lib, name in pairs:
                if (lib, name) not in cls.queue:
                    cls.queue.append((lib, name))
            start = max(0, 3 - cls.workers)
            cls.workers += start

        def work():
            try:
                while cls.offline_strikes < 4:
                    with cls.pool_lock:
                        if not cls.queue:
                            return
                        lib, name = cls.queue.pop(0)
                    try:
                        cls.get_or_download(lib, name)
                    except Exception:
                        pass
            finally:
                with cls.pool_lock:
                    cls.workers -= 1
                    if cls.offline_strikes >= 4:
                        cls.queue.clear()

        for _ in range(start):
            threading.Thread(target=work, daemon=True).start()

    @classmethod
    def start_batch_download(cls):
        if cls.is_downloading:
            return False
        cls.is_downloading = True
        cls.stop_requested = False
        cls.error = ""

        def worker():
            try:
                anims = cls.get_anim_list()
                cls.total = len(anims)
                for i, item in enumerate(anims):
                    if cls.stop_requested:
                        break
                    lib = item.get("lib", "")
                    name = item.get("name", "")
                    cls.current = f"{lib}/{name}"
                    cls.get_or_download(lib, name)
                    cls.downloaded = i + 1
                    time.sleep(0.03)
            except Exception as e:
                cls.error = str(e)
            finally:
                cls.is_downloading = False
                cls.current = ""

        t = threading.Thread(target=worker, daemon=True)
        t.start()
        return True

    @classmethod
    def cancel_batch_download(cls):
        cls.stop_requested = True


def decode_dxt1(data, width, height):
    out = bytearray(width * height * 3)
    bw, bh = width // 4, height // 4
    p = 0
    for by in range(bh):
        for bx in range(bw):
            if p + 8 > len(data): break
            c0, c1, lookup = struct.unpack_from('<HHI', data, p)
            p += 8
            r0 = ((c0 >> 11) & 0x1F) * 255 // 31
            g0 = ((c0 >> 5) & 0x3F) * 255 // 63
            b0 = (c0 & 0x1F) * 255 // 31
            r1 = ((c1 >> 11) & 0x1F) * 255 // 31
            g1 = ((c1 >> 5) & 0x3F) * 255 // 63
            b1 = (c1 & 0x1F) * 255 // 31
            if c0 > c1:
                colors = [
                    (r0, g0, b0),
                    (r1, g1, b1),
                    ((2*r0 + r1)//3, (2*g0 + g1)//3, (2*b0 + b1)//3),
                    ((r0 + 2*r1)//3, (g0 + 2*g1)//3, (b0 + 2*b1)//3)
                ]
            else:
                colors = [
                    (r0, g0, b0),
                    (r1, g1, b1),
                    ((r0 + r1)//2, (g0 + g1)//2, (b0 + b1)//2),
                    (0, 0, 0)
                ]
            for py in range(4):
                y = by * 4 + py
                for px in range(4):
                    x = bx * 4 + px
                    code = (lookup >> (2 * (py * 4 + px))) & 3
                    c = colors[code]
                    idx = (y * width + x) * 3
                    out[idx] = c[0]
                    out[idx+1] = c[1]
                    out[idx+2] = c[2]
    return out


def write_png(filename, width, height, rgb_data):
    def chunk(chunk_type, data):
        c = chunk_type + data
        crc = struct.pack('>I', zlib.crc32(c) & 0xffffffff)
        return struct.pack('>I', len(data)) + c + crc

    ihdr = chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0))
    raw_lines = bytearray()
    row_len = width * 3
    for y in range(height):
        raw_lines.append(0)
        raw_lines.extend(rgb_data[y * row_len : (y + 1) * row_len])

    idat = chunk(b'IDAT', zlib.compress(bytes(raw_lines), 6))
    iend = chunk(b'IEND', b'')

    with open(filename, 'wb') as f:
        f.write(b'\x89PNG\r\n\x1a\n')
        f.write(ihdr)
        f.write(idat)
        f.write(iend)


_RADAR_LOCK = threading.Lock()


def ensure_radarmap(gta_path, out_png):
    """Builds radarmap.png once (two requests at the same time wait for the same file), writing it whole or not at all."""
    with _RADAR_LOCK:
        if os.path.isfile(out_png):
            return True
        tmp = out_png + ".tmp"
        if not _build_radarmap(gta_path, tmp):
            return False
        try:
            replace_retry(tmp, out_png)
            return True
        except OSError as e:
            print(f"Error in ensure_radarmap: {e}")
            return False


def _build_radarmap(gta_path, out_png):
    if not gta_path: return False
    gta3_img = os.path.join(gta_path, "models", "gta3.img")
    if not os.path.isfile(gta3_img): return False
    try:
        entries = {}
        with open(gta3_img, 'rb') as f:
            header = f.read(8)
            if header[:4] != b'VER2': return False
            num_entries = struct.unpack('<I', header[4:8])[0]
            for _ in range(num_entries):
                b = f.read(32)
                off, size, name = struct.unpack('<II24s', b)
                nm = name.split(b'\x00')[0].decode('ascii', 'ignore').lower()
                if nm.startswith('radar') and nm.endswith('.txd'):
                    entries[nm] = (off * 2048, size * 2048)

            tiles = {}
            for i in range(144):
                nm = f'radar{i:02d}.txd'
                if nm not in entries: continue
                off, sz = entries[nm]
                f.seek(off)
                data = f.read(sz)
                idx = data.find(b'DXT1')
                if idx != -1:
                    tiles[i] = data[idx+16 : idx+16+8192]

        grid_w, grid_h = 12, 12
        tile_size = 128
        total_w, total_h = grid_w * tile_size, grid_h * tile_size
        full_map = bytearray(total_w * total_h * 3)

        for i in range(144):
            if i not in tiles: continue
            tile_rgb = decode_dxt1(tiles[i], tile_size, tile_size)
            gx = i % grid_w
            gy = i // grid_w
            for ty in range(tile_size):
                dest_y = gy * tile_size + ty
                dest_x = gx * tile_size
                dest_idx = (dest_y * total_w + dest_x) * 3
                src_idx = ty * tile_size * 3
                full_map[dest_idx : dest_idx + tile_size * 3] = tile_rgb[src_idx : src_idx + tile_size * 3]

        os.makedirs(os.path.dirname(out_png), exist_ok=True)
        write_png(out_png, total_w, total_h, full_map)
        return True
    except Exception as e:
        print(f"Error in ensure_radarmap: {e}")
        return False


# ---------------------------------------------------------------------------
# Real GTA SA Audio Extraction for PlayerPlaySound (/api/sound/<id>)
# ---------------------------------------------------------------------------
_GTA_STREAM_XOR = bytes([
    0xEA, 0x3A, 0xC4, 0xA1, 0x9A, 0xA8, 0x14, 0xF3,
    0x48, 0xB0, 0xD7, 0x23, 0x9D, 0xE8, 0xFF, 0xF1,
])

_FRONTEND_STREAM_MAP = {
    1062: 153,  # SOUND_GOGO_TRACK_START
    1068: 150,  # SOUND_DUAL_TRACK_START
    1076: 141,  # SOUND_BEE_TRACK_START
    1097: 145,  # SOUND_AWARD_TRACK_START
    1142: 159,  # SOUND_OTB_TRACK_START
    1183: 149,  # SOUND_DRIVING_AWARD_TRACK_START
    1185: 142,  # SOUND_BIKE_AWARD_TRACK_START
    1187: 161,  # SOUND_PILOT_AWARD_TRACK_START
}

# Frontend events (1000-1199) have no table in the game files: their mapping lives inside gta_sa.exe. Only the ones whose
# source was matched against the game are here; any other id has no preview (it is silent, never a guessed sound).
_FRONTEND_GENRL_MAP = {
    1039: (143, 65),  # SOUND_PARACHUTE_OPEN
}

# Ids below 1000 are the music/radio/ambient tracks listed in the catalog (0 stops and 1 only switches ambience off).
_STREAM_SOUND_RANGES = ((2, 59), (66, 185), (315, 315), (470, 470), (534, 534), (669, 670), (743, 743), (767, 767), (946, 999))


def _silent_wav(seconds=0.4, rate=8000):
    pcm = b"\x00\x00" * int(seconds * rate)
    hdr = struct.pack("<4sI4s4sIHHIIHH4sI", b"RIFF", 36 + len(pcm), b"WAVE", b"fmt ", 16, 1, 1, rate, rate * 2, 2, 16, b"data", len(pcm))
    return hdr + pcm


# Played for an id that has no sound, so the preview neither fails with a 404 nor plays something unrelated.
SILENT_WAV = _silent_wav()


def _extract_sfx_bank_slot(gta_path, global_bank_id, slot_id, with_loop=False):
    bank_lkup = resolve_ci(gta_path, "audio/CONFIG/BankLkup.dat")
    pak_files = resolve_ci(gta_path, "audio/CONFIG/PakFiles.dat")
    if not bank_lkup or not pak_files:
        return None
    try:
        with open(bank_lkup, "rb") as f:
            f.seek(global_bank_id * 12)
            rec = f.read(12)
            if len(rec) < 12:
                return None
            pak_idx, offset, size = struct.unpack("<B3xII", rec)
        with open(pak_files, "rb") as f:
            f.seek(pak_idx * 52)
            pak_raw = f.read(52)
            if not pak_raw:
                return None
            pak_name = pak_raw.split(b"\x00", 1)[0].decode("latin-1").strip()
        sfx_path = resolve_ci(gta_path, f"audio/SFX/{pak_name}")
        if not sfx_path or not os.path.isfile(sfx_path):
            return None
        with open(sfx_path, "rb") as f:
            f.seek(offset)
            num_sounds = struct.unpack("<I", f.read(4))[0]
            if slot_id < 0 or slot_id >= num_sounds or num_sounds > 400:
                return None
            hdr = f.read(400 * 12)
            if len(hdr) < 4800:
                return None
            slots = [struct.unpack_from("<IiHh", hdr, s * 12) for s in range(num_sounds)]
            buf_off, loop_off, sample_rate, quieter = slots[slot_id]
            next_off = slots[slot_id + 1][0] if (slot_id + 1) < num_sounds else size
            pcm_len = max(0, min(next_off - buf_off, 8 * 1024 * 1024))
            if pcm_len <= 0:
                return None
            f.seek(offset + 4 + 4800 + buf_off)
            pcm = f.read(pcm_len)
        if not pcm:
            return None
        sr = sample_rate if 4000 <= sample_rate <= 96000 else 22050
        byte_rate = sr * 2
        wav_hdr = struct.pack(
            "<4sI4s4sIHHIIHH4sI",
            b"RIFF", 36 + len(pcm), b"WAVE",
            b"fmt ", 16, 1, 1, sr, byte_rate, 2, 16,
            b"data", len(pcm),
        )
        if with_loop:
            return wav_hdr + pcm, "audio/wav", (loop_off if 0 <= loop_off < len(pcm) // 2 else -1), quieter / 100
        return wav_hdr + pcm, "audio/wav"
    except Exception:
        return None


# The sounds of each vehicle (which bank its engine uses, its horn, its doors...) are a table inside gta_sa.exe, 36 bytes for each model from 400 on. It is
# found by its first line (the Landstalker), so it works in every edition of the exe that has it.
_VEH_SOUNDS = {"key": None, "data": None}
_VEH_SOUNDS_COUNT = 212
_EVENT_VOLUMES = {"collision": 116, "horn": 95, "bell": 96, "siren": 97, "start": 103, "doorOpen": 78, "doorClose": 84, "windscreen": 91, "step": 54, "land": 58,
                  "fall": 59, "boom": 129, "splash": 118, "nitro": 102, "light": 92}


def vehicle_sounds(gta_path):
    """{"vehicles": {model: [kind, bank when driven, bank of the others, engine pitch, horn, horn pitch, door, volume]}, "volumes": {what: dB}}: read from
    the user's own game; "vehicles" is empty when this exe has no such table"""
    exe = resolve_ci(gta_path, "gta_sa.exe") if gta_path else None
    key = (exe, os.path.getmtime(exe)) if exe and os.path.isfile(exe) else gta_path
    if _VEH_SOUNDS["key"] == key and _VEH_SOUNDS["data"]:
        return _VEH_SOUNDS["data"]
    out, volumes = {}, {}
    try:
        with open(exe, "rb") as f:
            raw = f.read()
        at = raw.find(b"\x63\x00\x62\x00")
        while at >= 0 and not out:
            lines = []
            for i in range(_VEH_SOUNDS_COUNT):
                rec = raw[at - 2 + i * 36:at + 34 + i * 36]
                if len(rec) < 36:
                    break
                kind, driven, others, _bass, _bassf, pitch, horn, hornp, door, vol = struct.unpack("<bxhhbxffb3xfb7xf", rec)
                if not (0 <= kind <= 10 and -1 <= driven < 710 and -1 <= others < 710 and 0.2 < pitch < 4 and -1 <= horn < 20 and 0.1 < hornp < 4 and -1 <= door < 6 and -60 < vol < 60):
                    break
                lines.append([kind, driven, others, round(pitch, 4), horn, round(hornp, 4), door, round(vol, 2)])
            if len(lines) == _VEH_SOUNDS_COUNT:
                out = {str(400 + i): v for i, v in enumerate(lines)}
            at = raw.find(b"\x63\x00\x62\x00", at + 1)
    except (OSError, TypeError, struct.error):
        pass
    try:
        with open(resolve_ci(gta_path, "audio/CONFIG/EventVol.dat"), "rb") as f:
            levels = f.read()
        volumes = {name: struct.unpack_from("<b", levels, n)[0] for name, n in _EVENT_VOLUMES.items()}
    except (OSError, TypeError, struct.error):
        pass
    _VEH_SOUNDS.update(key=key, data={"vehicles": out, "volumes": volumes})
    return _VEH_SOUNDS["data"]


def _extract_stream_track(gta_path, track_id):
    trak_lkup = resolve_ci(gta_path, "audio/CONFIG/TrakLkup.dat")
    strm_paks = resolve_ci(gta_path, "audio/CONFIG/StrmPaks.dat")
    if not trak_lkup or not strm_paks:
        return None
    try:
        with open(trak_lkup, "rb") as f:
            f.seek(track_id * 12)
            rec = f.read(12)
            if len(rec) < 12:
                return None
            pak_idx, offset, size = struct.unpack("<B3xII", rec)
        if size <= 8068:
            return None
        with open(strm_paks, "rb") as f:
            f.seek(pak_idx * 16)
            pak_raw = f.read(16)
            if not pak_raw:
                return None
            pak_name = pak_raw.split(b"\x00", 1)[0].decode("latin-1").strip()
        strm_path = resolve_ci(gta_path, f"audio/streams/{pak_name}")
        if not strm_path or not os.path.isfile(strm_path):
            return None
        ogg_start = offset + 8068
        ogg_len = min(size - 8068, 6 * 1024 * 1024)
        with open(strm_path, "rb") as f:
            f.seek(ogg_start)
            enc = f.read(ogg_len)
        if not enc:
            return None
        key = _GTA_STREAM_XOR
        dec = bytes(b ^ key[(ogg_start + i) & 15] for i, b in enumerate(enc))
        if not dec.startswith(b"OggS"):
            idx = dec.find(b"OggS")
            if idx < 0:
                return None
            dec = dec[idx:]
        return dec, "audio/ogg"
    except Exception:
        return None


def extract_gta_sound(gta_path, soundid):
    if soundid <= 0:
        return None

    # Checks the local/embedded WAV sound cache
    for base_dir in [
        os.path.join(COMPILE_CACHE_DIR, "sounds"),
        os.path.join(DATA_DIR, "cache", "sounds"),
        os.path.join(BASE_DIR, "data", "cache", "sounds"),
        os.path.join(ROOT_DIR, "compile-sources", "cache", "sounds"),
        os.path.join(APP_DIR, "data", "cache", "sounds"),
        os.path.join(os.path.dirname(__file__), "compile-sources", "cache", "sounds"),
        os.path.join(os.path.dirname(__file__), "cache", "sounds"),
        os.path.join(os.path.dirname(__file__), "system", "cache", "sounds"),
    ]:
        fpath = os.path.join(base_dir, f"{soundid}.wav")
        if os.path.isfile(fpath):
            try:
                with open(fpath, "rb") as f:
                    return f.read(), "audio/wav"
            except Exception:
                pass

    if not gta_path:
        return None
    if soundid >= 2000:
        bank_id = 147 + (soundid - 2000) // 200
        slot_id = (soundid - 2000) % 200
        return _extract_sfx_bank_slot(gta_path, bank_id, slot_id)
    if 1 <= soundid <= 999:
        if any(lo <= soundid <= hi for lo, hi in _STREAM_SOUND_RANGES):
            return _extract_stream_track(gta_path, soundid)
        return None
    if 1000 <= soundid <= 1199:
        if soundid in _FRONTEND_STREAM_MAP:
            return _extract_stream_track(gta_path, _FRONTEND_STREAM_MAP[soundid])
        if soundid in _FRONTEND_GENRL_MAP:
            bs = _FRONTEND_GENRL_MAP[soundid]
            return _extract_sfx_bank_slot(gta_path, bs[0], bs[1])
    return None


# ---------------------------------------------------------------------------
# Check for a newer release (only reads the latest published release of the project)
# ---------------------------------------------------------------------------
UPDATE_REPO_URL = "https://github.com/Walter-Correa/SA-Map-Studio/"
UPDATE_API = os.environ.get("SAMAP_UPDATE_API") or "https://api.github.com/repos/Walter-Correa/SA-Map-Studio/releases/latest"
_update_lock = threading.Lock()
_update_cache = {"at": 0.0, "data": None}


def check_update():
    """Latest release of the project and whether it is newer than this editor. Never raises; asks GitHub at most once
    every 6 hours (30 minutes after a failure, as when offline or while the repository is private)."""
    with _update_lock:
        cache = _update_cache
        ttl = 6 * 3600 if (cache["data"] or {}).get("ok") else 1800
        if cache["data"] is not None and time.time() - cache["at"] < ttl:
            return cache["data"]
        data = {"ok": False}
        try:
            import urllib.request
            req = urllib.request.Request(UPDATE_API, headers={"User-Agent": "SAMapStudio/" + VERSION, "Accept": "application/vnd.github+json"})
            with urllib.request.urlopen(req, timeout=6) as resp:
                rel = json.loads(resp.read().decode("utf-8"))
            latest = _version_tuple(rel.get("tag_name") or rel.get("name"))
            if latest and not rel.get("draft") and not rel.get("prerelease"):
                trusted = lambda u: isinstance(u, str) and (u.startswith(UPDATE_REPO_URL) or UPDATE_API != _DEFAULT_UPDATE_API)
                page = rel.get("html_url") or ""
                download = ""
                package = {}
                body = str(rel.get("body") or "")
                for asset in rel.get("assets") or []:
                    url = asset.get("browser_download_url") or ""
                    name = str(asset.get("name", "")).lower()
                    if not trusted(url):
                        continue
                    if name.endswith(".exe") and not download:
                        download = url
                    if name.endswith(".zip") and not package:
                        package = {"url": url, "size": int(asset.get("size") or 0), "sha256": _asset_sha256(asset, body)}
                data = {
                    "ok": True,
                    "version": ".".join(str(n) for n in latest),
                    "newer": latest > _version_tuple(VERSION),
                    "url": page if trusted(page) else UPDATE_REPO_URL + "releases/latest",
                    "download": download or package.get("url", ""),
                    "published": str(rel.get("published_at") or "")[:10],
                    "package": package,
                    "exeSha256": _body_sha256(body, "exe"),
                    "selfUpdate": bool(package.get("sha256")) and can_self_update(),
                }
        except Exception:
            pass
        cache["at"] = time.time()
        cache["data"] = data
        return data


_DEFAULT_UPDATE_API = "https://api.github.com/repos/Walter-Correa/SA-Map-Studio/releases/latest"


def _body_sha256(body, kind):
    """SHA-256 written in the release notes for the zip ("zip") or the executable inside it ("exe"), or ""."""
    for line in str(body or "").splitlines():
        low = line.lower()
        if "sha-256" in low and ("." + kind) in low:
            m = re.search(r"\b[0-9a-f]{64}\b", low)
            if m:
                return m.group(0)
    return ""


def _asset_sha256(asset, body):
    """The hash GitHub keeps for the asset (digest "sha256:..."), or the one in the release notes."""
    digest = str(asset.get("digest") or "").lower()
    if digest.startswith("sha256:") and re.fullmatch(r"[0-9a-f]{64}", digest[7:]):
        return digest[7:]
    return _body_sha256(body, "zip")


# ---------------------------------------------------------------------------
# Updating from inside the editor: the release zip is downloaded and checked against its SHA-256, the executable
# inside it is checked too and then takes the place of the launcher (SA Map Studio.exe). The editor closes and the
# new launcher, started with --after-update, waits for it and installs the new version the usual way (with its
# journal and backup). Only in the executable started by the launcher, which says where it is in SAMAP_LAUNCHER.
# ---------------------------------------------------------------------------
UPDATE_DL_NAME = ".sa-map-studio-download"
_self_update = {"phase": "idle", "done": 0, "total": 0, "error": "", "version": ""}
_self_update_lock = threading.Lock()


def launcher_path():
    path = os.environ.get("SAMAP_LAUNCHER") or ""
    return path if FROZEN and path.lower().endswith(".exe") and os.path.isfile(path) else ""


def can_self_update():
    launcher = launcher_path()
    return bool(launcher) and _dir_writable(os.path.dirname(launcher))


def _update_stage():
    return os.path.join(os.path.dirname(launcher_path()), UPDATE_DL_NAME)


def _download_update(info):
    """Downloads and checks the package (thread). The result is in _self_update."""
    import hashlib
    import urllib.request
    import zipfile
    st = _self_update
    try:
        pkg = info.get("package") or {}
        want = str(pkg.get("sha256") or "").lower()
        if not pkg.get("url") or not want:
            raise RuntimeError("nopackage")
        stage = _update_stage()
        if os.path.isdir(stage):
            shutil.rmtree(stage, ignore_errors=True)
        os.makedirs(stage, exist_ok=True)
        zpath = os.path.join(stage, "package.zip")
        h = hashlib.sha256()
        req = urllib.request.Request(pkg["url"], headers={"User-Agent": "SAMapStudio/" + VERSION})
        with urllib.request.urlopen(req, timeout=30) as resp, open(zpath + ".part", "wb") as f:
            st["total"] = int(resp.headers.get("Content-Length") or pkg.get("size") or 0)
            while True:
                chunk = resp.read(1 << 16)
                if not chunk:
                    break
                f.write(chunk)
                h.update(chunk)
                st["done"] += len(chunk)
        st["phase"] = "checking"
        if h.hexdigest() != want:
            raise RuntimeError("hash")
        os.replace(zpath + ".part", zpath)
        with zipfile.ZipFile(zpath) as z:
            exes = [i for i in z.infolist() if i.filename.lower().endswith(".exe") and not i.is_dir()]
            if len(exes) != 1 or exes[0].file_size > 1024 * 1024 * 1024:
                raise RuntimeError("package")
            eh = hashlib.sha256()
            new_exe = os.path.join(stage, "launcher.new")
            with z.open(exes[0]) as src, open(new_exe, "wb") as out:
                head = src.read(2)
                if head != b"MZ":
                    raise RuntimeError("notexe")
                out.write(head)
                eh.update(head)
                while True:
                    chunk = src.read(1 << 16)
                    if not chunk:
                        break
                    out.write(chunk)
                    eh.update(chunk)
        want_exe = str(info.get("exeSha256") or "").lower()
        if want_exe and eh.hexdigest() != want_exe:
            raise RuntimeError("exehash")
        os.remove(zpath)
        st["phase"] = "ready"
    except Exception as err:
        # a short code the editor turns into a message in its language (a timeout or a dropped connection is the network, not the disk)
        st["phase"] = "error"
        net = isinstance(err, (ConnectionError, TimeoutError, socket.timeout)) or hasattr(err, "reason")
        st["error"] = str(err) if isinstance(err, RuntimeError) else ("disk" if isinstance(err, OSError) and not net else "network")
        print("Update download failed: %r" % err)
        shutil.rmtree(_update_stage(), ignore_errors=True)


def start_update_download():
    with _self_update_lock:
        st = _self_update
        if st["phase"] in ("downloading", "checking", "ready"):
            return dict(st)
        info = check_update()
        if not info.get("ok") or not info.get("newer") or not info.get("selfUpdate"):
            return {"phase": "error", "error": "unavailable", "done": 0, "total": 0, "version": ""}
        st.update(phase="downloading", done=0, total=int((info.get("package") or {}).get("size") or 0), error="", version=info.get("version", ""))
        threading.Thread(target=_download_update, args=(dict(info),), daemon=True).start()
        return dict(st)


def apply_update():
    """Puts the checked executable in the place of the launcher and starts it; the editor then closes."""
    if _self_update["phase"] != "ready":
        return "notready"
    launcher = launcher_path()
    new_exe = os.path.join(_update_stage(), "launcher.new")
    if not launcher or not os.path.isfile(new_exe):
        return "notready"
    old = launcher + ".old"
    try:
        if os.path.exists(old):
            os.remove(old)
    except OSError:
        return "inuse"
    try:
        os.replace(launcher, old)                    # a running program can be renamed, not overwritten
    except OSError as err:
        print("Update swap failed: %r" % err)
        return "disk"
    try:
        os.replace(new_exe, launcher)
    except OSError as err:
        os.replace(old, launcher)
        print("Update swap failed: %r" % err)
        return "disk"
    shutil.rmtree(_update_stage(), ignore_errors=True)
    flags = 0x00000008 | 0x00000200 if IS_WINDOWS else 0  # DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP
    env = dict(os.environ, PYINSTALLER_RESET_ENVIRONMENT="1")  # a program of its own, not a part of this one
    env.pop("SAMAP_LAUNCHER", None)
    try:
        subprocess.Popen([launcher, "--after-update"], cwd=os.path.dirname(launcher), creationflags=flags, close_fds=True, env=env)
    except OSError as err:
        # the new launcher is already in place: it installs the update the next time it is opened
        print("The new version could not be started by itself: %r" % err)
    _self_update["phase"] = "applied"

    def close_soon():
        time.sleep(0.6)
        if State.window is not None:
            State.closing_started = True
            save_projects_then_close()
        else:
            State.stopping = True
            if State.httpd is not None:
                State.httpd.shutdown()
    threading.Thread(target=close_soon, daemon=True).start()
    return ""


# ---------------------------------------------------------------------------
# HTTP server
# ---------------------------------------------------------------------------
SESSION_TOKEN = secrets.token_urlsafe(32)  # new on every start; the editor page receives it as a cookie
AI = ai_link.Desk(BASE_DIR)  # the control by AI (Create > Build > AI): off until the page turns it on
AI_DRAFTS = ai_drafts.Drafts(BASE_DIR, safe_name)  # what the AI made and the user did not answer yet


class ClientGone(ConnectionAbortedError):
    """The page that made the request went away in the middle of it (closed, reloaded): nothing is done with half a body, and nobody
    waits for the answer (StudioServer.handle_error drops it without a word)."""


# What the AI may read of the computer of the user, when they allow it: models and pictures
AI_FILES = {".dff", ".txd", ".col", ".obj", ".mtl", ".gltf", ".glb", ".bin", ".fbx", ".png", ".jpg", ".jpeg", ".webp", ".bmp", ".gif", ".tga",
            ".dat", ".zon", ".ipl", ".cs", ".zip", ".img", ".rec", ".map", ".pwn", ".inc", ".txt", ".json", ".db"}


class Handler(SimpleHTTPRequestHandler):
    server_version = "SAMapStudio/" + VERSION
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        pass  # quiet: only server errors appear

    def log_request(self, code="-", size="-"):
        try:
            if int(code) >= 500:
                sys.stderr.write("[%s] %s -> %s\n" % (time.strftime("%H:%M:%S"), self.path, code))
        except (TypeError, ValueError):
            pass

    def parse_request(self):
        res = super().parse_request()
        if res and hasattr(self, "command") and self.command:
            self.command = self.command.upper()
        if res and not self.request_allowed():
            self.send_error(HTTPStatus.FORBIDDEN)
            return False
        return res

    # ---------- who may talk to the server ----------
    # Only the editor page itself: a site open in the browser must not reach this server. The Host must be this computer
    # (no DNS rebinding), an Origin, when sent, must be this same address, and the API and every change need the session
    # cookie, which only the editor page receives (SameSite=Strict: other sites never send it).
    def cookie_name(self):
        return "samapstudio_%d" % self.server.server_address[1]

    def request_allowed(self):
        port = self.server.server_address[1]
        host = (self.headers.get("Host") or "").strip().lower()
        if host not in ("127.0.0.1:%d" % port, "localhost:%d" % port, "[::1]:%d" % port):
            return False
        origin = self.headers.get("Origin")
        path = unquote(urlparse(self.path).path)
        # The AI programs come by /ai/ with a key of their own, which opens nothing else; a page of the browser never does
        if path.startswith("/ai/"):
            return (self.command == "POST" and origin is None and self.headers.get("Sec-Fetch-Site") is None
                    and AI.allowed(self.headers.get("Authorization")))
        if origin is not None and origin.strip().lower() != "http://" + host:
            return False
        if self.command in ("GET", "HEAD") and not path.startswith("/api/"):
            return True  # the editor's files (the page, scripts, game files, thumbnails)
        if self.headers.get("Sec-Fetch-Site", "same-origin").strip().lower() not in ("same-origin", "none"):
            return False
        return self.has_session()

    def has_session(self):
        want = self.cookie_name() + "="
        for part in (self.headers.get("Cookie") or "").split(";"):
            part = part.strip()
            if part.startswith(want) and hmac.compare_digest(part[len(want):].encode(), SESSION_TOKEN.encode()):
                return True
        return False

    def do_HEAD(self):
        return self.do_GET()

    def send_error(self, code, message=None, explain=None):
        if getattr(self, "client_gone", False):  # (see send_json)
            return
        self.close_connection = True
        cmd = getattr(self, "command", "UNKNOWN")
        path = getattr(self, "path", "UNKNOWN")
        try:
            sys.stderr.write(f"[{time.strftime('%H:%M:%S')}] {path} -> {code} ({message}) [{cmd}]\n")
        except Exception:
            pass
        super().send_error(code, message=message, explain=explain)

    def do_OPTIONS(self):
        # No cross-origin access (CORS) is granted: the editor page is on this same address and never needs it
        self.close_connection = True
        self.send_response(204)
        self.send_header("Allow", "GET, POST, DELETE, OPTIONS, HEAD")
        self.send_header("Content-Length", "0")
        self.send_header("Connection", "close")
        self.end_headers()

    def send_json(self, obj, status=200):
        # A page that went away gets no answer: the one that failed is not sent again as an error (it showed up in the log as
        # "-> 500" every time a page closed or reloaded in the middle of a request)
        if getattr(self, "client_gone", False):
            return
        self.send_json_text(json.dumps(obj, ensure_ascii=False).encode("utf-8"), status)

    def send_json_text(self, data, status=200):
        self.send_body(data, "application/json; charset=utf-8", status)

    def send_body(self, data, kind, status=200):
        self.close_connection = True
        try:
            self.send_response(status)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Connection", "close")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)
        except ConnectionError:
            self.client_gone = True

    def read_body(self):
        """The body of the request. Cut in the middle (the page went away), it raises ClientGone: a model, an asset or a project is
        never written from half of its bytes."""
        try:
            n = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            return b""
        if n <= 0:
            return b""
        try:
            data = self.rfile.read(n)
        except OSError:
            data = b""
        if len(data) < n:
            self.client_gone = True
            raise ClientGone("the request was cut after %d of %d bytes" % (len(data), n))
        return data

    def read_json(self):
        try:
            b = self.read_body()
            return json.loads(b.decode("utf-8") or "{}") if b else {}
        except ClientGone:
            raise
        except Exception:
            return None

    def send_file(self, path, cache="no-cache", headers=None):
        try:
            size = os.path.getsize(path)
            f = open(path, "rb")
        except OSError:
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        with f:
            ext = os.path.splitext(path)[1].lower()
            ctype = MIME.get(ext, "application/octet-stream")
            rng = self.headers.get("Range")
            start, end = 0, size - 1
            status = 200
            if rng:
                m = re.match(r"bytes=(\d*)-(\d*)", rng)
                if m:
                    if m.group(1):
                        start = int(m.group(1))
                        if m.group(2):
                            end = min(int(m.group(2)), size - 1)
                    elif m.group(2):
                        start = max(0, size - int(m.group(2)))
                    if start > end or start >= size:
                        self.send_response(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                        self.send_header("Content-Range", "bytes */%d" % size)
                        self.send_header("Content-Length", "0")
                        self.end_headers()
                        return
                    status = 206
            length = end - start + 1
            self.send_response(status)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(length))
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Cache-Control", cache)
            for k, v in (headers or {}).items():
                self.send_header(k, v)
            if status == 206:
                self.send_header("Content-Range", "bytes %d-%d/%d" % (start, end, size))
            self.end_headers()
            f.seek(start)
            remaining = length
            while remaining > 0:
                chunk = f.read(min(1 << 20, remaining))
                if not chunk:
                    break
                try:
                    self.wfile.write(chunk)
                except (BrokenPipeError, ConnectionResetError):
                    return
                remaining -= len(chunk)

    # ---------- routes ----------
    def do_GET(self):
        url = urlparse(self.path)
        path = unquote(url.path)
        if path == "/api/game/peek":  # the small live picture of the game of the AI (ui/gamePeek.js)
            image = GameTest.game.picture(int(parse_qs(url.query).get("w", ["480"])[0])) if game_test_behind() else None
            return self.send_body(image or b"", "image/bmp", 200 if image else 204)  # (204: it is still opening, or has just closed)
        if path.startswith("/api/sound/"):
            sid_str = path[len("/api/sound/"):].strip()
            try:
                sid = int(sid_str)
            except ValueError:
                return self.send_error(400, "Sound ID invalido")
            res = extract_gta_sound(State.gta_path, sid)
            silent = not res
            audio_bytes, ctype = res or (SILENT_WAV, "audio/wav")
            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(audio_bytes)))
            self.send_header("Cache-Control", "public, max-age=86400")
            if silent:
                self.send_header("X-Sound-Silent", "1")
            self.end_headers()
            try:
                self.wfile.write(audio_bytes)
            except (BrokenPipeError, ConnectionResetError):
                pass
            return
        if path.startswith("/api/game-sound/"):
            # One sound of a bank of the game (audio/SFX): /api/game-sound/<bank>/<sound>, with the sample where its loop starts in X-Loop (-1: it does not loop) and
            # how much lower than the file the game plays it in X-Quieter (dB)
            m = re.match(r"^/api/game-sound/(\d{1,4})/(\d{1,3})$", path)
            res = _extract_sfx_bank_slot(State.gta_path, int(m.group(1)), int(m.group(2)), True) if m else None
            if not res:
                return self.send_error(404)
            self.send_response(200)
            self.send_header("Content-Type", res[1])
            self.send_header("Content-Length", str(len(res[0])))
            self.send_header("Cache-Control", "public, max-age=86400")
            self.send_header("X-Loop", str(res[2]))
            self.send_header("X-Quieter", str(res[3]))
            self.end_headers()
            try:
                self.wfile.write(res[0])
            except (BrokenPipeError, ConnectionResetError):
                pass
            return
        if path == "/api/vehicle-sounds":
            return self.send_json(vehicle_sounds(State.gta_path))
        if path.startswith("/gta/"):
            return self.get_gta(path[5:])
        if path.startswith("/thumbs/"):
            return self.get_thumb(path[len("/thumbs/"):])
        if path.startswith("/cache/"):
            sub = path[len("/cache/"):].lstrip("/")
            rel_sub = sub.replace("/", os.sep)
            all_cdirs = (
                CACHE_DIR,
                COMPILE_CACHE_DIR,
                os.path.join(APP_DIR, "data", "cache"),
                os.path.join(APP_DIR, "Dados", "cache"),
                os.path.join(DATA_DIR, "cache"),
                os.path.join(BASE_DIR, "data", "cache"),
                os.path.join(ROOT_DIR, "data", "cache"),
                os.path.join(ROOT_DIR, "compile-sources", "cache"),
                os.path.join(os.path.dirname(BASE_DIR), "data", "cache"),
                os.path.join(os.path.dirname(BASE_DIR), "Dados", "cache")
            )
            for cdir in all_cdirs:
                full = safe_join(cdir, sub)
                if full and os.path.isfile(full):
                    return self.send_file(full, cache="public, max-age=86400")
            low_rel = rel_sub.lower()
            if "sprites" in low_rel:
                base_name = os.path.basename(low_rel)
                parts = low_rel.split(os.sep)
                sub_folder = parts[1] if len(parts) > 2 else ""
                cand_folders = [sub_folder]
                if sub_folder in ("loadscs", "ld_loadscs"):
                    cand_folders.extend(["loadsuk", "loadscs"])
                for cdir in all_cdirs:
                    for cf in cand_folders:
                        if not cf:
                            continue
                        alt_cand = safe_join(cdir, "sprites/%s/%s" % (cf, base_name))
                        if alt_cand and os.path.isfile(alt_cand):
                            return self.send_file(alt_cand, cache="public, max-age=86400")
            return self.send_error(404, "Arquivo de cache não encontrado")
        if path == "/api/ping":
            State.last_ping = time.time()
            return self.send_json({"ok": True})
        if path == "/api/colsphere":
            qs = parse_qs(url.query)
            return self.send_json({"ok": True, "sphere": col_sphere(qs.get("model", [""])[0])})
        if path == "/api/gdifont":
            qs = parse_qs(url.query)
            try:
                size = int(qs.get("size", ["24"])[0])
            except ValueError:
                size = 24
            res = gdi_font_metrics(qs.get("face", ["Arial"])[0], size, qs.get("bold", ["1"])[0] not in ("0", ""))
            return self.send_json(res)
        if path == "/api/update_check":
            info = dict(check_update())
            info["current"] = VERSION
            info["acknowledged"] = str(load_config().get("update_ack") or "")
            return self.send_json(info)
        if path == "/api/update_progress":
            return self.send_json(dict(_self_update))
        if path == "/api/prefabs":
            return self.send_json({"ok": True, "prefabs": list_prefabs()})
        if path == "/api/config":
            cfg = load_config()
            inside_path = is_editor_inside_gta()
            inside_gta = bool(inside_path)
            if inside_gta:
                if State.gta_path != inside_path or not cfg.get("gta_confirmed"):
                    State.gta_path = inside_path
                    State.detected_gta = inside_path
                    update_config(gta_path=inside_path, gta_confirmed=True)
                needs_setup = False
                is_valid = True
                detected_path = inside_path
                gta_path_resp = inside_path
            else:
                gta_confirmed = cfg.get("gta_confirmed", False)
                is_valid = is_gta_dir(State.gta_path)
                needs_setup = (not gta_confirmed or not is_valid)
                detected_path = State.detected_gta or detect_gta(cfg.get("gta_path") or "")
                if not detected_path:
                    detected_path = get_canonical_default_gta()
                if detected_path and not State.detected_gta:
                    State.detected_gta = detected_path
                if not State.gta_path and is_gta_dir(detected_path):
                    State.gta_path = detected_path
                gta_path_resp = State.gta_path if (gta_confirmed and is_valid) else ""

            return self.send_json({
                "gtaPath": gta_path_resp,
                "detectedPath": detected_path or get_canonical_default_gta(),
                "needsSetup": needs_setup,
                "ok": is_valid and not needs_setup,
                "insideGta": inside_gta,
                "version": VERSION,
                "seenVersion": str(cfg.get("seen_version") or State.seen_before),
                "language": cfg.get("language") or "",
                "build": build_info(),
                "problem": gta_problem(State.gta_path) if (State.gta_path and not needs_setup) else "",
                "folders": {"projects": PROJECTS_DIR, "exports": EXPORTS_DIR, "data": DATA_DIR}
            })
        if path == "/api/projects":
            return self.list_projects()
        if path.startswith("/api/projects/"):
            return self.get_project(path[len("/api/projects/"):])
        if path.startswith("/api/versions/"):
            return self.get_versions(path[len("/api/versions/"):])
        if path == "/api/thumbs/index":
            return self.thumbs_index()
        if path == "/api/assets/status":
            return self.send_json(asset_status())
        if path == "/api/radarmap":
            png_path = ""
            for cdir in (
                CACHE_DIR,
                COMPILE_CACHE_DIR,
                os.path.join(DATA_DIR, "cache"),
                os.path.join(BASE_DIR, "data", "cache"),
                os.path.join(ROOT_DIR, "data", "cache"),
                os.path.join(APP_DIR, "data", "cache"),
                os.path.join(ROOT_DIR, "compile-sources", "cache"),
            ):
                cand = os.path.join(cdir, "radarmap.png")
                if os.path.isfile(cand):
                    png_path = cand
                    break
            if not png_path:
                target_path = os.path.join(CACHE_DIR, "radarmap.png")
                if ensure_radarmap(State.gta_path, target_path):
                    png_path = target_path
            if png_path and os.path.isfile(png_path):
                return self.send_file(png_path, cache="public, max-age=86400")
            return self.send_json({"error": "Mapa do radar não disponível"}, 404)
        if path.startswith("/api/cache/"):
            name = safe_name(path[len("/api/cache/"):])
            alt_name = "textures" if name == "texturas" else ("texturas" if name == "textures" else name)
            for cdir in (CACHE_DIR, COMPILE_CACHE_DIR, os.path.join(APP_DIR, "data", "cache"), os.path.join(APP_DIR, "Dados", "cache")):
                for n in (name, alt_name):
                    full = os.path.join(cdir, n + ".json")
                    if os.path.isfile(full):
                        return self.send_file(full)
            return self.send_json({"missing": True})
        if path == "/api/test/info":
            return self.send_json(test_info())
        if path == "/api/npc/recordings":
            return self.send_json({"ok": True, "recordings": test_recordings()})
        if path == "/api/game/tracks":
            return self.send_json({"ok": True, "tracks": game_tracks()})
        if path == "/api/game/has":
            # Which of these files the game folder has (asking /gta/ for one that is not there leaves an error in the console of the page)
            asked = parse_qs(urlparse(self.path).query).get("path", [])[:16]
            has = [p for p in asked if State.gta_path and os.path.isfile(resolve_ci(State.gta_path, p) or "")]
            return self.send_json({"ok": True, "has": has})
        if path.startswith("/api/npc/nodes/"):
            try:
                n = int(path.rsplit("/", 1)[1])
            except ValueError:
                n = -1
            data = npc_node_file(n) if 0 <= n < 64 else None
            if not data:
                return self.send_json({"ok": False}, 404)
            self.close_connection = True
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "public, max-age=86400")
            self.send_header("Connection", "close")
            self.end_headers()
            try:
                self.wfile.write(data)
            except (BrokenPipeError, ConnectionResetError):
                pass
            return
        if path == "/api/resources":
            return self.send_json(resource_use())
        if path == "/api/logs":
            lines = []
            if os.path.isfile(LOG_FILE_PATH):
                try:
                    lines = read_log_tail(300)
                except Exception as e:
                    lines = [f"[ERRO AO LER LOG] {e}"]
            return self.send_json({
                "ok": True,
                "lines": lines,
                "file": LOG_FILE_PATH,
                "dir": LOGS_DIR,
                "serverTime": time.strftime("%Y-%m-%d %H:%M:%S")
            })
        if path == "/api/anim_video":
            qs = parse_qs(url.query)
            lib = qs.get("lib", [""])[0]
            name = qs.get("name", [""])[0]
            if not lib or not name:
                return self.send_json({"error": "Parâmetros lib e name obrigatórios"}, 400)
            file_path = AnimCacheManager.get_or_download(lib, name)
            if file_path and os.path.isfile(file_path):
                return self.send_file(file_path, cache="public, max-age=86400")
            return self.send_json({"error": "Vídeo não encontrado"}, 404)
        if path == "/api/anim_cache/status":
            cached_count = AnimCacheManager.count_cached()
            anims = AnimCacheManager.get_anim_list()
            total = len(anims) if anims else 1872
            return self.send_json({
                "ok": True,
                "cached": cached_count,
                "total": total,
                "isDownloading": AnimCacheManager.is_downloading,
                "progress": AnimCacheManager.downloaded,
                "current": AnimCacheManager.current,
                "error": AnimCacheManager.error
            })
        return self.get_static(path)

    # ---------- control by AI (compile-sources/ai_link.py) ----------
    def ai_program(self, path):
        """What an AI program asks (its key was checked in request_allowed)."""
        try:
            size = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            size = 0
        if not 0 < size <= ai_link.MAX_BODY:
            return self.send_json({"ok": False}, 413)
        body = ai_link.whole_text(self.read_json())
        if not isinstance(body, dict):
            return self.send_json({"ok": False}, 400)
        session, client = str(body.get("session") or "")[:40], ai_link.clean_client(body.get("client"))
        if path == "/ai/call":
            args = body.get("args")
            return self.send_json(AI.call(session, client, str(body.get("id"))[:80], str(body.get("tool")), args if isinstance(args, dict) else {},
                                          body.get("wait") if isinstance(body.get("wait"), int) else 0))
        if path == "/ai/cancel":
            AI.cancel(session, str(body.get("id"))[:80])
            return self.send_json({"ok": True})
        if path == "/ai/hold":
            return AI.hold(session, client, self.connection, body.get("again") is True)
        return self.send_json({"ok": False}, 404)

    def ai_page(self, path):
        """The page of the editor: turns the control by AI on and off, takes what there is to do and gives the answers."""
        if path == "/api/ai/draft_file":      # a file of an own model of the draft that is kept: the bytes as they are, or (with nothing sent) the file
            q = {k: v[0] for k, v in parse_qs(urlparse(self.path).query).items()}
            what, data = (q.get("mode"), q.get("name") or "", q.get("file") or ""), self.read_body()
            if data:
                return self.send_json({"ok": AI_DRAFTS.put(*what, data)})
            return self.send_file(AI_DRAFTS.path(*what) or os.devnull + "/none", cache="no-store")
        body = self.read_json()
        body = body if isinstance(body, dict) else {}
        command = [sys.executable, "--ai"] if FROZEN else [sys.executable, os.path.join(ROOT_DIR, "serve.py"), "--ai"]
        if path == "/api/ai/programs":        # the AI programs of this computer, connected with one click
            do, which = body.get("do"), str(body.get("id") or "")
            if do == "app":
                return self.send_json({"ok": ai_claude.open_app()})
            if do == "talk":
                n = ai_programs.talk(which, body.get("text") or "", BASE_DIR, body.get("low") is True)
                return self.send_json({"ok": bool(n), "talk": n})
            if do == "stay":
                AI.stay = body.get("on") is True
                return self.send_json({"ok": True})
            if do == "hush":
                return self.send_json({"ok": ai_programs.hush(body.get("talk"))})
            if do in ("connect", "disconnect"):
                return self.send_json({"ok": True, **getattr(ai_programs, do)(which, command, BASE_DIR)})
            return self.send_json({"ok": True, "list": ai_programs.state(command), "error": "", "detail": ""})
        if path == "/api/ai/file":            # a file of the user that a command of the AI takes, once they allowed it in the page
            full = os.path.normpath(str(body.get("path") or "").strip().strip('"'))
            kind = os.path.splitext(full)[1].lower()
            # (only the kinds the import windows take, and nothing of the network: asking for it would send who the user is)
            if not re.match(r"[A-Za-z]:\\", full) or kind not in AI_FILES or not os.path.isfile(full):
                return self.send_json({"ok": False, "error": "missing"})
            if os.path.getsize(full) > 128 * 1024 * 1024:
                return self.send_json({"ok": False, "error": "big"})
            return self.send_file(full, cache="no-store", headers={"X-User-File": "1"})      # (a .json file is not an answer)
        if path == "/api/ai/start":
            AI.stay = body.get("stay") is True
            turn = AI.start(self.server.server_address[1])
            return self.send_json({"ok": True, "turn": turn, "command": command, "boot": AI.boot})
        if path == "/api/ai/stop":
            AI.stop()
            return self.send_json({"ok": True})
        if path == "/api/ai/next":
            todo = AI.next(body.get("turn"))
            return self.send_json({"ok": todo is not None, "todo": todo or [], "game": game_open() if body.get("game") is True and todo is not None else None})
        if path == "/api/ai/game":            # is the game open? (the AI waits for it to be closed)
            return self.send_json({"ok": True, "game": game_open()})
        if path == "/api/ai/draft":           # what the AI made and the user did not answer yet
            do, mode, name = body.get("do"), body.get("mode"), str(body.get("name") or "")
            try:
                if do == "take":
                    return self.send_json({"ok": True, "draft": AI_DRAFTS.take(mode, name)})
                if do == "keep" and isinstance(body.get("draft"), dict):
                    AI_DRAFTS.keep(mode, name, body["draft"])
                elif do == "drop":
                    AI_DRAFTS.drop(mode, name)
                return self.send_json({"ok": True})
            except OSError as err:
                print("The draft of the AI was not kept: %s" % err)
                return self.send_json({"ok": False})
        if path == "/api/ai/answer":
            AI.answer(body.get("id"), ai_link.whole_text(body.get("result")))
            return self.send_json({"ok": True})
        return self.send_json({"ok": False}, 404)

    def do_POST(self):
        self.close_connection = True
        path = unquote(urlparse(self.path).path)
        if path.startswith("/ai/"):
            return self.ai_program(path)
        if path.startswith("/api/ai/"):
            return self.ai_page(path)
        if path == "/api/anim_prefetch":
            body = self.read_json() or {}
            pairs = [(str(x.get("lib", "")), str(x.get("name", ""))) for x in (body.get("anims") or [])[:24] if isinstance(x, dict)]
            AnimCacheManager.prefetch([p for p in pairs if p[0] and p[1]])
            return self.send_json({"ok": True})
        if path == "/api/anim_cache/download_all":
            started = AnimCacheManager.start_batch_download()
            return self.send_json({"ok": True, "started": started})
        if path == "/api/anim_cache/cancel":
            AnimCacheManager.cancel_batch_download()
            return self.send_json({"ok": True, "cancelled": True})
        if path == "/api/sp/sampfuncs_continue":
            update_config(sampfuncs_continue=True)
            return self.send_json({"ok": True})
        if path == "/api/language":
            body = self.read_json() or {}
            code = str(body.get("language") or "").strip().lower()
            if not re.fullmatch(r"[a-z]{2,3}", code):
                return self.send_json({"ok": False}, 400)
            update_config(language=code)
            return self.send_json({"ok": True, "language": code})
        if path == "/api/update_ack":
            body = self.read_json() or {}
            ver = str(body.get("version") or "").strip()
            if not re.fullmatch(r"\d+(\.\d+){0,3}", ver):
                return self.send_json({"ok": False}, 400)
            update_config(update_ack=ver)
            return self.send_json({"ok": True})
        if path == "/api/seen_version":
            # the version whose news the user has already seen (the history opens by itself after an update)
            update_config(seen_version=VERSION)
            return self.send_json({"ok": True})
        if path == "/api/update_download":
            return self.send_json(start_update_download())
        if path == "/api/update_apply":
            err = apply_update()
            return self.send_json({"ok": not err, "error": err}, 200 if not err else 409)
        if path == "/api/config":
            body = self.read_json() or {}
            p = (body.get("gtaPath") or body.get("gta_path") or "").strip().strip('"')
            if not p or not is_gta_dir(p):
                prob = gta_problem(p) or "O caminho informado não é uma instalação válida do GTA San Andreas."
                return self.send_json({"ok": False, "error": prob}, 400)
            State.gta_path = p
            State.detected_gta = p
            update_config(gta_path=p, gta_confirmed=True)
            return self.send_json({"ok": True, "gtaPath": p})
        if path.startswith("/api/cache/"):
            name = safe_name(path[len("/api/cache/"):])
            if name == "texturas":
                name = "textures"
            body = self.read_body()
            os.makedirs(CACHE_DIR, exist_ok=True)
            full = os.path.join(CACHE_DIR, name + ".json")
            with open(full + ".tmp", "wb") as f:
                f.write(body)
            os.replace(full + ".tmp", full)
            return self.send_json({"ok": True})
        if path == "/api/assets/done":
            os.makedirs(CACHE_DIR, exist_ok=True)
            with open(os.path.join(CACHE_DIR, "assets.json"), "w", encoding="utf-8") as f:
                json.dump(asset_stamp(), f)
            return self.send_json({"ok": True})
        if path.startswith("/api/assets/"):
            full = asset_file(unquote(path[len("/api/assets/"):]))
            body = self.read_body()
            if not full or not body or len(body) > 2 * 1024 * 1024:
                return self.send_json({"ok": False}, 400)
            os.makedirs(os.path.dirname(full), exist_ok=True)
            with open(full + ".tmp", "wb") as f:
                f.write(body)
            os.replace(full + ".tmp", full)
            return self.send_json({"ok": True})
        if path.startswith("/api/thumbs/"):
            return self.put_thumb(path[len("/api/thumbs/"):])
        if path == "/api/browse":
            body = self.read_json() or {}
            chosen = browse_folder(body.get("initial") or State.gta_path, "Escolha a pasta do GTA San Andreas")
            return self.send_json({"path": chosen, "ok": bool(chosen) and is_gta_dir(chosen),
                                   "problem": gta_problem(chosen) if chosen else ""})
        if path.startswith("/api/projects/"):
            return self.put_project(path[len("/api/projects/"):])
        if path.startswith("/api/versions/"):
            return self.post_versions(path[len("/api/versions/"):])
        if path == "/api/project_files":
            # [mode, name, mark] of each open project: what happened to its file
            opened = [o for o in (self.read_json() or {}).get("open") or [] if isinstance(o, list) and len(o) == 3]
            try:
                return self.send_json({"ok": True, "files": [project_file_state("sp" if m == "sp" else "mp", str(n), r, [x[1] for x in opened if x[1] != n]) for m, n, r in opened]})
            except OSError as err:  # a file in use: looked at again in a moment
                return self.send_json({"ok": False, "error": str(err)})
        if path.startswith("/api/prefabs/"):
            body = self.read_body()
            if len(body) > 16 * 1024 * 1024:             # (the file is indented, which takes more room)
                return self.send_json({"ok": False}, 413)
            try:
                data = json.loads(body.decode("utf-8"))
                if not isinstance(data, dict) or not isinstance(data.get("items"), list):
                    raise ValueError
            except ValueError:
                return self.send_json({"ok": False}, 400)
            os.makedirs(PREFABS_DIR, exist_ok=True)
            full = os.path.join(PREFABS_DIR, safe_name(path[len("/api/prefabs/"):]) + ".json")
            try:
                with open(full + ".tmp", "wb") as f:
                    f.write(body)
                replace_retry(full + ".tmp", full)
            except OSError:
                return self.send_json({"ok": False}, 500)
            lib_prefabs()
            return self.send_json({"ok": True})
        if path == "/api/export/sqlite":
            # The .db of Texture Studio: saved in exported (save) or sent back to be downloaded
            body = self.read_json() or {}
            try:
                data = write_sqlite(body.get("tables") or {})
            except (ValueError, TypeError, KeyError, sqlite3.Error) as err:
                return self.send_json({"ok": False, "error": str(err)}, 400)
            if not body.get("save"):
                return self.send_json({"ok": True, "data": base64.b64encode(data).decode("ascii")})
            full = os.path.join(EXPORTS_DIR, safe_name(body.get("filename") or "mapa.db"))
            try:
                os.makedirs(EXPORTS_DIR, exist_ok=True)
                with open(full, "wb") as f:
                    f.write(data)
            except OSError as err:
                return self.send_json({"ok": False, "error": str(err)}, 500)
            return self.send_json({"ok": True, "path": full})
        if path == "/api/export/files":
            # The files of a model taken out to other programs (ui/modelExport.js), in a folder of exported/extracted: the size of the
            # request, the request ({folder, open, files: [[path, size]]}) and the files, one after the other
            body = self.read_body()
            try:
                at = 4 + int.from_bytes(body[:4], "little")
                req, whole = json.loads(body[4:at].decode("utf-8")), memoryview(body)
                folder = os.path.join(EXPORTS_DIR, "extracted", safe_name(str(req.get("folder") or "modelo")))
                for rel, size in req.get("files") or []:
                    parts = [safe_name(p) for p in str(rel).split("/")][-3:]
                    full = os.path.join(folder, *parts)
                    os.makedirs(os.path.dirname(full), exist_ok=True)
                    with open(full, "wb") as f:
                        f.write(whole[at:at + int(size)])
                    at += int(size)
            except (ValueError, TypeError, AttributeError) as err:
                return self.send_json({"ok": False, "error": str(err)}, 400)
            except OSError as err:  # a file open in another program
                return self.send_json({"ok": False, "error": str(err)}, 500)
            if req.get("open") and IS_WINDOWS and os.path.isdir(folder):
                try:
                    os.startfile(folder)
                except OSError:
                    pass
            return self.send_json({"ok": True, "path": folder})
        if path == "/api/export/compile":
            body = self.read_json() or {}
            return self.send_json(compile_export(str(body.get("content") or ""), bool(body.get("ansi", True))))
        if path == "/api/export":
            body = self.read_json()
            if not body or "content" not in body:
                return self.send_json({"ok": False, "error": "Conteúdo vazio"}, 400)
            name = safe_name(body.get("filename") or "mapa.pwn")
            full = os.path.join(EXPORTS_DIR, name)
            models_dir = os.path.join(EXPORTS_DIR, "models")
            try:  # a file in use or a folder that cannot be written: the editor shows the error
                os.makedirs(EXPORTS_DIR, exist_ok=True)
                with open(full, "w", encoding="cp1252" if body.get("ansi") else "utf-8", errors="replace", newline="\r\n") as f:
                    f.write(body["content"])
                wrote = write_model_files(models_dir, body.get("models") or [])
            except OSError as err:
                return self.send_json({"ok": False, "error": str(err)}, 500)
            return self.send_json({"ok": True, "path": full, "models": models_dir if wrote else ""})
        if path == "/api/textures/index":
            body = self.read_json() or {}
            return self.send_json({"ok": True, "data": texture_index(body.get("entries") or [])})
        if path == "/api/import/sqlite":
            try:
                return self.send_json({"ok": True, "tables": read_sqlite(self.read_body())})
            except Exception as err:
                return self.send_json({"ok": False, "error": str(err)}, 400)
        if path == "/api/test/server":
            body = self.read_json() or {}
            folder = (body.get("path") or "").strip().strip('"')
            if body.get("browse"):
                folder = browse_folder(load_config().get("server_path") or os.path.expanduser("~"),
                                       "Escolha a pasta do servidor")
                if not folder:
                    return self.send_json(test_info())
            elif not folder:
                update_config(server_path="")  # the field emptied: the server of the program's test-server folder again
                return self.send_json(test_info())
            if not server_exe_in(folder):
                info = test_info()
                info["error"] = "Não achei o executável do servidor nessa pasta."
                return self.send_json(info)
            update_config(server_path=folder)
            return self.send_json(test_info())
        if path == "/api/test/client":
            body = self.read_json() or {}
            error = ""
            if body.get("browse"):
                folder = browse_folder(State.gta_path or os.path.expanduser("~"), "Escolha a pasta de um GTA com o SA-MP")
                if folder:
                    error = add_test_client_folder(folder)
            elif body.get("addVersion"):
                dll = browse_file(State.gta_path or os.path.expanduser("~"), "Escolha o samp.dll de uma versão do SA-MP")
                if dll:
                    error = add_samp_version(dll)
            elif "version" in body:
                # a version of the list opens the game of the client given with it (the first one of the list)
                want = str(body.get("version") or "")
                versions = samp_versions()
                if not want or any(v["version"] == want for v in versions):
                    # One that comes with the editor is taken out now, so a problem shows up when it is chosen
                    if want and not samp_version_file(want, versions):
                        error = "Não consegui preparar essa versão do SA-MP."
                    else:
                        if any(c["id"] == str(body.get("id") or "") for c in test_clients()):
                            update_config(test_client=str(body.get("id")))
                        update_config(test_samp_version=want)
            elif any(c["id"] == str(body.get("id") or "") for c in test_clients()):
                # a client of the list opens with the samp.dll of its own folder
                update_config(test_client=str(body.get("id")), test_samp_version="")
            info = test_info()
            if error:
                info["clientError"] = error
            return self.send_json(info)
        if path == "/api/test/start":
            return self.send_json(start_test(self.read_json() or {}))
        if path == "/api/test/stop":
            with _TEST_LOCK:
                stop_test()
            return self.send_json(test_info())
        if path == "/api/window/full":
            data = self.read_json() or {}
            return self.send_json(window_full(bool(data.get("on"))))
        if path == "/api/center_mouse":
            data = self.read_json()
            if IS_WINDOWS:
                try:
                    import ctypes
                    win = getattr(State, "window", None)
                    if win is not None and getattr(win, "x", None) is not None and getattr(win, "width", None) is not None:
                        try:
                            cx = int(win.x + win.width / 2)
                            cy = int(win.y + win.height / 2)
                            ctypes.windll.user32.SetCursorPos(cx, cy)
                        except Exception:
                            if data and "x" in data and "y" in data:
                                ctypes.windll.user32.SetCursorPos(int(data["x"]), int(data["y"]))
                    elif data and "x" in data and "y" in data:
                        ctypes.windll.user32.SetCursorPos(int(data["x"]), int(data["y"]))
                except Exception:
                    pass
            return self.send_json({"ok": True})
        if path == "/api/log_error":
            body = self.read_json() or {}
            msg = body.get("message") or "Erro desconhecido"
            src = body.get("source") or ""
            stack = body.get("stack") or ""
            url = body.get("url") or ""
            level = body.get("level") or "ERRO JS"
            full_msg = f"{msg}"
            if src or url:
                full_msg += f" (em {src or url})"
            if stack:
                full_msg += f"\n  Stack trace: {stack}"
            append_to_log(full_msg, level)
            return self.send_json({"ok": True})
        if path == "/api/logs/clear":
            try:
                with open(LOG_FILE_PATH, "w", encoding="utf-8") as f:
                    f.write(f"{time.strftime('[%Y-%m-%d %H:%M:%S]')} [INFO] Logs reset by the user.\n")
                return self.send_json({"ok": True})
            except Exception as e:
                return self.send_json({"ok": False, "error": str(e)}, 500)
        if path in ("/api/models/places", "/api/models/remove"):
            # A Multiplayer model's files in the models folder of exported (AddSimpleModel)
            name = model_file_name((self.read_json() or {}).get("name"))
            if not name:
                return self.send_json({"ok": False, "error": "Nome inválido"}, 400)
            exp_dir = os.path.join(EXPORTS_DIR, "models")
            if path.endswith("/places"):
                return self.send_json({"ok": True, "exported": model_files_in(exp_dir, name), "exportedPath": exp_dir})
            try:
                return self.send_json({"ok": True, "exported": remove_model_files(exp_dir, name)})
            except OSError as e:
                return self.send_json({"ok": False, "error": str(e)}, 500)
        if path.startswith("/api/models/"):
            # "open" has the open projects as [mode, name], the main one first; "where" the project a change is about (the catalog
            # without it). X-Model: the request when the body has the files of a model, one after the other ("items": what the same
            # step changed in the open project, given back when it is undone)
            action, extra = path[len("/api/models/"):], {}
            try:
                req = json.loads(unquote(self.headers["X-Model"])) if self.headers.get("X-Model") else (self.read_json() or {})
                opened, where = req.get("open") or [], req.get("where") or None
                step = req.get("step") if isinstance(req.get("step"), dict) else None
                if action == "look":
                    # with the mark of what the editor already has (sig), only whether it changed
                    state = lib_state(opened)
                    sig = "%08x" % (zlib.crc32(json.dumps([state["catalog"], state["prefabs"], state["projects"]], sort_keys=True).encode("utf-8")) & 0xFFFFFFFF)
                    return self.send_json({"ok": True, "sig": sig, "history": state["history"], **({} if sig == req.get("sig") else state)})
                if action == "save":
                    body, blobs, at = self.read_body(), {}, 0
                    for kind, size in req.get("files") or []:
                        if (kind in LIB_KINDS or kind == "original") and 0 < int(size) <= SP_MAX_ASSET:
                            blobs[kind] = body[at:at + int(size)]
                        elif kind == "items" and step:
                            step["items"] = json.loads(body[at:at + int(size)])
                        at += int(size)
                    if at != len(body):
                        raise ValueError("size")
                    body = None  # (what it had is in blobs)
                    extra["code"] = lib_at(where).save(req, blobs, step)
                elif action == "relight":
                    body, blobs, at = self.read_body(), {}, 0
                    for kind, size in req.get("files") or []:
                        if kind in ("dff", "txd") and 0 < int(size) <= SP_MAX_ASSET:
                            blobs[kind] = body[at:at + int(size)]
                        at += int(size)
                    if at != len(body) or "dff" not in blobs:
                        raise ValueError("size")
                    body = None
                    info = {k: req[k] for k in ("textures", "flags") if k in req}
                    extra["copy"] = lib_at(where).relight(req.get("code"), blobs, info, str(req.get("was") or ""), where)
                    extra["copies"] = OLD_LIGHT_DIR
                elif action == "trash":
                    if not lib_at(where).remove(req.get("code"), step):
                        raise LookupError("gone")
                elif action == "undo":
                    s = lib_undo(bool(req.get("redo")), bool(req.get("force")), opened[0] if opened else None)
                    codes = s["codes"] if req.get("redo") else s["codes"][::-1]
                    extra["step"] = {**{k: s[k] for k in ("what", "detail", "name", "items")}, "codes": codes, "catalog": s["lib"] == "catalog"}
                elif action == "tocatalog":
                    extra["code"] = lib_to_catalog(where, req.get("code"), req.get("over"), step)
                elif action == "sync":
                    # the project has the models its map uses, and no other when it is opened (tidy); the test server has them too
                    codes = [str(c) for c in req.get("codes") or []]
                    extra["done"] = lib_at(where).adopt(codes)
                    if isinstance(req.get("names"), dict):
                        lib_at(where).give_names(req["names"], str(req.get("spare") or "{0}"))
                    if req.get("tidy"):
                        lib_at(where).tidy(codes + version_models(where))
                    if isinstance(req.get("test"), list):
                        try:
                            mirror_test_models(req["test"])
                        except OSError as err:
                            print("Models of the test server: %s" % err)
                elif action == "prune":
                    # models a tool of the editor made that neither the map nor its undo use anymore: the ones no version keeps leave
                    keep = set(version_models(where))
                    extra["pruned"] = lib_at(where).prune([str(c) for c in req.get("codes") or [] if str(c) not in keep])
                elif action == "move":
                    extra["moved"] = lib_move("sp" if req.get("mode") == "sp" else "mp", req.get("from"), req.get("to"), bool(req.get("follow")))
                    try:
                        AI_DRAFTS.move(req.get("mode"), req.get("from"), req.get("to"))
                    except OSError as err:
                        print("The draft of the AI did not follow the name of its project: %s" % err)
                else:
                    return self.send_error(HTTPStatus.NOT_FOUND)
                return self.send_json({"ok": True, **extra, **lib_state(opened)})
            except LookupError as e:
                return self.send_json({"ok": False, "error": str(e.args[0]), "history": lib_history(opened[0] if opened else None)})
            except PermissionError:  # a file of the model is open in another program
                return self.send_json({"ok": False, "error": "busy"})
            except (OSError, ValueError, TypeError) as e:
                if not getattr(self, "client_gone", False):
                    print("Models: %s: %s: %s" % (action, type(e).__name__, e))  # (the cause in the log, not just "-> 500")
                return self.send_json({"ok": False, "error": str(e)}, 500)
        if path.startswith("/api/game/"):
            try:
                return self.send_json(game_test_request(path[len("/api/game/"):], self.read_json() or {}))
            except Exception as e:  # (the game may close in the middle of any of them)
                return self.send_json({**game_test_state(), "ok": False, "error": str(e)}, 400)
        if path.startswith("/api/sp/"):
            body = self.read_json()
            if body is None:
                return self.send_json({"ok": False, "error": "JSON inválido"}, 400)
            action = path[len("/api/sp/"):]
            if action == "list":
                return self.send_json({"ok": True, "mods": sp_list_installed()})
            if action == "mods":
                return self.send_json(mods_scan())
            if action == "priority":
                try:
                    mods_priority(body.get("value"))
                    return self.send_json({"ok": True})
                except (OSError, ValueError, TypeError) as e:
                    return self.send_json({"ok": False, "error": str(e)})
            if action.startswith("live_"):
                try:
                    return self.send_json(sp_live_request(action, body))
                except (OSError, ValueError, TypeError, subprocess.SubprocessError) as e:
                    return self.send_json({"ok": False, "error": str(e)}, 400)
            name = str(body.get("name") or "").strip()
            if not name:
                return self.send_json({"ok": False, "error": "Projeto sem nome"}, 400)
            try:
                if action == "status":
                    return self.send_json(sp_status(name, str(body.get("was") or ""), body.get("id")))
                if action == "build":
                    files = dict(body.pop("files", None) or {})
                    files["README.txt"] = base64.b64encode(sp_readme(name, body.get("info")).encode("utf-8")).decode("ascii")
                    meta = body.get("meta") or {}
                    n = sp_write_files(SP_TEST_BUILD if body.get("test") else sp_build_dir(name), files, {"name": name, "hash": meta.get("hash"), "id": meta.get("id"), "npcs": meta.get("npcs"), "guards": meta.get("guards"), "enemies": meta.get("enemies"), "races": meta.get("races")})
                    return self.send_json({**sp_status(name, "", meta.get("id")), "files": n})
                if action == "install":
                    missing = sp_missing()
                    if missing:
                        return self.send_json({**sp_status(name, "", body.get("id")), "ok": False, "error": "Falta algo no jogo"}, 400)
                    sp_install(name, str(body.get("was") or ""), body.get("id"))
                    return self.send_json(sp_status(name, "", body.get("id")))
                if action == "uninstall":
                    sp_uninstall(name, body.get("id"))
                    return self.send_json(sp_status(name))
                if action == "launch":
                    exe = sp_game_exe()
                    if not exe:
                        return self.send_json({"ok": False, "error": "Executável do jogo não encontrado"}, 400)
                    if sp_game_running(exe):
                        return self.send_json({"ok": False, "running": True, "error": "O jogo já está em execução. Feche-o antes de testar."}, 400)
                    way = game_way(body)
                    if way and way["behind"]:
                        return self.send_json({"ok": False, "error": "O teste da IA no jogo precisa do CLEO na pasta do jogo."}, 400)
                    if way:
                        open_game([exe], way, "sp")
                    else:
                        subprocess.Popen([exe], cwd=os.path.dirname(exe), env=_invoker_env(exe))
                    return self.send_json({"ok": True})
                if action == "zip":
                    out = sp_zip(name)
                    if IS_WINDOWS:
                        os.startfile(os.path.dirname(out))
                    return self.send_json({"ok": True, "path": out})
                if action == "open":
                    target = sp_build_dir(name)
                    if IS_WINDOWS and os.path.isdir(target):
                        os.startfile(target)
                        return self.send_json({"ok": True})
                    return self.send_json({"ok": False, "error": "Gere o mod primeiro"}, 400)
            except PermissionError as e:
                print("Mod: %r" % e)
                return self.send_json({"ok": False, "error": "Outro programa está usando um arquivo do mod: %s. Feche esse programa e tente de novo." % os.path.basename(e.filename or name)}, 400)
            except Exception as e:
                return self.send_json({"ok": False, "error": str(e)}, 400)
            return self.send_error(HTTPStatus.NOT_FOUND)
        if path == "/api/open_url":
            # Only the editor page and the download pages of the tools the mod needs (the window of the program has no browser bar)
            body = self.read_json() or {}
            url = str(body.get("url") or "")
            if url not in OPEN_URLS:
                return self.send_json({"ok": False, "error": "Endereço não permitido"}, 400)
            try:
                webbrowser.open(url)
                return self.send_json({"ok": True})
            except Exception as e:
                return self.send_json({"ok": False, "error": str(e)}, 500)
        if path == "/api/nodes_file/open":
            # A NODES*.DAT file chosen in the Windows dialog (or the one given again), for the traffic tool to change it in place
            body = self.read_json() or {}
            chosen = body.get("path") or ""
            if not chosen:
                start = State.nodes_dir or (os.path.join(State.gta_path, "data", "Paths") if State.gta_path else "")
                chosen = browse_file(start if start and os.path.isdir(start) else os.path.expanduser("~"),
                                     str(body.get("title") or "Escolha um arquivo de nós"), [("*.dat", "*.dat"), ("*", "*.*")])
            if not chosen:
                return self.send_json({"ok": False, "path": ""})
            chosen = os.path.normpath(chosen)
            # (any name: the editor knows the file by what is in it, the NODES*.DAT of the game or the text of the GPS plugins)
            if not os.path.isfile(chosen) or os.path.getsize(chosen) > 64 * 1024 * 1024:
                return self.send_json({"ok": False, "path": chosen, "error": "not a nodes file"})
            with open(chosen, "rb") as f:
                data = f.read()
            State.nodes_files.add(os.path.normcase(chosen))
            State.nodes_dir = os.path.dirname(chosen)
            # the other NODES*.DAT of the same folder (the rest of a mod): new points change the numbers the areas next to it point to
            siblings = []
            for name in sorted(os.listdir(State.nodes_dir)):
                full = os.path.join(State.nodes_dir, name)
                m = re.fullmatch(r"nodes(\d+)\.dat", name, re.I)
                if not m or int(m.group(1)) > 63 or os.path.normcase(full) == os.path.normcase(chosen) or not os.path.isfile(full) \
                        or os.path.getsize(full) > 8 * 1024 * 1024:
                    continue
                with open(full, "rb") as f:
                    siblings.append({"area": int(m.group(1)), "path": full, "name": name, "data": base64.b64encode(f.read()).decode("ascii")})
                State.nodes_files.add(os.path.normcase(full))
            return self.send_json({"ok": True, "path": chosen, "name": os.path.basename(chosen),
                                   "data": base64.b64encode(data).decode("ascii"), "siblings": siblings})
        if path == "/api/nodes_file/save":
            # Writes the file opened above again (only one opened here); the first time, what it had goes to <name>.bak beside it
            body = self.read_json() or {}
            target = os.path.normpath(str(body.get("path") or ""))
            if os.path.normcase(target) not in State.nodes_files:
                return self.send_json({"ok": False, "error": "file not opened"}, 400)
            try:
                data = base64.b64decode(body.get("data") or "")
                backup = target + ".bak"
                if os.path.isfile(target) and not os.path.exists(backup):
                    shutil.copy2(target, backup)
                tmp = target + ".tmp"
                with open(tmp, "wb") as f:
                    f.write(data)
                os.replace(tmp, target)
            except Exception as err:
                return self.send_json({"ok": False, "error": str(err)}, 500)
            return self.send_json({"ok": True, "backup": os.path.basename(target) + ".bak"})
        if path == "/api/open_folder":
            body = self.read_json() or {}
            which = body.get("folder", "logs")
            folder_map = {
                "logs": LOGS_DIR,
                "projects": PROJECTS_DIR,
                "models": LIB_DIR,
                "projectModels": lib_at(body["where"]).dir if body.get("where") else LIB_DIR,
                "exports": EXPORTS_DIR,
                "data": DATA_DIR,
                "oldLight": OLD_LIGHT_DIR,
                "gta": State.gta_path
            }
            target = folder_map.get(which, LOGS_DIR)
            if IS_WINDOWS and target:
                try:
                    os.makedirs(target, exist_ok=True)
                    os.startfile(target)
                    return self.send_json({"ok": True, "path": target})
                except Exception as e:
                    return self.send_json({"ok": False, "error": str(e)}, 500)
            return self.send_json({"ok": False, "error": "Pasta não encontrada ou sistema não suportado"}, 400)
        self.send_error(HTTPStatus.NOT_FOUND)

    def do_DELETE(self):
        path = unquote(urlparse(self.path).path)
        if path.startswith("/api/prefabs/"):
            full = os.path.join(PREFABS_DIR, safe_name(path[len("/api/prefabs/"):]) + ".json")
            if os.path.isfile(full):
                os.remove(full)
            lib_prefabs()
            return self.send_json({"ok": True})
        if path.startswith("/api/projects/"):
            name = safe_name(path[len("/api/projects/"):])
            full = os.path.join(projects_dir(self.project_mode()), name + ".json")
            if os.path.isfile(full):
                os.remove(full)
            lib_forget(self.project_mode(), name)
            AI_DRAFTS.drop(self.project_mode(), name)
            return self.send_json({"ok": True})
        self.send_error(HTTPStatus.NOT_FOUND)

    def get_static(self, path):
        if path in ("", "/"):
            path = "/index.html"
        elif path == "/favicon.ico":
            path = "/favicon.svg"  # browsers ask for it on their own: the page's icon, not a 404 in the log
        rel = path.lstrip("/")
        # Only files inside the program folders: "..", drive letters (C:) and UNC paths never leave them
        dirs = [APP_DIR]
        if FROZEN:
            exe_folder = os.path.dirname(os.path.abspath(sys.executable))
            dirs += [exe_folder, os.path.join(exe_folder, "_internal")]
        else:
            dirs.append(COMPILE_SOURCES_DIR)
        full = None
        for d in dirs:
            cand = safe_join(d, rel)
            if cand and os.path.isfile(cand):
                full = cand
                break
        if not full:
            return self.send_error(HTTPStatus.NOT_FOUND)
        low = os.path.basename(full).lower()
        norm = os.path.normcase(full)
        if low in ("config.json", "serve.py") or any(norm.startswith(os.path.normcase(os.path.abspath(d)) + os.sep)
                                                     for d in (DATA_DIR, PROJECTS_DIR, SP_DIR, EXPORTS_DIR, TEST_DIR)):
            return self.send_error(HTTPStatus.FORBIDDEN)
        headers = None
        if low == "index.html" and path == "/index.html":
            # The editor page: it (and only it) receives the session cookie the API asks for
            headers = {"Set-Cookie": "%s=%s; Path=/; HttpOnly; SameSite=Strict" % (self.cookie_name(), SESSION_TOKEN)}
        self.send_file(full, cache="no-cache", headers=headers)

    def get_gta(self, rel):
        low_rel = rel.replace("\\", "/").lower()
        if low_rel in ("models/cj.dff", "models/cj.txd", "cj.dff", "cj.txd", "data/models/cj.dff", "data/models/cj.txd", "dados/models/cj.dff", "dados/models/cj.txd"):
            for mdir in (
                MODELS_DIR,
                os.path.join(APP_DIR, "models"),
                COMPILE_MODELS_DIR,
                os.path.join(ROOT_DIR, "models"),
                os.path.join(DATA_DIR, "models")
            ):
                candidate = os.path.join(mdir, os.path.basename(rel))
                if os.path.isfile(candidate):
                    return self.send_file(candidate, cache="max-age=86400")
        if low_rel.startswith("__sp/"):
            parts = [x for x in rel.replace("\\", "/").split("/") if x]
            try:
                full = lib_file(parts[1], parts[2])
            except Exception:
                return self.send_error(HTTPStatus.NOT_FOUND)
            if not full:
                return self.send_error(HTTPStatus.NOT_FOUND)
            return self.send_file(full, cache="no-cache")
        if not State.gta_path:
            return self.send_error(HTTPStatus.SERVICE_UNAVAILABLE, "Pasta do GTA não configurada")
        full = resolve_ci(State.gta_path, rel)
        if not full or not os.path.isfile(full):
            for fdir in (
                MODELS_DIR,
                os.path.join(APP_DIR, "models"),
                COMPILE_MODELS_DIR,
                os.path.join(ROOT_DIR, "models"),
                os.path.join(DATA_DIR, "models")
            ):
                local_fallback = os.path.join(fdir, os.path.basename(rel))
                if os.path.isfile(local_fallback):
                    return self.send_file(local_fallback, cache="max-age=86400")
            return self.send_error(HTTPStatus.NOT_FOUND)
        if full.lower().endswith(".img") and not self.headers.get("Range"):
            # The .img files are hundreds of MB: only pieces (Range) are sent
            return self.send_error(HTTPStatus.BAD_REQUEST, "Use Range para ler arquivos .img")
        self.send_file(full, cache="no-cache" if low_rel.startswith("modloader/") else "max-age=3600")  # (a mod changes while the editor is open)

    # ---------- thumbnails on disk ----------
    def get_thumb(self, rel):
        kind, _, key = rel.partition("/")
        if key.endswith(".webp"):
            key = key[:-5]
        full = thumb_file(kind, key)
        if full and os.path.isfile(full):
            return self.send_file(full, cache="max-age=86400")
        if kind == "obj":
            for sdir in (
                os.path.join(DATA_DIR, "cache", "skins"),
                os.path.join(COMPILE_CACHE_DIR, "skins"),
                os.path.join(APP_DIR, "data", "cache", "skins"),
                os.path.join(APP_DIR, "Dados", "cache", "skins"),
            ):
                for ext in (".png", ".webp"):
                    skin_f = os.path.join(sdir, f"{key}{ext}")
                    if os.path.isfile(skin_f):
                        return self.send_file(skin_f, cache="max-age=86400")
        if not full or not os.path.isfile(full):
            # A thumbnail that does not exist yet is normal (the editor draws it): a quiet 404, not an error in the log
            self.close_connection = True
            self.send_response(404)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        self.send_file(full, cache="max-age=86400")

    def put_thumb(self, rel):
        kind, _, key = rel.partition("/")
        full = thumb_file(kind, key)
        body = self.read_body()
        if not full or not body or len(body) > 512 * 1024:
            return self.send_json({"ok": False}, 400)
        os.makedirs(os.path.dirname(full), exist_ok=True)
        tmp = full + ".tmp"
        with open(tmp, "wb") as f:
            f.write(body)
        os.replace(tmp, full)
        self.send_json({"ok": True})

    def thumbs_index(self):
        objs, texs = [], []
        d_candidates = [
            os.path.join(THUMBS_DIR, "objects"),
            os.path.join(COMPILE_CACHE_DIR, "thumbnails", "objects"),
            os.path.join(DATA_DIR, "cache", "thumbnails", "objects"),
            os.path.join(APP_DIR, "data", "cache", "thumbnails", "objects"),
            os.path.join(THUMBS_DIR, "objetos"),
            os.path.join(COMPILE_CACHE_DIR, "miniaturas", "objetos"),
            os.path.join(DATA_DIR, "cache", "miniaturas", "objetos"),
            os.path.join(APP_DIR, "data", "cache", "miniaturas", "objetos"),
            os.path.join(APP_DIR, "Dados", "cache", "miniaturas", "objetos")
        ]
        # Every folder counts (the first one that has the file wins); the old low resolution ones go to "stale"
        by_id = {}
        for d in d_candidates:
            if os.path.isdir(d):
                with os.scandir(d) as it:
                    for e in it:
                        n = e.name
                        if n.endswith(".webp") and n[:-5].isdigit() and int(n[:-5]) not in by_id:
                            st = e.stat()
                            by_id[int(n[:-5])] = (e.path, st.st_size, st.st_mtime_ns)
        # The thumbnails of the SA-MP kit (ids 18632 and up) that were drawn before the dark smear was fixed (the colors and normals of those models were used) are
        # deleted so that they are drawn again
        for oid in [k for k, v in by_id.items() if k >= 18632 and v[2] < SMEAR_FIX_NS]:
            try:
                os.remove(by_id[oid][0])
            except OSError:
                pass
            del by_id[oid]
        stale = []
        for oid, width in thumb_widths(by_id).items():
            (objs if width >= THUMB_CURRENT_WIDTH else stale).append(oid)
        skin_candidates = [
            os.path.join(DATA_DIR, "cache", "skins"),
            os.path.join(COMPILE_CACHE_DIR, "skins"),
            os.path.join(APP_DIR, "data", "cache", "skins"),
            os.path.join(APP_DIR, "Dados", "cache", "skins"),
        ]
        skin_ids = set()
        for sd in skin_candidates:
            if os.path.isdir(sd):
                for f in os.listdir(sd):
                    base, ext = os.path.splitext(f)
                    if ext.lower() in (".png", ".webp") and base.isdigit():
                        skin_ids.add(int(base))
        for sid in skin_ids:
            if sid not in objs:
                objs.append(sid)
        stale = [i for i in stale if i not in skin_ids]
        d_candidates_tex = [
            os.path.join(THUMBS_DIR, "textures"),
            os.path.join(COMPILE_CACHE_DIR, "thumbnails", "textures"),
            os.path.join(DATA_DIR, "cache", "thumbnails", "textures"),
            os.path.join(APP_DIR, "data", "cache", "thumbnails", "textures"),
            os.path.join(THUMBS_DIR, "texturas"),
            os.path.join(COMPILE_CACHE_DIR, "miniaturas", "texturas"),
            os.path.join(DATA_DIR, "cache", "miniaturas", "texturas"),
            os.path.join(APP_DIR, "data", "cache", "miniaturas", "texturas"),
            os.path.join(APP_DIR, "Dados", "cache", "miniaturas", "texturas")
        ]
        for d in d_candidates_tex:
            if os.path.isdir(d):
                for txd in os.listdir(d):
                    sub = os.path.join(d, txd)
                    if os.path.isdir(sub):
                        t = unquote(txd)
                        texs += [t + "/" + unquote(n[:-5]) for n in os.listdir(sub) if n.endswith(".webp")]
                if texs:
                    break
        mods = os.path.join(THUMBS_DIR, "mods")
        self.send_json({"obj": objs, "stale": stale, "tex": texs, "mod": [n[:-5] for n in os.listdir(mods) if n.endswith(".webp")] if os.path.isdir(mods) else []})

    # ---------- projects ----------
    def project_mode(self):
        """"sp" or "mp": which projects folder the request is about (?mode=sp)."""
        return "sp" if parse_qs(urlparse(self.path).query).get("mode", [""])[0] == "sp" else "mp"

    def list_projects(self):
        items = []
        migrate_projects()
        pdir = projects_dir(self.project_mode())
        if os.path.isdir(pdir):
            for n in os.listdir(pdir):
                if n.lower().endswith(".json"):
                    full = os.path.join(pdir, n)
                    counts = {
                        "objects": 0, "vehicles": 0, "actors": 0, "pickups": 0,
                        "labels": 0, "gangZones": 0, "mapIcons": 0, "checkpoints": 0,
                        "textDraws": 0, "removed": 0, "areas": 0
                    }
                    mode = "mp"
                    mod_id = ""
                    example = False
                    try:
                        st = os.stat(full)
                        mark = (st.st_mtime_ns, st.st_size)
                    except OSError:
                        continue  # (deleted meanwhile)
                    if _PROJECT_ROWS.get(full, (None,))[0] == mark:
                        items.append(dict(_PROJECT_ROWS[full][1]))
                        continue
                    try:
                        with open(full, "r", encoding="utf-8", errors="replace") as pf:
                            pdata = json.load(pf)
                            if isinstance(pdata, dict):
                                example = pdata.get("example") in EXAMPLE_IDS.values()
                                mode = "sp" if pdata.get("mode") == "sp" else "mp"
                                mod_id = sp_clean_id(pdata.get("modId"))
                                counts["objects"] = len(pdata.get("objects") or [])
                                counts["vehicles"] = len(pdata.get("vehicles") or [])
                                counts["actors"] = len(pdata.get("actors") or [])
                                counts["pickups"] = len(pdata.get("pickups") or [])
                                counts["labels"] = len(pdata.get("labels") or [])
                                counts["gangZones"] = len(pdata.get("gangZones") or [])
                                counts["mapIcons"] = len(pdata.get("mapIcons") or [])
                                counts["checkpoints"] = len(pdata.get("checkpoints") or [])
                                counts["textDraws"] = len(pdata.get("textDraws") or [])
                                counts["removed"] = len(pdata.get("removed") or [])
                                counts["areas"] = len(pdata.get("areas") or [])
                    except Exception:
                        pass
                    items.append({
                        "name": n[:-5],
                        "modified": st.st_mtime,
                        "size": st.st_size,
                        "mode": mode,
                        "modId": mod_id,
                        "example": example,
                        "counts": counts
                    })
                    if len(_PROJECT_ROWS) > 2000:
                        _PROJECT_ROWS.clear()
                    _PROJECT_ROWS[full] = (mark, dict(items[-1]))
            items.sort(key=lambda i: -i["modified"])
        self.send_json({"projects": items, "folder": pdir, "example": example_index().get(self.project_mode()) or {}})

    def get_project(self, name):
        migrate_projects()
        full = os.path.join(projects_dir(self.project_mode()), safe_name(name) + ".json")
        if not os.path.isfile(full):
            return self.send_json({"error": "Projeto não encontrado"}, 404)
        self.send_file(full, headers={"X-Rev": project_rev(full)})

    def get_versions(self, rest):
        """The restore points of a project (/name), or one of them (/name/id)"""
        name, _, key = rest.partition("/")
        d = versions_dir(self.project_mode(), name)
        if not key:
            with _VERSION_LOCK:
                index = versions_index(d)
            return self.send_json({"versions": [{"id": k, "at": v["at"], "note": v.get("note", ""), "items": v.get("items", 0), "objects": v.get("objects", 0)}
                                                for k, v in sorted(index.items(), reverse=True)], "folder": d,
                                   "auto": load_config().get("versions_auto", True)})
        try:
            if not _VERSION_ID.match(key):
                raise ValueError(key)
            self.send_json_text(version_read(os.path.join(d, key + ".json.gz")))
        except (OSError, ValueError, EOFError):
            self.send_json({"error": "not found"}, 404)

    def post_versions(self, name):
        """keep: a point with a name, of the project's file as it is now; note: another name (none: an automatic one again); delete: to the Recycle Bin;
        deleteAll: all of them to the Recycle Bin, as one folder; auto: whether saving makes versions by itself (for every project)"""
        mode = self.project_mode()
        d = versions_dir(mode, name)
        try:
            req = json.loads(self.read_body().decode("utf-8"))
            note, key = str(req.get("note") or "").strip()[:80], str(req.get("id") or "")
            if req.get("action") == "keep":
                full = os.path.join(projects_dir(mode), safe_name(name) + ".json")
                with open(full, "rb") as f:
                    key = version_keep(mode, name, f.read(), time.time(), note or "-")
                return self.send_json({"ok": True, "id": key})
            if req.get("action") == "auto":
                update_config(versions_auto=bool(req.get("on")))
                return self.send_json({"ok": True})
            if req.get("action") == "deleteAll":
                with _VERSION_LOCK:
                    if os.path.isdir(d):
                        recycle(d)
                    try:
                        os.rmdir(os.path.dirname(d))  # (the folder of all of them, when it is empty)
                    except OSError:
                        pass
                return self.send_json({"ok": True})
            with _VERSION_LOCK:
                index = versions_index(d)
                if key not in index:
                    return self.send_json({"ok": False, "error": "not found"}, 404)
                if req.get("action") == "note":
                    index[key]["note"] = note
                elif req.get("action") == "delete":
                    recycle(os.path.join(d, key + ".json.gz"))
                    index.pop(key)
                versions_save_index(d, index)
            self.send_json({"ok": True})
        except (OSError, ValueError, AttributeError) as err:
            self.send_json({"ok": False, "error": str(err)}, 500)

    def put_project(self, name):
        body = self.read_body()
        try:
            json.loads(body.decode("utf-8"))
        except ValueError:
            return self.send_json({"ok": False, "error": "JSON inválido"}, 400)
        pdir = projects_dir(self.project_mode())
        os.makedirs(pdir, exist_ok=True)
        full = os.path.join(pdir, safe_name(name) + ".json")
        tmp, ask = full + ".tmp", lambda k: parse_qs(urlparse(self.path).query).get(k, [""])[0]
        try:
            if ask("bin"):  # what the editor had and is being left for what is in the file: to the Recycle Bin
                left = next(p for p in ("%s (editor%s).json" % (full[:-5], n) for n in [""] + list(range(2, 1000))) if not os.path.exists(p))
                with open(left, "wb") as f:
                    f.write(body)
                recycle(left)
                return self.send_json({"ok": True})
            if ask("rev") and not ask("force"):
                state = project_file_state(self.project_mode(), name, ask("rev"), saving=True)
                if state["state"] != "same":
                    return self.send_json({"ok": False, **state}, 409)
            if ask("force") and os.path.isfile(full) and project_rev(full) != ask("rev"):
                recycle(full)  # it was changed outside the editor
            elif os.path.isfile(full):
                version_before_save(self.project_mode(), name, full, body)
            elif not os.path.isfile(full):
                version_new_project(self.project_mode(), name, body)
            with State.lock:
                with open(tmp, "wb") as f:
                    f.write(body)
                # Another request may be reading the project right now: Windows refuses the swap for a moment
                replace_retry(tmp, full)
        except OSError as err:
            return self.send_json({"ok": False, "error": str(err)}, 500)
        self.send_json({"ok": True, "path": full, "rev": hashlib.sha256(body).hexdigest()[:20]})


class StudioServer(ThreadingHTTPServer):
    """Server that does not go down because of one request: if memory runs out when opening a
    thread, it handles that request directly (or drops it) and keeps working."""
    daemon_threads = True
    block_on_close = False
    request_queue_size = 64
    # On Windows SO_REUSEADDR lets a second editor take the same port as the first: the port is taken exclusively instead
    allow_reuse_address = not IS_WINDOWS
    allow_reuse_port = False

    def server_bind(self):
        if IS_WINDOWS and hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            try:
                self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
            except OSError:
                pass
        super().server_bind()

    def process_request(self, request, client_address):
        try:
            super().process_request(request, client_address)
        except (MemoryError, RuntimeError, OSError) as err:
            print("Warning: request handled without a thread (%s)" % err.__class__.__name__)
            try:
                request.settimeout(5)  # (a page that sends nothing would stop everything)
                self.finish_request(request, client_address)
            except Exception:
                pass
            self.shutdown_request(request)

    def handle_error(self, request, client_address):
        # Connections the browser cancels (when moving the camera) are normal: does not fill the log
        err = sys.exc_info()[1]
        if isinstance(err, (ConnectionAbortedError, ConnectionResetError, BrokenPipeError, TimeoutError)):
            return
        super().handle_error(request, client_address)


def serve_forever_safely(httpd):
    """Keeps the server up: if the main loop falls over because of an error, it goes back to serving."""
    while not State.stopping:
        try:
            httpd.serve_forever(poll_interval=0.5)
            break
        except Exception as err:
            print("Server recovered from an error: %r" % err)
            time.sleep(0.5)


def make_server(port):
    """Opens the server on the requested port; if it is busy, uses another free one."""
    for p in (port, 0):
        try:
            httpd = StudioServer(("127.0.0.1", p), Handler)
            return httpd
        except OSError:
            continue
    raise SystemExit("Não consegui abrir o servidor local.")


def get_initial_window_geometry():
    """Calculates the size and centered start position within the visible limits of the screen (work area)."""
    min_w, min_h = 1050, 650
    work_left, work_top = 0, 0
    work_w, work_h = 1920, 1080

    if IS_WINDOWS:
        try:
            import ctypes
            # Ensures the resolution reading respects the monitor's real DPI
            try:
                ctypes.windll.shcore.SetProcessDpiAwareness(2)
            except Exception:
                try:
                    ctypes.windll.user32.SetProcessDPIAware()
                except Exception:
                    pass

            from ctypes import wintypes
            class RECT(ctypes.Structure):
                _fields_ = [
                    ("left", wintypes.LONG),
                    ("top", wintypes.LONG),
                    ("right", wintypes.LONG),
                    ("bottom", wintypes.LONG),
                ]
            rect = RECT()
            if ctypes.windll.user32.SystemParametersInfoW(0x0030, 0, ctypes.byref(rect), 0):
                work_left = int(rect.left)
                work_top = int(rect.top)
                work_w = max(400, int(rect.right - rect.left))
                work_h = max(300, int(rect.bottom - rect.top))
        except Exception:
            pass
    else:
        try:
            import webview
            if getattr(webview, "screens", None):
                s = webview.screens[0]
                work_w, work_h = s.width, s.height
        except Exception:
            pass

    # Dynamically adapts to the screen resolution (proportional to 88% of the width and 90% of the height of the work area)
    target_w = max(min_w, min(int(work_w * 0.90), 2200))
    target_h = max(min_h, min(int(work_h * 0.90), 1350))

    max_w = max(min_w, int(work_w * 0.96))
    max_h = max(min_h, int(work_h * 0.96))

    win_w = min(target_w, max_w)
    win_h = min(target_h, max_h)

    if win_w > work_w: win_w = max(800, int(work_w * 0.98))
    if win_h > work_h: win_h = max(600, int(work_h * 0.98))

    x = max(work_left, work_left + (work_w - win_w) // 2)
    y = max(work_top, work_top + (work_h - win_h) // 2)

    return win_w, win_h, x, y, (min(min_w, win_w), min(min_h, win_h))


def on_window_closing():
    """Closing the window: cancels the first request, saves the open projects and then closes."""
    if State.close_ready or State.window is None:
        return True
    if not State.closing_started:
        State.closing_started = True
        threading.Thread(target=save_projects_then_close, daemon=True).start()
    return False


def save_projects_then_close():
    win = State.window
    done = threading.Event()
    try:
        if win.evaluate_js("typeof window.__samapSaveAll === 'function'"):
            win.evaluate_js("window.__samapSaveAll()", lambda _result: done.set())
            if not done.wait(10):
                print("Saving before closing took too long; closing anyway.")
    except Exception as err:
        print("Could not save before closing: %s" % err)
    State.close_ready = True
    try:
        win.destroy()
    except Exception:
        pass


def window_full(on):
    """The window of the app over the whole monitor, or back as it was. ok is False when the editor runs in a browser."""
    win = State.window
    if win is None:
        return {"ok": False}
    try:
        if on != State.window_full:
            if on:
                State.window_was_max = window_maximized(win)
            win.toggle_fullscreen()
            State.window_full = on
            if not on and State.window_was_max:
                win.maximize()
        return {"ok": True, "full": State.window_full}
    except Exception as err:
        print("The window did not change to the whole monitor: %s" % err)
        return {"ok": False}


def window_maximized(win):
    try:
        import ctypes
        return bool(ctypes.windll.user32.IsZoomed(int(win.native.Handle.ToInt64())))
    except Exception:
        return True


APP_USER_MODEL_ID = "samapstudio.pro"


def fix_taskbar_icon():
    """Taskbar icon. The editor uses its own AppUserModelID and, without a shortcut with that
    ID, the taskbar may show a generic cached icon. Writes the editor icon in all the
    places the taskbar looks at: window icon, class icon and the window relaunch properties
    (System.AppUserModel.RelaunchIconResource, with the ID, the command and the name)."""
    if not IS_WINDOWS:
        return
    try:
        import ctypes
        import uuid
        from ctypes import wintypes
        user32, shell32 = ctypes.windll.user32, ctypes.windll.shell32
        user32.SendMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
        user32.SetClassLongPtrW.argtypes = [wintypes.HWND, ctypes.c_int, ctypes.c_ssize_t]
        user32.SetClassLongPtrW.restype = ctypes.c_size_t
        user32.LoadImageW.argtypes = [wintypes.HINSTANCE, wintypes.LPCWSTR, wintypes.UINT, ctypes.c_int, ctypes.c_int, wintypes.UINT]
        user32.LoadImageW.restype = wintypes.HANDLE
        shell32.ExtractIconExW.argtypes = [wintypes.LPCWSTR, ctypes.c_int, ctypes.POINTER(wintypes.HICON), ctypes.POINTER(wintypes.HICON), wintypes.UINT]
        shell32.SHGetPropertyStoreForWindow.argtypes = [wintypes.HWND, ctypes.c_void_p, ctypes.POINTER(ctypes.c_void_p)]

        # Where the icon comes from: the executable itself (compiled version) or icon.ico (development)
        frozen = getattr(sys, "frozen", False)
        engine = os.path.abspath(sys.executable)
        icon_file = engine if frozen else os.path.join(APP_DIR, "icon.ico")
        if not os.path.isfile(icon_file):
            return
        launcher = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(engine))), "SA Map Studio.exe")
        relaunch = launcher if frozen and os.path.isfile(launcher) else engine
        if frozen:
            big, small = wintypes.HICON(), wintypes.HICON()
            shell32.ExtractIconExW(icon_file, 0, ctypes.byref(big), ctypes.byref(small), 1)
            big, small = big.value, small.value
        else:
            big = user32.LoadImageW(None, icon_file, 1, 256, 256, 0x10)
            small = user32.LoadImageW(None, icon_file, 1, 16, 16, 0x10)
        icon_res = icon_file + ",0"

        pid = os.getpid()
        hwnds = []
        enum_proc = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

        def collect(hwnd, _):
            owner = wintypes.DWORD()
            user32.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
            if owner.value == pid and user32.IsWindowVisible(hwnd):
                title = ctypes.create_unicode_buffer(256)
                user32.GetWindowTextW(hwnd, title, 256)
                if title.value.startswith("SA Map Studio"):
                    hwnds.append(hwnd)
            return True

        user32.EnumWindows(enum_proc(collect), 0)

        class GUID(ctypes.Structure):
            _fields_ = [("data", ctypes.c_ubyte * 16)]

        class PROPERTYKEY(ctypes.Structure):
            _fields_ = [("fmtid", GUID), ("pid", wintypes.DWORD)]

        class PROPVARIANT(ctypes.Structure):
            _fields_ = [("vt", ctypes.c_ushort), ("r1", ctypes.c_ushort), ("r2", ctypes.c_ushort), ("r3", ctypes.c_ushort),
                        ("pwsz", ctypes.c_wchar_p), ("pad", ctypes.c_void_p)]

        def guid(text):
            g = GUID()
            ctypes.memmove(g.data, uuid.UUID(text).bytes_le, 16)
            return g

        iid_store = guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99")
        fmt = guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3")  # System.AppUserModel.*
        values = [(5, APP_USER_MODEL_ID), (2, '"%s"' % relaunch), (4, "SA Map Studio"), (3, icon_res)]

        for hwnd in hwnds:
            if big:
                user32.SendMessageW(hwnd, 0x80, 1, big)        # WM_SETICON, ICON_BIG
                user32.SetClassLongPtrW(hwnd, -14, big)         # GCLP_HICON
            if small:
                user32.SendMessageW(hwnd, 0x80, 0, small)      # WM_SETICON, ICON_SMALL
                user32.SetClassLongPtrW(hwnd, -34, small)       # GCLP_HICONSM
            store = ctypes.c_void_p()
            if shell32.SHGetPropertyStoreForWindow(hwnd, ctypes.byref(iid_store), ctypes.byref(store)) != 0 or not store.value:
                continue
            vtbl = ctypes.cast(ctypes.cast(store, ctypes.POINTER(ctypes.c_void_p))[0], ctypes.POINTER(ctypes.c_void_p))
            set_value = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p, ctypes.POINTER(PROPERTYKEY), ctypes.POINTER(PROPVARIANT))(vtbl[6])
            commit = ctypes.WINFUNCTYPE(ctypes.c_long, ctypes.c_void_p)(vtbl[7])
            release = ctypes.WINFUNCTYPE(ctypes.c_ulong, ctypes.c_void_p)(vtbl[2])
            try:
                for key_pid, text in values:
                    key = PROPERTYKEY(fmt, key_pid)
                    var = PROPVARIANT(31, 0, 0, 0, text, None)  # VT_LPWSTR
                    set_value(store, ctypes.byref(key), ctypes.byref(var))
                commit(store)
            finally:
                release(store)
    except Exception as err:
        print("Could not set the taskbar icon: %s" % err)


def open_window(url, httpd):
    """Opens the editor in its own window (pywebview/WebView2) already maximized. Returns False if it cannot."""
    try:
        import webview  # pywebview
    except ImportError:
        return False
    try:
        try:
            webview.settings["ALLOW_DOWNLOADS"] = True
        except (AttributeError, TypeError):
            pass
        # Limits WebView2 memory use (a ceiling for V8 and for the cache; the page asks for the garbage collection itself, js/ui/memory.js)
        if "WEBVIEW2_USER_DATA_FOLDER" not in os.environ and WEBVIEW_DIR:
            os.environ["WEBVIEW2_USER_DATA_FOLDER"] = WEBVIEW_DIR
        if "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS" not in os.environ:
            os.environ["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"] = (
                "--js-flags=--max-old-space-size=512,--expose-gc "
                "--enable-precise-memory-info "
                "--disable-features=Translate,MediaRouter,OptimizationHints "
                "--enable-features=PointerLockOptions "
                "--disk-cache-size=104857600"
            )
        win_w, win_h, win_x, win_y, min_size = get_initial_window_geometry()
        State.window = webview.create_window("SA Map Studio", url,
                                             width=win_w, height=win_h,
                                             x=win_x, y=win_y,
                                             min_size=min_size,
                                             maximized=True,
                                             background_color="#1c2228", text_select=True)
        State.window.events.closing += on_window_closing
        State.window.events.shown += fix_taskbar_icon
        try:
            webview.start(private_mode=False, storage_path=WEBVIEW_DIR)
        except TypeError:  # old pywebview versions
            webview.start()
    except Exception as err:  # no WebView2 or another problem: falls back to the browser
        print("Own window unavailable (%s). Opening in the browser." % err)
        return False
    State.stopping = True
    httpd.shutdown()
    return True


def _version_tuple(v):
    return tuple(int("".join(c for c in p if c.isdigit()) or 0) for p in str(v or "0").split("."))


_ui_tables = {}


def _lang_file(name):
    """The interface js/lang/<name>.json (the server messages use the same translations)."""
    if name not in _ui_tables:
        _ui_tables[name] = {}
        dirs = [APP_DIR, COMPILE_SOURCES_DIR]
        if FROZEN:
            exe_folder = os.path.dirname(os.path.abspath(sys.executable))
            dirs += [exe_folder, os.path.join(exe_folder, "_internal")]
        for d in dirs:
            try:
                with open(os.path.join(d, "js", "lang", name + ".json"), encoding="utf-8") as f:
                    _ui_tables[name] = json.load(f)
                break
            except Exception:
                continue
    return _ui_tables[name]


def _ui_table(code):
    return _lang_file(code)


def windows_langs():
    """Main Windows language (GetUserDefaultUILanguage & 0x3FF) to the editor code, read from the
    "windows" field of js/lang/languages.json (the single list of languages)."""
    out = {}
    for lang in _lang_file("languages") or []:
        try:
            out[int(str(lang.get("windows")), 16)] = lang["code"]
        except (TypeError, ValueError, KeyError):
            continue
    return out


def ui_text(text, *args):
    """Windows dialog text in the editor language: the chosen one (config.json), otherwise the Windows one,
    otherwise English. Without a translation, it stays English and then Portuguese."""
    code = str(load_config().get("language") or "")
    if not code and IS_WINDOWS:
        try:
            import ctypes
            code = windows_langs().get(ctypes.windll.kernel32.GetUserDefaultUILanguage() & 0x3FF, "")
        except Exception:
            code = ""
    code = code if re.fullmatch(r"[a-z]{2,3}", code or "") else "en"
    if code != "pt":
        text = _ui_table(code).get(text) or _ui_table("en").get(text) or text
        if isinstance(text, dict):  # plural forms: the window uses the general form
            text = text.get("other") or ""
    return text.format(*args)


def version_compatible():
    """The folder keeps the newest version that has used it (config.json). An older version does not open
    in it, so projects and settings written by the newer one are not damaged. Otherwise, it saves this version."""
    stored = load_config().get("app_version") or ""
    if stored and _version_tuple(stored) > _version_tuple(VERSION):
        text = "\n\n".join((
            ui_text("Esta pasta já foi usada pela versão {0} do SA Map Studio, que é mais nova que esta ({1}).", stored, VERSION),
            ui_text("Uma versão antiga não abre numa pasta de versão mais nova, para não estragar os seus projetos e configurações."),
            ui_text("Use a versão {0} ou mais nova.", stored)))
        print(text)
        if IS_WINDOWS and "--no-browser" not in sys.argv:
            try:
                import ctypes
                ctypes.windll.user32.MessageBoxW(None, text, "SA Map Studio - " + ui_text("Versão incompatível"), 0x10 | 0x40000)
            except Exception:
                pass
        return False
    if stored != VERSION:
        update_config(app_version=VERSION)
    return True


_EDITOR_MUTEX_HANDLE = None


def single_instance():
    """One editor at a time: the mutex stays with this process until it closes (the launcher also checks it
    before updating). If one is already open, its window is brought to the front. False in that case."""
    global _EDITOR_MUTEX_HANDLE
    if not IS_WINDOWS:
        return True
    try:
        import ctypes
        k = ctypes.windll.kernel32
        k.CreateMutexW.restype = ctypes.c_void_p
        h = k.CreateMutexW(None, False, EDITOR_MUTEX)
        if h and k.GetLastError() == 183:  # ERROR_ALREADY_EXISTS
            k.CloseHandle(ctypes.c_void_p(h))
            u = ctypes.windll.user32
            hwnd = u.FindWindowW(None, "SA Map Studio")
            if hwnd:
                if u.IsIconic(hwnd):
                    u.ShowWindow(hwnd, 9)
                u.SetForegroundWindow(hwnd)
            else:
                u.MessageBoxW(None, ui_text("O SA Map Studio já está aberto."), "SA Map Studio", 0x40 | 0x40000)
            return False
        _EDITOR_MUTEX_HANDLE = h
    except Exception:
        pass
    return True


def main():
    if IS_WINDOWS:
        try:
            import ctypes
            ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID(APP_USER_MODEL_ID)
        except Exception:
            pass
    # Only the editor window counts as an instance (the --no-browser mode is the server alone, for tests)
    if "--no-browser" not in sys.argv and not single_instance():
        return
    setup_logging()
    os.makedirs(DATA_DIR, exist_ok=True)
    if not version_compatible():
        return

    ap = argparse.ArgumentParser(description="SA Map Studio - servidor local")
    ap.add_argument("--gta", help="GTA San Andreas folder")
    ap.add_argument("--port", type=int, default=None)
    ap.add_argument("--no-browser", action="store_true", help="opens neither the browser nor the window")
    ap.add_argument("--browser", "--navegador", dest="navegador", action="store_true", help="opens in the browser instead of the own window (--navegador is the old name)")
    args = ap.parse_args()

    close_orphan_test_server()
    if os.path.isdir(GAME_FILES):
        threading.Thread(target=game_test_leave, daemon=True).start()
    if "--no-browser" not in sys.argv:
        AI.forget()                           # (the link of an editor that did not close as it should)
    try:
        lib_migrate()
    except Exception as err:  # it never keeps the editor from opening; tried again at the next start
        print("Models: the migration stopped: %r" % err)
    update_examples()
    cfg = load_config()
    if cfg.get("gta_confirmed") and not cfg.get("seen_version"):
        State.seen_before = "?"
    inside_path = is_editor_inside_gta()
    if inside_path:
        State.gta_path = inside_path
        State.detected_gta = inside_path
        update_config(gta_path=inside_path, gta_confirmed=True)
    else:
        saved_gta = args.gta or cfg.get("gta_path") or ""
        gta_confirmed = cfg.get("gta_confirmed", False)
        if saved_gta and is_gta_dir(saved_gta) and gta_confirmed:
            State.gta_path = saved_gta
            State.detected_gta = saved_gta
        else:
            detected = detect_gta(saved_gta)
            State.detected_gta = detected or get_canonical_default_gta()
            State.gta_path = detected if is_gta_dir(detected) else ""

    if State.gta_path:
        threading.Thread(target=sp_live_sweep, daemon=True).start()  # what a test left when the editor was closed by force
    port = args.port or cfg.get("port") or 8777
    httpd = make_server(port)
    State.httpd = httpd
    # The animation previews most people open first are downloaded quietly in the background (a few seconds after the start)
    threading.Timer(6.0, lambda: AnimCacheManager.prefetch([tuple(x.split('/', 1)) for x in _ANIM_STARTER if '/' in x])).start()
    url = "http://127.0.0.1:%d/" % httpd.server_address[1]
    print("=" * 60)
    print(" SA Map Studio %s" % VERSION)
    print(" Address: %s" % url)
    print(" GTA folder: %s" % (State.gta_path or "(not found - choose it in the app)"))
    print(" Program folder: %s" % BASE_DIR)
    print("=" * 60)

    t = threading.Thread(target=serve_forever_safely, args=(httpd,), daemon=True)
    t.start()
    try:
        if not args.no_browser and not args.navegador and open_window(url, httpd):
            return
        if not args.no_browser:
            threading.Timer(0.8, lambda: webbrowser.open(url)).start()
            if FROZEN:  # no console to press Ctrl+C: closes along with the tab
                threading.Thread(target=watch_browser, args=(httpd,), daemon=True).start()
        print(" To close: Ctrl+C")
        while t.is_alive():
            t.join(0.5)
    except KeyboardInterrupt:
        print("\nServer stopped.")
        State.stopping = True
        httpd.shutdown()
    finally:
        AI.stop(ai_link.CLOSED)
        if not AI.stay:
            ai_programs.hush_all()
        game_test_leave()
        stop_test()
        sp_live_leave()
        httpd.server_close()


if __name__ == "__main__":
    main()
