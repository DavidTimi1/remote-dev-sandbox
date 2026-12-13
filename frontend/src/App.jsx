import React, { useState, useEffect, useCallback } from 'react';
import PocketIDE from './components/PocketIDE';
import AntigravityIDE from './components/AntigravityIDE';
import QuickModal from './components/vscode/primitives/QuickModal';
import { apiCall, createAuthenticatedWsUrl, getAuthToken, setAuthToken } from './api';
import { clearFileCache } from './utils/fileCache';

export default function App() {
  // Parse deep-link parameters (?session=...&file=...&tab=...&view=...)
  const [deepLinkFile, setDeepLinkFile] = useState(
    () => new URLSearchParams(window.location.search).get('file') || ''
  );
  const [deepLinkTab, setDeepLinkTab] = useState(
    () => new URLSearchParams(window.location.search).get('tab') || ''
  );

  // View mode: 'mobile' | 'desktop'
  const [viewMode, setViewMode] = useState(() => {
    const viewParam = new URLSearchParams(window.location.search).get('view');
    if (viewParam === 'desktop' || viewParam === 'mobile') return viewParam;

    const pathname = window.location.pathname;
    if (pathname.includes('/desktop') || window.location.hash === '#desktop') return 'desktop';
    if (pathname.includes('/mobile') || window.location.hash === '#mobile') return 'mobile';

    // Inside Telegram Mini App on narrow screens default to mobile
    if (window.Telegram?.WebApp?.initData && window.innerWidth < 900) return 'mobile';

    const saved = localStorage.getItem('remoteai_view_mode');
    if (saved === 'desktop' || saved === 'mobile') return saved;

    return window.innerWidth >= 900 ? 'desktop' : 'mobile';
  });

  const [sessionData, setSessionData] = useState(null);
  const [fileTree, setFileTree] = useState([]);
  const [authenticated, setAuthenticated] = useState(true);
  const [wsConnected, setWsConnected] = useState(false);
  const [wsLastEvent, setWsLastEvent] = useState(null);

  // Modals (VS Code QuickModal aesthetic)
  const [modalDiffOpen, setModalDiffOpen] = useState(false);
  const [diffData, setDiffData] = useState(null);
  const [modalLogsOpen, setModalLogsOpen] = useState(false);
  const [logsContent, setLogsContent] = useState('');
  const [modalSessionsOpen, setModalSessionsOpen] = useState(false);
  const [sessionsData, setSessionsData] = useState(null);
  const [modalModelOpen, setModalModelOpen] = useState(false);
  const [modalUsageOpen, setModalUsageOpen] = useState(false);
  const [usageData, setUsageData] = useState(null);
  const [modalAuthOpen, setModalAuthOpen] = useState(false);
  const [authTokenInput, setAuthTokenInput] = useState('');

  // Initialize Telegram Mini App WebApp SDK lifecycle
  useEffect(() => {
    const tg = window.Telegram?.WebApp;
    if (!tg) return;
    try {
      tg.ready();
      tg.expand();
      tg.setHeaderColor?.('#181818');
      tg.setBackgroundColor?.('#181818');
    } catch {
      // ignore outside TMA
    }
  }, []);

  // Responsive fallback when user has no explicit saved preference
  useEffect(() => {
    const handleResize = () => {
      const params = new URLSearchParams(window.location.search);
      if (!params.get('view') && !localStorage.getItem('remoteai_view_mode')) {
        setViewMode(window.innerWidth >= 900 ? 'desktop' : 'mobile');
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Sync URL path while preserving query params
  useEffect(() => {
    localStorage.setItem('remoteai_view_mode', viewMode);
    const search = window.location.search || '';
    if (viewMode === 'desktop' && !window.location.pathname.includes('/desktop')) {
      window.history.replaceState(null, '', `/desktop${search}`);
    } else if (viewMode === 'mobile' && window.location.pathname.includes('/desktop')) {
      window.history.replaceState(null, '', `/${search}`);
    }
  }, [viewMode]);

  const refreshStatus = useCallback(async () => {
    const data = await apiCall('/api/status');
    if (data && !data.error) {
      setSessionData(data);
    }
  }, []);

  const refreshFiles = useCallback(async () => {
    const data = await apiCall('/api/files/tree');
    if (data && data.files) {
      setFileTree(data.files);
    }
  }, []);

  // Boot & hydrate deep-link session (?session=...)
  useEffect(() => {
    async function boot() {
      const authStatus = await apiCall('/api/auth/status');
      if (
        authStatus.authenticated === false &&
        !window.Telegram?.WebApp?.initData &&
        !getAuthToken()
      ) {
        setAuthenticated(false);
        setModalAuthOpen(true);
        return;
      }

      setAuthenticated(true);
      const targetSession = new URLSearchParams(window.location.search).get('session');
      if (targetSession) {
        await apiCall('/api/sessions/switch', 'POST', { name: targetSession });
      }
      await refreshStatus();
      await refreshFiles();
    }
    boot();
  }, [refreshStatus, refreshFiles]);

  // Live WebSocket EventBus (/ws/events) for cross-surface sync (Telegram <-> Web)
  useEffect(() => {
    if (!authenticated) return;
    let ws;
    let reconnectTimer;
    let cancelled = false;

    async function connect() {
      if (cancelled) return;
      const url = await createAuthenticatedWsUrl('/ws/events');
      if (!url || cancelled) {
        if (!cancelled) reconnectTimer = setTimeout(connect, 4000);
        return;
      }
      try {
        ws = new WebSocket(url);
      } catch {
        return;
      }

      ws.onopen = () => setWsConnected(true);
      ws.onmessage = (ev) => {
        try {
          const parsed = JSON.parse(ev.data);
          setWsLastEvent(parsed);
          if (
            parsed.type === 'session_switched' ||
            parsed.type === 'session_updated'
          ) {
            clearFileCache();
            refreshStatus();
            refreshFiles();
          } else if (
            parsed.type === 'files_changed' ||
            parsed.type === 'agent_completed'
          ) {
            refreshStatus();
            refreshFiles();
          }
        } catch {
          // ignore malformed messages
        }
      };
      ws.onclose = () => {
        setWsConnected(false);
        if (!cancelled) {
          reconnectTimer = setTimeout(connect, 4000);
        }
      };
      ws.onerror = () => setWsConnected(false);
    }

    connect();
    return () => {
      cancelled = true;
      clearTimeout(reconnectTimer);
      try {
        ws?.close();
      } catch {
        // ignore
      }
    };
  }, [authenticated, refreshStatus, refreshFiles]);

  // Modal Handlers
  async function handleOpenDiff() {
    setModalDiffOpen(true);
    setDiffData(null);
    const data = await apiCall('/api/diff');
    setDiffData(data);
  }

  async function handleTriggerRevert() {
    if (!confirm('Rollback the last commit? (git reset --hard HEAD~1)')) return;
    window.Telegram?.WebApp?.HapticFeedback?.impactOccurred?.('medium');
    const res = await apiCall('/api/revert', 'POST');
    if (res.error || res.status === 'error') {
      alert(`Revert failed: ${res.error || res.output}`);
    } else {
      clearFileCache();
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

  async function handleOpenUsage() {
    setModalUsageOpen(true);
    setUsageData(null);
    const data = await apiCall('/api/usage?limit=15');
    setUsageData(data);
  }

  async function handleSwitchSession(name) {
    await apiCall('/api/sessions/switch', 'POST', { name });
    clearFileCache();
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
      clearFileCache();
      setModalSessionsOpen(false);
      await refreshStatus();
      await refreshFiles();
    }
  }

  async function handleSaveModel(model) {
    await apiCall('/api/sessions/model', 'POST', { model });
    await refreshStatus();
  }

  async function handleSaveHarness(harness) {
    await apiCall('/api/sessions/harness', 'POST', { harness });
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

  const sharedProps = {
    sessionData,
    fileTree,
    initialFile: deepLinkFile,
    initialTab: deepLinkTab,
    wsConnected,
    wsLastEvent,
    onClearDeepLink: () => {
      setDeepLinkFile('');
      setDeepLinkTab('');
    },
    onRefreshFiles: refreshFiles,
    onSwitchView: setViewMode,
    onOpenDiff: handleOpenDiff,
    onTriggerRevert: handleTriggerRevert,
    onOpenLogs: handleOpenLogs,
    onOpenSessions: handleOpenSessions,
    onOpenModelConfig: () => setModalModelOpen(true),
    onOpenUsage: handleOpenUsage,
    apiCall,
  };

  return (
    <div className="h-screen w-screen overflow-hidden bg-[var(--vscode-bg-chrome)] text-[var(--vscode-fg)]">
      {viewMode === 'desktop' ? (
        <AntigravityIDE {...sharedProps} />
      ) : (
        <PocketIDE {...sharedProps} />
      )}

      {/* MODAL: Git Diff & Rollback */}
      <QuickModal
        open={modalDiffOpen}
        onClose={() => setModalDiffOpen(false)}
        title="Git Changes & Rollback"
        icon="codicon-diff"
        widthClass="max-w-[760px]"
        footer={
          <>
            <button
              type="button"
              onClick={handleTriggerRevert}
              className="h-[26px] px-3 rounded-[2px] bg-[#5a1d1d] hover:bg-[#702424] border border-[#be1100] text-white text-[12px] flex items-center gap-1.5 cursor-pointer"
            >
              <i className="codicon codicon-discard text-[13px]" />
              Rollback (HEAD~1)
            </button>
            <button
              type="button"
              onClick={() => setModalDiffOpen(false)}
              className="h-[26px] px-3 rounded-[2px] bg-[#313131] hover:bg-[#3c3c3c] text-[var(--vscode-fg)] text-[12px] cursor-pointer"
            >
              Close
            </button>
          </>
        }
      >
        <div className="px-3 py-1.5 bg-[var(--vscode-bg-chrome)] border-b border-[var(--vscode-border)] text-[12px] font-mono flex justify-between">
          <span>Files: {diffData?.files?.length || 0}</span>
          <span>
            <span className="text-[var(--vscode-git-added)]">+{diffData?.total_added || 0}</span>{' '}
            /{' '}
            <span className="text-[var(--vscode-git-deleted)]">-{diffData?.total_deleted || 0}</span>
          </span>
        </div>
        <div className="p-3 font-mono text-[12px] bg-[var(--vscode-bg-editor)] overflow-auto max-h-[52vh]">
          <pre className="m-0 whitespace-pre">
            {diffData?.patch || 'Working tree clean. No active diff.'}
          </pre>
        </div>
      </QuickModal>

      {/* MODAL: Logs */}
      <QuickModal
        open={modalLogsOpen}
        onClose={() => setModalLogsOpen(false)}
        title="Audit & Error Logs"
        icon="codicon-output"
        widthClass="max-w-[680px]"
        footer={
          <div className="w-full flex justify-end gap-2">
            <button
              type="button"
              onClick={() => handleOpenLogs('tail')}
              className="h-[26px] px-2.5 rounded-[2px] bg-[#313131] hover:bg-[#3c3c3c] text-[12px] cursor-pointer"
            >
              Tail Recent
            </button>
            <button
              type="button"
              onClick={() => handleOpenLogs('all')}
              className="h-[26px] px-2.5 rounded-[2px] bg-[#313131] hover:bg-[#3c3c3c] text-[12px] cursor-pointer"
            >
              View All
            </button>
            <button
              type="button"
              onClick={async () => {
                await apiCall('/api/logs?action=clear');
                handleOpenLogs('tail');
              }}
              className="h-[26px] px-2.5 rounded-[2px] bg-[#5a1d1d] hover:bg-[#702424] text-white text-[12px] cursor-pointer"
            >
              Clear Logs
            </button>
          </div>
        }
      >
        <div className="p-3 font-mono text-[12px] bg-[var(--vscode-bg-editor)] max-h-[52vh] overflow-auto">
          <pre className="m-0 whitespace-pre-wrap break-words">{logsContent}</pre>
        </div>
      </QuickModal>

      {/* MODAL: On-Demand Usage & Prompt History */}
      <QuickModal
        open={modalUsageOpen}
        onClose={() => setModalUsageOpen(false)}
        title="Prompt Usage & Run History"
        icon="codicon-graph"
        widthClass="max-w-[640px]"
      >
        <div className="p-3 space-y-3">
          {!usageData ? (
            <div className="text-[12px] text-[var(--vscode-fg-muted)]">Loading usage ledger...</div>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-2 text-[12px]">
                <div className="p-2.5 bg-[var(--vscode-bg-chrome)] border border-[var(--vscode-border)] rounded-[4px]">
                  <div className="text-[11px] text-[var(--vscode-fg-muted)]">Runs (24h)</div>
                  <div className="text-[16px] font-semibold text-white mt-0.5">
                    {usageData.runs_24h || 0}
                  </div>
                </div>
                <div className="p-2.5 bg-[var(--vscode-bg-chrome)] border border-[var(--vscode-border)] rounded-[4px]">
                  <div className="text-[11px] text-[var(--vscode-fg-muted)]">Total Time</div>
                  <div className="text-[16px] font-semibold text-white mt-0.5">
                    {((usageData.total_duration_ms || 0) / 1000).toFixed(1)}s
                  </div>
                </div>
                <div className="p-2.5 bg-[var(--vscode-bg-chrome)] border border-[var(--vscode-border)] rounded-[4px]">
                  <div className="text-[11px] text-[var(--vscode-fg-muted)]">Reported Tokens</div>
                  <div className="text-[14px] font-mono text-white mt-1">
                    {usageData.total_input_tokens != null
                      ? `${usageData.total_input_tokens.toLocaleString()} / ${(usageData.total_output_tokens || 0).toLocaleString()}`
                      : 'N/A'}
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] uppercase tracking-[0.04em] text-[var(--vscode-fg-muted)]">
                  Recent Prompts
                </div>
                {(usageData.recent_runs || []).map((run) => (
                  <div
                    key={run.id}
                    className="p-2 bg-[var(--vscode-bg-chrome)] border border-[var(--vscode-border)] rounded-[4px] text-[12px] space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-white truncate">{run.prompt}</span>
                      <span className="font-mono text-[11px] text-[var(--vscode-fg-muted)] flex-shrink-0">
                        {((run.duration_ms || 0) / 1000).toFixed(1)}s
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-[11px] font-mono text-[var(--vscode-fg-muted)]">
                      <span>{run.model?.split('/').pop()}</span>
                      <span>{run.harness}</span>
                      <span className="text-[var(--vscode-git-added)]">+{run.total_added}</span>
                      <span className="text-[var(--vscode-git-deleted)]">-{run.total_deleted}</span>
                      {run.input_tokens != null && (
                        <span>
                          {run.input_tokens.toLocaleString()}→{(run.output_tokens || 0).toLocaleString()} tok
                        </span>
                      )}
                    </div>
                  </div>
                ))}
                {(!usageData.recent_runs || usageData.recent_runs.length === 0) && (
                  <div className="text-[12px] text-[var(--vscode-fg-muted)] py-4 text-center">
                    No prompt runs recorded yet.
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </QuickModal>

      {/* MODAL: Sessions Manager */}
      <QuickModal
        open={modalSessionsOpen}
        onClose={() => setModalSessionsOpen(false)}
        title="Workspaces & Sessions"
        icon="codicon-remote-explorer"
        widthClass="max-w-[460px]"
      >
        <div className="p-3 space-y-3">
          <div className="space-y-1.5 font-mono text-[12px]">
            {sessionsData?.sessions &&
              Object.entries(sessionsData.sessions).map(([name, info]) => {
                const isActive = name === sessionsData.active;
                return (
                  <div
                    key={name}
                    className={`p-2 rounded-[4px] border flex items-center justify-between gap-2 ${
                      isActive
                        ? 'bg-[var(--vscode-bg-selection)] border-[var(--vscode-accent)] text-white'
                        : 'bg-[var(--vscode-bg-chrome)] border-[var(--vscode-border)] text-[var(--vscode-fg)]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-semibold">
                        {name} {isActive ? '(Active)' : ''}
                      </div>
                      <div className="text-[11px] text-[var(--vscode-fg-muted)] truncate">
                        {info.repo}
                      </div>
                    </div>
                    {!isActive && (
                      <button
                        type="button"
                        onClick={() => handleSwitchSession(name)}
                        className="h-[24px] px-2.5 rounded-[2px] bg-[var(--vscode-accent)] hover:bg-[var(--vscode-accent-hover)] text-white text-[11px] cursor-pointer flex-shrink-0"
                      >
                        Switch
                      </button>
                    )}
                  </div>
                );
              })}
          </div>

          <div className="border-t border-[var(--vscode-border)] pt-3">
            <div className="text-[11px] uppercase tracking-[0.04em] text-[var(--vscode-fg-muted)] mb-2">
              New Session
            </div>
            <form onSubmit={handleCreateSession} className="space-y-2">
              <input
                name="name"
                placeholder="Session name (e.g. backend)"
                required
                className="w-full h-[28px] px-2 bg-[var(--vscode-bg-input)] border border-[var(--vscode-border-input)] focus:border-[var(--vscode-focus-border)] rounded-[2px] text-[12px] text-white outline-none"
              />
              <input
                name="repo"
                placeholder="Repository path (e.g. ~/codes/my-repo)"
                required
                className="w-full h-[28px] px-2 bg-[var(--vscode-bg-input)] border border-[var(--vscode-border-input)] focus:border-[var(--vscode-focus-border)] rounded-[2px] text-[12px] text-white outline-none font-mono"
              />
              <button
                type="submit"
                className="w-full h-[28px] bg-[var(--vscode-accent)] hover:bg-[var(--vscode-accent-hover)] text-white text-[12px] font-medium rounded-[2px] cursor-pointer"
              >
                Create Session
              </button>
            </form>
          </div>
        </div>
      </QuickModal>

      {/* MODAL: Model & Harness Configuration */}
      <QuickModal
        open={modalModelOpen}
        onClose={() => setModalModelOpen(false)}
        title="AI Model & Harness Settings"
        icon="codicon-sparkle"
        widthClass="max-w-[440px]"
      >
        <div className="p-3 space-y-4 text-[12px]">
          <div className="space-y-1.5">
            <div className="text-[11px] uppercase tracking-[0.04em] text-[var(--vscode-fg-muted)]">
              Vertex AI Model
            </div>
            {[
              {
                id: 'vertex_ai/gemini-2.5-flash',
                label: 'Gemini 2.5 Flash',
                desc: 'Fast response times for daily coding, fixes, and refactoring.',
              },
              {
                id: 'vertex_ai/gemini-2.5-pro',
                label: 'Gemini 2.5 Pro',
                desc: 'Deep reasoning for complex multi-file architecture work.',
              },
            ].map((m) => {
              const active = sessionData?.model === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => handleSaveModel(m.id)}
                  className={`w-full text-left p-2.5 rounded-[4px] border cursor-pointer transition-colors ${
                    active
                      ? 'bg-[var(--vscode-bg-selection)] border-[var(--vscode-accent)] text-white'
                      : 'bg-[var(--vscode-bg-chrome)] border-[var(--vscode-border)] hover:bg-[var(--vscode-bg-hover)]'
                  }`}
                >
                  <div className="font-semibold text-white">{m.label}</div>
                  <div className="text-[11px] text-[var(--vscode-fg-muted)] mt-0.5">{m.desc}</div>
                </button>
              );
            })}
          </div>

          <div className="space-y-1.5 border-t border-[var(--vscode-border)] pt-3">
            <div className="text-[11px] uppercase tracking-[0.04em] text-[var(--vscode-fg-muted)]">
              Agent Harness
            </div>
            {[
              { id: 'aider', label: 'Aider (Default)', desc: 'Git-native pair editor with tree-sitter repo map.' },
              { id: 'claude-code', label: 'Claude Code CLI', desc: 'Autonomous CLI agent (requires `claude` installed).' },
              { id: 'gemini-cli', label: 'Gemini CLI', desc: 'Google Gemini CLI agent (requires `gemini` installed).' },
            ].map((h) => {
              const active = (sessionData?.harness || 'aider') === h.id;
              return (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => handleSaveHarness(h.id)}
                  className={`w-full text-left p-2 rounded-[4px] border cursor-pointer transition-colors ${
                    active
                      ? 'bg-[var(--vscode-bg-selection)] border-[var(--vscode-accent)] text-white'
                      : 'bg-[var(--vscode-bg-chrome)] border-[var(--vscode-border)] hover:bg-[var(--vscode-bg-hover)]'
                  }`}
                >
                  <div className="font-semibold text-white">{h.label}</div>
                  <div className="text-[11px] text-[var(--vscode-fg-muted)]">{h.desc}</div>
                </button>
              );
            })}
          </div>
        </div>
      </QuickModal>

      {/* MODAL: Auth Sign-In */}
      <QuickModal
        open={modalAuthOpen}
        onClose={() => {}}
        title="RemoteAI IDE Sign-In"
        icon="codicon-shield"
        widthClass="max-w-[380px]"
      >
        <div className="p-4 space-y-3 text-[12px]">
          <p className="text-[var(--vscode-fg-subtle)] m-0 leading-relaxed">
            Enter your <code>DEVBOT_AUTH_TOKEN</code> to authenticate with the remote VPS server:
          </p>
          <form onSubmit={handleAuthLogin} className="space-y-2.5">
            <input
              type="password"
              value={authTokenInput}
              onChange={(e) => setAuthTokenInput(e.target.value)}
              placeholder="DEVBOT_AUTH_TOKEN"
              required
              className="w-full h-[30px] px-2.5 bg-[var(--vscode-bg-input)] border border-[var(--vscode-border-input)] focus:border-[var(--vscode-focus-border)] rounded-[2px] text-white font-mono outline-none"
            />
            <button
              type="submit"
              className="w-full h-[30px] bg-[var(--vscode-accent)] hover:bg-[var(--vscode-accent-hover)] text-white font-medium rounded-[2px] cursor-pointer"
            >
              Authenticate
            </button>
          </form>
        </div>
      </QuickModal>
    </div>
  );
}
