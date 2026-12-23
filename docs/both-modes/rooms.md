# Rooms

[← Documentation Hub](../README.md)

The room builder turns a plan drawn on the map into a building: walls, floors, ceilings and stairs, with doors, windows
and passages, on one or more floors. The building keeps its plan, so it can be opened again and changed: move a corner
and the pieces are made again, with the textures each face had. The pieces are either SA-MP walls, floors and stairs
(objects of the game, fitted without gaps or bits sticking out) or one custom model with collision.

- [Drawing the plan](#drawing-the-plan)
- [The pieces](#the-pieces)
- [Editing the pieces one by one](#editing-the-pieces-one-by-one)
- [Changing a building](#changing-a-building)
- [Furnish](#furnish)
- [Export, mod and import](#export-mod-and-import)
- [Map diagnosis](#map-diagnosis)

---

## Drawing the plan

Each room is drawn by clicking its corners on the ground; click the first corner again (or double-click) to close it.
The line under the plan says what the next click does. With no room drawn yet, **Room** is already on when the tab opens, and a
yellow ball on the map follows the mouse and shows where the first corner goes.
Rooms that touch share the wall between them: there is never a double wall. Walls are straight and can have any angle.

**Path:** Top menu > Build > Rooms\
**Modes:** `MP` `SP`\
**Since:** 4.7.0

| Option | What it does | Default |
|---|---|---|
| Name | The name of the building in the lists; an own model gets it too | Building 1, 2... |
| Pieces | **SA-MP walls, floors and stairs (objects)** or **A custom model with collision** (see [The pieces](#the-pieces)) | SA-MP pieces |
| Ceiling height (m), Wall thickness (m) | The measures of a custom model. With the SA-MP pieces they are fixed: 3.5 m high and 0.18 m thick | 3.5 m, 0.2 m |
| Floor | The floor being drawn. **+ Floor** puts a new floor on top of the last one, with the same rooms; **Delete floor** deletes the chosen one | Ground floor |
| Room | Each click marks a corner; Esc cancels the room being drawn. With the angle of 90°, closing it puts the last corner in line with the first one | On while the plan has no room |
| Door, Window, Passage | Click a wall to put one there. A passage is an opening without a door, from the floor up | |
| Stairs | Click the foot of the stairs and then where they go up. They need a room above them | |
| Delete | Click a room, door, window, passage or stairs to delete it | |
| Grid | The corners go to this grid: **Of the pieces (1.606 m)**, 1 m, 0.5 m, 0.25 m, 0.1 m or **No grid** | Of the pieces |
| Angle | The walls go to this angle step: 90°, 45°, 15° or **Free**. With the grid of the pieces, a slanted wall gets a length the pieces cover | 90° |
| Width (m), Height (m), Sill height (m) | The size of the next door, window or passage, or of the one chosen | |
| Stair width (m) | The width of the stairs of a custom model | 1.2 m |
| Inside wall, Outside wall, Floor, Ceiling, Baseboard | The finish of each face of the chosen room: one of the styles of the SA-MP walls, or **Texture** to choose any texture in the Textures tab. **In all rooms** gives it to every room | The SA-MP styles |
| Ceiling on the top floor | A ceiling over the top floor | On |
| Baseboard, Glass in the windows | Only in a custom model | Off, on |
| Shade the model | Only in a custom model: the light of the sky and the shadows between its faces in the vertices, with the strength of the shadow, the daylight, the direction (0 = north on the map) and the height of the sun, and **Split the large faces (the file gets bigger)**. While it is worked out, the line under the plan shows the progress and **Cancel** (see [Light and shadow](custom-models.md#light-and-shadow)) | Off |
| Furniture | The list of the rooms of the floor being drawn, each with the kind of furniture it gets (see [Furnish](#furnish)) | |
| Undo, Redo | The same as the ones of the top bar: each step since the panel was opened, in the plan and on the map, also after **Create** or **Apply** | |
| Clear | Removes the corners being marked; without them, all the rooms and floors of the plan. **Undo** brings everything back. Clicking **Apply** on an empty plan deletes the building | |
| New building | Leaves the building being changed as it is and starts the plan of another one. With changes not applied yet, it asks first | |
| Create / Apply | Makes the pieces (one undo step) | |

**Notes:**
- Drag a corner to move it: the rooms that share it go along. Double-click a wall to put a corner on it, and a corner
  to remove it. Ctrl releases the grid and the angle.
- The plan always stays one that can be built. When a corner is dragged over another wall or into another room, the rooms
  give way or join where they meet, and a corner left without use goes out. A change that would leave a room without space
  is not made, and a message says so.
- Doors and windows go along with their wall and slide on it when it gets shorter; one that no longer fits goes out, and a
  message says how many.
- A new building stands on the highest ground under its rooms (up to 50 cm over the first corner), so uneven ground does not
  show through the floor.
- The line under the plan counts the rooms, the floors and the objects. In Multiplayer it warns when a building has more
  objects than the Streamer plugin shows at once, or when the project would go over the limit of the server without it.
  In Singleplayer it counts the new models the mod gets.
- In Singleplayer the pieces and their textures come from the SA-MP installed in the GTA folder (`SAMP.img` and
  `SAMP.ide`); without it, the line under the plan says so and the pieces do not appear.
- Problems of the plan are listed under it (rooms that cross, an opening bigger than its wall, stairs without a room
  above...).
- With the angle of 45° and a grid, the corners of a slanted wall stay on the grid.
- Each floor has up to 40 rooms, 120 doors and windows and 10 stairs, and each room up to 32 corners. The panel says so
  when one is reached.
- The plan being drawn, with its floors and the kind of furniture of each room, stays when the Build panel is closed and
  opened again, and a building chosen on the map opens with all its floors. A building has up to 10 floors.
- Curved walls and sloped roofs are not made.

## The pieces

**SA-MP walls, floors and stairs (objects).** The walls are the SA-MP panels of 1.61, 3.21 and 9.63 m, the floors and
ceilings are the same panels lying down, and the stairs are made as in Auto Create (steps of small panels over a ramp).
Each wall is covered by the fewest panels; where one has to go past another, it goes over it, never out of the corner
nor past the end of the wall. Doors and windows have the size of the SA-MP pieces (a door of 1.5 x 2.5 m, a window of
1.78 x 1.43 m), and a passage can have any width. A wall with a different finish on each side is two panels back to
back. Stairs placed beside a wall, with less room than the smallest panel between them, go against the wall.

**A custom model with collision.** The whole building is one model made by the editor, with the exact measures of the
plan: any ceiling height, wall thickness and size of door or window, baseboards and glass. Its collision has the walls,
floors and ceilings, and ramps on the stairs. It goes to the [custom models](custom-models.md) of the project: in
Multiplayer with `AddSimpleModel` (open.mp, or a SA-MP 0.3.DL server), in Singleplayer as one new model of the mod. A
building can be up to 500 m wide.

## Editing the pieces one by one

A click on a building of SA-MP pieces, or on its furniture, takes only that piece, also with the Build panel open and no tool of it chosen. It can be moved, turned, painted, changed
for another model, copied or deleted like any object, and it stays part of the building.

**Path:** Click a piece of a building\
**Modes:** `MP` `SP`\
**Since:** 4.7.0

| Option | What it does |
|---|---|
| Click | Takes one piece, a wall or a piece of furniture |
| `Alt` + click | Takes the whole building, with its furniture |
| Build > Rooms > Select the building | With a building open: the same as `Alt` + click, on the button |
| Build > Rooms > Select the room | The floor, the ceiling, the walls and the furniture of the room being shown. A click on a piece of another room, on the map, shows that room |
| Right panel > Select from the building | **Everything, with the furniture**, **All the pieces**, **Only the building** or **Only the furniture** |
| Right panel > Edit the plan | Opens the plan, also from a piece of furniture |
| Build > Rooms > Back to the plan | Makes the pieces again as in the plan, without what was changed in them by hand. It asks first and can be undone |

**Notes:**
- **Apply** keeps what was changed by hand. Only where the plan itself changed (a wall that moved, for instance) the change in that piece gives
  way, and the panel says how many before anything is made.
- Changing a building to **A custom model with collision** makes a single model from the plan: it asks first when there are pieces changed by hand.
- Moving the whole building takes the changed pieces along.

## Changing a building

**Path:** Select a building > Right panel > Edit the plan\
**Modes:** `MP` `SP`\
**Since:** 4.7.0

The plan opens in the room builder, from the right panel or from the list of buildings at the top of the tab (see
[Lists of the project](build-and-auto-create.md#lists-of-the-project)): change it and click **Apply**. The pieces are made again where the building is,
even after it was moved or turned, and the faces keep their finishes. The furniture goes along with the change (see
[Furnish](#furnish)). Interiors and houses made by
[Auto Create](build-and-auto-create.md#auto-create) are buildings too, with the same **Edit the plan** button.
With an own model, the model of before stays in the project while undo or redo can bring it back; then it leaves its
folder (to the Recycle Bin). A [project version](projects.md#versions) keeps only the plan, and makes the model again when
it is chosen.

## Furnish

**Path:** Top menu > Build > Rooms > Furnish\
**Modes:** `MP` `SP`\
**Since:** 4.7.0

Puts furniture in the rooms by their type, as Auto Create does. The furniture goes into a group of its own, made again
each time the room is furnished; the building remembers it.

| Option | What it does | Default |
|---|---|---|
| Amount | **Few** or **A lot** of pieces of furniture | Few |
| Room 1, Room 2... | One line for each room of the floor, with its area. Click the name to see the room on the map | |
| The type, in the line of the room | Living room, Bedroom, Kitchen, Office, Bathroom or Hallway. **No furniture** leaves the room empty, or takes its furniture away | Living room |
| Furnish, in the line of the room | Places or changes the furniture of this room only | |
| Furnish all | Furnishes every room of every floor | |

**Notes:**
- Furnishing is one undo step. Changing the type of a room does not change its furniture until **Furnish** is clicked.
- When a room that has furniture changes shape, the furniture adjusts to it: what stood against a wall stays against it, what goes on
  top of another piece goes with it, and what lost its place slides along the wall or goes to another one. A piece with no place
  left goes out, so none is over another, out of the walls or in front of a door. The map shows it before **Apply**, and the line
  under the plan says how many go out. A piece moved by hand stays where it was put while it fits.
- Each piece stands with its back to a wall and its front to the room, at any angle of the wall and in rooms of any shape. Chairs face
  their table or the room, and the television goes in front of the sofa or the bed.
- Nothing goes in front of a door, a window (only low pieces) or the stairs, nor past the end of a wall, and each piece leaves room in
  front of it to be used. What goes on top of another piece rests on its surface.
- A small room gets what fits in it, in the order of what the type needs most.

## Export, mod and import

**Modes:** `MP` `SP`\
**Since:** 4.7.0

- The plan stays with the building in the JSON of the project, the [project versions](projects.md), the
  [prefabs](groups-and-prefabs.md), copy and paste, undo and redo.
- Multiplayer: the pieces are objects in the Pawn code, with and without the Streamer, with their materials
  (`SetObjectMaterial` or `SetDynamicObjectMaterial`). A custom model also goes out as its files and the `AddSimpleModel`
  line.
- Singleplayer: the pieces go into the [Modloader mod](../singleplayer/modloader-mod.md) (IDE, IPL, DFF, TXD and COL)
  and into [Test in game](../singleplayer/test-in-game.md).
- The [Pawn import](import.md) brings the pieces back as objects, with their materials, and a custom model with its
  `AddSimpleModel` line and files. **It does not bring the plan back**: Pawn has no place for it, so an imported
  building cannot be opened in the room builder. To keep the plan, keep the project (or a prefab) and not only the
  Pawn code.

## Map diagnosis

The [Map diagnosis](map-diagnosis.md) checks each building: rooms without area or with walls that cross, rooms on top
of each other, an opening off its wall, wider or taller than it, openings on top of each other, stairs that go nowhere,
and, with the SA-MP pieces, sharp corners, walls shorter than the smallest panel, gaps the panels cannot cover and rooms smaller than the
smallest piece, whose floor and ceiling go past the walls. In
Multiplayer it also warns about a building with more objects than the Streamer plugin shows at once.
