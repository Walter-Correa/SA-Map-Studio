# SPDX-License-Identifier: MPL-2.0
"""The AI programs of this computer connected to the editor with one click (AI, in the top bar).

Claude Code keeps its own list, by its own command (ai_claude.py). The others read theirs from a file of the user: the editor puts there one entry with its
name, or takes it out, and leaves everything else as it was, with the comments and the order. The file is read again before it is replaced: if anything but
the entry of the editor would be different, nothing is written and the panel gives the configuration to paste by hand. A copy of the file as it was stays in
data/ai-backup. Only the standard library of Python 3.8 is used.
"""
import ctypes
import glob
import itertools
import json
import os
import re
import shutil
import subprocess
import threading

import ai_claude

NAME = ai_claude.NAME
WAIT = 1500                                   # s: how long the tool of the chat waits for the user, in the programs told to wait for it (ai_link.LONG_WAIT)
MOST = WAIT + 300                             # s: what they are told to wait for a tool
busy = threading.Lock()


class NotPlain(ValueError):
    """The file is not what it should be, and stays as it is."""


# ---------------------------------------------------------------------------  JSON with comments, changed in one place only

class _Text:
    """The places of the parts of a JSON text, which may have comments and commas left over."""

    def __init__(self, text):
        self.t = text

    def skip(self, i):
        t = self.t
        while i < len(t):
            if t[i] in " \t\r\n\ufeff":
                i += 1
            elif t.startswith("//", i):
                end = t.find("\n", i)
                i = len(t) if end < 0 else end
            elif t.startswith("/*", i):
                end = t.find("*/", i + 2)
                if end < 0:
                    raise NotPlain("a comment does not end")
                i = end + 2
            else:
                break
        return i

    def string(self, i):
        """The end of the text that begins at i."""
        t, k = self.t, i + 1
        while k < len(t) and t[k] != '"':
            k += 2 if t[k] == "\\" else 1
        if k >= len(t):
            raise NotPlain("a text does not end")
        return k + 1

    def value(self, i):
        """Where the value that begins at i ends."""
        t = self.t
        if i >= len(t):
            raise NotPlain("a value is missing")
        if t[i] == '"':
            return self.string(i)
        if t[i] == "{":
            return self.members(i)[1] + 1
        if t[i] == "[":
            i = self.skip(i + 1)
            while i < len(t) and t[i] != "]":
                i = self.skip(self.value(i))
                if i < len(t) and t[i] == ",":
                    i = self.skip(i + 1)
                elif i < len(t) and t[i] != "]":
                    raise NotPlain("a list is not right")
            if i >= len(t):
                raise NotPlain("a list does not end")
            return i + 1
        m = re.compile(r"[-+.\w]+").match(t, i)
        if not m:
            raise NotPlain("there is something else where a value goes")
        return m.end()

    def members(self, i):
        """The members of the object that begins at i, [(key, start of the key, start of the value, end of the value, is there a comma after it?)], and where it closes."""
        t, out = self.t, []
        if i >= len(t) or t[i] != "{":
            raise NotPlain("there is no object where one goes")
        i = self.skip(i + 1)
        while i < len(t) and t[i] != "}":
            if t[i] != '"':
                raise NotPlain("a name is not right")
            end = self.string(i)
            key, colon = json.loads(t[i:end]), self.skip(end)
            if colon >= len(t) or t[colon] != ":":
                raise NotPlain("a name has no value")
            at = self.skip(colon + 1)
            stop = self.value(at)
            nxt = self.skip(stop)
            comma = nxt < len(t) and t[nxt] == ","
            out.append((key, i, at, stop, comma))
            i = self.skip(nxt + 1) if comma else nxt
            if not comma and i < len(t) and t[i] != "}":
                raise NotPlain("a comma is missing")
        if i >= len(t):
            raise NotPlain("an object does not end")
        return out, i


