# Editing objects

[← Documentation Hub](../README.md)

Placing, selecting, moving, rotating and measuring. Everything here works the same in Multiplayer and Singleplayer.

- [Placing from the catalog](#placing-from-the-catalog)
- [Move and rotate (gizmo)](#move-and-rotate-gizmo)
- [Snapping](#snapping)
- [Following the surface](#following-the-surface)
- [Selection](#selection)
- [Free-hand selection loop](#free-hand-selection-loop)
- [Object panel](#object-panel)
- [Several items selected](#several-items-selected)
- [Duplicate, drop, raise and lower](#duplicate-drop-raise-and-lower)
- [Copy and paste](#copy-and-paste)
- [Items on the water](#items-on-the-water)
- [Duplicate in series](#duplicate-in-series)
- [Turning point](#turning-point)
- [Align, distribute and push](#align-distribute-and-push)
- [Rotation fields and turning to the other side](#rotation-fields-and-turning-to-the-other-side)
- [Changing the ID](#changing-the-id)
- [Size of the selected item](#size-of-the-selected-item)
- [Map buildings: remove or make editable](#map-buildings-remove-or-make-editable)
- [Demolish: many map buildings at once](#demolish-many-map-buildings-at-once)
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
**Path:** Top menu > Axis > World: the axes of the map\
**Path:** Top menu > Axis > Object: the axes of the item, which turn with it\
**Shortcut:** `G` or `1` (move), `R` or `2` (rotate), `L` (world or object axes)\
**Modes:** `MP` `SP`\
**Since:** 1.0.0

| Option | What it does | Default |
|---|---|---|
| Move / Rotate | Tool of the gizmo | Move |
| Axis > World / Object | Axes of the arrows: the ones of the map (global X/Y/Z) or the ones of the item, which turn with it (`L`); the icon of the button shows the axes in use, a globe or a cube | Object |
| Speed (right panel) | Movement and rotation speeds, from 0.001x to 10x (see [Object panel](#object-panel)) | 1.0 |

**Notes:**
- With the Move tool, a click and drag on an item (outside the gizmo) moves it at once, taken by any part of it, over the ground plane at its
  height, selecting it first if needed (`Shift` or `Ctrl` adds it to the selection).
- With several items selected they move together and turn around the common center (or the
  [turning point](#turning-point)).
- The third tool of the group, Texture (`T` or `3`), is in [Textures and materials](textures-and-materials.md).
- The Axis button can be hidden (see [Interface](interface.md#arrange-the-top-bar)).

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

## Following the surface

While an item is dragged on the map or by the arrows of the gizmo, it follows the terrain, the water and the other
objects: it rests on the surface, also on slopes and over other objects, and one that was buried keeps the same depth. A
stack of boxes, a car with its driver or a whole group goes as one piece, or each item finds its own ground.

**Path:** Top menu > Snap\
**Shortcut:** `J` (turns it on and off)\
**Modes:** `MP` `SP`\
**Since:** 4.6.0

| Option | What it does | Default |
|---|---|---|
| Follow the surface when dragging (J) | The item stays on the surface under it | Off |
| Lean the objects with the terrain | The objects take the slope of the ground when they are placed, when they are dragged with the option above, with `End` and with the [object brush](build-and-auto-create.md#object-brush). Vehicles, NPCs and markers always stay upright | Off |
| Several items | Together, without taking the set apart / Each one on its own surface (a group counts as one) | Together |

**Notes:** the up arrow of the gizmo still changes the height. Trees and bushes are not ground: an item goes under them, and
not over their leaves. A wall is not ground either: the item goes to its foot.

## Selection

Click selects an object or a map building (`Shift` or `Ctrl` adds). Multiple selection moves and rotates together
around the common center. A click on an empty spot clears the selection (not with `Shift` or `Ctrl`).

**Shortcut:** `Ctrl+A` (selects every item of the project), `F` or double click (focus on the selection), `Esc` (clears
the selection)\
**Modes:** `MP` `SP`

**Notes:** a click on a piece of a group selects the whole group (`Alt` + click a single piece), see
[Groups and prefabs](groups-and-prefabs.md); in a building of [Rooms](rooms.md#editing-the-pieces-one-by-one) it is the opposite. Selecting an item in the project list turns on the gizmo and takes the
camera to it (see [Projects](projects.md#project-tab)). The items of a project that is not editable can not be selected.
The items hidden or locked in the map list are not taken by a click, by the loop or by `Ctrl+A`.
An item of the project is also taken through the gaps of what is in front of it, such as wires, leaves or a fence (since 4.7.0).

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
| Move or rotate several items | Selected / Project (N): the second one selects every item of the project, to move or rotate the whole map. The areas, the world bounds, the sequences and the places in the actions go along, and so do the entrances and exits (the inside side only when it is near the objects of the project), and in `MP` also the cameras, the gangzones and the paths of the open.mp NPCs; the panel says which | Selected |
| Position | X, Y and Z: type a value, drag the letter (`Shift`: fine) or use the arrows (`Shift`: fine, `Ctrl`: fast) | |
| Rotation (degrees) | X, Y and Z, the same way, with a button to [turn to the other side](#rotation-fields-and-turning-to-the-other-side) | |
| Speed | Movement and Rotation of the gizmo, from 0.001 to 10 (the arrows change it by 0.1); remembered | 1.0 |
| Reset rotation | Sets the rotation to X: 0°, Y: 0°, Z: 0° | |
| Surface | Places it on top of the surface or object right below, or on the [water](#items-on-the-water) (`End`) | |
| Duplicate | Creates a copy in the same place, with the move gizmo ready (`Ctrl+D`) | |
| Focus | Takes the camera to it (`F`) | |
| Faces on the same plane | See [Faces on the same plane](#faces-on-the-same-plane) | |
| Group | See [Groups and prefabs](groups-and-prefabs.md#groups) | |
| Similar in the catalog | See [Similar in the catalog](catalog.md#similar-in-the-catalog) | |
| Movement | See [Moving objects and gates](moving-objects-and-gates.md#movement) | |
| Attach | See [Moving objects and gates](moving-objects-and-gates.md#attach) | |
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

**Notes:** when everything is selected the title says *Whole project*, the delete button becomes **Delete all** (the
same as in the [Project tab](projects.md#project-tab): every kind of item, with a confirmation, and one `Ctrl+Z` brings
it all back), and moving or rotating it is one undo step together with what goes along. Deleting a vehicle or an object
also deletes the objects attached to it, in the same undo step (since 4.5.0).

## Duplicate, drop, raise and lower

**Duplicate** (`Ctrl+D`) and **Place copy** (map buildings) create the copy in the same spot, already with the move
gizmo.

**Path:** Select an object > Right panel > Duplicate\
**Shortcut:** `Ctrl+D`, `End` (drops the selection on the surface), `X` (rotates 90°), `Page Up` / `Page Down` (raise / lower)\
**Modes:** `MP` `SP`\
**Since:** 2.0.0 (the copy in the same spot)

| Key | What it does |
|---|---|
| `Ctrl+D` | Duplicates the selection |
| `End` | Puts the selection on the surface or object right below, or on the [water](#items-on-the-water) (the **Surface** button) |
| `X` | Turns the selection 90° around Z |
| `Page Up` / `Page Down` | Raises / lowers the selection by the position step of the grid (0.25 m with the grid off; `Shift`: 0.05 m) |

**Notes:** a copy of an item attached to another copied item stays attached to that copy (fixed in 4.5.0; before, it
stayed on the original).

## Copy and paste

The selected items are copied and pasted where you choose, in this project or in another one, also after the editor was
closed. They bring their textures, their groups, what is attached to them and their custom models.

**Path:** Select an object > Right panel > Position\
**Shortcut:** `Ctrl+C` (copy), `Ctrl+V` (paste, choosing where), `Ctrl+Shift+V` (paste where the mouse is)\
**Modes:** `MP` `SP`\
**Since:** 4.6.0

| Option | What it does |
|---|---|
| `Ctrl+C` | Copies the selected items, or the selected map buildings (as objects) |
| `Ctrl+V` | Asks where: **In the same place**, **In front of the camera** or **Click on the map** (the keys `1`, `2` and `3`). `Ctrl+V` again repeats the last choice, so pressing it twice pastes at once; `Esc` closes. In the same place, a map building that was made editable takes its empty place in the map along, with its LOD |
| `Ctrl+Shift+V` | The copied items follow the mouse until a click drops them (`R` or `X` turns them, `Shift` + click drops several, `Esc` cancels) |
| Copy the position / Paste the copied position | Beside *Position* in the right panel: gives an item (or the middle of several) the position of another |
| Copy the rotation / Paste the copied rotation | Beside *Rotation*: the same for the rotation |
| `Ctrl+V` in a field X, Y or Z | Three numbers copied from anywhere (`1500.5, -1200.2, 13.4`) fill the three fields |

**Notes:** until 4.5.0 `Ctrl+C` duplicated, as `Ctrl+D` does; the keys can be changed in the
[Shortcuts window](interface.md#shortcuts-window). What does not exist in the mode of the project (3D Texts and GangZones in
Singleplayer) stays out, and a notice says so.

## Items on the water

The water (the sea, the rivers, the lakes, the pools and the water of the interiors, each at its own level) is a surface
like the ground: what is placed or dropped over it stays on it, and not on its floor. It holds for the checkpoints, the
pickups, the objects, the vehicles, the actors, the 3D texts, the map icons, the entrances, the spawn point, the prefabs
and the pieces of *Build*. A pier, a bridge or a boat over the water is still the surface where there is one.

**Path:** Select an item > Right panel > Surface\
**Shortcut:** `End`\
**Modes:** `MP` `SP`\
**Since:** 4.5.0

- A boat is put with part of its hull in the water.
- To put an item on the floor of the water: with **Surface**, move the item under the water first (more than 1 m); when
  placing, take the camera under the water. Or turn off **Show water** in the [View menu](map-and-camera.md).
- An object that stands 2 m or more into the water (a pillar) goes to the floor with **Surface**.
- A checkpoint that is under the water comes up to its surface with **Surface**, from any depth.

## Duplicate in series

After `Ctrl+D`, move or rotate the copy and press `Ctrl+D` again: the new copy gets the same move and the same turn from
the one before. A row of posts or a ring of chairs is a few key presses.

**Path:** Select an object > Right panel > Duplicate in series (Ctrl+D)\
**Shortcut:** `Ctrl+D`\
**Modes:** `MP` `SP`\
**Since:** 4.5.0

| Option | What it does | Default |
|---|---|---|
| Repeat the step of the last copy | The next `Ctrl+D` repeats the step while the last copies are still selected | On |
| Random variation | Each copy gets a little random move and turn, within the ranges | Off |
| Move ± (m) | Range of the random move on X, Y and Z | 0 |
| Rotate ± (°) | Range of the random turn on X, Y and Z | 0 |
| Seed | The same seed gives the same series | 1 |
| Draw | Draws another seed | |

**Notes:**
- With the [turning point](#turning-point) on Origin, the step is the same offset plus the same turn in place (a
  straight row). With Center, Base or a picked point, the step is the whole turn around that point (rings and spirals:
  pick the middle of the ring as turning point and rotate the first copy).
- Untouched copies go on with the same step; moving or rotating the last copy makes a new step. The variation does not
  pile up: each copy varies around its exact place in the series.
- Each `Ctrl+D` is one undo step. Checkpoints keep their own copy along the race, and attached items are copied in the
  same spot.

## Turning point

Where the selection turns: its origin, the middle of its box, the middle of its base or a point picked on the map. The
gizmo and the rotations turn the selection around it.

**Path:** Top menu > Axis > Turning point\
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
| Reference points | One button per [reference point](map-and-camera.md#reference-points): it becomes the picked point | |

**Notes:** the Axis button turns blue when the turning point is not the origin, and its tip says which one it is. A blue
diamond marks the point on the map. `P` skips the picked point while none was picked, and when the picked point is a reference point. The choice is remembered, except the picked
point, which lasts until another project is opened. In the [Build panel](build-and-auto-create.md#build-panel), a picked
point is the center of the ring and of the spiral.

## Align, distribute and push

Lines the selected items up by the real edges of their boxes, spaces them out, or pushes them until they touch the
nearest item of the project.

**Path:** Select several items > Right panel > Align and distribute\
**Modes:** `MP` `SP`\
**Since:** 4.5.0

| Option | What it does | Default |
|---|---|---|
| Align | The target: To the first selected, To the selection box, or a [reference point](map-and-camera.md#reference-points) | To the first selected |
| X / Y / Z: Min. / Center / Max. | Aligns the lower side, the center or the upper side of each item on that axis | |
| Distribute X / Y / Z | Distributes the items on that axis, in the order they are along it | |
| How to distribute | Equal space: the first and the last stay where they are. Fixed space: the first stays, the others come one after the other, with the Space between the items | Equal space |
| Push −X / +X / −Y / +Y / −Z / +Z | Moves each item until it touches the nearest project item in that direction | |

**Notes:**
- The axes are the world axes, or the axes of the first selected item when the gizmo is on Object axes (the tag on the
  title says which).
- The objects of a group move together, as one block; attached items follow their vehicle or object.
- Each button is one undo step. Push needs an item of the project in front; map buildings do not count.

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
| Make editable | Removes the original and puts a copy in the project. Its LOD goes with it: see the notes | |
| Copy code | `MP` Copies the `RemoveBuildingForPlayer` line | |
| Similar in the catalog | See [Similar in the catalog](catalog.md#similar-in-the-catalog) | |
| Focus | Takes the camera to it (`F`), as in the [Object panel](#object-panel) | |

With several map buildings selected (`Shift` or `Ctrl` + click) the panel has **Remove N objects**, **Duplicate (N)**,
**Make editable (N)**, **Copy code of all** (`MP`) and **Focus** (the camera sees all of them). To take many of them at once,
see [Demolish](#demolish-many-map-buildings-at-once).

**Export:** `MP` `RemoveBuildingForPlayer` (together with the LOD). `SP` original buildings are removed by burying them in a
copy of the IPL that holds them (see [The Modloader mod](../singleplayer/modloader-mod.md#what-goes-into-the-mod)).

**Notes:**
- To change the texture of a map building, make it editable or place a copy first.
- The LOD is the simple version of a building that is seen from far. Since 4.6.0, when a building made editable is moved, turned
  or copied its LOD goes with it: in Singleplayer the mod moves the LOD too, and in Multiplayer, where an object has no LOD, the
  building gets the view distance the LOD had, so that it is seen from as far as before. The option is
  *When removing a building or making it editable, take its LOD along*, in the [View menu](map-and-camera.md#view-menu).

## Demolish: many map buildings at once

Removes buildings and objects of the original map in quantity: with a brush, or selecting them with a box or a free-hand
loop. They come from the data of the map and not from what is drawn, so a lamp too far away to be drawn goes with the street
around it; what stands behind a hill or another building is left out. The pieces of the ground stay where they are. What will
go is always shown in red first: under the circle of the brush as the mouse moves, or as a selection with the box and the loop.

**Path:** Top menu > Demolish\
**Path:** Click a map building > Right panel > Select by group\
**Shortcut:** `Ctrl` + `Alt` + drag (the loop for the map, without opening the tool)\
**Modes:** `MP` `SP`\
**Since:** 4.8.0

| Option | What it does | Default |
|---|---|---|
| Brush | Removes the map objects inside the circle while you drag | Chosen |
| Box / Lasso | Select the map objects inside a rectangle or a free-hand loop. `Shift` + drag adds to the selection, `Ctrl` + click takes one out (a bridge to keep) or puts it back | |
| Brush radius (m) | Size of the circle, from 1 to 200 (`Alt` + mouse wheel changes it too) | 15 |
| What to remove | Only one category of the catalog (vegetation, lighting, fences...); back to all of them when the tool closes | All categories |
| Keep the terrain | Leaves the land, the streets, the sidewalks, the runways and the bridges | On |
| Remove equal models by radius | `MP` One `RemoveBuildingForPlayer` line with a bigger radius takes away every object of the same model that was removed, and never one that stayed on the map. Turned off, each removed object has its own line. It is kept in the project and applies to all of its removed buildings | On |
| Remove the ground vegetation | `SP` Also takes away the grass, the bushes and the rocks the game makes by itself on the ground, in patches (see [Ground vegetation](../singleplayer/ground-vegetation.md)). It does not depend on the chosen category | Off |
| Remove N objects | Removes the selected ones (`Delete`) | |

The right panel, with **one** map building selected:

| Option | What it does | Default |
|---|---|---|
| Same model on the whole map (N) | Selects every building of that model | |
| Radius (m) and Same model in the radius | The same, only up to that distance from it | 100 |
| The whole ….ipl file (N) | `SP` Selects every building of that file of the map, with its binary parts | |

And with **several** of them selected:

| Option | What it does |
|---|---|
| Include the terrain (N) | Adds to the selection the pieces of the ground that were left out |
| Categories: Only these / Remove | Keeps only the objects of that category in the selection, or takes them out of it |

**Export:** the same as for [one building](#map-buildings-remove-or-make-editable). `MP` The game of each player accepts up to
1000 `RemoveBuildingForPlayer` lines. With **Remove equal models by radius** on, two or more removed buildings of the
same model become one line, whose radius reaches all of them; when a building of that model that stays would be inside it, they
are split into as many lines as needed. A line with a comment or a radius of your own stays as it is. If there are still more
than 1000, the places where nothing at all stays take one line for every model (`-1`). The tool shows how many buildings were
removed and how many lines the project uses, and the [diagnosis](map-diagnosis.md#what-is-checked) tells when they still do not
fit. **Copy code of all**, in the right panel, follows the same option.

**Notes:**
- Each stroke of the brush and each removal is one undo step, however many buildings it has. The LODs go with them (see the
  [View menu](map-and-camera.md#view-menu)).
- A patch of vegetation is a triangle of the ground, so it may reach a bit past the circle, and it leaves every copy of that
  piece of terrain on the map.
- What is ground comes from the collision of the game (grass, sand, rock, asphalt, sidewalk) and from the name of the models.
  Many buildings of the game have no ground under them: the [diagnosis](map-diagnosis.md#what-is-checked) lists the places
  where the player would fall.
- The buildings that are selected and too small or too far to be drawn show as red boxes. **Duplicate** and **Make editable**
  take up to 1000 at once.
- The files of the map turned off in the [View menu](map-and-camera.md#view-menu) are left out.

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
| Snap to corners, edge middles and face centers | Near a corner, the middle of an edge or the center of a face of the box of the item under the mouse, the point snaps to it: a green mark with the name (Corner, Middle of the edge, Center of the face) shows where. Away from them, or with the option off, a white dot shows the free point, on the surface under the mouse. Since 4.5.0 |

| Key | What it does |
|---|---|
| `Alt` held | No snapping to the box of the item (the mark turns into the white dot at once) |
| `Shift` + click | Keeps the height of the point before |
| `Backspace` | Removes the last point |
| Click on a marked point | Stops the line; the next click goes on from the last point |
| Drag a marked point | Moves it (one undo step of the panel) |
| `Esc` or `M` | Ends |

**Notes:** the panel has undo and redo of its own. The snapping is on by default and remembered. While measuring, the
clicks are only for the tape: the gizmo goes away (and comes back at the end), a click and drag on an item does not move
it and a double click does not take the camera to the selection.

## Undo and redo

Undo and redo for every change.

**Path:** Top menu > Undo\
**Path:** Top menu > Redo\
**Shortcut:** `Ctrl+Z` / `Ctrl+Y`\
**Modes:** `MP` `SP`

**Notes:** an import is a single step. Besides the items, the cameras, the server (open.mp or SA-MP), the map list
(hidden, locked, names, layers), the recordings of the NPCs and the marks of the diagnosis are steps too (a field typed
in is one step until a pause). Undoing a deletion puts the items back in the same place of their lists, so the order
of the TextDraws on the screen and of the exported code does not change (since 4.5.0). The changes made in the editors
of [MapIcons](map-icons.md), [GangZones](../multiplayer/gangzones.md) and [TextDraws](../multiplayer/textdraws.md) are
steps of the project too: after the window closes, `Ctrl+Z` on the map undoes them (since 4.5.0). Each project keeps its last 200 steps. Undoing or redoing the same kind of step
again and again shows a single notice with the count (`Undone: Distribute 7x`), and its time starts again; any notice
repeated while it is on the screen does the same. In the window of the custom models
`Ctrl+Z` / `Ctrl+Y` undo the changes to the models (see
[The folders of the custom models](../getting-started.md#the-folders-of-the-custom-models)).

**Inside a tool:** while a tool that works on the 3D map is open, undo and redo act only on what was done since it was opened, with the buttons and
with the keys; when there is nothing left of it to undo, they stop there. With the tool closed, they act on the whole project again, starting with the
last thing done in the tool (since 4.7.0). It is so in [Build](build-and-auto-create.md#build-panel), the [object brush](build-and-auto-create.md#object-brush),
the texture brush, [Demolish](#demolish-many-map-buildings-at-once), the [control by AI](ai-control.md), the [tape measure](#tape-measure), [Areas](areas.md), [Find and replace](projects.md#find-and-replace), the
[reference images](map-and-camera.md#reference-images), the placing of races and entrances, the video paths of the [Photo and video](photo-and-video.md) window and, in Singleplayer, [Water](../singleplayer/water.md),
[Traffic](../singleplayer/traffic.md), [Radar and map](../singleplayer/radar-and-map.md), [Sky and weather](../singleplayer/sky-and-weather.md) and the population of the [game zones](../singleplayer/game-zones.md). In Build they also undo each corner,
point or brush stroke before the item is created.
