// Modo sem servidor (APK sem endereço configurado): o app responde às rotas sozinho.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
};
const { createLocalApi } = await import('../www/local.js');
let api;
beforeEach(() => {
  mem.clear();
  api = createLocalApi('local-user-1');
});

test('sem servidor: carrega config, jogador e os 34 temas', async () => {
  const cfg = await api('/api/config');
  assert.equal(cfg.offline, true);
  assert.equal(cfg.aiAvailable, false);
  assert.ok(cfg.categories.some((c) => c.slug === 'animal'));
  const { user } = await api('/api/users', { method: 'POST', body: { name: 'Ana' } });
  assert.equal(user.tokens, 20);
  const { themes } = await api('/api/themes');
  assert.equal(themes.length, 34);
  assert.equal(themes.filter((t) => t.cards === 4 && t.unplayed === 4).length, 20);
  assert.ok(themes.every((t) => t.possible >= 50), 'todo tema chega a 50 cartas');
});

test('sem servidor: sorteia tema, joga, acerta e guarda pontos e fichas', async () => {
  const { theme, cardIds } = await api('/api/themes/random/play', { method: 'POST' });
  assert.ok(theme.name);
  assert.equal(cardIds.length, 4);
  const s = await api('/api/solo', { method: 'POST', body: { cardId: cardIds[0] } });
  assert.equal(s.answer, undefined);
  const lost = await api(`/api/solo/${s.sessionId}/give-up`, { method: 'POST' });
  const s2 = await api('/api/solo', { method: 'POST', body: { cardId: cardIds[0] } });
  const won = await api(`/api/solo/${s2.sessionId}/guess`, { method: 'POST', body: { guess: lost.answer } });
  assert.equal(won.status, 'won');
  assert.equal(won.score, 10);
  assert.equal(won.tokenReward, 1);
  assert.equal(won.user.tokens, 21);
  assert.equal(won.user.totalScore, 10);
  const { themes } = await api('/api/themes');
  assert.equal(themes.find((t) => t.name === theme.name).unplayed, 3);
});

test('sem servidor: recursos de IA e multiplayer avisam que precisam do servidor', async () => {
  await assert.rejects(api('/api/cards/generate', { method: 'POST', body: {} }), /servidor/);
  const s = await api('/api/solo', { method: 'POST', body: {} });
  await assert.rejects(api(`/api/solo/${s.sessionId}/ai-hint`, { method: 'POST' }), /servidor/);
});

test('sem servidor: banco de cartas lista as 80 cartas nativas sem revelar respostas', async () => {
  const bank = await api('/api/cards?category=animal');
  assert.equal(bank.total, 4);
  assert.equal(bank.cards[0].answer, undefined);
  assert.equal((await api('/api/cards')).total, 80);
});

// Wikipédia falsa: devolve um artigo inventado, mas bem formado, para qualquer assunto.
function fakeArticle(title) {
  const body = [
    'Os primeiros registros escritos são de 1532, em cartas de jesuítas.',
    'Naturalistas holandeses fizeram desenhos detalhados no século XVII.',
    'Cresce bem em solos arenosos e precisa de muito sol.',
    'A planta pode chegar a oito metros de altura.',
    'Pernambuco e a Bahia lideram a produção nacional.',
    'Cooperativas do Pará exportam toneladas para a Europa todos os anos.',
    'Uma festa anual em Goiás celebra a colheita com música e dança.',
    'Pesquisadores da Embrapa desenvolveram variedades mais resistentes.',
    'Seu suco é vendido em praticamente todas as lanchonetes do país.',
    'Doces caseiros feitos com a polpa são tradição no Natal nordestino.',
    'Pássaros como o sabiá espalham as sementes pela mata.',
    'A casca grossa protege a polpa durante o transporte.',
    'Tem grande quantidade de vitamina C e de fibras.',
    'Um poeta mineiro dedicou um soneto inteiro ao seu perfume.',
    'Aparece em pinturas de Tarsila do Amaral e de outros modernistas.',
    'Em 1998, uma cidade do interior paulista a escolheu como símbolo oficial.',
    'O dia nacional dedicado a ela é comemorado em outubro.',
    'Lendas indígenas contam que nasceu das lágrimas de uma guerreira.',
    'Feiras livres de São Paulo vendem mais de dez variedades diferentes.',
    'No Japão, exemplares perfeitos são dados de presente em caixas de luxo.',
    'A colheita acontece principalmente entre dezembro e março.',
    'Sorvetes feitos com ela são campeões de venda no verão carioca.',
  ].join(' ');
  return `${title} é uma fruta muito apreciada no Brasil. É consumida de várias formas, crua ou em receitas.\n\n== História ==\n${body}`;
}
function fakeFetch(calls) {
  return async (url) => {
    const u = new URL(url);
    calls.push(u.searchParams.get('srsearch') ?? u.searchParams.get('titles'));
    const body = u.searchParams.get('list') === 'search'
      ? { query: { search: [{ title: u.searchParams.get('srsearch').replace(/\s*\([^)]*\)\s*$/, '') }] } }
      : { query: { pages: [{ title: u.searchParams.get('titles'), extract: fakeArticle(u.searchParams.get('titles')) }] } };
    return { ok: true, status: 200, json: async () => body };
  };
}

test('sem servidor: baixa um lote de cartas de um tema pela internet', async () => {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = fakeFetch(calls);
  try {
    const r = await api('/api/themes/frutas/expand', { method: 'POST', body: { count: 3 } });
    assert.equal(r.cardIds.length, 3, JSON.stringify(r));
    const { themes } = await api('/api/themes');
    const frutas = themes.find((t) => t.slug === 'frutas');
    assert.equal(frutas.cards, 3);
    assert.equal(frutas.possible, 50);
    const s = await api('/api/solo', { method: 'POST', body: { cardId: r.cardIds[0] } });
    assert.equal(s.card.totalClues, 20);
    assert.equal(s.card.source, 'web');
    assert.equal(s.card.category, 'coisa');
  } finally {
    globalThis.fetch = original;
  }
});
