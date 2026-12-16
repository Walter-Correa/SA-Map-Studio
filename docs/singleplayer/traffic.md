# Traffic

[← Documentation Hub](../README.md)

The streets, sidewalks and boat routes that the cars, people and boats of the game follow. The **Traffic** tool shows them
over the map, changes the ones of the game and makes new ones, so cars and people use a road or an island built in the
editor.

**Path:** Top menu > Traffic\
**Modes:** `SP`\
**Since:** 4.6.0

- [What is shown](#what-is-shown)
- [Creating a street or a sidewalk](#creating-a-street-or-a-sidewalk)
- [Changing streets](#changing-streets)
- [Editing a nodes file](#editing-a-nodes-file)
- [In the mod](#in-the-mod)

---

## What is shown

Everything within about 400 m of the camera. What is behind a building or a hill shows faintly.

**Color legend**, in the tool, lists every color below.

| Color | What it is |
|---|---|
| Blue | Streets. Each lane has its own line, on the side of the road where it is, with arrows of its direction |
| Orange | Highways |
| Green | Sidewalks and footpaths |
| Purple | Boat routes |
| Gray | Streets with no traffic: the game puts no cars or people there |
| Yellow | What is selected |
| Red-orange | The lanes of the selected streets that go the opposite way |
| Pink | The path being created |
| Point in the color of its path | A plain point |
| White point | A junction: three or more stretches meet there |
| Red point | An end: it joins only one stretch, or none |
| Turquoise point | Fitted to the surface, until it goes back to the original |
| Yellow point | Selected |

| Option | What it does | Default |
|---|---|---|
| Streets, Sidewalks, Boats | What is drawn | On |
| Show the movement | Some vehicles go along the streets near the camera, on their lanes, and people walk on the sidewalks, as a preview. The cars sit on their wheels and lean with the slope, without jumping, twisting or sinking on steep or uneven ground (also where a long stretch of the game goes into a bulging road), and only appear once they stand on their wheels, and the people walk on the surface under them, not on a roof or a porch over the sidewalk. At a junction the vehicles cross one at a time, and one that waits holds no other junction, so they never stay stuck waiting for each other. They are not part of the project | On |

## Creating a street or a sidewalk

**Path:** Top menu > Traffic > Create\
**Modes:** `SP`\
**Since:** 4.6.0

Click on the map to mark the way. The street follows the surface (or a bridge, when it starts on one) and gets only the
points it needs. The points sit on the collision of the surface, like the ones of the game, so the cars neither sink
nor float. A click on a street that is already there joins the two. **Create street** (or **Create sidewalk**, **Create
boat route**) or `Enter` makes it, in one undo step, and leaves it selected.

Boat routes go only on the water, and streets and sidewalks only on land: a point marked, a path made or a point moved
where its kind does not go is refused with a warning (a bridge or a pier over the water is land; less than half a metre of
water, as the edge of a beach, too).

| Option | What it does | Default |
|---|---|---|
| What to create | Street, Sidewalk or footpath (a sidewalk on its own, for the people of the game) or Boat route | Street |
| Lanes going, Lanes coming back | Up to 3 lanes each way. Going is the direction in which the points are marked; None in one of them makes a one-way street | 1 lane |
| Median (m) | The space between the two directions | 0 |
| Sidewalk at (m) from the middle | From the middle of the road to the middle of the sidewalk. It follows the number of lanes until it is typed | 7.5 |
| Amount of traffic | How many cars or people appear: Normal, Little or Almost none | Normal |
| Route | Smooth curves or Straight lines | Smooth curves |
| Sidewalk on both sides | Makes the two sidewalks, joined to the ones of the street it comes from | On |
| Highway | The cars drive faster | Off |
| Parking spaces | A place where the scripts of the game leave parked cars | Off |
| Police roadblock | A place where the police may close the street. The list of the game has 325 places: new ones take the place of the last ones | Off |
| Make junctions with the streets it crosses | Only with the ones at the same height: a bridge over a street is not a junction | On |
| Use the selected pieces | Makes the way over the road pieces that were selected on the map when the window opened, such as the ones of [Build](../both-modes/build-and-auto-create.md). The lanes come from the width of the road, and the ends are joined to a street within 9 m | |
| Remove the last point, Clear | Take back the marked points (also `Backspace` and `Esc`) | |

## Changing streets

**Path:** Top menu > Traffic > Change\
**Modes:** `SP`\
**Since:** 4.6.0

It works on the streets of the game and on the new ones.

| Action | How |
|---|---|
| Select a point or a stretch | Click. `Shift` or `Ctrl` adds to the selection |
| Select the whole path | Double click, or **Select the whole path** (a street, a sidewalk or a boat route) |
| Move | Drag a point: the selected points go along the surface. X, Y and Z are in the window for one point |
| New point | `Alt` + click on a stretch, or **Insert point in the middle** |
| Remove | **Delete** or `Del`. **Remove and mend** takes the point out and the street goes on straight |
| Join | Two points selected: **Connect the two** makes a stretch between them, **Merge into one** makes them one point |
| Separate | **Separate the streets** gives each street that meets in the point its own end |
| Continue | **Continue from here** starts a new street at the point |
| Sidewalks | **Put sidewalks on both sides** makes the two sidewalks beside the selected streets, as **Sidewalk on both sides** does when a street is created. A street that already has them is left as it is |

With something selected, the window also changes the lanes of each direction (the one drawn in yellow and the one in
orange), the median, the amount of traffic, **No traffic** (no cars and no people appear there), highway, parking, roadblock and, at a
junction, **Traffic light at this junction**, which also puts a traffic light post at the right of each street that comes
into the junction (they are objects of the project; unticking removes them). **Traffic light model** changes the posts of the
junction to another post of the game, each one staying where it was, and **Move the posts** closes the tool and selects
them, to move or turn with the gizmo. **Reverse
direction** turns around the whole streets that pass through the selected points or stretches. A street with the same
lanes both ways does not change: choose None in Coming back to make it one-way first. **Fit to the surface** adds points
where a stretch goes into the surface or over it, as on slopes, and brings the points that are off it to the surface (the
ones of the game too, when they are more than 25 cm off it); it works on the selected stretches or on the whole paths of the
selected points. Under a porch, a roof or a bridge the surface is the one just under the street: a surface more than 1 m
over it is not taken, a point that is already on a surface stays on it, and the inside of a wall or a step is not a surface.
Where the surface drops away (a broken bridge) or rises high over the street (a tunnel), the street goes straight from the last place on
the surface to the next one, so no point is left in the air. **Fit all to the surface**, with nothing selected, does the same on every street and sidewalk loaded: the
ones of the game, or the ones of the file open. It reads the surface part by part (a whole map takes less than half a
minute): meanwhile the screen is covered with how far it went, nothing else can be changed, and **Stop** (or `Esc`) ends it. Only
the collision of the game is used: a stretch whose collision is not read in time stays as it was, and a message says how many (fit again
to do them). The points it moved or added are drawn in turquoise until they go back to
the original. **Back to the original**
undoes the changes of what is selected, and **Take everything back to the original** the ones of the whole project. Every change can be
undone with `Ctrl+Z`.

## Editing a nodes file

**Path:** Top menu > Traffic > Open a nodes file\
**Modes:** `SP`\
**Since:** 4.6.0

Edits a nodes file of another mod directly, instead of the streets of the game. The editor knows the file by what is in it,
whatever its name and folder: the `NODES*.DAT` format of the game and the `GPS.dat` format of the GPS plugins of SA-MP are
recognized, and every file is handled the same way. While it is
open, every change goes into that file and not into the mod of the project. The other `NODES*.DAT` files of the same
folder open with it, as the areas next to it, so a street that crosses from one area to another stays joined.

| Action | What it does |
|---|---|
| Save to the file | Writes the changes into the file, and into the other files of the folder whose area changed. The first time, the file as it was stays next to it with `.bak` at the end |
| Close the file | Goes back to the streets of the game. It asks first when there are changes not saved |
| `Ctrl+Z`, `Ctrl+Y` | Undo and redo the changes of the file, apart from the ones of the project |

A change in an area whose file is not in the folder is not saved, and the editor says which areas they are. The traffic
light posts are not made in this mode, since they are objects of a project.

A file in the `GPS.dat` format holds the whole map in one file: its points (streets, sidewalks and boat routes, with highway,
no traffic and roadblock) and its stretches with their lanes and width. The format keeps no traffic lights, parking spaces nor
amount of traffic, so those options are not shown, and the note of the window says so. Saving changes only what was edited: every other line stays as it was, in its place, and each
point keeps its id, the flags the editor does not use (such as crosswalk and one way) and the coordinates of the axes it did
not move. New points get the ids after the last one, and new lines go after the ones of the file, so a script that keeps
ids of points still finds them. A file saved without changes is the same, byte for byte. A region with more stretches than
the game takes is not shown for editing, and stays in the file as it is.

## In the mod

**Export:** only the `NODES*.DAT` files that change, in the `traffic/gta3.img` folder of the mod, and `roadblox.dat` when a
roadblock of the police changes. The Modloader uses them in the place of the ones inside `gta3.img`; the files of the game
stay as they are. In the most used version of the game the Modloader does not change the list of roadblocks, so a small script
hands it over (it needs CLEO).

The [map diagnosis](../both-modes/map-diagnosis.md) warns about points with no street, one-way streets with no way out,
points off the surface (with a fix, **Put on the surface**) or with no surface nearby, stretches that are too long, dead ends, streets apart from the ones of the game and regions with
more streets than the game takes. A click on a point problem opens this tool with the point selected (in yellow) and the camera near it.

**Limits:**
- Each 750 × 750 m region takes 1024 stretches of street, and some of the game are almost full (downtown Los Santos has
  985). The editor does not let a change go over it.
- Up to 8 streets meet in one point.
- The traffic light makes the cars stop at the red light; the posts are objects of the project, like any other.
- The points of the game sit on the collision of the surface, rounded down to 1/8 m. Far from the camera the editor draws
  the low-detail surface of the game, which can be up to about 1 m higher, so a street there may look sunk until the
  camera comes closer.
- If another mod brings its own traffic files, the editor works over them while that mod is shown. A project made over
  other traffic files has to go back to the original before it can be changed or exported here, and its streets are
  left out when it is merged into a project made over these ones.
- How many cars and people appear, and which ones, depends on the zone of the map too: a street in an empty zone, such as the
  runways of an airport, has few of them.
- Boats are rare in the game, on its own routes too: it only makes one with the player less than 50 m from a route.
- Start a new game, or drive away and come back, to see the traffic of a new street: the cars that are already there do not
  change their way.
