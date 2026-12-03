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
    print(f"docs_check: {len(files)} files, {len(warnings)} warning(s)")
    for w in warnings:
        print(w)
    return 0


if __name__ == "__main__":
    sys.exit(main())
