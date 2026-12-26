// SPDX-License-Identifier: MPL-2.0
// ===========================================================================
// SA Map Studio - Places and Interiors for teleport
// Destinations organized into 'Locais no mundo' and 'Interiores' with coordinates
// ===========================================================================

// The places of the map. x, y, z: where the camera stands, out of the buildings and above the ground; yaw: the way it looks,
// in radians (0 looks east, a quarter turn north), at the place itself
export const WORLD_PLACES = [
  {
    "name": "Grove Street (Cul-de-Sac)",
    "area": "Los Santos",
    "category": "Los Santos",
    "x": 2470,
    "y": -1700,
    "z": 40,
    "yaw": 0.3
  },
  {
    "name": "Prefeitura / Pershing Square",
    "area": "Los Santos",
    "category": "Los Santos",
    "x": 1480,
    "y": -1665,
    "z": 58,
    "yaw": 4.71
  },
  {
    "name": "Delegacia Central LSPD",
    "area": "Los Santos",
    "category": "Los Santos",
    "x": 1500,
    "y": -1640,
    "z": 40,
    "yaw": 0.9
  },
  {
    "name": "Aeroporto Internacional (LSX)",
    "area": "Los Santos",
    "category": "Los Santos",
    "x": 1640,
    "y": -2350,
    "z": 60,
    "yaw": 0.6
  },
  {
    "name": "Praia de Santa Maria",
    "area": "Los Santos",
    "category": "Los Santos",
    "x": 300,
    "y": -1850,
    "z": 40,
    "yaw": -0.6
  },
  {
    "name": "Píer de Santa Maria (Roda Gigante)",
    "area": "Los Santos",
    "category": "Los Santos",
    "x": 330,
    "y": -2085,
    "z": 35,
    "yaw": 0.76
  },
  {
    "name": "Hospital Geral de Jefferson",
    "area": "Los Santos",
    "category": "Los Santos",
    "x": 2000,
    "y": -1440,
    "z": 40,
    "yaw": 0.3
  },
  {
    "name": "Academia de Ganton",
    "area": "Los Santos",
    "category": "Los Santos",
    "x": 2200,
    "y": -1760,
    "z": 35,
    "yaw": 0.7
  },
  {
    "name": "Estádio de Los Santos (Forum)",
    "area": "Los Santos",
    "category": "Los Santos",
    "x": 2650,
    "y": -1820,
    "z": 70,
    "yaw": 0.4
  },
  {
    "name": "Letreiro de Vinewood",
    "area": "Los Santos",
    "category": "Los Santos",
    "x": 1440,
    "y": -800,
    "z": 100,
    "yaw": 0.8
  },
  {
    "name": "Mansões de Mulholland",
    "area": "Los Santos",
    "category": "Los Santos",
    "x": 1225,
    "y": -745,
    "z": 125,
    "yaw": 5.58
  },
  {
    "name": "Observatório de Verdant Bluffs",
    "area": "Los Santos",
    "category": "Los Santos",
    "x": 1195,
    "y": -2035,
    "z": 80,
    "yaw": 3.14
  },
  {
    "name": "Glen Park",
    "area": "Los Santos",
    "category": "Los Santos",
    "x": 1960,
    "y": -1200,
    "z": 40,
    "yaw": 0.5
  },
  {
    "name": "Torre Maze Bank (Centro)",
    "area": "Los Santos",
    "category": "Los Santos",
    "x": 1440,
    "y": -1420,
    "z": 300,
    "yaw": 0.55
  },
  {
    "name": "Porto de Los Santos (Ocean Docks)",
    "area": "Los Santos",
    "category": "Los Santos",
    "x": 2500,
    "y": -2300,
    "z": 50,
    "yaw": 0.0
  },
  {
    "name": "Farol de Santa Maria Beach",
    "area": "Los Santos",
    "category": "Los Santos",
    "x": 160,
    "y": -2070,
    "z": 35,
    "yaw": 1.62
  },
  {
    "name": "Praia de Verona",
    "area": "Los Santos",
    "category": "Los Santos",
    "x": 930,
    "y": -1740,
    "z": 35,
    "yaw": 0.2
  },
  {
    "name": "Estação de Trem Unity Station",
    "area": "Los Santos",
    "category": "Los Santos",
    "x": 1780,
    "y": -1900,
    "z": 35,
    "yaw": 0.0
  },
  {
    "name": "Garagem de Doherty (CJ)",
    "area": "San Fierro",
    "category": "San Fierro",
    "x": -2080,
    "y": 120,
    "z": 70,
    "yaw": 0.5
  },
  {
    "name": "Aeroporto Easter Bay (SF)",
    "area": "San Fierro",
    "category": "San Fierro",
    "x": -1500,
    "y": -350,
    "z": 70,
    "yaw": 0.6
  },
  {
    "name": "Ponte Gant (Golden Gate)",
    "area": "San Fierro",
    "category": "San Fierro",
    "x": -2700,
    "y": 1400,
    "z": 110,
    "yaw": 1.5
  },
  {
    "name": "Ponte Garver (Vermelha)",
    "area": "San Fierro",
    "category": "San Fierro",
    "x": -1340,
    "y": 860,
    "z": 100,
    "yaw": 1.57
  },
  {
    "name": "Centro Financeiro (Downtown SF)",
    "area": "San Fierro",
    "category": "San Fierro",
    "x": -1900,
    "y": 650,
    "z": 100,
    "yaw": 0.5
  },
  {
    "name": "Bayside Marina & Ponte",
    "area": "San Fierro",
    "category": "San Fierro",
    "x": -2550,
    "y": 2250,
    "z": 40,
    "yaw": 0.6
  },
  {
    "name": "Píer 69 (Frutos do Mar)",
    "area": "San Fierro",
    "category": "San Fierro",
    "x": -1710,
    "y": 1360,
    "z": 30,
    "yaw": 0.0
  },
  {
    "name": "Monte Escondido (Missionary Hill)",
    "area": "San Fierro",
    "category": "San Fierro",
    "x": -2500,
    "y": -650,
    "z": 160,
    "yaw": 0.8
  },
  {
    "name": "Chinatown SF",
    "area": "San Fierro",
    "category": "San Fierro",
    "x": -2180,
    "y": 700,
    "z": 70,
    "yaw": 0.5
  },
  {
    "name": "Base Naval Easter Basin (Porta-aviões)",
    "area": "San Fierro",
    "category": "San Fierro",
    "x": -1380,
    "y": 500,
    "z": 40,
    "yaw": 0.0
  },
  {
    "name": "Clube Pleasure Domes (Jizzy's)",
    "area": "San Fierro",
    "category": "San Fierro",
    "x": -2625,
    "y": 1345,
    "z": 40,
    "yaw": 2.04
  },
  {
    "name": "Autoescola de Carros (Driving School)",
    "area": "San Fierro",
    "category": "San Fierro",
    "x": -2040,
    "y": -90,
    "z": 45,
    "yaw": 0.5
  },
  {
    "name": "Estádio de San Fierro (Corvin)",
    "area": "San Fierro",
    "category": "San Fierro",
    "x": -2180,
    "y": -400,
    "z": 50,
    "yaw": 0.0
  },
  {
    "name": "The Strip (Avenida dos Cassinos)",
    "area": "Las Venturas",
    "category": "Las Venturas",
    "x": 1980,
    "y": 1200,
    "z": 70,
    "yaw": 1.3
  },
  {
    "name": "Aeroporto de Las Venturas",
    "area": "Las Venturas",
    "category": "Las Venturas",
    "x": 1400,
    "y": 1450,
    "z": 70,
    "yaw": 0.8
  },
  {
    "name": "Prefeitura de Las Venturas",
    "area": "Las Venturas",
    "category": "Las Venturas",
    "x": 2350,
    "y": 2300,
    "z": 60,
    "yaw": 0.4
  },
  {
    "name": "Cassino Caligula's Palace",
    "area": "Las Venturas",
    "category": "Las Venturas",
    "x": 2140,
    "y": 1600,
    "z": 50,
    "yaw": 0.4
  },
  {
    "name": "Cassino Four Dragons",
    "area": "Las Venturas",
    "category": "Las Venturas",
    "x": 2095,
    "y": 1050,
    "z": 50,
    "yaw": 3.7
  },
  {
    "name": "The Camel's Toe (Pirâmide e Esfinge)",
    "area": "Las Venturas",
    "category": "Las Venturas",
    "x": 2150,
    "y": 1300,
    "z": 60,
    "yaw": 0.0
  },
  {
    "name": "Navio Pirata (Pirates in Men's Pants)",
    "area": "Las Venturas",
    "category": "Las Venturas",
    "x": 1983,
    "y": 1525,
    "z": 36,
    "yaw": 1.6
  },
  {
    "name": "The Visage (Cachoeiras)",
    "area": "Las Venturas",
    "category": "Las Venturas",
    "x": 2000,
    "y": 1900,
    "z": 60,
    "yaw": 0.0
  },
  {
    "name": "Castelo Come-A-Lot",
    "area": "Las Venturas",
    "category": "Las Venturas",
    "x": 2150,
    "y": 1100,
    "z": 60,
    "yaw": 0.0
  },
  {
    "name": "Estádio de Las Venturas (Blackfield)",
    "area": "Las Venturas",
    "category": "Las Venturas",
    "x": 1100,
    "y": 1400,
    "z": 60,
    "yaw": 1.58
  },
  {
    "name": "Bairro Rockshore West",
    "area": "Las Venturas",
    "category": "Las Venturas",
    "x": 2000,
    "y": 680,
    "z": 40,
    "yaw": 0.0
  },
  {
    "name": "Prédio K.A.C.C. Military Fuels",
    "area": "Las Venturas",
    "category": "Las Venturas",
    "x": 2600,
    "y": 2700,
    "z": 40,
    "yaw": 0.0
  },
  {
    "name": "Old Venturas Strip",
    "area": "Las Venturas",
    "category": "Las Venturas",
    "x": 2350,
    "y": 1990,
    "z": 40,
    "yaw": 1.57
  },
  {
    "name": "Monte Chiliad (Pico Mais Alto)",
    "area": "Interior do estado",
    "category": "Condados e Interior",
    "x": -2380,
    "y": -1700,
    "z": 520,
    "yaw": 0.8
  },
  {
    "name": "Vila de Angel Pine",
    "area": "Interior do estado",
    "category": "Condados e Interior",
    "x": -2200,
    "y": -2450,
    "z": 70,
    "yaw": 0.7
  },
  {
    "name": "Vila de Palomino Creek",
    "area": "Interior do estado",
    "category": "Condados e Interior",
    "x": 2240,
    "y": 0,
    "z": 60,
    "yaw": 0.6
  },
  {
    "name": "Vila de Montgomery",
    "area": "Interior do estado",
    "category": "Condados e Interior",
    "x": 1260,
    "y": 250,
    "z": 55,
    "yaw": 0.6
  },
  {
    "name": "Vila de Dillimore",
    "area": "Interior do estado",
    "category": "Condados e Interior",
    "x": 640,
    "y": -560,
    "z": 50,
    "yaw": 0.6
  },
  {
    "name": "Vila de Blueberry",
    "area": "Interior do estado",
    "category": "Condados e Interior",
    "x": 200,
    "y": -200,
    "z": 50,
    "yaw": 0.0
  },
  {
    "name": "Represa Sherman (Sherman Dam)",
    "area": "Interior do estado",
    "category": "Condados e Interior",
    "x": -800,
    "y": 1950,
    "z": 120,
    "yaw": 0.6
  },
  {
    "name": "Vila de Fort Carson",
    "area": "Interior do estado",
    "category": "Condados e Interior",
    "x": -200,
    "y": 1000,
    "z": 60,
    "yaw": 0.8
  },
  {
    "name": "Área 69 (Base Militar Secreta)",
    "area": "Interior do estado",
    "category": "Condados e Interior",
    "x": 140,
    "y": 1800,
    "z": 70,
    "yaw": 0.6
  },
  {
    "name": "Antena Satélite Gigante (The Big Ear)",
    "area": "Interior do estado",
    "category": "Condados e Interior",
    "x": -350,
    "y": 1550,
    "z": 100,
    "yaw": 0.0
  },
  {
    "name": "Cemitério de Aviões (Verdant Meadows)",
    "area": "Interior do estado",
    "category": "Condados e Interior",
    "x": 400,
    "y": 2450,
    "z": 45,
    "yaw": 0.0
  },
  {
    "name": "Cidade Fantasma (Aldea Malvada)",
    "area": "Interior do estado",
    "category": "Condados e Interior",
    "x": -1270,
    "y": 2490,
    "z": 108,
    "yaw": 2.23
  },
  {
    "name": "Vila de El Quebrados",
    "area": "Interior do estado",
    "category": "Condados e Interior",
    "x": -1480,
    "y": 2600,
    "z": 80,
    "yaw": 0.0
  },
  {
    "name": "Vila de Las Barrancas",
    "area": "Interior do estado",
    "category": "Condados e Interior",
    "x": -750,
    "y": 1150,
    "z": 75,
    "yaw": 0.0
  },
  {
    "name": "Pedreira de Hunter (Hunter Quarry)",
    "area": "Interior do estado",
    "category": "Condados e Interior",
    "x": 600,
    "y": 850,
    "z": 60,
    "yaw": 0.0
  },
  {
    "name": "Fazenda The Farm (Flint County)",
    "area": "Interior do estado",
    "category": "Condados e Interior",
    "x": -80,
    "y": -1180,
    "z": 40,
    "yaw": 0.0
  },
  {
    "name": "Arco do Oeste (West Dyke)",
    "area": "Interior do estado",
    "category": "Condados e Interior",
    "x": -850,
    "y": 2250,
    "z": 130,
    "yaw": 0.95
  },
  {
    "name": "Pico de Tierra Robada",
    "area": "Interior do estado",
    "category": "Condados e Interior",
    "x": -670,
    "y": 2385,
    "z": 185,
    "yaw": 0
  }
];

