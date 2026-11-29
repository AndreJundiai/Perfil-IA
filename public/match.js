// Partida no mesmo aparelho: vários jogadores passam o celular, e jogadores "Máquina" jogam sozinhos.
// Usa a mesma classe Room das salas online (quem acerta primeiro leva os pontos da carta).
import { Room } from './shared/game.js';
import { normalize } from './shared/matching.js';
import { drawDeviceCard, deviceCards, markDevicePlayed } from './local.js';

export const BOT_LEVELS = {
  facil: { label: 'Fácil', skill: 0.55, names: ['Robô Pipoca', 'Robô Bolinha', 'Robô Fofo'] },
  medio: { label: 'Médio', skill: 0.8, names: ['Robô Cuca', 'Robô Faísca', 'Robô Trovão'] },
  dificil: { label: 'Difícil', skill: 1.05, names: ['Robô Gênio', 'Robô Sabichão', 'Robô Mestre'] },
};

/**
 * @param {{ players: {name: string, bot?: 'facil'|'medio'|'dificil'}[], rounds: number, theme?: string, category?: string }} setup
 */
export function createMatch(setup) {
  const room = new Room('LOCAL', {
    drawCard: ({ excludeIds }) => drawDeviceCard({ theme: setup.theme || undefined, category: setup.category || undefined, excludeIds }),
  });
  const bots = new Map();
  setup.players.forEach((p, i) => {
    const id = p.bot ? `bot-${i}` : `human-${i}`;
    room.addPlayer(id, p.name);
    if (p.bot) bots.set(id, BOT_LEVELS[p.bot] ?? BOT_LEVELS.medio);
  });
  room.updateSettings(room.hostId, { rounds: setup.rounds, turnSeconds: 120 });
  const started = room.start(room.hostId);
  if (!started.ok) throw new Error(started.error);
  // Partida local não tem cronômetro: cada um joga no seu ritmo.
  room.turnDeadline = null;

  let recorded = null;
  const record = () => {
    const r = room.lastResult;
    if (r && recorded !== r.cardId + room.round) {
      recorded = r.cardId + room.round;
      markDevicePlayed(r.cardId, Boolean(r.winnerId));
    }
  };

  return {
    room,
    isBot: (id) => bots.has(id),
    current: () => room.currentPlayer(),
    view: () => ({ ...room.view(), turnDeadline: null }),
    guess(text) {
      const r = room.guess(room.currentPlayer().id, text);
      room.turnDeadline = null;
      record();
      return r;
    },
    pass() {
      const r = room.pass(room.currentPlayer().id);
      room.turnDeadline = null;
      record();
      return r;
    },
    next() {
      const r = room.nextRound(room.hostId);
      room.turnDeadline = null;
      return r;
    },
    restart() {
      const r = room.start(room.hostId);
      room.turnDeadline = null;
      return r;
    },
    // Decide a jogada da Máquina. Quanto mais dicas abertas e maior o nível, mais chance de acertar.
    botMove() {
      const player = room.currentPlayer();
      const level = bots.get(player.id);
      const card = room.card;
      const progress = room.revealed / card.clues.length;
      const attempt = Math.min(0.92, Math.max(0.06, level.skill * progress * 1.5));
      if (Math.random() > attempt) return { type: 'pass' };
      const knows = Math.random() < Math.min(0.97, level.skill * (0.25 + progress));
      if (knows) return { type: 'guess', text: card.answer };
      // Chute errado plausível: outra resposta da mesma categoria.
      const others = deviceCards({ category: card.category }).filter((c) => normalize(c.answer) !== normalize(card.answer));
      const wrong = others.length ? others[Math.floor(Math.random() * others.length)].answer : 'Não sei';
      return { type: 'guess', text: wrong };
    },
  };
}
