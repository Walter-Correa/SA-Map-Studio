# Cameras

[← Documentation Hub](../README.md)

- [Fixed cameras](#fixed-cameras)
- [Movements](#movements)

---

## Fixed cameras

`SetPlayerCameraPos` + `SetPlayerCameraLookAt` from the current view: set the editor view the way you want the player
to see it and add the camera. It looks at the point in the center of the screen.

**Path:** Left panel > Cameras > Fixed cameras\
**Modes:** `MP`\
**Since:** 2.0.0

| Option | What it does | Default |
|---|---|---|
| Add camera with the current view | Adds a camera with the position and the looked-at point of the editor view | |
| Camera name | Name of the camera (and of its function in the code) | Camera 1, Camera 2... |
| View in the editor | Puts the editor view where the camera is | |
| Use the current view | Moves the camera to the current view | |
| Copy the code | Copies the function of this camera | |
| Delete | Deletes the camera (asks first) | |
| LookAt | CAMERA_CUT (direct) / CAMERA_MOVE (smooth): how `SetPlayerCameraLookAt` gets there | CAMERA_CUT (direct) |

Each camera shows its position (`Pos`) and the point it looks at.

**Export:** one function per camera, `CameraShot_<name>(playerid)` (in the export of the map, `Cam_<map>_<name>`), with
`SetPlayerCameraPos` and `SetPlayerCameraLookAt`.

## Movements

Full movements with `InterpolateCameraPos` + `InterpolateCameraLookAt`: several points, time, hold and type of each step
(`CAMERA_MOVE` / `CAMERA_CUT`), path drawn on the map and a preview in the editor. Each point is a view: the camera goes
from one point to the next in the chosen time.

**Path:** Left panel > Cameras > Movements\
**Shortcut:** `Esc` (stops the preview)\
**Modes:** `MP`\
**Since:** 2.0.0

| Option | What it does | Default |
|---|---|---|
| New movement starting at the current view | Adds a movement whose first point (*Start*) is the current view | |
| Open / Close (path button) | Shows the points of the movement; only the open movement is drawn on the map | |
| Movement name | Name of the movement | Movement 1, Movement 2... |
| Preview in the editor / Stop the preview | Plays the (approximate) movement in the editor; `Esc` or *Stop (Esc)* stops it | |
| Copy the code | Copies the function of this movement | |
| Delete | Deletes the movement (asks first) | |
| Add a point with the current view | Adds a point at the end | |
| At the end | Go back behind the player / Stay still at the last point / Repeat from the start | Go back behind the player |

Each point has:

| Option | What it does | Default |
|---|---|---|
| Camera name | Name of the point (a comment in the code) | Start, then `Camera 1`, `Camera 2`... (in the language of the interface) |
| View in the editor / Use the current view | Shows the point / moves it to the current view | |
| Move up / Move down | Swaps the view with the point above or below (the times stay in place) | |
| Delete | Deletes the point | |
| Time to here (ms) | Time from the point before to this one (from 1) | 3000 |
| Wait here (ms) | Time the camera holds on this point | 0 |
| Type | CAMERA_MOVE (smooth) / CAMERA_CUT (cut) | CAMERA_MOVE (smooth) |

The camera starts at the first point, which has no time. The movement shows how many points it has and its total time.

**Export:** the code of the cameras goes with the export, without warnings (option *Cameras (points and movements)* of
[Export](export.md)). Each movement is a public function `CameraMove_<n>(playerid, step)` (in the export of the map,
`CamMove_<map>_<n>`) that runs each step with `InterpolateCameraPos`, `InterpolateCameraLookAt` and a `SetTimerEx` for the
next one; at the end it calls `SetCameraBehindPlayer`, stays still or starts again. Call it with step 0.

**Notes:** the only movement of a project opens by itself. The preview is approximate.
