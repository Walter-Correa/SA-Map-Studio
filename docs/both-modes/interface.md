# Interface

[← Documentation Hub](../README.md)

- [Top bar](#top-bar)
- [Side menus](#side-menus)
- [Themes](#themes)
- [Languages](#languages)
- [Objects that move as in the game](#objects-that-move-as-in-the-game)
- [Particle effects](#particle-effects)
- [Update History](#update-history)
- [New release notice and Update now](#new-release-notice-and-update-now)
- [Logs and Diagnostics](#logs-and-diagnostics)

---

## Top bar

The labels of the top bar shrink first and then hide one by one when space runs out, always keeping the minimum gap
between buttons. **Top bar of your own**: the tools in the middle of the bar (from Go to to Import) can be shown, hidden
and reordered, and the axes, turning point and snapping buttons of the left group can be hidden.

**Path:** Top menu > View > Arrange the top bar\
**Modes:** `MP` `SP`\
**Since:** 4.4.0 (arranging the tools)

| Option | What it does | Default |
|---|---|---|
| Tools in the middle of the bar | One row per tool: the box shows or hides it; drag the row, or use Move left / Move right, to change the order | All shown, in the order of the program |
| Left group | Shows or hides World / Object, the turning point (Origin) and Snap | Shown |
| Restore the default | Shows every tool again in the order of the program | |
| Ready | Closes the window | |

**Notes:**
- View can not be hidden, because the window is opened from it. Export, Test and the icons at the end of the bar always
  stay in place.
- A tool of the other mode shows dimmed in the list. Some tools exist only in one mode, so the top bar of each mode is
  different (see the [Documentation Hub](../README.md)).
- The choice is saved for the user and applies to every project.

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

## Themes

**Dark and light themes** (button in the top bar, remembered); the light theme has its own blue highlight color. The
button shows a sun in the dark theme and a moon in the light theme.

**Path:** Top menu > Switch to the light theme\
**Path:** Top menu > Switch to the dark theme\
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

## Particle effects

Particle emitters show a small see-through box at the real base of the effect (Surface puts that base on the ground),
with their name under it, and the effect itself as in the game, read from `models/effects.fxp` (a small moving cloud of
points when that file does not describe it), also in their catalog pictures and while they follow the pointer. The
effects that other models bring (torches, fountains, chimneys) show too.

**Path:** Top menu > View > Show the names of the particles\
**Modes:** `MP` `SP`\
**Since:** 4.4.0

| Option | What it does | Default |
|---|---|---|
| Show the names of the particles | The name of the model under the box of each particle of the map | On |

**Notes:** some effects start away from the point of their object (the flames of `fire_bike` are born up to 30 cm to
one side of it); the editor shows them where they are in the game, and the box, the name and the gizmo of an emitter
stand at the base of its particles. Effects and markers have no size of their own, so their size is not shown (see
[Size of the selected item](editing.md#size-of-the-selected-item)).

## Update History

The version history and the build date and time, always in English and never translated. After an update it opens by
itself once, with the versions since the one used before marked (*Updated from ... to ...*).

**Path:** Top menu > Update History\
**Modes:** `MP` `SP`\
**Since:** 2.1.0

**Notes:** when a newer release exists, the top of the history shows it with a Download button (and Update now when the
editor can install it, see the next section).

## New release notice and Update now

On opening, the editor checks the latest release of the project on GitHub (at most once every 6 hours, or 30 minutes
after a failed check, in the background, never delaying the editor). If it is newer than the running version, the
*New version available* box opens. Any answer is saved and the box does not appear again for that version, while the
Update History button keeps a "!" alert and the top of the history shows the new version.

**Path:** Top menu > Update History\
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
- Offline or private repository: nothing is shown. To test without a release, start the program with
  `SAMAP_UPDATE_API` set to the address of a JSON like the GitHub release (it also accepts `file:///` paths) and clear
  `update_ack` in `data/config.json` to see the box again.

## Logs and Diagnostics

Window with the errors and warnings of the editor and the errors of the local server, a button to copy the report and
another to open the log folder. A counter on the button shows how many there are: red when there is an error, amber for
warnings only.

**Path:** Top menu > Error logs and system diagnostics\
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
