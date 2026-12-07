import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import IconButton from './primitives/IconButton';

/**
 * Antigravity Secondary Side Bar — AI Agent Panel.
 * Exact VS Code Dark Modern chrome (#181818), sharp 4px input composer (#313131),
 * markdown rendering, collapsible edited-files diff cards, and active-file context chip.
 */
export default function AgentSidecar({
  width,
  sessionData,
  activeFilePath,
  messages = [],
  loading = false,
  streamChunks = [],
  input,
  onInputChange,
  onSend,
  onClearChat,
  onOpenFile,
  onOpenFileDiff,
  onOpenModelConfig,
  onTriggerRevert,
  onClose,
}) {
  const bottomRef = useRef(null);
  const [expandedDiffs, setExpandedDiffs] = useState({});

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading, streamChunks]);

  const modelShort = sessionData?.model?.split('/').pop() || 'gemini-2.5-flash';
  const harnessName = sessionData?.harness || 'aider';

  return (
    <aside
      style={{ width }}
      className="bg-[var(--vscode-bg-chrome)] flex flex-col flex-shrink-0 overflow-hidden select-none"
    >
      {/* 35px Secondary Side Bar Header */}
      <div className="h-[35px] px-3 border-b border-[var(--vscode-border)] flex items-center justify-between flex-shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <i className="codicon codicon-sparkle text-[14px] text-[var(--vscode-accent)]" />
          <span className="text-[11px] font-normal uppercase tracking-[0.04em] text-[var(--vscode-fg)] truncate">
            Agent
          </span>
          <span className="text-[10px] font-mono px-1.5 py-[1px] rounded-[3px] bg-[#252526] border border-[var(--vscode-border)] text-[var(--vscode-fg-muted)]">
            {harnessName}
          </span>
        </div>

        <div className="flex items-center gap-0.5">
          <IconButton icon="codicon-add" title="New Conversation" onClick={onClearChat} />
          <IconButton icon="codicon-settings-gear" title="Model & Harness Settings" onClick={onOpenModelConfig} />
          <IconButton icon="codicon-close" title="Close Secondary Side Bar" onClick={onClose} />
        </div>
      </div>

      {/* Messages Feed */}
      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-3 select-text">
        {messages.map((msg, idx) => {
          const isUser = msg.sender === 'user';
          const files = msg.diffInfo?.files || [];
          const isFilesOpen = expandedDiffs[idx] !== false;

          return (
            <div key={idx} className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] text-[var(--vscode-fg-muted)] select-none">
                <i
                  className={`codicon ${
                    isUser ? 'codicon-account' : 'codicon-sparkle text-[var(--vscode-accent)]'
                  } text-[12px]`}
                />
                <span className="font-medium text-[var(--vscode-fg)]">
                  {isUser ? 'You' : 'Antigravity Agent'}
                </span>
              </div>

              <div
                className={`px-2.5 py-2 rounded-[4px] border ${
                  isUser
                    ? 'bg-[var(--vscode-bg-card)] border-[var(--vscode-border-input)] text-[var(--vscode-fg-active)] text-[13px] whitespace-pre-wrap break-words'
                    : 'bg-transparent border-transparent px-0 py-0 vscode-markdown'
                }`}
              >
                {isUser ? (
                  msg.text
                ) : (
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.text}</ReactMarkdown>
                )}
              </div>

              {/* Collapsible Affected Files & Diff Actions Card */}
              {!isUser && files.length > 0 && (
                <div className="rounded-[4px] border border-[var(--vscode-border)] bg-[#1c1c1c] overflow-hidden text-[12px]">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedDiffs((prev) => ({ ...prev, [idx]: !isFilesOpen }))
                    }
                    className="w-full h-[26px] px-2 flex items-center justify-between hover:bg-[var(--vscode-bg-hover)] cursor-pointer select-none"
                  >
                    <span className="flex items-center gap-1.5 text-[var(--vscode-fg)]">
                      <i
                        className={`codicon ${
                          isFilesOpen ? 'codicon-chevron-down' : 'codicon-chevron-right'
                        } text-[12px]`}
                      />
                      <span>
                        {files.length} file{files.length === 1 ? '' : 's'} edited
                      </span>
                    </span>
                    <span className="font-mono text-[11px]">
                      <span className="text-[var(--vscode-git-added)]">
                        +{msg.diffInfo.total_added || 0}
                      </span>{' '}
                      <span className="text-[var(--vscode-git-deleted)]">
                        -{msg.diffInfo.total_deleted || 0}
                      </span>
                    </span>
                  </button>

                  {isFilesOpen && (
                    <div className="border-t border-[var(--vscode-border)] divide-y divide-[var(--vscode-border)]">
                      {files.map((f) => (
                        <div
                          key={f.file}
                          className="h-[24px] px-2.5 flex items-center justify-between gap-2 hover:bg-[var(--vscode-bg-hover)]"
                        >
                          <button
                            type="button"
                            onClick={() => onOpenFile?.(f.file)}
                            className="truncate text-left font-mono text-[11.5px] text-[var(--vscode-fg)] hover:text-white cursor-pointer"
                          >
                            {f.file}
                          </button>
                          <div className="flex items-center gap-2 flex-shrink-0">
                            <span className="font-mono text-[10.5px] text-[var(--vscode-git-added)]">
                              +{f.added}
                            </span>
                            <span className="font-mono text-[10.5px] text-[var(--vscode-git-deleted)]">
                              -{f.deleted}
                            </span>
                            <button
                              type="button"
                              title="Review Side-by-Side Diff"
                              onClick={() => onOpenFileDiff?.(f.file)}
                              className="text-[var(--vscode-fg-muted)] hover:text-white cursor-pointer"
                            >
                              <i className="codicon codicon-diff text-[12px]" />
                            </button>
                          </div>
                        </div>
                      ))}
                      <div className="px-2.5 py-1.5 flex items-center justify-end gap-2 bg-[#181818]">
                        <button
                          type="button"
                          onClick={onTriggerRevert}
                          className="text-[11px] text-[var(--vscode-fg-subtle)] hover:text-[var(--vscode-error)] flex items-center gap-1 cursor-pointer"
                        >
                          <i className="codicon codicon-discard text-[12px]" />
                          Revert
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}

        {/* Live Execution Progress */}
        {loading && (
          <div className="rounded-[4px] border border-[var(--vscode-border-input)] bg-[#1c1c1c] p-2.5 text-[12px] space-y-1.5">
            <div className="flex items-center gap-2 text-[var(--vscode-fg-active)]">
              <i className="codicon codicon-loading codicon-modifier-spin text-[13px] text-[var(--vscode-accent)]" />
              <span>Running {harnessName} ({modelShort})...</span>
            </div>
            {streamChunks.length > 0 && (
              <pre className="m-0 p-1.5 bg-[#141414] border border-[var(--vscode-border)] rounded-[2px] text-[11px] font-mono text-[var(--vscode-fg-muted)] max-h-[100px] overflow-auto whitespace-pre-wrap">
                {streamChunks.slice(-8).join('')}
              </pre>
            )}
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Composer Footer */}
      <form
        onSubmit={onSend}
        className="p-2.5 border-t border-[var(--vscode-border)] bg-[var(--vscode-bg-chrome)] space-y-1.5 flex-shrink-0"
      >
        {/* Active Context File Chip */}
        {activeFilePath && (
          <div className="flex items-center gap-1.5 overflow-x-auto">
            <button
              type="button"
              onClick={() =>
                onInputChange?.(
                  input
                    ? `${input} \`${activeFilePath}\``
                    : `In \`${activeFilePath}\`, `
                )
              }
              title="Insert active file into prompt"
              className="inline-flex items-center gap-1 px-1.5 py-[2px] rounded-[3px] bg-[#252526] hover:bg-[var(--vscode-bg-hover)] border border-[var(--vscode-border-input)] text-[11px] text-[var(--vscode-fg)] cursor-pointer max-w-full"
            >
              <i className="codicon codicon-file-code text-[12px] text-[var(--vscode-accent)] flex-shrink-0" />
              <span className="truncate font-mono">{activeFilePath.split('/').pop()}</span>
            </button>
          </div>
        )}

        <div className="rounded-[4px] bg-[var(--vscode-bg-input)] border border-[var(--vscode-border-input)] focus-within:border-[var(--vscode-focus-border)] transition-colors">
          <textarea
            value={input}
            onChange={(e) => onInputChange?.(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                onSend?.(e);
              }
            }}
            rows={3}
            placeholder="Ask Agent to edit code, fix a bug, or explain..."
            className="w-full px-2.5 pt-2 pb-1 bg-transparent text-[13px] text-[var(--vscode-fg-active)] placeholder-[var(--vscode-fg-placeholder)] outline-none resize-none leading-[1.45]"
          />
          <div className="px-2 pb-1.5 flex items-center justify-between">
            <button
              type="button"
              onClick={onOpenModelConfig}
              className="text-[11px] text-[var(--vscode-fg-subtle)] hover:text-[var(--vscode-fg-active)] flex items-center gap-1 cursor-pointer"
            >
              <span>{modelShort}</span>
              <i className="codicon codicon-chevron-down text-[11px]" />
            </button>

            <button
              type="submit"
              disabled={loading || !input.trim()}
              title="Send (Enter)"
              className="h-[22px] px-2 rounded-[2px] bg-[var(--vscode-accent)] hover:bg-[var(--vscode-accent-hover)] disabled:opacity-40 text-white text-[12px] flex items-center gap-1 cursor-pointer transition-colors"
            >
              <i className="codicon codicon-send text-[12px]" />
            </button>
          </div>
        </div>
      </form>
    </aside>
  );
}

