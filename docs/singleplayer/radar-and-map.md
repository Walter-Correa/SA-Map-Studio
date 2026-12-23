# Radar and map of the pause menu

[← Documentation Hub](../README.md)

- [Radar and map](#radar-and-map)
- [The squares of the radar](#the-squares-of-the-radar)
- [How a square is made](#how-a-square-is-made)
- [Photos of the map](#photos-of-the-map)
- [Import pictures](#import-pictures)
- [Other radar mods](#other-radar-mods)
- [Settings](#settings)
- [Export](#export)

---

## Radar and map

The radar in the corner of the screen and the map of the pause menu use the same 144 pictures of the game: `radar00.txd` to
`radar143.txd`, in `models\gta3.img`, one for each square of 500 × 500 m, in a grid of 12 × 12 that starts at the north-west corner of the
map. With this tab on, the mod brings again only the squares the project changes, drawn in the style of the game over the picture they
had: new buildings in the color of the buildings of that square, buildings deleted or moved away covered with the ground around them,
new streets of [Traffic](traffic.md) in the color of its streets and new [water](water.md) in the color of its water. The rest of each
square, and every other square, stays as it is. The interiors are left out.

**Path:** Top menu > World > Radar and map\
**Modes:** `SP`\
**Since:** 4.7.0

| Option | What it does | Default |
|---|---|---|
| Update the radar and the map of the menu in the mod | Makes again, for the mod, the squares the project changes | Off |
| Squares the mod makes again / Squares changed by the project | How many squares go into the mod; with the update off, how many the project changes | |

What counts as a change: objects of the project (not the ones that move, are attached to a vehicle or are inside an interior), buildings
of the game removed or moved (not their LODs, nor pieces bigger than 160 m), streets of the Traffic tool that are new or changed, and new
water. A piece smaller than the smallest piece of the [settings](#settings) is left out, and touching pieces become one shape, as in the
pictures of the game.

## The squares of the radar

**Path:** Top menu > World > Radar and map\
**Modes:** `SP`\
**Since:** 4.7.0

| Option | What it does | Default |
|---|---|---|
| Map of the squares | The 144 squares over the radar of the game, with the squares the mod makes already drawn as they will be. A border marks how each one is made: orange, changes with the project (dashed while the update is off); blue, a photo; purple, a picture from a file; gray and dashed, the game's original. A click shows a square; dragging, or Shift and a click, picks several; the arrow keys go from square to square | radar118 |
| Before / After | The square picked as the game has it and as the mod brings it. The text above says what the project changes in it | |
| Show the MapIcons of the project in this square | Only in a square that has some, with how many: draws the [map icons](../both-modes/map-icons.md) of the project over After. They are only seen here: the game draws its own icons over the radar, so they never go into the picture | On |
| See on the map of Go to | Opens the map of [Go to](../both-modes/map-and-camera.md) with the new squares drawn and the square picked marked. A click takes the camera there; closing it comes back here | |

The map of Go to always shows the squares the mod makes again, over the radar of the game.

## How a square is made

**Path:** Top menu > World > Radar and map > How to make this square\
**Modes:** `SP`\
**Since:** 4.7.0

| Option | What it does | Default |
|---|---|---|
| In the style of the game, with the changes of the project | Draws the changes over the picture of the game (or of another radar mod: see [Other radar mods](#other-radar-mods)). The colors come from that square: the color of its streets, of its buildings and of its water, read where the game has them; a square without them takes the colors of the squares around it | Yes |
| Photo of the map of the editor | The square seen from above in the editor, with the objects of the project. A square without one waits for **Take the photo** (see [Photos of the map](#photos-of-the-map)) | |
| Picture from a file | A picture brought in. A square without one waits for **Choose the picture** (see [Import pictures](#import-pictures)) | |
| Draw the changes of the project over the picture / Use the picture as it is | For a picture from a file: the changes of the project are drawn over it in the style of the game, or it goes as it is | Draw over it |
| Original, without changes | The mod does not take this square, even when the project changes it | |
| Where: in this square / in the squares picked / in the whole map | Which squares the button beside it makes | In this square |
| The button beside **Where** | Makes those squares the way chosen in the list, and its name says what it does: **Draw** (in the style of the game), **Take the photo**, **Choose the picture** or **Use the original**. Choosing a way or a place takes no photo, and the button never changes the way chosen | |
| Undo, Redo | What was done to the radar in this tab, also with Ctrl+Z and Ctrl+Y | |
| Back to the style of the game | Takes away the photo, the picture or the choice of the squares picked: they are drawn by themselves again | |

The style of the game already shows the objects of the project, drawn with the colors of the radar: it needs no photo. The photo is another look,
the one of the 3D map. Changing from one to another keeps the photo or the picture of the square while the editor is open.

With several squares picked, the list changes all of them. When the changes of a square are too small to show on a picture of 128 × 128
(the size of the game's), the square stays as it is and the mod does not take it; the note under the list says so.

## Photos of the map

**Path:** Top menu > World > Radar and map > How to make this square > Photo of the map of the editor\
**Modes:** `SP`\
**Since:** 4.7.0

| Option | What it does | Default |
|---|---|---|
| Take the photo | Renders each square from straight above, at noon with clear weather and no fog: the models of the game around it are loaded first, as if the camera stood on it. The photo has the map of the game and the objects of the project, without the marks of the editor (icons, texts, checkpoints, helpers) and without the red of what is selected. A window in front of the editor counts the squares; until it ends, only **Cancel** (or Esc) works, and the photos taken before it stay | |

A photo shows the map as it was when it was taken: when the project changes in that square afterwards, the square and the
[Map diagnosis](../both-modes/map-diagnosis.md) say so, and the photo can be taken again. A photo of the whole map loads every place of the
map, one square at a time, and takes a while.

## Import pictures

**Path:** Top menu > World > Radar and map > Import pictures\
**Path:** Top menu > Import\
**Modes:** `SP`\
**Since:** 4.7.0

The squares of a radar come from:

| File | What comes in |
|---|---|
| `radarNN.txd` | The texture of the square (the number comes from the name of the texture, or of the file) |
| Another TXD with textures named `radarNN` | Each of those squares |
| An IMG archive (`gta3.img` or another, `VER2`) | Its `radarNN.txd` files |
| PNG, JPG, BMP, WebP or GIF named `radarNN` | That square |
| PNG, JPG, BMP, WebP or GIF with another name | In the tab only: the picture is spread over the squares picked on the map (all of them, as one picture) |
| `.zip` | The files above inside it (a mod of the radar, for instance) |

Every square that comes in becomes a **Picture from a file**, with the changes of the project drawn over it. Pictures that are not square
are stretched to a square; sizes are powers of 2 up to 1024 (the game takes them, as the radar HD mods do). The **Import** window of the
top menu also takes these files, alone or together with a project, and an imported project brings its radar and its pictures.

## Other radar mods

**Path:** Top menu > World > Radar and map\
**Modes:** `SP`\
**Since:** 4.7.0

When another mod of the Modloader replaces squares of the radar (a radar HD, for instance), the tab says which mod and how many squares,
and whether it wins in the game over the mods of the editor.

| Option | What it does | Default |
|---|---|---|
| Give priority to the mods of the editor | Shown when the other mod wins: writes the mods of the editor last in the priority list of `modloader.ini`, after asking (see [Game mods](game-mods.md)) | |
| Import the squares of the mod into the project | Brings the squares of that mod as pictures from a file | |
| Draw the changes over the original radar of the game / over the radar of the other mod | The picture the changes are drawn over | The original of the game |

[Game mods](game-mods.md) also says, in the line of that mod, when it replaces squares the project makes again, and the
[Map diagnosis](../both-modes/map-diagnosis.md) warns when it wins over the project in the game.

## Settings

**Path:** Top menu > World > Radar and map > Settings\
**Modes:** `SP`\
**Since:** 4.7.0

| Option | What it does | Default |
|---|---|---|
| Smallest piece drawn (m) | Pieces smaller or thinner than this are left out of the style of the game (2 to 40) | 8 |
| Size of the photos | 128 × 128 (the game's), 256 × 256 or 512 × 512 | 256 × 256 |

## Export

The mod brings each square made again as `radarNN.txd` in the `radar` folder (see
[The Modloader mod](modloader-mod.md#the-folder-of-the-mod)): one texture of the same name, compressed as the game's (DXT1), which the
Modloader puts in the place of the one of `gta3.img`. [Test in game](test-in-game.md) brings the squares too; with the game open, a change of
the radar appears when it is opened again.

The project keeps its settings and the pictures of its photos and imported squares (in the project file, its versions and the undo
history), and makes the style of the game again whenever the map changes.

**Notes:**

- The Map diagnosis gives a hint when the project changes squares and the update is off (with a fix), warns about photos older than the
  last change of their square, and says when a picture of a square is missing from the project (with a fix).
- The colors of the style of the game are read from the picture of each square; on a picture from a file with other colors, the changes
  take that picture's colors.
