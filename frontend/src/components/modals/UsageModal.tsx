import React from 'react';
import QuickModal from '../vscode/primitives/QuickModal';
import type { UsageSummary } from '../../types/ide';

interface UsageModalProps {
  open: boolean;
  onClose: () => void;
  usageData: UsageSummary | null;
}

export default function UsageModal({ open, onClose, usageData }: UsageModalProps) {
  return (
    <QuickModal
      open={open}
      onClose={onClose}
      title="Prompt Usage & Run History"
      icon="codicon-graph"
      widthClass="max-w-[640px]"
    >
      <div className="p-3 space-y-3">
        {!usageData ? (
          <div className="text-[12px] text-[var(--vscode-fg-muted)]">Loading usage ledger...</div>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2 text-[12px]">
              <div className="p-2.5 bg-[var(--vscode-bg-chrome)] border border-[var(--vscode-border)] rounded-[4px]">
                <div className="text-[11px] text-[var(--vscode-fg-muted)]">Runs (24h)</div>
                <div className="text-[16px] font-semibold text-white mt-0.5">
                  {usageData.runs_24h || 0}
                </div>
              </div>
              <div className="p-2.5 bg-[var(--vscode-bg-chrome)] border border-[var(--vscode-border)] rounded-[4px]">
                <div className="text-[11px] text-[var(--vscode-fg-muted)]">Total Time</div>
                <div className="text-[16px] font-semibold text-white mt-0.5">
                  {((usageData.total_duration_ms || 0) / 1000).toFixed(1)}s
                </div>
              </div>
              <div className="p-2.5 bg-[var(--vscode-bg-chrome)] border border-[var(--vscode-border)] rounded-[4px]">
                <div className="text-[11px] text-[var(--vscode-fg-muted)]">Reported Tokens</div>
                <div className="text-[14px] font-mono text-white mt-1">
                  {usageData.total_input_tokens != null
                    ? `${usageData.total_input_tokens.toLocaleString()} / ${(usageData.total_output_tokens || 0).toLocaleString()}`
                    : 'N/A'}
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] uppercase tracking-[0.04em] text-[var(--vscode-fg-muted)]">
                Recent Prompts
              </div>
              {(usageData.recent_runs || []).map((run) => (
                <div
                  key={run.id}
                  className="p-2 bg-[var(--vscode-bg-chrome)] border border-[var(--vscode-border)] rounded-[4px] text-[12px] space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-white truncate">{run.prompt}</span>
                    <span className="font-mono text-[11px] text-[var(--vscode-fg-muted)] flex-shrink-0">
                      {((run.duration_ms || 0) / 1000).toFixed(1)}s
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] font-mono text-[var(--vscode-fg-muted)]">
                    <span>{run.model?.split('/').pop()}</span>
                    <span>{run.harness}</span>
                    <span className="text-[var(--vscode-git-added)]">+{run.total_added}</span>
                    <span className="text-[var(--vscode-git-deleted)]">-{run.total_deleted}</span>
                    {run.input_tokens != null && (
                      <span>
                        {run.input_tokens.toLocaleString()}→{(run.output_tokens || 0).toLocaleString()} tok
                      </span>
                    )}
                  </div>
                </div>
              ))}
              {(!usageData.recent_runs || usageData.recent_runs.length === 0) && (
                <div className="text-[12px] text-[var(--vscode-fg-muted)] py-4 text-center">
                  No prompt runs recorded yet.
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </QuickModal>
  );
}

