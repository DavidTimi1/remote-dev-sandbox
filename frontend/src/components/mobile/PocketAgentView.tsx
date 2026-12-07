import React, { useEffect, useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { AgentMessage, SessionData } from '../../types/ide';

interface PocketAgentViewProps {
  sessionData: SessionData | null;
  messages: AgentMessage[];
  loading: boolean;
  input: string;
  onInputChange: (val: string) => void;
  onSend: (e: React.FormEvent<HTMLFormElement>) => void;
  onOpenFile: (path: string) => void;
  onOpenModelConfig: () => void;
}

export default function PocketAgentView({
  sessionData,
  messages,
  loading,
  input,
  onInputChange,
  onSend,
  onOpenFile,
  onOpenModelConfig,
}: PocketAgentViewProps) {
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  return (
    <div className="h-full flex flex-col p-2 gap-2">
      <div className="h-[34px] bg-[#202020] border border-[var(--vscode-border)] rounded-[4px] px-3 flex items-center justify-between text-[12px]">
        <span className="font-medium text-white flex items-center gap-1.5">
          <i className="codicon codicon-sparkle text-[var(--vscode-accent)]" />
          Agent ({sessionData?.harness || 'aider'})
        </span>
        <button
          type="button"
          onClick={onOpenModelConfig}
          className="font-mono text-[11px] text-[var(--vscode-fg-subtle)] cursor-pointer"
        >
          {sessionData?.model?.split('/').pop() || 'gemini-2.5-flash'}
        </button>
      </div>

      <div className="flex-1 overflow-y-auto space-y-3 px-1 select-text">
        {messages.map((msg, i) => (
          <div
            key={i}
            className={`p-2.5 rounded-[6px] text-[13px] border ${
              msg.sender === 'user'
                ? 'bg-[var(--vscode-bg-card)] border-[var(--vscode-border-input)] text-white ml-6 whitespace-pre-wrap'
                : 'bg-[#1b1b1b] border-[var(--vscode-border)] text-[var(--vscode-fg)] vscode-markdown'
            }`}
          >
            {msg.sender === 'user' ? (
              msg.text
            ) : (
              <>
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.text}</ReactMarkdown>
                {msg.diffInfo?.files && msg.diffInfo.files.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-[var(--vscode-border)] flex flex-wrap gap-1.5">
                    {msg.diffInfo.files.slice(0, 4).map((f) => (
                      <button
                        key={f.file}
                        type="button"
                        onClick={() => onOpenFile(f.file)}
                        className="px-2 py-0.5 rounded-[3px] bg-[#252526] border border-[var(--vscode-border-input)] font-mono text-[11px] text-[var(--vscode-fg)] cursor-pointer"
                      >
                        {f.file.split('/').pop()} (+{f.added}/-{f.deleted})
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        ))}
        {loading && (
          <div className="p-2.5 rounded-[6px] bg-[#1b1b1b] border border-[var(--vscode-border-input)] text-[12px] flex items-center gap-2 text-[var(--vscode-fg)]">
            <i className="codicon codicon-loading codicon-modifier-spin text-[var(--vscode-accent)]" />
            Working with {sessionData?.harness || 'aider'}...
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      <form
        onSubmit={onSend}
        className="flex gap-2 bg-[var(--vscode-bg-input)] border border-[var(--vscode-border-input)] focus-within:border-[var(--vscode-focus-border)] rounded-[4px] px-2.5 py-1.5"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => onInputChange(e.target.value)}
          placeholder="Ask agent to edit code or explain..."
          className="flex-1 bg-transparent text-[13px] text-white placeholder-[var(--vscode-fg-placeholder)] outline-none"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="h-[28px] px-2.5 rounded-[3px] bg-[var(--vscode-accent)] disabled:opacity-40 text-white flex items-center justify-center cursor-pointer"
        >
          <i className="codicon codicon-send text-[13px]" />
        </button>
      </form>
    </div>
  );
}

