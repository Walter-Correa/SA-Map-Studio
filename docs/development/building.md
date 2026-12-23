# Building the program

[← Documentation Hub](../README.md)

- [Requirements to keep developing on another PC](#requirements-to-keep-developing-on-another-pc)
- [Build scripts](#build-scripts)
- [Checks of the build](#checks-of-the-build)

---

## Requirements to keep developing on another PC

- Git and **Python 3.10 or newer** from the official site (https://www.python.org/downloads/), with the `py` launcher.
  The Microsoft Store "python" shortcut does not work.
- Internet connection on the first build (`build.bat` installs PyInstaller and pywebview in a separate environment in
  `compile-sources\.venv-build`).
- To run from the source code, only the Python standard library is needed; pywebview is optional (without it, the editor
  opens in the browser). See [Running from source](running-from-source.md).
- Everything else (gamemode, Pawn compiler, open.mp server and a few short sounds) is already in the repository. Apart
  from a game screenshot used as the TextDraw background, nothing else of the game is stored in it: the thumbnails, skins,
  sprites, map icons, radar and CJ are drawn from the GTA folder the first time the editor opens, and the animation
  previews are downloaded.
- Clone into a folder with a short path (for example `C:\Projects\SA-Map-Studio`): Windows limits paths to 260
  characters and the build environment is not created in very deep folders.

## Build scripts

| File | Result | Purpose |
|---|---|---|
| `build.bat` | `compiled\SA Map Studio\` | Day-to-day use: updates the program **keeping** projects, exports, settings, cache and thumbnails. |
| `build-clean.bat` | `compiled\SA Map Studio\` | **Clean** copy, with no loaded data, ready to send to someone else. |

Both create a separate Python environment (`compile-sources\.venv-build`), install the fixed versions of PyInstaller and pywebview written in `build.bat`, record the build date and time (shown in *Update History* inside the program), check that every interface text
is translated into every language (a missing translation stops the build) and assemble the `test-server` folder with the
gamemode and your open.mp / SA-MP server. The program files go into the executable as one package
(`compile-sources\package_bundle.py`), each file compressed with LZMA (files that are already compressed go as they are).

```powershell
Stop-Process -Name "SA Map Studio" -Force -ErrorAction SilentlyContinue
& ".\build.bat"          # keeps your data
& ".\build-clean.bat"    # clean copy
```

> The first time, Windows may show "Windows protected your PC", because the program has no digital signature.
> Click **More info** and **Run anyway**.

The produced program and its folder are described in [The program folder](../getting-started.md#the-program-folder).

## Checks of the build

Before building, `build.bat` runs:

- `compile-sources\sync_version.py`: copies the editor version (VERSION of `serve.py`) to `version_info.txt`.
- `compile-sources\i18n_check.py`: the translations (see [Languages](languages.md)). A missing translation stops the
  build; its quality warnings do not.
- `compile-sources\docs_check.py`: the links of `README.md` and `docs\`, the interface paths of the docs and the rules of
  `ai-rules.md` that can be measured (see [Writing the docs](documentation.md)). It only warns: the build goes on.

The GitHub Actions workflow `build.yml` checks the translations and builds on every push to `main` (pushes that only change the README, `ai-rules.md`, the docs or the license do not build); `release.yml` publishes a release and reads its notes from the
version history of the README. Below them, `.github/release-prs.ps1` adds an open "Pull requests merged" block with
every pull request merged since the previous release ("Title by @author in #number"); GitHub shows the people
mentioned there in the Contributors section of the release. A release without pull requests gets no block.
