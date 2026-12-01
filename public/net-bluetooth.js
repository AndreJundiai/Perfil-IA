// Transporte por Bluetooth (Android): usa o plugin nativo PerfilBluetooth (Bluetooth clássico, RFCOMM).
// O anfitrião abre a sala e fica visível; os convidados procuram o aparelho e conectam.
// Não precisa de internet. Funciona só no app Android.

const plugin = () => {
  const cap = window.Capacitor;
  if (!cap?.isNativePlatform?.()) return null;
  return cap.registerPlugin?.('PerfilBluetooth') ?? cap.Plugins?.PerfilBluetooth ?? null;
};

export const bluetoothSupported = () => Boolean(plugin());

// Uma única escuta de eventos do plugin, repassada para cada conexão.
const conns = new Map(); // id -> { data: [], close: [] }
let wired = false;
const connectionListeners = [];
const deviceListeners = new Set();

async function wire(p) {
  if (wired) return;
  wired = true;
  await p.addListener('data', ({ id, data }) => {
    const c = conns.get(id);
    if (!c) return;
    let msg;
    try { msg = JSON.parse(data); } catch { return; }
    c.data.forEach((h) => h(msg));
  });
  await p.addListener('disconnect', ({ id }) => {
    const c = conns.get(id);
    if (!c) return;
    conns.delete(id);
    c.close.forEach((h) => h());
  });
  await p.addListener('connection', ({ id, name }) => connectionListeners.forEach((cb) => cb(wrap(p, id, name))));
  await p.addListener('deviceFound', (device) => deviceListeners.forEach((cb) => cb(device)));
}

function wrap(p, id, name) {
  const c = { data: [], close: [] };
  conns.set(id, c);
  return {
    id,
    name,
    send: (obj) => p.send({ id, data: JSON.stringify(obj) }).catch(() => {}),
    onData: (h) => c.data.push(h),
    onClose: (h) => c.close.push(h),
    close: () => p.disconnect({ id }).catch(() => {}),
  };
}

const MESSAGES = {
  unsupported: 'Este aparelho não tem Bluetooth.',
  denied: 'Permita o uso do Bluetooth para jogar sem internet.',
  disabled: 'Ligue o Bluetooth para continuar.',
};

/** Confere suporte, pede permissões e liga o Bluetooth se precisar. */
export async function prepareBluetooth() {
  const p = plugin();
  if (!p) throw new Error('Bluetooth só funciona no app Android.');
  await wire(p);
  const status = await p.checkStatus();
  if (!status.supported) throw new Error(MESSAGES.unsupported);
  const perm = await p.requestBluetoothPermissions();
  if (!perm.granted) throw new Error(MESSAGES.denied);
  if (!status.enabled) {
    const r = await p.enable();
    if (!r.enabled) throw new Error(MESSAGES.disabled);
  }
  return p;
}

/** Anfitrião: abre a sala e deixa o aparelho visível para os outros encontrarem. */
export async function hostBluetooth() {
  const p = await prepareBluetooth();
  const { deviceName } = await p.startServer();
  // Pede ao Android para deixar o aparelho visível por 5 minutos (o usuário confirma).
  p.makeDiscoverable({ seconds: 300 }).catch(() => {});
  connectionListeners.length = 0;
  return {
    code: 'BT',
    deviceName,
    onConnection: (cb) => connectionListeners.push(cb),
    close: () => {
      connectionListeners.length = 0;
      p.stopServer().catch(() => {});
    },
  };
}

/** Convidado: lista aparelhos pareados e procura novos. Devolve uma função para parar a busca. */
export async function scanBluetooth(onDevice) {
  const p = await prepareBluetooth();
  const seen = new Set();
  const report = (d) => {
    if (!d?.address || seen.has(d.address)) return;
    seen.add(d.address);
    onDevice(d);
  };
  deviceListeners.add(report);
  const { devices } = await p.pairedDevices();
  devices.forEach((d) => report({ ...d, paired: true }));
  await p.startDiscovery().catch(() => {});
  return () => {
    deviceListeners.delete(report);
    p.stopDiscovery().catch(() => {});
  };
}

/** Convidado: conecta no aparelho do anfitrião. */
export async function joinBluetooth(address) {
  const p = await prepareBluetooth();
  await p.stopDiscovery().catch(() => {});
  try {
    const { id, name } = await p.connect({ address });
    return wrap(p, id, name);
  } catch (err) {
    throw new Error(`Não foi possível conectar. Confira se o outro aparelho abriu a sala por Bluetooth. (${err?.message ?? err})`);
  }
}
