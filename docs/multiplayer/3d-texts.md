# 3D Texts (3D Text Labels)

[← Documentation Hub](../README.md)

## 3D Texts

Created and shown directly in 3D, billboarded towards the camera.

**Path:** Top menu > 3DTexts\
**Path:** Select a 3D text > Right panel\
**Modes:** `MP`\
**Since:** 3.0.0

The **3DTexts** button opens *Create 3D Text* in the right panel; **Create 3D Text on the Map** puts it on the surface
the camera is looking at and selects it. A selected 3D Text has the same fields, plus its position, the code and
*Delete 3D Text*.

| Option | What it does | Default |
|---|---|---|
| Text | Multiple lines (`\n`) and embedded `{RRGGBB}` color codes; a counter shows the length (up to 1024) | `New 3D Text` |
| Color buttons (`{FFFFFF}`...) | Insert one of the 14 color codes of SA-MP in the text; *Break* inserts a line break | |
| 3D Text Size / Zoom | Size of the text in the editor only, 20% to 300% (*100%* restores it) | 100% |
| Default / Base Color (0xRRGGBBFF format with FF alpha) | Color of the text: color picker, hexadecimal code and 8 quick colors | `0x33CCFFFF` |
| Position | X, Y, Z (selected 3D Text) | Where the camera looks |
| View Distance | Draw distance (1 to 500) | 50 |
| Virtual World | Where it appears | 0 |
| Test line of sight (testLOS: hidden behind walls) | Hides the text behind walls, in the game and on the 3D map; off, the text is seen through walls, also on the 3D map | Off |
| Comment / Note (Pawn) | A comment written after the line in the code | |
| Pawn code for this 3D Text | The line of this text, with *Copy Pawn* (selected 3D Text) | |
| Cancel | Closes *Create 3D Text* without creating it | |

**Export:** `Create3DTextLabel` / `CreateDynamic3DTextLabel` (with the Streamer plugin).

**Notes:**
- The text of a new 3D Text is in the language of the interface, or in English when the game cannot show its letters.
- Without the Streamer plugin there is no "every world": a 3D Text of world -1 goes to world 0 in `Create3DTextLabel`.
- Without the Streamer plugin SA-MP takes up to 1024 3D Texts: the export warns above that (see
  [Export map](export.md#export-map)).
