# SPDX-License-Identifier: MPL-2.0
"""Checks the documentation: README.md and every .md file in docs/.

Warns about:
  - relative links (and images) whose file does not exist, and anchors (#section) that no heading of the target has;
  - each step of a **Path:** line that is not a text the interface shows in English;
  - each step that is an English text of en.json whose Portuguese key the code (index.html, js/, serve.py) no longer
    has: the label left the interface, and only en.json still knows it.

A step of a path is accepted when it is:
  - an English text of compile-sources/js/lang/en.json (a translation of the interface);
  - a text that stays the same in every language (compile-sources/i18n_same.txt), or a label of the interface that
    has no key in en.json because it is shown as it is (MapIcons, GangZones, 3DTexts...);
  - one of the places of the window (PLACES below), in any step;
  - in the first step only, what the user does first, starting with one of the words of ACTIONS ("Select a vehicle").

It also checks the rules of ai-rules.md that can be measured:
  - the "Version history" of the open version (VERSION of serve.py): items of HISTORY_ITEM_MAX characters at most,
    HISTORY_ITEMS_MAX items and HISTORY_CHARS_MAX characters in all;
  - the "Version history" of README.md and the CHANGELOG of about.js carry the same versions, dates and items;
  - the files the repository tracks (git ls-files): only ROOT_ALLOWED in the root, and names in lowercase out of the
    exceptions (README.md, LICENSE, the camelCase of .js modules, third-party folders of NAME_EXEMPT);
  - the files keep the line endings the repository has for them (git ls-files --eol);
  - the language files have LF line endings and no key with an optional plural such as "objeto(s)".

Only warnings: the build goes on (exit code 0). Run it from anywhere:  python -X utf8 compile-sources/docs_check.py
"""
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DOCS = os.path.join(ROOT, "docs")
EN_FILE = os.path.join(HERE, "js", "lang", "en.json")
SAME_FILE = os.path.join(HERE, "i18n_same.txt")
JS_DIR = os.path.join(HERE, "js")
INDEX = os.path.join(ROOT, "index.html")

# Places of the window a path can name (they are not labels of the interface)
PLACES = {"Top menu", "Left panel", "Right panel", "Inspector", "Map", "In game"}
# The first step of a path can say what the user does first
ACTIONS = ("Select ", "Click ", "Right-click ", "Double-click ", "Drag ", "Point at ", "Open ")

LINK = re.compile(r"!?\[(?:[^\[\]]|\[[^\]]*\])*\]\(\s*<?([^)\s>]+)>?(?:\s+\"[^\"]*\")?\s*\)")
HTML_LINK = re.compile(r"<(?:a|img)\b[^>]*?\b(?:href|src)\s*=\s*\"([^\"]+)\"", re.I)
HTML_ANCHOR = re.compile(r"<a\b[^>]*?\b(?:id|name)\s*=\s*\"([^\"]+)\"", re.I)
HEADING = re.compile(r"^(#{1,6})\s+(.+?)\s*#*\s*$")
FENCE = re.compile(r"^\s*(```|~~~)")
PATH_LINE = re.compile(r"^\s*(?:[-*]\s+)?\*\*Path:\*\*\s*(.+?)\s*\\?\s*$")

SERVE = os.path.join(ROOT, "serve.py")
ABOUT = os.path.join(JS_DIR, "ui", "about.js")
LANG_DIR = os.path.join(JS_DIR, "lang")
HISTORY_ITEM_MAX = 350
HISTORY_ITEMS_MAX = 20
HISTORY_CHARS_MAX = 5000
ROOT_ALLOWED = {".github", ".gitignore", "LICENSE", "README.md", "ai-rules.md", "build-clean.bat", "build.bat",
                "compile-sources", "docs", "favicon.svg", "icon.ico", "images", "index.html", "omp-server-source",
                "serve.py", "start.bat", "testing"}
# Third-party files keep their original names
NAME_EXEMPT = ("compile-sources/vendor/", "compile-sources/fonts/", "omp-server-source/")
HISTORY_HEAD = re.compile(r"^###\s+(\d+\.\d+\.\d+)\s+\S+\s+(\S+)\s*$")
# "objeto(s)", "ação(ões)", "item(ns)", "papel(is)"
OPTIONAL_PLURAL = re.compile(r"\w\((?:s|es|ões|ns|is|ãos|ães)\)")


