import React from 'react';
import QuickModal from '../vscode/primitives/QuickModal';
import type { SessionsResponse } from '../../types/ide';

interface SessionsModalProps {
  open: boolean;
  onClose: () => void;
  sessionsData: SessionsResponse | null;
  onSwitchSession: (name: string) => void;
  onCreateSession: (name: string, repo: string) => void;
}

export default function SessionsModal({
  open,
  onClose,
  sessionsData,
  onSwitchSession,
  onCreateSession,
}: SessionsModalProps) {
  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const name = String(formData.get('name') || '').trim();
    const repo = String(formData.get('repo') || '').trim();
    if (name && repo) {
      onCreateSession(name, repo);
    }
  }

  return (
    <QuickModal
      open={open}
      onClose={onClose}
      title="Workspaces & Sessions"
      icon="codicon-remote-explorer"
      widthClass="max-w-[460px]"
    >
      <div className="p-3 space-y-3">
        <div className="space-y-1.5 font-mono text-[12px]">
          {sessionsData?.sessions &&
            Object.entries(sessionsData.sessions).map(([name, info]) => {
              const isActive = name === sessionsData.active;
              return (
                <div
                  key={name}
                  className={`p-2 rounded-[4px] border flex items-center justify-between gap-2 ${
                    isActive
                      ? 'bg-[var(--vscode-bg-selection)] border-[var(--vscode-accent)] text-white'
                      : 'bg-[var(--vscode-bg-chrome)] border-[var(--vscode-border)] text-[var(--vscode-fg)]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-semibold">
                      {name} {isActive ? '(Active)' : ''}
                    </div>
                    <div className="text-[11px] text-[var(--vscode-fg-muted)] truncate">
                      {info.repo}
                    </div>
                  </div>
                  {!isActive && (
                    <button
                      type="button"
                      onClick={() => onSwitchSession(name)}
                      className="h-[24px] px-2.5 rounded-[2px] bg-[var(--vscode-accent)] hover:bg-[var(--vscode-accent-hover)] text-white text-[11px] cursor-pointer flex-shrink-0"
                    >
                      Switch
                    </button>
                  )}
                </div>
              );
            })}
        </div>

        <div className="border-t border-[var(--vscode-border)] pt-3">
          <div className="text-[11px] uppercase tracking-[0.04em] text-[var(--vscode-fg-muted)] mb-2">
            New Session
          </div>
          <form onSubmit={handleSubmit} className="space-y-2">
            <input
              name="name"
              placeholder="Session name (e.g. backend)"
              required
              className="w-full h-[28px] px-2 bg-[var(--vscode-bg-input)] border border-[var(--vscode-border-input)] focus:border-[var(--vscode-focus-border)] rounded-[2px] text-[12px] text-white outline-none"
            />
            <input
              name="repo"
              placeholder="Repository path (e.g. ~/codes/my-repo)"
              required
              className="w-full h-[28px] px-2 bg-[var(--vscode-bg-input)] border border-[var(--vscode-border-input)] focus:border-[var(--vscode-focus-border)] rounded-[2px] text-[12px] text-white outline-none font-mono"
            />
            <button
              type="submit"
              className="w-full h-[28px] bg-[var(--vscode-accent)] hover:bg-[var(--vscode-accent-hover)] text-white text-[12px] font-medium rounded-[2px] cursor-pointer"
            >
              Create Session
            </button>
          </form>
        </div>
      </div>
    </QuickModal>
  );
}

