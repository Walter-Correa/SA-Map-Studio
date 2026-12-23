# Areas

[← Documentation Hub](../README.md)

An area is a zone of the map that does something when the player goes in, goes out, stays inside or presses a key
there: heal, give stars, show a message, teleport, open a gate and more. In Multiplayer the areas become the
`CreateDynamic*` areas of the Streamer plugin (or the editor's own checks, without the plugin); in Singleplayer they go
into the mod as a CLEO script. Multiplayer also has **World bounds**, the walls of `SetPlayerWorldBounds`. Singleplayer also
has **Game zones**, the zones the game reads from its own files ([Game zones](../singleplayer/game-zones.md)).
The **Sequences** tab chains steps into tutorials and simple missions ([Objective sequences](sequences.md)).

- [Creating areas](#creating-areas)
- [Editing an area](#editing-an-area)
- [Triggers and actions](#triggers-and-actions)
- [Templates](#templates)
- [Items shown only inside an area](#items-shown-only-inside-an-area)
- [World bounds](#world-bounds)
- [Game zones](#game-zones)
- [Export, mod and import](#export-mod-and-import)

---

## Creating areas

The bar at the top of the map draws the six shapes of the Streamer plugin. A circle and a rectangle have no height (from
the ground up to the sky); a cylinder, a sphere and a cuboid have one; a polygon can have one or not.

**Path:** Top menu > Areas\
**Modes:** `MP` `SP`\
**Since:** 4.7.0

| Option | What it does | Default |
|---|---|---|
| Circle, Cylinder, Sphere | Drag from the center outwards (a click makes one of 10 m) | |
| Rectangle, Cuboid | Drag from one corner to the other (a click makes one of 20 m) | |
| Polygon | Click each point in order; click the first point, double-click or press Enter to close it. Backspace takes away the last point and Esc cancels | |
| Enclose selection | An area around the selected items, with 1 m to spare | |
| Create | A rectangle on a GangZone (`MP`), a cylinder around the outside marker of an entrance or a polygon around the points of a race (15 m out) | |
| Template | The triggers the new areas get (see [Templates](#templates)) | None |
| Grid snap | The corners and the center go to the grid, with the step chosen in **Step (m)** | On |
| On the clicked surface | The area starts on the ground, roof or water where the drawing starts; off, it starts at **Level (Z)** | On |
| Done | Closes the bar | |

**Notes:**
- With an area selected, drag its white points on the map to change it. On a polygon, the point in the middle of each side
  adds a corner and a right-click on a corner takes it away (at least 3 stay).
- Areas are items like the others: they are in the [Map list](projects.md) with layers, hide and lock, they are copied,
  pasted, turned and undone, they go into the project [versions](projects.md) and into prefabs. The bar shows them
  brighter while it is open.

## Editing an area

**Path:** Select an area > Right panel\
**Modes:** `MP` `SP`\
**Since:** 4.7.0

| Option | What it does | Default |
|---|---|---|
| Shape | Changes the shape, keeping the place | |
| Radius (m), Width X (m), Length Y (m) | The size | |
| Base Z, Center Z, Height (m) | Where the area starts and how high it goes; a circle and a rectangle only use **Z (map only)** to be drawn on the map | |
| Limit the height | Polygon: with a height, or from the ground up to the sky | Off |
| Rotation (°) | Rectangle, cuboid and polygon, around the center | 0 |
| Priority (when two areas overlap, the higher one comes first) | The order the areas are checked in, in the game and in the mod | 0 |
| Appearance | The name and the color shown on the map | |
| Attached to an item | `MP` The area follows an object or a vehicle of the project (**Pick on the map**, then click it; **Detach** lets it go) | None |
| Multiplayer | `MP` The virtual worlds, interiors and players the area is for (lists of the `Ex` functions, empty = all), and **Applies to spectators** (`ToggleDynAreaSpectateMode`) | All, on |

## Triggers and actions

Each area has a list of triggers. A trigger says when it fires, what must be true and the actions it runs, one after
another.

**Path:** Select an area > Right panel > Triggers\
**Modes:** `MP` `SP`\
**Since:** 4.7.0

| Option | What it does | Default |
|---|---|---|
| When | **When entering**, **When leaving**, **When staying inside a while** (**Seconds inside**), **When pressing a key inside** (**Key**) or **While inside (repeats)** (**Every (seconds)**) | When entering |
| Only once | Fires the first time only | Off |
| Cooldown (s) | Time before the trigger fires again | 0 |
| On foot or in a vehicle | Only on foot, only in a vehicle, only the driver or only a passenger, vehicle models (empty = all) and a speed (**Above (km/h, 0 = any)**) | Any |
| From (hour), Until (hour) | Hours of the game the trigger works in | All day |
| Skins (empty = all) | The skins the trigger works for | All |
| New action | Adds an action at the end; each one has **Wait before (ms)** | |

The actions come from the same list as the Singleplayer actions of [pickups and checkpoints](pickups-and-checkpoints.md#actions-of-pickups-and-checkpoints),
with the ones each mode can do. The new ones:

| Action | What it does | Modes |
|---|---|---|
| Put the weapon away | The fists in the hand (the weapons stay) | `MP` `SP` |
| Invulnerable | Takes no damage, or takes damage again; **Undo when leaving the area** | `MP` `SP` |
| Push out of the area | Out of the area, on foot or with the vehicle | `MP` `SP` |
| Flip the vehicle upright | The vehicle back on its wheels | `MP` `SP` |
| Limit the vehicle speed | Top speed while inside (0 removes the limit) | `MP` `SP` |
| Play a game sound | A sound of the game by ID | `MP` `SP` |
| Play music or radio (link) | A stream from a link, near or everywhere; **Stop the music or radio** | `MP` |
| Open or close a gate | A gate of the project (`MP` also a moving object) | `MP` `SP` |
| Move object in stages | **Start or come back** (a **Once per call** movement goes to the other end), **Stop at the next stop**, **Go to the next stop** or **Go to the chosen stop** of an object that [moves in stages](moving-objects-and-gates.md#movement) | `MP` `SP` |
| Camera | A camera shot of the project or a fixed one; with **Undo when leaving the area** it lasts until the player leaves | `MP` `SP` |
| Car and pedestrian density | Fewer or more cars and pedestrians while inside | `SP` |
| Show or hide items | Objects, pickups and other items of the project | `MP` |
| Apply world bounds, Remove the world bounds | See [World bounds](#world-bounds) | `MP` |
| Change the wanted level | **Set this level**, **Add stars**, **Remove stars** or **No more than this level** | `MP` `SP` |

**Notes:**
- In the texts of the messages, `{area}` is the name of the area, `{speed}` the speed of the vehicle in km/h and
  `{player}` the name of the player (in Singleplayer, CJ).
- The actions that last (invulnerable, speed, density, camera, world bounds) are undone when the player leaves the area, with their
  **Undo when leaving the area** box (**Remove when leaving the area** in the world bounds) checked. The box is not in the actions of **When leaving**, which stay.
- In Singleplayer the mod checks no other area while the actions of a trigger wait. After that it looks first at the
  areas the player left, so their **When leaving** comes before the **When entering** of the area he went to.
- **Invulnerable**, **Push out of the area**, **Limit the vehicle speed** and **Car and pedestrian density** are only in
  areas; the other new actions also work in the pickups and checkpoints of Singleplayer.

## Templates

**Path:** Top menu > Areas > Template\
**Path:** Select an area > Right panel > Template\
**Modes:** `MP` `SP`\
**Since:** 4.7.0

| Template | What it does | Modes |
|---|---|---|
| Safe zone | No weapons in the hand, no damage, full health on entering | `MP` `SP` |
| No-go zone | Pushes the player out with a red message | `MP` `SP` |
| Healing zone | Heals 5 points each second | `MP` `SP` |
| Speed camera | The driver above 80 km/h sees the speed and gets a star | `MP` `SP` |
| Music zone | Plays a link while inside | `MP` |
| Neighborhood sign | Shows the name of the area on entering | `MP` `SP` |

Applying a template to an area replaces its triggers, after a confirmation.

## Items shown only inside an area

Objects, pickups, checkpoints, MapIcons, 3D texts and actors can be shown only to the players inside one or more
areas (the `areas` parameter of the Streamer plugin).

**Path:** Select an object > Right panel > Only shown inside\
**Modes:** `MP`\
**Since:** 4.7.0

**Notes:**
- It needs the Streamer plugin. Exported without it, the items show everywhere and the export says so.
- **Test on server** shows these items everywhere: the test does not limit them to the areas, and the *Show or hide
  items* action does nothing there.
- The right panel of the area shows how many items it hides, with **Select** to pick them.

## World bounds

The bounds keep the player inside a rectangle of the map (`SetPlayerWorldBounds`). They are drawn on the map as walls
up to the sky.

**Path:** Top menu > Areas > World bounds\
**Path:** Select world bounds > Right panel\
**Modes:** `MP`\
**Since:** 4.7.0

| Option | What it does | Default |
|---|---|---|
| Draw | Drag from one corner to the other (a click makes 400 x 400 m); with bounds selected, drag their corners and sides | |
| Minimum X, Maximum X, Minimum Y, Maximum Y | The rectangle | |
| Apply when the player spawns | The bounds are set at each spawn | Off |

**Notes:**
- An area applies bounds with the action **Apply world bounds** and takes them away with **Remove the world bounds**. A
  project can have several bounds, each with its name.
- Taking them away uses `ClearPlayerWorldBounds` on open.mp and the default of SA-MP (20000, -20000, 20000, -20000).
- The game does not use the bounds inside interiors. The panel and the [Map diagnosis](map-diagnosis.md) say so, and
  also when the spawn point is outside bounds applied at spawn.
- On the [test server](../multiplayer/test-server.md), `/limite <number>` applies bounds and `/limite` takes them away.

## Game zones

The second tab of the bar in Singleplayer shows the zones of the game itself on the map (the names of the places, the
effect, sound and light zones and the population of each zone) and edits them for the mod, without touching the game files.

**Path:** Top menu > Areas > Game zones\
**Modes:** `SP`\
**Since:** 4.7.0

See [Game zones](../singleplayer/game-zones.md). An area with the action **Car and pedestrian density** changes how many
cars and people the game keeps around only while the player is inside it, and the moving traffic of
[Traffic](../singleplayer/traffic.md) shows it.

## Export, mod and import

**Path:** Top menu > Export > Areas with the Streamer\
**Path:** Top menu > Export > Areas without the Streamer\
**Modes:** `MP`\
**Since:** 4.7.0

| Option | What it does | Default |
|---|---|---|
| Areas with the Streamer | `CreateDynamicCircle`, `CreateDynamicCylinder`, `CreateDynamicSphere`, `CreateDynamicRectangle`, `CreateDynamicCuboid` and `CreateDynamicPolygon` (the `Ex` ones for worlds, interiors and players), `AttachDynamicAreaTo*`, `OnPlayerEnterDynamicArea` and `OnPlayerLeaveDynamicArea` | Like the objects |
| Areas without the Streamer | The script checks the areas itself every half second, without a plugin | |

**Notes:**
- The code follows the export layout (filterscript, include or lines), and the include hooks the callbacks it uses.
- In Singleplayer the areas go into the [mod](../singleplayer/modloader-mod.md) as a CLEO script and into
  [Test in game](../singleplayer/test-in-game.md).
- Everything comes back: the JSON of the project, the versions, prefabs, copy and paste, and the [Pawn import](import.md),
  which reads the areas and bounds of the editor's code (with or without the Streamer) and the `CreateDynamic*` areas of
  other scripts.
- The [Map diagnosis](map-diagnosis.md) checks areas with a deleted target, teleports into a wall or under the ground,
  equal areas whose actions fight, bounds that leave out the spawn point and polygons whose sides cross.
