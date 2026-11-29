// Partida no aparelho (com Máquina) e mini game: rodam no app, sem servidor.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
const { createMatch } = await import('../www/match.js');

test('partida no aparelho: vez de cada um, Máquina joga sozinha e a partida termina', () => {
  const m = createMatch({ players: [{ name: 'Ana' }, { name: 'Robô', bot: 'dificil' }], rounds: 3, theme: 'Espaço' });
  let guard = 0;
  while (m.view().state !== 'finished' && guard++ < 500) {
    const v = m.view();
    if (v.state === 'roundEnd') { assert.ok(m.next().ok); continue; }
    const cur = m.current();
    // Só joga quem está na vez.
    assert.equal(v.turnPlayerId, cur.id);
    if (m.isBot(cur.id)) {
      const move = m.botMove();
      assert.ok(['guess', 'pass'].includes(move.type));
      move.type === 'guess' ? m.guess(move.text) : m.pass();
    } else {
      m.pass(); // a pessoa sempre pede mais uma dica
    }
  }
  const v = m.view();
  assert.equal(v.state, 'finished');
  assert.equal(v.round, 3);
  // A pessoa nunca chutou: só a Máquina pode ter pontuado.
  assert.equal(v.players.find((p) => p.name === 'Ana').score, 0);
});

test('partida no aparelho: a vez passa depois de um palpite errado', () => {
  const m = createMatch({ players: [{ name: 'Ana' }, { name: 'Bia' }], rounds: 1 });
  const first = m.current().id;
  m.guess('resposta que não existe');
  assert.notEqual(m.current().id, first);
  assert.equal(m.view().revealed, 2);
});

test('mini game: anda, pula, abre dicas nos blocos "?" e perde vida no buraco', async () => {
  const { createMiniGame } = await import('../www/minigame.js');
  const noop = () => {};
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : k === 'createLinearGradient' ? () => ({ addColorStop: noop }) : noop), set: (t, k, v) => ((t[k] = v), true) });
  const canvas = { getContext: () => ctx, clientWidth: 480, width: 0, height: 0 };
  globalThis.window ??= { addEventListener: noop, devicePixelRatio: 1 };
  globalThis.requestAnimationFrame ??= () => 0;
  globalThis.cancelAnimationFrame ??= noop;
  globalThis.performance ??= { now: () => 0 };
  const clues = [];
  let status;
  let finished = null;
  const g = createMiniGame({ canvas, onClue: (n) => clues.push(n), onStatus: (s) => (status = s), onFinish: (s) => (finished = s) });
  g.start({ seed: 42, clues: 10 });
  const start = g._hero().x;
  g.press('right', true);
  g._step(60);
  assert.ok(g._hero().x > start + 50, 'o herói anda para a direita');
  g.press('right', false);

  // Posiciona o herói embaixo do primeiro bloco "?" e pula: abre a dica 1.
  const level = g._level();
  const b = level.blocks[0];
  const h = g._hero();
  h.x = b.x * 24 + 3; h.y = (level.groundTop - 1) * 24 - 2; h.vx = 0; h.vy = 0;
  g._step(2);
  g.press('jump', true);
  g._step(40);
  g.press('jump', false);
  assert.deepEqual(clues, [1]);
  assert.equal(status.clues, 1);

  // Cai num buraco: perde uma vida.
  const gapX = level.tiles[level.groundTop].findIndex((t, i) => i > 12 && t === 0);
  h.x = gapX * 24 + 2; h.y = (level.groundTop - 1) * 24; h.vx = 0; h.vy = 0; h.hurt = 0;
  g._step(120);
  assert.equal(status.lives, 2);
  assert.equal(finished, null);
});

test('mini game: todas as fases podem ser vencidas (sem buraco impossível nem bloco atrapalhando o pulo)', async () => {
  const { createMiniGame } = await import('../www/minigame.js');
  const noop = () => {};
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : k === 'createLinearGradient' ? () => ({ addColorStop: noop }) : noop), set: (t, k, v) => ((t[k] = v), true) });
  const T = 24;
  for (let seed = 1; seed <= 40; seed++) {
    let fin = null;
    const g = createMiniGame({ canvas: { getContext: () => ctx, clientWidth: 480 }, onFinish: (s) => (fin = s) });
    g.start({ seed, clues: 10 });
    const L = g._level();
    assert.equal(L.blocks.length, 10, `fase ${seed} com 10 blocos de dica`);
    L.enemies.forEach((e) => (e.alive = false));
    g.press('right', true);
    let held = false;
    for (let i = 0; i < 6000 && g.running; i++) {
      const h = g._hero();
      const gapAhead = L.tiles[L.groundTop][Math.floor((h.x + h.w + 22) / T)] === 0;
      let want = (gapAhead && h.onGround) || (!h.onGround && h.vy < 0);
      if (want && held && h.onGround) want = false;
      held = want;
      g.press('jump', want);
      g._step(1);
    }
    assert.ok(fin?.reachedFlag, `fase ${seed} não pôde ser vencida`);
    assert.equal(fin.lives, 3, `fase ${seed}: perdeu vida sem inimigos`);
  }
});
