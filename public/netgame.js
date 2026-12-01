// Partida em rede sem servidor do jogo: um aparelho é o anfitrião e roda a sala (Room);
// os convidados enviam ações e recebem a tela atualizada. Funciona sobre qualquer "transporte"
// que entregue mensagens JSON: WebRTC pela internet (net-peer.js) ou Bluetooth (net-bluetooth.js).
//
// Transporte do anfitrião: { code, onConnection(cb(conn)), close() }
// Transporte do convidado:  conn
// conn: { send(obj), onData(cb(obj)), onClose(cb()), close() }
import { Room } from './shared/game.js';

const ACTIONS = ['room:settings', 'room:start', 'room:guess', 'room:pass', 'room:next'];

// A sala enviada pela rede: o prazo vai como "faltam X ms", porque o relógio de cada aparelho é diferente.
function wireView(room) {
  const view = room.view();
  view.turnRemainingMs = room.turnDeadline ? Math.max(0, room.turnDeadline - Date.now()) : null;
  delete view.turnDeadline;
  return view;
}

export function localView(wire) {
  const v = { ...wire, turnDeadline: wire.turnRemainingMs != null ? Date.now() + wire.turnRemainingMs : null };
  delete v.turnRemainingMs;
  return v;
}

/**
 * Anfitrião: cria a sala com as cartas deste aparelho.
 * @param {{ transport, me: {id, name}, drawCard, categories: string[], onState(view), onEvent?(text) }} opts
 */
export function hostGame({ transport, me, drawCard, categories, onState, onEvent }) {
  const room = new Room(transport.code, { drawCard });
  room.addPlayer(me.id, me.name);
  const peers = new Map(); // conn -> playerId
  let marked = null;

  const broadcast = () => {
    const wire = wireView(room);
    for (const conn of peers.keys()) {
      try {
        conn.send({ type: 'state', room: wire });
      } catch {
        /* conexão caindo: o onClose cuida */
      }
    }
    onState(localView(wire));
  };

  const apply = (playerId, action, payload = {}) => {
    switch (action) {
      case 'room:settings': return room.updateSettings(playerId, payload, categories);
      case 'room:start': return room.start(playerId);
      case 'room:guess': return room.guess(playerId, payload.guess);
      case 'room:pass': return room.pass(playerId);
      case 'room:next': return room.nextRound(playerId);
      default: return { ok: false, error: 'Ação desconhecida.' };
    }
  };

  const changed = () => {
    if (room.card && marked !== room.card.id + room.round) {
      marked = room.card.id + room.round;
    }
    broadcast();
  };

  transport.onConnection((conn) => {
    conn.onData((msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'hello') {
        const id = String(msg.playerId ?? '').slice(0, 64);
        const name = String(msg.name ?? 'Jogador').trim().slice(0, 24) || 'Jogador';
        if (!id || id === me.id) return conn.send({ type: 'reply', ref: msg.ref, ok: false, error: 'Identificação inválida.' });
        const r = room.addPlayer(id, name);
        conn.send({ type: 'reply', ref: msg.ref, ...r });
        if (!r.ok) return setTimeout(() => conn.close(), 300);
        peers.set(conn, id);
        onEvent?.(`${name} entrou na sala.`);
        return changed();
      }
      if (msg.type === 'action' && ACTIONS.includes(msg.action)) {
        const playerId = peers.get(conn);
        if (!playerId) return;
        const r = apply(playerId, msg.action, msg.payload);
        conn.send({ type: 'reply', ref: msg.ref, ...r });
        if (r.ok) changed();
      }
    });
    conn.onClose(() => {
      const id = peers.get(conn);
      peers.delete(conn);
      if (!id) return;
      const wasTurn = room.state === 'playing' && room.currentPlayer()?.id === id;
      room.setConnected(id, false);
      if (wasTurn) room.advanceTurn();
      if (room.state === 'playing' && room.connectedPlayers.length < 2) {
        room.log.push({ type: 'none', text: 'Jogadores insuficientes: a partida foi encerrada.' });
        room.endRound(null);
        room.state = 'finished';
      }
      onEvent?.('Um jogador saiu da sala.');
      changed();
    });
  });

  // O anfitrião controla o cronômetro de cada vez.
  const ticker = setInterval(() => { if (room.tick()) changed(); }, 1000);
  broadcast();

  return {
    code: transport.code,
    isHost: true,
    async action(event, payload = {}) {
      if (event === 'room:leave') return this.leave();
      const r = apply(me.id, event, payload);
      if (r.ok) changed();
      return r;
    },
    leave() {
      clearInterval(ticker);
      for (const conn of peers.keys()) {
        try { conn.send({ type: 'closed', reason: 'O anfitrião encerrou a sala.' }); } catch { /* ignorado */ }
      }
      setTimeout(() => transport.close(), 200);
      return { ok: true };
    },
    get players() { return room.players.length; },
    _room: room,
  };
}

