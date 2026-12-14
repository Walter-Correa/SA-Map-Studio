# Races

[← Documentation Hub](../README.md)

- [Races](#races)
- [Points of a race](#points-of-a-race)
- [Along the roads](#along-the-roads)
- [Starting grid](#starting-grid)
- [Collision between vehicles](#collision-between-vehicles)
- [Duration](#duration)
- [During the race](#during-the-race)
- [End of the race](#end-of-the-race)
- [Prizes](#prizes)
- [Preview](#preview)
- [The race in Multiplayer](#the-race-in-multiplayer)
- [The race in Singleplayer](#the-race-in-singleplayer)

---

## Races

A race is a route of race checkpoints that chain by themselves: each point points to the next one, the first point is the
start and the last one the finish. A sprint goes from the start to the last point; a circuit goes around the points and
each lap ends at the start, for the number of laps chosen. On the map the route shows as a dashed yellow line, with the
slots of the starting grid behind the start. A race is on land, in the air or on the water: the category changes how the
points are placed and how the preview runs.

**Path:** Top menu > Races\
**Modes:** `MP` `SP`\
**Since:** 4.5.0

| Option | What it does | Default |
|---|---|---|
| New race | Shows the form of a new race, with its name and its category, and **Create race** (or **Cancel**) | |
| Name | The name of the race (up to 40 letters), shown in the messages of the game. A race always has one: with the name erased, the default name comes back | `Race 1`, `Race 2`... |
| Category | **Land**: the points can be made along the roads and the preview vehicle follows the roads. **Air**: the points are rings in the air (see [Points of a race](#points-of-a-race)). **Sea**: the points stay on the surface of the water. Air and sea races do not follow the roads. It is picked only when the race is created: after that the window shows it, and it never changes | Land |
| Type | **Sprint** (from the start to the last point) or **Circuit (with laps)** | Sprint |
| Laps | Circuit: how many laps (1 to 99) | 3 |
| Points | The points of the race, in order (see [Points of a race](#points-of-a-race)) | |
| Add by clicking on the map | Closes the window and shows a bar at the top of the map with the number of the next point: each click on the map (not a drag, not the gizmo) adds a point at the end, with the size of the new points (see [Points of a race](#points-of-a-race)). A click on an item of the project, such as a point already made, selects it to move or edit as usual. **Done**, `Esc` or `Enter` ends and the window opens again | |
| Add on the radar map | Shows the bar at the top and opens the [map of San Andreas](map-and-camera.md#pick-on-the-map) with the points of the race already made (the start and the finish marked, the others numbered): each click on the map adds a point and the map stays open. In a race on land or in the air, a click on a street puts the point in the middle of it; a click anywhere else puts it exactly there. Closing it goes back to the bar | |
| Add in front of the camera | Adds a point at the end, in front of the camera (on the ground; in an air race, where it is in the air) | |
| Along the roads / Make points | Points made by the editor between a start and a finish: along the roads on land, through the air, over the water (see [Along the roads](#along-the-roads)) | |
| Starting grid | Where the racers start, the vehicle and, `SP`, the rivals (see [Starting grid](#starting-grid)) | |
| Collision between vehicles | `MP` The vehicles of the racers pass through each other (see [Collision between vehicles](#collision-between-vehicles)) | |
| Duration | How long the race lasts and the final deadline (see [Duration](#duration)) | |
| End of the race | Whether the racers go back to the start at the end (see [End of the race](#end-of-the-race)) | |
| Prizes | What the first places get (see [Prizes](#prizes)) | |
| Camera preview / Vehicle preview | Runs the route (see [Preview](#preview)) | |
| Test in game | `MP` Opens the [Test the map in game](../multiplayer/test-server.md#test-the-map-in-game) window. `SP` The same as [Test in game](../singleplayer/modloader-mod.md#test-in-game) at the top: installs the mod when needed and opens the game | |
| Go to the start / Go to the finish | Closes the window and takes the camera to the start (from behind it, with the grid, looking along the race) or to the finish (as the racers reach it). In a circuit there is one button, **Go to the start and finish** | |
| Export > Save filterscript / Save include | `MP` Saves the races of the project as a filterscript or as an include, in the export folder | |
| Export > Copy filterscript / Copy include | `MP` Copies that code | |
| Delete race | Deletes the race and its points, after a confirmation | |

**Export:** `MP` all the races of the project go into one script, apart from the map: a filterscript (`loadfs`) or an
include that hooks the callbacks by itself (`#include` in the gamemode, after `<open.mp>` or `<a_samp>`). It compiles
without warnings with both and needs no plugin. The points of the races are not exported as ordinary checkpoints of the
map. `SP` each race is a CLEO script of the mod, named after the race, in the folder `races` (see [Modloader mod](../singleplayer/modloader-mod.md)),
and the game keeps its records beside it (see [The records of a race](#the-records-of-a-race)).

**Notes:**
- A circuit needs 3 points at least: with fewer, it runs as a sprint.
- A race needs 2 points at least to be exported.
- Undo and redo work on every change of a race and of its points.
- The number fields have arrows to step them up and down (one undo step for each click), besides the keyboard.

## Points of a race

The points are race checkpoints of the project: they can be moved, duplicated and deleted on the map like any checkpoint,
and the race keeps them in order. The kind of each point (arrow, finish flag, ring in the air) follows its place in the
route by itself: when a point is added, deleted, moved or changes place, the arrow of the one before it turns to the next
point at once, and the last one becomes the finish.

**Path:** Top menu > Races > Points\
**Path:** Select a race point > Right panel > Race\
**Modes:** `MP` `SP`\
**Since:** 4.5.0

| Option | What it does | Default |
|---|---|---|
| Start and finish / Start / Finish / number | The place of the point in the route. In a circuit the start is also the finish line | |
| Size | The size of the point (1 to 100), with arrows; the right panel has the same field | Size of new points |
| Type of the point | **Automatic**, **Ground**, **Water** or **Air** (see [Ground, water and air](#ground-water-and-air)). The same field is in the right panel | Automatic (Air in an air race) |
| Up / Down | Moves the point one place earlier or later in the route | |
| Insert a point after this one | Adds a point halfway to the next one, on the ground or the water there | |
| Select on the map | Selects the point and takes the camera to it | |
| Delete | Deletes the point; the others keep their order | |
| Size of new points | The size of each point made from now on: picked on the map, in front of the camera, inserted or made by the editor (1 to 100). Each point keeps its own size | 8 (10 in a race in the air) |
| Use on all points | Gives the size of new points to all the points of the race, in one undo step | |
| Insert point after | (right panel) The same as above, for the selected point | |
| Open race | (right panel) Opens the window of the race of the point | |

**Category:** in a **land** race a point picked on the map goes on the ground, or on the surface of the water when the click
is on the water.
In an **air** race a new point is a ring (**Air**), and a point picked on the map goes 25 m above the ground or the water
there (the higher of the two: the sea, a river, a lake).
In a **sea** race only the water takes points: a click on the water of the 3D map puts the point exactly where it was
clicked, on the surface of the water; on the radar map, the colors of the map tell the water from the land. A click on the
land, or on a structure over the water (a pier, a quay, a runway), is refused with a warning.

### Ground, water and air

| Type | What the point is |
|---|---|
| Automatic | The editor looks at what is under the point, and the list shows the result (**Automatic (ground)**, **Automatic (water)** or **Automatic (air)**): more than 6 m above the ground or the water it is in the air; lower than that it is on the water where the water covers the bottom by more than half a meter, else on the ground. A pier, a bridge or another structure over the water counts as the ground. Where the map is not loaded yet, the point waits for the map to load there |
| Ground | A cylinder on the ground. Picking it takes the point to the ground under it or, over the water, up to the pier or the bridge that is there. Where there is only water, a warning says so and nothing changes |
| Water | A cylinder on the surface of the water. Picking it takes the point to that surface (also under a bridge or a pier). Where there is no water, a warning says so and nothing changes |
| Air | A ring in the air. Picking it takes a low point up until the whole ring is over the ground or the water (25 m up in an air race) |

In the game, ground and water points are the same marker; only the air ones are rings. A race on the water has only
**Automatic**, **Water** and **Air**: it has no ground points. Going back to **Automatic** takes a low ring down to what is
under it. The type and the height change in one undo step.

In the map list, the points of a race show the name of the race, the place in it and the type: *Race 1 · Finish (Water)*.

## Along the roads

The points can be made by the editor along the roads of the game (the vehicle paths of the game, the same ones its traffic
uses), by the best way, without going against a one-way road unless there is no other way. Only a race on land follows
the roads: in the air and on the water this part of the window is **Make points**, without the option to follow the roads.

The points go in the middle of the road. Each crossing where the way turns and each sharp bend (35 degrees or more) gets
one point only, in its middle (the middle of the crossing); a long gentle bend gets a point only where the line between two
points (where the arrow of the checkpoint points) would leave the road. On the straight stretches the points are spread
evenly, about the distance chosen apart. Two points are never much closer than 12 to 30 m (it depends on the distance
chosen), but for two corners close together.

**In the air** the points go straight from the start to the finish (a circuit goes out on the right of that line and comes
back on its left), about the distance chosen apart, each one at least 25 m above what is under it. The line from each point
to the next passes at least 12 m above the ground, the roofs and the trees under it and beside it (8 m to each side): where
a tall building is in the way, the point goes round it when that costs less than going over it, else the points go up. The
line never climbs or dives more steeply than 2 m in 5. The start and the finish stay where they were picked, unless that is
too low for the line out of them.

**On the water** the start and the finish must be on the water. The way goes over the water only, with at least 6 m of
water on each side, round the land and the structures over the water: no point is on them and no line between two points
crosses them. It passes under a bridge only with at least 5 m of room over the water. Straight where it can, else by the
shortest way around. Each corner of that way gets a point, and the straight stretches get points about the distance
chosen apart. A circuit goes out on one side and comes back on the other where the water allows it.

**Path:** Top menu > Races > Along the roads\
**Modes:** `MP` `SP`\
**Since:** 4.5.0

| Option | What it does | Default |
|---|---|---|
| When adding by clicking on the map, follow the roads from the last point | With it on, each click of **Add by clicking on the map** makes the points along the roads from the last point to the place clicked, in one undo step. The bar at the top has the same option (**Along the roads**). Each race keeps its own choice, and changing it is an undo step | On |
| Distance between the points (m) | From 20 to 500 m, in the three categories: on land on the straight stretches (the corners and bends get their own points), in the air and on the water between all the points | 80 |
| Make from start to finish along the roads | Sprint, with 2 points or more: after a confirmation, the points of the race become the ones of the best way between its start (the first point) and its finish (the last one), with the window open (it says when it is looking for the way). In the air and on the water: **Make from start to finish** | |
| Make the lap along the roads | Circuit, with 2 points or more: the same, from the start out to the point of the race farthest from it and back to the start by the best way. In the air and on the water: **Make the lap** | |
| Mark the start and the finish on the map | Sprint: closes the window (after a confirmation, when the race has points); click the start and then the finish on the 3D map or on the radar map, and the points are made between them. A start or a finish clicked on a street goes to the middle of it, on the side of the road clicked (the other side of the same avenue only when the way would go more than 300 m round otherwise). On land, a start clicked a few meters off the road goes to the middle of the road too; in the air, a place off the streets is kept exactly where it was clicked. The start clicked shows as a green post on the 3D map until the finish is clicked; a click on a point of the race takes its place. With fewer than 2 points this is the only way to make them | |
| Mark the start and the farthest point on the map | Circuit: the same, clicking the start and then the farthest point of the lap | |
| Radar map | (bar at the top) Opens the [map of San Andreas](map-and-camera.md#pick-on-the-map), with the points of the race, to pick the points there instead of on the 3D map; it stays open for the next click | |

**Notes:**
- Making the whole route replaces the points the race had, after a confirmation; undo brings them back.
- On land it needs the path files of the game (`data\Paths\NODES*.DAT`), read from the GTA folder or from the test server.
- In the air and on the water the editor reads the map where it is loaded, within the view distance of the camera. Farther
  away it goes by the size of the objects of the game there, which is higher than the real top more often than lower (the
  air points may go higher than needed), and a warning says so: check the points there, or bring the camera nearer and make
  them again. On the water it also goes by the radar map of the game, so the way does not cross the land there either.

## Starting grid

**Path:** Top menu > Races > Starting grid\
**Modes:** `MP` `SP`\
**Since:** 4.5.0

| Option | What it does | Default |
|---|---|---|
| Slots | `MP` How many racers fit (1 to 20). The first row is 6 m behind the start, facing the second point | 8 |
| Rivals (NPCs) | `SP` How many rivals race against the player (0 to 19; 0 = the player races alone). The grid gets one slot for each of them | 0 |
| Rival level | `SP` With rivals: how hard they race, from **1 - Amateur** (the easiest) through **2 - Intermediate**, **3 - Skilled** and **4 - Experienced** to **5 - Professional** (the hardest, who see the bends and crossings coming and brake before them) | 3 - Skilled |
| Side by side | Slots in each row (1 to 4), 4.5 m apart, or the width of the vehicle of the race and 1.5 m more when it is wider (the wings of a plane, the rotor of a helicopter) (`SP` with rivals) | 2 |
| Distance between rows (m) | From 3 to 30 m; never less than the length of the vehicle of the race and 1.5 m, and the first row goes further back for a long one (`SP` with rivals) | 8 |
| Vehicle | The vehicle each racer gets at his slot, picked by name (with the model) from the ones of the category: cars and bikes on land, planes and helicopters in the air, boats on the water (the Vortex on land and on water). Trains, carriages, trailers and remote-control vehicles are not on the list. With **None**, each one races in what he is driving, or on foot (`MP` in an air race each one gets a Stuntplane, in a sea race a Squalo) | None |
| Virtual world | `MP` The virtual world of the race | 0 |
| Vehicles with nitro | Land races: `MP` the vehicle of each racer gets nitro; `SP` the vehicle of the player gets nitro, and the rivals use nitro by their level | Off |

The slots are on the ground: on land the ground near the height of the start; in an **air** race the first surface under the start, however high it is (the ground or the roof of a building; over the sea, the water), so the racers take off from there; in a **sea** race the surface of the water. The size of the vehicle comes from the vehicle of the race or, with none, the one an air race (Stuntplane) or a sea race (Squalo) gives. The slots drawn on the map have the size of that vehicle.

`SP` alone, the start is a single slot 6 m behind the first point, in the middle; with rivals, the grid has the player and
one slot for each rival.

## Collision between vehicles

**Path:** Top menu > Races > Collision between vehicles\
**Modes:** `MP`\
**Since:** 4.5.0

| Option | What it does | Default |
|---|---|---|
| No collision after the start (seconds) | For these seconds after the start, the vehicles of the racers pass through each other, so nobody crashes at the start (0 to 60; 0 = never) | 0 |
| No collision in the whole race | The vehicles of the racers pass through each other from the start to the end (the seconds above are not used) | Off |

Only the racers lose the collision: their vehicles pass through the vehicles that other players are driving. They get it
back when the seconds are over (the chat tells them), when the race ends or when they leave it. Up to the start, the
manager can change both options in `/race` (see [The race in Multiplayer](#the-race-in-multiplayer)).

## Duration

**Path:** Top menu > Races > Duration\
**Modes:** `MP` `SP`\
**Since:** 4.5.0

| Option | What it does | Default |
|---|---|---|
| Wait before the start | `MP` Minutes and seconds (up to 10:00): when someone starts the race with `/race`, the players have this time to join before the start | 0:30 |
| Duration of the race (0 = no limit) | Minutes and seconds (up to 99:59). When the time is up, the race ends: whoever did not finish gets no result (in `SP`, no result and no prize) | 0:00 |
| Time without progress (seconds, 0 = never cancels) | `SP` When the player goes this long (up to 600 seconds) without passing a point or getting closer to the next one, the race is cancelled, with no result and no prize | 60 |
| Finishers that start the final deadline | `MP` How many racers have to finish for the final deadline to start (1 to the number of slots) | 1 |
| Final deadline for the others | `MP` The time the others have to finish after that; at 0:00 the race ends right there | 1:00 |

The time left shows on the screen of the racers while the race has an end set.

## During the race

**Path:** Top menu > Races > During the race\
**Modes:** `MP` `SP`\
**Since:** 4.5.0

| Option | What it does | Default |
|---|---|---|
| Presentation with the camera before the countdown | Before the countdown, 7 seconds of camera going past the vehicles of the starting grid, until it comes up behind the vehicle of the player. Off, the race goes straight to the countdown | On |
| God mode (no damage) | `MP` The racer and the racer's vehicle take no damage in the race. `SP` The player, the rivals and their vehicles take no damage in the race | Off |
| Traffic in the race | `SP` **Normal traffic** or **No traffic**: the streets are without the cars of the game | Normal traffic |
| Wanted stars | `SP` The wanted level of the player in the race (0 to 6, with arrows): with stars, the police chase the player and, with 2 or more, the rivals too (on land and on the water) | 0 |

`SP` the traffic and the wanted level go back to normal at the end of the race. How each mode shows the presentation and
keeps the racers from damage: [The race in Multiplayer](#the-race-in-multiplayer) and
[The race in Singleplayer](#the-race-in-singleplayer).

## End of the race

**Path:** Top menu > Races > End of the race\
**Modes:** `MP` `SP`\
**Since:** 4.5.0

| Option | What it does | Default |
|---|---|---|
| Go back to the start when finished | `MP` When the race ends, each racer goes back to the start. `SP` The player goes back to the slot right behind the one the race started from, outside the marker that starts the race, so it does not start again by accident | On |

## Prizes

**Path:** Top menu > Races > Prizes\
**Modes:** `MP` `SP`\
**Since:** 4.5.0

| Option | What it does | Default |
|---|---|---|
| Prize for place N | Adds the prize of the next place, up to the number of slots (`SP` with rivals, up to the player plus the rivals; with no rivals there is one prize, for finishing the race). The trash button takes the last one away | |
| Money | The money the racer gets | 0 |
| Score | `MP` Added to the score of the player | 0 |
| Health | Added to the health, up to 100 (`SP` up to the max health of the player) | 0 |
| Armour | Added to the armour, up to 100 | 0 |
| Weapon | A weapon of the game, with its **Ammo** (1 to 9999) when it has ammunition | None |

`MP` each racer gets the prize of his place as he crosses the finish, and the chat tells what it was. `SP` the player
gets the prize of his place (**When the race is finished**) when he crosses the finish in time: alone, the prize of the
first place; with rivals, the prize of the place he finished in (1 + the rivals that finished before him). A box at the
top tells what it was.

## Preview

**Path:** Top menu > Races > Camera preview\
**Path:** Top menu > Races > Vehicle preview\
**Modes:** `MP` `SP`\
**Since:** 4.5.0

| Option | What it does | Default |
|---|---|---|
| Camera preview | Flies the camera along the way of the race, 5 m above it (2 m in an air race), from behind the start to the finish (one lap in a circuit) | |
| Vehicle preview | A vehicle runs the way of the race and slows down into the turns. It starts behind the start, as far back as the first slot of the starting grid, on the line of the first meters of the way, so it goes straight into it without turning to line up. The vehicle is the one of the race or, when the race has none, a sports car (land), a stunt plane (air) or a speedboat (sea). It is not an item of the project: it cannot be selected and it is not saved | |
| Camera | (bar at the bottom, vehicle preview) **Behind**, **Hood**, **Side**, **From above** or **Cinematic** (still cameras beside the way, one after the other). The one in use is highlighted and is kept for the next preview | Behind |
| Speed | (bar at the bottom) **−** and **+** (or the keys `-` and `+`) make the preview slower or faster: 0.25×, 0.5×, 0.75×, 1×, 1.5×, 2×, 3× or 4× the speed it picks by itself. The bar shows the speed picked and how fast it goes now (km/h). The one picked is kept for the next preview | 1× |
| Stop the preview | (bar at the bottom) Stops it | |

The way of the preview starts at the first slot of the starting grid (where the vehicles start; at the start itself when
the grid has no slots) and passes through the middle of every point. A land race goes along the roads between its points,
in the middle of the road (straight where a point is more than 12 m off the roads, or where the roads go a long way round);
an air or sea race goes straight from one point to the next. The way turns only within a few meters of each corner (3 m on
land, 8 m on the water, 15 m in the air), through the corner itself. A ground vehicle keeps its four wheels on the ground,
tilting with it up and down the hills and to the sides; a boat sails on the surface of the water; a plane banks into the
turns.

Both need 2 points at least. `Esc`, a click on the map or **Stop the preview** stops it; at the end the camera goes back to where it was and the
window of the races opens again on the same race.

## The race in Multiplayer

**Modes:** `MP`\
**Since:** 4.5.0

When the map has races, each player gets a line in the chat on how to use them when he spawns for the first time. In the
game everything goes through `/race`, a menu of dialogs:

| Dialog | What it shows and does |
|---|---|
| The list | Each race with its category (land, air or sea), its state (**Stopped**, **Waiting for the start** with the seconds left, **Starting** or **Running**) and the free slots. With only one race, `/race` opens it right away |
| The race | The type and laps, the points, the vehicle, the slots, the prize of each place, the duration, how it ends, the collision between vehicles, the nitro (land races), the way back to the start at the end, the presentation with the camera, the god mode, the record (`mm:ss.mmm`), the manager and the state, with the actions under them |
| Start and join / Start without racing | A stopped race: whoever starts it becomes its manager until it ends or is cancelled, and chooses the wait before the start (0 to 600 seconds; empty = the **Wait before the start** of [Duration](#duration)). The chat tells everyone `The race X starts in N seconds. Type /race to join.` right then and at 5 min, 2 min, 1 min, 30 s and 10 s |
| Join the race / Leave the race | While the race waits for the start, has a free slot and the player is in no other race. The player goes to the first free slot of the grid, in the race vehicle (beside it until the vehicle reaches his game), and he is not frozen while he waits |
| Manage the race | Only for the manager: **Start now**, **Cancel the race** (who is in it leaves with no result and no prize) and, up to the start, the wait, the laps, the vehicle, the virtual world, the duration, the finishers that start the final deadline, the final deadline, the collision between vehicles (**No collision after the start (seconds)** and **No collision in the whole race**), **Vehicles with nitro** (land races), **Go back to the start when finished**, **Presentation with the camera before the countdown**, **God mode (no damage)** and the prize of each place. The points and the grid do not change. When the race ends or is cancelled, it goes back to the settings of the project |

1. At the end of the wait the racers go to their slots and the countdown `3`, `2`, `1`, `Go!` begins. Up to `Go!` each
   vehicle waits with the engine off (one pushed out of its slot goes back to it) and a racer on foot is frozen; at `Go!`
   the engines start and they are free. When nobody joined, the race is cancelled; a full grid starts right away. With
   **Vehicles with nitro** (land races), the vehicle of each racer gets nitro (component 1010) when he goes to his slot; only cars take
   it (not bikes, motorbikes or the quad), and a player's own vehicle loses it again when he leaves the race.
   With **Presentation with the camera before the countdown** (on by default), the countdown waits 7 seconds while the
   camera of each racer moves over the grid: from high up in front of it, from one side to the other; close to the ground
   in front of the first row, along the fronts of the vehicles; and down from above and behind to the place of the normal
   camera, behind the racer's own vehicle, where the normal camera comes back at `3`. The moves follow the size of the
   grid and of the vehicles (land, air and sea) and stay over the track, in front of and behind the grid, away from the
   sides where buildings may stand. Off, the countdown starts right away. With **God mode (no damage)**, from the slot to
   the end each racer has infinite health, and the racer's vehicle keeps its health (far above the normal 1000) and its
   bodywork (panels, doors, lights and tyres come back after each hit). At the end, when the race is cancelled, or when the
   racer leaves it or dies, god mode stops: the racer's health and the health of the racer's own vehicle go back to what they were.
2. The race checkpoints show one at a time. On the right of the screen, TextDraws show the place of the racer, the lap
   (circuit), the point, the progress in percent (the points passed and the way to the next one), the time, the best
   lap (circuit) and the time left (when the race has an end set).
3. Each racer who crosses the finish gets his place, his time and his prize. When the racers set in
   [Duration](#duration) have finished, the others have the final deadline; when the duration is up, the race ends too.
   Then every racer gets the result in the chat (place, time and best lap), and the race is stopped again. With
   **Go back to the start when finished** (on by default), every racer, finished or not, goes back to his slot of the grid: on
   foot when the vehicle was the race's, in his own vehicle when he drove it there. Off, each one stays where he is. A
   race cancelled after the start does the same; a racer who leaves it or dies does not go back.

The times are counted in milliseconds and shown as `mm:ss.mmm`; at the same time, whoever crossed first wins. The fastest
time of each race since the server started is its record (only with the laps set in the project: a race with other laps
does not count): the chat tells who beats it. A player who dies or leaves the
server is out of the race; when the manager leaves, the race goes on without one (a race that waits for the start with
nobody in it is cancelled). At the top of the script, `MSRC_COLOR` changes the color of the messages and `MSRC_DIALOG`
the first of the 9 dialog IDs the races use (change it when the gamemode already uses them). In the
[test server](../multiplayer/test-server.md) `/race` already works.

## The race in Singleplayer

**Modes:** `SP`\
**Since:** 4.5.0

The start is a marker at the slot of the grid; on the radar and on the map of the menu it has the race icon of the game
(the checkered flag), which, like the game's icons, does not show while the player is in an interior. The marker shows
when the player is within 150 m. The player goes into it on foot or driving (with the race vehicle, the player gets a new
one there, and the vehicle the player came in waits two rows behind the last one of the grid, with an empty row between); the camera goes straight behind the vehicle,
without passing through it. With **Presentation with the camera before the countdown**, the screen gets the black bands
of the game's cutscenes and the camera makes three moves in 7 seconds: from high in front of the grid down to its side,
low along the side of the grid, then from in front of the player's vehicle round its side to behind it, where the game's
camera takes over. Each move goes on the side where no building or wall is in the way of the camera (or from above, when
both sides are blocked), so it works on land, on the water, in the air, with a small or a large grid and between
buildings. The key that gets in and out of a vehicle skips it. From the moment the player goes into the start until the go,
the player's vehicle and the rivals' are held in their slots, lined up with them: they settle on the ground (also on a
slope) or on the water for a second, and then no key, knock or wave moves them. Then the player goes
through the race checkpoints one at a time, each one with its spot on the radar. On the right of the screen, one under the other like in Multiplayer (the races of the game
show theirs on the right too), go the place (with rivals), the lap, the point (`Point 3/12`), the progress in percent
(`Progress 45%`: the points passed), the time (with milliseconds), the best lap and the time left (when the race has a
duration), in the shape of the game's own text; each digit of a time has a place of its own, so the time does not shake
while it runs. This text hides with the rest of the game's HUD. At the end, the place, the time of the race and the best
lap stay there for 6 seconds, with the best time there was before it (see [The records of a race](#the-records-of-a-race)), and the prize shows at the top. When the duration is up, the race ends without a result.
When the player goes too long without passing a point or getting closer to the next one (the seconds set in the race,
60 in a new one; 0 = never), the race is called off without a result.

With **Vehicles with nitro** (land races), the player's car gets nitro (not a bike). With **Go back to the start when
finished** on, once the race is over (finished, called off or out of time) the screen goes dark and the player is put in
the slot right behind the one the race started from, out of its marker: in the vehicle the player is in or, when the race
gave a new one, in the vehicle the player came in (on foot when there is none). The vehicle the race gave is removed. With
it off, that vehicle stays in the game while the player is in it, and goes away like the game's own vehicles once the
player leaves it.

During the race, with **God mode**, the player takes no damage (bullets, fire, explosions, crashes and falls, fists) and
does not drown, and neither do the player's vehicle (also any other one the player gets into), the rivals and their
vehicles. With **Traffic in the race** set to **No traffic**, the game puts no cars in the streets (the ones already there drive
on until they are out of sight). With **Wanted stars**, the police chase the player from the go, also in a race
without traffic; when the player shakes them off, the stars come back, and they go at the finish. With rivals, on land and on
the water, the police go after everybody in the race (see [The police and the rivals](#the-police-and-the-rivals)). All of it goes back to normal when the race ends, also when it is
called off or the player dies.

With **Rivals (NPCs)** (see [Starting grid](#starting-grid)), the rivals appear on the other slots of the grid when the
player goes into the start, each one in the same vehicle as the player (the race vehicle, or, when the race has none, the
model the player came in; on foot or in a train, the player races alone) and each vehicle with a different person of the
game at the wheel. At the go they race through the same points, overtaking and without stopping at the lights, and they
never wait for the player. A car or bike that gets stuck or turns over is put back on the road by the game when the player
does not see it, and a rival that stands still for a while, or that passes no point for a long while (it missed a turn),
is put back at the last point it passed, again only where the player does not see it. Like the rivals of the game's own
races, they are hard to wreck and their tyres do not burst. A rival put back on a point races on from there at once, faster
for higher levels. With nitro, the rivals' cars get it too, bigger for higher
levels.

Far from the player the rivals keep racing: like the game's own races, they do not wait for the ground around them to
load. A rival 3 points or more behind the player, where the player sees neither it nor its point, is moved up to that
point and races on from there, like the game does with its own racers. Off the roads, where the game has not loaded the
ground far from the player, a car may fall through it and go on under it; it is put back on its point once it is near the
player.

After the finish, each rival goes to its own place on the way past the finish, side by side in rows, in the order they
finished: never inside the finish checkpoint or on top of another one. A car or boat drives there slowly and stops (a boat is anchored there), a
helicopter waits in the air over its place, and a plane flies around it, higher for each place. Boats go straight to
each point. Helicopters and planes are steered by the script: they climb from the start straight to the first point and
fly through the ring of each one, leaning into the turns and slowing down for the tight ones, over the ground and the
buildings on their way. Each one goes through the ring at a place of its own, at random every time (closer to the middle
for higher levels), so no two races are the same, and one right behind another slows down a little, so they go through one
after the other. Now and then one misses a point (never the first one), at random, flies past the ring, turns back and goes through it: at
level 1 about one point in six, at level 5 almost never. Higher levels also fly faster and turn tighter. An aircraft that
goes under the map (through the ground or into the water) is put back on the last point it passed. Planes with a landing gear that goes up (Shamal, Rustler, Hydra, Nevada, AT-400 and Andromada) keep it
down on the runway and until they are wholly in the air: no wheel on the ground and at least 8 m of free air below. Then it goes up, sooner for
higher levels (3.5, 2.6, 1.7, 0.9 and 0.2 s after that, from level 1 to 5). While it is down, a rival speeds up and flies no faster than the
player does in the same plane with the gear down. In a race that starts in the air, all of them start with it up. A plane needs room to take off, such as a runway, and does not
swerve around other vehicles, so the rival planes start one after the other in front of the player's slot, each in the
column of its own slot: none behind the player, and no two side by side. Each rival has a small spot on the radar, and its doors are locked.
A rival whose vehicle is wrecked or whose driver dies is out of the race. The place counts who finished, then who passed
more points, then who is closer to the next one. When the race ends (at the finish, when the time is up, when it is called
off, or when the player dies, is arrested or saves the game), the rivals and their vehicles are deleted.

The **Rival level** changes how the rivals drive cars, bikes and boats (for aircraft, see above):

| Level | Top speed | Grip | Corners | Nitro |
|---|---|---|---|---|
| 1 | Low | A little more than normal, with the game's help on the handling | Brakes early for the next point, misjudging the sharp ones a little | Small |
| 2 | Medium | A little more | Brakes for the next point, misjudging the sharp ones less | Small |
| 3 | High | More | Brakes for the next point, aiming inside the corner, and sees the point after it coming | Medium |
| 4 | Higher | More | Also aims further inside the corner | Large |
| 5 | Highest | The most (like the game's own races) | Sees two points ahead and brakes in time for each bend or crossing | Large |

The editor works out each bend once, when it builds the mod: how sharp the turn at a point is, how long the straights
around it are and the size of the point give the speed a car can take it at, and the script lowers the rival's speed
before it, in time to brake.

**Notes:**
- Only one race runs at a time: going through the start marker of another race while racing does nothing.
- Dying or being arrested ends the race without a result, where the player is: the player does not go back to the start.
- Saving the game ends a race in progress (the save keeps nothing of the mod).
- Going without progress for the seconds set in the race calls it off, without a result.
- The script needs CLEO and CLEO+, like the other scripts of the mod.

#### The police and the rivals

With **Wanted stars** of 2 or more (with 1 the game sends no police cars) and rivals, in a land or sea race, each police car goes after one of the
racers: the player keeps at least one, and the others take the rival close to them that has the fewest. They ram it or get in its way, and from 3
stars on the officer beside the driver shoots at it from the window when close. The game has 2 or 3 police cars at a time; the race lets it have one
more for each rival near the player, up to 8, one every 5 seconds after the go.

The rivals race on and get hurt like always: pushed off the way they drive back to it, one held still for 3.5 seconds is left alone for 8, and one
that stands still for 12 is put back at its last point. One whose vehicle is wrecked is out, and with **God mode** no damage is done. A rival that
finishes is left alone, and when the player finishes or the race ends, the police leave everybody and the stars go.

The game only makes police cars around the player, so a rival far ahead or behind (more than 200 m) has nobody after it. The bullets of the police
only hurt a rival that the player sees, like any other shot between characters in the game. Police boats chase and ram, without shooting at the
rivals, and fast boats soon leave them behind. The police helicopter stays with the player, and in an air race the police are only after the player.

#### The records of a race

The game keeps the records of each race in a text file beside its script, in the folder `races` of the installed mod:
`samsp_<name of the race>_<code>.ini`. It can be read in Notepad, and the next races go on from it.

**At the end of a race** the result shows the time of this race and, when the race was finished before, the best time there was. A better time says
*New record!* and shows the one it beat. In a circuit the best lap gets the same line. The first time only the time of the race shows.

| Part of the file | What it has |
|---|---|
| `[File]` | The id of the race in the project, its name and its kind (laps, points, category) |
| `[Summary]` | How many times the race was started and how each one ended: finished, out of time, no progress, died, arrested, cancelled (the game was saved) or interrupted (the game was closed or another save was loaded). Wins, podiums (the first three places) and the best place, in races with rivals. The best time and the best lap, with the date (the best time with the vehicle too) and the number of the race. The average time of the finished races, the total time racing, the distance, the top speed and the prize money |
| `[Race 1]`, `[Race 2]`... | One section for each time the player raced, also the ones not finished: date and time of the computer, how it ended, place and number of racers, time, whether it was a record, the time of each lap and the best one, points passed, vehicle, distance, average and top speed, level of the rivals (0 = none), stars, traffic, god mode, nitro and prize |

Times are in milliseconds (the keys that end in `Ms`) and as `minutes:seconds.milliseconds`.

- A race counts from the moment the player goes into the start. The file is written there and when the race ends, never while the player races.
- A best lap counts in a race that was not finished too.
- Moving the points or changing their size, the laps, the type (sprint or circuit) or the category makes another track: the best time, the best lap
  and the average start again. The totals and the races already in the file stay. The name, the prizes, the rivals, the vehicle, the stars, the traffic,
  god mode and nitro do not start them again: each race in the file says what it had.
- Renaming the race or the project and installing the mod again keeps the records, with the new name. Deleting the race in the editor sends its records
  to the Recycle Bin of Windows at the next install, and so does uninstalling the mod.
- The mod folder and the zip that the editor makes never have records in them.
- To start again, delete the file with the game closed. If the file was changed by hand and the game cannot follow it, the race starts a new one with the
  totals it could still read, and keeps the former as `<same name>_old.ini`.
- When the game cannot write in the folder, the race goes on as always, without saving: the best time counts until the game is closed.
