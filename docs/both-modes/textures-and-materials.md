# Textures and materials

[← Documentation Hub](../README.md)

Changing the textures of objects (the SA-MP materials in Multiplayer, texture swaps in Singleplayer), the color of a
material and the material text.

- [Material indexes](#material-indexes)
- [Changing a texture](#changing-a-texture)
- [Material color](#material-color)
- [Material text](#material-text)
- [Copy and paste materials](#copy-and-paste-materials)
- [Textures tab](#textures-tab)
- [Trying a texture and the brush](#trying-a-texture-and-the-brush)
- [Replacing a texture in more objects](#replacing-a-texture-in-more-objects)

---

## Material indexes

The right panel lists the material indexes of the selected project object with the original texture and TXD of each
one. A changed index shows the new texture (or the text, or "color changed") and the one it replaced.

**Path:** Select an object > Right panel > Materials\
**Modes:** `MP` `SP`

| Option | What it does | Default |
|---|---|---|
| Checkbox of an index | Chooses the index to change; `Ctrl` or `Shift` + click on a row adds or removes it | |
| Check all | Chooses every index of the list | |
| None | Clears the choice | |
| Show 0 to 15 | Lists the 16 indexes SA-MP accepts, also the ones the model does not have ("(doesn't exist in the model)") | Off |
| Model's only | Goes back to the indexes of the model | |

**Notes:**
- with objects of different models selected, the list shows the indexes of the first one.
- materials of indexes that the current model does not have are kept, and come back when the ID is changed to a model
  that has them.
- a map building shows its material indexes with the texture and the texture name of each one (5 rows visible, the rest
  scrolls), see [Editing](editing.md#map-buildings-remove-or-make-editable).

## Changing a texture

Choose one or more indexes (or click the part of the object with the Texture tool; `Ctrl` + click adds or removes
indexes of the same object, `Shift` + click adds another object) and click a texture in the
[Textures tab](#textures-tab), or type it in the fields of the **Texture and color** tab.

**Path:** Top menu > Texture\
**Path:** Select an object > Right panel > Materials > Texture and color\
**Shortcut:** `T`\
**Modes:** `MP` `SP`

| Option | What it does | Default |
|---|---|---|
| modelid | Model whose TXD has the texture | `-1` |
| txdname | TXD of the texture | `none` |
| texturename | Name of the texture | `none` |
| Apply texture | Applies the typed texture to the chosen indexes (txdname and texturename are needed) | |
| Make invisible | Removes the texture, making the index invisible | |
| Original | Brings back the original texture and color of the index | |

**Export:** `MP` **`SetObjectMaterial`** (modelid, txdname, texturename, materialcolor), or
**`SetDynamicObjectMaterial`** when the objects are exported with the streamer; an invisible index is
`SetObjectMaterial(objectid, 0, "none", "none", 0)`. `SP` each distinct texturing of a model becomes a copy of it with
its own id, DFF, TXD (only the swapped textures, the original TXD as its parent) and collision; the pieces are cut from
the game's own TXD and COL byte by byte, so the textures keep their DXT format (see
[The Modloader mod](../singleplayer/modloader-mod.md#what-goes-into-the-mod)). An invisible index becomes a fully
transparent texture.

**Notes:** the Texture tool changes only project objects. For a map building, use **Make editable** or **Place another
identical one** first (see [Editing](editing.md#map-buildings-remove-or-make-editable)).

## Material color

Pick the color (`materialcolor`) of the chosen indexes in the color panel under the texture fields.

**Path:** Select an object > Right panel > Materials > Texture and color > Color (materialcolor)\
**Modes:** `MP` `SP`

| Option | What it does | Default |
|---|---|---|
| Color in 0xAARRGGBB | Types the color; the first two digits are the opacity. A color typed as RGBA (`0xEEDD82FF`) is converted to ARGB, and a color that can be read in two ways shows **Read as ARGB** / **Read as RGBA** to read it the other way | `0` |
| Choose any color | System color picker | |
| No color (0) | Keeps the original color | |
| Swatches | Ready colors | |
| Recently used | The last 16 colors chosen | |
| Opacity (alpha) | Slider from 0 to 255, shown in %; the next color picked keeps it | 100% |

**Export:** `MP` the last argument of `SetObjectMaterial`. `SP` the texture of the index is tinted with the color in the
textured copy of the model; a texture format that cannot be tinted goes without the color.

**Notes:** the color multiplies the texture, and its alpha makes it see-through. A color alone (no other texture) tints
the texture the index already has. `MP` Any color, white included, also takes away the light painted on the model, as in the
game, and the object gets darker: to change only the texture, leave **No color (0)**.

## Material text

Write text on a material, with a live preview. Use `{RRGGBB}` to change the color in the middle of the text and `Enter`
for another line.

**Path:** Select an object > Right panel > Materials > Text\
**Modes:** `MP`

| Option | What it does | Default |
|---|---|---|
| Text | The text | `Text` |
| Material size | Size of the material, from `32x32 (10)` to `512x512 (140)` | `256x128 (90)` |
| Font | Arial, Arial Black, Calibri, Comic Sans MS, Courier New, Georgia, Impact, Lucida Console, Segoe UI, Tahoma, Times New Roman, Trebuchet MS, Verdana, Webdings, Wingdings, GTAWEAPON3 | Arial |
| Font size | 1 to 255 | 24 |
| Alignment | Left, Center or Right | Left |
| Bold | Bold letters | On |
| Font color (fontcolor) | Color panel of the letters (the same fields as [the color of a material](#material-color)) | `0xFFFFFFFF` |
| Background color (backcolor) | Color panel of the background (the same fields) | `0` |
| Write on the object | Applies the text (the button is **Update text** when the index already has a text) | |
| Original | Brings back the original texture of the index | |

**Export:** **`SetObjectMaterialText`**, or **`SetDynamicObjectMaterialText`** with the streamer.

**Notes:** the SA-MP planes made for text (19475 to 19483) have a category of their own in the catalog (see
[Catalog](catalog.md#objects-for-writing)). The Text tab is hidden in Singleplayer.

## Copy and paste materials

Copy every material of an object and paste them on the selected objects.

**Path:** Select an object > Right panel > Materials\
**Modes:** `MP` `SP`

| Option | What it does | Default |
|---|---|---|
| Copy | Copies all materials of this object | |
| Paste | Pastes the copied materials on the selection | |
| Restore all | Removes every material change of the object (shown when it has one) | |
| Pawn code for this object | `MP` The material lines of the object, with **Copy** | Closed |

## Textures tab

Library with **every game texture by category**, with thumbnails and a big preview of the texture when the mouse is
over it. A click applies the texture to the chosen indexes of the selected objects.

**Path:** Left panel > Textures\
**Modes:** `MP` `SP`

| Option | What it does | Default |
|---|---|---|
| Load textures | Reads the textures of the game (it starts by itself the first time); **Stop** cancels it | |
| Search texture or TXD | Searches by name; `txd:name` lists the textures of a TXD (a pill above the list removes the TXD filter) | |
| Category | All categories, Bricks and walls, Floors and carpets, Wood, Metal, Concrete and stone, Streets and roads, Nature, Glass and windows, Roofs, Doors, Fabrics and leather, Signs and billboards, Water, Lighting, Colors and plain, Vehicles, Miscellaneous (only the ones with textures are listed, with their count) | All categories |
| Filters | All, Favorites, Recent, In the project, SA-MP, My pictures | All |
| Refresh list | Reads the textures of the game again (after installing mods) | |
| Star of a texture | Adds the texture to favorites | |
| See every texture of this TXD | Searches `txd:` with the TXD of the texture | |
| Set nickname | Gives a name of your own to the texture (it is also added to favorites); an empty name removes it | |

**Notes:**
- the thumbnails are made little by little, when the map is not loading, and stored on disk.
- **My pictures** are the textures of the [custom models](custom-models.md).
- the category, favorites, nicknames and recent textures are kept in the browser, not in the project.

## Trying a texture and the brush

**Trying a texture**: resting the mouse on a texture shows it on the chosen parts of the selected objects; nothing is
saved until the click. **Brush**: paints any part that is clicked, without selecting first.

**Path:** Left panel > Textures > Brush\
**Path:** Left panel > Textures > Try on mouse over\
**Modes:** `MP` `SP`\
**Since:** 4.4.0

| Option | What it does | Default |
|---|---|---|
| Try on mouse over | Turns the trying on mouse over on and off | On |
| Brush | Turns the brush on and off | Off |

| Key | What it does |
|---|---|
| Click | Paints the part |
| `Alt` + click | Takes the texture of a part |
| `Esc` | Turns the brush off |

**Notes:** the brush paints only project objects, and not in a project set as not editable.

## Replacing a texture in more objects

**Path:** Left panel > Textures > Also on the same objects of the project\
**Path:** Left panel > Textures > Replace in the whole map\
**Modes:** `MP` `SP`

| Option | What it does | Default |
|---|---|---|
| Also on the same objects of the project | `MP` A texture goes to the same indexes of every object of the project with the same model as the selected ones | Off |
| Replace in the whole map | `SP` The chosen texture replaces the one of the model in every object of the map that uses it; the replaced textures are listed in [Game data](../singleplayer/game-data.md#textures-replaced-in-the-whole-map) | Off |