def parse(text):
    """What a JSON text with comments and commas left over says."""
    s, out, i = _Text(text), [], 0
    while i < len(text):
        if text[i] == '"':
            end = s.string(i)
            out.append(text[i:end])
            i = end
        elif text.startswith(("//", "/*"), i) or text[i] == "\ufeff":
            i = s.skip(i)
        elif text[i] == "," and text[s.skip(i + 1):s.skip(i + 1) + 1] in ("}", "]"):
            i += 1
        else:
            out.append(text[i])
            i += 1
    return json.loads("".join(out)) if "".join(out).strip() else {}


def put(text, path, value):
    """The text with value at this path of keys, and nothing else changed. value None: without it."""
    s = _Text(text)
    if not text.strip("\ufeff \t\r\n"):
        for k in reversed(path):
            value = {k: value}
        return json.dumps(value, indent=2, ensure_ascii=False) + "\n"
    nl, at = "\r\n" if "\r\n" in text else "\n", s.skip(0)
    for deep, key in enumerate(path):
        members, close = s.members(at)
        line = text[text.rfind("\n", 0, at) + 1:at]
        base = re.match(r"[ \t]*", line).group(0)                             # the indentation of the line this object begins in
        inside = re.match(r"[ \t]*", text[text.rfind("\n", 0, members[0][1]) + 1:]).group(0) if members and "\n" in text[at:members[0][1]] else ""
        step = inside if len(inside) > len(base) else base + "  "
        found = next((m for m in members if m[0] == key), None)
        if found and deep < len(path) - 1:
            at = found[2]
            continue
        if value is None:
            if not found:
                return text
            i = members.index(found)
            if i + 1 < len(members):
                return text[:found[1]] + text[members[i + 1][1]:]
            return text[:members[i - 1][3]] + text[found[3]:] if i else text[:found[1]].rstrip(" \t\r\n") + text[found[3]:]
        for k in reversed(path[deep + 1:]):
            value = {k: value}
        one = json.dumps(value, indent=step[len(base):] or "  ", ensure_ascii=False).replace("\n", nl + step)
        if found:
            return text[:found[2]] + one + text[found[3]:]
        entry = nl + step + json.dumps(key) + ": " + one
        if not members:
            return text[:at + 1] + entry + nl + base + text[close:]
        last = members[-1]
        if last[4]:                                                              # (a comma was left there already)
            comma = s.skip(last[3])
            return text[:comma + 1] + entry + text[comma + 1:]
        return text[:last[3]] + "," + entry + text[last[3]:]
    return text


# ---------------------------------------------------------------------------  the list of Codex (TOML): the table of the editor, written and taken out whole

_NAME = r'(?:%s|"%s"|\'%s\')' % ((re.escape(NAME),) * 3)
_HEAD = r"\[\s*mcp_servers\s*\.\s*" + _NAME + r"\s*"
_STRING = r'"(?:[^"\\\n]|\\.)*"|\'[^\'\n]*\''
# Comments and texts, in the order they come: a text of several lines may have anything in it, also what looks like a table
_WORDS = re.compile(r'#[^\n]*|"""(?:\\.|[^\\])*?"""|\'\'\'.*?\'\'\'|' + _STRING, re.S)
# The entry of the editor in a form it does not write, but somebody may have: mcp_servers.sa-map-studio = { ... }, or a line of [mcp_servers]
_OTHER = re.compile(r"(?m)^[ \t]*mcp_servers\s*(?:=|\.\s*" + _NAME + r"\s*[.=])|^[ \t]*\[\s*mcp_servers\s*\][^\n]*\n(?:(?![ \t]*\[)[^\n]*\n)*?[ \t]*" + _NAME + r"\s*[.=]")


def _bare(text):
    """The text with the inside of its texts of several lines blank, and every place the same."""
    def blank(m):
        x = m.group(0)
        return x[:3] + re.sub(r"[^\n]", " ", x[3:-3]) + x[-3:] if x[:3] in ('"' * 3, "'" * 3) else x
    return _WORDS.sub(blank, text)


