# Photo and video

[← Documentation Hub](../README.md)

Pictures and videos of the map, made by the editor itself: a photo without the interface up to 4 times the size of the
screen, a poster of a region seen from above with a legend of the items, and a video that circles the selection, flies
along a camera path or records [Test in editor](test-in-editor.md). They are saved as files (the editor window asks where,
starting in the downloads folder): the map, the weather and time of the project and the exports do not change.

- [Quick photo](#quick-photo)
- [The Photo and video window](#the-photo-and-video-window)
- [Photo](#photo)
- [Poster](#poster)
- [Video](#video)
- [What is saved](#what-is-saved)
- [Limits](#limits)

---

## Quick photo

**Path:** Top menu > View > Quick photo\
**Shortcut:** `F8`\
**Modes:** `MP` `SP`\
**Since:** 4.7.0

A photo of the map as the camera sees it now, without the interface, with the size, the markers and the weather and time
of the [Photo](#photo) tab of the window. While it is made, a window in front of the editor shows the parts being drawn: until it ends only **Cancel** (or Esc)
works, so nothing changes in the middle of the photo. What is selected does not show as selected.

## The Photo and video window

**Path:** Top menu > View > Photo and video\
**Modes:** `MP` `SP`\
**Since:** 4.7.0

Three tabs: **Photo**, **Poster** and **Video**. The options at the top are for the three. The choices of the window are
remembered by the editor; the [video paths](#flight-along-a-camera-path) are part of the project.

| Option | What it does | Default |
|---|---|---|
| Other weather and time only in the photo or video | Uses the time and the weather below while the photo, the poster or the video is made. The weather and time of the project and of the View menu do not change, and nothing goes into the undo history | Off |
| Time (HH:MM) | The time of day of the picture (the light, the sky, the lights of the models and the models that are there only at some hours) | 12:00 |
| Weather (0 to 45) | The weather of the picture: the number, or its name in the list beside it | 1 |
| Show the editor markers | Keeps the boxes, lines, icons and areas that only the editor shows. Off, only what the game draws stays: the map, objects, vehicles, actors, pickups, 3D texts, checkpoints and water. The gizmo never shows | Off |

## Photo

**Path:** Top menu > View > Photo and video > Photo\
**Modes:** `MP` `SP`

| Option | What it does | Default |
|---|---|---|
| Photo size | **Same as the screen**, **2 times**, **3 times** or **4 times** the size of the map area of the editor; the size in pixels is shown below | 2 times |
| Take the photo | Takes the photo (a `.png`) | |

**Notes:**
- A big photo is drawn in parts of up to 2048 pixels, joined with no seam. The map stands still while the parts are
  drawn: the water, the particles, the moving objects and the NPCs are at the same moment in all of them.
- The map area of the editor sets the shape of the photo: with the side menus collapsed (`F10`) it is wider.
- **Quick photo** (`F8`) uses these options.

## Poster

**Path:** Top menu > View > Photo and video > Poster\
**Modes:** `MP` `SP`

A picture of a region seen straight from above, with north up, without perspective (like a plan). The sky and the ground
vegetation are left out; the light is the one of the time chosen.

| Option | What it does | Default |
|---|---|---|
| Region | **All the items of the project**, **The selected items** or **Around the point the camera looks at** | All the items of the project |
| Width around the camera (m) | Only for **Around the point the camera looks at**: the side of the square (50 to 6000 m) | 400 m |
| Margin (m) | Only for the items: the space around them (0 to 500 m) | 20 m |
| West (X), East (X), South (Y), North (Y) | The edges of the region, filled in from the choice above; they can be changed (5 to 6000 m on each side) | |
| Longest side of the image | 2048, 4096 or 8192 pixels; below it, the size of the region, of the image and the meters per pixel | 4096 pixels |
| Legend of the items | A band below the poster with the name of the project, the size and the coordinates of the region, how many objects are in it, how many items of each other kind with the symbol each one has on the map (vehicles, actors or NPCs, pickups, checkpoints, map icons, 3D texts, the spawn point), a scale bar and the north | On |
| Make the poster | Makes the poster (a `.png`) | |

**Notes:**
- A region of up to 900 m is loaded once. A bigger one is drawn in parts of up to 500 m, and the map of each part is
  loaded before it is drawn ("Loading the map of part 2" on the bar).
- The models are drawn however far they are from the camera, without the LOD.

## Video

**Path:** Top menu > View > Photo and video > Video\
**Modes:** `MP` `SP`

| Option | What it does | Default |
|---|---|---|
| Mode | **Orbit around the selection**, **Flight along a camera path**, **Free camera around the map** or **Recording of Test in editor** | Orbit around the selection |
| Resolution | 1280 × 720, 1920 × 1080, 2560 × 1440 or 3840 × 2160; below it, the size of the file and the duration | 1920 × 1080 |
| Frames per second | 24, 30 or 60 | 30 |
| Record the video | Starts the video (a `.webm`) | |

The video is made frame by frame: each frame is one frame of time of the map (1/30 of a second at 30 frames per
second) for the water, the particles, the moving objects, the NPCs, the lights and the sky, however long the computer
takes to draw it. The video plays smoothly at its speed even when the computer is slow: only the recording takes longer.
A bar over the map shows the frames, the time left and **Stop**, which ends the video and keeps what was recorded.

The file is a WebM (VP9, or VP8 where VP9 is missing), made with the WebCodecs of the window of the editor. Without it,
the **Video** tab says so and the photo and the poster still work.

### Orbit around the selection

| Option | What it does | Default |
|---|---|---|
| Duration (s) | 2 to 600 seconds | 12 |
| Turns | 0.25 to 10 turns in that time | 1 |
| Turn clockwise | The direction of the turn | Off |

The camera starts where it is and circles the middle of the selected items (with nothing selected, the point it looks
at), at the same distance and height, always looking at it.

### Flight along a camera path

| Option | What it does |
|---|---|
| Path | The video paths of the project; in Multiplayer also the **Camera movements of the project** (edited in the [Cameras](../multiplayer/cameras.md) window, and played as in its preview) |
| Path name, New path, Delete | Name, create and delete a video path; a new path starts where the camera is |
| The points | Each point is a position and direction of the camera, with the seconds to reach it from the point before. **Go** takes the camera to the point, **Use the camera** replaces it with the current camera, × deletes it |
| Add the current camera as a point | Adds a point at the end |

The camera flies along a smooth curve through the points, at the speed the times give. A path needs at least 2 points.

### Free camera around the map

Records the camera while you move it around the map, with the mouse and the keys of always ([Map and camera](map-and-camera.md)).

1. Click **Record the video**: the window closes and a bar appears over the map.
2. Take the camera to the start and click **Record** (or `Enter`). Nothing is recorded before that; **Cancel** (or `Esc`)
   gives up.
3. Move the camera. **Stop** (or `Esc`) ends and saves the video.

| Option | What it does | Default |
|---|---|---|
| Smooth the camera movement | The video follows the camera softly, without the jerks of the mouse | On |

The map runs at the pace the computer draws each frame: on a slow computer it moves slower while it records, and the video is
smooth.

### Recording of Test in editor

Starts [Test in editor](test-in-editor.md) where the camera looks and records until **Stop** is pressed or the walk ends (`Esc` lets go of the
mouse, to use the bar; pressed again, it stops the recording). From the bar of a walk already going on, it records from that moment. The game runs at the pace the computer draws each frame: on a slow
computer it is slower while it records, and the video is smooth. The screen of the game (radar, clock, TextDraws, messages) is in the
video, in the shape of the video; **Game HUD**, on the bar of the walk, takes it off before the recording starts.

The photo, the free camera and the turn around a point also work during the walk, from **Photo and video** on its bar: the walk goes on while
the camera films it. **Photo with the game screen** puts the health, the radar, the texts and the TextDraws over the photo.

## What is saved

- The photos and the posters (`.png`) and the videos (`.webm`) are named after the project with the date and time. The
  editor window asks where to save each one, starting in the downloads folder (in a browser, they go to its downloads).
- The video paths are saved with the project: in the project file, in its versions, in the undo history, and in
  [Import](import.md) of a project file (with **Merge with the current project** they are added to the ones there).
- Nothing goes into the Pawn, IPL, CLEO or mod exports.

## Limits

- A video lasts up to 600 seconds, without sound.
- A poster covers 5 to 6000 m on each side. The largest image the graphics card can draw limits 8192 pixels.
- The speed depends on the graphics card: without one (drawing by software), a frame of 1920 × 1080 of a big map takes
  more than a second.
