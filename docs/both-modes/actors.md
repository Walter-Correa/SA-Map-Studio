# Actors and Singleplayer NPCs

[← Documentation Hub](../README.md)

An actor is a character placed on the map. In Multiplayer it is a `CreateActor` (or, for open.mp, a
[controllable NPC](../multiplayer/open-mp-npcs.md)); in Singleplayer it is a NPC of the game with a weapon and a role,
and the interface calls it NPC everywhere: the catalog shortcut and the group of the Project tab are **NPCs**, the
button is **Delete NPC**.

- [Actors](#actors)
- [Actors that move as in the game](#actors-that-move-as-in-the-game)
- [Skin gallery](#skin-gallery)
- [Animation picker](#animation-picker)
- [Singleplayer NPCs: weapon and behavior](#singleplayer-npcs-weapon-and-behavior)
- [Roles](#roles)

---

## Actors

Created from the catalog. Actors stand upright with their feet on the surface. The position, the ID, the speed of the
gizmo and the actions of the right panel work as for objects (see [Editing](editing.md)).

**Path:** Left panel > Objects > Actors\
**Path:** Select an actor > Right panel\
**Modes:** `MP` `SP`

| Option | What it does | Default |
|---|---|---|
| Delete actor | Deletes the actor (`SP` **Delete NPC**) | |
| Z angle | Angle of the actor (the section is **Angle (FacingAngle)** in `MP` and **Angle** in `SP`) | 0 |
| Skin ID | The skin, 0 to 311 (see [Skin gallery](#skin-gallery)) | |
| Select skin | List of the skins with ID and name | |
| Virtual world | `MP` Virtual world | -1 |
| Health | `MP` Health of the actor (0 to 1000) | 100 |
| Invulnerable | The actor takes no damage. `MP` **Invulnerable (SetActorInvulnerable)**, or **Invulnerable (NPC_SetInvulnerable)** for a NPC of open.mp; `SP` **Invulnerable (takes priority over health)** | On |
| Enable animation | Gives the actor an animation (see [Animation picker](#animation-picker)) | Off |
| Library (lib) | Library of the animation | `PED` |
| Name (name) | Name of the animation | `IDLE_chat` |
| Speed (delta) | How fast the animation comes in: the game blends it from the pose before in 1/delta seconds (4.1 ≈ a quarter of a second); it does not change the pace of the animation itself | 4.1 |
| Time (time, 0 = loop) | Time of the animation in ms: when it runs out the actor stops in that frame (with **Freeze at the end**) or goes back to standing | 0 |
| Continuous loop | Plays the animation again and again | On |
| Freeze at the end | Stays in the last frame | Off |
| Lock X / Lock Y | With the option on, an animation that moves the actor (walking, for example) leaves it where it ended; off, the actor goes back to its place at the end of each round | Off |
| Comment / Note (Pawn) | `MP` A comment written next to the actor in the Pawn code | Empty |
| Pawn code for this actor | `MP` The code of the actor, with **Copy** | Closed |

**Export:** `MP` `CreateActor` and `ApplyActorAnimation`. An actor can become a controllable NPC of open.mp
(see [open.mp NPCs](../multiplayer/open-mp-npcs.md)); in the code exported for SA-MP the NPCs go as actors (see
[Code for SA-MP](../multiplayer/export.md#code-for-sa-mp)).

**Notes:** `SP` a NPC with a weapon uses no animation. `MP` the animation of a NPC of open.mp is used only while it is
stopped or on guard.

## Actors that move as in the game

On the 3D map every actor and NPC stands on its own skeleton (the bones and weights of its DFF, bent by the graphics
card) and plays the game's animations, read from `anim/ped.ifp` and `anim/anim.img` of the chosen GTA folder.

**Path:** Top menu > View > Show the animation of Actors and NPCs\
**Modes:** `MP` `SP`\
**Since:** 4.5.0

| What | How it is drawn |
|---|---|
| Actor with no animation | Breathes in the idle pose of its model, as the game does with a character that is not a player (`idle_gang1` for a gang member, `woman_idlestance` for a woman, `IDLE_stance` for most of the others). `MP` a NPC of open.mp is a player in the game and breathes in `IDLE_stance` |
| Actor with an animation | Plays it with its options (see the table of [Actors](#actors)); one that plays once plays again when the actor is clicked. An animation that moves only some bones (`IDLE_chat` moves the arms and the head) plays over the idle pose, as in the game, so the actor stays on its feet |
| Weapon | The model of the weapon in the right hand, without the flash of the shot (`SP` the weapon of the NPC, `MP` the weapon of a NPC of open.mp), held as the player holds it in the game: a shotgun or a rifle (not the sawn-off) across the body in both hands with `IDLE_armed`, a rocket launcher on the shoulder with `idle_rocket`, the chainsaw, the flamethrower and the minigun carried in front in both hands with `IDLE_csaw`, and the walk and run that go with them; any other weapon hangs in one hand while the person keeps its own idle pose; the parachute is worn on the back |
| Carl Johnson (skin 0) | Dressed as in SA-MP (white vest, jeans and sneakers), with the thin body of each piece of clothing; the vest is drawn over his skin, so the arms show. All the pieces hang on the skeleton of the player of the game (`player.dff`), as the game dresses him, so the shoulders and the arms bend right in every animation |
| Show the animation of Actors and NPCs (on by default) | Off: each actor stands still in the pose it is in (the previews still move) |

**Notes:**
- Only the 40 nearest actors in sight move at the same time, and none farther than 160 m; the others keep their last
  pose and cost nothing. With 50 animated actors in sight a frame takes about half a millisecond more.
- The red of the selection covers the whole actor, the sneakers of Carl Johnson included. The selection box and a click on the actor
  cover the poses of its own animation: an actor lying on the beach is boxed and clicked lying, feet and head included.
- Without `ped.ifp` the actors are drawn as they are in the file, standing still.

## Skin gallery

All 312 skins, with categories and search. Each card shows the picture of the skin, its ID, its whole name and its DFF
model, and the cards keep their size whatever the number of results.

**Path:** Select an actor > Right panel > Character skin (0 to 311) > Open Skin Gallery\
**Modes:** `MP` `SP`

| Option | What it does | Default |
|---|---|---|
| Search | Searches the skins by name or ID | |
| Categories | All, Popular, Grove Street, Other Gangs, Police & Services, Women, Civilians, Special | All |
| Apply Skin | Gives the chosen skin to the actor; the gallery also shows its DFF model and Pawn code | |

## Animation picker

The game's 135 animation libraries, with a video preview and an offline package to download.

**Path:** Select an actor > Right panel > Animation > Enable animation > Open Animation Gallery\
**Modes:** `MP` `SP`\
**Since:** 2.8.0

| Option | What it does | Default |
|---|---|---|
| Search | Searches the animations by name, library or description | |
| Library list | Filters by library | All |
| An animation of the list | Under the mouse or clicked, the actor selected behind the window plays it too (since 4.5.0); it goes back to its own animation when the window closes | |
| Continuous loop | Loop of the chosen animation | |
| Apply animation | Gives the animation to the actor | |
| Remove animation | Takes the animation off the actor | |
| Download offline package (~320 MB) | Downloads every preview once, in the background; **Cancel** pauses it | |

**Notes:** the animation previews are downloaded from the internet; the whole package can be
downloaded once for use without internet. Without a video, the animation can still be applied.

## Singleplayer NPCs: weapon and behavior

Skin, animation, invulnerability, weapon with infinite ammunition (no reloading) or a chosen amount (the weapon is thrown
away when it runs out and the NPC fights with its hands), time to come back after dying, and a role.

**Path:** Select a NPC > Right panel > Weapon and behavior\
**Modes:** `SP`\
**Since:** 4.0.0

| Option | What it does | Default |
|---|---|---|
| Weapon | Weapon of the NPC (a weapon turns the animation off) | None |
| Infinite ammunition | With a firearm: no reloading | On |
| Ammunition (the weapon is thrown away when it runs out) | The amount (1 to 9999), shown without infinite ammunition; when it runs out the NPC fights with its hands | 100 |
| Behavior | Neutral (stays where it is), Player's protector or Player's enemy (see [Roles](#roles)) | Neutral (stays where it is) |
| Health (1 to 100000) | How much damage the NPC can take (100 is the normal health of a character); shown when it is not invulnerable | 100 |
| Come back after dying (seconds, 0 = stays dead) | Time to come back after dying (0 to 36000); shown when it is not invulnerable | 0 |
| Follow the player | Protector only: runs to the player within 100 m; if he gets away, it appears next to him | Off |
| Chase the player within 100 m | Enemy only: does not enter interiors and is not teleported | Off |
| Speed when running to the player | Protector and enemy only: Run fast or Run normally | Run fast |
| Movement speed (100% to 200%) | Protector and enemy only: speed of movement | 100 |

**Notes:**
- NPCs need CLEO in the game (see [The Modloader mod](../singleplayer/modloader-mod.md#scripts)).
- Every skin of the game works, the story characters included (Sweet, Big Smoke, The Truth, Catalina...): the mod loads
  them the way the missions do, in the special slots the story never uses. Any number of NPCs can have the same story
  character; up to 4 different story characters appear near the player at once, and the next one appears when a slot
  is free (the NPCs of that character have gone away). The SA-MP-only skins (300 to 311) do not exist in singleplayer
  and are left out of the mod.
- a project holds up to 90 NPCs, 80 when one of them is a protector and 40 when one of them is an enemy.

## Roles

**Modes:** `SP`

- **Neutral (stays where it is)**: stays in place and never reacts; if moved more than 0.5 m it is put back with its
  angle and animation.
- **Player's protector**: follows the player running (fast or normal speed), each one with its own place around him,
  gets into his car, and is brought next to him (all together, 3 m behind him or 10 m when he is in a vehicle, never
  during a cutscene or while he flies or is in the air) when far away, in another interior or stuck. The car he drives
  goes through the protectors on foot, and protectors and enemies swim instead of drowning. A protector riding in a
  vehicle with a firearm that shoots bullets (and ammunition) shoots from the car (drive by). It fights with priority
  over everything: the police helicopters first, then the enemy NPCs, the cops while the player is wanted and anyone
  shooting at the player, only what it can hit (clear line of sight), spreading over the enemies, and never the
  characters of the game's story unless they hurt the player. Vehicles and whoever is inside them only with a weapon
  that shoots and has ammunition (never destroyed ones, and tanks only with a rocket launcher), and a target it has not
  killed in 15 seconds is let go so it never stays stuck. It never hurts the player, and its kills count as the
  player's (kill statistics and wanted level). With **Follow the player**, it gets into the player's vehicle only after
  he sounds the horn in it; another horn, or the player getting out, makes the protectors get out. Without it, it
  protects the place where it is.
- **Player's enemy**: with a firearm it shoots the player; without a weapon or with a melee weapon it hits him. It
  attacks the player when he comes within 35 m, or, with **Chase the player within 100 m**, follows and attacks him
  within 100 m (never into interiors and never teleported). When it kills him, it leaves him alone when he comes back, until
  he stays more than 42 m away for some seconds or attacks it. Without the chase, it gives up when he is more than 60 m away, walks back to
  its place and turns to where it looked. It does not walk while he is more than 120 m away: the ground is not loaded there.
