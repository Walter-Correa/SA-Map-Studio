# Export models

[← Documentation Hub](../README.md)

Saves a model of the game, or several items as one scene, to open in Blender or other programs.

**Path:** Select items > Right panel > Export the model\
**Path:** Select buildings of the map > Right panel > Export the model\
**Path:** Point at an item of the catalog > Export the model\
**Modes:** `MP` `SP`\
**Since:** 4.6.0

It works with objects, vehicles, actors, pickups, buildings of the map, models of the catalog and custom models. The choices are
remembered. With several items selected, the button of the right panel is **Export the N models**.

| Option | What it does | Default |
|---|---|---|
| Original files (.dff, .txd and .col) | The `.dff`, the `.txd` and the `.col` as they are in the game. The collision of a vehicle is inside its `.dff` | On |
| Model for Blender (.glb) | The model with its textures, its transparency, the right axis up and the size in meters. Several items make one scene, each one in its place | On |
| Textures as .png | Only the textures the model uses | On |
| Take the light painted on the model to the .glb | The shadows and the light the game keeps in the colors of the vertices go into the `.glb` | Off |
| Keep the coordinates of the map in the .glb | Only with several items: the scene stays at its place on the map. Off, it is centered at the origin, which is easier to find and more precise | Off |

The files go to `exported\extracted\<name>`, and the folder opens at the end.

**Notes:**

- The `.glb` can be imported back in the [Custom models window](custom-models.md#custom-models-window).
- People go in their resting pose, without animations. CJ has no model of his own (the game puts him together from his
  clothes), so he cannot be exported.
- The models and the textures of the game belong to Rockstar Games: use them to study and in your mods, without selling or
  distributing the originals.
