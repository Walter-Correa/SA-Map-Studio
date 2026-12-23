# open.mp NPCs (controllable NPCs)

[← Documentation Hub](../README.md)

- [Controllable NPC](#controllable-npc)
- [Behaviours](#behaviours)
- [Actions on arrival](#actions-on-arrival)
- [Recordings](#recordings)
- [Properties](#properties)
- [Fights](#fights)
- [Vehicles](#vehicles)
- [Preview, test and recording](#preview-test-and-recording)
- [Export and import](#export-and-import)

---

## Controllable NPC

In a Multiplayer project, any actor can become a **NPC
controlled by the server**, using the official NPC component of open.mp (`NPC_*` natives, no plugins).

**Path:** Select an actor > Right panel > Controllable NPC (open.mp)\
**Modes:** `MP` `open.mp only`\
**Since:** 4.3.0

| Option | What it does | Default |
|---|---|---|
| Turn into a controllable NPC | Makes the actor a NPC of the server; the groups below appear | Off |
| NPC name (player name) | Its player name: 3 to 24 letters, digits and `[]()$@._=` | The actor comment, or `NPC` |

The settings come in groups that open and close: **Behavior**, **Health and damage**, **Reaction and fighting**,
**Weapon**, **Vehicle**, **On top of (surf)** and **For the players**. Skin, position, angle, health, invulnerability,
virtual world and animation stay in the actor itself (see [Actors](../both-modes/actors.md)).

**Notes:**
- The NPC component only exists in open.mp: in the code exported for SA-MP (the server of the
  [Export](export.md#code-for-sa-mp) window) and on a SA-MP test server, the NPCs go as standing actors (`CreateActor`),
  without weapon or route.
- Two NPCs with the same name: the export adds a number to the end of the second one (the inspector warns).
- Each NPC takes a player slot: the test server creates at most 900 of them and open.mp has 1000 slots in all, players
  included (the inspector warns above 900).

## Behaviours

What the NPC does, chosen in the first group.

**Path:** Select an actor > Right panel > Controllable NPC (open.mp) > Behavior\
**Modes:** `open.mp only`

| Option | What it does | Default |
|---|---|---|
| What it does | Standing (animation, looking) / Drawn path (patrol, driver) / Wander the streets / Guard (attacks whoever comes close) / Follow the player / Recording (.rec) | Standing (animation, looking) |
| How it moves | Automatic (walking on foot, driving in a vehicle) / Walking / Jogging / Sprinting / Driving. Drawn path, wandering and following | Automatic |
| Speed (m/s, 0 = the type's) | Its own speed; 0 uses the speed of the move type (walking 1.55, jogging 5.64, sprinting 9.27, driving 10 m/s) | 0 |
| Starts | When a player sees it / As soon as it is created. Drawn path, wandering and recording | When a player sees it |
| Preview in the editor | The NPC walks its path or recording in the editor at its speed (see [Preview, test and recording](#preview-test-and-recording)). Drawn path and recording | |

As the driver of a vehicle the NPC always drives: with another move type open.mp would take it out of the vehicle.

### Standing

| Option | What it does | Default |
|---|---|---|
| Look at the player who comes close | Turns to the player who comes close and back when nobody is near | Off |
| Distance (m) | How close the player comes (1 to 300) | 20 |

### Drawn path

A path drawn on the 3D map: patrol on foot or driver in a vehicle.

| Option | What it does | Default |
|---|---|---|
| Repetition | Loop (back to the 1st point) / There and back / Once | Loop (back to the 1st point) |
| Round the corners (m, 0 = no) | Replaces each corner of the path with a curve that starts and ends at this distance from it (0 to 20) | 0 |
| Place points on the map | Each click on the ground adds a point (`Esc` stops) | |
| Along the sidewalks to… / Along the streets to… | Click the destination: the points follow the sidewalks of the game (on foot) or its streets (as a driver), over the official open.mp street nodes | |
| Lane: metres to the right of the middle of the road (0 = in the middle) | Driver only: how far to the right of the middle of the road the street route goes (0 to 10) | 2.5 |
| Move up / Move down / Delete point | Order and delete each point of the list | |
| Invert / Delete all | Reverses the path / deletes every point | |

On the map, a click on a point selects it to edit and a drag moves it. The selected point has:

| Option | What it does | Default |
|---|---|---|
| X / Y / Z | Position of the point | |
| Arrival radius (m) | How close the NPC gets to count as arrived (0.05 to 50) | 0.2 |
| Add action | Adds an [action on arrival](#actions-on-arrival) to the point | |

### Wander the streets

On foot along the sidewalks, or driving along the roads.

| Option | What it does | Default |
|---|---|---|
| Where it wanders | Free, over the whole map / Inside a radius / Inside an area (like a gang zone) | Free, over the whole map |
| Radius from its place (m) / Radius from the vehicle (m) | Inside a radius: how far it goes (10 to 3000) | 100 |
| Draw the area on the map | Inside an area: click two opposite corners on the map | |
| Min. X / Min. Y / Max. X / Max. Y | Inside an area: the corners of the area | |
| Lane: metres to the right of the middle of the road | Driver, inside a radius or an area (0 = in the middle; on one-way roads it keeps to the middle) | 2.5 |
| Round the corners (m, 0 = no) | Inside a radius or an area: each street corner becomes a curve (0 to 20) | 0 |

**Notes:**
- Free: `NPC_PlayNode` of open.mp, going from one area of the map to the next along the middle of the road, after
  walking or driving to the nearest street point.
- Inside a radius or an area the editor reads the streets of the place: the inspector says how many street points it
  found (shown on the map in teal, with the lane), warns when there are no streets for it (roads for a vehicle,
  sidewalks on foot) or when a large area only got part of them. It keeps to the right lane on roads with traffic both
  ways and never goes against a one-way road.

### Guard

| Option | What it does | Default |
|---|---|---|
| Range (m) | Attacks the player who comes within range (with the weapon or bare-handed) and goes back to its place when the player leaves or dies (1 to 300) | 20 |

The player it kills is left alone when he comes back, until he leaves the range or attacks it. The other NPCs that fight do the
same.

### Follow the player

Follows the nearest player: along the sidewalks on foot, or along the roads in a vehicle, staying 5 m from the player,
always on the road and on the right side.

| Option | What it does | Default |
|---|---|---|
| Distance from the player on foot (m) | How close it stays on foot (0.5 to 50) | 2 |
| Looks for the player up to (m) | How far it looks for a player (5 to 1000) | 150 |
| Updates the destination every (ms) | How often it checks where the player is (`NPC_MoveToPlayer`, 100 to 5000) | 500 |

With *Fight back* in *When hurt* (see [Fights](#fights)) it defends itself from whoever shoots it.

### Recording (.rec)

Plays a recording: see [Recordings](#recordings).

**Notes:** a NPC that moves can start when a player first sees it, so it is seen leaving its place (the other NPCs seeing
it do not count). Standing and guard NPCs stay on foot.

## Actions on arrival

Each point of a drawn path can have **actions on arrival**, run in order when the NPC gets there. Each action has
Move up, Move down and Delete action buttons, and the ones with X, Y and Z have a button to pick the point on the map.

**Path:** Select an actor > Right panel > Controllable NPC (open.mp) > Behavior > Add action\
**Modes:** `open.mp only`

| Action | Fields (default) |
|---|---|
| Wait | Time (ms) (2000) |
| Animation | Library (`PED`), Name (`IDLE_chat`), Speed (4.1), Repeat (on), Lock X, Lock Y, Freeze (off), Time (ms) (0) |
| Animation by id | Animation id (0), Speed (4.1), Repeat (on), Lock X, Lock Y, Freeze (off), Time (ms) (0) |
| Clear animation | Back to the default pose (off) |
| Special action | Action (None) |
| Turn to the angle | Angle (the actor's angle) |
| Look at the point | X, Y, Z |
| Rotate | X, Y, Z (0) |
| Aim at the point | X, Y, Z, Shoot (on), Time between shots (ms, -1 = the weapon's) (-1) |
| Stop aiming | |
| Shoot at the point | X, Y, Z, Hits whatever is in the way (on) |
| Strike | Time (ms, -1 = one strike) (-1), Secondary strike (off) |
| Stop striking | |
| Enter the vehicle | Vehicle, Seat (0), How it gets there (Automatic) |
| Exit the vehicle | |
| Put in the vehicle | Vehicle, Seat (0) |
| Remove from the vehicle | |
| Siren | On (on) |
| Landing gear | State: Down / Up (Down) |
| Hydra thrusters | Direction (0 to 5000) (0) |
| Train speed | Speed (0.5) |
| Vehicle health | Health (1000) |
| Change weapon | Weapon (Desert Eagle), Ammo (100) |
| Weapon state | State: No bullets / Last bullet / With bullets / Reloading (With bullets) |
| Keys | Up/down (0), Left/right (0), Keys (KEY_* value) (0) |
| Push | X (0), Y (0), Z (0.3) |
| Teleport | X, Y, Z |
| Interior | Interior (0) |
| Virtual world | World (0) |
| Health | Health (100) |
| Armour | Armour (100) |
| Change skin | Skin (0) |
| Play recording | Recording, Start where the NPC is (on) |
| Wander the streets | |
| Get on the vehicle (surf) | Vehicle, X (0), Y (0), Z (1) |
| Stop surfing | |
| Die | |
| Speak (bubble) | Text (`Hello!`), Distance (20), Time (ms) (4000) |
| End of the path | |

**Notes:**
- The text of a new Speak (bubble) is in the language of the interface, or in English when the game cannot show its
  letters.
- A new action that has X, Y and Z starts 5 m from the point; one with a vehicle starts with the NPC's vehicle (or the
  first one of the project).
- Up to 32 actions per point.

## Recordings

A NPC whose behaviour is **Recording (.rec)** plays a recording of the project.

**Path:** Select an actor > Right panel > Controllable NPC (open.mp) > Behavior > Recording (.rec)\
**Modes:** `open.mp only`

| Option | What it does | Default |
|---|---|---|
| Recording | The recording it plays, among the ones kept in the project | None |
| From the test server | Brings into the project the recordings made in the test server with `/gravar name` and picks the newest | |
| .rec file | Brings a `.rec` file into the project | |
| Download | Saves the chosen recording as a `.rec` file | |
| Delete (trash button) | Takes the chosen recording out of the project | |
| Start where the NPC is (otherwise, where it was recorded) | Plays it from the place of the NPC | On |
| Repeat | Plays it again when it ends | On |
| Preload when the map opens (NPC_LoadRecord) | Loads the recording when the map is loaded | Off |

**Notes:** in the test server, type `/gravar name`, walk or drive, and `/gravar` again to stop (see
[Commands in game](test-server.md#commands-in-game)). The recording goes to the `npcmodes/recordings` folder of the
server along with the map.

## Properties

The other groups of the inspector: health and damage, weapon, and what the players see.

**Path:** Select an actor > Right panel > Controllable NPC (open.mp)\
**Modes:** `open.mp only`

### Health and damage

**Path:** Select an actor > Right panel > Controllable NPC (open.mp) > Health and damage

| Option | What it does | Default |
|---|---|---|
| Armour | Armour of the NPC (0 to 100) | 0 |
| Respawn after (s, 0 = no) | Time to come back after dying; 0 stays dead (up to 3600) | 10 |
| Damage taken (×, 1 = the game's) | Multiplies the damage it takes: with 2 it takes double, with 0.5 half (0.05 to 100) | 1 |

Health and *Invulnerable* are in the actor properties.

### Weapon

**Path:** Select an actor > Right panel > Controllable NPC (open.mp) > Weapon

| Option | What it does | Default |
|---|---|---|
| Weapon | The weapons of the game (without the camera and the parachute), the dildos, vibrators, flowers and cane | None (fists) |
| Ammo | Ammunition of a gun | 500 |
| Infinite ammunition | Never runs out of ammunition | On |
| Reloads | Reloads the gun | On |
| The game's accuracy | Uses the accuracy of the game; off, an *Accuracy* slider (0 to 100%) appears | On |
| Bullets in the clip when it spawns (-1 = full) | Bullets in the clip at spawn | -1 |
| Clip size (-1 = the game's) | Size of the clip | -1 |
| Time between shots (ms, -1 = the game's) | Time between shots | -1 |
| Reload time (ms, -1 = the game's) | Time to reload | -1 |
| Weapon skills (0 to 999, -1 = default) | The skill of each class: 9mm pistol, Silenced pistol, Desert Eagle, Shotgun, Sawn-off shotgun, Combat shotgun, Micro SMG, MP5, AK-47, M4, Sniper | -1 |

The ammunition and the *Weapon settings (NPC_SetWeapon…)* only appear for a gun.

### For the players

**Path:** Select an actor > Right panel > Controllable NPC (open.mp) > For the players

| Option | What it does | Default |
|---|---|---|
| Radar color | Color of the NPC on the radar | White |
| Radar icon | Shows the NPC on the radar | Off |
| Special action | None / Crouched / Jetpack / Dance 1 to 4 / Hands up / Using the phone / Sitting / Put the phone away / Drinking beer / Smoking / Drinking wine / Drinking Sprunk / Cuffed / Carrying a box / Urinating | None |
| Interior | Interior of the NPC (0 to 255) | 0 |
| Chat bubble (empty = none) | A text over its head (up to 120 characters) | Empty |
| Bubble color | Color of the bubble | White |
| Seen from up to (m) | How far the bubble is seen (1 to 200) | 20 |

**Notes:** the radar icon shows when the gamemode shows the markers (`ShowPlayerMarkers`). The game shows no name tag,
health or armour over a NPC.

## Fights

How the NPC reacts when it is hurt and how it fights.

**Path:** Select an actor > Right panel > Controllable NPC (open.mp) > Reaction and fighting\
**Modes:** `open.mp only`

| Option | What it does | Default |
|---|---|---|
| When hurt | Nothing / Fight back (attacks the shooter) / Flee. A guard always fights back | Nothing |
| Fighting style | Normal / Boxing / Kung fu / Knee-head / Grab and kick / Elbow | Normal |
| Chases the target | Goes after the target; off, it fights without leaving its place | On |
| How it chases | Walking / Jogging / Sprinting | Jogging |
| Chases up to (m, 0 = no limit) | How far it goes after the target, counted from where it was when the fight started: at the limit it stops, and only keeps fighting if it can reach the target from there (since 4.4.0) | 0 |
| Gives up with the target at (m, 0 = automatic) | Distance between the NPC and the target at which it gives up (automatic: 1.5 times the range of a guard, 60 m for the others) | 0 |
| Updates the destination every (ms) | How often it checks where the target is (`NPC_MoveToPlayer`) | 500 |

A note under these fields says the distances that apply.

**Hand to hand**

| Option | What it does | Default |
|---|---|---|
| Strikes | Normal and special, in turns / Normal only / Special of the style only. The special strike is the one of the fighting style (aim + secondary attack, `NPC_MeleeAttack`) | Normal and special, in turns |
| Between strikes (ms, -1 = of the weapon) | Time between strikes | -1 |
| Strike reach (m) | How far from the target it stops and strikes (0.8 to 3) | 1.3 |

**With the gun** (a gun in the [Weapon](#weapon) group)

| Option | What it does | Default |
|---|---|---|
| Shoots from up to (m) | Shooting range; out of range it lowers its aim and runs after the target (1 to 100) | 8 |
| When shooting | Stops and shoots / Shoots while walking | Stops and shoots |
| Aims at | Body / Head / Legs | Body |
| Between shots (ms, -1 = of the weapon) | Time between shots | -1 |
| Out of ammo | Puts the gun away and fights hand to hand / Flees / Keeps aiming | Puts the gun away and fights hand to hand |

**Fleeing** (with *Flee*, or *Flees* out of ammo)

| Option | What it does | Default |
|---|---|---|
| Flees up to (m) | How far it flees (3 to 300) | 25 |
| How it flees | Walking / Jogging / Sprinting | Sprinting |
| On the alert for (s) | After fleeing it stays on the alert this long: if the attacker comes close, it flees again (0 = it does not) | 0 |
| Waits before going back (s) | Time it stands still after fleeing before going back to what it did | 0 (10 for a follower) |

**Going back** (not for a follower, nor for a NPC that wanders freely, which go on from where they are)

| Option | What it does | Default |
|---|---|---|
| Back to its place / Back to its path / Back to its area / Back to its recording | How it goes back after a fight or a flight: Walking / Jogging / Sprinting | Walking |

**Notes:**
- On foot it flees along the sidewalks and, driving, along the roads, always away from the attacker; with no sidewalk or
  road near, it flees in a straight line.
- It goes back by the nearest sidewalks, then the road, then straight; driving, by the roads on the right lane. It only
  returns to its normal pace after it arrives, and a path goes on from the point where it was left.
- A NPC in a vehicle gets out to fight, then walks back to its vehicle, gets in and drives on. A driver that flees drives
  away.

## Vehicles

Getting in and out of cars, trucks, vans, bikes and helicopters with the **animation of the game**, at the exact place of
the door, with no plugin (boats, planes, trains, buses and special vehicles as open.mp does them).

**Path:** Select an actor > Right panel > Controllable NPC (open.mp) > Vehicle\
**Path:** Select an actor > Right panel > Controllable NPC (open.mp) > On top of (surf)\
**Modes:** `open.mp only`

| Option | What it does | Default |
|---|---|---|
| In vehicle | A vehicle of the map; locked for Standing and Guard NPCs, which stay on foot | None |
| Seat (0 = driver) | Seat in the vehicle (0 to 10) | 0 |
| Siren on | Driver only: siren of the vehicle | Off |
| Vehicle health | Driver only: health of the vehicle | 1000 |
| Type (On top of (surf)) | Nothing / Vehicle / Object: what it stands on | Nothing |
| Vehicle / Object | The vehicle or object of the map it surfs on | |
| X / Y / Z | Where it stands on it | 0, 0, 1 |

**Notes:** the object a NPC surfs on is created with `CreateObject` (surfing needs a server object), also when the map
uses the Streamer plugin. Put a vehicle on the map for the NPC to drive or ride as a passenger.

## Preview, test and recording

**Preview in the editor** (the NPC walks its path or recording at its speed), [Test in editor](../both-modes/test-in-editor.md#npcs-enemies-and-protectors)
(all of them at once, with what they do: wander, guard, follow, fight, drive; since 4.7.0) and the **real test** in the open.mp test
server, which compiles and runs exactly the exported code (see [Test on server](test-server.md)).

**Path:** Select an actor > Right panel > Controllable NPC (open.mp) > Behavior > Preview in the editor\
**Modes:** `open.mp only`

How the NPC moves in the preview (since 4.5.0, drawn on its skeleton as in
[Actors that move as in the game](../both-modes/actors.md#actors-that-move-as-in-the-game)):

| What | In the preview |
|---|---|
| On foot | The walking cycle of a player of the game for its move type: walking (`WALK_player`), jogging (`run_player`) or sprinting (`sprint_civi`), at the real speed of open.mp (1.55, 5.64 and 9.27 m/s); a speed of its own plays the cycle faster or slower. Automatic walks |
| With a weapon | The weapon in the right hand (without the flash of the shot), with the poses and cycles of a player for it: a shotgun or a rifle (not the sawn-off) in both hands (`IDLE_armed`, `WALK_armed`, `run_armed`), a rocket launcher on the shoulder (`idle_rocket`, `walk_rocket`, `run_rocket`), the chainsaw, the flamethrower and the minigun carried in front (`IDLE_csaw`, `walk_csaw`, `run_csaw`), the other weapons in one hand (`run_1armed`); the parachute on the back |
| Waiting at a point | Its own animation (one that moves only some bones plays over the standing pose), or standing in the pose of its weapon (`IDLE_stance` without one) |
| Recording | The cycle that matches the speed of each stretch (standing, walking, jogging or sprinting) |
| In a vehicle | Sits in its seat (the driver behind the wheel, `CAR_sit`; a passenger `CAR_sitp`) and the vehicle goes along the path |

**Notes:**
- The preview moves the NPC even with **Show the animation of Actors and NPCs** off; at the end the NPC and its vehicle go
  back to their places.
- During the preview the move gizmo is hidden and the NPC stays selected; the gizmo comes back when the preview ends.
- In game, `/gravar name` records a path (on foot or driving) and the editor brings it into the project with
  *From the test server* (see [Recordings](#recordings)).

## Export and import

**Modes:** `open.mp only`

**Export:** the Pawn export has tables with the settings (read back by the import) and a ready routine (`Npc_<name>_Load()`
and `Npc_<name>_Unload()`) with a function for each callback it uses (`Npc_<name>_OnNPCSpawn(npcid)` and the others):
the "How to use" note of the [exported code](export.md#the-exported-code) lists the callback where each one goes, and
the filterscript and the [include](export.md#export-as-include) call them by themselves. A timer is used only where no
callback serves, with a comment that says why. `Map_<name>_Load()` also creates the NPCs. Its header says
what the server needs: open.mp with the NPC component and `max_bots` in `config.json` (at least the number of NPCs), the
recordings in `npcmodes/recordings` and, for NPCs that walk the streets, the `scriptfiles/NPCs/nodes` files, which the
server downloads by itself the first time. They are the game's own `data/Paths/NODES0.DAT` to `NODES63.DAT`: copied from a
GTA folder, the server needs no download (without them and without internet, it stops for minutes trying). The editor
reads them from the GTA folder too, to draw the streets and the routes, and the [test server](test-server.md) gets them
from there before it opens; when one is missing, the test opens without the NPCs and says which one.

**Notes:** the import also reads NPCs written by hand (`NPC_Create` and `NPC_Set*` calls).
