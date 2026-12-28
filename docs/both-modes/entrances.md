# Entrances and exits (doors)

[← Documentation Hub](../README.md)

- [Entrances and exits](#entrances-and-exits)
- [Multiplayer settings of a door](#multiplayer-settings-of-a-door)
- [Advanced settings of a door](#advanced-settings-of-a-door)
- [Editing a marker on the map](#editing-a-marker-on-the-map)

---

## Entrances and exits

A door takes the player from the outside into an interior and back: an outside marker (yellow) and an inside marker
(blue) joined by the same name. The window lists the doors of the project on the left (name, outside X and Y → interior)
and shows the chosen one on the right.

**Path:** Top menu > Entrances\
**Path:** Left panel > Project > Entrances and exits\
**Path:** Top menu > Go to > Interiors > Create an entrance to this interior\
**Modes:** `MP` `SP`\
**Since:** 4.0.0 (`SP`), 4.5.0 (`MP`)

A door to an interior of the game can also start from **Go to > Interiors**: the button **Create an entrance to this
interior** of the interior (see [Map and camera](map-and-camera.md#interior-buttons)).

| Option | What it does | Default |
|---|---|---|
| New entrance | Creates a door with the side where the camera is. Outside an interior: the outside marker where the middle of the screen meets a surface (or 8 m ahead), with the arrow toward the camera, and the inside side is to be set. Inside an interior: the inside marker at the point where the game puts the player coming into that interior (the one **Go to** went to, or the nearest interior of the game; on its floor, facing the way the game turns the player), and the outside side is to be set. The window closes and the new marker is selected with the gizmo and the bar of a new door (see [Editing a marker on the map](#editing-a-marker-on-the-map)); outside, the camera goes to its front. The door is in the project at once (one step of **Undo**) | |
| Name (up to 8 letters or numbers) | The name that joins the two markers, in capitals (letters, numbers and `_`). A name already used by another door becomes the first free `ENT_..` | `ENT_01`, `ENT_02`... |
| Outside (yellow marker) > X / Y / Z / Angle | Where the outside marker is, and the way the player faces when he comes out through it (0 = north) | |
| Inside (blue marker) > X / Y / Z / Angle | The same for the inside marker | |
| Inside (blue marker) > Interior | The interior number of the inside side (`MP` 0 to 255, `SP` 1 to 255). **Use the camera** and **Click on the map** inside an interior of the game set it to that interior | The interior where the inside side was made, or 1 |
| To be set | A side without a place yet shows a red line under its title (**To be set: use the camera or click on the map.**). Its fields, **Adjust on the map** and **Go there** are off; **Use the camera**, **Click on the map** and, for the inside, **Copy from a game interior…** set it. While a side is to be set, a red line at the top of the window says that the door is left out of the export and of the test server, the list of the window shows that side in red, and the **Diagnosis** warns about it | |
| Adjust on the map | Closes the window, takes the camera to the front of that marker and selects it with the gizmo (see [Editing a marker on the map](#editing-a-marker-on-the-map)). Off while the marker is to be set. For the inside marker the camera stands lower and nearer (see **Go there**) | |
| Use the camera | Puts that marker where the camera is looking, in the place of the one it had or where the side was to be set (outside: on the surface in the middle of the screen, with the arrow toward the camera; inside: facing where the camera looks). One step of **Undo** | |
| Click on the map | Closes the window; the next click on the map puts that marker there, in the place of the one it had, with the arrow toward the camera (outside) or facing away from it (inside), and selects it with the gizmo and the bar of a new door. One step of **Undo**. `Esc` or **Cancel** gives up and opens the window again | |
| Go there | Closes the window and takes the camera to the front of that marker (the side its arrow points to, so never behind the wall). For the inside marker, in an interior, the camera stands lower and nearer (3 m in front, a little above the eyes of the player) and comes nearer still when a wall, the ceiling or furniture stands in the way, also once the interior finishes loading (unless the camera was moved meanwhile). Off while the marker is to be set | |
| Copy from a game interior… | Puts the inside marker on the game's own exit marker of that interior (where the game shows its yellow marker, on the floor), facing the way the game makes the player face coming in, and takes its interior number. An interior without an exit marker in the game uses the point where the player appears coming in, on its floor. One step of **Undo** | |
| Multiplayer | `MP` Marker, worlds, on foot only, dark screen and 3D text of the door (see [Multiplayer settings of a door](#multiplayer-settings-of-a-door)) | |
| Advanced | `SP` Marker size, pedestrians, opening hours, flags and sky of the door (see [Advanced settings of a door](#advanced-settings-of-a-door)) | Closed |
| Delete entrance | Deletes the door and its two markers, after a confirmation | |

In **Left panel > Project**, the group **Entrances and exits** lists the doors (name and interior): a click takes the camera to
the front of the door with the gizmo on its outside marker (or on its inside marker, seen from nearer, when the outside is to be
set), and the trash button deletes it after a confirmation.

**Export:** `SP` two lines with the same name in the IPL of the mod (`enex` lines), one for each side. The point where the
player appears is 1.1 m in front of each marker, in the way its arrow points. No script is needed. `MP` the player arrives in
front of the other side's marker, in the way its arrow points, out of the reach of that marker: 2 m with a pickup (the game
gives a pickup up to about 1.3 m from it), the **Checkpoint size** + 0.6 m with a checkpoint (1.6 m with size 1.0); a driver
5 m with a pickup (out of the drivers' area) and the size + 1.5 m with a checkpoint. So nothing takes the player back by itself, and stepping
on the marker again takes the player through at once: nothing waits. `MP` the doors go into
the Pawn of the map export (module, filterscript, include and lines) with their own code (its names start with `Door_` and
the map's name): the module creates them in `Map_..._Load` and takes them away in `Map_..._Unload`, the filterscript in
`OnFilterScriptInit` and `OnFilterScriptExit`, the include by itself. The markers use the standard callbacks: with
`CreateDynamicObject` (the Streamer) `OnPlayerPickUpDynamicPickup` and `OnPlayerEnterDynamicCP`; with `CreateObject`,
`OnPlayerPickUpPickup` and `OnPlayerEnterCheckpoint`. Only two cases go another way: the game never gives a pickup to
whoever is in a vehicle, so at a door with a pickup that lets vehicles through the drivers go by a sphere at the marker's
point, 3.5 m around it, so a vehicle that drives over it goes through (`OnPlayerEnterDynamicArea`, with the Streamer) or by a timer (without it); and without the Streamer SA-MP shows one
checkpoint per player, so a timer shows each player the checkpoint of the nearest door. The point of each checkpoint goes
1 m above the door's point, the height of the player's center: the game draws the red cylinder on the ground anyway, and
sets it off when the player's center comes within its size of that point, so the size is how far it reaches across. For a door that vehicles use,
**Checkpoint** is the marker that works the standard way on foot and in a vehicle. The dark screen also goes by a timer.
The pickup stands at the door's point + 0.5 m + **Pickup height**, the 3D texts at the point + 1.3 m + **3D text
height**, and the import brings both heights back. A door with a side still to be set stays in the project but is left
out of the export (`MP` and `SP`) and of the test server. The "How to use" note of the
[export](../multiplayer/export.md#the-exported-code) lists the callback of each line. The
[test server](../multiplayer/test-server.md) runs the same code. It compiles without warnings with `<open.mp>` and with
`<a_samp>`, and the import reads the doors back.

**Several entrances, one room:** many shops may lead to the same place of the same interior (in the Multiplayer, also the same
world). Each player leaves by the entrance they came in by, in both modes and in the test in the editor. In the Singleplayer
these entrances go into the mod as the shops of the game do, with one name and one marker inside: the size, the flags and the
sky of the inside are the ones of the first of them.

**Notes:**
- The arrow must point away from the door, never into the wall.
- `SP` If the interior already exists in the game, its original exit still leads to the original door: for a door of yours
  that works both ways, build the interior with objects in an area of its own.
- On the map, the inside marker shows the name with `EXT_` in the place of a leading `ENT_`. A click on a marker on the map
  selects it.
- On the map the markers have the size of the spawn point of `SP`, with an X at the center of the base and a flat arrow on the
  ground joined to the ring. The marker size of **Advanced** is the area in the game, not the size of the marker on the map.
  The markers are drawn over the see-through walls and floors of the interiors, so a wall or a floor behind a marker no longer
  hides part of it; a wall in front of it still does.
- `MP` Each marker also shows what marks the door in the game, where the game shows it: the pickup (its model, 0.5 m +
  **Pickup height** above the marker, turning like the pickups of the game) or, with **Checkpoint**, the red cylinder with
  the radius of **Checkpoint size** (how far it reaches; in the game the cylinder does not grow in step with the size), and
  the 3D text of that side (1.3 m + **3D text height** above the marker). They change at once when a field changes.
- `MP` In front of each marker a small circle on the ground, joined to the arrow by a dashed line, shows where the player
  arrives coming through the other side, out of the reach of the marker; at a door that lets vehicles through, the dashed
  outline of a car shows where the driver arrives. Keep them clear of walls.
- The ring and the X at the base of a marker are where the player's feet are, right on the surface (the Pawn puts the player
  1 m above them with `SetPlayerPos`, the height of the player's center; `SP` the `enex` lines use the same point).
- The points of **Go to > Interiors** come from the `enex` lines of the game's `.ipl` files: the point and the angle where the
  game puts the player coming into each interior (where the game has one). The inside marker of a door made from an interior
  goes on the exit marker of that same line, where the game's yellow marker is, and the player still lands facing the game's
  angle. The Shamal keeps the point where the player appears, because a door's marker could not be reached there (the
  game's is behind the seats). In Fanny Batter's the game's marker is behind a door, out of the rooms, and the counter is
  right in front of where the player appears: the inside marker goes 1 m to the side of that point, where the player lands
  clear of the counter. In the Abandoned AC Tower the game's two lines are crossed; the door uses the room under the
  building outside (interior 10) and the marker by its door inside. The interiors with no line of the game (the stadiums,
  Liberty City...) face the longest clear way from their point.
- In or under a building of the map, as the Abandoned AC Tower, only the room of the interior counts as inside: there
  **New entrance** gives the inside side; just outside it gives the outside side, as anywhere else on the map.
- Deleting a door in any way (the window, the left panel, `Delete`) also lets its marker go, with its gizmo.
- The arrow of the entrances moves as in the game (see
  [Interface](interface.md#objects-that-move-as-in-the-game)).

## Multiplayer settings of a door

The player who reaches a marker goes to the other side with its interior, virtual world and angle, a little in front of
the marker, facing the way its arrow points.

**Path:** Top menu > Entrances > Multiplayer\
**Modes:** `MP`\
**Since:** 4.5.0

| Option | What it does | Default |
|---|---|---|
| Marker | **Pickup** (a model that the player walks into) or **Checkpoint** (the red cylinder: SA-MP shows one at a time, so without the Streamer each player sees the nearest door within 30 m) | Pickup |
| Pickup model | The model of the two pickups | 19902 (the animated yellow marker of the game's entrances) |
| Outside interior | The interior of the outside side | 0 |
| Outside world | The virtual world of the outside side | 0 |
| Inside world | The virtual world of the inside side | 0 |
| On foot only | Only a player on foot goes through. Off, whoever drives goes through with the vehicle and whoever is in it | On |
| Dark screen when changing | The screen fades out, the player changes place, and it fades in | On |
| Pickup height | `Pickup` Added to the height of the two pickups (0.5 m above the marker), in steps of 0.1 m with the arrows of the field (or typed); it may be negative (-10 to 10) | 0.0 |
| Checkpoint size | `Checkpoint` The size of the two checkpoints in the game: how far from the door's point it takes the player, in steps of 0.5 with the arrows of the field (or typed), 1.0 at least (up to 20). The map shows the checkpoint with this radius | 1.0 |
| 3D text at the door | A 3D text over each marker, with **Outside text** and **Inside text** (up to 64 letters) | Off |
| 3D text height | With **3D text at the door**: added to the height of the two 3D texts (1.3 m above the marker), in steps of 0.1 m with the arrows of the field (or typed); it may be negative (-10 to 10) | 0.0 |

**Notes:**
- Going in and out is free: no waiting and no condition. The player arrives out of the reach of the other side's marker (see
  the export above), so nothing takes the player back by itself, and stepping on a marker again takes the player through at
  once, on foot or driving. Only the dark screen, while it runs (less than a second), holds the doors for that player.
- The pickup and the 3D text of each side are in the virtual world of that side, and a side only works for a player in
  its interior and world.

## Advanced settings of a door

They already hold what the original game uses most. Only change them if you know what you want.

**Path:** Top menu > Entrances > Advanced\
**Modes:** `SP`\
**Since:** 4.0.0

| Option | What it does | Default |
|---|---|---|
| Marker size | The radius of the area, in meters, where the player triggers the door (0.5 at least) | 1.5 |
| Pedestrians | How many pedestrians the game tries to create when going through the door. The original game uses 0, 2, 4, 8 or 12 and may create fewer | 2 |
| Opens at | The game hour from which the door lets the player in. Who is inside can always leave | 0 |
| Closes at | The game hour until which the door lets the player in. From 0 to 24 it works all day | 24 |
| Outside flags | A number that turns door behaviors on and off, by adding values, for the outside side | 4 |
| Inside flags | The same for the inside side | 0 |
| Outside sky | A number the game uses for the place's ambience, for the outside side | 0 |
| Inside sky | The same for the inside side, as the interior doors of the game | 4 |

## Editing a marker on the map

A door marker is edited like the other items of the map: a click selects it and shows the gizmo, dragging it with the mouse
(in Move mode) moves it on the ground at its own height, and a click on anything else lets it go and selects what was
clicked. The ring of the marker sticks to a surface it touches, like a weak magnet: moved up or down (or dragged) to within
0.3 m of a floor or the ground, it lands right on it; moved further, it goes free. A solid surface in reach wins over a
see-through one, such as the shadows and dirt drawn a little over the ground, which the player does not stand on. Only a door just created with **New entrance** shows a bar at the top of the map, **Adjusting `<name>`:
outside**, with Move, Rotate and Done; Done goes back to the window. A marker put with **Click on the map** shows the same bar. Every move, turn or drag of a marker is one step
of **Undo** (Ctrl+Z) and **Redo** (Ctrl+Y), like the other items.

**Path:** Top menu > Entrances > Adjust on the map\
**Path:** Click a door marker\
**Modes:** `MP` `SP`\
**Since:** 4.0.0

| Option | What it does | Default |
|---|---|---|
| Move | Moves the marker (also the Move shortcut, `G` or `1`, or Move in the top bar) | The mode of the top bar |
| Rotate | Turns the marker, that is, its arrow (also the Rotate shortcut, `R` or `2`, or Rotate in the top bar) | |
| Done | Only for a door just created: ends the editing and opens the window again (also `Esc`) | |

`L`, or the Axis button of the top bar, changes the axes of the gizmo. `F` takes the camera to the front of the
selected marker, `Esc` lets it go and `Delete` deletes its door after a confirmation. Each move is saved when the drag ends.
