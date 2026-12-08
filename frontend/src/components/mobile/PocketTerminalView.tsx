import React, { useEffect, useRef } from 'react';
import { renderAnsiText } from '../../utils/ansi';

export interface TerminalLine {
  text: string;
  type: 'cmd' | 'output' | 'error' | 'system';
}

interface PocketTerminalViewProps {
  lines: TerminalLine[];
  input: string;
  onInputChange: (val: string) => void;
  onRunCommand: (cmd?: string) => void;
  onClear: () => void;
}

const QUICK_COMMANDS = ['git status', 'git diff --stat', 'git log -n 5 --oneline', 'ls -la'];

export default function PocketTerminalView({
  lines,
  input,
  onInputChange,
  onRunCommand,
  onClear,
}: PocketTerminalViewProps) {
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [lines]);

  return (
    <div className="h-full flex flex-col p-2 gap-2">
      <div className="h-[32px] bg-[#202020] border border-[var(--vscode-border)] rounded-[4px] px-3 flex items-center justify-between text-[12px]">
        <span className="font-medium text-white flex items-center gap-1.5">
          <i className="codicon codicon-terminal text-[var(--vscode-accent)]" />
          Remote Shell
        </span>
        <button
          type="button"
          onClick={onClear}
          className="text-[11px] text-[var(--vscode-fg-muted)] hover:text-white cursor-pointer"
        >
          Clear
        </button>
      </div>

      <div className="flex-1 bg-[var(--vscode-bg-editor)] border border-[var(--vscode-border)] rounded-[4px] p-2.5 font-mono text-[12px] overflow-y-auto space-y-1 select-text">
        {lines.map((line, idx) => (
          <div
            key={idx}
            className={`leading-[1.45] break-all whitespace-pre-wrap ${
              line.type === 'cmd'
                ? 'text-[#3794ff] font-semibold'
                : line.type === 'error'
                ? 'text-[var(--vscode-error)]'
                : line.type === 'system'
                ? 'text-[var(--vscode-fg-muted)] italic'
                : 'text-[var(--vscode-fg)]'
            }`}
          >
            {renderAnsiText(line.text)}
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      <div className="flex gap-1.5 overflow-x-auto py-0.5">
        {QUICK_COMMANDS.map((cmd) => (
          <button
            key={cmd}
            type="button"
            onClick={() => onRunCommand(cmd)}
            className="bg-[#252526] border border-[var(--vscode-border-input)] text-[var(--vscode-fg)] px-2.5 py-1 rounded-[3px] text-[11px] font-mono whitespace-nowrap flex-shrink-0 cursor-pointer"
          >
            {cmd}
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          onRunCommand();
        }}
        className="flex items-center gap-2 bg-[var(--vscode-bg-input)] border border-[var(--vscode-border-input)] focus-within:border-[var(--vscode-focus-border)] rounded-[4px] px-2.5 py-1.5"
      >
        <span className="text-[var(--vscode-success)] font-mono font-bold">$</span>
        <input
          type="text"
          value={input}
          onChange={(e) => onInputChange(e.target.value)}
          placeholder="Shell command..."
          className="flex-1 bg-transparent font-mono text-[12.5px] text-white placeholder-[var(--vscode-fg-placeholder)] outline-none"
        />
        <button
          type="submit"
          className="bg-[var(--vscode-accent)] text-white text-[12px] px-2.5 py-1 rounded-[2px] cursor-pointer"
        >
          Run
        </button>
      </form>
    </div>
  );
}

