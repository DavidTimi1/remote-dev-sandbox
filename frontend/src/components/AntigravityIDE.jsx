import React, { useState, useEffect, useRef } from 'react';
import { 
  Folder, Search, GitBranch, Terminal as TerminalIcon, Settings, 
  Smartphone, RotateCcw, Save, Play, X, Check, Eye, Edit3, 
  Sparkles, Send, Shield, ChevronRight, ChevronDown, FileCode,
  FileText, CornerDownLeft, RefreshCw, Layers
} from 'lucide-react';
import { highlightCode, getLanguageFromPath } from '../utils/syntax';
import { renderAnsiText } from '../utils/ansi';

export default function AntigravityIDE({
  sessionData,
  fileTree,
  onRefreshFiles,
  onSwitchView,
  onOpenDiff,
  onTriggerRevert,
  onOpenLogs,
  onOpenSessions,
  onOpenModelConfig,
  apiCall
}) {
  // Activity Bar selection
  const [activeActivity, setActiveActivity] = useState('explorer'); // 'explorer' | 'search' | 'git' | 'terminal' | 'settings'
  const [sidebarWidth, setSidebarWidth] = useState(250);
  const [rightPanelWidth, setRightPanelWidth] = useState(380);
  const [bottomPanelHeight, setBottomPanelHeight] = useState(220);
  const [bottomTab, setBottomTab] = useState('terminal'); // 'terminal' | 'logs' | 'diff'

  // Open tabs in editor
  const [openTabs, setOpenTabs] = useState([]); // [{ path, content, originalContent, isDirty, isEditing }]
  const [activeTabPath, setActiveTabPath] = useState(null);

  // Search in files
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);

  // Git diff stats
  const [gitDiff, setGitDiff] = useState(null);

  // Terminal
  const [terminalLines, setTerminalLines] = useState([
    { text: '⚡ Antigravity Remote Shell Terminal Initialized', type: 'system' }
  ]);
  const [terminalInput, setTerminalInput] = useState('');
  const terminalBottomRef = useRef(null);

  // Agent Chat
  const [agentMessages, setAgentMessages] = useState([
    {
      sender: 'bot',
      text: '🤖 **Antigravity AI Agent Ready**\nI am your remote paired engineer with direct access to your workspace git repository, file search, and shell execution. How can I assist you today?'
    }
  ]);
  const [agentInput, setAgentInput] = useState('');
  const [agentLoading, setAgentLoading] = useState(false);
  const agentBottomRef = useRef(null);

  useEffect(() => {
    agentBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [agentMessages, agentLoading]);

  useEffect(() => {
    terminalBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [terminalLines]);

  useEffect(() => {
    fetchGitDiff();
  }, [sessionData]);

  async function fetchGitDiff() {
    const data = await apiCall('/api/diff');
    if (!data.error) setGitDiff(data);
  }

  // Open a file into editor tabs
  async function handleOpenFile(filePath) {
    const existing = openTabs.find(t => t.path === filePath);
    if (existing) {
      setActiveTabPath(filePath);
      return;
    }

    const res = await apiCall(`/api/files/read?path=${encodeURIComponent(filePath)}`);
    if (res.error) {
      alert(`Error reading file: ${res.error}`);
      return;
    }

    const newTab = {
      path: filePath,
      content: res.content,
      originalContent: res.content,
      isDirty: false,
      isEditing: false
    };

    setOpenTabs(prev => [...prev, newTab]);
    setActiveTabPath(filePath);
  }

  function handleCloseTab(path, e) {
    e?.stopPropagation();
    setOpenTabs(prev => {
      const filtered = prev.filter(t => t.path !== path);
      if (activeTabPath === path) {
        const next = filtered[filtered.length - 1];
        setActiveTabPath(next ? next.path : null);
      }
      return filtered;
    });
  }

  async function handleSaveFile(path) {
    const tab = openTabs.find(t => t.path === path);
    if (!tab) return;

    const res = await apiCall('/api/files/save', 'POST', { path: tab.path, content: tab.content });
    if (res.error) {
      alert(`Save error: ${res.error}`);
    } else {
      setOpenTabs(prev => prev.map(t => t.path === path ? { ...t, originalContent: tab.content, isDirty: false } : t));
      onRefreshFiles?.();
      fetchGitDiff();
    }
  }

  function handleEditorChange(val) {
    setOpenTabs(prev => prev.map(t => {
      if (t.path === activeTabPath) {
        return { ...t, content: val, isDirty: val !== t.originalContent };
      }
      return t;
    }));
  }

  // Terminal Runner
  async function runTerminalCommand(cmdString) {
    const cmd = (cmdString || terminalInput).trim();
    if (!cmd) return;

    setTerminalLines(prev => [...prev, { text: `$ ${cmd}`, type: 'cmd' }]);
    setTerminalInput('');

    const res = await apiCall('/api/sh', 'POST', { cmd });
    if (res.error) {
      setTerminalLines(prev => [...prev, { text: `Error: ${res.error}`, type: 'error' }]);
    } else {
      setTerminalLines(prev => [
        ...prev,
        { text: res.output || 'Done (no output).', type: res.code === 0 ? 'output' : 'error' }
      ]);
    }
    fetchGitDiff();
  }

  // Agent Prompt
  async function handleSendAgent(e) {
    e?.preventDefault();
    const prompt = agentInput.trim();
    if (!prompt || agentLoading) return;

    setAgentMessages(prev => [...prev, { sender: 'user', text: prompt }]);
    setAgentInput('');
    setAgentLoading(true);

    const res = await apiCall('/api/aider', 'POST', { prompt });
    setAgentLoading(false);

    if (res.error) {
      setAgentMessages(prev => [...prev, { sender: 'bot', text: `❌ Execution Error: ${res.error}` }]);
    } else {
      const output = res.antigravity_msg || res.output || 'Done.';
      setAgentMessages(prev => [...prev, { sender: 'bot', text: output }]);
      onRefreshFiles?.();
      fetchGitDiff();
    }
  }

  const activeTab = openTabs.find(t => t.path === activeTabPath);

  return (
    <div className="flex flex-col h-screen w-screen bg-[#090d16] text-[#e6edf3] font-sans overflow-hidden select-none">
      
      {/* Antigravity Top Menu Bar */}
      <header className="h-9 bg-[#0d121f] border-b border-white/10 px-3 flex items-center justify-between text-xs flex-shrink-0 z-20">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 font-semibold">
            <span className="text-blue-400 font-bold">⚡ Antigravity IDE</span>
            <span className="text-gray-500">•</span>
            <span className="text-gray-300 font-mono text-[11px] bg-white/5 px-2 py-0.5 rounded border border-white/10">
              {sessionData?.active_session || 'default'} ({sessionData?.branch || 'master'})
            </span>
          </div>
          <span className="text-gray-500 hidden md:inline text-[11px] truncate max-w-sm">
            {sessionData?.repo || '~/codes/catch-up'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {/* Rollback Button */}
          <button 
            onClick={onTriggerRevert}
            className="flex items-center gap-1 text-[11px] px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 hover:bg-rose-500/25 border border-rose-500/30 transition"
            title="Rollback Last Change"
          >
            <RotateCcw size={12} />
            <span>Rollback</span>
          </button>

          {/* View Diff Button */}
          <button 
            onClick={onOpenDiff}
            className="flex items-center gap-1 text-[11px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 border border-emerald-500/30 transition"
          >
            <GitBranch size={12} />
            <span>Diff ({gitDiff?.files?.length || 0})</span>
          </button>

          {/* Switch to Mobile Pocket IDE */}
          <button 
            onClick={() => onSwitchView('mobile')}
            className="flex items-center gap-1 text-[11px] px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 hover:bg-indigo-500/30 border border-indigo-500/40 transition font-semibold"
            title="Switch to Mobile RemoteAI Pocket IDE"
          >
            <Smartphone size={13} />
            <span>Mobile View</span>
          </button>

          <button 
            onClick={onOpenSessions} 
            className="text-gray-400 hover:text-white p-1" 
            title="Session Switcher"
          >
            <Layers size={14} />
          </button>
        </div>
      </header>

      {/* Main Workbench Body */}
      <div className="flex flex-1 overflow-hidden">
        
        {/* Far-Left Activity Bar */}
        <nav className="w-12 bg-[#060911] border-r border-white/10 flex flex-col items-center py-2 gap-3 flex-shrink-0 z-10">
          <button 
            onClick={() => setActiveActivity(activeActivity === 'explorer' ? null : 'explorer')}
            className={`p-2 rounded-lg transition ${activeActivity === 'explorer' ? 'text-blue-400 bg-white/10' : 'text-gray-400 hover:text-white'}`}
            title="Explorer"
          >
            <Folder size={18} />
          </button>
          
          <button 
            onClick={() => setActiveActivity(activeActivity === 'git' ? null : 'git')}
            className={`p-2 rounded-lg relative transition ${activeActivity === 'git' ? 'text-blue-400 bg-white/10' : 'text-gray-400 hover:text-white'}`}
            title="Source Control"
          >
            <GitBranch size={18} />
            {gitDiff?.files?.length > 0 && (
              <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_6px_#34d399]"></span>
            )}
          </button>

          <button 
            onClick={() => setActiveActivity(activeActivity === 'search' ? null : 'search')}
            className={`p-2 rounded-lg transition ${activeActivity === 'search' ? 'text-blue-400 bg-white/10' : 'text-gray-400 hover:text-white'}`}
            title="Search"
          >
            <Search size={18} />
          </button>

          <div className="mt-auto flex flex-col gap-2">
            <button 
              onClick={onOpenLogs}
              className="p-2 text-gray-400 hover:text-white rounded-lg"
              title="Audit Logs"
            >
              <FileText size={18} />
            </button>
            <button 
              onClick={onOpenModelConfig}
              className="p-2 text-gray-400 hover:text-white rounded-lg"
              title="Model Settings"
            >
              <Settings size={18} />
            </button>
          </div>
        </nav>

        {/* Collapsible Left Primary Sidebar */}
        {activeActivity && (
          <aside style={{ width: sidebarWidth }} className="bg-[#0b101c] border-r border-white/10 flex flex-col overflow-hidden flex-shrink-0">
            {activeActivity === 'explorer' && (
              <>
                <div className="p-2.5 border-b border-white/10 flex items-center justify-between text-xs font-semibold text-gray-300">
                  <span>EXPLORER</span>
                  <button onClick={onRefreshFiles} className="text-gray-400 hover:text-white p-1" title="Refresh">
                    <RefreshCw size={13} />
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto p-1 font-mono text-xs">
                  {fileTree.map(file => (
                    <div 
                      key={file.path}
                      onClick={() => handleOpenFile(file.path)}
                      className={`px-2.5 py-1.5 rounded flex items-center gap-2 cursor-pointer truncate ${
                        activeTabPath === file.path ? 'bg-blue-600/20 text-blue-300 border-l-2 border-blue-500' : 'text-gray-400 hover:text-white hover:bg-white/5'
                      }`}
                    >
                      <FileCode size={14} className="text-blue-400 flex-shrink-0" />
                      <span className="truncate">{file.path}</span>
                    </div>
                  ))}
                </div>
              </>
            )}

            {activeActivity === 'git' && (
              <div className="flex-1 flex flex-col overflow-hidden text-xs">
                <div className="p-2.5 border-b border-white/10 font-semibold text-gray-300 flex items-center justify-between">
                  <span>SOURCE CONTROL</span>
                  <button onClick={onTriggerRevert} className="text-rose-400 hover:bg-rose-500/20 p-1 rounded" title="Rollback HEAD~1">
                    <RotateCcw size={13} />
                  </button>
                </div>
                <div className="p-2 border-b border-white/10 text-gray-400 text-[11px]">
                  Branch: <span className="font-mono text-emerald-400 font-bold">{sessionData?.branch || 'master'}</span>
                </div>
                <div className="flex-1 overflow-y-auto p-2 space-y-1">
                  <div className="font-semibold text-gray-400 text-[11px] mb-1">CHANGES ({gitDiff?.files?.length || 0})</div>
                  {gitDiff?.files?.map(f => (
                    <div 
                      key={f.file} 
                      onClick={() => handleOpenFile(f.file)}
                      className="flex items-center justify-between p-1.5 rounded hover:bg-white/5 cursor-pointer font-mono text-[11px]"
                    >
                      <span className="truncate text-gray-300">{f.file}</span>
                      <div className="flex gap-1.5 text-[10px]">
                        <span className="text-emerald-400">+{f.added}</span>
                        <span className="text-rose-400">-{f.deleted}</span>
                      </div>
                    </div>
                  ))}
                  {(!gitDiff?.files || gitDiff.files.length === 0) && (
                    <div className="text-gray-500 italic py-4 text-center">Working directory clean</div>
                  )}
                </div>
              </div>
            )}
          </aside>
        )}

        {/* Center Editor and Bottom Panel */}
        <div className="flex-1 flex flex-col overflow-hidden">
          
          {/* Editor Header Tabs */}
          <div className="h-9 bg-[#0b101c] border-b border-white/10 flex items-center overflow-x-auto px-1 flex-shrink-0">
            {openTabs.map(tab => (
              <div 
                key={tab.path}
                onClick={() => setActiveTabPath(tab.path)}
                className={`h-full flex items-center gap-2 px-3 text-xs font-mono border-r border-white/10 cursor-pointer border-t-2 transition ${
                  activeTabPath === tab.path 
                    ? 'bg-[#151d2f] text-white border-t-blue-500 font-semibold' 
                    : 'text-gray-400 hover:bg-white/5 border-t-transparent'
                }`}
              >
                <FileCode size={13} className="text-blue-400" />
                <span className="truncate max-w-[140px]">{tab.path.split('/').pop()}</span>
                {tab.isDirty && <span className="w-1.5 h-1.5 rounded-full bg-amber-400"></span>}
                <button 
                  onClick={(e) => handleCloseTab(tab.path, e)}
                  className="p-0.5 rounded hover:bg-white/10 text-gray-400 hover:text-white"
                >
                  <X size={12} />
                </button>
              </div>
            ))}
            {openTabs.length === 0 && (
              <div className="text-gray-500 text-xs italic px-3">No open files. Select a file from Explorer.</div>
            )}
          </div>

          {/* Breadcrumb Bar */}
          {activeTab && (
            <div className="h-6 bg-[#0e1424] border-b border-white/5 px-3 flex items-center justify-between text-[11px] font-mono text-gray-400 flex-shrink-0">
              <span className="truncate">{sessionData?.active_session} &gt; {activeTab.path}</span>
              <div className="flex items-center gap-2">
                <button 
                  onClick={() => handleSaveFile(activeTab.path)}
                  className="hover:text-emerald-400 flex items-center gap-1"
                >
                  <Save size={12} /> Save
                </button>
                <button 
                  onClick={() => {
                    setAgentInput(`Explain and refactor file '${activeTab.path}'`);
                  }}
                  className="hover:text-purple-300 flex items-center gap-1"
                >
                  <Sparkles size={12} /> Ask Agent
                </button>
              </div>
            </div>
          )}

          {/* Main Editor Body */}
          <div className="flex-1 relative overflow-auto bg-[#05080f]">
            {activeTab ? (
              <div className="min-h-full flex text-xs font-mono">
                {/* Line Numbers Gutter */}
                <div className="w-12 bg-[#090d16] text-gray-600 text-right pr-2 py-3 select-none flex-shrink-0 leading-[1.5rem]">
                  {activeTab.content.split('\n').map((_, idx) => (
                    <div key={idx}>{idx + 1}</div>
                  ))}
                </div>
                {/* Textarea / Highlighted Editor */}
                <div className="flex-1 relative p-3">
                  <textarea 
                    value={activeTab.content}
                    onChange={e => handleEditorChange(e.target.value)}
                    className="w-full h-full min-h-[500px] bg-transparent text-gray-200 outline-none resize-none leading-[1.5rem] font-mono"
                    spellCheck="false"
                  />
                </div>
              </div>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-gray-500">
                <div className="text-5xl mb-3 opacity-40">⚡</div>
                <h2 className="text-base font-semibold text-gray-300">Antigravity Remote Workspace</h2>
                <p className="text-xs max-w-sm text-center mt-1 text-gray-500">
                  Select a file from Explorer to edit, or instruct the AI Agent in the right panel to implement changes automatically.
                </p>
              </div>
            )}
          </div>

          {/* Bottom Dock (Terminal / Logs) */}
          <div style={{ height: bottomPanelHeight }} className="bg-[#090d16] border-t border-white/10 flex flex-col flex-shrink-0">
            <div className="h-8 bg-[#0d121f] border-b border-white/10 px-2 flex items-center justify-between text-xs font-mono">
              <div className="flex items-center gap-1">
                <button 
                  onClick={() => setBottomTab('terminal')}
                  className={`px-3 py-1 rounded-t flex items-center gap-1.5 ${bottomTab === 'terminal' ? 'bg-[#151d2f] text-white font-semibold' : 'text-gray-400 hover:text-white'}`}
                >
                  <TerminalIcon size={12} /> Terminal
                </button>
                <button 
                  onClick={() => setBottomTab('diff')}
                  className={`px-3 py-1 rounded-t flex items-center gap-1.5 ${bottomTab === 'diff' ? 'bg-[#151d2f] text-white font-semibold' : 'text-gray-400 hover:text-white'}`}
                >
                  <GitBranch size={12} /> Git Diff
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button 
                  onClick={() => setTerminalLines([{ text: 'Terminal cleared.', type: 'system' }])}
                  className="text-[10px] text-gray-400 hover:text-white"
                >
                  Clear
                </button>
              </div>
            </div>

            {bottomTab === 'terminal' && (
              <div className="flex-1 flex flex-col overflow-hidden p-2 text-xs font-mono">
                <div className="flex-1 overflow-y-auto space-y-1">
                  {terminalLines.map((line, idx) => (
                    <div key={idx} className={`leading-relaxed break-all ${
                      line.type === 'cmd' ? 'text-cyan-400 font-bold' :
                      line.type === 'error' ? 'text-rose-400' :
                      line.type === 'system' ? 'text-gray-500 italic' :
                      'text-gray-300'
                    }`}>
                      {renderAnsiText(line.text)}
                    </div>
                  ))}
                  <div ref={terminalBottomRef} />
                </div>

                <form onSubmit={e => { e.preventDefault(); runTerminalCommand(); }} className="flex items-center gap-2 pt-1 border-t border-white/5">
                  <span className="text-emerald-400 font-bold">$</span>
                  <input 
                    type="text" 
                    value={terminalInput}
                    onChange={e => setTerminalInput(e.target.value)}
                    placeholder="Type shell command (git status, pnpm test, etc.)..."
                    className="flex-1 bg-transparent text-white placeholder-gray-600 outline-none"
                  />
                  <button type="submit" className="text-gray-400 hover:text-white">
                    <CornerDownLeft size={14} />
                  </button>
                </form>
              </div>
            )}

            {bottomTab === 'diff' && (
              <div className="flex-1 overflow-auto p-3 font-mono text-xs text-gray-300">
                <pre>{gitDiff?.patch || 'Working tree clean. No active diff.'}</pre>
              </div>
            )}
          </div>

        </div>

        {/* Right Sidecar (Antigravity AI Agent Dock) */}
        <aside style={{ width: rightPanelWidth }} className="bg-[#0b101c] border-l border-white/10 flex flex-col flex-shrink-0">
          
          {/* Sidecar Header */}
          <div className="h-10 bg-[#0d121f] border-b border-white/10 px-3 flex items-center justify-between text-xs font-semibold">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
              <span className="text-gray-200">Antigravity AI Assistant</span>
            </div>
            <span className="bg-blue-500/15 text-blue-300 font-mono text-[10px] px-2 py-0.5 rounded border border-blue-500/30">
              {sessionData?.model?.split('/').pop() || 'gemini-2.5-flash'}
            </span>
          </div>

          {/* Conversation Feed */}
          <div className="flex-1 overflow-y-auto p-3 space-y-3.5 text-xs">
            {agentMessages.map((msg, i) => (
              <div key={i} className={`flex flex-col gap-1 ${msg.sender === 'user' ? 'items-end' : 'items-start'}`}>
                <div className={`p-3 rounded-xl max-w-[95%] leading-relaxed whitespace-pre-wrap break-words ${
                  msg.sender === 'user' 
                    ? 'bg-blue-600 text-white rounded-br-none' 
                    : 'bg-[#151d2f] border border-white/10 text-gray-200 rounded-bl-none shadow-md'
                }`}>
                  {msg.text}
                </div>
              </div>
            ))}
            {agentLoading && (
              <div className="p-3 bg-[#151d2f] border border-blue-500/30 rounded-xl text-blue-300 text-xs flex items-center gap-2.5">
                <span className="w-2 h-2 rounded-full bg-blue-400 animate-ping"></span>
                Generating changes with Vertex AI Gemini & Aider...
              </div>
            )}
            <div ref={agentBottomRef} />
          </div>

          {/* Quick Context Pills */}
          <div className="p-2 border-t border-white/10 bg-[#090d16] flex gap-1.5 overflow-x-auto text-[11px]">
            <button 
              onClick={() => setAgentInput('Run git diff --stat and summarize all changes')}
              className="bg-[#151d2f] border border-white/10 text-gray-300 hover:text-white px-2.5 py-1 rounded-full whitespace-nowrap"
            >
              🌿 Diff Summary
            </button>
            <button 
              onClick={() => {
                if (activeTab?.path) {
                  setAgentInput(`Refactor and add unit test for '${activeTab.path}'`);
                } else {
                  alert('Open an active file first.');
                }
              }}
              className="bg-[#151d2f] border border-white/10 text-gray-300 hover:text-white px-2.5 py-1 rounded-full whitespace-nowrap"
            >
              📄 Refactor Active File
            </button>
          </div>

          {/* Sidecar Input Bar */}
          <form onSubmit={handleSendAgent} className="p-2.5 bg-[#0d121f] border-t border-white/10">
            <div className="flex gap-2 bg-[#151d2f] border border-white/15 rounded-xl px-3 py-2 focus-within:border-blue-500 transition">
              <textarea 
                value={agentInput}
                onChange={e => setAgentInput(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSendAgent();
                  }
                }}
                rows={2}
                placeholder="Message Antigravity Agent to modify code..."
                className="flex-1 bg-transparent text-xs text-white placeholder-gray-500 outline-none resize-none leading-relaxed"
              />
              <button 
                type="submit" 
                disabled={agentLoading || !agentInput.trim()}
                className="self-end p-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white rounded-lg transition"
              >
                <Send size={14} />
              </button>
            </div>
          </form>

        </aside>

      </div>

    </div>
  );
}
