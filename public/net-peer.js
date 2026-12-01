// Transporte pela internet sem servidor do jogo: WebRTC entre os aparelhos (biblioteca PeerJS).
// Um serviço público de "apresentação" (PeerJS) só ajuda os aparelhos a se encontrarem;
// depois disso os dados vão direto de um aparelho ao outro.
// Para usar outro servidor de apresentação, defina window.PERFIL_PEER = { host, port, path, secure } em config.js.
import { newCode } from './netgame.js';

const PREFIX = 'perfilia-v1-';

function options() {
  const custom = window.PERFIL_PEER;
  return custom ? { ...custom, debug: 0 } : { debug: 0 };
}

function loadLibrary() {
  if (window.Peer) return Promise.resolve(window.Peer);
  return Promise.reject(new Error('Biblioteca de conexão não carregou. Verifique a internet.'));
}

const ERRORS = {
  'peer-unavailable': 'Sala não encontrada. Confira o código.',
  network: 'Sem conexão com a internet.',
  'server-error': 'O serviço de conexão está fora do ar. Tente de novo.',
  'socket-error': 'Sem conexão com o serviço de conexão.',
  'browser-incompatible': 'Este aparelho não suporta conexão direta.',
};
const friendly = (err) => new Error(ERRORS[err?.type] ?? err?.message ?? 'Falha na conexão.');

function wrap(dc, ownedPeer) {
  const data = [];
  const close = [];
  let closed = false;
  const fireClose = () => {
    if (closed) return;
    closed = true;
    close.forEach((h) => h());
    ownedPeer?.destroy();
  };
  dc.on('data', (msg) => data.forEach((h) => h(typeof msg === 'string' ? JSON.parse(msg) : msg)));
  dc.on('close', fireClose);
  dc.on('error', fireClose);
  // Fecha se o canal ficar mudo (ex.: o outro aparelho perdeu a internet).
  return {
    send: (obj) => dc.open && dc.send(obj),
    onData: (h) => data.push(h),
    onClose: (h) => close.push(h),
    close: () => {
      try { dc.close(); } catch { /* já fechado */ }
      fireClose();
    },
  };
}

function openPeer(Peer, id) {
  return new Promise((resolve, reject) => {
    const peer = id ? new Peer(id, options()) : new Peer(options());
    const timer = setTimeout(() => { peer.destroy(); reject(new Error('O serviço de conexão não respondeu.')); }, 15000);
    peer.once('open', () => { clearTimeout(timer); resolve(peer); });
    peer.once('error', (err) => { clearTimeout(timer); peer.destroy(); reject(Object.assign(friendly(err), { type: err?.type })); });
  });
}

/** Anfitrião: registra a sala com um código de 4 letras. */
export async function hostInternet() {
  const Peer = await loadLibrary();
  let peer;
  let code;
  for (let i = 0; i < 5 && !peer; i++) {
    code = newCode();
    try {
      peer = await openPeer(Peer, PREFIX + code);
    } catch (err) {
      if (err.type !== 'unavailable-id') throw err; // código já em uso: tenta outro
    }
  }
  if (!peer) throw new Error('Não foi possível criar a sala. Tente de novo.');
  // Se perder o contato com o serviço de apresentação, reconecta (as partidas em andamento continuam).
  peer.on('disconnected', () => { if (!peer.destroyed) peer.reconnect(); });
  const listeners = [];
  peer.on('connection', (dc) => dc.on('open', () => listeners.forEach((cb) => cb(wrap(dc)))));
  return { code, onConnection: (cb) => listeners.push(cb), close: () => peer.destroy() };
}

/** Convidado: entra na sala pelo código. */
export async function joinInternet(code) {
  const Peer = await loadLibrary();
  const peer = await openPeer(Peer);
  return new Promise((resolve, reject) => {
    const dc = peer.connect(PREFIX + String(code).toUpperCase(), { reliable: true, serialization: 'json' });
    const timer = setTimeout(() => { peer.destroy(); reject(new Error('Não foi possível conectar à sala. Confira o código e a internet.')); }, 20000);
    peer.once('error', (err) => { clearTimeout(timer); peer.destroy(); reject(friendly(err)); });
    dc.on('open', () => { clearTimeout(timer); resolve(wrap(dc, peer)); });
  });
}
