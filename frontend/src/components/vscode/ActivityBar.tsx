import React from 'react';

export type ActivityView = 'explorer' | 'search' | 'git' | null;

interface ActivityBarProps {
  activeActivity: ActivityView;
  onSelectActivity: (view: ActivityView) => void;
  changedFilesCount?: number;
  onOpenSessions: () => void;
  onOpenLogs: () => void;
  onOpenSettings: () => void;
}

export default function ActivityBar({
  activeActivity,
  onSelectActivity,
  changedFilesCount = 0,
  onOpenSessions,
  onOpenLogs,
  onOpenSettings,
}: ActivityBarProps) {
  const topItems: Array<{ id: Exclude<ActivityView, null>; icon: string; title: string; badge?: number | null }> = [
    { id: 'explorer', icon: 'codicon-files', title: 'Explorer (Ctrl+Shift+E)' },
    { id: 'search', icon: 'codicon-search', title: 'Search (Ctrl+Shift+F)' },
    {
      id: 'git',
      icon: 'codicon-source-control',
      title: 'Source Control',
      badge: changedFilesCount > 0 ? changedFilesCount : null,
    },
  ];

  return (
    <nav className="w-[48px] bg-[var(--vscode-bg-chrome)] border-r border-[var(--vscode-border)] flex flex-col items-center justify-between flex-shrink-0 select-none z-10">
      <div className="flex flex-col w-full">
        {topItems.map((item) => {
          const isActive = activeActivity === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectActivity(isActive ? null : item.id)}
              title={item.title}
              className={`relative w-[48px] h-[48px] flex items-center justify-center cursor-pointer transition-colors ${
                isActive
                  ? 'text-[var(--vscode-fg-active)]'
                  : 'text-[var(--vscode-fg-muted)] hover:text-[var(--vscode-fg-active)]'
              }`}
            >
              {isActive && (
                <span className="absolute left-0 top-0 bottom-0 w-[2px] bg-[var(--vscode-accent)]" />
              )}
              <i className={`codicon ${item.icon} text-[24px] leading-none`} />
              {item.badge != null && (
                <span className="absolute bottom-[8px] right-[7px] min-w-[16px] h-[16px] px-1 rounded-full bg-[var(--vscode-accent)] text-white text-[10px] font-semibold flex items-center justify-center leading-none">
                  {item.badge > 99 ? '99+' : item.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="flex flex-col w-full pb-1">
        <button
          type="button"
          onClick={onOpenSessions}
          title="Sessions & Workspaces"
          className="w-[48px] h-[42px] flex items-center justify-center text-[var(--vscode-fg-muted)] hover:text-[var(--vscode-fg-active)] cursor-pointer transition-colors"
        >
          <i className="codicon codicon-remote-explorer text-[22px] leading-none" />
        </button>
        <button
          type="button"
          onClick={onOpenLogs}
          title="Audit & Error Logs"
          className="w-[48px] h-[42px] flex items-center justify-center text-[var(--vscode-fg-muted)] hover:text-[var(--vscode-fg-active)] cursor-pointer transition-colors"
        >
          <i className="codicon codicon-output text-[22px] leading-none" />
        </button>
        <button
          type="button"
          onClick={onOpenSettings}
          title="Model & Harness Settings"
          className="w-[48px] h-[42px] flex items-center justify-center text-[var(--vscode-fg-muted)] hover:text-[var(--vscode-fg-active)] cursor-pointer transition-colors"
        >
          <i className="codicon codicon-settings-gear text-[22px] leading-none" />
        </button>
      </div>
    </nav>
  );
}

