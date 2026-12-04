// SPDX-License-Identifier: MPL-2.0
// Singleplayer wording: what the Multiplayer editor calls an "actor" is a "NPC" here. Each text below shows, in every
// language, the translation of its Singleplayer text (setWording in i18n.js); the screens of the Singleplayer alone
// are already written with NPC.
import { setWording } from './i18n.js';

const SP_TEXTS = {
  'Actors': 'NPCs',
  'Nenhum actor criado.': 'Nenhum NPC criado.',
  'Adicionar actor': 'Adicionar NPC',
  'Apagar actor': 'Apagar NPC',
  'Animação removida do actor.': 'Animação removida do NPC.',
  'Clique para escolher a skin deste actor': 'Clique para escolher a skin deste NPC',
  'Alterar Animação Actor': 'Alterar animação do NPC',
  'Remover Animação Actor': 'Remover animação do NPC',
  'Actors (Personagens)': 'NPCs (Personagens)',
  'Actor (Personagem)': 'NPC (Personagem)',
};

export function startSpWords() {
  setWording(SP_TEXTS);
}
