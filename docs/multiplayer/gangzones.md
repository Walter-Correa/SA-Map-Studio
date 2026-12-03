# GangZones (interactive radar map)

[← Documentation Hub](../README.md)

## GangZones

Modal dialog with the official San Andreas radar map (-3000 to +3000) in high resolution, with pan and zoom. Rectangular
zones are drawn by dragging the mouse; duplicate and add place the new zone in the nearest free space.

**Path:** Top menu > GangZones\
**Shortcut:** arrows move the selected zone (`Shift` = 0.1)\
**Modes:** `MP`\
**Since:** 3.0.0

| Option | What it does | Default |
|---|---|---|
| + / - | Zoom in / zoom out | |
| Fit | Fits the whole map on the screen | |
| Undo / Redo | Undo and redo (`Ctrl+Z` / `Ctrl+Y`), kept until the editor closes | |
| Magnetic Alignment | Automatic alignment between neighboring zones with cyan guides on screen | On |
| + New Zone | A 300 x 300 zone in the free space nearest to the center of the view (smaller when there is no room) | |
| Pawn | Copies the code of every zone (`Copy Pawn code`) | |
| Zones in the project | The list of zones; a click selects one | |
| Zone Name | Name of the zone (a comment in the code) | `Zone 1`, `Zone 2`... (in the language of the interface) |
| Min X / Min Y / Max X / Max Y | Corners of the zone | |
| Zone Color (RGBA) | Color picker, Opacity (5 to 100%), Hexadecimal (`0xRRGGBBAA`) and 10 gang colors | Grove Street green, 56% |
| Duplicate | Places the copy against a free side of the zone, or in the nearest free space | |
| Focus on the gangzone | Centers the map on the selected zone | |
| Delete (trash button) | Deletes the selected zones | |
| Done | Closes the editor | |

| Key / mouse | What it does |
|---|---|
| Drag on an empty place | Draws a new zone (at least 15 x 15) |
| Drag a zone / its edges or corners | Moves it / resizes it |
| Right button + drag (also the middle button or `Alt`) | Moves the map |
| Mouse wheel | Zoom |
| `Shift` or `Ctrl` + click | Selects several zones: they can only be moved or deleted together |
| Arrows | Move the selected zones 1 unit (`Shift` = 0.1) |
| `Ctrl+C` or `Ctrl+D` | Duplicates the selected zone |
| `Delete` | Deletes the selected zones |

**Export:** `GangZoneCreate`, shown with `GangZoneShowForPlayer` to each player (in the `Map_<name>_Player(playerid)`
function of the [ready-to-use functions](export.md#export-map), or on connect in the filterscript); with *Lines only*
and in the *Pawn* button of the editor, `GangZoneShowForAll` (it only reaches the players already online).

**Notes:**
- The zones exist only in the GangZone editor: they are not shown in the 3D map.
- When the map has no free space left for a new zone, the editor says so.
- SA-MP takes up to 1024 gang zones: the export warns above that.
