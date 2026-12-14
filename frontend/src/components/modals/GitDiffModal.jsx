import React, { useMemo, useState } from 'react';
import QuickModal from '../vscode/primitives/QuickModal';
import { getFileIconMeta } from '../../utils/treeBuilder';

function DiffStatBar({ added = 0, deleted = 0, blocks = 5 }) {
  const total = added + deleted;
  if (total === 0) {
    return (
      <span className="inline-flex items-center gap-[2px]" aria-hidden="true">
        {Array.from({ length: blocks }).map((_, i) => (
          <span key={i} className="w-[6px] h-[6px] rounded-[1px] bg-[#3C3C3C]" />
        ))}
      </span>
    );
  }
  const greenCount = Math.min(
    blocks,
    added > 0 ? Math.max(1, Math.round((added / total) * blocks)) : 0
  );
  const redCount = deleted > 0 ? Math.max(0, blocks - greenCount) : 0;
  const neutralCount = Math.max(0, blocks - greenCount - redCount);

  return (
    <span className="inline-flex items-center gap-[2px]" aria-hidden="true">
      {Array.from({ length: greenCount }).map((_, i) => (
        <span key={`g-${i}`} className="w-[6px] h-[6px] rounded-[1px] bg-[#73C991]" />
      ))}
      {Array.from({ length: redCount }).map((_, i) => (
        <span key={`r-${i}`} className="w-[6px] h-[6px] rounded-[1px] bg-[#F14C4C]" />
      ))}
      {Array.from({ length: neutralCount }).map((_, i) => (
        <span key={`n-${i}`} className="w-[6px] h-[6px] rounded-[1px] bg-[#3C3C3C]" />
      ))}
    </span>
  );
}

function getStatusMeta(status) {
  switch (status) {
    case 'U':
    case 'A':
      return { label: status, color: '#73C991' };
    case 'D':
      return { label: 'D', color: '#F14C4C' };
    default:
      return { label: status || 'M', color: '#E2C08D' };
  }
}

function parsePatchSections(patch) {
  if (!patch || !patch.trim()) return [];
  const lines = patch.split('\n');
  const sections = [];
  let current = null;

  for (const line of lines) {
    if (line.startsWith('diff --git ')) {
      if (current) sections.push(current);
      const match = line.match(/^diff --git a\/(.+?) b\/(.+)$/);
      const filePath = match ? match[2] : line.replace('diff --git ', '').trim();
      current = { file: filePath, lines: [] };
    } else {
      if (!current) {
        current = { file: 'Changes', lines: [] };
      }
      current.lines.push(line);
    }
  }
  if (current) sections.push(current);
  return sections;
}

