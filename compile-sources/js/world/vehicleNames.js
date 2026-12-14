// SPDX-License-Identifier: MPL-2.0
// The vehicles of the game (400 to 611): their names (the game data has only short keys, as INFERNU) and what moves them (land, air
// or water), for the lists that offer a vehicle by kind (the vehicle of a race, ui/raceDialog.js).
export const VEHICLE_NAMES = ('Landstalker|Bravura|Buffalo|Linerunner|Perennial|Sentinel|Dumper|Firetruck|Trashmaster|Stretch|Manana|Infernus|Voodoo|'
  + 'Pony|Mule|Cheetah|Ambulance|Leviathan|Moonbeam|Esperanto|Taxi|Washington|Bobcat|Mr_Whoopee|BF_Injection|Hunter|Premier|Enforcer|'
  + 'Securicar|Banshee|Predator|Bus|Rhino|Barracks|Hotknife|Article_Trailer|Previon|Coach|Cabbie|Stallion|Rumpo|RC_Bandit|Romero|Packer|'
  + 'Monster|Admiral|Squalo|Seasparrow|Pizzaboy|Tram|Article_Trailer_2|Turismo|Speeder|Reefer|Tropic|Flatbed|Yankee|Caddy|Solair|'
  + 'Berkley\'s_RC_Van|Skimmer|PCJ-600|Faggio|Freeway|RC_Baron|RC_Raider|Glendale|Oceanic|Sanchez|Sparrow|Patriot|Quad|Coastguard|Dinghy|'
  + 'Hermes|Sabre|Rustler|ZR-350|Walton|Regina|Comet|BMX|Burrito|Camper|Marquis|Baggage|Dozer|Maverick|News_Chopper|Rancher|FBI_Rancher|'
  + 'Virgo|Greenwood|Jetmax|Hotring|Sandking|Blista_Compact|Police_Maverick|Boxville|Benson|Mesa|RC_Goblin|Hotring_Racer_A|'
  + 'Hotring_Racer_B|Bloodring_Banger|Rancher|Super_GT|Elegant|Journey|Bike|Mountain_Bike|Beagle|Cropdust|Stuntplane|Tanker|Roadtrain|'
  + 'Nebula|Majestic|Buccaneer|Shamal|Hydra|FCR-900|NRG-500|HPV1000|Cement_Truck|Tow_Truck|Fortune|Cadrona|FBI_Truck|Willard|Forklift|'
  + 'Tractor|Combine|Feltzer|Remington|Slamvan|Blade|Freight|Streak|Vortex|Vincent|Bullet|Clover|Sadler|Firetruck_LA|Hustler|Intruder|'
  + 'Primo|Cargobob|Tampa|Sunrise|Merit|Utility|Nevada|Yosemite|Windsor|Monster_A|Monster_B|Uranus|Jester|Sultan|Stratum|Elegy|'
  + 'Raindance|RC_Tiger|Flash|Tahoma|Savanna|Bandito|Freight_Flat|Streak_Carriage|Kart|Mower|Duneride|Sweeper|Broadway|Tornado|AT-400|'
  + 'DFT-30|Huntley|Stafford|BF-400|Newsvan|Tug|Article_Trailer_3|Emperor|Wayfarer|Euros|Hotdog|Club|Freight_Carriage|Article_Trailer_3|'
  + 'Andromada|Dodo|RC_Cam|Launch|Police_Car_(LSPD)|Police_Car_(SFPD)|Police_Car_(LVPD)|Police_Ranger|Picador|S.W.A.T._Van|Alpha|Phoenix|'
  + 'Glendale|Sadler|Luggage_Trailer_A|Luggage_Trailer_B|Stair_Trailer|Boxville|Farm_Plow|Utility_Trailer').split('|').map(n => n.replace(/_/g, ' '));

export const vehicleName = (id) => VEHICLE_NAMES[id - 400] || String(id);

const PLANES = [460, 476, 511, 512, 513, 519, 520, 553, 577, 592, 593];
const HELIS = [417, 425, 447, 469, 487, 488, 497, 548, 563];
const BOATS = [430, 446, 452, 453, 454, 472, 473, 484, 493, 595];
const HOVER = 539; // the Vortex goes on land and on water
export const isBoat = (id) => BOATS.includes(+id);
// How high over the water the middle of a boat is: part of its hull (from minZ, the bottom of its model) is in the water
export const boatFloat = (minZ) => -minZ * 0.55;
// No race gives these: the remote-controlled ones (nobody gets in), the trailers and the trains (with their carriages)
const NEVER = new Set([441, 464, 465, 501, 564, 594, 435, 450, 584, 591, 606, 607, 608, 610, 611, 449, 537, 538, 569, 570, 590]);

