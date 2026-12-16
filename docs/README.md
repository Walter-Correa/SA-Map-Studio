# SA Map Studio — Documentation Hub

Welcome to the documentation of **SA Map Studio**, the map editor for GTA San Andreas: Singleplayer mods, SA-MP and
open.mp. Choose the section that fits what you want to do.

Each feature is described once, with the path to it in the interface, its shortcut and the modes where it exists:
`MP` (Multiplayer), `SP` (Singleplayer), `open.mp only` or `SA-MP only`.

---

## Start here

* **[📖 Getting Started](getting-started.md)** — requirements, download, the SHA-256 and the Windows warning, the first launch (Multiplayer or Singleplayer), the program folder, the folders of the custom models and a project file changed by hand.
* **[⌨️ Shortcuts](shortcuts.md)** — every key of the camera, the selection, the gizmo, placing and the editing windows, each one changeable in the Shortcuts window.

## Both modes

* **[🗺️ Map, camera and view](both-modes/map-and-camera.md)** — the whole of San Andreas with LOD and interiors, the free camera, the region sign, Go to (`Ctrl+G`) with the reference points, the View menu and the click coordinates.
* **[📦 Catalog](both-modes/catalog.md)** — categories, sources, sizes, search (`txd:` / `tex:`), favorites, recent items, thumbnails and the hover preview.
* **[✋ Editing objects](both-modes/editing.md)** — placing, the gizmo, grid / magnetic / track snapping, following the ground, copy and paste between projects, the selection loop, the turning point, Ctrl+D in series, align, distribute and push, map buildings, faces on the same plane and the tape measure.
* **[🧱 Build and Auto Create](both-modes/build-and-auto-create.md)** — pieces along a path, copies in a line, grid, ring, stairs or spiral, the object brush for trees and rocks, and furnished interiors, houses, mazes and round or square maps built by the editor.
* **[🧩 Groups and prefabs](both-modes/groups-and-prefabs.md)** — groups selected with one click and prefabs kept for every project, also made from Pawn code.
* **[🎨 Textures and materials](both-modes/textures-and-materials.md)** — material indexes, texture, color and text of a material, the Textures tab, trying a texture and the brush.
* **[🚗 Vehicles](both-modes/vehicles.md)** — compatible tuning, paintjobs and colors, trains on the rails, and the Singleplayer protections.
* **[🧍 Actors and Singleplayer NPCs](both-modes/actors.md)** — skin gallery, animation picker, actors animated on the map, and the neutral, protector and enemy NPCs of the mods.
* **[💊 Pickups and checkpoints](both-modes/pickups-and-checkpoints.md)** — pickups, normal and race checkpoints, and the Singleplayer actions and in-game menu.
* **[🏁 Races](both-modes/races.md)** — checkpoint routes that chain by themselves, sprints and circuits with laps, routes made along the roads, the starting grid, duration, prizes and a preview with the camera or a vehicle, ready to play in Multiplayer and Singleplayer.
* **[🚪 Entrances and exits](both-modes/entrances.md)** — doors from the outside into an interior and back, in Multiplayer and Singleplayer.
* **[📍 MapIcons](both-modes/map-icons.md)** — the radar map editor with the 64 official icons.
* **[🚪 Moving objects, attached objects and gates](both-modes/moving-objects-and-gates.md)** — MoveObject, AttachObject and gates opened by a key.
* **[🧊 Custom models](both-modes/custom-models.md)** — game files, 3D models and pictures as objects: AddSimpleModel in Multiplayer, models of the mod in Singleplayer.
* **[🧱 Collision view](both-modes/collision-view.md)** — what players, vehicles and shots hit, with a color for each kind of surface, and the models without collision.
* **[📤 Export models](both-modes/export-models.md)** — the files of a model of the game, a `.glb` for Blender and the textures as `.png`; several items as one scene.
* **[📥 Import](both-modes/import.md)** — Pawn (with `#define`, `const`, arithmetic and `for` loops), SQLite, JSON, MTA and IPL maps, replaced or merged.
* **[🗂️ Projects](both-modes/projects.md)** — saved automatically with the save state in the top bar, the versions with what changed since each one, the example project of each version, several open at the same time, editable or not, the project list and the map list with layers, hide and lock.
* **[🩺 Map diagnosis](both-modes/map-diagnosis.md)** — errors, warnings and hints checked for the server, the Streamer plugin and the mod, one-click fixes, the summary before export and test, and the streaming density view.
* **[🖥️ Interface](both-modes/interface.md)** — top bar in two rows or with categories, themes, 15 languages, animated objects, particles, Update History and logs.

