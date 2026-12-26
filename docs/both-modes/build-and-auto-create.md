# Build and Auto Create

[← Documentation Hub](../README.md)

Tools that place many pieces at once. Both work in Multiplayer and Singleplayer.

- [Build panel](#build-panel)
- [Pieces along a path](#pieces-along-a-path)
- [Repeat selection](#repeat-selection)
- [Object brush](#object-brush)
- [Auto Create](#auto-create)

---

## Build panel

Pieces along a path clicked on the map, and copies of the selection in a pattern. The panel opens over the map with its
tabs; the result is shown as see-through blue ghosts while the values change.

**Path:** Top menu > Build\
**Modes:** `MP` `SP`\
**Since:** 4.4.0

- **Along a path**: a path clicked on the map (smooth curve, straight lines, through the roads or the sidewalks), the
  pieces end to end by the length of each piece or one every so many meters, turned with the path, tilted on slopes, on
  one or both sides, on the surface under the points, with an automatic edge-to-edge fit and points that can be dragged.
- **Copies of the selection**: as a line, a grid, a ring, straight stairs or a spiral, previewed as ghosts.

**Notes:**
- Each result is one group of the project (see [Groups](groups-and-prefabs.md#groups)) and one undo step.
- A repetition keeps its values and can be changed later, repeated as a whole or copied.
- At most 1500 pieces are made at a time; the panel says when the limit was reached.

### Lists of the project

Each tab of the panel starts with the list of what the project already has of its kind: paths, repetitions, [buildings](rooms.md) and
[terrains](terrain.md).

**Path:** Top menu > Build\
**Modes:** `MP` `SP`\
**Since:** 4.7.0

| Option | What it does |
|---|---|
| Name | Opens the item to be changed (a path: selects its pieces) |
| Show on the map | Takes the camera to it |
| Rename | Gives it another name. A name already used by another item of Build, or by another model, is refused |
| Delete | Takes it out of the project (`Ctrl+Z` brings it back) |

## Pieces along a path

Objects placed one after the other along points clicked on the map.

**Path:** Top menu > Build > Pieces along a path\
**Modes:** `MP` `SP`\
**Since:** 4.4.0

| Option | What it does | Default |
|---|---|---|
| Pieces (IDs, in sequence) | The models used, one after the other (separated by commas or spaces) | |
| From selection | Uses the models of the selected objects | |
| Spacing between pieces | End to end, by the size of each piece / One every so many meters | End to end, by the size of each piece |
| Every (m) | With *One every so many meters*: the distance between pieces (0.2 at least) | 5 |
| Gap (m) | With *End to end*: a space left between the pieces | 0 |
| Extra height (m) | Raises (or lowers) every piece | 0 |
| Extra turn (°) | Turns every piece around Z | 0 |
| To the side (m) | Moves the pieces to the side of the path | 0 |
| Follow the direction | Each piece turns with the path | On |
| Tilt on slopes | Each piece leans with the path when it goes up or down | Off |
| On both sides | With *To the side* not 0: puts the pieces on both sides of the path | Off |
| On the ground | Each piece sits on the surface under it (under a bridge, the street, not the bridge; over the sea, the water) | On |
| Automatic fit | Each point marked or dragged goes to the right distance for the pieces to end on it, edge to edge (straight lines and curves) | Off |
| Route | Smooth curve between the points / Straight lines between the points / Along the roads / Along the sidewalks | Smooth curve between the points |
| Mark points | Each click on the map marks a point (`Shift`: same height as the point before); drag a marked point to move it | |
| Undo point | Takes away the last point | |
| Clear | Takes away every point | |
| Create | Places the pieces as a group named *Path (N pieces)* and selects them | |

**Notes:**
- The line under the fields tells the points, the length of the path and the number of pieces.
- *Along the roads* and *Along the sidewalks* follow the paths of the game between each pair of points; where there is
  none, a straight line is used and a warning says so.
- The pieces, the spacing and *Automatic fit* are remembered.

## Repeat selection

Copies of the selected items (objects, and also vehicles, actors, pickups, checkpoints, 3D texts, MapIcons and the
spawn point, turned only around Z) in a pattern. Attached objects are left out.

**Path:** Top menu > Build > Repeat selection\
**Path:** Select a repetition > Right panel > Change repetition\
**Modes:** `MP` `SP`\
**Since:** 4.4.0

| Option | What it does | Default |
|---|---|---|
| Type | Line / Grid / Ring / Stairs / Spiral | Line |
| Amount (Line) | How many, the base included | 5 |
| Step X (m) / Step Y (m) / Step Z (m) (Line) | The distance from one copy to the next, on the world axes | The width of the base / 0 / 0 |
| Turn per copy (°) (Line) | Each copy turns a little more around Z | 0 |
| Columns / Rows / Floors (Grid) | The size of the grid, the base included | 3 / 3 / 1 |
| Step X (m) / Step Y (m) / Step Z (m) (Grid) | The distance between columns, rows and floors | The width, depth and height of the base |
| Amount (Ring) | How many, the base included | 8 |
| Radius (m) (Ring) | The radius of the ring | Twice the width of the base (3 at least) |
| Arc (°) (Ring) | How much of the circle is used (360: the whole circle) | 360 |
| Face the center (Ring) | Each copy turns to face the center; off, they all keep the turn of the base | On |
| Steps (Stairs) | How many, the base included | 10 |
| Rise per step (m) / Run per step (m) (Stairs) | How much each step goes up and forward | The height of the base (0.4 at most) / its depth (0.6 at most) |
| Direction (Stairs) | Toward the front of the piece (Y) / Toward the side of the piece (X) | Toward the front of the piece (Y) |
| Steps (Spiral) | How many, the base included | 16 |
| Radius (m) / Rise per step (m) / Turn per step (°) (Spiral) | The size of the spiral | The width of the base (1.5 at least) / 0.3 / 22.5 |
| Repeat the whole group | Only while changing a repetition: each copy takes the whole group (base and copies), which becomes the base of a new repetition | Off |
| Copy group | Only while changing a repetition: creates another group like this one, next to it, with the same repetition, to be changed separately | |
| Create / Apply | Makes the copies as a group named *Repetition: (type)*; while changing a repetition, Apply replaces its copies with the new ones | |

**Notes:**
- The center of the ring and of the spiral sits to the right of the base, at the radius. With the turning point on
  *A point picked on the map* (see [Turning point](editing.md#turning-point)), that point becomes the center.
- Selecting a repetition made here (all its pieces) with the panel open, or the **Change repetition** button of the
  right panel, brings its values back to be changed.
- The line under the fields tells the base and how many copies and new items will be made.

## Object brush

Paints trees, rocks, bushes and any other objects on the ground by dragging the mouse. The brush takes the objects from a mix,
each one with its proportion, and never puts one nearer to another than the distance chosen, also when it goes over the same
place again.

**Path:** Top menu > Brush\
**Modes:** `MP` `SP`\
**Since:** 4.6.0

| Option | What it does | Default |
|---|---|---|
| Paint / Delete | What dragging does. With **Paint**, the objects a click would paint are already on the map where the mouse is, with a faint color over them (since 4.8.0). With **Delete**, or with `Shift` held, the objects the brush would take there are in red (since 4.8.0) | Paint |
| What to erase | **Only what was painted with the brush**, whatever the mix is now, or **All the objects of the models of the mix**, also the ones placed by hand. Hidden, locked and attached items stay | Only what was painted |
| Erase everything that was painted | Takes away at once everything the brush painted in the project, with its count | |
| Mix | Mixes ready to use (pines, woods, palms, bushes and flowers, tall grass, desert, rocks, dry logs and branches) and the ones you saved. A click on an object of the catalog adds it to the mix; the number is its proportion (2 appears twice as much as 1) | Empty |
| Use the selection | Adds the models of the objects that were selected on the map when the brush was opened, or of the ones selected in the Project tab since then | |
| Save mix | Keeps the mix with a name, for every project | |
| Empty the mix | Takes all the objects out of the mix; what was painted stays on the map | |
| Brush radius (m) | Size of the circle (`Alt` + mouse wheel changes it too) | 10 |
| Distance between them (m) | The least distance between two objects | 6 |
| Random turn (± °) | 0: all of them face the same way | 180 |
| Random lean (up to °) | Leans each object a little | 0 |
| Random sink (up to m) | Buries each object a little | 0 |
| Only on slopes of up to (°) | Steeper ground is not painted | 45 |
| Follow the slope of the terrain | Good for rocks and grass; trees usually grow upright | Off |
| Only on the texture where the stroke starts | Start on the grass, and the street and the sidewalk are not painted | Off |

**Notes:**
- The click paints the very same objects of the preview, in the same places and with the same turn. After each stroke the brush draws other ones.
- `Shift` erases while it is held; `Esc` closes the brush. Each stroke is one step of undo, with up to 1000 objects.
- A stroke started on land does not paint the water, and the other way around.
- The line at the bottom counts the objects: `MP` how many are near that place, against how many the Streamer plugin shows a
  player at once (or the limit of the server, with `CreateObject`).

## Auto Create

Builds furnished interiors and houses (up to 10 floors), mazes and round or square maps in front of the camera, in the
direction it points, as one undo step. Then it selects what was made and takes the camera to its gizmo. The same seed
gives the same result.

**Path:** Top menu > Auto Create\
**Modes:** `MP` `SP`\
**Since:** 4.1.36

| Option | What it does | Default |
|---|---|---|
| What to create | Interior / Maze / Round map / Square map | Interior |
| Virtual world | The virtual world of every object made | -1 |
| Interior | The interior of every object made | -1 |
| Seed | The number the result comes from (1 to 999999999) | A random one |
| Another seed | Draws a new seed | |
| Create | Builds it and closes the window | |
| Create again | Undoes what was just created and creates another one, with another seed | |

**Interior** (more than one floor makes a house, with a flight of stairs on each floor):

| Option | What it does | Default |
|---|---|---|
| Floors | 1 to 10 | 1 |
| Floor N: rooms | One row per room: its kind (Living room, Bedroom, Kitchen, Office, Bathroom) and its size, the side of a square room (3 to 10 m); Add room / Remove room (1 to 10 rooms per floor) | Floor 1: Living room, Bedroom, Kitchen, Bathroom (3 m each) |
| With corridor | A corridor of 3.21 m separates the rooms of the floor and leads to all of them | On |
| Walls / Floor / Ceiling style | The style of each floor: Automatic (per room) or one of the 19 styles of the kit | Automatic (per room) |
| Visual pattern | Mixed / Same theme (walls, floor and ceiling) | Same theme (walls, floor and ceiling) |
| Furniture | None / Few / A lot | Few |
| With ceiling | Covers the rooms | On |
| Entrance door | A door to the outside | On |

**Maze**:

| Option | What it does | Default |
|---|---|---|
| Cells wide / Cells deep | 3 to 50 each; each cell is a 3.21 m square (the size of a wall) | 8 / 8 |
| Extra shortcuts (%) | Opens some more walls of the maze (0 to 100) | 10 |
| Wall height (layers) | 1 to 10 layers of 3.5 m | 1 |
| Walls | Style of the walls | Concrete |
| Floor | No floor, or a style | Shop tile |
| With ceiling | Covers the maze | Off |

**Round map** and **Square map**:

| Option | What it does | Default |
|---|---|---|
| Diameter (m) / Side (m) | 10 to 500 | 60 |
| Wall height (layers) | 1 to 10 | 2 |
| Walls / Floor | Styles of the wall and of the floor | Concrete / Shop tile |
| With floor | Covers the ground | On |
| With ceiling | Covers the map | Off |

**Notes:**
- Everything is made of SA-MP pieces (`SAMP.img` and `SAMP.ide` in the GTA folder); without them nothing is made and
  the window says so.
- The furniture stands against the walls with its front to the room, as in [Furnish](rooms.md#furnish).
- Nothing is cut without saying: when a value is over the limit, the window and a warning tell which limit was used.
- Auto Create no longer builds roads, stunt tubes and pipes (since 4.1.36): use the [Build panel](#build-panel).