// The vehicles for a race of that category ('land': cars and bikes; 'air': planes and helicopters; 'sea': boats), by name
export function raceVehicles(category) {
  const air = new Set([...PLANES, ...HELIS]), sea = new Set(BOATS);
  const out = [];
  for (let id = 400; id <= 611; id++) {
    if (NEVER.has(id)) continue;
    const ok = category === 'air' ? air.has(id)
      : category === 'sea' ? sea.has(id) || id === HOVER
      : !air.has(id) && !sea.has(id);
    if (ok) out.push({ id, name: vehicleName(id) });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
}

// The vehicle a race gives in the air or on the water when it gives none (Stuntplane, Squalo)
export const RACE_DEFAULT_VEHICLE = { air: 513, sea: 446 };

// Width and length (m) of the vehicles a race can give, from the box of their models in the game (id - 400: width,length), so the
// slots of a starting grid do not overlap the wings and the rotors
const SIZES = '0:2.4,4.7 1:2.7,5.4 2:2.5,5.6 3:3.2,8.7 4:2.1,5.2 5:2.3,5.5 6:5.2,11.2 7:3,8.3 8:2.9,9.3 9:2.4,7.9 10:2.2,4.8 11:2.5,5.5 '
  + '12:2.4,6.4 13:2.5,5.5 14:2.7,6.4 15:2.2,5.1 16:3,7 17:19.2,22.9 18:2.6,5.4 19:2.5,5.9 20:2.6,5.5 21:2.3,5.9 22:2.3,5 23:2.6,4.7 '
  + '24:2.2,3.8 25:19.9,19.8 26:2.6,5.5 27:2.7,7.4 28:2.9,5.9 29:2.2,5.1 30:3.9,13 31:3.2,11.9 32:4.2,11 33:3.6,9 34:2.3,4.2 36:2.3,5.1 '
  + '37:3.3,11.2 38:2.4,5.7 39:2.5,5.3 40:2.4,5.5 42:2.6,6.3 43:3.2,15.9 44:3.5,6.2 45:2.6,5.5 46:3.9,13.8 47:10.4,12.6 48:0.9,2.1 '
  + '51:2.5,5.4 52:3.1,11.9 53:4.6,13 54:6.1,15.9 55:3.6,9 56:3,8.3 57:1.4,2.7 58:2.4,5.7 59:2.5,5.5 60:10.8,10.7 61:0.8,2.3 62:0.9,1.9 '
  + '63:0.8,2.6 66:2.5,5.8 67:2.3,6 68:0.8,2.2 69:10.4,13.3 70:2.9,5 71:1.1,1.8 72:2.5,9.2 73:2.5,4.8 74:2.4,5.7 75:2.4,5.4 76:11.3,9.6 '
  + '77:2.6,5.8 78:2.3,5.1 79:2.5,5.7 80:2.3,5.1 81:0.7,1.7 82:2.5,5.3 83:2.3,5.9 84:4.9,20.3 85:1.7,3.6 86:3.9,7 87:11.4,14.1 '
  + '88:11.4,12.6 89:2.9,5.7 90:2.9,6.7 91:2.3,5.8 92:2.4,5.7 93:3.9,13.1 94:2.1,5.9 95:3,5 96:2.5,4.6 97:11.4,14.1 98:3,6.4 99:2.6,6.2 '
  + '100:2.3,4.6 102:2.2,5.8 103:2.2,5.8 104:2.5,5.9 105:2.9,5.7 106:2.1,5 107:2.8,6.1 108:3.1,7.2 109:0.6,1.8 110:0.6,1.9 111:20.9,15.8 '
  + '112:10.9,5.9 113:8.5,7.3 114:3.2,9.5 115:3.7,10 116:2.3,6.1 117:2.5,6.1 118:2.4,5.9 119:20,18.3 120:9.6,13.4 121:0.8,2.3 122:0.8,2.3 '
  + '123:0.8,2.4 124:3.1,8.3 125:2.9,7 126:2.3,5.2 127:2.5,5.3 128:2.8,5.5 129:2.7,5.6 130:1.2,3.1 131:1.9,4.2 132:8.3,8.7 133:2.3,5.2 '
  + '134:2.4,6.3 135:2.4,5.3 136:2.2,5.7 139:2.3,3.8 140:2.7,5.7 141:2.3,4.7 142:2.4,5.8 143:2.6,5.1 144:2.8,11.6 145:2,4.5 146:2.6,5.8 '
  + '147:2.4,5.7 148:25.7,25.7 149:2.4,5.3 150:2.6,5.8 151:2.3,6.2 152:2.9,6.6 153:28.7,22.1 154:2.7,5.8 155:2,5.1 156:3.5,5.8 '
  + '157:3.5,5.7 158:2.4,5.1 159:2.5,5.3 160:2.5,5.2 161:2.3,5.7 162:2.2,5 163:19,19.2 165:2.3,4.4 166:2.6,6.1 167:2.6,6 168:2,3.9 '
  + '171:1.3,1.8 172:1.4,2 173:2.8,6.6 174:1.8,3.2 175:2.3,5.5 176:2.4,5.8 177:61.2,58.2 178:3.5,10.1 179:2.5,5.4 180:2.6,5.9 181:0.8,2.3 '
  + '182:2.7,6.2 183:1.6,3.5 185:2.6,6.1 186:1.1,2.6 187:2.5,5.2 188:3.5,7.9 189:2.3,4.9 192:44.3,46.2 193:12.4,10.2 195:2.5,13.4 '
  + '196:2.6,5.5 197:2.6,5.5 198:2.6,5.4 199:2.9,5.6 200:2.4,5.8 201:2.6,6.6 202:2.5,5.3 203:2.6,5.8 204:2.5,5.8 205:2.6,5.3 209:3,6.4';
let sizeMap = null;
// [width, length] of a vehicle, or null (not one a race gives)
export function vehicleSize(id) {
  if (!sizeMap) {
    sizeMap = new Map();
    for (const e of SIZES.split(' ')) { const [k, v] = e.split(':'); sizeMap.set(400 + +k, v.split(',').map(Number)); }
  }
  return sizeMap.get(+id) || null;
}
