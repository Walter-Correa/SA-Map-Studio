# Moving objects, attached objects and gates

[← Documentation Hub](../README.md)

- [Movement](#movement)
- [Attach](#attach)
- [Gates and doors](#gates-and-doors)

---

## Movement

An object moves smoothly to another coordinate. Test the movement in the world (one cycle) and save its parameters.

**Path:** Select an object > Right panel > Movement (MoveObject) > Enable movement\
**Modes:** `MP` `SP`\
**Since:** 4.0.0 (in Singleplayer)

| Option | What it does | Default |
|---|---|---|
| Enable movement | Gives the object a movement (it takes away the gate of the object) | Off |
| Use current position as target | Copies the current coordinates of the object to the target | |
| Target X / Target Y / Target Z | Where the object goes | 5 m from the object on X |
| Speed | Speed of the movement (minimum 0.1) | 3 |
| Rotate during the movement | `MP` The object also turns to a target rotation | Off |
| Target RX / Target RY / Target RZ | `MP` The target rotation | |
| Test | Plays the movement in real time on the map | |
| Stop | Stops the test | |
| Reset | Puts the object back at its position | |

**Export:** `MP` `MoveObject` / `MoveDynamicObject`. `SP` moving objects go back and forth between two points at a chosen
speed; they are taken away just before the game saves, so a save has nothing of the mod (CLEO and the CLEO+ plugin are
needed, see [The Modloader mod](../singleplayer/modloader-mod.md#scripts)).

**Notes:** in Singleplayer the section is called **Movement**. An attached object cannot move on its own: only its
parent object or vehicle can have a movement.

## Attach

Attach objects with direct editing of the child object's position and rotation in the world; objects attached to project
vehicles are exported next to the vehicle.

**Path:** Select an object > Right panel > Attach (AttachObject) > Enable attachment\
**Modes:** `MP` `SP`\
**Since:** 4.5.0 (in Singleplayer)

| Option | What it does | Default |
|---|---|---|
| Enable attachment | Attaches the object to the nearest project object or vehicle (it takes away the movement and the gate of the object) | Off |
| Attach to | Vehicle (AttachObjectToVehicle - max. 25) or Object (AttachObjectToObject); `SP` Vehicle (max. 20) or Object (max. 20) | The nearest |
| Target Vehicle / Parent Object | The parent; a vehicle with 25 attached objects (`SP` a vehicle or object with 20) cannot be chosen | The nearest |
| Offset X / Offset Y / Offset Z | Position relative to the parent | Calculated |
| Rot X / Rot Y / Rot Z | Rotation relative to the parent | Calculated |
| Sync rotation (SyncRotation) | `MP` Object parent only: the object turns with the parent (in Singleplayer it always does) | On |
| Calculate position | Calculates the offsets from the current position of the object in the 3D world | |
| Detach | Takes the object off its parent | |

**Export:** `MP` `AttachObjectToObject` / `AttachObjectToVehicle` (`AttachDynamicObjectToObject` /
`AttachDynamicObjectToVehicle` with the streamer). `SP` an object attached to a vehicle, or to an object that moves or is a
gate, is made by the script of that vehicle or object and goes with it: it has no collision on a vehicle, it is made again
with the vehicle after it is destroyed, and it is taken away just before the game saves (CLEO and the CLEO+ plugin are
needed, see [The Modloader mod](../singleplayer/modloader-mod.md#scripts)). An object attached to an object that stays
in place is a plain object of the map, where the editor shows it.

**Notes:** the object can be moved and turned on the map (gizmo or arrows) to adjust the attachment in real time. A line
links each attached object to its parent while one of the two is selected and the camera is near
(Top menu > View > Show the links of the attached objects). An object that is the parent of others cannot be attached
to anything. A vehicle lists its attached objects (see [Vehicles](vehicles.md#attached-objects)). In Singleplayer the
section is called **Attach**, an attached object cannot be the parent of others, and a map imported into Singleplayer keeps
its attachments (an object attached to an attached object goes to the first parent, and objects past the limit of 20 stay
where they are).

## Gates and doors

Any object can open (to a second position and rotation) when the player presses a key near it, and close again on its
own after a while. The closed position is the object's own one.

**Path:** Select an object > Right panel > Gate or door > Turn into a gate or door\
**Modes:** `MP` `SP`

| Option | What it does | Default |
|---|---|---|
| Turn into a gate or door | Makes the object a gate (it takes away the movement of the object) | Off |
| Use current position as open | Copies the current position and rotation of the object to the open position | |
| Open X / Open Y / Open Z | Open position | 5 m to the side of the object |
| Open RX / Open RY / Open RZ | Open rotation | The rotation of the object |
| Trigger | Key, on foot or in vehicle; Key, only on foot; or Key, only in vehicle | Key, on foot or in vehicle |
| Value on foot / Value in vehicle | `MP` The value of the key on foot and in a vehicle (both fields only with **Key, on foot or in vehicle**; otherwise one **Key value** field) | `KEY_YES` (Y) |
| Key value | `SP` The key or mouse button | Y |
| Press a key | Waits for a key (for a mouse button, click this button with it; `Esc` cancels) and fills in the value; the note below shows the keys it means | |
| Movement (ms) | Time to open or close (100 to 60000) | 2000 |
| Closes after (ms) | Time open before closing (0 to 600000) | 5000 |
| Range (m) | Distance from which the key opens it (1 to 100) | 10 |
| Sound when opening and closing | Plays a sound when the gate starts and stops | On |
| Test | Opens, waits the close time and closes | |
| Stop | Stops the test and goes back to the closed position | |
| Change | Swaps the closed position with the open one | |

**Export:** `MP` the gates run in the exported code and the filterscript (see [Export](../multiplayer/export.md)) and in
the test server; the keys are the ones SA-MP lets a script read (`OnPlayerKeyStateChange`), on foot and in a vehicle,
written as the constant (`KEY_YES`) when there is one and as the number for a sum of keys, and the sounds are
`PlayerPlaySound` 1153 and 1154. The import reads the gates of this version and of the older ones. `SP` the gates run in
a CLEO script, with the code of the key in Windows (keyboard keys and mouse buttons).

**Notes:**
- the gate opens only when it is closed.
- to adjust the open position with the gizmo, use **Change**, move the object and use **Change** again.
- an attached object cannot become a gate; only the parent object can.
- a key SA-MP does not recognize, or one that works only on foot or only in a vehicle for the chosen trigger, is not
  accepted: a warning says why and the value stays as it was.
- the same key can have a different value on foot and in a vehicle (`H` is `KEY_CTRL_BACK` on foot and `KEY_CROUCH`
  in a vehicle). The horn is no longer a trigger of its own: a gate of an older version that opened with the horn opens
  with its key (`KEY_CROUCH`) in a vehicle.
