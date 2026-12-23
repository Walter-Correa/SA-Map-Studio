// SPDX-License-Identifier: MPL-2.0
// The population of each navigation zone at the start of a new game with the original main.scm of San Andreas (its size and CRC-32 below):
// [kind of population, strength of the drug dealers, strength of each gang (Ballas, Grove, Vagos, Rifa, Da Nang, Mafia, Triads, Aztecas)].
// Read from the memory of the game (CTheZones::ZoneInfoArray) a few seconds after a new game started, on 17/12/2026: the main script sets and
// sets again these values in many places, and only running it says which ones the game starts with. A zone that is not here has the
// default of the game (residential average, no gangs, no dealers). Another main.scm (of a mod) is read by formats/gameZones.js scanMainScript.
export const START_SCRIPT = { size: 3079599, crc: 0x5A7880D4 };
export const START_POP = {
  SUNMA: [4, 0], BATTP: [2, 0, 0, 0, 0, 25], PARA: [4, 0], CITYS: [0, 0], OCEAF1: [8, 0], OCEAF3: [8, 0], SILLY3: [0, 0], SILLY4: [0, 0], HASH: [6, 0],
  ESPN1: [9, 0, 0, 0, 0, 0, 10], ESPN2: [9, 0, 0, 0, 0, 0, 10], ESPN3: [9, 0, 0, 0, 0, 0, 10], FINA: [0, 0], CALT: [5, 0, 0, 0, 0, 0, 0, 0, 10],
  SFDWT1: [0, 0], SFDWT2: [0, 0], SFDWT3: [0, 0], SFDWT4: [9, 0], CHINA: [9, 0, 0, 0, 0, 0, 0, 0, 40], SFDWT5: [9, 0],
  THEA1: [2, 0, 0, 0, 0, 0, 0, 0, 10], THEA2: [2, 0], THEA3: [2, 0, 0, 0, 0, 10], GARC: [7, 0, 0, 0, 0, 40], DOH2: [5, 0, 0, 0, 0, 10], SFDWT6: [9, 0],
  SFAIR3: [16, 0], EASB1: [11, 0, 0, 0, 0, 0, 10], EASB2: [11, 0, 0, 0, 0, 0, 10], ESPE1: [9, 0], ESPE2: [9, 0], ESPE3: [9, 0], ANGPI: [3, 0],
  SHACA: [3, 0], BACKO: [3, 0], LEAFY: [3, 0], FLINTR: [1, 0], HAUL: [18, 0], FARM: [3, 0], ELQUE: [1, 0], ALDEA: [1, 0], DAM: [18, 0], BARRA: [1, 0],
  CARSO: [1, 0], QUARY: [18, 0], OCTAN: [18, 0], PALMS: [18, 0], TOM: [1, 0], BRUJA: [1, 0], PAYAS: [1, 0], ARCO: [1, 0], SFAIR1: [16, 0],
  HANKY: [3, 0], PALO: [3, 0], NROCK: [3, 0], MONT: [3, 0], MONT1: [3, 0], HBARNS: [3, 0], FERN: [3, 0], DILLI: [3, 0], TOPFA: [3, 0], BLUEB1: [3, 0],
  BLUEB: [3, 0], PANOP: [3, 0], MAKO: [3, 0], BLUAC: [3, 0], CREEK: [3, 0], CREEK1: [3, 0], WESTP1: [4, 0], WESTP2: [4, 0], WESTP3: [4, 0],
  BONE: [1, 0], ROBAD: [1, 0], RED: [3, 0], FLINTC: [3, 0], EBAY: [18, 0], EBAY2: [18, 0], SFAIR4: [16, 0], SILLY1: [0, 0], SILLY2: [0, 0],
  SFAIR2: [16, 0], SFAIR5: [16, 0], WHET: [3, 0], LAIR1: [16, 0], LAIR2A: [16, 0], BLUF1A: [10, 0], ELCO2: [7, 0, 0, 0, 0, 0, 0, 0, 0, 40],
  LIND1A: [7, 0, 20], LIND1B: [11, 0, 20], LIND2A: [11, 0, 20], LIND2B: [11, 0, 20], LDOC4: [11, 0], LDOC1B: [11, 0], VERO4A: [8, 2, 10],
  VERO4B: [8, 2, 10], BLUF2: [10, 0], ELCO1: [6, 0, 0, 0, 0, 0, 0, 0, 0, 40], VERO1: [5, 2, 10], MAR1: [4, 0], VERO3: [9, 2, 10], VERO2: [9, 2, 10],
  CONF1B: [0, 0], CONF1A: [0, 0], THALL1: [0, 0], COM1A: [9, 0], COM1B: [9, 0], COM2: [9, 0], PER1: [9, 0], COM4: [9, 0],
  LMEX1A: [5, 0, 0, 0, 0, 0, 0, 0, 0, 30], LMEX1B: [5, 0, 0, 0, 0, 0, 0, 0, 0, 30], COM3: [9, 0], IWD3A: [7, 2, 20], IWD3B: [7, 2, 20],
  IWD4: [7, 2, 10], IWD1: [7, 2, 20], IWD2: [7, 2, 20], GLN2A: [7, 2, 40], JEF3C: [5, 6, 40], JEF2: [5, 6, 40], JEF1B: [5, 6, 40], JEF1A: [5, 6, 40],
  CHC1A: [6, 4, 0, 0, 40], CHC1B: [6, 4, 0, 0, 40], CHC2B: [6, 4, 0, 0, 40], CHC2A: [6, 4, 0, 0, 40], IWD5: [7, 2, 20], GAN2: [7, 0, 0, 10],
  GAN1: [7, 0, 0, 10], EBE3C: [8, 2, 0, 0, 30], EBE2A: [5, 2, 0, 0, 30], EBE2B: [5, 2, 0, 0, 30], ELS4: [7, 2, 30], ELS3A: [7, 2, 30],
  JEF3B: [5, 6, 40], ELS3B: [7, 2, 30], ELS1A: [7, 2, 30], ELS1B: [7, 2, 30], ELS2: [7, 2, 30], LFL1A: [7, 4, 0, 0, 40], LFL1B: [7, 4, 0, 0, 40],
  EBE1: [5, 2, 0, 0, 30], CHC4A: [7, 4, 0, 0, 40], CHC4B: [7, 4, 0, 0, 40], CHC3: [7, 4, 0, 0, 40], LDT5: [0, 0], LDT3: [0, 0], LDT6: [0, 0],
  MUL3: [10, 0], MUL2A: [10, 0], MUL2B: [10, 0], MKT3: [14, 0], VIN3: [2, 0], MKT4: [14, 0], LDT1A: [0, 0], LDT1B: [0, 0], LDT1C: [0, 0],
  SUN3A: [2, 0, 0, 30], SUN3B: [2, 0, 0, 30], SUN3C: [2, 0, 0, 30], MUL7A: [15, 0], MUL7B: [15, 0], MUL6: [15, 0], VIN2: [2, 0, 0, 10],
  SUN1: [2, 0, 0, 30], SUN4: [2, 0, 0, 30], MUL4: [15, 0], MUL1A: [15, 0], MUL1B: [15, 0], MUL5A: [15, 0], MUL5B: [15, 0], MUL5C: [15, 0],
  MUL1C: [15, 0], SMB1: [8, 0, 0, 10], SMB2: [8, 0, 0, 10], ROD5B: [4, 0], ROD5A: [4, 0], ROD1A: [14, 0], ROD1B: [14, 0], ROD1C: [14, 0],
  ROD3A: [14, 0], ROD3B: [14, 0], ROD4A: [14, 0], ROD4B: [14, 0], ROD4C: [14, 0], VIN1B: [2, 0], RIH5A: [4, 0], ROD2B: [14, 0], ROD2A: [14, 0],
  RIH6B: [4, 0], RIH3A: [15, 0], RIH3B: [15, 0], RIH4: [4, 0], RIH2: [15, 0], RIH1A: [15, 0], RIH1B: [15, 0], STRIP1: [12, 0], STRIP2: [12, 0],
  DRAG: [12, 0], PINK: [12, 0], HIGH: [12, 0], PIRA: [12, 0], VISA1: [12, 0], VISA2: [12, 0], RSE: [6, 0], LOT: [12, 0], CAM: [12, 0], ROY: [12, 0],
  CALI1: [12, 0], CALI2: [12, 0], PILL1: [9, 0], STAR2: [12, 0], STRIP3: [12, 0], STRIP4: [12, 0], ISLE: [12, 0], OVS: [12, 0], CREE: [9, 0],
  LDS: [11, 0], HGP: [4, 0], REDE1: [0, 0], REDE2: [0, 0], REDE3: [2, 0], REDW3: [11, 0], VAIR1: [16, 0], VAIR2: [16, 0], VAIR3: [16, 0],
  LVA1: [11, 0], LVA2: [18, 0], LVA3: [11, 0], LVA4: [11, 0], GGC1: [10, 0], GGC2: [2, 0], BFLD1: [10, 0], BFLD2: [2, 0], ROCE1: [0, 0], ROCE2: [0, 0],
  LDM: [6, 0], RSW1: [6, 0], RSW2: [6, 0], RIE: [0, 0], PRP1: [4, 0], PRP2: [4, 0], PRP3: [4, 0], SPIN: [11, 0], PRP4: [4, 0], PILL2: [9, 0],
  BIGE: [1, 0], PROBE: [1, 0], VALLE: [1, 0], GLN1: [7, 6, 40], LDOC3A: [11, 0], VIN1A: [2, 0], MARKST: [14, 0], YELLOW: [4, 0], ELCA: [1, 0],
  MONINT: [1, 0], MONINT: [1, 0], ROBINT: [1, 0], FLINTI: [1, 0], SFBAG2: [19, 0], SFBAG3: [19, 0], SFBAG1: [19, 0], MKT1: [14, 0], MKT2: [14, 0],
  SFGLF4: [17, 0], CUNTC2: [4, 0], HILLP: [10, 0], MTCHI2: [3, 0], MTCHI3: [3, 0], MTCHI1: [3, 0], MTCHI4: [3, 0], YBELL1: [17, 0], YBELL2: [4, 0],
  LVBAG: [19, 0], LDOC1A: [11, 0], LAIR2B: [16, 0], LDOC3B: [11, 0], LBAG1: [19, 0], LBAG2: [19, 0], LBAG3: [19, 0], CONST1: [18, 0], BEACO: [3, 0],
  SFGLF1: [17, 0], SFGLF2: [17, 0], SFGLF3: [17, 0], CUNTC1: [4, 0], CUNTC3: [4, 0], PLS: [8, 0, 0, 10], LDOC3C: [11, 0], STAR1: [12, 0],
  RING: [12, 0], LDOC2: [11, 0], LIND3: [11, 0, 20],
};
