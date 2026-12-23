// SPDX-License-Identifier: MPL-2.0
// The keys held in "Test in editor" (ui/walkTest.js), as the scripts of the project read them. Multiplayer: the sum of the keys of SA-MP
// (editor/gates.js GATE_MP_KEYS, the default keys of the PC, with one column on foot and one in a vehicle), so a key of a script that is a sum of
// keys works with all of them held. Singleplayer: the Windows codes the scripts of CLEO read (0AB0), held at that moment. The buttons of the mouse count.
import { GATE_MP_KEYS } from '../editor/gates.js';

const NAME = {
  Tab: 'Tab', KeyC: 'C', ControlLeft: 'LCtrl', Space: 'Space', Enter: 'Enter', KeyF: 'F', ShiftLeft: 'LShift', AltLeft: 'LAlt', AltRight: 'AltGr', CapsLock: 'CapsLock',
  Numpad0: 'Num0', Numpad1: 'Num1', Numpad2: 'Num2', Numpad4: 'Num4', Numpad6: 'Num6', Numpad8: 'Num8', NumpadAdd: 'Num+', Digit2: '2',
  KeyY: 'Y', KeyN: 'N', KeyH: 'H', KeyW: 'W', KeyS: 'S', KeyE: 'E', KeyQ: 'Q', Mouse0: 'LMB', Mouse1: 'MMB', Mouse2: 'RMB',
};
// The value of each key of the PC, on foot (column 2) and in a vehicle (column 3)
const valuesOf = (col) => new Map(Object.entries(NAME).map(([code, name]) => [code, GATE_MP_KEYS.reduce((sum, k) => (k[col].split(' / ').includes(name) ? sum | k[1] : sum), 0)]));
const FOOT = valuesOf(2), CAR = valuesOf(3);

// The Windows codes a key answers to: its own one and, for Shift, Ctrl and Alt, the ones of its side
const SIDES = { ShiftLeft: [16, 160], ShiftRight: [16, 161], ControlLeft: [17, 162], ControlRight: [17, 163], AltLeft: [18, 164], AltRight: [18, 165] };
const MOUSE = { Mouse0: 1, Mouse1: 4, Mouse2: 2 };
const codeOf = (code) => MOUSE[code] || (/^Key[A-Z]$/.test(code) ? code.charCodeAt(3) : /^Digit\d$/.test(code) ? code.charCodeAt(5) : { Space: 32, Enter: 13, Tab: 9, Backspace: 8 }[code] || 0);

export class WalkKeys {
  constructor() { this.down = new Map(); this.taps = new Set(); }        // code of the key -> its Windows codes; the codes pressed since the last frame
  has(code) { return this.down.has(code); }
  add(code, vk = 0) { const list = SIDES[code] || [vk || codeOf(code)]; this.down.set(code, list); list.forEach(v => this.taps.add(v)); }
  delete(code) { this.down.delete(code); }
  clear() { this.down.clear(); this.taps.clear(); }
  endFrame() { this.taps.clear(); }                                      // (a key pressed and let go between two frames counts in the next one)
  // The buttons of the mouse held now (the `buttons` of the event: 1 left, 2 right, 4 middle)
  mouse(buttons) { [['Mouse0', 1], ['Mouse2', 2], ['Mouse1', 4]].forEach(([code, bit]) => { if (buttons & bit) { if (!this.has(code)) this.add(code); } else this.delete(code); }); }

  // Multiplayer: the sum of the keys held (newkeys of OnPlayerKeyStateChange)
  mask(inCar) { const of = inCar ? CAR : FOOT; let sum = 0; for (const code of this.down.keys()) sum |= of.get(code) || 0; return sum; }
  // Singleplayer: whether a Windows code is held
  held(vk) { if (this.taps.has(vk)) return true; for (const list of this.down.values()) if (list.includes(vk)) return true; return false; }
}
// Whether a key of a script (or a sum of them) was pressed now: all of it held, and it was not before
export const pressedNow = (need, now, before) => need > 0 && (now & need) === need && (before & need) !== need;
export const mpKeyValue = (name) => GATE_MP_KEYS.find(k => k[0] === name)?.[1] || +name || 0;