def md_files():
    files = [os.path.join(ROOT, "README.md")]
    for dirpath, dirs, names in os.walk(DOCS):
        dirs.sort()
        files += [os.path.join(dirpath, n) for n in sorted(names) if n.lower().endswith(".md")]
    return [f for f in files if os.path.isfile(f)]


def text_lines(path):
    """The lines of a file with the fenced code blocks emptied (their links and headings are not real)."""
    with open(path, "r", encoding="utf-8") as f:
        lines = f.read().split("\n")
    out, fenced = [], False
    for line in lines:
        if FENCE.match(line):
            fenced = not fenced
            out.append("")
            continue
        out.append("" if fenced else line)
    return out


def strip_code(line):
    return re.sub(r"(`+)(?:(?!\1).)+?\1", "", line)


def slug(heading):
    """The anchor GitHub gives a heading."""
    text = re.sub(r"!?\[([^\]]*)\]\([^)]*\)", r"\1", heading)   # links -> their text
    text = re.sub(r"<[^>]+>", "", text)                          # html tags
    text = text.replace("`", "").replace("*", "")
    text = text.strip().lower()
    text = re.sub(r"[^\w\- ]", "", text)
    return text.replace(" ", "-")


_anchors = {}


def anchors(path):
    if path not in _anchors:
        found, seen = set(), {}
        for line in text_lines(path):
            m = HEADING.match(line)
            if m:
                base = slug(m.group(2))
                n = seen.get(base, 0)
                seen[base] = n + 1
                found.add(base if n == 0 else f"{base}-{n}")
            found.update(a.lower() for a in HTML_ANCHOR.findall(line))
        _anchors[path] = found
    return _anchors[path]


def check_links(path, warn):
    for no, line in enumerate(text_lines(path), 1):
        plain = strip_code(line)
        for target in LINK.findall(plain) + HTML_LINK.findall(plain):
            if re.match(r"^[a-z][a-z0-9+.-]*:", target, re.I):    # http:, https:, mailto:...
                continue
            file_part, _, anchor = target.partition("#")
            dest = path if not file_part else os.path.normpath(os.path.join(os.path.dirname(path), file_part.replace("%20", " ")))
            if file_part and not os.path.exists(dest):
                warn(path, no, f"broken link: {target}")
                continue
            if anchor and dest.lower().endswith(".md") and anchor.lower() not in anchors(dest):
                warn(path, no, f"broken anchor: {target}")


def interface_texts():
    """The texts the interface shows in English."""
    with open(EN_FILE, "r", encoding="utf-8") as f:
        en = json.load(f)
    texts, sources_of = set(), {}
    for key, value in en.items():
        if key.startswith("_"):
            continue
        if isinstance(value, dict):
            for k, v in value.items():
                if isinstance(v, str) and k != "count":
                    texts.add(v)
                    sources_of.setdefault(v, []).append(key)
        elif isinstance(value, str):
            texts.add(value)
            sources_of.setdefault(value, []).append(key)
    with open(SAME_FILE, "r", encoding="utf-8") as f:
        same = {line.strip() for line in f if line.strip() and not line.startswith("#")}
    # A text that is the same in both languages has no key to look for in the code
    for text in same:
        sources_of.pop(text, None)
    return texts | same, set(en), sources_of


_sources = None


def sources():
    """The code that shows the interface: index.html, the modules of js/ (not the vendor libraries nor the
    translations) and serve.py."""
    global _sources
    if _sources is None:
        parts = []
        for name in (INDEX, os.path.join(ROOT, "serve.py")):
            with open(name, "r", encoding="utf-8") as f:
                parts.append(f.read())
        for dirpath, dirs, names in os.walk(JS_DIR):
            dirs[:] = [d for d in dirs if d not in ("vendor", "lang")]
            for n in names:
                if n.endswith(".js"):
                    with open(os.path.join(dirpath, n), "r", encoding="utf-8") as f:
                        parts.append(f.read())
        _sources = "\n".join(parts)
    return _sources


def shown_as_is(step, keys):
    """A label of the interface that has no key in en.json: the page shows it as it is, also in English."""
    if step in keys:
        return False
    return any(f"{a}{step}{b}" in sources() for a, b in ((">", "<"), ("'", "'"), ('"', '"'), ("`", "`")))