def _toml_span(text):
    """Where the table of the editor begins and ends, with the tables inside it; None: there is none. The comments after its last line are of what comes next."""
    text = _bare(text)
    head = re.search(r"(?m)^[ \t]*" + _HEAD + r"\][^\n]*\n?", text)
    if not head:
        return None
    end = limit = head.end()
    for line in re.finditer(r"(?m)^[^\n]*\n?", text[limit:]):
        what = line.group(0).strip()
        if what[:1] == "[" and not re.match(_HEAD + r"\.", what):
            break
        if what and what[0] != "#":
            end = limit + line.end()
    return head.start(), end


def _toml_text(token):
    return token[1:-1] if token[0] == "'" else json.loads(token)


def toml_entry(text):
    span = _toml_span(text)
    if not span:
        return ["?"] if _OTHER.search(_bare(text)) and NAME in text else None
    body = text[span[0]:span[1]]
    try:
        command = re.search(r"(?m)^\s*command\s*=\s*(" + _STRING + ")", body).group(1)
        args = re.search(r"(?m)^\s*args\s*=\s*\[((?:\s|,|#[^\n]*|" + _STRING + r")*)\]", body).group(1)
        return [_toml_text(x) for x in [command] + [m.group(0) for m in re.finditer(r"#[^\n]*|" + _STRING, args) if m.group(0)[0] != "#"]]
    except (AttributeError, ValueError):
        return ["?"]


def toml_put(text, command):
    """command None: without the table of the editor."""
    nl, span = "\r\n" if "\r\n" in text else "\n", _toml_span(text)
    if span:
        text = text[:span[0]].rstrip("\r\n \t") + (nl if text[:span[0]].strip() else "") + (nl if text[:span[0]].strip() and text[span[1]:].strip() else "") + text[span[1]:].lstrip("\r\n")
    if _OTHER.search(_bare(text)) or re.search(r"(?m)^[ \t]*" + _HEAD + r"[.\]]", _bare(text)):
        raise NotPlain("the servers are written in another way")
    if command is None:
        return text
    entry = ["[mcp_servers.%s]" % NAME, "command = " + json.dumps(command[0], ensure_ascii=False), "args = " + json.dumps(command[1:], ensure_ascii=False), "tool_timeout_sec = %d" % MOST]
    return (text.rstrip("\r\n \t") + nl + nl if text.strip() else "") + nl.join(entry) + nl


# ---------------------------------------------------------------------------  the programs

def _home(*p):
    return os.path.join(os.path.expanduser("~"), *p)


def _env(name, *p):
    return os.path.join(os.environ.get(name) or _home("AppData", "Local" if name == "LOCALAPPDATA" else "Roaming"), *p)


def _claude_app():
    """The list of the Claude app: its installers keep it in places of their own."""
    return _first(*[os.path.join(d, "claude_desktop_config.json") for d in glob.glob(_env("LOCALAPPDATA", "Claude-Data", "claude_*")) + glob.glob(_env("LOCALAPPDATA", "Packages", "Claude_*", "LocalCache", "Roaming", "Claude"))]
                  + [_env("APPDATA", "Claude", "claude_desktop_config.json")])


def _codex_file():
    return os.path.join(os.environ.get("CODEX_HOME") or _home(".codex"), "config.toml")


def _first(*paths):
    return next((p for p in paths if os.path.exists(p)), paths[0])


