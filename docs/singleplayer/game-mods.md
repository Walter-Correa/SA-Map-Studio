# Game mods and map files

[← Documentation Hub](../README.md)

The map of the editor is shown as the game will have it, with the other mods of the `modloader` folder, and any of them can
be hidden. The same window shows or hides each file the map of the game is made of.

**Path:** Top menu > Mods\
**Modes:** `SP`\
**Since:** 4.6.0

- [Mods of the game](#mods-of-the-game)
- [Map files](#map-files)
- [Models of other mods](#models-of-other-mods)
- [Editing a map changed by another mod](#editing-a-map-changed-by-another-mod)

---

## Mods of the game

The list of the folders inside `modloader`, with what each one brings: new or replaced models, textures, collisions, map
files, model lists, data files. All the ones that are on in the Modloader start shown, because that is how the game will be.

**Path:** Top menu > Mods > Game mods\
**Modes:** `SP`\
**Since:** 4.6.0

| Option | What it does | Default |
|---|---|---|
| The box of each mod | Shows or hides the mod in the editor. Nothing changes in the game. The choice is kept on this computer | On |
| Show all, Hide all | The same for every mod | |
| See the models in the catalog | The catalog with only the new models of that mod | |
| See all warnings | What the game will not load of the mod, and why | |
| Read the modloader folder again | For a mod installed or changed with the editor open | |

**Notes:**
- The editor follows the rules of the Modloader: the profile in use and the lists of `modloader.ini` (priorities, ignored
  mods and files), the lines of `gta.dat` written in a text file of the mod, loose files that take the place of the ones of
  the game, folders and files named like an `.img`, and lists changed by more than one mod joined into one.
- Who wins when two mods have the same file: the one with the higher priority; with the same priority, the one with the
  longer folder name, then the last one by letter. The map files (`.ipl`) have an order of their own: one that is not in the
  folder it has in the game wins over the ones that are, whatever the priority, and the editor follows that order too.
- A mod turned off in the Modloader is in the list with the reason, and cannot be shown.
- A file that is empty, cannot be read or is not in any `gta.dat` line is left out, with a warning under the mod. It never
  stops the editor.
- The mods made by this editor are not in the list: open the project to see one.
- When the project changes the [sky and weather](sky-and-weather.md), a mod that also has a `timecyc.dat` says under its name which
  file the game will use: the mod's (the project's changes do not show), or the project's, made with the colors of that mod when it
  is shown (since 4.7.0).
- When the project makes squares of the [radar](radar-and-map.md) again, a mod that also replaces some of them says under its name which
  ones, and whether the game will use its pictures there (since 4.7.0).
- Scripts, plugins and sounds are only counted. Effects (`effects.fxp`) and clothes of mods are not shown on the map.

## Map files

The map of the game comes in about 40 IPL files, and mods may add others. Each line has the name of the file, the place of
the map where most of it is, the number of objects and the mod it comes from.

**Path:** Top menu > Mods > Map files\
**Modes:** `SP`\
**Since:** 4.6.0

| Option | What it does | Default |
|---|---|---|
| Search file, place or mod | Filters the list | Empty |
| All files, Only the ones of mods, Only the hidden ones | Which files are in the list | All files |
| Hide from the map / Show on the map | The objects of the file | Shown |
| Leave only this one on the map | Hides all the other files | |
| Go to its objects | Takes the camera to the middle of the file | |
| Select its objects | Selects them, to remove them or make them editable together | |

**Notes:** hiding is only for the editor, until it is closed: the mod and the game do not change. A bar over the map tells
how many files are hidden and shows them all again.

## Models of other mods

The new models of the mods are in the catalog, in **Sources**, under the name of the mod, and can be placed like any other.
The right panel marks such an object with **Mod: name**.

**Path:** Left panel > Objects > Sources\
**Modes:** `SP`\
**Since:** 4.6.0

**Export:** only the position of the object goes into the mod of the project, not the model. Whoever installs the mod needs
the other one too, or the game closes while it loads: the [map diagnosis](../both-modes/map-diagnosis.md) and the `README.txt`
of the mod say which ones. The objects of a mod that is not in the game any more are left out.

**Notes:**
- The project remembers which mod each model came from. When that mod is missing, off or hidden, or when its ID became
  another model, the diagnosis tells it.
- The editor gives the models of the project only IDs that no mod in the `modloader` folder uses, not even the ones that
  are off.

## Editing a map changed by another mod

A building can be selected, removed or made editable whether it comes from the game or from a mod. The mod of the project
then has a copy of the file that is in use, with the changes of both.

**Path:** Click a map building > Right panel\
**Modes:** `SP`\
**Since:** 4.6.0

**Notes:**
- The game uses only one copy of each map file. When the mod is made, the editor puts its `.ipl` files in a folder where
  they win over the ones of the mods that are installed. After another mod comes in, the diagnosis warns when the copy of the
  project no longer wins: install the project again.
- For the files that go by priority (binary map files, textures, traffic), the button **Give priority to the mods of the
  editor** writes one line in the priority list of `modloader.ini` (after asking).
- It also warns when the project changes a file of a mod that is hidden in the editor: show the mod and install again, so
  the file has both changes.
- A mod changed after the project was installed makes the mod of the project out of date: install it again.
