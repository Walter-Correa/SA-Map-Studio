// SPDX-License-Identifier: MPL-2.0
// Which models of the map are its ground (land, streets, runways, bridges, the bed of the sea), for the tools that take buildings away and leave the
// terrain in its place. What says it is the collision: how much of what faces up is of a surface of the ground (grass, sand, rock, asphalt, pavement).
// A part of the game's ground has no surface of its own there (most streets of Las Venturas, the airports, the car parks): those go by the name of the
// model. And a house that comes with its garden, or a block of buildings with its pavement, is a building.
import { objectCategory } from './categories.js';

const SHARE = 0.3;                                // of what faces up
const LEAST = 60;                                 // m²: a pot with earth or a plant with its bit of grass is not ground
const FLAT = [3.5, 1500];                         // m high, m²: a big sheet lying down is ground whatever its surface is (not the deck of a ship)
const PIECE = 150;                                // m² of its box: smaller than this the name says nothing (a road sign, a barrier)

// The surfaces of the ground, by their numbers in data/surfinfo.dat
const SURFACES = new Uint8Array(256);
for (const [a, b] of [[1, 40], [74, 89], [96, 101], [109, 157], [160, 160], [178, 178]]) SURFACES.fill(1, a, b + 1);

const NAMES = /road|hway|freeway|frway|rnway|runway|spag|junct?_|junct?ion_|land(?!stal|scap)|gro?u?nd(?!w)|gnd(?!w)|(?<!h)edge\d|^cpark0|dmdock|ladocks|mdock1a|chendock|cliff|bridg|brdg|brij|brig|tunnel|tunn\d|rail(tunn|br_|jump|struct)|canal|rive?rsec|beach(\d|_)|(?<!tall)grass(?!house)|rockgp|rockfl|adrocks|sw_rocks1|therocks|p69_rocks|sfshill|alley[12]_|alleyf|plaza_lae|hallsquare|graveyard_|bballcourt|trntrk|^track\d|sea(bed|floor)|storm?d|stdrain|stormful|sbedsfn|hillpalos|quarry_bit|^(n|s|e|w|ne|nw|se|sw|cen)_bit_|flyover|_coast\d|dambit|newcomp\d|bikeschl|skatepark|laejeffers0[345]|cutrdn|grasspatch|vineblock2|silicon09|healthcl69|^airport_0|nwsnpdnw|barrio02|mission_(07|13|17)|northcoast0|sfe_park|geopark|plot1_|glenpark|blockaa_|bball1$|bchcostair/;
// Drawn over the ground with no collision, and what stands on it: the lines of trees, the ropes, the fences and the rails of the roads
const OVER = /tr$|tr_|\dnt$|fnce|rope|bar\d*$|roadsbar|roadbar|roadsidegas|barrier|sig[n_]|carrier_/;
// Buildings with ground of their own around them
const BUILT = /shabbyhouse|bigburb|xrefpartm|des_bighus|woodhaus|burbhaus|vegashsenew|xrexhse|boxwest|vgnhseblk|vgncircus|amunation|churchy|ranchbot|whisky|geyhotbase|des_reslab|cegravebuil|skyscrap|excalibur|airpurt2_|lasairprt(4|cut4)|copshop_|sboxbld|sunset15_|sw_block09|cehillhouse|beersign|circusconstruct|sfe_swank|cuntelungrdj|sw_shopflat|lawborder/;

const SHIP = /ship|deck|cargo/;

const known = new Map();                          // name of the model -> true or false (a few thousand short entries, at most one for each model)
export const forgetGround = () => known.clear();

// Is the model ground? undefined while its collision is being read (col: what world/groundCol.js gives for it)
export function isGroundModel(def, col) {
  const name = String(def?.model || '').toLowerCase();
  if (known.has(name)) return known.get(name);
  if (col === undefined) return undefined;
  const is = !BUILT.test(name) && !OVER.test(name) && objectCategory(def) !== 'Vegetação' && (named(name, col) || onGround(name, col));
  known.set(name, is);
  return is;
}

function named(name, col) {
  if (!NAMES.test(name)) return false;
  const b = col?.bounds;
  return !b || (b[3] - b[0]) * (b[4] - b[1]) >= PIECE;
}

// Does enough of what faces up in the collision have a surface of the ground, or is it a big flat piece?
function onGround(name, col) {
  const v = col?.verts, f = col?.faces, s = col?.surf, z = col?.bounds;
  if (!v || !f || !s) return false;
  let up = 0, ground = 0;
  for (let k = 0; k < s.length; k++) {
    const a = f[k * 3] * 3, b = f[k * 3 + 1] * 3, c = f[k * 3 + 2] * 3;
    const ux = v[b] - v[a], uy = v[b + 1] - v[a + 1], uz = v[b + 2] - v[a + 2], wx = v[c] - v[a], wy = v[c + 1] - v[a + 1], wz = v[c + 2] - v[a + 2];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = Math.abs(ux * wy - uy * wx), len = Math.hypot(nx, ny, nz);
    if (!len || nz / len < 0.5) continue;
    up += nz / 2;
    if (SURFACES[s[k]]) ground += nz / 2;
  }
  return up > LEAST && (ground / up >= SHARE || (up >= FLAT[1] && z[5] - z[2] <= FLAT[0] && !SHIP.test(name)));
}
