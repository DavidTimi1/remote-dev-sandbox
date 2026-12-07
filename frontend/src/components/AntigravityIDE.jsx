import React, { useState, useEffect, useCallback, useMemo } from 'react';
import TitleBar from './vscode/TitleBar';
import ActivityBar from './vscode/ActivityBar';
import FileTree from './vscode/FileTree';
import SearchPanel from './vscode/SearchPanel';
import SourceControlPanel from './vscode/SourceControlPanel';
import EditorTabs from './vscode/EditorTabs';
import Breadcrumbs from './vscode/Breadcrumbs';
import CodeEditor from './vscode/CodeEditor';
import WelcomeTab from './vscode/WelcomeTab';
import BottomPanel from './vscode/BottomPanel';
import AgentSidecar from './vscode/AgentSidecar';
import StatusBar from './vscode/StatusBar';
import CommandPalette from './vscode/CommandPalette';
import SplitSash from './vscode/primitives/SplitSash';
import { readFileCached, invalidateFileCache } from '../utils/fileCache';

/**
 * AntigravityIDE — Pixel-Faithful VS Code Dark Modern Workbench.
 * Modular, resizable panes, Monaco Editor + DiffEditor, xterm.js WebSocket PTY,
 * Search, Source Control, Command Palette, and Antigravity AI Secondary Side Bar.
 */
