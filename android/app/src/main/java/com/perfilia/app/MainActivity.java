package com.perfilia.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Plugins próprios do app precisam ser registrados antes de iniciar a ponte.
        registerPlugin(PrintPlugin.class);
        registerPlugin(BluetoothPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
