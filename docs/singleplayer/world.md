# World (spawn point, weather and time)

[← Documentation Hub](../README.md)

- [World](#world)
- [Sky and weather](sky-and-weather.md)
- [Radar and map](radar-and-map.md)
- [Spawn point](#spawn-point)

---

## World

World settings for the mod. Whatever is left off is not changed. The window has three tabs: **Start**, with these settings,
**Sky and weather**, with the colors of the game's day cycle (see [Sky and weather](sky-and-weather.md)), and **Radar and map**, with the
squares of the radar and of the map of the pause menu that the project changes (see [Radar and map](radar-and-map.md)).

**Path:** Top menu > World > Start\
**Modes:** `SP`\
**Since:** 4.0.0

| Option | What it does | Default |
|---|---|---|
| Player spawn point | X, Y, Z and Direction (°) of the spawn point, and its buttons (see [Spawn point](#spawn-point)). Without one, the player starts where the saved game was | No spawn point |
| Fix the weather | Keeps the weather of the next field all the time | Off |
| Weather (0 to 45) | The weather id, or its name in the list beside it; it can be changed only while Fix the weather is on | 10 |
| Fix the time | Keeps the clock at the time of the next field | Off |
| Time (HH:MM) | The time of day; it can be changed only while Fix the time is on. The hour and the minutes have arrows (minutes go 5 by 5), and the bar under them, from night to day, picks the time by dragging | 00:00 |

**Export:** a CLEO script in the `world` folder of the mod, which sets the weather and the time again every half second.
It needs CLEO in the game, and CLEO+ for the weather and the spawn point: both leave the game just before it is saved and come back right after,
so the [saved games](modloader-mod.md#saved-games) have none of them (since 4.7.0).

## Spawn point

The spawn point is an item like the others (select, move, turn, undo, delete): the player starts there, also when a
new game ends its intro, and after every death or arrest. It is shown on the map as a green ring with an X at its center, the word SPAWN and
a flat arrow on the ground, joined to the ring, for the way the player faces (0° = north). Focusing it (`F`, or a double click) takes the camera to its front, the
side its arrow points to. The ring is where the player's feet are: moved with the gizmo to within 0.3 m of a surface (up or
down), it sticks to it, like a weak magnet; moved further, it goes free.

**Path:** Top menu > World > Create the spawn point\
**Path:** Select the spawn point > Right panel\
**Modes:** `SP`\
**Since:** 4.0.0; 4.1.28 (also after the intro of a new game); 4.5.0 (made in front of the camera, on the ground)

In the **World** window:

| Option | What it does | Default |
|---|---|---|
| Create the spawn point | Creates it in front of the camera, on the ground where the camera looks (the middle of the screen; 8 m ahead when there is nothing there), facing where the camera looks, as a new entrance. On a wall it goes a step back, on the ground below. A project has one spawn point at most | |
| X / Y / Z / Direction (°) | The place and the way the player faces | On the ground where the camera looked |
| Adjust on the map | Closes the window, takes the camera to the front of the spawn point (the side its arrow points to) and selects it, with the gizmo | |
| Use the camera | Puts it on the ground where the camera looks, as Create the spawn point, facing where the camera looks | |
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
there when the intro is over, watched whole or skipped (once he has had the control, on foot and outside a cutscene, for 3
seconds), and the game's restart after a death or an arrest (hospital or
police) is the spawn point. The player is always put in the main world (interior 0) there. Each time, the camera is put right behind him, looking where
he looks.

**Notes:** in a new game the other cities are still closed and the police (4 stars) goes after a player outside Los Santos. With
a spawn point outside Los Santos, the mod opens all the cities in a new game, without stars (since 4.6.0), and they stay open in the games
saved from it, also without the mod; a saved game keeps its own progress. The radar icons of the mod are the [MapIcons](../both-modes/map-icons.md). Remove the spawn point to have the
player start again where the saved game was.
