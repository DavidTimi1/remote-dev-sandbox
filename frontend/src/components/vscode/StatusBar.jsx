import React from 'react';
import { getMonacoLanguage } from '../../utils/treeBuilder';

/**
 * VS Code Dark Modern Status Bar (22px height, #181818, 1px solid #2B2B2B top).
 * Far-left #0078D4 Remote Host indicator pill, Git branch, right cursor Ln/Col,
 * encoding, language, model, and on-demand Usage modal trigger.
 */
export default function StatusBar({
  sessionData,
  activeTab,
  cursor = { line: 1, column: 1 },
  wsConnected = false,
  onOpenSessions,
  onOpenDiff,
  onOpenModelConfig,
  onOpenUsage,
  onSwitchView,
}) {
  const language = activeTab ? getMonacoLanguage(activeTab.path) : '';
  const modelShort = sessionData?.model?.split('/').pop() || 'gemini-2.5-flash';

  return (
    <footer className="h-[22px] bg-[var(--vscode-bg-chrome)] border-t border-[var(--vscode-border)] flex items-center justify-between text-[12px] text-[var(--vscode-fg)] flex-shrink-0 select-none z-20">
      {/* Left Cluster */}
      <div className="flex items-center h-full min-w-0">
        {/* Authentic VS Code Remote SSH / VPS Blue Pill */}
        <button
          type="button"
          onClick={onOpenSessions}
          title="Remote VPS Session — Click to switch workspace"
          className="h-full px-2.5 bg-[var(--vscode-accent)] hover:bg-[var(--vscode-accent-hover)] text-white flex items-center gap-1.5 cursor-pointer transition-colors"
        >
          <i className="codicon codicon-remote text-[13px]" />
          <span className="font-medium truncate max-w-[130px]">
            VPS: {sessionData?.active_session || 'default'}
          </span>
        </button>

        {/* Git Branch */}
        <button
          type="button"
          onClick={onOpenDiff}
          title="Git Branch & Diff"
          className="h-full px-2 hover:bg-[var(--vscode-bg-hover)] flex items-center gap-1 cursor-pointer"
        >
          <i className="codicon codicon-source-control text-[13px]" />
          <span>{sessionData?.branch || 'main'}</span>
          {sessionData?.head_sha && (
            <span className="text-[var(--vscode-fg-muted)] font-mono text-[11px] hidden sm:inline">
              {sessionData.head_sha}
            </span>
          )}
        </button>

        {/* Live WS Sync Indicator */}
        <span
          title={wsConnected ? 'Live WebSocket sync connected' : 'WebSocket reconnecting'}
          className="h-full px-2 flex items-center gap-1 text-[11px] text-[var(--vscode-fg-muted)]"
        >
          <span
            className={`w-[6px] h-[6px] rounded-full ${
              wsConnected ? 'bg-[var(--vscode-success)]' : 'bg-[var(--vscode-warning)]'
            }`}
          />
          <span className="hidden md:inline">{wsConnected ? 'Synced' : 'Offline'}</span>
        </span>
      </div>

      {/* Right Cluster */}
      <div className="flex items-center h-full">
        {activeTab && !activeTab.isDiff && (
          <>
            <span className="h-full px-2 flex items-center">
              Ln {cursor.line}, Col {cursor.column}
            </span>
            <span className="h-full px-2 hidden md:flex items-center">Spaces: 2</span>
            <span className="h-full px-2 hidden lg:flex items-center">UTF-8</span>
            <span className="h-full px-2 flex items-center capitalize">{language}</span>
          </>
        )}

        <button
          type="button"
          onClick={onOpenUsage}
          title="View On-Demand Usage & Prompt History"
          className="h-full px-2 hover:bg-[var(--vscode-bg-hover)] flex items-center gap-1 cursor-pointer"
        >
          <i className="codicon codicon-graph text-[13px]" />
          <span className="hidden sm:inline">Usage</span>
        </button>

        <button
          type="button"
          onClick={onOpenModelConfig}
          title="Switch AI Model or Harness"
          className="h-full px-2 hover:bg-[var(--vscode-bg-hover)] flex items-center gap-1 cursor-pointer"
        >
          <i className="codicon codicon-sparkle text-[13px] text-[var(--vscode-accent)]" />
          <span>{modelShort}</span>
        </button>

        <button
          type="button"
          onClick={() => onSwitchView?.('mobile')}
          title="Switch to Mobile Pocket IDE"
          className="h-full px-2 hover:bg-[var(--vscode-bg-hover)] flex items-center gap-1 cursor-pointer"
        >
          <i className="codicon codicon-device-mobile text-[13px]" />
        </button>
      </div>
    </footer>
  );
}

