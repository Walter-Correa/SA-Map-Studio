# SPDX-License-Identifier: MPL-2.0
"""The meter of the memory and the CPU of the editor (docs/development/resource-usage.md).

Opens an editor of its own in a browser without a window (resource_lab.py), repeats each action and says what does not come back to normal.

    python resource_check.py                       (every part, in both modes)
    python resource_check.py --only idle,fly       (only these parts)
    python resource_check.py --list                (the parts)
    python resource_check.py --save-reference      (writes the numbers of this run to resource_reference.json)

What fails a part is the same on any computer: a count that goes up at every repetition of an action (a leak), or an error in the page.
MB, CPU and seconds depend on the computer: they are only compared, as warnings, with a reference made on the same one, and left out when
something else is using it. It does not run with a game open, and stops when one opens. The exit code is 1 when a part fails and 2 when a
game did not let it run.
"""
import argparse
import ctypes
import json
import os
import platform
import shutil
import sys
import time

import resource_lab as lab_file
from resource_lab import Lab, WORK, folder_size, game_open, process_use, running

HERE = os.path.dirname(os.path.abspath(__file__))
REFERENCE = os.path.join(HERE, "resource_reference.json")

# What each repetition of an action has to add, every time, to be a leak
EACH = {"geometries": 1, "textures": 1, "programs": 1, "dom": 2, "nodes": 10, "listeners": 1, "timers": 0.25, "workers": 0.25, "urls": 0.25,
        "audio": 0.25, "models": 1, "js": 0.12, "buffers": 0.25}
NOISE = {"js": 0.8}                                  # what goes up and down by itself, with nobody touching the editor
NAMES = {"geometries": "shapes on the card", "textures": "textures on the card", "programs": "programs on the card", "dom": "elements of the page",
         "nodes": "nodes kept", "listeners": "listeners", "timers": "timers", "workers": "workers", "urls": "files in memory (blob:)",
         "audio": "sound outputs", "models": "models in memory", "js": "MB of data", "buffers": "MB of buffers"}
# A number is far from the reference when it passes both: this many times it, and this much more
FAR = {"mb": (1.25, 40), "cpu": (1.4, 4), "s": (1.5, 0.7), "draws": (1.3, 3), "files": (1.5, 500)}

# Where the camera flies: (x, y, z, yaw) with streets, buildings, forest, water and the desert
ROUTE = [(2495, -1690, 45, 0.6), (1480, -1700, 60, 1.6), (380, -1900, 40, 2.2), (-2000, 200, 60, 0.0), (-2300, -1650, 480, 1.0), (2080, 1500, 60, 3.0)]
# The places where the still editor is measured, with what is in sight
PLACES = [("street", 1480.0, -1735.0, 25.0, 3.14, -0.15), ("airport", 1700.0, -2560.0, 60.0, 2.2, -0.7), ("person", 2488.4, -1687.5, 14.4, 0.0, -0.1), ("sea", 380.0, -1950.0, 14.0, 3.14, -0.05)]
STILL = ("street", "airport")                        # nothing moves in these; in the others something always does


# ---------------------------------------------------------------------------  the projects of the test

