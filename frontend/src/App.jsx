import React, { useState, useEffect } from 'react';
import { io } from 'socket.io-client';
import axios from 'axios';
import { LayoutDashboard, Calendar, DownloadCloud, Activity } from 'lucide-react';

import TelemetryHeader from './components/TelemetryHeader';
import RelayCard from './components/RelayCard';
import ScheduleManager from './components/ScheduleManager';
import OtaManager from './components/OtaManager';

const RENDER_BACKEND_URL = 'https://smart-home-backend-16eu.onrender.com';

const DEFAULT_RELAYS = [
  { id: 'nodemcu_home_1_ch1', channel: 1, name: 'Main Light', state: false, icon: 'lightbulb' },
  { id: 'nodemcu_home_1_ch2', channel: 2, name: 'Ceiling Fan', state: false, icon: 'fan' },
  { id: 'nodemcu_home_1_ch3', channel: 3, name: 'AC Unit', state: false, icon: 'wind' },
  { id: 'nodemcu_home_1_ch4', channel: 4, name: 'Night Lamp', state: false, icon: 'moon' }
];

const getSavedRelays = () => {
  try {
    const saved = localStorage.getItem('smarthome_relays');
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length === 4) return parsed;
    }
  } catch (e) {}
  return DEFAULT_RELAYS;
};

const getSavedTelemetry = () => {
  try {
    const saved = localStorage.getItem('smarthome_telemetry');
    if (saved) return JSON.parse(saved);
  } catch (e) {}
  return { id: 'nodemcu_home_1', rssi: -65, freeHeap: 24500, uptime: 120 };
};

const getSavedStatus = () => {
  return localStorage.getItem('smarthome_status') || 'offline';
};

const parseLogDate = (dateVal) => {
  if (!dateVal) return new Date();
  if (typeof dateVal === 'number') return new Date(dateVal);

  if (typeof dateVal === 'string') {
    if (/^\d+$/.test(dateVal)) {
      return new Date(parseInt(dateVal, 10));
    }
    let str = dateVal.trim();
    if (str.includes(' ') && !str.includes('T')) {
      str = str.replace(' ', 'T') + 'Z';
    } else if (!str.endsWith('Z') && !str.includes('+') && !str.includes('-')) {
      str = str + 'Z';
    }
    const d = new Date(str);
    if (!isNaN(d.getTime())) return d;
  }

  const d = new Date(dateVal);
  return isNaN(d.getTime()) ? new Date() : d;
};

const formatLogDateTime = (dateVal) => {
  const d = parseLogDate(dateVal);
  const dateStr = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const timeStr = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true });
  return `${dateStr} • ${timeStr}`;
};