def still_used(key):
    """Whether the code still has the Portuguese text of a key of en.json (a key with {0} by its fixed parts)."""
    code = sources()
    escaped = json.dumps(key, ensure_ascii=False)[1:-1]            # as a string of the code writes \n, \\ and \"
    if key in code or escaped in code or key.replace('"', '\\"') in code:
        return True
    parts = [p for p in re.split(r"\{\d+\}", key) if len(p.strip()) > 2]
    return bool(parts) and all(p in code for p in parts)


def check_paths(path, texts, keys, sources_of, warn):
    for no, line in enumerate(text_lines(path), 1):
        m = PATH_LINE.match(line)
        if not m:
            continue
        steps = [s.strip() for s in m.group(1).split(" > ")]
        for i, step in enumerate(steps):
            if step in PLACES:
                continue
            if step in texts:
                # A text of en.json whose Portuguese key the code no longer has: the label left the interface
                if step in sources_of and not any(still_used(k) for k in sources_of[step]):
                    warn(path, no, f"path step is no longer in the code of the interface: \"{step}\"")
                continue
            if i == 0 and step.startswith(ACTIONS):
                continue
            if shown_as_is(step, keys):
                continue
            warn(path, no, f"path step is not an English text of the interface: \"{step}\"")


def readme_history():
    """{version: (date, [(line number, item)])} of the "Version history" of README.md."""
    out, cur, inside = {}, None, False
    for no, line in enumerate(text_lines(os.path.join(ROOT, "README.md")), 1):
        if line.startswith("## "):
            inside = line.strip() == "## Version history"
            cur = None
            continue
        if not inside:
            continue
        m = HISTORY_HEAD.match(line)
        if m:
            cur = out.setdefault(m.group(1), (m.group(2), []))
        elif cur is not None and line.startswith("- "):
            cur[1].append((no, line[2:].strip()))
    return out


def about_history():
    """{version: (date, [item])} of the CHANGELOG of about.js."""
    with open(ABOUT, "r", encoding="utf-8") as f:
        src = f.read()
    start = src.find("const CHANGELOG = [")
    if start < 0:
        return {}
    out = {}
    entry = re.compile(r"version:\s*'([^']+)',\s*date:\s*'([^']+)',\s*items:\s*\[(.*?)\n\s*\]", re.S)
    for m in entry.finditer(src, start):
        items = [re.sub(r"\\(.)", r"\1", s) for s in re.findall(r"'((?:[^'\\\n]|\\.)*)'", m.group(3))]
        out[m.group(1)] = (m.group(2), items)
    return out


def tracked_files():
    """The files git tracks, or None when git is not there."""
    try:
        import subprocess
        res = subprocess.run(["git", "ls-files", "-z"], cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                             timeout=60)
    except (OSError, ValueError, Exception):
        return None
    if res.returncode != 0:
        return None
    return [p for p in res.stdout.decode("utf-8", "replace").split("\0") if p]


def changed_line_endings():
    """The tracked files whose line endings are not the ones of the last commit: a tool that rewrote the whole file (nothing without git)."""
    import subprocess
    try:
        out = subprocess.run(["git", "ls-files", "--eol"], cwd=ROOT, capture_output=True, timeout=30).stdout.decode("utf-8", "replace")
        auto = subprocess.run(["git", "config", "core.autocrlf"], cwd=ROOT, capture_output=True, timeout=30).stdout.decode("utf-8", "replace").strip()
    except (OSError, subprocess.SubprocessError):
        return []
    bad = []
    for line in out.splitlines():
        kinds, _, path = line.partition("\t")
        kinds = kinds.split()
        if len(kinds) < 2 or not path:
            continue
        kept, now = kinds[0][2:], kinds[1][2:]
        # (with core.autocrlf the copy on the disk is always CRLF: nothing to compare)
        if now == "mixed" and kept != "mixed" or (auto != "true" and {kept, now} == {"lf", "crlf"}):
            bad.append((path.strip('"'), kept, now))
    return bad


