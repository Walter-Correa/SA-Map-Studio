# Interface

[← Documentation Hub](../README.md)

- [Top bar](#top-bar)
- [Side menus](#side-menus)
- [Shortcuts window](#shortcuts-window)
- [Themes](#themes)
- [Languages](#languages)
- [Objects that move as in the game](#objects-that-move-as-in-the-game)
- [Actors that move as in the game](#actors-that-move-as-in-the-game)
- [Particle effects](#particle-effects)
- [Update History](#update-history)
- [New release notice and Update now](#new-release-notice-and-update-now)
- [Logs and Diagnostics](#logs-and-diagnostics)
- [Resource usage](#resource-usage)
- [Watch resource usage](#watch-resource-usage)

---

## Top bar

The bar has two designs, picked in View:

| Design | What it shows |
|---|---|
| **Two rows** (default) | Every button, with its icon and its name. The first row goes to the end of the window, with all the buttons that fit, and the others are in the second row |
| **Categories** | One row. The projects, the gizmo tools, Undo, Redo, Import, Export and Test have their buttons, and the other tools are in four categories: **Create** (what goes into the map), **Map** (the camera, the view and the checks), **Resources** (models, catalogs and data of the game) and **Settings** (the language, the theme, the keyboard shortcuts, the Update History and the logs). Each tool of a category shows its icon, its name, what it does and its shortcut. The map gains 30 px of height |

**Path:** Top menu > View > Two rows\
**Path:** Top menu > View > Categories\
**Modes:** `MP` `SP`\
**Since:** 4.5.0

**Notes:**
- This documentation gives the paths of the two rows. In Categories the tool is in the list of its category: *Top menu >
  View* is the Map button and then View.
- In two rows, the buttons are placed like the words of a text: in a wider window more of them go up to the first row, and
  in a narrower one more go down to the second. When all fit in one row, the second one goes away and the map gains its
  height.
- Every button shows its icon and its name. When the window has no room for that, the buttons get a little smaller; only
  then some show just the icon, starting with the least used, and the name shows under the mouse.
- The bars that show over the map during a task (the points of a race, the marker of an entrance, the preview of a
  camera...) stay below the top bar, whatever its height, and inside the map.
- With a category open, the mouse on the name of another one opens that one. The arrow keys go through the tools, and
  `Esc` closes the list.
- When a tool of a category is on (Measure, Build), the name of the category changes color. The count of the Diagnosis
  shows on Map, and the count of the logs, or an exclamation mark when there is a new version, shows on Settings.
- The name of the open project is never cut: a long name goes on more lines, with smaller letters when needed.

### Arrange the top bar

Only in the design of **Two rows**, where every button is in the bar.

**Drag a button of the bar** to change its place, also from one row to the other: a line shows where it goes, and `Esc`
gives up. As the first row is always full, a button that goes to it sends the last ones of that row to the second, and one
that leaves it brings the next ones up. Move, Rotate and Texture go together. A click without dragging works as always.

The **Arrange the top bar** window does the same with the keyboard, and also hides what is not used.

**Path:** Top menu > View > Arrange the top bar\
**Modes:** `MP` `SP`\
**Since:** 4.4.0 (arranging the tools), 4.5.0 (two rows, dragging in the bar)

| Option | What it does | Default |
|---|---|---|
| First row, Second row | One line per button, in the order of the bar, under the row it is in now: drag it, or use Move left / Move right, to change the order | |
| The box of a line | Shows or hides the button. The gizmo tools, Undo, Redo, View, Export, Test and the buttons of the settings always show | Shown |
| Restore the default | Brings back the order of the program and all the buttons | |
| Ready | Closes the window | |

**Notes:**
- A tool that exists only in the other mode is not in the list, and keeps its place in the bar of that mode (see the
  [Documentation Hub](../README.md)).
- The choice is saved for the user and applies to every project. Who arranged the bar in 4.4.0 keeps the order and what
  was hidden in this design.
- The keys work with the button hidden (`Ctrl+G` still opens Go to).

## Side menus

The side menus collapse independently from the buttons on their inner edges (or both at once with `F10`) and can
collapse by themselves while the camera moves.

**Path:** Left panel > Collapse left menu\
**Path:** Right panel > Collapse right menu\
**Shortcut:** `F10`\
**Modes:** `MP` `SP`\
**Since:** 2.5.0

| Option | What it does | Default |
|---|---|---|
| Collapse left menu / Collapse right menu | Button on the inner edge of each menu: collapses it to the edge of the screen or brings it back | |
| `F10` | Collapses both menus, or brings both back when both are collapsed | |
| Collapse side menus when moving the camera | In the [View menu](map-and-camera.md#view-menu): the menus collapse while the camera moves and come back when it stops | Off |

**Notes:** nothing in the side menus passes their edges or shows cut with "...", at any width of the window and in
every language: a long text goes on another line, a list that does not fit its column takes the whole row, and the
tabs get closer together.

## Shortcuts window

Every key of the editor, by group (Camera, Selection and editing, Map list, While placing, Tools, Project and
interface), with search. Any key can be changed: click it and press the new one. The mouse and the keys of the windows
are listed as Fixed.

**Path:** Top menu > Shortcuts\
**Shortcut:** `?`\
**Modes:** `MP` `SP`\
**Since:** 4.5.0 (changing the keys)

| Option | What it does | Default |
|---|---|---|
| Search a shortcut or key | Filters the list by the name of the action or by the key | Empty |
| A key of a row | Click it and press the new key (`Esc` cancels); the key goes in place of that one | |
| + | Another key for the same action (up to 3) | |
| × | Remove this key | |
| Back to the default key | Restores the keys of that action | |
| Use anyway / Cancel | When the new key is already the key of another action that works at the same time, the window says which: Use anyway takes the key away from it | |
| Restore all | All keys go back to the default | |
| Export / Import | Saves the set of keys to a JSON file / reads a set from one (the actions it does not know are skipped) | |

**Notes:**
- Letters follow the letter printed on the key (the keyboard layout); digits and the camera keys follow the place of
  the key. The camera keys are held, so they take a key alone, `Shift` and `Alt` included.
- The keys are saved for the user and apply to every project. The editing windows (GangZones, TextDraws, MapIcons, the
  custom models) use the same Duplicate, Delete, Undo and Redo keys.
- A changed action has a dot after its name. The full list of the default keys: [Shortcuts](../shortcuts.md).

## Themes

**Dark and light themes** (remembered); the light theme has its own blue highlight color. The
button shows a sun in the dark theme and a moon in the light theme.

**Path:** Top menu > Theme\
**Modes:** `MP` `SP`\
**Since:** 3.24.0

| Option | What it does | Default |
|---|---|---|
| Switch to the light theme / Switch to the dark theme | Changes the theme at once | Dark |

## Languages

**Languages**: 15, chosen with the Language button (listed in alphabetical order); the switch is instant, without
restarting, and is saved. On first launch the editor follows the Windows language (no country: Portuguese from Portugal
and Brazil use the same Portuguese); text without a translation shows in English.

**Path:** Top menu > Language\
**Modes:** `MP` `SP`\
**Since:** 3.23.0

**Notes:**
- Numbers and dates use the format of the chosen language.
- The installer, the warning windows and the test server messages in the game follow the same language. The SA-MP chat
  only shows Windows-1252 text, so letters outside it lose their accent (ł → l) and the Cyrillic languages use English
  there.
- In the exported code, the information comments follow the editor language (see [Export](../multiplayer/export.md)).
- How the translations are made: [Languages (development)](../development/languages.md).

## Objects that move as in the game

Windmills, turning signs, oil pumps, the arrow of the entrances, waterfalls and neon signs, and the glow of the lights of
the models at the time of the View menu, blinking as in the game.

**Path:** Top menu > View > Show the animations of the objects\
**Modes:** `MP` `SP`\
**Since:** 4.4.0

| Option | What it does | Default |
|---|---|---|
| Show the animations of the objects | The parts the game animates (windmills, turning signs, oil pumps, the yellow arrow of the entrances), the pictures that slide over a surface (waterfalls, neon signs, dance floors) and the lights of the models, each one on at its hours and blinking at its own pace, traffic lights included | On |
| Time (HH:MM) | In the [View menu](map-and-camera.md#view-menu): the hour that turns the lights of the models on or off | 10:00 |

**Notes:** the same goes for the objects of the map and of the project.

## Actors that move as in the game

Actors and NPCs on their own skeleton, playing the game's animations. See
[Actors that move as in the game](actors.md#actors-that-move-as-in-the-game).

**Path:** Top menu > View > Show the animation of Actors and NPCs\
**Modes:** `MP` `SP`\
**Since:** 4.5.0

| Option | What it does | Default |
|---|---|---|
| Show the animation of Actors and NPCs | Actors and NPCs breathe while standing, play their animation and, in the preview of a NPC, walk along the path; off, each one stands still in the pose it is in (the previews still move) | On |

## Particle effects

Particle emitters show a small see-through box at the real base of the effect (Surface puts that base on the ground),
with their name under it, and the effect itself as in the game, read from `models/effects.fxp` (a small moving cloud of
points when that file does not describe it), also in their catalog pictures and while they follow the pointer. The
effects that other models bring (torches, fountains, chimneys) show too. In Singleplayer no object of the game is an
emitter: there, only an own model that is just an effect has the box and the name.

**Path:** Top menu > View > Show the names of the particles\
**Modes:** `MP` `SP`\
**Since:** 4.4.0

| Option | What it does | Default |
|---|---|---|
| Show the names of the particles | The name of the model under the box of each particle of the map (of an own model, the name you gave it) | On |

**Notes:** some effects start away from the point of their object (the flames of `fire_bike` are born up to 30 cm to
one side of it); the editor shows them where they are in the game, and the box, the name and the gizmo of an emitter
stand at the base of its particles. Effects and markers have no size of their own, so their size is not shown (see
[Size of the selected item](editing.md#size-of-the-selected-item)).

## Update History

The version history and the build date and time, always in English and never translated. After an update it opens by
itself once, with the versions since the one used before marked (*Updated from ... to ...*).

**Path:** Top menu > History\
**Modes:** `MP` `SP`\
**Since:** 2.1.0

**Notes:** when a newer release exists, the top of the history shows it with a Download button (and Update now when the
editor can install it, see the next section). **Star on GitHub**, beside the version, opens the page of the project in
your browser: a click on Star there supports the editor (GitHub asks you to sign in).

## New release notice and Update now

On opening, the editor checks the latest release of the project on GitHub (at most once every 6 hours, or 30 minutes
after a failed check, in the background, never delaying the editor). If it is newer than the running version, the
*New version available* box opens. Any answer is saved and the box does not appear again for that version, while
the History button keeps a "!" alert and the top of the history shows the new version.

**Path:** Top menu > History\
**Modes:** `MP` `SP`\
**Since:** 4.1.38 (the notice), 4.4.0 (Update now)

| Option | What it does | Default |
|---|---|---|
| Download later | Closes the box | |
| Download now | Opens the download of the new release in the browser | |
| Update now | Only when the release has a checked package and the editor was opened by its launcher: downloads the new release (with a progress bar), checks its SHA-256 and the one of the executable inside it, and then turns into **Restart and update** | |
| Restart and update | Saves the projects, closes the editor and installs the new version; the editor opens again already updated | |

**Notes:**
- Nothing is changed when a check fails: the box says why (the file does not match the published SHA-256, no internet,
  no permission to write in the program folder, an old copy of the program still open...).
- What an update changes and what it keeps is in [Getting Started](../getting-started.md#updating-an-existing-folder).
- Offline or private repository: nothing is shown. To test without a release, start the program with
  `SAMAP_UPDATE_API` set to the address of a JSON like the GitHub release (it also accepts `file:///` paths) and clear
  `update_ack` in `data/config.json` to see the box again.

## Logs and Diagnostics

Window with the errors and warnings of the editor and the errors of the local server, a button to copy the report and
another to open the log folder. A counter on the button shows how many there are: red when there is an error, amber for
warnings only.

**Path:** Top menu > Logs\
**Modes:** `MP` `SP`\
**Since:** 2.7.0

| Option | What it does | Default |
|---|---|---|
| Clear | Clears the logs | |
| Open folder | Opens the log folder in the Windows Explorer | |
| Copy logs | Copies the report | |
| Close | Closes the window | |

**Notes:** the logs of the local server are read again every 10 seconds. A save that fails is written here with its
reason.

## Resource usage

How much memory and processor the editor is using, as a text to send when something seems heavy.

**Path:** Top menu > Logs > Copy resource usage\
**Modes:** `MP` `SP`\
**Since:** 4.8.0

| Line | What it is |
|---|---|
| Open for | How long the editor has been open |
| Computer memory | The memory of the computer and how much of it is free |
| Editor page, Graphics card, Window, Local server, Total | The memory of each part of the editor and its share of the whole processor since the last look (up to a minute), as in the Task Manager |
| Page data, Disk cache | What the page keeps, and the pictures and animations made from the game |
| Open now | The tools that are open |
| In the project, Undo | How many items and how many undo steps there are |
| Map, On the graphics card | How much of the map is loaded |

**Notes:**
- The text has no name of a project, a model or a folder, nor anything of the user.
- When a part of the editor stays above normal with nobody using it for some minutes, a warning is written in the logs, with
  how much it is, how much is normal and what was open. It is written once an hour at the most.
- With the editor open in a browser only the local server is measured: the browser has the other parts.
- What each part keeps, and where to look when a number goes up: [Memory and CPU use](../development/resource-usage.md).

## Watch resource usage

The memory and the processor of the editor as it happens, in a small panel over the map. The editor goes on working as usual
with the panel open.

**Path:** Top menu > Logs > Watch resource usage\
**Modes:** `MP` `SP`\
**Since:** 4.8.0

| Part of the panel | What it shows |
|---|---|
| Normal memory, Memory above normal | Whether some part has been for 30 seconds above what it normally takes with this project, and which one |
| Memory, Processor | All the parts together, in the last 5 minutes. The mouse over a chart shows the use at that moment |
| Table | Each part of the editor: the editor page, the graphics card, the window and the local server |
| Computer memory | The memory of the computer and how much of it is free |
| Copy resource usage | The same text as the button of the logs |

**Notes:**
- The panel is moved by its title and stays where it was left. `Esc` closes it when the last click was in it.
- It reads the numbers every 2 seconds, only while it is open and the window is on the screen. Closed, it uses nothing.
- The processor goes up when the camera moves or something is dragged, and down when you stop: only a number that stays high
  with nobody using the editor says something.
- In Test in editor the panel is hidden and goes on reading: the charts then show what the test used.
- With the editor open in a browser only the local server is measured.
