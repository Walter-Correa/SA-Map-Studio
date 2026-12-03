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
- `MP` The original file is preserved on import: comments (`//` and `/* */`), blank lines, headers, `0xAARRGGBB`
  materials and material text.
- `MP` Code exported by older versions, with the Portuguese names, is still imported. The import also reads back the
  settings tables of the [open.mp NPCs](../multiplayer/open-mp-npcs.md) (and NPCs written by hand), every TextDrawFX
  function of the [TextDraws](../multiplayer/textdraws.md#textdraw-effects), the progress bars and the
  [gates](moving-objects-and-gates.md#gates-and-doors).
- `SP` Importing a map in Singleplayer brings its objects, texture swaps and removed buildings, and also, when the file
  has them, the spawn place, entrances and exits, custom models, textures replaced in the whole map and game data
  changes. Objects whose models are not in the original game are ignored, and what Singleplayer does not support is
  listed as ignored. The objects of SA-MP are available when SA-MP is installed in the game folder: the mod brings their
  files, so they are mod objects.
- When merging into a project that already has a spawn place, the spawn place of the project stays.