# id, name, the file of the list, where in it the servers are, what the entry of the editor says besides the program and its arguments, the folders or files
# that show the program is in this computer, its command in a terminal, and whether it is told to wait for as long as the user takes to write in the chat
PROGRAMS = [
    {"id": "claude-app", "title": "Claude Desktop", "file": _claude_app, "root": ("mcpServers",), "here": lambda: [_claude_app(), _env("LOCALAPPDATA", "AnthropicClaude", "claude.exe")], "again": True},
    {"id": "codex", "title": "Codex", "file": _codex_file, "toml": True, "here": lambda: [os.path.dirname(_codex_file())], "again": True, "long": True},
    {"id": "antigravity", "title": "Antigravity", "file": lambda: _first(_home(".gemini", "config", "mcp_config.json"), _home(".gemini", "antigravity", "mcp_config.json")), "root": ("mcpServers",),
     "more": {"timeoutSeconds": MOST}, "here": lambda: [_env("LOCALAPPDATA", "Programs", "Antigravity"), _home(".gemini", "antigravity")], "again": True, "long": True},
    {"id": "gemini", "title": "Gemini CLI", "file": lambda: _home(".gemini", "settings.json"), "root": ("mcpServers",), "more": {"timeout": MOST * 1000}, "here": lambda: [_home(".gemini", "settings.json"), _env("APPDATA", "npm", "gemini.cmd")], "long": True},
    {"id": "cursor", "title": "Cursor", "file": lambda: _home(".cursor", "mcp.json"), "root": ("mcpServers",), "here": lambda: [_home(".cursor"), _env("LOCALAPPDATA", "Programs", "cursor")]},
    {"id": "vscode", "title": "VS Code", "file": lambda: _env("APPDATA", "Code", "User", "mcp.json"), "root": ("servers",), "first": {"type": "stdio"}, "here": lambda: [_env("APPDATA", "Code", "User")]},
    {"id": "copilot", "title": "GitHub Copilot CLI", "file": lambda: os.path.join(os.environ.get("COPILOT_HOME") or _home(".copilot"), "mcp-config.json"), "root": ("mcpServers",), "first": {"type": "local"}, "more": {"tools": ["*"]},
     "here": lambda: [os.environ.get("COPILOT_HOME") or _home(".copilot")]},
    {"id": "windsurf", "title": "Windsurf", "file": lambda: _first(_env("APPDATA", "devin", "mcp_config.json"), _home(".codeium", "windsurf", "mcp_config.json")) if os.path.isdir(_env("APPDATA", "devin")) else _home(".codeium", "windsurf", "mcp_config.json"),
     "root": ("mcpServers",), "here": lambda: [_env("APPDATA", "devin"), _home(".codeium", "windsurf")], "again": True},
    {"id": "lmstudio", "title": "LM Studio", "file": lambda: _home(".lmstudio", "mcp.json"), "root": ("mcpServers",), "here": lambda: [_home(".lmstudio")]},
    {"id": "cline", "title": "Cline", "file": lambda: _first(_env("APPDATA", "Code", "User", "globalStorage", "saoudrizwan.claude-dev", "settings", "cline_mcp_settings.json"), _home(".cline", "data", "settings", "cline_mcp_settings.json")),
     "root": ("mcpServers",), "here": lambda: [_env("APPDATA", "Code", "User", "globalStorage", "saoudrizwan.claude-dev"), _home(".cline")]},
    {"id": "junie", "title": "Junie", "file": lambda: _home(".junie", "mcp", "mcp.json"), "root": ("mcpServers",), "more": {"timeout": MOST * 1000}, "here": lambda: [_home(".junie")], "long": True},
    {"id": "zed", "title": "Zed", "file": lambda: _env("APPDATA", "Zed", "settings.json"), "root": ("context_servers",), "here": lambda: [_env("APPDATA", "Zed")]},
]
BY_ID = {p["id"]: p for p in PROGRAMS}


def _codex():
    """The program of Codex in a terminal: the installed one, else the one the app keeps for the user."""
    inside = glob.glob(_env("LOCALAPPDATA", "OpenAI", "Codex", "bin", "*", "codex.exe"))
    return shutil.which("codex") or (max(inside, key=os.path.getmtime) if inside else None)


