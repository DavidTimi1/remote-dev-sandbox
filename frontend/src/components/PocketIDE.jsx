import React, { useState, useEffect, useRef } from 'react';
import { 
  FileCode, Terminal as TerminalIcon, Bot, Folder, RefreshCw, 
  RotateCcw, MoreVertical, X, Check, Edit3, Eye, Play, Sparkles, Send, Shield
} from 'lucide-react';
import { highlightCode } from '../utils/syntax';
import { renderAnsiText } from '../utils/ansi';

export default function PocketIDE({ 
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
  const [activeTab, setActiveTab] = useState('files'); // 'files' | 'agent' | 'terminal'
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [optionsOpen, setOptionsOpen] = useState(false);

  // Dual Buffer Engine
  const [buffers, setBuffers] = useState({
    A: { path: null, content: '', originalContent: '', isEditing: false },
    B: { path: null, content: '', originalContent: '', isEditing: false }
  });
  const [lastActiveBuffer, setLastActiveBuffer] = useState('A');

  // AI Agent State
  const [chatMessages, setChatMessages] = useState([
    {
      sender: 'bot',
      text: '⚡ RemoteAI Agent ready. Send me an instruction to analyze or edit your workspace repository.'
    }
  ]);
  const [agentInput, setAgentInput] = useState('');
  const [agentLoading, setAgentLoading] = useState(false);
  const chatBottomRef = useRef(null);

  // Terminal State
  const [terminalLines, setTerminalLines] = useState([
    { text: '⚡ DevBot Interactive Shell Ready (`/sh <cmd>`)', type: 'system' }
  ]);
  const [terminalInput, setTerminalInput] = useState('');
  const terminalBottomRef = useRef(null);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages, agentLoading]);

  useEffect(() => {
    terminalBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [terminalLines]);

  // Open file into dual buffer
  async function openFile(filePath) {
    const data = await apiCall(`/api/files/read?path=${encodeURIComponent(filePath)}`);
    if (data.error) {
      alert(`Error reading file: ${data.error}`);
      return;
    }

    let targetSlot = 'A';
    if (!buffers.A.path) {
      targetSlot = 'A';
    } else if (!buffers.B.path) {
      targetSlot = 'B';
    } else {
      targetSlot = lastActiveBuffer;
    }

    setBuffers(prev => ({
      ...prev,
      [targetSlot]: {
        path: filePath,
        content: data.content,
        originalContent: data.content,
        isEditing: false
      }
    }));
    setLastActiveBuffer(targetSlot);
    setSidebarOpen(false);
    setActiveTab('files');
  }

  function closeBuffer(slot) {
    setBuffers(prev => {
      const updated = { ...prev, [slot]: { path: null, content: '', originalContent: '', isEditing: false } };
      if (slot === 'A' && updated.B.path) setLastActiveBuffer('B');
      if (slot === 'B' && updated.A.path) setLastActiveBuffer('A');
      return updated;
    });
  }

  function toggleEdit(slot) {
    setBuffers(prev => ({
      ...prev,
      [slot]: { ...prev[slot], isEditing: !prev[slot].isEditing }
    }));
  }

  async function saveBuffer(slot) {
    const buf = buffers[slot];
    if (!buf.path) return;
    const res = await apiCall('/api/files/save', 'POST', { path: buf.path, content: buf.content });
    if (res.error) {
      alert(`Failed to save: ${res.error}`);
    } else {
      setBuffers(prev => ({
        ...prev,
        [slot]: { ...prev[slot], originalContent: buf.content, isEditing: false }
      }));
      onRefreshFiles?.();
    }
  }

  // AI Agent Prompt
  async function handleSendAgent(e) {
    e?.preventDefault();
    const prompt = agentInput.trim();
    if (!prompt || agentLoading) return;

    setChatMessages(prev => [...prev, { sender: 'user', text: prompt }]);
    setAgentInput('');
    setAgentLoading(true);

    const res = await apiCall('/api/aider', 'POST', { prompt });
    setAgentLoading(false);

    if (res.error) {
      setChatMessages(prev => [...prev, { sender: 'bot', text: `❌ Error: ${res.error}` }]);
    } else {
      const output = res.antigravity_msg || res.output || 'Execution completed.';
      setChatMessages(prev => [...prev, { sender: 'bot', text: output }]);
      onRefreshFiles?.();
    }
  }

  // Shell Command Execution
  async function handleRunCommand(cmdString) {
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
        { text: res.output || 'Done.', type: res.code === 0 ? 'output' : 'error' }
      ]);
    }
  }

  const openCount = (buffers.A.path ? 1 : 0) + (buffers.B.path ? 1 : 0);
  const filteredFiles = fileTree.filter(f => f.path.toLowerCase().includes(searchQuery.toLowerCase()));

  return (
    <div className="flex flex-col h-screen w-screen bg-[#090d16] text-[#f3f4f6] overflow-hidden select-none">
      
      {/* Top Header */}
      <header className="h-14 bg-[#111827]/90 backdrop-blur-md border-b border-white/10 px-3 flex items-center justify-between z-30 flex-shrink-0">
        <div className="flex items-center gap-2">
          <button 
            onClick={() => setSidebarOpen(true)}
            className="p-1.5 rounded-lg text-gray-300 hover:text-white hover:bg-white/10 transition-colors"
            title="Open Files"
          >
            <Folder size={20} />
          </button>
          <span className="font-bold text-base bg-gradient-to-r from-blue-400 via-indigo-300 to-purple-400 bg-clip-text text-transparent">
            ⚡ RemoteAI IDE
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="flex items-center gap-1.5 bg-blue-500/15 border border-blue-500/30 rounded-full px-2.5 py-0.5 text-xs text-blue-300 font-mono">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]"></span>
            <span>{sessionData?.active_session || 'default'}</span>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button 
            onClick={onTriggerRevert}
            className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/20 transition-colors"
            title="Quick Rollback"
          >
            <RotateCcw size={17} />
          </button>
          
          <button 
            onClick={() => onSwitchView('desktop')}
            className="p-1.5 rounded-lg text-blue-400 hover:bg-blue-500/20 transition-colors text-xs font-semibold flex items-center gap-1"
            title="Switch to Full Antigravity Desktop View"
          >
            🖥️ <span className="hidden sm:inline">Desktop</span>
          </button>

          <button 
            onClick={() => setOptionsOpen(prev => !prev)}
            className="p-1.5 rounded-lg text-gray-300 hover:bg-white/10 transition-colors"
          >
            <MoreVertical size={18} />
          </button>
        </div>
      </header>

      {/* Options Dropdown */}
      {optionsOpen && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOptionsOpen(false)}></div>
          <div className="absolute top-14 right-3 w-56 bg-[#182234] border border-white/15 rounded-xl shadow-2xl z-50 overflow-hidden py-1.5 animate-in fade-in zoom-in-95 duration-150">
            <button 
              onClick={() => { setOptionsOpen(false); onOpenDiff?.(); }}
              className="w-full text-left px-3.5 py-2 text-sm text-gray-200 hover:bg-white/10 flex items-center gap-2.5"
            >
              🌿 View Git Diff
            </button>
            <button 
              onClick={() => { setOptionsOpen(false); onTriggerRevert?.(); }}
              className="w-full text-left px-3.5 py-2 text-sm text-rose-300 hover:bg-rose-500/20 flex items-center gap-2.5"
            >
              ↩️ Rollback Last Change
            </button>
            <button 
              onClick={() => { setOptionsOpen(false); onOpenLogs?.(); }}
              className="w-full text-left px-3.5 py-2 text-sm text-gray-200 hover:bg-white/10 flex items-center gap-2.5"
            >
              📋 View Audit & Error Logs
            </button>
            <button 
              onClick={() => { setOptionsOpen(false); onOpenSessions?.(); }}
              className="w-full text-left px-3.5 py-2 text-sm text-gray-200 hover:bg-white/10 flex items-center gap-2.5"
            >
              🔀 Sessions Manager
            </button>
            <button 
              onClick={() => { setOptionsOpen(false); onOpenModelConfig?.(); }}
              className="w-full text-left px-3.5 py-2 text-sm text-gray-200 hover:bg-white/10 flex items-center gap-2.5"
            >
              🧠 Gemini Model Settings
            </button>
            <button 
              onClick={() => { setOptionsOpen(false); onRefreshFiles?.(); }}
              className="w-full text-left px-3.5 py-2 text-sm text-gray-200 hover:bg-white/10 flex items-center gap-2.5"
            >
              🔄 Refresh File Tree
            </button>
            <button 
              onClick={() => { setOptionsOpen(false); onSwitchView('desktop'); }}
              className="w-full text-left px-3.5 py-2 text-sm text-indigo-300 hover:bg-indigo-500/20 flex items-center gap-2.5 border-t border-white/10"
            >
              🖥️ Open Full Antigravity IDE
            </button>
          </div>
        </>
      )}

      {/* Off-Canvas Sidebar Drawer */}
      {sidebarOpen && (
        <>
          <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-40" onClick={() => setSidebarOpen(false)}></div>
          <aside className="fixed top-0 left-0 bottom-0 w-[82vw] max-w-xs bg-[#0d121f] border-r border-white/10 z-50 flex flex-col shadow-2xl">
            <div className="p-3.5 border-b border-white/10 flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-sm">📁 Workspace Explorer</h3>
                <p className="text-[11px] font-mono text-gray-400 truncate max-w-[200px]">{sessionData?.repo || '~/codes'}</p>
              </div>
              <button onClick={() => setSidebarOpen(false)} className="text-gray-400 hover:text-white p-1">
                <X size={18} />
              </button>
            </div>

            <div className="p-2.5 border-b border-white/10">
              <input 
                type="text" 
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search files..."
                className="w-full bg-[#151d2f] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-gray-500 outline-none focus:border-blue-500"
              />
            </div>

            <div className="flex-1 overflow-y-auto p-1 font-mono text-xs">
              {filteredFiles.map(file => (
                <div 
                  key={file.path}
                  onClick={() => openFile(file.path)}
                  className="px-3 py-2 rounded hover:bg-white/10 cursor-pointer flex items-center gap-2 text-gray-300 hover:text-white truncate"
                >
                  <FileCode size={14} className="text-blue-400 flex-shrink-0" />
                  <span className="truncate">{file.path}</span>
                </div>
              ))}
              {filteredFiles.length === 0 && (
                <div className="text-center text-gray-500 py-8 text-xs">No files matching query</div>
              )}
            </div>
          </aside>
        </>
      )}

      {/* Main Content Area */}
      <main className="flex-1 relative overflow-hidden pb-16">
        
        {/* VIEW 1: FILES (Dual Flex Buffer Mode) */}
        {activeTab === 'files' && (
          <div className="h-full flex flex-col p-2 gap-2">
            
            <div className="flex items-center justify-between px-1">
              <button 
                onClick={() => setSidebarOpen(true)}
                className="inline-flex items-center gap-1.5 bg-[#151d2f] border border-white/10 text-xs px-3 py-1.5 rounded-full hover:bg-white/10 transition"
              >
                <Folder size={14} className="text-blue-400" />
                <span>Select File</span>
              </button>
              <span className="text-[11px] font-mono text-gray-400">
                {openCount} / 2 Files Open
              </span>
            </div>

            {/* Zero Files Empty State Placeholder - ONLY shown when openCount === 0 */}
            {openCount === 0 && (
              <div className="flex-1 flex flex-col items-center justify-center border-2 border-dashed border-white/10 rounded-2xl p-6 text-center text-gray-400">
                <div className="text-4xl mb-3 opacity-60">📂</div>
                <h3 className="font-semibold text-gray-200 text-sm mb-1">No Files Open</h3>
                <p className="text-xs text-gray-500 max-w-xs mb-4">
                  Tap <strong>Select File</strong> from the workspace explorer to load up to 2 files in the stacked dual flex viewer.
                </p>
                <button 
                  onClick={() => setSidebarOpen(true)}
                  className="bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium px-4 py-2 rounded-lg transition"
                >
                  Browse Workspace Files
                </button>
              </div>
            )}

            {/* Dual Flex Buffer Stack */}
            <div className={`flex-1 flex flex-col gap-2 overflow-hidden ${openCount === 0 ? 'hidden' : ''}`}>
              
              {/* Buffer A */}
              {buffers.A.path && (
                <div 
                  onClick={() => setLastActiveBuffer('A')}
                  className={`flex-1 flex flex-col bg-[#0d121f] rounded-xl border transition-all overflow-hidden ${
                    lastActiveBuffer === 'A' ? 'border-blue-500 shadow-[0_0_12px_rgba(59,130,246,0.2)]' : 'border-white/10'
                  }`}
                >
                  <div className="bg-[#151d2f] px-3 py-1.5 border-b border-white/10 flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2 truncate">
                      <span className="bg-purple-600 text-[10px] font-mono font-bold px-1.5 py-0.5 rounded text-white">A</span>
                      {lastActiveBuffer === 'A' && (
                        <span className="bg-blue-600 text-[9px] font-bold px-1 py-0.5 rounded text-white">ACTIVE</span>
                      )}
                      <span className="font-mono text-gray-200 truncate">{buffers.A.path}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button 
                        onClick={(e) => { e.stopPropagation(); toggleEdit('A'); }}
                        className="p-1 rounded hover:bg-white/10 text-gray-300"
                        title={buffers.A.isEditing ? 'View' : 'Edit'}
                      >
                        {buffers.A.isEditing ? <Eye size={14} /> : <Edit3 size={14} />}
                      </button>
                      <button 
                        onClick={(e) => { e.stopPropagation(); closeBuffer('A'); }}
                        className="p-1 rounded hover:bg-white/10 text-gray-400 hover:text-white"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  </div>

                  <div className="flex-1 relative overflow-auto bg-[#070b12] p-2">
                    {buffers.A.isEditing ? (
                      <textarea 
                        value={buffers.A.content}
                        onChange={e => setBuffers(prev => ({ ...prev, A: { ...prev.A, content: e.target.value } }))}
                        className="w-full h-full bg-transparent text-gray-100 font-mono text-xs p-1 outline-none resize-none"
                        spellCheck="false"
                      />
                    ) : (
                      <pre className="m-0 p-0">
                        <code 
                          dangerouslySetInnerHTML={{ 
                            __html: highlightCode(buffers.A.content, buffers.A.path) 
                          }} 
                        />
                      </pre>
                    )}
                  </div>

                  <div className="bg-[#151d2f] px-3 py-1 border-t border-white/10 flex items-center justify-between text-xs">
                    <button 
                      onClick={(e) => {
                        e.stopPropagation();
                        setAgentInput(`Refactor file '${buffers.A.path}': `);
                        setActiveTab('agent');
                      }}
                      className="text-purple-300 bg-purple-500/15 hover:bg-purple-500/25 px-2 py-0.5 rounded text-[11px] font-medium"
                    >
                      🤖 Ask Agent
                    </button>
                    {buffers.A.isEditing && (
                      <button 
                        onClick={(e) => { e.stopPropagation(); saveBuffer('A'); }}
                        className="bg-emerald-600 hover:bg-emerald-500 text-white px-2.5 py-0.5 rounded text-[11px] font-medium flex items-center gap-1"
                      >
                        <Check size={12} /> Save
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Buffer B */}
              {buffers.B.path && (
                <div 
                  onClick={() => setLastActiveBuffer('B')}
                  className={`flex-1 flex flex-col bg-[#0d121f] rounded-xl border transition-all overflow-hidden ${
                    lastActiveBuffer === 'B' ? 'border-blue-500 shadow-[0_0_12px_rgba(59,130,246,0.2)]' : 'border-white/10'
                  }`}
                >
                  <div className="bg-[#151d2f] px-3 py-1.5 border-b border-white/10 flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2 truncate">
                      <span className="bg-purple-600 text-[10px] font-mono font-bold px-1.5 py-0.5 rounded text-white">B</span>
                      {lastActiveBuffer === 'B' && (
                        <span className="bg-blue-600 text-[9px] font-bold px-1 py-0.5 rounded text-white">ACTIVE</span>
                      )}
                      <span className="font-mono text-gray-200 truncate">{buffers.B.path}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button 
                        onClick={(e) => { e.stopPropagation(); toggleEdit('B'); }}
                        className="p-1 rounded hover:bg-white/10 text-gray-300"
                        title={buffers.B.isEditing ? 'View' : 'Edit'}
                      >
                        {buffers.B.isEditing ? <Eye size={14} /> : <Edit3 size={14} />}
                      </button>
                      <button 
                        onClick={(e) => { e.stopPropagation(); closeBuffer('B'); }}
                        className="p-1 rounded hover:bg-white/10 text-gray-400 hover:text-white"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  </div>

                  <div className="flex-1 relative overflow-auto bg-[#070b12] p-2">
                    {buffers.B.isEditing ? (
                      <textarea 
                        value={buffers.B.content}
                        onChange={e => setBuffers(prev => ({ ...prev, B: { ...prev.B, content: e.target.value } }))}
                        className="w-full h-full bg-transparent text-gray-100 font-mono text-xs p-1 outline-none resize-none"
                        spellCheck="false"
                      />
                    ) : (
                      <pre className="m-0 p-0">
                        <code 
                          dangerouslySetInnerHTML={{ 
                            __html: highlightCode(buffers.B.content, buffers.B.path) 
                          }} 
                        />
                      </pre>
                    )}
                  </div>

                  <div className="bg-[#151d2f] px-3 py-1 border-t border-white/10 flex items-center justify-between text-xs">
                    <button 
                      onClick={(e) => {
                        e.stopPropagation();
                        setAgentInput(`Refactor file '${buffers.B.path}': `);
                        setActiveTab('agent');
                      }}
                      className="text-purple-300 bg-purple-500/15 hover:bg-purple-500/25 px-2 py-0.5 rounded text-[11px] font-medium"
                    >
                      🤖 Ask Agent
                    </button>
                    {buffers.B.isEditing && (
                      <button 
                        onClick={(e) => { e.stopPropagation(); saveBuffer('B'); }}
                        className="bg-emerald-600 hover:bg-emerald-500 text-white px-2.5 py-0.5 rounded text-[11px] font-medium flex items-center gap-1"
                      >
                        <Check size={12} /> Save
                      </button>
                    )}
                  </div>
                </div>
              )}

            </div>
          </div>
        )}

        {/* VIEW 2: AI AGENT */}
        {activeTab === 'agent' && (
          <div className="h-full flex flex-col p-2 gap-2">
            <div className="bg-[#151d2f] border border-white/10 rounded-xl px-3 py-2 flex items-center justify-between text-xs">
              <span className="font-semibold text-gray-200">🤖 Gemini 2.5 Flash Aider Agent</span>
              <span className="bg-blue-500/20 text-blue-300 font-mono text-[10px] px-2 py-0.5 rounded-full">
                {sessionData?.model?.split('/').pop() || 'gemini-2.5-flash'}
              </span>
            </div>

            <div className="flex-1 overflow-y-auto space-y-3 p-1">
              {chatMessages.map((msg, i) => (
                <div 
                  key={i} 
                  className={`flex gap-2.5 max-w-[92%] ${msg.sender === 'user' ? 'ml-auto flex-row-reverse' : ''}`}
                >
                  <div className="w-7 h-7 rounded-full bg-[#1c263d] flex items-center justify-center flex-shrink-0 text-sm">
                    {msg.sender === 'user' ? '👤' : '🤖'}
                  </div>
                  <div className={`p-3 rounded-2xl text-xs leading-relaxed whitespace-pre-wrap break-words ${
                    msg.sender === 'user' 
                      ? 'bg-blue-600 text-white' 
                      : 'bg-[#151d2f] border border-white/10 text-gray-200'
                  }`}>
                    {msg.text}
                  </div>
                </div>
              ))}
              {agentLoading && (
                <div className="flex gap-2.5 max-w-[92%]">
                  <div className="w-7 h-7 rounded-full bg-[#1c263d] flex items-center justify-center flex-shrink-0 text-sm animate-pulse">
                    ⏳
                  </div>
                  <div className="p-3 rounded-2xl text-xs bg-[#151d2f] border border-white/10 text-blue-300 flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-blue-400 animate-ping"></span>
                    Gemini & Aider thinking & editing code...
                  </div>
                </div>
              )}
              <div ref={chatBottomRef} />
            </div>

            {/* Quick Prompt Pills */}
            <div className="flex gap-1.5 overflow-x-auto py-1">
              <button 
                onClick={() => setAgentInput('Summarize uncommitted git diff')}
                className="bg-[#151d2f] border border-white/10 text-gray-300 hover:text-white px-2.5 py-1 rounded-full text-[11px] whitespace-nowrap flex-shrink-0"
              >
                🌿 Git Diff Summary
              </button>
              <button 
                onClick={() => setAgentInput('Explain repo architecture')}
                className="bg-[#151d2f] border border-white/10 text-gray-300 hover:text-white px-2.5 py-1 rounded-full text-[11px] whitespace-nowrap flex-shrink-0"
              >
                🔍 Explain Structure
              </button>
              <button 
                onClick={() => {
                  const activeBuf = buffers[lastActiveBuffer];
                  if (activeBuf?.path) {
                    setAgentInput(`Explain and optimize '${activeBuf.path}'`);
                  } else {
                    alert('Open a file first.');
                  }
                }}
                className="bg-[#151d2f] border border-white/10 text-gray-300 hover:text-white px-2.5 py-1 rounded-full text-[11px] whitespace-nowrap flex-shrink-0"
              >
                📄 Active File Review
              </button>
            </div>

            <form onSubmit={handleSendAgent} className="flex gap-2 bg-[#151d2f] border border-white/10 rounded-full px-3 py-1.5">
              <input 
                type="text" 
                value={agentInput}
                onChange={e => setAgentInput(e.target.value)}
                placeholder="Ask agent to write or edit code..."
                className="flex-1 bg-transparent text-xs text-white placeholder-gray-500 outline-none"
              />
              <button 
                type="submit" 
                disabled={agentLoading || !agentInput.trim()}
                className="w-8 h-8 rounded-full bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white flex items-center justify-center transition"
              >
                <Send size={14} />
              </button>
            </form>
          </div>
        )}

        {/* VIEW 3: TERMINAL */}
        {activeTab === 'terminal' && (
          <div className="h-full flex flex-col p-2 gap-2">
            <div className="bg-[#151d2f] border border-white/10 rounded-t-xl px-3 py-2 flex items-center justify-between text-xs">
              <span className="font-semibold text-gray-200">💻 Remote Shell Terminal</span>
              <button 
                onClick={() => setTerminalLines([{ text: 'Terminal cleared.', type: 'system' }])}
                className="text-[11px] text-gray-400 hover:text-white"
              >
                Clear
              </button>
            </div>

            <div className="flex-1 bg-[#05080f] border border-white/10 p-3 font-mono text-xs overflow-y-auto space-y-1">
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

            {/* Quick Command Chips */}
            <div className="flex gap-1.5 overflow-x-auto py-1">
              {['git status', 'git diff', 'ls -la', 'python devbot.py'].map(cmd => (
                <button 
                  key={cmd}
                  onClick={() => handleRunCommand(cmd)}
                  className="bg-[#151d2f] border border-white/10 text-gray-300 hover:text-white px-2.5 py-1 rounded-lg text-[11px] font-mono whitespace-nowrap flex-shrink-0"
                >
                  {cmd}
                </button>
              ))}
            </div>

            <form onSubmit={e => { e.preventDefault(); handleRunCommand(); }} className="flex items-center gap-2 bg-[#151d2f] border border-white/10 rounded-lg px-3 py-2">
              <span className="text-emerald-400 font-mono font-bold">$</span>
              <input 
                type="text" 
                value={terminalInput}
                onChange={e => setTerminalInput(e.target.value)}
                placeholder="Type shell command (e.g. git status)..."
                className="flex-1 bg-transparent font-mono text-xs text-white placeholder-gray-500 outline-none"
              />
              <button type="submit" className="bg-blue-600 hover:bg-blue-500 text-white text-xs px-3 py-1 rounded font-medium">
                Exec
              </button>
            </form>
          </div>
        )}

      </main>

      {/* Floating Pill Bottom Dock */}
      <nav className="fixed bottom-3 left-1/2 -translate-x-1/2 w-[90vw] max-w-sm h-13 bg-[#151d2f]/90 backdrop-blur-xl border border-white/15 rounded-full shadow-2xl flex items-center justify-around px-2 z-30">
        <button 
          onClick={() => setActiveTab('files')}
          className={`flex-1 h-9 rounded-full flex items-center justify-center gap-1.5 text-xs font-semibold transition ${
            activeTab === 'files' ? 'bg-blue-600 text-white shadow-md' : 'text-gray-400 hover:text-gray-200'
          }`}
        >
          <FileCode size={16} />
          <span>Files</span>
        </button>

        <button 
          onClick={() => setActiveTab('agent')}
          className={`flex-1 h-9 rounded-full flex items-center justify-center gap-1.5 text-xs font-semibold transition ${
            activeTab === 'agent' ? 'bg-blue-600 text-white shadow-md' : 'text-gray-400 hover:text-gray-200'
          }`}
        >
          <Bot size={16} />
          <span>AI Agent</span>
        </button>

        <button 
          onClick={() => setActiveTab('terminal')}
          className={`flex-1 h-9 rounded-full flex items-center justify-center gap-1.5 text-xs font-semibold transition ${
            activeTab === 'terminal' ? 'bg-blue-600 text-white shadow-md' : 'text-gray-400 hover:text-gray-200'
          }`}
        >
          <TerminalIcon size={16} />
          <span>Terminal</span>
        </button>
      </nav>

    </div>
  );
}
