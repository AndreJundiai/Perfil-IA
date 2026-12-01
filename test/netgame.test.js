// Partida em rede sem servidor: anfitrião + convidados (internet ou Bluetooth usam esta mesma lógica).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
const { hostGame, joinGame, memoryNetwork } = await import('../www/netgame.js');
const { drawDeviceCard } = await import('../www/local.js');

const tick = () => new Promise((r) => setTimeout(r, 5));

async function setup() {
  const net = memoryNetwork();
  const states = { host: null, bia: null, caio: null };
  const closed = {};
  const host = hostGame({
    transport: net.host('ABCD'),
    me: { id: 'u-ana', name: 'Ana' },
    drawCard: ({ category, excludeIds }) => drawDeviceCard({ category, excludeIds }),
    categories: ['pessoa', 'lugar', 'coisa'],
    onState: (v) => (states.host = v),
  });
  const join = async (id, name) => {
    const g = joinGame({ conn: net.connect('ABCD'), me: { id, name }, onState: (v) => (states[name.toLowerCase()] = v), onClosed: (r) => (closed[name] = r) });
    assert.ok((await g.hello()).ok);
    return g;
  };
  const bia = await join('u-bia', 'Bia');
  const caio = await join('u-caio', 'Caio');
  await tick();
  return { net, host, bia, caio, states, closed };
}

test('convidados entram, todos veem a mesma sala e só o anfitrião começa', async () => {
  const { host, bia, states } = await setup();
  assert.deepEqual(states.bia.players.map((p) => p.name), ['Ana', 'Bia', 'Caio']);
  assert.equal(states.host.players.length, 3);
  const r = await bia.action('room:start');
  assert.equal(r.ok, false);
  assert.match(r.error, /anfitrião/);
  assert.ok((await host.action('room:start')).ok);
  await tick();
  assert.equal(states.bia.state, 'playing');
  assert.equal(states.caio.round, 1);
  host.leave();
});

test('só quem está na vez joga; a resposta não chega aos convidados durante a rodada', async () => {
  const { host, bia, caio, states } = await setup();
  await host.action('room:start');
  await tick();
  const answer = host._room.card.answer;
  assert.ok(!JSON.stringify(states.bia).includes(answer), 'resposta vazou para o convidado');
  const sessions = { 'u-ana': host, 'u-bia': bia, 'u-caio': caio };
  const turn = states.bia.turnPlayerId;
  const other = Object.keys(sessions).find((id) => id !== turn);
  const out = await sessions[other].action('room:guess', { guess: 'qualquer coisa' });
  assert.equal(out.ok, false);
  assert.match(out.error, /vez/);
  const right = await sessions[turn].action('room:guess', { guess: answer });
  assert.ok(right.ok && right.correct);
  await tick();
  assert.equal(states.caio.state, 'roundEnd');
  assert.equal(states.caio.lastResult.answer, answer);
  assert.equal(states.caio.players.find((p) => p.id === turn).score, 10);
  host.leave();
});

test('o prazo da vez chega como tempo restante (relógios diferentes não atrapalham)', async () => {
  const { host, states } = await setup();
  await host.action('room:start');
  await tick();
  const left = states.bia.turnDeadline - Date.now();
  assert.ok(left > 40000 && left <= 45000, `restante ${left}`);
  host.leave();
});

test('convidado que cai: a vez passa; anfitrião que sai encerra a sala para todos', async () => {
  const { host, bia, caio, states, closed } = await setup();
  await host.action('room:start');
  await tick();
  // Passa a vez até chegar na Bia e então ela cai.
  const sessions = { 'u-ana': host, 'u-bia': bia, 'u-caio': caio };
  while (states.host.turnPlayerId !== 'u-bia') await sessions[states.host.turnPlayerId].action('room:pass');
  await bia.action('room:leave');
  await tick();
  assert.notEqual(states.host.turnPlayerId, 'u-bia');
  assert.equal(states.host.players.find((p) => p.id === 'u-bia').connected, false);
  host.leave();
  await new Promise((r) => setTimeout(r, 250));
  assert.match(closed.Caio, /encerrou/);
});
