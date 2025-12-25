import React, { useState, useEffect, useRef } from 'react';
import {
  Activity, Lock, Unlock, AlertTriangle, Power, Server, Cpu, Layers,
  ArrowDown, ArrowUp, RotateCcw, ShieldCheck, Wifi, WifiOff, Zap, Download,
  ChevronDown, ChevronUp, FileText, AlertCircle, XCircle, Info, Search,
  Upload, Filter, Calendar, Settings, Save, RefreshCw, Terminal, Monitor
} from 'lucide-react';

// 시스템 상수
const STATES = {
  IDLE: 'IDLE',
  READY: 'READY',
  LOCKING: 'LOCKING',
  LOCKED: 'LOCKED',
  UNLOCKING: 'UNLOCKING',
  FAULT: 'FAULT',
  TESTING: 'TESTING',
};

const LOG_LEVELS = {
  INFO: 'INFO',
  WARN: 'WARN',
  ERROR: 'ERROR',
};

// 기본 서버 설정
const DEFAULT_SERVER_CONFIG = {
  ip: '192.168.219.111',
  port: '8080',
};

// localStorage에서 저장된 설정 불러오기
const getSavedServerConfig = () => {
  try {
    const saved = localStorage.getItem('lga_server_config');
    if (saved) {
      return JSON.parse(saved);
    }
  } catch (e) {
    console.error('Failed to load server config:', e);
  }
  return DEFAULT_SERVER_CONFIG;
};