function GitDiffModalInner({ onClose, diffData, onConfirmRevert }) {
  const [selectedFile, setSelectedFile] = useState(null);
  const [confirmingRevert, setConfirmingRevert] = useState(false);

  const files = useMemo(() => diffData?.files || [], [diffData]);
  const sections = useMemo(
    () => parsePatchSections(diffData?.patch || ''),
    [diffData]
  );

  const visibleSections = selectedFile
    ? sections.filter((s) => s.file === selectedFile)
    : sections;

  const totalAdded = diffData?.total_added || 0;
  const totalDeleted = diffData?.total_deleted || 0;

  return (
    <QuickModal
      open
      onClose={onClose}
      title="Git Changes & Rollback"
      icon="codicon-diff"
      variant="dialog"
      widthClass="max-w-[780px]"
      footer={
        confirmingRevert ? (
          <div className="w-full flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-[12px] text-[#CCA700]">
              <i className="codicon codicon-warning text-[14px]" />
              <span>Reset working tree / HEAD~1?</span>
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmingRevert(false)}
                className="h-[26px] px-3 rounded-[2px] bg-[#3A3D41] hover:bg-[#45494E] text-[var(--vscode-fg-active)] text-[12px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmingRevert(false);
                  onConfirmRevert?.();
                }}
                className="h-[26px] px-3 rounded-[2px] bg-[#A1260D] hover:bg-[#C72E0F] text-white text-[12px] font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <i className="codicon codicon-discard text-[13px]" />
                Confirm Reset
              </button>
            </div>
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setConfirmingRevert(true)}
              className="h-[26px] px-3 rounded-[2px] bg-[#5a1d1d] hover:bg-[#702424] border border-[#be1100] text-white text-[12px] flex items-center gap-1.5 cursor-pointer"
            >
              <i className="codicon codicon-discard text-[13px]" />
              Rollback (HEAD~1)
            </button>
            <button
              type="button"
              onClick={onClose}
              className="h-[26px] px-3 rounded-[2px] bg-[#3A3D41] hover:bg-[#45494E] text-[var(--vscode-fg-active)] text-[12px] cursor-pointer"
            >
              Close
            </button>
          </>
        )
      }
    >
      {/* Visual Summary Strip */}
      <div className="px-3 py-2 bg-[var(--vscode-bg-chrome)] border-b border-[var(--vscode-border)] flex items-center justify-between gap-3 text-[12px]">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-[var(--vscode-fg-active)] font-medium">
            <i className="codicon codicon-files text-[13px] text-[var(--vscode-accent)]" />
            <span>{files.length}</span>
          </span>
          <DiffStatBar added={totalAdded} deleted={totalDeleted} blocks={5} />
        </div>
        <div className="font-mono text-[11.5px] flex items-center gap-2">
          <span className="text-[#73C991]">+{totalAdded}</span>
          <span className="text-[#F14C4C]">-{totalDeleted}</span>
        </div>
      </div>

      {/* Interactive File Filter Pills */}
      {files.length > 0 && (
        <div className="px-3 py-1.5 bg-[#1C1C1C] border-b border-[var(--vscode-border)] flex items-center gap-1.5 overflow-x-auto">
          <button
            type="button"
            onClick={() => setSelectedFile(null)}
            className={`h-[24px] px-2 rounded-[3px] text-[11px] font-medium flex items-center gap-1 flex-shrink-0 cursor-pointer border ${
              selectedFile === null
                ? 'bg-[var(--vscode-bg-selection)] border-[var(--vscode-accent)] text-white'
                : 'bg-[#252526] border-[var(--vscode-border-input)] text-[var(--vscode-fg)] hover:bg-[var(--vscode-bg-hover)]'
            }`}
          >
            <span>All</span>
            <span className="opacity-75">({files.length})</span>
          </button>

          {files.map((f) => {
            const active = selectedFile === f.file;
            const iconMeta = getFileIconMeta(f.file);
            const statusMeta = getStatusMeta(f.status);
            const shortName = f.file.split('/').pop();

            return (
              <button
                key={f.file}
                type="button"
                onClick={() => setSelectedFile(active ? null : f.file)}
                title={f.file}
                className={`h-[24px] px-2 rounded-[3px] text-[11px] font-mono flex items-center gap-1.5 flex-shrink-0 cursor-pointer border ${
                  active
                    ? 'bg-[var(--vscode-bg-selection)] border-[var(--vscode-accent)] text-white'
                    : 'bg-[#252526] border-[var(--vscode-border-input)] text-[var(--vscode-fg)] hover:bg-[var(--vscode-bg-hover)]'
                }`}
              >
                <i
                  className={`codicon ${iconMeta.icon} text-[12px]`}
                  style={{ color: iconMeta.color }}
                />
                <span>{shortName}</span>
                <span className="font-bold text-[10px]" style={{ color: statusMeta.color }}>
                  {statusMeta.label}
                </span>
                <DiffStatBar added={f.added} deleted={f.deleted} blocks={5} />
              </button>
            );
          })}
        </div>
      )}

      {/* Color-Coded Unified Diff Body */}
      <div className="bg-[var(--vscode-bg-editor)] overflow-auto max-h-[52vh]">
        {!diffData ? (
          <div className="py-10 flex items-center justify-center gap-2 text-[12px] text-[var(--vscode-fg-muted)]">
            <i className="codicon codicon-loading codicon-modifier-spin text-[14px] text-[var(--vscode-accent)]" />
            <span>Loading diff...</span>
          </div>
        ) : visibleSections.length === 0 ? (
          <div className="py-10 flex flex-col items-center justify-center gap-2 text-[12px] text-[var(--vscode-fg-muted)]">
            <i className="codicon codicon-check-all text-[28px] text-[#73C991]" />
            <span>Working tree clean</span>
          </div>
        ) : (
          <div className="divide-y divide-[var(--vscode-border)]">
            {visibleSections.map((sec) => {
              const iconMeta = getFileIconMeta(sec.file);
              return (
                <div key={sec.file}>
                  <div className="sticky top-0 z-10 h-[26px] px-3 bg-[var(--vscode-bg-chrome)] border-b border-[var(--vscode-border)] flex items-center gap-2 text-[11.5px] font-mono text-[var(--vscode-fg-active)]">
                    <i
                      className={`codicon ${iconMeta.icon} text-[13px]`}
                      style={{ color: iconMeta.color }}
                    />
                    <span className="truncate">{sec.file}</span>
                  </div>

                  <div className="font-mono text-[11.5px] leading-[1.45] py-1">
                    {sec.lines.map((line, idx) => {
                      if (line.startsWith('index ') || line.startsWith('--- ') || line.startsWith('+++ ') || line.startsWith('new file')) {
                        return null;
                      }
                      if (line.startsWith('@@')) {
                        return (
                          <div
                            key={idx}
                            className="px-3 py-0.5 bg-[#3794FF18] text-[#3794FF] border-l-[3px] border-[#3794FF] whitespace-pre overflow-x-auto"
                          >
                            {line}
                          </div>
                        );
                      }
                      if (line.startsWith('+')) {
                        return (
                          <div
                            key={idx}
                            className="px-3 bg-[#2EA0431F] text-[#73C991] border-l-[3px] border-[#2EA043] whitespace-pre overflow-x-auto"
                          >
                            {line}
                          </div>
                        );
                      }
                      if (line.startsWith('-')) {
                        return (
                          <div
                            key={idx}
                            className="px-3 bg-[#F851491F] text-[#F14C4C] border-l-[3px] border-[#F85149] whitespace-pre overflow-x-auto"
                          >
                            {line}
                          </div>
                        );
                      }
                      return (
                        <div
                          key={idx}
                          className="px-3 text-[var(--vscode-fg-subtle)] border-l-[3px] border-transparent whitespace-pre overflow-x-auto"
                        >
                          {line}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </QuickModal>
  );
}

export default function GitDiffModal({ open, ...rest }) {
  if (!open) return null;
  return <GitDiffModalInner {...rest} />;
}

