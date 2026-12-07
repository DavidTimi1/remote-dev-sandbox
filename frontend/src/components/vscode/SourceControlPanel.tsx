import React from 'react';
import IconButton from './primitives/IconButton';
import { getFileIconMeta } from '../../utils/treeBuilder';
import type { GitDiffInfo, SessionData } from '../../types/ide';

interface SourceControlPanelProps {
  sessionData: SessionData | null;
  gitDiff: GitDiffInfo | null;
  onOpenFileDiff: (path: string) => void;
  onOpenFile: (path: string) => void;
  onTriggerRevert: () => void;
  onRefresh: () => void;
}

export default function SourceControlPanel({
  sessionData,
  gitDiff,
  onOpenFileDiff,
  onOpenFile,
  onTriggerRevert,
  onRefresh,
}: SourceControlPanelProps) {
  const files = gitDiff?.files || [];

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="h-[35px] px-4 flex items-center justify-between flex-shrink-0 select-none">
        <span className="text-[11px] font-normal tracking-[0.04em] uppercase text-[var(--vscode-fg)]">
          Source Control
        </span>
        <div className="flex items-center gap-0.5">
          <IconButton icon="codicon-refresh" title="Refresh" onClick={onRefresh} />
          <IconButton
            icon="codicon-discard"
            title="Rollback Last Commit (git reset --hard HEAD~1)"
            onClick={onTriggerRevert}
          />
        </div>
      </div>

      <div className="px-3 py-2 border-y border-[var(--vscode-border)] text-[12px] space-y-1">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[var(--vscode-fg-active)] font-medium">
            <i className="codicon codicon-git-branch text-[13px] text-[var(--vscode-accent)]" />
            {sessionData?.branch || 'main'}
          </span>
          {sessionData?.head_sha && (
            <span className="font-mono text-[11px] text-[var(--vscode-fg-muted)]">
              {sessionData.head_sha}
            </span>
          )}
        </div>
        {sessionData?.head_message && (
          <div className="text-[11px] text-[var(--vscode-fg-muted)] truncate">
            {sessionData.head_message}
          </div>
        )}
      </div>

      <div className="h-[22px] px-2 flex items-center justify-between text-[11px] font-bold uppercase tracking-[0.03em] text-[var(--vscode-fg)] select-none">
        <span>Changes</span>
        <span className="px-1.5 rounded-full bg-[#313131] text-[10px] font-normal">
          {files.length}
        </span>
      </div>

      <div className="flex-1 overflow-y-auto py-0.5">
        {files.map((f) => {
          const iconMeta = getFileIconMeta(f.file);
          const name = f.file.split('/').pop();
          return (
            <div
              key={f.file}
              onClick={() => onOpenFileDiff(f.file)}
              className="h-[24px] px-3 flex items-center justify-between gap-2 hover:bg-[var(--vscode-bg-hover)] cursor-pointer text-[13px] group"
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <i
                  className={`codicon ${iconMeta.icon} text-[14px] flex-shrink-0`}
                  style={{ color: iconMeta.color }}
                />
                <span className="truncate text-[var(--vscode-git-modified)]">{name}</span>
              </div>
              <div className="flex items-center gap-1.5 flex-shrink-0">
                <span className="text-[11px] font-mono text-[var(--vscode-git-added)]">
                  +{f.added}
                </span>
                <span className="text-[11px] font-mono text-[var(--vscode-git-deleted)]">
                  -{f.deleted}
                </span>
                <button
                  type="button"
                  title="Open File"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenFile(f.file);
                  }}
                  className="opacity-0 group-hover:opacity-100 text-[var(--vscode-fg-muted)] hover:text-white"
                >
                  <i className="codicon codicon-go-to-file text-[13px]" />
                </button>
              </div>
            </div>
          );
        })}

        {files.length === 0 && (
          <div className="px-4 py-6 text-[12px] text-[var(--vscode-fg-muted)] text-center">
            Working tree clean.
          </div>
        )}
      </div>
    </div>
  );
}

