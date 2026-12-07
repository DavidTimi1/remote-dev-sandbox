import React from 'react';
import IconButton from './primitives/IconButton';
import type { SessionData, ViewMode } from '../../types/ide';

interface TitleBarProps {
  sessionData: SessionData | null;
  showPrimarySidebar: boolean;
  onTogglePrimarySidebar: () => void;
  showBottomPanel: boolean;
  onToggleBottomPanel: () => void;
  showAgentSidebar: boolean;
  onToggleAgentSidebar: () => void;
  onOpenCommandPalette: (mode: 'files' | 'commands') => void;
  onSwitchView: (mode: ViewMode) => void;
}

export default function TitleBar({
  sessionData,
  showPrimarySidebar,
  onTogglePrimarySidebar,
  showBottomPanel,
  onToggleBottomPanel,
  showAgentSidebar,
  onToggleAgentSidebar,
  onOpenCommandPalette,
  onSwitchView,
}: TitleBarProps) {
  const repoLabel = sessionData?.repo
    ? sessionData.repo.split('/').filter(Boolean).pop()
    : 'remote-dev-sandbox';

  return (
    <header className="h-[35px] bg-[var(--vscode-bg-chrome)] border-b border-[var(--vscode-border)] px-2.5 flex items-center justify-between flex-shrink-0 select-none z-20">
      <div className="flex items-center gap-2 min-w-0 w-[240px]">
        <i className="codicon codicon-code text-[16px] text-[var(--vscode-accent)] flex-shrink-0" />
        <span className="text-[12px] text-[var(--vscode-fg)] font-medium truncate">
          {repoLabel}
        </span>
        <span className="text-[11px] text-[var(--vscode-fg-muted)] font-mono truncate hidden lg:inline">
          — {sessionData?.active_session || 'default'}
        </span>
      </div>

      <button
        type="button"
        onClick={() => onOpenCommandPalette('files')}
        title="Quick Open File (Ctrl+P) or Commands (Ctrl+Shift+P)"
        className="flex-1 max-w-[440px] h-[22px] mx-3 px-2.5 rounded-[6px] bg-[var(--vscode-bg-elevated)] hover:bg-[#2a2a2a] border border-[var(--vscode-border-input)] flex items-center justify-center gap-1.5 text-[12px] text-[var(--vscode-fg-subtle)] transition-colors cursor-pointer"
      >
        <i className="codicon codicon-search text-[13px] text-[var(--vscode-fg-muted)]" />
        <span className="truncate">{repoLabel}</span>
        <span className="text-[11px] text-[var(--vscode-fg-muted)] hidden sm:inline">
          (Ctrl+P)
        </span>
      </button>

      <div className="flex items-center justify-end gap-0.5 w-[240px]">
        <IconButton
          icon={showPrimarySidebar ? 'codicon-layout-sidebar-left' : 'codicon-layout-sidebar-left-off'}
          title="Toggle Primary Side Bar (Ctrl+B)"
          active={showPrimarySidebar}
          onClick={onTogglePrimarySidebar}
        />
        <IconButton
          icon={showBottomPanel ? 'codicon-layout-panel' : 'codicon-layout-panel-off'}
          title="Toggle Panel (Ctrl+J)"
          active={showBottomPanel}
          onClick={onToggleBottomPanel}
        />
        <IconButton
          icon={showAgentSidebar ? 'codicon-layout-sidebar-right' : 'codicon-layout-sidebar-right-off'}
          title="Toggle Secondary AI Side Bar"
          active={showAgentSidebar}
          onClick={onToggleAgentSidebar}
        />
        <div className="w-[1px] h-[14px] bg-[var(--vscode-border)] mx-1" />
        <IconButton
          icon="codicon-device-mobile"
          title="Switch to Mobile Pocket IDE"
          onClick={() => onSwitchView('mobile')}
        />
      </div>
    </header>
  );
}

