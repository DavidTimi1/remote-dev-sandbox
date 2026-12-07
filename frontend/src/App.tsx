import React, { useState, useEffect, useCallback } from 'react';
import PocketIDE from './components/PocketIDE';
import AntigravityIDE from './components/AntigravityIDE';
import DiffModal from './components/modals/DiffModal';
import LogsModal from './components/modals/LogsModal';
import UsageModal from './components/modals/UsageModal';
import SessionsModal from './components/modals/SessionsModal';
import ModelHarnessModal from './components/modals/ModelHarnessModal';
import AuthModal from './components/modals/AuthModal';
import { apiCall, buildWsUrl, getAuthToken, setAuthToken } from './api';
import { clearFileCache } from './utils/fileCache';
import type {
  FileEntry,
  GitDiffInfo,
  SessionData,
  SessionsResponse,
  UsageSummary,
  ViewMode,
  WsEvent,
} from './types/ide';

export default function App() {
  const [deepLinkFile] = useState<string>(
    () => new URLSearchParams(window.location.search).get('file') || ''
  );
  const [deepLinkTab] = useState<string>(
    () => new URLSearchParams(window.location.search).get('tab') || ''
  );

  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    const viewParam = new URLSearchParams(window.location.search).get('view');
    if (viewParam === 'desktop' || viewParam === 'mobile') return viewParam;

    const pathname = window.location.pathname;
    if (pathname.includes('/desktop') || window.location.hash === '#desktop') return 'desktop';
    if (pathname.includes('/mobile') || window.location.hash === '#mobile') return 'mobile';

    if (window.Telegram?.WebApp?.initData && window.innerWidth < 900) return 'mobile';

    const saved = localStorage.getItem('remoteai_view_mode');
    if (saved === 'desktop' || saved === 'mobile') return saved;

    return window.innerWidth >= 900 ? 'desktop' : 'mobile';
  });

  const [sessionData, setSessionData] = useState<SessionData | null>(null);
  const [fileTree, setFileTree] = useState<FileEntry[]>([]);
  const [authenticated, setAuthenticated] = useState<boolean>(true);
  const [wsConnected, setWsConnected] = useState<boolean>(false);
  const [wsLastEvent, setWsLastEvent] = useState<WsEvent | null>(null);

  // Modal states
  const [modalDiffOpen, setModalDiffOpen] = useState(false);
  const [diffData, setDiffData] = useState<GitDiffInfo | null>(null);
  const [modalLogsOpen, setModalLogsOpen] = useState(false);
  const [logsContent, setLogsContent] = useState('');
  const [modalSessionsOpen, setModalSessionsOpen] = useState(false);
  const [sessionsData, setSessionsData] = useState<SessionsResponse | null>(null);
  const [modalModelOpen, setModalModelOpen] = useState(false);
  const [modalUsageOpen, setModalUsageOpen] = useState(false);
  const [usageData, setUsageData] = useState<UsageSummary | null>(null);
  const [modalAuthOpen, setModalAuthOpen] = useState(false);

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
    const data = await apiCall<SessionData>('/api/status');
    if (data && !data.error) {
      setSessionData(data);
    }
  }, []);

  const refreshFiles = useCallback(async () => {
    const data = await apiCall<{ files?: FileEntry[] }>('/api/files/tree');
    if (data && data.files) {
      setFileTree(data.files);
    }
  }, []);

  useEffect(() => {
    async function boot() {
      const authStatus = await apiCall<{ authenticated: boolean }>('/api/auth/status');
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

  // Live WebSocket EventBus (/ws/events)
  useEffect(() => {
    if (!authenticated) return;
    let ws: WebSocket | undefined;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;

    function connect() {
      if (cancelled) return;
      try {
        ws = new WebSocket(buildWsUrl('/ws/events'));
      } catch {
        return;
      }

      ws.onopen = () => setWsConnected(true);
      ws.onmessage = (ev) => {
        try {
          const parsed = JSON.parse(ev.data) as WsEvent;
          setWsLastEvent(parsed);
          if (parsed.type === 'session_switched' || parsed.type === 'session_updated') {
            clearFileCache();
            refreshStatus();
            refreshFiles();
          } else if (parsed.type === 'files_changed' || parsed.type === 'agent_completed') {
            refreshStatus();
            refreshFiles();
          }
        } catch {
          // ignore malformed messages
        }
      };
      ws.onclose = () => {
        setWsConnected(false);
        if (!cancelled) reconnectTimer = setTimeout(connect, 4000);
      };
      ws.onerror = () => setWsConnected(false);
    }

    connect();
    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      try {
        ws?.close();
      } catch {
        // ignore
      }
    };
  }, [authenticated, refreshStatus, refreshFiles]);

  async function handleOpenDiff() {
    setModalDiffOpen(true);
    setDiffData(null);
    const data = await apiCall<GitDiffInfo>('/api/diff');
    if (!data.error) setDiffData(data);
  }

  async function handleTriggerRevert() {
    if (!confirm('Rollback the last commit? (git reset --hard HEAD~1)')) return;
    window.Telegram?.WebApp?.HapticFeedback?.impactOccurred?.('medium');
    const res = await apiCall<{ status?: string; output?: string }>('/api/revert', 'POST');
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
    const data = await apiCall<{ logs?: string }>(`/api/logs?action=${action}`);
    setLogsContent(data.logs || 'No logs recorded.');
  }

  async function handleOpenSessions() {
    setModalSessionsOpen(true);
    setSessionsData(null);
    const data = await apiCall<SessionsResponse>('/api/sessions');
    if (!data.error) setSessionsData(data);
  }

  async function handleOpenUsage() {
    setModalUsageOpen(true);
    setUsageData(null);
    const data = await apiCall<UsageSummary>('/api/usage?limit=15');
    if (!data.error) setUsageData(data);
  }

  async function handleSwitchSession(name: string) {
    await apiCall('/api/sessions/switch', 'POST', { name });
    clearFileCache();
    setModalSessionsOpen(false);
    await refreshStatus();
    await refreshFiles();
  }

  async function handleCreateSession(name: string, repo: string) {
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

  async function handleSaveModel(model: string) {
    await apiCall('/api/sessions/model', 'POST', { model });
    await refreshStatus();
  }

  async function handleSaveHarness(harness: string) {
    await apiCall('/api/sessions/harness', 'POST', { harness });
    await refreshStatus();
  }

  async function handleAuthLogin(token: string) {
    const res = await apiCall<{ status?: string }>('/api/auth/login', 'POST', { token });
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

      <DiffModal
        open={modalDiffOpen}
        onClose={() => setModalDiffOpen(false)}
        diffData={diffData}
        onTriggerRevert={handleTriggerRevert}
      />
      <LogsModal
        open={modalLogsOpen}
        onClose={() => setModalLogsOpen(false)}
        logsContent={logsContent}
        onLoadLogs={handleOpenLogs}
        onClearLogs={async () => {
          await apiCall('/api/logs?action=clear');
          handleOpenLogs('tail');
        }}
      />
      <UsageModal
        open={modalUsageOpen}
        onClose={() => setModalUsageOpen(false)}
        usageData={usageData}
      />
      <SessionsModal
        open={modalSessionsOpen}
        onClose={() => setModalSessionsOpen(false)}
        sessionsData={sessionsData}
        onSwitchSession={handleSwitchSession}
        onCreateSession={handleCreateSession}
      />
      <ModelHarnessModal
        open={modalModelOpen}
        onClose={() => setModalModelOpen(false)}
        sessionData={sessionData}
        onSaveModel={handleSaveModel}
        onSaveHarness={handleSaveHarness}
      />
      <AuthModal open={modalAuthOpen} onLogin={handleAuthLogin} />
    </div>
  );
}

