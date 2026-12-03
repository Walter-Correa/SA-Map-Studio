# Entrances and exits (doors)

[← Documentation Hub](../README.md)

- [Entrances and exits](#entrances-and-exits)
- [Advanced settings of a door](#advanced-settings-of-a-door)
- [Adjusting a marker on the map](#adjusting-a-marker-on-the-map)

---

## Entrances and exits

A door takes the player from the outside into an interior and back: an outside marker (yellow) and an inside marker
(blue) joined by the same name. The window lists the doors of the project on the left (name, outside X and Y → interior)
and shows the chosen one on the right.

**Path:** Top menu > Entrances\
**Path:** Left panel > Project > Entrances and exits\
**Modes:** `SP`\
**Since:** 4.0.0

| Option | What it does | Default |
|---|---|---|
| New entrance | Creates a door: the outside marker where the middle of the screen meets a surface (or 8 m ahead), with the arrow toward the camera; the inside one at the first interior of the game list | |
| Name (up to 8 letters or numbers) | The name that joins the two markers, in capitals (letters, numbers and `_`). A name already used by another door becomes the first free `ENT_..` | `ENT_01`, `ENT_02`... |
| Outside (yellow marker) > X / Y / Z / Angle | Where the outside marker is, and the way the player faces when he comes out through it (0 = north) | |
| Inside (blue marker) > X / Y / Z / Angle | The same for the inside marker | |
| Inside (blue marker) > Interior | The interior number of the inside side | The interior of the first place of the list |
| Adjust on the map | Closes the window and moves that marker with the gizmo (see [Adjusting a marker on the map](#adjusting-a-marker-on-the-map)) | |
| Use the camera | Puts that marker where the camera is looking (outside: on the surface in the middle of the screen, with the arrow toward the camera; inside: facing where the camera looks) | |
| Go there | Closes the window and takes the camera to that marker | |
| Copy from a game interior… | Takes the place and the interior number of an interior of the game for the inside marker (the angle stays) | |
| Advanced | Marker size, pedestrians, opening hours, flags and sky of the door (see [Advanced settings of a door](#advanced-settings-of-a-door)) | Closed |
| Delete entrance | Deletes the door and its two markers, after a confirmation | |

In **Left panel > Project**, the group **Entrances and exits** lists the doors (name and interior): a click takes the camera to
the door with the gizmo on its outside marker, and the trash button deletes it after a confirmation.

**Export:** two lines with the same name in the IPL of the mod (`enex` lines), one for each side. The point where the
player appears is 1.1 m in front of each marker, in the way its arrow points. No script is needed.

**Notes:**
- The arrow must point away from the door, never into the wall.
- If the interior already exists in the game, its original exit still leads to the original door: for a door of yours
  that works both ways, build the interior with objects in an area of its own.
- On the map, the inside marker shows the name with `EXT_` in the place of a leading `ENT_`. A click on a marker on the map
  starts adjusting it.
- The arrow of the entrances moves as in the game (see
  [Interface](../both-modes/interface.md#objects-that-move-as-in-the-game)).

## Advanced settings of a door

They already hold what the original game uses most. Only change them if you know what you want.

**Path:** Top menu > Entrances > Advanced\
**Modes:** `SP`\
**Since:** 4.0.0

| Option | What it does | Default |
|---|---|---|
| Marker size | The radius of the area, in meters, where the player triggers the door (0.5 at least) | 1.5 |
| Pedestrians | How many pedestrians the game tries to create when going through the door. The original game uses 0, 2, 4, 8 or 12 and may create fewer | 2 |
| Opens at | The game hour from which the door works | 0 |
| Closes at | The game hour until which the door works. From 0 to 24 it works all day | 24 |
| Outside flags | A number that turns door behaviors on and off, by adding values, for the outside side | 4 |
| Inside flags | The same for the inside side | 0 |
| Outside sky | A number the game uses for the place's ambience, for the outside side | 0 |
| Inside sky | The same for the inside side, as the interior doors of the game | 4 |

## Adjusting a marker on the map

While a marker is being adjusted, a bar at the top of the map shows **Adjusting `<name>`: outside** (or **inside**) and
the gizmo is on the marker. Clicks on the map do not select anything else meanwhile.

**Path:** Top menu > Entrances > Adjust on the map\
**Path:** Click a door marker\
**Modes:** `SP`\
**Since:** 4.0.0

| Option | What it does | Default |
|---|---|---|
| Move | Moves the marker (also `G` or `1`, or Move in the top bar) | The mode of the top bar |
| Rotate | Turns the marker, that is, its arrow (also `R` or `2`, or Rotate in the top bar) | |
| Done | Ends the adjustment (also `Esc`); when it started in the window, the window opens again | |

`L`, or the World / Object button of the top bar, changes the axes of the gizmo. Each move is saved when the drag ends.
