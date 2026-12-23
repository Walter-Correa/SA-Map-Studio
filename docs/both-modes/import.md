# Import

[← Documentation Hub](../README.md)

## Import map

**Imports any file**, detecting the format by itself: Pawn code (Map Construction, Texture Studio, Fusez and others, with
textures, texts and cameras), SQLite databases (maps saved by Texture Studio and similar editors), `.json` projects and
JSON object lists, MTA maps (`.map`), the game's IPL (text and binary) and loose lines `model x y z rx ry rz`, including
`.zip` files. You can also drag the file onto the window (it opens the import), or paste the code.

**Path:** Top menu > Import\
**Modes:** `MP` `SP`\
**Since:** 2.0.0

| Option | What it does | Default |
|---|---|---|
| Choose file | Opens a file; it can also be dragged onto the box | |
| Code box | Paste the code; it is read while it is typed | Empty |
| Replace the current project | The import takes the place of the items of the open project | Off |
| Merge with the current project | The imported items go into the open project, which keeps its name and header | Off |
| Import | Imports what was found | |

**Notes:**
- With neither option checked, the open project is saved and closed and the import becomes a **new project**, named
  after the file (or "Imported map"). Replace and Merge do not work together: checking one unchecks the other.
- Before importing, the window says the format and what it found (objects, swapped textures, texts, vehicles, actors,
  3D texts, pickups, gangzones, checkpoints, mapicons, textdraws, removed objects, cameras), and warns about objects
  whose models are not in the game.
- `.7z` and `.rar` files are not opened: extract the file, or compress it as `.zip`.
- The import is a single step in undo/redo.
- `MP` Importing a Pawn file keeps its header and the comments written over the blocks or beside the objects, the
  `0xAARRGGBB` colors of the materials and the texts on objects.
- `MP` Code exported by older versions, with the Portuguese names, is still imported. The import also reads back the
  settings tables of the [open.mp NPCs](../multiplayer/open-mp-npcs.md) (and NPCs written by hand), every TextDrawFX
  function of the [TextDraws](../multiplayer/textdraws.md#textdraw-effects), the progress bars, the
  [gates](moving-objects-and-gates.md#gates-and-doors), the [objects that move in stages](moving-objects-and-gates.md#movement), the [areas and world bounds](areas.md) (also the
  `CreateDynamic*` areas of other scripts), the [objective sequences](sequences.md) and the [entrances and exits](entrances.md) (their pickups, 3D
  texts and checkpoints come back as the doors, not as loose items).
- `SP` Importing a map in Singleplayer brings its objects, texture swaps and removed buildings, and also, when the file
  has them, the spawn place, entrances and exits, custom models, textures replaced in the whole map and game data
  changes. Objects whose models are not in the original game are ignored, and what Singleplayer does not support is
  listed as ignored. The objects of SA-MP are available when SA-MP is installed in the game folder: the mod brings their
  files, so they are mod objects.
- `SP` Pictures of squares of the radar (`radarNN.txd`, an IMG archive with them, a picture named `radarNN`, or a `.zip` with
  them) come in as squares of the [radar](../singleplayer/radar-and-map.md#import-pictures), alone or with a map; a Singleplayer
  project brings its radar too.
- `SP` A `timecyc.dat` (or `timecycp.dat` and `timecyc_24h.dat`), alone or in a `.zip`, becomes the project's
  [sky and weather](../singleplayer/sky-and-weather.md#import-a-timecycdat).
- `SP` The zone files of the game (`info.zon`, `map.zon`, IPL files with zones such as `cull.ipl` and `audiozon.ipl`, `popcycle.dat`)
  and the zone script of a mod of the editor, alone or in a `.zip`, come in as [game zones](../singleplayer/game-zones.md#mod-import-and-other-mods).
- When merging into a project that already has a spawn place, the spawn place of the project stays.
- Maps saved by Texture Studio (`.db`) bring the angle, colors and paint job of the vehicles, and the object texts with
  their line breaks and text size. Colors kept in Texture Studio's internal list are not read: the window says how many
  objects have them; to bring them, export the map as `.pwn` in Texture Studio (`/export`) and import that file.
- MTA maps (`.map`) bring the colors and paint job of the vehicles and the color of the blips.

## Pawn code with expressions

**Reads Pawn written with expressions**, not only plain numbers: the values are worked out the way the compiler does,
so maps written by hand, with constants or with loops, come in whole. The code is never run: what cannot be worked out
is left as it was.

**Path:** Top menu > Import\
**Modes:** `MP` `SP`\
**Since:** 4.5.0

| What is read | Example |
|---|---|
| Numeric `#define` and `const`, also inside one another | `#define BASE_Z 12.5` and then `BASE_Z + 3.0` |
| Hexadecimal, binary and character numbers | `0x4B0`, `0b1010`, `'A'` |
| Arithmetic with brackets, comparisons and bit operations | `(BASE_X + 2.0) * 3`, `FLAGS & 0xFF` |
| The functions of `float.inc` | `floatadd`, `floatsub`, `floatmul`, `floatdiv`, `floatsqroot`, `floatpower`, `floatsin`, `floatcos`, `floattan` (with `degrees`, `radian` or `grades`), `floatround`, `float` and the others |
| Variables with a known value, local or global | `new Float:x = 100.0;` and then `x + 4.0` |
| Simple `for` loops that create items, also one inside another and with `i += 2` or `i--` | `for (new i = 0; i < 4; i++) CreateDynamicObject(19447, x + i * 3.5, ...);` |
| Loose code, outside any function | `#define` lines, `new` variables and loops written straight in the file, as in a snippet |

**Notes:**
- A loop is repeated when its start, limit and step are known numbers, up to 2000 turns per loop and 20000 per file.
  The window lists the loops that were repeated, and the loops that create items but could not be repeated (their
  items come in once).
- Material colors and model numbers written as constants are read too.
- `MP` The `#define` lines, the loose variables and the loops are not kept in the header of the project: the items they
  created come in with their numbers, so the export does not carry them.
