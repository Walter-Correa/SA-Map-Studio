# Getting started

[← Documentation Hub](README.md)

- [Requirements](#requirements)
- [Download](#download)
- [Verifying the download and the Windows warning](#verifying-the-download-and-the-windows-warning)
- [First launch](#first-launch)
- [The GTA folder](#the-gta-folder)
- [The program folder](#the-program-folder)
- [Updating an existing folder](#updating-an-existing-folder)
- [The folders of the custom models](#the-folders-of-the-custom-models)
- [The project file changed by hand](#the-project-file-changed-by-hand)

---

## Requirements

| Item | Detail |
|---|---|
| System | 64-bit Windows 10 or 11. |
| Permission | Administrator only when the editor is in a protected folder (such as the GTA folder in Program Files): then it asks for elevation (UAC) when opening. In other folders it opens without asking. |
| Built-in browser | Microsoft Edge WebView2 Runtime (already in Windows 11 and in an updated Windows 10). Without it, the editor opens in the default browser. |
| Graphics card | WebGL 2 compatible, with an updated driver. |
| Memory | 4 GB of RAM or more (8 GB recommended for large maps). |
| Disk | About 170 MB free: about 37 MB for `SA Map Studio.exe` + 125 MB for the `sa-map-studio` folder created on the first run (the built-in browser cache grows a little with use). |
| Screen | At least 1050 x 650. |
| Game | Original GTA San Andreas for PC (the same version as SA-MP), with `gta_sa.exe`, `data\gta.dat` and `models\gta3.img`. The Definitive Edition is not compatible. The editor only reads the game files. |
| Singleplayer mods | The Modloader and an ASI loader in the GTA folder. CLEO when the mod uses scripts (vehicles, NPCs, pickups, checkpoints, races, radar icons, moving objects, gates, areas, objective sequences, the names and population of the game zones, or the spawn point, weather and time of the World window), plus the CLEO+ plugin, CLEO+.cleo (or CLEOPlus.cleo) in the cleo folder, next to the other .cleo plugins (or in cleo/cleo_plugins, depending on the CLEO version), when the mod has moving objects, pickups, checkpoints, races, radar icons, objective sequences or NPCs, so the saved games stay free of the mod. The editor warns when something is missing and links to where to get it (see [What the game needs](singleplayer/modloader-mod.md#what-the-game-needs)). |
| Test on server and Test in game | Multiplayer: an SA-MP client (`samp.exe`) in the GTA folder or installed on the computer; the editor comes with the samp.dll of 0.3.7-R1, R2, R3-1, R4-2, R5 and 0.3.DL-R1 to choose from (see [Client of the test](multiplayer/test-server.md#client-of-the-test)). The open.mp test server is included and uses UDP port 7777 (Windows Firewall may ask for permission). Singleplayer: what the mod needs, in the row above. |
| Internet | Not required. Used to download extra animation previews, to look for a new version and to download it with **Update now**. |

The program does not need Python, Visual C++ or any other installation: everything is inside the `.exe`.

To run the editor from the source code or build it yourself, see [Development](development/running-from-source.md).

## Download

Every [release](https://github.com/Walter-Correa/SA-Map-Studio/releases) is built by GitHub Actions straight from
this source code. The program is published as `SA Map Studio.zip` with `SA Map Studio.exe` inside: unzip it anywhere and
open `SA Map Studio.exe`.

## Verifying the download and the Windows warning

The release notes show the SHA-256 hash of the zip and of the executable, and a link to the VirusTotal report of the
executable, so you can check that the file you downloaded is the published one.

The executable is not code-signed yet, so on the first run Windows SmartScreen may show *Windows protected your PC*.
This warning is about the publisher being unknown, not about a virus. To open the editor, click **More info** and then
**Run anyway**.

## First launch

Every time the program opens, the screen **What do you want to create?** asks for the mode. The card of the mode used last
has the focus (Multiplayer the first time), so `Enter` picks it.

**Path:** Open the program > What do you want to create?\
**Path:** Top menu > Multiplayer\
**Modes:** `MP` `SP`\
**Since:** 4.0.0 (the Singleplayer mode)

| Option | What it does | Default |
|---|---|---|
| Singleplayer | Change the original game's map and generate a mod for the Modloader (see [The Modloader mod](singleplayer/modloader-mod.md)) | |
| Multiplayer | Maps for SA-MP and open.mp servers, exported as Pawn, ready to paste into a gamemode or filterscript | The focus, the first time |
| Change the GTA folder | Opens the screen of the GTA folder (see [The GTA folder](#the-gta-folder)) | |

The mode button of the top bar shows the current mode (**Multiplayer** or **Singleplayer**, with its icon). A click on it
saves the open projects (asking when needed) and goes back to this screen.

Each mode has its own projects (`projects\singleplayer` and `projects\multiplayer`). The thumbnails, skins, sprites, map
icons, radar and CJ are drawn from the GTA folder the first time the editor opens.

## The GTA folder

The editor finds the GTA folder by itself and only reads the game files: first the folder already saved, then the default
install folder, then the Windows registry (SA-MP, Rockstar Games, Steam and MTA) and common folders on every drive. When
none has the game, or the game files cannot be read, it
shows **Select the GTA San Andreas installation folder to load the editor.** before the mode screen.

**Path:** Open the program > Change the GTA folder\
**Modes:** `MP` `SP`

| Option | What it does | Default |
|---|---|---|
| GTA San Andreas folder | The folder of the game, typed or pasted | The folder found, or the default install folder as a suggestion |
| Browse | Opens the Windows window to choose the folder, and says at once when the chosen one is not the game | |
| Select and load | Checks the folder and goes on to the mode screen | |

**Notes:** an empty field shows *Please select the folder where GTA San Andreas is installed.*, and a folder without the
game *The selected path is not a valid game installation.* When the game files cannot be read while loading, the editor
comes back to this screen with the error instead of stopping.

## The program folder

The build produces a single executable. The first time it is opened, it creates the `sa-map-studio` folder next to
it with everything inside:

```
SA Map Studio\
├── SA Map Studio.exe      the program (launcher with the embedded package)
└── sa-map-studio\
    ├── projects\              your maps (saved automatically as indented .json files, in multiplayer\ and singleplayer\, with the own
    │                          models of each one in models\ and its versions in versions\) and the catalog of own models (models\)
    ├── exported\              exported maps (.pwn, .inc, .ipl, .db, .map) and the files of their own models (models\)
    ├── singleplayer\          Singleplayer mods built by the editor
    ├── data\                  settings, prefabs, texture cache, thumbnails, logs and what the AI has not finished (ai-drafts\)
    ├── test-server\           server used by "Test on server"
    └── system\                internal program files
```

To take the program to another computer, just copy `SA Map Studio.exe` (or the whole folder, to keep projects and
settings).

## Updating an existing folder

A newer `.exe` put in the place of the old one (or **Update now** inside the editor) updates the `sa-map-studio` folder on
the next start, and the result is the folder of a new installation plus everything of the user:

| Folder | What the update does |
|---|---|
| `system\` | Replaced whole: files that are not in the new version go away |
| `test-server\` | Replaced whole too, except for what the user has in it: the recordings (`/gravar`) and other files of `scriptfiles\`, and the models of `models\` |
| `data\` | Only the files that came in the package are changed (the sounds of the catalog), and the ones the new version does not bring are deleted. The settings, prefabs, thumbnails and logs stay. The editor makes its own texture index again when a version needs it |
| `projects\`, `exported\`, `singleplayer\` | Never touched. A new example project comes in, and the old one only leaves (to the Recycle Bin) when it was never changed |

- The new files are extracted and checked first, in a separate folder. If something fails, or the computer turns off
  midway, the next start puts back the version that was there. The folder may be open in File Explorer during the update.
- The old program (`SA Map Studio.exe.old`), the copies made for the update and a download that was never installed are
  deleted on the next start. One that is in use at that moment is left for the start after it.
- An older `.exe` neither opens nor installs in the folder of a newer version.

## The folders of the custom models

The catalog of own models (the **Custom models** window, see [Custom models](both-modes/custom-models.md)) is
`projects\models`, the same in Multiplayer and Singleplayer. A project does not use the catalog: the models put on its
map are copied to its own folder, and what is done to one side never reaches the other. The prefabs keep copies too.

```
projects\
├── models\                          the catalog
│   └── bar sign\
│       ├── bar sign.dff             the model (with its collision inside, where SA-MP reads it)
│       ├── bar sign.txd             its textures
│       ├── bar sign.col             its collision, for the Singleplayer mod
│       └── model.json               its code, its ids, its base model and the rest the files do not say
└── multiplayer\
    ├── My map.json
    ├── models\My map\bar sign\      the copy of this project
    └── versions\My map\             the versions of this project
test-server\models\bar_sign_1000\    the models of the open project, for the test
```

- A model changed in a project gets an AddSimpleModel id of its own when the catalog or another project has the version it came from.
- A model enters the models folder of the test server when it is put on the map and leaves it when the project does not use it
  anymore (while the test server runs, this waits for it to stop). Other models in that folder are left alone.
- In the window of the models, "Update from the catalog" makes the objects of the project use the version of the catalog, and "Save
  in the catalog" does the opposite.
- A copy that the map does not use anymore stays in the folder of the project until it is opened again, so `Ctrl+Z` on the map finds it. One that a [version](both-modes/projects.md#versions) of the project uses stays for as long as the version does.

The folders can be changed by hand, with the editor open or closed; it adapts within seconds:
- A renamed folder renames the model and its files, and a new name in the editor renames the folder.
- A new folder with a `.dff` (and its `.txd` and `.col`) becomes a model; a copied folder becomes another model.
- A missing `.col` or `model.json`, or the `.dff` of a sign, is made again. A model without its `.txd` goes on with its colors only.
- An emptied or deleted folder takes the model away, and a model that cannot be fixed (a 3D model without its `.dff`) goes to the
  Recycle Bin after some seconds, as do the models removed in the editor. A project that lost its copy takes another from the
  catalog, when it has the same version.
- The objects of a model that is nowhere anymore stay in the projects, marked as a removed model, and come back with its folder.
- The last 50 changes made in the window of the own models can be undone there (its two buttons, or `Ctrl+Z` and `Ctrl+Y` while it
  is open), until the editor closes. Changes made by hand in the folders are not among them: Windows Explorer has its own `Ctrl+Z`. When a
  folder was changed by hand after a step, the editor asks before undoing it, and `Ctrl+Y` brings back what was there.

To take a project to another computer, copy its `.json` and its folders in `models\` and `versions\`. Up to 4.6.0 the own models of a
project were in `My map\models\`: a folder like that is moved to `models\My map\` by itself.

## The project file changed by hand

A project is one `.json` file in `projects\multiplayer` or `projects\singleplayer`, and the name of the file is the name of the project. It can be
changed outside the editor, which looks at the files of the open projects every few seconds:
- **Changed**: the editor asks whether to reload it (the undo starts again) or to keep what is in the editor. Until there is an answer
  the project is not saved. `Ctrl+S` asks again.
- **Renamed**: the project takes the new name, and so does the folder of its own models.
- **Deleted**: the editor asks whether to save it again or to close the project.
- **Not readable** (a comma missing, for example): the editor says what is wrong, leaves the file as it is and asks again when it changes.

What is left aside, in the file or in the editor, goes to the Recycle Bin. When the editor closes with a question still open, what was
changed in it is saved and the file that was changed by hand goes to the Recycle Bin; with nothing changed in it, the file stays as it is.