/**
 * Convidado: conecta na sala do anfitrião.
 * @param {{ conn, me: {id, name}, onState(view), onClosed(reason) }} opts
 */
export function joinGame({ conn, me, onState, onClosed }) {
  let seq = 0;
  const pending = new Map();
  let closedByUs = false;

  const request = (msg) =>
    new Promise((resolve) => {
      const ref = ++seq;
      pending.set(ref, resolve);
      conn.send({ ...msg, ref });
      setTimeout(() => {
        if (pending.delete(ref)) resolve({ ok: false, error: 'O anfitrião não respondeu.' });
      }, 10000);
    });

  conn.onData((msg) => {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'reply' && pending.has(msg.ref)) {
      const { type, ref, ...rest } = msg;
      pending.get(ref)(rest);
      pending.delete(ref);
    } else if (msg.type === 'state' && msg.room) {
      onState(localView(msg.room));
    } else if (msg.type === 'closed') {
      closedByUs = true;
      onClosed(msg.reason || 'A sala foi encerrada.');
      conn.close();
    }
  });
  conn.onClose(() => {
    for (const resolve of pending.values()) resolve({ ok: false, error: 'Conexão perdida.' });
    pending.clear();
    if (!closedByUs) onClosed('A conexão com o anfitrião caiu.');
  });

  return {
    isHost: false,
    hello: () => request({ type: 'hello', playerId: me.id, name: me.name }),
    action(event, payload = {}) {
      if (event === 'room:leave') {
        closedByUs = true;
        conn.close();
        return Promise.resolve({ ok: true });
      }
      return request({ type: 'action', action: event, payload });
    },
  };
}

// Código de sala de 4 letras (sem letras confusas como I e O).
export function newCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code = '';
  for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

// Transporte em memória: liga anfitrião e convidados no mesmo processo (usado nos testes).
export function memoryNetwork() {
  const hosts = new Map();
  const pair = () => {
    const a = { handlers: { data: [], close: [] }, closed: false };
    const b = { handlers: { data: [], close: [] }, closed: false };
    const make = (self, other) => ({
      send: (obj) => { if (!self.closed) queueMicrotask(() => other.handlers.data.forEach((h) => h(JSON.parse(JSON.stringify(obj))))); },
      onData: (cb) => self.handlers.data.push(cb),
      onClose: (cb) => self.handlers.close.push(cb),
      close: () => {
        if (self.closed) return;
        self.closed = other.closed = true;
        queueMicrotask(() => { self.handlers.close.forEach((h) => h()); other.handlers.close.forEach((h) => h()); });
      },
    });
    return [make(a, b), make(b, a)];
  };
  return {
    host(code) {
      const listeners = [];
      hosts.set(code, listeners);
      return { code, onConnection: (cb) => listeners.push(cb), close: () => hosts.delete(code) };
    },
    connect(code) {
      const listeners = hosts.get(code);
      if (!listeners) throw new Error('Sala não encontrada.');
      const [hostSide, guestSide] = pair();
      listeners.forEach((cb) => cb(hostSide));
      return guestSide;
    },
  };
}
