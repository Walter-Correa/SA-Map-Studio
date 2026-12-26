// SPDX-License-Identifier: MPL-2.0
// The lists of what the AI can do. They are in a file that needs no other one: the files of this folder use each other, and each puts its own in the lists as it
// loads, whatever the order the browser loads them in. What an entry is: commands.js (COMMANDS) and actions.js (ACTIONS).
export const COMMANDS = {};
export const ACTIONS = {};

// What the argument shade of the commands that make models takes
export const SHADE_ABOUT = 'true, false or { "strength": 0-100, "sun": true, "az": 0-359 (0 north), "el": 5-90 }';