# How a conversation begins in a terminal with its first message: [program, arguments...], or None when the program is not in this computer. The tools of the
# editor are allowed by the click (they only make proposals); each program goes on asking the user about everything else
TALKS = {
    "claude-code": lambda text: [ai_claude.installed(), text, "--allowedTools", "mcp__%s__*" % NAME] if ai_claude.installed() else None,
    "codex": lambda text: [_codex(), text] if _codex() else None,
    "gemini": lambda text: [shutil.which("gemini"), "-i", text] if shutil.which("gemini") else None,
    "copilot": lambda text: [shutil.which("copilot"), "-i", text] if shutil.which("copilot") else None,
}


def _here(p):
    return any(os.path.exists(x) for x in p["here"]())


def _command(p, command):
    return list(command) + (["--wait=%d" % WAIT] if p.get("long") else [])


def _read(path):
    try:
        with open(path, "rb") as f:
            return f.read().decode("utf-8")
    except FileNotFoundError:
        return ""
    except UnicodeDecodeError:
        raise NotPlain("the file is not in UTF-8")


def _entry(p, text):
    if p.get("toml"):
        return toml_entry(text)
    d = parse(text)
    for k in p["root"] + (NAME,):
        d = d.get(k) if isinstance(d, dict) else None
    return [str(d.get("command"))] + [str(a) for a in d.get("args") or []] if isinstance(d, dict) else None


def _link(p, command):
    """"yes": it opens this editor; "other": another copy of the editor, or one that is no longer there; "no": it does not know the editor."""
    try:
        now = _entry(p, _read(p["file"]()))
    except (OSError, ValueError, TypeError):
        return "no"
    return "no" if not now else "yes" if ai_claude._same(now, _command(p, command)) else "other"


def state(command):
    """The AI programs of this computer: [{ id, title, link, open: can the editor open a conversation in it?, again: must it be opened again to see the editor? }]"""
    c = ai_claude.state(command)
    out = [{"id": "claude-code", "title": "Claude Code", "link": c["link"], "open": c["terminal"], "app": c["app"], "again": False}] if c["found"] or c["link"] == "yes" else []
    for p in PROGRAMS:
        if _here(p):
            out.append({"id": p["id"], "title": p["title"], "link": _link(p, command), "open": bool(p["id"] in TALKS and TALKS[p["id"]]("")), "app": False, "again": bool(p.get("again"))})
    return out


def _change(p, command, base):
    """Writes the entry of the editor in the list of a program, or takes it out (command None)."""
    path = p["file"]()
    if os.path.islink(path):
        path = os.path.realpath(path)
    old = _read(path)
    if p.get("toml"):
        new = toml_put(old, command and _command(p, command))
        a, b = _toml_span(old), _toml_span(new)
        rest = lambda t, s: re.sub(r"\s+", " ", t[:s[0]] + "\n" + t[s[1]:] if s else t).strip()
        if rest(old, a) != rest(new, b):
            raise NotPlain("more than the editor would change")
    else:
        entry = None
        if command:
            line = _command(p, command)
            entry = {**p.get("first", {}), "command": line[0], "args": line[1:], **p.get("more", {})}
        new = put(old, p["root"] + (NAME,), entry)
        want = parse(old)
        if not isinstance(want, dict):
            raise NotPlain("the file is not a list of settings")
        d = want
        for k in p["root"]:
            if k not in d and entry is None:
                return
            d = d.setdefault(k, {})
        if entry is None:
            d.pop(NAME, None)
        else:
            d[NAME] = entry
        if parse(new) != want:
            raise NotPlain("more than the editor would change")
    if new == old:
        return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if old:
        keep = os.path.join(base, "data", "ai-backup", p["id"] + "-" + os.path.basename(path))
        if not os.path.exists(keep):          # (how it was before the editor)
            os.makedirs(os.path.dirname(keep), exist_ok=True)
            with open(keep, "wb") as f:
                f.write(old.encode("utf-8"))
    tmp = path + ".sa-map-studio.tmp"
    try:
        with open(tmp, "wb") as f:
            f.write(new.encode("utf-8"))
        if _read(path) != old:
            raise NotPlain("the program wrote its file at the same time")
        os.replace(tmp, path)
    finally:
        if os.path.exists(tmp):
            os.remove(tmp)


