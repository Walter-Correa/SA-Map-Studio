// SPDX-License-Identifier: MPL-2.0
// What the collisions of the game are made of. Each face, box and sphere has the number of a surface (0 to 178, in the order of
// data/surfinfo.dat): it decides the sound of the steps and of the shots, the grip of the tires, the dust and the plants of the ground.
// The numbers are gathered here in a few groups with a plain name and a color.

// The names are keys of the translations
export const SURFACE_GROUPS = [
  { id: 'road', name: 'Asfalto', color: 0x3d5a9e, ids: '1-3' },
  { id: 'paved', name: 'Calçada e concreto', color: 0xd0a98c, ids: '4 5 7 8 34 69 89 94 95 103-108 127 134-138 144 161 165' },
  { id: 'grass', name: 'Grama e plantas', color: 0x4fb947, ids: '9-17 19 20 22 23 40 41 80-84 87 110-122 125 128-130 132 133 143 145-153 160 176' },
  { id: 'dirt', name: 'Terra, lama e cascalho', color: 0xa5692f, ids: '6 21 24-27 85 86 88 101 123 124 126 139-142' },
  { id: 'sand', name: 'Areia', color: 0xf2d16b, ids: '28-33 74-79' },
  { id: 'rock', name: 'Pedra', color: 0x8d6f8f, ids: '18 35-37 109 131' },
  { id: 'water', name: 'Fundo da água', color: 0x2f7fe0, ids: '38 39 96-100 154-157' },
  { id: 'wood', name: 'Madeira', color: 0xd9822b, ids: '42-44 70 72 73 90-93 158 172-174' },
  { id: 'glass', name: 'Vidro', color: 0x6fe3f2, ids: '45-47 175' },
  { id: 'metal', name: 'Metal', color: 0x7fa6c9, ids: '50-60 63-65 162 164 167 168 171 178' },
  { id: 'soft', name: 'Tecido, borracha e plástico', color: 0xe36bb0, ids: '61 62 66-68 71 102 159 163 166 169 170 177' },
  { id: 'plain', name: 'Sem tipo definido', color: 0xe8e8e8, ids: '0' },
];
const groupAt = new Uint8Array(256).fill(SURFACE_GROUPS.length - 1);
SURFACE_GROUPS.forEach((g, i) => { for (const r of g.ids.split(' ')) { const [a, b = a] = r.split('-').map(Number); groupAt.fill(i, a, b + 1); } });
export const surfaceGroup = (id) => SURFACE_GROUPS[groupAt[id & 255]];

// What a collision made by the editor can be made of: one surface of each kind, none of the ones that grow plants or take part in another rule of the game
export const COLLISION_SURFACES = [
  [0, 'Padrão'], [1, 'Asfalto'], [4, 'Calçada e concreto'], [9, 'Grama'], [26, 'Terra'], [6, 'Cascalho'], [33, 'Areia'], [35, 'Pedra'],
  [43, 'Madeira'], [51, 'Metal'], [55, 'Grade de metal'], [175, 'Vidro'], [71, 'Carpete'], [67, 'Borracha'], [68, 'Plástico'],
];

// The name of each surface and what it does, from data/surfinfo.dat of the game: [{ name, shootThrough, steep, breaks }]; [] when the file cannot be read
let read = null;
export function readSurfaces(gd) {
  return read ||= gd.fs.tryText('data/surfinfo.dat').then((text) => String(text || '').split(/\r?\n/).filter(l => /^\w/.test(l)).map(l => l.trim().split(/\s+/)).filter(c => c.length > 20)
    .map(c => ({ name: c[0], shootThrough: c[8] === '1', steep: c[13] === '1', breaks: c[14] === '1' }))).catch(() => []);
}
