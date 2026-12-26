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

* **[🗺️ Map, camera and view](both-modes/map-and-camera.md)** — the whole of San Andreas with LOD and interiors, the free camera with its cinematic movement, the region sign, Go to (`Ctrl+G`) with the reference points, the View menu, the reference images and the click coordinates.
* **[📦 Catalog](both-modes/catalog.md)** — categories, sources, sizes, search (`txd:` / `tex:`), favorites, recent items, thumbnails and the hover preview.
* **[✋ Editing objects](both-modes/editing.md)** — placing, the gizmo, grid / magnetic / track snapping, following the ground, copy and paste between projects, the selection loop, the turning point, Ctrl+D in series, align, distribute and push, map buildings (one or many at once, with Demolish), faces on the same plane and the tape measure.
* **[🧱 Build and Auto Create](both-modes/build-and-auto-create.md)** — pieces along a path, copies in a line, grid, ring, stairs or spiral, the object brush for trees and rocks, and furnished interiors, houses, mazes and round or square maps built by the editor.
* **[✨ Control by AI](both-modes/ai-control.md)** — an AI program of your computer, such as Claude Code, does on the map what you ask for, with all the tools of the editor, as a proposal that you accept, change or refuse.
* **[🏠 Rooms](both-modes/rooms.md)** — buildings drawn as a plan on the map: rooms with shared walls, doors, windows, passages, floors and stairs, a finish for each face, SA-MP pieces fitted without gaps or one custom model, changed later from the plan and furnished by room type.
* **[⛰️ Terrain](both-modes/terrain.md)** — islands, hills and valleys as custom models: a flat grid or a heightmap, brushes to raise, lower, smooth, flatten and make ramps, up to four blended textures with the ground of each, an edge fitted to the game's ground, pieces with collision and, in Singleplayer, LODs, changed later from the terrain.
* **[🧩 Groups and prefabs](both-modes/groups-and-prefabs.md)** — groups selected with one click and prefabs kept for every project, also made from Pawn code.
* **[🎨 Textures and materials](both-modes/textures-and-materials.md)** — material indexes, texture, color and text of a material, the Textures tab, trying a texture and the brush.
* **[🚗 Vehicles](both-modes/vehicles.md)** — compatible tuning, paintjobs and colors, trains on the rails, and the Singleplayer protections.
* **[🧍 Actors and Singleplayer NPCs](both-modes/actors.md)** — skin gallery, animation picker, actors animated on the map, and the neutral, protector and enemy NPCs of the mods.
* **[💊 Pickups and checkpoints](both-modes/pickups-and-checkpoints.md)** — pickups, normal and race checkpoints, and the Singleplayer actions and in-game menu.
* **[🏁 Races](both-modes/races.md)** — checkpoint routes that chain by themselves, sprints and circuits with laps, routes made along the roads, the starting grid, duration, prizes and a preview with the camera or a vehicle, ready to play in Multiplayer and Singleplayer.
* **[🚪 Entrances and exits](both-modes/entrances.md)** — doors from the outside into an interior and back, in Multiplayer and Singleplayer.
* **[🟦 Areas](both-modes/areas.md)** — circles, cylinders, spheres, rectangles, cuboids and polygons that fire actions when the player enters, leaves, stays or presses a key, with conditions and ready templates, items shown only inside, and world bounds in Multiplayer.
* **[🎯 Objective sequences](both-modes/sequences.md)** — tutorials and simple missions: steps in order with an objective on the screen and a marker, failure by time, death or leaving the vehicle, and a prize, started by a command in Multiplayer and by a marker like the side missions in Singleplayer.
* **[📍 MapIcons](both-modes/map-icons.md)** — the radar map editor with the 64 official icons.
* **[🚪 Moving objects, attached objects and gates](both-modes/moving-objects-and-gates.md)** — objects that move through a list of stops, AttachObject and gates opened by a key.
* **[🧊 Custom models](both-modes/custom-models.md)** — game files, 3D models and pictures as objects: AddSimpleModel in Multiplayer, models of the mod in Singleplayer, and light and shadow painted into them.
* **[🧱 Collision view](both-modes/collision-view.md)** — what players, vehicles and shots hit, with a color for each kind of surface, and the models without collision.
* **[📤 Export models](both-modes/export-models.md)** — the files of a model of the game, a `.glb` for Blender and the textures as `.png`; several items as one scene.
* **[📸 Photo and video](both-modes/photo-and-video.md)** — a photo without the interface up to 4 times the screen (`F8`), a poster of a region seen from above with a legend, and WebM videos that orbit the selection, fly along a camera path or record Test in editor.
* **[📥 Import](both-modes/import.md)** — Pawn (with `#define`, `const`, arithmetic and `for` loops), SQLite, JSON, MTA and IPL maps, replaced or merged.
* **[🗂️ Projects](both-modes/projects.md)** — saved automatically with the save state in the top bar, the versions with what changed since each one, the example project of each version, several open at the same time, editable or not, the project list, the map list with layers, hide and lock, and find and replace.
* **[🚶 Test in editor](both-modes/test-in-editor.md)** — walk the map as a player right in the editor, with the game's collision and limits, drive the vehicles with the physics of their handling, fight and shoot, meet the NPCs and enemies of the project and use what was set up with the same keys: gates, areas, pickups, menus, races, sequences and entrances. With the screen of the game at any resolution, its light, weather, effects and sounds, a free camera, a temporary vehicle, Go to, a list of the problems found, and the path kept as an NPC route or race points.
* **[🩺 Map diagnosis](both-modes/map-diagnosis.md)** — errors, warnings and hints checked for the server, the Streamer plugin and the mod, one-click fixes, the summary before export and test, and the streaming density view.
* **[🖥️ Interface](both-modes/interface.md)** — top bar in two rows or with categories, themes, 15 languages, animated objects, particles, Update History and logs.

