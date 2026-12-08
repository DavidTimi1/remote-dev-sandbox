import React, { useState, useEffect, useCallback } from 'react';
import PocketDrawer from './mobile/PocketDrawer';
import PocketFilesView, { type BufferSlot, type BufferState } from './mobile/PocketFilesView';
import PocketAgentView from './mobile/PocketAgentView';
import PocketTerminalView, { type TerminalLine } from './mobile/PocketTerminalView';
import { readFileCached, invalidateFileCache } from '../utils/fileCache';
import type { AgentMessage, SharedIDEProps } from '../types/ide';

type MobileTab = 'files' | 'agent' | 'terminal';

export default function PocketIDE({
  sessionData,
  fileTree,
  initialFile,
  initialTab,
  onRefreshFiles,
  onSwitchView,
  onOpenDiff,
  onTriggerRevert,
  onOpenLogs,
  onOpenSessions,
  onOpenModelConfig,
  onOpenUsage,
  apiCall,
}: SharedIDEProps) {
  const [activeTab, setActiveTab] = useState<MobileTab>(
    initialTab === 'agent' || initialTab === 'terminal' ? initialTab : 'files'
  );
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);

  const [buffers, setBuffers] = useState<Record<BufferSlot, BufferState>>({
    A: { path: null, content: '', originalContent: '', isEditing: false },
    B: { path: null, content: '', originalContent: '', isEditing: false },
  });
  const [lastActiveBuffer, setLastActiveBuffer] = useState<BufferSlot>('A');

  const [chatMessages, setChatMessages] = useState<AgentMessage[]>([
    {
      sender: 'bot',
      text: 'RemoteAI Agent ready. Send an instruction to inspect or edit your repository.',
    },
  ]);
  const [agentInput, setAgentInput] = useState('');
  const [agentLoading, setAgentLoading] = useState(false);

  const [terminalLines, setTerminalLines] = useState<TerminalLine[]>([
    { text: 'Remote shell ready. Tap a quick command or type below.', type: 'system' },
  ]);
  const [terminalInput, setTerminalInput] = useState('');

  const activeSession = sessionData?.active_session || 'default';

  useEffect(() => {
    const backBtn = window.Telegram?.WebApp?.BackButton;
    if (!backBtn) return;
    if (sidebarOpen || optionsOpen) {
      backBtn.show();
      const handler = () => {
        setSidebarOpen(false);
        setOptionsOpen(false);
      };
      backBtn.onClick(handler);
      return () => {
        backBtn.offClick(handler);
        backBtn.hide();
      };
    } else {
      backBtn.hide();
    }
  }, [sidebarOpen, optionsOpen]);

  const openFile = useCallback(
    async (filePath: string) => {
      const data = await readFileCached(filePath, activeSession);
      if (data.error || data.content === undefined) {
        alert(`Error reading file: ${data.error || 'Unknown error'}`);
        return;
      }

      setBuffers((prev) => {
        let targetSlot: BufferSlot = 'A';
        if (prev.A.path === filePath) targetSlot = 'A';
        else if (prev.B.path === filePath) targetSlot = 'B';
        else if (!prev.A.path) targetSlot = 'A';
        else if (!prev.B.path) targetSlot = 'B';
        else targetSlot = lastActiveBuffer;

        setLastActiveBuffer(targetSlot);
        return {
          ...prev,
          [targetSlot]: {
            path: filePath,
            content: data.content!,
            originalContent: data.content!,
            isEditing: false,
          },
        };
      });

      window.Telegram?.WebApp?.HapticFeedback?.selectionChanged?.();
      setSidebarOpen(false);
      setActiveTab('files');
    },
    [activeSession, lastActiveBuffer]
  );

  useEffect(() => {
    if (initialFile) {
      openFile(initialFile);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFile]);

  function closeBuffer(slot: BufferSlot) {
    setBuffers((prev) => {
      const updated = {
        ...prev,
        [slot]: { path: null, content: '', originalContent: '', isEditing: false },
      };
      if (slot === 'A' && updated.B.path) setLastActiveBuffer('B');
      if (slot === 'B' && updated.A.path) setLastActiveBuffer('A');
      return updated;
    });
  }

  async function saveBuffer(slot: BufferSlot) {
    const buf = buffers[slot];
    if (!buf.path) return;
    const res = await apiCall('/api/files/save', 'POST', {
      path: buf.path,
      content: buf.content,
    });
    if (res.error) {
      alert(`Failed to save: ${res.error}`);
    } else {
      invalidateFileCache(activeSession, buf.path);
      window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.('success');
      setBuffers((prev) => ({
        ...prev,
        [slot]: { ...prev[slot], originalContent: buf.content, isEditing: false },
      }));
      await onRefreshFiles();
    }
  }

  async function handleSendAgent(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const prompt = agentInput.trim();
    if (!prompt || agentLoading) return;

    setChatMessages((prev) => [...prev, { sender: 'user', text: prompt }]);
    setAgentInput('');
    setAgentLoading(true);
    window.Telegram?.WebApp?.HapticFeedback?.impactOccurred?.('light');

    const res = await apiCall('/api/aider', 'POST', { prompt, surface: 'mobile' });
    setAgentLoading(false);

    if (res.error || res.status === 'error') {
      setChatMessages((prev) => [
        ...prev,
        { sender: 'bot', text: res.output || `Error: ${res.error}` },
      ]);
    } else {
      setChatMessages((prev) => [
        ...prev,
        {
          sender: 'bot',
          text: res.antigravity_msg || res.output || 'Execution completed.',
          diffInfo: res.diff_info || null,
        },
      ]);
      (res.diff_info?.files || []).forEach((f: { file: string }) =>
        invalidateFileCache(activeSession, f.file)
      );
      await onRefreshFiles();
    }
  }

  async function handleRunCommand(cmdString?: string) {
    const cmd = (cmdString || terminalInput).trim();
    if (!cmd) return;

    setTerminalLines((prev) => [...prev, { text: `$ ${cmd}`, type: 'cmd' }]);
    setTerminalInput('');

    const res = await apiCall('/api/sh', 'POST', { cmd });
    if (res.error) {
      setTerminalLines((prev) => [...prev, { text: `Error: ${res.error}`, type: 'error' }]);
    } else {
      setTerminalLines((prev) => [
        ...prev,
        { text: res.output || 'Done.', type: res.code === 0 ? 'output' : 'error' },
      ]);
    }
  }

  return (
    <div
      className="flex flex-col h-screen w-screen bg-[var(--vscode-bg-chrome)] text-[var(--vscode-fg)] overflow-hidden select-none"
      style={{
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      <header className="h-[46px] bg-[var(--vscode-bg-chrome)] border-b border-[var(--vscode-border)] px-3 flex items-center justify-between z-30 flex-shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="w-[32px] h-[32px] rounded-[4px] flex items-center justify-center text-[var(--vscode-fg)] hover:bg-[var(--vscode-bg-hover)] cursor-pointer"
            title="Explorer"
          >
            <i className="codicon codicon-files text-[18px]" />
          </button>
          <span className="font-semibold text-[14px] text-white truncate">RemoteAI</span>
          <button
            type="button"
            onClick={onOpenSessions}
            className="flex items-center gap-1 bg-[#252526] border border-[var(--vscode-border-input)] rounded-[4px] px-2 py-0.5 text-[11px] font-mono text-[var(--vscode-fg)] truncate max-w-[120px] cursor-pointer"
          >
            <span className="w-[6px] h-[6px] rounded-full bg-[var(--vscode-success)] flex-shrink-0" />
            <span className="truncate">{activeSession}</span>
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onTriggerRevert}
            className="w-[32px] h-[32px] rounded-[4px] flex items-center justify-center text-[var(--vscode-error)] hover:bg-[var(--vscode-bg-hover)] cursor-pointer"
            title="Rollback Last Commit"
          >
            <i className="codicon codicon-discard text-[16px]" />
          </button>
          <button
            type="button"
            onClick={() => onSwitchView('desktop')}
            className="h-[30px] px-2 rounded-[4px] flex items-center gap-1 text-[12px] text-[var(--vscode-fg)] hover:bg-[var(--vscode-bg-hover)] cursor-pointer"
            title="Switch to Desktop VS Code View"
          >
            <i className="codicon codicon-device-desktop text-[15px] text-[var(--vscode-accent)]" />
            <span className="hidden sm:inline">Desktop</span>
          </button>
          <button
            type="button"
            onClick={() => setOptionsOpen((prev) => !prev)}
            className="w-[32px] h-[32px] rounded-[4px] flex items-center justify-center text-[var(--vscode-fg)] hover:bg-[var(--vscode-bg-hover)] cursor-pointer"
          >
            <i className="codicon codicon-ellipsis text-[16px]" />
          </button>
        </div>
      </header>

      {optionsOpen && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOptionsOpen(false)} />
          <div className="absolute top-[48px] right-2.5 w-[220px] bg-[var(--vscode-bg-elevated)] border border-[var(--vscode-border-widget)] rounded-[6px] shadow-2xl z-50 py-1 text-[13px]">
            {[
              { icon: 'codicon-diff', label: 'View Git Diff', action: onOpenDiff },
              { icon: 'codicon-graph', label: 'Usage & Prompt History', action: onOpenUsage },
              { icon: 'codicon-output', label: 'Audit & Error Logs', action: () => onOpenLogs('tail') },
              { icon: 'codicon-remote-explorer', label: 'Sessions Manager', action: onOpenSessions },
              { icon: 'codicon-sparkle', label: 'Model & Harness', action: onOpenModelConfig },
              { icon: 'codicon-refresh', label: 'Refresh File Tree', action: onRefreshFiles },
              { icon: 'codicon-device-desktop', label: 'Open Desktop IDE', action: () => onSwitchView('desktop') },
            ].map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => {
                  setOptionsOpen(false);
                  item.action();
                }}
                className="w-full text-left px-3 py-2 hover:bg-[var(--vscode-bg-selection)] hover:text-white flex items-center gap-2.5 cursor-pointer"
              >
                <i className={`codicon ${item.icon} text-[14px]`} />
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        </>
      )}

      <PocketDrawer
        open={sidebarOpen}
        repoPath={sessionData?.repo}
        fileTree={fileTree}
        onClose={() => setSidebarOpen(false)}
        onOpenFile={openFile}
      />

      <main className="flex-1 relative overflow-hidden pb-[66px]">
        {activeTab === 'files' && (
          <PocketFilesView
            buffers={buffers}
            lastActiveBuffer={lastActiveBuffer}
            onSelectSlot={setLastActiveBuffer}
            onOpenDrawer={() => setSidebarOpen(true)}
            onToggleEdit={(slot) =>
              setBuffers((prev) => ({
                ...prev,
                [slot]: { ...prev[slot], isEditing: !prev[slot].isEditing },
              }))
            }
            onCloseBuffer={closeBuffer}
            onChangeContent={(slot, content) =>
              setBuffers((prev) => ({ ...prev, [slot]: { ...prev[slot], content } }))
            }
            onSaveBuffer={saveBuffer}
            onAskAgentFile={(filePath) => {
              setAgentInput(`In \`${filePath}\`, `);
              setActiveTab('agent');
            }}
          />
        )}

        {activeTab === 'agent' && (
          <PocketAgentView
            sessionData={sessionData}
            messages={chatMessages}
            loading={agentLoading}
            input={agentInput}
            onInputChange={setAgentInput}
            onSend={handleSendAgent}
            onOpenFile={openFile}
            onOpenModelConfig={onOpenModelConfig}
          />
        )}

        {activeTab === 'terminal' && (
          <PocketTerminalView
            lines={terminalLines}
            input={terminalInput}
            onInputChange={setTerminalInput}
            onRunCommand={handleRunCommand}
            onClear={() => setTerminalLines([{ text: 'Cleared.', type: 'system' }])}
          />
        )}
      </main>

      <nav
        className="fixed bottom-2 left-1/2 -translate-x-1/2 w-[92vw] max-w-[380px] h-[48px] bg-[#202020]/95 backdrop-blur-md border border-[var(--vscode-border-widget)] rounded-[8px] shadow-2xl flex items-center justify-around px-1.5 z-30"
        style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
      >
        {(
          [
            { id: 'files', icon: 'codicon-files', label: 'Files' },
            { id: 'agent', icon: 'codicon-sparkle', label: 'Agent' },
            { id: 'terminal', icon: 'codicon-terminal', label: 'Terminal' },
          ] as Array<{ id: MobileTab; icon: string; label: string }>
        ).map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex-1 h-[36px] rounded-[5px] flex items-center justify-center gap-1.5 text-[12px] font-medium cursor-pointer transition-colors ${
                active
                  ? 'bg-[var(--vscode-accent)] text-white'
                  : 'text-[var(--vscode-fg-subtle)] hover:text-white'
              }`}
            >
              <i className={`codicon ${tab.icon} text-[15px]`} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}

