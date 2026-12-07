import React from 'react';
import IconButton from './primitives/IconButton';
import TerminalPane from './TerminalPane';
import type { GitDiffInfo } from '../../types/ide';

export type BottomTabId = 'terminal' | 'diff' | 'output';

interface BottomPanelProps {
  height: number;
  activeTab: BottomTabId;
  onSelectTab: (tab: BottomTabId) => void;
  onClose: () => void;
  isMaximized: boolean;
  onToggleMaximize: () => void;
  sessionName: string;
  gitDiff: GitDiffInfo | null;
  outputLogs: string[];
  onClearOutput: () => void;
}

export default function BottomPanel({
  height,
  activeTab,
  onSelectTab,
  onClose,
  isMaximized,
  onToggleMaximize,
  sessionName,
  gitDiff,
  outputLogs = [],
  onClearOutput,
}: BottomPanelProps) {
  const tabs: Array<{ id: BottomTabId; label: string }> = [
    { id: 'terminal', label: 'TERMINAL' },
    { id: 'diff', label: `GIT DIFF${gitDiff?.files?.length ? ` (${gitDiff.files.length})` : ''}` },
    { id: 'output', label: 'OUTPUT' },
  ];

  return (
    <div
      style={{ height }}
      className="bg-[var(--vscode-bg-chrome)] flex flex-col flex-shrink-0 overflow-hidden"
    >
      <div className="h-[35px] px-4 flex items-center justify-between flex-shrink-0 select-none">
        <div className="flex items-center gap-5 h-full">
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectTab(tab.id)}
                className={`relative h-full flex items-center text-[11px] tracking-[0.04em] uppercase cursor-pointer transition-colors ${
                  isActive
                    ? 'text-[var(--vscode-fg-active)]'
                    : 'text-[var(--vscode-fg-muted)] hover:text-[var(--vscode-fg)]'
                }`}
              >
                {tab.label}
                {isActive && (
                  <span className="absolute bottom-0 left-0 right-0 h-[1px] bg-[var(--vscode-accent)]" />
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-0.5">
          {activeTab === 'output' && (
            <IconButton icon="codicon-clear-all" title="Clear Output" onClick={onClearOutput} />
          )}
          <IconButton
            icon={isMaximized ? 'codicon-chevron-down' : 'codicon-chevron-up'}
            title={isMaximized ? 'Restore Panel Size' : 'Maximize Panel Size'}
            onClick={onToggleMaximize}
          />
          <IconButton icon="codicon-close" title="Close Panel (Ctrl+J)" onClick={onClose} />
        </div>
      </div>

      <div className="flex-1 overflow-hidden">
        <div className={`w-full h-full ${activeTab === 'terminal' ? 'block' : 'hidden'}`}>
          <TerminalPane sessionName={sessionName} height={height} />
        </div>

        {activeTab === 'diff' && (
          <div className="w-full h-full overflow-auto px-4 py-2 font-mono text-[12px] leading-[1.45] bg-[var(--vscode-bg-chrome)] text-[var(--vscode-fg)]">
            {gitDiff?.patch ? (
              gitDiff.patch.split('\n').map((line, i) => {
                let cls = 'text-[var(--vscode-fg)]';
                if (line.startsWith('+') && !line.startsWith('+++')) cls = 'text-[#73c991] bg-[#2ea04322]';
                else if (line.startsWith('-') && !line.startsWith('---')) cls = 'text-[#f14c4c] bg-[#f8514922]';
                else if (line.startsWith('@@')) cls = 'text-[#3794ff]';
                return (
                  <div key={i} className={`whitespace-pre ${cls}`}>
                    {line}
                  </div>
                );
              })
            ) : (
              <div className="text-[var(--vscode-fg-muted)]">Working tree clean. No active diff.</div>
            )}
          </div>
        )}

        {activeTab === 'output' && (
          <div className="w-full h-full overflow-auto px-4 py-2 font-mono text-[12px] leading-[1.5] text-[var(--vscode-fg-subtle)]">
            {outputLogs.length === 0 ? (
              <div className="text-[var(--vscode-fg-muted)]">No agent stream output yet.</div>
            ) : (
              outputLogs.map((line, i) => (
                <div key={i} className="whitespace-pre-wrap break-words">
                  {line}
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}

