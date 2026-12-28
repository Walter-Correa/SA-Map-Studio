# The Modloader mod

[← Documentation Hub](../README.md)

A Singleplayer project becomes a **mod for the Modloader**: loose files in `modloader\SA Map Studio\<project>\`, so the
original game files are never changed and removing the mod is deleting its folder.

- [Mod for the Modloader](#mod-for-the-modloader)
- [Mods installed in the game](#mods-installed-in-the-game)
- [What the game needs](#what-the-game-needs)
- [What goes into the mod](#what-goes-into-the-mod)
- [The folder of the mod](#the-folder-of-the-mod)
- [Scripts](#scripts)
- [Saved games](#saved-games)
- [Installed mods follow their project](#installed-mods-follow-their-project)
- [Test in game](#test-in-game)

---

## Mod for the Modloader

Generates a mod folder with what was done in the project: install, uninstall, export as ZIP and open the folder from the
editor. The window counts what goes into the mod (New objects, Parked vehicles, Entrances and exits, Models with new
texture, Original objects moved, Original objects removed, IPL files changed and, when the project has them, Fixed NPCs,
Pickups, Radar icons, Checkpoints, Moving objects, Attached objects, Removed vegetation patches, Modified COL files, Textures replaced in the map, Handlings changed, View distances and
Weapons changed), lists the files of the last generated mod with their size and shows the state of the mod in the game.

**Path:** Top menu > Export\
**Modes:** `SP`\
**Since:** 4.0.0

| Option | What it does | Default |
|---|---|---|
| Open folder | Opens the folder of the generated mod in Windows Explorer. It is available once the mod was generated | |
| Export ZIP | Generates the mod and makes `singleplayer\<project>\<project>.zip`, with one folder with the name of the mod inside, ready to be put in the `modloader` folder of a game; the folder of the zip opens | |
| Generate mod | Builds the mod folder in the `singleplayer` folder of the program (`singleplayer\<project>\modloader\<project>`, see [The program folder](../getting-started.md#the-program-folder)) | |
| Install mod | Generates the mod and copies it to `modloader\SA Map Studio\<project>` in the GTA folder. The first time it says which folder it will create and asks first | |
| Mods installed in the game | The list of the mods of this editor in the game (see [Mods installed in the game](#mods-installed-in-the-game)) | |

The line above the list says where the mod is: *Mod generated. It still needs to be installed in the game.*, *Mod installed
and up to date.*, *Mod installed, but out of date. Install again to update it.*, *Mod installed with the project's old name.
Install again to update it (the old folder will be removed).* or *The game is already running. Close it before testing.*

**Notes:**
- The project is saved before the mod is generated.
- After generating, the same line says what was left out of the mod, because the game cannot take it: NPCs with a skin that
  does not exist in singleplayer (the SA-MP-only skins, 300 to 311), "Give a vehicle" actions with a model that is not a car of the game, pickups with a model
  the game does not have, NPC animations whose name is longer than 15 letters (the NPC stays without animation), models with
  a new texture that stayed without collision, texture swaps that could not be applied, game files that could not be read
  (their removals are left out) and items with no equivalent in the original game.
- Installing and uninstalling need the game closed. A mod is swapped whole: the new one is copied next to the old one
  first, so a failure never leaves a broken mod. The folder of the mod may be open in File Explorer; when a file of it is
  open in another program, the editor names the file and changes nothing.
- Installing is refused when a folder with the same name in the Modloader was not made by the editor, or holds the mod of
  another project (then rename the project).

## Mods installed in the game

The mods that this editor installed in the game (the ones with its marker file), each one with its state and an
**Uninstall** button.

**Path:** Top menu > Export > Mods installed in the game\
**Modes:** `SP`\
**Since:** 4.0.0

| State | Meaning |
|---|---|
| Up to date | The mod has what its project has now |
| Out of date | Something of the project that goes into the mod changed after the mod was installed (items, races and every option of them, doors, NPCs, spawn point, world, sky and weather, game data, own models), or a newer editor writes the mod in another way: install it again from the project |
| No project | No project of the editor has this mod |

**Uninstall** asks *Uninstall the mod "\<name\>" from the game?* and deletes its folder. The records of its races, when it has any, go to
the Recycle Bin of Windows, and the question says so. With no mod, the list says *No mod
installed by this editor.*

**Notes:** mods installed by the first versions straight inside `modloader` are listed too, and move to
`modloader\SA Map Studio` the next time their project is installed.

## What the game needs

Before **Install mod** and **Test in game** the editor looks at the GTA folder. When something is missing, the window
**Something is missing in the game** lists it with the link of where to get it (the link opens in the browser of the
computer), and nothing is installed.

**Modes:** `SP`\
**Since:** 4.0.0

| Tool | When it is asked for | Found as |
|---|---|---|
| GTA San Andreas (gta_sa.exe) | Always | `gta_sa.exe`, `gta-sa.exe` or `gta.exe` |
| CLEO Library | When the mod has scripts (see [Scripts](#scripts)) | `CLEO.asi` |
| ASI Loader | Always | `dinput8.dll`, `vorbisFile.dll`, `vorbisHooked.dll`, `d3d9.dll` or `ddraw.dll` |
| CLEO+ | When the mod has NPCs, pickups, checkpoints, races, sequences, radar icons, moving objects (gates included), objects attached to
vehicles or to moving objects, a spawn point, a fixed weather or changes in the population of the zones, once CLEO is there | `CLEO+.cleo` or `CLEOPlus.cleo` in `cleo` or in `cleo\cleo_plugins` |
| ModLoader | Always | `modloader.asi` and the `modloader\.data` folder |

Other checks at the same moment:

- **SAMPFUNCS found**: with `SAMPFUNCS.asi` in the game folder (it is made for multiplayer and stops missions and other mods),
  the editor asks whether to go on. **I will uninstall** stops; **I will continue** goes on and the question does not come
  again.
- **NPC limit**: the NPCs of all the installed mods add up in the game. When this mod and the others pass the limit (40 with
  enemies, 80 with protectors, 90 with neutral NPCs only), or an installed mod made by an old version does not say how many
  NPCs it has, the editor lists the mods with their NPCs and does not install. Uninstall a mod, remove NPCs or install the
  old mod again from its project first.
- **Limit of new models** (since 4.6.0): the original game has room for 16 new models, and for 9 more of the ones that show
  only at some hours; with more it closes while loading. These take a place each: a custom model, an SA-MP object, each
  different look of an object with a texture or color swap (objects with the same look share one), a changed view distance and
  the models of the other mods. Past the room the window lists the limits passed and what takes the places, and nothing is
  installed until a limit adjuster is in the game folder (or in its `scripts` folder), such as
  [Open Limit Adjuster](https://github.com/GTAmodding/III.VC.SA.LimitAdjuster) (its `AtomicModels` and `TimeModels` lines
  take these limits away; still within the model ids of the game). The other limits of the game a map can reach are handled
  by the mod: more water than `water.dat` holds goes in by a script of the mod (see [Water](water.md)), and the mod brings a
  single `.col` file, since the game has room for very few more. The
  [Map diagnosis](../both-modes/map-diagnosis.md) shows it while the map is made, and the `README.txt` of the mod tells whoever
  installs it.

## What goes into the mod

**Modes:** `SP`

- **Map**: new objects go to an IPL of the mod. Original buildings are removed by burying them in a copy of the IPL that
  holds them (text and binary IPLs), which keeps every index and LOD link intact; game objects that were only moved or
  turned are changed in place. The doors go into the same IPL (see [Entrances and exits](../both-modes/entrances.md)).
- **Vehicles**: each parked vehicle is made by a script when the player comes near. It is unique (it stays where the
  player leaves it) and comes back at its place a time after it is destroyed, with its tuning, paintjob and protection
  (see [Vehicles](../both-modes/vehicles.md)).
- **Texture swaps**: each distinct texturing of a model becomes a copy of it with its own id, DFF, TXD (only the swapped
  textures, the original TXD as its parent) and collision; the pieces are cut from the game's own TXD and COL byte by
  byte, so the textures keep their DXT format. Textures can also be replaced in the whole map (see
  [Textures and materials](../both-modes/textures-and-materials.md#replacing-a-texture-in-more-objects)).
- **Custom models**: an imported model gets a free model id and goes into the mod when an object uses it (see
  [Custom models](../both-modes/custom-models.md#in-singleplayer-models-of-the-mod)). The ids are chosen away from the ones
  the other mods of this editor in the game use.
- **Game data**: only what was changed goes into the mod (see [Game data](game-data.md)).
- **World**: the spawn point, the weather and the time (see [World](world.md)), and the game's `timecyc.dat` with the colors of the sky and weather the project changes (see [Sky and weather](sky-and-weather.md)).
- **Radar and map of the pause menu**: the squares of the radar the project changes, made again (see [Radar and map](radar-and-map.md)).
- **NPCs, pickups, checkpoints, races, radar icons, moving objects and gates**: CLEO scripts (see [Scripts](#scripts)).
- **Areas and objective sequences**: CLEO scripts too (see [Areas](../both-modes/areas.md) and
  [Objective sequences](../both-modes/sequences.md)).
- **Game zones**: the zone files of the game that change, rewritten keeping their formatting, an IPL with the new zones, the
  `popcycle.dat` and a CLEO script with the names and the population (see [Game zones](game-zones.md#mod-import-and-other-mods)).
- **Ground vegetation**: the COL files of the terrain models with removed patches (see
  [Ground vegetation](ground-vegetation.md#removing-vegetation)).
- **SA-MP objects**: available when SA-MP is installed in the game folder; the mod brings their files, so they are mod
  objects.

The Modloader only loads an IPL or IDE that has a line in `gta.dat`, and a `gta.dat` in the mod would replace the game's
one, so those lines go into the `README.txt` of the mod, which the Modloader reads and merges.

## The folder of the mod

The files of the mod are kept by what they do, with the `README.txt` at the top.

**Modes:** `SP`\
**Since:** 4.0.0

| Folder | What it has |
|---|---|
| `README.txt` | How to install and remove the mod, what it has, and the IPL and IDE lines for the Modloader |
| `objects` | Models, one file with all the collisions, the IDE and IPL of the mod, the IPL files of the game that were changed, the scripts of moving objects and gates, and the `object.dat` when a custom model is [glass that breaks](../both-modes/custom-models.md#options-of-a-custom-model) |
| `vehicles` | The scripts of the vehicles and the `handling.cfg` |
| `npcs` | The scripts of the NPCs |
| `pickups` | The scripts of the pickups |
| `checkpoints` | The scripts of the checkpoints |
| `races` | The scripts of the races, one for each, and the records the game keeps of each one (see [The records of a race](../both-modes/races.md#the-records-of-a-race)) |
| `mapicons` | The scripts of the radar icons |
| `areas` | The scripts of the [areas](../both-modes/areas.md) |
| `sequences` | The scripts of the [objective sequences](../both-modes/sequences.md), one for each |
| `world` | The script of the spawn point, the weather and the time, and the `timecyc.dat` with the changes of the [sky and weather](sky-and-weather.md#export) |
| `radar` | The squares of the radar and of the map of the pause menu made again, `radarNN.txd` (see [Radar and map](radar-and-map.md#export)) |
| `zones` | The zone files of the game that change (such as `info.zon`, `map.zon`, `cull.ipl` and `audiozon.ipl`), the IPL with the new zones, the `popcycle.dat` and the script of the names and the population (see [Game zones](game-zones.md#mod-import-and-other-mods)) |
| `weapons` | The `weapon.dat` |
| `traffic` | The streets that changed, `gta3.img/nodes*.dat`, and `roadblox.dat` with the script that hands it to the game (see [Traffic](traffic.md#in-the-mod)) |
| `water` | The `water.dat` of the game with the changes, and the script of the water that does not fit in it (see [Water](water.md#export)) |
| `textures` | The texture files that are not of the mod's own models: the ones of the game with textures replaced in the whole map, and the ones of the SA-MP objects |

The game has room for few collision files and almost none for new collisions. So the collisions of the mod go in one file, and
when the mod brings new models, `objects` also has one or more collision files of the game (such as `laxref.col`) without the
collisions of far buildings (LODs), which the game loads and never uses.

Only the folders the project needs are made. The scripts and the IDE and IPL of the mod are named `samsp_`, the name of
the project and a tag of the mod, so two mods never share a file name; the files of the game keep their names. A race goes
by its own name: `samsp_<name of the race>_<code>.cs`. The code is 4 letters and digits that are always the same for a
project: the Modloader finds the files by name in every mod, and without it two projects with a "Race 1" would swap races.
A name loses its accents in the file (`São João` is `samsp_Sao_Joao_<code>.cs`), and one without a letter from A to Z is
`race` and its number.

## Scripts

Everything that needs a script is generated as CLEO scripts by an assembler built into the editor, only when something
needs them (CLEO is required in the game only then).

**Modes:** `SP`\
**Since:** 4.0.0

**Notes:**
- Scripts are used by vehicles, NPCs, pickups, checkpoints, races, radar icons, moving objects, gates, the objects attached to
  vehicles or to moving objects and gates, the areas, the objective sequences, the names and population of the game zones, and
  the [World](world.md) settings.
- Objects that lean less than about 6 degrees also use one (`..._tilts.cs`, since 4.9.0): when the game loads a map file it drops
  a tilt as small as that and leaves the object straight, so the script gives each one its own again when a game starts. The pieces
  of the original map that the game leaves straight are shown that way in the editor too.
- The CLEO+ plugin (`CLEO+.cleo` or `CLEOPlus.cleo` in the cleo folder, next to the other `.cleo` plugins, or in
  `cleo/cleo_plugins`, depending on the CLEO version) is needed when the mod has moving objects, objects attached to vehicles, pickups, checkpoints, races, radar icons, objective sequences, NPCs, a spawn point, a fixed weather or changes in the population of the zones: just before the game is saved the scripts take away what they keep in the world and make it again
  right after, so the saved games stay free of the mod (see [Saved games](#saved-games)).
- The scripts are only for the Singleplayer: when the game of that folder is opened with SA-MP, every script of the mod
  ends as soon as it starts, so the mod's races, NPCs and the rest do nothing on a server (before, a race of the mod could
  stop the game with a CLEO error window). A mod installed by an older version does not do that: install it again from
  its project.
- The assembler is `compile-sources/js/formats/cleo.js` (see [Code structure](../development/code-structure.md)).

## Saved games

A game saved with the mod installed opens with the mod, without it (uninstalled) and with another version of it: the save
has none of its objects, pickups, radar icons, vehicles, NPCs, gates or attached objects, and no fixed weather, spawn point or population of zones.

**Modes:** `SP`\
**Since:** 4.0.0; 4.7.0 (fixed weather, spawn point and population of zones too)

**What stays in the save**, as with anything the player does in the game:
- Money, weapons, health, armour, ammo, skills, the time of day and the stats an action changed. The skin is not saved: the game
  brings CJ back.
- A vehicle given by an action: it is an ordinary car of the game, also when it is kept in a garage.
- The cities opened by a spawn point outside Los Santos (see [Spawn point](world.md#spawn-point)).
- The zones created by the project, when the game was started with the mod: a saved game keeps its own list of zones, so a
  new zone shows only in games started with the mod, and stays in them after it is uninstalled, without a name.

**Notes:**
- A vehicle of the map can't be kept in a garage (the game keeps no car made by a script there): it stays where it was
  parked until the game closes, and starts at its place in the map when a saved game is loaded.
- A race in progress ends when the game is saved, and a sequence goes on.
- Without CLEO+ the scripts can't know that the game is being saved, so the editor asks for it before it installs a mod that needs it.

## Installed mods follow their project

Each project has a permanent id saved in its mod, so a renamed project still finds its installed mod and the mod folder is
renamed to the new name. Older mods without the id are found by the name.

**Modes:** `SP`\
**Since:** 4.2.0

**Notes:** a project renamed after its mod was installed shows *Mod installed with the project's old name*: the next
install puts the mod in a folder with the new name and removes the old one.

## Test in game

Installs the mod and opens the game where you choose, linked to the editor while it is open: see [Test in game](test-in-game.md).

**Path:** Top menu > Test > Test in game\
**Modes:** `SP`
