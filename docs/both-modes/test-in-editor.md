# Test in editor

[← Documentation Hub](../README.md)

Walks around the map as a player right here in the editor: CJ (or the chosen skin) walks, runs, sprints, jumps, climbs and swims
against the collision of the game and of the project, with the limits measured in the game, drives the vehicles with the physics of
their handling, fights and shoots, and uses what was set up on the map with the same keys as in the game: gates, areas, pickups,
menus, races and sequences. The NPCs, the enemies and the protectors of the project act too. The screen, the light, the weather, the effects and the sounds are the ones of the game too. It starts at once, with
nothing to install or open, but it is not the game: check in the game what has to be right.

- [Starting the walk](#starting-the-walk)
- [Walking](#walking)
- [Climbing](#climbing)
- [Swimming](#swimming)
- [Keys of the project](#keys-of-the-project)
- [Vehicles](#vehicles)
- [Things of the street](#things-of-the-street)
- [Fighting and shooting](#fighting-and-shooting)
- [NPCs, enemies and protectors](#npcs-enemies-and-protectors)
- [Tools of the test](#tools-of-the-test)
- [The screen of the game](#the-screen-of-the-game)
- [The world as in the game](#the-world-as-in-the-game)
- [What he collides with](#what-he-collides-with)
- [What the map does while he walks](#what-the-map-does-while-he-walks)
- [What the test leaves out](#what-the-test-leaves-out)
- [Problems on the way](#problems-on-the-way)
- [Recording the path](#recording-the-path)
- [Played by the AI](#played-by-the-ai)

---

## Starting the walk

**Path:** Top menu > Test > Test in editor\
**Shortcut:** `B` (from where the camera looks)\
**Modes:** `MP` `SP`\
**Since:** 4.7.0

The *Test the map* window starts the walk from the place chosen in **Where to start**, with the **Skin** of the window. The
key starts it from the point the camera looks at, without the window. The time and the weather are the ones of the window,
which are the same ones of the View menu.

| Button | What it does |
|---|---|
| Test in editor | Starts the walk from the place to start of the window |

**Notes:**
- In Singleplayer, *At the project's spawn point* starts at the spawn point of the [World](../singleplayer/world.md)
  window, or, in a project without one, where a new game puts CJ.
- In Multiplayer the place is the one the [test server](../multiplayer/test-server.md#test-the-map) would use: on the
  ground where the camera looks, at the center of the project, or on top of the selected object.
- Any skin of the editor can walk; a skin whose model the editor cannot read walks as a person-sized capsule. In the
  game, Singleplayer gives the player only the skins of the people of the game (the window says when the skin chosen
  is not one of them: the player stays CJ there).

## Walking

While he walks the camera follows behind him, and a bar over the map shows the keys.

| Key | What it does |
|---|---|
| `W` `A` `S` `D` or the arrows | Walk where the camera looks (running, the normal pace of the game) |
| `Space` held | Sprint; in the water, swim fast (see [Swimming](#swimming)) |
| `Alt` held | Walk slowly |
| `Shift` | Jump, and climb what is in front of him (see [Climbing](#climbing)) |
| Mouse | Look around, as in the game: the mouse is captured, and `Esc` lets go of it to use the bar (with **Captured mouse** off, drag to look) |
| `C` | Crouch, and stand up again; aiming, `A` and `D` with `Shift` make him roll to the side |
| Left button, right button | Hit or shoot, and aim (see [Fighting and shooting](#fighting-and-shooting)) |
| `V` | Change how far the camera is; in a vehicle, also the view from its front and the cinematic camera, which changes its shots by itself. The one chosen on foot and in a vehicle, and how near it is, are kept for the next walk |
| `F` or `Enter` | Get into the vehicle beside him, or out of it (see [Vehicles](#vehicles)) |
| Mouse wheel | Change weapon; with no weapon to change to, or the mouse free, bring the camera closer or farther |
| `F7` | [Free camera](#tools-of-the-test) |
| `F8` | [Quick photo](photo-and-video.md#quick-photo), without the interface |
| `F11` | Full screen |
| `Esc` | Let go of the mouse, to use the bar. It never ends the walk: only **Exit**, on the bar, does |

| Button (on the bar) | What it does |
|---|---|
| Go to, Free camera, Vehicle, Weather and time, Weapons and health, Photo and video | See [Tools of the test](#tools-of-the-test) |
| Change skin | Opens the gallery of skins: the one applied takes the place of the current one, right where he is, and stays as the **Skin** of the *Test the map* window. The walk waits while the gallery is open |
| Game HUD | Shows or hides [the screen of the game](#the-screen-of-the-game) |
| Options | God mode of the vehicle, speedometer, resolution of the game, marks of the editor, sounds and mouse (see [Tools of the test](#tools-of-the-test) and [The screen of the game](#the-screen-of-the-game)) |
| Problems found | The list of what went wrong so far (see [Problems on the way](#problems-on-the-way)) |
| Full screen | Uses the whole monitor; again, back to the window |
| Record the path / Stop recording | Keeps the walked path (see [Recording the path](#recording-the-path)) |
| Arrow | Folds the bar, to see the whole screen: only the keys of the project and **Exit** stay. The choice is kept |
| Exit | Ends the walk and puts the camera back where it was |

**Notes:**
- He moves with the animations of the game (`ped.ifp`): standing, walking, running, sprinting, jumping, falling and
  swimming. The camera swings behind him while he walks and the mouse is still, as in the game, and comes nearer instead
  of going through a wall. In a vehicle it is pulled along as if by a rope, with the lengths of the game: it swings wide in the turns,
  sinks in the jumps and comes nearer, without a jerk, only when the map is in the way.
- While the collision of a place is being read, the bar says *Reading the map collision…* and he waits.
- The rest of the editor is locked until the walk ends: the top bar, the side panels, the map and every shortcut that is not in the
  table above (`Ctrl+S` and `Ctrl+Z` too) do nothing. The panels are out of sight, and only the bar of the walk and the windows it opens answer. The
  project is still saved by itself.
- With the god mode off, a fall hurts him from about 6 m, as much as in the game, and kills him from about 31 m.

## Climbing

**Path:** Top menu > Test > Test in editor\
**Shortcut:** `Shift` (facing what he climbs)\
**Modes:** `MP` `SP`\
**Since:** 4.7.0

As in the game, the jump key near something he can climb makes him climb it: he jumps, holds the edge, pulls himself up and
stands on top. Something thin, like a fence or a wall, he goes over and falls on the other side. The objects of the game, of
the project and the custom models count, and also the ones that move.

| Limit | In the game |
|---|---|
| Height of the edge he climbs | 1.0 to 3.5 m above his feet (lower than that, he jumps over the edge) |
| Thin things he goes over | Up to about 0.4 m thick, with no floor on top to stand on |
| Time to climb | 1.06 s for a low edge, 1.3 s for a high one |
| A wall he cannot climb | He jumps straight up, 1.33 m |
| A ceiling lower than 2.7 m | The jump key does nothing |
| A vehicle | Never an edge to hold: in the jump he goes up its side, and lands on the hood or the roof of a car or a van, not on a bus or a truck |
| Edge he takes from the water | Up to 1.2 m over the water he climbs it at once; up to 2.2 m he hangs from it, and goes up while the jump key is held |
| `F` or `Enter`, hanging from an edge | Lets go of it |

**Notes:** he needs room on top to stand, so a ceiling right over the edge stops the climb. The surfaces the game does not let
him climb are the same here. In the water, the jump key at the edge of a pier or a pool takes him out of it, as in the
game: a low edge he climbs at once, a higher one he hangs from until the jump key is pressed again or held.

## Swimming

**Path:** Top menu > Test > Test in editor\
**Modes:** `MP` `SP`\
**Since:** 4.7.0

In the water he always turns to where the camera looks, as in the game.

| Key | What it does |
|---|---|
| `W` | Swims slowly; the other directions do nothing |
| `Space` | Swims fast; pressed again and again, faster still |
| Left button | Dives |
| `Space` under the water | A stroke to where the camera looks, up and down too. With no key he rises little by little |
| `Shift` | Jumps out of the water, or takes the edge in front of him (see [Climbing](#climbing)) |

**Notes:**
- Under the water the air goes down on the screen: 23 seconds still, 11 swimming. Without air he loses 10 of health a second (not in god
  mode). On the surface the air comes back.
- The trail and the drops are only there while he swims, and the rings while he is in the water. The view under the water has the color
  and the fog of the game.

## Keys of the project

Every key that a gate, an area or a sequence of the project waits for works in the walk, with no exception: the keys of the editor
are off, and the ones he walks with do both things, as in the game. The bar shows, in the color of the editor, the keys that do
something at the place where he is, each one with what it is for (`Y` Gate, `N` Shop).

| Mode | How the keys work |
|---|---|
| Multiplayer | The keys of SA-MP, with the default keys of the PC, which are not the same on foot and in a vehicle (`H` is the horn in a vehicle, `Left Ctrl` fires on foot). A script with two keys together asks for both held. The buttons of the mouse are keys too |
| Singleplayer | The key of the keyboard or button of the mouse chosen in the gate, in the area or as the key that cancels a sequence. Held down, it fires again, as in the game |

**Notes:**
- The keys of *When the player presses a key* also follow **On foot** and **In a vehicle** of the area and of the gate.

## Vehicles

He goes to the nearer front door of the vehicle beside him with `F` or `Enter`, opens it, gets in (by the door of the passenger he slides over to the wheel) and drives; gates, areas, entrances and races
see him there. In Multiplayer, `G` takes the seat beside the driver's.

| Kind | Keys |
|---|---|
| All | `F` or `Enter` get out (see [Getting out](#getting-out)), `V` change the camera |
| In the air, on wheels | `A` `D` roll it over to the sides, `↑` `↓` nose down and up, `Space` with `A` `D` turn it around |
| Car, truck, bike, quad | `W` `S` accelerate and brake (both together, the tyres spin in place), `A` `D` turn, `Space` handbrake, `H` horn or siren, `Q` `E` look to the sides; with nitro, `Alt`, `Left Ctrl` or the left button of the mouse |
| Bicycle | `W` pedals, and pressed again and again he stands on the pedals and goes faster; `Space` held and let go, a hop, the higher the longer it was held |
| Bike | Also `↑` `↓`, his weight forward and back: a wheel in the air, the nose in a jump. A wheel too high for too long, and it turns over |
| Boat | `W` `S` and `A` `D` |
| Helicopter | `W` `S` up and down, `A` `D` turn, `↑` `↓` forward and backward, `Q` `E` rudder. It only leaves the ground when the blades are fast enough, about five seconds after he gets in |
| Plane | `W` `S` faster and slower, `A` `D` tilt, `↑` `↓` down and up, `Q` `E` rudder; `2` puts the landing gear away and brings it back, in the air (Hydra, Rustler, Shamal, Nevada, AT-400 and Andromada) |
| Hydra | It starts with the nozzles down, as in the game: `W` lifts it straight up and it hovers as a helicopter. `Num 8` held turns the nozzles back, to fly as a plane, and `Num 2` held turns them down again |
| Dozer, dumper, packer, Andromada, tow truck, tractor | `Num 2` raises the blade, the body, the ramps, the hoist or opens the door of the plane, and `Num 8` lowers or closes it. On the forklift it is the other way around, as in the game |

### Armed vehicles

The left button works with the mouse held by the game; `Alt` and `Right Ctrl` do the same at any time.

| Vehicle | Left button, `Alt` or `Right Ctrl` | `Left Ctrl` or `Num 0` |
|---|---|---|
| Rhino | The cannon, once each press (60 m) | The same |
| Fire Truck, S.W.A.T. tank | The water jet, while it is held | The same |
| Predator | The two machine guns, 20 rounds and a pause | The same |
| Hunter | Two rockets | The minigun |
| Hydra | A flare | Two rockets; with `Space` held for a second and a half on the same vehicle, one that follows it |
| Rustler, Seasparrow | | The machine guns |

### Getting out

| Speed when the key is pressed | What happens, as in the game |
|---|---|
| Slow | He brakes while the key is held, and gets out by the door when the vehicle has almost stopped. A quick press only slows it down for a moment |
| Above about 60 km/h (52 km/h on a bike) | He throws himself out and rolls on the ground. The bike goes on alone for a while and falls over |

**Notes:**
- Each vehicle is a body with weight, springs, tyres, engine and gears, with the numbers of its handling (`SP` with the changes of
  the project) and the grip of each kind of ground, dry or wet. It climbs ramps, goes around a loop when it is fast enough, jumps,
  drifts, leans in the curves and rolls over, and hits the map, the objects and the other vehicles, which are pushed.
- A knock dents the parts of its model, breaks the glass and takes off what is loose. A vehicle with too much damage smokes, catches
  fire and blows up, and hurts who is near; turned over, it catches fire too, as in the game.
  With the god mode of the vehicle on (as it starts), the one he drives takes no damage, and one that stops with its wheels up turns
  upright by itself after two seconds.
- The keys of the air help to land on the wheels, as in the game. On its roof, a car does not turn back with them, in the game either.
- On a bike he leans with it in the turns, puts a foot on the ground when it stops and pushes it with his feet in reverse. A hard hit
  throws him off, and he falls by the side it came from and gets up. Parked bikes lean on their stand; one that lies on the ground he
  lifts before he gets on it.
- He sits, steers, looks back in reverse and gets in and out with the animations of each kind of vehicle: low cars, trucks, buses, tanks,
  boats, planes, helicopters, karts, tractors, bikes and bicycles.
- The turrets of the Rhino, of the Fire Truck and of the S.W.A.T. tank follow the camera at the speed of the game, and the cannon pushes the tank back. The Rhino blows up
  the vehicles it drives into.
- The water jet falls with the distance, stops at the first wall, puts out fires and burning vehicles, and throws people over without hurting them.
- Planes, helicopters and the Hydra were compared with the game frame by frame: speed, distance to take off, climb and how they turn over. As in the game, the Hydra and the Hunter
  turn over if `↑` stays held; short presses are enough.
- With the landing gear away a plane flies faster and lands on its belly. The rudder, the ailerons and the elevators follow the keys, the drum of the cement truck turns, and
  the headlights of the ZR-350 come up at night.
- One press of the nitro burns for 20 seconds, and it fills up again by itself; the part of the vehicle tells how many times it can be used (2, 5 or 10).
- A shot in a wheel bursts the tyre: the vehicle pulls to the sides and holds the road less, until it is repaired.
- On its roof a vehicle catches fire after a few seconds, and he crawls out of it. When something blocks his door, he gets out by the other one.
- A vehicle that meets a person only pushes below about 15 km/h, knocks down up to about 30 km/h and kills above that; the player, and everybody
  in Multiplayer, only fall.
- One of the project that blew up or sank comes back 10 seconds later to its place, whole, with the objects attached to it; the one
  taken from the bar does not.
- The wheels leave marks and throw smoke, dust, grass, mud or water, depending on the ground; at night the headlights light the
  road and the rear lights go on with the brakes.
- A vehicle that does not float goes down in the water with him inside, using up his breath, until he leaves it and swims up; a bike lets go of him at once.
  A boat that runs up a beach slides on the sand until it stops, and goes back to the water in reverse if it is not too far. The boats, the Vortex, the Skimmer, the
  Seasparrow and the Leviathan stay on the water. The trailers, the trains and the remote-controlled ones
  have no driver.
- When the walk ends, every vehicle goes back to its place, whole, and the ones the test gave are gone.

## Things of the street

**Path:** Top menu > Test > Test in editor\
**Modes:** `MP` `SP`\
**Since:** 4.7.0

Lamp posts, traffic lights, cones, signs, hydrants, boxes, bins, barrels, petrol pumps and panes of glass give in as in the game, each one by its
line of `object.dat`: how hard it has to be hit to come loose, how much it weighs then and how much breaks it.

| What | What happens |
|---|---|
| Lamp post, traffic light, bus stop | Breaks into its pieces, which fall and fade away; the vehicle loses part of its speed |
| Hydrant | Comes loose, and the water shoots up from its place |
| Cone, cardboard box, bag | Light: he pushes them by walking into them, a shot moves them, and a hard hit makes them vanish |
| Barrel and petrol pump marked as explosive | A barrel blows up with the first shot; both blow up when they are destroyed or when something explodes beside them |
| Pane of glass | The first shot cracks it; a blow, a vehicle or another shot shatters it |

**Notes:**
- The objects of the project do it too, in both modes: in Multiplayer, the ones that a server creates break, fly and blow up in the client
  just the same.
- Everything is back in its place when the walk ends, or some time after he is far away.

## Fighting and shooting

**Path:** Top menu > Test > Test in editor\
**Shortcut:** Left button of the mouse (hit or shoot), right button (aim)\
**Modes:** `MP` `SP`\
**Since:** 4.7.0

He fights with his fists and with every weapon of the game, with the damage, the range, the pace, the clip and the animations of
the files of the game (`weapon.dat`, `melee.dat`).

| Key | What it does |
|---|---|
| Left button (or `Left Ctrl`) | Hits or shoots; held, a machine gun keeps shooting |
| Right button | Aims, with the original sight of each weapon, which opens while he shoots and walks; the sniper rifle, the rocket launchers and the camera show their own, in first person. With no weapon to shoot there is no sight, as in the game: he only faces ahead, ready to fight |
| `Q` `E` or the mouse wheel | Change weapon |
| Left button held, with a grenade, tear gas or molotov | Throws it: a quick press falls near, and the longer it is held the farther it goes |
| Left button held, with the chainsaw | Cuts; with `W` too, he walks with the saw running ahead of him and cuts what is in the way |
| Left button, with the spray can, the extinguisher or the flamethrower | A jet without pauses while it is held |
| Left button, with the knife behind who has not noticed him | Kills in silence, with the right button held |
| Left button, with the goggles | Puts them on and takes them off: night vision or infrared |
| `C` | Crouch, to aim and walk lower; the shots go lower and spread less |
| Left button in a vehicle | Shoots what the vehicle has (see [Armed vehicles](#armed-vehicles)), or the submachine gun from the window |
| Right button held, with the heat-seeking launcher | Looks for a vehicle; when the mark turns red the rocket follows it. Without that it goes straight |

**Notes:**
- Walking with the aim up depends on the weapon, as in the game: with the pistols he runs and only the arms aim; with the others he
  steps to the sides slowly, always facing the sight. The reload, the crouched shot, the blow with the weapon and the fighting stance
  after a blow have the animations and the times of the game.
- The pistol, the sawn-off shotgun and the small submachine guns are held one in each hand, as in the game with the highest skill; the
  people of the project hold only one (`MP` by the skill set in the NPC). Each weapon has its own animations.
- The weapons come from the pickups, from the actions of the project or from **Weapons and health**, on the bar.
- Each shot has the flash, the smoke, the shell and the trace of the game, and what it throws up where it lands depends on the ground:
  sparks, dust, sand, splinters or water. Who is hit bleeds, staggers or falls by the part of the body and the side the shot came from.
  As in the game, no color covers the screen when he is hurt: the health bar gets shorter, and blinks with less than 10 left.
- The blades and the clubs always draw blood, and the fists the more often the less health is left. Blades leave drops on the ground,
  and a blow on a vehicle or a wall raises a little dust (the chainsaw, sparks).
- Shots hit people, vehicles, objects and walls. Grenades, molotovs, satchel charges and rockets explode and set fire, with the
  damage and the push of the game.
- With the camera in his hands, the shot takes a photo (see [Photo and video](photo-and-video.md)).
- People hit fall, get hurt and die as they are set in the project; who is invulnerable there is not hurt. All of them are back in
  their places when the walk ends.

## NPCs, enemies and protectors

**Path:** Top menu > Test > Test in editor\
**Modes:** `MP` `SP`\
**Since:** 4.7.0

| Who | What they do |
|---|---|
| [NPCs of open.mp](../multiplayer/open-mp-npcs.md) (`MP`) | Go along a path or a recording, wander around the streets on foot or driving, guard a place, follow him (also in a vehicle) and react as they are set: fight back, flee, warn the others. The actions of their points run: wait, say, animation, weapon, aim, shoot, hit, get in and out of vehicles, ride on the roof, skin, siren and the others |
| [People of the project](actors.md) (`SP`) | Enemies attack him with the weapon they have, protectors attack who attacks him and follow him, and get into his vehicle with the horn (`H`) when he has seats; neutral people keep their animation |
| Standing actors | Keep their animation, and can be hurt when they are not invulnerable |

**Notes:**
- In Multiplayer, `G` takes a seat in a vehicle an NPC drives.
- Who shoots stands or crouches in the stance of the weapon, with the arms on the target, in short bursts with pauses, from about half
  the range of the weapon.
- `SP` The enemies do not hurt each other, nor do the protectors, and a protector never hurts the player, as in the mod.
- After somebody, they step past a post or a tree, jump what is low and look for the way around a wall.
- Who has a fixed place goes back to it, walking, when something takes him away (a vehicle, a blow, a fight), and turns to where he
  looked, with his own animation.
- Who kills the player leaves him alone when he comes back, until he stays away for some seconds or attacks. The exported scripts do the same.
- Who dies comes back after a while when the project sets it.
- In the game each one finds the way with its own rules: here they follow the streets of the game and go around what they bump into, so
  the way may not be the same to the meter.

## Tools of the test

**Path:** Top menu > Test > Test in editor\
**Shortcut:** `F7` (free camera), `F11` (full screen)\
**Modes:** `MP` `SP`\
**Since:** 4.7.0

`Esc` lets go of the mouse, to use the bar; a click on the game captures it again. The buttons are in groups: places and camera, the
player and his vehicle, the world, the records and the settings.

| Button | What it does |
|---|---|
| Go to | Takes him, or the vehicle he drives, to a place of the world, an interior, a [reference point](map-and-camera.md) of the project, a coordinate or a point picked on the map; a place in the water leaves him swimming. **Back to the start** takes him to where the walk began |
| Free camera | The camera flies as in the editor, with the speed and the keys of always, while the walk goes on. Leaving it, he appears where the camera is |
| Vehicle | The gallery of vehicles: the one chosen appears where he is, with him at the wheel. One at a time: the next takes its place, and it goes away when the walk ends |
| Weather and time | Changes the hour and the weather during the walk, and makes the clock run or stop |
| Weapons and health | Any weapon, with the ammunition typed: choosing it in the list puts it in his hand at once, and it takes the place of the one of the same kind he had, as in the game. Infinite ammunition, the list of the weapons he has (a click puts one in his hand, **Remove** takes it away), infinite health, full health and armour, no wanted level, his position copied for a script, the vehicle repaired or upright, and the pace of the test (slow motion or faster) |
| Photo and video | The [photo and video](photo-and-video.md) window, for a photo with or without the screen of the game and a video of the test, of the free camera or around a point |

| Option (Weapons and health, on the bar) | What it does | Default |
|---|---|---|
| Infinite ammunition | Shooting does not use up the ammunition; the weapon still reloads | On |
| Infinite health (god mode) | Falls, shots, explosions and drowning take nothing from him | On |

| Option (Options, on the bar) | What it does | Default |
|---|---|---|
| Vehicle takes no damage (god mode) | The vehicle he drives does not dent, burn or explode | On |
| Flip the vehicle upright by itself | Two seconds stopped with the wheels up, and it is upright | On |
| Show the speedometer | The speed of the vehicle in the corner. The game has none: it is a help of the test | On |

**Notes:** the options can be changed at any moment of the walk and are kept for the next one.

## The screen of the game

The walk takes the whole window of the editor, in the shape of the resolution of the game, with black at the sides or above when the
window has another shape. The camera sees as much as the one of the game, and the radar, the texts and the TextDraws have the size and
the proportions they have there. What the game draws over the map follows what happens in the walk.

| What | What it shows |
|---|---|
| Clock, health, armour, money, wanted level and weapon | They change with the actions of the project. Singleplayer starts with $10000, to try the prices |
| Radar | The map of the game around him, with the [map icons](map-icons.md) of the project, the next point of a race or of a sequence and, in Multiplayer, the [gang zones](../multiplayer/gangzones.md) |
| [TextDraws](../multiplayer/textdraws.md) (`MP`) | All of the project, with their animations |
| Texts | Messages, prices, results and the speed and name of the vehicle, in the plain letters of the fonts of the game, as the exported scripts write them |

| Option (Options, on the bar) | What it does | Default |
|---|---|---|
| Game resolution | The shape of the screen: the one of the monitor, a resolution from 640 × 480 to 3840 × 2160, or the whole window | The one of the monitor |
| Show the editor's marks | Shows what only the editor draws: areas, names, boxes and lines. Off, what the game shows stays: the entrances with their pickup, checkpoint and text (`MP`) or yellow cone (`SP`) | Off |
| Sound volume | The sounds of the game in the test: engine, tyres, horn, steps, knocks, water, rain and explosions. At zero, no sound | 70% |
| Captured mouse, as in the game | The mouse turns the camera and its buttons are the ones of the game: `Esc` lets go of it to use the bar, a click on the game captures it again | On |
| Invert the mouse vertically | On, moving the mouse down looks up. Off, moving it down looks down | Off |

**Notes:** see the TextDraws at the resolutions the players use: a wide screen stretches them, as in the game. The sounds are read
from the game folder, with the volume and the distance the game gives each one; nothing is copied to the project.

## The world as in the game

| What | How it is |
|---|---|
| Light and distance | The hour, the weather, the fog and the distance things are seen at are the ones of the game, without the brighter night of the editor |
| Clock | `SP` A minute of the game goes by each second, and the light goes with it. `MP` It stands at the time chosen, as on a server without a clock |
| Shadows | He, the people and the vehicles have their shadows on the ground, by the hour |
| Sky | Moon, stars, clouds and the shine of the sun |
| Weather | Rain with drops, splashes and wet ground, lightning and thunder, fog and sandstorms; none of it inside a room |
| Marks | Tyres and explosions leave marks on the ground for a while |

**Notes:** the shadows of the map, the light of the street lamps, the rain, the lightning and the sandstorms are in the editor too, outside the test (see
[Sky and light](map-and-camera.md#sky-and-light)). All of it is let go when the walk ends.

## What he collides with

The collision of the game (the same files the game uses, without the buildings the project removes), the objects of the
project and the [custom models](custom-models.md) with their collision. Changes in the project count at once.

| Surface | What he does |
|---|---|
| Ground, walls, objects | Stands, walks and is stopped as in the game, with the limits below |
| Collision only for vehicles | Goes through it, as in the game |
| Collision that shots go through | Is stopped by it, as in the game |
| Water | Floats and swims on it; he gets out where the ground comes near the surface, or by an edge with the jump key |
| Objects without collision | Goes through them (they also go in the list of [Problems on the way](#problems-on-the-way)) |
| Steep slope surfaces of the game | Does not go up them, as in the game (see the table) |

The limits, measured in GTA San Andreas 1.0 with a script that drives CJ and writes where he is, frame by frame:

| Limit | In the game |
|---|---|
| Walking / running / sprinting | 1.57 / 5.84 / 9.8 m/s |
| Highest step | 0.44 m walking or running, 0.48 m sprinting |
| Steepest ground he walks up | 61° (62° stops him) |
| Steep slope surfaces of the game (*STEEP_SLIDYGRASS*, *STEEP_CLIFF*) | He does not go up them from 16° |
| Jump | 0.84 m high; he leaves the ground 0.25 s after the key; 3.2 m long standing, 3.4 m walking, 4.7 m running, 6 m sprinting |
| Narrowest passage | 0.7 m (0.65 m stops him) |
| Falling | 20 m/s² |
| Stopping | 0.76 m from running, 2.2 m from sprinting |
| Swimming / swimming fast / with the key pressed again and again | 2.9 / 3.45 / 4.2 m/s |
| Falling into the water | From 10 m he goes 2.9 m down, from 30 m, 4.3 m; it does not hurt |

**Notes:** walking the same courses, the editor gets the same limits as the game, and the lengths of the jumps and stops
within 15 cm. On a slope near the limit, against moving objects and in corners of walls the game may still be
a little different.

## What the map does while he walks

| What | What the editor shows |
|---|---|
| [Areas](areas.md) | Their triggers fire when he enters, leaves, stays or presses the key, with their conditions (on foot or in a vehicle, seat, models, time, skin, speed, once, wait). The actions happen: messages, teleport, push, skin, time, weather, gate, camera, items shown or hidden, world bounds, money, health, armour, weapons, wanted level, vehicle given, nitro, speed limit, no damage, explosion, sounds and the music of a link. Each one is also written in a line over the radar, and the few that have nothing to show here (saving, stats, traffic) are only written |
| [Pickups](pickups-and-checkpoints.md) | Taken when he touches them, by the rules of their type: they go away and come back in the time of the game. A weapon, a heart or a vest gives what it is. `SP` Their action and their menu work, with the price |
| [Checkpoints](pickups-and-checkpoints.md) | `SP` Their action and their menu run when he gets there. `MP` A line says that he entered |
| [Races](races.md) | Started from the bar (or the red marker in Singleplayer): the grid, the vehicle of the race, the countdown, the points one at a time, the laps, the time and its limit and the prize of the first place |
| People | See [NPCs, enemies and protectors](#npcs-enemies-and-protectors) |
| [Objective sequences](sequences.md) | Started from the bar (or the red marker in Singleplayer), with the objectives, markers, clock, step actions, prize and end texts of the game; a step fails by its time, by death or by leaving the vehicle, as it is set |
| Zone names (`SP`) | The name of the zone he walks into appears in the corner, as in the game, with the names of the [game zones](../singleplayer/game-zones.md) of the project |
| [Entrances and exits](entrances.md) | Stepping on a marker takes him to the other side and back, with the dark screen, where the game puts the player. `MP` The reach of the pickup or of the checkpoint, **Dark screen when changing** and the interior and virtual world of each side count. The ones that let a vehicle through take him with it. `SP` The marker size and the opening hours count. A door with a side to be set, or closed at that hour, says so in the line under the bar |
| [Rooms](rooms.md) | Walls, floors, doors and stairs have collision: he walks inside |
| [Gates and doors](moving-objects-and-gates.md#gates-and-doors) | Open with their key, on foot or in a vehicle as they are set, when he is in range, with their sound, wait and close as in the game |
| [Moving objects](moving-objects-and-gates.md) | The ones that move by themselves go through their stops, with their collision and their group, and carry him and his vehicle (a lift, a ferry); the area actions start them, stop them or send them to a stop |

**Notes:**
- What the walk changes (time, weather, items hidden or taken, gates opened, vehicles driven, the skin) goes back when it ends: the
  project stays as it was.
- When he dies (with the god mode off), he comes back where the walk began, as at the start.
- In Multiplayer, what belongs to other interiors and virtual worlds is hidden from the moment an entrance or a teleport tells where he
  is.
- Only the entrances of the project work: the ones of the game itself (its shops and houses) do not take him inside.
- Recording the path stops when an entrance or a teleport takes him to another place, and when he gets into a vehicle or out of it.

## What the test leaves out

These need the game, and are tested with [Test in game](../singleplayer/test-in-game.md) or with the
[test server](../multiplayer/test-server.md):

- The rivals of a race and its opening shots.
- The traffic and the pedestrians of the game, saving, stats and skills, and the jetpack.
- Ladders.
- The hydraulics, the trailers and the tow hook of the vehicles, their radio, and the collision of their parts that move.

## Problems on the way

The bar says how many problems were found so far, and a click on it opens the list, also in the middle of the walk; when the walk ends,
the list stays over the map. With nothing found, a short message says so. Each problem says the place, the item, its model, what it is
attached to and the coordinates.

| Button | What it does |
|---|---|
| See the place / See the item | The camera shows where it happened, or where the item is now (a vehicle may have taken it away), and marks it |
| Go to the place / Go to the item | Takes him, or the free camera, there |
| Copy the list | The list as text |
| Clear the list | Empties it, and the walk goes on |
| Close | The camera goes back to him, or to where the free camera was |

| Problem | What it means |
|---|---|
| Got stuck | He pressed a way for a while and there was no room to any side, or he was inside a collision that did not let him out |
| Fell into a gap | The ground ended under him and there was ground again at the same height a little farther (the gap and the drop are shown), a hole in the ground, or a fall out of the map (he goes back to the last place he stood) |
| Went through a thin wall | The middle of his body crossed a wall from one step to the next (pushed by something else): look at the place in the game |
| Went through an object with no collision | An object of the project as tall as a wall, without collision |

**Notes:** the problems of the same kind near each other count once. The list stays until it is closed or another walk
starts.

## Recording the path

**Record the path** on the bar keeps the points he walks over; when the walk ends, the list offers to use them.

| Button | What it does |
|---|---|
| Create an NPC with this route | `MP` `open.mp only`: an [open.mp NPC](../multiplayer/open-mp-npcs.md) at the first point that walks the path and back, as fast as he went, with the skin of the walk |
| Create a race with these points | A [race](races.md) with a checkpoint at each turn of the path, in one undo step |

**Notes:** driving, the way of the vehicle is recorded the same way. The path is kept with fewer points: the route of the NPC has a point wherever it turns by more than half a meter, at
most 12 m apart; the race, a checkpoint wherever it turns by more than 3 m, at most 60 m apart.

## Played by the AI

With the [control by AI](ai-control.md) on, you can ask it to test something for you: "see if the gate opens", "can one get up these
stairs?", "drive the race to the end". It starts the test from the place you say, after the editor asks you, and plays it with the
same keys: walks to a place, drives, gets in and out of vehicles, shoots, starts a race or a sequence, changes the weather, the hour,
the skin and the options of the bar. Then it tells what happened, the messages of the screen and the
[problems on the way](#problems-on-the-way).

**Notes:** your keyboard and mouse go on working, and **Exit**, on the bar, ends the test. What is only in a proposal of the AI is not in the test:
accept it first. In a test you started, the AI plays only if you ask it to.
