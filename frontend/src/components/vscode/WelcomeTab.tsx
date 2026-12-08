import React from 'react';

interface WelcomeTabProps {
  onOpenQuickOpen: () => void;
  onOpenCommands: () => void;
  onToggleTerminal: () => void;
}

export default function WelcomeTab({
  onOpenQuickOpen,
  onOpenCommands,
  onToggleTerminal,
}: WelcomeTabProps) {
  const shortcuts = [
    { label: 'Show All Commands', keys: 'Ctrl + Shift + P', action: onOpenCommands },
    { label: 'Go to File', keys: 'Ctrl + P', action: onOpenQuickOpen },
    { label: 'Toggle Terminal', keys: 'Ctrl + J', action: onToggleTerminal },
    { label: 'Toggle Primary Side Bar', keys: 'Ctrl + B', action: null },
  ];

  return (
    <div className="flex-1 flex flex-col items-center justify-center bg-[var(--vscode-bg-editor)] text-[var(--vscode-fg-muted)] select-none px-6">
      <i className="codicon codicon-code text-[72px] opacity-15 mb-5" />
      <div className="space-y-2.5 text-[13px] w-full max-w-[340px]">
        {shortcuts.map((s) => (
          <div key={s.label} className="flex items-center justify-between gap-4">
            {s.action ? (
              <button
                type="button"
                onClick={s.action}
                className="text-[var(--vscode-fg-subtle)] hover:text-[var(--vscode-fg-active)] cursor-pointer text-left"
              >
                {s.label}
              </button>
            ) : (
              <span className="text-[var(--vscode-fg-subtle)]">{s.label}</span>
            )}
            <kbd className="px-1.5 py-0.5 rounded-[3px] bg-[#2a2a2a] border border-[#3c3c3c] text-[11px] font-mono text-[var(--vscode-fg)]">
              {s.keys}
            </kbd>
          </div>
        ))}
      </div>
    </div>
  );
}

