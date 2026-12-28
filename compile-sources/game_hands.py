# SPDX-License-Identifier: MPL-2.0
"""The hands of the AI in the game out of sight (game_window.py): the player walks, drives, gets into vehicles, shoots and presses keys with the buttons of the
game, as somebody who plays it. Only put() takes him to a place without walking, and set() changes what no button does; who asked is told so.

Each step (play) goes on until it is done, its time is over, stop() is called, or the game closes or goes to the user; nothing stays pressed after it. The page
(js/ai/playGame.js) says the steps, and the ways by the streets; here is only what has to follow the game picture by picture.
"""
import math
import re
import struct
import threading
import time

from game_window import CAMERA, HUDS, INTERIOR, KEYS, LOADING, PAD, PAD_ON, PLAYER, RUN_DATA, GameError, _dword, user_files

# The buttons of the pad in the page, each one an int16
PADS = {n: i for i, n in enumerate(("LX", "LY", "RX", "RY", "L1", "L2", "R1", "R2", "UP", "DOWN", "LEFT", "RIGHT", "START", "SELECT", "SQUARE", "TRIANGLE", "CROSS", "CIRCLE",
                                    "L3", "R3", "CHAT", "WALK", "LOOK"))}
# What each key does in the game, on foot and in a vehicle, and its number in Windows (what the scripts and the SA-MP read)
FOOT = {"KeyW": ("LY", -128), "KeyS": ("LY", 128), "KeyA": ("LX", -128), "KeyD": ("LX", 128), "ArrowUp": ("LY", -128), "ArrowDown": ("LY", 128), "ArrowLeft": ("LX", -128), "ArrowRight": ("LX", 128),
        "Space": ("CROSS", 255), "ShiftLeft": ("SQUARE", 255), "AltLeft": ("WALK", 1), "KeyC": ("L3", 255), "KeyF": ("TRIANGLE", 255), "Enter": ("TRIANGLE", 255), "Mouse0": ("CIRCLE", 255),
        "ControlLeft": ("CIRCLE", 255), "Mouse2": ("R1", 255), "Mouse1": ("R3", 255), "Tab": ("L1", 255), "KeyQ": ("L2", 255), "KeyE": ("R2", 255), "KeyG": ("UP", 255), "KeyH": ("DOWN", 255),
        "KeyY": ("RIGHT", 255), "KeyN": ("LEFT", 255)}
CAR = {"KeyW": ("CROSS", 255), "KeyS": ("SQUARE", 255), "KeyA": ("LX", -128), "KeyD": ("LX", 128), "ArrowUp": ("LY", -128), "ArrowDown": ("LY", 128), "ArrowLeft": ("LX", -128), "ArrowRight": ("LX", 128),
       "Space": ("R1", 255), "Mouse0": ("CIRCLE", 255), "ControlLeft": ("CIRCLE", 255), "AltLeft": ("L1", 255), "KeyF": ("TRIANGLE", 255), "Enter": ("TRIANGLE", 255), "KeyQ": ("L2", 255), "KeyE": ("R2", 255),
       "KeyH": ("L3", 255), "CapsLock": ("L3", 255), "Digit2": ("R3", 255), "NumpadAdd": ("R3", 255), "Numpad8": ("RY", -128), "Numpad2": ("RY", 128), "Numpad4": ("RX", -128), "Numpad6": ("RX", 128),
       "KeyY": ("RIGHT", 255), "KeyN": ("LEFT", 255)}
NUMBERS = {"Space": 0x20, "Enter": 0x0D, "ShiftLeft": 0x10, "AltLeft": 0x12, "ControlLeft": 0x11, "Tab": 0x09, "CapsLock": 0x14, "ArrowUp": 0x26, "ArrowDown": 0x28, "ArrowLeft": 0x25, "ArrowRight": 0x27,
           "Mouse0": 0x01, "Mouse2": 0x02, "Mouse1": 0x04, "NumpadAdd": 0x6B, "AltRight": 0xA5, "Backspace": 0x08, "Escape": 0x1B}
POOLS = {"people": (0xB74490, 0x7C4), "vehicles": (0xB74494, 0xA18), "buildings": (0xB74498, 0x38), "dummies": (0xB744A0, 0x38), "objects": (0xB7449C, 0x19C)}
CELL = 20                                                                    # m: how they are kept, to find the ones near a place
CAR_CHEAT, SIT_CTOR, SIT, FORGET = 0x43A0B0, 0x6470E0, 0x64B950, 0x571A00  # CCheat::VehicleCheat; CTaskSimpleCarSetPedInAsDriver, and its ProcessPed; CEntity::CleanUpOldReference
WEATHER, STARS, GIVE, IN_HAND = 0x72A4F0, 0x609F10, 0x5E6080, 0x5E61F0     # CWeather::ForceWeatherNow; CPlayerPed::SetWantedLevel; CPed::GiveWeapon and SetCurrentWeapon
ASK_MODEL, LOAD_MODELS, GUNS = 0x4087E0, 0x40EA10, 0xC8AAB8                # CStreaming::RequestModel and LoadAllRequestedModels; the table of the weapons
PROOF = 0xFC0000                                                         # in the flags of a body: no bullet, fire, blow, fall or explosion hurts it
TICK = 0.02
SAID = 40                                                                # what appeared on the screen in one step, at most


