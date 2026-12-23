# Running from the source code

[← Documentation Hub](../README.md)

```powershell
git clone https://github.com/Walter-Correa/SA-Map-Studio.git
cd SA-Map-Studio
.\start.bat
```

Or `py -3 serve.py`. The editor finds GTA by itself (default install folder, Windows registry, Steam and common
folders). To choose the folder:

```powershell
py -3 serve.py --gta "D:\Games\GTA San Andreas"
```

| Option | What it does | Default |
|---|---|---|
| `--gta "<folder>"` | The GTA San Andreas folder | found by itself |
| `--port 8777` | Port of the local server | 8777 |
| `--no-browser` | Does not open a window or browser | |
| `--browser` | Opens in the browser even with pywebview installed | |

**Notes:**
- Only the Python standard library is needed; pywebview is optional (without it, the editor opens in the browser). See
  the [requirements to keep developing](building.md#requirements-to-keep-developing-on-another-pc).
- The test gamemodes (`samapstudio.amx` for open.mp, `samapstudio_samp.amx` for SA-MP, both from `samapstudio.pwn`) are
  not in the repository: `build.bat` compiles them, and when running from source the editor compiles the one of the server
  on the first "Test on server" (and again whenever `samapstudio.pwn` changes).
- To test the new release notice without a release, see [Interface](../both-modes/interface.md#new-release-notice-and-update-now).
