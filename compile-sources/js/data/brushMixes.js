// SPDX-License-Identifier: MPL-2.0
// The mixes ready to use of the object brush (ui/brush.js), which an AI takes by their id too (ai/commands.js: scatter). The names are keys of the translations.
// mix: [model, how often it comes]; spacing: meters between two objects
export const BRUSH_MIXES = [
  { id: 'pines', name: 'Pinheiros', spacing: 7, mix: [[654, 2], [655, 2], [656, 2], [657, 3], [658, 2], [659, 2], [660, 3], [661, 2]] },
  { id: 'woods', name: 'Bosque', spacing: 8, mix: [[669, 3], [671, 2], [672, 3], [700, 2], [703, 1], [759, 3]] },
  { id: 'palms', name: 'Palmeiras', spacing: 9, mix: [[620, 2], [621, 3], [622, 2], [710, 1], [711, 1], [718, 2]] },
  { id: 'bushes', name: 'Arbustos e flores', spacing: 2.5, mix: [[800, 2], [801, 1], [802, 2], [804, 1], [809, 2], [812, 1], [870, 3], [877, 2]] },
  { id: 'tall_grass', name: 'Mato alto', spacing: 2, mix: [[818, 3], [819, 3], [820, 2], [821, 2], [822, 2], [855, 3], [856, 2]] },
  { id: 'desert', name: 'Deserto', spacing: 6, mix: [[650, 2], [651, 2], [653, 1], [679, 3], [692, 3], [753, 1], [754, 1], [864, 3]] },
  { id: 'rocks', name: 'Pedras', spacing: 6, mix: [[744, 1], [745, 1], [746, 2], [747, 2], [758, 1], [1303, 3], [1304, 2], [1305, 3]] },
  { id: 'dry_wood', name: 'Troncos e galhos secos', spacing: 4, mix: [[832, 1], [836, 2], [837, 2], [838, 2], [840, 2], [841, 2], [842, 1], [847, 1]] },
];
