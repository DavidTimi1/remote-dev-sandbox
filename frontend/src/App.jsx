import React, { useState, useEffect } from 'react';
import PocketIDE from './components/PocketIDE';
import AntigravityIDE from './components/AntigravityIDE';
import { apiCall, getAuthToken, setAuthToken } from './api';
import { X, RotateCcw, Shield, Layers, Settings, FileText } from 'lucide-react';

export default function App() {
  // View mode: 'mobile' | 'desktop'
  const [viewMode, setViewMode] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const viewParam = params.get('view');
    if (viewParam) return viewParam;

    const pathname = window.location.pathname;
    if (pathname.includes('/desktop') || window.location.hash === '#desktop') return 'desktop';
    if (pathname.includes('/mobile') || window.location.hash === '#mobile') return 'mobile';

    const saved = localStorage.getItem('remoteai_view_mode');
    if (saved) return saved;

    // Auto-detect based on screen width
    return window.innerWidth >= 900 ? 'desktop' : 'mobile';
  });

  const [sessionData, setSessionData] = useState(null);
  const [fileTree, setFileTree] = useState([]);
  const [authenticated, setAuthenticated] = useState(true);

  // Modals
  const [modalDiffOpen, setModalDiffOpen] = useState(false);
  const [diffData, setDiffData] = useState(null);
  const [modalLogsOpen, setModalLogsOpen] = useState(false);
  const [logsContent, setLogsContent] = useState('');
  const [modalSessionsOpen, setModalSessionsOpen] = useState(false);
  const [sessionsData, setSessionsData] = useState(null);
  const [modalModelOpen, setModalModelOpen] = useState(false);
  const [modalAuthOpen, setModalAuthOpen] = useState(false);
  const [authTokenInput, setAuthTokenInput] = useState('');

  useEffect(() => {
    // Handle resizing / device shifts
    const handleResize = () => {
      const params = new URLSearchParams(window.location.search);
      if (!params.get('view') && !localStorage.getItem('remoteai_view_mode')) {
        setViewMode(window.innerWidth >= 900 ? 'desktop' : 'mobile');
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    localStorage.setItem('remoteai_view_mode', viewMode);
    // Sync browser URL / history without full reload
    if (viewMode === 'desktop' && !window.location.pathname.includes('/desktop')) {
      window.history.replaceState(null, '', '/desktop');
    } else if (viewMode === 'mobile' && window.location.pathname.includes('/desktop')) {
      window.history.replaceState(null, '', '/');
    }
  }, [viewMode]);

  useEffect(() => {
    initAppData();
  }, []);

  async function initAppData() {
    const authStatus = await apiCall('/api/auth/status');
    if (authStatus.authenticated === false && !window.Telegram?.WebApp?.initData && !getAuthToken()) {
      setAuthenticated(false);
      setModalAuthOpen(true);
      return;
    }

    setAuthenticated(true);
    await refreshStatus();
    await refreshFiles();
  }

  async function refreshStatus() {
    const data = await apiCall('/api/status');
    if (data && !data.error) {
      setSessionData(data);
    }
  }

  async function refreshFiles() {
    const data = await apiCall('/api/files/tree');
    if (data && data.files) {
      setFileTree(data.files);
    }
  }

  async function handleOpenDiff() {
    setModalDiffOpen(true);
    setDiffData(null);
    const data = await apiCall('/api/diff');
    setDiffData(data);
  }

  async function handleTriggerRevert() {
    if (!confirm("Are you sure you want to rollback the last commit? (git reset --hard HEAD~1)")) {
      return;
    }
    const res = await apiCall('/api/revert', 'POST');
    if (res.error || res.status === 'error') {
      alert(`Revert failed: ${res.error || res.output}`);
    } else {
      alert(`Rollback complete! Reverted commit ${res.reverted_sha || ''}.`);
      setModalDiffOpen(false);
      await refreshStatus();
      await refreshFiles();
    }
  }

  async function handleOpenLogs(action = 'tail') {
    setModalLogsOpen(true);
    setLogsContent('Loading logs...');
    const data = await apiCall(`/api/logs?action=${action}`);
    setLogsContent(data.logs || 'No logs recorded.');
  }

  async function handleOpenSessions() {
    setModalSessionsOpen(true);
    setSessionsData(null);
    const data = await apiCall('/api/sessions');
    setSessionsData(data);
  }

  async function handleSwitchSession(name) {
    await apiCall('/api/sessions/switch', 'POST', { name });
    setModalSessionsOpen(false);
    await refreshStatus();
    await refreshFiles();
  }

  async function handleCreateSession(e) {
    e.preventDefault();
    const form = e.target;
    const name = form.name.value.trim();
    const repo = form.repo.value.trim();
    if (!name || !repo) return;

    const res = await apiCall('/api/sessions/new', 'POST', { name, repo });
    if (res.error) {
      alert(`Error creating session: ${res.error}`);
    } else {
      setModalSessionsOpen(false);
      await refreshStatus();
      await refreshFiles();
    }
  }

  async function handleSaveModel(model) {
    await apiCall('/api/sessions/model', 'POST', { model });
    setModalModelOpen(false);
    await refreshStatus();
  }

  async function handleAuthLogin(e) {
    e.preventDefault();
    const token = authTokenInput.trim();
    if (!token) return;

    const res = await apiCall('/api/auth/login', 'POST', { token });
    if (res.status === 'authenticated') {
      setAuthToken(token);
      setAuthenticated(true);
      setModalAuthOpen(false);
      await refreshStatus();
      await refreshFiles();
    } else {
      alert('Invalid DEVBOT_AUTH_TOKEN secret.');
    }
  }

  return (
    <div className="h-screen w-screen overflow-hidden bg-[#090d16] text-[#e6edf3]">
      
      {/* Active Interface Render */}
      {viewMode === 'desktop' ? (
        <AntigravityIDE 
          sessionData={sessionData}
          fileTree={fileTree}
          onRefreshFiles={refreshFiles}
          onSwitchView={setViewMode}
          onOpenDiff={handleOpenDiff}
          onTriggerRevert={handleTriggerRevert}
          onOpenLogs={handleOpenLogs}
          onOpenSessions={handleOpenSessions}
          onOpenModelConfig={() => setModalModelOpen(true)}
          apiCall={apiCall}
        />
      ) : (
        <PocketIDE 
          sessionData={sessionData}
          fileTree={fileTree}
          onRefreshFiles={refreshFiles}
          onSwitchView={setViewMode}
          onOpenDiff={handleOpenDiff}
          onTriggerRevert={handleTriggerRevert}
          onOpenLogs={handleOpenLogs}
          onOpenSessions={handleOpenSessions}
          onOpenModelConfig={() => setModalModelOpen(true)}
          apiCall={apiCall}
        />
      )}

      {/* MODAL: Git Diff & Rollback */}
      {modalDiffOpen && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in">
          <div className="w-full max-w-2xl bg-[#0d121f] border border-white/15 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
            <div className="p-3.5 bg-[#151d2f] border-b border-white/10 flex items-center justify-between text-sm font-semibold">
              <span className="flex items-center gap-2">🌿 Git Changes & Rollback</span>
              <button onClick={() => setModalDiffOpen(false)} className="text-gray-400 hover:text-white">
                <X size={18} />
              </button>
            </div>

            <div className="p-3 bg-[#111827] text-xs font-mono border-b border-white/10 flex justify-between">
              <span>Files: {diffData?.files?.length || 0}</span>
              <span className="text-emerald-400">+{diffData?.total_added || 0} / <span className="text-rose-400">-{diffData?.total_deleted || 0}</span></span>
            </div>

            <div className="flex-1 overflow-auto p-3 font-mono text-xs bg-[#05080f] text-gray-300">
              <pre>{diffData?.patch || 'Loading or working tree is clean.'}</pre>
            </div>

            <div className="p-3 bg-[#151d2f] border-t border-white/10 flex justify-between">
              <button 
                onClick={handleTriggerRevert}
                className="bg-rose-600/20 text-rose-300 hover:bg-rose-600/30 border border-rose-500/40 text-xs px-3.5 py-1.5 rounded-lg font-semibold flex items-center gap-1.5"
              >
                <RotateCcw size={14} /> Rollback (git reset)
              </button>
              <button 
                onClick={() => setModalDiffOpen(false)}
                className="bg-white/10 hover:bg-white/20 text-xs px-3.5 py-1.5 rounded-lg"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Logs */}
      {modalLogsOpen && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="w-full max-w-xl bg-[#0d121f] border border-white/15 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
            <div className="p-3.5 bg-[#151d2f] border-b border-white/10 flex items-center justify-between text-sm font-semibold">
              <span>📋 Audit & Error Logs</span>
              <button onClick={() => setModalLogsOpen(false)} className="text-gray-400 hover:text-white">
                <X size={18} />
              </button>
            </div>
            <div className="flex-1 overflow-auto p-3 font-mono text-xs bg-[#05080f] text-gray-300">
              <pre>{logsContent}</pre>
            </div>
            <div className="p-3 bg-[#151d2f] border-t border-white/10 flex gap-2 justify-end">
              <button onClick={() => handleOpenLogs('tail')} className="bg-white/10 hover:bg-white/20 text-xs px-3 py-1.5 rounded-lg">Tail Recent</button>
              <button onClick={() => handleOpenLogs('all')} className="bg-white/10 hover:bg-white/20 text-xs px-3 py-1.5 rounded-lg">View All</button>
              <button onClick={async () => { await apiCall('/api/logs?action=clear'); handleOpenLogs('tail'); }} className="bg-rose-600/20 text-rose-300 hover:bg-rose-600/30 text-xs px-3 py-1.5 rounded-lg">Clear Logs</button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Sessions Manager */}
      {modalSessionsOpen && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="w-full max-w-md bg-[#0d121f] border border-white/15 rounded-2xl shadow-2xl overflow-hidden p-4">
            <div className="flex items-center justify-between mb-3 text-sm font-semibold">
              <span>🔀 Sessions Manager</span>
              <button onClick={() => setModalSessionsOpen(false)} className="text-gray-400 hover:text-white">
                <X size={18} />
              </button>
            </div>

            <div className="space-y-2 mb-4 text-xs font-mono">
              {sessionsData?.sessions && Object.entries(sessionsData.sessions).map(([name, info]) => (
                <div key={name} className={`p-2.5 rounded-lg border flex items-center justify-between ${
                  name === sessionsData.active ? 'bg-blue-600/15 border-blue-500/40 text-blue-300' : 'bg-[#151d2f] border-white/10 text-gray-300'
                }`}>
                  <div>
                    <div className="font-bold">{name} {name === sessionsData.active ? '(Active)' : ''}</div>
                    <div className="text-[10px] text-gray-500 truncate max-w-xs">{info.repo}</div>
                  </div>
                  {name !== sessionsData.active && (
                    <button 
                      onClick={() => handleSwitchSession(name)}
                      className="bg-blue-600 hover:bg-blue-500 text-white px-2 py-1 rounded text-[11px]"
                    >
                      Switch
                    </button>
                  )}
                </div>
              ))}
            </div>

            <hr className="border-white/10 my-3" />

            <h4 className="text-xs font-semibold mb-2">Create New Session</h4>
            <form onSubmit={handleCreateSession} className="space-y-2 text-xs">
              <input name="name" placeholder="Session Name (e.g. backend)" required className="w-full bg-[#151d2f] border border-white/10 rounded-lg p-2 text-white outline-none focus:border-blue-500" />
              <input name="repo" placeholder="Repo Path (e.g. ~/codes/my-repo)" required className="w-full bg-[#151d2f] border border-white/10 rounded-lg p-2 text-white outline-none focus:border-blue-500" />
              <button type="submit" className="w-full bg-blue-600 hover:bg-blue-500 text-white font-medium p-2 rounded-lg">Create Session</button>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Model Configuration */}
      {modalModelOpen && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="w-full max-w-sm bg-[#0d121f] border border-white/15 rounded-2xl shadow-2xl p-4 text-xs">
            <div className="flex items-center justify-between mb-3 text-sm font-semibold">
              <span>🧠 Gemini Model Selection</span>
              <button onClick={() => setModalModelOpen(false)} className="text-gray-400 hover:text-white">
                <X size={18} />
              </button>
            </div>
            <p className="text-gray-400 mb-3">Select the Vertex AI model used by Aider for code edits:</p>
            <div className="space-y-2">
              <button 
                onClick={() => handleSaveModel('vertex_ai/gemini-2.5-flash')}
                className="w-full text-left p-3 rounded-xl border border-white/10 hover:border-blue-500 bg-[#151d2f] hover:bg-white/10 transition"
              >
                <div className="font-semibold text-white">Gemini 2.5 Flash</div>
                <div className="text-gray-400 text-[11px]">Fastest response times, efficient for daily coding and refactoring.</div>
              </button>

              <button 
                onClick={() => handleSaveModel('vertex_ai/gemini-2.5-pro')}
                className="w-full text-left p-3 rounded-xl border border-white/10 hover:border-blue-500 bg-[#151d2f] hover:bg-white/10 transition"
              >
                <div className="font-semibold text-white">Gemini 2.5 Pro</div>
                <div className="text-gray-400 text-[11px]">Deep reasoning for complex multi-file architectural refactoring.</div>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Auth Sign-In */}
      {modalAuthOpen && (
        <div className="fixed inset-0 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="w-full max-w-sm bg-[#0d121f] border border-blue-500/40 rounded-2xl shadow-2xl p-5 text-xs">
            <div className="flex items-center gap-2 mb-2 font-bold text-sm text-blue-400">
              <Shield size={18} />
              <span>RemoteAI IDE Sign-In</span>
            </div>
            <p className="text-gray-400 mb-4 leading-relaxed">
              Enter your secure <code>DEVBOT_AUTH_TOKEN</code> to authenticate with the remote VPS daemon:
            </p>
            <form onSubmit={handleAuthLogin} className="space-y-3">
              <input 
                type="password"
                value={authTokenInput}
                onChange={e => setAuthTokenInput(e.target.value)}
                placeholder="Enter auth token..." 
                required
                className="w-full bg-[#151d2f] border border-white/15 rounded-lg p-2.5 text-white outline-none focus:border-blue-500 font-mono text-xs" 
              />
              <button type="submit" className="w-full bg-blue-600 hover:bg-blue-500 text-white font-semibold p-2.5 rounded-lg transition shadow-lg shadow-blue-600/30">
                Authenticate & Connect
              </button>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}