export default function AntigravityIDE({
  sessionData,
  fileTree,
  initialFile,
  wsConnected,
  wsLastEvent,
  onRefreshFiles,
  onSwitchView,
  onOpenDiff,
  onTriggerRevert,
  onOpenLogs,
  onOpenSessions,
  onOpenModelConfig,
  onOpenUsage,
  apiCall,
}) {
  // Workbench layout state (persisted in localStorage)
  const [activeActivity, setActiveActivity] = useState('explorer'); // 'explorer' | 'search' | 'git' | null
  const [sidebarWidth, setSidebarWidth] = useState(() => Number(localStorage.getItem('vs_sidebar_w')) || 250);
  const [rightWidth, setRightWidth] = useState(() => Number(localStorage.getItem('vs_agent_w')) || 360);
  const [bottomHeight, setBottomHeight] = useState(() => Number(localStorage.getItem('vs_bottom_h')) || 220);
  const [showBottomPanel, setShowBottomPanel] = useState(true);
  const [bottomMaximized, setBottomMaximized] = useState(false);
  const [bottomTab, setBottomTab] = useState('terminal');
  const [showAgentSidebar, setShowAgentSidebar] = useState(true);

  // Command Palette
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteMode, setPaletteMode] = useState('files');

  // Editor Tabs & Cursor
  const [openTabs, setOpenTabs] = useState([]); // [{ id, path, content, originalContent, isDirty, isDiff }]
  const [activeTabId, setActiveTabId] = useState(null);
  const [revealLine, setRevealLine] = useState(null);
  const [cursor, setCursor] = useState({ line: 1, column: 1 });

  // Git Diff
  const [gitDiff, setGitDiff] = useState(null);

  // Agent Sidecar state
  const [agentMessages, setAgentMessages] = useState([
    {
      sender: 'bot',
      text: 'Ready. Select a file or ask me to implement changes, fix a bug, or inspect the repository.',
    },
  ]);
  const [agentInput, setAgentInput] = useState('');
  const [agentLoading, setAgentLoading] = useState(false);
  const [streamChunks, setStreamChunks] = useState([]);
  const [outputLogs, setOutputLogs] = useState([]);

  const activeSession = sessionData?.active_session || 'default';
  const repoName = sessionData?.repo
    ? sessionData.repo.split('/').filter(Boolean).pop()
    : 'WORKSPACE';

  // Persist pane dimensions
  useEffect(() => {
    localStorage.setItem('vs_sidebar_w', String(sidebarWidth));
  }, [sidebarWidth]);
  useEffect(() => {
    localStorage.setItem('vs_agent_w', String(rightWidth));
  }, [rightWidth]);
  useEffect(() => {
    localStorage.setItem('vs_bottom_h', String(bottomHeight));
  }, [bottomHeight]);

  const fetchGitDiff = useCallback(async () => {
    const data = await apiCall('/api/diff');
    if (data && !data.error) setGitDiff(data);
  }, [apiCall]);

  useEffect(() => {
    fetchGitDiff();
  }, [sessionData, fetchGitDiff]);

  // React to live WebSocket events from Telegram or other tabs
  useEffect(() => {
    if (!wsLastEvent) return;
    const { type, payload } = wsLastEvent;
    if (type === 'agent_chunk' && payload?.chunk) {
      setStreamChunks((prev) => [...prev.slice(-40), payload.chunk]);
      setOutputLogs((prev) => [...prev.slice(-200), payload.chunk]);
    } else if (type === 'agent_completed' || type === 'files_changed' || type === 'file_saved') {
      fetchGitDiff();
    }
  }, [wsLastEvent, fetchGitDiff]);

  // Open file using ETag-cached reader
  const handleOpenFile = useCallback(
    async (filePath, lineNumber = null) => {
      const tabId = `file:${filePath}`;
      const existing = openTabs.find((t) => t.id === tabId);
      if (existing) {
        setActiveTabId(tabId);
        if (lineNumber) setRevealLine(lineNumber);
        return;
      }

      const res = await readFileCached(filePath, activeSession);
      if (res.error) {
        setOutputLogs((prev) => [...prev, `Error reading ${filePath}: ${res.error}`]);
        return;
      }

      const newTab = {
        id: tabId,
        path: filePath,
        content: res.content,
        originalContent: res.content,
        isDirty: false,
        isDiff: false,
      };
      setOpenTabs((prev) => [...prev, newTab]);
      setActiveTabId(tabId);
      setRevealLine(lineNumber);
    },
    [openTabs, activeSession]
  );

  // Open deep-linked initialFile from Telegram URL (?file=...)
  useEffect(() => {
    if (initialFile) {
      handleOpenFile(initialFile);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFile]);

  const handleOpenFileDiff = useCallback(
    async (filePath) => {
      const tabId = `diff:${filePath}`;
      const res = await apiCall(`/api/diff?file=${encodeURIComponent(filePath)}`);
      if (res.error || !res.selected_file) {
        onOpenDiff?.();
        return;
      }
      const diffTab = {
        id: tabId,
        path: filePath,
        originalContent: res.selected_file.original,
        content: res.selected_file.modified,
        isDirty: false,
        isDiff: true,
      };
      setOpenTabs((prev) => {
        const filtered = prev.filter((t) => t.id !== tabId);
        return [...filtered, diffTab];
      });
      setActiveTabId(tabId);
    },
    [apiCall, onOpenDiff]
  );

  const handleCloseTab = useCallback(
    (tabId) => {
      setOpenTabs((prev) => {
        const idx = prev.findIndex((t) => t.id === tabId);
        const filtered = prev.filter((t) => t.id !== tabId);
        if (activeTabId === tabId) {
          const next = filtered[Math.max(0, idx - 1)] || null;
          setActiveTabId(next ? next.id : null);
        }
        return filtered;
      });
    },
    [activeTabId]
  );

  const handleSaveTab = useCallback(
    async (tabId) => {
      const tab = openTabs.find((t) => t.id === tabId);
      if (!tab || tab.isDiff) return;
      const res = await apiCall('/api/files/save', 'POST', {
        path: tab.path,
        content: tab.content,
      });
      if (!res.error) {
        invalidateFileCache(activeSession, tab.path);
        setOpenTabs((prev) =>
          prev.map((t) =>
            t.id === tabId ? { ...t, originalContent: tab.content, isDirty: false } : t
          )
        );
        onRefreshFiles?.();
        fetchGitDiff();
      }
    },
    [openTabs, apiCall, activeSession, onRefreshFiles, fetchGitDiff]
  );

  const handleCreateFile = useCallback(
    async (relPath, isDir) => {
      const cleaned = relPath.replace(/\/+$/, '');
      const res = await apiCall('/api/files/create', 'POST', {
        path: cleaned,
        is_dir: isDir,
      });
      if (!res.error) {
        await onRefreshFiles?.();
        if (!isDir) {
          handleOpenFile(cleaned);
        }
      }
    },
    [apiCall, onRefreshFiles, handleOpenFile]
  );

  const handleEditorChange = useCallback(
    (val) => {
      setOpenTabs((prev) =>
        prev.map((t) =>
          t.id === activeTabId
            ? { ...t, content: val, isDirty: val !== t.originalContent }
            : t
        )
      );
    },
    [activeTabId]
  );

  // Send prompt to Agent harness
  async function handleSendAgent(e) {
    e?.preventDefault();
    const prompt = agentInput.trim();
    if (!prompt || agentLoading) return;

    setAgentMessages((prev) => [...prev, { sender: 'user', text: prompt }]);
    setAgentInput('');
    setStreamChunks([]);
    setAgentLoading(true);

    const res = await apiCall('/api/aider', 'POST', { prompt, surface: 'desktop' });
    setAgentLoading(false);

    if (res.error || res.status === 'error') {
      setAgentMessages((prev) => [
        ...prev,
        { sender: 'bot', text: res.output || `Execution Error: ${res.error}` },
      ]);
    } else {
      setAgentMessages((prev) => [
        ...prev,
        {
          sender: 'bot',
          text: res.antigravity_msg || res.output || 'Done.',
          diffInfo: res.diff_info || null,
        },
      ]);
      // Invalidate modified files in cache
      (res.diff_info?.files || []).forEach((f) =>
        invalidateFileCache(activeSession, f.file)
      );
      onRefreshFiles?.();
      fetchGitDiff();
    }
  }

  // Global VS Code Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const key = e.key.toLowerCase();

      if (key === 'p' && e.shiftKey) {
        e.preventDefault();
        setPaletteMode('commands');
        setPaletteOpen(true);
      } else if (key === 'p') {
        e.preventDefault();
        setPaletteMode('files');
        setPaletteOpen(true);
      } else if (key === 'b') {
        e.preventDefault();
        setActiveActivity((prev) => (prev ? null : 'explorer'));
      } else if (key === 'j' || key === '`') {
        e.preventDefault();
        setShowBottomPanel((v) => !v);
      } else if (key === 'f' && e.shiftKey) {
        e.preventDefault();
        setActiveActivity('search');
      } else if (key === 's') {
        e.preventDefault();
        if (activeTabId) handleSaveTab(activeTabId);
      } else if (key === 'w') {
        e.preventDefault();
        if (activeTabId) handleCloseTab(activeTabId);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTabId, handleSaveTab, handleCloseTab]);

  const activeTab = openTabs.find((t) => t.id === activeTabId) || null;

  const paletteCommands = useMemo(
    () => [
      { id: 'cmd-sessions', label: 'Sessions: Switch or Create Workspace', icon: 'codicon-remote-explorer', action: onOpenSessions },
      { id: 'cmd-model', label: 'AI: Configure Model & Harness', icon: 'codicon-sparkle', action: onOpenModelConfig },
      { id: 'cmd-usage', label: 'AI: View Prompt Usage & History', icon: 'codicon-graph', action: onOpenUsage },
      { id: 'cmd-diff', label: 'Git: View Full Repository Diff', icon: 'codicon-diff', action: onOpenDiff },
      { id: 'cmd-revert', label: 'Git: Rollback Last Commit (HEAD~1)', icon: 'codicon-discard', action: onTriggerRevert },
      { id: 'cmd-logs', label: 'View: Open Audit & Error Logs', icon: 'codicon-output', action: onOpenLogs },
      { id: 'cmd-terminal', label: 'View: Toggle Bottom Panel', icon: 'codicon-terminal', shortcut: 'Ctrl+J', action: () => setShowBottomPanel((v) => !v) },
      { id: 'cmd-agent', label: 'View: Toggle Secondary AI Side Bar', icon: 'codicon-layout-sidebar-right', action: () => setShowAgentSidebar((v) => !v) },
      { id: 'cmd-mobile', label: 'View: Switch to Mobile Pocket IDE', icon: 'codicon-device-mobile', action: () => onSwitchView?.('mobile') },
    ],
    [onOpenSessions, onOpenModelConfig, onOpenUsage, onOpenDiff, onTriggerRevert, onOpenLogs, onSwitchView]
  );

  const effectiveBottomHeight = bottomMaximized ? 520 : bottomHeight;

  return (
    <div className="vscode-workbench flex flex-col h-screen w-screen bg-[var(--vscode-bg-chrome)] text-[var(--vscode-fg)] overflow-hidden">
      {/* 1. Title Bar (35px) */}
      <TitleBar
        sessionData={sessionData}
        showPrimarySidebar={Boolean(activeActivity)}
        onTogglePrimarySidebar={() => setActiveActivity((prev) => (prev ? null : 'explorer'))}
        showBottomPanel={showBottomPanel}
        onToggleBottomPanel={() => setShowBottomPanel((v) => !v)}
        showAgentSidebar={showAgentSidebar}
        onToggleAgentSidebar={() => setShowAgentSidebar((v) => !v)}
        onOpenCommandPalette={(mode) => {
          setPaletteMode(mode);
          setPaletteOpen(true);
        }}
        onSwitchView={onSwitchView}
      />

      {/* 2. Main Workbench Body */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Far-Left Activity Bar (48px) */}
        <ActivityBar
          activeActivity={activeActivity}
          onSelectActivity={setActiveActivity}
          changedFilesCount={gitDiff?.files?.length || 0}
          onOpenSessions={onOpenSessions}
          onOpenLogs={onOpenLogs}
          onOpenSettings={onOpenModelConfig}
        />

        {/* Primary Side Bar (Collapsible + Resizable) */}
        {activeActivity && (
          <>
            <aside
              style={{ width: sidebarWidth }}
              className="bg-[var(--vscode-bg-chrome)] flex flex-col flex-shrink-0 overflow-hidden"
            >
              {activeActivity === 'explorer' && (
                <FileTree
                  fileTree={fileTree}
                  repoName={repoName}
                  activePath={activeTab?.path}
                  onOpenFile={handleOpenFile}
                  onRefresh={onRefreshFiles}
                  onCreateFile={handleCreateFile}
                />
              )}
              {activeActivity === 'search' && (
                <SearchPanel apiCall={apiCall} onOpenFileAtLine={handleOpenFile} />
              )}
              {activeActivity === 'git' && (
                <SourceControlPanel
                  sessionData={sessionData}
                  gitDiff={gitDiff}
                  onOpenFileDiff={handleOpenFileDiff}
                  onOpenFile={handleOpenFile}
                  onTriggerRevert={onTriggerRevert}
                  onRefresh={fetchGitDiff}
                />
              )}
            </aside>
            <SplitSash
              orientation="vertical"
              onDragDelta={(dx) =>
                setSidebarWidth((w) => Math.max(170, Math.min(520, w + dx)))
              }
            />
          </>
        )}

        {/* Center Editor Group + Bottom Panel */}
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden bg-[var(--vscode-bg-editor)]">
          {openTabs.length > 0 && (
            <EditorTabs
              tabs={openTabs}
              activeTabId={activeTabId}
              activeTab={activeTab}
              onSelectTab={setActiveTabId}
              onCloseTab={handleCloseTab}
              onSaveActive={handleSaveTab}
              onOpenDiffActive={handleOpenFileDiff}
              onAskAgentActive={(path) => {
                setShowAgentSidebar(true);
                setAgentInput(`Explain and improve \`${path}\`: `);
              }}
            />
          )}

          {activeTab && <Breadcrumbs filePath={activeTab.path} />}

          <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
            {activeTab ? (
              <CodeEditor
                tab={activeTab}
                onChange={handleEditorChange}
                onSave={handleSaveTab}
                onCursorChange={setCursor}
                revealLine={revealLine}
              />
            ) : (
              <WelcomeTab
                onOpenQuickOpen={() => {
                  setPaletteMode('files');
                  setPaletteOpen(true);
                }}
                onOpenCommands={() => {
                  setPaletteMode('commands');
                  setPaletteOpen(true);
                }}
                onToggleTerminal={() => setShowBottomPanel((v) => !v)}
              />
            )}
          </div>

          {showBottomPanel && (
            <>
              <SplitSash
                orientation="horizontal"
                onDragDelta={(dy) => {
                  setBottomMaximized(false);
                  setBottomHeight((h) => Math.max(110, Math.min(560, h - dy)));
                }}
              />
              <BottomPanel
                height={effectiveBottomHeight}
                activeTab={bottomTab}
                onSelectTab={setBottomTab}
                onClose={() => setShowBottomPanel(false)}
                isMaximized={bottomMaximized}
                onToggleMaximize={() => setBottomMaximized((m) => !m)}
                sessionName={activeSession}
                gitDiff={gitDiff}
                outputLogs={outputLogs}
                onClearOutput={() => setOutputLogs([])}
              />
            </>
          )}
        </div>

        {/* Secondary Side Bar — Antigravity AI Agent */}
        {showAgentSidebar && (
          <>
            <SplitSash
              orientation="vertical"
              onDragDelta={(dx) =>
                setRightWidth((w) => Math.max(260, Math.min(620, w - dx)))
              }
            />
            <AgentSidecar
              width={rightWidth}
              sessionData={sessionData}
              activeFilePath={activeTab?.path}
              messages={agentMessages}
              loading={agentLoading}
              streamChunks={streamChunks}
              input={agentInput}
              onInputChange={setAgentInput}
              onSend={handleSendAgent}
              onClearChat={() =>
                setAgentMessages([
                  { sender: 'bot', text: 'Conversation cleared. How can I help?' },
                ])
              }
              onOpenFile={handleOpenFile}
              onOpenFileDiff={handleOpenFileDiff}
              onOpenModelConfig={onOpenModelConfig}
              onTriggerRevert={onTriggerRevert}
              onClose={() => setShowAgentSidebar(false)}
            />
          </>
        )}
      </div>

      {/* 3. Status Bar (22px) */}
      <StatusBar
        sessionData={sessionData}
        activeTab={activeTab}
        cursor={cursor}
        wsConnected={wsConnected}
        onOpenSessions={onOpenSessions}
        onOpenDiff={onOpenDiff}
        onOpenModelConfig={onOpenModelConfig}
        onOpenUsage={onOpenUsage}
        onSwitchView={onSwitchView}
      />

      {/* 4. Command Palette / File Quick Open */}
      <CommandPalette
        open={paletteOpen}
        initialMode={paletteMode}
        onClose={() => setPaletteOpen(false)}
        fileTree={fileTree}
        onOpenFile={handleOpenFile}
        commands={paletteCommands}
      />
    </div>
  );
}
