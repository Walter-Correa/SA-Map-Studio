# SA Map Studio — Documentation Hub

Welcome to the documentation of **SA Map Studio**, the map editor for GTA San Andreas: Singleplayer mods, SA-MP and
open.mp. Choose the section that fits what you want to do.

Each feature is described once, with the path to it in the interface, its shortcut and the modes where it exists:
`MP` (Multiplayer), `SP` (Singleplayer), `open.mp only` or `SA-MP only`.

---

## Start here

* **[📖 Getting Started](getting-started.md)** — requirements, download, the SHA-256 and the Windows warning, the first launch (Multiplayer or Singleplayer), the program folder, the folders of the custom models and a project file changed by hand.
* **[⌨️ Shortcuts](shortcuts.md)** — every key of the camera, the selection, the gizmo, placing and the editing windows.

## Both modes

* **[🗺️ Map, camera and view](both-modes/map-and-camera.md)** — the whole of San Andreas with LOD and interiors, the free camera, Go to (`Ctrl+G`), the View menu and the click coordinates.
* **[📦 Catalog](both-modes/catalog.md)** — categories, sources, sizes, search (`txd:` / `tex:`), favorites, recent items, thumbnails and the hover preview.
* **[✋ Editing objects](both-modes/editing.md)** — placing, the gizmo, grid / magnetic / track snapping, the selection loop, the turning point, map buildings, faces on the same plane and the tape measure.
* **[🧱 Build and Auto Create](both-modes/build-and-auto-create.md)** — pieces along a path, copies in a line, grid, ring, stairs or spiral, and furnished interiors, houses, mazes and round or square maps built by the editor.
* **[🧩 Groups and prefabs](both-modes/groups-and-prefabs.md)** — groups selected with one click and prefabs kept for every project, also made from Pawn code.
* **[🎨 Textures and materials](both-modes/textures-and-materials.md)** — material indexes, texture, color and text of a material, the Textures tab, trying a texture and the brush.
* **[🚗 Vehicles](both-modes/vehicles.md)** — compatible tuning, paintjobs and colors, and the Singleplayer protections.
* **[🧍 Actors and Singleplayer NPCs](both-modes/actors.md)** — skin gallery, animation picker, and the neutral, protector and enemy NPCs of the mods.
* **[💊 Pickups and checkpoints](both-modes/pickups-and-checkpoints.md)** — pickups, normal and race checkpoints, and the Singleplayer actions and in-game menu.
* **[📍 MapIcons](both-modes/map-icons.md)** — the radar map editor with the 64 official icons.
* **[🚪 Moving objects, attached objects and gates](both-modes/moving-objects-and-gates.md)** — MoveObject, AttachObject and gates opened by a key.
* **[🧊 Custom models](both-modes/custom-models.md)** — game files, 3D models and pictures as objects: AddSimpleModel in Multiplayer, models of the mod in Singleplayer.
* **[📥 Import](both-modes/import.md)** — Pawn, SQLite, JSON, MTA and IPL maps, replaced or merged.
* **[🗂️ Projects](both-modes/projects.md)** — saved automatically with the save state in the top bar, the example project of each version, several open at the same time, editable or not, and the project list.
* **[🖥️ Interface](both-modes/interface.md)** — top bar of your own, themes, 15 languages, animated objects, particles, Update History and logs.

## Multiplayer

* **[📤 Export (Pawn and IPL)](multiplayer/export.md)** — Pawn code with no warnings, ready functions or lines, filterscript and AddSimpleModel files.
* **[🎮 Test in game (test server)](multiplayer/test-server.md)** — the local open.mp / SA-MP server, the client versions and the commands in game.
* **[🤖 open.mp NPCs](multiplayer/open-mp-npcs.md)** — controllable NPCs: fights, vehicles, paths, routes through the streets, actions on arrival and recordings.
* **[🎥 Cameras](multiplayer/cameras.md)** — fixed cameras and interpolated movements with a preview.
* **[💬 3D Texts](multiplayer/3d-texts.md)** — 3D Text Labels shown in 3D with colors and draw distance.
* **[🟥 GangZones](multiplayer/gangzones.md)** — zones drawn on the radar map with magnetic edges.
* **[🖼️ TextDraws](multiplayer/textdraws.md)** — the visual editor, sprites, model previews, Progress Bar Plus bars and TextDrawFX effects.
* **[🔊 Sounds](multiplayer/sounds.md)** — 2620 `PlayerPlaySound` sounds with a real preview.
* **[🌈 Colors](multiplayer/colors.md)** — color picker and converter for every SA-MP and open.mp format.

## Singleplayer

* **[🛠️ The Modloader mod](singleplayer/modloader-mod.md)** — what goes into the mod, the CLEO scripts, installing and managing the mods, and the test in game.
* **[🚪 Entrances and exits](singleplayer/entrances.md)** — doors from the outside into an interior and back.
* **[🌤️ World](singleplayer/world.md)** — the spawn point, fixed weather and fixed time.
* **[🌿 Ground vegetation](singleplayer/ground-vegetation.md)** — the grass, bushes and rocks the game places on the ground, shown in the editor and removed by the mod.
* **[📊 Game data](singleplayer/game-data.md)** — vehicle handling, weapons, view distance of a model and textures replaced in the whole map.

## Development

* **[🏗️ Building the program](development/building.md)** — requirements to keep developing, `build.bat` / `build-clean.bat` and the checks of the build.
* **[▶️ Running from source](development/running-from-source.md)** — `start.bat`, `serve.py` and its options.
* **[🧭 Code structure](development/code-structure.md)** — the folders and files of the repository.
* **[🌐 Languages](development/languages.md)** — the translation files, plural forms and the translation tools.
* **[✍️ Writing the docs](development/documentation.md)** — where a feature goes, the template, the paths and `docs_check.py`.

---

## Quick mode overview

The tools of the top bar in each mode:

| Tool | Multiplayer | Singleplayer |
|---|---|---|
| Projects, Move / Rotate / Texture, Snap, Go to, View, Measure, Build, Auto Create, Checkpoints, MapIcons, Models, Import | ✓ | ✓ |
| GangZones, TextDraws, 3DTexts, Sounds, Colors, Cameras tab | ✓ | |
| Entrances, World, Data | | ✓ |
| Export | Pawn and IPL | The Modloader mod |
| Test | Test server | Test in game (installs the mod) |

The version history is in the [README](../README.md#version-history).
