# Game data

[← Documentation Hub](../README.md)

Only what is changed here goes into the mod; the rest stays as in the game. The **Game data** window has four parts.

**Path:** Top menu > Data\
**Modes:** `SP`\
**Since:** 4.0.0

- [Vehicle handling](#vehicle-handling)
- [Weapons](#weapons)
- [View distance of a model](#view-distance-of-a-model)
- [Textures replaced in the whole map](#textures-replaced-in-the-whole-map)

---

## Vehicle handling

The handling of a vehicle, as the game reads it from `handling.cfg`. The fields show the values of the game until they are
changed; a value set back to the game's one takes the vehicle out of the mod.

**Path:** Top menu > Data > Vehicle handling\
**Modes:** `SP`\
**Since:** 4.0.0

| Option | What it does | Default |
|---|---|---|
| Vehicle (name in handling.cfg) | The vehicle whose handling is changed: the name of its line in `handling.cfg` (the list suggests them), such as `INFERNUS` | Empty |
| The 35 fields of the line | Mass (kg), Turn mass, Drag, Center of mass X / Y / Z, Submerged (%), Traction, Traction loss, Traction bias, Gears, Top speed, Engine acceleration, Engine inertia, Drive (F, R or 4), Fuel (P, D or E), Brakes, Brake bias, ABS (0 or 1), Steering lock, Suspension: force, Suspension: damping, Suspension: high-speed damping, Suspension: upper limit, Suspension: lower limit, Suspension: front/rear bias, Suspension: anti-dive, Seat distance, Collision damage, Value (US$), Model flags (hex), Handling flags (hex), Front light, Rear light, Animation group | The game's values |
| Back to the game's values | Undoes the changes of that vehicle | |
| The list under the button | The vehicles already changed: a click opens one | |

**Export:** the mod gets a copy of the game's `handling.cfg` with the changed lines in it, in its `vehicles` folder. The file
of the mod takes the place of the game's one, so a lone line would leave the other vehicles without handling.

**Notes:**
- Each field only takes what the game can read: whole numbers in Submerged (%), Gears, ABS (0 or 1), Value (US$) and
  Animation group, `F`, `R` or `4` in Drive, `P`, `D` or `E` in Fuel, up to 8 hexadecimal digits in the two flags and a
  number in the others. Anything else shows *Invalid value for this field* and the field goes back to its value, because
  a wrong value would shift the line and crash the game.
- When the editor cannot read the `handling.cfg` of the game, it warns and the fields stay empty.

## Weapons

The values of the weapons, as the game reads them from `weapon.dat`, at each skill level.

**Path:** Top menu > Data > Weapons (weapon.dat)\
**Modes:** `SP`\
**Since:** 4.0.0

| Option | What it does | Default |
|---|---|---|
| Weapon | The weapon, by its name in `weapon.dat` | The first one of the file |
| Skill level | Beginner, Standard, Professional or Police for a firearm; Single for a weapon without levels | |
| Apply to every skill level of this weapon | A changed value goes to every level of the weapon, and Back to the game's values covers every level too | On |
| Target range, Weapon range | The two ranges of every weapon | The game's values |
| Bullets per clip, Damage, Required stat level, Accuracy, Movement speed | Only for firearms. Bullets per clip, Damage and Required stat level are whole numbers | The game's values |
| Back to the game's values | Undoes the changes of the weapon (at the chosen level, or at every level) | |
| The list under the button | The weapons already changed, with their level: a click opens one | |

**Export:** the mod gets a copy of the game's `weapon.dat` with the changed lines in it, in its `weapons` folder (it takes
the place of the game's one).

**Notes:** the skill of the player changes during the game, and an NPC has a level of its own, so **Apply to every skill
level of this weapon** comes on.

## View distance of a model

How far a model of the game is seen.

**Path:** Top menu > Data > View distance of a model\
**Modes:** `SP`\
**Since:** 4.0.0

| Option | What it does | Default |
|---|---|---|
| Distance (m) | The view distance, from 20 to 3000 m | 500 |
| Use on the selected object's model | Gives the distance to the model of the selected object | |
| The list under the button | Each model with its distance, and Remove to take it back to the game's distance | No distance changed. |

**Export:** the model is defined again in the IDE file of the mod (in its `objects` folder) with the new distance; the
last definition of a model is the one the game uses.

**Notes:** only an ordinary object model can have its distance changed (not a vehicle, a character or a weapon). Without a
selected object, or with a distance under 20 m, the editor warns and nothing changes.

## Textures replaced in the whole map

The list of the textures replaced in the whole map, each one as `file/texture → file/texture` with Remove to undo it. They
are replaced in the Textures tab: tick "Replace in the whole map", select an object and the index, and click the new
texture (see [Textures and materials](../both-modes/textures-and-materials.md#replacing-a-texture-in-more-objects)).

**Path:** Top menu > Data > Textures replaced in the whole map\
**Modes:** `SP`\
**Since:** 4.0.0

**Export:** the texture file (`.txd`) of the game that holds each one is rebuilt with the new texture in its place, in the
`textures` folder of the mod, so every object that uses it changes.

**Notes:** a replacement whose texture cannot be found in the game files is left out, and the Mod for the Modloader
window says how many.
