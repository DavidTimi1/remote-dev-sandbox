import React, { useState, useEffect, useRef, useCallback } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { highlightCode } from '../utils/syntax';
import { renderAnsiText } from '../utils/ansi';
import { readFileCached, invalidateFileCache } from '../utils/fileCache';
import { getFileIconMeta, getGitStatusColor } from '../utils/treeBuilder';

/**
 * Mobile / Telegram Mini App PocketIDE.
 * Preserves thumb-friendly mobile layout (off-canvas drawer, dual-buffer code viewer,
 * floating bottom dock) while unifying on VS Code Dark Modern tokens, ETag file caching,
 * Telegram BackButton + HapticFeedback, safe-area insets, and deep-link file routing.
 */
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
}) {
  const [activeTab, setActiveTab] = useState(
    initialTab === 'agent' || initialTab === 'terminal' ? initialTab : 'files'
  );
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [optionsOpen, setOptionsOpen] = useState(false);

  // Dual Buffer Engine
  const [buffers, setBuffers] = useState({
    A: { path: null, content: '', originalContent: '', isEditing: false },
    B: { path: null, content: '', originalContent: '', isEditing: false },
  });
  const [lastActiveBuffer, setLastActiveBuffer] = useState('A');

  // AI Agent State
  const [chatMessages, setChatMessages] = useState([
    {
      sender: 'bot',
      text: 'RemoteAI Agent ready. Send an instruction to inspect or edit your repository.',
    },
  ]);
  const [agentInput, setAgentInput] = useState('');
  const [agentLoading, setAgentLoading] = useState(false);
  const chatBottomRef = useRef(null);

  // Terminal State
  const [terminalLines, setTerminalLines] = useState([
    { text: 'Remote shell ready. Tap a quick command or type below.', type: 'system' },
  ]);
  const [terminalInput, setTerminalInput] = useState('');
  const terminalBottomRef = useRef(null);

  const activeSession = sessionData?.active_session || 'default';

  // Wire Telegram Mini App BackButton to close drawers/menus cleanly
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

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages, agentLoading]);

  useEffect(() => {
    terminalBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [terminalLines]);

  // Open file into dual buffer using ETag-cached reader
  const openFile = useCallback(
    async (filePath) => {
      const data = await readFileCached(filePath, activeSession);
      if (data.error) {
        alert(`Error reading file: ${data.error}`);
        return;
      }

      setBuffers((prev) => {
        let targetSlot = 'A';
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
            content: data.content,
            originalContent: data.content,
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

  // Hydrate deep-link ?file=... from Telegram inline buttons
  useEffect(() => {
    if (initialFile) {
      openFile(initialFile);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFile]);

  function closeBuffer(slot) {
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

  function toggleEdit(slot) {
    setBuffers((prev) => ({
      ...prev,
      [slot]: { ...prev[slot], isEditing: !prev[slot].isEditing },
    }));
  }

  async function saveBuffer(slot) {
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
      onRefreshFiles?.();
    }
  }

  async function handleSendAgent(e) {
    e?.preventDefault();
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
      (res.diff_info?.files || []).forEach((f) =>
        invalidateFileCache(activeSession, f.file)
      );
      onRefreshFiles?.();
    }
  }

  async function handleRunCommand(cmdString) {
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

  const openCount = (buffers.A.path ? 1 : 0) + (buffers.B.path ? 1 : 0);
  const filteredFiles = fileTree.filter((f) =>
    f.path.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div
      className="flex flex-col h-screen w-screen bg-[var(--vscode-bg-chrome)] text-[var(--vscode-fg)] overflow-hidden select-none"
      style={{
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      {/* Top Header */}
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

      {/* Options Dropdown */}
      {optionsOpen && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOptionsOpen(false)} />
          <div className="absolute top-[48px] right-2.5 w-[220px] bg-[var(--vscode-bg-elevated)] border border-[var(--vscode-border-widget)] rounded-[6px] shadow-2xl z-50 py-1 text-[13px]">
            {[
              { icon: 'codicon-diff', label: 'View Git Diff', action: onOpenDiff },
              { icon: 'codicon-graph', label: 'Usage & Prompt History', action: onOpenUsage },
              { icon: 'codicon-output', label: 'Audit & Error Logs', action: () => onOpenLogs?.('tail') },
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
                  item.action?.();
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

      {/* Off-Canvas File Explorer Drawer */}
      {sidebarOpen && (
        <>
          <div
            className="fixed inset-0 bg-black/60 z-40"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="fixed top-0 left-0 bottom-0 w-[84vw] max-w-[320px] bg-[var(--vscode-bg-chrome)] border-r border-[var(--vscode-border)] z-50 flex flex-col shadow-2xl">
            <div className="h-[44px] px-3 border-b border-[var(--vscode-border)] flex items-center justify-between">
              <div className="min-w-0">
                <div className="text-[11px] uppercase tracking-[0.04em] font-semibold text-white">
                  Explorer
                </div>
                <div className="text-[11px] font-mono text-[var(--vscode-fg-muted)] truncate">
                  {sessionData?.repo || '~/codes'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                className="w-[28px] h-[28px] flex items-center justify-center text-[var(--vscode-fg-muted)] hover:text-white cursor-pointer"
              >
                <i className="codicon codicon-close text-[16px]" />
              </button>
            </div>

            <div className="p-2 border-b border-[var(--vscode-border)]">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter files..."
                className="w-full h-[30px] px-2.5 bg-[var(--vscode-bg-input)] border border-[var(--vscode-border-input)] focus:border-[var(--vscode-focus-border)] rounded-[4px] text-[12px] text-white outline-none"
              />
            </div>

            <div className="flex-1 overflow-y-auto py-1 font-mono text-[12px]">
              {filteredFiles.map((file) => {
                const iconMeta = getFileIconMeta(file.name);
                return (
                  <div
                    key={file.path}
                    onClick={() => openFile(file.path)}
                    className="h-[32px] px-3 hover:bg-[var(--vscode-bg-hover)] cursor-pointer flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <i
                        className={`codicon ${iconMeta.icon} text-[14px] flex-shrink-0`}
                        style={{ color: iconMeta.color }}
                      />
                      <span
                        className="truncate"
                        style={{ color: getGitStatusColor(file.git_status) }}
                      >
                        {file.path}
                      </span>
                    </div>
                    {file.git_status && (
                      <span
                        className="text-[11px] font-semibold flex-shrink-0"
                        style={{ color: getGitStatusColor(file.git_status) }}
                      >
                        {file.git_status}
                      </span>
                    )}
                  </div>
                );
              })}
              {filteredFiles.length === 0 && (
                <div className="text-center text-[var(--vscode-fg-muted)] py-8 text-[12px]">
                  No matching files
                </div>
              )}
            </div>
          </aside>
        </>
      )}

      {/* Main Content */}
      <main className="flex-1 relative overflow-hidden pb-[66px]">
        {/* VIEW 1: DUAL BUFFER FILES */}
        {activeTab === 'files' && (
          <div className="h-full flex flex-col p-2 gap-2">
            <div className="flex items-center justify-between px-1">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="inline-flex items-center gap-1.5 bg-[#252526] border border-[var(--vscode-border-input)] text-[12px] px-3 py-1 rounded-[4px] text-[var(--vscode-fg-active)] cursor-pointer"
              >
                <i className="codicon codicon-folder-opened text-[13px] text-[var(--vscode-accent)]" />
                <span>Open File</span>
              </button>
              <span className="text-[11px] font-mono text-[var(--vscode-fg-muted)]">
                {openCount} / 2 Open
              </span>
            </div>

            {openCount === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center border border-dashed border-[var(--vscode-border-input)] rounded-[6px] p-6 text-center text-[var(--vscode-fg-muted)]">
                <i className="codicon codicon-files text-[36px] opacity-40 mb-2" />
                <div className="font-medium text-[var(--vscode-fg)] text-[13px] mb-1">
                  No Files Open
                </div>
                <p className="text-[12px] max-w-[260px] mb-4">
                  Select up to 2 files from the explorer to inspect or edit side-by-side.
                </p>
                <button
                  type="button"
                  onClick={() => setSidebarOpen(true)}
                  className="bg-[var(--vscode-accent)] hover:bg-[var(--vscode-accent-hover)] text-white text-[12px] font-medium px-4 py-1.5 rounded-[4px] cursor-pointer"
                >
                  Browse Files
                </button>
              </div>
            ) : (
              <div className="flex-1 flex flex-col gap-2 overflow-hidden">
                {['A', 'B'].map((slot) => {
                  const buf = buffers[slot];
                  if (!buf.path) return null;
                  const isActive = lastActiveBuffer === slot;
                  return (
                    <div
                      key={slot}
                      onClick={() => setLastActiveBuffer(slot)}
                      className={`flex-1 flex flex-col bg-[var(--vscode-bg-editor)] rounded-[6px] border overflow-hidden ${
                        isActive
                          ? 'border-[var(--vscode-accent)]'
                          : 'border-[var(--vscode-border)]'
                      }`}
                    >
                      <div className="h-[32px] bg-[var(--vscode-bg-chrome)] px-2.5 border-b border-[var(--vscode-border)] flex items-center justify-between text-[12px]">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="px-1.5 py-[1px] rounded-[2px] bg-[var(--vscode-accent)] text-[10px] font-mono font-bold text-white">
                            {slot}
                          </span>
                          <span className="font-mono text-[var(--vscode-fg-active)] truncate">
                            {buf.path}
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleEdit(slot);
                            }}
                            className="w-[24px] h-[24px] flex items-center justify-center rounded-[3px] hover:bg-[var(--vscode-bg-hover)] text-[var(--vscode-fg)] cursor-pointer"
                            title={buf.isEditing ? 'View' : 'Edit'}
                          >
                            <i
                              className={`codicon ${
                                buf.isEditing ? 'codicon-eye' : 'codicon-edit'
                              } text-[14px]`}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              closeBuffer(slot);
                            }}
                            className="w-[24px] h-[24px] flex items-center justify-center rounded-[3px] hover:bg-[var(--vscode-bg-hover)] text-[var(--vscode-fg-muted)] cursor-pointer"
                          >
                            <i className="codicon codicon-close text-[14px]" />
                          </button>
                        </div>
                      </div>

                      <div className="flex-1 relative overflow-auto bg-[var(--vscode-bg-editor)] select-text">
                        {buf.isEditing ? (
                          <textarea
                            value={buf.content}
                            onChange={(e) =>
                              setBuffers((prev) => ({
                                ...prev,
                                [slot]: { ...prev[slot], content: e.target.value },
                              }))
                            }
                            className="w-full h-full bg-transparent text-[var(--vscode-fg-active)] font-mono text-[12.5px] p-2.5 outline-none resize-none leading-[1.5]"
                            spellCheck="false"
                          />
                        ) : (
                          <pre className="m-0 p-0">
                            <code
                              dangerouslySetInnerHTML={{
                                __html: highlightCode(buf.content, buf.path),
                              }}
                            />
                          </pre>
                        )}
                      </div>

                      <div className="h-[30px] bg-[var(--vscode-bg-chrome)] px-2.5 border-t border-[var(--vscode-border)] flex items-center justify-between text-[11.5px]">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setAgentInput(`In \`${buf.path}\`, `);
                            setActiveTab('agent');
                          }}
                          className="text-[var(--vscode-accent)] hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          <i className="codicon codicon-sparkle text-[12px]" />
                          Ask Agent
                        </button>
                        {buf.isEditing && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              saveBuffer(slot);
                            }}
                            className="bg-[var(--vscode-accent)] text-white px-2.5 py-0.5 rounded-[2px] font-medium cursor-pointer"
                          >
                            Save
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* VIEW 2: AI AGENT */}
        {activeTab === 'agent' && (
          <div className="h-full flex flex-col p-2 gap-2">
            <div className="h-[34px] bg-[#202020] border border-[var(--vscode-border)] rounded-[4px] px-3 flex items-center justify-between text-[12px]">
              <span className="font-medium text-white flex items-center gap-1.5">
                <i className="codicon codicon-sparkle text-[var(--vscode-accent)]" />
                Agent ({sessionData?.harness || 'aider'})
              </span>
              <button
                type="button"
                onClick={onOpenModelConfig}
                className="font-mono text-[11px] text-[var(--vscode-fg-subtle)] cursor-pointer"
              >
                {sessionData?.model?.split('/').pop() || 'gemini-2.5-flash'}
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-3 px-1 select-text">
              {chatMessages.map((msg, i) => (
                <div
                  key={i}
                  className={`p-2.5 rounded-[6px] text-[13px] border ${
                    msg.sender === 'user'
                      ? 'bg-[var(--vscode-bg-card)] border-[var(--vscode-border-input)] text-white ml-6 whitespace-pre-wrap'
                      : 'bg-[#1b1b1b] border-[var(--vscode-border)] text-[var(--vscode-fg)] vscode-markdown'
                  }`}
                >
                  {msg.sender === 'user' ? (
                    msg.text
                  ) : (
                    <>
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.text}</ReactMarkdown>
                      {msg.diffInfo?.files?.length > 0 && (
                        <div className="mt-2 pt-2 border-t border-[var(--vscode-border)] flex flex-wrap gap-1.5">
                          {msg.diffInfo.files.slice(0, 4).map((f) => (
                            <button
                              key={f.file}
                              type="button"
                              onClick={() => openFile(f.file)}
                              className="px-2 py-0.5 rounded-[3px] bg-[#252526] border border-[var(--vscode-border-input)] font-mono text-[11px] text-[var(--vscode-fg)] cursor-pointer"
                            >
                              {f.file.split('/').pop()} (+{f.added}/-{f.deleted})
                            </button>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              ))}
              {agentLoading && (
                <div className="p-2.5 rounded-[6px] bg-[#1b1b1b] border border-[var(--vscode-border-input)] text-[12px] flex items-center gap-2 text-[var(--vscode-fg)]">
                  <i className="codicon codicon-loading codicon-modifier-spin text-[var(--vscode-accent)]" />
                  Working with {sessionData?.harness || 'aider'}...
                </div>
              )}
              <div ref={chatBottomRef} />
            </div>

            <form
              onSubmit={handleSendAgent}
              className="flex gap-2 bg-[var(--vscode-bg-input)] border border-[var(--vscode-border-input)] focus-within:border-[var(--vscode-focus-border)] rounded-[4px] px-2.5 py-1.5"
            >
              <input
                type="text"
                value={agentInput}
                onChange={(e) => setAgentInput(e.target.value)}
                placeholder="Ask agent to edit code or explain..."
                className="flex-1 bg-transparent text-[13px] text-white placeholder-[var(--vscode-fg-placeholder)] outline-none"
              />
              <button
                type="submit"
                disabled={agentLoading || !agentInput.trim()}
                className="h-[28px] px-2.5 rounded-[3px] bg-[var(--vscode-accent)] disabled:opacity-40 text-white flex items-center justify-center cursor-pointer"
              >
                <i className="codicon codicon-send text-[13px]" />
              </button>
            </form>
          </div>
        )}

        {/* VIEW 3: TERMINAL */}
        {activeTab === 'terminal' && (
          <div className="h-full flex flex-col p-2 gap-2">
            <div className="h-[32px] bg-[#202020] border border-[var(--vscode-border)] rounded-[4px] px-3 flex items-center justify-between text-[12px]">
              <span className="font-medium text-white flex items-center gap-1.5">
                <i className="codicon codicon-terminal text-[var(--vscode-accent)]" />
                Remote Shell
              </span>
              <button
                type="button"
                onClick={() => setTerminalLines([{ text: 'Cleared.', type: 'system' }])}
                className="text-[11px] text-[var(--vscode-fg-muted)] hover:text-white cursor-pointer"
              >
                Clear
              </button>
            </div>

            <div className="flex-1 bg-[var(--vscode-bg-editor)] border border-[var(--vscode-border)] rounded-[4px] p-2.5 font-mono text-[12px] overflow-y-auto space-y-1 select-text">
              {terminalLines.map((line, idx) => (
                <div
                  key={idx}
                  className={`leading-[1.45] break-all whitespace-pre-wrap ${
                    line.type === 'cmd'
                      ? 'text-[#3794ff] font-semibold'
                      : line.type === 'error'
                      ? 'text-[var(--vscode-error)]'
                      : line.type === 'system'
                      ? 'text-[var(--vscode-fg-muted)] italic'
                      : 'text-[var(--vscode-fg)]'
                  }`}
                >
                  {renderAnsiText(line.text)}
                </div>
              ))}
              <div ref={terminalBottomRef} />
            </div>

            <div className="flex gap-1.5 overflow-x-auto py-0.5">
              {['git status', 'git diff --stat', 'git log -n 5 --oneline', 'ls -la'].map((cmd) => (
                <button
                  key={cmd}
                  type="button"
                  onClick={() => handleRunCommand(cmd)}
                  className="bg-[#252526] border border-[var(--vscode-border-input)] text-[var(--vscode-fg)] px-2.5 py-1 rounded-[3px] text-[11px] font-mono whitespace-nowrap flex-shrink-0 cursor-pointer"
                >
                  {cmd}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleRunCommand();
              }}
              className="flex items-center gap-2 bg-[var(--vscode-bg-input)] border border-[var(--vscode-border-input)] focus-within:border-[var(--vscode-focus-border)] rounded-[4px] px-2.5 py-1.5"
            >
              <span className="text-[var(--vscode-success)] font-mono font-bold">$</span>
              <input
                type="text"
                value={terminalInput}
                onChange={(e) => setTerminalInput(e.target.value)}
                placeholder="Shell command..."
                className="flex-1 bg-transparent font-mono text-[12.5px] text-white placeholder-[var(--vscode-fg-placeholder)] outline-none"
              />
              <button
                type="submit"
                className="bg-[var(--vscode-accent)] text-white text-[12px] px-2.5 py-1 rounded-[2px] cursor-pointer"
              >
                Run
              </button>
            </form>
          </div>
        )}
      </main>

      {/* Bottom Dock */}
      <nav
        className="fixed bottom-2 left-1/2 -translate-x-1/2 w-[92vw] max-w-[380px] h-[48px] bg-[#202020]/95 backdrop-blur-md border border-[var(--vscode-border-widget)] rounded-[8px] shadow-2xl flex items-center justify-around px-1.5 z-30"
        style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
      >
        {[
          { id: 'files', icon: 'codicon-files', label: 'Files' },
          { id: 'agent', icon: 'codicon-sparkle', label: 'Agent' },
          { id: 'terminal', icon: 'codicon-terminal', label: 'Terminal' },
        ].map((tab) => {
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
