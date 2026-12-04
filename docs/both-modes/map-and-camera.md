# Map, camera and view

[← Documentation Hub](../README.md)

The 3D map of San Andreas, moving around it and what the editor shows. Everything here works the same in Multiplayer and
Singleplayer.

- [The map](#the-map)
- [Free camera](#free-camera)
- [Area sign](#area-sign)
- [Go to (teleport)](#go-to-teleport)
- [View menu](#view-menu)
- [Click coordinates](#click-coordinates)

---

## The map

The whole of San Andreas with streaming and LOD, water, interiors and the SA-MP objects (`SAMP.img`), loaded in the
background (Web Workers) and prioritizing what is in front of the camera. The editor reads the files straight from the
GTA folder, without changing anything in the game.

**Modes:** `MP` `SP`

**Notes:** the SA-MP objects come from `SAMP.img`; in Singleplayer they are available when SA-MP is installed in the game
folder, and the mod brings their files (see [Import](import.md)).

## Free camera

Editor-style free camera.

**Modes:** `MP` `SP`

| Control | What it does |
|---|---|
| Right button + drag | Look around |
| `W` `A` `S` `D` or the arrow keys | Move |
| `E` or `Space` / `Q` or `C` | Go up / down |
| `Shift` / `Alt` (held) | 4 times faster / 4 times slower |
| Middle button + drag | Slide |
| Mouse wheel | Forward and back |
| Mouse wheel with the right button held | Camera speed (2 to 800) |
| `F` or double click | Focus on the selection |

**Notes:** the camera speed is also in the [View menu](#view-menu). All the keys are in [Shortcuts](../shortcuts.md).

## Area sign

The green sign at the top of the map shows the name of the area where the camera is (`Interiors` while
[Show only interiors](#view-menu) is on) and the camera position.

**Modes:** `MP` `SP`

| Action | What it does |
|---|---|
| Click | Opens [Go to](#go-to-teleport) with the coordinate field ready to type (`Ctrl+G`) |
| Right click | Copies the camera position (`x, y, z`, 4 decimals) |

## Go to (teleport)

Places and interiors with search, or any coordinate. A typed coordinate is marked on the map by an orange marker for
15 seconds.

**Path:** Top menu > Go to\
**Shortcut:** `Ctrl+G`\
**Modes:** `MP` `SP`\
**Since:** 2.0.0

| Option | What it does | Default |
|---|---|---|
| World places | 62 places of the map, in the groups All, Los Santos, San Fierro, Las Venturas and Counties and Countryside | ✓ |
| Interiors | 129 interiors of the game, in 18 groups (Missions and Specials, Burglary Houses, Houses and Safehouses, Ammu-Nations and more); choosing one also turns on [Show only interiors](#view-menu) | |
| Search place or interior | Filters the list of the open tab by name, area or group (as the list shows them or in Portuguese) or by interior number | |
| Teleport to a coordinate | `x, y, z`, `x y z` or a line such as `SetPlayerPos(playerid, x, y, z);`, then `Go` (or `Enter`); without `z` the camera lands on the ground of the point | The last coordinate typed |
| Stay a little behind, looking at the point | The camera stops 14 m behind the point and 7 m above it, looking at it; off, it stands on the point at eye height | On |

**Notes:**
- The tab that was open and the last coordinate are remembered.
- A text that also has the interior, such as `SetPlayerInterior(playerid, 3);`, turns [Show only interiors](#view-menu) on
  (or off for interior 0).

## View menu

What the editor shows and how the camera moves. The choices are remembered.

**Path:** Top menu > View\
**Modes:** `MP` `SP`

| Option | What it does | Default |
|---|---|---|
| View distance | How far the map is drawn (150 to 2500 m); it sets how far the LODs reach | 500 m |
| Camera speed | Speed of the free camera (2 to 300) | 25 |
| Weather (0 to 45) | Weather shown in the editor | 10 |
| Time (HH:MM) | Time of day shown in the editor (also the time of the lights of the models) | 10:00 |
| Show LOD in the distance | Draws the LOD models far away | On |
| Show water | Draws the water | On |
| Show ground vegetation | `SP` Draws the grass, bushes and rocks the game places on the ground (see [Ground vegetation](../singleplayer/ground-vegetation.md)) | Off |
| Show only interiors | Hides the outside world | Off |
| Show selection box | A box around the selection | Off |
| Move the gizmo toward the camera | The gizmo slides over the object toward the camera and gets smaller as the camera comes near | On |
| Show a crosshair in the middle of the screen | A discreet crosshair showing where the camera looks | Off |
| Mark the clicked point | A red circle marks the point of the world that was clicked | On |
| Show the names of the particles | The name of each particle emitter under its box | On |
| Show the animations of the objects | Windmills, turning signs, waterfalls, blinking lights and the rest the game animates | On |
| Show the links of the attached objects | With the item selected and the camera near, a line joins an attached object to the vehicle or object it is fixed to | On |
| When removing an object, remove its LOD too | Removes the LOD together with a map building | On |
| Collapse side menus when moving the camera | The side menus collapse while the camera moves and come back when it stops | Off |
| Arrange the top bar | Shows, hides and reorders the tools of the top bar (see [Interface](interface.md#top-bar)) | |

**Notes:** the animations, particles and lights are described in
[Interface](interface.md#objects-that-move-as-in-the-game).

## Click coordinates

The bar at the top of the right panel shows the point of the map hit by the last click (X, Y and Z, with 4 decimals),
with a button to copy it and another to take the camera there.

**Path:** Right panel > Click coordinates\
**Modes:** `MP` `SP`\
**Since:** 2.5.0

| Option | What it does | Default |
|---|---|---|
| Copy click coordinates | Copies the coordinates as `x, y, z` | |
| Click to copy | A click on the numbers also copies them | |
| Teleport camera to this coordinate | Takes the camera there: 10 m south of the point and 6 m above it, looking at it | |
