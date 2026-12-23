# Sounds

[← Documentation Hub](../README.md)

## Sound catalog

Catalog of 2620 sounds for `PlayerPlaySound` with **real audio preview** extracted from the game, search by ID, name or
description, categories and a button to copy the code. Only codes to copy: nothing is saved, exported or imported.

**Path:** Top menu > Sounds\
**Modes:** `MP`\
**Since:** 3.1.0

| Option | What it does | Default |
|---|---|---|
| Search | Finds a sound by Sound ID, official name, description or category (1052, beep, horn, alarm, mission, music, door...) | |
| Categories | All, Effects and Interface, Music and Ambience, Alarms and Doors, Casino and Games, Police Radio, Places (Radio), Speech and Voices, Special | All |
| Listen | Plays the sound; a click on a row also selects and plays it | |
| Copy (button of each row) | Copies `PlayerPlaySound(playerid, id, 0.0, 0.0, 0.0);` | |
| Stop Audio | Stops the sound that is playing | |

The header counts the sounds shown out of the total.

**Notes:**
- Sound ID 0 is the stop command of SA-MP, and an id with no sound in the game says it has no audio preview.
- The short sounds in `compile-sources/cache/sounds` are used by the preview of some `PlayerPlaySound` ids. In the test
  server, `/som [id]` plays a sound (see [Test on server](test-server.md#commands-in-game)).
- The catalog always opens in the All category.
