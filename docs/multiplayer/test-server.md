# Test on server (test server)

[← Documentation Hub](../README.md)

- [Test the map](#test-the-map)
- [Client of the test](#client-of-the-test)
- [Commands in game](#commands-in-game)

---

## Test the map

Starts a **local test server** (open.mp or SA-MP) with the editor's gamemode and loads the map with textures, texts,
vehicles with their real tuning/paintjobs (`AddVehicleComponent`, `ChangeVehiclePaintjob`), 3D Texts
(`Create3DTextLabel`), Pickups (`CreatePickup`), GangZones (`GangZoneCreate`), TextDraws and progress bars, opening
SA-MP already connected and spawning where the camera is looking. Changes in the map are synchronized with the server.

**Path:** Top menu > Test\
**Modes:** `MP`\
**Since:** 2.0.0

| Option | What it does | Default |
|---|---|---|
| **Where to start** | | |
| On the ground, where the camera is looking | Spawns on the ground (or on the water) at the point the camera looks at | ✓ |
| At the center of the project map | Spawns at the center of the project | |
| On top of the selected object | Spawns on the selected object | |
| Skin | The skin of the player at the spawn (since 4.7.0); **Choose** opens the skin gallery | 0 |
| **Time and weather** | | |
| Time (HH:MM) | Time of the server | 10:00 |
| Weather (0 to 45) | Weather of the server: the number, or its name in the list beside it | 10 |
| **Test server only** | | |
| Game (GTA San Andreas) | The GTA folder of the editor. **Change** picks another one: the project is saved and the editor opens again with it | |
| Client | The SA-MP that opens the game (see [Client of the test](#client-of-the-test)) | |
| Test Server | The folder of the open.mp / SA-MP server. **Browse** picks another one; it is copied to the `test-server` folder of the program, so your server is not changed. Empty, the server of the `test-server` folder is used | |
| Interior (Place in game) | Interior of the spawn | 0 |
| Virtual world (Place in game) | Virtual world of the spawn | 0 |
| Start in fly mode | Starts at the spawn point already in the fly mode (the same as `/fly`); `/fly` leaves it on the spot | Off |
| Everyone walks and runs like CJ | On: everyone walks and runs like CJ. Off: each skin walks and runs its own way, the NPCs too (`use_player_ped_anims` of the server, for every player) | On |
| Start in god mode | Starts with `/god` on: infinite health and the vehicle always repaired | On |
| Use the Streamer plugin (dynamic items) | Loads the Streamer plugin and creates the items as dynamic ones | On |
| Open the game automatically | Opens the game by itself; off, connect SA-MP to the address shown | On |
| Open in a window | The game that the test opens is in a window, in the middle of the screen, as large as fits in it, with a title bar to move, minimize and close it (since 4.9.0). The resolution chosen in the game does not change. Needs `gta_sa.exe` 1.0 US | Off |

| Button | What it does |
|---|---|
| Test in editor | Walks around the map right here in the editor, from the same place to start, with the skin, time and weather above (see [Test in editor](../both-modes/test-in-editor.md)) |
| Test on server | Starts the server with the map and opens the game |
| Stop server | Stops the test server (shown while it runs) |

**Notes:**
- The choices are remembered for the next test, except the interior and the virtual world. The time and the weather
  are the same ones of the View menu and of the Singleplayer test window: changing one changes the others.
- The line under the buttons says that *Test in editor* starts at once but is not the game: what has to be right is
  checked in the game.
- The bottom line shows the server address (`127.0.0.1` and its port) while it runs, and the server log shows under the
  options.
- Without the Streamer plugin the test uses `CreateObject`, which takes up to 1999 objects on open.mp and 999 on SA-MP:
  the window warns how many are left out. With an empty project it warns that you will spawn with the original map only.
- The test gamemode takes what SA-MP and open.mp take: 1999 vehicles, 1000 actors, 1024 3D Texts, 4096 pickups,
  1024 GangZones, 256 TextDraws and 85 progress bars per player and 1000 removed buildings, besides up to 1024 map icons,
  1024 checkpoints and 1000 gates (since 4.5.0; it stopped at 200 to 500 before). What passes them is counted in the server log.
- The window warns when the server or the client cannot be found in the folders, and about the client and server that
  do not go together: the SA-MP 0.3.7 server does not load custom models, the 0.3.DL client does not join the SA-MP 0.3.7
  server, a client that is not 0.3.DL does not download custom models, and the 0.3.7-R1 client may stop showing part of
  the TextDraws and bars when there are many.
- open.mp NPCs: the exported NPC code is compiled by the server's own compiler (`pawno`) and loaded as a side script, so
  what runs in the test is exactly what is exported. The street nodes and the project's recordings go with it (see
  [open.mp NPCs](open-mp-npcs.md)). The street nodes are the game's own `data/Paths/NODES*.DAT`: the test copies them from
  the GTA folder, so the server never downloads them (since 4.5.0; before, without internet, the server stopped for minutes
  trying, the player could not join and the NPCs stood still). Nothing of the game goes with the editor: they always come
  from the GTA folder of the user. When one is missing there too and the NPCs use the streets, the test opens without the
  open.mp NPCs and says which file is missing and in which folder, so the server never stops to download it.
- The test follows the kind of the test server, not the server chosen in the [Export](export.md#code-for-sa-mp) window:
  on a SA-MP server the open.mp NPCs go as standing actors and the TextDraw effects that move the text are left out.
- The test gamemode leaves the open.mp NPCs to their script: they are not put at the spawn point, in god mode or in the
  fly mode (since 4.5.0; with *Start in fly mode* they used to stand still and shoot with no animation).
- The TextDraws, bars and effects start a moment after the player spawns.
- With the game of the last test still open, **Test on server** starts the server with the map as it is now, and that game goes
  back to it by itself, in 10 to 25 seconds (since 4.9.0; before, the editor asked to close the game).
- The AI can also test in the game by itself, out of your sight: see
  [The AI tests in the game](../both-modes/ai-control.md#the-ai-tests-in-the-game). When you start a test of your own, that one ends.
- A test server left open when the editor was closed by force is closed the next time the editor opens.
- The open.mp test server is included and uses UDP port 7777 (Windows Firewall may ask for permission).
- The test gamemode comes in two builds of `samapstudio.pwn`, both compiled by `build.bat`: `samapstudio.amx` for open.mp
  and `samapstudio_samp.amx` for the SA-MP servers (0.3.7 and 0.3.DL), which lack some TextDraw functions of open.mp. The
  test picks the one of the chosen server. When running from source the editor compiles it on the first test (see
  [Running from source](../development/running-from-source.md)).
- The custom models of the open project go to the models folder of the test server (see
  [The folders of the custom models](../getting-started.md#the-folders-of-the-custom-models)).

## Client of the test

**Client of the test** in one list: the SA-MP of the game folder (or the installed one when the folder has none), then the
versions that come with the editor (0.3.7-R1, R2, R3-1, R4-2, R5 and 0.3.DL-R1), the ones added and other GTA folders.

**Path:** Top menu > Test > Client\
**Modes:** `MP`\
**Since:** 4.4.0

| Option | What it does | Default |
|---|---|---|
| Client | The list: the SA-MP of the game folder (or the installed one), then *Other SA-MP versions* and *Other folders* | The SA-MP of the game folder |
| Add version | The samp.dll of another SA-MP version: the editor keeps a copy and opens the game with it | |
| Add folder | Another GTA folder with SA-MP already installed | |

**Notes:** the game opens with the samp.dll of the chosen version, without changing anything in the GTA folder and without
asking for administrator when the SA-MP launcher marked the gta_sa.exe to run as administrator. GTA San Andreas runs only
once: when a game is already open, the test waits a few seconds for it to close (the game of the last test closing) and
otherwise says that the game is already running, without opening another; the open game connects again by itself.

## Commands in game

The commands of the test gamemode. `/help` lists them in the game.

**Modes:** `MP`

| Command | What it does |
|---|---|
| `/fly` | Free camera flight; once more stops it |
| `/map` | Teleports to the center of the map (with the vehicle, or the camera during `/fly`) |
| `/w [weather]` | Sets the weather of the server (0 to 255); without a number, shows the current one. Also `/weather` and `/clima` |
| `/t [hour] [minute]` | Sets the time (`/t 20`, `/t 20 30` or `/t 20:30`); without a number, shows the current one. Also `/time`, `/hora` and `/tempo` |
| `/v [model]` | Creates a vehicle (400 to 611, 411 without a number) and puts you in it |
| `/skin [id]` | Changes the skin of the player (0 to 311, not 74); without a number, shows how to use it and the current skin. The skin stays after `/fly`, `/spawn` and dying; in a vehicle the player stays in the same seat |
| `/anim` | Plays the animations of the actors again. Also `/reanim` and `/animar` |
| `/jetpack` | Gets a jetpack |
| `/spawn` | Goes back to the spawn point |
| `/pos` | Shows the position, angle and interior (also written in the server log) |
| `/som [id]` | Plays a sound with `PlayerPlaySound`. Also `/sound` |
| `/cp` | Teleports to the current checkpoint of the map |
| `/god` | Infinite health and the vehicle always repaired; a vehicle that stays upside down almost stopped for a second is turned upright (not one in the middle of a loop or turning over in the air); once more turns it off |
| `/gravar [name]` | Records a path for the [open.mp NPCs](open-mp-npcs.md#recordings) (on foot or driving, letters, digits and `_` in the name); once more stops |
| `/weapon [id] [ammo]` | Gets a weapon (1 to 46, not 19 to 21; 500 bullets without a number). Also `/arma` |
| `/help` | Lists the commands. Also `/ajuda` and `/comandos` |
| `/race` | Opens the menu of the races of the map: start, join, manage or leave one (see [The race in Multiplayer](../both-modes/races.md#the-race-in-multiplayer)). While you race, the race checkpoints of the map give way to the race's own and come back when it ends (finished, left, cancelled or after a death) |
| `/limite [number]` | Applies one of the [world bounds](../both-modes/areas.md#world-bounds) of the map (the first is 0); without a number, takes them away |
| `/missao`, `/cancelar` | Start and cancel a [sequence](../both-modes/sequences.md) of the map. They are the commands a new sequence has: each one can have its own |

**Notes:** the messages follow the editor language.
