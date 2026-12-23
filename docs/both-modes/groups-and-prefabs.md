# Groups and prefabs

[← Documentation Hub](../README.md)

- [Groups](#groups)
- [Prefabs](#prefabs)
- [Save as prefab](#save-as-prefab)
- [Prefab from code](#prefab-from-code)
- [Edit, rename and delete a prefab](#edit-rename-and-delete-a-prefab)

---

## Groups

A click on a piece selects its whole group; `Alt` + click selects a single piece (the opposite in the buildings of
[Rooms](rooms.md#editing-the-pieces-one-by-one)). Only objects go into groups.

**Path:** Select an object > Right panel > Group\
**Modes:** `MP` `SP`\
**Since:** 4.4.0

| Option | What it does | Default |
|---|---|---|
| Group | With 2 or more objects selected (`Shift` + click): groups them under the name *Group N* (the next free number) | |
| Ungroup | Takes the selected objects out of their group | |
| Change repetition | Only for a group made by [Repeat selection](build-and-auto-create.md#repeat-selection): opens it with its values to change them | |
| Save as prefab | See [Save as prefab](#save-as-prefab) | |

**Notes:**
- The name of the group shows next to the Group title of the right panel when the selection is one group.
- Each result of the [Build panel](build-and-auto-create.md#build-panel) and each placed prefab is a group of its own.
- The free-hand selection loop selects only the pieces inside it, not their whole group (see
  [Free-hand selection loop](editing.md#free-hand-selection-loop)).

## Prefabs

Prefabs keep any set of items in the data folder for every project, with the custom models they use and what is
attached to the items, linked as in the map. They follow the mouse until placed and can be made from pasted Pawn code.

**Path:** Left panel > Objects > Prefabs\
**Modes:** `MP` `SP`\
**Since:** 4.4.0

| Option | What it does | Default |
|---|---|---|
| A prefab of the list | Starts placing it: it stands where the camera looks and follows the mouse over the map | |
| Click | Drops it and selects it | |
| `Shift` + click | Drops it and keeps placing more | |
| `R` / `Shift` + `R` / `X` | Turns it 15° / −15° / 90° | |
| Right button or `Esc` | Cancels | |
| From Pawn code | See [Prefab from code](#prefab-from-code) | |
| Rename prefab / Edit the items of the prefab / Delete prefab | The buttons of each row (see [Edit, rename and delete a prefab](#edit-rename-and-delete-a-prefab)) | |

**Notes:**
- The list shows each prefab with the picture of the model it uses most, the number of items and the date it was made, in
  the size chosen for the catalog (compact list, list or grid); the search of the Objects tab filters it by name.
- Every placed copy is a group of its own, named after the prefab, and gets links of its own. With the grid snapping on,
  it moves by the position step.
- The items that do not exist in the mode of the project are left out, with a warning: in Singleplayer the 3D texts, in
  Multiplayer the spawn point. In Singleplayer a race checkpoint becomes a normal one.
- The prefabs are stored in the `data` folder (see [The program folder](../getting-started.md#the-program-folder))
  and keep copies of the custom models they use (see
  [The folders of the custom models](../getting-started.md#the-folders-of-the-custom-models)).

## Save as prefab

Keeps the selected items to place them again in any project. Objects (with their materials and texts), vehicles, actors,
pickups, checkpoints, 3D texts, MapIcons and the spawn point can go in, with what is attached to them (and to that, in a
chain) and the vehicles their open.mp NPCs use.

**Path:** Select an object > Right panel > Save as prefab\
**Modes:** `MP` `SP`\
**Since:** 4.4.0

| Option | What it does | Default |
|---|---|---|
| Name | The name of a new prefab | |
| Or choose a prefab to update with the selection: | Picks an existing prefab instead (the prefab most of the selected items came from is first) | |
| Add the new items | With a prefab chosen: only the items of the selection it does not have yet go in; the ones it has stay | ✓ |
| Replace all | With a prefab chosen: its items go out and the ones of the selection come in | |
| Create / Add to prefab / Replace the prefab | Saves | |
| Cancel | Closes without saving | |

**Notes:** a line under the list tells what will change. When no copy of the chosen prefab is found on the map, the new
items go around its middle. A name already used is refused: choose that prefab in the list to update it.

## Prefab from code

Makes a prefab from pasted Pawn code.

**Path:** Left panel > Objects > Prefabs > From Pawn code\
**Modes:** `MP` `SP`\
**Since:** 4.4.0

| Option | What it does | Default |
|---|---|---|
| Prefab from code | Paste the Pawn lines, such as `CreateObject`, `CreateDynamicObject`, `SetObjectMaterial` and `CreateVehicle` | |
| Read the code | Reads the items and asks for the Prefab name | |

**Notes:** a name that already exists asks before replacing that prefab.

## Edit, rename and delete a prefab

The buttons on each row of the Prefabs shortcut.

**Path:** Left panel > Objects > Prefabs > Edit the items of the prefab\
**Path:** Left panel > Objects > Prefabs > Rename prefab\
**Path:** Left panel > Objects > Prefabs > Delete prefab\
**Modes:** `MP` `SP`\
**Since:** 4.4.0

| Option | What it does | Default |
|---|---|---|
| Edit prefab | The window with the Name and the list of items (kind, what it is, position and picture); Take out of the prefab removes an item; Save keeps the changes | |
| Rename prefab | A new name; taking the name of another prefab asks before replacing it | |
| Delete prefab | Deletes it after asking; the projects that already use its pieces do not change | |
