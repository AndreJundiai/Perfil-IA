// Salas em rede sem servidor do jogo: pela internet (WebRTC) ou por Bluetooth.
// Reaproveita a tela de sala do app.js (renderRoom); a sessão de rede fica em state.net.
import { hostGame, joinGame } from './netgame.js';
import { hostInternet, joinInternet } from './net-peer.js';
import { bluetoothSupported, hostBluetooth, scanBluetooth, joinBluetooth } from './net-bluetooth.js';
import { drawDeviceCard } from './local.js';

const ready = new Promise((resolve) => {
  if (window.PerfilApp) resolve(window.PerfilApp);
  else document.addEventListener('perfil:ready', () => resolve(window.PerfilApp), { once: true });
});

ready.then((P) => {
  const { $, esc, toast, withLoading } = P;
  const me = () => ({ id: P.state.userId, name: P.state.user?.name || 'Jogador' });
  const categories = () => (P.state.config?.categories ?? []).map((c) => c.slug);
  const busy = () => {
    if (!P.state.room) return false;
    toast('Você já está numa sala. Saia dela antes.', 'error');
    return true;
  };

  function showRoom(view) {
    P.state.room = view;
    P.renderRoom();
  }

  function onClosed(reason) {
    if (!P.state.net) return;
    toast(reason, 'error');
    P.leaveRoomUi();
  }

  // O anfitrião usa as cartas deste aparelho (nativas e baixadas); as respostas nunca saem dele durante a rodada.
  function startHost(transport, label) {
    P.state.netLabel = label;
    P.state.net = hostGame({
      transport,
      me: me(),
      drawCard: ({ category, excludeIds }) => drawDeviceCard({ category: category || undefined, excludeIds }),
      categories: categories(),
      onState: showRoom,
      onEvent: (text) => toast(text),
    });
  }

  async function startGuest(conn, label) {
    P.state.netLabel = label;
    const session = joinGame({ conn, me: me(), onState: showRoom, onClosed });
    P.state.net = session;
    const r = await session.hello();
    if (!r.ok) {
      P.state.net = null;
      conn.close();
      throw new Error(r.error || 'O anfitrião recusou a entrada.');
    }
  }

  // ---------- internet ----------

  window.PerfilNet = {
    async createInternet() {
      if (busy()) return;
      try {
        const transport = await withLoading('Criando a sala…', () => hostInternet());
        startHost(transport, null);
        toast(`Sala ${transport.code} criada! Passe o código para os amigos.`);
      } catch (err) {
        toast(err.message, 'error');
      }
    },
    async joinInternet(code) {
      if (busy()) return;
      if (!/^[A-Z]{4}$/.test(code)) return toast('O código tem 4 letras.', 'error');
      try {
        const conn = await withLoading('Conectando à sala…', () => joinInternet(code));
        await startGuest(conn, null);
      } catch (err) {
        toast(err.message, 'error');
      }
    },
  };

  // ---------- Bluetooth ----------

  let stopScan = null;

  function refreshBtSupport() {
    if (!$('#btArea')) return;
    const ok = bluetoothSupported();
    $('#btUnsupported').hidden = ok;
    $('#btHostBtn').disabled = !ok;
    $('#btScanBtn').disabled = !ok;
  }

  $('#btHostBtn')?.addEventListener('click', async () => {
    if (busy()) return;
    try {
      const transport = await withLoading('Abrindo a sala por Bluetooth…', () => hostBluetooth());
      startHost(transport, transport.deviceName);
      toast(`Sala aberta! Os amigos devem procurar "${transport.deviceName}".`);
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  $('#btScanBtn')?.addEventListener('click', async () => {
    if (busy()) return;
    stopScan?.();
    $('#btDevices').innerHTML = '';
    $('#btHint').textContent = 'Procurando aparelhos… Peça para o anfitrião abrir a sala e deixar o celular visível.';
    try {
      stopScan = await scanBluetooth((d) => {
        const li = document.createElement('li');
        li.innerHTML = `<span class="avatar" style="background:#3567d8">📶</span>
          <span class="nm">${esc(d.name || d.address)} ${d.paired ? '<span class="tag">pareado</span>' : ''}</span>
          <button class="btn small primary">Conectar</button>`;
        li.querySelector('button').addEventListener('click', () => connectTo(d));
        $('#btDevices').appendChild(li);
      });
      setTimeout(() => { if (!P.state.room) $('#btHint').textContent = 'Não achou? Confira se o Bluetooth do anfitrião está ligado e toque em Procurar de novo.'; }, 15000);
    } catch (err) {
      $('#btHint').textContent = '';
      toast(err.message, 'error');
    }
  });

  async function connectTo(device) {
    stopScan?.();
    try {
      const conn = await withLoading(`Conectando a ${device.name || 'aparelho'}… (se aparecer um pedido de pareamento, aceite)`, () => joinBluetooth(device.address));
      await startGuest(conn, device.name || device.address);
      $('#btDevices').innerHTML = '';
      $('#btHint').textContent = '';
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  // No navegador não existe Bluetooth para o jogo: a aba some (fica só no app Android).
  if (!bluetoothSupported()) {
    $('#multiTabs [data-tab="bluetooth"]')?.remove();
    $('#btArea')?.remove();
  }

  document.addEventListener('perfil:tab', (e) => {
    if (e.detail === 'bluetooth') refreshBtSupport();
    else stopScan?.();
  });
  refreshBtSupport();
});
