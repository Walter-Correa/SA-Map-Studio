# Shortcuts

[← Documentation Hub](README.md)

The keys below are the defaults. Every key of the editor can be changed in the
[Shortcuts window](both-modes/interface.md#shortcuts-window) (`?`): press a key, see a conflict, restore the default (one
or all), export and import the set as JSON. The mouse and the keys of the windows are fixed. The keys of the map do not
work while a field is being typed in or a window is open; `Ctrl+S` works anywhere, and `Ctrl+G` and `Ctrl+H` also with a field in focus,
but not behind a window (in the TextDraw editor it groups the items).

**Path:** Top menu > Shortcuts\
**Shortcut:** `?`\
**Modes:** `MP` `SP`\
**Since:** 4.5.0 (changing the keys)

- [Camera](#camera)
- [Selection and editing](#selection-and-editing)
- [Map list](#map-list)
- [While placing](#while-placing)
- [Tools](#tools)
- [Test in editor](#test-in-editor)
- [Editing windows](#editing-windows)
- [Project and interface](#project-and-interface)

---

## Camera

| Key | Action |
|---|---|
| Right button + drag | Look around |
| `W` `A` `S` `D` or the arrows | Move the camera |
| `E` or `Space` / `Q` or `C` | Go up / down |
| `Shift` / `Alt` | Faster (4 times) / slower (a quarter) |
| Mouse wheel | Forward and back |
| Right button + mouse wheel | Camera speed |
| Middle button + drag | Slide the camera |
| `F` or double click | Focus on the selection (double click on a row of the Project tab too) |
| `Ctrl+G` | Teleport to a coordinate (the [Go to](both-modes/map-and-camera.md#go-to-teleport) window) |

## Selection and editing

| Key | Action |
|---|---|
| Click (`Shift` or `Ctrl` adds) | Select an object or a map building (a whole group; one piece in the buildings of [Rooms](both-modes/rooms.md)) |
| `Alt` + click a piece | Select only that piece, without the rest of its group |
| Left button + drag outside the items | [Free-hand selection loop](both-modes/editing.md#free-hand-selection-loop) (`Shift` or `Ctrl` adds, `Alt` only objects) |
| `Ctrl` + `Alt` + drag | The loop for the [buildings of the map](both-modes/editing.md#demolish-many-map-buildings-at-once) (`Shift` adds) |
| `Ctrl+A` | Select every item of the project |
| `Esc` | Clear the selection |
| `G` or `1` / `R` or `2` / `T` or `3` | Move / rotate / Texture tool |
| Texture tool + click | Choose the material index (the part of the object) that gets the texture |
| Texture tool + `Ctrl` + click / `Shift` + click | Add or remove another index / add another object |
| `L` | World or object axes of the gizmo |
| `X` | Rotate the selection 90° on the Z axis |
| `Page Up` / `Page Down` | Raise / lower the selection (0.25 m, the move step of the grid snapping when it is on, or 0.05 m with `Shift`) |
| `End` | Drop to the surface |
| `Ctrl+C` / `Ctrl+V` / `Ctrl+Shift+V` | [Copy, paste choosing where (`1` in the same place, `2` in front of the camera, `3` click on the map), paste where the mouse is](both-modes/editing.md#copy-and-paste) (also in another project) |
| `J` | [Follow the surface](both-modes/editing.md#following-the-surface) when dragging, on or off |
| `Ctrl+D` | Duplicate in the same spot, with the move gizmo ready; again after moving or rotating the copy: [the same step](both-modes/editing.md#duplicate-in-series) |
| `Delete` or `Backspace` | Delete the selection (or remove the map object) |
| `Alt` held while placing or moving a piece | No [automatic snap of tracks, ramps and roads](both-modes/editing.md#snapping) |

## Map list

The eye and the lock of the [Project tab](both-modes/projects.md#project-tab), for the selected items. Only in the
editor: the export does not change.

| Key | Action |
|---|---|
| `H` | Hide the selection |
| `Shift+H` | Isolate the selection (hides every other item) |
| `Alt+H` | Show all |
| `Ctrl+H` | [Find and replace](both-modes/projects.md#find-and-replace) |

## While placing

From the catalog or a prefab, until the item is dropped.

| Key | Action |
|---|---|
| `R` / `X` | Rotate 15° / 90° before dropping (`Shift` + `R` or `X`: the other way) |
| `Shift` + click | Drop and keep placing |
| Right button or `Esc` | Cancel |

## Tools

| Key | Action |
|---|---|
| `M` | [Tape measure](both-modes/editing.md#tape-measure): click to mark points, `Backspace` removes the last one, `M` or `Esc` ends; `Alt` held: no snapping to the box of the item; while measuring, the clicks are only for the tape |
| `F8` | [Quick photo](both-modes/photo-and-video.md#quick-photo) of the map without the interface, with the options of the Photo and video window |
| `Enter` / `Esc` | Video with the [free camera](both-modes/photo-and-video.md#free-camera-around-the-map): start recording / cancel, or stop and save |
| `P` | Next [turning point](both-modes/editing.md#turning-point) (origin, center, base, picked point); `Esc` cancels picking a point |
| Drag / `Shift` + drag / `Alt` + mouse wheel / `Esc` | [Object brush](both-modes/build-and-auto-create.md#object-brush): paint / erase / radius / close |
| Drag / `Shift` + drag / `Ctrl` + click / `Alt` + mouse wheel / `Delete` / `Esc` | [Demolish](both-modes/editing.md#demolish-many-map-buildings-at-once): remove or select / add / take one out / radius / remove the selected ones / close |
| Click / `Shift` + click / `Alt` + drag / `Delete` / `Ctrl+D` / `F` / `Enter` / `Esc` | [Water](singleplayer/water.md) (`SP`): pick / add / without sticking to corners / delete / duplicate / focus / close the outline / go back |
| `Enter` / `Backspace` / `Esc` / `Shift` or `Ctrl` + click / double click / `Alt` + click / `Delete` | [Traffic](singleplayer/traffic.md) (`SP`): create the street being marked / remove the last point / clear the points, the selection, or close / add to the selection / select the whole path / new point on a stretch / delete the selection (while creating: the last point). `Esc` also stops **Fit all to the surface** |
| Click / double click or `Enter` / `Backspace` / `Esc` | [Control by AI](both-modes/ai-control.md#asking-for-something), marking a place: corner / finish the area / take the last corner back / give up |
| `Esc` | Ends the [texture brush](both-modes/textures-and-materials.md#trying-a-texture-and-the-brush) |
| `Shift` + click (Build > Mark points) | The new point at the same height as the point before (see [Build panel](both-modes/build-and-auto-create.md#build-panel)) |
| A key or mouse button (after Press a key) | Becomes the key of a [gate or door](both-modes/moving-objects-and-gates.md#gates-and-doors); `Esc` cancels |
| `Esc` | Stops a [camera preview](multiplayer/cameras.md) (`MP`) |
| `G` or `1` / `R` or `2` / `L` / `F` / `Esc` / `Delete` | While a door marker is selected: move / rotate / axes / camera to its front / let it go (done, for a door just created) / delete the door (see [Entrances and exits](both-modes/entrances.md#editing-a-marker-on-the-map)) |

## Test in editor

| Key | Action |
|---|---|
| `B` | [Walk as a player](both-modes/test-in-editor.md) from where the camera looks |
| `W` `A` `S` `D` or the arrows | Walk where the camera looks (running, the normal pace of the game) |
| `Space` held | Sprint; in the water, [swim](both-modes/test-in-editor.md#swimming) fast, and under it, swim to where the camera looks |
| `Alt` held | Walk slowly |
| `Shift` | Jump, and [climb](both-modes/test-in-editor.md#climbing) the wall, the fence or the object in front of him |
| `F` or `Enter` | Get into the [vehicle](both-modes/test-in-editor.md#vehicles) beside him, or out of it (`G`, `MP`: in the seat beside the driver's) |
| `W` `S` / `A` `D` / `Space` | In a vehicle: accelerate and brake / turn / handbrake (a helicopter and a plane also use `↑` `↓` and `Q` `E`) |
| `A` `D` / `↑` `↓` / `Space` + `A` `D` | In a vehicle in the air: roll it / nose down and up / turn it around |
| `Num 8` `Num 2` / `2` | In the [vehicles that have them](both-modes/test-in-editor.md#vehicles): move the blade, the fork, the hoist, the ramps or the nozzles of the Hydra / landing gear |
| Left button, `Alt` or `Right Ctrl` / `Left Ctrl` or `Num 0` / `Space` held | In an [armed vehicle](both-modes/test-in-editor.md#armed-vehicles): first weapon / second weapon / look for a vehicle to follow (Hydra) |
| `W` `S` / `Space` / `F` or `Enter` | With the menu of a pickup or checkpoint open (`SP`): choose / confirm / close |
| Keys of the gates, areas and sequences | [What the project does with them](both-modes/test-in-editor.md#keys-of-the-project); the bar shows the ones that work where he is |
| Mouse / left button / right button | Look around / hit, shoot or dive / aim |
| `C` | Crouch and stand up; aiming, `Shift` with `A` `D` rolls to the side |
| `Q` `E` or the mouse wheel | Change weapon; with none to change to, the wheel brings the camera closer or farther |
| `V` / `F7` / `F11` | Change the camera / free camera / full screen |
| `F8` | [Quick photo](both-modes/photo-and-video.md#quick-photo) of the test, without the interface |
| `Esc` | Let go of the mouse, to use the bar. Only **Exit**, on the bar, ends the walk |

While he walks, no other shortcut of the editor works.

## Editing windows

In the windows of the [GangZones](multiplayer/gangzones.md) (`MP`), [TextDraws](multiplayer/textdraws.md#textdraw-editor)
(`MP`) and [MapIcons](both-modes/map-icons.md), with the selected items (duplicate, delete, undo and redo use the keys of
the map, also when they are changed):

| Key | Action |
|---|---|
| Arrows (`Shift` = 0.1) | Move by 1 |
| `Ctrl+D` | Duplicate (in TextDraws, only one selected) |
| `Ctrl+G` / `Ctrl+Shift+G` | TextDraws: group / ungroup the selected items |
| `Delete` or `Backspace` | Delete |
| `Ctrl+Z` / `Ctrl+Y` or `Ctrl+Shift+Z` | Undo / redo of that window |

## Project and interface

| Key | Action |
|---|---|
| `Ctrl+Z` / `Ctrl+Y` or `Ctrl+Shift+Z` | Undo / redo (in the window of the own models, the changes to the models; with a tool open on the map, only [what was done in it](both-modes/editing.md#undo-and-redo)) |
| `Ctrl+S` | Save now |
| `F10` | Collapse / restore the side menus |
| `Esc` | Close an open pop-up menu |
| `?` | The Shortcuts window |