def check_rules(warn):
    readme = os.path.join(ROOT, "README.md")
    with open(SERVE, "r", encoding="utf-8") as f:
        m = re.search(r'^VERSION\s*=\s*"([^"]+)"', f.read(), re.M)
    version = m.group(1) if m else ""
    ours = readme_history()
    theirs = about_history()
    # The open version stays short: every change named, each in a few words
    if version in ours:
        items = ours[version][1]
        for no, item in items:
            if len(item) > HISTORY_ITEM_MAX:
                warn(readme, no, f"Version history {version}: item of {len(item)} characters, more than {HISTORY_ITEM_MAX}")
        total = sum(len(i) for _, i in items)
        first = items[0][0] if items else 1
        if len(items) > HISTORY_ITEMS_MAX:
            warn(readme, first, f"Version history {version}: {len(items)} items, more than {HISTORY_ITEMS_MAX}")
        if total > HISTORY_CHARS_MAX:
            warn(readme, first, f"Version history {version}: {total} characters, more than {HISTORY_CHARS_MAX}")
    elif version:
        warn(readme, 1, f"Version history: no section for the version {version} of serve.py")
    # README.md and about.js tell the same history
    for ver in sorted(set(ours) | set(theirs), key=lambda v: tuple(int(x) for x in v.split("."))):
        if ver not in theirs:
            warn(readme, ours[ver][1][0][0] if ours[ver][1] else 1, f"Version history {ver}: missing in the CHANGELOG of about.js")
            continue
        if ver not in ours:
            warn(ABOUT, 1, f"CHANGELOG {ver}: missing in the Version history of README.md")
            continue
        (d1, a), (d2, b) = ours[ver], theirs[ver]
        if d1 != d2:
            warn(readme, a[0][0] if a else 1, f"Version history {ver}: date {d1} in README.md, {d2} in about.js")
        texts = [i for _, i in a]
        if texts != b:
            diff = next((n for n in range(max(len(texts), len(b)))
                         if n >= len(texts) or n >= len(b) or texts[n] != b[n]), 0)
            no = a[diff][0] if diff < len(a) else (a[-1][0] if a else 1)
            warn(readme, no, f"Version history {ver}: item {diff + 1} differs from the CHANGELOG of about.js")
    # Files of the repository: a clean root and names in lowercase
    files = tracked_files()
    if files is not None:
        seen_root = set()
        for path in files:
            top = path.split("/", 1)[0]
            if top not in ROOT_ALLOWED and top not in seen_root:
                seen_root.add(top)
                warn(os.path.join(ROOT, top), 1, "a file in the root that is not a structural file of the project")
            if path.startswith(NAME_EXEMPT):
                continue
            parts = path.split("/")
            name = parts[-1]
            upper = [p for p in parts[:-1] if p != p.lower()]
            if name not in ("README.md", "LICENSE") and not name.endswith(".js") and name != name.lower():
                upper.append(name)
            if upper:
                warn(os.path.join(ROOT, path), 1, f"name with uppercase letters: {', '.join(upper)}")
    for path, kept, now in changed_line_endings():
        warn(os.path.join(ROOT, path), 1, f"line endings changed: {kept} in the repository, {now} in the file")
    # Language files: LF and no optional plural
    for name in sorted(os.listdir(LANG_DIR)):
        if not name.endswith(".json"):
            continue
        path = os.path.join(LANG_DIR, name)
        with open(path, "rb") as f:
            raw = f.read()
        if b"\r" in raw:
            warn(path, 1, "CRLF line endings: the language files use LF")
        if name == "en.json":
            for no, line in enumerate(raw.decode("utf-8").split("\n"), 1):
                key = re.match(r'\s*"((?:[^"\\]|\\.)*)"\s*:', line)
                if key and OPTIONAL_PLURAL.search(key.group(1)):
                    warn(path, no, f"optional plural in a text: \"{key.group(1)}\" (use plural())")


def main():
    if not os.path.isdir(DOCS):
        print("docs_check: the docs folder does not exist")
        return 0
    warnings = []

    def warn(path, no, msg):
        warnings.append(f"  {os.path.relpath(path, ROOT)}:{no}: {msg}")

    texts, keys, sources_of = interface_texts()
    files = md_files()
    for path in files:
        check_links(path, warn)
        check_paths(path, texts, keys, sources_of, warn)
    check_rules(warn)
    print(f"docs_check: {len(files)} files, {len(warnings)} warning(s)")
    for w in warnings:
        print(w)
    return 0


if __name__ == "__main__":
    sys.exit(main())