// The interiors of the game. x, y, z and angle: where the game puts the player coming in (z one metre above the floor, the
// height of SetPlayerPos) and the way he faces, from the game's own enex line inside the interior. exit: the point of that
// same line's marker, the yellow marker that takes the player out (on the floor); the interiors without it keep the point
// where the player appears for their exit. Left out also in the Shamal, where a door of the editor could not use the game's
// marker (behind the seats). In Fanny Batter's the game's marker is behind a door, out of the rooms (the game's own area reaches
// the door), and the counter is right in front of where the player appears: its exit is 1 m to the side of that point, where a
// player coming in through a door of the editor lands clear of the counter.
// The Abandoned AC Tower is the one interior whose two lines are crossed in the game: each one has its marker on one side and
// its point on the other, so its room (interior 10, under the building outside) takes the point of the line of interior 10 and
// the marker of the other line, by its door inside.
// The interiors with no line of the game (the stadiums, Liberty City...) have no angle of the game: theirs faces the longest
// clear way from their point, with floor where a player coming in through a door lands (1.1 m and 2 m ahead)
export const INTERIOR_PLACES = [
  {
    "name": "24/7 (Modelo 1)",
    "area": "Lojas e Mercados 24/7",
    "category": "Lojas e Mercados 24/7",
    "interior": 17,
    "x": -25.8845,
    "y": -185.869,
    "z": 1003.55,
    "angle": 0,
    "exit": [-25.8845, -187.969, 1002.55]
  },
  {
    "name": "24/7 (Modelo 2)",
    "area": "Lojas e Mercados 24/7",
    "category": "Lojas e Mercados 24/7",
    "interior": 10,
    "x": 6.0912,
    "y": -29.2719,
    "z": 1003.55,
    "angle": 0,
    "exit": [6.0912, -31.3719, 1002.55]
  },
  {
    "name": "24/7 (Modelo 3)",
    "area": "Lojas e Mercados 24/7",
    "category": "Lojas e Mercados 24/7",
    "interior": 18,
    "x": -30.9467,
    "y": -89.6096,
    "z": 1003.55,
    "angle": 0,
    "exit": [-30.9467, -91.7096, 1002.55]
  },
  {
    "name": "24/7 (Modelo 4)",
    "area": "Lojas e Mercados 24/7",
    "category": "Lojas e Mercados 24/7",
    "interior": 16,
    "x": -25.1326,
    "y": -139.067,
    "z": 1003.55,
    "angle": 0,
    "exit": [-25.1326, -141.167, 1002.55]
  },
  {
    "name": "24/7 (Modelo 5)",
    "area": "Lojas e Mercados 24/7",
    "category": "Lojas e Mercados 24/7",
    "interior": 4,
    "x": -27.3123,
    "y": -29.2776,
    "z": 1003.55,
    "angle": 0,
    "exit": [-27.3123, -31.3776, 1002.55]
  },
  {
    "name": "24/7 (Modelo 6)",
    "area": "Lojas e Mercados 24/7",
    "category": "Lojas e Mercados 24/7",
    "interior": 6,
    "x": -26.6916,
    "y": -55.7149,
    "z": 1003.55,
    "angle": 0,
    "exit": [-26.6916, -57.8149, 1002.55]
  },
  {
    "name": "Loco Low Co. (Lowriders)",
    "area": "Oficinas e Modding",
    "category": "Oficinas e Modding",
    "interior": 2,
    "x": 616.783,
    "y": -74.815,
    "z": 998.014,
    "angle": 90,
    "exit": [618.283, -74.815, 997.014]
  },
  {
    "name": "Wheel Arch Angels (Street Racers)",
    "area": "Oficinas e Modding",
    "category": "Oficinas e Modding",
    "interior": 3,
    "x": 615.286,
    "y": -124.239,
    "z": 997.995,
    "angle": 90,
    "exit": [617.786, -124.239, 996.995]
  },
  {
    "name": "TransFender (Oficina Geral)",
    "area": "Oficinas e Modding",
    "category": "Oficinas e Modding",
    "interior": 1,
    "x": 617.536,
    "y": -1.99,
    "z": 1000.98,
    "angle": 90,
    "exit": [617.536, -1.99, 999.98]
  },
  {
    "name": "Cassino Four Dragons",
    "area": "Cassinos e Jogos",
    "category": "Cassinos e Jogos",
    "interior": 10,
    "x": 2015.45,
    "y": 1017.09,
    "z": 996.882,
    "angle": 90,
    "exit": [2018.95, 1017.09, 995.882]
  },
  {
    "name": "Cassino Redsands West",
    "area": "Cassinos e Jogos",
    "category": "Cassinos e Jogos",
    "interior": 12,
    "x": 1133.07,
    "y": -9.5731,
    "z": 1000.75,
    "angle": 0,
    "exit": [1133.07, -12.7731, 999.75]
  },
  {
    "name": "Cassino Caligula's Palace",
    "area": "Cassinos e Jogos",
    "category": "Cassinos e Jogos",
    "interior": 1,
    "x": 2233.91,
    "y": 1710.73,
    "z": 1011.18,
    "angle": 180,
    "exit": [2233.91, 1714.73, 1011.38]
  },
  {
    "name": "Caligula's (Telhado)",
    "area": "Cassinos e Jogos",
    "category": "Cassinos e Jogos",
    "interior": 1,
    "x": 2268.74,
    "y": 1647.52,
    "z": 1084.23,
    "angle": 270,
    "exit": [2265.74, 1647.52, 1083.23]
  },
  {
    "name": "Loja Victim",
    "area": "Lojas de Roupas",
    "category": "Lojas de Roupas",
    "interior": 5,
    "x": 226.294,
    "y": -7.4315,
    "z": 1002.26,
    "angle": 90,
    "exit": [227.294, -7.4315, 1001.26]
  },
  {
    "name": "Loja Sub Urban",
    "area": "Lojas de Roupas",
    "category": "Lojas de Roupas",
    "interior": 1,
    "x": 203.778,
    "y": -48.4924,
    "z": 1001.8,
    "angle": 0,
    "exit": [203.778, -49.8924, 1000.8]
  },
  {
    "name": "Loja ZIP",
    "area": "Lojas de Roupas",
    "category": "Lojas de Roupas",
    "interior": 18,
    "x": 161.391,
    "y": -95.2856,
    "z": 1001.81,
    "angle": 0,
    "exit": [161.391, -96.6856, 1000.81]
  },
  {
    "name": "Loja Didier Sachs",
    "area": "Lojas de Roupas",
    "category": "Lojas de Roupas",
    "interior": 14,
    "x": 204.333,
    "y": -166.695,
    "z": 1000.579,
    "angle": 0,
    "exit": [204.333, -168.695, 999.579]
  },
  {
    "name": "Loja Binco",
    "area": "Lojas de Roupas",
    "category": "Lojas de Roupas",
    "interior": 15,
    "x": 207.738,
    "y": -109.02,
    "z": 1005.27,
    "angle": 0,
    "exit": [207.738, -111.42, 1004.27]
  },
  {
    "name": "Loja Pro-Laps",
    "area": "Lojas de Roupas",
    "category": "Lojas de Roupas",
    "interior": 3,
    "x": 207.055,
    "y": -138.805,
    "z": 1003.52,
    "angle": 0,
    "exit": [207.055, -139.805, 1002.52]
  },
  {
    "name": "The Well Stacked Pizza",
    "area": "Restaurantes e Bares",
    "category": "Restaurantes e Bares",
    "interior": 5,
    "x": 372.352,
    "y": -131.651,
    "z": 1001.45,
    "angle": 359.9,
    "exit": [372.352, -133.551, 1000.45]
  },
  {
    "name": "Rusty Brown's Ring Donuts",
    "area": "Restaurantes e Bares",
    "category": "Restaurantes e Bares",
    "interior": 17,
    "x": 377.099,
    "y": -192.44,
    "z": 1000.644,
    "angle": 359.9,
    "exit": [377.099, -193.14, 999.644]
  },
  {
    "name": "Burger Shot",
    "area": "Restaurantes e Bares",
    "category": "Restaurantes e Bares",
    "interior": 10,
    "x": 363.413,
    "y": -74.5787,
    "z": 1001.55,
    "angle": 314.7,
    "exit": [363.113, -74.8787, 1000.55]
  },
  {
    "name": "Cluckin' Bell",
    "area": "Restaurantes e Bares",
    "category": "Restaurantes e Bares",
    "interior": 9,
    "x": 365.673,
    "y": -10.7132,
    "z": 1001.87,
    "angle": 359.9,
    "exit": [365.673, -11.6132, 1000.87]
  },
  {
    "name": "Bar do Al",
    "area": "Restaurantes e Bares",
    "category": "Restaurantes e Bares",
    "interior": 11,
    "x": 501.981,
    "y": -69.1502,
    "z": 998.835,
    "angle": 180,
    "exit": [501.981, -67.7502, 997.835]
  },
  {
    "name": "Lil' Probe Inn (UFO Bar)",
    "area": "Restaurantes e Bares",
    "category": "Restaurantes e Bares",
    "interior": 18,
    "x": -227.028,
    "y": 1401.23,
    "z": 27.7698,
    "angle": 312,
    "exit": [-229.028, 1401.23, 26.7698]
  },
  {
    "name": "Barbearia 1 (Reece's)",
    "area": "Barbearias, Tatuagem e Sex Shop",
    "category": "Barbearias, Tatuagem e Sex Shop",
    "interior": 12,
    "x": 412.022,
    "y": -52.6499,
    "z": 1001.96,
    "angle": 0,
    "exit": [412.022, -54.5499, 1000.96]
  },
  {
    "name": "Barbearia 2",
    "area": "Barbearias, Tatuagem e Sex Shop",
    "category": "Barbearias, Tatuagem e Sex Shop",
    "interior": 2,
    "x": 411.626,
    "y": -21.4333,
    "z": 1001.8,
    "angle": 0,
    "exit": [411.626, -23.3333, 1000.8]
  },
  {
    "name": "Barbearia 3",
    "area": "Barbearias, Tatuagem e Sex Shop",
    "category": "Barbearias, Tatuagem e Sex Shop",
    "interior": 3,
    "x": 418.653,
    "y": -82.6398,
    "z": 1001.96,
    "angle": 0,
    "exit": [418.653, -84.1398, 1000.96]
  },
  {
    "name": "Estúdio de Tatuagem",
    "area": "Barbearias, Tatuagem e Sex Shop",
    "category": "Barbearias, Tatuagem e Sex Shop",
    "interior": 3,
    "x": -204.44,
    "y": -43.6525,
    "z": 1002.3,
    "angle": 0,
    "exit": [-204.44, -44.3525, 1001.3]
  },
  {
    "name": "Sex Shop",
    "area": "Barbearias, Tatuagem e Sex Shop",
    "category": "Barbearias, Tatuagem e Sex Shop",
    "interior": 3,
    "x": -100.326,
    "y": -22.8165,
    "z": 1000.742,
    "angle": 0,
    "exit": [-100.326, -24.9165, 999.742]
  },
  {
    "name": "Casa de Roubo 1",
    "area": "Casas de Roubo / Invasão",
    "category": "Casas de Roubo / Invasão",
    "interior": 3,
    "x": 235.109,
    "y": 1189.77,
    "z": 1080.34,
    "angle": 0,
    "exit": [235.509, 1187.57, 1079.34]
  },
  {
    "name": "Casa de Roubo 2",
    "area": "Casas de Roubo / Invasão",
    "category": "Casas de Roubo / Invasão",
    "interior": 2,
    "x": 225.757,
    "y": 1240.0,
    "z": 1082.15,
    "angle": 90,
    "exit": [226.757, 1240, 1081.15]
  },
  {
    "name": "Casa de Roubo 3",
    "area": "Casas de Roubo / Invasão",
    "category": "Casas de Roubo / Invasão",
    "interior": 1,
    "x": 223.044,
    "y": 1289.26,
    "z": 1082.2,
    "angle": 0,
    "exit": [223.044, 1287.26, 1081.2]
  },
  {
    "name": "Casa de Roubo 4",
    "area": "Casas de Roubo / Invasão",
    "category": "Casas de Roubo / Invasão",
    "interior": 7,
    "x": 225.631,
    "y": 1022.48,
    "z": 1084.07,
    "angle": 0,
    "exit": [225.631, 1021.48, 1083.07]
  },
  {
    "name": "Casa de Roubo 5",
    "area": "Casas de Roubo / Invasão",
    "category": "Casas de Roubo / Invasão",
    "interior": 15,
    "x": 295.139,
    "y": 1474.47,
    "z": 1080.52,
    "angle": 0,
    "exit": [295.139, 1472.47, 1079.52]
  },
  {
    "name": "Casa de Roubo 6",
    "area": "Casas de Roubo / Invasão",
    "category": "Casas de Roubo / Invasão",
    "interior": 2,
    "x": 447.735,
    "y": 1400.44,
    "z": 1084.34,
    "angle": 359,
    "exit": [447.135, 1398.24, 1083.34]
  },
  {
    "name": "Casa de Roubo 7",
    "area": "Casas de Roubo / Invasão",
    "category": "Casas de Roubo / Invasão",
    "interior": 5,
    "x": 227.723,
    "y": 1114.39,
    "z": 1081.19,
    "angle": 270,
    "exit": [226.723, 1114.39, 1080.19]
  },
  {
    "name": "Casa de Roubo 8",
    "area": "Casas de Roubo / Invasão",
    "category": "Casas de Roubo / Invasão",
    "interior": 4,
    "x": 260.984,
    "y": 1286.55,
    "z": 1080.3,
    "angle": 0,
    "exit": [260.984, 1284.55, 1079.3]
  },
  {
    "name": "Casa de Roubo 9",
    "area": "Casas de Roubo / Invasão",
    "category": "Casas de Roubo / Invasão",
    "interior": 10,
    "x": 27.1327,
    "y": 1341.15,
    "z": 1084.45,
    "angle": 317,
    "exit": [24.1327, 1340.15, 1083.45]
  },
  {
    "name": "Casa de Roubo 10",
    "area": "Casas de Roubo / Invasão",
    "category": "Casas de Roubo / Invasão",
    "interior": 4,
    "x": 221.667,
    "y": 1143.39,
    "z": 1082.68,
    "angle": 0,
    "exit": [221.667, 1140.39, 1081.68]
  },
  {
    "name": "Casa de Roubo 11",
    "area": "Casas de Roubo / Invasão",
    "category": "Casas de Roubo / Invasão",
    "interior": 4,
    "x": -262.602,
    "y": 1456.62,
    "z": 1084.45,
    "angle": 90,
    "exit": [-260.602, 1456.62, 1083.45]
  },
  {
    "name": "Casa de Roubo 12",
    "area": "Casas de Roubo / Invasão",
    "category": "Casas de Roubo / Invasão",
    "interior": 5,
    "x": 22.7783,
    "y": 1404.96,
    "z": 1084.45,
    "angle": 0,
    "exit": [22.7783, 1403.46, 1083.45]
  },
  {
    "name": "Casa de Roubo 13",
    "area": "Casas de Roubo / Invasão",
    "category": "Casas de Roubo / Invasão",
    "interior": 5,
    "x": 140.278,
    "y": 1368.98,
    "z": 1083.97,
    "angle": 0,
    "exit": [140.178, 1366.58, 1082.97]
  },
  {
    "name": "Casa de Roubo 14",
    "area": "Casas de Roubo / Invasão",
    "category": "Casas de Roubo / Invasão",
    "interior": 6,
    "x": 234.046,
    "y": 1064.88,
    "z": 1084.31,
    "angle": 0,
    "exit": [234.046, 1063.88, 1083.31]
  },
  {
    "name": "Casa de Roubo 15",
    "area": "Casas de Roubo / Invasão",
    "category": "Casas de Roubo / Invasão",
    "interior": 6,
    "x": -68.2941,
    "y": 1353.47,
    "z": 1080.28,
    "angle": 0,
    "exit": [-68.6941, 1351.97, 1079.28]
  },
  {
    "name": "Casa de Roubo 16",
    "area": "Casas de Roubo / Invasão",
    "category": "Casas de Roubo / Invasão",
    "interior": 15,
    "x": -285.549,
    "y": 1470.98,
    "z": 1084.45,
    "angle": 90,
    "exit": [-283.549, 1470.98, 1083.45]
  },
  {
    "name": "Casa de Roubo 17",
    "area": "Casas de Roubo / Invasão",
    "category": "Casas de Roubo / Invasão",
    "interior": 8,
    "x": -42.582,
    "y": 1408.11,
    "z": 1084.45,
    "angle": 0,
    "exit": [-42.582, 1405.61, 1083.45]
  },
  {
    "name": "Casa de Roubo 18",
    "area": "Casas de Roubo / Invasão",
    "category": "Casas de Roubo / Invasão",
    "interior": 9,
    "x": 83.3451,
    "y": 1324.44,
    "z": 1083.89,
    "angle": 320,
    "exit": [82.9451, 1322.44, 1082.89]
  },
  {
    "name": "Casa de Roubo 19",
    "area": "Casas de Roubo / Invasão",
    "category": "Casas de Roubo / Invasão",
    "interior": 9,
    "x": 260.942,
    "y": 1238.51,
    "z": 1084.26,
    "angle": 358,
    "exit": [260.542, 1237.51, 1083.26]
  },
  {
    "name": "Ammu-Nation com Estande (Grande)",
    "area": "Ammu-Nations",
    "category": "Ammu-Nations",
    "interior": 7,
    "x": 315.821,
    "y": -142.432,
    "z": 999.662,
    "angle": 359.9,
    "exit": [315.821, -143.332, 998.662]
  },
  {
    "name": "Ammu-Nation Pequena",
    "area": "Ammu-Nations",
    "category": "Ammu-Nations",
    "interior": 1,
    "x": 286.149,
    "y": -40.6444,
    "z": 1001.57,
    "angle": 359.9,
    "exit": [286.149, -41.5444, 1000.57]
  },
  {
    "name": "Ammu-Nation Média",
    "area": "Ammu-Nations",
    "category": "Ammu-Nations",
    "interior": 4,
    "x": 285.801,
    "y": -84.5476,
    "z": 1001.54,
    "angle": 359.9,
    "exit": [285.801, -85.4476, 1000.54]
  },
  {
    "name": "Ammu-Nation Urbana",
    "area": "Ammu-Nations",
    "category": "Ammu-Nations",
    "interior": 6,
    "x": 296.92,
    "y": -111.072,
    "z": 1001.57,
    "angle": 359.9,
    "exit": [296.92, -111.972, 1000.57]
  },
  {
    "name": "Ammu-Nation com Estande (Média)",
    "area": "Ammu-Nations",
    "category": "Ammu-Nations",
    "interior": 6,
    "x": 316.525,
    "y": -168.707,
    "z": 999.662,
    "angle": 359.9,
    "exit": [316.525, -169.607, 998.662]
  },
  {
    "name": "Casa dos Johnson (CJ)",
    "area": "Casas e Safehouses",
    "category": "Casas e Safehouses",
    "interior": 3,
    "x": 2496.05,
    "y": -1692.93,
    "z": 1014.75,
    "angle": 180,
    "exit": [2496.05, -1692.73, 1013.75]
  },
  {
    "name": "Trailer em Angel Pine",
    "area": "Casas e Safehouses",
    "category": "Casas e Safehouses",
    "interior": 2,
    "x": 1.1853,
    "y": -3.2387,
    "z": 999.4284,
    "angle": 30.0
  },
  {
    "name": "Torre AC Abandonada (Verdant Meadows)",
    "area": "Casas e Safehouses",
    "category": "Casas e Safehouses",
    "interior": 10,
    "x": 420.485,
    "y": 2535.59,
    "z": 10.0203,
    "angle": 35.0,
    "exit": [422.157, 2536.52, 9.00864]
  },
  {
    "name": "Guarda-roupa do CJ",
    "area": "Casas e Safehouses",
    "category": "Casas e Safehouses",
    "interior": 14,
    "x": 255.137,
    "y": -41.5322,
    "z": 1002.07,
    "angle": 270,
    "exit": [254.137, -41.5322, 1001.07]
  },
  {
    "name": "Safehouse Camel's Toe",
    "area": "Casas e Safehouses",
    "category": "Casas e Safehouses",
    "interior": 1,
    "x": 2216.54,
    "y": -1076.29,
    "z": 1050.52,
    "angle": 90,
    "exit": [2217.54, -1076.29, 1049.52]
  },
  {
    "name": "Safehouse Verdant Bluffs",
    "area": "Casas e Safehouses",
    "category": "Casas e Safehouses",
    "interior": 8,
    "x": 2365.3,
    "y": -1132.92,
    "z": 1050.91,
    "angle": 0,
    "exit": [2365.3, -1134.92, 1049.91]
  },
  {
    "name": "Safehouse Willowfield",
    "area": "Casas e Safehouses",
    "category": "Casas e Safehouses",
    "interior": 11,
    "x": 2282.91,
    "y": -1138.29,
    "z": 1050.91,
    "angle": 0,
    "exit": [2282.91, -1140.29, 1049.91]
  },
  {
    "name": "Safehouse 1",
    "area": "Casas e Safehouses",
    "category": "Casas e Safehouses",
    "interior": 5,
    "x": 2233.8,
    "y": -1113.36,
    "z": 1050.91,
    "angle": 0,
    "exit": [2233.8, -1115.36, 1049.91]
  },
  {
    "name": "Safehouse 3",
    "area": "Casas e Safehouses",
    "category": "Casas e Safehouses",
    "interior": 9,
    "x": 2317.82,
    "y": -1024.75,
    "z": 1050.21,
    "angle": 0,
    "exit": [2317.82, -1026.75, 1049.21]
  },
  {
    "name": "Safehouse 4",
    "area": "Casas e Safehouses",
    "category": "Casas e Safehouses",
    "interior": 10,
    "x": 2261.4,
    "y": -1135.94,
    "z": 1050.64,
    "angle": 270,
    "exit": [2259.4, -1135.94, 1049.64]
  },
  {
    "name": "Safehouse não utilizada",
    "area": "Casas e Safehouses",
    "category": "Casas e Safehouses",
    "interior": 12,
    "x": 2324.42,
    "y": -1147.54,
    "z": 1050.72,
    "angle": 0,
    "exit": [2324.42, -1149.54, 1049.72]
  },
  {
    "name": "Casa da Denise",
    "area": "Casas de Namoradas",
    "category": "Casas de Namoradas",
    "interior": 1,
    "x": 244.412,
    "y": 305.033,
    "z": 999.232,
    "angle": 270,
    "exit": [243.412, 305.033, 998.232]
  },
  {
    "name": "Celeiro da Helena",
    "area": "Casas de Namoradas",
    "category": "Casas de Namoradas",
    "interior": 3,
    "x": 291.283,
    "y": 310.032,
    "z": 999.155,
    "angle": 90,
    "exit": [292.783, 310.032, 998.155]
  },
  {
    "name": "Casa da Barbara",
    "area": "Casas de Namoradas",
    "category": "Casas de Namoradas",
    "interior": 5,
    "x": 322.198,
    "y": 302.498,
    "z": 999.232,
    "angle": 0,
    "exit": [322.198, 301.798, 998.232]
  },
  {
    "name": "Casa da Katie",
    "area": "Casas de Namoradas",
    "category": "Casas de Namoradas",
    "interior": 2,
    "x": 271.885,
    "y": 306.632,
    "z": 999.326,
    "angle": 134,
    "exit": [272.885, 307.932, 998.326]
  },
  {
    "name": "Casa da Michelle",
    "area": "Casas de Namoradas",
    "category": "Casas de Namoradas",
    "interior": 4,
    "x": 302.181,
    "y": 300.723,
    "z": 999.232,
    "angle": 0,
    "exit": [302.181, 300.023, 998.232]
  },
  {
    "name": "Departamento de Planejamento",
    "area": "Governo e Delegacias",
    "category": "Governo e Delegacias",
    "interior": 3,
    "x": 388.872,
    "y": 173.805,
    "z": 1008.39,
    "angle": 90,
    "exit": [390.872, 173.805, 1007.39]
  },
  {
    "name": "Delegacia LSPD (Los Santos)",
    "area": "Governo e Delegacias",
    "category": "Governo e Delegacias",
    "interior": 6,
    "x": 246.784,
    "y": 63.9002,
    "z": 1003.64,
    "angle": 0,
    "exit": [246.784, 62.2002, 1002.64]
  },
  {
    "name": "Delegacia LVPD (Las Venturas)",
    "area": "Governo e Delegacias",
    "category": "Governo e Delegacias",
    "interior": 3,
    "x": 288.746,
    "y": 169.351,
    "z": 1007.18,
    "angle": 0,
    "exit": [288.746, 167.651, 1006.18]
  },
  {
    "name": "Delegacia SFPD (San Fierro)",
    "area": "Governo e Delegacias",
    "category": "Governo e Delegacias",
    "interior": 10,
    "x": 246.376,
    "y": 109.246,
    "z": 1003.28,
    "angle": 0,
    "exit": [246.376, 107.546, 1002.28]
  },
  {
    "name": "Estádio Oval (Dirt Track)",
    "area": "Estádios e Arenas",
    "category": "Estádios e Arenas",
    "interior": 1,
    "x": -1402.6613,
    "y": 106.3897,
    "z": 1032.2734,
    "angle": 45.0
  },
  {
    "name": "Estádio Vice (Corridas)",
    "area": "Estádios e Arenas",
    "category": "Estádios e Arenas",
    "interior": 16,
    "x": -1401.067,
    "y": 1265.3706,
    "z": 1039.8672,
    "angle": 255.0
  },
  {
    "name": "Estádio Blood Bowl (Demolição)",
    "area": "Estádios e Arenas",
    "category": "Estádios e Arenas",
    "interior": 15,
    "x": -1417.8927,
    "y": 932.4482,
    "z": 1041.5313,
    "angle": 305.0
  },
  {
    "name": "Autoescola de Motos (Bike School)",
    "area": "Autoescolas",
    "category": "Autoescolas",
    "interior": 3,
    "x": 1494.43,
    "y": 1305.63,
    "z": 1093.29,
    "angle": 0,
    "exit": [1494.43, 1304.11, 1092.29]
  },
  {
    "name": "Autoescola de Carros (Driving School)",
    "area": "Autoescolas",
    "category": "Autoescolas",
    "interior": 3,
    "x": -2029.72,
    "y": -118.068,
    "z": 1035.17,
    "angle": 0,
    "exit": [-2029.72, -119.548, 1034.17]
  },
  {
    "name": "Academia de Ganton (Los Santos)",
    "area": "Academias",
    "category": "Academias",
    "interior": 5,
    "x": 772.112,
    "y": -3.8986,
    "z": 1000.688,
    "angle": 0,
    "exit": [772.112, -4.9986, 999.688]
  },
  {
    "name": "Academia Cobra Martial Arts (San Fierro)",
    "area": "Academias",
    "category": "Academias",
    "interior": 6,
    "x": 774.214,
    "y": -48.9243,
    "z": 1000.688,
    "angle": 0,
    "exit": [774.214, -50.0243, 999.688]
  },
  {
    "name": "Academia Below The Belt (Las Venturas)",
    "area": "Academias",
    "category": "Academias",
    "interior": 7,
    "x": 773.58,
    "y": -77.0967,
    "z": 1000.688,
    "angle": 0,
    "exit": [773.58, -78.1967, 999.688]
  },
  {
    "name": "Bordel 1",
    "area": "Clubes e Casas Noturnas",
    "category": "Clubes e Casas Noturnas",
    "interior": 3,
    "x": 974.0177,
    "y": -9.5937,
    "z": 1001.1484,
    "angle": 90.0
  },
  {
    "name": "Bordel 2",
    "area": "Clubes e Casas Noturnas",
    "category": "Clubes e Casas Noturnas",
    "interior": 3,
    "x": 964.107,
    "y": -53.2055,
    "z": 1001.18,
    "angle": 90,
    "exit": [967.107, -53.5055, 1000.18]
  },
  {
    "name": "The Big Spread Ranch",
    "area": "Clubes e Casas Noturnas",
    "category": "Clubes e Casas Noturnas",
    "interior": 3,
    "x": 1212.02,
    "y": -28.6631,
    "z": 1001.09,
    "angle": 180,
    "exit": [1212.02, -25.8631, 1000.09]
  },
  {
    "name": "The Pig Pen (Strip Club)",
    "area": "Clubes e Casas Noturnas",
    "category": "Clubes e Casas Noturnas",
    "interior": 2,
    "x": 1204.81,
    "y": -12.5868,
    "z": 1001.09,
    "angle": 0,
    "exit": [1204.81, -12.7868, 1000.09]
  },
  {
    "name": "Clube Alhambra",
    "area": "Clubes e Casas Noturnas",
    "category": "Clubes e Casas Noturnas",
    "interior": 17,
    "x": 493.391,
    "y": -22.7228,
    "z": 1000.687,
    "angle": 0,
    "exit": [493.391, -24.9228, 999.687]
  },
  {
    "name": "Fanny Batter's Whore House",
    "area": "Clubes e Casas Noturnas",
    "category": "Clubes e Casas Noturnas",
    "interior": 6,
    "x": 744.543,
    "y": 1437.67,
    "z": 1102.74,
    "angle": 359.2,
    "exit": [745.543, 1437.67, 1101.72]
  },
  {
    "name": "Galpão Industrial 1",
    "area": "Galpões e Indústrias",
    "category": "Galpões e Indústrias",
    "interior": 18,
    "x": 1302.52,
    "y": -1.7875,
    "z": 1000.932,
    "angle": 148,
    "exit": [1306.71, 2.2127, 999.932]
  },
  {
    "name": "Galpão Industrial 2",
    "area": "Galpões e Indústrias",
    "category": "Galpões e Indústrias",
    "interior": 1,
    "x": 1412.64,
    "y": -1.7875,
    "z": 1000.932,
    "angle": 148,
    "exit": [1416.82, 2.2127, 999.932]
  },
  {
    "name": "Inside Track Betting (Apostas)",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 3,
    "x": 833.819,
    "y": 7.418,
    "z": 1004.18,
    "angle": 90,
    "exit": [834.819, 7.418, 1003.18]
  },
  {
    "name": "Blastin' Fools Records (Estúdio Madd Dogg)",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 3,
    "x": 1038.51,
    "y": -0.6638,
    "z": 1001.09,
    "angle": 0,
    "exit": [1038.51, -3.8638, 1000.09]
  },
  {
    "name": "Apartamento do B Dup",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 3,
    "x": 1527.23,
    "y": -11.5745,
    "z": 1002.27,
    "angle": 0,
    "exit": [1527.23, -14.7745, 1001.27]
  },
  {
    "name": "Crack Palace do B Dup",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 2,
    "x": 1523.51,
    "y": -47.8212,
    "z": 1002.27,
    "angle": 0,
    "exit": [1523.51, -51.0212, 1001.27]
  },
  {
    "name": "Casa do OG Loc",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 3,
    "x": 516.271,
    "y": -16.6119,
    "z": 1001.46,
    "angle": 0,
    "exit": [516.271, -17.7119, 1000.46]
  },
  {
    "name": "Casa do Ryder",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 2,
    "x": 2464.11,
    "y": -1698.66,
    "z": 1013.51,
    "angle": 91.9,
    "exit": [2468.29, -1698.1, 1012.51]
  },
  {
    "name": "Casa do Sweet",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 1,
    "x": 2526.46,
    "y": -1679.09,
    "z": 1015.5,
    "angle": 271.7,
    "exit": [2524.01, -1679.53, 1014.5]
  },
  {
    "name": "Escritório do Woozie",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 1,
    "x": -2158.72,
    "y": 641.288,
    "z": 1052.37,
    "angle": 179.8,
    "exit": [-2158.72, 643.288, 1051.37]
  },
  {
    "name": "Aeroporto de Los Santos (Terminal)",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 14,
    "x": -1861.68,
    "y": 60.8643,
    "z": 1055.2,
    "angle": 0,
    "exit": [-1861.68, 58.8643, 1054.2]
  },
  {
    "name": "Escritório do Zelador (4 Dragons)",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 10,
    "x": 1893.0731,
    "y": 1017.8958,
    "z": 31.8828,
    "angle": 90.0
  },
  {
    "name": "Jefferson Motel",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 15,
    "x": 2216.34,
    "y": -1150.51,
    "z": 1025.8,
    "angle": 270,
    "exit": [2214.34, -1150.51, 1024.8]
  },
  {
    "name": "Estádio Kickstart",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 14,
    "x": -1420.4277,
    "y": 1616.9221,
    "z": 1052.5313,
    "angle": 230.0
  },
  {
    "name": "Liberty City (Saint Mark's Bistro)",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 1,
    "x": -741.8495,
    "y": 493.0036,
    "z": 1371.9766,
    "angle": 305.0
  },
  {
    "name": "Aeroporto Francis International",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 14,
    "x": -1863.15,
    "y": -19.6598,
    "z": 1061.15,
    "angle": 0,
    "exit": [-1863.15, -21.6598, 1060.15]
  },
  {
    "name": "The Pleasure Domes (Jizzy's)",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 3,
    "x": -2637.45,
    "y": 1404.63,
    "z": 906.458,
    "angle": 0,
    "exit": [-2637.45, 1402.24, 905.458]
  },
  {
    "name": "Campo de Batalha RC (Zero)",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 10,
    "x": -1129.8909,
    "y": 1057.5424,
    "z": 1346.4141,
    "angle": 265.0
  },
  {
    "name": "Garagem de San Fierro (Doherty)",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 1,
    "x": -2041.2334,
    "y": 178.3969,
    "z": 28.8465,
    "angle": 75.0
  },
  {
    "name": "Restaurante The Welcome Pump",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 1,
    "x": 681.475,
    "y": -451.151,
    "z": -25.6168,
    "angle": 180,
    "exit": [681.475, -449.151, -26.6168]
  },
  {
    "name": "Estádio 8-Track",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 7,
    "x": -1403.0116,
    "y": -250.4526,
    "z": 1043.5341,
    "angle": 0.0
  },
  {
    "name": "Estádio Dirtbike",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 4,
    "x": -1421.5618,
    "y": -663.8262,
    "z": 1059.5569,
    "angle": 270.0
  },
  {
    "name": "Crack Den",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 5,
    "x": 318.565,
    "y": 1118.21,
    "z": 1083.98,
    "angle": 0,
    "exit": [318.565, 1115.21, 1082.98]
  },
  {
    "name": "Fortaleza do Crack (Big Smoke)",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 2,
    "x": 2543.66,
    "y": -1303.63,
    "z": 1025.07,
    "angle": 270,
    "exit": [2541.7, -1304.01, 1024.07]
  },
  {
    "name": "Loja de RC do Zero",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 6,
    "x": -2239.57,
    "y": 130.021,
    "z": 1035.42,
    "angle": 325,
    "exit": [-2241.07, 128.521, 1034.42]
  },
  {
    "name": "Sala de Geradores da Represa Sherman",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 17,
    "x": -944.2402,
    "y": 1886.1536,
    "z": 5.0051,
    "angle": 185.0
  },
  {
    "name": "Escritório do Ken Rosenberg",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 2,
    "x": 2182.2017,
    "y": 1628.5848,
    "z": 1043.8723,
    "angle": 185.0
  },
  {
    "name": "Secret Valley Diner",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 6,
    "x": 441.982,
    "y": -52.2199,
    "z": 999.689,
    "angle": 180,
    "exit": [441.982, -49.9199, 998.689]
  },
  {
    "name": "Restaurante World of Coq",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 1,
    "x": 452.49,
    "y": -18.1797,
    "z": 1001.18,
    "angle": 90,
    "exit": [452.89, -18.1797, 1000.18]
  },
  {
    "name": "Jays Diner",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 5,
    "x": 459.351,
    "y": -110.105,
    "z": 999.718,
    "angle": 0,
    "exit": [459.351, -111.005, 998.718]
  },
  {
    "name": "Mansão do Madd Dogg",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 5,
    "x": 1263.08,
    "y": -785.309,
    "z": 1091.96,
    "angle": 275,
    "exit": [1260.58, -785.309, 1090.96]
  },
  {
    "name": "Mansão do Coronel Furhberger",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 8,
    "x": 2807.62,
    "y": -1171.9,
    "z": 1025.58,
    "angle": 0,
    "exit": [2807.62, -1174.1, 1024.58]
  },
  {
    "name": "Prédio Burning Desire",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 5,
    "x": 2350.34,
    "y": -1181.65,
    "z": 1028.0,
    "angle": 90,
    "exit": [2352.34, -1181.25, 1027]
  },
  {
    "name": "Atrium de Los Santos",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 18,
    "x": 1726.18,
    "y": -1641.01,
    "z": 20.2676,
    "angle": 180,
    "exit": [1726.19, -1638.01, 19.2679]
  },
  {
    "name": "Abatedouro Sindacco",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 1,
    "x": 964.377,
    "y": 2157.33,
    "z": 1011.02,
    "angle": 180,
    "exit": [965.377, 2159.33, 1010.02]
  },
  {
    "name": "Interior do Jato Shamal",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 1,
    "x": 2.3848,
    "y": 33.1034,
    "z": 1199.85,
    "angle": 90
  },
  {
    "name": "Compartimento de Carga do Andromada",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 9,
    "x": 315.4544,
    "y": 976.5972,
    "z": 1960.8511,
    "angle": 265.0
  },
  {
    "name": "Banco de Palomino Creek",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 0,
    "x": 2306.3826,
    "y": -15.2365,
    "z": 26.7496,
    "angle": 110.0
  },
  {
    "name": "Posto de Combustível de Dillimore",
    "area": "Missões e Especiais",
    "category": "Missões e Especiais",
    "interior": 0,
    "x": 663.0588,
    "y": -573.6274,
    "z": 16.3359,
    "angle": 330.0
  },
  {
    "name": "Casa Residencial",
    "area": "Outros",
    "category": "Outros",
    "interior": 2,
    "x": 2237.59,
    "y": -1078.87,
    "z": 1049.07,
    "angle": 0,
    "exit": [2237.59, -1080.87, 1048.07]
  },
  {
    "name": "Quarto de Motel Budget Inn",
    "area": "Outros",
    "category": "Outros",
    "interior": 12,
    "x": 446.623,
    "y": 509.319,
    "z": 1001.42,
    "angle": 270,
    "exit": [443.4, 509.274, 1000.42]
  }
];

