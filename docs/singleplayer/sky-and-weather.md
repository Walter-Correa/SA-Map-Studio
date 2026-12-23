# Sky and weather (the game's day cycle)

[← Documentation Hub](../README.md)

- [Sky and weather](#sky-and-weather)
- [The table and the ruler](#the-table-and-the-ruler)
- [The fields of an hour](#the-fields-of-an-hour)
- [Shortcuts](#shortcuts)
- [Compare and go back to the original](#compare-and-go-back-to-the-original)
- [Import a timecyc.dat](#import-a-timecycdat)
- [Light zones](#light-zones)
- [Export](#export)

---

## Sky and weather

The colors and the distance of every weather of the game, at each of the 8 hours of its day cycle file
(`data\timecyc.dat`): sky, sun, clouds, light, screen filters, water, how far the map is drawn and where the fog starts. Between one
hour of the file and the next, the game goes from one to the other little by little. The project keeps only what differs from the
original, and the mod brings the whole file with those changes.

**Path:** Top menu > World > Sky and weather\
**Modes:** `SP`\
**Since:** 4.7.0

While this tab is open, the World window sits at the right of the map without blocking it (the **Start** tab is the one of the
[spawn point, weather and time](world.md)), and the map shows the weather and the hour picked, with the game's light: the night is dark,
as in the game, unless **Brighten the night (editor only)** is on. The map also ends where the game stops drawing: the fog starts at the
**Fog start (m)** of the hour and nothing is drawn past its **Draw distance (m)**, so a change to those two fields shows at once (elsewhere the
map keeps the view distance of the editor). Closing the window, or going back to Start, gives the map back the weather and time of the
View menu.

The preview follows the game without graphics mods: SkyGfx and similar mods change the light and the colors in the game.

The original is the `timecyc.dat` the game reads: the one of the game folder, or the one of a mod of the Modloader that replaces it and
is shown on the map (see [Game mods](game-mods.md)). The tab says which mod it comes from.

## The table and the ruler

**Path:** Top menu > World > Sky and weather\
**Modes:** `SP`\
**Since:** 4.7.0

| Option | What it does | Default |
|---|---|---|
| Project / Game's original | Shows the project's sky, or the game's file alone (on the map too). With the original shown, nothing can be changed | Project |
| Changed hours | How many hours of the weathers the project changes | |
| Table of weathers and hours | The 23 weathers of the game by place (Los Santos, San Fierro, Las Venturas, countryside, desert...) and the 8 hours of the file (00, 05, 06, 07, 12, 19, 20, 22). Each square has the color of the sky, from overhead to the horizon; a dot marks the hours and the weathers the project changes. A click opens that hour; the arrow keys go from square to square | The first time: the fixed weather of the Start tab (without one, Las Venturas sunny, weather 10), at 12:00; then the last one opened |
| Ruler of the day | The 24 hours of the weather picked, with its sky colors. Drag it (or use the arrow keys, 10 minutes at a time) to see on the map the change between two hours as the game makes it: the line above says the time and how far it is from one hour to the next. The hours under it open their square | 12:00 |
| Brighten the night (editor only) | Keeps the dark hours readable on the map. It changes only what the editor shows | Off |

## The fields of an hour

Each field has a clear name, a note on what it does and, when the project changed it, the original value and a button that takes only that field back.
Colors have the color picker and red, green and blue numbers with arrows. The fields the editor does not draw say so.

**Path:** Top menu > World > Sky and weather\
**Modes:** `SP`\
**Since:** 4.7.0

| Group | Fields |
|---|---|
| Sky | Sky overhead, Sky at the horizon (also the color of the fog) |
| Sun | Sun, Glow around the sun, Sun size |
| Clouds | Low clouds, High clouds, How much the high clouds cover the sky (0 to 255) |
| Distance and fog | Draw distance (m), where the map ends; Fog start (m) |
| Light | Ambient light of buildings and ground, Ambient light of vehicles, people and objects, Directional light of vehicles and people (0, 1 or 2), Directional light color (read by the game and not used) |
| Screen filters | Screen filter 1 and 2, with their Strength (0 to 127.5), and the Brightness from which the screen gets a glow |
| Water | Water color, with its Coverage, and Underwater fog (0 to 100) |
| Glows and shadows | Light glow size and strength, Street lamp light on the ground, Shadow strength, Light shadow strength, Pole shadow strength |

The numbers are kept as the game keeps them: a value the game cannot hold (a strength of 255, a size with more than one decimal) becomes
the one the game uses. The PC file has 51 numbers a line and has no Directional light of vehicles and people: the game uses 0 there.
Changing it adds the 52nd number to that line only.

## Shortcuts

**Path:** Top menu > World > Sky and weather > Shortcuts\
**Modes:** `SP`\
**Since:** 4.7.0

| Option | What it does | Default |
|---|---|---|
| Each change applies | Only to this hour; To all hours of the weather, adding the same difference; or To all hours of the weather, with the same value | Only to this hour |
| Copy | This hour to another weather and hour, or the whole weather (its 8 hours) to another weather | This hour |
| Darker at night | Less light, sky, clouds and screen filter at 20:00, 22:00, 00:00 and 05:00 | |
| Fog farther away | The draw distance a quarter farther (up to 3000 m), and the fog starting farther, at every hour | |
| Warmer sunset | More red and less blue in the sky, sun, clouds, light and screen filter at 19:00, and half of it at 20:00 | |
| in this weather / in all weathers | Where the three presets apply | In this weather |

Every change, copy and preset can be undone (Ctrl+Z).

## Compare and go back to the original

**Path:** Top menu > World > Sky and weather\
**Modes:** `SP`\
**Since:** 4.7.0

| Option | What it does |
|---|---|
| Game's original | Shows the original on the map and in the fields, to compare with the project |
| Reset this hour to the original | Takes back every field of the open hour |
| Reset this weather to the original | Takes back the 8 hours of the open weather |
| Take everything back to the original | The project changes no sky |

## Import a timecyc.dat

**Path:** Top menu > World > Sky and weather > Import timecyc.dat\
**Path:** Top menu > Import\
**Modes:** `SP`\
**Since:** 4.7.0

The file becomes the project's sky: what differs from the original is kept, as one step of undo. In the Sky and weather tab it comes
**From a file...**, from the other day cycle files of the game folder (`timecycp.dat`, `timecyc_24h.dat`) or from a mod of the Modloader that
has one. The Import window also takes it, alone or inside a `.zip` (where `timecyc.dat` wins over its other versions); merged into a project,
the hours the project already changes stay as they are.

| File | What happens |
|---|---|
| PC `timecyc.dat` (51 numbers a line) | Read as the game reads it, the line of the rainy countryside at 20:00 that misses two numbers included |
| Console (`timecycp.dat`, PS2 and Xbox: 52 numbers) | Comes in with its 52nd number; the import says so |
| 24 hours (`timecyc_24h.dat`, 24 lines a weather) | The 8 hours the game uses come in; the import says so |
| GTA Vice City or GTA III, or a file with other lines | Refused, with the reason |

## Light zones

The two extra weathers of the file (21 and 22, `EXTRACOLOURS`) are not a weather of the sky: they are the colors the game
uses inside the light zones of the map (some interiors and a few places of the countryside), one of their 8 hours for each zone.
The [Game zones](game-zones.md) tab shows these zones; **Open in Sky and weather** in the panel of a light zone opens this tab
at its weather and hour.

**Path:** Select a light zone > Right panel > Open in Sky and weather\
**Modes:** `SP`\
**Since:** 4.7.0

## Export

The mod brings the whole `timecyc.dat` in the `world` folder (see [The Modloader mod](modloader-mod.md#the-folder-of-the-mod)): the original's
comments, spaces and numbers stay as they are, and only the changed numbers are written again. [Test in game](test-in-game.md) brings the
changes too; with the game open, they appear when it is opened again.

**Notes:**

- Only one `timecyc.dat` works in the game. When another mod of the Modloader also has one, [Game mods](game-mods.md) and the
  [Map diagnosis](../both-modes/map-diagnosis.md) say which one wins.
- With the 24 hours plugin installed, the game reads `data\timecyc_24h.dat` and not `timecyc.dat`: the Map diagnosis warns when that file is in
  the game folder.
- The Map diagnosis also warns about a fog that starts at or after the draw distance, which makes the map end in a sharp cut, and has a fix.
- The light zones of the map files (the `tcyc` boxes) are not changed here.
