// SPDX-License-Identifier: MPL-2.0
// What things are called, for the search of models of the AI: the files of the game name a street lamp "lamppost1" and a watchtower "a51_spottower", and many
// things have a name that tells nothing. Each line: the words (in English and Portuguese, one of them is enough), then the models, the best first.
// (all of them were looked at in the editor, one by one; a model that this game does not have is only not found)
const WORDS = [
  ['fountain|water fountain|fonte|chafariz', 3515, 9833, 6965, 7330],
  ['bench|park bench|garden bench|banco|banco de praca', 1280, 1256, 1368, 1364],
  ['picnic table|garden table|outdoor table|outside table|mesa de praca|mesa de jardim|mesa de piquenique', 1281, 1432, 1433, 1594, 1679, 1825],
  ['lounger|sunbed|deck chair|beach chair|espreguicadeira|cadeira de praia', 1255, 1646, 1645],
  ['street lamp|street light|lamp post|lamppost|streetlight|poste|poste de luz', 1297, 1226, 1232, 1231, 1223, 1294, 1290, 3460, 3853, 1568],
  ['bollard|post for cars|frade|balizador', 1214, 1215, 19122, 19123],
  ['floodlight|spotlight|stadium light|holofote|refletor', 3864, 1278],
  ['trash|bin|trash can|trash bin|garbage|garbage can|rubbish bin|litter bin|lixeira|lata de lixo', 1300, 1359, 1235, 1347, 1337, 1371, 1328],
  ['dumpster|skip|trash container|cacamba|cacamba de lixo', 1344, 1345, 1415],
  ['planter|plant pot|potted plant|flower pot|flower bed|flower box|vaso|vaso de planta|floreira|canteiro', 638, 640, 637, 948, 949, 950, 2001, 2010, 2011, 1361, 1360, 1364, 741, 742],
  ['street tree|small tree|city tree|arvore|arvore pequena|arvore de rua', 792, 738, 737, 736, 615, 713],
  ['palm|palm tree|palmeira|coqueiro', 712, 3505, 3507, 3509, 3511],
  ['tent|teepee|tepee|barraca|barraca de acampamento|tenda', 3243, 3040],
  ['cabin|barracks|site office|portable cabin|portakabin|alojamento|quartel|cabana', 1684, 3626, 11292, 3415],
  ['sandbag|sand bag|saco de areia|trincheira', 2060],
  ['watchtower|watch tower|guard tower|lookout tower|torre de vigia|torre de vigilancia|guarita alta', 3279, 16327],
  ['guard hut|guard house|guardhouse|guard booth|guard box|sentry box|security booth|gatehouse|checkpoint booth|toll booth|guarita|cabine|cabine de seguranca|portaria', 3881, 8168, 967, 16093, 16095],
  ['boom barrier|barrier arm|barrier gate|parking barrier|cancela', 968],
  ['hangar', 3268],
  ['wire fence|chain fence|chain link fence|chainlink|mesh fence|security fence|barbed wire|cerca|cerca de arame|alambrado|arame farpado', 987, 19313, 1411, 1412, 1413, 8674, 985, 986],
  ['concrete wall|stone wall|compound wall|perimeter wall|security wall|outer wall|high wall|muro|muro de concreto|muro alto|muralha', 18766, 974, 19449, 19454, 990],
  ['wooden fence|wood fence|picket fence|garden fence|cerca de madeira', 1408, 1418, 1407, 1446, 1456, 1460],
  ['gate|big gate|metal gate|iron gate|military gate|entrance gate|sliding gate|portao|portao de ferro', 980, 971, 969, 988, 989, 975, 976, 19912, 19870, 2933, 3036],
  ['ammo box|ammo crate|weapon crate|military crate|gun crate|caixa de municao|caixa de armas|caixa militar', 964, 2358, 2359, 3014, 3015, 3016, 2040, 2041, 2977, 3066],
  ['crate|wooden crate|wooden box|wood box|cargo box|caixa|caixote|caixa de madeira', 1271, 3798, 1431, 2912, 2973, 2991, 3577, 3576, 3796],
  ['cargo container|shipping container|freight container|container', 2932, 2934, 2935, 3043, 3565, 3570, 3571],
  ['concrete barrier|jersey barrier|concrete block|barreira de concreto', 1422, 1434, 3578],
  ['cone|traffic cone|road cone|cone de transito', 1238, 1237],
  ['road barrier|road block|roadblock|construction barrier|police barrier|barricade|barreira|cavalete|barreira policial', 1423, 1424, 1459, 1228, 1282, 1427, 1422, 1434, 1425, 981],
  ['ramp|jump ramp|stunt ramp|bike ramp|skate ramp|rampa', 1655, 1632, 1634, 1633, 1660, 1245, 1503, 13593, 13641],
  ['market stall|market stand|fruit stand|vendor stall|food stand|barraca de feira|banca de feira', 3861, 3862, 3863, 3860, 3039, 3040, 1570],
  ['food cart|hot dog stand|hotdog stand|hot dog cart|ice cream cart|carrinho de cachorro quente|carrinho de comida', 1340, 1341, 1342, 1571, 1570],
  ['newsstand|news stand|newspaper box|banca de jornal', 1285, 1286],
  ['gas pump|fuel pump|petrol pump|bomba de gasolina|bomba de combustivel', 1244, 1676, 1686, 3465],
  ['vending machine|soda machine|maquina de refrigerante|maquina de bebida', 1209, 1302],
  ['phone booth|payphone|telephone booth|orelhao|cabine telefonica', 1216, 1346],
  ['cash machine|caixa eletronico', 2942, 19526],
  ['fire hydrant|hydrant|hidrante', 1211],
  ['parking meter|parquimetro', 1269],
  ['helipad|helicopter pad|landing pad|heliponto|heliporto', 3934, 3928, 18850],
  ['barrel|oil drum|oil barrel|drum|barril|tambor', 1217, 1218, 1225, 2062],
  ['campfire|bonfire|fire pit|fogueira', 841, 842, 19632, 18688, 18691],
  ['hay|hay bale|haystack|feno|fardo de feno', 1453, 1454, 3374, 17059, 12918],
  ['barbecue|bbq|grill|churrasqueira', 1481, 19831],
  ['firewood|log pile|wood pile|woodpile|lenha|pilha de lenha', 1463, 1462],
  ['basketball hoop|basketball net|cesta de basquete|tabela de basquete', 946, 3496],
  ['speaker|loudspeaker|sound system|caixa de som|alto falante', 1841, 1840, 2229, 2232],
  ['stage|concert stage|palco', 19608],
  ['dj booth|dj table|turntable|mesa de dj', 14820],
  ['neon|neon light|neon tube|luz neon', 18647, 18648, 18649, 18650, 18651, 18652],
  ['dance floor|pista de danca', 19129],
  ['tyre|tire|old tire|pneu', 1327, 1025],
  ['statue|monument|sculpture|estatua|monumento', 2745, 3935, 3471, 14467],
  ['lifeguard hut|lifeguard tower|posto de salva vidas', 1637],
  ['beach hut|quiosque|quiosque de praia', 1637, 1638],
  ['no parking sign|private sign|placa de proibido estacionar', 1233, 3262],
  ['bus stop|bus shelter|ponto de onibus|parada de onibus', 1257, 1229],
  ['flag|usa flag|bandeira', 11245, 7090, 2614, 2047, 7092],
  ['satellite dish|antena parabolica|parabolica', 1595, 1596, 3031],
  ['radar|radar antenna|antena de radar', 1682],
  ['missile launcher|anti aircraft|sam site|lancador de misseis', 3267, 3884],
  ['cannon|artillery|field gun|canhao|artilharia', 2064],
  ['scaffold|scaffolding|andaime', 1426, 1436, 1464, 3867],
  ['windmill|wind turbine|moinho|cata vento', 3425],
  ['jetty|pier|pier de madeira', 3406],
  ['life ring|lifebuoy|life buoy|boia salva vidas', 1461],
  ['beach ball|bola de praia', 1598],
  ['buoy|boia', 1243],
  ['trailer|caravan|mobile home|airstream', 3174, 3175, 3170, 3171, 3172, 3173],
  ['traffic light|traffic lights|semaforo|sinal de transito', 1315, 1350, 1352],
  ['boulder|big rock|large rock|rocha|pedra grande|pedregulho', 897, 898, 899, 1303, 1304, 905, 3929],
  ['beer bottle|bottle|garrafa', 1543, 1486, 1484, 1664],
];
// The same thing said in another way: no accents, one and not many
const plain = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[-_]/g, ' ').split(/\s+/).filter(Boolean).map(w => w.replace(/oes$/, 'ao').replace(/(ch|sh|x|ss)es$/, '$1').replace(/([^s])s$/, '$1')).join(' ');
let known = null;
// The models meant by any of these phrases, as Map { model: place in the list }. "wooden bench" is a bench too, after what has these words in its name
export function meantBy(phrases) {
  known ||= WORDS.map(([say, ...ids]) => [say.split('|').map(plain), ids]);
  const out = new Map(), put = (ids, from) => ids.forEach((id, i) => { if (!(out.get(id) <= from + i)) out.set(id, from + i); });
  for (const phrase of phrases) {
    const p = plain(phrase);
    if (!p) continue;
    const same = known.filter(([say]) => say.includes(p));
    for (const [, ids] of same.length ? same : known.filter(([say]) => say.some(w => p.endsWith(' ' + w) || p.startsWith(w + ' ')))) put(ids, same.length ? 0 : 230);
  }
  return out;
}