## Multiplayer

* **[📤 Export (Pawn, IPL, Texture Studio and MTA)](multiplayer/export.md)** — Pawn code with no warnings, ready functions or lines, filterscript, AddSimpleModel files, Texture Studio `.db` and MTA:SA `.map`, and a code editor that colors, searches and compiles the code and links each line to its item.
* **[🎮 Test on server](multiplayer/test-server.md)** — the local open.mp / SA-MP server, the client versions and the commands in game.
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
* **[🌅 Sky and weather](singleplayer/sky-and-weather.md)** — the colors of the sky, the light, the water, the distance and the fog of every weather and hour of the game, compared with the original and imported from another timecyc.dat.
* **[📡 Radar and map](singleplayer/radar-and-map.md)** — the squares of the radar and of the map of the pause menu that the project changes, made again in the style of the game or as photos of the map, and radar pictures imported from files or other mods.
* **[🗺️ Game zones](singleplayer/game-zones.md)** — the zones the game reads from its files: names, effects, ambient sound, light and population of each zone, changed in the mod without touching the game.
* **[🌿 Ground vegetation](singleplayer/ground-vegetation.md)** — the grass, bushes and rocks the game places on the ground, shown in the editor and removed by the mod.
* **[🚦 Traffic](singleplayer/traffic.md)** — the streets, sidewalks and boat routes of the cars and people of the game: see them, change them and make new ones.
* **[🌊 Water](singleplayer/water.md)** — new lakes and pools, holes of the ground filled, and the game's own water moved, reshaped, dried or deleted.
* **[🧩 Game mods and map files](singleplayer/game-mods.md)** — the other mods of the Modloader shown on the map, their models in the catalog, and each map file shown, hidden, isolated or selected.
* **[📊 Game data](singleplayer/game-data.md)** — vehicle handling, weapons, view distance of a model and textures replaced in the whole map.

## Development

* **[🏗️ Building the program](development/building.md)** — requirements to keep developing, `build.bat` / `build-clean.bat` and the checks of the build.
* **[▶️ Running from source](development/running-from-source.md)** — `start.bat`, `serve.py` and its options.
* **[🧭 Code structure](development/code-structure.md)** — the folders and files of the repository.
* **[📈 Memory and CPU use](development/resource-usage.md)** — what the editor keeps in memory, its limits, what uses the processor, where to look when a number goes up, and the meter `resource_check.py`.
* **[🌐 Languages](development/languages.md)** — the translation files, plural forms and the translation tools.
* **[✍️ Writing the docs](development/documentation.md)** — where a feature goes, the template, the paths and `docs_check.py`.

---

## Quick mode overview

The tools of the top bar in each mode:

| Tool | Multiplayer | Singleplayer |
|---|---|---|
| Projects, Move / Rotate / Texture, Axis, Snap, Go to, View, Diagnosis, Versions, Measure, Build, Brush, Demolish, Auto Create, AI, Entrances, Races, Checkpoints, MapIcons, Areas, Models, Import | ✓ | ✓ |
| GangZones, TextDraws, 3DTexts, Sounds, Colors, Cameras tab | ✓ | |
| Water, Traffic, World, Data, Mods | | ✓ |
| Export | Pawn, IPL, Texture Studio and MTA | The Modloader mod |
| Test | Test server, or Test in editor | Test in game (installs the mod), or Test in editor |

The version history is in the [README](../README.md#version-history).
