# Map diagnosis

[← Documentation Hub](../README.md)

The editor checks the project while you work and lists what may go wrong in the game, with a fix where it is safe. The
limits follow the chosen server (SA-MP 0.3.7 or open.mp), the Streamer plugin and the client in Multiplayer, and the
Modloader/CLEO mod in Singleplayer.

- [Diagnosis panel](#diagnosis-panel)
- [What is checked](#what-is-checked)
- [Before export and test](#before-export-and-test)
- [Streaming density](#streaming-density)

---

## Diagnosis panel

The list of problems found in the project, in three levels: errors (the item does not work in the game), warnings (it
works badly) and hints (worth a look). The button shows how many errors and warnings there are; the number changes color
when there are only warnings.

**Path:** Top menu > Diagnosis\
**Modes:** `MP` `SP`\
**Since:** 4.5.0

| Option | What it does |
|---|---|
| Errors / Warnings / Hints | Show or hide each level in the list; the number is how many problems of that level there are |
| Check again | Runs every check now |
| Click a problem | Selects its items and moves the camera to them; a TextDraw problem opens the TextDraw editor, and a traffic point problem opens the Traffic tool with the point selected and the camera near it |
| Show the items / Hide the items | The names of the items the problem is about; a click on a name selects that item |
| Fix button | Fixes the problem in one undo step (only on the problems with a safe fix) |
| Mark as OK | Takes the current items of the problem off the list; when all of them are marked, the problem leaves the list. A new item with the same problem brings it back, with only the new items |
| ✓ beside an item name | Marks only that item as OK |
| Turn off | Turns that check off: *In this project* (saved with the project) or *Always* (every project, on this computer) |
| Turn off a level | Turns off a whole level (all the errors, all the warnings or all the hints), *In this project* or *Always*; its button leaves the filters |
| Turned off and marked as OK: … | Opens the list of what was turned off or marked as OK: *Turn on again* brings a level or a check back, *Show again* brings the marked items back |

**Notes:**

- The quick checks run half a second after each change, and the heavy ones (faces on the same plane, material index,
  items below the ground) two seconds after it.
- An item marked as OK stays off the list until *Show again*. A problem without items (a limit, an entrance) marked as OK
  comes back when it changes (its place, or the numbers of its message).
- What is turned off or marked as OK is not counted on the Diagnosis button nor in the summary of the export and test
  windows (nor in the notice of *Test in game* in Singleplayer).
- *Errors / Warnings / Hints* only hide a level from the list for a moment; *Turn off a level* takes it out of the count
  too.
- *Items below the ground* looks at the whole map, not only near the camera: it uses the collision of the game (the
  same one the game uses to hold the items) at the place of every building of the map, without the ones the project
  removes, plus the collision of the project's objects. Custom models count only when they are loaded. While the
  collisions of a place are being read, the line at the bottom says so. An item is below the ground when there is a
  surface right above it and none under its feet, or, however deep it is, a surface above it and nothing at all under it.
- The line at the bottom says what the list was checked for (server, `CreateObject` or `CreateDynamicObject` and the
  client chosen for the test). With the export window open, it follows the Streamer option of that window.

## What is checked

Each check confirms a limit or a behavior of the game, of the server or of the mod; none blocks the export.

**Modes:** `MP` `SP`\
**Since:** 4.5.0

| Problem | Level | Modes | Fix |
|---|---|---|---|
| More objects than `CreateObject` accepts: 999 on SA-MP 0.3.7, 1999 on open.mp (ids start at 1) | Error | `MP` | |
| Objects an open.mp NPC stands on (they stay on the server) over the same limit | Error | `MP` | |
| More vehicles (1999), actors (1000), gang zones (1024), TextDraws (2048), player TextDraws (256), progress bars (85) and, without the Streamer plugin, 3D texts (1024) and pickups (4096) than the server accepts | Error | `MP` | |
| More than 51 actors: the client shows at most 51 at the same time | Hint | `MP` | |
| More than 100 map icons without the Streamer plugin (the rest are left out of the code) | Warning | `MP` | |
| More than one checkpoint or race checkpoint without the Streamer plugin: each player sees only one at a time | Warning | `MP` | |
| TextDraws with the 0.3.7-R1 client chosen for the test | Hint | `MP` | |
| More peds than the chosen behavior allows | Error | `SP` | |
| Messages with letters the game does not have, or too long for the game's text box | Warning | `SP` | |
| Items with a model that exists neither in the game nor in the custom models | Error | `MP` `SP` | Back to the previous model |
| Custom models whose files are missing | Warning | `MP` `SP` | |
| Objects of a model the game makes explode when hit (from `object.dat`) | Hint | `MP` `SP` | |
| Objects of a model without collision: the player goes through them (see [Collision view](collision-view.md)) | Hint | `MP` `SP` | |
| Items outside the game map (from -3000 to 3000) | Hint | `MP` `SP` | |
| Exact copies of another item, in the same place and with the same rotation | Warning | `MP` `SP` | Delete the copies (only the copies nothing else refers to) |
| Texts on objects with more than 2048 letters | Error | `MP` | |
| TextDraws with more than 1024 letters | Error | `MP` | |
| TextDraws with color codes after letter 255, or with an odd number of `~` (both may crash the player's game) | Warning | `MP` | |
| Texts with a broken `{RRGGBB}` color code | Warning | `MP` | |
| Texts with letters ANSI does not have, when the export is saved in ANSI and in the test (the test server reads ANSI) | Warning | `MP` | |
| The last race checkpoint has no next point and is not a finish | Hint | `MP` | Make it a finish |
| Gates with the open position equal to the closed one | Warning | `MP` `SP` | |
| open.mp NPCs in recording mode without a recording, with a recording that is not in the project, or with a path of fewer than two points | Error / Warning | `MP` | |
| Two projects that export the same functions (`Map_<name>_Load`), so they do not compile in the same gamemode | Hint | `MP` | |
| Objects with faces on the same plane as another object (they flicker) | Warning | `MP` `SP` | Separate the faces (1 cm), as in [Faces on the same plane](editing.md#faces-on-the-same-plane) |
| Material changes on an index the model does not have | Warning | `MP` `SP` | Remove these changes |
| Vehicles, actors and pickups below the ground (hidden, or they fall in the game) | Warning | `MP` `SP` | Raise to the ground |
| Items hidden in the map list (the game shows every item) | Hint | `MP` `SP` | |
| Races with fewer than two points (they are left out), and circuits with only two points (they run once, without laps) | Warning / Hint | `MP` `SP` | |
| Races with letters in the name the game does not show (the chat shows "Race" and a number) | Hint | `MP` | |
| Races whose starts are less than 3 m apart (both begin together) | Warning | `SP` | |
| Races with a vehicle the mod does not give, a train or a trailer (the player races in the vehicle they are in) | Hint | `SP` | |
| Files changed by the project and by another mod of the game, when the copy of the other mod wins | Warning | `SP` | Give priority to the mods of the editor (asks before writing in `modloader.ini`) |
| Map files of the installed project that lost their place to the ones of another mod (install the project again) | Warning | `SP` | |
| Files changed by the project and by a mod that is hidden in the editor | Warning | `SP` | Show the mod |
| Models of a mod that is missing or off, and IDs that became another model | Error | `SP` | |
| Models of a mod that is hidden in the editor | Hint | `SP` | Show the mod |
| Models of other mods in use (whoever installs the mod needs them) | Hint | `SP` | |
| IDs of the installed mod of the project, or of a SA-MP model in it, that another mod uses too | Error | `SP` | |
| IDs two mods of the game use for different models | Warning | `SP` | |
| Traffic points off the surface, or with no surface nearby | Warning | `SP` | Put on the surface (the ones off the surface) |
| Traffic points with no street, one-way streets that end with no way out, stretches of street longer than 250 m | Warning | `SP` | |
| Streets apart from the ones of the game and streets with a dead end | Hint | `SP` | |
| More new models than the original game has room for, with the ones of the other mods and no limit adjuster in the game: says which limits were passed and links to Open Limit Adjuster (see [Limit of new models](../singleplayer/modloader-mod.md#what-the-game-needs)) | Error | `SP` | |
| Regions with more streets than the game takes, and streets made over other traffic files | Error | `SP` | |
| More water than even the script of the mod can put in the game (16000 corners, 4000 rectangles, 4000 triangles or 12000 pieces by region) | Error | `SP` | |
| Water of the game changed or deleted in the project that this game folder does not have in its `water.dat` | Warning | `SP` | |
| Deep water above another water, and water at the border of the map with another level | Hint | `SP` | |
| Entrances with a side still to be set (they are left out of the export, of the test server and of the mod) | Warning | `MP` `SP` | |
| Entrances where the player lands inside the marker of another one, in the same interior and world (they may be taken again) | Warning | `MP` | |
| Entrances with a 3D text with letters the game does not show (the text comes out empty) | Warning | `MP` | |
| TextDraws entirely out of the 640 × 448 screen | Warning | `MP` | |
| Places with more objects in reach than the Streamer plugin shows at a time (see [Streaming density](#streaming-density)) | Warning | `MP` | |
| Objects with the stream distance shorter or longer than the draw distance (Streamer plugin) | Hint | `MP` | Stream equal to the draw distance |

**Notes:** the limits are the same ones the export warns about in a comment at the top of the code (see
[Export](../multiplayer/export.md)).

## Before export and test

The export and test windows show a summary of the diagnosis at the top, without stopping anything.

**Path:** Top menu > Export\
**Path:** Top menu > Test\
**Modes:** `MP` `SP`\
**Since:** 4.5.0

| Option | What it does |
|---|---|
| Map diagnosis: … | How many errors, warnings and hints the project has, checked for the options of that window |
| See the list | Closes the window and opens the Diagnosis panel |

**Notes:** in Singleplayer, *Test in game* shows the summary in a short message at the bottom of the screen.

## Streaming density

Colored squares over the map show how many objects of the project a player has nearby in each place, compared with what
one player can have. Orange dots mark the objects whose stream distance should be adjusted.

**Path:** Top menu > View > Show streaming density\
**Modes:** `MP`\
**Since:** 4.5.0

| Color | Objects in reach, against the limit |
|---|---|
| Green | Less than half |
| Yellow | Half to 80% |
| Orange | 80% to the limit |
| Red | Over the limit: the farthest objects do not show |

| Option | What it does |
|---|---|
| Limit | With the Streamer plugin: 500 objects per player, each counted within its stream distance (300 m when it is not set). Without it: the `CreateObject` limit of the server, each object counted within its draw distance |
| Here | Objects in reach where the camera is |
| Worst place | The place with the most objects in reach; **Go** moves the camera there |
| Objects with the stream distance to adjust | How many orange dots there are |

**Notes:**

- With the Streamer plugin an object is created when the player comes within its stream distance and is seen up to its
  draw distance (0 means the model's own distance). A stream distance shorter than the draw distance makes it appear
  late; a longer one takes a place of the 500 before it can be seen. The fix in the
  [Diagnosis panel](#diagnosis-panel) sets the stream distance equal to the draw distance.
- The Streamer option is the one of the export window (see [Export](../multiplayer/export.md)). The option is
  remembered.
