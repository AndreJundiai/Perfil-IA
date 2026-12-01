package com.perfilia.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothServerSocket;
import android.bluetooth.BluetoothSocket;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Partida por Bluetooth clássico (RFCOMM), sem internet.
 * O anfitrião abre um "servidor" Bluetooth; os convidados procuram o aparelho e conectam.
 * As mensagens são linhas de texto (JSON), uma por linha. Eventos para o JavaScript:
 * "connection" {id, name}, "data" {id, data}, "disconnect" {id}, "deviceFound" {address, name}.
 */
@SuppressLint("MissingPermission")
@CapacitorPlugin(
    name = "PerfilBluetooth",
    permissions = {
        @Permission(alias = "bluetooth", strings = {
            Manifest.permission.BLUETOOTH_SCAN,
            Manifest.permission.BLUETOOTH_CONNECT,
            Manifest.permission.BLUETOOTH_ADVERTISE
        }),
        @Permission(alias = "location", strings = { Manifest.permission.ACCESS_FINE_LOCATION })
    }
)
public class BluetoothPlugin extends Plugin {

    // Identificador do serviço do Perfil IA: anfitrião e convidados precisam usar o mesmo.
    private static final UUID SERVICE_UUID = UUID.fromString("6f6d1a52-8a4e-4c8e-9b1e-5e5f9a1c0b11");
    private static final String SERVICE_NAME = "PerfilIA";

    private BluetoothAdapter adapter;
    private BluetoothServerSocket serverSocket;
    private BroadcastReceiver discoveryReceiver;
    private final Map<String, Link> links = new ConcurrentHashMap<>();
    private final AtomicInteger counter = new AtomicInteger();

    private static class Link {
        String id;
        BluetoothSocket socket;
        OutputStream out;
    }

    @Override
    public void load() {
        BluetoothManager manager = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        adapter = manager != null ? manager.getAdapter() : null;
    }

    // ---------- estado, permissões e ligar o Bluetooth ----------

    @PluginMethod
    public void checkStatus(PluginCall call) {
        JSObject r = new JSObject();
        r.put("supported", adapter != null);
        r.put("enabled", adapter != null && adapter.isEnabled());
        call.resolve(r);
    }

    private String permissionAlias() {
        // Android 12+ tem permissões próprias de Bluetooth; antes disso, procurar aparelhos exigia localização.
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? "bluetooth" : "location";
    }

    @PluginMethod
    public void requestBluetoothPermissions(PluginCall call) {
        String alias = permissionAlias();
        if (getPermissionState(alias) == PermissionState.GRANTED) {
            resolveGranted(call, true);
            return;
        }
        requestPermissionForAlias(alias, call, "permissionsCallback");
    }

    @PermissionCallback
    private void permissionsCallback(PluginCall call) {
        resolveGranted(call, getPermissionState(permissionAlias()) == PermissionState.GRANTED);
    }

    private void resolveGranted(PluginCall call, boolean granted) {
        JSObject r = new JSObject();
        r.put("granted", granted);
        call.resolve(r);
    }

