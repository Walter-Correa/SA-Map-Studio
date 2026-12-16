# Projects

[← Documentation Hub](../README.md)

- [Projects window](#projects-window)
- [Renaming a project](#renaming-a-project)
- [Save state](#save-state)
- [Versions](#versions)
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
| Saving | From any change until the file is written, about a second after the last change (also the changes made in the windows, like TextDraws, GangZones and MapIcons, while they are open) |
| Not saved | Only while the file of the project was changed or deleted outside the editor: `Ctrl+S` asks what to do |
| Error saving | The save failed: resting the mouse on it shows the reason, which is also written in [Logs and Diagnostics](interface.md#logs-and-diagnostics) |

**Notes:** the files of the projects and prefabs are written indented with tabs, with each opening brace on a line of
its own (a file in a single line opens as before and changes at the next save).

## Versions

The editor keeps the project as it was at several moments. Choosing one of them lists what changed since then and shows it on
the map: new items in a green box, deleted ones in red, and in blue how the changed ones were. One item, the ones of the list
or the whole project can return to how it was.

**Path:** Top menu > Versions\
**Modes:** `MP` `SP`\
**Since:** 4.6.0

| Option | What it does | Default |
|---|---|---|
| Keep the current version | Makes a version with a name, such as *Before redoing the square* | |
| Create versions automatically | Off: saving keeps no version by itself, only the ones made with Keep the current version. It is the same for every project | On |
| Delete all versions | Sends all the versions of the project to the Recycle Bin at once (shown when there are two or more); the project does not change | |
| Pencil of a version | Gives it a name (or takes the name away) | |
| Bin of a version | Sends it to the Recycle Bin; the project does not change | |
| All / New / Deleted / Changed | Filters the list and what is shown on the map | All |
| Show on the map | Draws the differences (the 500 nearest to the camera) | On |
| A click on a change | Takes the camera to it | |
| Arrow of a change | Returns only that item. What it needs comes along: the vehicle it was attached to, the race of a point, the place of a building in the map | |
| Return everything to this version | Returns the project (or only what the filter shows) in one step: `Ctrl+Z` brings the changes back | |
| Open as another project | Opens a copy of the project as it was, without touching this one | |

**Notes:**
- A version is kept by itself at most every 10 minutes of work, when something changed, and also when the project suddenly
  becomes much smaller. The last 20 stay, then the last of each day for 30 days, then one of each week (70 at most).
  A version with a name is never deleted by itself.
- They are compressed in one folder `versions` inside the projects folder of the mode, with a folder for each project, which
  is renamed with the project. When the project is deleted, or its versions are, they go to the Recycle Bin, and the folders
  left empty are removed. The versions of older editors, in a folder of each project, move there by themselves.
- The camera, the selection and what is hidden in the map list are not part of the comparison.

## Example project

Every version of the editor puts its own example project among the Multiplayer projects, named with the version at the
end (*Example Project v4.6.0*), in new installations and in updates.

**Path:** Top menu > Projects\
**Modes:** `MP`\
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
| Counts | Objects, Vehicles, Actors, Pickups, Checkpoints, MapIcons, Entrances and exits and Removed objects; `SP` also Removed vegetation patches; `MP` also open.mp NPCs (open.mp server), 3D Texts, GangZones, TextDraws and Cameras | |
| Project server | `MP` open.mp or SA-MP. Controllable NPCs need open.mp; in SA-MP the NPCs are exported as actors (see [open.mp NPCs](../multiplayer/open-mp-npcs.md)) | open.mp |
| Move the whole project | Selects every item of the project to move it (shown when the project has items) | |

## Project tab

The map list: every item of the open project in a tree, by kind (Vehicles, Entrances and exits, Actors, Pickups, Checkpoints, MapIcons, Objects with the pieces of each group together, Retextures and Removed objects; `MP` also 3D Texts, GangZones, TextDraws and Text on objects; `SP` also Spawn point and Removed vegetation), by named layer or
by model. A click selects the item and takes the camera to it; the eye hides it in the editor only and the lock keeps the
click and the selection loop from taking it.

**Path:** Left panel > Project\
**Shortcut:** `H` (hides the selection), `Shift+H` (isolates it), `Alt+H` (shows all)\
**Modes:** `MP` `SP`\
**Since:** 4.5.0 (the map list)

| Option | What it does | Default |
|---|---|---|
| Filter the project | Filters the list by name, model or ID | Empty |
| Types / Layers / Models | How the list is organized: by kind, by layer, or how many items of each model there are (a click on a model selects all its items) | Types |
| New layer (with the selected items) | Creates a layer with a name; the selected items go into it | |
| Show all | Shows every item the list hid (lit while something is hidden) | |
| Reverse order | Newest or oldest items first | Oldest first |
| Delete all | Clears every item of the current project, of every kind, with the entrances and exits (`MP` also the cameras and the streets of the NPCs). The confirmation lists what goes, and one `Ctrl+Z` brings it all back | |
| Eye of a row | Hide in the editor / Show in the editor (the items attached to it hide with it) | Shown |
| Lock of a row | Lock: the click and the loop do not take the item, and it leaves the selection / Unlock | Unlocked |
| Eye and lock of a kind | Hide the whole category / Lock the whole category | |
| Double click on a name | Renames the item, the group or the layer (the name of an item is only for the list: its comment and the export do not change; an empty name brings the usual one back) | |
| Put the selection here | On the head of a layer: puts the selected items in it (dragging the rows onto the head does the same) | |
| Eye and lock of a layer | Hide the layer / Lock the layer | |
| Delete the layer | Takes the layer away; its items stay in the project, with no layer | |

**Notes:**
- Hiding and locking change only the editor: the export is the same, and the state (hidden, locked, layers, names of the
  layers) is saved in the project.
- A hidden or locked item is not taken by a click, by the loop or by `Ctrl+A`, and can not be selected or edited: a click
  on it in the list only shows a notice. A hidden item is also left out of the surface under the pointer and of the
  magnetic snap. The items attached to a vehicle or object hide and lock with it.
- Locking an item, a layer or a kind takes it out of the selection (the gizmo goes away). A locked item shows a padlock
  over it on the map; a click on the padlock unlocks it (and its layer or kind, when those are the ones locked).
- With the whole project selected, Delete deletes everything the same way as Delete all.
- Isolate (`Shift+H`) hides every other item of the project; Show all (`Alt+H`) brings them back.
- The keys can be changed in the [Shortcuts window](interface.md#shortcuts-window).
- The tab shows how many items the project has.
