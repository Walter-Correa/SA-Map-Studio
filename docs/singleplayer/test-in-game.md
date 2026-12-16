# Test in game

[← Documentation Hub](../README.md)

Opens the Singleplayer game with the mod of the project, where you choose, and keeps it linked to the editor: what you
change in the map appears in the open game.

- [Starting the test](#starting-the-test)
- [Changing the map with the game open](#changing-the-map-with-the-game-open)
- [What changes in the open game](#what-changes-in-the-open-game)
- [What the test does to the game](#what-the-test-does-to-the-game)

---

## Starting the test

Generates and installs the mod, without asking, and opens the game.

**Path:** Top menu > Test in game\
**Modes:** `SP`\
**Since:** 4.0.0 (where to start, going straight into the map and the link with the editor: 4.6.0)

| Option | What it does | Default |
|---|---|---|
| **Where to start** | | |
| On the surface, where the camera is looking | The player starts on the ground (or on the water) at the point the camera looks at, facing the same way. When that point is inside something or against a wall, he starts some steps back, toward the camera | ✓ |
| On top of the selected object | Starts on top of the selected item, or of the selected object of the game. It is there only with something selected | |
| At the project's spawn point | Starts at the spawn point of the [World](world.md) window, where the mod starts too for who plays it. In a project without one the option is **Where the game starts**: CJ is where the new game, or the saved game, puts him | |
| **Options** | | |
| Use the weather and time of the View menu | The game has the weather and the time of the **View** menu, and follows them when you change them there. Off: the ones of the World window, or the game's own | Off |
| Go straight into the map, without videos, menu and intro | The editor starts a new game by itself: it leaves out the opening videos, chooses **Start Game > New Game** in the menu and skips the scenes of the intro. Off: the game opens as usual, and you choose a new game or a saved one; the player goes to the chosen place as soon as he is in the map | On |

**Notes:**
- Inside an interior (the camera or the selected object is in one), the player starts in the interior of that place, with
  its number.
- It first checks [What the game needs](modloader-mod.md#what-the-game-needs) and the NPC limit, and stops when something
  is missing. The window shows the problems the [Map diagnosis](../both-modes/map-diagnosis.md) found.
- The project's spawn point is not changed by the place chosen here.
- In a new game all the cities are open during the test, so the police does not go after the player outside Los Santos.
- When the game of the last test is still open, it is closed first. A game you opened yourself is never closed: the editor
  warns (*The game is already running. Close it before testing.*).
- Without CLEO in the game (a mod with no scripts does not need it), the game only opens: there is no place to choose and
  no link with the editor.

## Changing the map with the game open

While the game opened by the test is open, a bar over the map says how the link is, and everything you change in the
project is sent to the game. There is nothing to press.

**Path:** Top menu > Test in game\
**Modes:** `SP`\
**Since:** 4.6.0

| The bar says | What it means |
|---|---|
| Opening the game... / Skipping the intro of the game... | The game is on its way to the map. What you change meanwhile is not lost |
| Connected to the game: all up to date | The game has everything that can change while it is open |
| Sending the changes to the game... | They are on their way |
| Game paused: the changes come in when it goes on | The game is in its pause menu (or Windows stopped it). The changes wait and come in all together when it goes on |
| The open game is of the project "{name}" | You opened another project: it is not sent to that game |
| Only shows when the game is opened again: {list} | What you changed that the open game cannot take (see the next table) |
| There are many changes: the game shows the ones nearest to the player | More than 120 objects or 256 removed buildings changed since the game was opened. The others appear as the player gets near them |

| Button | What it does |
|---|---|
| Bring the player here | Takes the player of the open game (out of the vehicle he is in) to the ground where the camera of the editor is looking |
| Open again | Closes the game, installs the mod with everything that changed and opens it again, with the player where he was. It stands out when there is something the open game cannot take |

**Notes:** in the game of a test the pause menu does not open by itself when you leave the window: the game goes on behind the
editor, the changes come in meanwhile, and going back to it shows the map at once. **Esc** opens the menu as always, when you
want the game to wait.

## What changes in the open game

| In the project | In the open game |
|---|---|
| New, moved, turned, changed or deleted objects | At once, with their collision. The models are the ones of the game, and the own models and SA-MP objects that were in the project when the game was opened |
| Buildings of the game removed, moved or turned | At once, with the LOD when no other building needs it; undoing shows them again |
| Vehicles, NPCs, pickups, checkpoints, radar icons, moving objects and gates | In a second or two: all the items of the kind that changed are made again. The vehicle the player is in stays with him. They need CLEO 5; with CLEO 4 they wait for **Open again** |
| Weather and time | At once, with **Use the weather and time of the View menu** on |
| New textures and own models, textures replaced in the map, entrances and exits, races, water, traffic, vegetation, handling, weapons, view distances, the spawn point and the World window | Only with **Open again**: the game reads these files only when it opens. An object whose texture is new appears with the texture of the game meanwhile |

**Notes:** an object sent to the open game is drawn as far as its model is; its [far model](../both-modes/editing.md) comes
with **Open again**.

## What the test does to the game

- Nothing is installed besides the mod. The script of the test is one file in a folder of its own
  (`modloader\SA Map Studio\~test`), which is not part of the mod: it is not in the mod that is generated, installed or
  exported as ZIP, and it goes away when the game closes.
- That file works only in a game opened by the editor. If the program or the computer is closed in the middle and the file
  stays behind, it ends as soon as it starts, and the next start of the editor deletes it.
- The saved games and the settings of the game are not changed: to go into the map the editor presses keys in the window
  of the game, as a person does. Just before you save the game, the objects of the test leave the map (with CLEO+) and come
  back after it, so the save has nothing of them.
- When the editor is closed with the game open, the game goes on as it is, without the link.

**Notes:** going straight into the map and hiding buildings in the open game need `gta_sa.exe` 1.0 US, the version most mods are
made for. In another version, choose the game in the menu yourself, and removed buildings come with **Open again**.
