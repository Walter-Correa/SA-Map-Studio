# Pickups and checkpoints

[← Documentation Hub](../README.md)

- [Pickups](#pickups)
- [Checkpoints](#checkpoints)
- [Actions of pickups and checkpoints](#actions-of-pickups-and-checkpoints)
- [In-game menu](#in-game-menu)

---

## Pickups

Created and shown in 3D with an animated rotating mesh. The position, the ID, the speed of the gizmo and the actions of
the right panel work as for objects (see [Editing](editing.md)).

**Path:** Left panel > Objects > Pickups\
**Path:** Select a pickup > Right panel\
**Modes:** `MP` `SP`

| Option | What it does | Default |
|---|---|---|
| Delete Pickup | Deletes the pickup | |
| Pickup Model | Categorized list with the official open.mp presets: General and Markers, Health and Protection, Properties, Items, Melee Weapons, Pistols, Shotguns, Submachine Guns, Rifles, Heavy and Explosives, Others; among them Health (1240), Armour (1242), Money (1274), Houses and Information (1272, 1273, 1239) and Weapons (IDs 321 to 372) | 1240 |
| Or type the model ID | Any model ID | |
| Pickup Type (Behavior when picked up) | 1 - Always visible (can't be picked up), 2 - Picked up and respawns after a few seconds, 3 - Picked up and respawns only after the player dies, 4 - Disappears right after spawning (dropped weapon), 14 - Can be picked up from inside a vehicle, 19 - Money (disappears when picked up, doesn't respawn), 22 - Disappears when picked up (doesn't respawn) | 1 |
| Virtual World | `MP` Virtual world of the pickup | 0 |
| Comment / Note (Pawn) | `MP` A comment written next to the pickup in the Pawn code | Empty |
| Pawn code for this Pickup | `MP` The code of the pickup, with **Copy Pawn** | Closed |

**Export:** `MP` `CreatePickup` / `CreateDynamicPickup`. `SP` the pickup is created by a CLEO script with its model and
type; see [Actions of pickups and checkpoints](#actions-of-pickups-and-checkpoints).

## Checkpoints

Normal checkpoints and race checkpoints (types 0 to 4) with the real 3D shapes and the arrow towards the next point,
placed by clicking the map or in front of the camera, with size and comment.

**Path:** Top menu > Checkpoints\
**Path:** Select a checkpoint > Right panel\
**Modes:** `MP` `SP`

| Option | What it does | Default |
|---|---|---|
| Checkpoint Category | `MP` **Normal** or **Race (Race 0-4)** (in the right panel of a checkpoint: **Category and Size**) | Normal |
| Race Checkpoint Type (0 to 4) | `MP` 0 - Normal (Cylinder with Arrow), 1 - Finish (Final Cylinder), 2 - No Arrow (Cylinder Only), 3 - Air Normal (Ring with Arrow), 4 - Air Finish (Final Ring) | 0 |
| Size (size) | Size of the checkpoint (1 to 100) | 4 |
| Comment | `MP` A comment written next to the checkpoint in the Pawn code (**Comment / Note (Pawn)** in the right panel) | Empty |
| Click the Map to Place | Places the checkpoint where the map is clicked, on the ground or on the [water](editing.md#items-on-the-water) (`Esc` cancels) | |
| Create in Front of the Camera | Places the checkpoint in front of the camera (up to 14 m), on the ground or on the [water](editing.md#items-on-the-water) there | |
| Duplicate / Delete | Copies (`Ctrl+D`) or deletes the checkpoint | |
| Virtual world | `MP` Virtual world of the checkpoint | -1 |
| Next X / Next Y / Next Z | `MP` Race: the point the arrow points to | |
| Point at camera | `MP` Race: points the arrow to where the camera is looking | |
| Auto-point next | `MP` Race: points the arrow to the next race checkpoint of the list | |
| Yellow icon on the radar | `SP` Shows the yellow objective icon on the radar, like the one of the missions | Off |
| Pawn code for this Checkpoint | `MP` The code of the checkpoint, with **Copy Pawn** | Open |

**Export:** `MP` `SetPlayerCheckpoint` / `CreateDynamicCP` and `SetPlayerRaceCheckpoint` / `CreateDynamicRaceCP`. `SP`
checkpoints are the red mission cylinder with an optional radar point (off by default) and are created only near the
player.

**Notes:** Singleplayer has only normal checkpoints, apart from the points of a [race](races.md): there is no other way to
create a race checkpoint, and one brought from Multiplayer (a prefab, an import or a copy) becomes a normal one, with the
same position and size. The points of a race are edited in [Races](races.md) and are not exported as ordinary checkpoints.

## Actions of pickups and checkpoints

What happens when the player enters a checkpoint or picks up a pickup, optionally only once.

**Path:** Select a pickup > Right panel > When entering or picking up\
**Path:** Select a checkpoint > Right panel > When entering or picking up\
**Modes:** `SP`\
**Since:** 4.0.0

| Option | What it does | Default |
|---|---|---|
| What happens | The action (list below) | None (marker only) |
| Price (US$, 0 = free) | Money the player pays for the action | 0 |
| Only once | The action happens only the first time | Off |
| Message (optional) | Text shown when the action happens (up to 200 characters), with buttons for the color codes `~r~` `~g~` `~b~` `~y~` `~p~` `~w~` `~l~` `~s~` and a preview | Empty |
| Message style | Text on screen or Help box (black background) | Text on screen |

| Action | Fields | Default |
|---|---|---|
| None (marker only) | | |
| Show a message | The message | |
| Heal the player | Fills the health up to the player's current maximum | |
| Give armor | Amount (1 to 250) | 100 |
| Give money | Value (US$) | 100 |
| Give a weapon | Weapon, Ammo (1 to 99999) | Weapon 22, 200 |
| Maximum ammo for equipped weapons | | |
| Maximum skills for all weapons | | |
| Change the wanted level | How: **Set this level** (0 clears), **Add stars**, **Remove stars** or **No more than this level** (4.7.0); Stars, 0 to 6 | Set this level, 0 |
| Teleport the player | X, Y, Z, Direction (°); **Use the camera** fills them with the camera | 0 |
| Give a vehicle | Vehicle model (400 to 611) | 411 |
| Repair the player's vehicle | | |
| Install nitro on the vehicle | | |
| Give a jetpack | | |
| Save the game | Opens the save menu of the game. Who is in a vehicle gets out of it first (4.7.0). During a mission of the game, or up in the air in an aircraft, it does not open and nothing is charged: *You can't save now* shows (4.7.0) | |
| Change the player's skin | Skin (0 to 311); a skin that does not exist in singleplayer shows a warning | 0 |
| Change the weather | Weather (0 to 45) | 0 |
| Change the time | Hour, Minute | 12:00 |
| Explosion (trap) | Type: Grenade, Molotov, Rocket or Car | Grenade |
| Change fat, Change muscle, Change stamina, Change lung capacity, Change respect, Change sex appeal | Value (0 to 1000) | 1000 |
| Change max health | Value (569 to 1000) | 1000 |
| Remove hunger | | |
| Put the weapon away | The player keeps the weapons, with none in the hand (4.7.0) | |
| Flip the vehicle upright | The player's vehicle back on its wheels, facing the way it was (4.7.0) | |
| Play a game sound | Sound (ID) (4.7.0) | |
| Open or close a gate | A gate of the project and what it does: Open, Close or Open or close (toggle) (4.7.0) | |
| Move object in stages | An object that [moves in stages](moving-objects-and-gates.md#movement) and what it does: **Start or come back**, **Stop at the next stop**, **Go to the next stop** or **Go to the chosen stop** (4.7.0) | |
| Camera | A camera shot or path of the project, or a fixed camera (X, Y, Z and where it looks); Time (ms), then the camera goes back behind the player (4.7.0) | |

**Notes:** pickups and checkpoints with actions need CLEO, and the CLEO+ plugin (see
[The Modloader mod](../singleplayer/modloader-mod.md#scripts)).

## In-game menu

Besides the action, a pickup or checkpoint can open the game's own menu with up to 12 options chosen from the actions,
each with its own settings and price.

**Path:** Select a pickup > Right panel > In-game menu\
**Path:** Select a checkpoint > Right panel > In-game menu\
**Modes:** `SP`\
**Since:** 4.2.0

| Option | What it does | Default |
|---|---|---|
| Open a menu when entering or picking up | Turns the menu on | Off |
| Menu title | Title of the menu (up to 30 characters) | Empty |
| Add option | Adds an option (up to 12) | |
| Move up / Move down / Remove option | Order and removal of the options (they can also be dragged) | |
| Option N | The action of the selected option, with the fields of the action, its price and message | |
| Name in the menu | Name of the option (up to 30 characters); empty uses the name of the action | |

**Notes:** the options show in the editor language and can be renamed (only the letters and signs the game font draws
are accepted: letters without accents, numbers, space and `. , ! ? ' ( ) - + / : $`). In the game: arrows to choose,
sprint to confirm, enter vehicle to leave.
