# Colors

[← Documentation Hub](../README.md)

## Color picker and converter

Choose a color, type or paste a code and copy it in the formats SA-MP and open.mp use. Only codes to copy: nothing is
saved, exported or imported.

**Path:** Top menu > Colors\
**Modes:** `MP`\
**Since:** 3.24.0

| Option | What it does | Default |
|---|---|---|
| Choose the color | Color picker | `#FF1C1C` |
| Color code | Type or paste a code: `0xRRGGBBAA` (read as RGBA, the SA-MP standard), `0xRRGGBB`, `#RRGGBB`, `#RGB`, `{RRGGBB}`, a decimal number or `R, G, B[, A]` / `rgba(...)` | |
| R / G / B / A | The channels, 0 to 255 (A is the transparency) | 255, 28, 28, 255 |
| Quick colors | 16 colors to pick with a click | |

| Format | Example of use |
|---|---|
| **Formats to copy** | |
| RGBA (`0xRRGGBBAA`) | `SetPlayerColor`, `SendClientMessage`, `TextDrawColor` |
| ARGB (`0xAARRGGBB`) | `SetObjectMaterial`, `SetObjectMaterialText` |
| `{RRGGBB}` | `SendClientMessage`, `ShowPlayerDialog`, `Create3DTextLabel` (color codes inside texts) |
| Decimal (int) | The RGBA color as a number |
| HTML / CSS | `#RRGGBB` (with the alpha when it is not 255) |
| R, G, B, A | 0 - 255 |
| HSL | Other programs |
| **Ready-made code** | `SetPlayerColor`, `SendClientMessage` and `SetObjectMaterial` lines |
| **Closest in the game** | Text code (TextDraw), the closest `~r~`-like code, and Vehicle color ID, the closest vehicle color |

Each row has a **Copy** button.

**Notes:** with the **Categories** design of the top bar, the tool is in the **Resources** menu, beside Sounds.
