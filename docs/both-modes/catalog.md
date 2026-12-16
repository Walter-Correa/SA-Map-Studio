# Catalog (Objects tab)

[← Documentation Hub](../README.md)

Everything that can be placed on the map: objects, vehicles, actors, pickups, particles and the prefabs. The catalog is
the same in Multiplayer and Singleplayer.

- [Objects tab](#objects-tab)
- [Favorites, nicknames and recent items](#favorites-nicknames-and-recent-items)
- [Thumbnails](#thumbnails)
- [Objects for writing](#objects-for-writing)
- [Hover preview](#hover-preview)
- [Similar in the catalog](#similar-in-the-catalog)

---

## Objects tab

Catalog with **categories**, **sources**, a **size** filter, search by name or ID, favorites, nicknames, recent items and
thumbnails stored on disk. A click on an item starts placing it on the map (see
[Placing from the catalog](editing.md#placing-from-the-catalog)); a second click on the same item cancels it.

**Path:** Left panel > Objects\
**Modes:** `MP` `SP`\
**Since:** 1.0.0

| Option | What it does | Default |
|---|---|---|
| Name, ID, txd:name or tex:texture | The search. A number lists the IDs that start with it (the exact ID first); words look in the name, the nickname, the game name of vehicles, the name of skins and pickups, the category and the TXD name; `txd:name` lists the models of that TXD and `tex:texture` the models that use the TXD of a texture with that name | |
| Categories | Filters by category, with the number of models of each one (the game stores none: they are deduced from the model and texture names) | All the categories |
| Sources | Filters by where the model comes from, with the number of models of each one | All the sources |
| Sizes | Filters by the longest side of the collision of the model: Up to 1 m, 1 to 5 m, 5 to 20 m, Over 20 m (the sizes are read from the game collisions the first time) | All the sizes |
| All / Favorites / Recent / Vehicles / Actors / Pickups / Prefabs | Shortcuts above the list: Recent has the last 60 models placed, Prefabs lists the [prefabs](groups-and-prefabs.md#prefabs) | All |
| Compact list / List / Grid with large thumbnails | Size of the rows and thumbnails | Grid with large thumbnails |

The **categories** are: Actors (Characters), Barriers and fences, Beach, Building kit, Buildings and houses, Custom models,
Doors and windows, Effects and particles, Electronics and office, Food and drink, Furniture, Industrial, Interiors,
LOD (seen from afar), Lighting, Miscellaneous, Objects for writing, Pickups, Signs and signage, Sports and leisure,
Streets and roads, Terrain, Tracks, ramps and roads, Trash and scrap, Vegetation, Vehicles, Water and docks and Weapons
(a category without models is not listed).

The **sources** are: SA-MP, Los Santos, San Fierro, Las Venturas, Countryside, Interiors, Generic, Custom and Others. In Singleplayer, each
mod of the game with new models is a source too (see [Game mods](../singleplayer/game-mods.md#models-of-other-mods)).

**Notes:**
- The chosen category and source are remembered; the size filter and the shortcut start again at All.
- With no search, no category and the All shortcut, the LOD models are left out of the list (the LOD category or a
  search shows them).
- The catalog has one actor (ID 0); its skin is chosen after placing it (see [Actors](actors.md#actors)). `SP` the
  actor is a NPC: the shortcut is **NPCs** and the category **NPCs (Characters)**.
- A pickup model chosen in the Pickups shortcut (or in the Pickups and Signs and signage categories) is placed as a
  [pickup](pickups-and-checkpoints.md#pickups); elsewhere it is placed as an object.
- The category *Tracks, ramps and roads* has the automatic snap of its pieces (see [Editing](editing.md#snapping)). The
  custom models appear under "Custom models" (see [Custom models](custom-models.md)).

## Favorites, nicknames and recent items

Each row of the list has a star to add the model to the favorites and a pencil to give it a nickname of your own.

**Path:** Left panel > Objects > Favorites\
**Modes:** `MP` `SP`\
**Since:** 1.0.0 (favorites and recent items), 2.2.0 (nicknames)

| Option | What it does | Default |
|---|---|---|
| Add to favorites | The star: adds the model to the Favorites shortcut, or takes it out | |
| Set nickname | The pencil: a name of your own for the model (Object nickname), shown as the title of the row, with the real name and the ID under it; giving a nickname also adds the model to the favorites, and an empty nickname removes it | |
| Recent | The shortcut with the last 60 models placed, the newest first | |

**Notes:** the search also finds the nicknames. Favorites, nicknames and recent items are remembered by the editor, the
same in every project.

## Thumbnails

Sharp thumbnails, drawn at 192 px with anti-aliasing and transparent, so they take the background of the theme. Old low
resolution ones are shown until each one is drawn again while you browse.

**Modes:** `MP` `SP`

**Notes:** the thumbnails are drawn from the GTA folder the first time they are shown in the list and stored on disk
(`data` folder, see [The program folder](../getting-started.md#the-program-folder)), so each one is drawn only once.

## Objects for writing

The SA-MP planes made for text (19475 to 19483) have a category of their own and show as a see-through blue shape in
the thumbnails and, until something is written or painted on them, in the map.

**Path:** Left panel > Objects > Objects for writing\
**Modes:** `MP` `SP`\
**Since:** 4.4.0

**Notes:** writing on them is the material text of [Textures and materials](textures-and-materials.md#material-text),
which only exists in Multiplayer.

## Hover preview

Pointing at an item of the Objects list (objects, vehicles, pickups, actors, prefabs...) or of the Textures list opens a
big picture beside the left panel; it closes when the mouse leaves and on click. Scrolling the list with the mouse wheel
closes it while the list moves; once the list stops for a moment, the item that is now under the mouse shows its own
picture, without moving the mouse.

In the Objects list the picture is the model itself, with its textures, turning around its vertical axis (one turn in
about 8 seconds), lit and framed by its size. The saved thumbnail shows while the model loads, and the first view is the
same as the thumbnail's. Every model turns: a model with effects of particles (an emitter of fire or smoke, a torch, a
fountain) turns with its effects going on as in the 3D view, and a prefab turns with all its models (objects, vehicles,
pickups and actors) where they stand in it. The turning picture is drawn by the same graphics context as the 3D view,
one at a time, and a model loaded only for it leaves memory when the mouse leaves.

**Path:** Left panel > Objects\
**Modes:** `MP` `SP`\
**Since:** 3.24.0 (the turning model since 4.5.0)

**Notes:** the big picture also shows the size of the model (width, height and length), except for effects and markers,
which have no size of their own.

## Similar in the catalog

Shows in the catalog the models of the same TXD (the same family of objects) as the selected object or map building: it
opens the Objects tab with `txd:name` in the search.

**Path:** Select an object > Right panel > Similar in the catalog\
**Path:** Click a map building > Right panel > Similar in the catalog\
**Modes:** `MP` `SP`\
**Since:** 4.4.0

**Notes:** a model whose TXD is not known shows a warning instead.
