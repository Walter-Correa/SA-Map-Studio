# Export (Pawn and IPL)

[← Documentation Hub](../README.md)

In Multiplayer the Export button generates Pawn code ready to paste into your gamemode or filterscript. (In
Singleplayer the same button builds the mod: see [The Modloader mod](../singleplayer/modloader-mod.md).)

- [Export map](#export-map)
- [Export as filterscript](#export-as-filterscript)
- [IPL for singleplayer](#ipl-for-singleplayer)
- [The exported code](#the-exported-code)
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
| **Objects** | | |
| CreateDynamicObject (streamer) | Objects of the Streamer plugin | ✓ |
| CreateObject | Objects of SA-MP / open.mp | |
| **Layout** | | |
| Ready-to-use functions | The lines inside ready functions (`Map_<name>_Load()`, `Map_<name>_Player(playerid)`, `Map_<name>_Remove(playerid)`) with a "How to use" note at the top | ✓ |
| Lines only | Just the lines, without functions | |
| Export as filterscript | A complete filterscript (see [Export as filterscript](#export-as-filterscript)) | |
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
| Copy | Copies the code in the window |
| Download file | Downloads the code as a file (Windows line breaks) |
| Save to exported | Saves the file in the `exported` folder (see [The program folder](../getting-started.md#the-program-folder)) and the [custom models](#custom-models) in `exported\models` |

The line above the buttons counts the objects, material changes, vehicles, removed objects, cameras and lines of the
code.

**Notes:**
- The generated code compiles **without warnings**.
- The file is named after the project (`name.pwn`, `name_fs.pwn` for the filterscript, `name.ipl`), so a filterscript
  never replaces the module of the same map.
- The options are remembered for the next export, except the format and *Positions relative to the map center*.
- A comment at the top of the code warns when a kind of item goes over the limit of the game (the items past it do not
  appear): 1000 `CreateObject`, 2000 vehicles, 1000 `CreateActor`, 1024 `GangZoneCreate`, 2048 `TextDrawCreate`, 256
  `CreatePlayerTextDraw`, 85 `CreatePlayerProgressBar` and, without the Streamer plugin, 1024 `Create3DTextLabel`, 4096
  `CreatePickup` and 100 `SetPlayerMapIcon` (the map icons past it are left out of the code).
- Before the window opens, the street points of the [open.mp NPCs](open-mp-npcs.md) are worked out again when they are
  out of date.

## Export as filterscript

A complete script (`loadfs name`) that creates every item of the project in `OnFilterScriptInit`, destroys them in
`OnFilterScriptExit`, handles each player on connect (removed buildings, textdraws, progress bars, map icons, gang zones,
checkpoints), runs the gates and open.mp NPCs, and has test commands.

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

**Notes:** each command only exists when the project has that kind of item.

## IPL for singleplayer

An IPL file of the game with the objects of the project (`inst` section: model, model name, interior, position and
rotation).

**Path:** Top menu > Export > IPL for singleplayer\
**Modes:** `MP`

**Notes:** the IPL does not keep vehicles, removed buildings, texture changes or cameras (the window says so). Removed
buildings have to be deleted in the original IPL of the game. To make a real mod for the game, use a
[Singleplayer project](../singleplayer/modloader-mod.md).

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
- In the exported code, the information comments follow the editor language, while functions and section separators
  are always in English (`stock Map_Example_Map_Load()`, `// 3D Texts:`). Code exported by older versions, with the
  Portuguese names, is still imported (see [Import](../both-modes/import.md)).
- What each item exports is on its page: [vehicles](../both-modes/vehicles.md),
  [materials](../both-modes/textures-and-materials.md), [moving and attached objects](../both-modes/moving-objects-and-gates.md),
  [open.mp NPCs](open-mp-npcs.md), [TextDraws](textdraws.md), [3D Texts](3d-texts.md), [GangZones](gangzones.md),
  [cameras](cameras.md) and the rest.

## Custom models

**Modes:** `MP`\
**Since:** 4.4.0

**Export:** the AddSimpleModel lines, and the files copied, each model in its folder, with an `artconfig.txt` to
`exported\models` (see [Custom models](../both-modes/custom-models.md#in-multiplayer-addsimplemodel)).
