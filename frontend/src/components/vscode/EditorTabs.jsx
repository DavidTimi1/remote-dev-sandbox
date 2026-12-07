import React from 'react';
import IconButton from './primitives/IconButton';
import { getFileIconMeta } from '../../utils/treeBuilder';

/**
 * VS Code Dark Modern Editor Tab Bar (35px height, #181818 strip).
 * Active tab merges seamlessly into #1F1F1F editor with a 1px solid #0078D4 top border.
 */
export default function EditorTabs({
  tabs = [],
  activeTabId,
  onSelectTab,
  onCloseTab,
  onSaveActive,
  onOpenDiffActive,
  onAskAgentActive,
  activeTab,
}) {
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
              {/* Exact 1px #0078D4 top border on active tab */}
              {isActive && (
                <span className="absolute top-0 left-0 right-0 h-[1px] bg-[var(--vscode-accent)]" />
              )}
              {/* Seamless bottom merge covering the 1px strip border */}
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

      {/* Right Editor Group Actions */}
      {activeTab && !activeTab.isDiff && (
        <div className="flex items-center gap-0.5 px-2 flex-shrink-0">
          <IconButton
            icon="codicon-save"
            title="Save (Ctrl+S)"
            onClick={() => onSaveActive?.(activeTab.id)}
          />
          <IconButton
            icon="codicon-diff"
            title="Open Git Diff for File"
            onClick={() => onOpenDiffActive?.(activeTab.path)}
          />
          <IconButton
            icon="codicon-sparkle"
            title="Ask AI Agent about this file"
            onClick={() => onAskAgentActive?.(activeTab.path)}
          />
        </div>
      )}
    </div>
  );
}

