import React from 'react';
import IconButton from './primitives/IconButton';
import { getFileIconMeta } from '../../utils/treeBuilder';
import type { EditorTab } from '../../types/ide';

interface EditorTabsProps {
  tabs: EditorTab[];
  activeTabId: string | null;
  activeTab: EditorTab | null;
  onSelectTab: (id: string) => void;
  onCloseTab: (id: string) => void;
  onSaveActive: (id: string) => void;
  onOpenDiffActive: (path: string) => void;
  onAskAgentActive: (path: string) => void;
}

export default function EditorTabs({
  tabs = [],
  activeTabId,
  activeTab,
  onSelectTab,
  onCloseTab,
  onSaveActive,
  onOpenDiffActive,
  onAskAgentActive,
}: EditorTabsProps) {
  return (
    <div className="h-[35px] bg-[var(--vscode-bg-chrome)] border-b border-[var(--vscode-border)] flex items-center justify-between flex-shrink-0 select-none">
      <div className="flex items-center h-full overflow-x-auto flex-1 min-w-0">
        {tabs.map((tab) => {
          const isActive = tab.id === activeTabId;
          const fileName = tab.isDiff
            ? `${tab.path.split('/').pop()} (Diff)`
            : tab.path.split('/').pop();
          const iconMeta = tab.isDiff
            ? { icon: 'codicon-diff', color: '#E2C08D' }
            : getFileIconMeta(tab.path);

          return (
            <div
              key={tab.id}
              onClick={() => onSelectTab(tab.id)}
              className={`group relative h-full min-w-[110px] max-w-[200px] px-2.5 flex items-center gap-1.5 text-[13px] border-r border-[var(--vscode-border)] cursor-pointer flex-shrink-0 ${
                isActive
                  ? 'bg-[var(--vscode-bg-editor)] text-[var(--vscode-fg-active)]'
                  : 'bg-[var(--vscode-bg-chrome)] text-[var(--vscode-fg-subtle)] hover:bg-[#1f1f1f]/60'
              }`}
            >
              {isActive && (
                <span className="absolute top-0 left-0 right-0 h-[1px] bg-[var(--vscode-accent)]" />
              )}
              {isActive && (
                <span className="absolute -bottom-[1px] left-0 right-0 h-[1px] bg-[var(--vscode-bg-editor)] z-10" />
              )}

              <i
                className={`codicon ${iconMeta.icon} text-[14px] flex-shrink-0`}
                style={{ color: iconMeta.color }}
              />
              <span className="truncate flex-1">{fileName}</span>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onCloseTab(tab.id);
                }}
                title="Close (Ctrl+W)"
                className="w-[18px] h-[18px] rounded-[4px] flex items-center justify-center hover:bg-[var(--vscode-bg-hover)] flex-shrink-0 cursor-pointer"
              >
                {tab.isDirty ? (
                  <>
                    <span className="w-[7px] h-[7px] rounded-full bg-[var(--vscode-fg-active)] group-hover:hidden" />
                    <i className="codicon codicon-close text-[13px] hidden group-hover:inline" />
                  </>
                ) : (
                  <i
                    className={`codicon codicon-close text-[13px] ${
                      isActive ? 'opacity-80' : 'opacity-0 group-hover:opacity-80'
                    }`}
                  />
                )}
              </button>
            </div>
          );
        })}
      </div>

      {activeTab && !activeTab.isDiff && (
        <div className="flex items-center gap-0.5 px-2 flex-shrink-0">
          <IconButton
            icon="codicon-save"
            title="Save (Ctrl+S)"
            onClick={() => onSaveActive(activeTab.id)}
          />
          <IconButton
            icon="codicon-diff"
            title="Open Git Diff for File"
            onClick={() => onOpenDiffActive(activeTab.path)}
          />
          <IconButton
            icon="codicon-sparkle"
            title="Ask AI Agent about this file"
            onClick={() => onAskAgentActive(activeTab.path)}
          />
        </div>
      )}
    </div>
  );
}

