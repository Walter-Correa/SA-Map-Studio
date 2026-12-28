# Memory and CPU use

[← Documentation Hub](../README.md)

What the editor keeps in memory, for how long, what makes it use the processor, and where to look when a number goes up.
The meter at the end repeats the actions of the editor and tells what does not come back to normal.

## Contents

- [The four parts](#the-four-parts)
- [Normal use, cache, garbage or leak](#normal-use-cache-garbage-or-leak)
- [Where to look first](#where-to-look-first)
- [The page](#the-page)
- [The graphics card](#the-graphics-card)
- [What uses the processor](#what-uses-the-processor)
- [The local server](#the-local-server)
- [The disk](#the-disk)
- [The meter](#the-meter)
- [Reference values](#reference-values)

## The four parts

The editor is several processes. The Task Manager adds up all of them under **SA Map Studio**; open the group to see each
one.

| Part | Process | What it holds |
|---|---|---|
| The page | WebView2, `--type=renderer` | The project, the models and textures read from the game, the undo history, the interface |
| The graphics card | WebView2, `--type=gpu-process` | The textures and shapes on the map, and the pictures of every canvas |
| The window | WebView2, the process without a `--type`, and its helpers | The window, the network, the sound |
| The local server | `sa-map-studio.exe` (`serve.py`) | The game files being read, the projects being saved, the tests |

**Logs > Copy resource usage** copies what each one uses now (see [Resource usage](../both-modes/interface.md#resource-usage)), and
**Logs > Watch resource usage** shows it as it happens (see [Watch resource usage](../both-modes/interface.md#watch-resource-usage)).

## Normal use, cache, garbage or leak

| | What it is | How it looks | What to do |
|---|---|---|---|
| **Normal use** | What is on the map and in the project now | Goes up with the project and with the view distance, and comes down with them | Nothing |
| **Cache** | What was used before and is kept so that it does not have to be read again | Goes up to a limit and stays there | Check that it has a limit, and that the limit is in the tables below |
| **Garbage** | What nothing uses any more and was not collected yet | Goes up while the camera travels; falls at once when it is collected (`js/ui/memory.js`) | Nothing, unless it is made at every picture |
| **Leak** | What nothing needs but something still points to | Goes up a little at each repetition of the same action, and never comes down, not even after the collection | Fix it: repeat the action with the meter and compare the counts |

One big number says little. The same action done 3 times with the same result each time is fine; 3 times with a bit more
each time is a leak, however small.

## Where to look first

| What goes up | Look at |
|---|---|
| The page, while flying over the map | `models` in `js/world/models.js` (the limit of 300 models), then `js/world/streamer.js` |
| The page, while editing | The undo history: `js/editor/project.js`, and the history of the tool that is open |
| The page, each time a window opens | The list the window draws: it must be made in parts and emptied when it closes |
| The page, after switching projects | The listeners of `app.on('project')`: whoever keeps something of a project drops it there |
| The graphics card, textures | `releaseTxds()` in `js/world/models.js`, and pictures made on a canvas (each size or color is another one) |
| The graphics card, shapes | `dispose()` of what a tool draws on the map: the tool is closed and opened again |
| The graphics card, with the TextDraws open | `js/editor/tdrender.js` and `js/editor/modelPreview.js` |
| The processor, with nothing being done | `js/editor/stillPicture.js`: something in sight changes at every picture; then the [timers](#timers) |
| The processor, while something is dragged | What runs on `pointermove`, and `syncSome()` in `js/editor/editor.js` |
| The local server, memory | Files read whole (`read()`) instead of in parts, and the lists kept by path or by project |
| The local server, processor | A request repeated by a timer of the page: the network tab of the browser shows it |
| The disk | The [table of the folders](#the-disk) |

## The page

| What it keeps | Limit | When it is freed | File |
|---|---|---|---|
| Models of the game (shapes, materials) | 300; the ones on the map always stay | The ones not used for longest, every 5 s with the camera moving, down to 85% of the limit | `js/world/models.js` (`evict`), `js/world/streamer.js` |
| Archives of textures (TXD) | Only the ones of a loaded model or of something on the map | With the models | `js/world/models.js` (`releaseTxds`) |
| Changed materials (texture, color or text of an object) | 4000 | The oldest ones; the ones of a texture that was freed, with it | `js/world/models.js` (`overrides`) |
| Texts written on objects | 64 MB or 300 | The oldest ones that are not on the map, when a text is made or a project closes | `js/world/models.js` (`trimTexts`) |
| Reading in the background | 2 to 4 workers | After 15 s without work only one stays | `js/world/models.js` (`LoaderPool`) |
| Animations of people | `ped.ifp` and the 10 last libraries | The oldest ones | `js/world/pedAnim.js` |
| People that move | The 40 nearest, up to 160 m | The others stand still | `js/world/pedAnim.js` |
| Collision for the ground and the test | The archives that were asked for; the fine index leaves after 60 s | With another game folder or another set of mods | `js/world/groundCol.js` |
| Which models are ground | One short entry for each model asked about | With the collision archives | `js/world/groundModels.js` |
| Lines of the removed buildings | The last list asked | With another list, or another project | `js/editor/removals.js` |
| Holes left by removed buildings | One entry for each building the project removes | At each check | `js/editor/removalChecks.js` |
| Collision of a model (view, export) | 16 archives | The oldest ones | `js/world/collision.js` |
| Particles | 6000 of 80 effects | When the effect goes out of sight | `js/world/objectEffects.js` |
| Shadows the sun throws | 240,000 points, up to 90 m | Made again as the camera moves | `js/world/castShadows.js` |
| Light of the lamps on the ground | 60,000 points | Made again as the camera moves | `js/world/lampPools.js` |
| Vegetation of the ground | 18,000 plants and 360 objects | When the camera moves away or the vegetation is hidden | `js/world/vegetation.js` |
| Ground the vegetation grows on | The archives of collision that were asked for (around the camera, or under the Demolish tool) | 60 s after the vegetation is hidden, or after the tool closes with it hidden | `js/world/vegetation.js` (`letGo`) |
| Red of what a brush would take | 600 models in red; the others are boxes | At each move of the mouse, only what changed; all of it when the mouse leaves the map | `js/editor/redMarks.js` |
| Preview of what the brush paints | The objects of one circle (160), and up to 40 copies of each model out of sight | When the mouse leaves the map, with the eraser, or when the brush closes | `js/ui/brushPreview.js` |
| Ground around the brush | One piece, a little larger than the circle | Made again when the circle leaves it, when the map around changes, or after 3 s; let go when the brush closes | `js/editor/groundPatch.js` |
| Proposal of the AI | One, with up to 1,000 items; it copies only the items the AI touches, and draws again only what changed | When it is accepted, refused or discarded, with another project, or when the control by AI is turned off | `js/ai/draft.js`, `js/ui/aiPreview.js`, `js/ui/aiLive.js` |
| What the AI last knew of the project | For 8 conversations, the rooms of each construction, where the user was when it was last told, and which steps came from the AI, while the undo of the project has them. The project itself is not held | The oldest ones; a conversation when it ends | `js/ai/moment.js` |
| Models of its own in a proposal of the AI | 256 MB of files that exist only in the memory; a command that would pass it is refused | When the proposal is accepted (they become files of the project), or when nothing of it uses them | `js/ui/customModels.js` (`holdModel`), `js/ai/held.js` |
| Draft of the AI kept on the disk | One for each project, written 1.2 s after a change, with the models of its own | When it is accepted, refused or discarded, with the project, or after 60 days | `js/ai/keep.js`, `ai_drafts.py` |
| Chat with the AI | The last 200 messages, of up to 4,000 characters from the user | When the editor closes; the page keeps them in `sessionStorage` to go on after loading again | `js/ai/chat.js`, `js/ui/aiChat.js` |
| Reports of the tests of the AI in the game | The last 3, with up to 40 pictures in each | When the user turns the AI off, changes the mode or closes the editor. A closed one goes when three newer ones exist | `js/ai/gameReport.js` |
| The map of the test of the AI in the game | One: a copy of the project as it was when the test began, with the proposal | When the test ends | `js/ai/gameMap.js` |
| What the AI did since the project was opened | The items accepted from it, as they were and as they became, and 100 lines of the record | With another project | `js/ui/aiPanel.js` |
| Collision for the AI | One box for each model without collision that it asked about; the foot of a model and the shape of a custom one leave with the model | With another set of mods | `js/ai/land.js`, `js/ai/commands.js` |
| Undo of the project | 200 steps or 192 MB (the last 10 always stay) | The oldest ones; all of them when the project closes | `js/editor/project.js` |
| Undo of the terrain | 60 steps or 96 MB | The oldest ones | `js/ui/terrainBuilder.js` |
| Undo of the rooms | 80 steps | The oldest ones | `js/ui/roomBuilder.js` |
| Streets of the game (Singleplayer) | One network, about 67 MB, read at the first use of the Traffic window or of the streets by the AI; Radar and map keeps another one of its own while the project changes streets | With another game folder; the one of the radar, with another project | `js/ui/trafficPanel.js`, `js/ui/radarState.js` |
| Undo of the traffic | 200 steps or 96 million characters | The oldest ones | `js/ui/trafficPanel.js` |
| Radar and map | 64 MB of pictures, 48 MB of squares made, 400 parts, 300 colors | The oldest ones; all of them with another project | `js/ui/radarState.js` |
| Collision colors of the view | 200 materials | The ones of what stayed behind | `js/editor/collisionView.js` |
| Recordings of NPCs drawn on the map | 60 | The oldest ones | `js/editor/npcOverlay.js` |
| Thumbnails of textures in the catalog | 250 pictures | The oldest ones; their worker ends after 45 s without work | `js/editor/textures.js` |
| Previews of models in the TextDraws | A few pictures, reused | The oldest ones; the thumbnails with another project | `js/editor/modelPreview.js`, `js/ui/textdrawEditor.js` |
| Sounds of the gates | 12 | The oldest ones; the sound output rests 3 s after the last one | `js/ui/gateInspector.js` |
| Numbers of the resource use | The last 5 minutes: about 150 with the panel open, 6 without it | The oldest ones | `js/ui/resourceUse.js` |
| Messages of the editor | 300 (100 kept for the next time) | The oldest ones | `js/ui/logger.js` |

The recordings of the open.mp NPCs are part of the project: they stay in memory with it, whatever their size.

The window of the program collects the garbage by itself at a quiet moment (`js/ui/memory.js`): with nothing being read,
the mouse still and at least 50 MB more than the last time (150 MB in Test in editor). In a browser the browser decides.
The page has at most 512 MB for the data of JavaScript (`open_window()` in `serve.py`); pictures and shapes are not in it.

## The graphics card

Each texture costs about 66 KB and each buffer of a shape about 37 KB however small they are: what counts is how many
there are, not only how big. `renderer.info.memory` has both numbers.

| What it keeps | When it is freed |
|---|---|
| The textures and shapes of the models | With the model or the TXD (see [The page](#the-page)) |
| What a tool draws on the map (grips, lines, previews) | When the tool closes: whoever makes it calls `dispose()` on the geometry, the material and the texture |
| The programs of the materials | They stay: there are some dozens, and they are used by every model |
| The canvases of the interface | With their element; a canvas made again at every picture swells this process, so the same one is used again |

**Traps:**
- A texture freed while it is still on the map goes back to the card at the next picture, and nothing takes it away any
  more. `shownNow()` in `js/world/models.js` says what is on the map; whoever frees a model asks it (or `models.held`).
- A material marked with `needsUpdate` at every picture is looked for again among the programs at every picture. That is
  what the see-through materials with two sides did; `js/world/twoSides.js` draws both sides without it.

## What uses the processor

### The picture of the map

`js/editor/viewport.js` asks for a new picture:

| When | Pictures per second |
|---|---|
| The camera moves, something is dragged, Test in editor | As many as the screen shows |
| Nothing is being done, but something in sight moves by itself (water, particles, people, pickups, blinking lights) | 30 |
| Nothing in sight changes | 1 |
| The window is hidden | None |

With nobody touching the editor, `js/editor/stillPicture.js` reads everything the next picture would be made of (the camera,
the light, the place, the shape and the material of each object in sight) and makes one number of it. The same number as the
last time means the same picture, and it is not drawn again. Nothing is asked of the screen meanwhile either: the comparison
runs by a timer, because a frame of the screen costs more than the comparison. There is no list of what moves, so a new thing
on the map needs nothing there, except in two cases:

- **It is always in the scene and changes all the time** (the water, the light of the lamps): it gives an
  `unseen(frustum, clear)` that tells when nothing of it is in sight. `js/world/inSight.js` asks the card if one point of it
  was seen in the last picture. The flat water asks more: if one point of it is going to change color while its pictures go
  round. Far away, a point of the screen takes in more water than they move, and that sea stands still: it is not drawn
  again. The most it can differ from the picture on the screen is 1 of the 255 steps of a color.
- **It moves in its own `onBeforeRender`**: that cannot be read from outside, so with it in sight the picture is always drawn.
  `steady = true` tells that its `onBeforeRender` moves nothing. It can depend on an option: the moving parts of the game's
  objects (`js/world/objectAnim.js`) are steady while **Show the animations of the objects** is off.

### Timers

What runs without anybody asking:

| Every | What it does | File |
|---|---|---|
| 40 ms | The TextDraws and bars that blink or fill, only with the TextDraw editor open | `js/ui/textdrawEditor.js` |
| 250 ms | The position and the numbers under the map | `js/app.js` (`updateHud`) |
| 1.5 s | The heights of the zones, with the game zones open | `js/ui/gameZoneTool.js` |
| 2 s | How many animations are ready, with the animation window open | `js/ui/animPicker.js` |
| 2 s | Reads the memory and the processor of the editor, only with the panel of the resource use open and the window on the screen | `js/ui/resourcePanel.js` |
| 3 s | Looks for a quiet moment to collect the garbage | `js/ui/memory.js` |
| 3 s | The diagnosis, only with its panel open | `js/ui/diagnosis.js` |
| 3 s | Models and projects added or changed outside the editor, with the window on the screen | `js/ui/customModels.js`, `js/ui/projects.js` |
| 1 s | How the game of the AI goes, only while it tests in the game, out of sight | `js/ui/gameTest.js` |
| 2 s | If the game that you took over from the AI is still open, only while it is | `js/ui/gameTest.js` |
| 0.12 s after each picture | The live picture of the game of the AI, only with Peek open (it opens by itself with the game), the game open and the window on the screen | `js/ui/gamePeek.js` |
| 3 s | The test server, with its window open | `js/ui/dialogs.js` |
| Always, one request that waits | Asks the server for the next thing the AI wants, only with the control by AI on | `js/ai/link.js` |
| 10 s | Tells the server that the editor is open | `js/app.js` |
| 10 s | The errors of the server, with the window on the screen | `js/ui/logger.js` |
| 30 s | Drops the collision index nobody used for 60 s | `js/world/groundCol.js` |
| 60 s | Reads the memory and the processor of the editor, for the warning in Logs (about 7 ms of the server) | `js/ui/resourceUse.js` |

A timer of a panel starts when it opens and stops when it closes **however it closes** (the button, `Esc`, another project):
the `close` event of the window is the place for it, not the click of the button.

## The local server

| What it keeps | Limit | File |
|---|---|---|
| The game files being sent | Parts of the archive, never the whole of it | `serve.py` |
| What each mod folder is | 50,000 files | `serve.py` (`_mods_sniffed`) |
| The rows of the list of projects | 2,000 | `serve.py` (`_PROJECT_ROWS`) |
| The `model.json` of the custom models | One for each model; read again only when it changes | `serve.py` (`_LIB_READ`) |
| Fonts of the texts on objects | 500 | `serve.py` (`_GDI_FONTS`) |
| Calls of the AI programs | 32 at the same time; each one leaves when it is answered, stopped or late. The one of the chat waits for the user up to 50 s, or 25 min in the programs that accept it, and spends nothing meanwhile | `ai_link.py` (`Desk`) |
| The game of the AI, out of sight | One, for 15 minutes (up to 60, in the panel) and 6 openings; 30 pictures a second, below the other programs in line for the processor, and 4 while another game has the whole screen. It closes with the test, with the project and with the editor, also when the editor ends by force | `game_window.py`, `serve.py` (`GameTest`) |
| Undo of the custom models | 50 steps; the files are on the disk (512 MB, emptied at the start) | `serve.py` (`_LIB_UNDO`) |

It has one thread for each request and no work of its own, except: the animations are prepared once, 6 s after the start; the
test in the game is followed while it runs (4 times a second when it is the one of the AI, out of sight, and then 20 times a second it looks only if a program was opened, to see a GTA of the user: about 0.1 ms each time); and, in a browser, every 5 s it looks if the page is still open.

**Trap:** a `ctypes` structure made inside a function stays in memory for good each time the function runs (7 KB for the ones that read
the resources). What runs again and again makes them once and keeps them, as `_resource_calls()` does.

## The disk

In the folder of the program.

| Folder | What it is | Limit |
|---|---|---|
| `data/cache` | Thumbnails, skins, icons, the radar and the animations, made from the game files | One for each model, texture and animation of the game (the animations take about 320 MB when all of them are made); made again when it is deleted |
| `projects/<mode>/versions` | The restore points of each project | 70 automatic ones for each project; the ones the user made always stay |
| `data/models-history` | The files of the undo of the custom models | 512 MB, emptied at the start |
| `data/logs` | The messages of the server | 5 MB, and one older file |
| `data/browser` | What WebView2 keeps | 100 MB of cache |
| `data/ai-drafts` | What the AI was building in each project, with its models, until the user answers | One for each project; it leaves with the answer, with the project, or after 60 days |
| `data/game-files` | The settings of the game as they were before the AI tested in it | A few small files; they leave when that game closes. The models the SA-MP 0.3.DL keeps of the server of this computer are not copied: they wait in a folder next to theirs |
| `data/ai-backup` | The list of each AI program as it was before the editor wrote in it for the first time | One small file for each program |
| `data/ai-chat` | The folder where the AI program opened by the chat starts | Empty: the editor writes nothing in it |

## The meter

`compile-sources/resource_check.py` opens an editor of its own (another port, another data folder, a browser without a window),
repeats each action and says what passed. It needs only Python, the game folder and Edge or Chrome. Nothing of the user is
touched.

```powershell
py -3 compile-sources/resource_check.py --gta "D:\Games\GTA San Andreas"
```

| Option | What it does | Default |
|---|---|---|
| `--gta "<folder>"` | The GTA San Andreas folder | the one of the editor |
| `--only idle,fly` | Runs only these parts (each one takes about a minute) | all of them |
| `--list` | Lists the parts | |
| `--mode mp` | `mp`, `sp` or `both` | both |
| `--browser "<file>"` | The `.exe` of the browser that opens the editor | the Edge or the Chrome of the computer |
| `--save-reference` | Writes the numbers of this run as the reference | |
| `--clean` | Deletes the pictures kept between two runs | |

**What fails a part:** the action is done once to fill the caches, and then repeated. Between the repetitions the garbage is
collected and these are counted: shapes, textures and programs on the card, elements of the page, listeners, timers, workers,
models in memory and the data of JavaScript. A count that goes up at every repetition, four rounds in a row, fails on any
computer. Some models of the map around the place are read in one round and freed in another, and their textures go up and
down with them: that stops by itself, and does not fail.

**What is only a warning:** MB, processor and seconds. They depend on the computer, so they are compared with the
[reference](#reference-values) only when it was made on the same one. Another editor open, or other programs using the
processor, make them useless: the meter waits up to a minute for the computer to be calm, and if it is not, says so and leaves them out.

**A number that goes up once is not a leak either:** the first use of a tool brings its modules and its data, such as the streets of the
game (67 MB in the Singleplayer), which stay for the next uses.

**A count that goes up by chance is not a leak:** the preview of the traffic picks other people and vehicles each time, which leave
memory later. The meter makes it pick the same ones, so whatever still goes up is a leak. The limits are never raised to make a
part pass.

**When a request of the page fails** ("Failed to fetch"), the meter writes the address, the reason the browser gives
(`net::ERR_...`), whether the server still answers and in how long, how many connections are waiting to end, and the last errors
of the server. `lost_requests()` in `compile-sources/resource_lab.py` does it.

**The control by AI is checked too.** The part `ai` fails when a tool, a command or a field of the screen is out of the reach of the
AI, or when a test played by the AI and the windows it uses leave memory behind, and the part `odd` gives a wrong value to every argument of every command and action: each one has to answer soon, with what is
right, and never with an error of the code. A command that refuses something else before it looks at the wrong value is listed as
"not reached": it needs a line in `needs`, in `ODD` of `resource_check.py`, with what it asks for first.

**With a game open it does not run**, and it stops within 15 seconds when one opens: it would take the processor and the card
from the game, and nothing of that run would count.

**When it runs:** before each version, and after a change that keeps something in memory or runs without stopping.

## Reference values

`compile-sources/resource_reference.json` has the numbers of each situation, made with `--save-reference`: the memory of each
part, the processor (100% is one core), the pictures per second and the seconds to open the editor and a project. Each version
is compared with it, and a new one is saved when a change on purpose moves the numbers.

It also has the speed of the processor (`pace`: the ms of a work that is always the same). A hot computer takes up to twice as
long to do anything, the editor included: with a speed far from the one of the reference, CPU and seconds are not compared, and
`--save-reference` keeps the old numbers of that mode when the processor is much slower than in them.

The processor with nobody touching the editor, in % of one core, measured with the versions one after the other (Intel
i5-12500H, Intel UHD Graphics, a map of 640 x 624 points). The speed of the processor changes when it has little to do, and these
numbers go up and down by two times with it: only runs made one after the other can be compared.

| In sight | 4.7.0 | 4.8.0 |
|---|---|---|
| A project of 26 objects | 66 to 107 | 8 to 17 |
| 2,100 objects | 100 to 117 | 26 to 39 |
| An airport, nothing moving | 33 to 67 | 6 to 21 |
| A forest, with far water between the hills | 58 | 12 |
| A street with people of the project nearby | 69 | 62 |
| The sea | 46 to 72 | 47 to 74 |
| The window minimized | | 0.2 to 3 |

The warning written in Logs has its limits in `js/ui/resourceUse.js` (`NORMAL`): about twice the highest number measured for
each part, so that a bigger screen or many custom models do not set it off.
