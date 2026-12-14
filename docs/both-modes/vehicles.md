# Vehicles, tuning and colors

[← Documentation Hub](../README.md)

- [Vehicles](#vehicles)
- [Tuning and paintjobs](#tuning-and-paintjobs)
- [Vehicle colors](#vehicle-colors)
- [Vehicle protection](#vehicle-protection)
- [Attached objects](#attached-objects)
- [Trains](#trains)

---

## Vehicles

Vehicles placed from the catalog, with tuning shown live in 3D and paintjobs previewed on the vehicle. The position,
the ID, the speed of the gizmo and the actions of the right panel work as for objects (see [Editing](editing.md)).

**Path:** Left panel > Objects > Vehicles\
**Path:** Select a vehicle > Right panel\
**Modes:** `MP` `SP`

| Option | What it does | Default |
|---|---|---|
| Delete vehicle | Deletes the vehicle | |
| Z angle | Angle of the vehicle (the section is **Angle and respawn** in `MP` and **Angle** in `SP`) | 0 |
| Respawn (s) | `MP` Respawn delay of the vehicle in seconds (minimum `-1`) | `-1` |
| Comment / Note (Pawn) | `MP` A comment written next to the vehicle in the Pawn code | Empty |
| Pawn code for this vehicle | `MP` The code of the vehicle with its paintjob, tuning and attached objects, with **Copy** | Closed |

**Export:** `MP` **`CreateVehicle`** (a respawn of 0 or less is written as `-1`). `SP` each parked vehicle is made by a script of
the mod when the player comes near (see
[The Modloader mod](../singleplayer/modloader-mod.md#what-goes-into-the-mod)).

**Notes:** the Pawn code of the right panel shows the same `CreateVehicle` line as the export.

## Tuning and paintjobs

**Compatible tuning and paintjobs**: strict filtering of tuning components, paintjobs (0 to 2) and colors following the
official SA-MP/open.mp rules (`IsModValidForVehicle`, `IsPaintjobValidForVehicle`, `IsVehicleValidForModding`,
`IsVehicleValidForColor`), showing only compatible parts in the right panel.

**Path:** Select a vehicle > Right panel > Tuning and Modifications\
**Path:** Select a vehicle > Right panel > Paintjob\
**Modes:** `MP` `SP`\
**Since:** 3.0.0 (the compatible filtering)

| Option | What it does | Default |
|---|---|---|
| Paintjob | None (-1), Paintjob 1 (0), Paintjob 2 (1) or Paintjob 3 (2), only the ones the vehicle accepts | None (-1) |
| Tuning and Modifications | One checkbox per component (`#id — name`), in groups: Spoiler, Hood, Roof, Sideskirt, Lamps, Nitro, Exhaust, Wheels, Stereo, Hydraulics, Front Bumper, Rear Bumper, Right Air Vent, Left Air Vent, Front Grill / Bullbar, Rear Grill / Bullbar; only the groups with parts for the vehicle are shown, and the label counts the active ones | None |

**Export:** `MP` `AddVehicleComponent` and `ChangeVehiclePaintjob` (the test server shows them too). `SP` tuned vehicles
use a CLEO script in the game.

**Notes:** a model that does not accept paintjobs or tuning says so instead of the list. When the ID of the vehicle is
changed to one where a paintjob or a part does not fit, it is kept and comes back in an ID where it fits.

## Vehicle colors

Two color IDs for the vehicle, typed or picked in a palette with the vehicle color IDs, including, in Multiplayer, the
SA-MP ones from ID 128.

**Path:** Select a vehicle > Right panel > Vehicle colors (0 to 255)\
**Modes:** `MP` `SP`

| Option | What it does | Default |
|---|---|---|
| Color 1 | First color ID; `-1` is a random color | `-1` |
| Color 2 | Second color ID; `-1` is a random color | `-1` |
| Square of a color | Opens the color palette: color ID field, **Random (-1)**, **Filter by ID**, the colors of the mode and the last ones used | |

**Notes:** Multiplayer has all 256 color IDs (0 to 255); in Singleplayer (**Vehicle colors (0 to 126)**) the field and the
palette only have the 127 colors of the original game. A model that does not accept color changes says so instead of the fields.

## Vehicle protection

Indestructible, doors only for the player, and unique vehicles that stay where the player leaves them and come back at
their place after a time when destroyed.

**Path:** Select a vehicle > Right panel > Vehicle protection\
**Modes:** `SP`

| Option | What it does | Default |
|---|---|---|
| Indestructible (no damage to engine, body or tires) | The vehicle takes no damage | Off |
| Only the player uses the vehicle (NPCs cannot get in) | Doors only for the player | Off |
| Comes back at its place after being destroyed (seconds) | Time for a destroyed vehicle to come back at its place (1 to 3600) | 30 |

**Notes:** these options use CLEO in the game (see [The Modloader mod](../singleplayer/modloader-mod.md#scripts)).

## Attached objects

Objects attached to a project vehicle are listed in the vehicle's right panel and exported next to the vehicle, up to
**25** per vehicle (**20** in Singleplayer).

**Path:** Select a vehicle > Right panel > Attached Objects\
**Modes:** `MP` `SP`\
**Since:** 4.5.0 (in Singleplayer)

| Option | What it does | Default |
|---|---|---|
| Name of an attached object | Selects the object to move its offset | |
| Select and edit offset | Same as clicking the name | |
| Detach from the vehicle | Takes the object off the vehicle | |
| Attach an existing object | Lists the project objects not attached to this vehicle (and with no object attached to them), to attach one | |

**Notes:** deleting the vehicle deletes its attached objects too, in the same undo step; `Ctrl+Z` brings them all back
(since 4.5.0).

**Export:** `MP` `AttachObjectToVehicle` (or `AttachDynamicObjectToVehicle` with the streamer). `SP` the vehicle's script
makes the objects on it and makes them again with the vehicle. See [Moving and attached objects](moving-objects-and-gates.md#attach).

## Trains

The trains (537 Freight, 538 Brown Streak and the 449 Tram) sit on the game's rails: while placing or moving one, it
snaps to the rail (up to 25 m away) and faces along it, the way nearest to the turn it had (turn it 180° to send it the
other way). The tram only snaps to the San Fierro tram tracks. The carriages the game adds behind the engine are shown
as see-through previews while the engine is on a rail, and follow it while it is moved.

**Path:** Left panel > Objects > Vehicles\
**Modes:** `MP` `SP`\
**Since:** 4.5.0

| Train | Carriages added by the game |
|---|---|
| 537 Freight | 3 × 569 Freight Flat |
| 538 Brown Streak | 3 × 570 Streak Carriage |
| 449 Tram | None |

The carriages (569, 570 and 590) are not in the catalog and are left out of pasted and imported maps: the game only
makes them behind their train.

**Keys:** hold **Alt** while placing or moving to leave the rail and place the train freely.

**Where the game puts a train:** the game takes the rail of the rail point nearest to the train (any of the four
rails, the tram's too) and puts the train on that rail, where it stands if it is less than 3 m from it, or else on
that point. Then it runs the way the points of that rail are numbered, or the other way.

- `MP` the server cannot choose the rail: the snap puts the train on the rail and at the place the game will take, so
  next to two rails it only goes on the other one near its points. The SA-MP and open.mp client chooses the way the
  train runs by its angle alone (over 180: the way the points are numbered), whatever the rail; the export writes the
  angle that makes it face the way it faces in the editor, plus or minus 360 when needed (for example `450.0` for a
  train turned to 90°). The same rail and way apply when the train is streamed in for a player, and `SetVehiclePos`
  only moves it along its own rail.
- `SP` the train stays on the rail it was placed on: when the game would take another rail, the CLEO script creates
  it on a point of its own rail and moves it along that rail to its place.

**Export:** `MP` **`AddStaticVehicleEx`** for the engine, the function that creates the train with its carriages
(`CreateVehicle` does not create trains). `SP` a CLEO script creates the train on its rail, going the way the engine
faces.

**Notes:** the rails are read from `data/Paths/tracks*.dat` of the game folder; without it, trains are placed like any
vehicle. A race cannot give a train to its racers.

