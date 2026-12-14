# MapIcons (radar icons)

[← Documentation Hub](../README.md)

- [MapIcons](#mapicons)
- [MapIcon Editor](#mapicon-editor)
- [Choosing the icon](#choosing-the-icon)

---

## MapIcons

Radar icons placed on the map, with the 64 official icons (IDs 0 to 63), a picker with the icon images, the four styles
and the color. The position, the speed of the gizmo and the actions of the right panel work as for objects (see
[Editing](editing.md)).

**Path:** Top menu > MapIcons\
**Path:** Select a MapIcon > Right panel > Map Icon (ID 0 to 63)\
**Shortcut:** arrows move the selected MapIcon (`Shift` = 0.1)\
**Modes:** `MP` `SP`

| Option | What it does | Default |
|---|---|---|
| Delete MapIcon | Deletes the MapIcon | |
| Choose MapIcon (Visual List) | Opens the [icon picker](#choosing-the-icon); clicking the image of the icon at the top does the same | |
| Open 2D MapIcon Editor | Opens the [MapIcon Editor](#mapicon-editor) | |
| MarkerType (0-63) | The icon | 0 |
| Style (0-3) | `MP` 0 - Local (Near the player), 1 - Global (Always visible on the radar), 2 - Local + Ground marker, 3 - Global + Ground marker | 0 - Local |
| Hex Color (ID 0) | `MP` Color of the icon, used by the icon ID 0 | `0xFF0000FF` |
| Stream Dist. | `MP` Stream distance (minimum 10) | 200 |
| Comment / Note (Pawn) | `MP` A comment written next to the MapIcon in the Pawn code | Empty |
| Pawn code for this MapIcon | `MP` The code of the MapIcon, with **Copy Pawn** | Open |

**Export:** `MP` `SetPlayerMapIcon` / `CreateDynamicMapIcon`. `SP` radar icons of the mod; they use the CLEO+ plugin so
the saved games stay free of the mod (see [The Modloader mod](../singleplayer/modloader-mod.md#scripts)).

## MapIcon Editor

Visual editor on the radar map to create and move MapIcons.

**Path:** Top menu > MapIcons\
**Path:** Select a MapIcon > Right panel > Open 2D MapIcon Editor\
**Modes:** `MP` `SP`

| Option | What it does | Default |
|---|---|---|
| Zoom in / Zoom out / Fit | Zoom of the radar map | |
| Undo / Redo | `Ctrl+Z` / `Ctrl+Y`. Every change is a step; a name typed is one step until a pause, and selecting alone is not a step. The steps are steps of the project too: after the editor closes, `Ctrl+Z` on the map undoes them (since 4.5.0) | |
| Choose MapIcon | Chooses which MapIcon is placed when clicking the map | |
| Where the camera points | Creates a MapIcon where the 3D camera points | |
| Copy Pawn | `MP` Copies the Pawn code of all MapIcons | |
| MapIcons in the project | List of the MapIcons; with more than one selected, they can only be moved (drag or arrows) or deleted together | |
| Selected Icon | The icon of the selected MapIcon; a click changes it | |
| Description | `MP` A comment for the MapIcon | Empty |
| Pos X / Pos Y / Pos Z (Height) | Position | |
| MarkerType (0-63) | The icon | |
| Style (0-3) | `MP` The style, as in the right panel | 0 - MAPICON_LOCAL |
| Slot (0 to 99) | `MP` The slot of the icon in `SetPlayerMapIcon` | The first free one |
| Hex Color (ID 0) | `MP` Color of the icon ID 0, as `0xRRGGBBAA` or `#RRGGBB` | `0xFF0000FF` |
| Duplicate | Copies the MapIcon (`Ctrl+D`) | |
| View on 3D Map | Focuses the 3D camera on the MapIcon | |
| Delete this MapIcon | Deletes the MapIcon | |
| Done | Closes the editor | |

| Key | What it does |
|---|---|
| Left click on the map | Creates or drags a MapIcon |
| Right button + drag | Moves the map |
| Mouse wheel | Zoom (in/out) |

**Notes:** `MP` the player sees at most 100 MapIcons at a time (slots 0 to 99), and the editor warns past that. With the Streamer
plugin the export creates all of them (`CreateDynamicMapIcon`); without it, the ones past 100 are left out of the code.

## Choosing the icon

Picker with the images of the 64 icons.

**Path:** Select a MapIcon > Right panel > Choose MapIcon (Visual List)\
**Modes:** `MP` `SP`

| Option | What it does | Default |
|---|---|---|
| Search | Searches the icons by ID or name | |
| Icon | Chooses the icon | |
