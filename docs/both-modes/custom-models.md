# Custom models

[← Documentation Hub](../README.md)

Models of your own used as objects: game files, 3D models from other programs and pictures.

- [Custom models window](#custom-models-window)
- [Lists of the models](#lists-of-the-models)
- [Options of a custom model](#options-of-a-custom-model)
- [Light and shadow](#light-and-shadow)
- [In Multiplayer: AddSimpleModel](#in-multiplayer-addsimplemodel)
- [In Singleplayer: models of the mod](#in-singleplayer-models-of-the-mod)
- [Catalog and project copies](#catalog-and-project-copies)

---

## Custom models window

Import a model; it appears in the catalog under **Custom models** and can be placed like any object.

**Path:** Top menu > Models\
**Modes:** `MP` `SP`\
**Since:** 4.0.0 (Singleplayer), 4.4.0 (Multiplayer)

The window has three tabs: **Game files**, **3D model** and **Picture**.

| Option | What it does | Default |
|---|---|---|
| Name | Name of the model (up to 40 characters); empty takes the name of the file | |
| Draw distance (m) | Draw distance of a new model (minimum 20) | 300 |
| An installed game object (name or ID) | Game files tab: Searches a model of the installed game, with previews, to copy it | |
| Or the model as a file (.dff) | Game files tab: The DFF of the model | |
| Textures (.txd) | Game files tab: The TXD of the model (needed in Multiplayer) | |
| Collision (.col) | Game files tab: The collision of the model | |
| Model and its files | 3D model tab: `.obj` with its `.mtl`, `.gltf` with its `.bin`, `.glb` and binary `.fbx`, and the pictures of the textures; a preview shows the model (drag to turn) | |
| Up axis in the file | 3D model tab: Y (glTF, Blender) or Z (like the game) | Y |
| Scale | 3D model tab: Scale of the model | 1 |
| Collision | Game files and 3D model tabs: By the shape of the model, A box around it or No collision; with a model taken from the game, also The same as the game object | By the shape of the model |
| Put the picture in | Picture tab: A new model (a sign with the picture) or a model of the lists | A new model (a sign with the picture) |
| On the model index | Picture tab: Index of the chosen model that shows the picture, or On none (only as a texture) | |
| Picture (.png, .jpg) | Picture tab: The picture | |
| Largest texture size | 3D model and Picture tabs: The size of the picture itself, 256, 512, 1024 or 2048 px | The size of the picture itself |
| Texture quality | 3D model and Picture tabs: No compression (the picture as it is) or DXT compressed (smaller file) | No compression |
| Sign width (m) | Picture tab: Width of a new sign | 2 |
| Base model (ID) | `MP` The object shown to whoever does not load the model, which also gives it its properties on the server; typed, with the arrows or picked from the planes made for writing | 19477 |
| Virtual world (-1: all) | `MP` Virtual world of the AddSimpleModel line | -1 |
| Import model | Imports the model (**Import picture** or **Put the picture in the model** in the Picture tab) | |

**Notes:** the last 50 changes made in this window can be undone there (its two buttons, or `Ctrl+Z` and `Ctrl+Y` while
it is open), until the editor closes; what is changed by hand in the folders is left out, and the map has its own undo.
Everything about its folders is in
[The folders of the custom models](../getting-started.md#the-folders-of-the-custom-models).

## Lists of the models

The window lists the **Models of this project** and the **Catalog**. A click on a model opens its details.

**Path:** Top menu > Models > Models of this project\
**Path:** Top menu > Models > Catalog\
**Modes:** `MP` `SP`

| Option | What it does | Default |
|---|---|---|
| Open folder | Opens the folder of the project's models or of the catalog | |
| Place on the map | Places the model as an object | |
| Update from the catalog | The objects of this project start using the version that is in the catalog | |
| Save in the catalog | Puts this version in the catalog, to use it in other projects (**Replace in the catalog** or **Save as another** when it is already there) | |
| Update the light | On a model marked **Old light** (made before 4.7.0): the game starts lighting it as the SA-MP pieces next to it, with the same id, name and files (since 4.7.0) | |
| Update the light of all | Above the lists while a model has the old light: updates all of them, after a confirmation that says how many they are (since 4.7.0) | |
| Folder of the copies | Opens `sa-map-studio\data\models-old-light`, with the files each model had before its light was updated (since 4.7.0) | |
| Remove | Catalog only: removes the model (its folder goes to the Windows Recycle Bin; projects and prefabs keep their own copy) | |
| Model name | Renames the model. A name another model of the project or of the catalog already has is refused (since 4.7.0). The model of a [terrain](terrain.md) or of a [building](rooms.md) has the name of it | |
| Edit the terrain / Edit the plan | On a model made in **Build**: opens the terrain or the building there (since 4.7.0) | |
| Change the base model | `MP` Another base model, typed, with the arrows or picked | |
| Create a model with the shape and the indexes of the base model | `MP` Opens the Game files tab with the base object chosen, so each index can get a picture of its own | |
| Model indexes | The picture of each index of the model (each index is the `materialindex` of SetObjectMaterial) | |
| Pictures of the model | The pictures of the model; a picture can be deleted (and given back) | |

**Notes:** a model whose folder is gone stays in the list as **Removed model**; its objects stay in the project and show
again if the folder comes back. The pictures of the models also become textures: they show up in the Textures tab under
**My pictures** (see [Textures tab](textures-and-materials.md#textures-tab)).

**Old light:** before 4.7.0 the editor baked a white light into the pictures and 3D models it made, and in the game they
look almost white by day and lit up at night. The mark shows only on a DFF that is, byte for byte, what the editor wrote
then: a DFF brought from another program never gets it. Nothing changes until it is asked for, and each place updates
its own copy: the catalog, or the open project (the projects that are not open keep theirs). The files from before stay
in `sa-map-studio\data\models-old-light`, one folder per place and model (copying them back into the model's folder
brings the old light back), and `Ctrl+Z` undoes each update while SA Map Studio is open. In Singleplayer the pictures
already went to the game with the new light; the 3D models did not.

## Options of a custom model

In the details of a model: how the mod shows it and what its collision is made of. Each change can be undone in the window
and goes with the copies of the model.

**Path:** Click a model in Top menu > Models\
**Modes:** `MP` `SP`\
**Since:** 4.6.0

| Option | What it does | Default |
|---|---|---|
| Transparency | `SP` For glass, leaves, grids and cut-out pictures: the model is drawn last, and what is behind it shows | On when the model shows a texture with see-through parts |
| Glow of light | `SP` The colors add to the background, like neon and beams of light; black disappears | Off |
| See from both sides | `SP` Without it, the faces disappear when seen from behind | Off |
| No shadows on top | `SP` The shadows of people and vehicles do not appear on the model | Off |
| Only at some hours of the day | `SP` The hour it appears and the hour it goes. In the editor the objects of the project always show | Off |
| Behavior | `SP` Nothing special, sways with the wind as a tree or as a palm tree, or Glass that breaks | Nothing special |
| The collision is made of | The surface of a collision made by the editor: sound of the steps and shots, marks, dust and grip of the tires. Not shown for a `.col` of your own | Standard |

**Notes:**

- A copy of a model of the game brings the options and the hours of the original.
- *Glass that breaks* is only for a flat, upright rectangle, such as a sign made from a picture: the game breaks only
  panes like that. The mod then brings an `object.dat` with the lines of the game and one more for each pane.

## Light and shadow

Paints into the vertices of the model the light of the sky and the shadows between its own faces (darker corners, the
band under an eave, the sides away from the sun), as the buildings of the game have them, and the colors the game uses
at night.

**Path:** Click a model in Top menu > Models > Light and shadow\
**Modes:** `MP` `SP`\
**Since:** 4.7.0

| Option | What it does | Default |
|---|---|---|
| Shade the model | Works out the light and saves the model with it. The DFF from before is kept; unchecking brings it back | Off |
| Shadow strength (%) | How much darker the corners and the shadows get | 80 |
| Daylight | **Sun and sky**, or **Only the sky light, no fixed sun** (no shadow of the sun: for a model turned in several directions) | Sun and sky |
| Sun direction (degrees, 0 = north with the object not rotated) | Where the sun comes from, on the compass of the model: an object turned on the map turns its shadows with it | 120 |
| Sun height (degrees) | 5 is a low sun with long shadows, 90 is the sun straight above | 35 |
| Windows and lights lit at night | `SP` When the model has lights of its own (the 2D effects of a DFF of the game), they light the faces around them at night, and its windows (textures named glass or window) light up | On |
| Split the large faces | Shown when the model has large faces with few vertices, which get the light only at their corners. Cuts them into pieces of 1 m and says how big the file gets | On when shown |
| Compare on the map | Closes the window and shows the object of the model nearest to the camera with the light worked out (**After**) or as it was (**Before**). **Shade like this** saves it | |
| Shade / Shade again | Works out the light and saves the model; a progress bar and **Cancel** show while it works | |

**Notes:**

- The light is worked out apart from the window, so a large model does not freeze the editor. A model of 600 vertices takes
  a tenth of a second; a construction of three stories with its faces split (27 thousand vertices, 1.6 MB) about two seconds.
- In the game the model keeps the light of the game too, like its buildings: at night a white texture looks blue-gray, as
  the white buildings of the game do. In Multiplayer the SA-MP client uses the colors of the vertices, with an open.mp or
  a SA-MP server, by day and at night.
- The shaded model goes everywhere the model goes: the export, the mod of Singleplayer,
  **Export model** (with the light) and the copies of the project. The project keeps the options and the DFF from before.
- A DFF that already has colors in its vertices (from the game or another program) keeps them while it is not shaded.
  Models that are not shaded stay byte for byte as before.
- `Ctrl+Z` in the window undoes the shading or its removal. Shading a model again starts from the DFF from before.
- The [room builder](rooms.md) shades its model too.
- The pieces of a [terrain](terrain.md) have no **Light and shadow** here: their light comes from the terrain, which makes
  them again at every change (**Shade the model** in **Edit the terrain**).

## In Multiplayer: AddSimpleModel

Own models for SA-MP 0.3.DL and open.mp: the game files (`.dff` and `.txd`), 3D models from other programs (`.obj` with
`.mtl`, `.gltf`, `.glb` and binary `.fbx`) and pictures.

**Path:** Top menu > Models\
**Modes:** `MP`\
**Since:** 4.4.0

- Each model gets a negative id, from -1000 down.
- The editor writes the DFF and the TXD itself (DXT textures with mipmaps, or not compressed), with the collision inside
  the DFF (by the shape of the model, one box or none). The game lights the model as the SA-MP pieces next to it, by the
  sun, the hour and the weather. A material that has only a color, or a transparency, takes it into its texture (a small
  picture of that color). Models made before 4.7.0 keep the light they were made with until it is updated in the list
  (see [Lists of the models](#lists-of-the-models)).
- The base model is 19477 unless another object is typed or picked from the planes made for writing (actors, vehicles,
  pickups and effects are refused) and can be changed later in the list, as can the name.
- Installed game models are picked by name or ID with previews.
- A picture becomes a sign of one single face (the same picture, mirrored, from behind) or goes into an imported model
  (with a model selected in the list, the editor asks which one), at its own size or a chosen one, compressed or not and
  keeping its transparency. Its texture goes to the Textures tab (**My pictures**) for any object and to the TextDraw
  sprites as `mdl-<id>:<texture>`, in a category of their own.
- The list shows how many objects of each model are on the map and all of its pictures; each picture can be put on any
  material index of the model or deleted.

**Export:** the AddSimpleModel lines with the negative ids (in `OnFilterScriptInit`, or in a `Map_X_Models()` function
to call in `OnGameModeInit` before the map is created), and the files copied, each model in its folder, with an
`artconfig.txt` to `exported\models` (see [Export](../multiplayer/export.md)). A model used only by a TextDraw goes too.
The test server loads them with the artwork on; the window says that the SA-MP 0.3.DL client is needed to see them in
the server.

**Notes:**
- Importing the Pawn code of a project (see [Import](import.md)) finds its models again; the ids of the project's own
  models are not counted as unknown models.

## In Singleplayer: models of the mod

Import a model (game files with `.dff`, `.txd` and `.col`, a 3D model or a picture, which get a `.col` made by the
editor); it gets a free model id and goes into the mod when an object uses it.

**Path:** Top menu > Models\
**Modes:** `SP`\
**Since:** 4.0.0

**Export:** see [The Modloader mod](../singleplayer/modloader-mod.md#what-goes-into-the-mod).

## Catalog and project copies

The catalog is the same in every project of both modes, and each project keeps its own copies of the models it uses.
**Update from the catalog** makes the objects of the project use the version of the catalog, and **Save in the
catalog** does the opposite (see [Lists of the models](#lists-of-the-models)).

**Modes:** `MP` `SP`

**Notes:** see [The folders of the custom models](../getting-started.md#the-folders-of-the-custom-models).
