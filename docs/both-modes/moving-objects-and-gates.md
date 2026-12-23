# Moving objects, attached objects and gates

[← Documentation Hub](../README.md)

- [Movement](#movement)
- [Attach](#attach)
- [Gates and doors](#gates-and-doors)

---

## Movement

An object moves by itself through a list of stops: in a cycle, back and forth, or once each time an action calls it.
Each stop has a position, a rotation, the speed of the way to it and a wait. A timeline shows how long each way and each
wait lasts, and the map shows the route as a line with a copy of the object at each stop.

**Path:** Select an object > Right panel > Movement (MoveObject) > Enable movement\
**Modes:** `MP` `SP`\
**Since:** 4.0.0 (in Singleplayer); the stops, the timeline and the templates since 4.7.0

| Option | What it does | Default |
|---|---|---|
| Enable movement | Gives the object a movement with two stops: its own place and 5 m away on X (it takes away the gate of the object) | Off |
| Repetition | **In a cycle** (A, B, C, A, B...), **Back and forth** (A, B, C, B, A...) or **Once per call** (A to C, then C to A); the note below says how it goes | Back and forth |
| Starts | **By itself, when the map loads**, or **Only when an action calls it**: the action **Move object in stages** of an area (`SP` also of a checkpoint or pickup) | By itself |
| Take the group along | Shown when the object is in a [group](groups-and-prefabs.md): the other objects of the group move and turn with it, attached to it in the game | Off |
| Timeline | One piece for each way and each wait, as long as its time; a way too fast for the players stands out; the numbers are the stops, and `↺` is where a new call makes a **Once per call** movement come back | |
| Moment of the movement | Drag to see the object (with its group and its attached objects) at that moment | |
| Play / Pause | Plays the movement on the map, with the time | |
| Stop | Stops and puts the object back in its place | |
| Stop 1 | The object's own place: the wait there and, in a cycle, the speed of the way back to it | |
| Stop 2, 3... | X / Y / Z and RX / RY / RZ of the stop, **Speed to it (m/s)** (or **Turn to it (°/s)** when the way only turns) and **Wait at it (ms)**; the line below says how long the way takes | 3 m/s, 2000 ms |
| Move on the map | Puts the gizmo on the copy of the object at that stop; a click outside it goes back to the object | |
| Move up the list / Move down the list / Delete stop | Change the order of the stops or delete one (two always stay) | |
| Add stop | A new stop past the last one, on the way it came (up to 32 stops) | |
| Template | Builds a ready-made movement from the object | |

The templates:

| Template | What it builds |
|---|---|
| 3-floor elevator | Three stops 4 m apart, **Once per call**, and one area on each floor: `Y` calls the elevator to that floor and `N` sends it to the next one |
| Ferris wheel | Turns around its Y axis in a cycle, 10°/s |
| Carousel | Turns around its Z axis in a cycle, 30°/s |
| Boat or platform on a route | A 40 x 20 m loop in a cycle that turns at the corners, with a wait of 5 s at the start |
| Two-stage garage door | Goes up a little, then swings up and back into the garage; one area in front of it opens and closes it with `Y` |

**Export:** `MP` each object runs through its stops with `MoveObject` / `MoveDynamicObject`, chained in `OnObjectMoved` /
`OnDynamicObjectMoved`: the exported code has a table with the points of each route and the functions `Route_<id>_Op`
(start, stop at the next stop, go to the next stop, go to a stop) and `Route_<id>_Start`; the callbacks go through an
include as hooks, as everywhere else. `SP` a CLEO script moves the objects, frame by frame, and takes them away just
before the game saves (CLEO and the CLEO+ plugin are needed, see [The Modloader mod](../singleplayer/modloader-mod.md#scripts)).
The [areas](areas.md#triggers-and-actions) (and, in Singleplayer, the pickups and checkpoints) start it, stop it or send
it to a stop with the action **Move object in stages**. The import reads the routes back.

**Notes:**
- A way that turns more than 90° is split into steps, so the game turns the object the short way; the timeline and the
  test in the editor show the same steps.
- `MP` `MoveObject` only turns an object while it moves, so on a way that only turns the object goes up or down a few
  centimetres (from 1 mm to 10 cm, more for slow turns high up): with less than that, the servers end the turn late, or
  never high up. With the Streamer, each way can end up to about 0.4 s late in open.mp and 0.6 s in SA-MP 0.3.7 (the
  Streamer checks the moves a few times per second). In SA-MP 0.3.7 the waits at the stops also come late, by a tenth of
  their time or more (its timers are late; open.mp's are not).
- A call that comes while the object is on its way changes nothing, except **stop**: the object ends the way first. An
  area that sends it to one stop when the player enters and to another when he leaves can miss the second call when he
  only runs through it: a gate, which keeps the call until it arrives, is better for that.
- A movement of an older version (two points) stays as it was, and exports the same, until something is changed in
  this panel: then it becomes a list of stops.
- In Singleplayer the section is called **Movement**. An attached object cannot move on its own: only its parent
  object or vehicle can have a movement.
- Who stands on a moving object, on a gate or on an object attached to one goes along with it, in both modes: a lift, a
  ferry or a drawbridge carries the player and the vehicles on it.
- In Singleplayer an object takes up to 100 objects of its group along: the others stay where they are.
- The [map diagnosis](map-diagnosis.md#what-is-checked) warns about repeated stops, ways at speed zero or too fast, and
  movements that wait for an action no one calls.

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
- `MP` a gate that only turns goes up a little while it opens and back down when it closes (from 1 mm to 10 cm, like a
  way of a [movement](#movement) that only turns), so the servers open and close it on time. With the Streamer it can end
  up to about 0.4 s late in open.mp and 0.6 s in SA-MP 0.3.7, and in SA-MP 0.3.7 it closes a little later than
  **Closes after** says (its timers are late).
- a key SA-MP does not recognize, or one that works only on foot or only in a vehicle for the chosen trigger, is not
  accepted: a warning says why and the value stays as it was.
- the same key can have a different value on foot and in a vehicle (`H` is `KEY_CTRL_BACK` on foot and `KEY_CROUCH`
  in a vehicle). The horn is no longer a trigger of its own: a gate of an older version that opened with the horn opens
  with its key (`KEY_CROUCH`) in a vehicle.
