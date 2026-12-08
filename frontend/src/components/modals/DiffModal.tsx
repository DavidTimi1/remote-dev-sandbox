import React from 'react';
import QuickModal from '../vscode/primitives/QuickModal';
import type { GitDiffInfo } from '../../types/ide';

interface DiffModalProps {
  open: boolean;
  onClose: () => void;
  diffData: GitDiffInfo | null;
  onTriggerRevert: () => void;
}

export default function DiffModal({
  open,
  onClose,
  diffData,
  onTriggerRevert,
}: DiffModalProps) {
  return (
    <QuickModal
      open={open}
      onClose={onClose}
      title="Git Changes & Rollback"
      icon="codicon-diff"
      widthClass="max-w-[760px]"
      footer={
        <>
          <button
            type="button"
            onClick={onTriggerRevert}
            className="h-[26px] px-3 rounded-[2px] bg-[#5a1d1d] hover:bg-[#702424] border border-[#be1100] text-white text-[12px] flex items-center gap-1.5 cursor-pointer"
          >
            <i className="codicon codicon-discard text-[13px]" />
            Rollback (HEAD~1)
          </button>
          <button
            type="button"
            onClick={onClose}
            className="h-[26px] px-3 rounded-[2px] bg-[#313131] hover:bg-[#3c3c3c] text-[var(--vscode-fg)] text-[12px] cursor-pointer"
          >
            Close
          </button>
        </>
      }
    >
      <div className="px-3 py-1.5 bg-[var(--vscode-bg-chrome)] border-b border-[var(--vscode-border)] text-[12px] font-mono flex justify-between">
        <span>Files: {diffData?.files?.length || 0}</span>
        <span>
          <span className="text-[var(--vscode-git-added)]">+{diffData?.total_added || 0}</span>{' '}
          /{' '}
          <span className="text-[var(--vscode-git-deleted)]">-{diffData?.total_deleted || 0}</span>
        </span>
      </div>
      <div className="p-3 font-mono text-[12px] bg-[var(--vscode-bg-editor)] overflow-auto max-h-[52vh]">
        <pre className="m-0 whitespace-pre">
          {diffData?.patch || 'Working tree clean. No active diff.'}
        </pre>
      </div>
    </QuickModal>
  );
}