class Over(Exception):
    """What is being done ends here: 'gone' (the game closed), 'taken', 'stopped', 'late', 'dead'."""


def _turn(a):
    return (a + math.pi) % (2 * math.pi) - math.pi


def _is_box(raw):
    """Is it the dialog of the SA-MP? An object of the screen, its place and the sizes in small numbers, its three controls, is it open?, and its kind."""
    f = struct.unpack("<12I", raw or bytes(48))
    return f[0] > 0x100000 and all(v < 10000 for v in f[1:7]) and all(v > 0x100000 for v in f[7:10]) and f[10] < 2 and f[11] < 16


class Hands:
    def __init__(self, game, mp):
        self.g, self.mp = game, mp
        self.lock, self.asked = threading.Lock(), False
        self.end = self.look_at = 0.0
        self.high = -1e9
        self.down = set()
        self.said, self.last, self.hurt, self.god = [], [], None, False
        self.chat_file = next((p for p in user_files(game.folder) if p.lower().endswith("chatlog.txt")), "") if mp else ""
        self.chat_at, self.boxes, self.looked = 0, [], -9.0
        args = game.proc.args
        self.nick = args[args.index("-n") + 1] if "-n" in args[:-1] else ""  # (the name of the user does not go to the AI)

    # -----------------------------------------------------------------------  what it sees
    def ped(self):
        return self.g.number(PLAYER)

    def _vec(self, at):
        return struct.unpack("<3f", self.g.peek(at, 12) or bytes(12))

    def pos(self, e=0):
        e = e or self.car() or self.ped()
        m = self.g.number(e + 0x14)
        return self._vec(m + 0x30 if m else e + 4)

    def way(self, e=0):
        """Where it faces, in radians from the east."""
        x, y, _z = self._vec(self.g.number((e or self.car() or self.ped()) + 0x14) + 0x10)
        return math.atan2(y, x)

    def speed(self, e=0):
        return math.sqrt(sum(v * v for v in self._vec((e or self.car() or self.ped()) + 0x44))) * 50

    def car(self):
        ped = self.ped()
        return self.g.number(ped + 0x58C) if self.g.number(ped + 0x46C) & 0x100 else 0

    def health(self, e):
        return self.g.number(e + 0x540, "<f")

    def near(self, kind):
        """The people or the vehicles that are in the game now: [(entity, model, place)]."""
        at, size = POOLS[kind]
        pool = self.g.number(at)
        first, flags, n = struct.unpack("<3I", self.g.peek(pool, 12) or bytes(12))
        used = self.g.peek(flags, min(n, 1000)) or b""
        return [(e, self.g.number(e + 0x22, "<H"), self.pos(e)) for e in (first + i * size for i, f in enumerate(used) if not f & 0x80) if e != self.ped()]

    def things(self, asked):
        """What of the map is in the game near some places now. asked: [{ "at": [x, y, z], "r": m, "of": kinds, "models": only these,
        "most": how many }]; for each, the nearest ones first:
        { kind, model, pos, turn: its matrix (right, front, up), shown: is it drawn?, solid: does one bump into it?, life, moving: m/s }."""
        g, cells, out = self.g, {}, []
        for kind in {k for a in asked for k in a["of"]}:
            at, size = POOLS[kind]
            first, flags, n = struct.unpack("<3I", g.peek(g.number(at), 12) or bytes(12))
            n = min(n, 40000)
            used, raw = g.peek(flags, n) or b"", g.peek(first, n * size) or b""
            for i in range(len(raw) // size if len(used) == n else 0):
                if used[i] & 0x80:
                    continue
                k = i * size
                mat, model = struct.unpack_from("<I", raw, k + 0x14)[0], struct.unpack_from("<H", raw, k + 0x22)[0]
                m = struct.unpack("<16f", g.peek(mat, 64) or bytes(64)) if mat else None
                x, y, z = m[12:15] if m else struct.unpack_from("<3f", raw, k + 4)
                if math.isfinite(x + y + z):
                    cells.setdefault((kind, int(x // CELL), int(y // CELL)), []).append((first + k, model, (x, y, z), m, struct.unpack_from("<f", raw, k + 0x10)[0], raw[k + 0x1C]))
        me = self.ped()
        for a in asked:
            (x, y, z), r, found, models = a["at"], a["r"], [], a.get("models")
            for kind in a["of"]:
                for i in range(int((x - r) // CELL), int((x + r) // CELL) + 1):
                    for j in range(int((y - r) // CELL), int((y + r) // CELL) + 1):
                        for e in cells.get((kind, i, j), ()):
                            d = math.dist(e[2], (x, y, z))
                            if d <= r and e[0] != me and (not models or e[1] in models):
                                found.append((d, kind, e))
            found.sort(key=lambda f: f[0])
            out.append([self._thing(*f) for f in found[:a.get("most") or 12]])
        return out

    def _thing(self, d, kind, e):
        at, model, pos, m, way, flags = e
        moves = kind in ("people", "vehicles", "objects")
        c, s = math.cos(way), math.sin(way)
        return {"kind": kind, "model": model, "ref": at, "pos": [round(v, 3) for v in pos], "d": round(d, 3), "shown": bool(flags & 0x80), "solid": bool(flags & 1),
                "drawn": bool(self.g.number(at + 0x18)),
                "turn": [round(v, 4) for v in (m[0:3] + m[4:7] + m[8:11] if m else (c, s, 0, -s, c, 0, 0, 0, 1))],
                "life": round(self.health(at), 1) if kind == "people" else round(self.g.number(at + 0x4C0, "<f"), 1) if kind == "vehicles" else None,
                "moving": round(self.speed(at), 2) if moves else 0}

    def sight(self, asked):
        """The first thing of the map in the way of each line [from, to, the ref of a thing it goes through]: { pos, ref, model }, or None. None at all: not done."""
        found = self.g.lines([(a, b, but or 0) for a, b, but in asked])
        return found and [f and {"pos": [round(v, 3) for v in f[0]], "ref": f[1], "model": self.g.number(f[1] + 0x22, "<H")} for f in found]

    def _camera(self):
        return CAMERA + 0x174 + self.g.number(CAMERA + 0x59, "<B") * 0x238

    # -----------------------------------------------------------------------  what happens meanwhile
    def _check(self):
        g = self.g
        if not g.alive():
            raise Over("gone")
        if not g.behind:
            raise Over("taken")
        if self.asked:
            raise Over("stopped")
        if not g.playing():
            time.sleep(0.3)  # (one that is closing no longer has its memory, a moment before)
            raise Over("away" if g.alive() and g.behind else "gone")
        if self.god and not self.mp:
            self._whole()
        now = time.monotonic()
        if now > self.end:
            raise Over("late")
        if now - self.look_at > 0.25:
            self.look_at = now
            self._hear()
            z, was = self.pos()[2], self.high
            self.high = z
            if z < -20 and was - z > 2.5:  # (under the map, and faster than anybody dives)
                raise Over("fell")

    def _hear(self):
        """What appears on the screen and in the chat goes to `said`, once each time."""
        if not self.g.playing():
            return
        s = self.g.see()
        words = [re.sub(r"\d", "#", x) for x in s.get("screen", [])]          # (a clock that counts is said once)
        for text, plain in zip(s.get("screen", []), words):
            if plain not in self.last:
                self.said.append(text)
        self.last = words
        self.said += self._chat()
        del self.said[:-SAID]
        if s.get("health") is not None:
            self.hurt = s["health"] if self.hurt is None else min(self.hurt, s["health"])

    def _chat(self):
        """The new lines of the chat of the SA-MP."""
        if not self.chat_file:
            return []
        try:
            with open(self.chat_file, "rb") as f:
                size = f.seek(0, 2)
                f.seek(self.chat_at if self.chat_at <= size else 0)
                raw = f.read(1 << 16)
        except OSError:
            return []
        whole = raw[:raw.rfind(b"\n") + 1]
        self.chat_at = (self.chat_at if self.chat_at <= size else 0) + len(whole)
        lines = [re.sub(r"^\[[\d:]+\]\s?|\{[0-9A-Fa-f]{6}\}", "", x).strip() for x in whole.decode("cp1252", "replace").splitlines()]
        return [self._plain(x) for x in lines if x][-SAID:]

    def _plain(self, text):
        return text.replace(self.nick, "Player") if self.nick else text

    def dialog(self):
        """The dialog of the SA-MP on the screen: { title, text, kind, head: is its first line the names of the columns? }, or None."""
        g = self.g
        if not self.mp:
            return None
        if not self.boxes and time.monotonic() - self.looked > 0.5:
            self.boxes, self.looked = self._find_boxes(), time.monotonic()
        p = next((p for p in map(g.number, self.boxes) if _is_box(g.peek(p, 48)) and g.number(p + 0x28) == 1), 0)
        if not p:
            return None
        clean = lambda raw: self._plain(re.sub(r"\{[0-9A-Fa-f]{6}\}", "", raw.split(b"\0")[0].decode("cp1252", "replace")))
        kind = g.number(p + 0x2C)
        return {"title": clean(g.peek(p + 0x40, 64) or b""), "text": clean(self._string(g.number(p + 0x34))), "kind": ("message", "input", "list", "input", "list", "list")[kind] if kind < 6 else "message", "head": kind == 5}

    def _string(self, at, most=4096):
        out = b""
        while len(out) < most:
            part = self.g.peek(at + len(out), 256) or self.g.peek(at + len(out), 32) or b""
            out += part
            if not part or b"\0" in part:
                break
        return out

    def _find_boxes(self):
        """Where the samp.dll keeps the address of its dialog, looked for by its shape: it is another place in each version."""
        g = self.g
        base = g.modules().get("samp.dll")
        head = g.peek(base, 0x1000) if base else b""
        if not head:
            return []
        pe, out, tried = struct.unpack_from("<I", head, 0x3C)[0], [], set()
        n, table = struct.unpack_from("<H", head, pe + 6)[0], pe + 24 + struct.unpack_from("<H", head, pe + 20)[0]
        for i in range(n):
            size, rva = struct.unpack_from("<II", head, table + 40 * i + 8)
            if not struct.unpack_from("<I", head, table + 40 * i + 36)[0] & 0x80000000:  # (only what is written to)
                continue
            for at in range(rva, rva + size, 0x1000):
                raw = g.peek(base + at, min(0x1000, rva + size - at))
                for k, (p,) in enumerate(struct.iter_unpack("<I", raw[:len(raw) & ~3])):
                    if 0x100000 < p < 0xFFF00000 and not p & 3 and p not in tried:
                        tried.add(p)
                        if _is_box(g.peek(p, 48)):
                            out.append(base + at + 4 * k)
        return out

    # -----------------------------------------------------------------------  the buttons
    def pad(self, **buttons):
        v = [0] * 24
        for name, x in buttons.items():
            v[PADS[name]] = max(-128, min(255, int(x)))
        if self.g.behind:
            self.g.poke(self.g.page + PAD, struct.pack("<24h", *v))
            self.g.poke(self.g.page + PAD_ON, _dword(1))

    def keys(self, codes):
        """Holds these keys, and lets the other ones go."""
        does, numbers = (CAR if self.car() else FOOT), {self._number(c) for c in codes} - {0}
        if self.g.behind:
            for n in self.down - numbers:
                self.g.poke(self.g.page + KEYS + n, b"\0")
            for n in numbers - self.down:
                self.g.poke(self.g.page + KEYS + n, b"\x80")
        self.down = numbers
        self.pad(**{does[c][0]: does[c][1] for c in codes if c in does})

    @staticmethod
    def _number(code):
        return NUMBERS.get(code) or (ord(code[-1]) if re.fullmatch(r"Key[A-Z]|Digit\d", code) else 0x60 + int(code[-1]) if re.fullmatch(r"Numpad\d", code) else 0)

    def free(self):
        self.keys(())

    def _whole(self):
        """Nothing hurts the player: nor does the vehicle he is in burn and take him with it."""
        car = self.car()
        if car and 0 < self.g.number(car + 0x4C0, "<f") < 700:
            self.g.poke(car + 0x4C0, struct.pack("<f", 1000))

    def _spend(self, seconds, again=None):
        until = time.monotonic() + seconds
        while time.monotonic() < until:
            self._check()
            if again:
                again()
            time.sleep(TICK)

    def _until(self, is_so, seconds, again=None):
        until = time.monotonic() + seconds
        while not is_so():
            if time.monotonic() > until:
                return False
            self._check()
            if again:
                again()
            time.sleep(TICK)
        return True

    def _message(self, number):
        """A key for the windows of the SA-MP (its dialogs), which only read the messages of Windows."""
        scan, hwnd = self.g.u.MapVirtualKeyW(number, 0), self.g.hwnd or self.g.find()
        self.g.u.PostMessageW(hwnd, 0x100, number, 1 | scan << 16)
        self._spend(0.08)
        self.g.u.PostMessageW(hwnd, 0x101, number, 0xC0000001 | scan << 16)
        self._spend(0.08)

    def _type(self, text):
        hwnd = self.g.hwnd or self.g.find()
        for c in text.encode("cp1252", "replace"):
            self._check()
            self.g.u.PostMessageW(hwnd, 0x102, c, 1)
            time.sleep(0.015)

    # -----------------------------------------------------------------------  a step
    def play(self, step, seconds):
        """Does one step; what it gave, with what appeared on the screen meanwhile. How it ended is always in `how`."""
        if not self.lock.acquire(blocking=False):
            return {"how": "busy"}
        try:
            self.asked, self.end, self.hurt, self.high = False, time.monotonic() + max(0.2, min(60.0, seconds)), None, -1e9
            if not self.g.playing():
                return {"how": "gone" if not self.g.alive() else "away"}
            self._hear()
            try:
                if self._dead():
                    raise Over("dead")
                out = getattr(self, "do_" + step["do"])(**{k: v for k, v in step.items() if k != "do"})
            except Over as err:
                out = {"how": str(err)}
            except GameError:  # (it closed in the middle)
                out = {"how": "gone"}
            finally:
                self._let_go()
            if self.g.alive() and self.g.behind:
                time.sleep(0.05)
                self._hear()
                out.update(dialog=self.dialog(), pos=[round(v, 2) for v in self.pos()], way=round(math.degrees(self.way()) - 90) % 360, hurt=self.hurt)
            out["said"], self.said = self.said, []
            return out
        finally:
            self.lock.release()

    def _let_go(self):
        try:
            if self.g.alive():
                self.free()
        except GameError:
            pass

    def stop(self):
        self.asked = True

    def rest(self):
        """The user takes the game over: nothing of the AI stays in it."""
        self.stop()
        if self.god and not self.mp:
            self.do_god(False)

    def _dead(self):
        return self.g.number(self.ped() + 0x530) in (54, 55)

    def do_wait(self, seconds):
        self._spend(seconds)
        return {"how": "done"}

    def do_hold(self, keys, seconds):
        self._spend(seconds, lambda: self.keys(keys))
        return {"how": "done"}

    def do_press(self, keys):
        numbers = [self._number(c) for c in keys]
        if self.mp and all(c in ("Enter", "Escape", "ArrowUp", "ArrowDown", "Tab", "Backspace") for c in keys) and self.dialog():
            for n in numbers:
                self._message(n)
        else:
            self._spend(0.15, lambda: self.keys(keys))
            self.free()
        self._spend(0.25)
        return {"how": "done"}

    def do_look(self, yaw, pitch=None):
        """The camera (and the player, standing) turns to `yaw`, in radians from the east."""
        ped, car = self.ped(), self.car()
        if not car and self.speed() < 0.5:
            for at in (0x558, 0x55C):
                self.g.poke(ped + at, struct.pack("<f", _turn(yaw - math.pi / 2)))
        self._spend(0.25, lambda: self._aim(yaw, pitch))
        return {"how": "done"}

    def _aim(self, yaw, pitch=None):
        cam = self._camera()
        self.g.poke(cam + 0xBC, struct.pack("<f", _turn(yaw + math.pi)))
        if pitch is not None:
            self.g.poke(cam + 0xAC, struct.pack("<f", pitch))

    # -----------------------------------------------------------------------  walking and driving
    def do_go(self, path, pace="run", within=0, street=False, seconds=0):
        """On foot he goes straight to each point of the path ([x, y], or [x, y, how near it he passes]); driving, he steers to it, slower before the bends and
        near the last one.
        How it ends: there, against (something, near it), caught, late, moved (on foot, something took him to another place: an entrance, a teleport), car (he is
        in a vehicle now), foot, dead; and how far he is from the end."""
        car = self.car()
        driving, x, y = bool(car), *path[-1][:2]
        if driving:
            kind = self.g.number(car + 0x594)
            if self.g.number(car + 0x460) != self.ped():
                return {"how": "passenger"}
            if kind in (3, 4):
                return {"how": "flies"}
        path = [list(q) for q in path]
        here = self.pos()
        long = sum(math.dist(q[:2], path[i - 1][:2] if i else here[:2]) for i, q in enumerate(path))
        near, start = within or (2 if driving else 0.6), time.monotonic()
        most = min(seconds or 1e9, long / 4 + 12 if driving else long / (1.1 if pace == "walk" else 2.2) + 6)
        best, at, jumped, i, passed, caught, back, last = 1e9, start, 0.0, 0, 0, None, None, here
        gave = lambda how, d: {"how": how, "far": round(d, 2), "passed": passed}
        try:
            while True:
                self._check()
                now, k, car = time.monotonic(), self.pos(), self.car()
                (tx, ty), nxt = path[i][:2], path[i + 1] if i + 1 < len(path) else None
                d = math.hypot(tx - k[0], ty - k[1])
                if not driving and math.dist(k, last) > 12:  # (he would go on from there to a place that is no longer his)
                    self.free()
                    self._spend(0.6)
                    k, car = self.pos(), self.car()
                    return gave("car" if car else "moved", math.hypot(x - k[0], y - k[1]))
                last = k
                if bool(car) != driving:
                    return gave("car" if car else "foot", d)
                if self._dead():
                    return gave("dead", math.hypot(x - k[0], y - k[1]))
                aside = len(path[i]) > 3  # (a point of ours, to go around something)
                if nxt and not back and (d <= (path[i][2] if len(path[i]) > 2 else 7 if driving else 1.5)
                                         or (len(path[i]) == 2 and d < 20 and math.hypot(nxt[0] - k[0], nxt[1] - k[1]) < math.hypot(nxt[0] - tx, nxt[1] - ty))):
                    passed += not aside
                    i, best, at = i + 1, 1e9, now
                    continue
                # (a car that goes past the place, near it, is there: it would go around it for ever)
                if not nxt and (d <= near or (driving and not within and not back and best < 5 and d > best + 0.5)):
                    return gave("there", math.hypot(x - k[0], y - k[1]))
                if d < best - 0.25:
                    best, at = d, now
                idle, to = now - at, math.atan2(ty - k[1], tx - k[0])
                # (caught: a little back, and past what is there by its left side, then by its right one; in a turn it only goes back, turning)
                if driving and not back and idle > 2.5:
                    caught = {**caught, "n": caught["n"] + 1} if caught and math.hypot(caught["x"] - k[0], caught["y"] - k[1]) < 15 else {"x": k[0], "y": k[1], "n": 1}
                    way = self.way()
                    back = {"x": k[0], "y": k[1], "until": now + 2.5, "side": -1 if caught["n"] % 2 else 1, "way": way, "turns": abs(_turn(to - way)) > 0.7}
                if back and (now > back["until"] or math.hypot(back["x"] - k[0], back["y"] - k[1]) > 6):
                    cos, sin = math.cos(back["way"]), math.sin(back["way"])
                    if not back["turns"]:
                        side = [back["x"] + cos * 5 - sin * -3 * back["side"], back["y"] + sin * 5 + cos * -3 * back["side"], 3.5, 1]
                        path[i:i + (1 if aside else 0)] = [side]
                    elif aside:
                        del path[i]
                    back, best, at = None, 1e9, now
                    continue
                if not nxt and idle > 2 and d < (5 if driving else 1.6):
                    return gave("against", d)
                if (caught and caught["n"] > (4 if street else 2)) if driving else idle > 3:
                    return gave("caught", d)
                if now - start > most:
                    return gave("slow", d)
                if driving:
                    self._steer(path, i, d, to, street, back)
                else:
                    self._aim(to)
                    slow = d < 2 and not nxt
                    self.pad(LY=-70 if slow else -128, WALK=1 if slow or pace == "walk" else 0, CROSS=255 if pace == "sprint" and d > 4 else 0,
                             SQUARE=255 if idle > 0.7 and now - jumped < 0.15 else 0)
                    # (something low in the way: over it, once in a while)
                    if idle > 0.7 and now - jumped > 1.4:
                        jumped = now
                time.sleep(TICK)
        finally:
            self._let_go()
            if driving and self.g.alive() and self.car():
                self._brake()

    def _steer(self, path, i, d, to, street, back):
        fast, off = self.speed(), _turn(to - self.way())
        sharp = abs(off)
        # (in a tight curve, and near the place, slower)
        want = min(_bends(path, i, d, to) if street else 3 if d < 6 else 5 if d < 12 else 10 if d < 30 else 24, 5 if sharp > 1 else 10 if sharp > 0.4 else 24)
        steer = max(-128, min(127, -off * 190))
        if back:
            self.pad(SQUARE=200 if fast < 5 else 0, LX=-steer if back["turns"] else 0)
        else:
            self.pad(CROSS=255 if fast < want else 0, SQUARE=160 if fast > want + 3 else 0, LX=steer)

    def _brake(self, most=5):
        """Stops the vehicle, also when the step was cut."""
        start = time.monotonic()
        while self.g.alive() and self.g.behind and self.car() and self.speed() > 0.5 and time.monotonic() - start < most:
            forward = sum(a * b for a, b in zip(self._vec(self.car() + 0x44)[:2], (math.cos(self.way()), math.sin(self.way())))) > 0
            self.pad(**({"SQUARE": 255} if forward else {"CROSS": 255}))
            time.sleep(TICK)
        self.free()

    def do_enter(self, models=(), at=None):
        """Into the nearest vehicle (of these models, near that place). The door is opened by the player, as with the key F."""
        if self.car():
            return {"how": "in", "model": self.g.number(self.car() + 0x22, "<H")}
        spot = at or self.pos()
        # (a vehicle that somebody drives, or that burns, is not one to get into)
        free = [(math.dist(p, spot), e, m) for e, m, p in self.near("vehicles") if (not models or m in models) and self.g.number(e + 0x4C0, "<f") > 250]
        if not free or (at and min(free)[0] > 15):
            return {"how": "none"}
        _d, e, m = min(free)
        for within in (6, 3):
            here, there = self.pos(), self.pos(e)
            if math.dist(here, there) > within:
                how = self.do_go([there[:2]], within=within)
                if how["how"] not in ("there", "against") and math.dist(self.pos(), self.pos(e)) > 6:
                    return {**how, "model": m, "to": True}
        for _ in range(2):
            self._spend(0.15, lambda: self.keys(["KeyF"]))
            self.free()
            if self._until(lambda: self.car(), 6):
                self._spend(1)
                return {"how": "in", "model": self.g.number(self.car() + 0x22, "<H")}
        return {"how": "out", "model": m}

    def do_leave(self):
        if not self.car():
            return {"how": "foot"}
        self._brake()
        for _ in range(2):
            self._spend(0.15, lambda: self.keys(["KeyF"]))
            self.free()
            if self._until(lambda: not self.car(), 5):
                self._spend(0.8)
                return {"how": "out"}
        return {"how": "in"}

    # -----------------------------------------------------------------------  shooting
    def do_shoot(self, at=None, seconds=3):
        """Aims (at a person near that place, at the nearest one, or at the place) and shoots until he falls or the time is over."""
        g, ped = self.g, self.ped()
        if self.car():
            return {"how": "vehicle"}
        slot = ped + 0x5A0 + 0x1C * g.number(ped + 0x718, "<B")
        gun, shots = g.number(slot), lambda: g.number(slot + 0xC)
        if not (16 <= gun <= 18 or 22 <= gun <= 39):
            return {"how": "unarmed"}
        here = self.pos()
        people = sorted((math.dist(p, at or here), e, m) for e, m, p in self.near("people") if self.health(e) > 0)
        who = next(((e, m) for d, e, m in people if d < (3 if at else 60)), None)
        if not who and not at:
            return {"how": "nobody"}
        spot = lambda: (lambda p: (p[0], p[1], p[2] + 0.2))(self.pos(who[0])) if who else at
        had, life, start = shots(), self.health(who[0]) if who else 0, time.monotonic()

        def aim(fire):
            eye, p, m = self._vec(self._camera() + 0x19C), spot(), g.number(self._camera() + 0xB4, "<f")
            # (the cross is not in the middle of the screen: as much to the side as that)
            wide, sx, sy = math.tan(math.radians(m / 2)), g.number(0xB6EC14, "<f"), g.number(0xB6EC10, "<f")
            tall = g.number(0xC17048) / max(1, g.number(0xC17044))
            self._aim(math.atan2(p[1] - eye[1], p[0] - eye[0]) + math.atan((sx - 0.5) * 2 * wide),
                      math.atan2(p[2] - eye[2], math.hypot(p[0] - eye[0], p[1] - eye[1])) - math.atan((0.5 - sy) * 2 * wide * tall))
            self.pad(R1=255, CIRCLE=255 if fire else 0)
        self.do_look(math.atan2(spot()[1] - here[1], spot()[0] - here[0]))
        self._spend(0.8, lambda: aim(False))
        while time.monotonic() - start < seconds + 1 and shots() and (not who or self.health(who[0]) > 0):
            self._check()
            aim(True)
            time.sleep(TICK)
        self.free()
        self._spend(0.3)
        return {"how": "done", "shots": max(0, had - shots()), **({"model": who[1], "life": [round(life), round(max(0, self.health(who[0])))]} if who else {})}

    # -----------------------------------------------------------------------  the chat and the dialogs of the SA-MP
    def do_chat(self, text):
        if self.dialog():
            return {"how": "dialog"}
        self.g.u.PostMessageW(self.g.hwnd or self.g.find(), 0x102, ord("t"), 1)  # (it opens with the T)
        self._spend(0.3)
        self._type(text)
        self._spend(0.15)
        self._message(0x0D)
        self._spend(0.4)
        return {"how": "done"}

    def do_menu(self, seconds=4):
        """Waits for a dialog to open."""
        return {"how": "done" if self._until(self.dialog, seconds) else "none"}

    def do_answer(self, row=None, text=None, no=False):
        """Answers the dialog that is open: a row of a list (from 1), what is typed, or its other button."""
        box = self.dialog()
        if not box:
            return {"how": "none"}
        if no:
            self._message(0x1B)
        else:
            for _ in range((row or 1) - 1):
                self._message(0x28)
            if text:
                self._type(text)
            self._message(0x0D)
        self._spend(0.6)
        return {"how": "done", "was": box["title"]}

    # -----------------------------------------------------------------------  what no button does
    def do_put(self, pos, interior=0):
        """Takes the player there, with his vehicle, without walking."""
        g, car, pos = self.g, self.car(), tuple(map(float, pos))
        if car:
            here = g.page + RUN_DATA
            g.poke(INTERIOR, _dword(interior))
            jump = g.number(g.number(car) + 0x38)  # CEntity::Teleport of its kind
            done = g._run([(0x40ED80, (here,), None), (0x40EB70, (here,), None), (jump, (pos[0], pos[1], pos[2] + 0.5, 0), car)], struct.pack("<3f", *pos))
        else:
            done = g.put(pos, interior)
        if not done:
            return {"how": "gone"}
        self.high = -1e9
        self._until(lambda: False, 0.5)
        loaded = self._until(lambda: not g.number(LOADING), 8)
        # (the ground was not there yet: once more, on it)
        if self.pos()[2] < pos[2] - 1.5 and not car:
            g.put(pos, interior)
            self._spend(0.5)
        return {"how": "done", "loaded": loaded}

    def do_hour(self, hour, minute):
        self.g.poke(0xB70153, bytes([hour]))
        self.g.poke(0xB70152, bytes([minute]))
        return {"how": "done"}

    def do_weather(self, n):
        return {"how": "done" if self.g._run([(WEATHER, (n,), None)]) else "gone"}

    def do_health(self, n):
        self.g.poke(self.ped() + 0x540, struct.pack("<f", n))
        self.hurt = None
        return {"how": "done"}

    def do_armour(self, n):
        self.g.poke(self.ped() + 0x548, struct.pack("<f", n))
        return {"how": "done"}

    def do_stars(self, n):
        return {"how": "done" if self.g._run([(STARS, (n,), self.ped())]) else "gone"}

    def do_god(self, on):
        at = self.ped() + 0x40
        self.g.poke(at, _dword(self.g.number(at) & ~PROOF | (PROOF if on else 0)))
        self.god = on
        return {"how": "done"}

    def do_hud(self, on):
        """What the game writes over the map: health, money, radar, texts."""
        for at in HUDS:
            if on:
                was = next((w for a, w in self.g.undo if a == at), None)
                if was:
                    self.g.poke(at, was)
            else:
                self.g.change(at, b"\xC3")
        return {"how": "done"}

    def do_weapon(self, n, ammo):
        """A weapon in the hand of the player, with its model loaded first."""
        g, ped, row = self.g, self.ped(), GUNS + n * 0x70
        models, slot = [m for m in struct.unpack("<2i", g.peek(row + 0xC, 8) or bytes(8)) if m > 0], g.number(row + 0x14)
        done = g._run([(ASK_MODEL, (m, 2), None) for m in models] + [(LOAD_MODELS, (0,), None), (GIVE, (n, ammo, 1), ped), (IN_HAND, (slot,), ped)])
        return {"how": "done" if done and g.number(ped + 0x5A0 + 0x1C * slot) == n else "no"}

    def do_vehicle(self, model):
        """A new vehicle, with the player at its wheel."""
        if self.car() and self.do_leave()["how"] == "in":
            return {"how": "no"}
        g, ped, was = self.g, self.ped(), {e for e, _m, _p in self.near("vehicles")}
        if not g._run([(CAR_CHEAT, (model,), None)]):
            return {"how": "gone"}
        new = lambda: next((e for e, m, _p in self.near("vehicles") if m == model and e not in was), 0)
        if not self._until(new, 3):
            return {"how": "no"}
        task = g.page + RUN_DATA
        if not g._run([(SIT_CTOR, (new(), 0), task)]):
            return {"how": "gone"}
        with g.lock:  # (the task stays where _run() puts its data: it is only used once, now)
            g.poke(task + 0x18, b"\1")  # at once, without the way to the door
            data = g.peek(task, 0x40)
            car = struct.unpack_from("<I", data or bytes(0x40), 0x10)[0]
            if car:
                g._run([(SIT, (ped,), task), (FORGET, (task + 0x10,), car)], data)
        self._until(self.car, 2)
        self._spend(0.5)
        return {"how": "in" if self.car() else "no", "model": model}


def _bends(path, i, d, to):
    """How fast one drives with these streets ahead (m/s): how much the way turns in the next meters, and where it ends. d, to: how far the next point is, and which way."""
    far, was, turned = d, to, 0.0
    for (ax, ay), (bx, by) in ((a[:2], b[:2]) for a, b in zip(path[i:], path[i + 1:])):
        if far >= 28:
            break
        now = math.atan2(by - ay, bx - ax)
        turned += abs(_turn(now - was)) * (1 if far < 14 else 0.6)
        far, was = far + math.hypot(bx - ax, by - ay), now
    end = 3 if far < 6 else 5 if far < 12 else 10 if far < 28 else 17
    return min(end, 5 if turned > 1.2 else 7 if turned > 0.6 else 11 if turned > 0.25 else 17)