export default function App() {
  const [backendUrl, setBackendUrl] = useState(() => localStorage.getItem('smarthome_backend_url') || RENDER_BACKEND_URL);
  const [themeMode, setThemeMode] = useState(() => localStorage.getItem('smarthome_theme_mode') || 'auto');
  const [currentHour, setCurrentHour] = useState(() => new Date().getHours());
  const [deviceStatus, setDeviceStatus] = useState(getSavedStatus);
  const [telemetry, setTelemetry] = useState(getSavedTelemetry);
  const [relays, setRelays] = useState(getSavedRelays);
  const [logs, setLogs] = useState([]);
  const [otaStatus, setOtaStatus] = useState('');
  const [isConnected, setIsConnected] = useState(false);
  const [activeTab, setActiveTab] = useState('dashboard');

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentHour(new Date().getHours());
    }, 60000);
    return () => clearInterval(timer);
  }, []);

  const isDayMode = (() => {
    if (themeMode === 'day') return true;
    if (themeMode === 'night') return false;
    return currentHour >= 6 && currentHour < 18;
  })();

  const handleCycleTheme = () => {
    let nextMode = 'auto';
    if (themeMode === 'auto') nextMode = 'day';
    else if (themeMode === 'day') nextMode = 'night';
    else nextMode = 'auto';

    setThemeMode(nextMode);
    localStorage.setItem('smarthome_theme_mode', nextMode);
  };

  const handleSaveBackendUrl = (newUrl) => {
    let cleanUrl = newUrl;
    if (cleanUrl.endsWith('/')) cleanUrl = cleanUrl.slice(0, -1);
    setBackendUrl(cleanUrl);
    localStorage.setItem('smarthome_backend_url', cleanUrl);
    window.location.reload();
  };

  useEffect(() => {
    localStorage.setItem('smarthome_relays', JSON.stringify(relays));
  }, [relays]);

  useEffect(() => {
    if (telemetry && telemetry.id) {
      localStorage.setItem('smarthome_telemetry', JSON.stringify(telemetry));
    }
  }, [telemetry]);

  useEffect(() => {
    if (deviceStatus) {
      localStorage.setItem('smarthome_status', deviceStatus);
    }
  }, [deviceStatus]);

  useEffect(() => {
    if (isDayMode) {
      document.body.style.backgroundColor = '#f1f5f9';
      document.body.style.color = '#0f172a';
    } else {
      document.body.style.backgroundColor = '#0b0f19';
      document.body.style.color = '#f3f4f6';
    }
  }, [isDayMode]);

  // Automatic background polling every 8 seconds
  useEffect(() => {
    fetchInitialData();

    const pollTimer = setInterval(() => {
      fetchInitialData();
    }, 8000);

    return () => clearInterval(pollTimer);
  }, [backendUrl]);

  useEffect(() => {
    try {
      const socketTarget = backendUrl || RENDER_BACKEND_URL;
      const socket = io(socketTarget, {
        transports: ['websocket', 'polling'],
        timeout: 5000
      });

      socket.on('connect', () => {
        setIsConnected(true);
      });

      socket.on('disconnect', () => {
        setIsConnected(false);
      });

      socket.on('device:state', (data) => {
        if (data.status) setDeviceStatus(data.status);
        if (data.telemetry) setTelemetry(data.telemetry);
      });

      socket.on('device:status', (data) => {
        setDeviceStatus(data.status);
      });

      socket.on('device:telemetry', (data) => {
        setTelemetry(data);
      });

      socket.on('relay:update', (data) => {
        setRelays((prevRelays) =>
          prevRelays.map((r) =>
            r.channel === data.channel ? { ...r, state: data.state } : r
          )
        );
      });

      socket.on('relay:metadata', (data) => {
        setRelays((prevRelays) =>
          prevRelays.map((r) =>
            r.channel === data.channel ? { ...r, name: data.name, icon: data.icon } : r
          )
        );
      });

      socket.on('ota:status', (data) => {
        setOtaStatus(data.status);
      });

      return () => {
        socket.disconnect();
      };
    } catch (e) {
      console.warn('[Socket.IO] Notice:', e);
    }
  }, [backendUrl]);

  const fetchInitialData = async () => {
    try {
      const baseUrl = backendUrl || RENDER_BACKEND_URL;

      const statusRes = await axios.get(`${baseUrl}/api/system/status`);
      if (statusRes.data) {
        if (statusRes.data.status) setDeviceStatus(statusRes.data.status);
        if (statusRes.data.telemetry) setTelemetry(statusRes.data.telemetry);
      }

      const relayRes = await axios.get(`${baseUrl}/api/relays`);
      if (relayRes.data && Array.isArray(relayRes.data) && relayRes.data.length > 0) {
        setRelays((prevRelays) => {
          return relayRes.data.map((serverRelay) => {
            const localMatch = prevRelays.find((r) => r.channel === serverRelay.channel);
            return {
              ...serverRelay,
              name: serverRelay.name || (localMatch && localMatch.name ? localMatch.name : `Channel ${serverRelay.channel}`),
              icon: serverRelay.icon || (localMatch && localMatch.icon ? localMatch.icon : 'power'),
            };
          });
        });
      }

      const logRes = await axios.get(`${baseUrl}/api/logs`);
      if (logRes.data && Array.isArray(logRes.data)) {
        setLogs(logRes.data);
      }
    } catch (err) {
      console.warn('[App] Initial data notice:', err.message);
    }
  };

  const handleToggleRelay = async (channel, newState) => {
    setRelays((prev) =>
      prev.map((r) => (r.channel === channel ? { ...r, state: newState } : r))
    );

    try {
      const baseUrl = backendUrl || RENDER_BACKEND_URL;
      await axios.post(`${baseUrl}/api/relays/toggle`, {
        deviceId: 'nodemcu_home_1',
        channel,
        state: newState
      });
    } catch (err) {
      console.warn('[App] Toggle notice:', err.message);
    }
  };

  const handleUpdateRelayMetadata = (channel, newName, newIcon) => {
    setRelays((prev) =>
      prev.map((r) =>
        r.channel === channel ? { ...r, name: newName, icon: newIcon } : r
      )
    );
  };

  const handleRebootDevice = async () => {
    if (!window.confirm('Are you sure you want to reboot the NodeMCU controller?')) return;
    try {
      const baseUrl = backendUrl || RENDER_BACKEND_URL;
      await axios.post(`${baseUrl}/api/system/restart`, { deviceId: 'nodemcu_home_1' });
      alert('Reboot command sent to NodeMCU.');
    } catch (err) {
      console.warn(err);
    }
  };

  return (
    <div className={`min-h-screen p-4 md:p-8 relative transition-colors duration-500 ${
      isDayMode ? 'bg-gradient-to-br from-slate-100 via-blue-50/40 to-indigo-50/30 text-slate-900' : 'bg-gradient-to-br from-[#0b0f19] via-[#0e1626] to-[#121026] text-gray-100'
    }`}>
      {/* Ambient Glass Glow Orbs */}
      <div className="fixed top-0 left-1/4 w-96 h-96 bg-blue-500/15 rounded-full blur-3xl pointer-events-none -z-10 animate-pulse" />
      <div className="fixed top-1/3 right-10 w-96 h-96 bg-purple-500/15 rounded-full blur-3xl pointer-events-none -z-10" />
      <div className="fixed bottom-10 left-10 w-96 h-96 bg-amber-500/10 rounded-full blur-3xl pointer-events-none -z-10" />

      <div className="max-w-6xl mx-auto">
        {/* Telemetry Header */}
        <TelemetryHeader
          status={deviceStatus}
          telemetry={telemetry}
          isConnected={isConnected}
          onRestart={handleRebootDevice}
          backendUrl={backendUrl}
          onSaveBackendUrl={handleSaveBackendUrl}
          isDayMode={isDayMode}
          themeMode={themeMode}
          onToggleTheme={handleCycleTheme}
        />

        {/* Tab Navigation */}
        <div className={`flex items-center gap-2 mb-6 pb-2 overflow-x-auto border-b ${
          isDayMode ? 'border-slate-200/80' : 'border-white/10'
        }`}>
          <button
            onClick={() => setActiveTab('dashboard')}
            className={`flex items-center gap-2 text-xs font-semibold py-2.5 px-4 rounded-xl backdrop-blur-md transition-all duration-300 ${
              activeTab === 'dashboard'
                ? 'bg-blue-600/90 text-white shadow-lg shadow-blue-600/30 border border-blue-400/30 ring-2 ring-blue-500/20'
                : isDayMode
                  ? 'bg-white/60 hover:bg-white/90 text-slate-700 border border-white/80 shadow-sm'
                  : 'bg-slate-900/60 hover:bg-slate-800/80 text-gray-300 border border-white/10 shadow-md'
            }`}
          >
            <LayoutDashboard className="w-4 h-4" /> Relays & Controls
          </button>

          <button
            onClick={() => setActiveTab('automation')}
            className={`flex items-center gap-2 text-xs font-semibold py-2.5 px-4 rounded-xl backdrop-blur-md transition-all duration-300 ${
              activeTab === 'automation'
                ? 'bg-blue-600/90 text-white shadow-lg shadow-blue-600/30 border border-blue-400/30 ring-2 ring-blue-500/20'
                : isDayMode
                  ? 'bg-white/60 hover:bg-white/90 text-slate-700 border border-white/80 shadow-sm'
                  : 'bg-slate-900/60 hover:bg-slate-800/80 text-gray-300 border border-white/10 shadow-md'
            }`}
          >
            <Calendar className="w-4 h-4" /> Schedules
          </button>

          <button
            onClick={() => setActiveTab('ota')}
            className={`flex items-center gap-2 text-xs font-semibold py-2.5 px-4 rounded-xl backdrop-blur-md transition-all duration-300 ${
              activeTab === 'ota'
                ? 'bg-blue-600/90 text-white shadow-lg shadow-blue-600/30 border border-blue-400/30 ring-2 ring-blue-500/20'
                : isDayMode
                  ? 'bg-white/60 hover:bg-white/90 text-slate-700 border border-white/80 shadow-sm'
                  : 'bg-slate-900/60 hover:bg-slate-800/80 text-gray-300 border border-white/10 shadow-md'
            }`}
          >
            <DownloadCloud className="w-4 h-4" /> WAN OTA Manager
          </button>

          <button
            onClick={() => setActiveTab('logs')}
            className={`flex items-center gap-2 text-xs font-semibold py-2.5 px-4 rounded-xl backdrop-blur-md transition-all duration-300 ${
              activeTab === 'logs'
                ? 'bg-blue-600/90 text-white shadow-lg shadow-blue-600/30 border border-blue-400/30 ring-2 ring-blue-500/20'
                : isDayMode
                  ? 'bg-white/60 hover:bg-white/90 text-slate-700 border border-white/80 shadow-sm'
                  : 'bg-slate-900/60 hover:bg-slate-800/80 text-gray-300 border border-white/10 shadow-md'
            }`}
          >
            <Activity className="w-4 h-4" /> Activity Logs
          </button>
        </div>

        {/* Tab Content */}
        {activeTab === 'dashboard' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {relays.map((relay) => (
              <RelayCard
                key={relay.id || relay.channel}
                relay={relay}
                onToggle={handleToggleRelay}
                onUpdateRelay={handleUpdateRelayMetadata}
                backendUrl={backendUrl}
                isDayMode={isDayMode}
              />
            ))}
          </div>
        )}

        {activeTab === 'automation' && (
          <ScheduleManager
            backendUrl={backendUrl}
            relays={relays}
            isDayMode={isDayMode}
          />
        )}

        {activeTab === 'ota' && (
          <OtaManager
            otaStatus={otaStatus}
            isDayMode={isDayMode}
            backendUrl={backendUrl}
          />
        )}

        {activeTab === 'logs' && (
          <div className={`border rounded-2xl p-6 shadow-2xl backdrop-blur-xl transition-all duration-300 ${
            isDayMode
              ? 'bg-white/70 border-white/80 shadow-slate-200/50'
              : 'bg-slate-900/60 border-white/10 shadow-black/50'
          }`}>
            <h2 className={`text-lg font-semibold mb-4 ${isDayMode ? 'text-slate-900' : 'text-white'}`}>
              Activity Logs
            </h2>
            <div className="space-y-2">
              {logs.length === 0 ? (
                <p className={`text-xs py-4 text-center ${isDayMode ? 'text-slate-400' : 'text-gray-500'}`}>No logs recorded yet.</p>
              ) : (
                logs.map((log) => (
                  <div key={log.id} className={`p-3 rounded-xl border backdrop-blur-md flex items-center justify-between text-xs transition ${
                    isDayMode ? 'bg-white/50 border-white/80 shadow-sm' : 'bg-slate-950/40 border-white/5 shadow-inner'
                  }`}>
                    <div>
                      <span className="font-semibold text-blue-500">[{log.event_type}]</span> {log.details}
                    </div>
                    <span className={isDayMode ? 'text-slate-400 font-medium text-[11px] whitespace-nowrap pl-2' : 'text-gray-500 font-medium text-[11px] whitespace-nowrap pl-2'}>
                      {formatLogDateTime(log.created_at)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
}
