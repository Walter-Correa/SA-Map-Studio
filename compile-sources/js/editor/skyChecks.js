// SPDX-License-Identifier: MPL-2.0
// Map diagnosis: the sky and weather of the project (Singleplayer, editor/sky.js, the Sky and weather tab of the World window)
import { t } from '../ui/i18n.js';
import { registerCheck } from './diagnosis.js';
import { HOURS } from '../formats/timecyc.js';
import { skyCount, setField, diffsOf } from './sky.js';
import { skyBaseNow, projectTable, has24hFile } from '../ui/skyState.js';
import { weatherParts } from '../ui/weather.js';

const two = (n) => String(n).padStart(2, '0');
const cellName = ([w, h]) => `${weatherParts(w).filter(Boolean).join(' · ')} ${two(HOURS[h])}:00`;
const some = (cells) => cells.slice(0, 4).map(cellName).join(', ') + (cells.length > 4 ? ' ' + t('e mais {0}', cells.length - 4) : '');

registerCheck('sky', 'sp', ({ project }) => {
  const d = project.timecyc || {};
  if (!skyCount(d)) return [];
  const out = [], base = skyBaseNow()?.file?.table, table = projectTable();
  if (base && table) {
    // the fog begins where the view ends, or after: the map ends in a sharp cut (only where the project made it so)
    const fog = [];
    for (const w of Object.keys(d)) for (const hour of Object.keys(d[w])) {
      const h = HOURS.indexOf(+hour), c = table[+w]?.[h], o = base[+w]?.[h];
      if (c && o && c.fogStart >= c.farClip && o.fogStart < o.farClip) fog.push([+w, h]);
    }
    if (fog.length) {
      out.push({ level: 'warn', kind: 'fog', uids: [],
        text: t('Neblina começando no fim da visão, ou depois dele, no céu do projeto ({0}): sem neblina, o mapa termina num corte seco.', some(fog)),
        fix: { label: t('Começar a neblina antes do fim'), run: () => {
          let next = projectTable();
          for (const [w, h] of fog) { const c = next[w][h]; next = setField(next, w, h, 'fogStart', Math.min(base[w][h].fogStart, Math.floor(c.farClip * 0.8))); }
          project.timecyc = diffsOf(base, next);
          project.touch('timecyc', 'Céu: começar a neblina antes do fim');
        } } });
    }
  }
  // the plugin of 24 hours reads its own file, and not timecyc.dat
  if (has24hFile()) {
    out.push({ level: 'warn', kind: '24h', uids: [],
      text: t('A pasta do jogo tem o data/timecyc_24h.dat, do plugin de 24 horas. Com esse plugin, o jogo lê esse arquivo no lugar do timecyc.dat, e as mudanças de Céu e clima não aparecem no jogo.') });
  }
  return out;
});
