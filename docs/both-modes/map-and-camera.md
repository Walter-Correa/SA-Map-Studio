# Map, camera and view

[← Documentation Hub](../README.md)

The 3D map of San Andreas, moving around it and what the editor shows. Everything here works in Multiplayer and Singleplayer, except the options marked `MP` or `SP`.

- [The map](#the-map)
- [Free camera](#free-camera)
- [Cinematic movement](#cinematic-movement)
- [Focus](#focus)
- [Area sign](#area-sign)
- [Go to (teleport)](#go-to-teleport)
- [Interior buttons](#interior-buttons)
- [Reference points](#reference-points)
- [Pick on the map](#pick-on-the-map)
- [View menu](#view-menu)
- [Reference images](#reference-images)
- [Sky and light](#sky-and-light)
- [Click coordinates](#click-coordinates)

---

## The map

The whole of San Andreas with streaming and LOD, water, interiors and the SA-MP objects (`SAMP.img`), loaded in the
background (Web Workers) and prioritizing what is in front of the camera. The editor reads the files straight from the
GTA folder, without changing anything in the game.

**Modes:** `MP` `SP`

**Notes:** the SA-MP objects come from `SAMP.img`; in Singleplayer they are available when SA-MP is installed in the game
folder, and the mod brings their files (see [Import](import.md)).

## Free camera

Editor-style free camera.

**Modes:** `MP` `SP`

| Control | What it does |
|---|---|
| Right button + drag | Look around |
| `W` `A` `S` `D` or the arrow keys | Move |
| `E` or `Space` / `Q` or `C` | Go up / down |
| `Shift` / `Alt` (held) | 4 times faster / 4 times slower |
| Middle button + drag | Slide |
| Mouse wheel | Forward and back |
| Mouse wheel with the right button held | Camera speed (2 to 800) |
| `F` or double click | [Focus](#focus) on the selection |

**Notes:** the camera speed is also in the [View menu](#view-menu). All the keys are in [Shortcuts](../shortcuts.md).

## Cinematic movement

The camera speeds up, turns and stops softly, as in a film shot, instead of starting and stopping at once. It covers the keys, the
mouse, the wheel and [Focus](#focus), which glides to an item nearby. The movement is the one of the
[free camera videos](photo-and-video.md#video).

**Path:** Top menu > View > Cinematic movement\
**Modes:** `MP` `SP`\
**Since:** 4.7.0

| Option | What it does | Default |
|---|---|---|
| Cinematic movement | Turns the soft movement on. Off, the camera answers at once, as before | On |
| Smoothness | How long the camera glides when it starts and stops (25% to 300%). 100% is the movement of the map videos | 100% |

**Notes:** the speed does not change: with it on or off, the camera reaches the **Camera speed** of the menu and stops in the same place.

## Focus

Takes the camera to an item so that the whole of it fits in the view, whatever its size: close to a small one, far from a big one.

**Path:** Select an item > Right panel > Focus\
**Shortcut:** `F` or double click\
**Modes:** `MP` `SP`

- The camera keeps the side it is looking from when the item is seen from there. When a wall, a roof or the back of the item is in the
  way, it goes to the nearest side from which the item is seen; inside a room it stays inside, on this side of the wall (since 4.7.0).
- The item goes to the part of the map that no panel covers (since 4.7.0).
- It works the same for the items of the project, the objects of the game, several of them together and every button that shows an item
  on the map (the project list, the Map diagnosis, Find and replace, the lists of [Build](build-and-auto-create.md#lists-of-the-project)...).
- In a place that was far away, the camera looks again when the map around the item has loaded, unless it was moved meanwhile.
- A spawn point alone is seen from its front.

## Area sign

The green sign in the bottom left corner of the map shows the region where the camera is (Los Santos, San Fierro, Las Venturas, Red
County, Flint County, Whetstone, Bone County or Tierra Robada), under it the neighborhood or place (Ganton, Downtown...)
when its name is not the same as the region's, and the camera position. Above 900 m, where the game keeps its
interiors, it shows `Interior`.

**Path:** Top menu > View > Show the region sign\
**Modes:** `MP` `SP`

| Action | What it does |
|---|---|
| Click | Opens [Go to](#go-to-teleport) with the coordinate field ready to type (`Ctrl+G`) |
| Right click | Copies the camera position (`x, y, z`, 4 decimals) |

**Notes:** the names are the ones the game shows, read from `data\info.zon` and `text\american.gxt` of the GTA folder
(a translated `american.gxt` gives translated names). Without them, the sign shows only an approximate region.

## Go to (teleport)

Places and interiors with search, or any coordinate. A typed coordinate or a point picked on the map is marked on the
map by an orange marker for 3 seconds.

**Path:** Top menu > Go to\
**Shortcut:** `Ctrl+G`\
**Modes:** `MP` `SP`\
**Since:** 2.0.0

| Option | What it does | Default |
|---|---|---|
| World places | 62 places of the map, in the groups All, Los Santos, San Fierro, Las Venturas and Counties and Countryside. A click puts the camera above the place, out of the buildings, looking at it | ✓ |
| Interiors | 129 interiors of the game, in 18 groups (Missions and Specials, Burglary Houses, Houses and Safehouses, Ammu-Nations and more); each one has the [interior buttons](#interior-buttons). A click takes the camera to the point where the game puts the player coming into that interior, looking the way the game turns the player (from the `enex` lines of the game's `.ipl` files; a few places the game has no entrance for, such as the stadiums, keep their own point and look the longest clear way from it) | |
| Reference points | The [reference points](#reference-points): create, go to and change them | |
| Search place or interior | Filters the list of the open tab by name, area or group (as the list shows them or in Portuguese) or by interior number | |
| Teleport to a coordinate | `x, y, z`, `x y z` or a line such as `SetPlayerPos(playerid, x, y, z);`, then `Go` (or `Enter`); without `z` the camera lands on the ground of the point | The last coordinate typed |
| Pick on the map | Opens the [map of San Andreas](#pick-on-the-map): a click takes the camera to that point | |
| Stay a little behind, looking at the point | The camera stops 14 m behind the point and 7 m above it, looking at it; off, it stands on the point at eye height | On |

**Notes:**
- The tab that was open and the last coordinate are remembered.
- The interiors are always shown, high above the map as in the game, with the same sky, weather and time as the rest of
  the map. Their structures (walls, floors, rooms: pieces 6 m or larger) appear as far as the
  [view distance](#view-menu) goes; the furniture inside appears as the camera comes near.
- The interiors are drawn in the order of the game: the pieces the game draws last (the shadows and stains laid on the
  floors, glass, beams of light) come after the rest, so no floor shows holes under them. The polished floors of the
  houses and safehouses, which the game draws see-through over a mirror image of the room, are drawn whole (here the
  map is under them); glass keeps its transparency. The pieces the game shows only at some hours (the beams of daylight
  and some shadows, from 6:00 to 21:00) follow the time of the [View menu](#view-menu).
- The furniture the game itself sets up when the player walks in (the shelves and fridges of the 24/7 stores, the sofas,
  beds and TVs of the burglary houses) is not placed by the map files (the game picks it from its own list of
  furniture), so the editor shows those rooms empty.
- Each interior of the list takes the camera onto its floor, with the interior number the game gives it (the list is
  checked against the map files of the game).
- A few interiors of the game are down in the map, in or under a building outside (the Abandoned AC Tower, the Atrium,
  the bank of Palomino Creek...). There only their own room counts as the interior: a new entrance made just outside of
  them gets its outside marker, as anywhere else on the map.

### Interior buttons

Each interior of the list has two buttons on its right.

**Path:** Top menu > Go to > Interiors\
**Modes:** `MP` `SP`\
**Since:** 4.5.0

| Option | What it does | Default |
|---|---|---|
| Create an entrance to this interior | Creates a door whose inside marker is that interior (on the game's own exit marker there, where its yellow marker is, with the angle the game makes the player face coming in and its interior number; an interior without an exit marker in the game uses the point where the player appears) and whose outside marker is where the camera is looking, then opens [Entrances and exits](entrances.md) to adjust it. When the camera is inside an interior, the outside side is left to be set (**Use the camera** or **Click on the map** in the window) and the new inside marker is selected on the map with the gizmo and the bar of a new door | |
| Copy teleport code | `MP` Copies the Pawn that takes a player there: `SetPlayerInterior`, `SetPlayerVirtualWorld`, `SetPlayerPos` and `SetPlayerFacingAngle` | |

### Reference points

Named points of the editor, each with its color. They serve as destination to go to, as turning point and as target to
align to.

**Path:** Top menu > Go to > Reference points\
**Modes:** `MP` `SP`\
**Since:** 4.5.0

| Option | What it does | Default |
|---|---|---|
| Type the coordinate | The name, `X`, `Y` and `Z` of the point, then Create the point; a pasted line such as `SetPlayerPos(playerid, x, y, z);` fills the three fields | |
| Click in the 3D world | The point goes where the next click on the 3D map lands (`Esc` gives up) | |
| Pick on the map | Opens the [map of San Andreas](#pick-on-the-map): the point goes where the click lands, on the ground | |
| Point color | The color of the pin and of its tag. The swatch opens the color picker, and the pin and the tag on the 3D map take each color while it is chosen, with the menu still open; **OK** (or a click outside the picker) keeps it, as one step of the undo, and **Cancel** or `Esc` give back the color it had | |
| Name or Go to the point | Takes the camera to the point | |
| Move up / Move down | The two small arrows at the start of the row change the place of the point in the list; dragging the row to another place does the same | |
| Rename | The name becomes a field in the row: `Enter` (or a click outside) keeps it, `Esc` gives up | |
| Move | Puts the point in another place, in the same three ways | |
| Hide on the map / Show on the map | Hides the pin from the 3D map and from the map of Go to; the point still serves as turning point and as target | Shown |
| Delete | Deletes the point, with a confirmation | |

| Where | What it does |
|---|---|
| Map | A pin with the name, the region and the neighborhood (`Los Santos - Downtown`), in the world and in the interiors, near or far; a click on the pin or on its tag goes to the point; dragging the pin or the tag moves the point over the map (`Esc` puts it back, `Ctrl+Z` undoes the move); the eye button of the tag hides the point (it shows again with **Show on the map** in the list), and the trash button below it deletes the point, with a confirmation |
| Go to > Pick on the map | A pin in the color of each point; the one under the mouse grows and shows its name, and a click goes to the point |
| Top menu > Axis > Reference points | The point becomes the turning point of the selection |
| Right panel > Align and distribute > Align | The point is the target of the alignment |

**Notes:**
- The points are kept in the editor settings, not in the project: the same points show in every project, in Multiplayer
  and in Singleplayer, and never go to the export.
- The list shows the region and the neighborhood of each point, like the [area sign](#area-sign).
- `P` never lands on a reference point: it is only picked in the Axis menu.
- Every change to the points (create, rename, move, color, hide, order, delete) is undone and redone with `Ctrl+Z` and
  `Ctrl+Y`, like the changes of the project.

## Pick on the map

A top view of San Andreas over the editor: a click on any point takes the camera there. The picture is the radar of the
game, made from `models\gta3.img` of the GTA folder of the user and kept in the `data` folder (see
[The program folder](../getting-started.md#the-program-folder)).

**Path:** Top menu > Go to > Pick on the map\
**Modes:** `MP` `SP`\
**Since:** 4.5.0

| Option | What it does |
|---|---|
| Click | Takes the camera to the point: the `x` and `y` of the click, landing on the ground of the point like a coordinate without `z` in [Go to](#go-to-teleport) (on the sea and the lakes, on the water instead of its floor) |
| Click on a pin | Takes the camera to that [reference point](#reference-points) (the pin under the mouse grows and shows its name) |
| Mouse wheel, Zoom in and Zoom out | Zoom the map (the wheel toward the mouse pointer) |
| Drag | Moves the map (any mouse button) |
| Fit | Shows the whole map |
| Center on the camera | Brings the camera to the middle of the map |
| `Esc` (or the X) | Closes the map and opens Go to again |

**Notes:**
- The orange arrow is the camera and the way it looks; the coordinates under the mouse pointer show at the bottom.
- Stay a little behind, looking at the point of [Go to](#go-to-teleport) also applies to the click.
- The map covers -3000 to 3000 on both axes. Without the radar of the game (a `gta3.img` without it) the window shows a
  grid of 500 m with the coordinates instead, and a click still works.

## View menu

What the editor shows and how the camera moves. The choices are remembered.

**Path:** Top menu > View\
**Modes:** `MP` `SP`

| Option | What it does | Default |
|---|---|---|
| **Camera** | | |
| View distance | How far the map is drawn (150 to 2500 m); it sets how far the LODs and the structures of the interiors of the game reach | 500 m |
| Camera speed | Speed of the free camera (2 to 300) | 25 |
| Cinematic movement, Smoothness | The camera speeds up, turns and stops softly (see [Cinematic movement](#cinematic-movement)) | On, 100% |
| **Environment in the editor** | | |
| Weather (0 to 45) | Weather shown in the editor: the number, or its name in the list of the weathers of the game beside it | 10 |
| Time (HH:MM) | Time of day shown in the editor (also the time of the lights of the models, and of the models of the game that are only there at some hours, such as the lit windows of the night and the beams of daylight of the interiors) | 10:00 |
| Brighten the night and the interiors | The night and the interiors of the game are very dark. On, they are brighter, to see what is edited; off, they are as in the game (see [Sky and light](#sky-and-light)) | On |
| Show the rain, lightning and sand of the weather | The rain falls around the camera and splashes on the ground, the lightning lights up the sky, the sandstorm blows by and the sun dazzles, as in the game; off, only the sky and the light change with the weather (since 4.7.0) | On |
| Play the sound of the rain and thunder | The rain and the thunder of the game while you edit, at the volume of the sounds of the editor (since 4.7.0) | Off |
| **Images, photo and video** | | |
| Add image | Puts a reference image on the map; the images of the project are listed below it (see [Reference images](#reference-images)) | |
| Quick photo, Photo and video | A photo without the interface (`F8`), a poster seen from above and a video of the map (see [Photo and video](photo-and-video.md)) | |
| **What shows on the map** | | |
| Show the collision | What players, vehicles and shots hit, with a color for each kind of surface (see [Collision view](collision-view.md)) | Off |
| Show LOD in the distance | Draws the LOD models far away | On |
| Show water | Draws the water of the sea, the rivers and the lakes as the game does: its water texture in two layers, almost opaque, with the color the game gives it at the weather and the time of this menu (dark green by day, almost black at night); the sea goes on beyond the edges of the map up to the horizon. The water of an interior (the pool of Madd Dogg's mansion) appears, like the structures of the interiors, only within the view distance. Checkpoints, race checkpoints and the 3D texts of `MP` are drawn over the water, as in the game. The water is a surface for the [items](editing.md#items-on-the-water); off, what is placed goes to its floor | On |
| Show the motion of the water | Near the camera the waves rise and fall (higher on the open sea and in windy weather, as in the game) and the texture of the water sways in a small circle (wider in windy weather); off, the water stays still | On |
| Show ground vegetation | `SP` Draws the grass, bushes and rocks the game places on the ground (see [Ground vegetation](../singleplayer/ground-vegetation.md)) | On |
| Show the region sign | The green [area sign](#area-sign) in the bottom left corner of the map | On |
| Show selection box | A box around the selection | Off |
| Show a crosshair in the middle of the screen | A discreet crosshair showing where the camera looks | Off |
| Show the performance counter | In the bottom right corner of the map: how many frames per second the 3D map draws and how many objects of the game are loaded around the camera (each number tells what it is under the mouse) | On |
| Mark the clicked point | A red circle marks the point of the world that was clicked | On |
| Show the names of the particles | The name of each particle emitter under its box | On |
| Show the animations of the objects | Windmills, turning signs, waterfalls, blinking lights and the rest the game animates | On |
| Show the animation of Actors and NPCs | Actors and NPCs move as in the game: they breathe while standing, play their animation and walk in the preview of a NPC; off, each one stands still in its pose (see [Actors that move as in the game](actors.md#actors-that-move-as-in-the-game)) | On |
| Show shadows and street lamp light on the ground | The trees, wires, signs, bridges and vehicles have their shadows, which turn and stretch with the hour, and at night the street lamps light the ground under them, with the data of the game itself | On |
| Show the links of the attached objects | With the item selected and the camera near, a line joins an attached object to the vehicle or object it is fixed to | On |
| Show streaming density | `MP` Colored squares over the map: how many objects a player has nearby in each place, against the limit (see [Streaming density](map-diagnosis.md#streaming-density)) | Off |
| **Editing** | | |
| Move the gizmo toward the camera | The gizmo slides over the object toward the camera and gets smaller as the camera comes near | On |
| When removing a building or making it editable, take its LOD along | The LOD is removed with a map building, or goes with it when it is made editable (see [Map buildings](editing.md#map-buildings-remove-or-make-editable)) | On |
| Collapse side menus when moving the camera | The side menus collapse while the camera moves and come back when it stops | Off |
| **Top bar** | The design of the top bar: **Two rows** or **Categories** (see [Interface](interface.md#top-bar)) | Two rows |
| Arrange the top bar | Only in two rows: the order of the buttons and which ones show (see [Interface](interface.md#arrange-the-top-bar)) | |

**Notes:** the animations, particles and lights are described in
[Interface](interface.md#objects-that-move-as-in-the-game).

## Reference images

A photo, a plan or a drawing to build over: lying on the ground of the map, or fixed on the screen in front of the 3D map
to copy a photo from its point of view. The images stay in the editor only: they are saved with the project (with its
versions, its backup and the project file that is exported and imported) and never go into an export or the mod.

**Path:** Top menu > View > Add image\
**Modes:** `MP` `SP`\
**Since:** 4.7.0

| Option | What it does | Default |
|---|---|---|
| Add image | Opens a PNG, JPG, WebP, BMP or GIF file and lays it on the ground in front of the camera (pictures larger than 2048 pixels are reduced) | |
| An image of the list | Opens the settings of the image (a click on an unlocked image on the map does the same) | |
| Eye of an image | Hide the image / Show the image | Shown |
| Lock of an image | Lock: the image stays in place and clicks go through to the map / Unlock: the image can be dragged and clicks stop on it | Unlocked |
| Name | The name of the image in the lists | The file name |
| On the ground / On the camera | Where the image is | On the ground |
| Opacity | How much of the map shows through the image | 60% |
| X, Y, Height (Z), Turn (degrees), Width (m) | On the ground: the center of the image, its height, its rotation and its width on the map (the height follows the picture) | |
| On top of everything | On the ground: the image appears over the terrain and the objects, with nothing in front of it | Off |
| Bring in front of the camera | On the ground: moves the image to the place the camera looks at | |
| Match by two points | On the ground: mark two points on the image (with **Zoom** to be precise), like two corners you know, then type where each one is on the map (X and Y) or use **Pick on the map**. **Apply** moves, turns and sizes the image so both points fall in place | |
| Size (%), Sideways (%), Upwards (%) | On the camera: the size of the image on the screen and how far it moves from the middle | 100%, 0, 0 |
| Field of view | On the camera: the field of view of the editor camera while the image is shown, to match the lens of the photo | 65° |
| Save the current camera / Go to the saved camera | On the camera: keeps where the camera is and where it looks, and comes back to it | |
| Replace the image | Opens another file for the same image, keeping where it is | |
| Delete the image | Takes the image out of the project, after a confirmation | |

**Notes:**
- Unlocked, an image on the ground is dragged on the map with the mouse and a click on it opens its settings; an image on
  the camera is dragged with the mouse and the mouse wheel changes its size. Locked, the mouse works on the map.
- Only one image on the camera shows at a time. With none shown, the field of view of the camera goes back to normal.
- An image on the camera starts locked: move the camera until the lines of the map match the ones of the photo.
- Every change of an image is undone with `Ctrl+Z`. A project has at most 30 reference images.

## Sky and light

The sky, the sun, the clouds, the fog and the light of the models follow the weather and the time of the
[View menu](#view-menu) with the numbers of the game itself (`data\timecyc.dat` of the installed game, so a mod that
replaces the file shows too).

**Path:** Top menu > View > Weather (0 to 45)\
**Modes:** `MP` `SP`\
**Since:** 4.6.0

- The colors go smoothly from one hour of the file to the next, as in the game, and the areas of the game with light of
  their own are respected.
- The rooms of the game have the light the game gives to each one (`SP`).
- **Brighten the night and the interiors** keeps the dark hours readable. It only changes what the editor shows.
- The weather is in the map too, around the camera: rain with its splashes, lightning, sandstorms and the glare of the sun (since 4.7.0). **Show
  the rain, lightning and sand of the weather** turns them off, and **Play the sound of the rain and thunder** turns their sound on.
- In Singleplayer, the changes of the project's [Sky and weather](../singleplayer/sky-and-weather.md) show too (since 4.7.0).
- If the file is missing or cannot be read, the editor uses the simple sky of the earlier versions.

## Click coordinates

The bar at the top of the right panel shows the point of the map hit by the last click (X, Y and Z, with 4 decimals),
with a button to copy it and another to take the camera there.

**Path:** Right panel > Click coordinates\
**Modes:** `MP` `SP`\
**Since:** 2.5.0

| Option | What it does | Default |
|---|---|---|
| Copy click coordinates | Copies the coordinates as `x, y, z` | |
| Click to copy | A click on the numbers also copies them | |
| Teleport camera to this coordinate | Takes the camera there: 10 m south of the point and 6 m above it, looking at it | |
