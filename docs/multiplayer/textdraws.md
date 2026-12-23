# TextDraws (visual editor)

[← Documentation Hub](../README.md)

- [TextDraw editor](#textdraw-editor)
- [Texts and boxes](#texts-and-boxes)
- [Sprites (Font 4)](#sprites-font-4)
- [3D model preview (Font 5)](#3d-model-preview-font-5)
- [Progress bars](#progress-bars)
- [TextDraw effects](#textdraw-effects)
- [Includes of the exported code](#includes-of-the-exported-code)

---

## TextDraw editor

Visual editor on the native SA-MP screen (640x448, stretched to the shape of the chosen screen) with rulers, guides,
a magnet, margins and grid; texts use GTA SA's own fonts (`fonts.txd` and `fonts.dat`), so what you see in the editor
is what you see in the game.

**Path:** Top menu > TextDraws\
**Shortcut:** arrows move the selected TextDraw (`Shift` = 0.1)\
**Modes:** `MP`\
**Since:** 3.0.0

| Option | What it does | Default |
|---|---|---|
| HUD / GTA SA Screen | Shows a game screenshot behind the TextDraws (`compile-sources/css/game_bg.png`) | On |
| Grid | Shows the grid every 10 units; when zoomed in close, also every unit | On |
| Margins and safe area | Shows the margin of the screen and hatches the places of the game HUD (radar, weapon, health and money), where a TextDraw would cover it or be covered | On |
| Rulers and guides | Shows the rulers in units on the top and left edges, the guides and the mouse position | On |
| Magnet | While moving or resizing, the edges and the centre of the items snap to the guides, the margin, the HUD areas, the centre of the screen and the edges and centres of the other items (since 4.5.0) | On |
| Guides | Margin (units) of the screen, the lists of Vertical (X) and Horizontal (Y) guides with their exact positions, X guide / Y guide to add one and Delete all guides (since 4.5.0) | Margin 20 |
| Screen | Shape of the player's screen: 4:3, 16:10, 16:9 or 21:9. The 640x448 screen is stretched like in the SA-MP client, and the label shows how much wider a unit is than tall (since 4.5.0) | 16:9 |
| Zoom − / + (and the button with the %) | Zooms out or in, up to 3200%, with a sharp screen; the % button resets it to 100% | |
| Standard screen | Puts the screen back to 16:9 and the zoom to 100% (since 4.5.0) | |
| Expand | Makes the window fill the editor area, and back to its default size | |
| + Text / + Box / + 3D Model / + Sprite / + Progress Bar | Adds an item of that kind (see the sections below) | |
| Items | The list of TextDraws in creation order: the one at the bottom of the list is on top | |
| Back / Backward / Forward / Front | Moves the selected item behind all of its group, one layer back, one layer forward or in front of all of its group | |
| Group / Ungroup | Joins the selected items in a group, or splits it: a click on any item of a group picks the whole group (since 4.5.0) | |
| Lock | Locks the selected items (also the lock button on each line of the list): a locked item is not picked or moved on the screen, only in the list (since 4.5.0) | |
| Duplicate | Copies the selected item right under it (or above it, when it does not fit on the screen), in the same column | |
| Copy Pawn | Copies the Pawn code of every TextDraw of the project, with the includes it needs | |
| Delete | Deletes the selected items | |
| Done | Closes the editor | |

| Key / mouse | What it does |
|---|---|
| Drag an item | Moves it |
| Drag a side or a corner of the selected item | Resizes it: over a side or corner the mouse shows its double arrow, and the opposite side stays in place. A text changes its letter size, a box its width (`TextDrawTextSize`) and height, a sprite, a model preview or a progress bar its width and height (since 4.5.0) |
| `Shift` or `Ctrl` + click | Selects several items: they can only be moved or deleted together |
| Mouse wheel | Zooms the screen; with zoom, dragging the background pans it |
| Drag from a ruler | Creates a guide; dragging a guide moves it, dropping it back on the ruler deletes it |
| Double click on a guide | Types its exact position |
| `Alt` while dragging | Moves or resizes without the magnet |
| `Alt` + click | Picks one item of a group alone |
| `Ctrl+G` / `Ctrl+Shift+G` | Groups / ungroups the selected items |
| Arrows | Move the selected items 1 unit (`Shift` = 0.1) |
| `Ctrl+Z` / `Ctrl+Y` | Undo / redo: every change is a step (position, size, text, colors, font, alignment, shadow, outline, box, model, guides, locks, groups, order, delete, duplicate...); a field typed in is one step until a pause, and selecting alone is not a step. What changes in the TextDraws is a step of the project too: after the editor closes, `Ctrl+Z` on the map undoes it (the guides only here) (since 4.5.0) |
| `Ctrl+D` | Duplicates the selected item (one item only) |
| `Delete` | Deletes the selected items |

**Notes:**
- SA-MP draws in creation order: the first one is under and the last one on top. PlayerTextDraws (and bars) are always
  on top of the global ones, so the order buttons work inside each group.
- New TextDraws are PlayerTextDraws by default.
- SA-MP stretches the 640x448 screen to the whole game window, so the same TextDraw is wider on a wide screen: a unit
  is 0.93 times as wide as tall on 4:3, 1.12 on 16:10, 1.24 on 16:9 and 1.66 on 21:9. Check round shapes and sprites
  on the screens your players use.
- The guides, the margin, the locks and the groups are saved in the project; they only help the editing and do not
  change the exported code.

## Texts and boxes

The fields of the selected TextDraw. A progress bar only shows the position and the color, plus its own fields (see
[Progress bars](#progress-bars)).

**Path:** Top menu > TextDraws > + Text\
**Path:** Top menu > TextDraws > + Box\
**Modes:** `MP`

| Option | What it does | Default (+ Text / + Box) |
|---|---|---|
| Text | The text, with the game's color codes (`~y~`, `~r~`...); `Enter` starts a new line and the field shows it as `~n~`, like the exported code (since 4.5.0) | `NEW TEXT` / `_` |
| Pos X (0-640) / Pos Y (0-448) | Position on the screen | 320, 200 / 200, 150 |
| Font | Font 0: Diploma / Gothic, Font 1: Chalet / Normal, Font 2: Bank Gothic, Font 3: Pricedown / GTA, Font 4: Sprite / TXD, Font 5: 3D Model Preview | Font 1 |
| Alignment | 1: Left, 2: Center, 3: Right | 2: Center / 1: Left |
| Letter Size X / Letter Size Y | Letter size; resizing on the screen takes each one down to 0.05 | 0.35, 1.4 / 0, 5 |
| Keep proportions | While resizing or typing a letter size, the letters take the standard shape: Letter Size Y four times X (for example 0.5 and 2.0), the 1:4 that open.mp advises, which on screen is the 1:2 of the game's own HUD texts (the game halves the TextDraw Y). Kept between sessions (since 4.5.0) | Off |
| Box end (X) / Line end (X) / Text Size X | `TextDrawTextSize` X: with the left alignment, where the box ends (*Box end (X)*) or, without a box, where the lines break (*Line end (X)*); the text size X with center or right; *Width* with fonts 4 and 5 | 0 / 440 |
| Text Size Y / Box width / Line width | `TextDrawTextSize` Y: with the center alignment, the width of the box (*Box width*) or, without a box, of the lines (*Line width*); *Height* with fonts 4 and 5 | 640 / 0 |
| Text Color / Text Opacity | Color of the text, with its transparency (0 to 100) | White |
| Enable Box | Draws the box, with its color and opacity (0 to 100) | Off, black 50% / On, black 50% |
| Outline | Outline (`TextDrawSetOutline`) | Off |
| Shadow | Shadow (`TextDrawSetShadow`) | Off |
| Proportional | Proportional letters (`TextDrawSetProportional`) | On |
| Clickable | The player can click it (`TextDrawSetSelectable`) | Off |
| PlayerTextDraw | On: a PlayerTextDraw for each player; off: a global TextDraw | On |
| Effect (TextDrawFX) | An animation of the TextDraw in the game (see [TextDraw effects](#textdraw-effects)) | None |

**Export:** a global TextDraw uses `TextDrawCreate` and the `TextDraw*` functions, created once and shown to each player
(`TextDrawShowForPlayer`); a PlayerTextDraw uses `CreatePlayerTextDraw` and the `PlayerTextDraw*` functions with
`playerid`, created and shown for each player (`PlayerTextDrawShow`).

**Notes:**
- The game breaks the lines of a text by its `TextDrawTextSize` even without a box: on the left at TextSize X, in the
  center at the width TextSize Y, and on the right when a line would pass the left edge of the screen. The editor breaks
  them in the same places. Changing the alignment, moving, resizing or turning a sprite or model back into a text keeps a
  text without a box breaking in the same places, and never one word per line (since 4.5.0).
- The text of a new TextDraw is in the language of the interface, or in English when it has letters the
  TextDraw fonts cannot show.

## Sprites (Font 4)

Sprites from a gallery of 548 game sprites, with the Pawn line of each one.

**Path:** Top menu > TextDraws > + Sprite\
**Path:** Top menu > TextDraws > Open Sprite Gallery\
**Modes:** `MP`

| Option | What it does | Default |
|---|---|---|
| Open Sprite Gallery | Opens the gallery (shown for font 4) | |
| Search | Search by name or library (arrow, radar, LD_BEAT, card, crosshair...) | |
| Libraries | All, Imported models, HUD & Radar, Fonts, Maps, Shapes (LD_BEAT), Cards (LD_CARD), Poker (LD_POKE), Roulette (LD_ROUL), Slot Machine (LD_SLOT), Tattoos (LD_TATT), Chat (LD_CHAT), Racing (LD_OTB), Space (LD_SPAC), Screens & Intros | All |
| Use Sprite | Puts the chosen sprite in the TextDraw; the panel shows its preview, TXD library and Pawn code | |

A new sprite is `hud:radardisc`, 64 x 64, at 290, 210.

**Notes:** *Imported models* shows the pictures of the [custom models](../both-modes/custom-models.md) of the project
(`mdl-<id>:<texture>` sprites, for SA-MP 0.3.DL and open.mp). The sprites are drawn from the GTA folder of the user.

## 3D model preview (Font 5)

Vehicles, skins and objects in the TextDraw with rotation (RX, RY, RZ) and zoom, drawn as the SA-MP client does.

**Path:** Top menu > TextDraws > + 3D Model\
**Modes:** `MP`

| Option | What it does | Default |
|---|---|---|
| Model (ID) | The model shown | 411 |
| Zoom | Zoom of the model | 1.0 |
| Rot X / Rot Y / Rot Z | Rotation of the model | -16, 0, -55 |

A new 3D model is 110 x 100 at 270, 190, with the vehicle colors 1 and 1.

**Export:** `TextDrawSetPreviewModel`, `TextDrawSetPreviewRot` (with the zoom) and `TextDrawSetPreviewVehCol` (or their
`PlayerTextDraw*` versions).

## Progress bars

Progress bars of the Progress Bar Plus include (`ProgressBar.inc`, https://github.com/Walter-Correa/Progress-Bar-Plus,
included in the test server) in the four directions, drawn as in the game, as a bar, a ring of segments or a growing
circle.

**Path:** Top menu > TextDraws > + Progress Bar\
**Modes:** `MP`

| Option | What it does | Default |
|---|---|---|
| Name | Name of the bar in the *Items* list (the exported variable is `progress_0`, `progress_1`... in creation order) | `progress_0`, `progress_1`... |
| Model | Bar / Segment ring / Circle (`style` of `CreatePlayerProgressBar`) | Bar |
| Segments (4 to 60) | Ring: number of segments (each one uses 2 PlayerTextDraws) | 24 |
| Segment scale (0.1 to 3) | Ring: size of each segment (1 = default, 2 = double, 0.5 = half) | 1 |
| Width / Height | Size of the bar; minimum in the game: bar 3 x 3, circle 8 x 8, ring 16 x 16 | 120 x 12 |
| Minimum value | Value of the empty bar (`SetPlayerProgressBarMinValue`) | 0 |
| Maximum value | Value of the full bar | 100 |
| Current value | The value shown | 60 |
| Fill smoothly when it appears | `InterpolatePlayerProgressBarValue`: when it appears, the bar goes from *Start at* to the current value in *Duration (ms)* | Off, 0, 500 ms |
| Auto fill | `AutoFillPlayerProgressBar`: the bar fills from the current value up to *Fill up to*, holds, goes back and repeats | Off, the maximum value |
| Direction | Right / Left / Up / Down (bar only) | Right |
| Border (0 or 0.5 to 5.0) | Thickness of the border (the top and bottom one is 1.25 times larger to look the same on the screen); 0 leaves the bar without a border (`PB_BORDER_NONE`). The maximum depends on the size of the bar | 1 |
| Border in the default color (black) | Off: a *Border color* of its own | On |
| Color by value (gradient) | `SetPlayerProgressBarGradient`: the color changes with the value, from the *Empty color* to the *Full color*, through a *Middle color* when it is on; *Invert* puts the full color at the start | Off (red, yellow, green) |
| Text on the bar | `SetPlayerProgressBarLabel`: a text over the bar that shows the value | Off |
| Text | `{PERCENT}%`, `{PERCENT}`, `{VALUE}`, `{VALUE}/{MAX}`, `{MIN} - {MAX}`, `{MIN}`, `{MAX}` | `{PERCENT}%` |
| In the bar color / Text color | The text in the bar color, or a color of its own | Off, white |
| Alignment / Font | Left / Center / Right; font 0 to 3 | Center, 1 |
| Orientation | Automatic (on a tall and narrow bar the letters go one below the other) / Horizontal / Vertical | Automatic |
| Automatic size / Size X / Size Y | Off: the letter size of the text | On |
| Offset X / Offset Y | Moves the text | 0 |
| Blink (BlinkPlayerProgressBar) | The bar blinks | Off |
| Interval (ms) | Time between each switch (50 to 60000) | 250 |
| Duration (ms, 0 = endless) | Total blink time; 0 blinks until stopped | 0 |
| Blink in the bar color / Blink color | Off: blinks in a color of its own | On |
| Blink the border in another color / Border color while blinking | The border blinks in another color | Off |

The color of the bar is the *Text Color* and *Text Opacity* of the TextDraw. A new bar is red, at 260, 300.

**Export:** parameter order:
`CreatePlayerProgressBar(playerid, x, y, width, height, color, max, direction, border, bordercolor, style, segments, segmentscale)`,
followed by `SetPlayerProgressBarMinValue`, `SetPlayerProgressBarGradient`, `SetPlayerProgressBarLabel`,
`SetPlayerProgressBarValue`, `ShowPlayerProgressBar`, `InterpolatePlayerProgressBarValue`, `AutoFillPlayerProgressBar` and
`BlinkPlayerProgressBar`.

**Notes:**
- A progress bar is always per player (like a PlayerTextDraw) and has no effect.
- A lying bar up to 4.5 high is shown with the height the include gives it in the game (2.5 times, at least 6).
- With open.mp the filled part is resized in place and is created together with the bar, so TextDraws made after the bar
  stay on top of it.

## TextDraw effects

Each TextDraw can have one of the 38 effects of the TextDrawFX include (`TextDrawFX.inc`,
https://github.com/Walter-Correa/TextDrawFX, included in the test server), chosen in the *Effect (TextDrawFX)* list of
the editor with the fields of its function and a live preview with the same timings as the game. *See again* starts the
preview over.

**Path:** Top menu > TextDraws > Effect (TextDrawFX)\
**Modes:** `MP`\
**Since:** 4.1.40

Every effect also has **Repeat** (off). The effects that do not fit the TextDraw are greyed out in the list: "fonts
0–3" needs a text font, "font 5" a 3D model preview. *Curve* is Linear, Ease in, Ease out, Ease in-out or Bouncing;
*Direction* is Left to right, Right to left or Back and forth; *Burst* is Sphere, Fan, Rocket, Ring or Fountain.

| Effect | Function | TextDraws | Fields (default) |
|---|---|---|---|
| Blink | `BlinkPlayerTextDraw` | any | Interval (ms) (500), Duration (ms, 0 = endless) (0), Show character by character (off), Blink color (empty = vanishes) |
| Typewriter | `TypewriterPlayerTextDraw` | fonts 0–3 | Text (empty = the TextDraw one), Interval (ms) (50), Duration (ms, 0 = endless) (0) |
| Fade in | `FadeInPlayerTextDraw` | any | Duration (ms) (1000), The box too (on), Final opacity (0 to 255) (255), Hide at the end (off) |
| Fade out | `FadeOutPlayerTextDraw` | any | Duration (ms) (1000), The box too (on), Hide at the end (on) |
| Change color | `FadeColorPlayerTextDraw` | any | Start color (the TextDraw one), Final color (red), Duration (ms) (1000), The box too (off), Start color of the box, Final color of the box, Curve (Linear) |
| Change size | `ScalePlayerTextDraw` | fonts 0–3 | Start size X / Y (40% of the letter size), Final size X / Y (the letter size), Duration (ms) (1000), Curve (Bouncing) |
| Pulse | `PulsePlayerTextDraw` | fonts 0–3 | Intensity (0.25), Time of each pulse (ms) (300), Pulses (0 = endless) (0) |
| Slide | `SlidePlayerTextDraw` | any | Target X (80 to the right), Target Y (the same), Duration (ms) (1000), Curve (Ease out) |
| Number counter | `CountPlayerTextDrawNumber` | fonts 0–3 | Start value (0), Final value (1000), Duration (ms) (1000), Before the number, After the number, Thousands separator (off), Curve (Linear) |
| Decrypt | `ScramblePlayerTextDraw` | fonts 0–3 | Text (empty = the TextDraw one), Duration (ms) (2000) |
| Bounce in the area | `BouncePlayerTextDraw` | any | Speed X (3), Speed Y (2), Minimum X / Y (20), Maximum X (600), Maximum Y (420), Change color on hit (off), Duration (ms, 0 = endless) (0) |
| Bounce in the circle | `BounceCirclePlayerTextDraw` | any | Speed (3), Angle (45), Center X / Y (the TextDraw position), Radius (80), Change color on hit (off), Duration (ms, 0 = endless) (0) |
| Orbit | `OrbitPlayerTextDraw` | any | Center X / Y, Radius X (60), Radius Y (30), Degrees per second (60), Start angle (0), Duration (ms, 0 = endless) (0) |
| Shake | `ShakePlayerTextDraw` | any | Intensity (6), Duration (ms) (800) |
| Broken neon | `NeonFlickerPlayerTextDraw` | any | Duration (ms) (3000), Flickers (0 to 100%) (40) |
| Float | `WaveDriftPlayerTextDraw` | any | Amplitude X (6), Amplitude Y (4), Time of each loop (ms) (1500), Duration (ms, 0 = endless) (0) |
| Fill the box | `FillPlayerTextDrawProgress` | fonts 0–3 | Box at the start, Box at the end (from the TextDraw box), Duration (ms) (2000), Curve (Ease out), Height (0 = the TextDraw one) (0) |
| Fireworks | `FireworkPlayerTextDraw` | any | Burst (Sphere), Fuse (ms) (1500), Burst (ms) (1200), Shake (6), Spark speed (6), Sparks (1 to 12) (10) |
| Digital glitch | `GlitchPlayerTextDraw` | fonts 0–3 | Text (empty = the TextDraw one), Intensity (1 to 5) (2), Duration (ms) (3000) |
| Spin the model | `Spin3DPlayerTextDraw` | font 5 | Degrees per second X (0), Y (0), Z (45), Zoom (the model zoom), Duration (ms, 0 = endless) (0) |
| Sway the model | `Hover3DPlayerTextDraw` | font 5 | Tilt X (8), Tilt Z (12), Zoom variation (0.06), Time of each loop (ms) (2400), Duration (ms, 0 = endless) (0) |
| Passing shine | `ShimmerPlayerTextDraw` | fonts 0–3 | Text (empty = the TextDraw one), Text color (tag) (`~y~`), Shine color (tag) (`~w~`), Sweep (ms) (1000), Pause (ms) (1500), Duration (ms, 0 = endless) (0) |
| Rainbow | `RainbowPlayerTextDraw` | fonts 0–3 | Text (empty = the TextDraw one), Speed (ms) (100), Duration (ms, 0 = endless) (0) |
| Slot machine | `SlotMachinePlayerTextDraw` | fonts 0–3 | Text (empty = the TextDraw one), Spin (ms) (2200) |
| Pendulum | `PendulumPlayerTextDraw` | any | Pivot X, Pivot Y (80 above), Length (80), Maximum angle (40), Damping (0.65), Duration (ms) (3500) |
| Bouncing drop | `GravityDropPlayerTextDraw` | any | Start Y (120 above), Final Y (the TextDraw one), Elasticity (0.38) |
| Whirlpool | `VortexPlayerTextDraw` | fonts 0–3 | Center X / Y, Start radius (120), Turns (2.5), Duration (ms) (2000) |
| Cinema bars | `LetterboxPlayerTextDraw` | fonts 0–3 | Bottom bar (a second TextDraw of the project), Bar height (65), Duration (ms) (1200), Retract (off), Curve (Ease out) |
| Sonar ping | `SonarPingPlayerTextDraw` | fonts 0–3 | Center X / Y, Radius (140), Pulses (3), Time of each pulse (ms) (1200) |
| Color wave | `WaveSweepPlayerTextDraw` | fonts 0–3 | Text (empty = the TextDraw one), Wave color (tag) (`~w~`), Text color (tag) (`~b~`), Wave width (2), Direction (Left to right), Speed (ms) (70), Duration (ms, 0 = endless) (0) |
| Letter rain | `LetterRainPlayerTextDraw` | fonts 0–3 | Text (empty = the TextDraw one), Target X / Y, Space between letters (0 = automatic) (0), Duration (ms) (3000) |
| Scanner | `ScannerSweepPlayerTextDraw` | fonts 0–3 | Text (empty = the TextDraw one), Laser color (tag) (`~r~`), Trail color (tag) (`~y~`), Speed (ms) (60), Duration (ms, 0 = endless) (0) |
| Short circuit | `ElectricArcPlayerTextDraw` | fonts 0–3 | Text (empty = the TextDraw one), Duration (ms) (2200) |
| Airport board | `SplitFlapPlayerTextDraw` | fonts 0–3 | Text (empty = the TextDraw one), Letter roll (ms) (80), Lock each letter (ms) (200) |
| Hologram | `HologramPlayerTextDraw` | fonts 0–3 | Text (empty = the TextDraw one), Duration (ms, 0 = endless) (0) |
| Impact | `ShockwaveSlamPlayerTextDraw` | fonts 0–3 | Center X / Y, Duration (ms) (1800) |
| Wave on the letters | `WaveMotionPlayerTextDraw` | fonts 0–3 | Text (empty = the TextDraw one), Center X / Y, Wave height (14), Wave width (2.5), Direction (Left to right), Duration (ms) (2800) |
| Hopping letters | `HopLetterPlayerTextDraw` | fonts 0–3 | Text (empty = the TextDraw one), Center X / Y, Hop height (16), Delay between letters (ms) (90), Hop time (ms) (350), Direction (Left to right), Duration (ms, 0 = endless) (0) |

**Export:** the editor exports the call (for example `RainbowPlayerTextDraw(playerid, textdraw_0, "TEXT", 100, 0);`, or
`RainbowTextDraw` for a global TextDraw: each effect has both versions), imports every TextDrawFX function back and the
test server runs the effect when the TextDraw appears.

**Notes:**
- They work on PlayerTextDraws and global TextDraws, not on progress bars. In the test server the
  TextDraws, bars and effects start a moment after the player spawns. *Cinema bars* uses a second TextDraw of the
  project as the bottom bar.
- SA-MP has no function to move a TextDraw, so the 17 effects that move it show "(open.mp)" in the list: *Slide*,
  *Bounce in the area*, *Bounce in the circle*, *Orbit*, *Shake*, *Float*, *Fireworks*, *Pendulum*, *Bouncing drop*,
  *Whirlpool*, *Cinema bars*, *Letter rain*, *Short circuit*, *Hologram*, *Impact*, *Wave on the letters* and *Hopping
  letters*. They can always be chosen and stay saved in the TextDraw; in the code exported for SA-MP (the server of the
  [Export](export.md#code-for-sa-mp) window) they are left out, and the window says so. The other 21 effects work on
  both servers.
- Since TextDrawFX 2.3.0 (in the editor since 4.7.0) the exported code also compiles with the SA-MP 0.3.7 and 0.3.DL
  includes. The include needs the Pawn 3.10 compiler or newer.

## Includes of the exported code

The exported code starts with the includes it needs and their address (see [Export](export.md#the-exported-code)):
`#include <ProgressBar>//https://github.com/Walter-Correa/Progress-Bar-Plus` and
`#include <TextDrawFX>//https://github.com/Walter-Correa/TextDrawFX`.

**Modes:** `MP`

**Notes:** the *Copy Pawn* button of the editor starts with the same includes.
