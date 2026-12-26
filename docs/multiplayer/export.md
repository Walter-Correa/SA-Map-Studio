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
- [Code for SA-MP](#code-for-sa-mp)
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
| **Server** | Shown with the Pawn format and saved in the project (since 4.7.0; before, it was in the project panel) | |
| open.mp | Code for open.mp: `#include <open.mp>`, the [open.mp NPCs](open-mp-npcs.md) and every TextDraw effect | ✓ |
| SA-MP | Code for SA-MP 0.3.7 and 0.3.DL: `#include <a_samp>`, with a list below of what is left out or changes (see [Code for SA-MP](#code-for-sa-mp)) | |
| **Objects** | | |
| CreateDynamicObject (streamer) | Objects of the Streamer plugin | ✓ |
| CreateObject | Objects of SA-MP / open.mp | |
| **Areas** | Shown when the project has [areas](../both-modes/areas.md) or world bounds (since 4.7.0) | |
| Areas with the Streamer | The areas of the Streamer plugin: `OnPlayerEnterDynamicArea`, `OnPlayerLeaveDynamicArea` and the items shown only inside them | Like the objects |
| Areas without the Streamer | The script checks the areas itself every half second, without a plugin | |
| **Layout** | | |
| Ready-to-use functions | The lines inside ready functions (`Map_<name>_Load()`, `Map_<name>_Unload()`, `Map_<name>_Player(playerid)`, `Map_<name>_Remove(playerid)`) with a "How to use" note at the top that lists the callback where each function goes | ✓ |
| Lines only | Only the lines that create each item, with its settings, for who knows where to put them (see [Lines only](#lines-only)) | |
| Export as filterscript | A complete filterscript (see [Export as filterscript](#export-as-filterscript)) | |
| Export as include | A `.inc` file for the gamemode that hooks into the callbacks by itself (see [Export as include](#export-as-include)) | |
| **Include** | | |
| Removed objects | The `RemoveBuildingForPlayer` lines ([equal models by radius, in one line](../both-modes/editing.md#demolish-many-map-buildings-at-once), unless the project says otherwise) | On |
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
- The generated code compiles **without warnings**, in every layout, with `<open.mp>` and with `<a_samp>`; *Compile* checks
  the code exported for SA-MP as the SA-MP compiler does. With the original includes of SA-MP 0.3.7 or 0.3.DL the
  compiler gives warning 239 (see [Code for SA-MP](#code-for-sa-mp)).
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
| `/fsgo <type> <number>` | Goes to an item of the map; the types are the ones the project has: `obj`, `veh`, `actor`, `npc`, `label`, `pickup`, `cp`, `icon`, `gate`, `area` |
| `/fstd` | Shows or hides the textdraws |
| `/fscp <number>` | Shows a checkpoint |
| `/fscam <number>` | Runs a camera |
| `/fsgate` | Opens the gates near you |
| `/fsnpc` | Creates the NPCs again |
| `/fslimite <number>` | Applies a world bound; without a number it takes the bound away |
| The command of each [sequence](../both-modes/sequences.md) | Starts that sequence; its cancel command stops it |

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

## Code for SA-MP

The server of the code is chosen in the Export window (*Server*) and saved in the project: a project of an older
version keeps the server it had, and changing it can be undone. While editing, nothing is hidden: what only exists in
open.mp shows "(open.mp)" (the [open.mp NPCs](open-mp-npcs.md) and 17 [TextDraw effects](textdraws.md#textdraw-effects)),
and the limits while editing are the ones of open.mp. The [Map diagnosis](../both-modes/map-diagnosis.md) checks the
server chosen here.

**Path:** Top menu > Export > Server\
**Modes:** `MP`\
**Since:** 4.7.0

With SA-MP chosen, a list below the option says, before saving, what the project loses on SA-MP (only what applies;
with nothing, it says so):

- the open.mp NPCs are exported as standing actors (`CreateActor`), without weapon or route;
- the TextDraw effects that move the text are left out of the code: only open.mp moves a TextDraw;
- the custom models only appear on SA-MP 0.3.DL (on 0.3.7 the base model stays);
- with `CreateObject`, the objects past 999 do not appear (use `CreateDynamicObject`, of the Streamer plugin).

The same list goes to the top of the code, as comments, in *Ready-to-use functions*, *Export as filterscript* and
*Export as include* (*Lines only* keeps only the warning of the limits), with two notes: compile with Pawn 3.10 or
newer; with the original includes of SA-MP 0.3.7 or 0.3.DL the compiler gives warning 239 (a fixed text in a parameter
without `const`), which does no harm, and the community includes with `const` do not give it.

**Notes:**
- The [test server](test-server.md) does not follow this option: it follows the kind of the test server, so on a SA-MP
  server the open.mp NPCs go as actors and the effects that move a TextDraw are left out.
- Importing a Pawn script with `#include <a_samp>` and without `<open.mp>` chooses SA-MP (when the script has no open.mp
  NPC); a project file brings its own server.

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

## Lines only

**Path:** Top menu > Export > Lines only\
**Modes:** `MP`

The code has no function at all: only the include, the variables the lines need and the calls that create each item, separated by type under a comment
(objects, vehicles, actors, pickups, areas, 3D texts and the rest of what the project has), as in:

```pawn
// Objects
CreateDynamicObject(1634, 1484.0, -1695.0, 13.5, 0.0, 0.0, 0.0);

// Areas
areaid[0] = CreateDynamicCircle(1480.0, -1700.0, 10.0); // Area 1
```

- What depends on a moment of the game goes as the call to make then, with a comment: the `MoveDynamicObject` that opens and closes a gate, each stage of
  a movement, what each area does when the player enters or leaves, where each entrance leads.
- Without the Streamer the server has no function for areas: their numbers go in comments, to compare with the position of the player.
- The behavior of the NPCs only exists in **Ready-to-use functions**.
- The [Pawn import](../both-modes/import.md) reads this code back.
- Until 4.6.0 this layout also had the functions of the gates, doors and areas.

## Custom models

**Modes:** `MP`\
**Since:** 4.4.0

**Export:** the AddSimpleModel lines, and the files copied, each model in its folder, with an `artconfig.txt` to
`exported\models` (see [Custom models](../both-modes/custom-models.md#in-multiplayer-addsimplemodel)).

- In the code for open.mp each line is `if (!IsValidCustomModel(id)) AddSimpleModel(...)`: a model the `artconfig.txt`
  already added is not added again (open.mp writes an error in its log for a model added twice).
- In the code for SA-MP the lines are inside `#if defined AddSimpleModel`, so the script also compiles for SA-MP 0.3.7,
  which has no custom models. The `IsValidCustomModel` check is inside `#if defined IsValidCustomModel`: it is there when
  the script is compiled with the open.mp includes, and SA-MP 0.3.DL goes straight to the line.
