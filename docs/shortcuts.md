# Shortcuts

[← Documentation Hub](README.md)

The editor lists the main ones in the Shortcuts window (`?`). The keys of the map do not work while a field is being typed
in or a window is open; `Ctrl+S` and `Ctrl+G` work anywhere.

**Path:** Top menu > Shortcuts (?)\
**Shortcut:** `?`\
**Modes:** `MP` `SP`

- [Camera](#camera)
- [Selection and editing](#selection-and-editing)
- [While placing](#while-placing)
- [Tools](#tools)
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
| Click (`Shift` or `Ctrl` adds) | Select an object or a map building (a whole group) |
| `Alt` + click a piece | Select only that piece, without the rest of its group |
| Left button + drag outside the items | [Free-hand selection loop](both-modes/editing.md#free-hand-selection-loop) (`Shift` or `Ctrl` adds, `Alt` only objects) |
| `Ctrl+A` | Select every item of the project |
| `Esc` | Clear the selection |
| `G` or `1` / `R` or `2` / `T` or `3` | Move / rotate / Texture tool |
| Texture tool + click | Choose the material index (the part of the object) that gets the texture |
| Texture tool + `Ctrl` + click / `Shift` + click | Add or remove another index / add another object |
| `L` | World or object axes of the gizmo |
| `X` | Rotate the selection 90° on the Z axis |
| `Page Up` / `Page Down` | Raise / lower the selection (0.25 m, the move step of the grid snapping when it is on, or 0.05 m with `Shift`) |
| `End` | Drop to the surface |
| `Ctrl+D` or `Ctrl+C` | Duplicate in the same spot, with the move gizmo ready |
| `Delete` or `Backspace` | Delete the selection (or remove the map object) |
| `Alt` held while placing or moving a piece | No [automatic snap of tracks, ramps and roads](both-modes/editing.md#snapping) |

## While placing

From the catalog or a prefab, until the item is dropped.

| Key | Action |
|---|---|
| `R` / `X` | Rotate 15° / 90° before dropping (`Shift` + `R` or `X`: 15° the other way) |
| `Shift` + click | Drop and keep placing |
| Right button or `Esc` | Cancel |

## Tools

| Key | Action |
|---|---|
| `M` | [Tape measure](both-modes/editing.md#tape-measure): click to mark points, `Backspace` removes the last one, `M` or `Esc` ends |
| `P` | Next [turning point](both-modes/editing.md#turning-point) (origin, center, base, picked point); `Esc` cancels picking a point |
| `Esc` | Ends the [texture brush](both-modes/textures-and-materials.md#trying-a-texture-and-the-brush) |
| `Shift` + click (Build > Mark points) | The new point at the same height as the point before (see [Build panel](both-modes/build-and-auto-create.md#build-panel)) |
| A key or mouse button (after Press a key) | Becomes the key of a [gate or door](both-modes/moving-objects-and-gates.md#gates-and-doors); `Esc` cancels |
| `Esc` | Stops a [camera preview](multiplayer/cameras.md) (`MP`) |
| `G` or `1` / `R` or `2` / `L` / `Esc` | While a door marker is adjusted: move / rotate / axes / done (see [Entrances and exits](singleplayer/entrances.md#adjusting-a-marker-on-the-map), `SP`) |

## Editing windows

In the windows of the [GangZones](multiplayer/gangzones.md) (`MP`), [TextDraws](multiplayer/textdraws.md#textdraw-editor)
(`MP`) and [MapIcons](both-modes/map-icons.md), with the selected items:

| Key | Action |
|---|---|
| Arrows (`Shift` = 0.1) | Move by 1 |
| `Ctrl+D` or `Ctrl+C` | Duplicate (in TextDraws, only one selected) |
| `Delete` | Delete (in MapIcons, `Backspace` too) |
| `Ctrl+Z` / `Ctrl+Y` or `Ctrl+Shift+Z` | Undo / redo of that window |

## Project and interface

| Key | Action |
|---|---|
| `Ctrl+Z` / `Ctrl+Y` or `Ctrl+Shift+Z` | Undo / redo (in the window of the own models, the changes to the models) |
| `Ctrl+S` | Save now |
| `F10` | Collapse / restore the side menus |
| `Esc` | Close an open pop-up menu |
| `?` | The Shortcuts window |
