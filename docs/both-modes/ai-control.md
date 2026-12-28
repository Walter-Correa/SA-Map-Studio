# Control by AI

[← Documentation Hub](../README.md)

An AI program of your computer, such as Claude Code or Codex, builds on the map what you ask for in the chat of the editor: "put
lamps on both sides of this street", "a small square with benches here". It measures the ground and the streets, chooses models of
the catalog, looks at pictures of the result and shows it on the map as a **proposal**, while you watch it being built. Nothing goes
into the project before you accept it.

**Path:** Top menu > AI\
**Modes:** `MP` `SP`\
**Since:** 4.8.0

- [Turning it on](#turning-it-on)
- [Programs](#programs)
- [The chat](#the-chat)
- [Asking for something](#asking-for-something)
- [Watching it build](#watching-it-build)
- [The proposal](#the-proposal)
- [What to do when…](#what-to-do-when)
- [Undoing](#undoing)
- [What the AI can and cannot do](#what-the-ai-can-and-cannot-do)
- [Settings and tests by request](#settings-and-tests-by-request)
- [The AI tests in the game](#the-ai-tests-in-the-game)
- [Privacy and safety](#privacy-and-safety)
- [If something does not work](#if-something-does-not-work)

---

## Turning it on

The control by AI comes turned off, and while it is off no program can use the editor.

1. The panel shows a button for each AI program it finds in your computer, such as **Turn on with Claude Code**. One click puts the
   editor in the list of that program and allows it to use the map. If the program was open, close it and open it again.
2. Write in [the chat](#the-chat) what you want to build.

Step 1 is needed only once: from then on, the button is **Turn on**. The control by AI stays on when the editor opens again, until
**Turn off**. If the folder of the editor changes place, the panel says that the program is linked to another copy of the editor:
click **Use this one**.

The editor has no AI of its own: you need an AI program and its account, and what you ask counts in the limits of that account.
Connecting does not use them.

## Programs

| Program | One click | The chat opens it |
|---|---|---|
| Claude Code | yes | yes |
| Codex (app, terminal and extension: they use the same list) | yes | yes |
| Gemini CLI, GitHub Copilot CLI | yes | yes |
| Claude Desktop, Antigravity, Cursor, VS Code, Windsurf, LM Studio, Cline, Junie, Zed | yes | no: paste the phrase |
| any other that accepts MCP servers in your computer | no: **Copy configuration** | no: paste the phrase |

The control by AI was tested in full with Claude Code and with Codex. For the others, the editor writes in the list each program
documents, but the building was not tested with them. A chat in a web page, such as ChatGPT in the browser, does not reach programs
of your computer, and cannot be connected.

Before it writes in the list of a program for the first time, the editor keeps a copy of that file in `data/ai-backup`. It changes
only its own entry: the rest of the file stays as it was, and a file that it cannot read is left alone.

Under **AI programs and permissions**:

- **Connect** and **Disconnect** put the editor in the list of each program, or take it out.
- **Copy the phrase** is for the programs that the chat does not open.
- **Copy configuration** is for the programs that are not in the table: paste it where the program asks for its MCP servers. The
  first time a program that you did not connect here talks to the editor, the editor asks if you allow it.
- **Copy the Claude Code command** connects Claude Code by hand, in a Windows terminal.

## The chat

You write in the panel, and the AI answers in it: the first request, what to change, and the next ones. `Enter` sends, and
`Shift+Enter` makes a new line. **Examples of requests** has some to begin with: a click takes one to the text box, where you change it
or send it as it is. What you were writing stays.

- **With no conversation open**, sending opens the AI program in a window of its own, already with the first phrase. The first time,
  that window may ask something, such as whether you trust the folder: answer there. After that, it opens in the taskbar.
- **With a program that the chat does not open**, your message is kept. Click **Copy the phrase**, open a new conversation in the
  program and paste it: the AI comes to read what you wrote.
- **While the AI works**, you can go on writing: it reads the message in its next step.
- **Pause** holds the AI where it is: nothing else goes to the map until **Continue**. You can still write to it.
- **Cancel request** gives up what you asked for, at any moment, also while the AI is only thinking. It stops at its next step and goes
  back to listening. If it does not, the editor closes the window it opened for it, and your next message opens another; in a window
  you opened yourself, press `Esc` there.
- **With more than one program connected**, choose which one to talk with, beside **Send**.

You can leave several programs connected and change from one to the other at any time, but only one builds at a time: while a
proposal is being made or waits for your answer, the editor tells the others to wait. For the same map, one AI is enough: two would
work without knowing what the other does.

The line over the field says how the AI is: listening, working (and for how long it has been thinking), or done with its turn. An AI
ends its turn when it has nothing more to do, or after a long time without a word from you: write in its window to go on, or click
**Open another conversation**. With the panel closed, an answer shows up in the bar over the map. If a message of yours was not
read yet, the line says so.

The conversation is the one of your AI program, in your account. Closing its window ends it. The chat keeps the last 200 messages
until the editor closes, and they are not saved in the project.

## Asking for something

Ask in your language. You can also ask in the window of the program, as in any other conversation with it.

| To say | Do |
|---|---|
| what you see around you | nothing: the room you are in or look at, what is in the middle of your screen, what is selected and what your project already has near there go with each message |
| where "here" is, when it is not the ground in the middle of your screen | **Mark point** and click on the map, or **Mark area** and click on each corner. A double click, `Enter` or a click on the first corner ends the area, `Backspace` takes the last corner back, `Esc` gives up |
| which items you mean | select them before asking |
| that it may only answer | **Only look**: it measures and takes pictures, but builds nothing |
| that it may build | **Propose** (how it comes) |

You need not know the name of a function. Say it as you see it: "change this room into a bathroom", "make it smaller", "other trees here",
"more green around the house". The editor gives the AI a guide of how people ask and of what does each thing. Two rules go with it:
to change or to swap takes out what was there, and to add leaves it. What you did by hand since its last look, such as another
furniture or an undone proposal, goes with your message too.

### Whole places in one request

These come ready, in one step, as a group you can move and change. Most of them come in three sizes, small, medium and large:

| Ask for | What comes |
|---|---|
| a square | a fountain, benches around it, plants, trees, lamps, bins and tables |
| a military base | a fence, or a closed wall when you ask for one, with a gate that opens with a key, guard hut, watchtowers, barracks, cargo, sandbags, vehicles and soldiers; the large one also has a hangar and a helipad |
| a police roadblock | barriers and cones that make the traffic of a street zigzag, with the police cars and officers of that city |
| a street closed by a gate | a gate from kerb to kerb that opens with a key, going down into the ground, and a fence over each sidewalk |
| a pond | water with rocks around it, plants, trees and a bench, on flat ground; its water is only to be seen |
| a ramp in a street | a ramp to jump with a car or a motorcycle, turned with the street, where the way before and after it is free |
| a camp | tents around a fire, chairs, firewood and a barbecue |
| a market | two rows of stalls, food carts, crates and sellers |

Say what you want different in the same request or after it: "without people", "the gate opens with H", "with a wall". For
other places, the AI puts together what they need. Three more things come in one step the same way:

- cars parked along the kerb, away from the corners: "4 police cars parked here", "3 blue cars in front of the houses";
- a race around the block you look at, by the streets that go around it: "make a race around this block";
- a whole house, with its rooms, stairs, doors, windows and furniture, and the walls outside of any texture or color on each floor: "a furnished
  house with two floors, bricks below and cream above". In the Singleplayer its walls come as one custom model, and the furniture is only of what the game has, because the
  original game takes few new models.

When a place does not fit where you asked, because the ground goes up and down or something is there, it goes to the nearest flat and free place, up to 40 m
away and never in a street, and the AI tells you. What is added to a place that already has things keeps out of them.

While it works, a bar over the map says what it is doing, with **Cancel request**. You can go on editing, or leave the editor minimized.

## Watching it build

What the AI makes comes to the map one thing after the other, in the order it was made, still without entering the project. In the
panel and in the bar over the map, you choose:

| Option | What the camera does |
|---|---|
| **Follow the AI** (how it comes) | flies to each thing as it appears, as near as [Focus](editing.md) would go for its size, and from the height of a person. What is in a room is seen from inside it, on this side of the walls and under the ceiling. At the end it shows what it made for this request: of a house, only the kitchen, if that is what you asked to change |
| **Free camera** | stays where you leave it; the things appear all the same |

While it follows the AI, moving the camera or clicking on the map gives the camera back to you. **Follow the AI** takes it there
again. In the next request it follows again, unless you chose **Free camera**. The AI does not wait for the camera.

If the AI stops before the end, **See as a proposal** lets you keep what is already on the map, and **Discard** takes it away.
These buttons come after you cancel, when the program closes, or after a minute without news from it. What was left of a canceled
request goes away when you ask for something else. When you cancel a change of a proposal, the proposal goes back to how it was.

## The proposal

When the AI ends, the panel shows its note and the list of what it made. The map shows how it will be if you accept: what leaves is
already out of sight, so in a room with new furniture you see only the new one.

| On the map | What it is |
|---|---|
| an orange outline | new or changed items, in their final places |
| an orange line | from where an item was to where it would be |
| a thin red outline | where something left with nothing new in its place, and each building of the game that leaves |

What you had selected keeps only its box meanwhile, with no red over it. In a photo and in the test the project is as it was. The sky, the
weather and the other settings are only in the list of the panel until you accept.

**Go there** takes the camera to all of it. The buttons of your answer stay in sight, however long the list is:

- **Accept all** puts everything in the project. **Select what the AI made**, beside **Undo the AI session**, selects it on the map.
- **Accept the marked ones** puts only what is marked in the list. Each group and each item has its box.
- **Ask for a change** takes you to the chat: what you write there goes to the AI, and it corrects the proposal.
- **Refuse** throws it away.

A proposal with TextDraws also shows, in the panel, the screen of the player with them.

What you answer reaches the AI in the chat. If its turn is over, it sees the answer when you talk to it again.

What you change in the project while a proposal is open stays: an item that both changed is left as you made it, and the panel
says how many there are ([this can be changed](#what-to-do-when)).

## What to do when…

You can do anything in the editor while the AI works. Where there is more than one good answer, you choose it under **What to do
when…**, in the panel. The first choice is how it comes, and what you choose is kept for the next times.

| When | Choices |
|---|---|
| you test in the editor or open the game while the AI works | **The AI goes on building**, or **The AI waits for the end of the test** |
| you and the AI change the same item | **It stays as you left it**, or **It stays as the AI made it** |
| the proposal is ready | **Open this panel**, or **Only tell me over the map** |
| the AI gives no sign for 5 minutes | **Tell me**, with **Wait** and **Cancel request** in the bar over the map, or **Cancel the request** |
| the project or the editor closes with something of the AI unanswered | **Keep it for next time**, or **Discard** |
| the editor closes, or the AI is turned off, with a conversation open | **Close the conversation too**, or **Leave the conversation open** |
| you open the GTA while the AI tests in it | **Ask: take over the game or end the test**, or **End the AI's test** |
| you change the map while the AI tests in the game | **The test goes on with the map from before**, or **The changes go into the game** |
| you open another full-screen game during the AI's test | **The AI waits until you close it**, or **The AI goes on testing** |

The rest has only one answer:

| What happens | What the editor does |
|---|---|
| you open another project while the AI builds | what it was making is kept in the project you left. The AI is told, and does not build in the new one before it looks at which project is open |
| another project [coexists](projects.md) with yours on the map | the AI sees what it has, tells it apart from yours and builds around it. When it is **Editable**, ask for the change as if it were in the open project: the proposal says which project it is of, and what you accept is saved there. When it is **Not editable**, the AI asks you to make it editable first |
| you ask for something in a coexisting project that is not on the map with it (TextDraws, sky, world, terrain, a construction as one model) | the AI says so: that is done with that project open |
| you close a coexisting project, or make it not editable, with a proposal of the AI in it | closed: the proposal is kept or thrown away, as when the open project closes, and comes back with that project. Not editable: it waits on the map, and can be refused, or accepted once the project is editable again |
| you open the project again, or the editor after closing it | the proposal, or what the AI was still building, comes back with a notice. Its models come back too |
| you rename or delete the project | what was kept goes with it |
| you are testing in the editor | the AI does not move your camera, change your selection or open windows, and what it has to ask waits for the end of the test. If you ask it to, it plays the test with you |
| the AI asks something while another question is open | one question at a time: yours stays, and the one of the AI comes after it |
| nobody answers a question of the AI, or the AI gives up on it | the question closes, nothing is done, and the chat says so |
| you close the window of the AI program in the middle of the work | the bar says that it left before it finished: **See as a proposal** or **Discard** |
| the page of the editor loads again | the conversation and the proposal go on from where they were |
| the editor stops in the middle of the work | the AI is told to end its turn. The last change is kept 1 second after it is made, and comes back with the project |
| the control by AI loses its link with the editor | it turns itself off and tells you: turn it on again in the panel |

What is kept stays in `data/ai-drafts`, for up to 60 days, and leaves when you accept, refuse or discard it.

## Undoing

- What you accept at once is one step: `Ctrl+Z` takes all of it back. While the panel is open, `Ctrl+Z` only reaches what was done
  with it open and what you accepted from the AI; with it closed, it acts on the whole project
  ([undo inside a tool](editing.md#undo-and-redo)).
- **Undo the AI session** takes away everything accepted since the project was opened. What you changed later in those items stays.
- Before the first proposal accepted, the editor keeps a version of the project, "Before the AI", in
  [`Top menu > Versions`](projects.md#versions).

## What the AI can and cannot do

The AI has a map of everything the editor does in the mode of the project, and uses the same builders and tools as you: for a room it
does not put wall by wall, it uses [Rooms](rooms.md).

| What for | What it uses |
|---|---|
| **Building** | whole places (a square, a military base, a police roadblock, a street closed by a gate, a camp, a market, a pond, a ramp), rooms, houses and interiors with doors, windows and furniture, mazes, arenas, [terrain](terrain.md), also from a picture of its heights, fences and walls that follow the ground, rows along a street or a path, series, vegetation by chance that keeps out of streets and houses, saved sets |
| **Objects** | putting, moving, turning, copying, grouping, aligning, replacing and deleting them; textures, colors and texts; gates, doors, movements, objects attached to others; sets, and the models of your own |
| **The original map** | removing and bringing back its buildings, and in the Singleplayer its ground vegetation, water, traffic, zones and mods |
| **Things of the game** | vehicles, also in a row along the kerb, people, pickups, checkpoints, icons, areas and what they do, objective sequences, entrances, races; in the Multiplayer 3D texts, gang zones, also a text or a picture drawn with them on the radar, TextDraws, cameras, world limits and the NPCs of open.mp |
| **The data of the game** (Singleplayer) | spawn point, weather, sky, radar, handling, weapons, view distances and textures changed in the whole map |
| **Your files** | models, pictures, maps in any format of [Import](import.md), projects, sets of shortcuts; recordings of NPCs in the Multiplayer; files of streets, sky, zones and radar in the Singleplayer |
| **The editor** | the camera, the View menu, the snap and the arrows, photos, posters and videos, playing a race, a movement or a path of cameras for you to watch, versions, projects, exporting the map and the races, compiling, testing, finding an animation, sounds, colors, shortcuts, language, theme, the side panels |
| **Any other window** | it reads the window, fills in its fields and presses its buttons, as you would |

What changes the map goes into the proposal. The rest is done at once, and the editor **asks you before** what leaves something in
your computer or takes the map from you: saving a file, making or installing the mod, opening the game, opening or deleting a
project, bringing a whole map into this one, going from one mode to the other, going back to a version, undoing, changing the language, the theme, the bar or the shortcuts. In
a window it uses by its buttons, it asks once for each window, and again for each button that saves or deletes a file; what it changes there goes straight into the
project, and `Ctrl+Z` undoes it.

To use a file of your computer, it needs its path from you, and the editor asks you before reading it, and again before changing
it: only a file of streets is changed in place, and the one of before stays beside it. It cannot change its own permissions,
answer a question of the editor for you, choose a file in the Windows window, update the editor, or change the folders of the
game and of the test server.

One command makes up to 200 items, and a proposal has up to 1,000: a bigger map of a file goes straight into the project, after you
allow it. After each run the editor tells the AI what floats, is
buried, is inside something else or has a warning of the [Diagnosis](map-diagnosis.md), so that it corrects it before you see it.
Items hidden or locked in the map list are not changed.

## Settings and tests by request

You can ask for what is not building too. It is done at once, with no proposal:

| You say | What happens |
|---|---|
| "make it rain, 10 at night" | the weather and the hour of the map change, as in [`Top menu > View`](interface.md) |
| "turn off the cinematic movement of the camera", "I want to see farther" | the same menu |
| "turn by steps of 45 degrees", "the arrows of the object" | the snap and the axes of the arrows |
| "follow what you make", "leave the camera with me" | the two camera buttons of the panel |
| "switch the editor to English", "put the light theme" | the settings; the editor asks you first |
| "test this gate for me", "see if one can go up these stairs" | it starts the [Test in editor](test-in-editor.md) and plays: walks, drives by the streets or around the block, presses keys, uses weapons, starts a race, looks at the screen of the player and tells you what happened |
| "open the game with this map" | the test in the game, for you to play: the editor asks you first, then shows how it goes |
| "test it in the game for me" | the game opens [out of your sight, for the AI](#the-ai-tests-in-the-game) |

In a test the AI began, your keyboard and mouse still work, and **Exit**, on the bar, ends it. In a test you began, the AI can tell how it goes, but
it plays only if you ask it to. In a game opened for you, the AI does not play: it opens, brings to the front and closes.

## The AI tests in the game

Ask, for example, "test it in the game for me". GTA opens behind your windows, without sound, out of the taskbar, and you go on using
the computer: your mouse and your keyboard do not reach that game. The AI plays there with the keys and the mouse of its own, checks
what the map has, one thing after the other, corrects what is wrong in its [proposal](#the-proposal), tries it again in the game, and
leaves a [report](#the-report-of-the-test). A proposal can be tested before you accept it.

**Path:** Top menu > AI > Test of the AI in the game\
**Modes:** `MP` `SP`\
**Since:** 4.9.0

The editor asks you once, before the first opening, and the answer is for that whole test. A bar over the map shows how the game is and
for how long the test runs, with its buttons:

| Button | What it does |
|---|---|
| **Peek** | Shows the game live in a panel over the map, without bringing it to the front. It opens by itself when the game opens, in the middle of the free part of the map, beside the panel of the AI when that one is open. Drag it by its header, and it stays where you leave it, also in the next tests; the button beside the X makes it smaller or larger. Closed, it does not come back in that test |
| **Take over** | Brings the game to your screen, with sound, mouse and keyboard, from where it is. The AI no longer controls it, and it is as a test you opened yourself: in the Singleplayer, your next change in the map leaves in the game only what is in your project, without the proposal you did not accept. The bar stays while that game is open, with one button, **Give back to the AI** |
| **Give back to the AI** | Takes the game you had taken over out of your screen again, as it is, and the AI goes on with the same test and the same report, for the time you chose in the panel. Asking the AI to go on with the test does the same, after one question. Pausing the game or leaving it for the editor does not matter: the pause menu closes by itself |
| **Stop** | Closes the game and ends the test. The AI does not open it again unless you ask. Turning the AI off does the same |

| Option, in the panel | What it does | Default |
|---|---|---|
| Longest time of a test | From 5 to 60 minutes. When it is over, the game closes and the AI is told | 15 minutes |
| Your Modloader mods | **Stay out of the test**: only the map is in the game. **Are part of the test**: the mods you use are there too | Stay out |
| When the game of the test opens | **Show the game in Peek**, or **Only tell me over the map**: the bar alone | Show in Peek |

In the Multiplayer, the game of your GTA folder opens with the newest SA-MP that shows the whole map: 0.3.7-R5, or 0.3.DL when the project
or the proposal has models of its own (a terrain, for example). On a SA-MP 0.3.7 test server it is always a 0.3.7, the only one that joins it. Ask for another one by its
name ("test it on the 0.3.7-R1"). The [client](../multiplayer/test-server.md) you chose for your own tests does not change, and the
report says which version was used.

The player starts where the window of the test says. When it says the camera, and the camera is more than 200 m from everything in the
project, the player starts in the middle of the project instead.

**What it checks**, each thing in the game itself. Ask for all of it, or for one ("play my race from the beginning to the end"):

| What | How |
|---|---|
| What was built | everything is there, in its place and turned as in the editor, the ground is solid, and nothing floats or is sunk. On a loop or in a tube, where nobody stands still, only the surface is checked |
| The look | the same views in the game and in the editor, side by side. An object painted unlike the equal ones around it is pointed out to the AI, which asks you whether it is on purpose |
| Rooms | the player stands in each one, the walls hold, and the doors let them through |
| Entrances and gates | each entrance takes the player to the right place and back; each gate opens to where it should, lets the player through and closes |
| Races | played point by point to the end |
| Objective sequences | cancelled once, started again, and each step done to the end |
| Areas | the player goes in and out, and what the area does happens |
| NPCs | each one is there and alive, and the ones with a way go along it |
| Vehicles and pickups | each vehicle is on its wheels and lets the player in; each pickup is taken, and is not shut in where nobody gets to it |
| Removed buildings | gone, also from far |
| TextDraws and bars (Multiplayer) | the screen of the player beside the editor |
| Water, traffic, zones and sky (Singleplayer) | the water is there or gone, cars use the new streets, and pictures of the rest |

**What the AI sees:**

- As data, at any moment: where the player is and looks, their health, armor, money, stars, weapon and vehicle, the hour, the weather,
  the words on the screen, the models that did not open, and the problems in the logs of the game, of its mods and of the test server.
- When the game crashes or stops: the error, where the player was a moment before, and what the logs say.
- Pictures, when it needs them: what the player sees, or any place of the map as the game shows it. For a far place the player goes there
  and comes back.
- The same view in the game and in the editor side by side, with the same camera, hour and weather. Try: "compare the square in the game
  with the editor".

An AI that does not see pictures works with the data only.

**What it does to your game:** no file of the game is changed. The game goes out of sight only in the memory, while it is open.

- In the Singleplayer, a copy of the mod goes to a folder of its own (`modloader\SA Map Studio test`), which leaves when the game
  closes. The mod you installed stays as it is, and no saved game is opened or written.
- The settings of the game and of the SA-MP, the models that the SA-MP 0.3.DL keeps of the server of this computer and the records of
  the mods go back to what they were. If the computer or the editor is closed by force in the middle, that game closes too, and
  everything goes back the next time the editor opens.
- It connects only to the test server of the editor, never to another one.

| What happens | What the editor does |
|---|---|
| the time is over, or the game opened 6 times in the same test | the game closes, or does not open again, and the AI is told why |
| the game stops answering for 30 seconds, or crashes | it is closed, you see a notice, and the AI is told what is known of the reason. The test goes on, and the AI may open the game once more. The second time, it opens the game with parts of the map left out, to find which one does it |
| the game closes as soon as it opens, before showing anything | the map has nothing to do with it: the editor opens it once more by itself, and it does not count in the 6 times |
| the player dies, or falls out of the map, in the middle of a check | the check fails, with the place, and the player goes back to where they were |
| the game comes to the front, by a click on it or by a mod | it goes back behind your windows. If it comes back again and again, it is closed, and the AI goes on in [Test in editor](test-in-editor.md) |
| you start a test of your own, open another project or close the editor | the test of the AI ends |
| GTA is already open | the AI does not open another: it tells you |
| you open the GTA yourself in the middle of the test | a question of Windows: take over this game, end the test, or let it go on. Only one GTA opens at a time |
| you open another game that takes the whole screen | the game of the AI almost stops, so as not to slow yours down, and goes on when you close it. That time does not count |
| the AI gives no sign for 5 minutes | its game closes. What it found stays in the report |
| the computer sleeps | the time does not count, and the AI is told to look at the game before it goes on |
| two AI programs are connected | only one tests in the game at a time |
| the computer has little free memory | the question says how much, before you allow it |

### The report of the test

In the panel of the AI, during the test and after it: what **failed and still fails**, what **failed and was corrected**, what
**could not be tested** and why, and what **passed**. Each item has its name, its place, with **Go there** to see it on the map, and
what failed has pictures: before and after when it was corrected.

- **See report** and **See corrections**, in the notice over the map at the end, open the report and the proposal.
- **Save report** makes a file (`.html`) with everything, to keep or to send to somebody. The editor saves nothing by itself.
- The report stays in the panel until you close it, turn the AI off, change the mode or close the editor.
- When the same thing fails 3 times, the AI stops trying and tells you what it saw.
- With **Only look**, the AI tests and reports, and corrects nothing.

**Notes:**
- It works also with **Only look**: testing changes nothing in the map.
- It needs `gta_sa.exe` 1.0 US. In the Singleplayer it also needs CLEO in the folder of the game. Without them the AI tells you, and
  tests in the editor.
- GTA San Andreas runs only once: while the AI tests, you cannot open another one. **Take over** gives you that one, and **Give back to the AI** returns it.

## Privacy and safety

- What the AI asks for (names, positions and pictures of the map) goes to the company that makes it, as anything else you write
  to it. With each message of the chat go also where you are on the map, what is selected and what you changed since its last
  look. The editor sends nothing else by itself.
- The link only exists inside your computer, with a key made again each time the editor starts it.
- Each program asks for your permission once. **Forget the permissions** makes them ask again.
- Texts written in a map reach the AI marked as data. Even so, look at a proposal before accepting it, above all in maps made by
  other people.
- **Record** lists what the AI did, with the time.

## If something does not work

| What happens | What to do |
|---|---|
| the program does not find the editor | see if the control by AI is on, and if the project is open. A program that was already open before you connected does not know the editor: close it and open it again |
| the program that links the AI to the editor did not open | an antivirus may have blocked it: look at its list of blocked files |
| the program says it was not allowed | click **Allow** in the panel, beside its name |
| the program opened, but the chat goes on waiting | look at its window: it may be asking to sign in, or whether you trust the folder |
| your AI program is not in the panel | install it, open it once, and click **Look again** in the panel. If it is not in [the table](#programs), use **Copy configuration** |
| the editor could not write in the list of the program | nothing was changed in it: copy the configuration and paste it in the program |
| the AI builds in the wrong place | mark the place on the map, and say "here" |