def connect(which, command, base):
    """Gives { list, error, detail }. error: "missing", "start" (the link does not open), "failed" or ""."""
    if which == "claude-code":
        res = ai_claude.connect(command)
        return {"list": state(command), "error": res.get("error", ""), "detail": res.get("detail", "")}
    p = BY_ID.get(which)
    if not p or not _here(p):
        return {"list": state(command), "error": "missing", "detail": ""}
    if not ai_claude.answers(command):
        return {"list": state(command), "error": "start", "detail": ""}
    return _do(p, command, command, base)


def disconnect(which, command, base):
    if which == "claude-code":
        res = ai_claude.disconnect(command)
        return {"list": state(command), "error": res.get("error", ""), "detail": res.get("detail", "")}
    p = BY_ID.get(which)
    return _do(p, None, command, base) if p else {"list": state(command), "error": "missing", "detail": ""}


def _do(p, want, command, base):
    error, detail = "", ""
    with busy:
        try:
            _change(p, want, base)
        except (OSError, ValueError, TypeError, AttributeError) as e:
            print("The list of %s was not changed: %s" % (p["title"], e))
            error, detail = "failed", str(e)[:200] if isinstance(e, OSError) else ""        # (Windows says it in the language of the user)
    return {"list": state(command), "error": error, "detail": detail}


def talk(which, text, base, low=False):
    """Opens a conversation that begins with this text in an AI program, for the chat of the editor: in a window of its own, in an empty folder of the editor.
    low: the window goes to the taskbar, out of the way of the map (the user already saw it, and what it asks the first time). Gives its number, for hush
    (0: it did not open)"""
    line = TALKS[which](re.sub(r'[\r\n"%&|<>^]+', " ", str(text))[:600]) if which in TALKS else None
    if not line:
        return 0
    folder = os.path.join(base, "data", "ai-chat")
    os.makedirs(folder, exist_ok=True)
    if line[0].lower().endswith((".cmd", ".bat")):
        line = " ".join('"%s"' % a for a in line)
    how = subprocess.STARTUPINFO()
    how.dwFlags, how.wShowWindow = subprocess.STARTF_USESHOWWINDOW, 7 if low else 1
    try:
        p = subprocess.Popen(line, cwd=folder, startupinfo=how, creationflags=subprocess.CREATE_NEW_CONSOLE)
    except OSError:
        return 0
    with busy:
        for n in [n for n, (old, _) in _open.items() if old.poll() is not None]:
            _kernel.CloseHandle(_open.pop(n)[1])
        n = next(_numbers)
        _open[n] = (p, _job(p))
        return n


_open = {}                                    # the conversations the editor opened: number -> (process, the job of Windows with it and all it starts)
_numbers = itertools.count(1)
_kernel = ctypes.WinDLL("kernel32")
_kernel.CreateJobObjectW.restype = ctypes.c_void_p
_kernel.CreateJobObjectW.argtypes = [ctypes.c_void_p, ctypes.c_wchar_p]
_kernel.AssignProcessToJobObject.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
_kernel.TerminateJobObject.argtypes = [ctypes.c_void_p, ctypes.c_uint]
_kernel.CloseHandle.argtypes = [ctypes.c_void_p]


def _job(p):
    job = _kernel.CreateJobObjectW(None, None)
    _kernel.AssignProcessToJobObject(job, int(p._handle))
    return job


def hush(n):
    """Closes a conversation the editor opened, with what it started (the program that links it to the editor). Nothing else is ever closed."""
    with busy:
        p, job = _open.pop(n, (None, None))
    if not p:
        return False
    if p.poll() is None:
        _kernel.TerminateJobObject(job, 0)                    # (it ends as if by itself: the window of the terminal goes away too)
    _kernel.CloseHandle(job)
    return True


def hush_all():
    """The editor is closing: the conversations it opened close with it."""
    for n in list(_open):
        hush(n)
