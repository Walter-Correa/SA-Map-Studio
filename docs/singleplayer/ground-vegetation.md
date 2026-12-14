# Ground vegetation

[← Documentation Hub](../README.md)

The grass, bushes, cacti and rocks the game places on the ground by itself. The editor shows them in Singleplayer, and
the mod can take them away. Multiplayer does not have them: the SA-MP client, which open.mp also uses, turns off the
grass of the game, so the editor would show what the players do not see.

- [Show ground vegetation](#show-ground-vegetation)
- [Selecting vegetation](#selecting-vegetation)
- [Removing vegetation](#removing-vegetation)

---

## Show ground vegetation

This vegetation is not in the map files: the game grows it on the collision triangles of the terrain whose surface is
listed in `data/plants.dat` (grass) or `data/procobj.dat` (bushes, cacti and rocks) and marked for it in
`data/surfinfo.dat`. The editor reads those files and the collisions from your GTA folder and draws the grass near the
camera (about 95 m) and the bushes and rocks a little farther (about 120 m).

**Path:** Top menu > View > Show ground vegetation\
**Modes:** `SP`\
**Since:** 4.5.0

| Option | What it does | Default |
|---|---|---|
| Show ground vegetation | Draws the grass, bushes and rocks of the terrain around the camera | On |

**Notes:**
- It shows the kind and the amount of vegetation of each place, not the exact positions: the game picks those itself
  every time.
- It is drawn only near the camera (so not in the interiors, high above the map), and costs nothing while it is off.

## Selecting vegetation

A click on a bush or a rock selects it. The grass lies over the ground, so a click on it selects the terrain or the
building under it; to select a patch of grass, hold `Alt` while clicking, or click it while vegetation is already
selected. A patch is the collision triangle the vegetation grows on, and it is drawn in red while selected.

**Path:** Click a bush > Right panel\
**Path:** Click the grass with Alt > Right panel\
**Shortcut:** `Shift` or `Ctrl` + click adds to the selection\
**Modes:** `SP`

| Option | What it does | Default |
|---|---|---|
| Place copy | Creates an object of the project with the model of the bush or rock, on top of it, with the move gizmo (**Duplicate (N)** with several) | |
| Select by group | Selects every patch of the same terrain model, or of every model of the same COL file | |
| Remove from the map | Removes the vegetation of the selected patches (**Remove vegetation (N)** with several); `Delete` does the same | |
| Clear vegetation in area | Removes the vegetation of every patch that touches a circle around the selected item (Radius (m), 1 to 200) | 15 m |
| Make editable | Turns the bush or rock into an object of the project and removes the vegetation of its patch | |
| Focus | Takes the camera to the selected patches (`F`) | |

## Removing vegetation

The vegetation belongs to the collision triangle of a terrain model, not to a place: removing a patch takes it away from
every copy of that model placed on the map. Each removal is one step of `Ctrl+Z` / `Ctrl+Y`.

**Path:** Left panel > Project > Removed vegetation\
**Modes:** `SP`\
**Since:** 4.5.0

| Option | What it does | Default |
|---|---|---|
| Removed vegetation | One row per terrain model, with its COL file and how many patches were removed; a click takes the camera there | |
| Restore vegetation | Brings back all the vegetation removed from that terrain model | |

**Export:** the COL files of those terrain models go into the mod with another surface on the removed patches. The new
surface is taken from the `surfinfo.dat` of your game: one of the same adhesion group (the grip of tyres and feet) that
makes no vegetation, with as many other properties equal as possible. Textured copies of a terrain model (see
[Textures and materials](../both-modes/textures-and-materials.md)) keep the removed patches too.

**Notes:**
- The ground may sound or look a little different where the surface changed (for example, short grass that becomes golf
  grass).
- A patch can be large: clearing a small radius can remove more than the circle.
