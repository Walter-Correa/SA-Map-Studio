# World (spawn point, weather and time)

[← Documentation Hub](../README.md)

- [World](#world)
- [Spawn point](#spawn-point)

---

## World

World settings for the mod. Whatever is left off is not changed.

**Path:** Top menu > World\
**Modes:** `SP`\
**Since:** 4.0.0

| Option | What it does | Default |
|---|---|---|
| Player spawn point | X, Y, Z and Direction (°) of the spawn point, and its buttons (see [Spawn point](#spawn-point)). Without one, the player starts where the saved game was | No spawn point |
| Fix the weather | Keeps the weather of the next field all the time | Off |
| Weather (0 to 45) | The weather id; it can be changed only while Fix the weather is on | 10 |
| Fix the time | Keeps the clock at the time of the next field | Off |
| Time (HH:MM) | The time of day; it can be changed only while Fix the time is on | 00:00 |

**Export:** a CLEO script in the `world` folder of the mod, which sets the weather and the time again every half second.
It needs CLEO in the game (see [Scripts](modloader-mod.md#scripts)).

## Spawn point

The spawn point is an item like the others (select, move, turn, undo, delete): the player starts there, also when a
new game ends its intro, and after every death or arrest. It is shown on the map as a green ring with the word SPAWN and an
arrow for the way the player faces (0° = north).

**Path:** Top menu > World > Create the spawn point\
**Path:** Select the spawn point > Right panel\
**Modes:** `SP`\
**Since:** 4.0.0; 4.1.28 (also after the intro of a new game)

In the **World** window:

| Option | What it does | Default |
|---|---|---|
| Create the spawn point | Creates it where the camera is, facing where the camera looks. A project has one spawn point at most | |
| X / Y / Z / Direction (°) | The place and the way the player faces | Where the camera was |
| Adjust on the map | Closes the window, takes the camera behind the spawn point and selects it, with the gizmo | |
| Use the camera | Puts it where the camera is, facing where the camera looks | |
| Remove | Removes the spawn point | |

In the **right panel**, when it is selected:

| Option | What it does | Default |
|---|---|---|
| Delete the spawn point | Deletes it (it can be undone) | |
| Position | X, Y and Z | |
| Direction > Z angle | The way the player faces | |

The panel also has the common Move or rotate several items and Speed sections of the selected items (see
[Move and rotate (gizmo)](../both-modes/editing.md#move-and-rotate-gizmo)).

**Export:** the same `world` script of the mod: any saved game that is loaded starts there, a new game takes the player
there the first time he gets the control after the intro, and the game's restart after a death or an arrest (hospital or
police) is the spawn point. The player is always put in the main world (interior 0) there.

**Notes:** the radar icons of the mod are the [MapIcons](../both-modes/map-icons.md). Remove the spawn point to have the
player start again where the saved game was.
