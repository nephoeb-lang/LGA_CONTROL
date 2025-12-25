#!/bin/bash
# LGA Control Backend Server Setup Script

mkdir -p ~/lga_control
cd ~/lga_control

# Create server.js
cat > server.js << 'SERVEREOF'
const http = require('http');
const WebSocket = require('ws');

// 시스템 상태
let systemState = {
    state: 'IDLE',
    inputs: {
        PROBER_READY: false,
        PC_REQUEST: false,
    },
    outputs: {
        WMB_FIX_OK: false,
        LOCKED: false,
        UNLOCKED: true,
        FAULT: false,
    },
    isZUp: false,
    progress: 0
};

// HTTP 서버 (CORS 지원)
const httpServer = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
        res.writeHead(200);
        res.end();
        return;
    }

    if (req.url === '/status') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(systemState));
    } else {
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.end('LGA Control Backend Server Running');
    }
});

// WebSocket 서버
const wss = new WebSocket.Server({ server: httpServer });

function broadcast(data) {
    wss.clients.forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
            client.send(JSON.stringify(data));
        }
    });
}

function log(message, level = 'INFO') {
    const logEntry = {
        type: 'log',
        time: new Date().toLocaleTimeString(),
        message,
        level
    };
    console.log('[' + logEntry.time + '] [' + level + '] ' + message);
    broadcast(logEntry);
}

wss.on('connection', (ws) => {
    console.log('Client connected');
    log('Client connected to backend server');

    ws.send(JSON.stringify({ type: 'state', data: systemState }));

    ws.on('message', (message) => {
        try {
            const cmd = JSON.parse(message);
            handleCommand(cmd);
        } catch (e) {
            console.error('Invalid message:', e);
        }
    });

    ws.on('close', () => {
        console.log('Client disconnected');
    });
});

function updateState(updates) {
    systemState = { ...systemState, ...updates };
    broadcast({ type: 'state', data: systemState });
}

function handleCommand(cmd) {
    console.log('Received command:', cmd);

    switch (cmd.action) {
        case 'TOGGLE_READY':
            const newReady = !systemState.inputs.PROBER_READY;
            updateState({
                inputs: { ...systemState.inputs, PROBER_READY: newReady }
            });
            log('[Signal] PROBER_READY changed to ' + (newReady ? 'HIGH' : 'LOW'));

            if (newReady && systemState.state === 'IDLE') {
                updateState({ state: 'READY' });
                log('System State: READY (Waiting for Lock Request)');
            } else if (!newReady && systemState.state === 'READY') {
                updateState({ state: 'IDLE' });
                log('System State: IDLE');
            }
            break;

        case 'REQUEST_PULSE':
            if (systemState.state === 'FAULT') {
                log('[Reject] Cannot request during FAULT state', 'ERROR');
                return;
            }
            if (!systemState.inputs.PROBER_READY) {
                log('[Reject] Prober is not READY', 'WARN');
                return;
            }

            log('[Signal] PC_REQUEST Pulse received');
            updateState({ inputs: { ...systemState.inputs, PC_REQUEST: true }});
            setTimeout(() => {
                updateState({ inputs: { ...systemState.inputs, PC_REQUEST: false }});
            }, 200);

            if (systemState.state === 'READY' || systemState.state === 'IDLE') {
                startLockSequence();
            } else if (systemState.state === 'LOCKED') {
                startUnlockSequence();
            }
            break;

        case 'TOGGLE_ZUP':
            if (systemState.state !== 'LOCKED' && !systemState.isZUp) {
                log('[Reject] Cannot Z-Up. Probe Card is not LOCKED', 'WARN');
                return;
            }
            const newZUp = !systemState.isZUp;
            updateState({ isZUp: newZUp });
            if (newZUp) {
                updateState({ state: 'TESTING' });
                log('Prober Z-Axis UP. Testing Started.');
            } else {
                updateState({ state: 'LOCKED' });
                log('Prober Z-Axis DOWN. Contact Released.');
            }
            break;

        case 'TRIGGER_FAULT':
            triggerFault(cmd.reason || 'Manual Fault Trigger');
            break;

        case 'RESET':
            resetSystem();
            break;
    }
}

function startLockSequence() {
    updateState({
        state: 'LOCKING',
        outputs: { ...systemState.outputs, UNLOCKED: false }
    });
    log('Action: Mechanical Lock Initiated...');

    let progress = 0;
    const interval = setInterval(() => {
        progress += 10;
        updateState({ progress });
        if (progress >= 100) {
            clearInterval(interval);
            completeLock();
        }
    }, 200);
}

function completeLock() {
    updateState({
        state: 'LOCKED',
        outputs: { ...systemState.outputs, WMB_FIX_OK: true, LOCKED: true }
    });
    log('Success: System LOCKED. Waiting for Z-Up.');
}

function startUnlockSequence() {
    if (systemState.isZUp) {
        log('[Safety] Cannot Unlock while Z-Axis is UP!', 'ERROR');
        triggerFault('Safety Violation: Unlock requested while Z-Up');
        return;
    }

    updateState({
        state: 'UNLOCKING',
        outputs: { ...systemState.outputs, LOCKED: false, WMB_FIX_OK: false }
    });
    log('Action: Mechanical Unlock Initiated...');

    let progress = 100;
    const interval = setInterval(() => {
        progress -= 10;
        updateState({ progress });
        if (progress <= 0) {
            clearInterval(interval);
            completeUnlock();
        }
    }, 200);
}

function completeUnlock() {
    updateState({
        state: 'READY',
        outputs: { ...systemState.outputs, UNLOCKED: true }
    });
    log('Success: System UNLOCKED.');
}

function triggerFault(reason) {
    updateState({
        state: 'FAULT',
        outputs: { WMB_FIX_OK: false, LOCKED: false, UNLOCKED: false, FAULT: true }
    });
    log('CRITICAL FAULT: ' + reason, 'ERROR');
}

function resetSystem() {
    updateState({
        state: 'IDLE',
        inputs: { PROBER_READY: false, PC_REQUEST: false },
        outputs: { WMB_FIX_OK: false, LOCKED: false, UNLOCKED: true, FAULT: false },
        isZUp: false,
        progress: 0
    });
    log('System Reset.');
}

const PORT = 8080;
httpServer.listen(PORT, '0.0.0.0', () => {
    console.log('Server running on http://0.0.0.0:' + PORT);
    console.log('WebSocket available at ws://0.0.0.0:' + PORT);
});
SERVEREOF

# Create package.json
cat > package.json << 'PKGEOF'
{
  "name": "lga-control-backend",
  "version": "1.0.0",
  "main": "server.js",
  "dependencies": {
    "ws": "^8.14.2"
  }
}
PKGEOF

# Install dependencies
npm install

echo "Setup complete! Starting server..."
node server.js
