# Objective sequences

[← Documentation Hub](../README.md)

A sequence is a tutorial or a simple mission: steps in order, each with an objective on the screen and a marker on the
map and the radar. The player goes to a place, gets into a vehicle, arrives in time, picks up a pickup, stays in an area
or watches a scene, and gets a prize at the end. In Multiplayer each player starts a sequence with a command and is on
their own step, at the same time as the others; in Singleplayer a red marker starts it, like the missions of the
game.

- [Creating a sequence](#creating-a-sequence)
- [Steps](#steps)
- [At the end](#at-the-end)
- [In the game](#in-the-game)
- [Test in editor](#test-in-editor)
- [Export, mod and import](#export-mod-and-import)

---

## Creating a sequence

**Path:** Top menu > Areas > Sequences\
**Modes:** `MP` `SP`\
**Since:** 4.7.0

The right panel lists the sequences of the project; **New sequence** makes one and a click on a row opens it. While the tab
is open, the map shows the open sequence: the number of each step at its place, a ring for each checkpoint, a dashed line
from one step to the next and, in Singleplayer, the start marker.

| Option | What it does | Default |
|---|---|---|
| Name | The name in the lists and in the code | |
| Command to start | `MP` The command that starts the sequence for the player who types it | `/missao` |
| Command to cancel | `MP` The command that stops this sequence while the player is in it | `/cancelar` |
| X, Y, Z, Pick on the map | `SP` The red marker that starts the sequence | |
| Radar icon | `SP` The icon of the start marker on the radar | 15 |
| Key to cancel | `SP` The key that stops the sequence | Backspace |

**Notes:**
- Sequences go into the project JSON, the [versions](projects.md), undo and redo.
- [Find and replace](projects.md#find-and-replace) searches the objectives, the messages of the actions of the steps and
  the end messages of the sequences (the **Text** type).

## Steps

**Path:** Top menu > Areas > Sequences > Right panel > Steps\
**Modes:** `MP` `SP`\
**Since:** 4.7.0

A sequence has up to 32 steps. **New step** and **Add** put one at the end; the arrows of a row move it and a click opens it.

| Step | Done when | Options |
|---|---|---|
| Go to a place | The player gets to the checkpoint or into the area | **A checkpoint** (X, Y, Z, **Size (m)**, 3 m by default) or **An area** of the project |
| Get into a vehicle | The player gets into the chosen vehicle of the map, or into any vehicle of the models | **Vehicle**, **Any vehicle of the models below**, **Models (empty: any)** |
| Arrive in time | The player gets to the checkpoint before the time runs out (late: the sequence fails) | **Time to arrive (s)** |
| Pick up a pickup | The player picks up the chosen pickup of the map | **Pickup** |
| Stay in an area | The player stays inside the area for the time, without leaving it | **Time inside (s)** |
| Wait or show a scene | The time passes, while the screen shows a camera of the project or the game goes on | **Camera**, **Duration (s)** |

| Option | What it does | Default |
|---|---|---|
| Objective on the screen | The text at the bottom of the screen; it takes the color codes of the game, such as `~y~` | A text for each step |
| Time on the screen (s) | How long the objective stays | 6 |
| Marker on the map and the radar | Marks the place, the area or the vehicle of the step | On |
| Failure: By time (s; 0: no limit) | The sequence fails when the time runs out; the clock shows at the top right | 0 |
| Failure: If the player dies | The sequence fails when the player dies | On |
| Failure: If the player leaves the vehicle | The sequence fails when the player gets out of the vehicle during the step (not in the `Get into a vehicle` and `Wait or show a scene` steps) | Off |
| When the step starts, When the step ends | The actions of the [areas](areas.md#triggers-and-actions): message, teleport, gate, camera, sound, items and more (an explosion happens where the player is) | None |

## At the end

**Path:** Top menu > Areas > Sequences > Right panel > At the end\
**Modes:** `MP` `SP`\
**Since:** 4.7.0

| Option | What it does | Default |
|---|---|---|
| Message on completing | The big text when the last step is done (Singleplayer also plays the tune of a mission passed) | Mission passed! |
| Message on failing | The big text when the sequence fails | Mission failed. |
| Money | The prize money | 0 |
| Weapon, Ammo | A weapon given as a prize | None |
| Take the player to another place | A teleport at the end (in Multiplayer also with the interior and the virtual world) | Off |

## In the game

**Modes:** `MP` `SP`\
**Since:** 4.7.0

**Multiplayer:**
- Each player has their own sequence and step; another player can be on another step or in another sequence at the same
  time. A player who disconnects leaves their sequence, and nothing of it stays waiting.
- The places are race checkpoints of the player (dynamic checkpoints and map icons with the Streamer), the areas are those
  of the [areas](areas.md) code and the vehicle of the step gets a marker for that player only.
- `/help` lists the commands in the test server of the editor.

**Singleplayer:**
- The red marker shows near the start, with its icon on the radar, only while no mission is on. It does not start
  during another mission, and while it runs the game counts it as a mission (no other mission starts).
- The objective shows at the bottom, the marks of the places on the radar are yellow and the vehicle marks are blue,
  like the missions of the game.
- The key to cancel stops it at any moment, with the message **Sequence cancelled.**
- A save made during a sequence keeps no mission on and no marks of the script: after the save the sequence goes on, and a
  game loaded from that save starts with no sequence running.

## Test in editor

**Path:** Top menu > Test > Test in editor\
**Modes:** `MP` `SP`\
**Since:** 4.7.0

The bar of the walk has a list of the sequences and **Start** (in Multiplayer like the command, in Singleplayer also by
walking into the red marker). The objectives, the clock, the markers, the step actions and the end texts show as in
the game, and **Step {0} of {1}** shows where the player is; **Cancel** stops it.

**Notes:**
- He gets into the vehicle of a `Get into a vehicle` step with `F` or `Enter`, as in the game.
- A step fails by its time, by the death of the player or by leaving the vehicle, as it is set. In Singleplayer the key that cancels the
  sequence works too.

## Export, mod and import

**Path:** Top menu > Export\
**Modes:** `MP` `SP`\
**Since:** 4.7.0

**Notes:**
- In Multiplayer the sequences go with the areas code, in the export layout (filterscript, include or lines): one timer of
  half a second, the commands and only the callbacks it needs (`OnPlayerConnect`, `OnPlayerDisconnect`, `OnPlayerDeath`, `OnPlayerStateChange`,
  `OnPlayerEnterRaceCheckpoint` or `OnPlayerEnterDynamicCP`, `OnPlayerPickUpPickup` or `OnPlayerPickUpDynamicPickup` and
  `OnVehicleStreamIn`). It works with and without the Streamer, with `<open.mp>` and `<a_samp>`.
- In Singleplayer each sequence goes into the [mod](../singleplayer/modloader-mod.md) as a CLEO script in the `sequences`
  folder; it needs CLEO+ for the clock and the save.
- The [Pawn import](import.md) reads the sequences of the editor's code back, with their steps, actions and prize.
- The [Map diagnosis](map-diagnosis.md) checks sequences without steps, steps without their area, pickup or vehicle, two
  sequences with the same command and a start marker left in the middle of the map.