// Backward compatibility with earlier code
export const PLACES = WORLD_PLACES;

// Where the inside side of an entrance goes in an interior of the game: on the game's own exit marker (p.exit, on the floor) or, in an interior without it, the
// point where the game puts the player coming in (its z is the height of SetPlayerPos, one metre above the feet); the player comes in facing the way the game
// makes him face
export function interiorSide(p) {
  const [x, y, z] = Array.isArray(p.exit) ? p.exit : [p.x, p.y, p.z - 1], r = (v) => Math.round(v * 100) / 100;
  return { x: r(x), y: r(y), z: r(z), rot: r(+p.angle || 0) };
}

// Approximate region for the camera sign
export function regionOf(x, y, z) {
  if (z > 900 || z < -80) return 'Interior';
  if (x > 44 && y < -768 && x < 3000) return 'Los Santos';
  if (x < -1000 && y > -1000 && y < 1650 && x > -3000) return 'San Fierro';
  if (x > 869 && y > 596) return 'Las Venturas';
  if (Math.abs(x) > 3000 || Math.abs(y) > 3000) return 'Mar aberto';
  if (x < -1000 && y > 1650) return 'Tierra Robada';
  if (x < -600 && y < -1000) return 'Whetstone';
  if (x < 869 && y > 596) return 'Bone County';
  if (y < -768) return 'Flint County';
  return 'Red County';
}
