# Actors and Singleplayer NPCs

[← Documentation Hub](../README.md)

An actor is a character placed on the map. In Multiplayer it is a `CreateActor` (or, in an open.mp project, a
[controllable NPC](../multiplayer/open-mp-npcs.md)); in Singleplayer it is a NPC of the game with a weapon and a role,
and the interface calls it NPC everywhere: the catalog shortcut and the group of the Project tab are **NPCs**, the
button is **Delete NPC**.

- [Actors](#actors)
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
| Speed (delta) | Speed of the animation | 4.1 |
| Time (time, 0 = loop) | Time of the animation | 0 |
| Continuous loop | Plays the animation again and again | On |
| Freeze at the end | Stays in the last frame | Off |
| Lock X / Lock Y | Locks the movement of the animation on the axis | Off |
| Comment / Note (Pawn) | `MP` A comment written next to the actor in the Pawn code | Empty |
| Pawn code for this actor | `MP` The code of the actor, with **Copy** | Closed |

**Export:** `MP` `CreateActor` and `ApplyActorAnimation`. In an open.mp project an actor can become a controllable NPC
(see [open.mp NPCs](../multiplayer/open-mp-npcs.md)); SA-MP projects show that option locked and export the NPCs as
actors.

**Notes:** `SP` a NPC with a weapon uses no animation. `MP` the animation of a NPC of open.mp is used only while it is
stopped or on guard.

## Skin gallery

All 312 skins, with categories and search.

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
| Continuous loop | Loop of the chosen animation | |
| Apply animation | Gives the animation to the actor | |
| Remove animation | Takes the animation off the actor | |
| Download offline package (~320 MB) | Downloads every preview once, in the background; **Cancel** pauses it | |

**Notes:** the animation previews are downloaded (the only use of the internet by the editor); the whole package can be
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
  within 100 m (never into interiors and never teleported).
