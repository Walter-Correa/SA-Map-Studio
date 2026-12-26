# SPDX-License-Identifier: MPL-2.0
"""What the AI made and the user did not answer yet (AI, in the top bar), kept on disk: it comes back when its project is opened again, also after the
editor closed in the middle of it. The page (js/ai/keep.js) writes it as it grows, and takes it away when the user accepts or refuses it.

Each project has one folder, data/ai-drafts/<mp|sp>/<project>, with draft.json and the files of the own models of the draft. Only the standard library of
Python 3.8 is used.
"""
import json
import os
import re
import shutil
import threading
import time

from ai_link import insist, whole_text

DAYS = 60                                     # one nobody came back to in this time goes away
MODEL = re.compile(r"[0-9a-f]{16}\.(?:dff|txd|col)")


class Drafts:
    def __init__(self, base_dir, safe_name):
        self.base = os.path.join(base_dir, "data", "ai-drafts")
        self.safe = safe_name
        self.lock = threading.Lock()

    def folder(self, mode, name):
        return os.path.join(self.base, "sp" if mode == "sp" else "mp", self.safe(str(name)).rstrip(" ."))      # (Windows drops these at the end of a folder)

    def keep(self, mode, name, draft):
        """Writes the draft of a project. The files of its models came before (put): the ones it does not name anymore go away."""
        d = self.folder(mode, name)
        used = {"%s.%s" % (m.get("code"), k) for m in draft.get("models") or [] for k in m.get("files") or []}
        with self.lock:
            os.makedirs(d, exist_ok=True)
            tmp = os.path.join(d, "draft.tmp")
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(whole_text(draft), f, ensure_ascii=False)
            insist(lambda: os.replace(tmp, os.path.join(d, "draft.json")))
            self._sweep()                     # (after it: an old one that goes on now is new again)
            for n in os.listdir(d):
                if MODEL.fullmatch(n) and n not in used:
                    os.remove(os.path.join(d, n))

    def take(self, mode, name):
        """The draft of a project (None: there is none, or it cannot be read). It stays on disk until the page drops it."""
        try:
            with open(os.path.join(self.folder(mode, name), "draft.json"), encoding="utf-8") as f:
                draft = json.load(f)
        except (OSError, ValueError):
            return None
        return draft if isinstance(draft, dict) and isinstance(draft.get("steps"), list) else None

    def move(self, mode, old, new):
        """The project got another name: its draft goes with it."""
        a, b = self.folder(mode, old), self.folder(mode, new)
        with self.lock:
            if os.path.normcase(a) == os.path.normcase(b) or not os.path.isdir(a):
                return
            shutil.rmtree(b, ignore_errors=True)
            insist(lambda: os.rename(a, b))

    def drop(self, mode, name):
        with self.lock:
            shutil.rmtree(self.folder(mode, name), ignore_errors=True)

    def path(self, mode, name, model):
        """Where a file of a model of the draft is ("": that is not one)."""
        return os.path.join(self.folder(mode, name), str(model)) if MODEL.fullmatch(str(model)) else ""

    def put(self, mode, name, model, data):
        path = self.path(mode, name, model)
        if not path or not data:
            return False
        with self.lock:
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path + ".tmp", "wb") as f:
                f.write(data)
            insist(lambda: os.replace(path + ".tmp", path))
        return True

    def _sweep(self):
        old = time.time() - DAYS * 86400
        for mode in ("mp", "sp"):
            top = os.path.join(self.base, mode)
            for n in os.listdir(top) if os.path.isdir(top) else ():
                try:
                    if os.path.getmtime(os.path.join(top, n, "draft.json")) < old:
                        shutil.rmtree(os.path.join(top, n), ignore_errors=True)
                except OSError:
                    pass                      # (its models are being written: the draft comes after them)
