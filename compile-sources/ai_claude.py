# SPDX-License-Identifier: MPL-2.0
"""Claude Code connected to the editor with one click (AI, in the top bar).

What the user would do in a terminal is done here: Claude Code is found in this computer and asked, by its own command (`claude mcp add`), to keep
the editor in the list of its user. The file of that list is only read, and of it only the line of the editor. Nothing here talks to the AI or
uses the plan of the user. Only the standard library of Python 3.8 is used.
"""
import glob
import json
import os
import shutil
import subprocess
import tempfile
import threading

NAME = "sa-map-studio"
RUN_WAIT = 90            # s: a command of Claude Code that takes longer is given up
START_WAIT = 20          # s: for the link program to answer
busy = threading.Lock()  # one click at a time


def installed():
    """The Claude Code of the terminal, installed for the user. None: there is none."""
    home, roaming = os.path.expanduser("~"), os.environ.get("APPDATA") or ""
    for p in (shutil.which("claude"), os.path.join(home, ".local", "bin", "claude.exe"), os.path.join(roaming, "npm", "claude.cmd")):
        if p and os.path.isfile(p):
            return p
    return None


def app():
    """What opens the Claude app, as the Start menu does; None: it is not in this computer."""
    local = os.environ.get("LOCALAPPDATA") or ""
    old = os.path.join(local, "AnthropicClaude", "claude.exe")
    for p in glob.glob(os.path.join(local, "Packages", "Claude_*")) if local else ():
        return ["explorer.exe", "shell:AppsFolder\\%s!Claude" % os.path.basename(p)]
    return [old] if local and os.path.isfile(old) else None


def find():
    """The program of Claude Code: the installed one, else the one that comes inside the Claude app. None: it is not in this computer."""
    if installed():
        return installed()
    local, roaming, inside = os.environ.get("LOCALAPPDATA") or "", os.environ.get("APPDATA") or "", []
    for base in ([os.path.join(roaming, "Claude")] if roaming else []) + ([os.path.join(local, "Claude-Data", "*"), os.path.join(local, "Packages", "Claude_*", "LocalCache", "Roaming", "Claude")] if local else []):
        for deep in (("*",), ("*", "*")):
            inside += glob.glob(os.path.join(base, "claude-code", *deep, "claude.exe"))
    return max(inside, key=os.path.getmtime) if inside else None


def registered():
    """What Claude Code starts for the editor, as [program, arguments...]; None when the editor is not in its list."""
    try:
        with open(os.path.join(os.environ.get("CLAUDE_CONFIG_DIR") or os.path.expanduser("~"), ".claude.json"), encoding="utf-8") as f:
            d = json.load(f)["mcpServers"][NAME]
        return [str(d["command"])] + [str(a) for a in d.get("args") or []]
    except (OSError, ValueError, KeyError, TypeError):
        return None


def _same(a, b):
    return len(a) == len(b) and all(os.path.normcase(os.path.normpath(x)) == os.path.normcase(os.path.normpath(y)) for x, y in zip(a, b))


def state(command):
    """link: "yes" (it opens this editor), "other" (it opens another copy of the editor, or one that is no longer there) or "no"."""
    now = registered()
    return {"found": bool(find()), "link": "no" if not now else "yes" if _same(now, command) else "other", "app": bool(app()), "terminal": bool(installed())}


def open_app():
    try:
        subprocess.Popen(app())
        return True
    except (OSError, TypeError):
        return False


def _run(program, args):
    """Runs a command of Claude Code out of sight. Gives what it wrote when it fails, or None."""
    line = [program] + args
    if program.lower().endswith((".cmd", ".bat")):
        line = " ".join('"%s"' % a for a in line)            # (these pass by the command prompt, where a "&" out of quotes would end the command)
    hidden = 0x08000000 if os.name == "nt" else 0
    # (what it writes goes to a file: a pipe would be held by what it opened, and the wait would not end with it)
    with tempfile.TemporaryFile() as out:
        try:
            p = subprocess.Popen(line, stdin=subprocess.DEVNULL, stdout=out, stderr=subprocess.STDOUT, cwd=os.path.expanduser("~"), creationflags=hidden)
        except OSError as e:
            return str(e)[:300]
        try:
            code = p.wait(RUN_WAIT)
        except subprocess.TimeoutExpired as e:
            if os.name == "nt":
                subprocess.run(["taskkill", "/T", "/F", "/PID", str(p.pid)], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=hidden)
            p.kill()
            return str(e)[:300]
        out.seek(0)
        return None if code == 0 else (out.read().decode("utf-8", "replace").strip()[-300:] or "exit code %d" % code)


def answers(command):
    """Does the program Claude Code will start open and speak? (an antivirus may stop it)"""
    try:
        p = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, creationflags=0x08000000 if os.name == "nt" else 0)
    except OSError:
        return False
    end = threading.Timer(START_WAIT, p.kill)
    end.start()
    try:
        out = p.communicate(b'{"jsonrpc":"2.0","id":1,"method":"ping"}\n')[0]
        return json.loads(out.decode("utf-8")).get("id") == 1
    except (OSError, ValueError, AttributeError):
        return False
    finally:
        end.cancel()


def connect(command):
    """Puts this editor in the list of Claude Code. Gives the state, with error: "missing", "start" or "failed" (and detail) when it did not work."""
    with busy:
        program = find()
        if not program:
            return {**state(command), "error": "missing"}
        if not answers(command):
            return {**state(command), "error": "start"}
        now, bad = registered(), None
        if not now or not _same(now, command):
            if now:
                bad = _run(program, ["mcp", "remove", "--scope", "user", NAME])
            fault = _run(program, ["mcp", "add", "--scope", "user", NAME, "--"] + list(command))
            if fault and now and not registered():
                _run(program, ["mcp", "add", "--scope", "user", NAME, "--"] + list(now))       # (the list stays as it was)
            bad = fault or bad
        res = state(command)
        return res if res["link"] == "yes" else {**res, "error": "failed", "detail": bad or ""}


def disconnect(command):
    """Takes the editor out of the list of Claude Code."""
    with busy:
        program, bad = find(), None
        if program and registered():
            bad = _run(program, ["mcp", "remove", "--scope", "user", NAME])
        res = state(command)
        return res if res["link"] == "no" else {**res, "error": "failed" if program else "missing", "detail": bad or ""}
