// SPDX-License-Identifier: MPL-2.0
// The way the front of a model looks at rz 0, for what has a front: a bench, a door, a counter, a machine. The size of a model does not tell it (the two long
// sides of a bench are the same), so each one was seen from its four sides. In degrees of its own space: 0 is +x (east), 90 +y (north), 180 -x (west), -90 -y (south).
const FRONTS = {
  '-90': [1364, 1368, 1684, 3626, 11292, 3415, 8168, 3860, 3861, 3862, 3863, 3039, 1570, 1571, 2064, 1209, 1302, 1216, 1346, 2942, 19526, 1233, 1229, 3262, 1676, 1481, 19831, 1645, 1646, 2229, 2232, 19608, 14820, 1344, 1345, 1415, 1637, 1461, 1425],
  0: [1340, 1341, 1342, 2985, 967, 1244, 1686, 3465, 1255, 1638],
  90: [3243, 3267, 3884, 946, 3496],
  180: [1280, 1256, 3881, 3268, 1257, 1840, 1841],
};
const of = new Map(Object.entries(FRONTS).flatMap(([deg, ids]) => ids.map(id => [id, +deg])));
export const lookOf = (id) => of.get(id) ?? null;
export const lookText = (id) => (of.has(id) ? `, at rz 0 its front looks ${{ '-90': 'south', 0: 'east', 90: 'north', 180: 'west' }[of.get(id)]}` : '');
