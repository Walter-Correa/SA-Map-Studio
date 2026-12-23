# Water

[← Documentation Hub](../README.md)

Makes lakes and pools, fills holes and valleys of the ground, dries areas and changes the water the game already has: its
level, shape, waves and depth. The water is drawn in the editor as the rest, and objects can be placed on it.

**Path:** Top menu > Water\
**Modes:** `SP`\
**Since:** 4.6.0

- [The bar](#the-bar)
- [Changing a water](#changing-a-water)
- [Properties](#properties)
- [Limits of the game](#limits-of-the-game)
- [Export](#export)

---

## The bar

The button opens a bar over the map. Blue outlines are water of the game, green ones are water of the project and violet
ones are water that is not seen in the game.

| Option | What it does | Default |
|---|---|---|
| Choose | Picks, moves and reshapes the waters of the map | On |
| Rectangle | New water in a rectangle dragged on the map | |
| Outline | A lake or pool of any shape: click on each corner, in order. It closes on the first point, with a double click or with `Enter`; `Backspace` takes the last point away | |
| Fill | Click the bottom of a hole, a valley or a pool: the editor finds the shore from the collision of the ground, the buildings and the objects of the project. A pool on a floor over a hill is held by its own walls and floor, and a roof or a bridge more than 4 m over the water does not hold it | |
| Dry area | Takes away the water inside a rectangle dragged on the map | |
| Keep neighbors joined | Waters that share a side or a corner stretch together, so no gap opens between them | On |
| Level of the place clicked | The new water starts 0.3 m above the ground clicked, or at the level of the water or corner clicked. Off: the level typed beside it | On |
| Up to the brim of the basin | Fills every corner up to the shore, going a little under the ground so that no dry edge is left. The level stays a little under the brim, and lower still by up to 0.5 m where the ground outside the rim is as low as the water, so it does not show over the land around it. Off: by the depth at the place clicked | Off, 3 m |
| Done | Closes the tool | |

New corners stick to the corners of other waters near the mouse; hold `Alt` to turn that off. The corners of the water go in
steps of 2 m, as the game keeps them.

## Changing a water

- **Click** picks a water; another click at the same place picks the one below it. `Shift` or `Ctrl` adds and takes away.
- **Drag a corner or the middle of a side** to change the shape. On an outline, the middle of a side makes a new corner.
- **A filled basin** is one water made of several rectangles, and its whole shore can be dragged: a side anywhere on its line, or a
  corner. Every rectangle along that side grows or shrinks with it, and no gap opens between them. A side pushed inwards stops while
  there are still 2 m of water behind it. *Work out the shore again* goes back to the shore of the ground.
- **The arrows** move what is picked, up and down too.
- **Choose connected** picks all the water touching this one at the same level: the whole river, lake or sea.
- `Ctrl+D` duplicates, `Delete` deletes (the corner picked of an outline, or the water), `F` focuses and `Esc` goes back.

The water of the game is changed and deleted in the same way. **Back to the original**, in the panel, or the restore button of
the map list, undoes it. In the map list the waters have their own group, where they are renamed, hidden and locked.

## Properties

| Option | What it does |
|---|---|
| Height (Z) | The level of the surface. On a sloped water it moves the whole surface; *Make it flat* levels it |
| Work out the shore again | On a filled basin: finds the shore again for the new level, and undoes what was dragged on it |
| Place (center), Width in X / Y | Typed place and size |
| Corner chosen | The place and, on the game's water, the level of one corner |
| Waves | Calm, Medium or Open sea, or the two numbers: long waves and short waves |
| Current | Strength (0 to 1.9) and direction in degrees (0 = north, 90 = east), shown by an arrow |
| Depth | *Deep*: there is water down to the bottom. *Shallow*: only down to 6 m below the surface, so a tunnel or room under it stays dry |
| In game | *Visible*, or *Invisible*: the player swims in it, but it is not drawn |
| Split into pieces | Each part of a filled lake becomes a water of its own, with corners to drag |

## Limits of the game

The panel shows how much the map uses of what the game has room for: 1021 corners, 301 rectangles, 6 triangles and 700 pieces
by region. The game's own file already fills the corners, rectangles and triangles, so what is made beyond them is put in the
game by a CLEO script of the mod, which gives the water more memory. The editor says how many pieces go there. The
[map diagnosis](../both-modes/map-diagnosis.md) warns when even that is not enough, about deep water above another water, and about
changes made over another `water.dat`.

## Export

- `water.dat`, in the `water` folder of the mod: the file of the game with only the lines of the changed and deleted pieces
  different. The Modloader uses it in place of the original, which is not touched.
- `..._water.cs`, in the same folder, only when there is water that does not fit in the file. It needs **CLEO**.

**Notes:**
- The current only moves the picture of the water. The game does not use it to push the player or the boats.
- Water is read when the game opens: after installing the mod, open the game again.
- The waters at the border of the map always have the level of the sea at their outer corners: that is how the game reads them.
- The script is for `gta_sa.exe` 1.0 US. In another version it does nothing, and only the water in the file appears.
- Another mod that brings its own `water.dat` takes the place of this one or loses to it, by the priority in the Modloader.
