import React, { useState, useEffect, useRef } from 'react';
import { Activity, Lock, Unlock, AlertTriangle, Power, Server, Cpu, Layers, ArrowDown, ArrowUp, RotateCcw, ShieldCheck, CheckCircle, Wifi, Zap, Download, ChevronDown, ChevronUp, FileText, AlertCircle, XCircle, Info } from 'lucide-react';

// 시스템 상수
const STATES = {
    IDLE: 'IDLE',
    READY: 'READY',
    LOCKING: 'LOCKING',
    LOCKED: 'LOCKED',
    UNLOCKING: 'UNLOCKING',
    FAULT: 'FAULT',
    TESTING: 'TESTING', // Z-up 완료 상태
};

const LOG_LEVELS = {
    INFO: 'INFO',
    WARN: 'WARN',
    ERROR: 'ERROR',
};

const App = () => {
    // --- State Management ---
    const [systemState, setSystemState] = useState(STATES.IDLE);
    const [inputs, setInputs] = useState({
        PROBER_READY: false, // Pin 3
        PC_REQUEST: false,   // Pin 4 (Pulse)
    });
    const [outputs, setOutputs] = useState({
        WMB_FIX_OK: false,        // Pin 7
        LOCKED: false,            // Pin 8
        UNLOCKED: true,           // Pin 9
        FAULT: false,             // Pin 10
    });
    const [logs, setLogs] = useState([]);
    const [progress, setProgress] = useState(0); // For mechanical movement simulation
    const [isZUp, setIsZUp] = useState(false); // Prober Z-axis status
    const [isRxActive, setIsRxActive] = useState(false); // LAN Data Receive Indicator

    // New States for Log Features
    const [isLogOpen, setIsLogOpen] = useState(true); // Default Open to show logs immediately

    // --- Helpers ---
    const addLog = (message, level = LOG_LEVELS.INFO) => {
        const timestamp = new Date().toLocaleTimeString();
        setLogs(prev => [{ id: Date.now(), time: timestamp, message, level }, ...prev].slice(0, 100)); // Increased log buffer

        // Trigger RX Blink
        setIsRxActive(true);
        setTimeout(() => setIsRxActive(false), 200);
    };

    const handleSaveLogs = () => {
        if (logs.length === 0) {
            alert("저장할 로그가 없습니다.");
            return;
        }
        const logText = logs.map(l => `[${l.time}] [${l.level}] ${l.message}`).join('\n');
        const blob = new Blob([logText], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `system_logs_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.txt`;
        a.click();
        URL.revokeObjectURL(url);
    };

    // --- Logic Simulation ---

    // 1. Input Change Handler
    const toggleProberReady = () => {
        setInputs(prev => {
            const newVal = !prev.PROBER_READY;
            addLog(`[Signal] PROBER_READY_FOR_LOCK changed to ${newVal ? 'HIGH' : 'LOW'}`, LOG_LEVELS.INFO);

            // Safety Logic
            if (!newVal && systemState !== STATES.IDLE && systemState !== STATES.FAULT) {
                addLog(`[Safety] Ready signal lost during operation! Safety Risk!`, LOG_LEVELS.ERROR);
            }
            return { ...prev, PROBER_READY: newVal };
        });
    };

    const sendRequestPulse = () => {
        if (systemState === STATES.FAULT) {
            addLog(`[Reject] Cannot request during FAULT state. Reset required.`, LOG_LEVELS.ERROR);
            return;
        }
        if (!inputs.PROBER_READY) {
            addLog(`[Reject] Prober is not READY. Cannot process Request.`, LOG_LEVELS.WARN);
            return;
        }

        addLog(`[Signal] PC_REQUEST Pulse received (10ms)`, LOG_LEVELS.INFO);
        setInputs(prev => ({ ...prev, PC_REQUEST: true }));

        // Simulate Pulse duration
        setTimeout(() => {
            setInputs(prev => ({ ...prev, PC_REQUEST: false }));
        }, 200);

        // Trigger State Transition Logic
        if (systemState === STATES.READY || systemState === STATES.IDLE) {
            startLockSequence();
        } else if (systemState === STATES.LOCKED) {
            startUnlockSequence();
        }
    };

    // 2. State Machine Logic
    useEffect(() => {
        // State: IDLE -> READY transition based on input
        if (systemState === STATES.IDLE && inputs.PROBER_READY) {
            setSystemState(STATES.READY);
            addLog(`System State: READY (Waiting for Lock Request)`, LOG_LEVELS.INFO);
        }
        else if (systemState === STATES.READY && !inputs.PROBER_READY) {
            setSystemState(STATES.IDLE);
            addLog(`System State: IDLE`, LOG_LEVELS.INFO);
        }
    }, [inputs.PROBER_READY, systemState]);

    // Lock Sequence
    const startLockSequence = () => {
        setSystemState(STATES.LOCKING);
        setOutputs(prev => ({ ...prev, UNLOCKED: false })); // Pin 9 OFF
        addLog(`Action: Mechanical Lock Initiated...`, LOG_LEVELS.INFO);

        let currentProgress = 0;
        const interval = setInterval(() => {
            currentProgress += 10;
            setProgress(currentProgress);
            if (currentProgress >= 100) {
                clearInterval(interval);
                completeLock();
            }
        }, 200); // 2 seconds total lock time
    };

    const completeLock = () => {
        setSystemState(STATES.LOCKED);
        setOutputs(prev => ({
            ...prev,
            WMB_FIX_OK: true, // Pin 7 ON
            LOCKED: true      // Pin 8 ON
        }));
        addLog(`Success: System LOCKED. Waiting for Z-Up.`, LOG_LEVELS.INFO);
    };

    // Unlock Sequence
    const startUnlockSequence = () => {
        if (isZUp) {
            addLog(`[Safety] Cannot Unlock while Z-Axis is UP! Damage Risk!`, LOG_LEVELS.ERROR);
            triggerFault("Safety Violation: Unlock requested while Z-Up");
            return;
        }

        setSystemState(STATES.UNLOCKING);
        setOutputs(prev => ({ ...prev, LOCKED: false, WMB_FIX_OK: false }));
        addLog(`Action: Mechanical Unlock Initiated...`, LOG_LEVELS.INFO);

        let currentProgress = 100;
        const interval = setInterval(() => {
            currentProgress -= 10;
            setProgress(currentProgress);
            if (currentProgress <= 0) {
                clearInterval(interval);
                completeUnlock();
            }
        }, 200);
    };

    const completeUnlock = () => {
        setSystemState(STATES.READY);
        setOutputs(prev => ({ ...prev, UNLOCKED: true }));
        addLog(`Success: System UNLOCKED.`, LOG_LEVELS.INFO);
    };

    // 3. Fault Injection & Handling
    const triggerFault = (reason) => {
        setSystemState(STATES.FAULT);
        setOutputs({
            WMB_FIX_OK: false,
            LOCKED: false,
            UNLOCKED: false,
            FAULT: true, // Pin 10 ON
        });
        addLog(`CRITICAL FAULT: ${reason}`, LOG_LEVELS.ERROR);
        addLog(`[Fail-Safe] Hard I/O Fault Signal Triggered. Operation Halted.`, LOG_LEVELS.ERROR);
    };

    const resetSystem = () => {
        setSystemState(STATES.IDLE);
        setInputs({ PROBER_READY: false, PC_REQUEST: false });
        setOutputs({ WMB_FIX_OK: false, LOCKED: false, UNLOCKED: true, FAULT: false });
        setProgress(0);
        setIsZUp(false);
        addLog(`System Reset.`, LOG_LEVELS.INFO);
    };

    // 4. Z-Up Simulation
    const toggleZUp = () => {
        if (systemState !== STATES.LOCKED && !isZUp) {
            addLog(`[Reject] Cannot Z-Up. Probe Card is not LOCKED.`, LOG_LEVELS.WARN);
            return;
        }

        const newStatus = !isZUp;
        setIsZUp(newStatus);
        if (newStatus) {
            setSystemState(STATES.TESTING);
            addLog(`Prober Z-Axis UP. Contact Established. Testing Started.`, LOG_LEVELS.INFO);
        } else {
            setSystemState(STATES.LOCKED);
            addLog(`Prober Z-Axis DOWN. Contact Released.`, LOG_LEVELS.INFO);
        }
    };


    // --- UI Components ---

    const StatusBadge = ({ label, active, color = "bg-green-500", offColor = "bg-gray-700", blink = false }) => (
        <div className={`flex items-center justify-between p-3 rounded-lg transition-colors duration-300 ${active ? 'bg-gray-800 border border-gray-600' : 'bg-gray-900 border border-gray-800'}`}>
            <span className="text-xs font-mono text-gray-400">{label}</span>
            <div className="flex items-center gap-3">
                {/* State Text Display */}
                <span className={`text-[10px] font-bold font-mono tracking-wider ${active ? 'text-gray-200' : 'text-gray-600'}`}>
                    {active ? 'HIGH' : 'LOW'}
                </span>
                {/* LED Indicator */}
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
                    <p className="text-gray-500 text-sm mt-1">Digital Frontier Technical Proposal Simulation</p>
                </div>
                <div className="flex items-center gap-3 mt-4 md:mt-0">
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

                            {/* LINK: TIU (Dynamic) */}
                            <div className={`p-4 rounded border-2 text-center relative transition-all duration-500 ${outputs.LOCKED
                                    ? 'bg-blue-900/30 border-blue-500 shadow-[0_0_15px_rgba(59,130,246,0.5)]'
                                    : 'bg-gray-800 border-gray-700'
                                }`}>
                                <span className="text-xs text-gray-400 absolute top-1 left-2">[LINK]</span>
                                <div className="font-bold text-gray-200 flex items-center justify-center gap-2">
                                    TIU (WMB Interface)
                                    {outputs.LOCKED ? <Lock className="w-4 h-4 text-blue-400" /> : <Unlock className="w-4 h-4 text-gray-500" />}
                                </div>

                                {/* Mechanical Progress Bar */}
                                {(systemState === STATES.LOCKING || systemState === STATES.UNLOCKING) && (
                                    <div className="w-full bg-gray-700 h-1.5 mt-2 rounded-full overflow-hidden">
                                        <div
                                            className="bg-blue-500 h-full transition-all duration-200"
                                            style={{ width: `${progress}%` }}
                                        ></div>
                                    </div>
                                )}
                            </div>

                            {/* CORE: Probe Card */}
                            <div className={`p-3 rounded border text-center transition-all duration-500 mt-1 ${outputs.LOCKED ? 'bg-indigo-900/20 border-indigo-500/50' : 'bg-gray-800/50 border-gray-700 border-dashed'
                                }`}>
                                <span className="text-xs text-gray-500 absolute top-1 left-2">[CORE]</span>
                                <div className="text-sm font-semibold text-gray-300">Probe Card</div>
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

                    {/* Prober Control Panel (Simulator User Interface) */}
                    <div className="bg-slate-900 rounded-xl p-6 border border-slate-700">
                        <h2 className="text-sm text-slate-300 font-bold mb-4 flex items-center gap-2">
                            <Power className="w-4 h-4" /> PROBER CONTROLS (SIMULATOR)
                        </h2>

                        <div className="flex flex-col gap-3">
                            <button
                                onClick={toggleProberReady}
                                className={`flex items-center justify-between p-3 rounded font-semibold transition-all ${inputs.PROBER_READY
                                        ? 'bg-green-600 hover:bg-green-500 text-white shadow-lg shadow-green-900/50'
                                        : 'bg-gray-700 hover:bg-gray-600 text-gray-300'
                                    }`}
                            >
                                <span className="flex items-center gap-2">
                                    <ShieldCheck className="w-4 h-4" /> 1. Toggle Safety Ready
                                </span>
                                <div className={`w-2 h-2 rounded-full ${inputs.PROBER_READY ? 'bg-white' : 'bg-gray-500'}`}></div>
                            </button>

                            <button
                                onClick={sendRequestPulse}
                                disabled={!inputs.PROBER_READY || systemState === STATES.LOCKING || systemState === STATES.UNLOCKING}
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
                                disabled={!outputs.LOCKED}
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
                                className="flex items-center justify-center gap-2 p-3 rounded font-bold bg-red-900/50 hover:bg-red-900 text-red-400 border border-red-900 transition-all"
                            >
                                <AlertTriangle className="w-4 h-4" /> Simulate FAULT (Fail-Safe)
                            </button>
                        </div>
                    </div>

                    {/* System Logs - Collapsible & Save */}
                    <div className={`bg-black rounded-xl border border-gray-800 flex flex-col transition-all duration-300 ${isLogOpen ? 'min-h-[300px] flex-1' : 'h-auto'}`}>
                        <div
                            className="p-3 border-b border-gray-800 bg-gray-900/50 rounded-t-xl flex justify-between items-center cursor-pointer hover:bg-gray-900 transition"
                            onClick={() => setIsLogOpen(!isLogOpen)}
                        >
                            <h2 className="text-xs text-gray-400 font-bold flex items-center gap-2">
                                <FileText className="w-3 h-3" /> SYSTEM LOGS & DIAGNOSTICS
                            </h2>
                            <div className="flex items-center gap-3">

                                {/* Save Button */}
                                <button
                                    onClick={(e) => { e.stopPropagation(); handleSaveLogs(); }}
                                    className="flex items-center gap-1 px-2 py-1 bg-gray-800 hover:bg-gray-700 text-gray-400 hover:text-white rounded text-[10px] border border-gray-700 transition"
                                    title="Download Logs"
                                >
                                    <Download className="w-3 h-3" /> Save
                                </button>

                                {/* RX Indicator */}
                                <div className="flex items-center gap-2">
                                    <span className={`text-[10px] font-mono transition-colors ${isRxActive ? 'text-green-400 font-bold' : 'text-gray-600'}`}>RX</span>
                                    <div className={`w-2 h-2 rounded-full transition-all duration-100 ${isRxActive ? 'bg-green-400 shadow-[0_0_8px_#4ade80] scale-125' : 'bg-gray-800'}`}></div>
                                </div>

                                {/* Toggle Icon */}
                                {isLogOpen ? <ChevronUp className="w-4 h-4 text-gray-500" /> : <ChevronDown className="w-4 h-4 text-gray-500" />}
                            </div>
                        </div>

                        {/* Log Content Area */}
                        {isLogOpen ? (
                            <div className="flex-1 p-3 overflow-y-auto font-mono text-xs space-y-1.5 custom-scrollbar max-h-[300px] lg:max-h-full bg-black/50">
                                {logs.length === 0 && <div className="text-gray-600 italic text-center mt-10">Waiting for system events...</div>}
                                {logs.map((log) => (
                                    <div key={log.id} className={`flex items-start gap-2 animate-fadeIn border-l-2 pl-2 py-0.5 ${log.level === LOG_LEVELS.ERROR ? 'border-red-500 bg-red-900/10' :
                                            log.level === LOG_LEVELS.WARN ? 'border-orange-500 bg-orange-900/10' :
                                                'border-transparent hover:border-gray-800'
                                        }`}>
                                        <span className="text-gray-600 whitespace-nowrap">[{log.time}]</span>

                                        {/* Icon based on Level */}
                                        <span className="mt-0.5">
                                            {log.level === LOG_LEVELS.ERROR ? <XCircle className="w-3 h-3 text-red-500" /> :
                                                log.level === LOG_LEVELS.WARN ? <AlertCircle className="w-3 h-3 text-orange-500" /> :
                                                    <Info className="w-3 h-3 text-blue-500/50" />}
                                        </span>

                                        <span className={`flex-1 break-all ${log.level === LOG_LEVELS.ERROR ? 'text-red-400 font-bold' :
                                                log.level === LOG_LEVELS.WARN ? 'text-orange-400 font-semibold' : 'text-blue-200'
                                            }`}>
                                            {log.message}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            // Collapsed Preview (Latest Log)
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

            {/* Footer Info */}
            <footer className="text-center text-xs text-gray-600 mt-auto pt-6 border-t border-gray-900">
                <p>Semics & Digital Frontier Cooperation Project | Doc No: DF-DEV-2025-001</p>
            </footer>

            <style jsx>{`
        .custom-scrollbar::-webkit-scrollbar {
          width: 8px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: #0f172a;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: #334155;
          border-radius: 4px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: #475569;
        }
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(-2px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .animate-fadeIn {
          animation: fadeIn 0.2s ease-out forwards;
        }
      `}</style>
        </div>
    );
};

export default App;