const App = () => {
  // --- Server Configuration ---
  const [serverConfig, setServerConfig] = useState(getSavedServerConfig);
  const [showSettings, setShowSettings] = useState(false);
  const [tempServerConfig, setTempServerConfig] = useState(getSavedServerConfig);

  // --- State Management ---
  const [systemState, setSystemState] = useState(STATES.IDLE);
  const [inputs, setInputs] = useState({
    PROBER_READY: false,
    PC_REQUEST: false,
  });
  const [outputs, setOutputs] = useState({
    WMB_FIX_OK: false,
    LOCKED: false,
    UNLOCKED: true,
    FAULT: false,
  });
  const [logs, setLogs] = useState([]);
  const [progress, setProgress] = useState(0);
  const [isZUp, setIsZUp] = useState(false);
  const [isRxActive, setIsRxActive] = useState(false);
  const [isTxActive, setIsTxActive] = useState(false);
  const [isLogOpen, setIsLogOpen] = useState(true);
  const [isConnected, setIsConnected] = useState(false);

  // 로그 필터링 및 검색
  const [logSearch, setLogSearch] = useState('');
  const [logFilter, setLogFilter] = useState('ALL'); // ALL, INFO, WARN, ERROR
  const [showLogTools, setShowLogTools] = useState(false);

  const wsRef = useRef(null);
  const reconnectTimeoutRef = useRef(null);
  const lastBackupDateRef = useRef(new Date().toDateString());

  // WebSocket URL 생성
  const getWsUrl = () => `ws://${serverConfig.ip}:${serverConfig.port}`;

  // 서버 설정 저장
  const saveServerConfig = () => {
    try {
      localStorage.setItem('lga_server_config', JSON.stringify(tempServerConfig));
      setServerConfig(tempServerConfig);
      setShowSettings(false);
      addLog(`[Config] Server settings saved: ${tempServerConfig.ip}:${tempServerConfig.port}`, LOG_LEVELS.INFO);

      // 연결 끊고 새 설정으로 재연결
      if (wsRef.current) {
        wsRef.current.close();
      }
    } catch (e) {
      addLog(`[Config] Failed to save settings: ${e.message}`, LOG_LEVELS.ERROR);
    }
  };

  // 설정 초기화
  const resetServerConfig = () => {
    setTempServerConfig(DEFAULT_SERVER_CONFIG);
  };

  // 현재 클라이언트 IP 주소 (이 PC의 IP)
  const [clientIP, setClientIP] = useState('');
  const [showDiagnosticModal, setShowDiagnosticModal] = useState(false);
  const [diagnosticPort, setDiagnosticPort] = useState('5174'); // 기본 Vite 포트

  // 클라이언트 IP 감지
  useEffect(() => {
    // WebRTC를 사용한 로컬 IP 감지 (best effort)
    const detectLocalIP = async () => {
      try {
        const pc = new RTCPeerConnection({ iceServers: [] });
        pc.createDataChannel('');
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);

        await new Promise((resolve) => {
          pc.onicecandidate = (e) => {
            if (!e.candidate) {
              resolve();
              return;
            }
            const ipMatch = e.candidate.candidate.match(/(\d{1,3}\.){3}\d{1,3}/);
            if (ipMatch && !ipMatch[0].startsWith('127.')) {
              setClientIP(ipMatch[0]);
            }
          };
          setTimeout(resolve, 1000);
        });
        pc.close();
      } catch (e) {
        console.log('Could not detect IP:', e);
      }
    };
    detectLocalIP();
  }, []);

  // Windows 진단 스크립트 생성
  const generateWindowsDiagnostic = (targetIP, targetPort) => {
    return `@echo off
chcp 65001 >nul
echo ============================================
echo   LGA Control System - Diagnostic Tool
echo   For Windows (CMD/PowerShell)
echo ============================================
echo.
echo Target: ${targetIP}:${targetPort}
echo Time: %date% %time%
echo.

echo [1/4] Testing network connectivity...
ping -n 1 ${targetIP} >nul 2>&1
if %errorlevel%==0 (
    echo     [OK] Host ${targetIP} is reachable
) else (
    echo     [FAIL] Cannot reach ${targetIP}
    echo     Please check network configuration
    goto :end
)

echo.
echo [2/4] Testing port ${targetPort}...
powershell -Command "(New-Object Net.Sockets.TcpClient).Connect('${targetIP}', ${targetPort})" 2>nul
if %errorlevel%==0 (
    echo     [OK] Port ${targetPort} is open
) else (
    echo     [WARN] Port ${targetPort} might be closed or filtered
)

echo.
echo [3/4] Testing HTTP connection...
powershell -Command "try { $r = Invoke-WebRequest -Uri 'http://${targetIP}:${targetPort}' -TimeoutSec 5 -UseBasicParsing; Write-Host '    [OK] HTTP response received (Status:' $r.StatusCode ')' } catch { Write-Host '    [WARN] HTTP test failed:' $_.Exception.Message }"

echo.
echo [4/4] Testing WebSocket endpoint...
powershell -Command "$ws = New-Object System.Net.WebSockets.ClientWebSocket; $ct = New-Object System.Threading.CancellationToken; try { $task = $ws.ConnectAsync([Uri]'ws://${targetIP}:${targetPort}', $ct); if($task.Wait(5000)) { if($ws.State -eq 'Open') { Write-Host '    [OK] WebSocket connection successful' } else { Write-Host '    [WARN] WebSocket state:' $ws.State } } else { Write-Host '    [WARN] WebSocket connection timeout' } } catch { Write-Host '    [WARN] WebSocket test failed:' $_.Exception.Message } finally { if($ws) { $ws.Dispose() } }"

echo.
echo ============================================
echo Diagnostic Complete
echo ============================================

:end
echo.
pause
`;
  };

  // Linux 진단 스크립트 생성
  const generateLinuxDiagnostic = (targetIP, targetPort) => {
    return `#!/bin/bash
# ============================================
#   LGA Control System - Diagnostic Tool
#   For Linux/macOS (Bash)
# ============================================

TARGET_IP="${targetIP}"
TARGET_PORT="${targetPort}"

echo "============================================"
echo "  LGA Control System - Diagnostic Tool"
echo "  For Linux/macOS"
echo "============================================"
echo ""
echo "Target: \${TARGET_IP}:\${TARGET_PORT}"
echo "Time: $(date)"
echo ""

# Color codes
RED='\\033[0;31m'
GREEN='\\033[0;32m'
YELLOW='\\033[1;33m'
NC='\\033[0m' # No Color

echo "[1/5] Testing network connectivity..."
if ping -c 1 -W 2 "\${TARGET_IP}" &> /dev/null; then
    echo -e "    \${GREEN}[OK]\${NC} Host \${TARGET_IP} is reachable"
else
    echo -e "    \${RED}[FAIL]\${NC} Cannot reach \${TARGET_IP}"
    echo "    Please check network configuration"
    exit 1
fi

echo ""
echo "[2/5] Testing port \${TARGET_PORT}..."
if command -v nc &> /dev/null; then
    if nc -z -w 3 "\${TARGET_IP}" "\${TARGET_PORT}" 2>/dev/null; then
        echo -e "    \${GREEN}[OK]\${NC} Port \${TARGET_PORT} is open"
    else
        echo -e "    \${YELLOW}[WARN]\${NC} Port \${TARGET_PORT} might be closed or filtered"
    fi
elif command -v timeout &> /dev/null; then
    if timeout 3 bash -c "echo > /dev/tcp/\${TARGET_IP}/\${TARGET_PORT}" 2>/dev/null; then
        echo -e "    \${GREEN}[OK]\${NC} Port \${TARGET_PORT} is open"
    else
        echo -e "    \${YELLOW}[WARN]\${NC} Port \${TARGET_PORT} might be closed or filtered"
    fi
else
    echo -e "    \${YELLOW}[SKIP]\${NC} nc or timeout not available"
fi

echo ""
echo "[3/5] Testing HTTP connection..."
if command -v curl &> /dev/null; then
    HTTP_CODE=$(curl -s -o /dev/null -w "%{http_code}" --connect-timeout 5 "http://\${TARGET_IP}:\${TARGET_PORT}" 2>/dev/null)
    if [ "\$HTTP_CODE" != "000" ]; then
        echo -e "    \${GREEN}[OK]\${NC} HTTP response received (Status: \${HTTP_CODE})"
    else
        echo -e "    \${YELLOW}[WARN]\${NC} HTTP connection failed"
    fi
elif command -v wget &> /dev/null; then
    if wget -q --spider --timeout=5 "http://\${TARGET_IP}:\${TARGET_PORT}" 2>/dev/null; then
        echo -e "    \${GREEN}[OK]\${NC} HTTP response received"
    else
        echo -e "    \${YELLOW}[WARN]\${NC} HTTP connection failed"
    fi
else
    echo -e "    \${YELLOW}[SKIP]\${NC} curl or wget not available"
fi

echo ""
echo "[4/5] Testing WebSocket endpoint..."
if command -v websocat &> /dev/null; then
    if echo '{"action":"ping"}' | timeout 5 websocat -n "ws://\${TARGET_IP}:\${TARGET_PORT}" 2>/dev/null; then
        echo -e "    \${GREEN}[OK]\${NC} WebSocket connection successful"
    else
        echo -e "    \${YELLOW}[WARN]\${NC} WebSocket test failed (install websocat for accurate test)"
    fi
else
    echo -e "    \${YELLOW}[INFO]\${NC} websocat not installed - using basic socket test"
    if command -v python3 &> /dev/null; then
        python3 -c "
import socket
import sys
try:
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.settimeout(5)
    s.connect(('\${TARGET_IP}', \${TARGET_PORT}))
    # Send WebSocket upgrade request
    req = 'GET / HTTP/1.1\\r\\nHost: \${TARGET_IP}:\${TARGET_PORT}\\r\\nUpgrade: websocket\\r\\nConnection: Upgrade\\r\\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\\r\\nSec-WebSocket-Version: 13\\r\\n\\r\\n'
    s.send(req.encode())
    response = s.recv(1024).decode()
    if '101' in response or 'Switching' in response:
        print('    \\033[0;32m[OK]\\033[0m WebSocket upgrade successful')
    else:
        print('    \\033[1;33m[WARN]\\033[0m Server responded but WebSocket upgrade may have failed')
    s.close()
except Exception as e:
    print(f'    \\033[1;33m[WARN]\\033[0m Socket test failed: {e}')
" 2>/dev/null
    elif command -v python &> /dev/null; then
        echo -e "    \${YELLOW}[SKIP]\${NC} Python3 not available for WebSocket test"
    fi
fi

echo ""
echo "[5/5] System information..."
echo "    Hostname: $(hostname)"
echo "    Local IP: $(hostname -I 2>/dev/null | awk '{print \$1}' || echo 'N/A')"
echo "    OS: $(uname -s) $(uname -r)"

echo ""
echo "============================================"
echo "Diagnostic Complete"
echo "============================================"
`;
  };

  // 파일 다운로드 함수
  const downloadDiagnosticFile = (content, filename) => {
    const blob = new Blob([content], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    addLog(`[Diagnostic] Downloaded: ${filename}`, LOG_LEVELS.INFO);
  };

  // 다운로드 핸들러
  const handleDownloadWindows = () => {
    const ip = clientIP || 'YOUR_IP_HERE';
    const script = generateWindowsDiagnostic(ip, diagnosticPort);
    downloadDiagnosticFile(script, 'lga_diagnostic.bat');
  };

  const handleDownloadLinux = () => {
    const ip = clientIP || 'YOUR_IP_HERE';
    const script = generateLinuxDiagnostic(ip, diagnosticPort);
    downloadDiagnosticFile(script, 'lga_diagnostic.sh');
  };

  // --- WebSocket 연결 ---
  useEffect(() => {
    const wsUrl = getWsUrl();

    const connect = () => {
      try {
        addLog(`[Network] Connecting to ${wsUrl}...`, LOG_LEVELS.INFO);
        wsRef.current = new WebSocket(wsUrl);

        wsRef.current.onopen = () => {
          setIsConnected(true);
          addLog(`[Network] Connected to ${serverConfig.ip}:${serverConfig.port}`, LOG_LEVELS.INFO);
        };

        wsRef.current.onclose = () => {
          setIsConnected(false);
          addLog('[Network] Disconnected from server', LOG_LEVELS.WARN);
          // 3초 후 재연결 시도
          reconnectTimeoutRef.current = setTimeout(connect, 3000);
        };

        wsRef.current.onerror = () => {
          addLog('[Network] Connection error', LOG_LEVELS.ERROR);
        };

        wsRef.current.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data);
            handleServerMessage(data);
          } catch (e) {
            console.error('Failed to parse message:', e);
          }
        };
      } catch (e) {
        console.error('WebSocket connection failed:', e);
        reconnectTimeoutRef.current = setTimeout(connect, 3000);
      }
    };

    connect();

    return () => {
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
      if (wsRef.current) {
        wsRef.current.close();
      }
    };
  }, [serverConfig]);

  // --- 서버 메시지 처리 ---
  const handleServerMessage = (data) => {
    setIsRxActive(true);
    setTimeout(() => setIsRxActive(false), 200);

    if (data.type === 'state') {
      const s = data.data;
      setSystemState(s.state);
      setInputs(s.inputs);
      setOutputs(s.outputs);
      setIsZUp(s.isZUp);
      setProgress(s.progress);
    } else if (data.type === 'log') {
      setLogs(prev => [{
        id: Date.now(),
        time: data.time,
        message: data.message,
        level: data.level
      }, ...prev].slice(0, 100));
    }
  };

  // --- 명령 전송 ---
  const sendCommand = (action, payload = {}) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ action, ...payload }));
      setIsTxActive(true);
      setTimeout(() => setIsTxActive(false), 200);
    } else {
      addLog('[Network] Not connected to server', LOG_LEVELS.ERROR);
    }
  };

  // --- Helpers ---
  const addLog = (message, level = LOG_LEVELS.INFO) => {
    const now = new Date();
    const timestamp = now.toLocaleTimeString();
    const dateStr = now.toDateString();
    const fullTimestamp = now.toISOString();

    const newLog = { id: Date.now(), time: timestamp, fullTime: fullTimestamp, message, level };

    setLogs(prev => {
      const updated = [newLog, ...prev].slice(0, 500); // 500개까지 저장

      // 일별 자동 백업 체크
      if (dateStr !== lastBackupDateRef.current) {
        // 날짜가 바뀌면 이전 날짜 로그 자동 백업
        autoBackupLogs(prev, lastBackupDateRef.current);
        lastBackupDateRef.current = dateStr;
      }

      // localStorage에 저장 (실시간 백업)
      try {
        const today = now.toISOString().slice(0, 10);
        const storageKey = `lga_logs_${today}`;
        const existingLogs = JSON.parse(localStorage.getItem(storageKey) || '[]');
        existingLogs.unshift(newLog);
        localStorage.setItem(storageKey, JSON.stringify(existingLogs.slice(0, 1000)));
      } catch (e) {
        console.error('Failed to save log to localStorage:', e);
      }

      return updated;
    });

    setIsRxActive(true);
    setTimeout(() => setIsRxActive(false), 200);
  };

  // 일별 자동 백업
  const autoBackupLogs = (logsToBackup, dateStr) => {
    if (logsToBackup.length === 0) return;

    const logText = `=== LGA Control System Log Backup ===\nDate: ${dateStr}\nExported: ${new Date().toISOString()}\n${'='.repeat(40)}\n\n` +
      logsToBackup.map(l => `[${l.fullTime || l.time}] [${l.level}] ${l.message}`).join('\n');

    const blob = new Blob([logText], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lga_logs_${dateStr.replace(/\s/g, '_')}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveLogs = () => {
    if (logs.length === 0) {
      alert("저장할 로그가 없습니다.");
      return;
    }
    const logText = `=== LGA Control System Logs ===\nExported: ${new Date().toISOString()}\nTotal: ${logs.length} entries\n${'='.repeat(40)}\n\n` +
      logs.map(l => `[${l.fullTime || l.time}] [${l.level}] ${l.message}`).join('\n');
    const blob = new Blob([logText], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `system_logs_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // 로그 파일 불러오기
  const handleLoadLogs = (event) => {
    const file = event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      const content = e.target.result;
      const lines = content.split('\n').filter(line => line.startsWith('['));

      const loadedLogs = lines.map((line, idx) => {
        const match = line.match(/\[(.*?)\]\s*\[(.*?)\]\s*(.*)/);
        if (match) {
          return {
            id: Date.now() + idx,
            time: match[1],
            fullTime: match[1],
            level: match[2],
            message: match[3]
          };
        }
        return null;
      }).filter(Boolean);

      if (loadedLogs.length > 0) {
        setLogs(prev => [...loadedLogs, ...prev].slice(0, 500));
        addLog(`[System] Loaded ${loadedLogs.length} logs from file: ${file.name}`, LOG_LEVELS.INFO);
      }
    };
    reader.readAsText(file);
    event.target.value = ''; // 같은 파일 다시 선택 가능하게
  };

  // 저장된 로그 불러오기 (localStorage)
  const loadStoredLogs = (dateStr) => {
    try {
      const storageKey = `lga_logs_${dateStr}`;
      const storedLogs = JSON.parse(localStorage.getItem(storageKey) || '[]');
      if (storedLogs.length > 0) {
        setLogs(prev => [...storedLogs, ...prev].slice(0, 500));
        addLog(`[System] Loaded ${storedLogs.length} logs from ${dateStr}`, LOG_LEVELS.INFO);
      } else {
        addLog(`[System] No logs found for ${dateStr}`, LOG_LEVELS.WARN);
      }
    } catch (e) {
      addLog(`[System] Failed to load stored logs: ${e.message}`, LOG_LEVELS.ERROR);
    }
  };

  // 필터링된 로그
  const filteredLogs = logs.filter(log => {
    const matchesSearch = logSearch === '' ||
      log.message.toLowerCase().includes(logSearch.toLowerCase()) ||
      log.time.includes(logSearch);
    const matchesFilter = logFilter === 'ALL' || log.level === logFilter;
    return matchesSearch && matchesFilter;
  });

  // --- 버튼 핸들러 (서버로 명령 전송) ---
  const toggleProberReady = () => sendCommand('TOGGLE_READY');
  const sendRequestPulse = () => sendCommand('REQUEST_PULSE');
  const toggleZUp = () => sendCommand('TOGGLE_ZUP');
  const triggerFault = (reason) => sendCommand('TRIGGER_FAULT', { reason });
  const resetSystem = () => sendCommand('RESET');

  // --- UI Components ---
  const StatusBadge = ({ label, active, color = "bg-green-500", offColor = "bg-gray-700", blink = false }) => (
    <div className={`flex items-center justify-between p-3 rounded-lg transition-colors duration-300 ${active ? 'bg-gray-800 border border-gray-600' : 'bg-gray-900 border border-gray-800'}`}>
      <span className="text-xs font-mono text-gray-400">{label}</span>
      <div className="flex items-center gap-3">
        <span className={`text-[10px] font-bold font-mono tracking-wider ${active ? 'text-gray-200' : 'text-gray-600'}`}>
          {active ? 'HIGH' : 'LOW'}
        </span>
        <div className={`w-3 h-3 rounded-full shadow-lg transition-all duration-200 ${active
          ? `${color} shadow-[0_0_8px_rgba(255,255,255,0.5)] ${blink ? 'animate-pulse scale-110' : ''}`
          : offColor
          }`}></div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-gray-950 text-gray-100 font-sans p-4 md:p-8 flex flex-col gap-6">

      {/* Header */}
      <header className="flex flex-col md:flex-row justify-between items-start md:items-center border-b border-gray-800 pb-4">
        <div>
          <h1 className="text-2xl font-bold text-blue-400 flex items-center gap-2">
            <Cpu className="w-6 h-6" />
            프로브카드 통합 제어 시스템
          </h1>
          <p className="text-gray-500 text-sm mt-1">
            LGA Control System - {serverConfig.ip}:{serverConfig.port}
          </p>
        </div>
        <div className="flex items-center gap-3 mt-4 md:mt-0">
          {/* 진단 도구 다운로드 버튼 */}
          <button
            onClick={() => setShowDiagnosticModal(true)}
            className="p-2 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-400 hover:text-white border border-gray-700 transition"
            title="Diagnostic Tools"
          >
            <Terminal className="w-4 h-4" />
          </button>

          {/* 설정 버튼 */}
          <button
            onClick={() => { setTempServerConfig(serverConfig); setShowSettings(true); }}
            className="p-2 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-400 hover:text-white border border-gray-700 transition"
            title="Server Settings"
          >
            <Settings className="w-4 h-4" />
          </button>

          {/* 연결 상태 표시 */}
          <div className={`px-3 py-1.5 rounded-full text-xs font-bold flex items-center gap-2 ${
            isConnected
              ? 'bg-green-900/50 text-green-300 border border-green-700'
              : 'bg-red-900/50 text-red-300 border border-red-700'
          }`}>
            {isConnected ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
            {isConnected ? 'ONLINE' : 'OFFLINE'}
          </div>

          <div className={`px-4 py-1.5 rounded-full text-xs font-bold shadow-lg flex items-center gap-2 transition-colors ${systemState === STATES.FAULT ? 'bg-red-900/80 text-red-200 border border-red-700' :
            systemState === STATES.TESTING ? 'bg-green-900/80 text-green-200 border border-green-700' :
              'bg-blue-900/80 text-blue-200 border border-blue-700'
            }`}>
            <Activity className="w-3 h-3" />
            STATUS: {systemState}
          </div>
          <button onClick={resetSystem} className="flex items-center gap-1 px-3 py-1.5 bg-gray-800 hover:bg-gray-700 rounded text-xs text-gray-300 transition border border-gray-700 hover:border-gray-600">
            <RotateCcw className="w-3 h-3" /> Reset
          </button>
        </div>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

        {/* Left Column: Visual Architecture & Animation */}
        <div className="lg:col-span-2 flex flex-col gap-6">

          {/* Main Visualization Panel */}
          <div className="bg-gray-900 rounded-xl p-6 border border-gray-800 shadow-xl relative overflow-hidden">
            <h2 className="text-sm text-gray-400 font-bold mb-6 flex items-center gap-2">
              <Layers className="w-4 h-4" /> SYSTEM ARCHITECTURE & STATUS
              <span className="ml-auto text-xs text-gray-600">Server: 192.168.219.111:8080</span>
            </h2>

            {/* Layer Stack */}
            <div className="flex flex-col gap-2 relative z-10 max-w-md mx-auto">

              {/* TOP: Mainframe */}
              <div className="p-4 bg-slate-800 rounded border border-slate-700 text-center relative transition-all">
                <span className="text-xs text-slate-400 absolute top-1 left-2">[TOP]</span>
                <div className="font-bold text-slate-200">Tester Mainframe</div>
                <div className="text-xs text-slate-500">AC 208V Power / Control Unit</div>
                <div className="absolute right-2 top-1/2 -translate-y-1/2">
                  <Server className="w-5 h-5 text-slate-500" />
                </div>
              </div>

              {/* Arrow */}
              <div className="flex justify-center h-4"><ArrowDown className="w-4 h-4 text-gray-600" /></div>

              {/* MID: Test Head */}
              <div className="p-4 bg-slate-800 rounded border border-slate-700 text-center relative">
                <span className="text-xs text-slate-400 absolute top-1 left-2">[MID]</span>
                <div className="font-bold text-slate-200">Test Head</div>
                <div className="text-xs text-slate-500">DPS / Unit / INF Boards</div>
              </div>

              {/* Arrow */}
              <div className="flex justify-center h-4"><ArrowDown className="w-4 h-4 text-gray-600" /></div>

              {/* LINK: TIU (Dynamic) - 세부 구조 */}
              <div className={`p-4 rounded border-2 text-center relative transition-all duration-500 ${outputs.LOCKED
                ? 'bg-blue-900/30 border-blue-500 shadow-[0_0_15px_rgba(59,130,246,0.5)]'
                : 'bg-gray-800 border-gray-700'
                }`}>
                <span className="text-xs text-gray-400 absolute top-1 left-2">[LINK]</span>

                {/* Probe Card Connection 상태 알림 */}
                <div className={`absolute top-1 right-2 flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold transition-all duration-300 ${
                  outputs.LOCKED
                    ? 'bg-green-500/20 text-green-400 border border-green-500/50'
                    : 'bg-red-500/20 text-red-400 border border-red-500/50'
                }`}>
                  <div className={`w-1.5 h-1.5 rounded-full ${outputs.LOCKED ? 'bg-green-400 animate-pulse' : 'bg-red-400'}`}></div>
                  {outputs.LOCKED ? 'Probe Card Connected' : 'Probe Card Not Connected'}
                </div>

                <div className="font-bold text-gray-200 flex items-center justify-center gap-2 mb-3 mt-4">
                  TIU (WMB Interface)
                  {outputs.LOCKED ? <Lock className="w-4 h-4 text-blue-400" /> : <Unlock className="w-4 h-4 text-gray-500" />}
                </div>

                {/* TIU 내부 구조 */}
                <div className="bg-gray-900/50 rounded p-3 space-y-2">
                  {/* Bridge Lock - 상판 고정 */}
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className={`w-6 h-3 rounded transition-all duration-500 flex items-center ${
                        progress >= 50 || outputs.LOCKED
                          ? 'bg-orange-500 justify-end pr-0.5'
                          : 'bg-gray-600 justify-start pl-0.5'
                      }`}>
                        <div className="w-2 h-2 bg-white rounded-sm"></div>
                      </div>
                      <span className="text-[10px] text-gray-400">Bridge</span>
                    </div>
                    <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                      progress >= 50 || outputs.LOCKED
                        ? 'bg-orange-500/20 text-orange-400'
                        : 'bg-gray-700 text-gray-500'
                    }`}>
                      {progress >= 50 || outputs.LOCKED ? 'LOCKED' : 'OPEN'}
                    </span>
                  </div>

                  {/* Latch Lock - LGA 컨택 */}
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className={`w-6 h-3 rounded transition-all duration-500 flex items-center ${
                        outputs.LOCKED
                          ? 'bg-cyan-500 justify-end pr-0.5'
                          : 'bg-gray-600 justify-start pl-0.5'
                      }`}>
                        <div className="w-2 h-2 bg-white rounded-sm"></div>
                      </div>
                      <span className="text-[10px] text-gray-400">Latch</span>
                    </div>
                    <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                      outputs.LOCKED
                        ? 'bg-cyan-500/20 text-cyan-400'
                        : 'bg-gray-700 text-gray-500'
                    }`}>
                      {outputs.LOCKED ? 'CONTACT' : 'OPEN'}
                    </span>
                  </div>

                  {/* LGA Connector 시각화 */}
                  <div className="mt-2 pt-2 border-t border-gray-700">
                    <div className="flex items-center justify-center gap-1">
                      {[...Array(8)].map((_, i) => (
                        <div
                          key={i}
                          className={`w-2 h-4 rounded-sm transition-all duration-300 ${
                            outputs.LOCKED
                              ? 'bg-cyan-400 shadow-[0_0_4px_#22d3ee]'
                              : 'bg-gray-600'
                          }`}
                          style={{ transitionDelay: `${i * 50}ms` }}
                        ></div>
                      ))}
                    </div>
                    <div className="text-[9px] text-gray-500 mt-1">LGA Connector Pins</div>
                  </div>
                </div>

                {/* Mechanical Progress Bar */}
                {(systemState === STATES.LOCKING || systemState === STATES.UNLOCKING) && (
                  <div className="w-full bg-gray-700 h-1.5 mt-3 rounded-full overflow-hidden">
                    <div
                      className="bg-blue-500 h-full transition-all duration-200"
                      style={{ width: `${progress}%` }}
                    ></div>
                  </div>
                )}

                {/* 동작 단계 표시 */}
                {(systemState === STATES.LOCKING || systemState === STATES.UNLOCKING) && (
                  <div className="text-[10px] text-gray-400 mt-2">
                    {systemState === STATES.LOCKING ? (
                      progress < 50 ? '1. Bridge Locking...' : '2. Latch Contacting...'
                    ) : (
                      progress > 50 ? '1. Latch Releasing...' : '2. Bridge Unlocking...'
                    )}
                  </div>
                )}
              </div>

              {/* CORE: Probe Card - 동적 시각화 */}
              <div className={`p-4 rounded-lg border-2 text-center transition-all duration-500 mt-1 relative overflow-hidden ${
                outputs.LOCKED
                  ? 'bg-indigo-900/30 border-indigo-500 shadow-[0_0_20px_rgba(99,102,241,0.3)]'
                  : systemState === STATES.LOCKING || systemState === STATES.UNLOCKING
                    ? 'bg-yellow-900/20 border-yellow-500/50'
                    : 'bg-gray-800/50 border-gray-700 border-dashed'
                }`}>

                {/* 상태 표시 배지 */}
                <div className={`absolute top-1 right-1 px-2 py-0.5 rounded text-[9px] font-bold ${
                  outputs.LOCKED
                    ? 'bg-green-500/20 text-green-400'
                    : systemState === STATES.LOCKING
                      ? 'bg-yellow-500/20 text-yellow-400 animate-pulse'
                      : systemState === STATES.UNLOCKING
                        ? 'bg-orange-500/20 text-orange-400 animate-pulse'
                        : 'bg-gray-700/50 text-gray-500'
                }`}>
                  {outputs.LOCKED ? 'SEATED' : systemState === STATES.LOCKING ? 'SEATING...' : systemState === STATES.UNLOCKING ? 'RELEASING...' : 'STANDBY'}
                </div>

                {/* Probe Card 본체 */}
                <div className="relative">
                  {/* PCB 기판 표현 */}
                  <div className={`mx-auto w-32 h-8 rounded transition-all duration-300 ${
                    outputs.LOCKED ? 'bg-gradient-to-b from-green-800 to-green-900' : 'bg-gradient-to-b from-gray-700 to-gray-800'
                  }`}>
                    {/* 회로 패턴 */}
                    <div className="flex justify-center items-center h-full gap-1">
                      {[...Array(6)].map((_, i) => (
                        <div key={i} className={`w-1 h-4 rounded-sm transition-all duration-300 ${
                          outputs.LOCKED ? 'bg-green-400/60' : 'bg-gray-600'
                        }`} style={{ transitionDelay: `${i * 30}ms` }}></div>
                      ))}
                    </div>
                  </div>

                  {/* Probe Needle 배열 */}
                  <div className="flex justify-center gap-0.5 mt-1">
                    {[...Array(16)].map((_, i) => (
                      <div
                        key={i}
                        className={`w-1 transition-all duration-500 rounded-b ${
                          outputs.LOCKED
                            ? 'h-4 bg-gradient-to-b from-cyan-400 to-cyan-600 shadow-[0_2px_4px_rgba(34,211,238,0.5)]'
                            : isZUp
                              ? 'h-3 bg-gradient-to-b from-yellow-400 to-yellow-600'
                              : 'h-2 bg-gray-500'
                        }`}
                        style={{
                          transitionDelay: `${Math.abs(i - 7.5) * 30}ms`,
                          transform: outputs.LOCKED ? 'scaleY(1)' : 'scaleY(0.7)'
                        }}
                      ></div>
                    ))}
                  </div>

                  {/* Contact 상태 표시 (Z-Up 시) */}
                  {isZUp && outputs.LOCKED && (
                    <div className="absolute -bottom-1 left-1/2 -translate-x-1/2 flex gap-0.5">
                      {[...Array(16)].map((_, i) => (
                        <div
                          key={i}
                          className="w-1 h-1 bg-green-400 rounded-full animate-ping"
                          style={{ animationDelay: `${i * 50}ms`, animationDuration: '1s' }}
                        ></div>
                      ))}
                    </div>
                  )}
                </div>

                {/* 라벨 */}
                <div className="mt-3 flex items-center justify-center gap-2">
                  <span className={`text-sm font-semibold transition-colors ${outputs.LOCKED ? 'text-indigo-300' : 'text-gray-400'}`}>
                    Probe Card
                  </span>
                  {outputs.LOCKED && (
                    <span className="text-[10px] bg-indigo-500/30 text-indigo-300 px-1.5 py-0.5 rounded">
                      {isZUp ? 'TESTING' : 'READY'}
                    </span>
                  )}
                </div>

                {/* 핀 개수 정보 */}
                <div className="text-[9px] text-gray-500 mt-1">
                  {outputs.LOCKED
                    ? `16 Pins Active • Contact Force: ${isZUp ? 'Applied' : 'Standby'}`
                    : '16 Pins • Awaiting Lock'
                  }
                </div>

                {/* 연결 상태 시 상단 커넥터 표시 */}
                {outputs.LOCKED && (
                  <div className="absolute -top-2 left-1/2 -translate-x-1/2 flex gap-1">
                    {[...Array(5)].map((_, i) => (
                      <div
                        key={i}
                        className="w-1.5 h-3 bg-cyan-400 rounded-t shadow-[0_0_6px_#22d3ee]"
                        style={{ animationDelay: `${i * 100}ms` }}
                      ></div>
                    ))}
                  </div>
                )}
              </div>

              {/* BASE: Prober (Dynamic Z-Axis) */}
              <div className={`p-6 mt-4 rounded-t-xl border-t-4 text-center relative transition-transform duration-700 ${isZUp
                ? '-translate-y-4 bg-green-900/20 border-green-500'
                : 'translate-y-0 bg-gray-800 border-gray-600'
                }`}>
                <span className="text-xs text-gray-500 absolute top-1 left-2">[BASE]</span>
                <div className="font-bold text-gray-200">Wafer Prober</div>
                <div className="text-xs text-gray-500">{isZUp ? "CONTACT ACTIVE (Z-Axis Up)" : "Standby (Z-Axis Down)"}</div>

                {/* Z-Axis Animation Indicator */}
                <div className={`absolute -top-6 left-1/2 -translate-x-1/2 transition-opacity duration-300 ${isZUp ? 'opacity-100' : 'opacity-0'}`}>
                  <ArrowUp className="w-6 h-6 text-green-500 animate-bounce" />
                </div>
              </div>

            </div>
          </div>

          {/* I/O Interface Monitor */}
          <div className="bg-gray-900 rounded-xl p-6 border border-gray-800">
            <h2 className="text-sm text-gray-400 font-bold mb-4 flex items-center gap-2">
              <Activity className="w-4 h-4" /> D-SUB 25 INTERFACE MONITOR
            </h2>
            <div className="grid grid-cols-2 gap-8">
              {/* Inputs */}
              <div>
                <h3 className="text-xs text-gray-500 mb-2 uppercase tracking-wider flex items-center gap-2">
                  Inputs <span className="text-[10px] text-gray-600">(From Prober)</span>
                </h3>
                <div className="space-y-2">
                  <StatusBadge label="PIN 3: PROBER_READY_FOR_LOCK" active={inputs.PROBER_READY} color="bg-green-500" />
                  <StatusBadge label="PIN 4: PC_REQUEST (Pulse)" active={inputs.PC_REQUEST} color="bg-yellow-400" blink={true} />
                </div>
              </div>

              {/* Outputs */}
              <div>
                <h3 className="text-xs text-gray-500 mb-2 uppercase tracking-wider flex items-center gap-2">
                  Outputs <span className="text-[10px] text-gray-600">(To Prober)</span>
                </h3>
                <div className="space-y-2">
                  <StatusBadge label="PIN 7: WMB_FIX_OK" active={outputs.WMB_FIX_OK} color="bg-blue-500" />
                  <StatusBadge label="PIN 8: PROBECARD_LOCKED" active={outputs.LOCKED} color="bg-blue-500" />
                  <StatusBadge label="PIN 9: PROBECARD_UNLOCKED" active={outputs.UNLOCKED} color="bg-gray-400" offColor="bg-gray-900" />
                  <StatusBadge label="PIN 10: PROBECARD_LOCK_FAULT" active={outputs.FAULT} color="bg-red-500" blink={true} />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Controls & Logs */}
        <div className="flex flex-col gap-6">

          {/* Prober Control Panel */}
          <div className="bg-slate-900 rounded-xl p-6 border border-slate-700">
            <h2 className="text-sm text-slate-300 font-bold mb-4 flex items-center gap-2">
              <Power className="w-4 h-4" /> PROBER CONTROLS (REMOTE)
            </h2>

            <div className="flex flex-col gap-3">
              <button
                onClick={toggleProberReady}
                disabled={!isConnected}
                className={`flex items-center justify-between p-3 rounded font-semibold transition-all ${inputs.PROBER_READY
                  ? 'bg-green-600 hover:bg-green-500 text-white shadow-lg shadow-green-900/50'
                  : 'bg-gray-700 hover:bg-gray-600 text-gray-300'
                  } disabled:opacity-50 disabled:cursor-not-allowed`}
              >
                <span className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4" /> 1. Prober {inputs.PROBER_READY ? 'Ready' : 'Busy'}
                </span>
                <div className={`w-2 h-2 rounded-full ${inputs.PROBER_READY ? 'bg-white' : 'bg-gray-500'}`}></div>
              </button>

              <button
                onClick={sendRequestPulse}
                disabled={!isConnected || !inputs.PROBER_READY || systemState === STATES.LOCKING || systemState === STATES.UNLOCKING}
                className="flex items-center justify-between p-3 rounded font-semibold bg-gray-700 hover:bg-gray-600 text-gray-300 disabled:opacity-50 disabled:cursor-not-allowed transition-all active:scale-95"
              >
                <span className="flex items-center gap-2">
                  {outputs.LOCKED ? <Unlock className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                  2. Send Lock/Unlock Request
                </span>
                <span className="flex items-center gap-1 text-[10px] bg-black/30 px-2 py-0.5 rounded text-gray-400">
                  <Zap className="w-3 h-3 text-yellow-500" /> PULSE
                </span>
              </button>

              <button
                onClick={toggleZUp}
                disabled={!isConnected || !outputs.LOCKED}
                className={`flex items-center justify-between p-3 rounded font-semibold transition-all ${isZUp
                  ? 'bg-green-700 hover:bg-green-600 text-white'
                  : 'bg-gray-700 hover:bg-gray-600 text-gray-300'
                  } disabled:opacity-50 disabled:cursor-not-allowed`}
              >
                <span className="flex items-center gap-2">
                  <ArrowUp className="w-4 h-4" /> 3. Z-Axis Contact
                </span>
              </button>

              <div className="h-px bg-gray-700 my-2"></div>

              <button
                onClick={() => triggerFault("Manual Sensor Mismatch Simulation")}
                disabled={!isConnected}
                className="flex items-center justify-center gap-2 p-3 rounded font-bold bg-red-900/50 hover:bg-red-900 text-red-400 border border-red-900 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <AlertTriangle className="w-4 h-4" /> Simulate FAULT (Fail-Safe)
              </button>
            </div>
          </div>

          {/* System Logs */}
          <div className={`bg-black rounded-xl border border-gray-800 flex flex-col transition-all duration-300 ${isLogOpen ? 'min-h-[300px] flex-1' : 'h-auto'}`}>
            {/* 로그 헤더 */}
            <div
              className="p-3 border-b border-gray-800 bg-gray-900/50 rounded-t-xl flex justify-between items-center cursor-pointer hover:bg-gray-900 transition"
              onClick={() => setIsLogOpen(!isLogOpen)}
            >
              <h2 className="text-xs text-gray-400 font-bold flex items-center gap-2">
                <FileText className="w-3 h-3" /> SYSTEM LOGS
                <span className="text-gray-600">({filteredLogs.length}/{logs.length})</span>
              </h2>
              <div className="flex items-center gap-2">
                {/* 도구 토글 */}
                <button
                  onClick={(e) => { e.stopPropagation(); setShowLogTools(!showLogTools); }}
                  className={`flex items-center gap-1 px-2 py-1 rounded text-[10px] border transition ${
                    showLogTools ? 'bg-blue-600 text-white border-blue-500' : 'bg-gray-800 hover:bg-gray-700 text-gray-400 border-gray-700'
                  }`}
                  title="Log Tools"
                >
                  <Filter className="w-3 h-3" />
                </button>

                <button
                  onClick={(e) => { e.stopPropagation(); setLogs([]); }}
                  className="flex items-center gap-1 px-2 py-1 bg-gray-800 hover:bg-gray-700 text-gray-400 hover:text-white rounded text-[10px] border border-gray-700 transition"
                  title="Clear Logs"
                >
                  <XCircle className="w-3 h-3" />
                </button>

                <button
                  onClick={(e) => { e.stopPropagation(); handleSaveLogs(); }}
                  className="flex items-center gap-1 px-2 py-1 bg-gray-800 hover:bg-gray-700 text-gray-400 hover:text-white rounded text-[10px] border border-gray-700 transition"
                  title="Download Logs"
                >
                  <Download className="w-3 h-3" />
                </button>

                {/* TX/RX LED */}
                <div className="flex items-center gap-2 ml-1">
                  <span className={`text-[10px] font-mono transition-colors ${isTxActive ? 'text-red-400 font-bold' : 'text-gray-600'}`}>TX</span>
                  <div className={`w-2 h-2 rounded-full transition-all duration-100 ${isTxActive ? 'bg-red-400 shadow-[0_0_8px_#f87171] scale-125' : 'bg-gray-800'}`}></div>
                </div>

                <div className="flex items-center gap-2">
                  <span className={`text-[10px] font-mono transition-colors ${isRxActive ? 'text-green-400 font-bold' : 'text-gray-600'}`}>RX</span>
                  <div className={`w-2 h-2 rounded-full transition-all duration-100 ${isRxActive ? 'bg-green-400 shadow-[0_0_8px_#4ade80] scale-125' : 'bg-gray-800'}`}></div>
                </div>

                {isLogOpen ? <ChevronUp className="w-4 h-4 text-gray-500" /> : <ChevronDown className="w-4 h-4 text-gray-500" />}
              </div>
            </div>

            {/* 로그 도구 패널 */}
            {isLogOpen && showLogTools && (
              <div className="p-2 border-b border-gray-800 bg-gray-900/30 space-y-2">
                {/* 검색 */}
                <div className="flex items-center gap-2">
                  <div className="flex-1 relative">
                    <Search className="w-3 h-3 absolute left-2 top-1/2 -translate-y-1/2 text-gray-500" />
                    <input
                      type="text"
                      placeholder="Search logs..."
                      value={logSearch}
                      onChange={(e) => setLogSearch(e.target.value)}
                      className="w-full bg-gray-800 border border-gray-700 rounded px-7 py-1 text-[10px] text-gray-200 placeholder-gray-500 focus:outline-none focus:border-blue-500"
                      onClick={(e) => e.stopPropagation()}
                    />
                    {logSearch && (
                      <button
                        onClick={(e) => { e.stopPropagation(); setLogSearch(''); }}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white"
                      >
                        <XCircle className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>

                {/* 필터 및 불러오기 */}
                <div className="flex items-center gap-2 flex-wrap">
                  {/* 레벨 필터 */}
                  <div className="flex items-center gap-1">
                    {['ALL', 'INFO', 'WARN', 'ERROR'].map(level => (
                      <button
                        key={level}
                        onClick={(e) => { e.stopPropagation(); setLogFilter(level); }}
                        className={`px-2 py-0.5 rounded text-[9px] font-mono transition ${
                          logFilter === level
                            ? level === 'ERROR' ? 'bg-red-600 text-white'
                              : level === 'WARN' ? 'bg-orange-600 text-white'
                              : level === 'INFO' ? 'bg-blue-600 text-white'
                              : 'bg-gray-600 text-white'
                            : 'bg-gray-800 text-gray-400 hover:bg-gray-700'
                        }`}
                      >
                        {level}
                      </button>
                    ))}
                  </div>

                  <div className="h-4 w-px bg-gray-700"></div>

                  {/* 파일 불러오기 */}
                  <label className="flex items-center gap-1 px-2 py-0.5 bg-gray-800 hover:bg-gray-700 text-gray-400 hover:text-white rounded text-[9px] border border-gray-700 cursor-pointer transition">
                    <Upload className="w-3 h-3" /> Load
                    <input
                      type="file"
                      accept=".txt,.log"
                      onChange={handleLoadLogs}
                      className="hidden"
                      onClick={(e) => e.stopPropagation()}
                    />
                  </label>

                  {/* 날짜별 불러오기 */}
                  <div className="flex items-center gap-1">
                    <Calendar className="w-3 h-3 text-gray-500" />
                    <input
                      type="date"
                      onChange={(e) => { e.stopPropagation(); if (e.target.value) loadStoredLogs(e.target.value); }}
                      className="bg-gray-800 border border-gray-700 rounded px-1 py-0.5 text-[9px] text-gray-400 focus:outline-none focus:border-blue-500"
                      onClick={(e) => e.stopPropagation()}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* 로그 내용 */}
            {isLogOpen ? (
              <div className="flex-1 p-3 overflow-y-auto font-mono text-xs space-y-1.5 custom-scrollbar max-h-[300px] lg:max-h-full bg-black/50">
                {filteredLogs.length === 0 && (
                  <div className="text-gray-600 italic text-center mt-10">
                    {logs.length === 0 ? 'Waiting for system events...' : 'No logs match the filter'}
                  </div>
                )}
                {filteredLogs.map((log) => (
                  <div key={log.id} className={`flex items-start gap-2 animate-fadeIn border-l-2 pl-2 py-0.5 ${log.level === LOG_LEVELS.ERROR ? 'border-red-500 bg-red-900/10' :
                    log.level === LOG_LEVELS.WARN ? 'border-orange-500 bg-orange-900/10' :
                      'border-transparent hover:border-gray-800'
                    }`}>
                    <span className="text-gray-600 whitespace-nowrap">[{log.time}]</span>
                    <span className="mt-0.5">
                      {log.level === LOG_LEVELS.ERROR ? <XCircle className="w-3 h-3 text-red-500" /> :
                        log.level === LOG_LEVELS.WARN ? <AlertCircle className="w-3 h-3 text-orange-500" /> :
                          <Info className="w-3 h-3 text-blue-500/50" />}
                    </span>
                    <span className={`flex-1 break-all ${log.level === LOG_LEVELS.ERROR ? 'text-red-400 font-bold' :
                      log.level === LOG_LEVELS.WARN ? 'text-orange-400 font-semibold' : 'text-blue-200'
                      }`}>
                      {/* 검색어 하이라이트 */}
                      {logSearch ? (
                        log.message.split(new RegExp(`(${logSearch})`, 'gi')).map((part, i) =>
                          part.toLowerCase() === logSearch.toLowerCase() ?
                            <span key={i} className="bg-yellow-500/30 text-yellow-300">{part}</span> : part
                        )
                      ) : log.message}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-3 bg-gray-950/50 rounded-b-xl border-t border-gray-900/50 font-mono text-xs text-gray-500 truncate h-10 flex items-center">
                {logs.length > 0 ? (
                  <div className="flex gap-2 w-full items-center">
                    <span className="text-gray-700">[{logs[0].time}]</span>
                    {logs[0].level === LOG_LEVELS.ERROR ? <XCircle className="w-3 h-3 text-red-500" /> :
                      logs[0].level === LOG_LEVELS.WARN ? <AlertCircle className="w-3 h-3 text-orange-500" /> : null}
                    <span className={`truncate opacity-70 ${logs[0].level === LOG_LEVELS.ERROR ? 'text-red-400' :
                      logs[0].level === LOG_LEVELS.WARN ? 'text-orange-400' : ''
                      }`}>
                      Last: {logs[0].message}
                    </span>
                  </div>
                ) : (
                  <span className="italic opacity-50">Waiting for data...</span>
                )}
              </div>
            )}
          </div>

        </div>
      </div>

      {/* Footer */}
      <footer className="text-center text-xs text-gray-600 mt-auto pt-6 border-t border-gray-900">
        <p>LGA Control System | Remote Backend: {serverConfig.ip}:{serverConfig.port}</p>
      </footer>

      {/* Diagnostic Tools Modal */}
      {showDiagnosticModal && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-gray-900 rounded-xl border border-gray-700 p-6 w-full max-w-lg shadow-2xl">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <Terminal className="w-5 h-5 text-green-400" />
                진단 도구 다운로드
              </h2>
              <button
                onClick={() => setShowDiagnosticModal(false)}
                className="text-gray-500 hover:text-white transition"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4">
              {/* 설명 */}
              <div className="bg-gray-800/50 rounded-lg p-4 border border-gray-700">
                <p className="text-sm text-gray-300 mb-2">
                  원격 서버에서 이 PC (LGA Control)와의 연결 상태를 확인할 수 있는 진단 프로그램입니다.
                </p>
                <p className="text-xs text-gray-500">
                  다운로드한 파일을 원격 서버에서 실행하면 네트워크 연결, 포트, WebSocket 상태를 테스트합니다.
                </p>
              </div>

              {/* 현재 PC IP */}
              <div className="bg-blue-900/20 rounded-lg p-4 border border-blue-700/50">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm text-blue-300">이 PC의 IP 주소 (감지됨)</span>
                  {clientIP ? (
                    <span className="text-xs bg-green-600/30 text-green-300 px-2 py-0.5 rounded">자동 감지됨</span>
                  ) : (
                    <span className="text-xs bg-yellow-600/30 text-yellow-300 px-2 py-0.5 rounded">수동 입력 필요</span>
                  )}
                </div>
                <input
                  type="text"
                  value={clientIP}
                  onChange={(e) => setClientIP(e.target.value)}
                  placeholder="예: 192.168.219.100"
                  className="w-full bg-gray-800 border border-gray-600 rounded-lg px-4 py-2 text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 transition font-mono"
                />
              </div>

              {/* 포트 설정 */}
              <div>
                <label className="block text-sm text-gray-400 mb-1.5">연결 테스트 포트</label>
                <input
                  type="text"
                  value={diagnosticPort}
                  onChange={(e) => setDiagnosticPort(e.target.value)}
                  placeholder="5174"
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-2 text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 transition"
                />
                <p className="text-[10px] text-gray-600 mt-1">Vite 개발 서버 기본 포트: 5173 또는 5174</p>
              </div>

              {/* 다운로드 버튼들 */}
              <div className="grid grid-cols-2 gap-4 pt-2">
                <button
                  onClick={handleDownloadWindows}
                  disabled={!clientIP}
                  className="flex flex-col items-center gap-2 p-4 bg-blue-600 hover:bg-blue-500 disabled:bg-gray-700 disabled:cursor-not-allowed text-white rounded-lg font-semibold transition"
                >
                  <Monitor className="w-8 h-8" />
                  <span>Windows</span>
                  <span className="text-[10px] opacity-70">lga_diagnostic.bat</span>
                </button>

                <button
                  onClick={handleDownloadLinux}
                  disabled={!clientIP}
                  className="flex flex-col items-center gap-2 p-4 bg-orange-600 hover:bg-orange-500 disabled:bg-gray-700 disabled:cursor-not-allowed text-white rounded-lg font-semibold transition"
                >
                  <Terminal className="w-8 h-8" />
                  <span>Linux / macOS</span>
                  <span className="text-[10px] opacity-70">lga_diagnostic.sh</span>
                </button>
              </div>

              {/* 사용법 안내 */}
              <div className="bg-gray-800/30 rounded-lg p-3 border border-gray-800 mt-2">
                <h4 className="text-xs font-bold text-gray-400 mb-2">사용 방법</h4>
                <div className="text-[10px] text-gray-500 space-y-1">
                  <p><span className="text-blue-400">Windows:</span> 다운로드한 .bat 파일을 더블클릭하여 실행</p>
                  <p><span className="text-orange-400">Linux/macOS:</span> chmod +x lga_diagnostic.sh 후 ./lga_diagnostic.sh 실행</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Settings Modal */}
      {showSettings && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-gray-900 rounded-xl border border-gray-700 p-6 w-full max-w-md shadow-2xl">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <Settings className="w-5 h-5 text-blue-400" />
                서버 설정
              </h2>
              <button
                onClick={() => setShowSettings(false)}
                className="text-gray-500 hover:text-white transition"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4">
              {/* IP 주소 */}
              <div>
                <label className="block text-sm text-gray-400 mb-1.5">서버 IP 주소</label>
                <input
                  type="text"
                  value={tempServerConfig.ip}
                  onChange={(e) => setTempServerConfig(prev => ({ ...prev, ip: e.target.value }))}
                  placeholder="192.168.219.111"
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-2.5 text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 transition"
                />
              </div>

              {/* 포트 */}
              <div>
                <label className="block text-sm text-gray-400 mb-1.5">포트</label>
                <input
                  type="text"
                  value={tempServerConfig.port}
                  onChange={(e) => setTempServerConfig(prev => ({ ...prev, port: e.target.value }))}
                  placeholder="8080"
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-2.5 text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 transition"
                />
              </div>

              {/* 현재 연결 상태 */}
              <div className="bg-gray-800/50 rounded-lg p-3 border border-gray-700">
                <div className="text-xs text-gray-500 mb-1">현재 연결</div>
                <div className="flex items-center gap-2">
                  <div className={`w-2 h-2 rounded-full ${isConnected ? 'bg-green-500' : 'bg-red-500'}`}></div>
                  <span className="text-sm text-gray-300">{serverConfig.ip}:{serverConfig.port}</span>
                  <span className={`text-xs ${isConnected ? 'text-green-400' : 'text-red-400'}`}>
                    ({isConnected ? '연결됨' : '연결 안됨'})
                  </span>
                </div>
              </div>

              {/* 버튼 */}
              <div className="flex items-center gap-3 pt-2">
                <button
                  onClick={resetServerConfig}
                  className="flex items-center gap-2 px-4 py-2 bg-gray-700 hover:bg-gray-600 text-gray-300 rounded-lg transition"
                >
                  <RefreshCw className="w-4 h-4" />
                  초기화
                </button>
                <button
                  onClick={saveServerConfig}
                  className="flex-1 flex items-center justify-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg font-semibold transition"
                >
                  <Save className="w-4 h-4" />
                  저장 및 연결
                </button>
              </div>

              <p className="text-[10px] text-gray-600 text-center">
                설정을 저장하면 새 서버로 자동 재연결됩니다
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;
