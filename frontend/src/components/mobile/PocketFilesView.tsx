import React from 'react';
import { highlightCode } from '../../utils/syntax';

export interface BufferState {
  path: string | null;
  content: string;
  originalContent: string;
  isEditing: boolean;
}

export type BufferSlot = 'A' | 'B';

interface PocketFilesViewProps {
  buffers: Record<BufferSlot, BufferState>;
  lastActiveBuffer: BufferSlot;
  onSelectSlot: (slot: BufferSlot) => void;
  onOpenDrawer: () => void;
  onToggleEdit: (slot: BufferSlot) => void;
  onCloseBuffer: (slot: BufferSlot) => void;
  onChangeContent: (slot: BufferSlot, content: string) => void;
  onSaveBuffer: (slot: BufferSlot) => void;
  onAskAgentFile: (filePath: string) => void;
}

export default function PocketFilesView({
  buffers,
  lastActiveBuffer,
  onSelectSlot,
  onOpenDrawer,
  onToggleEdit,
  onCloseBuffer,
  onChangeContent,
  onSaveBuffer,
  onAskAgentFile,
}: PocketFilesViewProps) {
  const openCount = (buffers.A.path ? 1 : 0) + (buffers.B.path ? 1 : 0);

  return (
    <div className="h-full flex flex-col p-2 gap-2">
      <div className="flex items-center justify-between px-1">
        <button
          type="button"
          onClick={onOpenDrawer}
          className="inline-flex items-center gap-1.5 bg-[#252526] border border-[var(--vscode-border-input)] text-[12px] px-3 py-1 rounded-[4px] text-[var(--vscode-fg-active)] cursor-pointer"
        >
          <i className="codicon codicon-folder-opened text-[13px] text-[var(--vscode-accent)]" />
          <span>Open File</span>
        </button>
        <span className="text-[11px] font-mono text-[var(--vscode-fg-muted)]">
          {openCount} / 2 Open
        </span>
      </div>

      {openCount === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center border border-dashed border-[var(--vscode-border-input)] rounded-[6px] p-6 text-center text-[var(--vscode-fg-muted)]">
          <i className="codicon codicon-files text-[36px] opacity-40 mb-2" />
          <div className="font-medium text-[var(--vscode-fg)] text-[13px] mb-1">
            No Files Open
          </div>
          <p className="text-[12px] max-w-[260px] mb-4">
            Select up to 2 files from the explorer to inspect or edit side-by-side.
          </p>
          <button
            type="button"
            onClick={onOpenDrawer}
            className="bg-[var(--vscode-accent)] hover:bg-[var(--vscode-accent-hover)] text-white text-[12px] font-medium px-4 py-1.5 rounded-[4px] cursor-pointer"
          >
            Browse Files
          </button>
        </div>
      ) : (
        <div className="flex-1 flex flex-col gap-2 overflow-hidden">
          {(['A', 'B'] as BufferSlot[]).map((slot) => {
            const buf = buffers[slot];
            if (!buf.path) return null;
            const filePath = buf.path;
            const isActive = lastActiveBuffer === slot;
            return (
              <div
                key={slot}
                onClick={() => onSelectSlot(slot)}
                className={`flex-1 flex flex-col bg-[var(--vscode-bg-editor)] rounded-[6px] border overflow-hidden ${
                  isActive ? 'border-[var(--vscode-accent)]' : 'border-[var(--vscode-border)]'
                }`}
              >
                <div className="h-[32px] bg-[var(--vscode-bg-chrome)] px-2.5 border-b border-[var(--vscode-border)] flex items-center justify-between text-[12px]">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="px-1.5 py-[1px] rounded-[2px] bg-[var(--vscode-accent)] text-[10px] font-mono font-bold text-white">
                      {slot}
                    </span>
                    <span className="font-mono text-[var(--vscode-fg-active)] truncate">
                      {filePath}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleEdit(slot);
                      }}
                      className="w-[24px] h-[24px] flex items-center justify-center rounded-[3px] hover:bg-[var(--vscode-bg-hover)] text-[var(--vscode-fg)] cursor-pointer"
                      title={buf.isEditing ? 'View' : 'Edit'}
                    >
                      <i
                        className={`codicon ${
                          buf.isEditing ? 'codicon-eye' : 'codicon-edit'
                        } text-[14px]`}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onCloseBuffer(slot);
                      }}
                      className="w-[24px] h-[24px] flex items-center justify-center rounded-[3px] hover:bg-[var(--vscode-bg-hover)] text-[var(--vscode-fg-muted)] cursor-pointer"
                    >
                      <i className="codicon codicon-close text-[14px]" />
                    </button>
                  </div>
                </div>

                <div className="flex-1 relative overflow-auto bg-[var(--vscode-bg-editor)] select-text">
                  {buf.isEditing ? (
                    <textarea
                      value={buf.content}
                      onChange={(e) => onChangeContent(slot, e.target.value)}
                      className="w-full h-full bg-transparent text-[var(--vscode-fg-active)] font-mono text-[12.5px] p-2.5 outline-none resize-none leading-[1.5]"
                      spellCheck={false}
                    />
                  ) : (
                    <pre className="m-0 p-0">
                      <code
                        dangerouslySetInnerHTML={{
                          __html: highlightCode(buf.content, filePath),
                        }}
                      />
                    </pre>
                  )}
                </div>

                <div className="h-[30px] bg-[var(--vscode-bg-chrome)] px-2.5 border-t border-[var(--vscode-border)] flex items-center justify-between text-[11.5px]">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onAskAgentFile(filePath);
                    }}
                    className="text-[var(--vscode-accent)] hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <i className="codicon codicon-sparkle text-[12px]" />
                    Ask Agent
                  </button>
                  {buf.isEditing && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSaveBuffer(slot);
                      }}
                      className="bg-[var(--vscode-accent)] text-white px-2.5 py-0.5 rounded-[2px] font-medium cursor-pointer"
                    >
                      Save
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

