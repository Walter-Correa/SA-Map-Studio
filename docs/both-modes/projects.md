# Projects

[← Documentation Hub](../README.md)

- [Projects window](#projects-window)
- [Renaming a project](#renaming-a-project)
- [Save state](#save-state)
- [Example project](#example-project)
- [Several projects open](#several-projects-open)
- [Project panel](#project-panel)
- [Project tab](#project-tab)

---

## Projects window

Projects are saved automatically in the `projects` folder, also when closing the editing windows and the program;
opening another project saves and closes the one that was open. Create, open and delete from the Projects button.

**Path:** Top menu > Projects\
**Modes:** `MP` `SP`

| Option | What it does | Default |
|---|---|---|
| New project name | Name of the project to create | Empty |
| Create project | Creates a new project in the current mode | |
| Open .json | Opens a project file from any folder | |
| Open | Saves the current project and opens this one (the open project shows **Open** greyed out and the **Active** tag) | |
| Delete project | Deletes the project, after a confirmation (it cannot be undone) | |

**Notes:** each mode has its own projects (`projects\multiplayer` and `projects\singleplayer`); the window shows the
folder at the bottom. Each project of the list shows its date and its counts (objects, vehicles, actors and more). A
project file can also be changed by hand (see
[The project file changed by hand](../getting-started.md#the-project-file-changed-by-hand)).

## Renaming a project

The project is renamed in the name field of the top bar.

**Path:** Top menu > Project name\
**Modes:** `MP` `SP`

**Notes:** the signs `\ / : * ? " < > |` become `-`, the name has up to 80 characters, and a name already used gets a
number. The file of the project and the folder of its custom models take the new name; the old file is deleted only
after the new one is saved.

## Save state

The name of the project and its save state share one card in the top bar, whose color tells the state.

**Path:** Top menu > Project name\
**Shortcut:** `Ctrl+S` (save now)\
**Modes:** `MP` `SP`\
**Since:** 4.4.0 (the card)

| State | What it means |
|---|---|
| Saved | Everything is in the file |
| Saving | From an edit until the file is written, about a second after the last edit |
| Not saved | Only while a window that saves when it closes (TextDraws, MapIcons, GangZones) has changes |
| Error saving | The save failed: resting the mouse on it shows the reason, which is also written in [Logs and Diagnostics](interface.md#logs-and-diagnostics) |

**Notes:** the files of the projects and prefabs are written indented with tabs, with each opening brace on a line of
its own (a file in a single line opens as before and changes at the next save).

## Example project

Every version of the editor puts its own example project among the projects of each mode, named with the version at the
end (*Example Project v4.4.0*), in new installations and in updates.

**Path:** Top menu > Projects\
**Modes:** `MP` `SP`\
**Since:** 4.4.0

**Notes:** it takes the place of the example of the version before, which goes to the Recycle Bin, unless you changed or
renamed it (then it stays as it is). An example that was deleted only comes back with another version.

## Several projects open

**Several projects open at the same time**, each one editable or not editable (the non-editable ones cannot be selected
or changed by accident); merge projects.

**Path:** Top menu > Projects\
**Modes:** `MP` `SP`

| Option | What it does | Default |
|---|---|---|
| Coexist (Editable) | The project stays in the world and its objects can be selected and edited (saved in its own project) | |
| Coexist (Not editable) | The project stays in the world only to be seen (it cannot be selected) | |
| Make editable / Make not editable | Switches a coexisting project between Editable and Not editable | |
| Merge | Merges every item of this project into the active project, after a confirmation | |
| Close | Removes this project from the world | |

## Project panel

With nothing selected, the right panel shows the open project and its counts. In Multiplayer it also has the server of
the project.

**Path:** Right panel > Project server\
**Modes:** `MP` `SP`

| Option | What it does | Default |
|---|---|---|
| Counts | Objects, Vehicles, Actors, Pickups, Checkpoints, MapIcons and Removed objects; `SP` also Removed vegetation patches; `MP` also open.mp NPCs (open.mp server), 3D Texts, GangZones, TextDraws and Cameras | |
| Project server | `MP` open.mp or SA-MP. Controllable NPCs need open.mp; in SA-MP the NPCs are exported as actors (see [open.mp NPCs](../multiplayer/open-mp-npcs.md)) | open.mp |
| Move the whole project | Selects every item of the project to move it (shown when the project has items) | |

## Project tab

The list of the items of the open project, in groups (Vehicles, Spawn point, Actors, 3D Texts, Pickups, Checkpoints,
MapIcons, GangZones, TextDraws, Objects, Retextures, Text on objects, Removed objects and, in Singleplayer, Removed
vegetation). Selecting an item that exists
in the world turns on the gizmo and takes the camera to it.

**Path:** Left panel > Project\
**Modes:** `MP` `SP`

| Option | What it does | Default |
|---|---|---|
| Filter the project | Filters the list | Empty |
| Reverse order | Newest or oldest items first | Oldest first |
| Delete all | Clears every item of the current project, with a confirmation | |

**Notes:** the tab shows how many items the project has.