    @PluginMethod
    public void enable(PluginCall call) {
        if (adapter == null) {
            call.reject("Este aparelho não tem Bluetooth.");
            return;
        }
        if (adapter.isEnabled()) {
            JSObject r = new JSObject();
            r.put("enabled", true);
            call.resolve(r);
            return;
        }
        startActivityForResult(call, new Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE), "enableResult");
    }

    @ActivityCallback
    private void enableResult(PluginCall call, ActivityResult result) {
        JSObject r = new JSObject();
        r.put("enabled", adapter != null && adapter.isEnabled());
        call.resolve(r);
    }

    @PluginMethod
    public void makeDiscoverable(PluginCall call) {
        Intent intent = new Intent(BluetoothAdapter.ACTION_REQUEST_DISCOVERABLE);
        intent.putExtra(BluetoothAdapter.EXTRA_DISCOVERABLE_DURATION, call.getInt("seconds", 300));
        startActivityForResult(call, intent, "discoverableResult");
    }

    @ActivityCallback
    private void discoverableResult(PluginCall call, ActivityResult result) {
        JSObject r = new JSObject();
        r.put("discoverable", result.getResultCode() != Activity.RESULT_CANCELED);
        call.resolve(r);
    }

    // ---------- anfitrião ----------

    @PluginMethod
    public void startServer(PluginCall call) {
        if (adapter == null || !adapter.isEnabled()) {
            call.reject("Ligue o Bluetooth para abrir a sala.");
            return;
        }
        stopServerInternal();
        final BluetoothServerSocket server;
        try {
            server = adapter.listenUsingRfcommWithServiceRecord(SERVICE_NAME, SERVICE_UUID);
        } catch (IOException | SecurityException e) {
            call.reject("Não foi possível abrir a sala: " + e.getMessage());
            return;
        }
        serverSocket = server;
        Thread accept = new Thread(() -> {
            while (true) {
                BluetoothSocket socket;
                try {
                    socket = server.accept();
                } catch (IOException e) {
                    break; // servidor fechado
                }
                if (socket == null) break;
                Link link = createLink(socket);
                if (link == null) continue;
                // Avisa o JavaScript antes de começar a ler, para não perder a primeira mensagem.
                JSObject ev = new JSObject();
                ev.put("id", link.id);
                ev.put("name", deviceName(socket.getRemoteDevice()));
                notifyListeners("connection", ev);
                startReader(link);
            }
        }, "perfil-bt-accept");
        accept.start();
        JSObject r = new JSObject();
        r.put("deviceName", ownName());
        call.resolve(r);
    }

    @PluginMethod
    public void stopServer(PluginCall call) {
        stopServerInternal();
        call.resolve();
    }

    private void stopServerInternal() {
        if (serverSocket != null) {
            try {
                serverSocket.close();
            } catch (IOException ignored) {
                // já fechado
            }
            serverSocket = null;
        }
        for (Link link : links.values()) closeLink(link);
    }

    // ---------- convidado ----------

    @PluginMethod
    public void pairedDevices(PluginCall call) {
        JSArray list = new JSArray();
        try {
            if (adapter != null) {
                for (BluetoothDevice d : adapter.getBondedDevices()) {
                    JSObject o = new JSObject();
                    o.put("address", d.getAddress());
                    o.put("name", deviceName(d));
                    list.put(o);
                }
            }
        } catch (SecurityException e) {
            call.reject("Sem permissão de Bluetooth.");
            return;
        }
        JSObject r = new JSObject();
        r.put("devices", list);
        call.resolve(r);
    }

    @PluginMethod
    public void startDiscovery(PluginCall call) {
        if (adapter == null) {
            call.reject("Este aparelho não tem Bluetooth.");
            return;
        }
        if (discoveryReceiver == null) {
            discoveryReceiver = new BroadcastReceiver() {
                @Override
                public void onReceive(Context context, Intent intent) {
                    if (!BluetoothDevice.ACTION_FOUND.equals(intent.getAction())) return;
                    BluetoothDevice d = intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE);
                    if (d == null) return;
                    JSObject o = new JSObject();
                    o.put("address", d.getAddress());
                    o.put("name", deviceName(d));
                    o.put("paired", false);
                    notifyListeners("deviceFound", o);
                }
            };
            IntentFilter filter = new IntentFilter(BluetoothDevice.ACTION_FOUND);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                getContext().registerReceiver(discoveryReceiver, filter, Context.RECEIVER_EXPORTED);
            } else {
                getContext().registerReceiver(discoveryReceiver, filter);
            }
        }
        try {
            if (adapter.isDiscovering()) adapter.cancelDiscovery();
            adapter.startDiscovery();
            call.resolve();
        } catch (SecurityException e) {
            call.reject("Sem permissão para procurar aparelhos.");
        }
    }

    @PluginMethod
    public void stopDiscovery(PluginCall call) {
        try {
            if (adapter != null && adapter.isDiscovering()) adapter.cancelDiscovery();
        } catch (SecurityException ignored) {
            // sem permissão: nada a parar
        }
        call.resolve();
    }

    @PluginMethod
    public void connect(PluginCall call) {
        String address = call.getString("address");
        if (address == null || adapter == null) {
            call.reject("Aparelho inválido.");
            return;
        }
        // Conectar bloqueia por alguns segundos: roda fora da thread do plugin.
        new Thread(() -> {
            try {
                try {
                    adapter.cancelDiscovery();
                } catch (SecurityException ignored) {
                    // segue mesmo assim
                }
                BluetoothDevice device = adapter.getRemoteDevice(address);
                BluetoothSocket socket = device.createRfcommSocketToServiceRecord(SERVICE_UUID);
                socket.connect();
                Link link = createLink(socket);
                if (link == null) {
                    call.reject("Falha ao abrir a conexão.");
                    return;
                }
                JSObject r = new JSObject();
                r.put("id", link.id);
                r.put("name", deviceName(device));
                call.resolve(r);
                startReader(link);
            } catch (IOException | SecurityException | IllegalArgumentException e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Falha na conexão.");
            }
        }, "perfil-bt-connect").start();
    }

    // ---------- mensagens ----------

    @PluginMethod
    public void send(PluginCall call) {
        String id = call.getString("id");
        String data = call.getString("data");
        Link link = id != null ? links.get(id) : null;
        if (link == null || data == null) {
            call.reject("Conexão não encontrada.");
            return;
        }
        try {
            byte[] bytes = (data.replace("\n", " ") + "\n").getBytes(StandardCharsets.UTF_8);
            synchronized (link) {
                link.out.write(bytes);
                link.out.flush();
            }
            call.resolve();
        } catch (IOException e) {
            closeLink(link);
            call.reject("Conexão perdida.");
        }
    }

    @PluginMethod
    public void disconnect(PluginCall call) {
        Link link = links.get(call.getString("id", ""));
        if (link != null) closeLink(link);
        call.resolve();
    }

    private Link createLink(BluetoothSocket socket) {
        Link link = new Link();
        link.id = "bt" + counter.incrementAndGet();
        link.socket = socket;
        try {
            link.out = socket.getOutputStream();
        } catch (IOException e) {
            try {
                socket.close();
            } catch (IOException ignored) {
                // nada a fazer
            }
            return null;
        }
        links.put(link.id, link);
        return link;
    }

    private void startReader(Link link) {
        new Thread(() -> {
            try (BufferedReader in = new BufferedReader(new InputStreamReader(link.socket.getInputStream(), StandardCharsets.UTF_8))) {
                String line;
                while ((line = in.readLine()) != null) {
                    JSObject ev = new JSObject();
                    ev.put("id", link.id);
                    ev.put("data", line);
                    notifyListeners("data", ev);
                }
            } catch (IOException ignored) {
                // conexão encerrada
            }
            closeLink(link);
        }, "perfil-bt-read").start();
    }

    private void closeLink(Link link) {
        if (links.remove(link.id) == null) return;
        try {
            link.socket.close();
        } catch (IOException ignored) {
            // já fechado
        }
        JSObject ev = new JSObject();
        ev.put("id", link.id);
        notifyListeners("disconnect", ev);
    }

    private String ownName() {
        try {
            String name = adapter.getName();
            return name != null ? name : "Perfil IA";
        } catch (SecurityException e) {
            return "Perfil IA";
        }
    }

    private String deviceName(BluetoothDevice d) {
        try {
            String name = d.getName();
            return name != null ? name : d.getAddress();
        } catch (SecurityException e) {
            return d.getAddress();
        }
    }

    @Override
    protected void handleOnDestroy() {
        stopServerInternal();
        if (discoveryReceiver != null) {
            try {
                getContext().unregisterReceiver(discoveryReceiver);
            } catch (IllegalArgumentException ignored) {
                // não estava registrado
            }
            discoveryReceiver = null;
        }
    }
}
