import React, { useState } from 'react';
import { getFileIconMeta, getGitStatusColor } from '../../utils/treeBuilder';
import type { FileEntry } from '../../types/ide';

interface PocketDrawerProps {
  open: boolean;
  repoPath?: string;
  fileTree: FileEntry[];
  onClose: () => void;
  onOpenFile: (path: string) => void;
}

export default function PocketDrawer({
  open,
  repoPath,
  fileTree,
  onClose,
  onOpenFile,
}: PocketDrawerProps) {
  const [searchQuery, setSearchQuery] = useState('');

  if (!open) return null;

  const filteredFiles = fileTree.filter((f) =>
    f.path.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <>
      <div className="fixed inset-0 bg-black/60 z-40" onClick={onClose} />
      <aside className="fixed top-0 left-0 bottom-0 w-[84vw] max-w-[320px] bg-[var(--vscode-bg-chrome)] border-r border-[var(--vscode-border)] z-50 flex flex-col shadow-2xl">
        <div className="h-[44px] px-3 border-b border-[var(--vscode-border)] flex items-center justify-between">
          <div className="min-w-0">
            <div className="text-[11px] uppercase tracking-[0.04em] font-semibold text-white">
              Explorer
            </div>
            <div className="text-[11px] font-mono text-[var(--vscode-fg-muted)] truncate">
              {repoPath || '~/codes'}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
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
                onClick={() => onOpenFile(file.path)}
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
  );
}

