# Collision view

[← Documentation Hub](../README.md)

Shows over the models what the player, the vehicles and the shots really hit, with a color for each kind of surface.

**Path:** Top menu > View > Show the collision\
**Modes:** `MP` `SP`\
**Since:** 4.6.0

- [What is shown](#what-is-shown)
- [Kinds of surface](#kinds-of-surface)
- [Models without collision](#models-without-collision)

---

## What is shown

The collision of the models near the camera and of the selected items: triangles, boxes and spheres. It comes from the
files of the game, from `SAMPCOL.img` (the SA-MP objects), from inside the files of the vehicles and from the `.col` of
the [custom models](custom-models.md).

| Action | What it does |
|---|---|
| Click on the map | The bar tells the model and the surface of the point: its kind, the name the game gives it, and whether shots go through it, it breaks or the player slides on it |
| Hide the collision | Turns the view off (the same as in the View menu) |

The bar over the map is also the legend of the colors.

## Kinds of surface

The surface decides the sound of the steps and of the shots, the marks, the dust and the grip of the tires. The 179
surfaces of the game are gathered in these kinds: Asphalt, Sidewalk and concrete, Grass and plants, Dirt, mud and gravel,
Sand, Rock, Bottom of the water, Wood, Glass, Metal, Cloth, rubber and plastic, and No defined kind.

The surface of a collision made by the editor can be chosen: see
[Options of a custom model](custom-models.md#options-of-a-custom-model).

## Models without collision

Stripes mark the models that have no collision: players and vehicles go through them. Flat paintings on the ground are
not marked. The [Map diagnosis](map-diagnosis.md) gives a hint with the objects of the project in this case.
