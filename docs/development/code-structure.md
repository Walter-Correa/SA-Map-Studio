# Code structure

[← Documentation Hub](../README.md)

```
serve.py                       local server (Python, standard library only) + own window (pywebview)
index.html, favicon.svg        main interface page
icon.ico                       executable icon
LICENSE                        license of the project (MPL-2.0); the third-party licenses are listed in "License" of README.md
ai-rules.md                    rules for the work sessions on the project (build, tests, commits)
.github/workflows/             GitHub Actions: build.yml (checks the translations and builds) and release.yml (publishes a release)
.github/release-prs.ps1        list of the pull requests merged in a release, added to its notes by release.yml
docs/                          the documentation (index in docs/README.md)
images/                        pictures of README.md
compile-sources/
├── css/                       interface styles
├── js/app.js                  startup
├── js/ui/                     tabs, inspector, color palette and converter, cameras, dialogs, hover preview, projects, map list, top bar, shortcuts (keymap.js), diagnosis, races, code editor, editors, translation (i18n.js)
├── js/lang/                   interface translations (one file per language)
├── js/editor/                 core: editor, project, materials, editing tools, building in series, changes of id, own models, import, Pawn/IPL export, Texture Studio and MTA formats (mapFormats.js), map diagnosis, races (raceAuto.js, racePawn.js), entrances in Pawn (gameScripts.js), collision view (collisionView.js), IDE options of the models (ideFlags.js), trains, open.mp NPCs (ompNpc.js, npcRoute.js, npcOverlay.js), traffic of the game (trafficNet.js: the network and its files, trafficView.js, trafficWay.js, trafficChecks.js; its panel is js/ui/trafficPanel.js and its preview js/world/trafficPreview.js)
├── js/world/                  game data, map streaming, models, animations and lights of the objects, water, ped animations (pedAnim.js), sky and light of the game (timecyc.js, gameLight.js), the other mods of the Modloader (gameMods.js; its window is js/ui/gameMods.js and its checks js/editor/modChecks.js), collisions (collision.js), categories, workers
├── js/formats/                readers for the GTA formats (IMG, IDE, IPL, DFF, TXD), path nodes of the traffic (pathNodes.js), CLEO script assembler (cleo.js, with cleoGates.js, cleoRace.js, cleoRaceStats.js and cleoLive.js, the script of the Singleplayer test; its page is js/ui/spLive.js), TXD/COL writers (rwwrite.js), 3D models of other programs (meshImport.js) new DFF/TXD/COL files (rwbuild.js) and exported .glb and .png (glbwrite.js)
├── js/data/                   static catalogs (sprites, surfaces)
├── js/vendor/                 Three.js r186
├── fonts/                     Barlow font (SIL Open Font License)
├── cache/sounds/              short sounds for the preview of some PlayerPlaySound ids
├── launcher.py                single executable: extracts or updates the program
├── launcher_frames/           frames of the launcher's animated icon
├── package_bundle.py          packs the program into the launcher zip
├── samp-clients.xz / .json    the samp.dll of each SA-MP client version (one solid .xz) and its index
├── samp_clients_pack.py       rebuilds samp-clients.xz from the SA-MP client installers (reads them, never runs them)
├── sync_version.py            copies the editor version (VERSION of serve.py) to version_info.txt before each build
├── examples/                  example project of this version (multiplayer.json; a singleplayer.json and own models in <mode>/models are
│                              used when they exist); old/ has the one up to 4.3.0, to know whether the user changed it
├── i18n_check.py, i18n_same.txt, i18n_extra.txt  translation check used by the build
├── docs_check.py              check of the links and interface paths of README.md and docs/, used by the build
├── i18n_tool.py               batch translation, plural forms and key rename for the language files
├── samapstudio.pwn / .amx     test server gamemode (uses ProgressBar.inc and TextDrawFX.inc)
├── anim-list.json             animation list
└── version_info.txt           .exe version metadata
omp-server-source/             base open.mp server used by "Test in game"
testing/                       temporary test scripts
build.bat                      builds keeping the data
build-clean.bat                builds a clean version
start.bat                      starts the server and the editor with Python
```

Rotation follows the SA-MP convention (Z, X, Y order), so what you see in the editor is what you see on the server.

See also [Building the program](building.md), [Running from source](running-from-source.md) and
[Languages](languages.md).
