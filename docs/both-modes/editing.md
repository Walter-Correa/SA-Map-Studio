# Editing objects

[← Documentation Hub](../README.md)

Placing, selecting, moving, rotating and measuring. Everything here works the same in Multiplayer and Singleplayer.

- [Placing from the catalog](#placing-from-the-catalog)
- [Move and rotate (gizmo)](#move-and-rotate-gizmo)
- [Snapping](#snapping)
- [Selection](#selection)
- [Free-hand selection loop](#free-hand-selection-loop)
- [Object panel](#object-panel)
- [Several items selected](#several-items-selected)
- [Duplicate, drop, raise and lower](#duplicate-drop-raise-and-lower)
- [Turning point](#turning-point)
- [Rotation fields and turning to the other side](#rotation-fields-and-turning-to-the-other-side)
- [Changing the ID](#changing-the-id)
- [Size of the selected item](#size-of-the-selected-item)
- [Map buildings: remove or make editable](#map-buildings-remove-or-make-editable)
- [Faces on the same plane](#faces-on-the-same-plane)
- [Tape measure](#tape-measure)
- [Undo and redo](#undo-and-redo)

---

## Placing from the catalog

Place by clicking on the map. A piece taken from the catalog looks selected while it follows the mouse; the gizmo comes
when it is put down. A line at the top of the map tells the keys while placing.

**Path:** Left panel > Objects\
**Modes:** `MP` `SP`\
**Since:** 1.0.0

| Key | What it does |
|---|---|
| Click | Drops the piece and selects it |
| `Shift` + click | Drops it and keeps placing more of the same |
| `R` / `Shift` + `R` | Turns it 15° / −15° before dropping |
| `X` | Turns it 90° before dropping |
| Right button, `Esc` or a second click on the same catalog item | Cancels |

**Notes:** [prefabs](groups-and-prefabs.md#prefabs) are placed the same way.

## Move and rotate (gizmo)

Gizmo to move and rotate, on the world or the object axes, with movement and rotation speeds from 0.001x to 10x.

**Path:** Top menu > Move\
**Path:** Top menu > Rotate\
**Path:** Top menu > World\
**Shortcut:** `G` or `1` (move), `R` or `2` (rotate), `L` (world or object axes)\
**Modes:** `MP` `SP`\
**Since:** 1.0.0

| Option | What it does | Default |
|---|---|---|
| Move / Rotate | Tool of the gizmo | Move |
| World / Object | Axes of the gizmo: the global X/Y/Z or the local axes of the object's rotation (`L`); the button shows the axes in use | World |
| Speed (right panel) | Movement and rotation speeds, from 0.001x to 10x (see [Object panel](#object-panel)) | 1.0 |

**Notes:**
- With the Move tool, a click and drag on an item (outside the gizmo) moves it at once over the ground plane at its
  height, selecting it first if needed (`Shift` or `Ctrl` adds it to the selection).
- With several items selected they move together and turn around the common center (or the
  [turning point](#turning-point)).
- The third tool of the group, Texture (`T` or `3`), is in [Textures and materials](textures-and-materials.md).
- The axes and the turning point buttons can be hidden (see [Interface](interface.md#top-bar)).

## Snapping

**Grid snapping**, **magnetic snapping** to the edges of nearby objects and the **automatic snap of tracks, ramps and
roads** (category *Tracks, ramps and roads*: the tubes of SA-MP and ramps of the game join by their edges). The values are
remembered.

**Path:** Top menu > Snap\
**Modes:** `MP` `SP`\
**Since:** 4.1.32 (the automatic snap of tracks, ramps and roads)

| Option | What it does | Default |
|---|---|---|
| Snap to grid when moving and rotating | Grid snapping (under Grid and Steps) | On |
| Position step (m) | Step of the grid when moving | 0.1 |
| Rotation step (°) | Step of the grid when rotating | 0.1 |
| Automatic snap to nearby objects | Magnetic snapping to the edges of nearby objects (under Magnetic Snap (Edges)) | On |
| Magnet distance (m) | How near an edge must be to snap (up to 5) | 0.1 |
| Join pieces by their edges | Under Automatic snap of tracks, ramps, roads, etc.: a piece of the category *Tracks, ramps and roads* moved near the edge of another joins it by either end (position and rotation) | On |
| Snap distance (m) | How near the piece must be (1 to 30) | 8 |

**Notes:** hold `Alt` to drop a track piece without snapping it. The lights 19281 to 19284 snap to the sides of the stunt
roads (MRoad 18788 to 18801).

## Selection

Click selects an object or a map building (`Shift` or `Ctrl` adds). Multiple selection moves and rotates together
around the common center. A click on an empty spot clears the selection (not with `Shift` or `Ctrl`).

**Shortcut:** `Ctrl+A` (selects every item of the project), `F` or double click (focus on the selection), `Esc` (clears
the selection)\
**Modes:** `MP` `SP`

**Notes:** a click on a piece of a group selects the whole group (`Alt` + click a single piece), see
[Groups and prefabs](groups-and-prefabs.md). Selecting an item in the project list turns on the gizmo and takes the
camera to it (see [Projects](projects.md#project-tab)). The items of a project that is not editable can not be selected.

## Free-hand selection loop

Drag with the left button outside the items to circle them: the items of the project whose middle is inside the loop are
selected (map buildings are not).

**Modes:** `MP` `SP`\
**Since:** 4.4.0

| Key | What it does |
|---|---|
| `Shift` / `Ctrl` | Adds to the selection |
| `Alt` | Takes only objects |

**Notes:** the loop does not work with the Texture tool.

## Object panel

What the right panel shows for a selected object, from top to bottom.

**Path:** Select an object > Right panel\
**Modes:** `MP` `SP`\
**Since:** 2.3.0 (the speed fields)

| Option | What it does | Default |
|---|---|---|
| Name, ID and category | The picture, the name and the size of the model (see [Size of the selected item](#size-of-the-selected-item)) | |
| Change ID: | See [Changing the ID](#changing-the-id) | |
| Delete object | Deletes the selected object (`Delete`) | |
| Move or rotate several items | Selected / Project (N): the second one selects every item of the project, to move or rotate the whole map | Selected |
| Position | X, Y and Z: type a value, drag the letter (`Shift`: fine) or use the arrows (`Shift`: fine, `Ctrl`: fast) | |
| Rotation (degrees) | X, Y and Z, the same way, with a button to [turn to the other side](#rotation-fields-and-turning-to-the-other-side) | |
| Speed | Movement and Rotation of the gizmo, from 0.001 to 10 (the arrows change it by 0.1); remembered | 1.0 |
| Reset rotation | Sets the rotation to X: 0°, Y: 0°, Z: 0° | |
| Surface | Places it on top of the surface or object right below (`End`) | |
| Duplicate | Creates a copy in the same place, with the move gizmo ready (`Ctrl+D`) | |
| Focus | Takes the camera to it (`F`) | |
| Faces on the same plane | See [Faces on the same plane](#faces-on-the-same-plane) | |
| Group | See [Groups and prefabs](groups-and-prefabs.md#groups) | |
| Similar in the catalog | See [Similar in the catalog](catalog.md#similar-in-the-catalog) | |
| Movement | See [Moving objects and gates](moving-objects-and-gates.md#movement) | |
| Attach | `MP` See [Moving objects and gates](moving-objects-and-gates.md#attach) | |
| Where it appears | Interior (and Virtual world `MP`) where the object shows; -1 means all | -1 |
| Distances (0 = default) | `MP` Stream distance and Draw distance of the object | 0 |
| Comment / Note (Pawn) | `MP` A note written after the line of the object in the exported code | |
| Materials | See [Textures and materials](textures-and-materials.md#material-indexes); with the Texture tool they come first in the panel | |

**Export:** `MP` with the streamer, `CreateDynamicObject(..., world, interior, -1, stream distance, draw distance)` gets
the world and the interior when one of them is not -1, and the distances when one of them is not 0 (a stream distance of
0 takes the draw distance); `CreateObject` only takes the draw distance. The comment goes at the end of the line as
`// note`.

## Several items selected

With two or more items selected, the right panel moves and rotates them together.

**Path:** Select several items > Right panel\
**Modes:** `MP` `SP`

| Option | What it does | Default |
|---|---|---|
| Delete N items | Deletes them all | |
| Move or rotate several items | Selected (N) / Project (N) | Selected |
| Group position (center) | The middle of the selection: changing X, Y or Z moves everything together | |
| Rotate the group around the same axis | Turns every item by the typed angle around the common center (or the [turning point](#turning-point)); the ± button turns each item to the other side | 0 |
| -90° Z / +90° Z / 180° Z | Quick turns around Z | |
| Speed, Reset rotation, Surface, Duplicate, Focus | As in the [Object panel](#object-panel) | |
| Faces on the same plane, Group | As in the [Object panel](#object-panel) (when objects are selected) | |
| Materials | When every selected item is an object (see [Textures and materials](textures-and-materials.md)) | |

**Notes:** when everything is selected the title says *Whole project*.

## Duplicate, drop, raise and lower

**Duplicate** (`Ctrl+D`) and **Place copy** (map buildings) create the copy in the same spot, already with the move
gizmo.

**Path:** Select an object > Right panel > Duplicate\
**Shortcut:** `Ctrl+D` or `Ctrl+C`, `End` (drops the selection on the surface), `X` (rotates 90°), `Page Up` / `Page Down` (raise / lower)\
**Modes:** `MP` `SP`\
**Since:** 2.0.0 (the copy in the same spot)

| Key | What it does |
|---|---|
| `Ctrl+D` or `Ctrl+C` | Duplicates the selection |
| `End` | Puts the selection on the surface or object right below (the **Surface** button) |
| `X` | Turns the selection 90° around Z |
| `Page Up` / `Page Down` | Raises / lowers the selection by the position step of the grid (0.25 m with the grid off; `Shift`: 0.05 m) |

## Turning point

Where the selection turns: its origin, the middle of its box, the middle of its base or a point picked on the map. The
gizmo and the rotations turn the selection around it.

**Path:** Top menu > Origin\
**Shortcut:** `P` (next turning point)\
**Modes:** `MP` `SP`\
**Since:** 4.4.0

| Option | What it does | Default |
|---|---|---|
| Origin (the item's, or the middle of the origins) | The origin of the item, or the middle of the origins | ✓ |
| Center of the selection's box | Center of the selection box | |
| Base: center of the bottom of the box | Center of the bottom of the box | |
| A point picked on the map | A point clicked on the map | |
| Pick a point on the map | Asks for a click on the map to pick the point (`Esc` gives up) | |

**Notes:** the button shows the current turning point (Origin, Center, Base or Point). A blue diamond marks the point
when it is not the origin. `P` skips the picked point while none was picked. The choice is remembered, except the picked
point, which lasts until another project is opened. In the [Build panel](build-and-auto-create.md#build-panel), a picked
point is the center of the ring and of the spiral.

## Rotation fields and turning to the other side

A button next to each rotation field turns the item to face the other way (it adds 180° and the next click takes them
away), for one or many items. Every rotation field keeps negative angles.

**Path:** Select an object > Right panel > Rotation (degrees)\
**Modes:** `MP` `SP`\
**Since:** 4.4.0 (the button)

**Notes:** one item turns around the [turning point](#turning-point), like its fields; with several items each one turns
where it is. It is one undo step.

## Changing the ID

**Arrows next to the ID** of an object, vehicle, actor or pickup change it to the previous or next one at once, and a
typed ID is applied by itself after a short pause. Textures, colors, texts, paintjob and tuning parts go with the item
as far as the new ID can take them; the rest waits, saved with the project, for an ID that has room for it, and a button
goes back to the original ID with everything as it was before the first change.

**Path:** Select an object > Right panel > Change ID:\
**Modes:** `MP` `SP`\
**Since:** 4.4.0

| Option | What it does | Default |
|---|---|---|
| Change to the previous ID / Change to the next ID | The arrows: the nearest ID of the same kind (object, vehicle or skin) that exists in the game | |
| Type the ID | Applied after a short pause, or at once with `Enter` or when the field is left; an ID that does not fit the item is refused | The current ID |
| Back to the original ID (N) | Goes back to the ID and the customization from before the change (off while there is nothing to go back to) | |

**Notes:** vehicles take 400 to 611 and actors the skins 0 to 311.

## Size of the selected item

Width, height and length of its model under its name in the right panel and in the big picture of the catalog (not for
effects and markers, which have no size of their own).

**Modes:** `MP` `SP`\
**Since:** 4.4.0

## Map buildings: remove or make editable

Click a **map object** and the right panel shows its position, rotation, file and LOD, plus the list of its **material
indexes with the texture and the texture name of each one** (5 rows visible, the rest scrolls). From there the building
can be removed from the original map (together with its LOD) or **made editable**.

**Path:** Click a map building > Right panel > Remove from the map\
**Path:** Click a map building > Right panel > Make editable\
**Shortcut:** `Delete` (removes the map object)\
**Modes:** `MP` `SP`\
**Since:** 1.0.0 (removing)

| Option | What it does | Default |
|---|---|---|
| Remove from the map | Removes the building (and its LOD, see the [View menu](map-and-camera.md#view-menu)); `Ctrl+Z` brings it back | |
| Materials | Each index with its texture and TXD; `MP` a button copies its `SetObjectMaterial` line | |
| Place copy | Leaves the original and creates a copy in the same place, with the move gizmo | |
| Make editable | Removes the original and puts a copy in the project | |
| Copy code | `MP` Copies the `RemoveBuildingForPlayer` line | |
| Similar in the catalog | See [Similar in the catalog](catalog.md#similar-in-the-catalog) | |

With several map buildings selected (`Shift` or `Ctrl` + click) the panel has **Remove N objects**, **Duplicate (N)**,
**Make editable (N)** and **Copy code of all** (`MP`).

**Export:** `MP` `RemoveBuildingForPlayer` (together with the LOD). `SP` original buildings are removed by burying them in a
copy of the IPL that holds them (see [The Modloader mod](../singleplayer/modloader-mod.md#what-goes-into-the-mod)).

**Notes:** to change the texture of a map building, make it editable or place a copy first.

## Faces on the same plane

Objects whose faces lie on the same plane as another object of the project (they flicker in the game) are pulled apart
by a chosen distance.

**Path:** Select an object > Right panel > Faces on the same plane\
**Modes:** `MP` `SP`\
**Since:** 4.4.0

| Option | What it does | Default |
|---|---|---|
| Move faces apart | Moves the selected objects that share a plane with another object of the project, along that plane's normal (one undo step) | |
| How far the object moves | 0.002, 0.005, 0.01, 0.02 or 0.05 m; remembered | 0.01 m |

## Tape measure

Click points on the map to see the length, the length on the ground, the height, the slope and the SA-MP heading of
each part. Each part shows its length on the map.

**Path:** Top menu > Measure\
**Shortcut:** `M`\
**Modes:** `MP` `SP`\
**Since:** 4.4.0

| Option | What it does |
|---|---|
| Points | How many points are marked |
| Total | The length of the whole line |
| On the ground plane | The length without the height (when it differs) |
| Part / Last part | The length of the last part |
| Height | How much the last part goes up or down |
| Slope | The slope of the last part, in % |
| Direction | The SA-MP heading of the last part |
| Undo point (Backspace) / Redo point | Takes away the last point / puts it back |
| Copy | Copies the points (`1: x, y, z` per line) and the total |
| Clear | Takes away every point |
| Close (Esc) | Ends the measure |

| Key | What it does |
|---|---|
| `Shift` + click | Keeps the height of the point before |
| `Backspace` | Removes the last point |
| Click on a marked point | Stops the line; the next click goes on from the last point |
| Drag a marked point | Moves it (one undo step of the panel) |
| `Esc` or `M` | Ends |

**Notes:** the panel has undo and redo of its own.

## Undo and redo

Undo and redo for every change.

**Path:** Top menu > Undo\
**Path:** Top menu > Redo\
**Shortcut:** `Ctrl+Z` / `Ctrl+Y`\
**Modes:** `MP` `SP`

**Notes:** an import is a single step. Each project keeps its last 200 steps. In the window of the custom models
`Ctrl+Z` / `Ctrl+Y` undo the changes to the models (see
[The folders of the custom models](../getting-started.md#the-folders-of-the-custom-models)).
