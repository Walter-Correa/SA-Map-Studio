# Terrain

[← Documentation Hub](../README.md)

The terrain builder makes islands, hills and valleys as custom models, instead of hundreds of pieces of the game. It
starts as a flat grid or from a heightmap, is shaped and painted with brushes on the map, and becomes one or more
custom models with collision. The terrain keeps its heights and its paint, so it can be opened again and changed: the
models are made again from them.

- [Starting a terrain](#starting-a-terrain)
- [Brushes and textures](#brushes-and-textures)
- [Size and shape](#size-and-shape)
- [The pieces](#the-pieces)
- [Changing a terrain](#changing-a-terrain)
- [Export, mod and import](#export-mod-and-import)

---

## Starting a terrain

Choose **Flat grid** or **Heightmap** and drag on the map to draw the terrain, at the size and shape of the place. Only a click puts one with
the sizes of the panel, with its middle at that point, on the ground or on the water. Nothing is made before that, and Esc cancels it. A
heightmap is a grayscale image: black is the lowest part, white the highest, and the top of the image faces north.

**Path:** Top menu > Build > Terrain\
**Modes:** `MP` `SP`\
**Since:** 4.7.0

| Option | What it does | Default |
|---|---|---|
| Name | The name of the terrain. Its models and their folders get exactly this name (a terrain of several pieces adds the number of each one), and a name that another item of Build or another model already has is refused | Terrain 1, 2... |
| Width (m), Length (m) | The size of the terrain. Each side has at least 4 m and 2 squares, and up to 4,000 m | 30 m |
| Square size | 1, 2, 4 or 8 m: the distance between the points of the grid. Smaller squares give finer shapes and bigger files. A terrain has up to 1.1 million points | 1 m |
| Height of black (m), Height of white (m) | The heights of the darkest and the lightest gray of a heightmap, from the ground where the terrain starts | 0 m, 40 m |
| Flat grid, Heightmap | How the terrain starts. Then drag on the map to draw it, or click to place it | |

**Notes:** the terrains of the project are listed at the top of the tab, also after **New terrain**: a click on one opens it (see
[Lists of the project](build-and-auto-create.md#lists-of-the-project)).

## Brushes and textures

**Path:** Top menu > Build > Terrain\
**Modes:** `MP` `SP`\
**Since:** 4.7.0

Choose a brush and drag on the terrain; the right button still turns the camera. With no brush chosen, the squares on the border of the
terrain change its size. The brush follows the mouse in a
continuous stroke, also on large terrains, and a quick drag leaves no gaps.

| Option | What it does | Default |
|---|---|---|
| Raise, Lower | Raise or lower the ground under the brush, more in the middle than at its edge. With **Raise**, Shift lowers | |
| Smooth | Evens out hills and holes | |
| Flatten | Brings the ground to the **Flatten height (m)**, measured from where the terrain started. Ctrl + click takes the height of a point | 0 m |
| Ramp | Click the start of the ramp and then its end: a straight slope between the two, as wide as twice the radius. Esc cancels | |
| Paint | Paints with the marked texture, over the others. The first texture already covers the terrain: painting with it takes away what the others painted | |
| Radius (m), Strength (%) | The size and the strength of the brush. Alt + mouse wheel changes the radius | 10 m, 50% |
| Texture 1 to 4 | Up to four textures, of the game or custom ones: click one to mark it for **Paint**. **One more texture** adds one; **Remove** takes one out and what it painted goes back to the first | Grass, sand, dirt and rock of the game |
| Kind of ground, in the line of each texture | Grass, Dry grass, Ground, Gravel, Sand, Rock, Asphalt or Sidewalk and concrete: the texture changes to the one of that ground at once, the first one included, with no need to paint. The kind also changes the footsteps and the tire dust and, in Singleplayer, the grass of the game (see the notes) | By texture |
| Another texture, in the line of each texture | Changes only the picture: click another one in the Textures tab. The kind of ground stays | |
| Cover the whole terrain | The whole terrain gets the marked texture, without painting | |
| Texture size on the ground (m) | How many meters one repetition of a texture covers | 8 m |
| Fit the edge to the game's ground | The points of the edge take the height of the game's ground under them (the surface nearest to the terrain there, not a roof or a bridge over it), blending into the terrain over the **Width of the blend (m)**, so there is no step between the two | Off, 8 m |
| A LOD for each piece, to see it from afar | Only in Singleplayer (see [The pieces](#the-pieces)) | On |
| Shade the model | The light of the sky and the shadows of the hills in the vertices, with the same options as the [custom models](custom-models.md#light-and-shadow) | On |
| Undo, Redo | Changes of the terrain before **Create** or **Remake the terrain** | |
| Delete terrain | Takes the terrain out of the map: one not created yet after asking, one of the project in one undo step | |
| New terrain | Leaves the terrain being changed as it is and starts another one. With changes not made yet, it asks first | |
| Create / Remake the terrain | Makes the models (one undo step). While they are made, the line under the options shows the progress and **Cancel** | |

**Notes:**
- While it is being shaped, the terrain is drawn as it will be when it is made: the same light, hour, weather, fog and mix of
  textures. The light of a change comes a moment after the brush stops.
- Changing the kind or the picture of a texture also changes what it has already painted. To have both on the terrain, mark another
  texture (or **One more texture**) and paint with it.
- The textures blend smoothly: each face has all the textures painted on it, one over the other, with the strength each one
  was painted with (in the alpha of the vertices). The strongest one always goes on top, because the game draws nothing under
  55% of opacity outdoors, so the look in the game is the one of the editor.
  This was checked in the game, in Singleplayer and in the SA-MP 0.3.DL client.
- In Singleplayer, **Grass** and **Dry grass** grow the grass of the game (with the visual effects above Low) where the
  ground is nearly flat. The game puts its plants on the faces of the collision and gives none to the face of a small
  square, so the editor makes those parts of the collision with faces of 16 to 32 m, at most 7.5 cm from the ground
  you see. Steep or very curved ground gets no grass of the game. This was checked in the game. The Multiplayer
  clients do not draw this grass.
- The line under the options shows the size, the pieces, the custom models and the time the last models took.
- In Singleplayer it warns when the project would go over the 16 new models the original game takes without the
  Open Limit Adjuster. In Multiplayer, when the [test server](../multiplayer/test-server.md) is SA-MP 0.3.7, it warns that
  custom models only work with open.mp and SA-MP 0.3.DL.

## Size and shape

**Path:** Top menu > Build > Terrain\
**Path:** Select a terrain piece > Right panel > Edit the terrain\
**Modes:** `MP` `SP`\
**Since:** 4.7.0

| Option | What it does |
|---|---|
| Squares on the border | With no brush chosen, drag one to move that side or that corner |
| Width (m), Length (m) | The same, typed |
| Square size | Another distance between the points: the heights and the paint are kept |

What was shaped and painted stays where it was: a bigger terrain gets flat ground around it, and a smaller one loses only what is left out.
**Undo** brings it back.

## The pieces

**Modes:** `MP` `SP`\
**Since:** 4.7.0

The editor splits the terrain into pieces of up to 300 m and 110 squares a side in Singleplayer or 107 in Multiplayer, with cuts
of the same size. Those limits were measured in the game: a piece has its points once for each texture on them and more where
two textures meet, all under the 65,535 vertices of a model, its collision keeps the points in 1/128 m up to 256 m from the center of
the piece, and the SA-MP 0.3.DL client does not load a custom model whose collision is bigger than 256 KiB (107 squares a side). The
pieces share their edges point by point, in the image and in the collision, so there is no gap between them.

- **Collision:** each piece has its own, with the ground of the main texture of each square, in groups of 8 x 8 squares
  so the game only looks at the part a question touches. Peds and vehicles on it are lit as on the ground of the game.
- **Singleplayer:** each piece is one new model of the mod, drawn up to 299 m away (with more than that the game takes it
  for a far model), and, with **A LOD for each piece**, a second model for far away: every fourth point, the main texture
  of each square and a skirt that hides the edges, drawn up to 1,500 m.
- **Multiplayer:** each piece is a custom model (`AddSimpleModel`), with a stream and draw distance of half its diagonal
  plus 300 m, up to 1,500 m.

## Changing a terrain

**Path:** Select a terrain piece > Right panel > Edit the terrain\
**Modes:** `MP` `SP`\
**Since:** 4.7.0

The terrain opens in the terrain builder with its heights, paint and options: change it and click **Remake the terrain**.
The models are made again where the terrain is, even after it was moved or turned. The models of before stay in the
project while undo or redo can bring them back, with **(for undo)** after their name; then they leave its folder (to the Recycle Bin), so
remaking a terrain many times does not fill it. A [project version](projects.md#versions) keeps only how the terrain was made, and makes its
models again when it is chosen.

The models of a terrain are in the list of [Models](custom-models.md#lists-of-the-models): **See in Models** opens the window on them, and
**Edit the terrain** in their details comes back here. Their name comes from the terrain.

## Export, mod and import

**Modes:** `MP` `SP`\
**Since:** 4.7.0

- The heights and the paint stay with the terrain in the JSON of the project, the [project versions](projects.md), the
  project export and import, undo and redo.
- Multiplayer: the pieces go out as custom models (their files and the `AddSimpleModel` lines) and objects in the Pawn
  code and in the [test server](../multiplayer/test-server.md),
  where you walk and drive on them.
- Singleplayer: the pieces and their LODs go into the [Modloader mod](../singleplayer/modloader-mod.md) (IDE, IPL, DFF,
  TXD and COL) and into [Test in game](../singleplayer/test-in-game.md), where you walk and drive on them.
- [Test in editor](test-in-editor.md) walks on the terrain with its collision, in both modes.
- [Export model](export-models.md) exports a piece with its collision and, in Singleplayer, its LOD.
- The [Pawn import](import.md) brings the pieces back as custom models and objects, but not the heights and the paint:
  to change the terrain later, keep the project.
