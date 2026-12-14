# Export (Pawn, IPL, Texture Studio and MTA)

[← Documentation Hub](../README.md)

In Multiplayer the Export button generates Pawn code ready to paste into your gamemode or filterscript. (In
Singleplayer the same button builds the mod: see [The Modloader mod](../singleplayer/modloader-mod.md).)

- [Export map](#export-map)
- [Export as filterscript](#export-as-filterscript)
- [Export as include](#export-as-include)
- [IPL for singleplayer](#ipl-for-singleplayer)
- [Texture Studio and MTA:SA](#texture-studio-and-mtasa)
- [The exported code](#the-exported-code)
- [The code editor](#the-code-editor)
- [Custom models](#custom-models)

---

## Export map

**Exports** to Pawn (`CreateDynamicObject` or `CreateObject`, ready-made functions or just the lines, with the cameras),
optionally with the coordinates as an array, and to IPL. The code is shown in the window and can be edited by hand
before it is copied or saved.

**Path:** Top menu > Export\
**Modes:** `MP`\
**Since:** 1.0.0

| Option | What it does | Default |
|---|---|---|
| **Format** | | |
| Pawn (.pwn) | Pawn code | ✓ |
| IPL for singleplayer | An IPL of the game (see [IPL for singleplayer](#ipl-for-singleplayer)); the Pawn options are hidden | |
| Texture Studio (.db) | A map saved by Texture Studio (see [Texture Studio and MTA:SA](#texture-studio-and-mtasa)) | |
| MTA:SA (.map) | A map of MTA:SA, in XML (see [Texture Studio and MTA:SA](#texture-studio-and-mtasa)) | |
| **Objects** | | |
| CreateDynamicObject (streamer) | Objects of the Streamer plugin | ✓ |
| CreateObject | Objects of SA-MP / open.mp | |
| **Layout** | | |
| Ready-to-use functions | The lines inside ready functions (`Map_<name>_Load()`, `Map_<name>_Unload()`, `Map_<name>_Player(playerid)`, `Map_<name>_Remove(playerid)`) with a "How to use" note at the top that lists the callback where each function goes | ✓ |
| Lines only | Just the lines, without functions, in the order to paste them: first the variables of the gates, doors and NPCs (outside the functions, at the top of the script), then the lines for a function (`OnGameModeInit`; the removed objects go in `OnPlayerConnect`), then the functions that stay outside the others | |
| Export as filterscript | A complete filterscript (see [Export as filterscript](#export-as-filterscript)) | |
| Export as include | A `.inc` file for the gamemode that hooks into the callbacks by itself (see [Export as include](#export-as-include)) | |
| **Include** | | |
| Removed objects | The `RemoveBuildingForPlayer` lines | On |
| Vehicles | The vehicles | On |
| Cameras (points and movements) | The code of the [cameras](cameras.md), without warnings | On |
| Coordinates as an array | The simple objects go in a `Float:` array (Model, X, Y, Z, RX, RY, RZ) created by a loop; objects with materials, movement, attachment, gate, NPC use, a world, an interior or their own stream/draw distance stay one call each | Off |
| Positions relative to the map center | The positions are written relative to the center of the map, which is shown in a comment | Off |
| **File** | | |
| Save as ANSI (correct accents in pawno) | The saved `.pwn` uses the Windows ANSI encoding (cp1252) so accents show correctly in pawno; off, it is UTF-8 | On |

| Button | What it does |
|---|---|
| Map beside | Puts the window on one side of the screen, below the top bar, with the map free (see [The code editor](#the-code-editor)); *Full window* brings it back |
| Compile | Pawn only: compiles the code with the `pawncc` of the test server and marks the errors and warnings on the lines (see [The code editor](#the-code-editor)) |
| Copy | Copies the code in the window (not for the `.db`, which is a database file) |
| Download file | Downloads the code as a file (Windows line breaks) |
| Save to exported | Saves the file in the `exported` folder (see [The program folder](../getting-started.md#the-program-folder)) and the [custom models](#custom-models) in `exported\models` |

The line above the buttons counts the objects, material changes, vehicles, removed objects, cameras and lines of the
code.

**Notes:**
- The generated code compiles **without warnings**, in every layout, with `<open.mp>` and with `<a_samp>`; *Compile* checks the code of a SA-MP project as the SA-MP compiler does.
- The file is named after the project (`name.pwn`, `name_fs.pwn` for the filterscript, `name.inc` for the include,
  `name.ipl`), so a filterscript or an include never replaces the module of the same map.
- The options are remembered for the next export, except the format and *Positions relative to the map center*.
- A comment at the top of the code warns when a kind of item goes over the limit of the game (the items past it do not
  appear): 999 `CreateObject` on SA-MP 0.3.7 and 1999 on open.mp (the ids start at 1), 1999 vehicles, 1000
  `CreateActor`, 1024 `GangZoneCreate`, 2048 `TextDrawCreate`, 256 `CreatePlayerTextDraw`, 85 `CreatePlayerProgressBar`
  and, without the Streamer plugin, 1024 `Create3DTextLabel`, 4096 `CreatePickup` and 100 `SetPlayerMapIcon` (the map
  icons past it are left out of the code). The [Map diagnosis](../both-modes/map-diagnosis.md) lists the same limits
  before the export.
- Before the window opens, the street points of the [open.mp NPCs](open-mp-npcs.md) are worked out again when they are
  out of date.

## Export as filterscript

A complete script (`loadfs name`) that creates every item of the project in `OnFilterScriptInit`, destroys them in
`OnFilterScriptExit`, handles each player on connect (removed buildings, textdraws, progress bars, map icons, gang zones,
checkpoints), runs the gates, the doors and the open.mp NPCs, and has test commands.

**Path:** Top menu > Export > Export as filterscript\
**Modes:** `MP`\
**Since:** 4.3.0

The filterscript always uses the real positions, one call per item: *Coordinates as an array* and *Positions relative
to the map center* are turned off while it is chosen. The note of the window says "On the server: loadfs with the file
name. In the game: /fs shows the commands."

| Command | What it does |
|---|---|
| `/fs` | Lists the commands of the map |
| `/fsgo <type> <number>` | Goes to an item of the map; the types are the ones the project has: `obj`, `veh`, `actor`, `npc`, `label`, `pickup`, `cp`, `icon`, `gate` |
| `/fstd` | Shows or hides the textdraws |
| `/fscp <number>` | Shows a checkpoint |
| `/fscam <number>` | Runs a camera |
| `/fsgate` | Opens the gates near you |
| `/fsnpc` | Creates the NPCs again |

**Notes:**
- Each command only exists when the project has that kind of item.
- The callbacks of the filterscript are the normal ones (a filterscript does not hook), each with the return that lets the
  gamemode and the other filterscripts get it too: `OnPlayerCommandText` returns 1 only for its own commands.
- The header also says how to load it always: its name in `filterscripts` of `server.cfg` (SA-MP) or `config.json`
  (open.mp).

## Export as include

A `.inc` file to put in the gamemode with `#include`, after `<open.mp>` or `<a_samp>`: it hooks into the callbacks by
itself, so there is nothing to call. It creates the map when the script starts (`OnGameModeInit`) and removes everything it
created when it ends (`OnGameModeExit`); in a filterscript, with `#define FILTERSCRIPT` before the includes, it uses
`OnFilterScriptInit` and `OnFilterScriptExit`, and the players who are already online get their part of the map too.

**Path:** Top menu > Export > Export as include\
**Modes:** `MP`\
**Since:** 4.5.0

**Notes:**
- Each callback of the include does its part (removed buildings and textdraws on connect, gates, doors, open.mp NPCs) and
  passes on to the next script, so the gamemode keeps its own callbacks as they are. Two maps exported as include work
  together.
- The names in the code come from the name of the project; a long name (over 17 letters) is shortened and gets a short code,
  so two maps never have the same names.
- It has an include guard and its own variables are `static`. The include always uses the real positions: *Positions
  relative to the map center* is turned off while it is chosen.
- The note of the window says "In the gamemode: #include with the file name, after open.mp or a_samp. It hooks into the
  callbacks by itself."

## IPL for singleplayer

An IPL file of the game with the objects of the project (`inst` section: model, model name, interior, position and
rotation).

**Path:** Top menu > Export > IPL for singleplayer\
**Modes:** `MP`

**Notes:** the IPL does not keep vehicles, removed buildings, texture changes or cameras (the window lists what is left
out, under *Not kept by this format:*). Removed
buildings have to be deleted in the original IPL of the game. To make a real mod for the game, use a
[Singleplayer project](../singleplayer/modloader-mod.md).

## Texture Studio and MTA:SA

Exports the map to the formats of two other editors, so it can be opened and edited there.

**Path:** Top menu > Export > Format\
**Modes:** `MP`\
**Since:** 4.5.0

| Format | What goes in | Where it goes |
|---|---|---|
| Texture Studio (.db) | Objects with their first text (Arial), removed buildings, and vehicles with colors and paint job | `scriptfiles/tstudio/SavedMaps` of the server; open it with `/loadmap` |
| MTA:SA (.map) | Objects (with world and interior), removed buildings, vehicles with colors and paint job, actors, pickups, checkpoints, map icons and gangzones | The `.map` of a map resource |

**Notes:**
- Under the code, the window lists what the chosen format does not keep and how many items of the project it affects,
  under *Not kept by this format:* (for example texture changes, material colors, texts beyond the first of each object,
  fonts other than Arial, tuning, 3D texts, TextDraws, cameras and races). When nothing is lost it says *Everything in
  the project goes into this format.*
- The window shows the `.db` as SQL, read-only; *Download file* and *Save to exported* make the real SQLite file.
- Objects with [custom models](#custom-models) are left out of both formats.
- Both files can be imported back (see [Import](../both-modes/import.md)).

## The exported code

Clean export of a Pawn script ready to compile.

**Modes:** `MP`

- The exported code starts with the includes it needs and their address:
  `#include <streamer>//https://github.com/samp-incognito/samp-streamer-plugin` (when it uses dynamic items),
  `#include <ProgressBar>//https://github.com/Walter-Correa/Progress-Bar-Plus` and
  `#include <TextDrawFX>//https://github.com/Walter-Correa/TextDrawFX`.
- With *Ready-to-use functions*, a comment at the top says where to call each function: `Map_<name>_Load()` in
  `OnGameModeInit()` (it also creates the open.mp NPCs), `Map_<name>_Player(playerid)` and `Map_<name>_Remove(playerid)`
  in `OnPlayerConnect()`, and the functions of the cameras when you want them, with the player already spawned.
- In the exported code, the comments, the section titles and the instructions follow the editor language, while the
  names of the functions are always in English (`stock Map_Example_Map_Load()`). With *Save as ANSI*, when the letters
  of the language do not fit in ANSI (for example Russian or Vietnamese), all the comments of the file are in English.
  Code exported by older versions, with the Portuguese names, is still imported (see [Import](../both-modes/import.md)).
- The gates, the [doors](../both-modes/entrances.md) and the [open.mp NPCs](open-mp-npcs.md) use the standard callbacks
  (`OnPlayerKeyStateChange`, `OnObjectMoved`, `OnPlayerPickUpPickup`, `OnPlayerEnterCheckpoint`, with the Streamer
  `OnDynamicObjectMoved`, `OnPlayerPickUpDynamicPickup`, `OnPlayerEnterDynamicCP`, and the `OnNPC*` callbacks). A timer
  or an area is used only where no callback serves (the doors page says which cases). The "How to use" note lists each
  callback and the line that goes in it.
- What each item exports is on its page: [vehicles](../both-modes/vehicles.md),
  [materials](../both-modes/textures-and-materials.md), [moving and attached objects](../both-modes/moving-objects-and-gates.md),
  [open.mp NPCs](open-mp-npcs.md), [TextDraws](textdraws.md), [3D Texts](3d-texts.md), [GangZones](gangzones.md),
  [cameras](cameras.md) and the rest.

## The code editor

The code of the Export window is shown in an editor with colors, line numbers and search, linked to the map.

**Path:** Top menu > Export\
**Modes:** `MP`\
**Since:** 4.5.0

| Key or button | What it does |
|---|---|
| Find | The button at the top right of the code: opens *Find* (the same as Ctrl+F) |
| Ctrl+F | Opens *Find*: the matches are marked in the code and counted |
| Ctrl+H | Opens *Find* with *Replace with*: *Replace* changes the current match, *Replace all* changes every one |
| Enter / Shift+Enter, F3 | *Next (Enter)* and *Previous (Shift+Enter)* match |
| Esc | Closes the search (a second Esc closes the window) |
| Tab | Writes four spaces |
| Compile | Compiles the Pawn code with the `pawncc` of the [test server](test-server.md) and lists the errors and warnings under the code; each one is marked on its line, and clicking it goes to the line |
| Map beside | Puts the window on one side of the screen with the map free |

**Notes:**
- The search has *Match case* and *Regular expression*. Changes made by the search can be undone with Ctrl+Z.
- The matches are marked on the text itself (each mark covers exactly the text found, with any font size, zoom or tab),
  going to a match off the side of the view scrolls the code to it, the numbers of their lines are highlighted, and the strip beside the scroll bar
  shows where they are in the whole code, with the errors, the warnings and the lines of the selected items. Clicking
  the strip goes to that part of the code.
- The colors follow the format: Pawn, XML (MTA:SA) or SQL (Texture Studio).
- In Pawn, the number of each line that creates an item of the project is shown in blue: clicking it selects the item on
  the map and moves the camera to it. Selecting items on the map marks their lines in the code; with *Map beside*, the
  code also scrolls to them.
- With *Map beside*, moving or changing items on the map writes the code again, as long as it was not edited by hand.
- *Compile* compiles a copy of the code with the includes of the test server and does not change the code in the window.
  When the code has only loose lines (*Lines only*), they are compiled inside a function. It shows *Compiled with no
  errors or warnings.* when everything is right.
- Warnings are marked on their lines like the errors, also the ones the compiler gives about a function the code
  defines.
- The window fits the screen: the code and the list of errors keep their own scroll bars above the buttons, and in a
  narrow window the options go above the code.

## Custom models

**Modes:** `MP`\
**Since:** 4.4.0

**Export:** the AddSimpleModel lines, and the files copied, each model in its folder, with an `artconfig.txt` to
`exported\models` (see [Custom models](../both-modes/custom-models.md#in-multiplayer-addsimplemodel)).
