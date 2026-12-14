# GangZones (interactive radar map)

[← Documentation Hub](../README.md)

- [GangZones](#gangzones)
- [Drawing on the radar](#drawing-on-the-radar)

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
| Undo / Redo | Undo and redo (`Ctrl+Z` / `Ctrl+Y`), kept while the project is open. Every change is a step (drawing, moving, resizing, name, color, group, duplicate, delete...); a name typed is one step until a pause, and selecting alone is not a step. The steps are steps of the project too: after the editor closes, `Ctrl+Z` on the map undoes them (since 4.5.0) | |
| Magnetic Alignment | Automatic alignment between neighboring zones with cyan guides on screen | On |
| + New Zone | A 300 x 300 zone in the free space nearest to the center of the view (smaller when there is no room) | |
| Pawn | Copies the code of every zone (`Copy Pawn code`) | |
| Draw on the radar | Opens the [radar drawing](#drawing-on-the-radar) panel | |
| Zones in the project | The list of zones with the count and the limit (`12 / 1024`); a click selects one. The zones of a drawing are one line: a click selects all of them and the arrow lists them | |
| Zone Name | Name of the zone (a comment in the code) | `Zone 1`, `Zone 2`... (in the language of the interface) |
| Min X / Min Y / Max X / Max Y | Corners of the zone | |
| Zone Color (RGBA) | Color picker, Opacity (5 to 100%), Hexadecimal (`0xRRGGBBAA`) and 10 gang colors | Grove Street green, 56% |
| Duplicate | Places the copy against a free side of the zone, or in the nearest free space | |
| Focus on the gangzone | Centers the map on the selected zone | |
| Delete (trash button) | Deletes the selected zones | |
| Fields with several zones selected | Name, corners and color show what the zones have in common and stay empty where they differ (*Different values*); a change goes to all of them, one `Ctrl+Z` (since 4.5.0). The color picker changes only the color and Opacity only the opacity of each zone. Duplicate and Focus need a single zone | |
| Done | Closes the editor | |

| Key / mouse | What it does |
|---|---|
| Drag on an empty place | Draws a new zone (at least 15 x 15) |
| Drag a zone / its edges or corners | Moves it / resizes it |
| Click on a zone of a drawing | Selects the whole drawing, ready to be dragged |
| Double click on a zone of a drawing | Selects only that zone |
| Drag inside the yellow frame of several selected zones | Moves all of them (since 4.5.0) |
| Drag a square of that frame | Resizes all of them: a corner keeps the proportion (the opposite corner stays), the middle of a side stretches one way. One `Ctrl+Z` per drag (since 4.5.0) |
| Right button + drag (also the middle button or `Alt`) | Moves the map |
| Mouse wheel | Zoom |
| `Shift` or `Ctrl` + click | Selects several zones: they are moved, resized or deleted together |
| Arrows | Move the selected zones 1 unit (`Shift` = 0.1) |
| `Ctrl+C` or `Ctrl+D` | Duplicates the selected zone |
| `Delete` | Deletes the selected zones |

**Export:** `GangZoneCreate`, shown with `GangZoneShowForPlayer` to each player (in the `Map_<name>_Player(playerid)`
function of the [ready-to-use functions](export.md#export-map), or on connect in the filterscript); with *Lines only*
and in the *Pawn* button of the editor, `GangZoneShowForAll` (it only reaches the players already online).

**Notes:**
- The zones exist only in the GangZone editor: they are not shown in the 3D map.
- When the map has no free space left for a new zone, the editor says so.
- SA-MP and open.mp take up to 1024 gang zones (`MAX_GANG_ZONES`): the counter turns red and the export warns above that.
- The [test server](test-server.md) shows all 1024 too (until 4.5.0 it stopped at 200, which cut big drawings).

## Drawing on the radar

Makes GangZones that draw a picture on the radar: the selected objects seen from above, a PNG or JPG picture or a text.
The picture becomes a grid of squares, and the squares of the same colour are joined into as few rectangles as possible
(no two zones overlap, so a translucent colour stays even). The result shows over the map before it is made.

**Path:** Top menu > GangZones > Draw on the radar\
**Modes:** `MP`\
**Since:** 4.5.0

| Option | What it does | Default |
|---|---|---|
| Objects / Picture / Text | What is drawn. *Objects* takes the objects selected in the 3D editor before opening the GangZones, seen from above | *Objects* when there is a selection, otherwise the last one used |
| Choose picture (PNG or JPG) | The picture to draw | |
| Colors | How many colours the picture is reduced to (1 to 16), shown as swatches | 6 |
| Leave out the background (corner colour) | Leaves empty the colour of the corners (the background of a JPG); a PNG with transparency already has its background out | On for a picture without transparency |
| Text / font / Bold | The text (several lines allowed) and its font: Windows fonts (Sans serif, Serif, Monospace, Condensed, Wide, Technical, Cursive, Handwriting, Comic) or the TextDraw fonts of the game (Pricedown, Gothic, Bank Gothic, Chalet, read from the GTA folder, without bold) | Sans serif, bold |
| Detail | Squares on the longer side (objects and picture, 4 to 200) or per line of text (4 to 60) | 64 / 16 |
| Fit in N zones | Lowers the detail until the drawing fits in that many zones | Off, 200 (or what is left of the 1024) |
| Center X / Center Y / Width (m) | Place and size of the drawing (a text keeps the height of its letters when the detail changes) | Picture and text: center of the view, 800 m. Objects: where they are, at their real size (the zones are based on their place and size) |
| Real size and place | Puts the objects back where they are, at their size, after moving or resizing the preview | Already so when the panel opens |
| Colour / Opacity | Colour of the zones of objects and text; the opacity (5 to 100%) also applies to the colours of a picture | Red, 70% |
| Make GangZones (N) | Makes the zones in a group of their own, named `Drawing 1: <picture or text>` | |

| Key / mouse | What it does |
|---|---|
| Drag the preview | Moves it |
| Drag a yellow corner | Resizes it (the proportion stays and the opposite corner does not move) |
| `Ctrl+Z` | Removes the whole drawing at once |

**Notes:**
- The panel shows the size of each square; squares smaller than 6 m almost vanish on the radar, but show on the menu map.
- *Make* is off while the drawing would pass the limit of 1024 zones of the project.
- The zones of a drawing are ordinary zones in the export, each one named `Drawing 1 #1`, `Drawing 1 #2`...
