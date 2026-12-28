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

**Test** at the top opens the *Test the map* window. **Test in game** generates and installs the mod, without asking, and
opens the game; **Test in editor** walks around the map right here in the editor instead (see
[Test in editor](../both-modes/test-in-editor.md)).

**Path:** Top menu > Test > Test in game\
**Modes:** `SP`\
**Since:** 4.0.0 (where to start, going straight into the map and the link with the editor: 4.6.0; the window shared with
Test in editor, the skin, and the time and weather: 4.7.0)

| Option | What it does | Default |
|---|---|---|
| **Where to start** | | |
| On the surface, where the camera is looking | The player starts on the ground (or on the water) at the point the camera looks at, even with the camera high up, facing the same way. When that point is inside something or against a wall, he starts some steps back, toward the camera | ✓ |
| On top of the selected object | Starts on top of the selected item, or of the selected object of the game. It is there only with something selected | |
| At the project's spawn point | Starts at the spawn point of the [World](world.md) window, where the mod starts too for who plays it. In a project without one the option is **Where the game starts**: CJ is where the new game, or the saved game, puts him | |
| Skin | The skin of the player; **Choose** opens the skin gallery. In the game only a ped of the game can be the player: with another number he stays CJ, and the window says so | 0 |
| **Time and weather** | | |
| Time (HH:MM) / Weather (0 to 45) | The same ones of the **View** menu: changing one changes the other | 10:00 / 10 |
| **Game only** | | |
| Use the time and weather above in the game | The game has the time and the weather above, and follows them when you change them (here or in the View menu). Off: the ones of the World window, or the game's own | Off |
| Go straight into the map, without videos, menu and intro | The editor starts a new game by itself: it leaves out the opening videos, chooses **Start Game > New Game** in the menu and skips the scenes of the intro. Until CJ is at the place of the test, the mouse and the keyboard do nothing in the window of the game, so that a click, a move or a key does not get in the way; `Alt+Tab` gives them back (since 4.7.0). Off: the game opens as usual, and you choose a new game or a saved one; the player goes to the chosen place as soon as he is in the map | On |
| Open in a window | The game opens in a window, in the middle of the screen, as large as fits in it, with a title bar to move, minimize and close it (since 4.9.0). The resolution chosen in the game does not change: the next time it opens as always. Needs `gta_sa.exe` 1.0 US; with another version, the test says so and does not open the game | Off |

| Button | What it does |
|---|---|
| Test in editor | Walks around the map here in the editor, from the place to start chosen above (see [Test in editor](../both-modes/test-in-editor.md)) |
| Test in game | Installs the mod and opens the game |

**Notes:**
- Inside an interior (the camera or the selected object is in one), the player starts in the interior of that place, with
  its number.
- It first checks [What the game needs](modloader-mod.md#what-the-game-needs) and the NPC limit, and stops when something
  is missing. The window shows the problems the [Map diagnosis](../both-modes/map-diagnosis.md) found.
- The project's spawn point is not changed by the place chosen here.
- In a new game all the cities are open during the test, so the police does not go after the player outside Los Santos.
- When the game of the last test is still open, it is closed first. A game you opened yourself is never closed: the editor
  warns (*The game is already running. Close it before testing.*).
- Without CLEO in the game (a mod with no scripts does not need it), the game only opens: there is no place to choose, no
  skin and no link with the editor. The window says so under *Game only*.
- The skin of the player changes as soon as he is in the map, on foot. The line under the buttons says that *Test in
  editor* starts at once but is not the game: what has to be right is checked in the game.

## Changing the map with the game open

While the game opened by the test is open, a bar over the map says how the link is, and everything you change in the
project is sent to the game. There is nothing to press.

**Path:** Top menu > Test > Test in game\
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
  of the game, as a person does. Just before you save the game, the objects and the weather of the test leave the map (with CLEO+) and come
  back after it, so the save has nothing of them. Another saved game can be loaded in the pause menu: the test goes on in it.
- When the editor is closed with the game open, the game goes on as it is, without the link.

- The AI can also test in the game by itself, out of your sight: see
  [The AI tests in the game](../both-modes/ai-control.md#the-ai-tests-in-the-game). When you start a test of your own, that one ends.

**Notes:** going straight into the map and hiding buildings in the open game need `gta_sa.exe` 1.0 US, the version most mods are
made for. In another version, choose the game in the menu yourself, and removed buildings come with **Open again**.