def sample(mode, copies=1):
    """A project made from the items of the example that comes with the editor. copies: how many times the objects are repeated, in rows."""
    with open(os.path.join(HERE, "examples", "multiplayer.json"), encoding="utf-8") as f:
        d = json.load(f)
    d.update(mode=mode, example="", modId="", recordings={}, rawPawn="", pwnHeader="", lastSelection=[], list={})
    if mode == "sp":
        for k in ("labels", "gangZones", "textDraws", "cameras", "doors", "checkpoints", "mapIcons"):
            d.pop(k, None)
    first = list(d["objects"])
    for n in range(1, copies):
        for o in first:
            c = json.loads(json.dumps(o))
            c.update(uid="t%d%s" % (n, o["uid"]), x=o["x"] + (n % 6) * 12, y=o["y"] - (n // 6) * 12, attach=None, gate=None, move=None)
            d["objects"].append(c)
    return d


# ---------------------------------------------------------------------------  the computer

def rest_of_computer(seconds=1.5):
    """The share of the whole processor in use now by everything (0 to 100), or None when it cannot be read."""
    if os.name != "nt":
        return None
    k = ctypes.windll.kernel32

    def look():
        t = [ctypes.c_uint64() for _ in range(3)]
        k.GetSystemTimes(*[ctypes.byref(x) for x in t])
        return [x.value for x in t]
    a = look()
    time.sleep(seconds)
    b = look()
    whole = (b[1] - a[1]) + (b[2] - a[2])                   # (the time of the kernel has the idle one in it)
    return 100.0 * (1 - (b[0] - a[0]) / whole) if whole else None


def pace():
    """The time in ms of a work that is always the same: a hot computer, or one saving energy, takes up to twice as long, and so does the editor."""
    best = 1e9
    for _ in range(4):
        t = time.perf_counter()
        sum(k * k for k in range(150000))
        best = min(best, (time.perf_counter() - t) * 1000)
    return best


def disturbed():
    """Why the MB, the CPU and the seconds of now would be worth nothing, or ''."""
    # (the launcher stays while its editor is open. sa-map-studio.exe alone is the small program an AI keeps to talk with the editor, and does nothing by itself)
    if running("SA Map Studio.exe"):
        return "SA Map Studio.exe is open"
    # (a program that works for some seconds is waited for, up to a minute: one peak would leave the numbers of the whole run out)
    end, calm = time.time() + 60, 0
    while calm < 2:
        use = rest_of_computer()
        if use is None:
            return ""
        calm = calm + 1 if use <= 12 else 0
        if not calm and time.time() > end:
            return "other programs use %d%% of the processor" % use
    return ""


def computer(lab):
    card = lab.js("const g = app.vp.renderer.getContext(), e = g.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : '';")
    return {"processor": platform.processor(), "cores": os.cpu_count(), "card": card}


# ---------------------------------------------------------------------------  the meter

class Meter:
    def __init__(self, lab, mode, quiet):
        self.lab, self.mode, self.quiet = lab, mode, quiet
        self.part = ""
        self.failed, self.numbers, self.paces = [], {}, []

    def say(self, text):
        print("    " + text, flush=True)

    def fail(self, text):
        self.failed.append("%s %s: %s" % (self.mode, self.part, text))
        self.say("FAILED  " + text)

    def number(self, name, value, kind):
        """A number for the reference: kind is one of FAR."""
        if self.quiet:
            self.numbers["%s.%s" % (self.part, name)] = [round(value, 2), kind]
            if kind in ("cpu", "s"):
                self.paces.append(pace())                               # (the middle one: another program may get in the way of one of them)
                self.numbers["pace"] = [round(sorted(self.paces)[len(self.paces) // 2], 2), "pace"]

    def grown(self, a, b, times, slack):
        return [k for k, each in EACH.items() if b.get(k, 0) - a.get(k, 0) >= each * times + slack.get(k, NOISE.get(k, 0))]

    def repeat(self, name, code, warm=2, times=4, slack=None, rest=0.0, timeout=120):
        """The action, done until its caches are full, and then again and again: what goes up each time stays for good. A count that went up is
        only a leak when it goes up again each time it is repeated: some models of the map around the place are read in one round and freed in another,
        and that stops when all of them were read."""
        slack = slack or {}
        run = lambda n: self.lab.js("for (let k = 0; k < %d; k++) { %s\n }" % (n, code), timeout)
        try:
            run(warm)
            time.sleep(rest)
            a = self.lab.counts()
            run(times)
            time.sleep(rest)
            b = self.lab.counts()
            bad = self.grown(a, b, times, slack)
            rounds = [a, b]
            while bad and len(rounds) < 5:
                run(times)
                time.sleep(rest)
                rounds.append(self.lab.counts())
                bad = [k for k in bad if k in self.grown(rounds[-2], rounds[-1], times, slack)]
            if bad:
                self.fail("%s: %s" % (name, ", ".join("%s %s" % (NAMES[k], " > ".join("%g" % round(c[k], 1) for c in rounds)) for k in bad)))
        except RuntimeError as e:
            self.fail("%s: %s" % (name, str(e).split("\n")[0][:200]))
            self.lab.js("lab.shut();")
            bad = True
        for e in self.lab.errors():
            self.fail("%s: error in the page: %s" % (name, e[:200]))
            bad = True
        if not bad:
            self.say("ok      " + name)

    def memory(self, name):
        """The MB of each process, with the garbage collected."""
        self.lab.collect()
        time.sleep(1.0)
        use = {k: v[0] for k, v in self.lab.processes().items()}
        for k, mb in use.items():
            self.number("%s.%s MB" % (name, k), mb, "mb")
        self.say("%s: %s, total %d MB" % (name, ", ".join("%s %d" % (k, mb) for k, mb in use.items()), sum(use.values())))

    def processor(self, name, looks=5, seconds=1.4):
        # (the middle one of some looks: now and then the browser does something of its own for an instant, like picking up its garbage)
        all_of = sorted((self.lab.cpu(seconds) for _ in range(looks)), key=lambda x: x["total"])
        c = dict(all_of[looks // 2], draws=round(sum(x["draws"] for x in all_of) / looks, 1))
        self.number(name + ".cpu", c["total"], "cpu")
        self.number(name + ".draws", c["draws"], "draws")
        self.say("%s: %.1f%% of one core (page %.1f, card %.1f, server %.1f), %.1f pictures per second" % (
            name, c["total"], c.get("page", 0), c.get("gpu", 0), c.get("server", 0), c["draws"]))
        return c


# ---------------------------------------------------------------------------  the parts

def part_open(m):
    """the seconds to open the editor and a project, and what it uses once open"""
    server, first, ready = m.lab.times
    m.number("server", server, "s")
    m.number("first screen", first, "s")
    m.number("editor", ready, "s")
    m.say("server %.1f s, first screen %.1f s, editor ready %.1f s" % (server, first, ready))
    m.lab.js("await lab.still(30000);", 60)
    m.memory("loaded")
    mb, files = folder_size(os.path.join(m.lab.base, "data", "cache"))
    m.number("cache MB", mb, "mb")
    m.number("cache files", files, "files")
    m.say("cache on the disk: %d MB, %d files" % (mb, files))
    big = m.lab.js("const P = await import('/js/ui/projects.js'), t0 = performance.now(); await P.switchTo('Check B'); await lab.wait(50); return (performance.now() - t0) / 1000;")
    m.number("project", big, "s")
    m.say("a project of %d objects: %.1f s" % (m.lab.js("return app.project.objects.length;"), big))
    m.lab.js("await lab.still(30000);", 60)
    m.memory("big project")


def part_projects(m):
    """one project after the other, again and again"""
    m.repeat("switch project", "const P = await import('/js/ui/projects.js'); await P.switchTo('Check B'); await lab.still(); await P.switchTo('Check A'); await lab.still();",
             warm=1, times=3, slack={"geometries": 6, "textures": 6, "models": 6, "js": 1, "buffers": 1}, rest=5.5)


def part_fly(m):
    """the camera over the whole map, twice and more: the caches have a limit"""
    go = "".join("await lab.cam(%g, %g, %g, %g); await lab.still(9000);" % p for p in ROUTE)
    # (what was left behind leaves 5 s later, when the camera moves again)
    x, y, z, yaw = ROUTE[-1]
    go += "for (const d of [5, 0]) { await lab.wait(5600); await lab.cam(%g + d, %g, %g, %g); await lab.still(9000); }" % (x, y, z, yaw)
    m.repeat("fly over the map", go, warm=1, times=1, slack={"geometries": 25, "textures": 25, "models": 12, "js": 4, "buffers": 6, "listeners": 5, "nodes": 60, "dom": 20}, rest=1, timeout=180)
    left = m.lab.js("const s = app.streamer, M = app.editor.models, "
                    "on = M.shownNow().ids, keep = new Set([...(s.keepModels?.() || []), ...(s.near || []), ...s.queue]); return [...M.ready].filter(([id, t]) => t && !on.has(id) && !keep.has(id)).length;")
    if left > 300:
        m.fail("%d models that are not on the map stay in memory (the limit is 300)" % left)
    else:
        m.say("ok      models left in memory that are not on the map: %d" % left)
    m.memory("after flying")


def part_edit(m):
    """moving, copying, deleting, undoing and a key held down"""
    pick = "const p = app.project, ed = app.editor, uids = p.objects.slice(0, 12).map(o => o.uid); ed.select(uids); await lab.wait(60); "
    end = " while (p.undoStack.length > lab.steps) { lab.$('#btnUndo').click(); await lab.wait(25); } ed.select([]); await lab.wait(60);"
    m.lab.js("lab.steps = app.project.undoStack.length;")
    m.repeat("move and undo", pick + "ed.nudge(3, 0, 0); await lab.wait(40);" + end)
    m.repeat("copy and undo", pick + "ed.duplicateSelection(); await lab.wait(120); ed.cancelPlacing?.();" + end)
    m.repeat("delete and undo", pick + "ed.deleteSelection(); await lab.wait(120);" + end)
    m.repeat("remove many buildings and undo", "const A = await import('/js/editor/mapArea.js'), R = await import('/js/editor/removals.js'), ed = app.editor, p = app.project, n = p.removed.length; await lab.cam(2400, -1700, 160, 0); "
             "ed.removeWorld((await A.splitGround(ed, A.sameFile(ed, 'lae2'))).rest); if (p.removed.length < n + 900) throw new Error('few buildings removed: ' + p.removed.length); R.removalLines(p); await lab.still(6000); "
             "p.undo(); if (p.removed.length !== n) throw new Error('the undo left buildings removed'); await lab.still(6000);", warm=2, times=3, slack={"js": 1, "buffers": 1, "models": 6, "geometries": 8, "textures": 8}, rest=5.5)
    # (the red of what a brush would take where the mouse is: ui/demolish.js and ui/brush.js)
    m.repeat("aim the brushes that take away", "const dom = app.vp.renderer.domElement, g = dom.getBoundingClientRect(); "
             "for (const [button, mode] of [['#btnDemolish', '.demolish-panel [data-mode=brush]'], ['#btnBrush', '.brush-panel [data-b=erase]']]) { "
             "lab.$(button).click(); await lab.wait(60); lab.$(mode).click(); let red = 0; "
             "for (let k = 0; k < 25; k++) { dom.dispatchEvent(new PointerEvent('pointermove', { clientX: g.left + 40 + k * 9, clientY: g.top + g.height * 0.6 - k * 5, bubbles: true })); "
             "await lab.wait(20); red = Math.max(red, app.editor.redMarks.over.size + app.editor.redMarks.group.children.length); } "
             "if (button === '#btnDemolish' && !red) throw new Error('nothing in red under the brush'); "
             "lab.$(button).click(); await lab.wait(60); if (app.editor.redMarks.over.size || app.editor.redMarks.group.children.length) throw new Error('the red stayed'); }")
    # (what a click of the object brush would paint, on the map before it: ui/brushPreview.js)
    m.repeat("aim the brush that paints", "const dom = app.vp.renderer.domElement, g = dom.getBoundingClientRect(), of = '.brush-panel '; "
             "lab.$('#btnBrush').click(); await lab.wait(60); const pick = lab.$(of + '[data-mixes]'); pick.value = 'r4'; pick.dispatchEvent(new Event('change', { bubbles: true })); "
             "for (let n = 0; n < 60 && [818, 819, 820, 821, 822, 855, 856].some(id => !app.models.ready.has(id)); n++) await lab.wait(100); let most = 0; "
             "const shown = () => app.vp.scene.children.filter(c => c.name === 'brushPreview').reduce((n, c) => n + c.children.filter(o => o.visible).length, 0); "
             "for (let k = 0; k < 25; k++) { dom.dispatchEvent(new PointerEvent('pointermove', { clientX: g.left + 40 + k * 9, clientY: g.top + g.height * 0.6 - k * 5, bubbles: true })); await lab.wait(30); most = Math.max(most, shown()); } "
             "if (!most) throw new Error('nothing to paint under the brush'); lab.$('#btnBrush').click(); await lab.wait(60); if (shown()) throw new Error('the preview stayed');")
    held = m.lab.js(pick + "const n = p.undoStack.length; for (let k = 0; k < 30; k++) { ed.nudge(0, 0, 0.25, true); await lab.wait(15); } const steps = p.undoStack.length - n;" + end + " return steps;")
    if held == 1:
        m.say("ok      a key held down is one step of undo")
    else:
        m.fail("a key held down made %s steps of undo" % held)


def tools(menu):
    """opening and closing each tool of a category of the top bar"""
    def part(m):
        ids = m.lab.js("const T = await import('/js/ui/topbar.js'); return Object.entries(T.TOOLS).filter(([, x]) => x.menu === '%s' && (!x.only || x.only === '%s')).map(([id]) => id);" % (menu, m.mode))
        for i in ids:
            if i in ("btnTheme", "btnLanguage"):
                continue
            # (the traffic picks other people and vehicles at each opening, which leave memory later: here always the same car
            #  and the same person, so what stays is a leak)
            pick = "const R = Math.random; try { for (const x of [0.2, 0.8]) { Math.random = () => x; %s } } finally { Math.random = R; }" if i == "btnTraffic" else "%s"
            m.repeat(i, pick % ("const b = lab.$('#%s'); b.click(); await lab.wait(450); lab.shut(); if (b.getAttribute('aria-pressed') === 'true') b.click(); "
                        "document.activeElement?.blur?.(); document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true })); await lab.wait(120);" % i), warm=2, times=3)
    part.__doc__ = "opening and closing each tool of the category '%s'" % menu
    return part


PANEL = "{ const P = await import('/js/ui/resourcePanel.js'); P.%sResourcePanel(); } "


def part_windows(m):
    """the windows for importing and exporting, the panel of the resource use and the change of language"""
    for i in ("btnExport", "btnImport"):
        m.repeat(i, "lab.$('#%s').click(); await lab.wait(700); lab.shut(); await lab.wait(120);" % i, warm=2, times=3)
    m.repeat("panel of the resource use", PANEL % "open" + "await lab.wait(2300); " + PANEL % "close" + "await lab.wait(120);", warm=2, times=3)
    asked = m.lab.js("const F = window.fetch; let n = 0; window.fetch = function (u) { n += String(u).includes('/api/resources'); return F.apply(this, arguments); }; "
                     + PANEL % "open" + "await lab.wait(2300); const a = n; " + PANEL % "close" + "await lab.wait(2300); window.fetch = F; return [a, n - a];")
    if asked[0] < 2 or asked[1]:
        m.fail("the panel of the resource use asked the server %d times open and %d closed" % tuple(asked))
    m.repeat("language", "const L = await import('/js/ui/i18n.js'); await L.setLanguage('en'); await lab.wait(250); await L.setLanguage('pt'); await lab.wait(250);", warm=1, times=3)


def part_walk(m):
    """Test in editor: starting, walking and leaving"""
    m.repeat("Test in editor", "const C = await import('/js/ui/testCommon.js'), W = await import('/js/ui/walkTest.js'); await lab.cam(2495, -1690, 18, 0.9); await lab.still(6000); C.walkHere(); "
             "await lab.until(() => W.walkNow()); await lab.wait(1500); const key = (type) => window.dispatchEvent(new KeyboardEvent(type, { key: 'w', code: 'KeyW', bubbles: true })); "
             "key('keydown'); await lab.wait(1500); key('keyup'); W.stopWalk(); await lab.wait(400);", warm=2, times=3, slack={"js": 1, "buffers": 1, "models": 3, "geometries": 4, "textures": 4}, rest=1)
    m.lab.js("const C = await import('/js/ui/testCommon.js'), W = await import('/js/ui/walkTest.js'); C.walkHere(); await lab.until(() => W.walkNow()); await lab.wait(2500);")
    m.processor("test standing still")
    m.lab.js("(await import('/js/ui/walkTest.js')).stopWalk(); await lab.wait(300);")


PLAYED = ("await act('test_map', { do: 'editor', at: [2495, -1687] }); "
          "const told = await act('play_test', { set: { vehicle: 'Infernus' }, steps: [{ wait: 0.5 }, { go: [2495, -1672] }, { leave: true }, { hold: 'W', seconds: 1 }, { press: 'Shift' }] }); "
          "if (!/\\n?1\\. waited/.test(told.text || told)) throw new Error('the test was not played: ' + String(told.text || told).slice(0, 150)); "
          "await act('test_map', { do: 'stop' }); await lab.wait(700); if (walking()) throw new Error('the test did not end'); ")


def part_ai(m):
    """the control by AI: turned on with nothing to do, and a proposal made, seen, refused, accepted and undone"""
    # (a function of the editor that the AI cannot use, or does not know of, is a fault: a new tool goes in ai/guide.js)
    left = m.lab.js("await import('/js/ai/tools.js'); const G = await import('/js/ai/guide.js'), C = await import('/js/ai/commands.js'), A = await import('/js/ai/actions.js'); "
                    "const odd = [...Object.entries(C.COMMANDS), ...Object.entries(A.ACTIONS)].flatMap(([n, d]) => Object.entries(d.args).filter(([, [type]]) => !type.includes('|') && !C.TYPES[type.replace('!', '')]).map(([k]) => n + '.' + k)); "
                    "const told = await G.findCommands({ names: Object.keys(C.COMMANDS).filter(G.commandHere) }); return [...G.unmapped(), ...odd, ...(told.includes('undefined') ? ['an undefined text'] : [])];", 30)
    if left:
        m.fail("the map of the functions for the AI is not complete: %s" % ", ".join(left))
    # (every tool is opened, and no button or field on the screen may be out of its reach: a new kind of window goes in ROOTS of ai/windows.js)
    left = m.lab.js("const W = await import('/js/ai/windows.js'), out = {}, note = (n) => { for (const x of W.outOfReach()) out[x] ||= n; }; note('the start'); "
                    "for (const [n, id] of Object.entries(W.OPENERS())) { const b = lab.$('#' + id); b.click(); await lab.wait(300); note(n); lab.shut(); "
                    "if (b.getAttribute('aria-pressed') === 'true' && id !== 'btnSnap') b.click(); await lab.wait(60); } return Object.entries(out).map(([x, n]) => `${x} (${n})`);", 90)
    if left:
        m.fail("the AI does not reach these: %s" % ", ".join(left[:20]))
    name, x, y, z, yaw, pitch = next(p for p in PLACES if p[0] == STILL[0])
    m.lab.js("app.editor.select([]); await lab.cam(%g, %g, %g, %g, %g); await lab.still(12000); lab.$('#btnAi').click(); await lab.wait(300); lab.$('.ai-panel [data-b=on]').click(); "
             "await lab.until(() => lab.$('.ai-panel [data-b=off]')); await lab.wait(6000);" % (x, y, z, yaw, pitch), 60)
    c = m.processor("still, with the control by AI on")
    if c["draws"] > 8:
        m.fail("the control by AI makes the map be drawn %.0f times a second" % c["draws"])
    m.lab.js("lab.$('.ai-panel [data-b=off]').click(); await lab.wait(500); lab.shut(); if (lab.$('#btnAi').getAttribute('aria-pressed') === 'true') lab.$('#btnAi').click();")
    make = ("const C = await import('/js/ai/commands.js'), D = await import('/js/ai/draft.js'), L = await import('/js/ai/picture.js'), V = await import('/js/ui/aiPreview.js'), p = app.project, n = p.objects.length; "
            "const job = { say() {}, check() {}, onStop() { return () => {}; }, stopped: '' }; "
            "await C.runCommands({ title: 'Meter', commands: [{ name: 'along_street', args: { models: 1226, at: [2150, -1628], spacing: 20 } }, { name: 'remove_buildings', args: { at: [2150, -1628], radius: 30 } }] }, job); "
            "const rows = [...D.draftNow().rows().values()]; if (rows.length < 8) throw new Error('a proposal of only ' + rows.length + ' items'); "
            "await L.takeLook({ from: 'top' }, job); await L.takeLook({ from: 'south' }, job); await V.showProposal(rows); await lab.wait(200); ")
    room = {"js": 1, "buffers": 1, "models": 6, "geometries": 8, "textures": 8}
    m.repeat("a proposal refused", make + "D.closeDraft(); await V.showProposal(null); await lab.wait(100); if (p.objects.length !== n) throw new Error('something of the draft went into the project');", warm=2, times=3, slack=room, rest=5.5)
    m.repeat("a proposal accepted and undone", make + "D.acceptDraft(); await V.showProposal(null); await lab.wait(200); if (p.objects.length <= n) throw new Error('nothing was accepted'); p.undo(); await lab.wait(100); "
             "if (p.objects.length !== n) throw new Error('one undo did not take it back');", warm=2, times=3, slack=room, rest=5.5)
    does = ("const { ACTIONS } = await import('/js/ai/actions.js'), { OPENERS } = await import('/js/ai/windows.js'), { walking } = await import('/js/ui/walkTest.js'); await import('/js/ai/tools.js'); "
            "const job = { session: 'meter', client: { name: 'Meter' }, say() {}, check() {}, onStop() { return () => {}; }, stopped: '' }, act = (name, args) => ACTIONS[name].run(args, job); ")
    m.repeat("a test in the editor played by the AI", does + PLAYED, warm=2, times=3, slack={"js": 2, "buffers": 2, "models": 8, "geometries": 12, "textures": 12}, rest=5.5)
    # (the traffic always with the same people and vehicles, as in the part of the tools)
    m.repeat("the windows used by the AI", does + "const R = Math.random; for (const name of Object.keys(OPENERS())) { const same = name === 'traffic'; if (same) Math.random = () => 0.2; "
             "try { await act('use_window', { name }); await lab.wait(same ? 450 : 60); if (same) { lab.shut(); await lab.wait(120); } } finally { Math.random = R; } } lab.shut();", warm=1, times=2, slack=room, rest=5.5)


# Every command and action, with nothing, and with a wrong value in each argument, one after the other
ODD = """
const A = await import('/js/ai/actions.js'), C = await import('/js/ai/commands.js'), G = await import('/js/ai/guide.js'), D = await import('/js/ai/draft.js'); await import('/js/ai/tools.js');
const job = { session: 'odd', client: { name: 'Meter' }, say() {}, check() {}, onStop() { return () => {}; }, stopped: '' };
const S = window.__odd ||= { i: 0, list: [], said: {} };
if (!S.list.length) {
  const at = [2495, -1687], good = { number: 5, whole: 2, yes: true, text: 'Meter', xy: at, points: [at, [2510, -1687]], area: [at, [2510, -1687], [2510, -1670]], model: 1226, models: [1226], items: 'selected', list: [{ model: 1226, at }], any: {} };
  const wrong = { number: [-1e9], whole: [-1], yes: ['x'], text: [''], xy: ['x'], points: [[at, at]], area: [[at, at, at]], model: [99999999], models: ['x'], items: [['x'], [null]], list: [[{}], [null]], any: [5, [], [{}]] };
  const one = (type) => { const b = type.replace('!', ''); return b.includes('|') ? b.split('|')[0] : good[b]; }, bad = (type) => wrong[type.replace('!', '')] || [5];
  // (what a command needs before its other values are looked at; k: the argument that is wrong)
  const p = app.project, line = { from: at, to: [2600, -1600] };
  const needs = {
    attach: () => ({ to: p.vehicles[0]?.uid }), npc: () => ({ items: [p.actors[0]?.uid] }), race_points: (k) => ({ race: p.races[0]?.uid, ...(['add', 'after', 'auto', 'again', 'remove', 'order'].includes(k) ? (k === 'after' || k === 'auto' ? { add: at } : {}) : { points: [0] }) }),
    sequence: () => ({ steps: [{ type: 'goto', at }], ...(p.mode === 'sp' ? { start: at } : {}) }), entrance: () => ({ out: { at, rz: 0 }, in: { at: [2510, -1687], rz: 0 } }), reference_image: (k) => (k === 'file' ? {} : { image: 'Meter' }), go_to: () => ({ at }),
    repeat: () => ({ items: 'selected', type: 'line', count: 3, step: [5, 0] }), scatter: (k) => (k === 'mix' ? {} : { models: [{ model: 700 }] }), arena: () => ({ size: 40 }), house: () => ({ rooms: [{ type: 'living', size: 6 }] }), park_vehicles: () => ({ models: [411], at }), add_race: (k) => (k === 'points' || k === 'block' ? {} : { points: [at, [2510, -1660], [2530, -1687]] }), own_model: (k) => (['file', 'game', 'join'].includes(k) ? {} : { game: 1226, ...(k === 'items' ? {} : { at }) }), change_textdraws: () => ({ items: [p.textDraws[0]?.uid] }),
    set_zone: (k) => ({ ...line, kind: k === 'sphere' || k === 'sound' || k === 'on' ? 'sound' : k === 'effects' || k === 'turn' ? 'effects' : k === 'light' ? 'light' : 'name' }),
    sky: (k) => ({ weathers: 1, ...(['set', 'copy', 'preset', 'reset'].includes(k) ? {} : { set: { farClip: 900 } }) }), zone_traffic: (k) => ({ types: 'business', ...(k === 'reset' ? {} : { set: { cars: 10 } }) }),
    add_water: (k) => (k === 'fill' || k === 'depth' || k === 'brim' ? { fill: at } : { area: good.area, z: 20 }), handling: (k) => ({ vehicles: 'Infernus', ...(k === 'times' || k === 'reset' ? {} : { set: { maxSpeed: 200 } }) }),
  };
  const all = [...Object.entries(C.COMMANDS).filter(([n]) => G.commandHere(n)).map((x) => [true, ...x]), ...Object.entries(A.ACTIONS).filter(([n, d]) => !['test_map', 'projects', 'make_mod'].includes(n) && (!d.only || d.only === app.project.mode)).map((x) => [false, ...x])];
  for (const [cmd, n, d] of all) {
    const base = Object.fromEntries(Object.entries(d.args).filter(([, [ty]]) => ty.endsWith('!')).map(([k, [ty]]) => [k, one(ty)]));
    S.list.push([cmd, n, {}]);
    for (const [k, [ty]] of Object.entries(d.args)) for (const v of bad(ty)) S.list.push([cmd, n, { ...base, ...needs[n]?.(k), [k]: v }]);
  }
}
"""
ODD_RUN = """
const end = performance.now() + 2500, out = [];
while (S.i < S.list.length && performance.now() < end) {
  const [cmd, n, args] = S.list[S.i++], said = `${n} ${JSON.stringify(args).slice(0, 90)}`;
  const run = cmd ? C.runCommands({ title: 'Meter', commands: [{ name: n, args: structuredClone(args) }] }, job) : A.editorAction({ name: n, args: structuredClone(args) }, job);
  const heard = (text) => { const q = S.said[n] ||= {}; q[text] = (q[text] || 0) + 1; };
  const told = await Promise.race([run.then(() => (heard('ok'), ''), (e) => (heard(e.message), e.constructor.name === 'AiError' ? '' : `${said}: ${e.constructor.name}, ${e.message}`)), lab.wait(15000).then(() => `${said}: no answer in 15 s`)]);
  if (told) out.push(told);
  lab.shut(); if ((D.draftNow()?.rows().size || 0) > 100) D.closeDraft();
}
return [S.i, out];
"""


def part_odd(m):
    """the control by AI with wrong arguments in every command and action: always an answer that explains, soon"""
    # (what opens the game or another project is left out, and every question to the user is refused)
    m.lab.js("window.__no = setInterval(() => { const d = lab.$('#dlgConfirm'); if (d.open) d.close(); }, 100); app.editor.select([app.project.objects.find((o) => !o.attach?.to && !o.locked).uid]);")
    # (a race and a reference image to give the wrong values to: the example has none)
    m.lab.js("const C = await import('/js/ai/commands.js'), D = await import('/js/ai/draft.js'), I = await import('/js/editor/refImages.js'), job = { say() {}, check() {}, onStop() { return () => {}; }, stopped: '' }, dot = Object.assign(document.createElement('canvas'), { width: 8, height: 8 }); "
             "await C.runCommands({ title: 'Meter', commands: [{ name: 'add_race', args: { points: [[2495, -1687], [2510, -1660], [2530, -1687]], auto: false } }] }, job); D.acceptDraft(); "
             "app.project.refImages = [I.newRefImage(I.putRefPic(dot.toDataURL('image/png'), 8, 8), 'Meter', { x: 2495, y: -1687, z: 13 })]; if (!app.project.races.length) throw new Error('no race was made');", 30)
    todo, done = m.lab.js(ODD + "return S.list.map(([, n, a]) => n + ' ' + JSON.stringify(a).slice(0, 90));", 30), 0
    while done < len(todo):
        try:
            done, wrong = m.lab.js(ODD + ODD_RUN, 25)
        except RuntimeError as e:
            raise RuntimeError("the editor stopped answering after %s: %s" % (todo[done], e))
        for text in wrong:
            m.fail(text)
    # (a command that says the same thing to almost all of them refuses something else first: its wrong values were not tested, and it needs a line in `needs`)
    same = m.lab.js("return Object.entries(window.__odd.said).filter(([, q]) => { const a = Object.values(q), all = a.reduce((x, y) => x + y, 0), most = Math.max(...a); return !q.ok && all > 4 && most > all * 0.6; }).map(([n]) => n);")
    m.say("%d wrong uses%s" % (done, "; not reached: " + ", ".join(same) if same else ""))
    m.lab.js("clearInterval(window.__no); (await import('/js/ai/draft.js')).closeDraft(); lab.shut(); app.project.refImages = []; app.project.undo(); delete window.__odd;")


def part_media(m):
    """a photo and a poster"""
    # (the file of a photo is given a minute to be saved, and then leaves memory: here it is given a second)
    m.lab.js("const later = window.setTimeout; window.setTimeout = (f, ms, ...a) => later.call(window, f, ms === 60000 ? 1000 : ms, ...a);")
    m.repeat("photo", "const M = await import('/js/ui/media.js'); M.openMedia('photo'); await lab.wait(150); await M.takePhoto(); await lab.until(() => !M.mediaBusy(), 60000); lab.shut(); await lab.wait(1200);",
             warm=1, times=2, slack={"js": 1, "buffers": 2}, rest=2)
    m.repeat("poster", "const M = await import('/js/ui/media.js'); M.openMedia('poster'); await lab.wait(150); const set = (s, v) => { const e = lab.$(s); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); e.dispatchEvent(new Event('input', { bubbles: true })); }; "
             "set('#mediaRegion', 'project'); set('#mediaPosterSize', '2048'); await M.makePoster(); await lab.until(() => !M.mediaBusy(), 90000); lab.shut(); await lab.still(9000);",
             warm=2, times=2, slack={"js": 2, "buffers": 4, "geometries": 20, "textures": 20, "models": 10}, rest=6, timeout=180)
    m.memory("after the poster")


def part_idle(m):
    """the processor with nobody touching the editor, and with its window minimized"""
    m.lab.js("app.editor.select([]);")
    for name, x, y, z, yaw, pitch in PLACES:
        m.lab.js("await lab.cam(%g, %g, %g, %g, %g); await lab.still(12000); await lab.wait(6000);" % (x, y, z, yaw, pitch), 60)     # (the lamps and the shadows of a place are laid one by one)
        c = m.processor("still: " + name)
        if name in STILL and c["draws"] > 8:
            m.fail("the same picture is drawn %.0f times a second with nothing moving in it" % c["draws"])
        if name not in STILL and c["draws"] < 25:
            m.fail("what moves in sight is drawn only %.0f times a second" % c["draws"])
        if name == STILL[0]:
            m.lab.js(PANEL % "open" + "await lab.wait(1000);")
            c = m.processor("still, with the panel of the resource use", seconds=2)               # (one look of the panel in each)
            m.lab.js(PANEL % "close")
            if c["draws"] > 8:
                m.fail("the panel of the resource use makes the map be drawn %.0f times a second" % c["draws"])
    m.lab.minimize()
    c = m.processor("minimized")
    m.lab.minimize(False)
    if c["draws"] > 0.5:
        m.fail("the map is drawn %.1f times a second with the window minimized" % c["draws"])
    if m.lab.cpu(2)["draws"] < 20:
        m.fail("the map does not move again when the window comes back")
    left = m.lab.js("return [...window.__lab.intervals.values()];")
    m.say("timers running: %d (%s)" % (len(left), "; ".join(sorted(x.split(" < ")[0] for x in left))))


def part_server(m):
    """serve.py: the same requests again and again"""
    pid = m.lab.server.pid
    ask = ("const P = await import('/js/ui/projects.js'); for (let k = 0; k < 40; k++) { app.project.touch?.(); await P.saveNow({ force: true }); for (const u of ['/api/projects', '/api/logs', '/api/resources', "
           "'/api/versions/' + encodeURIComponent(app.project.name)]) await (await fetch(u + '?mode=' + app.project.mode).catch(e => { throw new Error(u + ' ' + k + ': ' + e.message); })).arrayBuffer(); }")
    m.lab.js(ask, 120)
    a = process_use(pid)
    m.lab.js(ask, 120)
    b = process_use(pid)
    if not a or not b:
        m.say("not measured on this system")
        return
    grew = b[0] - a[0] > 4 or b[1] - a[1] > 20
    if grew:
        m.lab.js(ask, 120)
        c = process_use(pid)
        if c[0] - b[0] > 4 or c[1] - b[1] > 20:
            m.fail("serve.py: %.1f > %.1f > %.1f MB, %d > %d > %d handles" % (a[0], b[0], c[0], a[1], b[1], c[1]))
            return
        b = c
    m.number("server MB", b[0], "mb")
    m.say("ok      serve.py: %.1f MB, %d handles" % (b[0], b[1]))
    log = os.path.join(m.lab.base, "data", "logs")
    m.say("logs: %.2f MB" % folder_size(log)[0])


PARTS = {"open": part_open, "projects": part_projects, "fly": part_fly, "edit": part_edit, "create": tools("create"), "map": tools("map"), "resources": tools("resources"),
         "settings": tools("settings"), "windows": part_windows, "walk": part_walk, "ai": part_ai, "odd": part_odd, "media": part_media, "idle": part_idle, "server": part_server}


# ---------------------------------------------------------------------------  the reference

def compare(mode, numbers, reference):
    """The numbers far from the ones of the reference: [text]."""
    out = []
    ref = reference.get(mode) or {}
    speed = numbers["pace"][0] / ref["pace"][0] if "pace" in numbers and "pace" in ref else 1
    if not 0.75 < speed < 1.35:
        print("    The processor is %.1f times %s than in the reference: CPU and seconds are not compared." % (max(speed, 1 / speed), "slower" if speed > 1 else "faster"))
    for key, (value, kind) in numbers.items():
        was = ref.get(key)
        if was is None or kind == "pace" or (kind in ("cpu", "s") and not 0.75 < speed < 1.35):
            continue
        times, more = FAR[kind]
        if value > was[0] * times and value - was[0] > more:
            out.append("%s %s: %g, and the reference is %g" % (mode, key, value, was[0]))
    return out


def main():
    ap = argparse.ArgumentParser(description="The meter of the memory and the CPU of the editor.")
    ap.add_argument("--gta", help="folder of GTA San Andreas (default: the one the editor finds)")
    ap.add_argument("--browser", help="the .exe of Edge or Chrome")
    ap.add_argument("--mode", choices=("mp", "sp", "both"), default="both")
    ap.add_argument("--only", help="the parts to run, with commas")
    ap.add_argument("--list", action="store_true", help="lists the parts")
    ap.add_argument("--save-reference", action="store_true", help="writes the numbers of this run to resource_reference.json")
    ap.add_argument("--clean", action="store_true", help="deletes the pictures kept between two runs")
    a = ap.parse_args()
    if a.list:
        for name, f in PARTS.items():
            print("%-10s %s" % (name, f.__doc__))
        return 0
    if a.clean:
        shutil.rmtree(WORK, ignore_errors=True)
        print("Deleted: " + WORK)
        return 0
    only = [x.strip() for x in a.only.split(",")] if a.only else list(PARTS)
    wrong = [x for x in only if x not in PARTS]
    if wrong:
        ap.error("no such part: %s (see --list)" % ", ".join(wrong))
    game = game_open()
    if game:
        print("Not run: %s is open. Close the game and run it again." % game)
        return 2
    os.makedirs(WORK, exist_ok=True)
    why = disturbed()
    if why:
        print("MB, CPU and seconds are left out: %s." % why)
    try:
        with open(REFERENCE, encoding="utf-8") as f:
            reference = json.load(f)
    except (OSError, ValueError):
        reference = {}
    failed, far, saved, t0 = [], [], {}, time.time()
    for mode in ("mp", "sp") if a.mode == "both" else (a.mode,):
        lab = Lab(mode, a.gta, a.browser)
        meter = Meter(lab, mode, not why)
        lab.watch()
        print("%s" % ("Multiplayer" if mode == "mp" else "Singleplayer"), flush=True)
        try:
            t = time.time()
            lab.start_server([("Check A", sample(mode)), ("Check B", sample(mode, 24))])
            server = time.time() - t
            lab.start_browser()
            lab.times = (server,) + lab.open_editor("Check A")
            here = computer(lab)
            lab.js("await lab.still(30000);", 60)
            if only[0] != "open":                                       # (the editor goes on reading for some seconds after the city is in sight)
                lab.js("await lab.still(30000); await lab.wait(5600); await lab.still(9000);", 60)
            for name in only:
                meter.part = name
                t = time.time()
                print("  " + name, flush=True)
                PARTS[name](meter)
                meter.say("(%d s)" % (time.time() - t))
        except (RuntimeError, OSError) as e:
            if not lab.game:
                meter.fail(str(e).split("\n")[0][:300])
                if lab.cdp and "fetch" in str(e):
                    for line in lab.lost_requests():
                        meter.say("        " + line)
        finally:
            lab.close()
        game = lab.game or game_open()
        if game:                                            # (the numbers of a run with a game in the middle are worth nothing: none is kept)
            print("\nStopped: %s was opened. Nothing of this run counts." % game)
            return 2
        failed += meter.failed
        saved[mode] = meter.numbers
        if meter.numbers and reference.get("computer") == here:
            far += compare(mode, meter.numbers, reference)
        saved["computer"] = here if meter.numbers else saved.get("computer")
    print()
    for x in far:
        print("WARNING  " + x)
    for x in failed:
        print("FAILED   " + x)
    print("%s in %d s." % ("%d failed" % len(failed) if failed else "Passed", time.time() - t0))
    if a.save_reference and not failed and not why:
        same = reference.get("computer") == saved["computer"]
        out = {"version": version(), "computer": saved["computer"]}
        for mode in ("mp", "sp"):
            was, now = (reference.get(mode) or {}) if same else {}, saved.get(mode, {})
            slower = now["pace"][0] / was["pace"][0] if "pace" in now and "pace" in was else 1
            if slower >= 1.35:                              # (a computer saving energy would leave a reference no leak goes over)
                print("%s not saved: the processor is %.1f times slower than in the reference. Run it again." % (mode, slower))
                now = {}
            out[mode] = dict(was, **now)
        with open(REFERENCE, "w", encoding="utf-8", newline="\n") as f:
            json.dump(out, f, indent=1, sort_keys=True)
            f.write("\n")
        print("Reference saved: " + REFERENCE)
    elif a.save_reference:
        print("Reference not saved: " + ("a part failed" if failed else why))
    return 1 if failed else 0


def version():
    with open(os.path.join(lab_file.ROOT, "serve.py"), encoding="utf-8") as f:
        for line in f:
            if line.startswith("VERSION = "):
                return line.split('"')[1]
    return ""


if __name__ == "__main__":
    sys.exit(main())
