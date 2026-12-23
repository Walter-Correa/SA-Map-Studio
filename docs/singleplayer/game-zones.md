# Game zones

[← Documentation Hub](../README.md)

- [Game zones](#game-zones)
- [The zones on the map](#the-zones-on-the-map)
- [Names](#names)
- [Effect zones](#effect-zones)
- [Sound zones](#sound-zones)
- [Light zones](#light-zones)
- [Population and gangs](#population-and-gangs)
- [Movement by kind of zone](#movement-by-kind-of-zone)
- [Limits and diagnosis](#limits-and-diagnosis)
- [Mod, import and other mods](#mod-import-and-other-mods)

---

## Game zones

The zones the game reads from its own files: the zone names shown in the corner of the screen, the effect zones (no rain, the army,
the camera...), the ambient sound zones, the light zones of the day cycle and the kind of population of each named
zone. The project can change them, delete them and make new ones. The project keeps only what differs from the game, and the
[Modloader mod](modloader-mod.md) brings the changed files with only those lines rewritten: the files of the game are never touched.

**Path:** Top menu > Areas > Game zones\
**Modes:** `SP`\
**Since:** 4.7.0

The tab reads the zones of the game folder the editor uses, with the mods shown in [Game mods](game-mods.md): `data\info.zon`,
`data\map.zon`, the zone sections of the map IPL files (`zone`, `cull`, `tcyc`, `auzo`), `data\maps\cull.ipl`, `data\maps\tunnels.ipl`,
`data\maps\audiozon.ipl`, the names of the game texts (`text\*.gxt`, in each language), the population of `data\script\main.scm` and the
table of `data\popcycle.dat`. Nothing of this tab exists in Multiplayer.

## The zones on the map

While the tab is open, the map shows the zones of the kinds checked in the bar above it (name, effect, sound and light), each kind in its
color. Hovering a place lights up the zones there and shows which name the game shows: where name zones overlap, the game shows the
smallest one. **Population colors** paints each name zone with the color of its kind of population, with a legend.

Click a zone to edit it in the right panel (Shift+click goes through the zones under the mouse). **New zone** and **Draw** make a zone of
the chosen kind: drag from one corner to the other on the map (Esc cancels). The panel without a zone selected has a search by name or
label, the limits of the game, what the project changed and the game zones deleted, each with **Bring back**.

## Names

**Path:** Select a name zone > Right panel > Name in the corner of the screen\
**Modes:** `SP`\
**Since:** 4.7.0

The name the game shows when the player enters the zone, in each language of the game (English, French, German, Italian and Spanish).
A name is shared by every zone with the same text label (a district made of several boxes); **Name only for this zone** gives the zone
a label of its own. The mod brings the names by a CLEO script that finds the language of the game and sets the texts at the start.
A new zone gets a free label made from the project's name.

| Option | What it does |
|---|---|
| A field for each language of the game | The name in that language; empty, the one of the game (or the English one) |
| Name only for this zone | Shown when other zones use the same name: gives this zone a label of its own |

## Effect zones

**Path:** Select an effect zone > Right panel > Effects\
**Modes:** `SP`\
**Since:** 4.7.0

A box (with a turn) where the game changes something while the player or the camera is inside. Only the effects confirmed in the game
are offered; the other bits of a zone of the game are kept as they are, and shown by name.

| Effect | What the game does inside the box |
|---|---|
| Closer camera | The camera comes closer to the player, as in the interiors. |
| Stairs camera | The camera of the stairways of the interiors. Outside, in the open, it can end up inside a wall or the ground. |
| No rain | No rain falls, whatever the weather. |
| Military zone (4 stars) | The player gets 4 stars of wanted level. |
| More air resistance | Vehicles slow down a little more. |

No police, police leaving their cars, the first-person camera, fewer pedestrians and fewer cars were tried in the game and changed
nothing that could be seen, so they are not offered.

## Sound zones

**Path:** Select a sound zone > Right panel > Ambient sound\
**Modes:** `SP`\
**Since:** 4.7.0

The ambient sound of a box or a sphere.

| Option | What it does |
|---|---|
| Name | The name of the zone, up to 7 letters |
| Sound | One of the sounds the sound zones of the game use, by its number and the name of a zone that uses it |
| Playing from the start | Off: the zone plays only when a script turns it on |

## Light zones

**Path:** Select a light zone > Right panel > Light\
**Modes:** `SP`\
**Since:** 4.7.0

Inside the box the light and the sky colors go to the ones of an hour of the extra weathers of the day cycle (21 and 22).

| Option | What it does |
|---|---|
| Colors of | The weather and hour whose light and sky colors the zone uses |
| Open in Sky and weather | Opens [Sky and weather](sky-and-weather.md) at that weather and hour, to change those colors |
| Strength (%) | How much of those colors the zone takes |
| Soft edge (m) | How far from the border the colors fade in |
| End of the view (m, 0 = no change) | The draw distance inside the zone |
| Model distance (x) | How far the models are drawn inside the zone, as a multiple of the normal distance |

## Population and gangs

**Path:** Select a name zone > Right panel > Population\
**Modes:** `SP`\
**Since:** 4.7.0

The kind of population of the zone (which people and cars the game puts there), the number of dealers and the strength of each gang (its
territory). The mod sets them by its CLEO script when the game starts. Gang wars change the strengths: the script changes a gang only where
its strength is still the one of the start of the game. Zones the missions also change are marked, since a mission can put its own values.
It needs the CLEO+ plugin: just before the game is saved the zones get the values of the game back, and the ones of the mod right after, so the
[saved games](modloader-mod.md#saved-games) keep only what the player did (land won in a gang war).

| Option | What it does |
|---|---|
| Kind of population | Which people and cars the game puts in the zone; the original one is marked in the list |
| Dealers | How many drug dealers the zone has |
| Gang strength | The strength of each gang in the zone (its territory) |
| Population back to the original | Undoes the changes of the population of the zone |

## Movement by kind of zone

**Path:** Top menu > Areas > Game zones > Movement by kind of zone\
**Modes:** `SP`\
**Since:** 4.7.0

The table of `data\popcycle.dat`: for each kind of zone, day of the week and every two hours of the day, how many pedestrians and cars
the game keeps around the player, the share of each group of people and the share of the other groups. A cell changed shows a mark.

| Option | What it does |
|---|---|
| Weekdays / Weekend | The day of the table |
| Pedestrians (most), Cars (most) | How many people and cars the game keeps around |
| Share of each group (%) | The share of dealers, gangs, police and the others in the people of the zone |
| Groups of the others (%) | How the others are split among the kinds of people (workers, business people, beach people...) |
| Each change applies | **Only to this hour**, **At all the hours of this day** or **At all the hours of both days** |
| Reset this hour to the original | Undoes the changes of the selected hour |
| Take everything back to the original | Undoes the whole table |

The moving traffic of [Traffic](traffic.md) follows the kind of zone and the
hour the map shows, and an area with the action **Car and pedestrian density** ([Areas](../both-modes/areas.md)) changes it only inside.

## Limits and diagnosis

The game has a fixed room for each list of zones (the original game already fills almost all name zones). The panel shows how many
of each list the project uses; a zone over the limit is not made. The [map diagnosis](../both-modes/map-diagnosis.md) tells about lists over
the limit, new name zones without a name, effect zones without an effect, two name zones of the same size on the same place, population
changed in mission zones, zones changed in another version of the game files and shares of the movement table that do not add up to 100.

## Mod, import and other mods

The project saves only the changes, in its file, in the [project versions](../both-modes/projects.md#versions) and with undo and redo. The mod
rewrites the game files that have changed zones keeping their formatting, puts the new zones in an IPL file of its own, the movement table
in `data\popcycle.dat` and the names and population in a CLEO script. [Test in game](test-in-game.md) brings the changes too.

**Path:** Top menu > Areas > Game zones > Right panel > Import zones\
**Path:** Top menu > Import\
**Modes:** `SP`\
**Since:** 4.7.0

The import reads `info.zon`, `map.zon`, IPL files with zone sections, `cull.ipl`, `audiozon.ipl`, `popcycle.dat` and the zone script of a
mod of the editor, loose, in a `.zip` or from a mod of the Modloader folder. Files of GTA III or Vice City are refused, with the reason.
[Game mods](game-mods.md) tells when another mod changes the same zone files.