## Multiplayer

* **[📤 Export (Pawn, IPL, Texture Studio and MTA)](multiplayer/export.md)** — Pawn code with no warnings, ready functions or lines, filterscript, AddSimpleModel files, Texture Studio `.db` and MTA:SA `.map`, and a code editor that colors, searches and compiles the code and links each line to its item.
* **[🎮 Test in game (test server)](multiplayer/test-server.md)** — the local open.mp / SA-MP server, the client versions and the commands in game.
* **[🤖 open.mp NPCs](multiplayer/open-mp-npcs.md)** — controllable NPCs: fights, vehicles, paths, routes through the streets, actions on arrival and recordings.
* **[🎥 Cameras](multiplayer/cameras.md)** — fixed cameras and interpolated movements with a preview.
* **[💬 3D Texts](multiplayer/3d-texts.md)** — 3D Text Labels shown in 3D with colors and draw distance.
* **[🟥 GangZones](multiplayer/gangzones.md)** — zones drawn on the radar map with magnetic edges, and drawing on the radar from pictures, texts and objects.
* **[🖼️ TextDraws](multiplayer/textdraws.md)** — the visual editor with rulers, guides, a magnet and 4:3 to 21:9 screens, sprites, model previews, Progress Bar Plus bars and TextDrawFX effects.
* **[🔊 Sounds](multiplayer/sounds.md)** — 2620 `PlayerPlaySound` sounds with a real preview.
* **[🌈 Colors](multiplayer/colors.md)** — color picker and converter for every SA-MP and open.mp format.

## Singleplayer

* **[🛠️ The Modloader mod](singleplayer/modloader-mod.md)** — what goes into the mod, the CLEO scripts, and installing and managing the mods.
* **[🎮 Test in game](singleplayer/test-in-game.md)** — starts the game where the camera is looking, and shows in the open game what you change in the map.
* **[🌤️ World](singleplayer/world.md)** — the spawn point, fixed weather and fixed time.
* **[🌿 Ground vegetation](singleplayer/ground-vegetation.md)** — the grass, bushes and rocks the game places on the ground, shown in the editor and removed by the mod.
* **[🚦 Traffic](singleplayer/traffic.md)** — the streets, sidewalks and boat routes of the cars and people of the game: see them, change them and make new ones.
* **[🌊 Water](singleplayer/water.md)** — new lakes and pools, holes of the ground filled, and the game's own water moved, reshaped, dried or deleted.
* **[🧩 Game mods and map files](singleplayer/game-mods.md)** — the other mods of the Modloader shown on the map, their models in the catalog, and each map file shown, hidden, isolated or selected.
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
| Projects, Move / Rotate / Texture, Axis, Snap, Go to, View, Diagnosis, Versions, Measure, Build, Brush, Auto Create, Entrances, Races, Checkpoints, MapIcons, Models, Import | ✓ | ✓ |
| GangZones, TextDraws, 3DTexts, Sounds, Colors, Cameras tab | ✓ | |
| Water, Traffic, World, Data, Mods | | ✓ |
| Export | Pawn, IPL, Texture Studio and MTA | The Modloader mod |
| Test | Test server | Test in game (installs the mod) |

The version history is in the [README](../README.md#version-history).
